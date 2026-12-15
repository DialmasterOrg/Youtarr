/**
 * The main folder move as the runner starts, previews and runs it: checking
 * the TV shows folder name, holding the watch state of every video in the
 * main folder, recording how each media server sees the downloads folder
 * before files move (for the library edits the result asks for), running
 * mainFolderMove and working out what moved and which folders to scan.
 */

const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const Video = require('../../models/video');
const configModule = require('../configModule');
const logger = require('../../logger');
const subfolderModule = require('../subfolderModule');
const libraryCheck = require('../mediaServers/libraryCheck');
const serverRegistry = require('../mediaServers/serverRegistry');
const watchStatusHolds = require('../mediaServers/watchStatusHolds');
const { samePath } = require('../mediaServers/adapters/baseAdapter');
const { RELATION_EXACT } = require('../mediaServers/libraryMatcher');
const { escapeLike } = require('../libraryRootCheck');
const { buildSubfolderSegment } = require('../filesystem/pathBuilder');
const { validateSubFolderName } = require('../filesystem/subfolderValidation');
const { GLOBAL_DEFAULT_SENTINEL, ROOT_SENTINEL, SUBFOLDER_PREFIX } = require('../filesystem/constants');
const { folderKey } = require('../tvShows/constants');
const libraryLayouts = require('../tvShows/libraryLayouts');
const runStore = require('./runStore');
const { requestError, previewWatchState } = require('./channelRun');
const {
  chooseTarget, planMainFolderMove, runMainFolderMove, repairInterruptedMove, rowsAlreadyMoved,
} = require('./mainFolderMove');
const { KIND_MAIN_FOLDER } = require('./constants');

const LIST_LIBRARIES_TIMEOUT_MS = 10 * 1000;
// rowsAlreadyMoved after a stop or before a close: about one stat per row in
// the main folder, so minutes for a large library on a slow share; a share
// that hangs must not keep the run open and the lock held past it.
const ROWS_MOVED_TIMEOUT_MS = 5 * 60 * 1000;
const EDIT_STATE = Object.freeze({ TODO: 'todo', DONE: 'done', UNKNOWN: 'unknown' });

const downloadsRoot = () => path.resolve(configModule.directoryPath);

/** The promise's answer, or a rejection once ms have passed. */
async function withinLimit(promise, ms, what) {
  let timer;
  const limit = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} did not answer within ${ms / 1000} seconds`)), ms);
    if (typeof timer.unref === 'function') timer.unref();
  });
  try {
    return await Promise.race([promise, limit]);
  } finally {
    clearTimeout(timer);
  }
}

// Folder names in use: registered (and named by the config or a Plex
// mapping), or on disk.
async function existingFolderNames() {
  const names = (await subfolderModule.getAll()).map((segment) => segment.slice(SUBFOLDER_PREFIX.length));
  try {
    for (const entry of await fs.promises.readdir(downloadsRoot(), { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.startsWith(SUBFOLDER_PREFIX)) names.push(entry.name.slice(SUBFOLDER_PREFIX.length));
    }
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  return names;
}

async function checkedTvFolder(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) throw requestError('Name the TV shows folder.', 400);
  const validation = validateSubFolderName(name);
  if (!validation.valid || name === ROOT_SENTINEL || name === GLOBAL_DEFAULT_SENTINEL) {
    throw requestError(validation.error || 'Invalid subfolder name', 400);
  }
  if ((await existingFolderNames()).some((existing) => folderKey(existing) === folderKey(name))) {
    throw requestError(`${buildSubfolderSegment(name)} already exists. Choose another name for the TV shows folder.`, 400);
  }
  return name;
}

// A main folder move without a TV shows folder leaves it out, or sends null or ''.
const noTvFolder = (value) => value === undefined || value === null || value === '';

// The Videos folder a change names, in an existing folder's own spelling;
// undefined when it names none (the move chooses). Throws 400 for an invalid
// name or a TV shows folder's (subfolderModule's LAYOUT_FIXED sentence).
async function checkedTarget(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) return undefined;
  const validation = validateSubFolderName(name);
  if (!validation.valid || name === ROOT_SENTINEL || name === GLOBAL_DEFAULT_SENTINEL) {
    throw requestError(validation.error || 'Invalid subfolder name', 400);
  }
  const folder = (await existingFolderNames()).find((existing) => folderKey(existing) === folderKey(name)) || name;
  if (libraryLayouts.isTvFolder(folder)) {
    throw requestError(`${buildSubfolderSegment(folder)} already exists as a TV shows folder. A folder's type cannot be changed.`, 400);
  }
  return folder;
}

