const fs = require('fs');
const path = require('path');
const { Op, QueryTypes } = require('sequelize');
const Channel = require('../../models/channel');
const Playlist = require('../../models/playlist');
const Video = require('../../models/video');
const configModule = require('../configModule');
const { escapeLike } = require('../libraryRootCheck');
const { ROOT_SENTINEL, ARR_STAGING_DIR_NAME, SUBFOLDER_PREFIX } = require('../filesystem/constants');

// Raw SQL: the first path segment under the downloads folder of each stored
// path, worked out in the database so the videos table is never loaded whole.
// The result is compared as utf8mb4_bin: the table's collation ignores case
// and accents, and two folders whose names differ only so are two on disk.
const ENTRY_SQL = {
  file_path: `
    SELECT DISTINCT SUBSTRING_INDEX(SUBSTRING(file_path, :start), :sep, 1) COLLATE utf8mb4_bin AS entry
    FROM videos
    WHERE file_path LIKE :prefix
  `,
  audio_file_path: `
    SELECT DISTINCT SUBSTRING_INDEX(SUBSTRING(audio_file_path, :start), :sep, 1) COLLATE utf8mb4_bin AS entry
    FROM videos
    WHERE audio_file_path LIKE :prefix
  `,
};

// Raw SQL: rows by the top-level entries their video and audio files are in,
// so a row with both files in one entry counts once there. :presentOnly 1
// leaves out removed rows.
const ROWS_BY_ENTRY_SQL = `
  SELECT
    SUBSTRING_INDEX(SUBSTRING(CASE WHEN file_path LIKE :prefix THEN file_path END, :start), :sep, 1)
      COLLATE utf8mb4_bin AS video_entry,
    SUBSTRING_INDEX(SUBSTRING(CASE WHEN audio_file_path LIKE :prefix THEN audio_file_path END, :start), :sep, 1)
      COLLATE utf8mb4_bin AS audio_entry,
    COUNT(*) AS row_count
  FROM videos
  WHERE (file_path LIKE :prefix OR audio_file_path LIKE :prefix)
    AND (:presentOnly = 0 OR removed = 0)
  GROUP BY video_entry, audio_entry
`;

function isLibraryEntryName(name) {
  return name !== ARR_STAGING_DIR_NAME && !name.startsWith(SUBFOLDER_PREFIX) && !name.startsWith('.');
}

// LIKE matches the folder ignoring case; SUBSTRING counts characters, which
// are code points, not JavaScript's UTF-16 units. Stored paths are
// normalized, so the setting is too.
function entryQueryReplacements(root) {
  const resolved = path.resolve(root);
  const prefix = resolved.endsWith(path.sep) ? resolved : `${resolved}${path.sep}`;
  return { prefix: `${escapeLike(prefix)}%`, start: Array.from(prefix).length + 1, sep: path.sep };
}

/**
 * The entries of the main folder a walk of it looks at: every kind of entry
 * (a video saved directly in the root is a file, and a channel folder may be
 * a symlink), without `__` folders, dot entries and `.arr-staging`.
 * @param {string} root - The downloads folder
 * @returns {Promise<fs.Dirent[]>} empty when the folder does not exist
 * @throws when the folder cannot be listed for any other reason
 */
async function listMainFolderEntries(root) {
  try {
    const entries = await fs.promises.readdir(root, { withFileTypes: true });
    return entries.filter((entry) => isLibraryEntryName(entry.name));
  } catch (err) {
    // Fail closed: only a root that is not there holds nothing.
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

async function foldersHoldingVideos(root) {
  const onDisk = (await listMainFolderEntries(root)).map((entry) => entry.name);
  if (onDisk.length === 0) return [];

  const replacements = entryQueryReplacements(root);
  const results = await Promise.all(Object.values(ENTRY_SQL).map((sql) => (
    Video.sequelize.query(sql, { replacements, type: QueryTypes.SELECT })
  )));
  const used = new Set(results.flat().map((row) => row.entry));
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

/**
 * Videos rows per top-level entry of the downloads folder they have a video
 * or audio file in, each row counted once per entry. Entries are not checked
 * against the disk.
 * @param {{ presentOnly?: boolean }} [options] - Count only rows not removed (deleted or missing)
 * @returns {Promise<Map<string, number>>} entry name -> rows
 */
async function topLevelRowCounts({ presentOnly = false } = {}) {
  const groups = await Video.sequelize.query(ROWS_BY_ENTRY_SQL, {
    replacements: { ...entryQueryReplacements(configModule.directoryPath), presentOnly: presentOnly ? 1 : 0 },
    type: QueryTypes.SELECT,
  });
  const counts = new Map();
  for (const group of groups) {
    for (const entry of new Set([group.video_entry, group.audio_entry])) {
      if (entry === null || entry === undefined) continue;
      counts.set(entry, (counts.get(entry) || 0) + Number(group.row_count));
    }
  }
  return counts;
}

module.exports = { describeMainFolderUse, topLevelRowCounts, listMainFolderEntries };
