/**
 * "New channels start as": the TV shows folder the Add channel dialog
 * preselects for a channel being added. Nothing here saves anything; the
 * user's choice in the dialog is what is subscribed.
 */

const { GLOBAL_DEFAULT_SENTINEL } = require('../filesystem/constants');
const { isMp3Format } = require('./constants');
const { newChannelStartFolder } = require('./folderChoice');
const channelFolders = require('./channelFolders');

/**
 * The TV shows folder a channel being added starts in, or null. Only an
 * unsubscribed channel that made no folder choice of its own (the creation
 * default), saves no MP3 and has no downloads starts as TV: any other would
 * be refused on subscribe or would need a move. Runs no query unless the
 * setting names an existing TV shows folder.
 * @param {Object|null} channel - channels row; without one there is nothing to check, so null
 * @returns {Promise<string|null>}
 */
async function newChannelTvFolder(channel) {
  if (!channel) return null;
  const folder = newChannelStartFolder();
  if (!folder) return null;
  if (channel.enabled) return null;
  if (channel.sub_folder !== GLOBAL_DEFAULT_SENTINEL) return null;
  if (isMp3Format(channel.audio_format)) return null;
  if (await channelFolders.channelHasDownloads(channel)) return null;
  return folder;
}

module.exports = { newChannelTvFolder };
