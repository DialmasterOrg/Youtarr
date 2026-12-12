const Video = require('../models/video');
const ChannelVideo = require('../models/channelvideo');
const configModule = require('./configModule');
const logger = require('../logger');
const playlistDownloadGrouper = require('./playlistDownloadGrouper');
const downloadSettingsResolver = require('./download/downloadSettingsResolver');
const youtubeUrlParser = require('./youtubeUrlParser');
const { tvChannelIdsAmong } = require('./tvShows/channelFolders');
const libraryLayouts = require('./tvShows/libraryLayouts');
const { isMp3Format } = require('./tvShows/constants');
const { coerceAudioFormat } = require('./tvShows/routing');
const { storedOwnerIds } = require('./videoOwner');

/**
 * Buckets manually pasted URLs by their resolved pre-download settings
 * (resolution, audioFormat) so each bucket shares one yt-dlp invocation and
 * tracked channels' settings apply per video. Per-URL attribution priority:
 * videoChannelMap entry (validation-captured channelId; server cache merged
 * over the client echo upstream) -> videos.channel_id (previous download) ->
 * channelvideos listers. Only tracked AND enabled channels contribute
 * settings, mirroring finalize-time routing. File structure and routing
 * settings (subfolder, rating) are intentionally not resolved here; they
 * resolve per-video at finalize. See downloadSettingsResolver and
 * videoDownloadPostProcessFiles. The one exception is TV: an MP3 type is
 * downgraded to video for a URL whose predicted owner is a TV channel (the
 * enabled owner, else the first candidate that is a TV channel, subscribed or
 * not, else the video's stored owner), since it will be saved as an episode.
 */
class ManualDownloadGrouper {
  extractYoutubeId(url) {
    try {
      return youtubeUrlParser.normalizeUrlToVideoId(url).id;
    } catch (err) {
      return null;
    }
  }

  async buildGroups({ urls, overrideSettings = {}, videoChannelMap = null }) {
    const claimed = videoChannelMap && typeof videoChannelMap === 'object' ? videoChannelMap : {};
    const idByUrl = new Map(urls.map((url) => [url, this.extractYoutubeId(url)]));
    const ids = [...new Set([...idByUrl.values()].filter(Boolean))];

    const [videoRows, listerRows] = ids.length
      ? await Promise.all([
        Video.findAll({ where: { youtubeId: ids }, attributes: ['youtubeId', 'channel_id'] }),
        ChannelVideo.findAll({ where: { youtube_id: ids }, attributes: ['youtube_id', 'channel_id'] }),
      ])
      : [[], []];

    const ownChannelById = new Map();
    for (const row of videoRows) {
      if (row.channel_id) ownChannelById.set(row.youtubeId, row.channel_id);
    }
    const listersById = new Map();
    for (const row of listerRows) {
      if (!row.channel_id) continue;
      if (!listersById.has(row.youtube_id)) listersById.set(row.youtube_id, []);
      listersById.get(row.youtube_id).push(row.channel_id);
    }

    const candidatesFor = (id) =>
      [claimed[id], ownChannelById.get(id), ...(listersById.get(id) || [])].filter(Boolean);

    const allCandidates = [...new Set(ids.flatMap(candidatesFor))];
    const [channelMap, tvOwners] = await Promise.all([
      playlistDownloadGrouper.loadChannelMap(allCandidates),
      tvChannelIdsAmong(allCandidates),
    ]);

    const plans = urls.map((url) => {
      const id = idByUrl.get(url);
      const candidates = id ? candidatesFor(id) : [];
      const ownerId = candidates.find((candidate) => channelMap.has(candidate));
      const channel = ownerId ? channelMap.get(ownerId) : null;
      const predictedOwnerId = ownerId || candidates.find((candidate) => tvOwners.has(candidate));
      const resolved = downloadSettingsResolver.resolveCommandSettings({
        override: overrideSettings,
        channel,
        playlist: {},
        config: configModule.config,
      });
      // Preserve the executor's audio contract: an explicitly provided
      // audioFormat wins even when it is null (= force video-only). The
      // generic resolver treats null as "no override".
      const audioFormat = overrideSettings.audioFormat !== undefined
        ? overrideSettings.audioFormat
        : resolved.audioFormat;
      return { url, id, ownerId, predictedOwnerId, resolved, audioFormat };
    });
    const storedTvIds = await this.storedTvOwnerIds(plans, tvOwners, overrideSettings);

    const groups = new Map();
    let downgraded = 0;
    for (const { url, id, predictedOwnerId, resolved, audioFormat: requestedAudioFormat } of plans) {
      const audio = coerceAudioFormat({
        audioFormat: requestedAudioFormat,
        hardOverride: overrideSettings.subfolder,
        ownerIsTvChannel: tvOwners.has(predictedOwnerId) || storedTvIds.has(id),
      });
      if (audio.downgraded) downgraded += 1;
      const { audioFormat } = audio;
      const { resolution } = resolved;
      const key = JSON.stringify({ resolution, audioFormat });
      if (!groups.has(key)) {
        groups.set(key, { resolution, audioFormat, urls: [] });
      }
      groups.get(key).urls.push(url);
    }
    if (downgraded > 0) {
      logger.warn({ downgraded }, 'MP3 download type downgraded to video for videos saved as TV episodes');
    }
    return Array.from(groups.values());
  }

  // Ids of MP3 downloads with no enabled channel and no TV candidate whose
  // stored owner (videoOwner.storedOwnerIds) is a TV channel: the
  // post-processor files such a video under that owner, as an episode. Asked
  // only for an MP3 type with a TV shows folder and no folder named.
  async storedTvOwnerIds(plans, tvOwners, overrideSettings) {
    if (overrideSettings.subfolder || !libraryLayouts.hasTvFolders()) return new Set();
    const ids = plans
      .filter((plan) => plan.id && !plan.ownerId && !tvOwners.has(plan.predictedOwnerId) && isMp3Format(plan.audioFormat))
      .map((plan) => plan.id);
    if (ids.length === 0) return new Set();
    const owners = await storedOwnerIds(ids);
    if (owners.size === 0) return new Set();
    const tvStoredOwners = await tvChannelIdsAmong([...new Set(owners.values())]);
    return new Set([...owners].filter(([, ownerId]) => tvStoredOwners.has(ownerId)).map(([youtubeId]) => youtubeId));
  }
}

module.exports = new ManualDownloadGrouper();
