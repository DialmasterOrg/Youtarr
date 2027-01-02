/**
 * The main folder move: what is saved directly in the downloads folder moves
 * into a Videos folder (the target), so a TV shows folder can sit beside it.
 * Whole top-level folders are renamed into their destination, or merged into
 * it without replacing a file, and their stored paths updated by prefix
 * (relocate). Channels, playlists and the default folder that named the main
 * folder switch to the target, and the TV shows folder the user asked for is
 * created once nothing uses the main folder any more.
 */

const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const Channel = require('../../models/channel');
const Playlist = require('../../models/playlist');
const configModule = require('../configModule');
const subfolderModule = require('../subfolderModule');
const logger = require('../../logger');
const { ensureDir } = require('../filesystem/directoryManager');
const {
  buildChannelPath, buildSubfolderSegment, resolveChannelFolderName, resolveEffectiveSubfolder,
} = require('../filesystem/pathBuilder');
const { ROOT_SENTINEL, SUBFOLDER_PREFIX, M3U_FILE_PATTERN } = require('../filesystem/constants');
const { LAYOUT_TV, folderKey } = require('../tvShows/constants');
const libraryLayouts = require('../tvShows/libraryLayouts');
const { describeMainFolderUse, topLevelRowCounts, listMainFolderEntries } = require('../tvShows/mainFolder');
const {
  relocateDirectory, rebaseRows, repairMovedRows, videoIdOf,
} = require('./relocate');
const { isJunk, removeJunkOnly } = require('./mergeJunk');
const {
  readRootVideos, moveRootVideo, checkedInside, pathExists, isDirectoryEntry,
} = require('./mainFolderRootVideos');

const TARGET_NAME = 'Videos';
const MAX_NAMED_STAYS = 20;
const LOGGED_COLLISIONS = 5;
const MAIN_FOLDER_VALUES = [null, '', ROOT_SENTINEL];
// Youtarr's own channel files: dropped from a merged folder when the
// destination already has one.
const CHANNEL_FILES = ['poster.jpg', 'backdrop.jpg', M3U_FILE_PATTERN];
// Why a folder did not move, by error code; any other error is
// FOLDER_FAILED_REASON. A video saved directly in the root uses videoMover's.
const FOLDER_ERROR_REASONS = Object.freeze({
  EACCES: 'Youtarr doesn\'t have permission to move this folder. Make sure it belongs to the user Youtarr runs as '
    + '(YOUTARR_UID and YOUTARR_GID), then retry.',
  EPERM: 'Youtarr couldn\'t move this folder: another program may have a file in it open, or Youtarr lacks permission '
    + 'for it. Retry in a minute; if it keeps failing, check the folder\'s owner (YOUTARR_UID and YOUTARR_GID).',
  EBUSY: 'Another program has a file in this folder open, often the media server scanning or playing it. Retry in a minute.',
  ENOSPC: 'There wasn\'t enough free space to copy this folder. Free up space, then retry.',
});
const FOLDER_FAILED_REASON = 'Youtarr could not move this folder. See Youtarr\'s log.';
const FOLDER_LINK_REASON = 'This folder is a link, and Youtarr does not move links. Replace the link with the real folder, '
  + 'then use Retry.';
const ENTRY_STUCK_REASON = 'Youtarr has videos on record in this folder but could not move it. See Youtarr\'s log.';
const TV_FOLDER_FAILED_REASON = 'Youtarr could not create the TV shows folder. See Youtarr\'s log.';
const SWITCHED = [
  { Model: Channel, column: 'sub_folder' },
  { Model: Playlist, column: 'default_sub_folder' },
];

const byName = (a, b) => (a.name < b.name ? -1 : 1);
const channelNameOf = (channel) => channel.uploader || channel.title || channel.channel_id;
const isMainFolderValue = (value) => typeof value !== 'string' || value.trim() === '' || value === ROOT_SENTINEL;

function downloadsRoot() {
  if (!configModule.directoryPath) throw new Error('The downloads folder is not set');
  return path.resolve(configModule.directoryPath);
}

