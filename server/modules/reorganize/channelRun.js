/**
 * A channel's move: the review of what switching the channel's folder moves,
 * the save of the switch, and the run that then moves its downloaded videos
 * to where the saved settings say they belong. The run reconciles to the
 * saved settings, so a retry or a resumed run is the same run without the save.
 *
 * A channel with title shows is planned with their rows: the caller hands in
 * titlesOf (titleRun.titlesOf), which this module does not require, so the
 * two never require each other.
 */

const path = require('path');
const { Op } = require('sequelize');
const Channel = require('../../models/channel');
const TvShow = require('../../models/tvshow');
const VideoClassification = require('../../models/videoclassification');
const VideoWatchStatus = require('../../models/videowatchstatus');
const configModule = require('../configModule');
const logger = require('../../logger');
const serverRegistry = require('../mediaServers/serverRegistry');
const watchStatusHolds = require('../mediaServers/watchStatusHolds');
const { validateSubFolderName } = require('../filesystem/subfolderValidation');
const { buildChannelPath } = require('../filesystem/pathBuilder');
const { resolveLibraryFolder } = require('../filesystem/showFolderCleanup');
const { POSTER_FILE, BACKDROP_FILE } = require('../sidecarWriter');
const { LAYOUT_TV, LAYOUT_VIDEOS, STATUS, isMp3Format } = require('../tvShows/constants');
const { folderNameKey } = require('../tvShows/showFolderNames');
const { TV_SHOW_NFO_NAME } = require('../tvShows/tvNfo');
const channelLayout = require('../tvShows/channelLayout');
const { channelFolderProblem } = require('../tvShows/folderChoice');
const { showDirectory } = require('../tvShows/channelFolders');
const showStore = require('../tvShows/showStore');
const titleShowStore = require('../tvShows/titleShowStore');
const routing = require('../tvShows/routing');
const runStore = require('./runStore');
const { planChannel, scopeOf, titleEpisodesInPlace } = require('./channelPlan');
const { isInside, pathsInDownloads, statFile } = require('./planFiles');
const { moveVideo } = require('./videoMover');
const { relocateDirectory, rebaseRows } = require('./relocate');
const { finishFiles } = require('./followUp');
const {
  KIND_CHANNEL, KIND_TITLE_SHOWS, PREVIEW_ITEM_LIMIT, PROBLEM, PROBLEM_REASONS,
} = require('./constants');

const PLEX_SERVER_TYPE = 'plex';
const RESTORES_PUSH = 'push';
const RESTORES_KEPT = 'kept';
const CHANNEL_GONE_MESSAGE = 'The channel is no longer in Youtarr.';
// The show folder files Youtarr writes itself: dropped from a show folder
// merged into one that already has them, so the old folder does not stay.
const SHOW_FOLDER_FILES = Object.freeze([TV_SHOW_NFO_NAME, POSTER_FILE, BACKDROP_FILE]);

// An error a route answers with its status (and code, when it has one).
function requestError(message, status, code = null) {
  return Object.assign(new Error(message), { status }, code ? { code } : {});
}

const channelNameOf = (channel) => channel.title || channel.uploader || channel.folder_name || channel.channel_id;
const firstPathOf = (video) => pathsInDownloads(video)[0];
const relativeToDownloads = (filePath) => (filePath ? path.relative(configModule.directoryPath, filePath) : null);
const asVideos = (rows) => rows.map((row) => ({ id: row.videoId ?? row.id, youtubeId: row.youtubeId }));
// A channel without title shows; callers that plan title shows pass titleRun.titlesOf.
const noTitles = async () => null;
const plainOf = (channel) => (typeof channel.get === 'function' ? channel.get({ plain: true }) : channel);

// The plan of the channel saving to subFolder, with its title show rows when
// it saves to a TV shows folder. titlesFor gets the channel as it will be saved.
async function planWithTitles({ channel, subFolder, titlesOf, titlesFor = channel }) {
  const titles = destinationFolderOf(subFolder).layout === LAYOUT_TV ? await titlesOf(titlesFor) : null;
  return planChannel(titles ? { channel, subFolder, titles } : { channel, subFolder });
}

