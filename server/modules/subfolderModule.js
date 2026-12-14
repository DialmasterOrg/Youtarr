const path = require('path');
const fsPromises = require('fs').promises;
const logger = require('../logger');
const { sequelize } = require('../db');
const Subfolder = require('../models/subfolder');
const Channel = require('../models/channel');
const Playlist = require('../models/playlist');
const TvShow = require('../models/tvshow');
const Video = require('../models/video');
const configModule = require('./configModule');
const { downloadsFolderBlock } = require('./libraryRootCheck');
const {
  buildSubfolderSegment,
  directoryHasFiles,
  removeIfEmpty,
  ensureDir,
  listDirectory,
  isIgnorableEntry,
  isStrictlyInside,
} = require('./filesystem');
const { GLOBAL_DEFAULT_SENTINEL, ROOT_SENTINEL } = require('./filesystem/constants');
const { LAYOUT_VIDEOS, LAYOUT_TV, LAYOUTS, KIND_CHANNEL_SHOW, KIND_TITLE_SHOW, folderKey } = require('./tvShows/constants');
const libraryLayouts = require('./tvShows/libraryLayouts');
const { isNewChannelStartFolder } = require('./tvShows/folderChoice');
const { describeMainFolderUse } = require('./tvShows/mainFolder');
const { videosInFolder } = require('./tvShows/folderVideos');
const { readMappings, findEntry, withoutEntry } = require('./mediaServers/plexMappingEntries');
const { deletionBlockers, deletionBlockReason } = require('./subfolderDeletion');
const reorganizeLock = require('./reorganize/reorganizeLock');

const LAYOUT_LABELS = { [LAYOUT_VIDEOS]: 'Videos', [LAYOUT_TV]: 'TV shows' };

const SENTINELS = new Set([GLOBAL_DEFAULT_SENTINEL, ROOT_SENTINEL]);

const DOWNLOADS_FOLDER_CHECK_TIMEOUT_MS = 10 * 1000;
const TIMED_OUT = Symbol('timed out');
const MAX_NAMED_ITEMS = 20;
const CHANNEL_ATTRIBUTES = ['channel_id', 'title', 'uploader', 'enabled'];
const USERS_CHANGED_MESSAGE = 'Subfolder\'s channels or playlists changed during the delete. Try again.';

class FolderStillUsedError extends Error {}

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
const channelNameOf = (channel) => channel.uploader || channel.title || channel.channel_id;
const playlistNameOf = (playlist) => playlist.title || playlist.playlist_id;

function isRealName(value) {
  return typeof value === 'string' && value.trim() !== '' && !SENTINELS.has(value.trim());
}

/** The first MAX_NAMED_ITEMS of a sorted list, and how many were left out. */
function named(items) {
  return { items: items.slice(0, MAX_NAMED_ITEMS), more: Math.max(0, items.length - MAX_NAMED_ITEMS) };
}

// A video's first-level folder: the first path segment below its library
// root (its channel folder in a Videos folder, its show folder in a TV shows folder).
function groupByFirstLevel(videos) {
  const groups = new Map();
  for (const video of videos) {
    const mediaPath = video.filePath || video.audioFilePath;
    const [name] = path.relative(video.libraryRoot, mediaPath).split(path.sep);
    const group = groups.get(name) || { name, videoCount: 0, rowChannelId: null, rowChannelName: null };
    group.videoCount += 1;
    if (!group.rowChannelId && video.channel_id) {
      group.rowChannelId = video.channel_id;
      group.rowChannelName = video.youTubeChannelName || null;
    }
    groups.set(name, group);
  }
  return [...groups.values()];
}

// A show folder belongs to its show row's channel, the active show first.
function showOwnersByFolder(shows) {
  const owners = new Map();
  for (const show of shows) {
    if (!owners.has(show.folder_name) || show.retired_at === null) owners.set(show.folder_name, show.channel_id);
  }
  return owners;
}

