const logger = require('../../logger');
const Channel = require('../../models/channel');
const ChannelVideo = require('../../models/channelvideo');
const { TAB_TYPES, MEDIA_TAB_TYPE_MAP } = require('../tabsUtils');
const channelIdentity = require('./channelIdentity');
const channelYtdlpExecutor = require('./channelYtdlpExecutor');
const videoEntryParser = require('./videoEntryParser');
const channelVideoWriter = require('./channelVideoWriter');
const channelVideoQuery = require('./channelVideoQuery');
const channelVideoFetcher = require('./channelVideoFetcher');
const fetchRegistry = require('./fetchRegistry');
const tabState = require('./tabState');
const ratingMapper = require('../ratingMapper');
const archiveModule = require('../archiveModule');
const youtubeExistenceCheck = require('../youtubeExistenceCheck');
const membersAccess = require('../membersAccess');
const titleShowQueries = require('../tvShows/titleShowQueries');
const titleShowStore = require('../tvShows/titleShowStore');
const { channelTvFolder } = require('../tvShows/channelFolders');
const { toYoutubeUrl } = require('../youtubeUrlParser');
const { buildChannelUrl } = require('../constants/youtube');

const { EXISTENCE } = youtubeExistenceCheck;
const { REFRESH_NEED } = tabState;

// Registry type of a listing started by a channel page request.
const AUTO_REFRESH_TYPE = 'autoRefresh';
// Registry type of a Load More, the full listing the user starts.
const FETCH_ALL_TYPE = 'fetchAll';
// A page holding one of these may be out of date as soon as the stream ends or starts.
const LIVE_ROW_STATUSES = new Set(['is_live', 'is_upcoming']);

// Maximum number of videos to load when user clicks "Load More"
// Limit set here because some channels have tens or hundreds of thousands of videos...
// which effectively is not "loadable", so we had to set some reasonable limit.
// Unfortunately, yt-dlp ALWAYS starts a fetch with the newest video, so there is no way to "page" through
const MAX_LOAD_MORE_VIDEOS = 5000;
const NEWLINE_BYTE = 0x0a;

/**
 * Parse yt-dlp's --dump-json output: one JSON document per line.
 * @param {string} content - Raw stdout
 * @returns {Array<Object>} - Parsed entries
 */
function parseEntryLines(content) {
  return content
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}

/**
 * Rebuild the channel URL a single-JSON dump reports as uploader_url (the
 * handle URL, else the /channel/ URL) from the playlist_* fields that
 * streamed entries carry instead, the same way yt-dlp builds it.
 * @param {Array<Object>} entries - Streamed tab entries
 * @returns {string|null} - Channel URL, or null when no entry names the owner
 */
function channelUrlFromEntries(entries) {
  const entry = entries.find((e) => e && (e.playlist_uploader_id || e.playlist_channel_id));
  if (!entry) return null;
  if (entry.playlist_uploader_id) {
    return `https://www.youtube.com/${entry.playlist_uploader_id}`;
  }
  return buildChannelUrl(entry.playlist_channel_id);
}

class ChannelVideosService {
  /**
   * Build channel videos response object
   * @param {Array} videos - Array of videos
   * @param {Object} channel - Channel database record
   * @param {string} dataSource - Data source ('cache' or 'yt_dlp')
   * @param {Object} stats - Stats object with totalCount and oldestVideoDate
   * @param {boolean} autoDownloadsEnabled - Whether auto downloads are enabled
   * @param {string} mediaType - Media type to get last fetched timestamp for
   * @returns {Object} - Formatted response
   */
  buildChannelVideosResponse(videos, channel, dataSource = 'cache', stats = null, autoDownloadsEnabled = false, mediaType = 'video') {
    // Parse available tabs if present (filters out user-hidden tabs)
    const availableTabs = channel
      ? tabState.computeEffectiveTabs(channel.available_tabs, channel.hidden_tabs)
      : [];

    // Get the last fetched timestamp for this specific tab
    const lastFetched = channel ? tabState.getLastFetchedForTab(channel, mediaType) : null;

    return {
      videos: this.applyChannelDefaultRating(this.applyArchiveFlag(videos), channel),
      dataSource: dataSource,
      lastFetched: lastFetched,
      totalCount: stats ? stats.totalCount : videos.length,
      oldestVideoDate: stats ? stats.oldestVideoDate : null,
      autoDownloadsEnabled: autoDownloadsEnabled,
      availableTabs: availableTabs,
    };
  }

