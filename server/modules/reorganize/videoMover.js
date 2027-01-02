/**
 * Moves one downloaded video's files to the place a channel plan gives it,
 * under its new name: all of its files or none. Every step can run again
 * after a failure or a restart: a file already at its destination counts as
 * moved, the NFO is rewritten, and the row update is skipped when the row
 * already holds the new paths.
 *
 * Order: an episode not numbered yet gets its number stored first (so it is
 * held), then every file moves (a failure part-way moves the files at their
 * destination back), then the NFO and thumbnail copies are written, the old
 * NFO removed, the stored info.json and the videos row updated, and emptied
 * source folders removed.
 *
 * An episode item names its show (a title show or the channel's own show); a
 * title episode's number is stored through titlePending, a channel show
 * episode's through the date allocator.
 */

const fs = require('fs');
const path = require('path');
const Video = require('../../models/video');
const configModule = require('../configModule');
const logger = require('../../logger');
const videoInfoStore = require('../videoInfoStore');
const sidecarWriter = require('../sidecarWriter');
const { unchangedSinceRead, GUARDED_COLUMNS } = require('../videoRowGuard');
const { moveFileNoClobber } = require('../filesystem/fileOperations');
const { isDirectoryEffectivelyEmpty, removeDirectoryResilient, isVideoDirectoryFor } = require('../filesystem/directoryManager');
const { resolveLibraryFolder, locateEpisodeFolders, cleanupEmptyShowFolders } = require('../filesystem/showFolderCleanup');
const { LAYOUT_TV, SOURCE } = require('../tvShows/constants');
const { assignDateEpisode } = require('../tvShows/episodeAllocator');
const episodeConflicts = require('../tvShows/episodeConflicts');
const { retarget } = require('./channelPlan');
const titlePending = require('./titlePending');
const { ROW_CHANGED_MESSAGE } = require('./constants');

// What to tell the user when a file can't move, by error code; any other
// error is shown as COULD_NOT_MOVE_MESSAGE.
const MOVE_ERROR_MESSAGES = Object.freeze({
  EACCES: 'Youtarr doesn\'t have permission to move this video\'s files. Make sure its folders belong to the user '
    + 'Youtarr runs as (YOUTARR_UID and YOUTARR_GID), then retry.',
  EPERM: 'Youtarr couldn\'t move this video\'s files: another program may have one open, or Youtarr lacks permission '
    + 'for its folder. Retry in a minute; if it keeps failing, check the folder\'s owner (YOUTARR_UID and YOUTARR_GID).',
  EBUSY: 'Another program has one of this video\'s files open, often the media server scanning or playing it. Retry in a minute.',
  ENOSPC: 'There wasn\'t enough free space to copy this video\'s files. Free up space, then retry.',
  EEXIST: 'Another file is already at its new place.',
  ENOENT: 'Its file is not where Youtarr recorded it.',
});

const FINISH_FAILED_MESSAGE = 'The video\'s files were moved, but finishing failed. Retry to finish.';
const COULD_NOT_MOVE_MESSAGE = 'Youtarr could not move this video\'s files. See Youtarr\'s log.';
const REFUSALS = Object.freeze({
  // A row that is gone, or removed (missing or deleted).
  notInLibrary: 'The video is no longer in the library.',
  noShow: 'The video\'s show could not be found.',
  outside: 'Its name would leave the downloads folder.',
});

// Every reason moveVideo gives is one of these texts: they are shown to the
// user, and an error's own message can name a container path.
const USER_MESSAGES = new Set([
  ...Object.values(MOVE_ERROR_MESSAGES),
  ...Object.values(REFUSALS),
  ROW_CHANGED_MESSAGE,
  FINISH_FAILED_MESSAGE,
  COULD_NOT_MOVE_MESSAGE,
]);

// Errors moveFiles already logged with the file that failed.
const loggedMoveFailures = new WeakSet();

function itemError(message) {
  return new Error(message);
}

function toUserFacing(err, youtubeId) {
  if (USER_MESSAGES.has(err.message)) return err;
  if (!loggedMoveFailures.has(err)) logger.error({ err, youtubeId }, 'Could not move a video\'s files');
  const wrapped = new Error(COULD_NOT_MOVE_MESSAGE);
  wrapped.cause = err;
  if (err.code) wrapped.code = err.code;
  if (err.filesMoved !== undefined) wrapped.filesMoved = err.filesMoved;
  return wrapped;
}

