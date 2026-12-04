const express = require('express');
const logger = require('../logger');

const MAX_FOLDER_NAME_LENGTH = 100;
// Statuses a refusal from channelLayout or channelSettingsModule carries.
const REFUSAL_STATUSES = new Set([400, 409]);

/**
 * TV show routes: a channel's TV state and switching it between Videos and TV.
 * @param {Object} deps
 * @param {Function} deps.verifyToken
 * @param {Object} deps.channelLayout - tvShows/channelLayout
 * @param {Object} deps.channelSettingsModule
 * @param {Object} deps.jobModule - Its running job blocks layout switches
 * @param {Object} deps.models
 * @returns {express.Router}
 */
function createTvShowRoutes({ verifyToken, channelLayout, channelSettingsModule, jobModule, models }) {
  const router = express.Router();
  const isDownloadRunning = () => Boolean(jobModule.getInProgressJobId());

  const sendError = (res, error, failure, context) => {
    if (REFUSAL_STATUSES.has(error.status)) {
      return res.status(error.status).json({ error: error.message });
    }
    logger.error({ err: error, ...context }, failure);
    return res.status(500).json({ error: failure });
  };

  const findChannel = (channelId) => models.Channel.findOne({ where: { channel_id: channelId } });

  /**
   * @swagger
   * /api/channels/{channelId}/tv:
   *   get:
   *     summary: Get a channel's TV show state
   *     description: Whether the channel's own folder is a TV shows folder, that folder's path, the channel's show (name and folder) when it is saved as a TV show, the TV shows folders it can use, the default folder, and whether it can switch between Videos and TV show (only while it has no downloaded videos).
   *     tags: [TV Shows]
   *     parameters:
   *       - in: path
   *         name: channelId
   *         required: true
   *         schema: { type: string }
   *     responses:
   *       200:
   *         description: The channel's TV show state
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 layout: { type: string, enum: [videos, tv] }
   *                 libraryFolder: { type: string, description: 'The TV shows folder for a TV channel, else the Videos folder it saves to ("" for the main folder)' }
   *                 folderPath: { type: string, nullable: true, description: The TV shows folder's directory; null for a Videos channel }
   *                 show:
   *                   type: object
   *                   nullable: true
   *                   properties:
   *                     name: { type: string }
   *                     folderName: { type: string }
   *                     libraryFolder: { type: string }
   *                     path: { type: string }
   *                 tvFolders: { type: array, items: { type: string } }
   *                 defaultFolder: { type: string }
   *                 hasDownloads: { type: boolean }
   *                 canSwitch: { type: boolean }
   *       404: { description: Channel not found }
   *       500: { description: Failed to load the channel's TV state }
   */
  router.get('/api/channels/:channelId/tv', verifyToken, async (req, res) => {
    try {
      const channel = await findChannel(req.params.channelId);
      if (!channel) return res.status(404).json({ error: 'Channel not found' });
      return res.json(await channelLayout.getChannelTvState(channel));
    } catch (error) {
      return sendError(res, error, 'Failed to load the channel\'s TV state', { channelId: req.params.channelId });
    }
  });

  /**
   * @swagger
   * /api/channels/{channelId}/tv/layout:
   *   put:
   *     summary: Switch a channel between Videos and TV show
   *     description: Saves the channel to a folder with the requested layout. With no folder given, a channel that already has the layout keeps its folder and nothing is saved. TV uses the given TV shows folder, else the only one. Videos uses the given folder, else the Videos folder the channel left for TV, else the default folder; the main folder is refused while TV shows folders exist. Refused while the channel has downloaded videos or a download runs, and for TV while the channel downloads MP3.
   *     tags: [TV Shows]
   *     parameters:
   *       - in: path
   *         name: channelId
   *         required: true
   *         schema: { type: string }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [layout]
   *             properties:
   *               layout: { type: string, enum: [videos, tv] }
   *               folder: { type: string, maxLength: 100, description: 'Library folder to use, without the __ prefix ("" for the main folder)' }
   *     responses:
   *       200: { description: 'The saved channel settings (settings) and the channel''s TV show state (tv)' }
   *       400: { description: 'Invalid layout or folder, an MP3 download type for TV, no TV shows folder, or a folder must be chosen' }
   *       404: { description: Channel not found }
   *       409: { description: The channel has downloaded videos or a download is running }
   *       500: { description: Failed to switch the channel's layout }
   */
  router.put('/api/channels/:channelId/tv/layout', verifyToken, async (req, res) => {
    const { channelId } = req.params;
    const { layout, folder } = req.body || {};
    if (typeof layout !== 'string') {
      return res.status(400).json({ error: 'layout must be "videos" or "tv"' });
    }
    if (folder !== undefined && folder !== null && (typeof folder !== 'string' || folder.length > MAX_FOLDER_NAME_LENGTH)) {
      return res.status(400).json({ error: 'folder must be a folder name ("" for the main folder)' });
    }
    try {
      const channel = await findChannel(channelId);
      if (!channel) return res.status(404).json({ error: 'Channel not found' });
      const subFolder = await channelLayout.resolveLayoutTarget({ channel, layout, folder });
      if (subFolder === channel.sub_folder) {
        return res.json({
          settings: await channelSettingsModule.getChannelSettings(channelId),
          tv: await channelLayout.getChannelTvState(channel),
        });
      }
      const result = await channelSettingsModule.updateChannelSettings(
        channelId, { sub_folder: subFolder }, { isDownloadRunning }
      );
      const updated = await findChannel(channelId);
      return res.json({ settings: result.settings, tv: await channelLayout.getChannelTvState(updated) });
    } catch (error) {
      return sendError(res, error, 'Failed to switch the channel\'s layout', { channelId, layout });
    }
  });

  return router;
}

module.exports = createTvShowRoutes;