  /**
   * Flag videos yt-dlp would skip as already downloaded although no Videos
   * row exists, so the download dialog can offer a re-download. Ignored videos
   * are never flagged: ignoring writes the archive entry on purpose.
   * @param {Array} videos - Enriched channel videos
   * @returns {Array} - Videos with inArchive set
   */
  applyArchiveFlag(videos) {
    const archiveOnlyIds = archiveModule.filterArchivedVideoIds(
      videos.filter((video) => !video.added && !video.ignored).map((video) => video.youtube_id)
    );
    return videos.map((video) => ({ ...video, inArchive: archiveOnlyIds.has(video.youtube_id) }));
  }

  /**
   * Set members_access on the members-only videos of a built response: whether
   * the configured cookies can open them (see membersAccess). The cookie key
   * is worked out once for the page, never per row. A failure leaves the
   * field unset, which the client reads as blocked, as before this field.
   * @param {Object} response - from buildChannelVideosResponse
   * @returns {Promise<Object>} the same response
   */
  async applyMembersAccess(response) {
    const membersOnly = response.videos.filter((video) => video.availability === 'subscriber_only');
    if (membersOnly.length === 0) return response;
    try {
      const ids = membersOnly.map((video) => video.youtube_id);
      const states = await membersAccess.getStates(ids, { knownMembersOnly: new Set(ids) });
      response.videos = response.videos.map((video) => (states.has(video.youtube_id)
        ? { ...video, members_access: states.get(video.youtube_id) }
        : video));
    } catch (err) {
      logger.warn({ err }, 'Could not read members-only access for channel videos');
    }
    return response;
  }

  /**
   * Set plannedEpisode on the videos of a built response that are not
   * downloaded (or missing): the episode a title show gave them, or null. Only
   * for a TV channel with an active title show: a channel resting as Videos
   * saves its downloads as regular videos. A failure leaves the field unset.
   * @param {Object} response - from buildChannelVideosResponse
   * @param {Object} channel - Channel database record
   * @returns {Promise<Object>} the same response
   */
  async applyPlannedEpisodes(response, channel) {
    if (!channelTvFolder(channel) || !titleShowStore.hasActiveShows(channel.channel_id)) return response;
    const isPlannable = (video) => !video.added || video.removed;
    const ids = response.videos.filter(isPlannable).map((video) => video.youtube_id);
    if (ids.length === 0) return response;
    try {
      const planned = await titleShowQueries.plannedEpisodes(ids);
      response.videos = response.videos.map((video) => (isPlannable(video)
        ? { ...video, plannedEpisode: planned.get(video.youtube_id) || null }
        : video));
    } catch (err) {
      logger.warn({ err, channelId: channel.channel_id }, 'Could not read planned episodes for channel videos');
    }
    return response;
  }

  /**
   * Show the rating a download would receive on videos that are not downloaded.
   * yt-dlp's flat channel listings carry no rating metadata, so for these
   * videos that is the channel's default rating, resolved at read time so a
   * changed or cleared default shows up immediately. Downloaded videos keep
   * the rating recorded on their Videos row.
   * @param {Array} videos - Enriched channel videos
   * @param {Object|null} channel - Channel database record
   * @returns {Array} - Videos with normalized_rating/rating_source filled where applicable
   */
  applyChannelDefaultRating(videos, channel) {
    const { normalized_rating: rating, rating_source: source } =
      ratingMapper.determineEffectiveRating({}, channel ? channel.default_rating : null);
    if (!rating) return videos;

    return videos.map((video) => (video.added
      ? video
      : { ...video, normalized_rating: rating, rating_source: source }));
  }