const libraryFolderPath = (root, folder) => checkedInside(root, path.join(root, buildSubfolderSegment(folder)));
const destinationPath = (root, folder, name) => checkedInside(root, buildChannelPath(root, folder, name));

// A folder itself, not a link to one or a file.
const isFolder = (target) => fs.promises.lstat(target).then((stat) => stat.isDirectory(), () => false);
const isLink = (target) => fs.promises.lstat(target).then((stat) => stat.isSymbolicLink(), () => false);

// relocateDirectory refuses a source that is not a folder itself (ENOTDIR);
// the listing let it through, so it is a link to a folder.
async function folderErrorReason(err, from) {
  if (err.code === 'ENOTDIR' && await isLink(from)) return FOLDER_LINK_REASON;
  return FOLDER_ERROR_REASONS[err.code] || FOLDER_FAILED_REASON;
}

// What an entry is, for the log.
async function entryKind(target) {
  let stat;
  try {
    stat = await fs.promises.lstat(target);
  } catch {
    return 'missing';
  }
  if (!stat.isSymbolicLink()) return stat.isDirectory() ? 'folder' : 'file';
  try {
    return (await fs.promises.stat(target)).isDirectory() ? 'symlink to a folder' : 'symlink to a file';
  } catch {
    return 'broken symlink';
  }
}

/**
 * The folder the move puts everything else into: an existing Videos folder
 * named `Videos` (registered or on disk) in its own spelling, else `Videos`;
 * when a TV shows folder holds that name, `Videos 2`, `Videos 3`, ...
 * A name the user gave is that folder: an existing one in its own spelling,
 * whatever its layout (the caller refuses a TV shows folder).
 * @param {string} [requested] - The Videos folder the user named, already validated
 * @returns {Promise<{ name: string, exists: boolean }>}
 */