// A failure after the files reached their destination: the runner must treat
// the video as moved (its settings and holds stay), and a retry finishes it.
// (A failure before the files were touched leaves `filesMoved` unset.)
function movedButUnfinished(err, youtubeId) {
  if (err.filesMoved === true) return err;
  logger.error({ err, youtubeId }, 'Moved a video\'s files but could not finish its move');
  const wrapped = new Error(FINISH_FAILED_MESSAGE);
  wrapped.filesMoved = true;
  wrapped.cause = err;
  return wrapped;
}

function describeMoveError(err) {
  const message = MOVE_ERROR_MESSAGES[err.code];
  return message ? Object.assign(new Error(message), { code: err.code, cause: err }) : err;
}

function nfoPathOf(filePath) {
  const parsed = path.parse(filePath);
  return path.join(parsed.dir, `${parsed.name}.nfo`);
}

// The planner already refuses these; checked again here, where the files move.
function assertInsideDownloads(files) {
  const baseDir = configModule.directoryPath;
  for (const file of files) {
    const relative = path.relative(baseDir, file.to);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      throw itemError(REFUSALS.outside);
    }
  }
}

async function loadVideo(videoId) {
  return Video.findByPk(videoId, {
    attributes: ['id', 'youtubeId', 'youTubeVideoName', 'youTubeChannelName', 'originalDate', ...GUARDED_COLUMNS, 'removed'],
    raw: true,
  });
}

const passesShow = (target) => Object.prototype.hasOwnProperty.call(target, 'show');

// The show an episode item goes to. A title episode names its own; a channel
// show episode goes to the show the caller passes (a run passes the channel's
// active show, null when it has none: the video is then refused), else to the
// one it names.
function showOf(item, target) {
  const episode = item.episode;
  if (episode && episode.titleNumbered) return { show: episode.show, showDir: episode.show.dir };
  if (passesShow(target) || !episode || !episode.show) return { show: target.show || null, showDir: target.showDir || null };
  return { show: episode.show, showDir: episode.show.dir };
}

// Where a title episode goes when another video takes its number before it is
// stored: the channel show the caller passes, else the one the plan named.
function channelShowOf(item, target) {
  if (passesShow(target)) return target.show && target.show.id && target.showDir ? { show: target.show, showDir: target.showDir } : null;
  const named = item.episode && item.episode.channelShow;
  return named && named.id ? { show: named, showDir: named.dir } : null;
}

// A tv_shows row (channel_id) or an item's show (channelId).
const channelIdOf = (show) => show.channelId || show.channel_id;

// A duplicate is settled as a download settles it: recorded, never ignored
// (it is downloaded), and kept as an episode of the channel's own show.
async function recordDuplicate(item, show) {
  const { duplicate } = item.episode;
  await episodeConflicts.recordDuplicate({
    youtubeId: item.youtubeId,
    channelId: channelIdOf(show),
    showId: duplicate.showId,
    season: duplicate.season,
    episode: duplicate.episode,
    duplicateOf: duplicate.duplicateOf,
    downloaded: true,
  });
}

// An episode the plan numbered but that holds no number yet gets one stored
// now, and its files follow the number the allocator actually stored.
async function withStoredEpisode(item, { show, showDir }, channelShow = null) {
  if (!item.episode || item.episode.stored) return item;
  if (item.episode.titleNumbered) return withStoredTitleEpisode(item, { show, showDir }, channelShow);
  if (item.episode.duplicate) await recordDuplicate(item, show);
  const assignment = await assignDateEpisode({
    show,
    youtubeId: item.youtubeId,
    channelId: channelIdOf(show),
    info: item.episode.info,
    preferred: item.episode.preferred,
    // The number the review listed: items move in id order, not in the
    // upload order that numbered uploads sharing a minute.
    planned: item.episode.source === SOURCE.DATE ? { season: item.episode.season, episode: item.episode.episode } : null,
  });
  return retarget(item, assignment, showDir);
}

