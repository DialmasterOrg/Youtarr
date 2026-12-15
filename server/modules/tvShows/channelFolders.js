/**
 * Where a channel's downloads live when its own folder is a TV folder, and
 * the queries that split channels by layout. Requires model files directly:
 * the models index builds associations that tests replacing models break.
 */

const path = require('path');
const { Op } = require('sequelize');
const Channel = require('../../models/channel');
const Video = require('../../models/video');
const VideoClassification = require('../../models/videoclassification');
const configModule = require('../configModule');
const { buildSubfolderSegment } = require('../filesystem/pathBuilder');
const { ROOT_SENTINEL, GLOBAL_DEFAULT_SENTINEL } = require('../filesystem/constants');
const { LAYOUT_TV } = require('./constants');
const libraryLayouts = require('./libraryLayouts');
const { ownedWhere, adoptableRows } = require('../videoOwner');

/**
 * The registry spelling of the TV folder the channel's own sub_folder names.
 * Sentinels never make a TV channel: the default folder is never TV.
 * @param {{sub_folder: string|null}|null} channel
 * @returns {string|null}
 */
function channelTvFolder(channel) {
  const value = channel && channel.sub_folder;
  if (!value || value === ROOT_SENTINEL || value === GLOBAL_DEFAULT_SENTINEL) return null;
  return libraryLayouts.tvFolderName(value);
}

/**
 * @param {{library_folder: string, folder_name: string}} show
 * @returns {string}
 */
function showDirectory(show) {
  return path.join(tvFolderDirectory(show.library_folder), show.folder_name);
}

/** @param {string} name - TV folder name */
function tvFolderDirectory(name) {
  return path.join(configModule.directoryPath, buildSubfolderSegment(name));
}

/**
 * True only for the directory of a registered TV folder directly under the
 * downloads root.
 * @param {string} dir
 * @returns {boolean}
 */
function isTvFolderDirectory(dir) {
  const root = path.resolve(configModule.directoryPath);
  const resolved = path.resolve(dir);
  if (path.dirname(resolved) !== root) return false;
  const segment = path.basename(resolved);
  const prefix = buildSubfolderSegment('x').slice(0, -1);
  if (!segment.startsWith(prefix)) return false;
  return libraryLayouts.layoutOf(segment.slice(prefix.length)) === LAYOUT_TV;
}

/**
 * A Sequelize condition on channels.sub_folder for a layout.
 * @param {'tv'|'videos'} layout
 * @returns {Object|null} null means no condition
 */
function layoutWhere(layout) {
  const names = libraryLayouts.tvFolderNames();
  if (names.length === 0) return layout === LAYOUT_TV ? { id: null } : null;
  if (layout === LAYOUT_TV) return { sub_folder: { [Op.in]: names } };
  return { [Op.or]: [{ sub_folder: null }, { sub_folder: { [Op.notIn]: names } }] };
}

/**
 * Ids among channelIds of channels rows (subscribed or not) whose own folder
 * is a TV folder.
 * @param {string[]} channelIds
 * @returns {Promise<Set<string>>}
 */
async function tvChannelIdsAmong(channelIds) {
  if (!libraryLayouts.hasTvFolders() || !channelIds || channelIds.length === 0) return new Set();
  const rows = await Channel.findAll({
    where: { channel_id: channelIds, sub_folder: libraryLayouts.tvFolderNames() },
    attributes: ['channel_id'],
  });
  return new Set(rows.map((row) => row.channel_id));
}

/**
 * Whether the channel has a present video: one it owns by its row (its own,
 * or a VEVO/Topic upload stored for it), one classified to it, or an older
 * download it takes (videoOwner.adoptableRows), as a move's scope does.
 * @param {{channel_id: string, folder_name?: string|null, uploader?: string|null}} channel - channels row
 * @returns {Promise<boolean>}
 */
async function channelHasDownloads(channel) {
  const channelId = channel.channel_id;
  if ((await Video.count({ where: { ...ownedWhere(channelId), removed: false } })) > 0) return true;
  const episodes = await VideoClassification.findAll({ where: { channel_id: channelId }, attributes: ['youtube_id'] });
  if (episodes.length > 0) {
    const youtubeIds = episodes.map((row) => row.youtube_id);
    if ((await Video.count({ where: { youtubeId: youtubeIds, removed: false } })) > 0) return true;
  }
  return (await adoptableRows(channel, ['id'])).length > 0;
}

module.exports = {
  channelTvFolder,
  showDirectory,
  tvFolderDirectory,
  isTvFolderDirectory,
  layoutWhere,
  tvChannelIdsAmong,
  channelHasDownloads
};
