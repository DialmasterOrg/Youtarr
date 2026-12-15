/**
 * Which subscribed channel a download belongs to. A video uploaded by a second
 * channel (VEVO, Topic) that a subscribed channel shows keeps the uploader's
 * id in videos.channel_id; the post-processor stores the channel it was
 * downloaded for in videos.owner_channel_id. The owner of a video is its
 * classification's channel, else owner_channel_id, else channel_id.
 *
 * Requires model files directly, never the models index: tests that replace
 * model files with plain objects load this module. Holds no cache, timer or
 * lock: the per-video post-processor loads it in its own process.
 */

const path = require('path');
const { Op } = require('sequelize');
const Video = require('../models/video');
const Channel = require('../models/channel');
const ChannelVideo = require('../models/channelvideo');
const VideoClassification = require('../models/videoclassification');
const configModule = require('./configModule');
const libraryLayouts = require('./tvShows/libraryLayouts');
const { escapeLike } = require('./libraryRootCheck');
const { resolveChannelFolderName } = require('./filesystem/pathBuilder');
const { resolveLibraryFolder } = require('./filesystem/showFolderCleanup');
const { STRICT_CHANNEL_ID_PATTERN } = require('./constants/youtube');

const PATH_COLUMNS = ['filePath', 'audioFilePath'];
const REQUIRED_ATTRIBUTES = ['id', 'youtubeId', 'channel_id', ...PATH_COLUMNS];

/**
 * The channel whose tab yt-dlp walked to reach this video: info.json
 * playlist_id when it is a channel id and playlist_channel_id is absent or
 * the same. A playlist walk never answers (its id is not a channel id).
 * @param {*} info - Parsed info.json, or anything else
 * @returns {string|null}
 */
function walkedChannelIdOf(info) {
  if (!info || typeof info !== 'object' || Array.isArray(info)) return null;
  const { playlist_id: playlistId, playlist_channel_id: playlistChannelId } = info;
  if (typeof playlistId !== 'string' || !STRICT_CHANNEL_ID_PATTERN.test(playlistId)) return null;
  if (playlistChannelId === undefined || playlistChannelId === null) return playlistId;
  return playlistChannelId === playlistId ? playlistId : null;
}

/**
 * A videos where matching the rows the channel owns by their row: its stored
 * owner, or its own channel with no owner stored. Classifications are the
 * caller's to add.
 * @param {string} channelId
 * @returns {Object}
 */
function ownedWhere(channelId) {
  return {
    [Op.or]: [
      { owner_channel_id: channelId },
      { channel_id: channelId, owner_channel_id: null },
    ],
  };
}

/**
 * @param {{channel_id?: string|null, owner_channel_id?: string|null}|null} video
 * @param {{channel_id?: string|null}|null} [classification]
 * @returns {string|null}
 */
function ownerIdOf(video, classification = null) {
  return (classification && classification.channel_id)
    || (video && video.owner_channel_id)
    || (video && video.channel_id)
    || null;
}

/**
 * The ids among channelIds that have no channels row at all (subscribed or
 * not). One query; none for no ids.
 * @param {Array<string|null>} channelIds
 * @returns {Promise<Set<string>>}
 */
async function untrackedChannelIds(channelIds) {
  const ids = [...new Set((channelIds || []).filter(Boolean))];
  if (ids.length === 0) return new Set();
  const rows = await Channel.findAll({ where: { channel_id: ids }, attributes: ['channel_id'], raw: true });
  const tracked = new Set(rows.map((row) => row.channel_id));
  return new Set(ids.filter((id) => !tracked.has(id)));
}

/**
 * The rows no channels row but channelId can claim: the uploader
 * (row.channel_id) and every other channel listing the video have no channels
 * row. A row another channels row lists is that channel's to take, or
 * nobody's when two do, so a video is never in two channels' scopes. Two
 * queries; none for no rows.
 * @param {string} channelId
 * @param {Array<{youtubeId: string, channel_id: string|null}>} rows
 * @returns {Promise<Array<Object>>} the rows kept, in order
 */
async function unclaimedRows(channelId, rows) {
  if (!rows || rows.length === 0) return [];
  const otherListers = new Map();
  const listerRows = await ChannelVideo.findAll({
    where: { youtube_id: [...new Set(rows.map((row) => row.youtubeId))] },
    attributes: ['youtube_id', 'channel_id'],
    raw: true,
  });
  for (const row of listerRows) {
    if (!row.channel_id || row.channel_id === channelId) continue;
    if (!otherListers.has(row.youtube_id)) otherListers.set(row.youtube_id, []);
    otherListers.get(row.youtube_id).push(row.channel_id);
  }
  const untracked = await untrackedChannelIds([
    ...rows.map((row) => row.channel_id),
    ...[...otherListers.values()].flat(),
  ]);
  return rows.filter((row) => untracked.has(row.channel_id)
    && (otherListers.get(row.youtubeId) || []).every((listerId) => untracked.has(listerId)));
}

