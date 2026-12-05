/**
 * Work after a channel's videos moved.
 *
 * While the lock is still held (files and folders), finishFiles:
 * - the show that received episodes gets its tvshow.nfo and art;
 * - a channel folder that received videos gets the channel art;
 * - channel and show folders the videos left are removed once they hold
 *   nothing but metadata and art;
 * - the channel .m3u is regenerated when the channel now saves to a Videos
 *   folder, and removed when it now saves to a TV shows folder.
 *
 * After the lock is released (servers and playlists, slow and network-bound),
 * finishServers:
 * - the __playlists__ .m3u files and media server playlists that hold a moved
 *   video are regenerated and synced again, and again 5 and 15 minutes later,
 *   once the servers have indexed the moved files;
 * - Plex refreshes the old and new folders' libraries; Jellyfin and Emby scan;
 * - the watch state restores are scheduled.
 */

const path = require('path');
const configModule = require('../configModule');
const plexModule = require('../plexModule');
const m3uGenerator = require('../m3uGenerator');
const playlistOutputRefresh = require('../playlistOutputRefresh');
const logger = require('../../logger');
const sidecarWriter = require('../sidecarWriter');
const serverRegistry = require('../mediaServers/serverRegistry');
const { cleanupEmptyChannelDirectory } = require('../filesystem/directoryManager');
const { cleanupOrphanShowFolder, resolveLibraryFolder } = require('../filesystem/showFolderCleanup');
const { LAYOUT_TV, LAYOUT_VIDEOS } = require('../tvShows/constants');

// Playlists are synced again once the servers have had time to index the
// moved files: a move that keeps file names (between two TV folders) first
// resolves to the stale item at the old path, which the server then drops.
const PLAYLIST_RESYNC_DELAYS_MS = [5 * 60 * 1000, 15 * 60 * 1000];

const PLEX_SERVER_TYPE = 'plex';
const UNREACHABLE_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH']);
// axios reports its own timeout as ECONNABORTED (ETIMEDOUT with clarifyTimeoutError).
const TIMEOUT_CODES = new Set(['ETIMEDOUT', 'ECONNABORTED']);
const SCAN_FAILURE = Object.freeze({
  unreachable: 'not reachable',
  timedOut: 'timed out',
  failed: 'request failed',
});

// The channel or show folder a path sits in: the first folder inside its
// library folder.
function rootFolderOf(filePath) {
  const located = resolveLibraryFolder(filePath, configModule.directoryPath);
  if (!located) return null;
  const first = path.relative(located.libraryRoot, filePath).split(path.sep)[0];
  return first ? path.join(located.libraryRoot, first) : null;
}

async function safely(label, context, action) {
  try {
    await action();
  } catch (err) {
    logger.warn({ err, ...context }, label);
  }
}

/**
 * @param {Object} params
 * @param {Array<Object>} params.items - The moved items (channelPlan items)
 * @param {Object} params.channel - channels row
 * @param {Object|null} [params.show] - tv_shows row of the channel's show, when it now saves to TV
 * @param {string|null} [params.showDir] - Its directory
 * @param {Object|null} [params.wholeMove] - Given once the move has nothing left, so what an earlier
 *   run or the part before a restart moved is finished too: { layout } the channel now saves to,
 *   { channelFolders } a move to Videos fills, { leftFolders } as [path, layout] pairs it empties
 * @returns {Promise<void>}
 */
async function finishFiles({ items, channel, show = null, showDir = null, wholeMove = null }) {
  const channelId = channel.channel_id;
  // The items of one plan share the layout the channel now saves to.
  const layouts = new Set(items.map((item) => item.layout));
  if (wholeMove) layouts.add(wholeMove.layout);
  if (show && showDir && layouts.has(LAYOUT_TV)) {
    await safely('Could not write the show metadata after a move', { showId: show.id }, () =>
      sidecarWriter.writeShowMetadata({ show, showDir, plot: channel.description || null }));
  }

  const channelFolders = new Set(wholeMove ? wholeMove.channelFolders : []);
  const leftFolders = new Map(wholeMove ? wholeMove.leftFolders : []);
  for (const item of items) {
    const destRoot = rootFolderOf(item.newVideoPath || item.newAudioPath);
    if (item.layout !== LAYOUT_TV && destRoot) channelFolders.add(destRoot);
    const sourceRoot = rootFolderOf(item.oldVideoPath || item.oldAudioPath);
    if (sourceRoot && sourceRoot !== destRoot) leftFolders.set(sourceRoot, item.fromLayout);
  }
  // A folder the move fills is never one it emptied.
  for (const filled of [...channelFolders, showDir]) leftFolders.delete(filled);
  for (const folderPath of channelFolders) {
    await safely('Could not write the channel art after a move', { folderPath },
      () => sidecarWriter.writeFolderArt({ channelId, folderPath }));
  }
  for (const [folderPath, layout] of leftFolders) {
    await safely('Could not remove a folder a move emptied', { folderPath }, async () => {
      if (layout === LAYOUT_TV) await cleanupOrphanShowFolder(folderPath);
      else await cleanupEmptyChannelDirectory(folderPath, configModule.directoryPath, { includeIgnorableFiles: true });
    });
  }

  if (layouts.has(LAYOUT_VIDEOS)) {
    if (channel.m3u_enabled) {
      await safely('Could not regenerate the channel .m3u after a move', { channelId },
        () => m3uGenerator.generateChannelM3U(channelId));
    }
  } else if (layouts.has(LAYOUT_TV)) {
    await safely('Could not remove the channel .m3u after a move', { channelId },
      () => m3uGenerator.deleteChannelM3U(channelId));
  }
}

