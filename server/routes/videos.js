const express = require('express');
const { createRateLimiter } = require('../middleware/rateLimiter');
const { ROOT_SENTINEL, GLOBAL_DEFAULT_SENTINEL } = require('../modules/filesystem/constants');
const { VIDEO_ID_PATTERN } = require('../modules/constants/youtube');
const { DOWNLOAD_RESOLUTIONS } = require('../modules/constants/downloadOptions');
const { sendRunBlocked } = require('./runNowResponse');

const INVALID_RESOLUTION_ERROR = `Invalid resolution. Valid values: ${DOWNLOAD_RESOLUTIONS.join(', ')}`;

// Video validation rate limiter
const videoValidationLimiter = createRateLimiter({
  max: 30, // 30 requests per minute
  message: 'Too many validation requests, please try again later',
});

// Bulk enrichment rate limiter
const bulkEnrichLimiter = createRateLimiter({
  max: 20, // 20 enrichment batches per minute per client
  message: 'Too many enrichment requests, please try again later',
});

// API key download rate limiter
const apiKeyDownloadLimiter = createRateLimiter({
  max: (req) => {
    // Only apply to API key auth, session auth is unlimited
    if (req.authType !== 'api_key') {
      return 0; // 0 = unlimited
    }
    const configModule = require('../modules/configModule');
    return configModule.getConfig().apiKeyRateLimit || 10;
  },
  keyGenerator: (req) => {
    // Rate limit per API key ID - only used for API key auth
    // Session auth is skipped entirely via the skip function
    return `apikey:${req.apiKeyId || 'unknown'}`;
  },
  skip: (req) => req.authType !== 'api_key', // Skip rate limiting for session auth
  message: { success: false, error: 'Rate limit exceeded. Try again later.' },
});

/**
 * Creates video routes
 * @param {Object} deps - Dependencies
 * @param {Function} deps.verifyToken - Token verification middleware
 * @param {Object} deps.videosModule - Videos module
 * @param {Object} deps.downloadModule - Download module
 * @param {Object} deps.ratingMapper - Rating validation/normalization module
 * @returns {express.Router}
 */