/**
 * The channel each video already belongs to, by the owner rule: its
 * classification's channel, else videos.owner_channel_id. Videos with
 * neither are left out. At most two queries; none for no ids.
 * @param {Array<string|null>} youtubeIds
 * @returns {Promise<Map<string, string>>} youtube id -> channel id
 */
async function storedOwnerIds(youtubeIds) {
  const ids = [...new Set((youtubeIds || []).filter(Boolean))];
  const owners = new Map();
  if (ids.length === 0) return owners;
  const classified = await VideoClassification.findAll({
    where: { youtube_id: ids },
    attributes: ['youtube_id', 'channel_id'],
    raw: true,
  });
  for (const row of classified) {
    if (row.channel_id) owners.set(row.youtube_id, row.channel_id);
  }
  const rest = ids.filter((id) => !owners.has(id));
  if (rest.length === 0) return owners;
  const stored = await Video.findAll({
    where: { youtubeId: rest, owner_channel_id: { [Op.ne]: null } },
    attributes: ['youtubeId', 'owner_channel_id'],
    raw: true,
  });
  for (const row of stored) {
    if (row.owner_channel_id) owners.set(row.youtubeId, row.owner_channel_id);
  }
  return owners;
}

function unownedWhere(channelId) {
  return { removed: false, owner_channel_id: null, channel_id: { [Op.ne]: channelId } };
}

async function listedRows(channelId, attributes) {
  const listed = await ChannelVideo.findAll({ where: { channel_id: channelId }, attributes: ['youtube_id'], raw: true });
  if (listed.length === 0) return [];
  return Video.findAll({
    where: { ...unownedWhere(channelId), youtubeId: listed.map((row) => row.youtube_id) },
    attributes,
    raw: true,
  });
}

async function folderNameShared(channelId, folderName) {
  const count = await Channel.count({
    where: {
      channel_id: { [Op.ne]: channelId },
      [Op.or]: [
        { folder_name: folderName },
        { folder_name: { [Op.or]: [null, ''] }, uploader: folderName },
      ],
    },
  });
  return count > 0;
}

// The path lies in <a Videos folder or the main folder>/<folderName>/.
function isInChannelFolder(filePath, folderName) {
  if (!filePath) return false;
  const location = resolveLibraryFolder(filePath, configModule.directoryPath);
  if (!location || libraryLayouts.isTvFolder(location.libraryFolder)) return false;
  const segments = path.relative(location.libraryRoot, path.resolve(filePath)).split(path.sep);
  return segments.length > 1 && segments[0] === folderName;
}

async function folderRows(channel, attributes) {
  const folderName = resolveChannelFolderName(channel);
  if (!folderName) return [];
  if (await folderNameShared(channel.channel_id, folderName)) return [];
  const pattern = `%${escapeLike(`${path.sep}${folderName}${path.sep}`)}%`;
  const rows = await Video.findAll({
    where: {
      ...unownedWhere(channel.channel_id),
      [Op.or]: PATH_COLUMNS.map((column) => ({ [column]: { [Op.like]: pattern } })),
    },
    attributes,
    raw: true,
  });
  return rows.filter((row) => PATH_COLUMNS.some((column) => isInChannelFolder(row[column], folderName)));
}

/**
 * Present downloads made before owners were stored that the channel takes:
 * no owner stored, no classification, an own channel with no channels row,
 * no other channels row listing them, and which (a) the channel lists, or
 * (b) lie in a Videos folder or the main folder under the channel's folder
 * name when no other channels row has that name. Read-only; at most seven
 * queries whatever the listing size, and none without a TV shows folder (the
 * only installs that read owners).
 * @param {{channel_id: string, folder_name?: string|null, uploader?: string|null}} channel
 * @param {string[]} attributes - Videos attributes to answer (the ones this needs are added)
 * @returns {Promise<Array<Object>>} raw videos rows
 */
async function adoptableRows(channel, attributes) {
  if (!channel || !channel.channel_id || !libraryLayouts.hasTvFolders()) return [];
  const wanted = [...new Set([...(attributes || []), ...REQUIRED_ATTRIBUTES])];

  const byId = new Map();
  for (const row of [...await listedRows(channel.channel_id, wanted), ...await folderRows(channel, wanted)]) {
    if (!byId.has(row.id)) byId.set(row.id, row);
  }
  const candidates = await unclaimedRows(channel.channel_id, [...byId.values()]);
  if (candidates.length === 0) return [];

  const classified = new Set((await VideoClassification.findAll({
    where: { youtube_id: candidates.map((row) => row.youtubeId) },
    attributes: ['youtube_id'],
    raw: true,
  })).map((row) => row.youtube_id));
  return candidates.filter((row) => !classified.has(row.youtubeId));
}

module.exports = {
  walkedChannelIdOf,
  ownedWhere,
  ownerIdOf,
  untrackedChannelIds,
  unclaimedRows,
  storedOwnerIds,
  adoptableRows,
};