/**
 * The folder a new download of the channel would get with this sub_folder:
 * the TV shows folder, or the Videos folder ('' = the main folder).
 * @param {string|null} subFolder
 * @returns {{layout: string, libraryFolder: string}}
 */
function destinationFolderOf(subFolder) {
  const destination = routing.resolveDestination({
    channelRecord: { sub_folder: subFolder, enabled: true },
    globalDefault: configModule.getDefaultSubfolder(),
  });
  if (destination.layout === LAYOUT_TV) return { layout: LAYOUT_TV, libraryFolder: destination.libraryFolder };
  return { layout: LAYOUT_VIDEOS, libraryFolder: destination.subfolder || '' };
}

function checkedSubFolder(value) {
  if (value !== null && typeof value !== 'string') throw requestError('subFolder must be a string or null', 400);
  const validation = validateSubFolderName(value);
  if (!validation.valid) throw requestError(validation.error, 400);
  const trimmed = value && value.trim() ? value.trim() : null;
  const problem = channelFolderProblem(trimmed);
  if (problem) throw requestError(problem, 400);
  return trimmed;
}

/**
 * The channel a change names and the sub_folder value it saves.
 * @param {Object} change - { channelId, layout, folder? } or { channelId, subFolder }
 * @returns {Promise<{channel: Object, subFolder: string|null}>} Throws 400 or 404 (err.status)
 */
async function resolveChannelChange(change) {
  const { channelId } = change;
  if (typeof channelId !== 'string' || channelId.trim() === '') throw requestError('channelId is required', 400);
  const channel = await Channel.findOne({ where: { channel_id: channelId } });
  if (!channel) throw requestError('Channel not found', 404);
  const subFolder = Object.prototype.hasOwnProperty.call(change, 'subFolder')
    ? checkedSubFolder(change.subFolder)
    : await channelLayout.resolveLayoutTarget({ channel, layout: change.layout, folder: change.folder });
  if (destinationFolderOf(subFolder).layout === LAYOUT_TV && isMp3Format(channel.audio_format)) {
    throw requestError(channelLayout.MESSAGES.mp3, 400);
  }
  return { channel, subFolder };
}

/**
 * Watched or in-progress videos among videoIds whose state a move would hold,
 * per connected server.
 * @param {number[]} videoIds - Videos.id values
 * @param {Object} [options]
 * @param {boolean} [options.mainFolder] - Plex keeps watch state through a main folder move
 * @returns {Promise<Array<{serverType: string, videos: number, users: number, restores: 'push'|'kept'}>>}
 */
async function previewWatchState(videoIds, { mainFolder = false } = {}) {
  if (videoIds.length === 0) return [];
  const servers = new Set(serverRegistry.getEnabledAdapters(configModule.getConfig()).map((adapter) => adapter.serverType));
  if (servers.size === 0) return [];
  const rows = await VideoWatchStatus.findAll({
    where: { video_id: videoIds, [Op.or]: [{ played: true }, { position_ms: { [Op.gt]: 0 } }] },
    attributes: ['video_id', 'server_type', 'server_user_id', 'played', 'position_ms'],
    raw: true,
  });
  const byServer = new Map();
  for (const row of rows) {
    if (!servers.has(row.server_type) || !watchStatusHolds.isHoldable(row)) continue;
    if (!byServer.has(row.server_type)) byServer.set(row.server_type, { videos: new Set(), users: new Set() });
    byServer.get(row.server_type).videos.add(row.video_id);
    byServer.get(row.server_type).users.add(String(row.server_user_id));
  }
  return [...byServer.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([serverType, { videos, users }]) => ({
      serverType,
      videos: videos.size,
      users: users.size,
      restores: mainFolder && serverType === PLEX_SERVER_TYPE ? RESTORES_KEPT : RESTORES_PUSH,
    }));
}

function previewItem(item) {
  return {
    youtubeId: item.youtubeId,
    title: item.title,
    from: relativeToDownloads(item.oldVideoPath || item.oldAudioPath),
    to: relativeToDownloads(item.newVideoPath || item.newAudioPath),
    episode: item.episode ? item.episode.code : null,
    flags: [...item.flags],
  };
}

function previewProblem(problem) {
  return {
    youtubeId: problem.youtubeId,
    title: problem.title,
    problem: problem.problem,
    detail: problem.detail ? relativeToDownloads(problem.detail) : null,
  };
}

