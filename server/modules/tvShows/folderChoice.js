const libraryLayouts = require('./libraryLayouts');
const configModule = require('../configModule');
const { GLOBAL_DEFAULT_SENTINEL, ROOT_SENTINEL } = require('../filesystem/constants');
const { folderKey } = require('./constants');

const TV_FOLDER_PER_CHANNEL_MESSAGE = 'TV shows folders are set per channel, in Channel Settings.';
const MAIN_FOLDER_UNAVAILABLE_MESSAGE = 'The main folder is not available while TV shows folders exist.';

const EMPTY_MEANS_NONE = 'none';
const EMPTY_MEANS_DEFAULT = 'default';

// '' is the main folder.
function defaultFolder() {
  return configModule.getDefaultSubfolder() || '';
}

// The folder a submitted value stands for, or null when there is nothing to judge.
function resolveFolder(value, emptyMeans) {
  if (value === undefined) return null;
  if (value === null || value === '') {
    if (emptyMeans === EMPTY_MEANS_NONE) return null;
    return emptyMeans === EMPTY_MEANS_DEFAULT ? defaultFolder() : '';
  }
  if (value === ROOT_SENTINEL) return '';
  if (value === GLOBAL_DEFAULT_SENTINEL) return defaultFolder();
  if (typeof value === 'string') return value.trim();
  return null;
}

/**
 * Why a value submitted as a videos folder (a channel's or playlist's folder,
 * the default folder) cannot be used, or null.
 * @param {*} value - the submitted value; type checks stay with the caller
 * @param {{ emptyMeans: 'none'|'default'|'main' }} options - what null or '' stands for
 * @returns {string|null}
 */
function videosFolderProblem(value, { emptyMeans }) {
  const folder = resolveFolder(value, emptyMeans);
  if (folder === null) return null;
  if (folder === '') return libraryLayouts.hasTvFolders() ? MAIN_FOLDER_UNAVAILABLE_MESSAGE : null;
  return libraryLayouts.isTvFolder(folder) ? TV_FOLDER_PER_CHANNEL_MESSAGE : null;
}

/**
 * Why a value submitted as a channel's own folder cannot be used, or null.
 * A channel's own folder is the one choice that may be a TV folder.
 * @param {*} value - the submitted sub_folder value
 * @returns {string|null}
 */
function channelFolderProblem(value) {
  if (typeof value === 'string' && libraryLayouts.isTvFolder(value)) return null;
  return videosFolderProblem(value, { emptyMeans: 'main' });
}

/**
 * The TV shows folder new channels start in (newChannelTvFolder), in its
 * registered spelling, or null. A value that names no TV shows folder (a hand
 * edit, a deleted folder) is off.
 * @returns {string|null}
 */
function newChannelStartFolder() {
  const value = (configModule.getConfig() || {}).newChannelTvFolder;
  if (typeof value !== 'string' || !value.trim()) return null;
  return libraryLayouts.tvFolderName(value);
}

/**
 * @param {string} name - Library folder name
 * @returns {boolean} Whether new channels start in this folder
 */
function isNewChannelStartFolder(name) {
  const folder = newChannelStartFolder();
  return folder !== null && folderKey(folder) === folderKey(name);
}

module.exports = {
  TV_FOLDER_PER_CHANNEL_MESSAGE,
  MAIN_FOLDER_UNAVAILABLE_MESSAGE,
  videosFolderProblem,
  channelFolderProblem,
  newChannelStartFolder,
  isNewChannelStartFolder,
};
