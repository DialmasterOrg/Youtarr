const express = require('express');

// Tri-state filter query params ('off' | 'only' | 'exclude'). Any other
// value (missing, empty string, garbage) falls back to 'off'.
const parseFilterMode = (value) =>
  value === 'only' || value === 'exclude' ? value : 'off';

/**
 * Creates channel routes
 * @param {Object} deps - Dependencies
 * @param {Function} deps.verifyToken - Token verification middleware
 * @param {Object} deps.channelModule - Channel module
 * @param {Object} deps.archiveModule - Archive module
 * @param {Object} deps.channelDownloadAllModule - Channel download-all module
 * @param {Object} deps.ratingMapper - Rating validation/normalization module
 * @param {Object} [deps.jobModule] - Its running job or queued download jobs block switching a channel between
 *   Videos and TV show
 * @returns {express.Router}
 */
module.exports = function createChannelRoutes({ verifyToken, channelModule, archiveModule, channelDownloadAllModule, ratingMapper, storageGuard, folderChoice, jobModule }) {
  const router = express.Router();
  const isDownloadRunning = () => Boolean(
    jobModule && (jobModule.getInProgressJobId() || jobModule.hasPendingDownloadJobs())
  );
  const logger = require('../logger');
  const channelSettingsModule = require('../modules/channelSettingsModule');
  const ChannelVideo = require('../models/channelvideo');
  const { VALID_TAB_TYPES } = require('../modules/tabsUtils');
  const { createOverrideSettingsValidator } = require('./overrideSettingsValidator');

  const validateOverrideSettings = createOverrideSettingsValidator({
    channelSettingsModule,
    ratingMapper,
    folderChoice,
  });

  // Shared by the download-all routes: 'videos' when absent, null when invalid.
  const parseTabType = (value) => {
    const tabType = value || 'videos';
    return VALID_TAB_TYPES.has(tabType) ? tabType : null;
  };

  /**
   * @swagger
   * /getchannels:
   *   get:
   *     summary: Get channels list
   *     description: Retrieve a paginated list of YouTube channels.
   *     tags: [Channels]
   *     parameters:
   *       - in: query
   *         name: page
   *         schema:
   *           type: integer
   *           default: 1
   *         description: Page number
   *       - in: query
   *         name: pageSize
   *         schema:
   *           type: integer
   *           default: 20
   *         description: Number of items per page
   *       - in: query
   *         name: search
   *         schema:
   *           type: string
   *         description: Search term to filter channels
   *       - in: query
   *         name: sortBy
   *         schema:
   *           type: string
   *         description: Field to sort by
   *       - in: query
   *         name: sortOrder
   *         schema:
   *           type: string
   *           enum: [asc, desc]
   *         description: Sort order
   *       - in: query
   *         name: subFolder
   *         schema:
   *           type: string
   *         description: Filter by subfolder
   *       - in: query
   *         name: layout
   *         schema:
   *           type: string
   *           enum: [tv, videos]
   *         description: Only channels saved as TV shows (tv) or as Videos (videos); any other value is ignored
   *     responses:
   *       200:
   *         description: List of channels
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 channels:
   *                   type: array
   *                   items:
   *                     type: object
   *                     properties:
   *                       titleShows:
   *                         type: integer
   *                         description: How many active shows (title shows) the channel has; sent only for a TV channel with at least one
   *                 hasTvFolders:
   *                   type: boolean
   *                   description: Whether any TV shows folder exists (false when the list could not be read)
   *       500:
   *         description: Failed to fetch channels
   */
  router.get('/getchannels', verifyToken, async (req, res) => {
    try {
      const result = await channelModule.getChannelsPaginated({
        page: req.query.page,
        pageSize: req.query.pageSize,
        searchTerm: req.query.search,
        sortBy: req.query.sortBy,
        sortOrder: req.query.sortOrder,
        subFolder: req.query.subFolder,
        layout: req.query.layout,
      });
      res.json(result);
    } catch (error) {
      req.log.error({ err: error }, 'Failed to fetch channels');
      res.status(500).json({ error: 'Failed to fetch channels' });
    }
  });

  /**
   * @swagger
   * /updatechannels:
   *   post:
   *     summary: Update channels
   *     description: Add, remove, or update YouTube channels. Accepts either an array of channels or a delta object with add/remove arrays.
   *     tags: [Channels]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             oneOf:
   *               - type: array
   *                 items:
   *                   type: object
   *                   properties:
   *                     url:
   *                       type: string
   *                     enabled:
   *                       type: boolean
   *               - type: object
   *                 properties:
   *                   add:
   *                     type: array
   *                     items:
   *                       oneOf:
   *                         - type: string
   *                         - type: object
   *                           properties:
   *                             url:
   *                               type: string
   *                             channel_id:
   *                               type: string
   *                             settings:
   *                               type: object
   *                               description: Settings chosen in the Add Channel dialog, applied before the channel is enabled. Unknown keys are rejected.
   *                               properties:
   *                                 auto_download_enabled_tabs:
   *                                   type: string
   *                                   description: Comma-separated media types (video, short, livestream); empty turns auto-download off
   *                                 video_quality:
   *                                   type: string
   *                                   nullable: true
   *                                 audio_format:
   *                                   type: string
   *                                   nullable: true
   *                                   enum: [video_mp3, mp3_only]
   *                                 sub_folder:
   *                                   type: string
   *                                   nullable: true
   *                     description: Channel URLs (or objects with url, channel_id, and settings) to enable
   *                   remove:
   *                     type: array
   *                     items:
   *                       type: string
   *                     description: Channel URLs to disable
   *     responses:
   *       200:
   *         description: Channels updated successfully
   *       400:
   *         description: Invalid payload, invalid settings on an add item (no channel is changed), or an MP3 download type for a channel in a TV shows folder
   *       409:
   *         description: An add item changes the subfolder of a channel that has downloads in progress, or switches a channel that has downloaded videos between Videos and TV show (subscribe first, then switch it in Channel Settings); or a move of downloaded files covers a channel of the change, or covers every channel. Nothing is changed.
   *       500:
   *         description: Failed to update channels
   */
  router.post('/updatechannels', verifyToken, async (req, res) => {
    try {
      const payload = req.body;

      if (Array.isArray(payload)) {
        await channelModule.writeChannels(payload);
        return res.json({ status: 'success' });
      }

      if (payload && (Array.isArray(payload.add) || Array.isArray(payload.remove))) {
        const enableUrls = Array.isArray(payload.add) ? payload.add : [];
        const disableUrls = Array.isArray(payload.remove) ? payload.remove : [];

        if (enableUrls.length === 0 && disableUrls.length === 0) {
          return res.status(400).json({
            status: 'error',
            message: 'No channel changes provided'
          });
        }

        await channelModule.updateChannelsByDelta({ enableUrls, disableUrls, channelSettingsModule });
        return res.json({ status: 'success' });
      }

      return res.status(400).json({
        status: 'error',
        message: 'Invalid payload for channel update'
      });
    } catch (error) {
      if (error.code === 'INVALID_CHANNEL_SETTINGS') {
        return res.status(400).json({ error: error.message });
      }
      if (error.message?.includes('Cannot change subfolder while downloads are in progress')) {
        return res.status(409).json({ error: error.message });
      }
      // Folder rule and TV layout refusals (MP3 in a TV folder, switching a channel with downloads)
      if (error.status === 400 || error.status === 409) {
        return res.status(error.status).json({ error: error.message });
      }
      req.log.error({ err: error }, 'Failed to update channels');
      res.status(500).json({
        status: 'error',
        message: 'Failed to update channels'
      });
    }
  });

  /**
   * @swagger
   * /addchannelinfo:
   *   post:
   *     summary: Add channel info
   *     description: Fetch and add information about a YouTube channel by URL.
   *     tags: [Channels]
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
   *                 description: YouTube channel URL
   *     responses:
   *       200:
   *         description: Channel info retrieved successfully
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 status:
   *                   type: string
   *                 channelInfo:
   *                   type: object
   *                   properties:
   *                     id:
   *                       type: string
   *                     channel_id:
   *                       type: string
   *                     title:
   *                       type: string
   *                     description:
   *                       type: string
   *                     enabled:
   *                       type: boolean
   *                       description: true when the channel is already an active subscription; false for new or soft-deleted (restorable) channels
   *                     existing:
   *                       type: boolean
   *                       description: true when the channel row already existed in the database
   *                     start_tv_folder:
   *                       type: string
   *                       nullable: true
   *                       description: The TV shows folder the Add channel dialog preselects (the newChannelTvFolder setting), or null. Set only for an unsubscribed channel that made no folder choice of its own, saves no MP3 and has no downloads.
   *       400:
   *         description: URL is missing or is not a YouTube URL
   *       403:
   *         description: Cookies required
   *       404:
   *         description: Channel not found
   *       422:
   *         description: Channel has no downloadable videos; for Releases-only artist channels the message suggests subscribing to its release playlists instead
   *       503:
   *         description: Unable to connect to YouTube
   */
  router.post('/addchannelinfo', verifyToken, async (req, res) => {
    const logger = require('../logger');
    logger.info('addchannelinfo endpoint start');
    const url = req.body.url;
    if (!url) {
      return res.status(400).json({
        status: 'error',
        message: 'URL is missing in the request'
      });
    }

    try {
      req.log.info({ url }, 'Adding channel info');
      let channelInfo = await channelModule.getChannelInfo(url, false, false, {}, { withStartTvFolder: true });
      channelInfo.channel_id = channelInfo.id;
      logger.info('addchannelinfo returning result');
      res.json({ status: 'success', channelInfo: channelInfo });
    } catch (error) {
      req.log.error({ err: error, url }, 'Failed to get channel info');

      if (error.code === 'INVALID_CHANNEL_URL') {
        return res.status(400).json({
          status: 'error',
          message: 'Enter a YouTube channel URL.',
          error: error.message
        });
      } else if (error.code === 'CHANNEL_NOT_FOUND') {
        return res.status(404).json({
          status: 'error',
          message: 'Channel not found. Please check the URL and try again.',
          error: error.message
        });
      } else if (error.code === 'COOKIES_REQUIRED') {
        return res.status(403).json({
          status: 'error',
          message: error.message,
          error: error.message
        });
      } else if (error.code === 'NETWORK_ERROR') {
        return res.status(503).json({
          status: 'error',
          message: 'Unable to connect to YouTube. Please try again later.',
          error: error.message
        });
      } else if (error.code === 'CHANNEL_RELEASES_ONLY') {
        return res.status(422).json({
          status: 'error',
          message: 'This looks like a music/artist channel that publishes albums on its Releases tab instead of videos, so it can\'t be added as a channel. You can still get its music: copy the album playlist links from the channel\'s Releases tab on YouTube and add them on the Playlists page.',
          error: error.message
        });
      } else if (error.code === 'CHANNEL_EMPTY') {
        return res.status(422).json({
          status: 'error',
          message: 'This channel has no videos to download.',
          error: error.message
        });
      } else {
        return res.status(500).json({
          status: 'error',
          message: 'Failed to get channel information. Please try again.',
          error: error.message || 'Unknown error'
        });
      }
    }
  });

  /**
   * @swagger
   * /getchannelinfo/{channelId}:
   *   get:
   *     summary: Get channel info
   *     description: Retrieve detailed information about a specific channel.
   *     tags: [Channels]
   *     parameters:
   *       - in: path
   *         name: channelId
   *         required: true
   *         schema:
   *           type: string
   *         description: YouTube channel ID
   *     responses:
   *       200:
   *         description: Channel information
   *       500:
   *         description: Failed to get channel information
   */
  router.get('/getchannelinfo/:channelId', verifyToken, async (req, res) => {
    const channelId = req.params.channelId;
    try {
      const channelInfo = await channelModule.getChannelInfo(channelId, true);
      res.json(channelInfo);
    } catch (error) {
      req.log.error({ err: error, channelId }, 'Failed to get channel information');
      res.status(500).json({ error: 'Failed to get channel information' });
    }
  });

  /**
   * @swagger
   * /api/channels/{channelId}/tabs:
   *   get:
   *     summary: Get channel tabs
   *     description: Get available tabs (videos, shorts, streams) for a channel.
   *     tags: [Channels]
   *     parameters:
   *       - in: path
   *         name: channelId
   *         required: true
   *         schema:
   *           type: string
   *         description: YouTube channel ID
   *     responses:
   *       200:
   *         description: Available tabs
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 availableTabs:
   *                   type: array
   *                   items:
   *                     type: string
   *                     enum: [videos, shorts, streams]
   *       500:
   *         description: Failed to get available tabs
   */
  router.get('/api/channels/:channelId/tabs', verifyToken, async (req, res) => {
    req.log.info({ channelId: req.params.channelId }, 'Getting available tabs for channel');
    const channelId = req.params.channelId;

    try {
      // Returns { availableTabs: string[] }
      const result = await channelModule.getChannelAvailableTabs(channelId);
      res.status(200).json(result);
    } catch (error) {
      req.log.error({ err: error, channelId }, 'Failed to get available tabs');
      res.status(500).json({
        error: 'Failed to get available tabs',
        message: error.message
      });
    }
  });

  /**
   * @swagger
   * /api/channels/{channelId}/tab-stats:
   *   get:
   *     summary: Get per-tab download stats
   *     description: >
   *       For each visible tab, the number of public videos on YouTube (from the
   *       tab's auto-generated playlist, refreshed first when older than 24 hours),
   *       how many of them are downloaded (including videos deleted locally), how many
   *       are ignored, how many are loaded in Youtarr, and the downloaded percentage.
   *       Members-only videos are not counted.
   *     tags: [Channels]
   *     parameters:
   *       - in: path
   *         name: channelId
   *         required: true
   *         schema:
   *           type: string
   *         description: YouTube channel ID
   *     responses:
   *       200:
   *         description: Tab stats
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 channelId:
   *                   type: string
   *                 tabs:
   *                   type: object
   *                   additionalProperties:
   *                     type: object
   *                     properties:
   *                       total:
   *                         type: integer
   *                         nullable: true
   *                       fetchedAt:
   *                         type: string
   *                         nullable: true
   *                       downloaded:
   *                         type: integer
   *                       ignored:
   *                         type: integer
   *                       loaded:
   *                         type: integer
   *                       percent:
   *                         type: integer
   *                         nullable: true
   *       404:
   *         description: Channel not found
   *       500:
   *         description: Failed to get channel tab stats
   */
  router.get('/api/channels/:channelId/tab-stats', verifyToken, async (req, res) => {
    const { channelId } = req.params;
    try {
      const result = await channelModule.getChannelTabStats(channelId);
      if (!result) {
        return res.status(404).json({ error: 'Channel not found' });
      }
      return res.status(200).json(result);
    } catch (error) {
      req.log.error({ err: error, channelId }, 'Failed to get channel tab stats');
      return res.status(500).json({ error: 'Failed to get channel tab stats' });
    }
  });

  /**
   * @swagger
   * /api/channels/{channelId}/tabs/{tabType}/auto-download:
   *   patch:
   *     summary: Update tab auto-download setting
   *     description: Enable or disable auto-download for a specific channel tab.
   *     tags: [Channels]
   *     parameters:
   *       - in: path
   *         name: channelId
   *         required: true
   *         schema:
   *           type: string
   *         description: YouTube channel ID
   *       - in: path
   *         name: tabType
   *         required: true
   *         schema:
   *           type: string
   *           enum: [videos, shorts, streams]
   *         description: Tab type
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - enabled
   *             properties:
   *               enabled:
   *                 type: boolean
   *     responses:
   *       200:
   *         description: Setting updated successfully
   *       400:
   *         description: Invalid request
   *       500:
   *         description: Failed to update setting
   */
  router.patch('/api/channels/:channelId/tabs/:tabType/auto-download', verifyToken, async (req, res) => {
    const { channelId, tabType } = req.params;
    const { enabled } = req.body;

    if (typeof enabled !== 'boolean') {
      return res.status(400).json({
        error: 'Bad request',
        message: 'enabled must be a boolean value'
      });
    }

    try {
      await channelModule.updateAutoDownloadForTab(channelId, tabType, enabled);
      res.status(200).json({ success: true });
    } catch (error) {
      req.log.error({ err: error, channelId, tabType, enabled }, 'Failed to update auto download setting');
      res.status(500).json({
        error: 'Failed to update auto download setting',
        message: error.message
      });
    }
  });

  /**
   * @swagger
   * /api/channels/{channelId}/tabs/redetect:
   *   post:
   *     summary: Force re-detection of a channel's available tabs
   *     description: >
   *       Bypasses the cached `available_tabs` value and re-probes the
   *       channel's tabs via yt-dlp. Preserves `hidden_tabs` and
   *       rewrites `auto_download_enabled_tabs` to drop entries whose
   *       tab is no longer detected or is currently hidden. Use this
   *       when a channel's cached tab list is known to be wrong.
   *     tags: [Channels]
   *     parameters:
   *       - in: path
   *         name: channelId
   *         required: true
   *         schema:
   *           type: string
   *         description: YouTube channel ID
   *     responses:
   *       200:
   *         description: Tabs re-detected successfully
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 availableTabs:
   *                   type: array
   *                   description: Effective tabs (detected minus hidden)
   *                   items:
   *                     type: string
   *                     enum: [videos, shorts, streams]
   *                 detectedTabs:
   *                   type: array
   *                   description: Raw tabs found by yt-dlp
   *                   items:
   *                     type: string
   *                     enum: [videos, shorts, streams]
   *                 hiddenTabs:
   *                   type: array
   *                   items:
   *                     type: string
   *                     enum: [videos, shorts, streams]
   *                 autoDownloadEnabledTabs:
   *                   type: string
   *       404:
   *         description: Channel not found
   *       500:
   *         description: Failed to re-detect tabs
   */
  router.post('/api/channels/:channelId/tabs/redetect', verifyToken, async (req, res) => {
    const { channelId } = req.params;
    req.log.info({ channelId }, 'Forcing re-detection of available tabs for channel');

    try {
      const result = await channelModule.redetectChannelTabs(channelId);
      res.status(200).json(result);
    } catch (error) {
      if (error.message === 'Channel not found in database') {
        return res.status(404).json({ error: 'Channel not found in database' });
      }
      req.log.error({ err: error, channelId }, 'Failed to re-detect available tabs');
      res.status(500).json({ error: 'Failed to re-detect available tabs' });
    }
  });

  /**
   * @swagger
   * /api/channels/{channelId}/settings:
   *   get:
   *     summary: Get channel settings
   *     description: Retrieve settings for a specific channel.
   *     tags: [Channels]
   *     parameters:
   *       - in: path
   *         name: channelId
   *         required: true
   *         schema:
   *           type: string
   *         description: YouTube channel ID
   *     responses:
   *       200:
   *         description: Channel settings
   *       404:
   *         description: Channel not found (e.g. not subscribed)
   *       500:
   *         description: Failed to get settings
   */
  router.get('/api/channels/:channelId/settings', verifyToken, async (req, res) => {
    try {
      const settings = await channelSettingsModule.getChannelSettings(req.params.channelId);
      if (!settings) {
        return res.status(404).json({ error: 'Channel not found' });
      }
      res.json(settings);
    } catch (error) {
      console.error('Error getting channel settings:', error);
      res.status(500).json({ error: error.message });
    }
  });

  /**
   * @swagger
   * /api/channels/{channelId}/settings:
   *   put:
   *     summary: Update channel settings
   *     description: Update settings for a specific channel.
   *     tags: [Channels]
   *     parameters:
   *       - in: path
   *         name: channelId
   *         required: true
   *         schema:
   *           type: string
   *         description: YouTube channel ID
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               subfolder:
   *                 type: string
   *               title_filter_regex:
   *                 type: string
   *               additional_tags:
   *                 type: string
   *                 description: Add additional and custom tags to newly downloaded videos from the channel. It is text limited to 1000 characters. The tags are separated by a | character, and is restricted to alphanumeric characters, spaces, dashes, underscores, and (of course) | characters.
   *               m3u_enabled:
   *                 type: boolean
   *                 description: Generate a .m3u playlist file in the channel folder
   *               m3u_sort_order:
   *                 type: string
   *                 enum: [oldest_first, newest_first]
   *               auto_removal_protected:
   *                 type: boolean
   *                 description: Exclude every video of this channel from auto-removal while the channel is subscribed. Setting true clears auto_removal_keep_recent_count.
   *               auto_removal_keep_recent_count:
   *                 type: integer
   *                 nullable: true
   *                 description: Auto-removal always keeps this many of the channel's most recent downloads. Mutually exclusive with auto_removal_protected; rejected while the channel is protected.
   *     responses:
   *       200:
   *         description: Settings updated successfully
   *       400:
   *         description: The main folder while TV shows folders exist, or an MP3 download type for a channel in a TV shows folder
   *       409:
   *         description: Downloads for the channel are in progress; the change switches the channel between Videos and TV show (or to another TV shows folder) while a download runs or is queued; a move of downloaded files covers the channel (code REORGANIZE_RUNNING); or the channel has downloaded videos, so the switch needs a move (code REORGANIZE_REQUIRED, with change)
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error: { type: string }
   *                 code: { type: string, enum: [REORGANIZE_REQUIRED, REORGANIZE_RUNNING] }
   *                 change:
   *                   type: object
   *                   description: 'With REORGANIZE_REQUIRED: the change to preview and start as a move'
   *                   properties:
   *                     kind: { type: string, enum: [channel] }
   *                     channelId: { type: string }
   *                     subFolder: { type: string, nullable: true }
   *       500:
   *         description: Failed to update settings
   */
  router.put('/api/channels/:channelId/settings', verifyToken, async (req, res) => {
    try {
      const result = await channelSettingsModule.updateChannelSettings(
        req.params.channelId,
        req.body,
        { isDownloadRunning }
      );
      res.json(result);
    } catch (error) {
      console.error('Error updating channel settings:', error);
      const refusal = error.status === 400 || error.status === 409;
      const statusCode = refusal ? error.status
        : (error.message.includes('Cannot change subfolder while downloads are in progress') ? 409 : 500);
      res.status(statusCode).json({
        error: error.message,
        ...(refusal && error.code ? { code: error.code } : {}),
        ...(refusal && error.change ? { change: error.change } : {}),
      });
    }
  });

  /**
   * @swagger
   * /api/channels/subfolders:
   *   get:
   *     summary: Get all subfolders
   *     description: Get a list of all subfolders used by channels.
   *     tags: [Channels]
   *     responses:
   *       200:
   *         description: List of subfolders
   *         content:
   *           application/json:
   *             schema:
   *               type: array
   *               items:
   *                 type: string
   *       500:
   *         description: Failed to get subfolders
   */
  router.get('/api/channels/subfolders', verifyToken, async (req, res) => {
    try {
      const subfolders = await channelSettingsModule.getAllSubFolders();
      res.json(subfolders);
    } catch (error) {
      console.error('Error getting subfolders:', error);
      res.status(500).json({ error: error.message });
    }
  });

  /**
   * @swagger
   * /api/channels/using-default-subfolder:
   *   get:
   *     summary: Get channels using default subfolder
   *     description: Get count of channels that are using the default subfolder setting.
   *     tags: [Channels]
   *     responses:
   *       200:
   *         description: Count of channels using default subfolder
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 count:
   *                   type: integer
   *       500:
   *         description: Failed to get count
   */
  router.get('/api/channels/using-default-subfolder', verifyToken, async (req, res) => {
    try {
      const result = await channelSettingsModule.getChannelsUsingDefaultSubfolder();
      res.json(result);
    } catch (error) {
      console.error('Error getting channels using default subfolder:', error);
      res.status(500).json({ error: error.message });
    }
  });

  /**
   * @swagger
   * /api/channels/using-global-file-structure:
   *   get:
   *     summary: Get channels using the global file structure setting
   *     description: Get count and names of enabled channels that inherit the global flat-folder-structure default (no per-channel override).
   *     tags: [Channels]
   *     responses:
   *       200:
   *         description: Count and names of channels inheriting the global file structure
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 count:
   *                   type: integer
   *                   description: Total number of channels inheriting the global setting
   *                 channelNames:
   *                   type: array
   *                   items:
   *                     type: string
   *                   description: Channel names for display, capped at the first 10; count reflects the true total
   *       500:
   *         description: Failed to get count
   */
  router.get('/api/channels/using-global-file-structure', verifyToken, async (req, res) => {
    try {
      const result = await channelSettingsModule.getChannelsUsingGlobalFileStructure();
      res.json(result);
    } catch (error) {
      logger.error({ err: error }, 'Error getting channels using global file structure');
      res.status(500).json({ error: error.message });
    }
  });

  /**
   * @swagger
   * /api/channels/{channelId}/filter-preview:
   *   get:
   *     summary: Preview title filter
   *     description: Preview which videos would be matched by a title filter regex.
   *     tags: [Channels]
   *     parameters:
   *       - in: path
   *         name: channelId
   *         required: true
   *         schema:
   *           type: string
   *         description: YouTube channel ID
   *       - in: query
   *         name: title_filter_regex
   *         schema:
   *           type: string
   *         description: Regex pattern to test
   *     responses:
   *       200:
   *         description: Filter preview results
   *       500:
   *         description: Failed to preview filter
   */
  router.get('/api/channels/:channelId/filter-preview', verifyToken, async (req, res) => {
    try {
      const { title_filter_regex } = req.query;
      const result = await channelSettingsModule.previewTitleFilter(
        req.params.channelId,
        title_filter_regex || ''
      );
      res.json(result);
    } catch (error) {
      console.error('Error previewing title filter:', error);
      res.status(500).json({ error: error.message });
    }
  });

  /**
   * @swagger
   * /getchannelvideos/{channelId}:
   *   get:
   *     summary: Get channel videos
   *     description: Retrieve a paginated list of videos for a specific channel.
   *     tags: [Channels]
   *     parameters:
   *       - in: path
   *         name: channelId
   *         required: true
   *         schema:
   *           type: string
   *         description: YouTube channel ID
   *       - in: query
   *         name: page
   *         schema:
   *           type: integer
   *           default: 1
   *       - in: query
   *         name: pageSize
   *         schema:
   *           type: integer
   *           default: 50
   *       - in: query
   *         name: downloadedFilter
   *         schema:
   *           type: string
   *           enum: [off, only, exclude]
   *           default: off
   *         description: Tri-state filter on download status. `only` keeps downloaded videos, `exclude` hides them, `off` returns everything.
   *       - in: query
   *         name: searchQuery
   *         schema:
   *           type: string
   *       - in: query
   *         name: sortBy
   *         schema:
   *           type: string
   *           default: date
   *       - in: query
   *         name: sortOrder
   *         schema:
   *           type: string
   *           enum: [asc, desc]
   *           default: desc
   *       - in: query
   *         name: tabType
   *         schema:
   *           type: string
   *           enum: [videos, shorts, streams]
   *           default: videos
   *       - in: query
   *         name: watchedFilter
   *         schema:
   *           type: string
   *           enum: [off, only, exclude]
   *           default: off
   *         description: Tri-state filter on watched status (per the configured watched rule). `only` keeps watched videos, `exclude` hides them.
   *       - in: query
   *         name: missingFilter
   *         schema:
   *           type: string
   *           enum: [off, only, exclude]
   *         description: Tri-state filter on missing videos (previously downloaded; a file was expected on disk and not found)
   *       - in: query
   *         name: deletedFilter
   *         schema:
   *           type: string
   *           enum: [off, only, exclude]
   *         description: Tri-state filter on deleted videos (previously downloaded; deleted in Youtarr or by automatic cleanup, marked as deleted, or removed before Youtarr recorded why)
   *       - in: query
   *         name: maxRating
   *         schema:
   *           type: string
   *           enum: [G, PG, PG-13, R, NC-17, TV-Y, TV-Y7, TV-G, TV-PG, TV-14, TV-MA]
   *         description: Hide videos rated above this rating. Unrated videos are always included. A video not yet downloaded is judged by the channel's default rating, if one is set.
   *       - in: query
   *         name: showId
   *         schema:
   *           type: integer
   *           minimum: 1
   *         description: Only the episodes of this title show of the channel (numbered or waiting for a number). For a TV channel with an active title show, videos not downloaded yet also carry `plannedEpisode` (show name, season, episode and code, or null).
   *     responses:
   *       200:
   *         description: List of channel videos
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 videos:
   *                   type: array
   *                   items:
   *                     type: object
   *                     properties:
   *                       youtube_id:
   *                         type: string
   *                       availability:
   *                         type: string
   *                         nullable: true
   *                         description: YouTube availability; `subscriber_only` marks a members-only video
   *                       episode:
   *                         type: object
   *                         nullable: true
   *                         description: Show and episode code when the downloaded file is a TV episode; null otherwise
   *                         properties:
   *                           showName:
   *                             type: string
   *                           season:
   *                             type: integer
   *                           episode:
   *                             type: integer
   *                           code:
   *                             type: string
   *                       members_access:
   *                         type: string
   *                         enum: [no_cookies, unchecked, confirmed, denied]
   *                         description: Present on members-only videos only. Whether the configured cookies can open the video; `no_cookies` and `denied` are not downloaded.
   *                 freshFetchPerformed:
   *                   type: boolean
   *                   description: True when this request waited for a YouTube listing of the tab (a tab with no stored videos, or never listed) and it succeeded.
   *                 listingFinishedAt:
   *                   type: string
   *                   format: date-time
   *                   description: Present with `freshFetchPerformed`. The `finishedAt` of the `lastResult` that listing left on the fetch-status endpoint; the videos that result counts are already in this response.
   *                 refreshing:
   *                   type: boolean
   *                   description: True when a YouTube listing of the tab is running that this request did not wait for. The videos returned are the stored ones; follow the listing through the fetch-status endpoint, whose `lastResult` says how many videos it added.
   *       400:
   *         description: Invalid maxRating or showId
   *       404:
   *         description: Channel not found
   *       500:
   *         description: Failed to get channel videos
   */
  router.get('/getchannelvideos/:channelId', verifyToken, async (req, res) => {
    req.log.info({ channelId: req.params.channelId }, 'Getting channel videos');
    const channelId = req.params.channelId;
    const page = parseInt(req.query.page) || 1;
    const pageSize = parseInt(req.query.pageSize) || 50;
    const searchQuery = req.query.searchQuery || '';
    const sortBy = req.query.sortBy || 'date';
    const sortOrder = req.query.sortOrder || 'desc';
    const tabType = req.query.tabType || 'videos';
    // Parse optional filter parameters (validate to avoid NaN issues)
    const parsedMinDuration = req.query.minDuration ? parseInt(req.query.minDuration, 10) : null;
    const parsedMaxDuration = req.query.maxDuration ? parseInt(req.query.maxDuration, 10) : null;
    const minDuration = (parsedMinDuration !== null && !isNaN(parsedMinDuration)) ? parsedMinDuration : null;
    const maxDuration = (parsedMaxDuration !== null && !isNaN(parsedMaxDuration)) ? parsedMaxDuration : null;
    const dateFrom = req.query.dateFrom || null;
    const dateTo = req.query.dateTo || null;
    const downloadedFilter = parseFilterMode(req.query.downloadedFilter);
    const protectedFilter = parseFilterMode(req.query.protectedFilter);
    const missingFilter = parseFilterMode(req.query.missingFilter);
    const ignoredFilter = parseFilterMode(req.query.ignoredFilter);
    const watchedFilter = parseFilterMode(req.query.watchedFilter);
    const deletedFilter = parseFilterMode(req.query.deletedFilter);
    const maxRating = ratingMapper.parseMaxRatingParam(req.query.maxRating);
    if (!maxRating.valid) {
      return res.status(400).json({ error: 'Invalid maxRating' });
    }
    // Only the episodes of one of the channel's title shows.
    const showId = req.query.showId === undefined || req.query.showId === '' ? null : Number(req.query.showId);
    if (showId !== null && (!Number.isInteger(showId) || showId <= 0)) {
      return res.status(400).json({ error: 'Invalid showId' });
    }
    let result;
    try {
      result = await channelModule.getChannelVideos(channelId, page, pageSize, downloadedFilter, searchQuery, sortBy, sortOrder, tabType, minDuration, maxDuration, dateFrom, dateTo, protectedFilter, missingFilter, ignoredFilter, watchedFilter, maxRating.value, deletedFilter, ...(showId === null ? [] : [showId]));
    } catch (error) {
      if (error.code === 'CHANNEL_NOT_FOUND') {
        return res.status(404).json({ error: 'Channel not found' });
      }
      req.log.error({ err: error, channelId }, 'Failed to get channel videos');
      return res.status(500).json({ error: 'Failed to get channel videos' });
    }

    if (Array.isArray(result)) {
      res.status(200).json({ videos: result });
    } else {
      res.status(200).json(result);
    }
  });

  /**
   * @swagger
   * /fetchallchannelvideos/{channelId}:
   *   post:
   *     summary: Fetch all channel videos
   *     description: Trigger a full fetch of all videos from a channel's YouTube page.
   *     tags: [Channels]
   *     parameters:
   *       - in: path
   *         name: channelId
   *         required: true
   *         schema:
   *           type: string
   *         description: YouTube channel ID
   *       - in: query
   *         name: page
   *         schema:
   *           type: integer
   *           default: 1
   *       - in: query
   *         name: pageSize
   *         schema:
   *           type: integer
   *           default: 50
   *       - in: query
   *         name: downloadedFilter
   *         schema:
   *           type: string
   *           enum: [off, only, exclude]
   *           default: off
   *         description: Tri-state filter on download status. `only` keeps downloaded videos, `exclude` hides them, `off` returns everything.
   *       - in: query
   *         name: tabType
   *         schema:
   *           type: string
   *           enum: [videos, shorts, streams]
   *           default: videos
   *     responses:
   *       200:
   *         description: Fetch completed
   *       409:
   *         description: Fetch operation already in progress
   *       500:
   *         description: Failed to fetch videos
   */
  router.post('/fetchallchannelvideos/:channelId', verifyToken, async (req, res) => {
    req.log.info({ channelId: req.params.channelId }, 'Fetching all videos for channel');
    const channelId = req.params.channelId;
    const page = parseInt(req.query.page) || 1;
    const pageSize = parseInt(req.query.pageSize) || 50;
    const downloadedFilter = parseFilterMode(req.query.downloadedFilter);
    const tabType = req.query.tabType || 'videos';

    try {
      const result = await channelModule.fetchAllChannelVideos(channelId, page, pageSize, downloadedFilter, tabType);
      res.status(200).json(result);
    } catch (error) {
      req.log.error({ err: error, channelId }, 'Failed to fetch all channel videos');

      const isConcurrencyError = error.message.includes('fetch operation is already in progress');
      const statusCode = isConcurrencyError ? 409 : 500;

      res.status(statusCode).json({
        success: false,
        error: isConcurrencyError ? 'FETCH_IN_PROGRESS' : 'Failed to fetch all channel videos',
        message: error.message
      });
    }
  });

  /**
   * @swagger
   * /api/channels/{channelId}/fetch-status:
   *   get:
   *     summary: Check if a fetch operation is in progress for a channel
   *     description: Returns whether a fetch operation (like Load More) is currently running for this channel/tab.
   *     tags: [Channels]
   *     parameters:
   *       - in: path
   *         name: channelId
   *         required: true
   *         schema:
   *           type: string
   *         description: The channel ID
   *       - in: query
   *         name: tabType
   *         schema:
   *           type: string
   *           enum: [videos, shorts, streams]
   *         description: Tab type to check (if not provided, checks any tab)
   *     responses:
   *       200:
   *         description: Fetch status retrieved successfully
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 isFetching:
   *                   type: boolean
   *                 startTime:
   *                   type: string
   *                   format: date-time
   *                 type:
   *                   type: string
   *                 tabType:
   *                   type: string
   *                 progress:
   *                   type: object
   *                   description: Load More progress, present only on a tab-specific check of a Load More fetch
   *                   properties:
   *                     itemsFetched:
   *                       type: integer
   *                       description: Entries read from the tab so far (saving stage - entries read in total)
   *                     stage:
   *                       type: string
   *                       enum: [listing, saving]
   *                 lastResult:
   *                   type: object
   *                   description: Outcome of the tab's last background refresh, present on a tab-specific check for two minutes after it ended. Load More fetches leave none.
   *                   properties:
   *                     type:
   *                       type: string
   *                       enum: [autoRefresh, feedCheck]
   *                       description: What started the refresh, a channel page request or the scheduled feed check
   *                     newVideos:
   *                       type: integer
   *                       description: Videos the refresh added to the tab's listing
   *                     failed:
   *                       type: boolean
   *                     finishedAt:
   *                       type: string
   *                       format: date-time
   */
  router.get('/api/channels/:channelId/fetch-status', verifyToken, async (req, res) => {
    const { channelId } = req.params;
    const tabType = req.query.tabType || null;

    try {
      const status = channelModule.isFetchInProgress(channelId, tabType);
      res.status(200).json(status);
    } catch (error) {
      req.log.error({ err: error, channelId, tabType }, 'Failed to get fetch status');
      res.status(500).json({
        isFetching: false,
        error: 'Failed to get fetch status'
      });
    }
  });

  /**
   * @swagger
   * /api/channels/{channelId}/download-all/preview:
   *   get:
   *     summary: Preview a channel download-all run
   *     description: Returns how many known videos on a channel tab would be downloaded by a download-all run, plus their total content duration. Run a full fetch (fetchallchannelvideos) first for an accurate count.
   *     tags: [Channels]
   *     parameters:
   *       - in: path
   *         name: channelId
   *         required: true
   *         schema:
   *           type: string
   *         description: YouTube channel ID
   *       - in: query
   *         name: tabType
   *         schema:
   *           type: string
   *           enum: [videos, shorts, streams]
   *           default: videos
   *     responses:
   *       200:
   *         description: Preview computed
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 count:
   *                   type: integer
   *                 totalDurationSeconds:
   *                   type: integer
   *                 missingDurations:
   *                   type: integer
   *       400:
   *         description: Invalid tabType
   *       404:
   *         description: Channel not found
   *       500:
   *         description: Failed to compute preview
   */
  router.get('/api/channels/:channelId/download-all/preview', verifyToken, async (req, res) => {
    const { channelId } = req.params;
    const tabType = parseTabType(req.query.tabType);
    if (!tabType) {
      return res.status(400).json({ error: 'Invalid tabType' });
    }

    try {
      const preview = await channelDownloadAllModule.getPreview(channelId, tabType);
      res.json(preview);
    } catch (error) {
      if (error.message === 'CHANNEL_NOT_FOUND') {
        return res.status(404).json({ error: 'Channel not found' });
      }
      req.log.error({ err: error, channelId, tabType }, 'Failed to compute download-all preview');
      res.status(500).json({ error: 'Failed to compute download-all preview' });
    }
  });

  /**
   * @swagger
   * /api/channels/{channelId}/download-all:
   *   post:
   *     summary: Download all videos for a channel tab
   *     description: Queues a single download job covering every known, never-downloaded video on the channel tab (previously downloaded videos are excluded, even if since deleted). The job is exempt from the absolute runtime cap and may run for days; it can be cancelled from the Downloads page and completed videos are kept.
   *     tags: [Channels]
   *     parameters:
   *       - in: path
   *         name: channelId
   *         required: true
   *         schema:
   *           type: string
   *         description: YouTube channel ID
   *     requestBody:
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               tabType:
   *                 type: string
   *                 enum: [videos, shorts, streams]
   *                 default: videos
   *               overrideSettings:
   *                 type: object
   *                 description: Optional per-run overrides. allowRedownload is not supported here and is ignored (previously downloaded videos are always excluded).
   *                 properties:
   *                   resolution:
   *                     type: string
   *                     enum: ['360', '480', '720', '1080', '1440', '2160']
   *                   skipVideoFolder:
   *                     type: boolean
   *                   subfolder:
   *                     type: string
   *                     nullable: true
   *                   audioFormat:
   *                     type: string
   *                     nullable: true
   *                     enum: [video_mp3, mp3_only]
   *                   rating:
   *                     type: string
   *                     nullable: true
   *                   protect:
   *                     type: boolean
   *                     description: Protect the downloaded videos from automatic removal
   *     responses:
   *       202:
   *         description: Download job queued
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 status:
   *                   type: string
   *                 queued:
   *                   type: integer
   *       400:
   *         description: Invalid tabType or overrideSettings
   *       404:
   *         description: Channel not found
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
   *       500:
   *         description: Failed to start download
   */
  router.post('/api/channels/:channelId/download-all', verifyToken, async (req, res) => {
    const { channelId } = req.params;
    const tabType = parseTabType(req.body?.tabType);
    if (!tabType) {
      return res.status(400).json({ error: 'Invalid tabType' });
    }

    const overrideResult = validateOverrideSettings(req.body?.overrideSettings);
    if (!overrideResult.ok) {
      return res.status(400).json({ error: 'Invalid overrideSettings' });
    }

    try {
      const result = await channelDownloadAllModule.startDownloadAll(
        channelId,
        tabType,
        overrideResult.value || {}
      );
      res.status(202).json({ status: 'accepted', queued: result.queued });
    } catch (error) {
      if (error.message === 'CHANNEL_NOT_FOUND') {
        return res.status(404).json({ error: 'Channel not found' });
      }
      if (storageGuard.isPausedError(error)) {
        return res.status(409).json({ error: error.message });
      }
      req.log.error({ err: error, channelId, tabType }, 'Failed to start channel download-all');
      res.status(500).json({ error: 'Failed to start channel download-all' });
    }
  });

  /**
   * @swagger
   * /api/channels/{channelId}/videos/{youtubeId}/ignore:
   *   post:
   *     summary: Ignore a video
   *     description: Mark a channel video as ignored so it won't be downloaded.
   *     tags: [Channels]
   *     parameters:
   *       - in: path
   *         name: channelId
   *         required: true
   *         schema:
   *           type: string
   *       - in: path
   *         name: youtubeId
   *         required: true
   *         schema:
   *           type: string
   *     responses:
   *       200:
   *         description: Video ignored successfully
   *       404:
   *         description: Channel video not found
   *       500:
   *         description: Failed to ignore video
   */
  router.post('/api/channels/:channelId/videos/:youtubeId/ignore', verifyToken, async (req, res) => {
    const { channelId, youtubeId } = req.params;
    req.log.info({ channelId, youtubeId }, 'Ignoring channel video');

    try {
      const channelVideo = await ChannelVideo.findOne({
        where: { channel_id: channelId, youtube_id: youtubeId }
      });

      if (!channelVideo) {
        return res.status(404).json({
          success: false,
          error: 'Channel video not found'
        });
      }

      await channelVideo.update({
        ignored: true,
        ignored_at: new Date()
      });

      await archiveModule.addVideoToArchive(youtubeId);

      req.log.info({ channelId, youtubeId }, 'Successfully ignored channel video');
      res.json({
        success: true,
        message: 'Video marked as ignored'
      });
    } catch (error) {
      req.log.error({ err: error, channelId, youtubeId }, 'Failed to ignore channel video');
      res.status(500).json({
        success: false,
        error: 'Failed to ignore video',
        message: error.message
      });
    }
  });

  /**
   * @swagger
   * /api/channels/{channelId}/videos/{youtubeId}/unignore:
   *   post:
   *     summary: Unignore a video
   *     description: Remove the ignored status from a channel video so it can be downloaded.
   *     tags: [Channels]
   *     parameters:
   *       - in: path
   *         name: channelId
   *         required: true
   *         schema:
   *           type: string
   *       - in: path
   *         name: youtubeId
   *         required: true
   *         schema:
   *           type: string
   *     responses:
   *       200:
   *         description: Video unignored successfully
   *       404:
   *         description: Channel video not found
   *       500:
   *         description: Failed to unignore video
   */
  router.post('/api/channels/:channelId/videos/:youtubeId/unignore', verifyToken, async (req, res) => {
    const { channelId, youtubeId } = req.params;
    req.log.info({ channelId, youtubeId }, 'Unignoring channel video');

    try {
      const channelVideo = await ChannelVideo.findOne({
        where: { channel_id: channelId, youtube_id: youtubeId }
      });

      if (!channelVideo) {
        return res.status(404).json({
          success: false,
          error: 'Channel video not found'
        });
      }

      await channelVideo.update({
        ignored: false,
        ignored_at: null
      });

      await archiveModule.removeVideoFromArchive(youtubeId);

      req.log.info({ channelId, youtubeId }, 'Successfully unignored channel video');
      res.json({
        success: true,
        message: 'Video unmarked as ignored'
      });
    } catch (error) {
      req.log.error({ err: error, channelId, youtubeId }, 'Failed to unignore channel video');
      res.status(500).json({
        success: false,
        error: 'Failed to unignore video',
        message: error.message
      });
    }
  });

  /**
   * @swagger
   * /api/channels/{channelId}/videos/bulk-ignore:
   *   post:
   *     summary: Bulk ignore videos
   *     description: Mark multiple channel videos as ignored.
   *     tags: [Channels]
   *     parameters:
   *       - in: path
   *         name: channelId
   *         required: true
   *         schema:
   *           type: string
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - youtubeIds
   *             properties:
   *               youtubeIds:
   *                 type: array
   *                 items:
   *                   type: string
   *     responses:
   *       200:
   *         description: Videos ignored successfully
   *       400:
   *         description: Invalid request
   *       500:
   *         description: Failed to bulk ignore videos
   */
  router.post('/api/channels/:channelId/videos/bulk-ignore', verifyToken, async (req, res) => {
    const { channelId } = req.params;
    const { youtubeIds } = req.body;

    if (!Array.isArray(youtubeIds) || youtubeIds.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'youtubeIds must be a non-empty array'
      });
    }

    req.log.info({ channelId, count: youtubeIds.length }, 'Bulk ignoring channel videos');

    try {
      const results = await Promise.all(
        youtubeIds.map(async (youtubeId) => {
          const channelVideo = await ChannelVideo.findOne({
            where: { channel_id: channelId, youtube_id: youtubeId }
          });

          if (channelVideo) {
            await channelVideo.update({
              ignored: true,
              ignored_at: new Date()
            });
            await archiveModule.addVideoToArchive(youtubeId);
            return { youtubeId, success: true };
          }
          return { youtubeId, success: false, reason: 'not found' };
        })
      );

      const successCount = results.filter(r => r.success).length;
      req.log.info({ channelId, successCount, total: youtubeIds.length }, 'Bulk ignore completed');

      res.json({
        success: true,
        message: `Successfully ignored ${successCount} of ${youtubeIds.length} videos`,
        results
      });
    } catch (error) {
      req.log.error({ err: error, channelId }, 'Failed to bulk ignore channel videos');
      res.status(500).json({
        success: false,
        error: 'Failed to bulk ignore videos',
        message: error.message
      });
    }
  });

  return router;
};