  /**
   * Get channel videos with smart caching.
   * Returns cached data if fresh, otherwise fetches new data from YouTube.
   * Falls back to cached data on errors.
   * @param {string} channelId - Channel ID to get videos for
   * @param {number} page - Page number (1-based, default 1)
   * @param {number} pageSize - Number of videos per page (default 50)
   * @param {string} downloadedFilter - Tri-state filter on download status: 'off' | 'only' | 'exclude' (default 'off')
   * @param {string} searchQuery - Search query to filter videos by title (default '')
   * @param {string} sortBy - Field to sort by: 'date', 'title', 'duration', 'size' (default 'date')
   * @param {string} sortOrder - Sort order: 'asc' or 'desc' (default 'desc')
   * @param {string} tabType - Tab type to fetch: 'videos', 'shorts', or 'streams' (default 'videos')
   * @param {number|null} minDuration - Minimum duration in seconds (default null)
   * @param {number|null} maxDuration - Maximum duration in seconds (default null)
   * @param {string|null} dateFrom - Filter videos from this date (ISO string, default null)
   * @param {string|null} dateTo - Filter videos to this date (ISO string, default null)
   * @param {number|null} showId - Only the episodes of this title show (default null)
   * @returns {Promise<Object>} - Response object with videos and metadata
   */
  async getChannelVideos(channelId, page = 1, pageSize = 50, downloadedFilter = 'off', searchQuery = '', sortBy = 'date', sortOrder = 'desc', tabType = TAB_TYPES.VIDEOS, minDuration = null, maxDuration = null, dateFrom = null, dateTo = null, protectedFilter = 'off', missingFilter = 'off', ignoredFilter = 'off', watchedFilter = 'off', maxRating = null, deletedFilter = 'off', showId = null) {
    const channel = await Channel.findOne({
      where: { channel_id: channelId },
    });

    if (!channel) {
      const error = new Error('Channel not found');
      error.code = 'CHANNEL_NOT_FOUND';
      throw error;
    }

    // Convert tabType to mediaType for database filtering
    const mediaType = MEDIA_TAB_TYPE_MAP[tabType] || 'video';
    const autoDownloadsEnabled = channel.auto_download_enabled_tabs.split(',').includes(mediaType);
    const ratingFilter = maxRating ? { maxRating, channelDefaultRating: channel.default_rating } : null;
    const showFilter = showId ? await titleShowQueries.youtubeIdsForShow(showId) : null;

    // Check if the requested tab exists in available_tabs
    // If available_tabs is populated and the requested tab doesn't exist, don't try to fetch from YouTube
    let shouldFetchFromYoutube = true;
    if (channel.available_tabs) {
      const availableTabs = channel.available_tabs.split(',');
      if (!availableTabs.includes(tabType)) {
        logger.info({
          channelId,
          requestedTab: tabType,
          availableTabs: availableTabs.join(', ')
        }, 'Requested tab not available for channel');
        shouldFetchFromYoutube = false;
      }
    }

    // Tracks whether this request waited for a yt-dlp listing that resolved.
    // Frontends key the "channel state may have changed" signal off this flag,
    // so it must NOT flip true on cache-only, background-refresh or
    // yt-dlp-failed-with-cache paths.
    let freshFetchPerformed = false;
    // The `finishedAt` of the result that listing left for fetch-status. The
    // client that waited uses it to tell that the result's videos are already
    // in its rows; other clients still need the result to learn of them.
    let listingFinishedAt;
    // True while a listing of this tab is running that this request did not
    // wait for; the client follows it through the fetch-status endpoint.
    let refreshing = false;

    try {
      // First check if we need to refresh recent videos from YouTube
      const allVideos = await channelVideoQuery.fetchNewestVideosFromDb(channelId, 1, 0, 'off', '', 'date', 'desc', false, mediaType);
      const mostRecentVideoDate = allVideos.length > 0 ? allVideos[0].publishedAt : null;
      const rowCount = allVideos.length;

      // Only a tab with nothing useful to show (no rows, or never listed)
      // makes the request wait for yt-dlp.
      const mustWait = shouldFetchFromYoutube &&
        tabState.getRefreshNeed(channel, mediaType, { rowCount }) === REFRESH_NEED.BLOCKING;
      if (mustWait) {
        const refresh = await channelVideoFetcher.refreshTabTracked(channel, channelId, tabType, {
          type: AUTO_REFRESH_TYPE,
          mostRecentVideoDate,
        });
        if (refresh.skipped) {
          logger.info({ channelId, tabType }, 'Skipping auto-refresh - fetch already in progress for this tab');
          refreshing = this.isBackgroundRefreshInFlight(`${channelId}:${tabType}`);
        } else {
          freshFetchPerformed = true;
          listingFinishedAt = fetchRegistry.getLastResult(`${channelId}:${tabType}`)?.finishedAt;
        }
      }

      // Now fetch the requested page of videos with file checking enabled
      const offset = (page - 1) * pageSize;
      const paginatedVideos = await channelVideoQuery.fetchNewestVideosFromDb(channelId, pageSize, offset, downloadedFilter, searchQuery, sortBy, sortOrder, true, mediaType, minDuration, maxDuration, dateFrom, dateTo, protectedFilter, missingFilter, ignoredFilter, watchedFilter, ratingFilter, deletedFilter, showFilter);

      if (shouldFetchFromYoutube && !mustWait) {
        const hasLiveRows = paginatedVideos.some((video) => LIVE_ROW_STATUSES.has(video.live_status));
        if (tabState.getRefreshNeed(channel, mediaType, { rowCount, hasLiveRows }) === REFRESH_NEED.BACKGROUND) {
          refreshing = this.startBackgroundRefresh(channel, channelId, tabType, mostRecentVideoDate);
        }
      }

      // Get stats for the response
      const stats = await channelVideoQuery.getChannelVideoStats(channelId, downloadedFilter, searchQuery, mediaType, minDuration, maxDuration, dateFrom, dateTo, protectedFilter, missingFilter, ignoredFilter, watchedFilter, ratingFilter, deletedFilter, showFilter);

      const response = await this.applyPlannedEpisodes(
        await this.applyMembersAccess(this.buildChannelVideosResponse(paginatedVideos, channel, 'cache', stats, autoDownloadsEnabled, mediaType)),
        channel
      );

      // After the response is built: the answer never waits on YouTube, and
      // a removal found here shows on the next load.
      this.checkPageExistence(paginatedVideos, channelId).catch((err) => {
        logger.warn({ err, channelId }, 'Video existence checks failed');
      });

      return { ...response, freshFetchPerformed, refreshing, listingFinishedAt };

    } catch (error) {
      logger.error({ err: error, channelId }, 'Error fetching channel videos');
      const offset = (page - 1) * pageSize;
      const cachedVideos = await channelVideoQuery.fetchNewestVideosFromDb(channelId, pageSize, offset, downloadedFilter, searchQuery, sortBy, sortOrder, true, mediaType, minDuration, maxDuration, dateFrom, dateTo, protectedFilter, missingFilter, ignoredFilter, watchedFilter, ratingFilter, deletedFilter, showFilter);
      const stats = await channelVideoQuery.getChannelVideoStats(channelId, downloadedFilter, searchQuery, mediaType, minDuration, maxDuration, dateFrom, dateTo, protectedFilter, missingFilter, ignoredFilter, watchedFilter, ratingFilter, deletedFilter, showFilter);
      const response = await this.applyPlannedEpisodes(
        await this.applyMembersAccess(this.buildChannelVideosResponse(cachedVideos, channel, 'cache', stats, autoDownloadsEnabled, mediaType)),
        channel
      );
      // Only surface a user-visible error when we have nothing to show.
      // Silent recovery when cached results exist; the filter-aware empty
      // state handles "fetch ok, zero matches" on its own.
      if ((stats ? stats.totalCount : cachedVideos.length) === 0) {
        response.fetchError = true;
      }
      return response;
    }
  }