function assertNotTarget(tvFolder, target) {
  if (folderKey(tvFolder) === folderKey(target)) {
    throw requestError(`${buildSubfolderSegment(target)} is the Videos folder the main folder moves into. `
      + 'Choose another name for the TV shows folder.', 400);
  }
}

// A stored path in the main folder: directly in the downloads folder, or in a
// top-level entry that is no `__` folder or dot entry.
function inMainFolderWhere() {
  const prefix = escapeLike(`${downloadsRoot()}${path.sep}`);
  const inMainFolder = {
    [Op.and]: [
      { [Op.like]: `${prefix}%` },
      { [Op.notLike]: `${prefix}${escapeLike(SUBFOLDER_PREFIX)}%` },
      { [Op.notLike]: `${prefix}.%` },
    ],
  };
  return { [Op.or]: [{ filePath: inMainFolder }, { audioFilePath: inMainFolder }] };
}

// Rows, removed or not, with a stored path in the main folder.
async function mainFolderRows() {
  return Video.findAll({ where: inMainFolderWhere(), attributes: ['id', 'youtubeId', 'removed'], raw: true });
}

// The unit of the move a stored path belongs to, as runMainFolderMove counts
// them: its top-level folder, or the video itself when saved directly in the
// downloads folder; null outside the main folder.
function unitOf(root, storedPath, videoId) {
  const prefix = `${root}${path.sep}`;
  if (typeof storedPath !== 'string' || !storedPath.startsWith(prefix)) return null;
  const relative = storedPath.slice(prefix.length);
  const [first, ...rest] = relative.split(path.sep);
  if (first.startsWith(SUBFOLDER_PREFIX) || first.startsWith('.')) return null;
  return rest.length > 0 ? `folder:${first}` : `video:${videoId}`;
}

// Where a stored path sits in a `__` folder: the folder (name without `__`)
// and the top-level entry it is in there, null when directly in the folder;
// null outside the `__` folders.
function placeOf(root, storedPath) {
  const prefix = `${root}${path.sep}`;
  if (typeof storedPath !== 'string' || !storedPath.startsWith(prefix)) return null;
  const [first, ...rest] = storedPath.slice(prefix.length).split(path.sep);
  if (!first.startsWith(SUBFOLDER_PREFIX) || rest.length === 0) return null;
  return { folder: first.slice(SUBFOLDER_PREFIX.length), entry: rest.length > 1 ? rest[0] : null };
}

/**
 * Where what left the main folder during a run went, read from the rows'
 * stored paths now: per Videos folder, the top-level folders that arrived
 * (no failure names them) and the present videos inside top-level folders
 * there, a failed folder's included; apart, the present videos saved
 * directly in the downloads folder that moved into the target. The target
 * first, then by name; null when the rows cannot be read.
 * @returns {Promise<{destinations: Array<{folder: string, folders: number, videos: number}>,
 *   looseVideos: number}|null>}
 */
async function arrivalsOf({ held, leftIds, failures, target }) {
  const gone = held.filter((row) => !leftIds.has(row.id));
  let rows = [];
  try {
    if (gone.length > 0) {
      rows = await Video.findAll({ where: { id: gone.map((row) => row.id) }, attributes: ['id', 'filePath', 'audioFilePath'], raw: true });
    }
  } catch (err) {
    logger.warn({ err }, 'Could not read where the videos of the main folder move went');
    return null;
  }
  const root = downloadsRoot();
  const present = new Set(gone.filter((row) => !row.removed).map((row) => row.id));
  const failed = new Set(failures.map((failure) => failure.name));
  const byKey = new Map();
  let looseVideos = 0;
  for (const row of rows) {
    const place = placeOf(root, row.filePath || row.audioFilePath);
    if (!place) continue;
    const key = folderKey(place.folder);
    if (place.entry === null) {
      if (key === folderKey(target) && present.has(row.id)) looseVideos += 1;
      continue;
    }
    if (!byKey.has(key)) byKey.set(key, { folder: key === folderKey(target) ? target : place.folder, entries: new Set(), videos: 0 });
    const destination = byKey.get(key);
    if (!failed.has(place.entry)) destination.entries.add(place.entry);
    if (present.has(row.id)) destination.videos += 1;
  }
  const destinations = [...byKey.values()]
    .map(({ folder, entries, videos }) => ({ folder, folders: entries.size, videos }))
    .filter((destination) => destination.folders > 0 || destination.videos > 0)
    .sort((a, b) => {
      const aTarget = folderKey(a.folder) === folderKey(target);
      if (aTarget !== (folderKey(b.folder) === folderKey(target))) return aTarget ? -1 : 1;
      return a.folder < b.folder ? -1 : 1;
    });
  return { destinations, looseVideos };
}