// The title shows that receive videos in a plan to a TV shows folder, in the
// shows' order (the counts plan.titleShows holds; they add up to totals.toShows).
function showsReceiving(plan, titles) {
  if (!titles) return [];
  const received = new Map();
  for (const item of plan.items) {
    if (!item.episode || !item.episode.titleNumbered) continue;
    received.set(item.episode.show.key, (received.get(item.episode.show.key) || 0) + 1);
  }
  return titles.shows
    .filter((show) => show.active && received.has(show.key))
    .map((show) => ({ name: show.name, items: received.get(show.key) }));
}

// The channel's active title shows with episodes among the videos a move to a
// Videos folder moves (their rows stay: the shows apply again when the
// channel is a TV show again). Reviews only: a run reads no title show.
async function showsLeaving(channelId, items) {
  const shows = await titleShowStore.listTitleShows(channelId);
  if (shows.length === 0 || items.length === 0) return [];
  const rows = await VideoClassification.findAll({
    where: { youtube_id: items.map((item) => item.youtubeId) },
    attributes: ['youtube_id', 'show_id', 'status'],
  });
  const episodes = new Map();
  for (const row of rows) {
    if (row.status !== STATUS.ASSIGNED && row.status !== STATUS.PENDING_NUMBER) continue;
    episodes.set(row.show_id, (episodes.get(row.show_id) || 0) + 1);
  }
  return shows.filter((show) => episodes.has(show.id)).map((show) => ({ name: show.name, items: episodes.get(show.id) }));
}

/**
 * What switching the channel moves, from its row before the save.
 * @param {Object} change - A channel change (see resolveChannelChange)
 * @param {Object} [options]
 * @param {function(Object): Promise<Object|null>} [options.titlesOf] - titleRun.titlesOf
 * @returns {Promise<Object>} Preview (blocked: null; the runner sets it); its titleShows
 *   ([{ name, items }]) are the channel's shows the moving videos go into (to a TV shows folder)
 *   or are episodes of (to a Videos folder)
 */
async function previewChannel(change, { titlesOf = noTitles } = {}) {
  const { channel, subFolder } = await resolveChannelChange(change);
  const toTv = destinationFolderOf(subFolder).layout === LAYOUT_TV;
  // Title shows follow the channel into the folder it is about to save (nothing is written here).
  const titles = toTv ? await titlesOf({ ...plainOf(channel), sub_folder: subFolder }) : null;
  const plan = await planChannel(titles ? { channel, subFolder, titles } : { channel, subFolder });
  const titleShows = toTv ? showsReceiving(plan, titles) : await showsLeaving(channel.channel_id, plan.items);
  const folderMove = plan.showFolderMove;
  const movingIds = new Set(plan.items.map((item) => item.videoId));
  if (folderMove) {
    for (const video of await scopeOf(channel.channel_id)) {
      if (isInside(folderMove.from, firstPathOf(video))) movingIds.add(video.id);
    }
  }
  return {
    kind: KIND_CHANNEL,
    label: plan.channelName,
    needed: plan.items.length > 0 || Boolean(folderMove),
    change: { kind: KIND_CHANNEL, channelId: channel.channel_id, subFolder },
    channel: {
      channelId: channel.channel_id,
      name: plan.channelName,
      from: plan.from,
      to: plan.to,
      show: plan.show,
      showFolderMove: folderMove
        ? { from: relativeToDownloads(folderMove.from), to: relativeToDownloads(folderMove.to), videos: folderMove.videos }
        : null,
    },
    titleShows,
    totals: {
      ...plan.totals,
      moving: plan.items.length,
      unchanged: plan.unchanged,
      problems: new Set(plan.problems.map((problem) => problem.youtubeId)).size,
    },
    items: plan.items.slice(0, PREVIEW_ITEM_LIMIT).map(previewItem),
    itemsMore: Math.max(0, plan.items.length - PREVIEW_ITEM_LIMIT),
    problems: plan.problems.slice(0, PREVIEW_ITEM_LIMIT).map(previewProblem),
    problemsMore: Math.max(0, plan.problems.length - PREVIEW_ITEM_LIMIT),
    watchState: await previewWatchState([...movingIds]),
    blocked: null,
  };
}