  /**
   * Whether the fetch in flight for a tab is a background refresh. A Load More
   * (`fetchAll`) is the user's own fetch: the client already follows it and
   * reloads the list when it ends, which a "refreshing" answer would stop.
   * @param {string} fetchKey - Registry key (channelId:tabType)
   * @returns {boolean}
   */
  isBackgroundRefreshInFlight(fetchKey) {
    const inFlight = fetchRegistry.get(fetchKey);
    return Boolean(inFlight) && inFlight.type !== FETCH_ALL_TYPE;
  }

  /**
   * List a stale tab without making the caller wait for it.
   * @param {Object} channel - Channel database record
   * @param {string} channelId - Channel ID
   * @param {string} tabType - Tab to list
   * @param {string|null} mostRecentVideoDate - Newest stored video date for the tab
   * @returns {boolean} Whether a listing of the tab is running now
   */
  startBackgroundRefresh(channel, channelId, tabType, mostRecentVideoDate) {
    const fetchKey = `${channelId}:${tabType}`;
    if (fetchRegistry.has(fetchKey)) {
      return this.isBackgroundRefreshInFlight(fetchKey);
    }

    // A refresh that just failed is not retried until its result expires;
    // otherwise every page or scroll request during an outage starts yt-dlp.
    const lastResult = fetchRegistry.getLastResult(fetchKey);
    if (lastResult && lastResult.failed) {
      return false;
    }

    channelVideoFetcher
      .refreshTabTracked(channel, channelId, tabType, { type: AUTO_REFRESH_TYPE, mostRecentVideoDate })
      .catch((err) => {
        logger.warn({ err, channelId, tabType }, 'Background channel listing refresh failed');
      });
    return true;
  }