// Of these videos, those whose files did not verifiably move: a stopped run
// may have moved a folder without rewriting its rows (rowsAlreadyMoved). Any
// doubt, no answer within ROWS_MOVED_TIMEOUT_MS included, counts as not
// moved; an abandoned pass is read-only and its late answer is read by no one.
// Never rejects.
async function notMovedOf(videoIds, target) {
  try {
    const moved = await withinLimit(rowsAlreadyMoved(target), ROWS_MOVED_TIMEOUT_MS, 'The check of moved folders');
    return videoIds.filter((videoId) => !moved.has(videoId));
  } catch (err) {
    logger.warn({ err }, 'Could not tell which videos a stopped main folder move moved; their watch state holds end');
    return videoIds;
  }
}

// End the holds of rows still in the main folder; those rows (every held
// row when they cannot be read again). After a stop (`stoppedTarget`), a
// video whose files verifiably moved keeps its hold.
async function releaseRowsLeft(runId, held, stoppedTarget = null) {
  if (held.length === 0) return [];
  try {
    const left = await mainFolderRows();
    const leftIds = new Set(left.map((row) => row.id));
    let unmoved = held.filter((row) => leftIds.has(row.id)).map((row) => row.id);
    if (stoppedTarget && unmoved.length > 0) unmoved = await notMovedOf(unmoved, stoppedTarget);
    if (unmoved.length > 0) await watchStatusHolds.releaseUnmovedHolds({ runId, videoIds: unmoved });
    return left;
  } catch (err) {
    logger.warn({ err, runId }, 'Could not release the watch state holds of videos the main folder move left');
    return held;
  }
}

// The Videos folders a library that shows the whole downloads folder has to
// show once it is narrowed: the target first, then every other registered
// Videos folder (names without `__`), sorted.
async function videosFoldersWith(target) {
  const others = new Map();
  for (const segment of await subfolderModule.getAll()) {
    const name = segment.slice(SUBFOLDER_PREFIX.length);
    const key = folderKey(name);
    if (!name || libraryLayouts.isTvFolder(name) || key === folderKey(target) || others.has(key)) continue;
    others.set(key, name);
  }
  return [target, ...[...others.values()].sort()];
}

// The Videos folders other than the target that the move's directories join
// (a channel saved in __Kids with older videos in the main folder), from the
// plan read before the move. None when the plan cannot be read.
async function joinedFolders(tvFolder, target) {
  try {
    const plan = await planMainFolderMove({ tvFolder, target });
    return (plan.joins || []).map((join) => join.destination);
  } catch (err) {
    logger.warn({ err }, 'Could not read where the main folder move puts each folder; only the main folder and the target are scanned');
    return [];
  }
}

// Each folder once, in its first spelling.
function distinctFolders(folders) {
  const byKey = new Map();
  for (const folder of folders) {
    if (!byKey.has(folderKey(folder))) byKey.set(folderKey(folder), folder);
  }
  return [...byKey.values()];
}

// What the run's repair rewrote (repairInterruptedMove's rows), as the run
// reports what it moved: their YouTube ids, and the folders to scan.
function repairedPart(rows, target) {
  return {
    youtubeIds: rows.map((row) => row.youtubeId),
    libraryFolders: distinctFolders(['', target, ...rows.map((row) => row.libraryFolder)]),
  };
}

// The videos of `videoIds` whose rows are no longer in the main folder.
async function outOfMainFolder(videoIds) {
  const still = await Video.findAll({ where: { id: videoIds, ...inMainFolderWhere() }, attributes: ['id'], raw: true });
  const inMainFolder = new Set(still.map((row) => row.id));
  return videoIds.filter((videoId) => !inMainFolder.has(videoId));
}