async function refreshPlaylists(youtubeIds) {
  await safely('Could not refresh the playlists of moved videos', {},
    () => playlistOutputRefresh.refreshForVideos(youtubeIds));
}

function schedulePlaylistResyncs(youtubeIds, { delaysMs = PLAYLIST_RESYNC_DELAYS_MS, schedule = setTimeout } = {}) {
  if (youtubeIds.length === 0) return;
  for (const delay of delaysMs) {
    const timer = schedule(() => {
      refreshPlaylists(youtubeIds).catch((err) => {
        logger.error({ err }, 'Could not re-sync playlists after a move');
      });
    }, delay);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }
}

// The reason shown beside a scan request that did not go through, in plain
// words: an error's own message names the server's address as the container
// sees it, or its URL with the token.
function scanFailureReason(err) {
  const status = err && err.response && err.response.status;
  if (status) return `HTTP ${status}`;
  const code = err && err.code;
  if (code && code === plexModule.REFRESH_SKIPPED_CODE) return err.message;
  if (UNREACHABLE_CODES.has(code)) return SCAN_FAILURE.unreachable;
  if (TIMEOUT_CODES.has(code)) return SCAN_FAILURE.timedOut;
  return SCAN_FAILURE.failed;
}

async function requestScan(adapter, libraryFolders) {
  try {
    if (adapter.serverType === PLEX_SERVER_TYPE) {
      await plexModule.refreshLibrariesForSubfolders(libraryFolders.map((folder) => folder || null), { strict: true });
    } else {
      await adapter.triggerLibraryScan(null, { strict: true });
    }
    return { serverType: adapter.serverType, ok: true, error: null };
  } catch (err) {
    const reason = scanFailureReason(err);
    // Not the error itself: an HTTP error carries the request, token included.
    logger.warn({ serverType: adapter.serverType, reason }, 'Could not ask a media server to scan after a move');
    return { serverType: adapter.serverType, ok: false, error: reason };
  }
}

async function scanLibraries(libraryFolders) {
  if (libraryFolders.length === 0) return [];
  let adapters;
  try {
    adapters = serverRegistry.getEnabledAdapters(configModule.getConfig());
  } catch (err) {
    logger.warn({ err }, 'Could not list the media servers to scan after a move');
    return [];
  }
  const scans = [];
  for (const adapter of adapters) {
    scans.push(await requestScan(adapter, libraryFolders));
  }
  return scans;
}

/**
 * @param {Object} params
 * @param {string[]} params.youtubeIds - The moved videos
 * @param {Iterable<string>} params.libraryFolders - The old and new library folders ('' = the main folder)
 * @param {() => (void|Promise<void>)} params.scheduleRestores - Schedules the watch state restores;
 *   called last, whatever failed before
 * @param {Object} [params.resync] - schedulePlaylistResyncs options (tests)
 * @returns {Promise<Array<{serverType: string, ok: boolean, error: string|null}>>} One entry per
 *   connected server: whether its scan request went through
 */
async function finishServers({ youtubeIds, libraryFolders, scheduleRestores, resync }) {
  let scans = [];
  try {
    await refreshPlaylists(youtubeIds);
    schedulePlaylistResyncs(youtubeIds, resync);
    scans = await scanLibraries([...new Set(libraryFolders)]);
  } finally {
    // Pushes whatever restores are pending, this move's or an earlier one's.
    await safely('Could not schedule the watch state restores after a move', {}, () => scheduleRestores());
  }
  return scans;
}

module.exports = {
  PLAYLIST_RESYNC_DELAYS_MS,
  finishFiles,
  finishServers,
  rootFolderOf,
};