// Whether another channel's show row (any kind, retired or not: a retired
// row keeps its folder reserved too) now holds the place: once the channel's
// show left it, a show of another channel can be given it and download into it.
async function heldByAnotherChannel(channelId, { libraryFolder, folderName }) {
  const rows = await TvShow.findAll({
    where: { library_folder: libraryFolder || '', channel_id: { [Op.ne]: channelId } },
    attributes: ['id', 'folder_name'],
    raw: true,
  });
  const key = folderNameKey(libraryFolder, folderName);
  return rows.some((row) => folderNameKey(libraryFolder, row.folder_name) === key);
}

// The show folder still at the place the run remembered, when the show now
// lives elsewhere (a TV channel switched to another TV shows folder):
// `leftBehind` while it is still the channel's, `taken` once another
// channel's show has that place (the run then neither moves nor cleans it).
async function showFolderLeftBehind(showFrom, show) {
  const none = { leftBehind: null, taken: null };
  if (!showFrom || !show) return none;
  if (folderNameKey(showFrom.libraryFolder, showFrom.folderName) === folderNameKey(show.library_folder, show.folder_name)) {
    return none;
  }
  const dir = showDirectory({ library_folder: showFrom.libraryFolder, folder_name: showFrom.folderName });
  const stat = await statFile(dir);
  if (!stat || !stat.isDirectory()) return none;
  if (await heldByAnotherChannel(show.channel_id, showFrom)) {
    logger.info({ channelId: show.channel_id, showFrom },
      'Another channel\'s show now has the folder this show moved from; its videos move one by one');
    return { leftBehind: null, taken: dir };
  }
  return { leftBehind: dir, taken: null };
}

// Move the show folder as it is; the moves that happened, also when it
// stopped part way or moved nothing. The videos left behind are planned and
// moved one by one afterwards.
async function relocateShowFolder(from, to) {
  try {
    return (await relocateDirectory({ from, to, droppable: [...SHOW_FOLDER_FILES] })).moves;
  } catch (err) {
    logger.error({ err, from, to }, 'Could not move a show folder; its videos left behind move one by one');
    return err.relocated ? err.relocated.moves : [];
  }
}

const isAtOrInside = (dir, target) => target === dir || isInside(dir, target);

function libraryFoldersOf(movedItems, relocated, showFrom, show) {
  const folders = new Set();
  for (const item of movedItems) {
    for (const filePath of [item.oldVideoPath || item.oldAudioPath, item.newVideoPath || item.newAudioPath]) {
      const located = resolveLibraryFolder(filePath, configModule.directoryPath);
      if (located) folders.add(located.libraryFolder);
    }
  }
  if (relocated.length > 0) {
    folders.add(showFrom.libraryFolder || '');
    folders.add(show.library_folder || '');
  }
  return [...folders];
}

// The folders of the whole move, from the saved channel and where the run
// recorded it came from: the channel folder a move to Videos fills and the
// channel or show folder it empties. A channel folder is named only from a
// stored folder name.
function wholeMoveFolders(saved, { from = null, showFrom = null }) {
  const to = destinationFolderOf(saved.sub_folder);
  const channelFolderIn = (libraryFolder) => {
    if (!saved.folder_name) return null;
    try {
      return buildChannelPath(configModule.directoryPath, libraryFolder || null, saved.folder_name);
    } catch (err) {
      return null;
    }
  };
  const filled = to.layout === LAYOUT_VIDEOS ? channelFolderIn(to.libraryFolder) : null;
  let left = null;
  if (from && from.layout === LAYOUT_TV && showFrom) {
    left = [showDirectory({ library_folder: showFrom.libraryFolder, folder_name: showFrom.folderName }), LAYOUT_TV];
  } else if (from && from.layout === LAYOUT_VIDEOS && channelFolderIn(from.libraryFolder)) {
    left = [channelFolderIn(from.libraryFolder), LAYOUT_VIDEOS];
  }
  return { layout: to.layout, channelFolders: filled ? [filled] : [], leftFolders: left ? [left] : [] };
}

