const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const Channel = require('../../models/channel');
const Playlist = require('../../models/playlist');
const Video = require('../../models/video');
const configModule = require('../configModule');
const { ROOT_SENTINEL, ARR_STAGING_DIR_NAME, SUBFOLDER_PREFIX } = require('../filesystem/constants');

function isLibraryEntryName(name) {
  return name !== ARR_STAGING_DIR_NAME && !name.startsWith(SUBFOLDER_PREFIX) && !name.startsWith('.');
}

// The top-level entry under the root a stored path is inside (or is), or null.
function topLevelEntry(storedPath, root) {
  if (!storedPath) return null;
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (!storedPath.startsWith(prefix)) return null;
  return storedPath.slice(prefix.length).split(path.sep)[0] || null;
}

// Every kind of entry: a video saved directly in the root is a file, and a
// channel folder may be a symlink.
async function listRootEntries(root) {
  try {
    const entries = await fs.promises.readdir(root, { withFileTypes: true });
    return entries.filter((entry) => isLibraryEntryName(entry.name)).map((entry) => entry.name);
  } catch (err) {
    // Fail closed: only a root that is not there holds nothing.
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

async function foldersHoldingVideos(root) {
  const onDisk = await listRootEntries(root);
  if (onDisk.length === 0) return [];

  const rows = await Video.findAll({ attributes: ['filePath', 'audioFilePath'], raw: true });
  const used = new Set();
  for (const row of rows) {
    used.add(topLevelEntry(row.filePath, root));
    used.add(topLevelEntry(row.audioFilePath, root));
  }
  return onDisk.filter((name) => used.has(name)).sort();
}

/**
 * What still uses the main folder (the downloads root itself): channels and
 * playlists pointed at it, the default folder, and the entries in it (folders,
 * symlinks, or video files saved directly in it) that hold downloaded videos.
 * @returns {Promise<{inUse: boolean, channels: number, playlists: number, isDefault: boolean, folders: string[]}>}
 */
async function describeMainFolderUse() {
  const [channels, playlists, folders] = await Promise.all([
    Channel.count({ where: { sub_folder: { [Op.or]: [null, '', ROOT_SENTINEL] } } }),
    Playlist.count({ where: { default_sub_folder: { [Op.or]: [null, '', ROOT_SENTINEL] } } }),
    foldersHoldingVideos(configModule.directoryPath),
  ]);
  const isDefault = !configModule.getDefaultSubfolder();
  return {
    inUse: channels > 0 || playlists > 0 || isDefault || folders.length > 0,
    channels,
    playlists,
    isDefault,
    folders,
  };
}

module.exports = { describeMainFolderUse };
