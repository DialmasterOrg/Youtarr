/**
 * Why a library folder cannot be deleted. One rule for the DELETE guard
 * (which answers with the first reason) and the usage listing, so they cannot
 * drift. A Plex refresh mapping is no reason: the delete removes it. Only
 * subscribed channels and followed playlists count; the delete resets the
 * others to the default folder.
 *
 * @typedef {{channels: number, playlists: number, isDefault: boolean, isNewChannelStart?: boolean,
 *   hasFiles: boolean, fileCount: number}} FolderUsage
 */

const BLOCK_REASONS = {
  channels: (usage) => `Subfolder is in use by ${usage.channels} channel(s)`,
  playlists: (usage) => `Subfolder is in use by ${usage.playlists} playlist(s)`,
  default: () => 'Subfolder is the global default and cannot be deleted',
  newChannels: () => 'New channels start as TV shows in this subfolder, so it cannot be deleted',
  files: () => 'Subfolder still contains downloaded files and cannot be deleted',
};

/**
 * @param {FolderUsage} usage - fileCount is the videos on record in the folder;
 *   hasFiles is what the directory holds, which reads empty on an unmounted share;
 *   isNewChannelStart: the newChannelTvFolder setting names this folder
 * @returns {Array<{code: 'channels'|'playlists'|'default'|'newChannels'|'files', count?: number}>}
 */
function deletionBlockers({ channels, playlists, isDefault, isNewChannelStart, hasFiles, fileCount }) {
  const blockers = [];
  if (channels > 0) blockers.push({ code: 'channels', count: channels });
  if (playlists > 0) blockers.push({ code: 'playlists', count: playlists });
  if (isDefault) blockers.push({ code: 'default' });
  if (isNewChannelStart) blockers.push({ code: 'newChannels' });
  if (hasFiles || fileCount > 0) blockers.push({ code: 'files', count: fileCount || 0 });
  return blockers;
}

/**
 * @param {FolderUsage} usage
 * @returns {string|null} the first reason, as the DELETE route answers it
 */
function deletionBlockReason(usage) {
  const [first] = deletionBlockers(usage);
  return first ? BLOCK_REASONS[first.code](usage) : null;
}

module.exports = { deletionBlockers, deletionBlockReason };