// The videos a plan cannot move (a problem and no item), each once with its
// first problem. They count as not moved, so the run never reads complete
// over them and Retry stays reachable. Not a video none of whose files is
// left: a Retry has nothing to move, and the next rescan marks it missing.
function unmovableOf(plan) {
  const planned = new Set(plan.items.map((item) => item.videoId));
  const unmovable = new Map();
  for (const problem of plan.problems) {
    if (problem.problem === PROBLEM.MISSING || planned.has(problem.videoId) || unmovable.has(problem.videoId)) continue;
    unmovable.set(problem.videoId, problem);
  }
  return [...unmovable.values()];
}

async function releaseUnmoved(runId, heldIds, movedIds) {
  const unmoved = heldIds.filter((videoId) => !movedIds.has(videoId));
  if (unmoved.length === 0) return;
  try {
    await watchStatusHolds.releaseUnmovedHolds({ runId, videoIds: unmoved });
  } catch (err) {
    logger.warn({ err, runId }, 'Could not release the watch state holds of videos that did not move');
  }
}

/**
 * Store where the channel's show is (detail.showFrom), then save the channel's
 * folder. Runs before a new channel run answers; a retry or a resumed run
 * saves nothing and moves the show folder from the place stored here.
 * @param {Object} params
 * @param {Object} params.run - reorganize_runs row
 * @param {Object} params.channel - channels row
 * @param {string|null} params.subFolder - The sub_folder value to save
 * @param {function(string|null): Promise<void>} params.saveSettings - Saves the sub_folder value
 * @returns {Promise<void>} Rejects with the save's error
 */
async function saveChannelFolder({ run, channel, subFolder, saveSettings }) {
  const before = await showStore.findChannelShow(channel.channel_id);
  const showFrom = before ? { libraryFolder: before.library_folder || '', folderName: before.folder_name } : null;
  await runStore.mergeDetail(run, { showFrom });
  await saveSettings(subFolder);
}

/**
 * Move the channel's downloaded videos to where its saved settings say they
 * belong; one failure never stops the others.
 *
 * @param {Object} params
 * @param {Object} params.run - reorganize_runs row (its detail.showFrom says where the show was)
 * @param {Object} params.channel - channels row
 * @param {function(Object): Promise<void>} [params.onProgress] - Called with { total, moved, failed }
 * @param {function(number[]): Promise<void>} [params.holdWatchState] - Holds the watch state of
 *   videos about to move; called before any file moves
 * @param {function(Array<{id: number, youtubeId: string}>): void} [params.coverVideos] - Widens the lock
 * @param {function(Object): Promise<Object|null>} [params.titlesOf] - titleRun.titlesOf
 * @returns {Promise<{total: number, moved: number, failed: number, failures: Array<Object>,
 *   youtubeIds: string[], libraryFolders: string[]}>} A thrown error carries `runProgress` (the same
 *   fields as far as the run came, plus `counted`: the videos already counted moved or failed, and
 *   `planned`: whether the counts cover the whole plan)
 */