  /**
   * Ask YouTube whether a page's videos still exist and record the answers.
   * Videos already marked removed, or checked within 24 hours, are skipped;
   * an unanswered check leaves the video's checked-at time alone.
   * @param {Array<Object>} videos - The page of channel videos being served
   * @param {string} channelId - Channel ID
   * @returns {Promise<void>}
   */
  async checkPageExistence(videos, channelId) {
    const updates = [];
    const timestampUpdates = [];
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

    // Check all videos concurrently for better performance
    // Only check videos that haven't been checked in the last 24 hours
    const checkPromises = videos.map(async (video) => {
      const youtubeId = video.youtube_id || video.youtubeId;
      const lastChecked = video.youtube_removed_checked_at ? new Date(video.youtube_removed_checked_at) : null;

      // Skip if already marked as removed or checked within last 24 hours
      if (video.youtube_removed || (lastChecked && lastChecked > twentyFourHoursAgo)) {
        return null;
      }

      if (youtubeId) {
        const existence = await youtubeExistenceCheck.check(youtubeId);
        if (existence === EXISTENCE.UNKNOWN) {
          return null;
        }
        const now = new Date();

        if (existence === EXISTENCE.REMOVED) {
          logger.info({ youtubeId, channelId }, 'Video no longer exists on YouTube, marking as removed');
          return { youtube_id: youtubeId, channel_id: channelId, removed: true, checked_at: now };
        }
        // Video exists, just update the timestamp
        return { youtube_id: youtubeId, channel_id: channelId, removed: false, checked_at: now };
      }
      return null;
    });

    const checkResults = await Promise.all(checkPromises);
    const validResults = checkResults.filter(result => result !== null);

    // Separate updates for removed videos and timestamp updates
    for (const result of validResults) {
      if (result.removed) {
        updates.push(result);
      } else {
        timestampUpdates.push(result);
      }
    }

    // Bulk update channelvideos table for removed videos
    for (const update of updates) {
      await ChannelVideo.update(
        { youtube_removed: true, youtube_removed_checked_at: update.checked_at },
        { where: { youtube_id: update.youtube_id, channel_id: update.channel_id } }
      );
    }

    // Bulk update channelvideos table for timestamp-only updates
    for (const update of timestampUpdates) {
      await ChannelVideo.update(
        { youtube_removed_checked_at: update.checked_at },
        { where: { youtube_id: update.youtube_id, channel_id: update.channel_id } }
      );
    }
  }

