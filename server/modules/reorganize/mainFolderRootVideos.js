/**
 * The videos saved directly in the downloads folder, for the main folder
 * move: which root files move with each one, and moving them into the target
 * all or none, with the row's paths and info.json updated. Also holds the
 * path helpers the main folder move shares with it.
 */

const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const Video = require('../../models/video');
const videoInfoStore = require('../videoInfoStore');
const logger = require('../../logger');
const { unchangedSinceRead, GUARDED_COLUMNS } = require('../videoRowGuard');
const { escapeLike } = require('../libraryRootCheck');
const { moveFileNoClobber } = require('../filesystem/fileOperations');
const { listMainFolderEntries } = require('../tvShows/mainFolder');
const { MOVE_ERROR_MESSAGES, ROW_CHANGED_MESSAGE, COULD_NOT_MOVE_MESSAGE } = require('./videoMover');
const { DirectoryIndex, isInside } = require('./planFiles');
const { videoIdOf } = require('./relocate');

const PATH_COLUMNS = ['filePath', 'audioFilePath'];
const ROW_ATTRIBUTES = ['id', 'youtubeId', 'removed', ...GUARDED_COLUMNS];

// A path in the folder itself, not in a folder below it.
const isDirectlyIn = (filePath, dir) => typeof filePath === 'string'
  && filePath.startsWith(dir + path.sep) && !filePath.slice(dir.length + 1).includes(path.sep);

function checkedInside(root, target) {
  if (!isInside(root, target)) throw new Error(`A destination must be inside the downloads folder: ${target}`);
  return target;
}

async function pathExists(target) {
  try {
    await fs.promises.lstat(target);
    return true;
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return false;
    throw err;
  }
}

async function isDirectoryEntry(root, entry) {
  if (entry.isDirectory()) return true;
  if (!entry.isSymbolicLink()) return false;
  try {
    return (await fs.promises.stat(path.join(root, entry.name))).isDirectory();
  } catch {
    // A link to nothing: no folder to move.
    return false;
  }
}

// Rows (removed or not) with a video or audio file directly in dir.
async function rowsDirectlyIn(dir, { youtubeIds = null } = {}) {
  const prefix = `${dir}${path.sep}`;
  const pattern = {
    [Op.like]: `${escapeLike(prefix)}%`,
    [Op.notLike]: `${escapeLike(prefix)}%${escapeLike(path.sep)}%`,
  };
  const where = { [Op.or]: PATH_COLUMNS.map((column) => ({ [column]: pattern })) };
  if (youtubeIds) where.youtubeId = youtubeIds;
  const rows = await Video.findAll({ attributes: ROW_ATTRIBUTES, where, order: [['id', 'ASC']], raw: true });
  // The database matches ignoring case.
  return rows.filter((row) => PATH_COLUMNS.some((column) => isDirectlyIn(row[column], dir)));
}

async function rootFileNames(root) {
  const names = new Set();
  for (const entry of await listMainFolderEntries(root)) {
    if (!(await isDirectoryEntry(root, entry))) names.add(entry.name);
  }
  return names;
}

/**
 * The videos saved directly in the root, each with the root files that move
 * with it: its media files on disk and every file carrying its [id]. A video
 * whose media already reached the target (a run that stopped part way) has
 * the [id] files it left in the root follow it, unless the target already
 * holds one of their names: those are `left` where they are, whole, since
 * every run would refuse them again.
 * @returns {Promise<{ videos: Array<{ row: Object, name: string, names: string[] }>, left: string[][] }>}
 */