function makeError(message, status, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function layoutFixedError(name, existingLayout) {
  return makeError(
    `${buildSubfolderSegment(name)} already exists as a ${LAYOUT_LABELS[existingLayout]} folder. A folder's type cannot be changed.`,
    409,
    'LAYOUT_FIXED'
  );
}

// The download pause's check, not checkLibraryAvailable: that one fails a new
// install (an empty root, or the empty __Videos it creates) and every empty
// __folder, including each TV folder this creates. A check that throws or
// outlasts the time limit does not block, as for the other callers.
async function downloadsFolderUnavailable() {
  let timer;
  const timeLimit = new Promise((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), DOWNLOADS_FOLDER_CHECK_TIMEOUT_MS);
    if (typeof timer.unref === 'function') timer.unref();
  });
  try {
    const outcome = await Promise.race([downloadsFolderBlock(configModule.directoryPath, Video), timeLimit]);
    if (outcome !== TIMED_OUT) return outcome !== null;
    logger.warn(
      { timeoutMs: DOWNLOADS_FOLDER_CHECK_TIMEOUT_MS },
      'The downloads folder check did not answer in time before adding a TV shows folder; adding it anyway'
    );
    return false;
  } catch (err) {
    logger.warn({ err }, 'Could not check the downloads folder before adding a TV shows folder; adding it anyway');
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function directoryHasAnyEntry(dirPath) {
  try {
    const entries = await fsPromises.readdir(dirPath);
    return entries.length > 0;
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
    throw error;
  }
}

class SubfolderModule {
  /**
   * Names currently mapped to a Plex library (clean, non-null only).
   * @returns {string[]}
   */
  _plexMappingSubfolders() {
    const raw = configModule.getConfig().plexSubfolderLibraryMappings;
    const mappings = Array.isArray(raw) ? raw : [];
    return mappings
      .filter((m) => m && typeof m === 'object' && isRealName(m.subfolder))
      .map((m) => m.subfolder.trim());
  }

  /**
   * Deduped union of the registry, the config default, and Plex mappings.
   * @returns {Promise<string[]>} __-prefixed, sorted
   */
  async getAll() {
    const rows = await Subfolder.findAll({ attributes: ['name'] });

    const byKey = new Map(); // lowercased -> original
    const add = (name) => {
      if (!isRealName(name)) return;
      const clean = name.trim();
      const key = clean.toLowerCase();
      if (!byKey.has(key)) byKey.set(key, clean);
    };

    rows.forEach((r) => add(r.name));
    add(configModule.getDefaultSubfolder());
    this._plexMappingSubfolders().forEach(add);

    return Array.from(byKey.values())
      .map((name) => buildSubfolderSegment(name))
      .sort();
  }

  /**
   * Tally how many rows reference each clean subfolder name, folded to lowercase
   * to match the registry's case-insensitive collation.
   * @param {Object} Model - Sequelize model (Channel or Playlist)
   * @param {string} column - The subfolder column name
   * @param {Object} where - Which rows count
   * @returns {Promise<Map<string, number>>} lowercased name -> count
   */
  async _tally(Model, column, where) {
    const rows = await Model.findAll({ where, attributes: [column] });
    const counts = new Map();
    for (const row of rows) {
      const value = row[column];
      if (!isRealName(value)) continue;
      const key = value.trim().toLowerCase();
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
  }

  // null when a stored name (a hand-edited default folder or Plex mapping)
  // leads out of the downloads folder: such a folder has no directory.
  _folderPath(clean) {
    const root = configModule.directoryPath;
    const dirPath = path.join(root, buildSubfolderSegment(clean));
    return isStrictlyInside(dirPath, root) ? dirPath : null;
  }

  _isDefaultFolder(clean) {
    const def = configModule.getDefaultSubfolder();
    return !!(def && def.toLowerCase() === clean.toLowerCase());
  }

  /**
   * Channels by YouTube id: the ones already loaded, plus a lookup of the rest.
   * @returns {Promise<Map<string, Object>>}
   */
  async _channelsById(ids, loaded) {
    const byId = new Map(loaded.map((channel) => [channel.channel_id, channel]));
    const missing = [...new Set(ids.filter((id) => id && !byId.has(id)))];
    if (missing.length > 0) {
      const rows = await Channel.findAll({ where: { channel_id: missing }, attributes: CHANNEL_ATTRIBUTES, raw: true });
      rows.forEach((channel) => byId.set(channel.channel_id, channel));
    }
    return byId;
  }

  /** First-level entries of the directory that hold files and are not in `tracked`. */
  async _untrackedEntries(dirPath, tracked) {
    const untracked = [];
    for (const entry of await listDirectory(dirPath)) {
      if (tracked.has(entry.name)) continue;
      const holdsFiles = entry.isDirectory()
        ? await directoryHasFiles(path.join(dirPath, entry.name))
        : !isIgnorableEntry(entry.name);
      if (holdsFiles) untracked.push(entry.name);
    }
    return untracked.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }

  /** The files blocker's detail: the first-level folders of the videos on record, with their owners. */
  async _filesDetail({ dirPath, videos, shows, folderChannels, hasFiles }) {
    const showOwners = showOwnersByFolder(shows);
    const groups = groupByFirstLevel(videos).map((group) => ({
      ...group,
      channelId: showOwners.get(group.name) || group.rowChannelId,
    }));
    const channels = await this._channelsById(groups.map((group) => group.channelId), folderChannels);
    const items = groups.map((group) => {
      const channel = group.channelId ? channels.get(group.channelId) : null;
      const rowName = group.channelId === group.rowChannelId ? group.rowChannelName : null;
      return {
        name: group.name,
        videoCount: group.videoCount,
        channelId: group.channelId || null,
        channelName: channel ? channelNameOf(channel) : rowName,
        subscribed: channel ? Boolean(channel.enabled) : null,
      };
    }).sort(byName);
    const untracked = hasFiles ? await this._untrackedEntries(dirPath, new Set(items.map((item) => item.name))) : [];
    return { ...named(items), untracked };
  }

  /**
   * The usage numbers deletionBlockers reads and the full description of a delete.
   * @param {string} clean - Clean subfolder name (no __ prefix)
   */
  async _deletionState(clean) {
    const dirPath = this._folderPath(clean);
    const [channels, playlists, shows, videos, hasFiles] = await Promise.all([
      Channel.findAll({ where: { sub_folder: clean }, attributes: CHANNEL_ATTRIBUTES, raw: true }),
      Playlist.findAll({
        where: { default_sub_folder: clean }, attributes: ['playlist_id', 'title', 'enabled'], raw: true,
      }),
      // Title shows only name their folders on disk; resting ones are not retired.
      TvShow.findAll({
        where: { kind: [KIND_CHANNEL_SHOW, KIND_TITLE_SHOW], library_folder: clean },
        attributes: ['channel_id', 'kind', 'folder_name', 'retired_at'],
        raw: true,
      }),
      videosInFolder(clean),
      dirPath ? directoryHasFiles(dirPath) : false,
    ]);
    const subscribed = channels.filter((channel) => channel.enabled);
    const followed = playlists.filter((playlist) => playlist.enabled);
    const usage = {
      channels: subscribed.length,
      playlists: followed.length,
      isDefault: this._isDefaultFolder(clean),
      isNewChannelStart: isNewChannelStartFolder(clean),
      hasFiles,
      fileCount: videos.length,
    };

    const blockers = [];
    for (const blocker of deletionBlockers(usage)) {
      if (blocker.code === 'channels') {
        const items = subscribed.map((channel) => ({ channelId: channel.channel_id, name: channelNameOf(channel) }));
        blockers.push({ ...blocker, ...named(items.sort(byName)) });
      } else if (blocker.code === 'playlists') {
        const items = followed.map((playlist) => ({ playlistId: playlist.playlist_id, name: playlistNameOf(playlist) }));
        blockers.push({ ...blocker, ...named(items.sort(byName)) });
      } else if (blocker.code === 'files') {
        blockers.push({ ...blocker, ...(await this._filesDetail({ dirPath, videos, shows, folderChannels: channels, hasFiles })) });
      } else {
        blockers.push(blocker);
      }
    }

    const activeShowChannels = new Set(shows
      .filter((show) => show.kind === KIND_CHANNEL_SHOW && show.retired_at === null)
      .map((show) => show.channel_id));
    const resets = {
      channels: channels
        .filter((channel) => !channel.enabled)
        .map((channel) => ({
          channelId: channel.channel_id,
          name: channelNameOf(channel),
          retiresShow: activeShowChannels.has(channel.channel_id),
        }))
        .sort(byName),
      playlists: playlists
        .filter((playlist) => !playlist.enabled)
        .map((playlist) => ({ playlistId: playlist.playlist_id, name: playlistNameOf(playlist) }))
        .sort(byName),
    };

    return {
      usage,
      description: {
        deletable: blockers.length === 0,
        blockers,
        resets,
        removesPlexMapping: findEntry(readMappings(configModule.getConfig()), clean) !== null,
      },
    };
  }

  /**
   * Everything that stops a folder's delete, and what the delete changes when
   * nothing does: the unsubscribed channels and unfollowed playlists it sets
   * back to the default folder (retiring their active shows in this folder),
   * and whether it removes the folder's Plex mapping. Channels and playlists
   * match the name the way the database collation does (ignoring case).
   * @param {string} name - Clean subfolder name (no __ prefix)
   * @returns {Promise<{deletable: boolean, blockers: Object[], resets: {channels: Object[], playlists: Object[]},
   *   removesPlexMapping: boolean}>}
   */
  async describeDeletion(name) {
    const { description } = await this._deletionState((name || '').trim());
    return description;
  }

  /**
   * Usage breakdown per subfolder so the UI can show where each is used and
   * whether it's deletable, without attempting a delete.
   * @returns {Promise<Array<{name:string, displayName:string, usage:object, deletable:boolean}>>}
   */
  async getUsage() {
    const rows = await Subfolder.findAll({ attributes: ['name', 'layout'] });
    const layoutByKey = new Map(rows.map((r) => [r.name.trim().toLowerCase(), r.layout || LAYOUT_VIDEOS]));

    const byKey = new Map(); // lowercased -> original (first-seen casing)
    const add = (name) => {
      if (!isRealName(name)) return;
      const clean = name.trim();
      const key = clean.toLowerCase();
      if (!byKey.has(key)) byKey.set(key, clean);
    };
    rows.forEach((r) => add(r.name));
    add(configModule.getDefaultSubfolder());
    this._plexMappingSubfolders().forEach(add);

    const [channelTally, playlistTally] = await Promise.all([
      this._tally(Channel, 'sub_folder', { enabled: true }),
      this._tally(Playlist, 'default_sub_folder', { enabled: true }),
    ]);
    const def = configModule.getDefaultSubfolder();
    const defaultKey = def ? def.trim().toLowerCase() : null;
    const plexKeys = new Set(this._plexMappingSubfolders().map((s) => s.toLowerCase()));

    const items = await Promise.all(
      Array.from(byKey.entries()).map(async ([key, clean]) => {
        const dirPath = this._folderPath(clean);
        const hasFiles = dirPath ? await directoryHasFiles(dirPath) : false;
        const usage = {
          channels: channelTally.get(key) || 0,
          playlists: playlistTally.get(key) || 0,
          isDefault: defaultKey === key,
          isNewChannelStart: isNewChannelStartFolder(clean),
          plexMapped: plexKeys.has(key),
          hasFiles,
        };
        // Videos on record are not read here (a scan of every video); the
        // delete itself still refuses a folder that has them.
        return {
          name: clean,
          displayName: buildSubfolderSegment(clean),
          layout: layoutByKey.get(key) || LAYOUT_VIDEOS,
          usage,
          deletable: deletionBlockers({ ...usage, fileCount: 0 }).length === 0,
        };
      })
    );

    return items.sort((a, b) => a.displayName.localeCompare(b.displayName));
  }

  /**
   * Idempotently register a subfolder name. Ignores sentinels/null/empty.
   * @param {string} name
   * @returns {Promise<void>}
   */
  async register(name) {
    if (!isRealName(name)) return;
    const clean = name.trim();
    try {
      await Subfolder.findOrCreate({ where: { name: clean }, defaults: { name: clean } });
    } catch (err) {
      // Unique-constraint race under case/accent-insensitive collation: treat as success.
      if (err && err.name === 'SequelizeUniqueConstraintError') return;
      logger.warn({ err, name: clean }, 'Failed to register subfolder');
    }
  }

  /**
   * Answer from the database row when the name already exists: the row's
   * result when the layout matches, LAYOUT_FIXED when it does not.
   * @returns {Promise<{name:string, layout:string, created:boolean}|null>}
   */
  async _existingResult(clean, layout) {
    const row = await Subfolder.findOne({ where: { name: clean } });
    if (!row) return null;
    const rowLayout = row.layout || LAYOUT_VIDEOS;
    if (rowLayout !== layout) throw layoutFixedError(row.name, rowLayout);
    return { name: row.name, layout, created: false };
  }

  /**
   * Create a subfolder with a layout that can never change afterwards.
   * @param {string} name
   * @param {{layout?: string, reorganizing?: boolean}} [options] - reorganizing: the main folder move adds
   *   its TV shows folder while it holds the move lock
   * @returns {Promise<{name:string, layout:string, created:boolean}>}
   * @throws {Error} with .status and .code
   */
  async create(name, { layout = LAYOUT_VIDEOS, reorganizing = false } = {}) {
    if (!LAYOUTS.includes(layout)) {
      throw makeError('layout must be "videos" or "tv"', 400, 'INVALID_LAYOUT');
    }
    if (layout === LAYOUT_TV && !reorganizing) reorganizeLock.assertInactive();
    const clean = (name || '').trim();

    const existing = await this._existingResult(clean, layout);
    if (existing) return existing;

    if (layout === LAYOUT_TV) {
      const key = folderKey(clean);
      const known = (await this.getAll()).some((segment) => folderKey(segment.slice(2)) === key);
      if (known) throw layoutFixedError(clean, LAYOUT_VIDEOS);

      const dirPath = path.join(configModule.directoryPath, buildSubfolderSegment(clean));
      if (await directoryHasAnyEntry(dirPath)) {
        throw makeError(
          `${buildSubfolderSegment(clean)} already has files in it. A TV shows folder has to start empty.`,
          409,
          'FOLDER_NOT_EMPTY'
        );
      }

      // An unmounted share lists as an empty directory, and a __folder made on
      // its bare mount point would hide that from the wrong-mount guards.
      if (await downloadsFolderUnavailable()) {
        throw makeError(
          'The downloads folder looks unavailable right now. A TV shows folder cannot be added until it is back.',
          409,
          'LIBRARY_UNAVAILABLE'
        );
      }

      const mainFolder = await describeMainFolderUse();
      if (mainFolder.inUse) {
        const err = makeError(
          'Videos are still saved directly in the downloads folder. They have to move into a folder before a TV shows folder can be added.',
          409,
          'MAIN_FOLDER_IN_USE'
        );
        err.mainFolder = mainFolder;
        throw err;
      }

      await ensureDir(dirPath);
    }

    try {
      await Subfolder.create({ name: clean, layout });
    } catch (err) {
      if (err && err.name === 'SequelizeUniqueConstraintError') {
        const raced = await this._existingResult(clean, layout);
        if (raced) return raced;
      }
      throw err;
    }
    libraryLayouts.noteFolder(clean, layout);
    return { name: clean, layout, created: true };
  }

  async _applyResets(clean, resets, transaction) {
    const channelIds = resets.channels.map((channel) => channel.channelId);
    const playlistIds = resets.playlists.map((playlist) => playlist.playlistId);
    const retiringIds = resets.channels.filter((channel) => channel.retiresShow).map((channel) => channel.channelId);
    if (channelIds.length > 0) {
      await Channel.update(
        { sub_folder: GLOBAL_DEFAULT_SENTINEL },
        { where: { channel_id: channelIds, sub_folder: clean, enabled: false }, transaction }
      );
    }
    if (playlistIds.length > 0) {
      await Playlist.update(
        { default_sub_folder: GLOBAL_DEFAULT_SENTINEL },
        { where: { playlist_id: playlistIds, default_sub_folder: clean, enabled: false }, transaction }
      );
    }
    if (retiringIds.length > 0) {
      await TvShow.update(
        { retired_at: new Date() },
        { where: { kind: KIND_CHANNEL_SHOW, channel_id: retiringIds, library_folder: clean, retired_at: null }, transaction }
      );
    }
  }

  // A channel or playlist re-subscribed or pointed at the folder since the
  // description still names it after the resets: roll the delete back.
  async _assertUnused(clean, transaction) {
    const channels = await Channel.count({ where: { sub_folder: clean }, transaction });
    const playlists = await Playlist.count({ where: { default_sub_folder: clean }, transaction });
    if (channels > 0 || playlists > 0) throw new FolderStillUsedError();
  }

  _blockedError(usage, description, fallbackMessage) {
    const err = makeError(deletionBlockReason(usage) || fallbackMessage, 409);
    err.blockers = description.blockers;
    return err;
  }

  /** @returns {Object[]|null} the mapping list as saved, or null when no entry was removed */
  _removePlexMapping(clean) {
    const config = configModule.getConfig();
    const mappings = readMappings(config);
    const entry = findEntry(mappings, clean);
    if (!entry) return null;
    const next = withoutEntry(mappings, clean);
    try {
      configModule.updateConfig({ ...config, plexSubfolderLibraryMappings: next });
    } catch (err) {
      logger.warn({ err, subfolder: clean }, 'Deleted the folder but could not remove its Plex library mapping');
      return null;
    }
    logger.info({ subfolder: clean, libraryId: entry.libraryId }, 'Removed the deleted folder\'s Plex library mapping');
    return next;
  }

  /**
   * Delete a subfolder when nothing blocks it (describeDeletion). The resets,
   * the shows' retirement and the row's removal happen in one transaction. A
   * folder known only from a Plex mapping has no row; its delete removes the
   * mapping.
   * @param {string} name
   * @returns {Promise<{resets: {channels: Object[], playlists: Object[]}, removedPlexMapping: boolean,
   *   plexSubfolderLibraryMappings?: Object[]}>} the mapping list as saved, when an entry was removed
   * @throws {Error} with .status 400, 404 (unknown) or 409 (blocked, with .blockers)
   */
  async delete(name) {
    reorganizeLock.assertInactive();
    const clean = (name || '').trim();
    if (!clean) throw makeError('Invalid subfolder name', 400);

    const hasRow = (await Subfolder.count({ where: { name: clean } })) > 0;
    const mapped = findEntry(readMappings(configModule.getConfig()), clean) !== null;
    if (!hasRow && !mapped && !this._isDefaultFolder(clean)) throw makeError('Subfolder not found', 404);

    const { usage, description } = await this._deletionState(clean);
    if (!description.deletable) throw this._blockedError(usage, description);

    const { resets } = description;
    try {
      await sequelize.transaction(async (transaction) => {
        await this._applyResets(clean, resets, transaction);
        await this._assertUnused(clean, transaction);
        if (hasRow) await Subfolder.destroy({ where: { name: clean }, transaction });
      });
    } catch (err) {
      if (!(err instanceof FolderStillUsedError)) throw err;
      const fresh = await this._deletionState(clean);
      throw this._blockedError(fresh.usage, fresh.description, USERS_CHANGED_MESSAGE);
    }
    if (hasRow) libraryLayouts.forgetFolder(clean);
    const savedMappings = description.removesPlexMapping ? this._removePlexMapping(clean) : null;
    // Best-effort, non-recursive cleanup of the now-empty directory.
    const dirPath = this._folderPath(clean);
    if (dirPath) await removeIfEmpty(dirPath);
    const result = { resets, removedPlexMapping: savedMappings !== null };
    if (savedMappings) result.plexSubfolderLibraryMappings = savedMappings;
    return result;
  }
}

module.exports = new SubfolderModule();