async function runChannel({
  run, channel, onProgress = async () => {}, holdWatchState = async () => {}, coverVideos = () => {}, titlesOf = noTitles,
}) {
  const channelId = channel.channel_id;
  const detail = runStore.detailOf(run);
  const { showFrom = null } = detail;
  const saved = await Channel.findOne({ where: { channel_id: channelId } });
  if (!saved) throw requestError(CHANNEL_GONE_MESSAGE, 404);
  const toTv = destinationFolderOf(saved.sub_folder).layout === LAYOUT_TV;
  const show = toTv ? await showStore.findChannelShow(channelId) : null;
  const showDir = show ? showDirectory(show) : null;
  const { leftBehind, taken } = await showFolderLeftBehind(showFrom, show);
  // Planned once: a show folder that moves as a whole changes no title row.
  const titles = toTv ? await titlesOf(saved) : null;
  const planSaved = () => planChannel(titles
    ? { channel: saved, subFolder: saved.sub_folder, titles }
    : { channel: saved, subFolder: saved.sub_folder });

  let plan = null;
  let relocating = [];
  let held;
  if (leftBehind) {
    const scope = await scopeOf(channelId);
    relocating = scope.filter((video) => isInside(leftBehind, firstPathOf(video)));
    // Holds only for what moves: a title episode already in place keeps its
    // place, and releasing its hold would end an earlier run's pending restore.
    // A title episode whose file sits in the channel show's new folder moves.
    const places = titles ? await titleEpisodesInPlace(channelId, scope, titles) : null;
    held = asVideos(scope.filter((video) => {
      if (places && places.inPlace.has(video.id)) return false;
      return !isInside(showDir, firstPathOf(video)) || Boolean(places && places.moving.has(video.id));
    }));
  } else {
    plan = await planSaved();
    held = asVideos(plan.items);
  }
  const heldIds = held.map((video) => video.id);

  // Until the plan counts them, the videos this run holds are what it moves.
  const counts = { total: leftBehind ? heldIds.length : 0, moved: 0, failed: 0 };
  const failures = [];
  // Videos whose files are at their new place: their holds stay.
  const movedIds = new Set();
  const movedItems = [];
  const attemptedIds = [];
  // The show folder's videos the folder move moved: `relocated` once their
  // rows followed (moved), `unrebased` until then (failed: Retry finishes them).
  let relocated = [];
  let unrebased = [];
  // Those that moved with the folder and that the plan then cannot finish (failed).
  let stuck = [];
  // Whether the counts cover the whole plan, or only what came before it.
  let planned = false;
  const sofar = () => {
    const folderVideos = [...relocated, ...unrebased, ...stuck];
    return {
      counted: [...folderVideos.map((video) => video.id), ...attemptedIds],
      planned,
      youtubeIds: [...movedItems.map((item) => item.youtubeId), ...folderVideos.map((video) => video.youtubeId)],
      libraryFolders: libraryFoldersOf(movedItems, folderVideos, showFrom, show),
    };
  };
  try {
    // Covered before the watch state step, which can sync for minutes.
    coverVideos(held);
    await holdWatchState(heldIds);
    if (leftBehind) {
      await onProgress({ ...counts });
      const moves = await relocateShowFolder(leftBehind, showDir);
      const byMove = moves.map((move) => ({
        move, videos: relocating.filter((video) => isAtOrInside(move.from, firstPathOf(video))),
      }));
      unrebased = [...new Map(byMove.flatMap(({ videos }) => videos).map((video) => [video.id, video])).values()];
      unrebased.forEach((video) => movedIds.add(video.id));
      counts.failed = unrebased.length;
      for (const { move, videos } of byMove) {
        await rebaseRows({ fromPath: move.from, toPath: move.to });
        const rebased = new Set(videos.map((video) => video.id));
        relocated.push(...unrebased.filter((video) => rebased.has(video.id)));
        unrebased = unrebased.filter((video) => !rebased.has(video.id));
        Object.assign(counts, { moved: relocated.length, failed: unrebased.length });
      }
      plan = await planSaved();
      coverVideos(asVideos(plan.items));
    }
    const { items } = plan;
    const notRelocated = new Set([...items.map((item) => item.videoId), ...plan.problems.map((problem) => problem.videoId)]);
    const unmovable = unmovableOf(plan);
    const unmovableIds = new Set(unmovable.map((problem) => problem.videoId));
    stuck = relocated.filter((video) => unmovableIds.has(video.id));
    relocated = relocated.filter((video) => !notRelocated.has(video.id));
    // A stuck video's files did move with the folder: its hold stays.
    notRelocated.forEach((videoId) => {
      if (!unmovableIds.has(videoId)) movedIds.delete(videoId);
    });
    for (const { youtubeId, title, problem } of unmovable) {
      failures.push({ youtubeId, title: title || null, reason: PROBLEM_REASONS[problem] });
      logger.warn({ runId: run.id, youtubeId, problem }, 'A video cannot move');
    }
    Object.assign(counts, {
      total: relocated.length + items.length + unmovable.length, moved: relocated.length, failed: unmovable.length,
    });
    planned = true;
    await onProgress({ ...counts });

    for (const item of items) {
      attemptedIds.push(item.videoId);
      try {
        await moveVideo(item, taken ? { show, showDir, keepFolders: [taken] } : { show, showDir });
        movedItems.push(item);
        counts.moved += 1;
      } catch (err) {
        // At the destination but not finished: its settings and hold stay, and a retry finishes it.
        if (err.filesMoved === true) movedItems.push(item);
        counts.failed += 1;
        failures.push({ youtubeId: item.youtubeId, title: item.title || null, reason: err.message });
        logger.warn({ err, runId: run.id, youtubeId: item.youtubeId, filesMoved: err.filesMoved }, 'A video did not move');
      }
      movedItems.forEach((moved) => movedIds.add(moved.videoId));
      await onProgress({ ...counts });
    }

    // With nothing left, the folders of the whole move are finished too: an
    // earlier run or the part before a restart may have moved the rest.
    // A title show move saved its show and season names already, so their NFO
    // files are written whatever did not move.
    const nothingLeft = counts.failed === 0;
    if (movedItems.length > 0 || nothingLeft || run.kind === KIND_TITLE_SHOWS) {
      try {
        await finishFiles({
          items: movedItems,
          channel: saved,
          show,
          showDir,
          // Another channel's show folder is neither the move's nor one it emptied.
          wholeMove: nothingLeft ? wholeMoveFolders(saved, taken ? { ...detail, showFrom: null } : detail) : null,
          ...(taken ? { keepFolders: [taken] } : {}),
          // A title show move renames shows and seasons without moving a file.
          ...(run.kind === KIND_TITLE_SHOWS ? { allTitleShows: true } : {}),
        });
      } catch (err) {
        logger.warn({ err, runId: run.id, channelId }, 'Could not finish the folders and metadata after a move');
      }
    }
    const { youtubeIds, libraryFolders } = sofar();
    return { ...counts, failures, youtubeIds, libraryFolders };
  } catch (err) {
    err.runProgress = { ...counts, failures, ...sofar() };
    throw err;
  } finally {
    await releaseUnmoved(run.id, heldIds, movedIds);
  }
}