async function readRootVideos(root, targetDir) {
  const files = await rootFileNames(root);
  const left = [];
  if (files.size === 0) return { videos: [], left };
  const index = new DirectoryIndex();
  const idFiles = async (youtubeId) => (await index.namesFor(root, youtubeId)).filter((name) => files.has(name));
  const videos = [];
  for (const row of await rowsDirectlyIn(root)) {
    const media = PATH_COLUMNS.map((column) => row[column])
      .filter((stored) => isDirectlyIn(stored, root))
      .map((stored) => path.basename(stored))
      .filter((name) => files.has(name));
    if (media.length === 0) continue;
    videos.push({ row, name: media[0], names: [...new Set([...media, ...(await idFiles(row.youtubeId))])].sort() });
  }
  const placed = new Set(videos.map(({ row }) => row.youtubeId));
  const leftIds = [...new Set([...files].map(videoIdOf))].filter((id) => id && !placed.has(id));
  if (leftIds.length === 0) return { videos, left };
  for (const row of await rowsDirectlyIn(targetDir, { youtubeIds: leftIds })) {
    let mediaMoved = false;
    for (const stored of PATH_COLUMNS.map((column) => row[column]).filter((value) => isDirectlyIn(value, targetDir))) {
      mediaMoved = mediaMoved || await pathExists(stored);
    }
    const names = mediaMoved ? (await idFiles(row.youtubeId)).sort() : [];
    if (names.length === 0) continue;
    let taken = false;
    for (const name of names) {
      taken = taken || await pathExists(path.join(targetDir, name));
    }
    if (taken) {
      left.push(names);
    } else {
      videos.push({ row, name: names[0], names });
    }
  }
  return { videos, left };
}

// Info.json first: should the process stop in between, the next run's repair
// still finds the row at its old path. The write is guarded against `row`,
// read before the files moved. Returns whether the row (if anything in it
// moved) was written.
async function recordRootMoves(row, moves) {
  if (moves.length === 0) return true;
  const movedTo = new Map(moves.map(({ from, to }) => [from, to]));
  try {
    await videoInfoStore.rewriteActualPaths(row.youtubeId, movedTo);
  } catch (err) {
    logger.warn({ err, youtubeId: row.youtubeId }, 'Could not update the stored info.json of a moved video');
  }
  const changes = {};
  for (const column of PATH_COLUMNS) {
    if (movedTo.has(row[column])) changes[column] = movedTo.get(row[column]);
  }
  if (Object.keys(changes).length === 0) return true;
  const [affected] = await Video.update(changes, { where: unchangedSinceRead(row) });
  if (affected > 0) return true;
  logger.warn({ videoId: row.id, youtubeId: row.youtubeId },
    'A video changed while its files were moving; its stored path was left for the next rescan to correct');
  return false;
}

/**
 * Move the root files of a video saved directly in the root into the target,
 * all or none: on a failure the ones already moved go back. A file whose
 * identical copy was already in the target loses its root copy only once
 * every file moved, so a refused video leaves both places as they were.
 * @returns {Promise<string|null>} why it did not move, or null
 */
async function moveRootVideo(root, targetDir, { row: listed, names }) {
  // Read just before the files move: a folder that moved earlier in the run
  // may have rebased the row's other file, and the write after the move must
  // see any change made while they moved.
  const [row] = await Video.findAll({ attributes: ROW_ATTRIBUTES, where: { id: listed.id }, raw: true });
  if (!row) return ROW_CHANGED_MESSAGE;
  const moved = [];
  const identical = [];
  try {
    for (const name of names) {
      const move = { from: path.join(root, name), to: checkedInside(root, path.join(targetDir, name)) };
      const outcome = await moveFileNoClobber(move.from, move.to, {
        deferIdenticalRemoval: (removeSource) => identical.push({ move, removeSource }),
      });
      if (outcome !== 'identical') moved.push(move);
    }
  } catch (err) {
    logger.warn({ err, youtubeId: row.youtubeId }, 'Could not move a video saved in the main folder; moving its files back');
    const stranded = [];
    for (const move of moved.reverse()) {
      try {
        await moveFileNoClobber(move.to, move.from);
      } catch (backErr) {
        logger.error({ err: backErr, file: move.to }, 'Could not move a file back; the video is split across two folders');
        stranded.push(move);
      }
    }
    await recordRootMoves(row, stranded);
    return MOVE_ERROR_MESSAGES[err.code] || COULD_NOT_MOVE_MESSAGE;
  }
  // The video is whole in the target: a root copy that stays is logged.
  for (const { removeSource } of identical) await removeSource();
  return (await recordRootMoves(row, [...moved, ...identical.map(({ move }) => move)])) ? null : ROW_CHANGED_MESSAGE;
}

module.exports = {
  readRootVideos,
  moveRootVideo,
  checkedInside,
  pathExists,
  isDirectoryEntry,
};
