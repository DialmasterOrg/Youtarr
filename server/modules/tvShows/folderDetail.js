/**
 * One library folder in detail, for the Library folders page inspector
 * (GET /api/library-folders/folder/:key): the subscribed channels that chose
 * it, the channels following the default into it, the playlists that use it
 * (each with its downloaded videos in the folder), the most recently
 * downloaded video as an example, and what a delete would refuse or change.
 */

const path = require('path');
const logger = require('../../logger');
const Channel = require('../../models/channel');
const Playlist = require('../../models/playlist');
const PlaylistVideo = require('../../models/playlistvideo');
const configModule = require('../configModule');
const subfolderModule = require('../subfolderModule');
const { GLOBAL_DEFAULT_SENTINEL } = require('../filesystem/constants');
const { folderKey, LAYOUT_TV } = require('./constants');
const libraryLayouts = require('./libraryLayouts');
const { videosInFolder } = require('./folderVideos');
const { getEpisodeInfoMap } = require('./episodeInfo');
const { chosenFolderOf, effectiveFolderOf } = require('./folderUsage');
const { countActiveByChannel } = require('./titleShowQueries');
const titleShowStore = require('./titleShowStore');

// The main folder's route key; `~` can't appear in a subfolder name.
const MAIN_FOLDER_KEY = '~main';
const FOLLOWER_SAMPLE_SIZE = 3;

const byName = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' });
const channelName = (channel) => channel.uploader || channel.title || channel.channel_id;
const mediaPathOf = (video) => video.filePath || video.audioFilePath || null;

function notFoundError() {
  return Object.assign(new Error('Library folder not found'), { status: 404 });
}

async function resolveFolderName(routeKey) {
  if (routeKey === MAIN_FOLDER_KEY) return '';
  const wanted = folderKey(routeKey);
  if (!wanted) return null;
  const names = (await subfolderModule.getAll()).map((display) => display.replace(/^__/, ''));
  return names.find((name) => folderKey(name) === wanted) ?? null;
}

async function countPlaylistMembers(playlistIds, videoIds) {
  const counts = new Map();
  if (playlistIds.length === 0) return counts;
  const rows = await PlaylistVideo.findAll({
    where: { playlist_id: playlistIds }, attributes: ['playlist_id', 'youtube_id'], raw: true,
  });
  for (const row of rows) {
    if (videoIds.has(row.youtube_id)) counts.set(row.playlist_id, (counts.get(row.playlist_id) || 0) + 1);
  }
  return counts;
}

function latestDownload(videos) {
  const timeOf = (video) => (video.last_downloaded_at ? new Date(video.last_downloaded_at).getTime() : -Infinity);
  return videos.reduce((best, video) => {
    if (!best) return video;
    if (timeOf(video) !== timeOf(best)) return timeOf(video) > timeOf(best) ? video : best;
    return video.id > best.id ? video : best;
  }, null);
}

async function episodeOf(video) {
  if (!video.filePath) return null;
  try {
    const episodes = await getEpisodeInfoMap([{ youtubeId: video.youtubeId, filePath: video.filePath }]);
    return episodes.get(video.youtubeId) || null;
  } catch (err) {
    logger.warn({ err, youtubeId: video.youtubeId }, 'Could not read the example episode of a library folder');
    return null;
  }
}

// The "N shows" of each channel row of a TV shows folder. Only channels with an
// active title show (the cached answer) are counted, so a folder with none runs
// no query and every row reads 0. Decoration: a failed count gives null, and
// the rows go without it.
async function titleShowCountsOf(channelIds, folder) {
  const counts = new Map(channelIds.map((channelId) => [channelId, 0]));
  const counted = channelIds.filter((channelId) => titleShowStore.hasActiveShows(channelId));
  if (counted.length === 0) return counts;
  try {
    const found = await countActiveByChannel(counted);
    for (const channelId of counted) counts.set(channelId, found.get(channelId) || 0);
    return counts;
  } catch (err) {
    logger.warn({ err, folder }, 'Could not count the title shows of a library folder\'s channels');
    return null;
  }
}

async function exampleOf(video) {
  if (!video) return null;
  return {
    channelName: video.youTubeChannelName || '',
    title: video.youTubeVideoName || '',
    youtubeId: video.youtubeId,
    relativePath: path.relative(video.libraryRoot, mediaPathOf(video)).split(path.sep).join('/'),
    episode: await episodeOf(video),
  };
}

/**
 * @param {string} routeKey - the subfolder name, or '~main'
 */
async function getFolderDetail(routeKey) {
  const name = await resolveFolderName(routeKey);
  if (name === null) throw notFoundError();
  const key = folderKey(name);
  const [channels, playlists, videos, deletion] = await Promise.all([
    Channel.findAll({ where: { enabled: true }, attributes: ['channel_id', 'title', 'uploader', 'sub_folder'], raw: true }),
    Playlist.findAll({ where: { enabled: true }, attributes: ['playlist_id', 'title', 'default_sub_folder'], raw: true }),
    videosInFolder(name),
    name ? subfolderModule.describeDeletion(name) : null,
  ]);

  const videoIds = new Set(videos.map((video) => video.youtubeId));
  const perChannel = new Map();
  for (const video of videos) perChannel.set(video.channel_id, (perChannel.get(video.channel_id) || 0) + 1);

  const folderPlaylists = playlists.filter((playlist) => folderKey(effectiveFolderOf(playlist.default_sub_folder)) === key);
  const perPlaylist = await countPlaylistMembers(folderPlaylists.map((playlist) => playlist.playlist_id), videoIds);

  const isDefault = key === folderKey(configModule.getDefaultSubfolder());
  const followerNames = isDefault
    ? channels.filter((channel) => channel.sub_folder === GLOBAL_DEFAULT_SENTINEL).map(channelName).sort(byName)
    : [];

  const layout = libraryLayouts.layoutOf(name);
  const folderChannels = channels
    .filter((channel) => {
      const chosen = chosenFolderOf(channel.sub_folder);
      return chosen !== null && folderKey(chosen) === key;
    })
    .map((channel) => ({
      channelId: channel.channel_id, name: channelName(channel), videoCount: perChannel.get(channel.channel_id) || 0,
    }))
    .sort((a, b) => byName(a.name, b.name));
  // Title shows live only in their channel's TV shows folder.
  const titleShowCounts = layout === LAYOUT_TV
    ? await titleShowCountsOf(folderChannels.map((channel) => channel.channelId), name)
    : null;

  return {
    name,
    layout,
    channels: titleShowCounts
      ? folderChannels.map((channel) => ({ ...channel, titleShows: titleShowCounts.get(channel.channelId) }))
      : folderChannels,
    followers: { count: followerNames.length, sample: followerNames.slice(0, FOLLOWER_SAMPLE_SIZE) },
    playlists: folderPlaylists
      .map((playlist) => ({
        playlistId: playlist.playlist_id,
        name: playlist.title || playlist.playlist_id,
        videoCount: perPlaylist.get(playlist.playlist_id) || 0,
      }))
      .sort((a, b) => byName(a.name, b.name)),
    example: await exampleOf(latestDownload(videos)),
    deletion,
  };
}

module.exports = { MAIN_FOLDER_KEY, getFolderDetail };