module.exports = function createVideoRoutes({
  verifyToken, videosModule, downloadModule, videoOembedEnricher, videoLocalStatus, storageGuard, scheduledTaskManager, ratingMapper,
  youtubeUrlParser, folderChoice,
}) {
  if (!youtubeUrlParser || typeof youtubeUrlParser.normalizeUrlToVideoId !== 'function') {
    throw new Error('youtubeUrlParser dependency is required');
  }

  const router = express.Router();
  /**
   * @swagger
   * /api/videos/local-status:
   *   post:
   *     summary: Read local metadata for up to 500 YouTube video IDs
   *     tags: [Videos]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [youtubeIds]
   *             properties:
   *               youtubeIds:
   *                 type: array
   *                 maxItems: 500
   *                 items:
   *                   type: string
   *                   pattern: '^[a-zA-Z0-9_-]{11}$'
   *     responses:
   *       200:
   *         description: Deduplicated results with local status and available file metadata; no YouTube requests
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 results:
   *                   type: array
   *                   items:
   *                     type: object
   *                     properties:
   *                       youtubeId:
   *                         type: string
   *                       status:
   *                         type: string
   *                         enum: [never_downloaded, downloaded, deleted, missing]
   *                         description: deleted = Youtarr removed the file (or the video was marked as deleted); missing = a file was expected on disk and not found. `removedReason`, `removedAt` and `removedDetail` say why.
   *                       inArchive:
   *                         type: boolean
   *                         description: Listed in the download archive without a database record (ignored videos excluded); a download skips it unless re-downloading is allowed
   *       400:
   *         description: Invalid video IDs or more than 500 IDs
   *       401:
   *         description: Authentication required
   *       500:
   *         description: Local metadata lookup failed
   */
  router.post('/api/videos/local-status', verifyToken, async (req, res) => {
    const ids = req.body?.youtubeIds;
    if (!Array.isArray(ids) || ids.length > 500 || !ids.every(id => typeof id === 'string' && VIDEO_ID_PATTERN.test(id))) {
      return res.status(400).json({ error: 'youtubeIds must contain at most 500 valid video IDs' });
    }
    try {
      const results = [...new Set(ids)].map(youtubeId => ({ youtubeId, status: 'never_downloaded' }));
      await videoLocalStatus.applyLocalVideoStatus(results);
      res.json({ results });
    } catch (err) {
      req.log.error({ err }, 'Failed to read local video status');
      res.status(500).json({ error: 'Failed to read local video status' });
    }
  });

  /**
   * @swagger
   * /getVideos:
   *   get:
   *     summary: Get downloaded videos
   *     description: Retrieve a paginated list of downloaded videos.
   *     tags: [Videos]
   *     parameters:
   *       - in: query
   *         name: page
   *         schema:
   *           type: integer
   *           default: 1
   *         description: Page number
   *       - in: query
   *         name: limit
   *         schema:
   *           type: integer
   *           default: 12
   *         description: Number of items per page
   *       - in: query
   *         name: search
   *         schema:
   *           type: string
   *         description: Search term
   *       - in: query
   *         name: dateFrom
   *         schema:
   *           type: string
   *           format: date
   *         description: Filter videos from this date
   *       - in: query
   *         name: dateTo
   *         schema:
   *           type: string
   *           format: date
   *         description: Filter videos up to this date
   *       - in: query
   *         name: sortBy
   *         schema:
   *           type: string
   *           enum: [added, title, date]
   *           default: added
   *         description: Field to sort by
   *       - in: query
   *         name: sortOrder
   *         schema:
   *           type: string
   *           enum: [asc, desc]
   *           default: desc
   *         description: Sort order
   *       - in: query
   *         name: channelFilter
   *         schema:
   *           type: string
   *         description: Filter by channel
   *       - in: query
   *         name: protectedFilter
   *         schema:
   *           type: string
   *           enum: [off, only, exclude]
   *           default: off
   *         description: Tri-state filter on protected videos
   *       - in: query
   *         name: missingFilter
   *         schema:
   *           type: string
   *           enum: [off, only, exclude]
   *           default: off
   *         description: Tri-state filter on missing videos (a file was expected on disk and not found)
   *       - in: query
   *         name: deletedFilter
   *         schema:
   *           type: string
   *           enum: [off, only, exclude]
   *           default: off
   *         description: Tri-state filter on deleted videos (deleted in Youtarr or by automatic cleanup, marked as deleted, or removed before Youtarr recorded why). With `exclude`, the response's `hiddenDeletedCount` says how many were hidden.
   *       - in: query
   *         name: watchedFilter
   *         schema:
   *           type: string
   *           enum: [off, only, exclude]
   *           default: off
   *         description: Tri-state filter on watched videos (per the configured watched rule)
   *       - in: query
   *         name: maxRating
   *         schema:
   *           type: string
   *           enum: [G, PG, PG-13, R, NC-17, TV-Y, TV-Y7, TV-G, TV-PG, TV-14, TV-MA]
   *         description: Hide videos rated above this rating. Unrated videos are always included.
   *     responses:
   *       200:
   *         description: Paginated list of videos. Each row carries `removed`, `removed_reason`, `removed_at` and `removed_detail`, and `episode` (`{ showName, season, episode, code }` when the downloaded file is a TV episode, else null). `libraryWarning` is set when videos were not marked missing because the downloads folder looked unmounted.
   *       400:
   *         description: Invalid maxRating
   *       500:
   *         description: Failed to get videos
   */
  router.get('/getVideos', verifyToken, async (req, res) => {
    req.log.info('Getting videos');

    try {
      const { page, limit, search, dateFrom, dateTo, sortBy, sortOrder, channelFilter, protectedFilter, missingFilter, deletedFilter, watchedFilter } = req.query;

      const maxRating = ratingMapper.parseMaxRatingParam(req.query.maxRating);
      if (!maxRating.valid) {
        return res.status(400).json({ error: 'Invalid maxRating' });
      }

      const parseFilterMode = (value) => (value === 'only' || value === 'exclude' ? value : 'off');

      const options = {
        page: parseInt(page) || 1,
        limit: parseInt(limit) || 12,
        search: search || '',
        dateFrom: dateFrom || null,
        dateTo: dateTo || null,
        sortBy: sortBy || 'added',
        sortOrder: sortOrder || 'desc',
        channelFilter: channelFilter || '',
        protectedFilter: parseFilterMode(protectedFilter),
        missingFilter: parseFilterMode(missingFilter),
        deletedFilter: parseFilterMode(deletedFilter),
        watchedFilter: parseFilterMode(watchedFilter),
        maxRating: maxRating.value,
      };

      const result = await videosModule.getVideosPaginated(options);
      res.json(result);
    } catch (error) {
      req.log.error({ err: error }, 'Failed to get videos');
      res.status(500).json({ error: error.message });
    }
  });

  /**
   * @swagger
   * /api/videos/rating:
   *   post:
   *     summary: Update video ratings
   *     description: Update the content rating for multiple videos.
   *     tags: [Videos]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               videoIds:
   *                 type: array
   *                 items:
   *                   type: integer
   *               rating:
   *                 type: string
   *                 nullable: true
   *                 description: Content rating or null to clear
   *     responses:
   *       200:
   *         description: Ratings updated
   *       400:
   *         description: Invalid request
   *       500:
   *         description: Failed to update ratings
   */
  router.post('/api/videos/rating', verifyToken, async (req, res) => {
    try {
      const { videoIds, rating } = req.body;

      if (!videoIds || !Array.isArray(videoIds) || videoIds.length === 0) {
        return res.status(400).json({
          success: false,
          error: 'videoIds array is required'
        });
      }

      if (rating === undefined) {
        return res.status(400).json({
          success: false,
          error: 'rating is required'
        });
      }

      // Validate/normalize against the single source of truth in ratingMapper
      const ratingMapper = require('../modules/ratingMapper');
      const ratingResult = ratingMapper.validateRating(rating);
      if (!ratingResult.valid) {
        return res.status(400).json({ success: false, error: ratingResult.error });
      }
      const normalizedRating = ratingResult.value;

      const result = await videosModule.bulkUpdateVideoRatings(videoIds, normalizedRating);
      res.json(result);
    } catch (error) {
      req.log.error({ err: error }, 'Failed to update video ratings');
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  /**
   * @swagger
   * /api/videos/{id}/protected:
   *   patch:
   *     summary: Toggle video protection
   *     description: Set whether a video is protected from automatic deletion.
   *     tags: [Videos]
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: integer
   *         description: Video database ID
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - protected
   *             properties:
   *               protected:
   *                 type: boolean
   *     responses:
   *       200:
   *         description: Protection status updated
   *       400:
   *         description: Invalid request
   *       404:
   *         description: Video not found
   *       500:
   *         description: Failed to update protection status
   */
  router.patch('/api/videos/:id/protected', verifyToken, async (req, res) => {
    try {
      const { id } = req.params;
      const { protected: protectedState } = req.body;

      if (typeof protectedState !== 'boolean') {
        return res.status(400).json({ error: 'protected field (boolean) is required' });
      }

      const result = await videosModule.setVideoProtection(parseInt(id, 10), protectedState);
      res.json(result);
    } catch (error) {
      if (error.message === 'Video not found') {
        return res.status(404).json({ error: 'Video not found' });
      }
      req.log.error({ err: error }, 'Failed to update video protection status');
      res.status(500).json({ error: 'Failed to update protection status' });
    }
  });

  /**
   * @swagger
   * /api/videos:
   *   delete:
   *     summary: Delete videos
   *     description: Delete downloaded videos by database IDs or YouTube IDs.
   *     tags: [Videos]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               videoIds:
   *                 type: array
   *                 items:
   *                   type: integer
   *                 description: Database video IDs
   *               youtubeIds:
   *                 type: array
   *                 items:
   *                   type: string
   *                 description: YouTube video IDs
   *     responses:
   *       200:
   *         description: Videos deleted successfully
   *       400:
   *         description: Invalid request
   *       500:
   *         description: Failed to delete videos
   */
  router.delete('/api/videos', verifyToken, async (req, res) => {
    try {
      const { videoIds, youtubeIds } = req.body;

      if ((!videoIds && !youtubeIds) ||
          (videoIds && !Array.isArray(videoIds)) ||
          (youtubeIds && !Array.isArray(youtubeIds)) ||
          (videoIds && videoIds.length === 0 && (!youtubeIds || youtubeIds.length === 0)) ||
          (youtubeIds && youtubeIds.length === 0 && (!videoIds || videoIds.length === 0))) {
        return res.status(400).json({
          success: false,
          error: 'videoIds or youtubeIds array is required'
        });
      }

      const videoDeletionModule = require('../modules/videoDeletionModule');
      let result;

      if (youtubeIds && youtubeIds.length > 0) {
        result = await videoDeletionModule.deleteVideosByYoutubeIds(youtubeIds);
      } else {
        result = await videoDeletionModule.deleteVideos(videoIds);
      }

      res.json(result);
    } catch (error) {
      req.log.error({ err: error }, 'Failed to delete videos');
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  /**
   * @swagger
   * /api/auto-removal/dry-run:
   *   post:
   *     summary: Auto-removal dry run
   *     description: Preview which videos would be removed by automatic cleanup without actually deleting them.
   *     tags: [Videos]
   *     requestBody:
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               autoRemovalEnabled:
   *                 type: boolean
   *               autoRemovalVideoAgeThreshold:
   *                 type: integer
   *                 description: Age threshold in days
   *               autoRemovalFreeSpaceThreshold:
   *                 type: integer
   *                 description: Free space threshold in GB
   *               autoRemovalWatchedEnabled:
   *                 type: boolean
   *                 description: Enable watched-based removal
   *               autoRemovalWatchedMinDaysSinceWatched:
   *                 type: integer
   *                 description: Only remove videos whose latest watch is at least this many days old
   *               autoRemovalWatchedMinVideoAgeDays:
   *                 type: integer
   *                 description: Only remove watched videos downloaded at least this many days ago
   *               autoRemovalKeepRecentCount:
   *                 type: integer
   *                 description: Never remove the N most recently downloaded videos
   *               autoRemovalUsageLimit:
   *                 type: string
   *                 description: Remove oldest videos while downloaded videos total more than this (e.g. "500GB", "2TB")
   *     responses:
   *       200:
   *         description: Dry run results
   *       500:
   *         description: Failed to perform dry run
   */
  router.post('/api/auto-removal/dry-run', verifyToken, async (req, res) => {
    try {
      const {
        autoRemovalEnabled,
        autoRemovalVideoAgeThreshold,
        autoRemovalFreeSpaceThreshold,
        autoRemovalWatchedEnabled,
        autoRemovalWatchedMinDaysSinceWatched,
        autoRemovalWatchedMinVideoAgeDays,
        autoRemovalKeepRecentCount,
        autoRemovalUsageLimit
      } = req.body || {};

      const coerceBoolean = (value) => {
        if (typeof value === 'boolean') return value;
        if (typeof value === 'string') return value.toLowerCase() === 'true';
        return Boolean(value);
      };

      const overrides = {};

      if (autoRemovalEnabled !== undefined) {
        overrides.autoRemovalEnabled = coerceBoolean(autoRemovalEnabled);
      }

      if (autoRemovalVideoAgeThreshold !== undefined) {
        overrides.autoRemovalVideoAgeThreshold = autoRemovalVideoAgeThreshold;
      }

      if (autoRemovalFreeSpaceThreshold !== undefined) {
        overrides.autoRemovalFreeSpaceThreshold = autoRemovalFreeSpaceThreshold;
      }

      if (autoRemovalWatchedEnabled !== undefined) {
        overrides.autoRemovalWatchedEnabled = coerceBoolean(autoRemovalWatchedEnabled);
      }

      if (autoRemovalWatchedMinDaysSinceWatched !== undefined) {
        overrides.autoRemovalWatchedMinDaysSinceWatched = autoRemovalWatchedMinDaysSinceWatched;
      }

      if (autoRemovalWatchedMinVideoAgeDays !== undefined) {
        overrides.autoRemovalWatchedMinVideoAgeDays = autoRemovalWatchedMinVideoAgeDays;
      }

      if (autoRemovalKeepRecentCount !== undefined) {
        overrides.autoRemovalKeepRecentCount = autoRemovalKeepRecentCount;
      }

      if (autoRemovalUsageLimit !== undefined) {
        overrides.autoRemovalUsageLimit = autoRemovalUsageLimit;
      }

      const videoDeletionModule = require('../modules/videoDeletionModule');
      const result = await videoDeletionModule.performAutomaticCleanup({
        dryRun: true,
        overrides
      });

      res.json(result);
    } catch (error) {
      req.log.error({ err: error }, 'Failed to perform auto-removal dry run');
      res.status(500).json({ success: false, error: error.message || 'Failed to run auto-removal dry run' });
    }
  });

  /**
   * @swagger
   * /api/checkYoutubeVideoURL:
   *   post:
   *     summary: Validate YouTube video URL
   *     description: Validate a YouTube video URL and fetch its metadata.
   *     tags: [Videos]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - url
   *             properties:
   *               url:
   *                 type: string
   *                 description: YouTube video URL
   *     responses:
   *       200:
   *         description: Validation result
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 isValidUrl:
   *                   type: boolean
   *                 title:
   *                   type: string
   *                 duration:
   *                   type: integer
   *                 thumbnail:
   *                   type: string
   *                 isMembersOnly:
   *                   type: boolean
   *                   description: The video is members-only and the configured cookies cannot download it
   *                 membersAccess:
   *                   type: string
   *                   nullable: true
   *                   enum: [no_cookies, unchecked, confirmed, denied, null]
   *                   description: Whether the configured cookies can open a members-only video; null when the video is not members-only
   *                 error:
   *                   type: string
   *                 errorCode:
   *                   type: string
   *                   enum: [INVALID_URL, TIMEOUT, VIDEO_UNAVAILABLE, COOKIES_REQUIRED, COOKIES_REJECTED, FETCH_FAILED]
   *                   description: Set whenever isValidUrl is false. COOKIES_REQUIRED means YouTube answered with its bot check, COOKIES_REJECTED that the video is members-only and the configured cookies could not be used to check access, FETCH_FAILED any other yt-dlp failure (the reason is in the server log).
   *       400:
   *         description: URL is required
   *       429:
   *         description: Too many validation requests
   *       500:
   *         description: Internal server error
   */
  router.post('/api/checkYoutubeVideoURL', verifyToken, videoValidationLimiter, async (req, res) => {
    try {
      const { url } = req.body;

      if (!url) {
        return res.status(400).json({
          isValidUrl: false,
          error: 'URL is required'
        });
      }

      const videoValidationModule = require('../modules/videoValidationModule');
      const validationResult = await videoValidationModule.validateVideo(url);

      res.json(validationResult);
    } catch (error) {
      req.log.error({ err: error }, 'Failed to validate video URL');
      res.status(500).json({
        isValidUrl: false,
        error: 'Internal server error'
      });
    }
  });

  /**
   * @swagger
   * /api/bulkEnrichVideos:
   *   post:
   *     summary: Enrich a batch of YouTube video IDs with title + channel name
   *     description: >
   *       Fetches lightweight metadata (title, channel name) for a batch of
   *       YouTube video IDs via YouTube's public oEmbed endpoint. Used by the
   *       Manual Download bulk-import flow to turn raw IDs into readable
   *       chips without the cost of a full yt-dlp metadata fetch.
   *       Outbound requests are rate-limited to protect the server's IP.
   *     tags: [Videos]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [ids]
   *             properties:
   *               ids:
   *                 type: array
   *                 items: { type: string }
   *                 description: YouTube video IDs (11 chars)
   *     responses:
   *       200:
   *         description: Map of id to metadata; failed lookups are omitted.
   *       400:
   *         description: Invalid body.
   */
  router.post('/api/bulkEnrichVideos', verifyToken, bulkEnrichLimiter, async (req, res) => {
    try {
      const { ids } = req.body || {};
      if (!Array.isArray(ids)) {
        return res.status(400).json({ error: 'ids must be an array' });
      }
      const enriched = await videoOembedEnricher.enrichByIds(ids);
      res.json({ enriched });
    } catch (error) {
      req.log.error({ err: error }, 'Failed to enrich videos');
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  /**
   * @swagger
   * /api/videos/download:
   *   options:
   *     summary: CORS preflight for download endpoint
   *     description: Handle CORS preflight requests for the download endpoint.
   *     tags: [Videos]
   *     security: []
   *     responses:
   *       204:
   *         description: CORS preflight successful
   */
  router.options('/api/videos/download', (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type, x-api-key, x-access-token');
    res.set('Access-Control-Max-Age', '86400');
    res.status(204).end();
  });

  /**
   * @swagger
   * /api/videos/download:
   *   post:
   *     summary: Download a YouTube video
   *     description: Add a YouTube video URL to the download queue. Designed for external integrations (bookmarklets, shortcuts, automations).
   *     tags: [Videos]
   *     security:
   *       - ApiKeyAuth: []
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - url
   *             properties:
   *               url:
   *                 type: string
   *                 description: >
   *                   YouTube video URL: watch, shorts, live, or embed on youtube.com,
   *                   m.youtube.com, or music.youtube.com, or a youtu.be link. A watch
   *                   URL opened from a playlist (list=) downloads only that video;
   *                   playlist and channel page URLs are rejected.
   *                 example: "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
   *               resolution:
   *                 type: string
   *                 enum: ['360', '480', '720', '1080', '1440', '2160']
   *                 description: Preferred resolution (defaults to server config)
   *               subfolder:
   *                 type: string
   *                 description: Override subfolder for download
   *     responses:
   *       200:
   *         description: Video queued for download
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 success:
   *                   type: boolean
   *                 message:
   *                   type: string
   *                 video:
   *                   type: object
   *                   properties:
   *                     title:
   *                       type: string
   *                     thumbnail:
   *                       type: string
   *                     duration:
   *                       type: integer
   *       400:
   *         description: Invalid URL or parameters, or YouTube would not return the video. For a failed YouTube lookup `errorCode` says why (COOKIES_REQUIRED is YouTube's bot check, which is often temporary).
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 success:
   *                   type: boolean
   *                   example: false
   *                 error:
   *                   type: string
   *                 errorCode:
   *                   type: string
   *                   enum: [INVALID_URL, TIMEOUT, VIDEO_UNAVAILABLE, COOKIES_REQUIRED, COOKIES_REJECTED, FETCH_FAILED]
   *       401:
   *         description: Invalid or missing authentication
   *       429:
   *         description: Rate limit exceeded
   *       409:
   *         description: Downloads are paused because a storage limit was reached (Settings > Storage Limits); the error message gives the reason
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 success:
   *                   type: boolean
   *                   example: false
   *                 error:
   *                   type: string
   *                   example: 'Downloads are paused: downloaded videos use 512.0 GB, over the 500 GB limit'
   */
  router.post('/api/videos/download', verifyToken, apiKeyDownloadLimiter, async (req, res) => {
    // Set CORS headers for bookmarklet/external access
    res.set('Access-Control-Allow-Origin', '*');

    const { url, resolution, subfolder } = req.body;

    if (!url) {
      return res.status(400).json({
        success: false,
        error: 'URL is required'
      });
    }

    // Validate URL length (prevent excessively long URLs)
    const MAX_URL_LENGTH = 2048;
    if (url.length > MAX_URL_LENGTH) {
      return res.status(400).json({
        success: false,
        error: `URL too long (max ${MAX_URL_LENGTH} characters)`
      });
    }

    // Single videos only. Queue the canonical URL, never the one sent: yt-dlp
    // downloads the whole playlist for a watch URL that also carries list=.
    let canonicalUrl;
    try {
      ({ canonicalUrl } = youtubeUrlParser.normalizeUrlToVideoId(url));
    } catch {
      const isPlaylistOrChannel = typeof url === 'string' && (
        url.includes('list=') || url.includes('/playlist') || url.includes('/channel/') || url.includes('/@')
      );
      return res.status(400).json({
        success: false,
        error: isPlaylistOrChannel
          ? 'API keys only support single video downloads. Playlists and channels require the web UI.'
          : 'Invalid YouTube URL format'
      });
    }

    // Validate resolution if provided
    if (resolution && !DOWNLOAD_RESOLUTIONS.includes(resolution)) {
      return res.status(400).json({
        success: false,
        error: INVALID_RESOLUTION_ERROR
      });
    }

    // Validate subfolder if provided
    if (subfolder) {
      const channelSettingsModule = require('../modules/channelSettingsModule');
      const validation = channelSettingsModule.validateSubFolder(subfolder);
      if (!validation.valid) {
        return res.status(400).json({
          success: false,
          error: validation.error
        });
      }
      const folderProblem = folderChoice.videosFolderProblem(subfolder, { emptyMeans: 'none' });
      if (folderProblem) {
        return res.status(400).json({ success: false, error: folderProblem });
      }
    }

    // Persist a real subfolder override so it is reusable in future downloads.
    if (subfolder && subfolder !== ROOT_SENTINEL && subfolder !== GLOBAL_DEFAULT_SENTINEL) {
      require('../modules/subfolderModule')
        .register(subfolder)
        .catch((err) => req.log.warn({ err }, 'Failed to register download subfolder'));
    }

    try {
      // Optionally fetch video metadata for response
      const videoValidationModule = require('../modules/videoValidationModule');
      const metadata = await videoValidationModule.validateVideo(canonicalUrl);

      if (!metadata.isValidUrl) {
        return res.status(400).json({
          success: false,
          error: metadata.error || 'Could not validate video URL',
          ...(metadata.errorCode ? { errorCode: metadata.errorCode } : {})
        });
      }

      // Queue the download
      const overrideSettings = {};
      if (resolution) overrideSettings.resolution = resolution;
      if (subfolder) overrideSettings.subfolder = subfolder;

      // Build initiatedBy info for download source indicator
      const initiatedBy = req.authType === 'api_key'
        ? { type: 'api_key', name: req.apiKeyName }
        : { type: 'web_ui' };

      // Channel attribution from the validation metadata already fetched above,
      // so tracked channels' per-channel settings apply to API-key downloads.
      const videoMeta = metadata.metadata || {};
      const videoChannelMap = videoMeta.channelId && videoMeta.youtubeId
        ? { [videoMeta.youtubeId]: videoMeta.channelId }
        : undefined;

      const admission = await downloadModule.doGroupedManualDownloads({
        body: {
          urls: [canonicalUrl],
          overrideSettings: Object.keys(overrideSettings).length > 0 ? overrideSettings : undefined,
          videoChannelMap,
          initiatedBy
        }
      });

      // Increment usage count for API key statistics
      if (req.authType === 'api_key' && req.apiKeyId) {
        const apiKeyModule = require('../modules/apiKeyModule');
        apiKeyModule.incrementUsageCount(req.apiKeyId).catch(err => {
          req.log.warn({ err, keyId: req.apiKeyId }, 'Failed to increment API key usage count');
        });
      }

      res.json({
        success: true,
        message: admission.queued ? 'Video queued for download' : 'Video is already queued or downloading',
        ...admission,
        video: {
          title: metadata.title,
          thumbnail: metadata.thumbnail,
          duration: metadata.duration
        }
      });
    } catch (error) {
      if (storageGuard.isPausedError(error)) {
        return res.status(409).json({ success: false, error: error.message });
      }
      req.log.error({ err: error }, 'Failed to queue video download');
      res.status(500).json({
        success: false,
        error: 'Failed to queue video for download'
      });
    }
  });

  /**
   * @swagger
   * /triggerspecificdownloads:
   *   post:
   *     summary: Download specific videos
   *     description: Trigger download of specific YouTube video URLs.
   *     tags: [Videos]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - urls
   *             properties:
   *               urls:
   *                 type: array
   *                 items:
   *                   type: string
   *                 description: >
   *                   Array of YouTube video URLs to download. Each URL is reduced to its
   *                   canonical watch URL, so a video opened from a playlist (list=)
   *                   downloads only that video.
   *               overrideSettings:
   *                 type: object
   *                 properties:
   *                   resolution:
   *                     type: string
   *                     enum: ['360', '480', '720', '1080', '1440', '2160']
   *                     description: Override download resolution
   *                   protect:
   *                     type: boolean
   *                     description: Protect the downloaded videos from automatic removal
   *               videoChannelMap:
   *                 type: object
   *                 additionalProperties:
   *                   type: string
   *                 description: >
   *                   Optional map of YouTube video ID (11 characters) to owning
   *                   YouTube channel ID (UC-prefixed), captured from URL
   *                   validation metadata. Lets tracked channels' per-channel
   *                   download settings apply to each pasted video.
   *     responses:
   *       200:
   *         description: Download job started
   *       400:
   *         description: Invalid override settings or videoChannelMap, or a URL that is not a single YouTube video
   *       409:
   *         description: Downloads are paused because a storage limit was reached (Settings > Storage Limits); the error message gives the reason
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: 'Downloads are paused: downloaded videos use 512.0 GB, over the 500 GB limit'
   */
  router.post('/triggerspecificdownloads', verifyToken, async (req, res) => {
    const { overrideSettings } = req.body;
    if (overrideSettings) {
      if (overrideSettings.resolution) {
        if (!DOWNLOAD_RESOLUTIONS.includes(overrideSettings.resolution)) {
          return res.status(400).json({
            error: INVALID_RESOLUTION_ERROR
          });
        }
      }
      // Note: video count is not applicable for manual downloads

      // Validate subfolder override if provided
      if (overrideSettings.subfolder !== undefined && overrideSettings.subfolder !== null) {
        const channelSettingsModule = require('../modules/channelSettingsModule');
        const validation = channelSettingsModule.validateSubFolder(overrideSettings.subfolder);
        if (!validation.valid) {
          return res.status(400).json({
            error: validation.error
          });
        }
        const folderProblem = folderChoice.videosFolderProblem(overrideSettings.subfolder, { emptyMeans: 'none' });
        if (folderProblem) {
          return res.status(400).json({ error: folderProblem });
        }
      }

      // Validate subfolder soft fallback if provided. This field reaches the
      // filesystem path the same way subfolder does, so it must pass the same
      // traversal-safe validation rather than being trusted as internal-only.
      if (overrideSettings.subfolderFallback !== undefined && overrideSettings.subfolderFallback !== null) {
        const channelSettingsModule = require('../modules/channelSettingsModule');
        const validation = channelSettingsModule.validateSubFolder(overrideSettings.subfolderFallback);
        if (!validation.valid) {
          return res.status(400).json({
            error: validation.error
          });
        }
        const folderProblem = folderChoice.videosFolderProblem(overrideSettings.subfolderFallback, { emptyMeans: 'none' });
        if (folderProblem) {
          return res.status(400).json({ error: folderProblem });
        }
      }

      // Validate skipVideoFolder if provided
      if (overrideSettings.skipVideoFolder !== undefined && typeof overrideSettings.skipVideoFolder !== 'boolean') {
        return res.status(400).json({
          error: 'skipVideoFolder must be a boolean'
        });
      }

      if (overrideSettings.protect !== undefined && typeof overrideSettings.protect !== 'boolean') {
        return res.status(400).json({ error: 'protect must be a boolean' });
      }

      // Validate/normalize rating override if provided
      if (overrideSettings.rating !== undefined) {
        const ratingMapper = require('../modules/ratingMapper');
        const ratingResult = ratingMapper.validateRating(overrideSettings.rating);
        if (!ratingResult.valid) {
          return res.status(400).json({ error: ratingResult.error });
        }
        overrideSettings.rating = ratingResult.value;
      }

      // Validate/normalize rating soft fallback if provided
      if (overrideSettings.ratingFallback !== undefined && overrideSettings.ratingFallback !== null) {
        const ratingMapper = require('../modules/ratingMapper');
        const ratingResult = ratingMapper.validateRating(overrideSettings.ratingFallback);
        if (!ratingResult.valid) {
          return res.status(400).json({ error: ratingResult.error });
        }
        overrideSettings.ratingFallback = ratingResult.value;
      }
    }

    // videoChannelMap is untrusted client input: it maps each pasted video to
    // the channel_id captured from validation metadata. Entries only ever act
    // as candidates that must resolve to a tracked+enabled channel, but the
    // shape is still validated here at the boundary.
    const { videoChannelMap } = req.body;
    if (videoChannelMap !== undefined && videoChannelMap !== null) {
      const YOUTUBE_CHANNEL_ID_PATTERN = /^UC[a-zA-Z0-9_-]{22}$/;
      const isValidMap =
        typeof videoChannelMap === 'object' &&
        !Array.isArray(videoChannelMap) &&
        Object.entries(videoChannelMap).every(
          ([videoId, channelId]) =>
            VIDEO_ID_PATTERN.test(videoId) &&
            typeof channelId === 'string' &&
            YOUTUBE_CHANNEL_ID_PATTERN.test(channelId)
        );
      if (!isValidMap) {
        return res.status(400).json({
          error: 'videoChannelMap must map 11-character YouTube video IDs to UC-format channel IDs'
        });
      }
    }

    // URLs reach yt-dlp as given, and yt-dlp downloads the whole playlist for
    // a video URL that also carries list=, so forward canonical URLs only.
    if (Array.isArray(req.body.urls)) {
      const canonicalUrls = [];
      for (const [index, url] of req.body.urls.entries()) {
        try {
          canonicalUrls.push(youtubeUrlParser.normalizeUrlToVideoId(url).canonicalUrl);
        } catch {
          return res.status(400).json({ error: `URL ${index + 1} is not a single YouTube video: ${url}` });
        }
      }
      req.body.urls = canonicalUrls;
    }

    try {
      const admission = await downloadModule.doGroupedManualDownloads(req);
      res.json({ status: 'success', ...admission });
    } catch (err) {
      if (storageGuard.isPausedError(err)) {
        return res.status(409).json({ error: err.message });
      }
      req.log.error({ err }, 'Failed to start manual downloads');
      res.status(500).json({ error: 'Failed to queue downloads' });
    }
  });

  /**
   * @swagger
   * /triggerchanneldownloads:
   *   post:
   *     summary: Trigger channel downloads
   *     description: Manually trigger the download of new videos from all enabled channels.
   *     tags: [Videos]
   *     requestBody:
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               overrideSettings:
   *                 type: object
   *                 properties:
   *                   resolution:
   *                     type: string
   *                     enum: ['360', '480', '720', '1080', '1440', '2160']
   *                     description: Override download resolution
   *                   videoCount:
   *                     type: integer
   *                     minimum: 1
   *                     maximum: 50
   *                     description: Override number of videos to download per channel
   *     responses:
   *       200:
   *         description: Channel and playlist update started
   *       400:
   *         description: Invalid override settings
   *       409:
   *         description: A channel and playlist update is already running, or downloads are paused because a storage limit was reached (Settings > Storage Limits); the error message gives the reason
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: 'Downloads are paused: downloaded videos use 512.0 GB, over the 500 GB limit'
   *                 reason:
   *                   type: string
   *                   enum: [running, downloads-paused]
   *                 availableAt:
   *                   type: string
   *                   format: date-time
   *                   nullable: true
   *       500:
   *         description: The update could not be started
   *       503:
   *         description: The server has not finished starting
   */
  router.post('/triggerchanneldownloads', verifyToken, async (req, res) => {
    const { overrideSettings } = req.body;
    if (overrideSettings) {
      if (overrideSettings.resolution) {
        if (!DOWNLOAD_RESOLUTIONS.includes(overrideSettings.resolution)) {
          return res.status(400).json({
            error: INVALID_RESOLUTION_ERROR
          });
        }
      }
      if (overrideSettings.videoCount !== undefined) {
        const count = parseInt(overrideSettings.videoCount);
        if (isNaN(count) || count < 1 || count > 50) {
          return res.status(400).json({
            error: 'Invalid video count. Must be between 1 and 50'
          });
        }
      }
    }

    try {
      const outcome = await scheduledTaskManager.runNow('channelDownloadFrequency', {
        trigger: 'manual',
        args: { jobData: req.body || {} },
        // Download New is the manual tool with override settings, so it is
        // not held by the Run now cooldown. (The task already ignores the
        // automatic downloads switch for manual runs; enforceEnabled: false
        // keeps this caller independent of that registration detail.)
        enforceEnabled: false,
        enforceCooldown: false,
      });
      if (!outcome.started) {
        return sendRunBlocked(res, outcome, { running: 'A channel and playlist update is already running.' });
      }
      return res.json({ status: 'success' });
    } catch (err) {
      req.log.error({ err }, 'Failed to start channel downloads');
      return res.status(500).json({ error: 'Failed to start channel downloads' });
    }
  });

  return router;
};

