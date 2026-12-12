/**
 * Library folders as Settings lists them: the main downloads folder and each
 * __subfolder, with its type and whether it holds files.
 */

const Channel = require('../../models/channel');
const configModule = require('../configModule');
const subfolderModule = require('../subfolderModule');
const { LAYOUT_VIDEOS, folderKey } = require('./constants');
const libraryLayouts = require('./libraryLayouts');
const { describeMainFolderUse } = require('./mainFolder');
const { describeUsage, effectiveFolderOf } = require('./folderUsage');

/**
 * @param {Object} [options]
 * @param {Array<'usage'|'files'>} [options.include] - add usage fields / the downloaded video count
 * @returns {Promise<Array<{name: string, layout: string, isDefault: boolean, hasFiles: boolean, channels: number,
 *   inUse?: boolean}>>} name '' is the main folder, listed first; inUse on the main folder only
 *   (describeMainFolderUse: what a TV shows folder's create refuses on)
 */
async function listLibraryFolders({ include = [] } = {}) {
  const [usage, channels, mainUse] = await Promise.all([
    subfolderModule.getUsage(),
    Channel.findAll({ where: { enabled: true }, attributes: ['sub_folder'] }),
    describeMainFolderUse(),
  ]);
  const channelCounts = new Map();
  for (const channel of channels) {
    const key = folderKey(effectiveFolderOf(channel.sub_folder));
    channelCounts.set(key, (channelCounts.get(key) || 0) + 1);
  }
  const main = {
    name: '',
    layout: LAYOUT_VIDEOS,
    isDefault: !configModule.getDefaultSubfolder(),
    hasFiles: mainUse.folders.length > 0,
    channels: channelCounts.get('') || 0,
    inUse: mainUse.inUse,
  };
  const subfolders = usage.map((item) => ({
    name: item.name,
    layout: libraryLayouts.layoutOf(item.name),
    isDefault: item.usage.isDefault,
    hasFiles: item.usage.hasFiles,
    channels: channelCounts.get(folderKey(item.name)) || 0,
  }));
  const folders = [main, ...subfolders];
  if (include.length === 0) return folders;
  return describeUsage(folders, { usage: include.includes('usage'), files: include.includes('files') });
}

module.exports = { listLibraryFolders };