// A Retry (detail.retryOf) takes over the pending holds the run it retries
// has for videos now out of the main folder, however their rows followed (a
// repair, a rescan), so its result counts their restores. Never rejects.
async function takeOverRetriedHolds(run) {
  const { retryOf } = runStore.detailOf(run);
  if (!Number.isInteger(retryOf)) return;
  try {
    await watchStatusHolds.takeOverHolds({ fromRunId: retryOf, runId: run.id, chooseVideos: outOfMainFolder });
  } catch (err) {
    logger.warn({ err, runId: run.id, retryOf }, 'Could not take over the watch state holds of a retried move');
  }
}

// How each reachable server sees the downloads folder before files move: its
// path for it and the libraries located at it. Never rejects.
async function recordServers() {
  try {
    const check = await libraryCheck.check({ folders: [''] });
    const mainFolder = (check.folders || []).find((folder) => folder.name === '');
    return (check.servers || []).filter((server) => server.reachable).map((server) => {
      const report = mainFolder ? mainFolder.servers.find((entry) => entry.serverType === server.serverType) : null;
      return {
        serverType: server.serverType,
        name: server.name,
        downloadsPath: server.downloadsPath,
        rootLibraries: (report ? report.libraries : [])
          .filter((library) => library.relation === RELATION_EXACT)
          .map(({ id, name, type, location }) => ({ id, name, type, location })),
      };
    });
  } catch (err) {
    logger.warn({ err }, 'Could not record how the media servers see the downloads folder before a move');
    return [];
  }
}

function enabledAdapters() {
  try {
    return new Map(serverRegistry.getEnabledAdapters(configModule.getConfig()).map((adapter) => [adapter.serverType, adapter]));
  } catch (err) {
    logger.warn({ err }, 'Could not list the media servers');
    return new Map();
  }
}

// The server's libraries, or null when it cannot be read.
async function librariesOf(adapter) {
  if (!adapter) return null;
  try {
    return await withinLimit(adapter.listLibraries(), LIST_LIBRARIES_TIMEOUT_MS, 'The media server');
  } catch (err) {
    // Not the error itself: an HTTP error carries the request, token included.
    logger.warn({ serverType: adapter.serverType, status: err.response && err.response.status, code: err.code },
      'Could not read a media server\'s libraries');
    return null;
  }
}

function editState(libraries, recorded) {
  if (!libraries) return EDIT_STATE.UNKNOWN;
  const current = libraries.find((library) => String(library.id) === String(recorded.id));
  const stillThere = Boolean(current) && (current.locations || []).some((location) => samePath(location, recorded.location));
  return stillThere ? EDIT_STATE.TODO : EDIT_STATE.DONE;
}

/**
 * The TV shows folder a main folder change names (null for none) and the
 * Videos folder the move puts everything into: the one it names, else the
 * move's own choice.
 * @param {{tvFolder?: string|null, target?: string}} change
 * @returns {Promise<{target: string, tvFolder: string|null}>} Throws 400 (err.status)
 */
async function resolveMainFolderChange(change) {
  const tvFolder = noTvFolder(change.tvFolder) ? null : await checkedTvFolder(change.tvFolder);
  const target = (await checkedTarget(change.target)) || (await chooseTarget()).name;
  if (tvFolder) assertNotTarget(tvFolder, target);
  return { target, tvFolder };
}

/**
 * What the main folder move would do now.
 * @param {{tvFolder?: string|null, target?: string}} change
 * @returns {Promise<Object>} Preview (blocked: null; the runner sets it). Throws 400 (err.status)
 */
async function previewMainFolder(change) {
  const tvFolder = noTvFolder(change.tvFolder) ? null : await checkedTvFolder(change.tvFolder);
  const target = await checkedTarget(change.target);
  if (tvFolder && target) assertNotTarget(tvFolder, target);
  const plan = await planMainFolderMove(target ? { tvFolder, target } : { tvFolder });
  if (tvFolder) assertNotTarget(tvFolder, plan.target);
  const rows = await mainFolderRows();
  return {
    kind: KIND_MAIN_FOLDER,
    label: runStore.MAIN_FOLDER_LABEL,
    needed: plan.totals.directories > 0 || plan.rootFiles > 0,
    change: { kind: KIND_MAIN_FOLDER, tvFolder, ...(target ? { target: plan.target } : {}) },
    totals: plan.totals,
    items: [],
    itemsMore: 0,
    problems: [],
    problemsMore: 0,
    mainFolder: plan,
    videosFolders: await videosFoldersWith(plan.target),
    watchState: await previewWatchState(rows.map((row) => row.id), { mainFolder: true }),
    blocked: null,
  };
}

