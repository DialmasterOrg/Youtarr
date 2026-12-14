/**
 * Work after a channel's videos moved.
 *
 * While the lock is still held (files and folders), finishFiles:
 * - each show that received episodes gets its tvshow.nfo and art (after a
 *   title show move, every active title show of the channel: a new name or
 *   season name changes no file);
 * - a channel folder that received videos gets the channel art;
 * - channel and show folders the videos left are removed once they hold
 *   nothing but metadata and art;
 * - the channel .m3u is regenerated when the channel now saves to a Videos
 *   folder, and removed when it now saves to a TV shows folder.
 *
 * After the lock is released (servers and playlists, slow and network-bound),
 * finishServers, in this order:
 * - Plex refreshes the old and new folders' libraries; Jellyfin and Emby scan;
 *   the results go to onScans, so the move's result shows them at once;
 * - the watch state restores are scheduled;
 * - the __playlists__ .m3u files and media server playlists that hold a moved
 *   video are regenerated and synced again, and again 5 and 15 minutes later,
 *   once the servers have indexed the moved files.
 * The scans go first: a playlist sync polls the servers for the moved files,
 * which they do not list before they are asked to scan, and the results and
 * restores need nothing from the playlists.
 */

const path = require('path');
const TvShow = require('../../models/tvshow');
const configModule = require('../configModule');
const m3uGenerator = require('../m3uGenerator');
const playlistOutputRefresh = require('../playlistOutputRefresh');
const logger = require('../../logger');
const sidecarWriter = require('../sidecarWriter');
const serverRegistry = require('../mediaServers/serverRegistry');
const libraryScanRequest = require('../mediaServers/libraryScanRequest');
const { cleanupEmptyChannelDirectory } = require('../filesystem/directoryManager');
const { cleanupOrphanShowFolder, resolveLibraryFolder } = require('../filesystem/showFolderCleanup');
const { showDirectory } = require('../tvShows/channelFolders');
const { LAYOUT_TV, LAYOUT_VIDEOS, KIND_TITLE_SHOW } = require('../tvShows/constants');

// Playlists are synced again once the servers have had time to index the
// moved files: a move that keeps file names (between two TV folders) first
// resolves to the stale item at the old path, which the server then drops.
const PLAYLIST_RESYNC_DELAYS_MS = [5 * 60 * 1000, 15 * 60 * 1000];
const SCAN_REQUESTED_BY = 'move';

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

// The title shows whose metadata a move rewrites: those that received
// episodes, or every active one of the channel.
async function titleShowsToWrite(items, channelId, allTitleShows) {
  const receiving = new Set(items
    .filter((item) => item.episode && item.episode.titleNumbered && item.episode.show)
    .map((item) => item.episode.show.id));
  if (!allTitleShows && receiving.size === 0) return [];
  const where = allTitleShows
    ? { channel_id: channelId, kind: KIND_TITLE_SHOW, retired_at: null }
    : { id: [...receiving] };
  return TvShow.findAll({ where });
}

async function writeTitleShows(items, channelId, allTitleShows) {
  let shows = [];
  await safely('Could not read the title shows to write after a move', { channelId }, async () => {
    shows = await titleShowsToWrite(items, channelId, allTitleShows);
  });
  for (const titleShow of shows) {
    await safely('Could not write the show metadata after a move', { showId: titleShow.id }, () =>
      sidecarWriter.writeShowMetadata({ show: titleShow, showDir: showDirectory(titleShow) }));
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
 * @param {boolean} [params.allTitleShows] - A title show move: every active title show of the channel
 *   is written, not only those that received episodes
 * @param {string[]} [params.keepFolders] - Folders never cleaned, though items left them: another
 *   channel's show folder now
 * @returns {Promise<void>}
 */
async function finishFiles({
  items, channel, show = null, showDir = null, wholeMove = null, allTitleShows = false, keepFolders = [],
}) {
  const channelId = channel.channel_id;
  // The items of one plan share the layout the channel now saves to.
  const layouts = new Set(items.map((item) => item.layout));
  if (wholeMove) layouts.add(wholeMove.layout);
  if (show && showDir && layouts.has(LAYOUT_TV)) {
    await safely('Could not write the show metadata after a move', { showId: show.id }, () =>
      sidecarWriter.writeShowMetadata({ show, showDir, plot: channel.description || null }));
  }
  await writeTitleShows(items, channelId, allTitleShows);

  const channelFolders = new Set(wholeMove ? wholeMove.channelFolders : []);
  const leftFolders = new Map(wholeMove ? wholeMove.leftFolders : []);
  const showFolders = new Set([showDir]);
  for (const item of items) {
    const destRoot = rootFolderOf(item.newVideoPath || item.newAudioPath);
    if (item.layout !== LAYOUT_TV && destRoot) channelFolders.add(destRoot);
    if (item.layout === LAYOUT_TV && destRoot) showFolders.add(destRoot);
    const sourceRoot = rootFolderOf(item.oldVideoPath || item.oldAudioPath);
    if (sourceRoot && sourceRoot !== destRoot) leftFolders.set(sourceRoot, item.fromLayout);
  }
  // A folder the move fills is never one it emptied.
  // Nor one another channel's show now has (keepFolders).
  for (const filled of [...channelFolders, ...showFolders, ...keepFolders]) leftFolders.delete(filled);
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
    scans.push(await libraryScanRequest.requestScan(adapter, libraryFolders, { requestedBy: SCAN_REQUESTED_BY }));
  }
  return scans;
}

/**
 * @param {Object} params
 * @param {string[]} params.youtubeIds - The moved videos
 * @param {Iterable<string>} params.libraryFolders - The old and new library folders ('' = the main folder)
 * @param {(scans: Array<{serverType: string, ok: boolean, error: string|null}>) => (void|Promise<void>)} params.onScans
 *   - Gets one entry per connected server (whether its scan request went through; [] when the
 *   servers cannot be listed), once, before the playlists are refreshed
 * @param {() => (void|Promise<void>)} params.scheduleRestores - Schedules the watch state restores;
 *   called whatever failed before, before the playlists are refreshed
 * @param {Object} [params.resync] - schedulePlaylistResyncs options (tests)
 * @returns {Promise<void>} Never rejects
 */
async function finishServers({ youtubeIds, libraryFolders, onScans, scheduleRestores, resync }) {
  let scans = [];
  await safely('Could not ask the media servers to scan after a move', {}, async () => {
    scans = await scanLibraries([...new Set(libraryFolders)]);
  });
  await safely('Could not hand over the scan requests of a move', {}, () => onScans(scans));
  // Pushes whatever restores are pending, this move's or an earlier one's.
  await safely('Could not schedule the watch state restores after a move', {}, () => scheduleRestores());
  await refreshPlaylists(youtubeIds);
  schedulePlaylistResyncs(youtubeIds, resync);
}

module.exports = {
  PLAYLIST_RESYNC_DELAYS_MS,
  finishFiles,
  finishServers,
  rootFolderOf,
};