// When another video took the title episode after the plan, the video is a
// duplicate and goes to the channel's own show instead: its number there is
// stored and its files retargeted before any file moves.
async function withStoredTitleEpisode(item, { show, showDir }, channelShow) {
  try {
    const assignment = await titlePending.storeNumber({
      show, youtubeId: item.youtubeId, channelId: channelIdOf(show), assignment: item.episode, patternId: item.episode.patternId,
    });
    return retarget(item, assignment, showDir);
  } catch (err) {
    if (!titlePending.isEpisodeTaken(err) || !channelShow) throw err;
    logger.info({ youtubeId: item.youtubeId, showId: show.id, season: err.season, episode: err.episode },
      'Another video took this title episode; keeping the video in the channel\'s own show as a duplicate');
    const asDuplicate = {
      ...item,
      episode: {
        ...item.episode,
        show: channelShow.show,
        titleNumbered: false,
        // Its planned number was a title show's: numbered from its upload time.
        source: null,
        patternId: null,
        duplicate: { showId: show.id, season: err.season, episode: err.episode, duplicateOf: err.holder },
      },
    };
    return withStoredEpisode(asDuplicate, channelShow);
  }
}

async function statOrNull(filePath) {
  try {
    return await fs.promises.stat(filePath);
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return null;
    throw err;
  }
}

// A file whose source is gone while its destination exists is at the
// destination. When the disk cannot answer, the files may be there: the
// video then counts as moved, so nothing treats it as safely home.
async function anyFileAtDestination(files) {
  try {
    for (const file of files) {
      if (!(await statOrNull(file.from)) && (await statOrNull(file.to))) return true;
    }
    return false;
  } catch (err) {
    logger.error({ err }, 'Could not check where a video\'s files are after a failed move; counting them as moved');
    return true;
  }
}

/**
 * Move every file. On a failure, the files this attempt reached before the
 * failing one go back, including any an earlier, interrupted attempt had
 * already put at their destination. Files planned after the failing one are
 * not reached, so one an earlier attempt finished stays at its destination
 * (a finished media file is planned last, so it always stays). The error
 * then says where the files are (`filesMoved` true: some file is at its
 * destination, not brought back or not reached; false: every file is at its
 * source). A file whose identical copy was already at its destination loses
 * its source only once every file moved, so a failure leaves that copy alone
 * and both places as they were.
 *
 * @param {Array<{from: string, to: string}>} files
 * @param {Set<string>} mediaPaths - The video/audio sources; a sidecar that
 *   vanished since the plan is nothing to move, the media must be there
 * @param {string} youtubeId
 */
async function moveFiles(files, mediaPaths, youtubeId) {
  const atDestination = [];
  const identicalSources = [];
  let failed = null;
  try {
    for (const file of files) {
      try {
        const result = await moveFileNoClobber(file.from, file.to, {
          deferIdenticalRemoval: (removeSource) => identicalSources.push(removeSource),
        });
        if (result === 'moved' || result === 'already-moved') atDestination.push(file);
      } catch (err) {
        if (err.code !== 'ENOENT' || mediaPaths.has(file.from)) {
          failed = file;
          throw err;
        }
        logger.warn({ file: file.from }, 'A file of the video is gone since the plan; moving the rest');
      }
    }
  } catch (err) {
    // The user's reason names no path; this is where to find the file.
    logger.warn({ err, youtubeId, from: failed && failed.from, to: failed && failed.to },
      'Could not move a file of a video; moving its files back');
    for (const file of atDestination.reverse()) {
      try {
        await moveFileNoClobber(file.to, file.from);
      } catch (rollbackErr) {
        logger.error({ err: rollbackErr, from: file.to, to: file.from }, 'Could not move a file back after a failed move');
      }
    }
    const reported = describeMoveError(err);
    reported.filesMoved = await anyFileAtDestination(files);
    loggedMoveFailures.add(reported);
    throw reported;
  }
  // The video is whole at its destination: a source that stays is logged.
  for (const removeSource of identicalSources) await removeSource();
}

async function removeOldNfos(nfoSources, keep) {
  const kept = await statOrNull(keep);
  for (const nfo of nfoSources) {
    if (nfo === keep) continue;
    // The NFO just written under another spelling (a case-only rename on a
    // case-insensitive filesystem).
    const stat = kept ? await statOrNull(nfo) : null;
    if (stat && stat.ino === kept.ino && stat.dev === kept.dev) continue;
    await fs.promises.rm(nfo, { force: true });
  }
}

async function updateRow(video, item) {
  const atNew = video.filePath === item.newVideoPath && video.audioFilePath === item.newAudioPath;
  if (atNew) return;
  const [affected] = await Video.update(
    { filePath: item.newVideoPath, audioFilePath: item.newAudioPath },
    { where: unchangedSinceRead(video) }
  );
  if (affected === 0) {
    throw Object.assign(itemError(ROW_CHANGED_MESSAGE), { filesMoved: true });
  }
}

