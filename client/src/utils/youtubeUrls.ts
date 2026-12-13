const YOUTUBE_BASE_URL = 'https://www.youtube.com';
const YOUTUBE_THUMBNAIL_BASE_URL = 'https://i.ytimg.com/vi';

// The 16:9 thumbnail YouTube hosts for a video (mqdefault has no letterbox bars).
export function youtubeThumbnailUrl(youtubeId: string): string {
  return `${YOUTUBE_THUMBNAIL_BASE_URL}/${encodeURIComponent(youtubeId)}/mqdefault.jpg`;
}

export function youtubeVideoUrl(youtubeId: string): string {
  return `${YOUTUBE_BASE_URL}/watch?v=${encodeURIComponent(youtubeId)}`;
}

export function youtubeChannelUrl(channelId: string): string {
  return `${YOUTUBE_BASE_URL}/channel/${encodeURIComponent(channelId)}`;
}

export function youtubePlaylistUrl(playlistId: string): string {
  return `${YOUTUBE_BASE_URL}/playlist?list=${encodeURIComponent(playlistId)}`;
}
