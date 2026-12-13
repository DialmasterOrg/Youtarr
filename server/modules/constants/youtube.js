// YouTube id and URL formats, kept in one place.

const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

// A channel id proper (UC plus 22 characters), never a handle or playlist id.
const STRICT_CHANNEL_ID_PATTERN = /^UC[A-Za-z0-9_-]{22}$/;

const buildWatchUrl = (videoId) => `https://www.youtube.com/watch?v=${videoId}`;

const buildChannelUrl = (channelId) => `https://www.youtube.com/channel/${channelId}`;

// size is one of YouTube's thumbnail names, such as hqdefault or mqdefault.
const buildVideoThumbnailUrl = (videoId, size = 'hqdefault') =>
  `https://i.ytimg.com/vi/${videoId}/${size}.jpg`;

// Thumbnail sizes that are 16:9 with no black bars, largest first.
// maxresdefault and hq720 exist only for some videos; hqdefault and
// sddefault are 4:3, letterboxed.
const WIDE_VIDEO_THUMBNAIL_SIZES = Object.freeze(['maxresdefault', 'hq720', 'mqdefault']);

module.exports = {
  VIDEO_ID_PATTERN,
  STRICT_CHANNEL_ID_PATTERN,
  WIDE_VIDEO_THUMBNAIL_SIZES,
  buildWatchUrl,
  buildChannelUrl,
  buildVideoThumbnailUrl,
};
