/**
 * The files of one video a channel plan moves: each file of the video in its
 * source folders, with the destination it gets under a new folder and stem,
 * and what stands in the way (another file at a destination, two files
 * sharing one). Reads the disk only.
 */

const fs = require('fs');
const path = require('path');
const configModule = require('../configModule');
const logger = require('../../logger');
const { isFileForVideo } = require('../filesystem/pathBuilder');
const { NO_CLOBBER_STAGING_SUFFIX } = require('../filesystem/fileOperations');
const { YOUTUBE_ID_BRACKET_PATTERN } = require('../filesystem/constants');
const { episodeFileName } = require('../tvShows/episodeNaming');

// Partial downloads and copies left by an interrupted move are not the video's files.
const LEFTOVER_SUFFIXES = ['.part', NO_CLOBBER_STAGING_SUFFIX];

// Strictly below dir. A destination must stay inside the downloads folder,
// whatever name a channel or rendered template contributed to it.
function isInside(dir, target) {
  const relative = path.relative(dir, target);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

// A video's stored paths inside the downloads folder, its video file first.
// A file stored anywhere else never moves.
function pathsInDownloads(video) {
  return [video.filePath, video.audioFilePath]
    .filter((filePath) => filePath && isInside(configModule.directoryPath, filePath));
}

// Where a stored path points after the move: a file outside the downloads
// folder stays; a media file that is not on disk is dropped.
function destinationOf(files, source) {
  if (!source) return null;
  if (!isInside(configModule.directoryPath, source)) return source;
  const file = files.find((entry) => entry.from === source);
  return file ? file.to : null;
}

// The files of each directory a plan reads, bucketed by the video id in
// their name, read once per plan: a flat channel folder holds every file of
// thousands of videos, and listing it once per video made planning
// quadratic.
class DirectoryIndex {
  constructor() {
    this.byDir = new Map();
    // Folders that could not be listed for a reason other than being gone,
    // so a flat folder of thousands of videos is tried and logged once.
    this.unreadable = new Map();
  }

  async listing(dir) {
    if (this.unreadable.has(dir)) throw this.unreadable.get(dir);
    try {
      return await fs.promises.readdir(dir);
    } catch (err) {
      if (err.code !== 'ENOENT') {
        logger.warn({ err, dir }, 'Could not list a folder of downloaded videos; its videos cannot move');
        this.unreadable.set(dir, err);
      }
      throw err;
    }
  }

  async namesFor(dir, youtubeId) {
    let byId = this.byDir.get(dir);
    if (!byId) {
      byId = new Map();
      for (const name of await this.listing(dir)) {
        const match = YOUTUBE_ID_BRACKET_PATTERN.exec(name);
        if (!match) continue;
        if (!byId.has(match[1])) byId.set(match[1], []);
        byId.get(match[1]).push(name);
      }
      this.byDir.set(dir, byId);
    }
    return (byId.get(youtubeId) || []).filter((name) => isFileForVideo(name, youtubeId)
      && !LEFTOVER_SUFFIXES.some((suffix) => name.endsWith(suffix)));
  }
}

async function statFile(filePath) {
  try {
    return await fs.promises.stat(filePath);
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return null;
    throw err;
  }
}

// sourceStat: the source as planning read it (a second look could find it
// gone and fail the whole plan).
async function existsOtherThan(target, source, sourceStat) {
  if (target === source) return false;
  let targetStat;
  try {
    targetStat = await fs.promises.stat(target);
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    // A file where a folder of the path belongs blocks the move as surely as a file at the path.
    if (err.code === 'ENOTDIR') return true;
    throw err;
  }
  // The source itself under another spelling (a case-only rename on a
  // case-insensitive filesystem), which moveFileNoClobber renames in place.
  return sourceStat.ino !== targetStat.ino || sourceStat.dev !== targetStat.dev;
}

// Media files an interrupted move already put at their destination: the
// stored path is gone and the planned one holds a file.
async function alreadyMoved(mediaPaths, files, video, destDir, stem) {
  const moved = [];
  for (const mediaPath of mediaPaths) {
    if (files.some((file) => file.from === mediaPath)) continue;
    const to = path.join(destDir, episodeFileName(path.basename(mediaPath), video.youtubeId, stem));
    const stat = await statFile(to);
    if (stat && stat.isFile()) moved.push({ from: mediaPath, to });
  }
  return moved;
}

// What keeps a video from moving when a media file is not where its row says:
// missing when none of them is there (nor, for a move that stopped half way,
// at its destination), incomplete when another one is, unreadable when that
// cannot be told.
async function absenceOf(video, mediaPaths, { onDisk, resume, destDir, stem }) {
  try {
    const stats = await Promise.all(mediaPaths.map((mediaPath) => statFile(onDisk(mediaPath))));
    if (stats.some((stat) => stat && stat.isFile())) return { incomplete: true };
    if (resume && (await alreadyMoved(mediaPaths, [], video, destDir, stem)).length > 0) return { incomplete: true };
  } catch (err) {
    logger.warn({ err, youtubeId: video.youtubeId }, 'Could not check the files of a downloaded video; it cannot move');
    return { unreadable: true };
  }
  return { missing: true };
}

/**
 * Plan the files of one video given its destination folder and stem.
 * @param {Object} video - videos row, with its paths as judged
 * @param {string} destDir
 * @param {string} stem
 * @param {DirectoryIndex} index - Shared across the videos of one plan
 * @param {Object} [options]
 * @param {(filePath: string) => string} [options.onDisk] - Where a judged path is on disk today
 * @param {boolean} [options.resume] - Finish a move that stopped half way: a media file already
 *   at its destination is planned from its stored path, and its source folder may be gone
 * @returns {Promise<Object>} { files, nfoSources, sourceDirs, newVideoPath, newAudioPath, collisions, resumed },
 *   or { missing: true } (none of its media files is there), or { incomplete: true } (only some are), or
 *   { unreadable: true } (a folder that cannot be listed, for any reason but being gone), or
 *   { repeated: string[] } (destinations two of its files share)
 */
async function planFiles(video, destDir, stem, index, { onDisk = (filePath) => filePath, resume = false } = {}) {
  const mediaPaths = pathsInDownloads(video);
  const absence = () => absenceOf(video, mediaPaths, { onDisk, resume, destDir, stem });
  const sourceDirs = [];
  const goneDirs = new Set();
  const files = [];
  const sourceStats = new Map();
  const nfoSources = [];
  for (const dir of new Set(mediaPaths.map((mediaPath) => path.dirname(mediaPath)))) {
    let names;
    try {
      names = await index.namesFor(onDisk(dir), video.youtubeId);
    } catch (err) {
      // A folder that cannot be listed (EACCES, EIO, ESTALE) may still hold
      // the video; the index logged why. ENOTDIR: a file is where it was.
      if (err.code !== 'ENOENT' && err.code !== 'ENOTDIR') return { unreadable: true };
      if (err.code === 'ENOTDIR' || !resume) return absence();
      goneDirs.add(dir);
      continue;
    }
    sourceDirs.push(dir);
    for (const name of names) {
      const from = path.join(dir, name);
      // The NFO is written fresh for the new layout.
      if (name.endsWith('.nfo')) {
        nfoSources.push(from);
        continue;
      }
      const stat = await statFile(onDisk(from));
      if (!stat) continue;
      sourceStats.set(from, stat);
      files.push({ from, to: path.join(destDir, episodeFileName(name, video.youtubeId, stem)) });
    }
  }
  const finished = resume ? await alreadyMoved(mediaPaths, files, video, destDir, stem) : [];
  // A gone folder only means a finished move for a media file found at its
  // destination; otherwise it may be unmounted, and its stored path must stay.
  if (mediaPaths.some((mediaPath) => goneDirs.has(path.dirname(mediaPath))
    && !finished.some((file) => file.from === mediaPath))) {
    return absence();
  }
  // A rename inside one folder: its listing already holds the moved file under
  // its new name, which is that file, not a second one.
  const finishedTargets = new Set(finished.map((file) => file.to));
  const toMove = files.filter((file) => !finishedTargets.has(file.from));
  const allFiles = [...toMove, ...finished];
  // The primary media file must be there: its name is the one the stem replaces.
  if (!allFiles.some((file) => file.from === mediaPaths[0])) return absence();

  // Two files of the video landing at one place (two names left by a title
  // change in a flat folder): the second move would fail after the first.
  const targets = new Set();
  const repeated = new Set();
  for (const file of allFiles) {
    if (targets.has(file.to)) repeated.add(file.to);
    targets.add(file.to);
  }
  if (repeated.size > 0) return { repeated: [...repeated] };

  // A file already at its destination is no collision with itself.
  const collisions = [];
  for (const file of toMove) {
    if (await existsOtherThan(file.to, onDisk(file.from), sourceStats.get(file.from))) collisions.push(file.to);
  }
  return {
    files: allFiles,
    nfoSources,
    sourceDirs,
    newVideoPath: destinationOf(allFiles, video.filePath),
    newAudioPath: destinationOf(allFiles, video.audioFilePath),
    collisions,
    resumed: finished.length > 0,
  };
}

module.exports = {
  DirectoryIndex,
  isInside,
  pathsInDownloads,
  destinationOf,
  statFile,
  planFiles,
};
