const Channel = require('../models/channel');
const configModule = require('./configModule');
const logger = require('../logger');
const downloadSettingsResolver = require('./download/downloadSettingsResolver');
const { tvChannelIdsAmong } = require('./tvShows/channelFolders');
const { coerceAudioFormat } = require('./tvShows/routing');

/**
 * Buckets playlist videos by their resolved COMMAND settings (resolution,
 * audioFormat, skipVideoFolder) so each bucket can share one yt-dlp invocation.
 * Routing settings (subfolder, rating) are intentionally not resolved here: they
 * are applied per-video at finalize time by the post-processor, which reads the
 * real channel from the downloaded .info.json. See downloadSettingsResolver.
 * The one exception is TV: an MP3 type is downgraded to video for a video of a
 * TV channel, since it will be saved as an episode.
 */
class PlaylistDownloadGrouper {
  async loadChannelMap(channelIds) {
    const ids = [...new Set(channelIds.filter(Boolean))];
    if (ids.length === 0) return new Map();
    // Only enabled channels contribute settings. Disabled channels (including the hidden
    // source channels auto-created during playlist sync) are invisible in the UI, so their
    // settings shouldn't override the playlist. Treat them as untracked: resolution falls
    // through to playlist -> global.
    const channels = await Channel.findAll({
      where: { channel_id: ids, enabled: true },
      attributes: ['channel_id', 'video_quality', 'audio_format', 'skip_video_folder'],
    });
    const map = new Map();
    channels.forEach((c) => map.set(c.channel_id, c));
    return map;
  }

  async buildGroups(playlist, entries, overrideSettings = {}) {
    const [channelMap, tvOwners] = await Promise.all([
      this.loadChannelMap(entries.map((e) => e.channel_id)),
      tvChannelIdsAmong(entries.map((e) => e.channel_id)),
    ]);
    const groups = new Map();
    let downgraded = 0;

    for (const entry of entries) {
      const channel = entry.channel_id ? channelMap.get(entry.channel_id) || null : null;
      const resolved = downloadSettingsResolver.resolveCommandSettings({
        override: overrideSettings,
        channel,
        playlist,
        config: configModule.config,
      });
      // Preserve the executor's audio contract: an explicitly provided
      // audioFormat wins even when it is null (= force video-only). The
      // generic resolver treats null as "no override".
      const audio = coerceAudioFormat({
        audioFormat: overrideSettings.audioFormat !== undefined
          ? overrideSettings.audioFormat
          : resolved.audioFormat,
        hardOverride: overrideSettings.subfolder,
        ownerIsTvChannel: tvOwners.has(entry.channel_id),
      });
      if (audio.downgraded) downgraded += 1;
      const { audioFormat } = audio;
      const { resolution, skipVideoFolder } = resolved;

      const key = JSON.stringify({ resolution, audioFormat, skipVideoFolder });
      if (!groups.has(key)) {
        groups.set(key, { resolution, audioFormat, skipVideoFolder, youtubeIds: [] });
      }
      groups.get(key).youtubeIds.push(entry.youtube_id);
    }

    if (downgraded > 0) {
      logger.warn(
        { playlistId: playlist.playlist_id, downgraded },
        'MP3 download type downgraded to video for videos saved as TV episodes'
      );
    }
    return Array.from(groups.values());
  }
}

module.exports = new PlaylistDownloadGrouper();