// Every stored failure has the Run shape's title; a folder has none.
const withTitles = (failures) => failures.map((failure) => ({ ...failure, title: null }));

// A unit that failed is done but not moved.
const countsOf = ({ total, done, failures }) => ({ total, moved: done - failures.length, failed: failures.length });

/**
 * Repair what an earlier attempt left half done, take over a retried run's
 * holds of videos already moved (takeOverRetriedHolds), hold the watch state of
 * every video in the main folder, record how the servers see the downloads
 * folder (once per run), run the move, and end the holds of the videos it left.
 * @param {Object} params
 * @param {Object} params.run - reorganize_runs row
 * @param {string} params.target - The Videos folder everything moves into
 * @param {string|null} params.tvFolder - The TV shows folder the move ends by creating; null for none
 * @param {function(Object): Promise<void>} params.onProgress - Called with { total, moved, failed }
 * @param {function(number[]): Promise<void>} params.holdWatchState - Holds the watch state of
 *   videos about to move; called before any file moves
 * @returns {Promise<Object>} runMainFolderMove's result plus the moved videos' `youtubeIds`, the
 *   `libraryFolders` to scan ('' = the main folder), `videos`, how many present videos left the
 *   main folder during the run, and where they went (`destinations` and `looseVideos`, see
 *   arrivalsOf; left out when the rows cannot be read). A thrown error carries `runProgress`
 *   (counts, failures, `planned` once the move reported its total, and those) as far as the move came
 */
async function runMainFolder({ run, target, tvFolder, onProgress, holdWatchState }) {
  // The move's own first step, taken before its holds: rows an earlier attempt
  // left naming folders it had moved are repaired, so those videos are never
  // held, recorded or released here, and join what the run moved.
  const repaired = [];
  try {
    await repairInterruptedMove(target, repaired);
  } catch (err) {
    err.runProgress = repairedPart(repaired, target);
    throw err;
  }
  await takeOverRetriedHolds(run);
  const held = await mainFolderRows();
  const reached = { total: 0, done: 0, failures: [] };
  let result = null;
  let stopped = null;
  let joined = [];
  try {
    await holdWatchState(held.map((row) => row.id));
    // Recorded once, before files first move; a resumed run keeps them. Only
    // the library edits read them, and a run without a TV shows folder has none.
    const detail = runStore.detailOf(run);
    const before = {};
    if (tvFolder && !Array.isArray(detail.servers)) before.servers = await recordServers();
    if (!Number.isInteger(detail.videosAtStart)) before.videosAtStart = held.filter((row) => !row.removed).length;
    if (Object.keys(before).length > 0) await runStore.mergeDetail(run, before);
    joined = await joinedFolders(tvFolder, target);
    result = await runMainFolderMove({
      target,
      tvFolder,
      onProgress: (progress) => {
        Object.assign(reached, progress);
        return onProgress(countsOf(reached));
      },
      repairFirst: false,
    });
  } catch (err) {
    stopped = err;
  }
  const left = await releaseRowsLeft(run.id, held, stopped ? target : null);
  const leftIds = new Set(left.map((row) => row.id));
  const { videosAtStart } = runStore.detailOf(run);
  const fromRepair = repairedPart(repaired, target);
  const moved = {
    youtubeIds: [...held.filter((row) => !leftIds.has(row.id)).map((row) => row.youtubeId), ...fromRepair.youtubeIds],
    libraryFolders: distinctFolders([...fromRepair.libraryFolders, ...joined]),
    videos: Number.isInteger(videosAtStart) ? Math.max(0, videosAtStart - left.filter((row) => !row.removed).length) : 0,
  };
  const arrivals = await arrivalsOf({ held, leftIds, failures: stopped ? reached.failures : result.failures, target });
  if (arrivals) Object.assign(moved, arrivals);
  if (stopped) {
    stopped.runProgress = {
      ...countsOf(reached), failures: withTitles(reached.failures), planned: reached.total > 0, ...moved,
    };
    throw stopped;
  }
  return { ...result, failures: withTitles(result.failures), ...moved };
}