async function chooseTarget(requested) {
  const registered = (await subfolderModule.getAll()).map((segment) => segment.slice(SUBFOLDER_PREFIX.length));
  let onDisk = [];
  try {
    onDisk = (await fs.promises.readdir(downloadsRoot(), { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && entry.name.startsWith(SUBFOLDER_PREFIX))
      .map((entry) => entry.name.slice(SUBFOLDER_PREFIX.length));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  const known = [...registered, ...onDisk];
  if (requested) {
    const existing = known.find((name) => folderKey(name) === folderKey(requested));
    return { name: existing || requested, exists: Boolean(existing) };
  }
  for (let n = 1; ; n += 1) {
    const candidate = n === 1 ? TARGET_NAME : `${TARGET_NAME} ${n}`;
    const existing = known.find((name) => folderKey(name) === folderKey(candidate));
    if (existing && libraryLayouts.isTvFolder(existing)) continue;
    return { name: existing || candidate, exists: Boolean(existing) };
  }
}

async function loadChannels() {
  return Channel.findAll({
    attributes: ['id', 'channel_id', 'title', 'uploader', 'folder_name', 'sub_folder', 'enabled'],
    raw: true,
  });
}

/**
 * Where a top-level folder goes: the folder its channel (the tracked channel
 * whose folder name it carries, a subscribed one first) saves to once the
 * settings have switched; the target for a folder no channel owns, and in
 * place of a TV shows folder.
 * @returns {function(string): { channel: Object|null, folder: string }}
 */
function destinationResolver(channels, target, defaultFolder) {
  const byFolderName = new Map();
  for (const channel of channels) {
    const name = resolveChannelFolderName(channel);
    const known = byFolderName.get(name);
    if (name && (!known || (!known.enabled && channel.enabled))) byFolderName.set(name, channel);
  }
  return (name) => {
    const channel = byFolderName.get(name) || null;
    if (!channel) return { channel, folder: target };
    const subFolder = isMainFolderValue(channel.sub_folder) ? target : channel.sub_folder;
    const folder = resolveEffectiveSubfolder(subFolder, defaultFolder || target);
    return { channel, folder: folder && !libraryLayouts.isTvFolder(folder) ? folder : target };
  };
}

/**
 * The top-level folders rows point into (any row, removed or not), with
 * their destinations, and the entries no row points into.
 */
async function readFolders(root, resolve) {
  const [entries, counts] = await Promise.all([listMainFolderEntries(root), topLevelRowCounts()]);
  const directories = [];
  const unused = [];
  for (const entry of [...entries].sort(byName)) {
    if (!counts.get(entry.name)) {
      unused.push(entry.name);
      continue;
    }
    if (!(await isDirectoryEntry(root, entry))) continue;
    const { channel, folder } = resolve(entry.name);
    const to = destinationPath(root, folder, entry.name);
    directories.push({ name: entry.name, folder, channel, to, merge: await pathExists(to) });
  }
  return { directories, unused };
}

const staying = (unused, rootVideos) => {
  const moving = new Set(rootVideos.flatMap(({ names }) => names));
  return unused.filter((name) => !moving.has(name));
};

/**
 * What the main folder move would do now. Reads the disk and the database
 * and changes nothing. Video counts are of videos present (not removed).
 * @param {Object} params
 * @param {string|null} params.tvFolder - The TV shows folder the move ends by creating; null for none
 * @param {string} [params.target] - The Videos folder the user named; chooseTarget's choice when absent
 */
async function planMainFolderMove({ tvFolder, target: requested }) {
  const root = downloadsRoot();
  const { name: target, exists: targetExists } = await chooseTarget(requested);
  const defaultFolder = configModule.getDefaultSubfolder();
  const resolve = destinationResolver(await loadChannels(), target, defaultFolder);
  const [{ directories, unused }, present, { videos: rootVideos }, channels, playlists] = await Promise.all([
    readFolders(root, resolve),
    topLevelRowCounts({ presentOnly: true }),
    readRootVideos(root, libraryFolderPath(root, target)),
    Channel.count({ where: { sub_folder: { [Op.or]: MAIN_FOLDER_VALUES } } }),
    Playlist.count({ where: { default_sub_folder: { [Op.or]: MAIN_FOLDER_VALUES } } }),
  ]);
  const planned = directories.map((directory) => ({
    name: directory.name,
    destination: directory.folder,
    channelId: directory.channel ? directory.channel.channel_id : null,
    channelName: directory.channel ? channelNameOf(directory.channel) : null,
    videos: present.get(directory.name) || 0,
    merge: directory.merge,
  }));
  const rootFiles = rootVideos.filter(({ row }) => !row.removed).length;
  const stays = staying(unused, rootVideos);
  return {
    target,
    targetExists,
    tvFolder,
    settings: { channels, playlists, isDefault: !defaultFolder },
    directories: planned,
    rootFiles,
    joins: planned
      .filter((directory) => folderKey(directory.destination) !== folderKey(target))
      .map(({ channelName, destination, videos }) => ({ channelName, destination, videos })),
    stays: stays.slice(0, MAX_NAMED_STAYS),
    staysMore: Math.max(0, stays.length - MAX_NAMED_STAYS),
    totals: {
      directories: planned.length,
      videos: planned.reduce((sum, directory) => sum + directory.videos, 0) + rootFiles,
    },
  };
}

// Point every row that names the main folder at the target, each only from
// the value it was read with.
async function switchRows(target, transaction) {
  const switched = [];
  for (const { Model, column } of SWITCHED) {
    const rows = await Model.findAll({
      where: { [column]: { [Op.or]: MAIN_FOLDER_VALUES } }, attributes: ['id', column], raw: true, transaction,
    });
    for (const row of rows) {
      const [affected] = await Model.update({ [column]: target }, { where: { id: row.id, [column]: row[column] }, transaction });
      if (affected > 0) switched.push({ Model, column, id: row.id, value: row[column] });
    }
  }
  return switched;
}

async function setRowsBack(switched, target) {
  try {
    await Channel.sequelize.transaction(async (transaction) => {
      for (const { Model, column, id, value } of switched) {
        await Model.update({ [column]: value }, { where: { id, [column]: target }, transaction });
      }
    });
  } catch (err) {
    logger.error({ err, target }, 'Could not set the channels and playlists back to the main folder');
  }
}

// updateConfig keeps the new config in memory before it writes the file, so
// a failed write would leave the default switched until a restart and a
// retry would read it as done. Handing it the old config object back puts
// memory back first, even when that write fails as well.
function restoreConfig(before) {
  try {
    configModule.updateConfig(before);
  } catch (err) {
    logger.warn({ err }, 'Could not write config.json back; the default folder is set back in memory');
  }
}

/**
 * Switch the channels, playlists and default folder that name the main folder
 * to the target. The rows switch in one transaction; when the default folder
 * then cannot be saved, it and the rows are set back and the error rethrown.
 */
async function switchSettings(target) {
  const switched = await Channel.sequelize.transaction((transaction) => switchRows(target, transaction));
  if (switched.length > 0) logger.info({ target, rows: switched.length }, 'Switched channels and playlists off the main folder');
  // Read after the transaction, so a config save made meanwhile is kept;
  // updateConfig is synchronous, so none lands between this read and the write.
  if (configModule.getDefaultSubfolder()) return;
  const before = configModule.getConfig();
  try {
    configModule.updateConfig({ ...before, defaultSubfolder: target });
  } catch (err) {
    logger.error({ err, target }, 'Could not save the default folder; setting it, the channels and the playlists back');
    restoreConfig(before);
    await setRowsBack(switched, target);
    throw err;
  }
}

function collisionReason(count, folder) {
  const label = buildSubfolderSegment(folder);
  return count === 1
    ? `1 video already has files in ${label} under the same name and was left in place.`
    : `${count} videos already have files in ${label} under the same name and were left in place.`;
}

async function rebaseMoves(moves) {
  for (const { from, to } of moves) {
    await rebaseRows({ fromPath: from, toPath: to });
  }
}

/**
 * Move one top-level folder and rebase its rows. A failure to update the
 * rows stops the run (rethrown); the next run repairs them.
 * @returns {Promise<{ reason: string|null, sourceLeft: boolean }>} why it did not move, or null;
 *   whether the folder is still in the main folder
 */
async function moveDirectory(root, directory) {
  const from = path.join(root, directory.name);
  let result;
  try {
    result = await relocateDirectory({ from, to: directory.to, droppable: CHANNEL_FILES });
  } catch (err) {
    logger.error({ err, folder: directory.name, to: directory.to }, 'Could not move a folder out of the main folder');
    if (err.relocated) await rebaseMoves(err.relocated.moves);
    return { reason: await folderErrorReason(err, from), sourceLeft: true };
  }
  if (result.moves.length === 0 && result.collisions.length === 0 && !result.sourceRemoved
    && !(await pathExists(from).catch(() => true))) {
    // Listed a moment ago and gone now (an unmount mid-run): nothing moved,
    // and its rows still point into the main folder.
    logger.error({ folder: directory.name }, 'A folder of the main folder was gone when its turn to move came');
    return { reason: FOLDER_FAILED_REASON, sourceLeft: false };
  }
  await rebaseMoves(result.moves);
  const kept = [];
  for (const collision of result.collisions) {
    if (!(await isJunk(collision, from))) kept.push(collision);
  }
  if (kept.length > 0) {
    logger.warn({ folder: directory.name, collisions: kept.length, examples: kept.slice(0, LOGGED_COLLISIONS) },
      'Files of a folder are already at its destination; left them in place');
  }
  // Other kept entries hold no video's files; anything rows still point into
  // is reported once the folders have moved.
  const refusedVideos = kept.filter((collision) => videoIdOf(path.basename(collision))).length;
  if (refusedVideos === 0 && !result.sourceRemoved) await removeJunkOnly(from);
  const sourceLeft = !result.sourceRemoved && await pathExists(from).catch(() => true);
  // Rows are rebased per moved entry, so those of videos whose files are gone
  // (deleted, missing) would stay behind and keep the main folder in use. Not
  // after a refused video: a gone row's real file may be the one that stayed.
  if (refusedVideos === 0 && sourceLeft && await isFolder(directory.to)) {
    await rebaseRows({ fromPath: from, toPath: directory.to, onlyGone: true });
  }
  return { reason: refusedVideos > 0 ? collisionReason(refusedVideos, directory.folder) : null, sourceLeft };
}

// Entries the main folder check still counts that no failure names yet (a
// link to nothing, a file no video saved in the root owns, a folder whose
// videos stayed for another reason) fail here, so a run never stops short of
// the TV shows folder without saying why.
async function reportStuckEntries(root, folders, progress) {
  for (const name of folders) {
    if (progress.failedNames.has(name)) continue;
    logger.error({ entry: name, kind: await entryKind(path.join(root, name)) },
      'Videos are on record in an entry of the main folder that the move could not move');
    progress.failures.push({ name, reason: ENTRY_STUCK_REASON });
    progress.failedNames.add(name);
    if (!progress.unitNames.has(name)) progress.total += 1;
  }
}

// No error here undoes a finished move: it is reported beside it. A refusal
// (an error with a status) keeps its message, written for the user; any other
// error gets TV_FOLDER_FAILED_REASON, since its message is not.
async function createTvFolder(tvFolder) {
  try {
    await subfolderModule.create(tvFolder, { layout: LAYOUT_TV, reorganizing: true });
    return { tvFolderCreated: true, tvFolderError: null };
  } catch (err) {
    if (err.status) {
      logger.warn({ err, tvFolder }, 'The main folder move finished, but the TV shows folder was refused');
      return { tvFolderCreated: false, tvFolderError: err.message };
    }
    logger.error({ err, tvFolder }, 'The main folder move finished, but the TV shows folder could not be created');
    return { tvFolderCreated: false, tvFolderError: TV_FOLDER_FAILED_REASON };
  }
}

// Rows an earlier run left naming a folder it had already moved (a stop
// between the rename and the rows' rewrite) point at where the folder went.
function repairFolderRows(root, resolve, onRepaired, write = true) {
  return repairMovedRows({ fromRoot: root, destinationOf: (name) => destinationPath(root, resolve(name).folder, name), onRepaired, write });
}

/**
 * The first step of a main folder run on its own, for the runner to take
 * before the downloads folder check: that check reads such rows as videos
 * gone. A row changes only when its file is gone from its stored place AND a
 * file of the same relative path is where its folder would have moved. A
 * library that is simply unmounted has no such file and changes nothing, but
 * a target that already holds the same files under the same names is taken
 * as the moved copy. Call it under the reorganize lock.
 * @param {string} target - The Videos folder the move puts everything into
 * @param {Array<Object>} [repaired] - Filled as rows are written, so a caller still has what was
 *   repaired when a later write throws
 * @returns {Promise<Array<{id: number, youtubeId: string, libraryFolder: string}>>} `repaired`: each
 *   repaired row and the Videos folder it now sits in (the target, or a folder it joined)
 */
async function repairInterruptedMove(target, repaired = []) {
  // The run itself refuses such a target.
  if (libraryLayouts.isTvFolder(target)) return repaired;
  const resolve = destinationResolver(await loadChannels(), target, configModule.getDefaultSubfolder());
  await repairFolderRows(downloadsRoot(), resolve, (row, entry) => {
    repaired.push({ id: row.id, youtubeId: row.youtubeId, libraryFolder: resolve(entry).folder });
  });
  return repaired;
}

/**
 * The rows repairInterruptedMove would rewrite, without writing: their file
 * is gone from its stored place and at the place its folder moved to, so a
 * stopped run did move it. A failed check names nothing.
 * @param {string} target - The Videos folder the move puts everything into
 * @returns {Promise<Set<number>>} Videos.id values
 */
async function rowsAlreadyMoved(target) {
  const ids = new Set();
  if (libraryLayouts.isTvFolder(target)) return ids;
  const resolve = destinationResolver(await loadChannels(), target, configModule.getDefaultSubfolder());
  await repairFolderRows(downloadsRoot(), resolve, (row) => ids.add(row.id), false);
  return ids;
}

/**
 * Run the main folder move under the caller's lock: repair what an earlier
 * run left half done, register and create the target, switch the settings,
 * move each top-level folder rows point into and rebase its rows, move the
 * videos saved directly in the root, and create the TV shows folder (when
 * one is asked for) when nothing uses the main folder any more. Safe to run again.
 * @param {Object} params
 * @param {string} params.target - The Videos folder everything moves into
 * @param {string|null} params.tvFolder - The TV shows folder to create at the end; null for none
 * @param {function({ done: number, total: number, failures: Array<{ name: string, reason: string }> })} [params.onProgress] -
 *   Called after each folder or video; `done` counts the failed ones too
 * @param {boolean} [params.repairFirst] - false when the caller already ran repairInterruptedMove
 * @returns {Promise<{ total: number, moved: number, failed: number, failures: Array<{ name: string, reason: string }>,
 *   stays: string[], tvFolderCreated: boolean, tvFolderError: string|null }>} tvFolderError is why the TV shows
 *   folder was not created after a complete move
 */
async function runMainFolderMove({ target, tvFolder, onProgress = () => {}, repairFirst = true }) {
  const root = downloadsRoot();
  const targetDir = libraryFolderPath(root, target);
  if (libraryLayouts.isTvFolder(target)) throw new Error(`${buildSubfolderSegment(target)} is a TV shows folder`);
  const resolve = destinationResolver(await loadChannels(), target, configModule.getDefaultSubfolder());

  if (repairFirst) await repairFolderRows(root, resolve);
  await subfolderModule.register(target);
  await ensureDir(targetDir);
  await switchSettings(target);

  const { directories, unused } = await readFolders(root, resolve);
  const { videos: rootVideos, left } = await readRootVideos(root, targetDir);
  for (const files of left) {
    logger.warn({ files, target }, 'Left files of a video in the main folder: the Videos folder already has a file of that name');
  }
  const progress = {
    total: directories.length + rootVideos.length,
    done: 0,
    failures: [],
    failedNames: new Set(),
    unitNames: new Set([...directories.map(({ name }) => name), ...rootVideos.flatMap(({ names }) => names)]),
  };
  const finish = async (reason, name, names = [name]) => {
    if (reason) {
      progress.failures.push({ name, reason });
      names.forEach((entry) => progress.failedNames.add(entry));
    }
    progress.done += 1;
    await onProgress({ done: progress.done, total: progress.total, failures: [...progress.failures] });
  };
  const leftFolders = [];
  for (const directory of directories) {
    const { reason, sourceLeft } = await moveDirectory(root, directory);
    if (sourceLeft && !reason) leftFolders.push(directory.name);
    await finish(reason, directory.name);
  }
  for (const rootVideo of rootVideos) {
    await finish(await moveRootVideo(root, targetDir, rootVideo), rootVideo.name, rootVideo.names);
  }

  const use = await describeMainFolderUse();
  if (use.inUse) await reportStuckEntries(root, use.folders, progress);
  const { tvFolderCreated, tvFolderError } = use.inUse || !tvFolder
    ? { tvFolderCreated: false, tvFolderError: null }
    : await createTvFolder(tvFolder);
  const { total, failures } = progress;
  // A folder that moved but is still on disk (a file of the user's kept at
  // both ends) stays in the main folder too, unless a failure names it.
  const stays = [...staying(unused, rootVideos), ...leftFolders.filter((name) => !progress.failedNames.has(name))].sort();
  logger.info({ target, tvFolder, total, failed: failures.length, tvFolderCreated }, 'Finished the main folder move');
  return {
    total,
    moved: total - failures.length,
    failed: failures.length,
    failures,
    stays: stays.slice(0, MAX_NAMED_STAYS),
    tvFolderCreated,
    tvFolderError,
  };
}

module.exports = {
  chooseTarget,
  planMainFolderMove,
  repairInterruptedMove,
  rowsAlreadyMoved,
  runMainFolderMove,
};