/**
 * What a channel's move may have moved before a restart, for the scans and
 * playlist refreshes a resumed run asks for: the channel's downloaded videos,
 * and the folders the move goes between as the run recorded them.
 * @param {Object} run - reorganize_runs row
 * @param {string} channelId
 * @returns {Promise<{youtubeIds: string[], libraryFolders: string[]}>} ('' = the main folder)
 */
async function movedByChannelMove(run, channelId) {
  const { from, to, showFrom } = runStore.detailOf(run);
  const libraryFolders = [from, to, showFrom]
    .filter((place) => place && typeof place.libraryFolder === 'string')
    .map((place) => place.libraryFolder);
  const youtubeIds = (await scopeOf(channelId)).map((video) => video.youtubeId);
  return { youtubeIds, libraryFolders: [...new Set(libraryFolders)] };
}

/**
 * The videos of a channel still to move to where its saved settings say they
 * belong (Videos.id): the plan's items, or every downloaded video of the
 * channel when the plan cannot be made or the channel's row is gone. The
 * videos the plan cannot move are left too, but named apart: where their
 * files are is not known, so their watch state holds are not released.
 * @param {string} channelId
 * @param {Object} [options]
 * @param {function(Object): Promise<Object|null>} [options.titlesOf] - titleRun.titlesOf
 * @returns {Promise<{videoIds: number[], unmovableIds: number[], fromPlan: boolean}>} fromPlan false for the fallback
 */
async function videosLeftToMove(channelId, { titlesOf = noTitles } = {}) {
  const channel = await Channel.findOne({ where: { channel_id: channelId } });
  if (channel) {
    try {
      const plan = await planWithTitles({ channel, subFolder: channel.sub_folder, titlesOf });
      return {
        videoIds: plan.items.map((item) => item.videoId),
        unmovableIds: unmovableOf(plan).map((problem) => problem.videoId),
        fromPlan: true,
      };
    } catch (err) {
      logger.warn({ err, channelId }, 'Could not plan a channel\'s move; counting all of its downloaded videos');
    }
  }
  return { videoIds: (await scopeOf(channelId)).map((video) => video.id), unmovableIds: [], fromPlan: false };
}

module.exports = {
  requestError,
  destinationFolderOf,
  resolveChannelChange,
  previewWatchState,
  previewItem,
  previewProblem,
  previewChannel,
  saveChannelFolder,
  runChannel,
  movedByChannelMove,
  videosLeftToMove,
  channelNameOf,
};