/**
 * What a main folder move may have moved before a restart, for the scans and
 * playlist refreshes a resumed run asks for: the present videos now in its
 * target, and the main folder and the target.
 * @param {string} target - The Videos folder the move puts everything into
 * @returns {Promise<{youtubeIds: string[], libraryFolders: string[]}>} ('' = the main folder)
 */
async function movedByMainFolderMove(target) {
  const prefix = `${escapeLike(path.join(downloadsRoot(), buildSubfolderSegment(target)) + path.sep)}%`;
  const rows = await Video.findAll({
    where: { removed: false, [Op.or]: [{ filePath: { [Op.like]: prefix } }, { audioFilePath: { [Op.like]: prefix } }] },
    attributes: ['youtubeId'],
    raw: true,
  });
  return { youtubeIds: rows.map((row) => row.youtubeId), libraryFolders: ['', target] };
}

/**
 * Videos.id of every row still in the main folder: what a main folder move has
 * left to move. With the move's target, rows whose files verifiably moved
 * there (rowsAlreadyMoved) are left out.
 * @param {string|null} [target]
 */
async function videosLeftInMainFolder(target = null) {
  const ids = (await mainFolderRows()).map((row) => row.id);
  return target && ids.length > 0 ? notMovedOf(ids, target) : ids;
}

/**
 * How many units a main folder move has left, counted as it counts them:
 * each top-level folder that present videos are stored in, and each present
 * video saved directly in the downloads folder.
 * @returns {Promise<number>}
 */
async function unitsLeftInMainFolder() {
  const root = downloadsRoot();
  const rows = await Video.findAll({
    where: { removed: false, ...inMainFolderWhere() },
    attributes: ['id', 'filePath', 'audioFilePath'],
    raw: true,
  });
  const units = new Set();
  for (const row of rows) {
    for (const storedPath of [row.filePath, row.audioFilePath]) {
      const unit = unitOf(root, storedPath, row.id);
      if (unit) units.add(unit);
    }
  }
  return units.size;
}

/**
 * The library edits a finished main folder move asks for, from what each
 * server showed before the move: one per library located at the downloads
 * folder, `done` once that server no longer has it there. None for a move
 * without a TV shows folder: a library on the whole downloads folder still
 * shows the Videos folder.
 * @param {Object} run - Run
 * @returns {Promise<Array<{serverType, serverName, downloadsPath, libraryId, libraryName, location,
 *   state: 'todo'|'done'|'unknown', videosFolders: string[]}>>} videosFolders: the folders the
 *   narrowed library must show, the target first
 */
async function libraryEdits(run) {
  const servers = run && run.kind === KIND_MAIN_FOLDER && run.detail && run.detail.tvFolder && Array.isArray(run.detail.servers)
    ? run.detail.servers
    : [];
  const recorded = servers.filter((server) => Array.isArray(server.rootLibraries) && server.rootLibraries.length > 0);
  if (recorded.length === 0) return [];
  let videosFolders;
  try {
    videosFolders = await videosFoldersWith(run.detail.target);
  } catch (err) {
    logger.warn({ err, runId: run.id }, 'Could not list the Videos folders for the library edits; naming the target only');
    videosFolders = [run.detail.target];
  }
  const adapters = enabledAdapters();
  const edits = await Promise.all(recorded.map(async (server) => {
    const libraries = await librariesOf(adapters.get(server.serverType));
    return server.rootLibraries.map((library) => ({
      serverType: server.serverType,
      serverName: server.name,
      downloadsPath: server.downloadsPath,
      libraryId: library.id,
      libraryName: library.name,
      location: library.location,
      state: editState(libraries, library),
      videosFolders: [...videosFolders],
    }));
  }));
  return edits.flat();
}

module.exports = {
  withinLimit,
  resolveMainFolderChange,
  previewMainFolder,
  runMainFolder,
  movedByMainFolderMove,
  videosLeftInMainFolder,
  unitsLeftInMainFolder,
  libraryEdits,
};
