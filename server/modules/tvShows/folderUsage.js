/**
 * What uses each library folder, for the Library folders page
 * (GET /api/library-folders?include=usage,files): the subscribed channels that
 * chose the folder or follow the default into it, its followed playlists, the
 * Plex refresh mapping, every reason a delete is refused, and how many
 * downloaded videos sit in the folder.
 */

const Channel = require('../../models/channel');
const Playlist = require('../../models/playlist');
const configModule = require('../configModule');
const { deletionBlockers } = require('../subfolderDeletion');
const { GLOBAL_DEFAULT_SENTINEL, ROOT_SENTINEL } = require('../filesystem/constants');
const { resolveEffectiveSubfolder } = require('../filesystem/pathBuilder');
const { readMappings, mappingOf } = require('../mediaServers/plexMappingEntries');
const { folderKey } = require('./constants');
const { isNewChannelStartFolder } = require('./folderChoice');
const { countVideosByFolder } = require('./folderVideos');

/**
 * The folder a sub_folder value names: '' for the main folder, null for a
 * value that follows the default folder.
 * @param {string|null} subFolderValue
 * @returns {string|null}
 */
function chosenFolderOf(subFolderValue) {
  if (subFolderValue === GLOBAL_DEFAULT_SENTINEL) return null;
  if (subFolderValue === ROOT_SENTINEL || typeof subFolderValue !== 'string') return '';
  return subFolderValue.trim();
}

/** The folder a sub_folder value saves to, following the default: '' for the main folder. */
function effectiveFolderOf(subFolderValue) {
  return resolveEffectiveSubfolder(subFolderValue, configModule.getDefaultSubfolder()) || '';
}

function choosesFolder(subFolderValue, key) {
  const chosen = chosenFolderOf(subFolderValue);
  return chosen !== null && folderKey(chosen) === key;
}

async function loadUsageData() {
  const [channels, playlists, videoCounts] = await Promise.all([
    Channel.findAll({ attributes: ['sub_folder', 'enabled'], raw: true }),
    Playlist.findAll({ attributes: ['default_sub_folder', 'enabled'], raw: true }),
    countVideosByFolder(),
  ]);
  return {
    channels: channels.filter((channel) => channel.enabled),
    playlists: playlists.filter((playlist) => playlist.enabled),
    videoCounts,
    defaultFolder: configModule.getDefaultSubfolder() || '',
    mappings: readMappings(configModule.getConfig()),
  };
}

function usageFields(folder, data) {
  const key = folderKey(folder.name);
  const channelsChosen = data.channels.filter((channel) => choosesFolder(channel.sub_folder, key)).length;
  const deleteBlockers = folder.name
    ? deletionBlockers({
      channels: channelsChosen,
      playlists: data.playlists.filter((playlist) => choosesFolder(playlist.default_sub_folder, key)).length,
      isDefault: folder.isDefault,
      isNewChannelStart: isNewChannelStartFolder(folder.name),
      hasFiles: folder.hasFiles,
      fileCount: data.videoCounts.get(key) || 0,
    })
    : [{ code: 'main' }];
  return {
    channelsChosen,
    channelsFollowing: key === folderKey(data.defaultFolder)
      ? data.channels.filter((channel) => channel.sub_folder === GLOBAL_DEFAULT_SENTINEL).length
      : 0,
    playlists: data.playlists.filter((playlist) => folderKey(effectiveFolderOf(playlist.default_sub_folder)) === key).length,
    plexMapping: mappingOf(data.mappings, folder.name),
    deleteBlockers,
    deletable: deleteBlockers.length === 0,
  };
}

/**
 * @param {Array<Object>} folders - listLibraryFolders() entries
 * @param {{usage?: boolean, files?: boolean}} include
 * @returns {Promise<Array<Object>>}
 */
async function describeUsage(folders, { usage = false, files = false } = {}) {
  if (!usage && !files) return folders;
  // The delete blockers need the video counts, so usage loads them too.
  const [data, counts] = await Promise.all([
    usage ? loadUsageData() : null,
    files && !usage ? countVideosByFolder() : null,
  ]);
  const videoCounts = data ? data.videoCounts : counts;
  return folders.map((folder) => ({
    ...folder,
    ...(data ? usageFields(folder, data) : {}),
    ...(files ? { fileCount: videoCounts.get(folderKey(folder.name)) || 0 } : {}),
  }));
}

module.exports = { chosenFolderOf, effectiveFolderOf, describeUsage };
