// YouTube id and URL formats, kept in one place.

const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

// A channel id proper (UC plus 22 characters), never a handle or playlist id.
const STRICT_CHANNEL_ID_PATTERN = /^UC[A-Za-z0-9_-]{22}$/;

const buildWatchUrl = (videoId) => `https://www.youtube.com/watch?v=${videoId}`;

const buildChannelUrl = (channelId) => `https://www.youtube.com/channel/${channelId}`;

// size is one of YouTube's thumbnail names, such as hqdefault or mqdefault.
const buildVideoThumbnailUrl = (videoId, size = 'hqdefault') =>
  `https://i.ytimg.com/vi/${videoId}/${size}.jpg`;

module.exports = { VIDEO_ID_PATTERN, STRICT_CHANNEL_ID_PATTERN, buildWatchUrl, buildChannelUrl, buildVideoThumbnailUrl };