  /**
   * Fetch ALL videos for a channel from YouTube and save to database.
   * This is a long-running operation that fetches the complete video history.
   * @param {string} channelId - Channel ID
   * @param {number} requestedPage - Page requested by frontend
   * @param {number} requestedPageSize - Page size requested by frontend
   * @param {string} downloadedFilter - Tri-state filter on download status: 'off' | 'only' | 'exclude' (default 'off')
   * @param {string} tabType - Tab type to fetch: 'videos', 'shorts', or 'streams' (default 'videos')
   * @returns {Promise<Object>} - Response with success status and paginated data
   */
  async fetchAllChannelVideos(channelId, requestedPage = 1, requestedPageSize = 50, downloadedFilter = 'off', tabType = TAB_TYPES.VIDEOS) {
    // Use composite key to allow concurrent fetches for different tabs
    const fetchKey = `${channelId}:${tabType}`;

    // Check if there's already an active fetch for this channel/tab combination
    if (fetchRegistry.has(fetchKey)) {
      const activeOperation = fetchRegistry.get(fetchKey);
      throw new Error(`A fetch operation is already in progress for this channel tab (started ${activeOperation.startTime})`);
    }

    // Register this fetch operation
    fetchRegistry.set(fetchKey, {
      startTime: new Date().toISOString(),
      type: FETCH_ALL_TYPE,
      tabType: tabType,
      progress: { itemsFetched: 0, stage: 'listing' }
    });

    try {
      const channel = await Channel.findOne({
        where: { channel_id: channelId },
      });

      if (!channel) {
        throw new Error('Channel not found in database');
      }

      try {
        logger.info({ channelId, channelTitle: channel.title, tabType }, 'Starting full video fetch for channel');
        const startTime = Date.now();

        const canonicalUrl = `${channelIdentity.resolveChannelUrlFromId(channelId)}/${tabType}`;
        const YtdlpCommandBuilder = require('../download/ytdlpCommandBuilder');
        const result = await channelYtdlpExecutor.withTempFile('channel-all-videos', async (outputFilePath) => {
          // Streamed entries (one JSON line each, printed as each page of the
          // tab arrives) let the fetch-status endpoint report a running count.
          const args = YtdlpCommandBuilder.buildMetadataFetchArgs(canonicalUrl, {
            flatPlaylist: true,
            streamEntries: true,
            extractorArgs: 'youtubetab:approximate_date',
            playlistEnd: MAX_LOAD_MORE_VIDEOS
          });
          let itemsFetched = 0;
          const onStdoutData = (chunk) => {
            for (const byte of chunk) {
              if (byte === NEWLINE_BYTE) itemsFetched++;
            }
            fetchRegistry.update(fetchKey, { progress: { itemsFetched, stage: 'listing' } });
          };
          const content = await channelYtdlpExecutor.executeYtDlpCommand(args, outputFilePath, { onStdoutData });

          const entries = parseEntryLines(content);
          const videos = videoEntryParser.extractVideosFromYtDlpResponse({ entries }, channel.default_rating);
          // The same form channelVideoFetcher saves, so the two refreshes agree.
          return { videos, currentChannelUrl: toYoutubeUrl(channelUrlFromEntries(entries)) };
        });
        fetchRegistry.update(fetchKey, { progress: { itemsFetched: result.videos.length, stage: 'saving' } });

        const fetchDuration = (Date.now() - startTime) / 1000;
        logger.info({
          channelId,
          videoCount: result.videos.length,
          durationSeconds: fetchDuration
        }, 'Fetched videos from YouTube');

        // Save all videos to database with correct media type
        const mediaType = MEDIA_TAB_TYPE_MAP[tabType] || 'video';
        if (result.videos.length > 0) {
          await channelVideoWriter.insertVideosIntoDb(result.videos, channelId, mediaType);
        }

        // Update channel metadata
        if (result.currentChannelUrl && result.currentChannelUrl !== channel.url) {
          logger.info({
            channelTitle: channel.title,
            oldUrl: channel.url,
            newUrl: result.currentChannelUrl
          }, 'Channel URL updated');
          channel.url = result.currentChannelUrl;
          await channel.save(); // Save URL change before atomic timestamp update
        }
        // Update the last fetched timestamp for this specific tab (atomic SQL update)
        await tabState.setLastFetchedForTab(channel, mediaType, new Date());

        // yt-dlp returned a valid response, so the channel is reachable.
        await channelVideoFetcher._clearTerminationMarkerIfSet(channel, channelId);

        // Get the requested page of videos after the full fetch
        const offset = (requestedPage - 1) * requestedPageSize;
        const paginatedVideos = await channelVideoQuery.fetchNewestVideosFromDb(channelId, requestedPageSize, offset, downloadedFilter, '', 'date', 'desc', false, mediaType);
        const stats = await channelVideoQuery.getChannelVideoStats(channelId, downloadedFilter, '', mediaType);

        const elapsedSeconds = (Date.now() - startTime) / 1000;
        logger.info({
          channelId,
          elapsedSeconds,
          videosFound: result.videos.length
        }, 'Full video fetch completed');

        return {
          success: true,
          videosFound: result.videos.length,
          elapsedSeconds: elapsedSeconds,
          ...(await this.applyPlannedEpisodes(
            await this.applyMembersAccess(this.buildChannelVideosResponse(paginatedVideos, channel, 'yt_dlp_full', stats, false, mediaType)),
            channel
          ))
        };

      } catch (error) {
        logger.error({ err: error, channelId }, 'Error fetching all videos for channel');
        throw error;
      }
    } finally {
      // Always clear the active fetch record, whether successful or failed
      fetchRegistry.delete(fetchKey);
    }
  }
}

module.exports = new ChannelVideosService();