// Remove the per-video folder or the season and show folders the video left;
// a show folder in keepFolders (another channel's show has it now) stays.
async function cleanupSources(item, keepFolders = []) {
  const baseDir = configModule.directoryPath;
  const keepShowIf = keepFolders.length > 0 ? async (dir) => keepFolders.includes(dir) : undefined;
  for (const dir of item.sourceDirs) {
    if (item.fromLayout === LAYOUT_TV) {
      const located = resolveLibraryFolder(dir, baseDir);
      const folders = located ? locateEpisodeFolders(path.join(dir, 'file'), located.libraryRoot) : null;
      if (folders) await cleanupEmptyShowFolders(folders, { keepShowIf });
      continue;
    }
    if (isVideoDirectoryFor(dir, item.youtubeId, baseDir) && await isDirectoryEffectivelyEmpty(dir)) {
      await removeDirectoryResilient(dir);
    }
  }
}

/**
 * Move one video of a channel plan.
 *
 * @param {Object} item - An item of channelPlan.planChannel
 * @param {Object} [target] - The channel's show for a channel show episode (and for a title episode
 *   whose number another video took); a title episode goes to the show it names
 * @param {Object|null} target.show - tv_shows row of the channel's active show, null when it has none
 * @param {string|null} target.showDir - Its directory
 * @param {string[]} [target.keepFolders] - Show folders never removed once emptied: another channel's show has them
 * @returns {Promise<void>} Throws with a user-facing message when the video can't move; the error's
 *   `filesMoved` is true when its files are at the destination, false when they were verified back
 *   at their sources, and unset when the attempt never reached them
 */
async function moveVideo(item, target = {}) {
  try {
    await moveVideoFiles(item, target);
  } catch (err) {
    throw toUserFacing(err, item.youtubeId);
  }
}

async function moveVideoFiles(item, target) {
  const video = await loadVideo(item.videoId);
  if (!video || video.removed) throw itemError(REFUSALS.notInLibrary);
  const { show, showDir } = showOf(item, target);
  if (item.episode && (!show || !show.id || !showDir)) throw itemError(REFUSALS.noShow);

  // The episode names the show it is numbered and written into.
  const placed = item.episode ? { ...item, episode: { ...item.episode, show } } : item;
  const planned = await withStoredEpisode(placed, { show, showDir }, channelShowOf(item, target));
  const atOld = video.filePath === planned.oldVideoPath && video.audioFilePath === planned.oldAudioPath;
  const atNew = video.filePath === planned.newVideoPath && video.audioFilePath === planned.newAudioPath;
  // Another writer changed the row since the plan: nothing moved yet.
  if (!atOld && !atNew) throw itemError(ROW_CHANGED_MESSAGE);
  assertInsideDownloads(planned.files);

  await moveFiles(planned.files, new Set([planned.oldVideoPath, planned.oldAudioPath].filter(Boolean)), item.youtubeId);

  const mediaPath = planned.newVideoPath || planned.newAudioPath;
  try {
    const info = await videoInfoStore.readInfoOrFallback(video);
    const { episode } = planned;
    await sidecarWriter.writeVideoSidecars({
      videoPath: mediaPath,
      info,
      episode: episode
        ? { showTitle: episode.show.name, season: episode.season, episode: episode.episode, episodeTitle: episode.episodeTitle }
        : null,
      previousNfos: planned.nfoSources,
      downloadedAt: video.last_downloaded_at,
    });
    await removeOldNfos(planned.nfoSources, nfoPathOf(mediaPath));
    // The info.json goes before the row: should the process stop in between,
    // the retry still finds the row at its old path and finishes both.
    await videoInfoStore.rewriteActualPaths(item.youtubeId, new Map(planned.files.map((file) => [file.from, file.to])));
    await updateRow(video, planned);
  } catch (err) {
    throw movedButUnfinished(err, item.youtubeId);
  }
  try {
    await cleanupSources(planned, target.keepFolders);
  } catch (err) {
    logger.warn({ err, youtubeId: item.youtubeId }, 'Could not remove folders a moved video left behind');
  }
}

module.exports = {
  MOVE_ERROR_MESSAGES,
  ROW_CHANGED_MESSAGE,
  COULD_NOT_MOVE_MESSAGE,
  moveVideo,
};
