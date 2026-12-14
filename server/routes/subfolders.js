const express = require('express');
const logger = require('../logger');
const { validateSubFolderName } = require('../modules/filesystem/subfolderValidation');
const { LAYOUT_VIDEOS } = require('../modules/tvShows/constants');
const { buildSubfolderSegment } = require('../modules/filesystem/pathBuilder');
const { GLOBAL_DEFAULT_SENTINEL, ROOT_SENTINEL } = require('../modules/filesystem/constants');

/**
 * Subfolder registry routes (session-auth only).
 * @param {Object} deps
 * @param {Function} deps.verifyToken
 * @param {Object} deps.subfolderModule
 * @returns {express.Router}
 */
function createSubfolderRoutes({ verifyToken, subfolderModule, libraryLayouts }) {
  const router = express.Router();

  /**
   * @swagger
   * /api/subfolders:
   *   get:
   *     summary: List subfolders with usage
   *     description: Returns every known subfolder with where it is used (subscribed channels, followed playlists, global default, the TV shows folder new channels start in, Plex mapping, files on disk) and whether it can be deleted.
   *     tags: [Subfolders]
   *     responses:
   *       200: { description: List of subfolders with usage metadata and layout (videos or tv) }
   */
  router.get('/api/subfolders', verifyToken, async (req, res) => {
    try {
      const items = await subfolderModule.getUsage();
      return res.json(items);
    } catch (error) {
      logger.error({ err: error }, 'Failed to list subfolders');
      return res.status(500).json({ error: 'Failed to list subfolders' });
    }
  });

  /**
   * @swagger
   * /api/subfolders/layouts:
   *   get:
   *     summary: List TV shows subfolders
   *     description: Returns the __-prefixed names of the subfolders created as TV shows folders.
   *     tags: [Subfolders]
   *     responses:
   *       200: { description: "Object with a tv array of folder names" }
   */
  router.get('/api/subfolders/layouts', verifyToken, (req, res) => {
    const tv = libraryLayouts.tvFolderNames().map((name) => buildSubfolderSegment(name));
    return res.json({ tv });
  });

  /**
   * @swagger
   * /api/subfolders:
   *   post:
   *     summary: Create a subfolder
   *     description: Persists a subfolder name with a layout (videos or tv) that cannot be changed later. A TV shows folder needs an empty directory, a downloads folder that looks available, and a main folder that no longer holds videos.
   *     tags: [Subfolders]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               name: { type: string }
   *               layout: { type: string, enum: [videos, tv], default: videos }
   *     responses:
   *       200: { description: Already existed with that layout }
   *       201: { description: Created }
   *       400: { description: Invalid name or layout }
   *       409: { description: "Layout fixed, folder not empty, downloads folder unavailable, or main folder in use, or a TV shows folder while a move of downloaded files runs (code REORGANIZE_RUNNING; error code in the code field)" }
   */
  router.post('/api/subfolders', verifyToken, async (req, res) => {
    try {
      const { name, layout = LAYOUT_VIDEOS } = req.body || {};
      if (typeof name !== 'string' || name.trim() === '') {
        return res.status(400).json({ error: 'Subfolder name is required' });
      }
      if (name === GLOBAL_DEFAULT_SENTINEL || name === ROOT_SENTINEL) {
        return res.status(400).json({ error: 'Invalid subfolder name' });
      }
      const validation = validateSubFolderName(name);
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error });
      }
      const result = await subfolderModule.create(name.trim(), { layout });
      return res.status(result.created ? 201 : 200).json(result);
    } catch (error) {
      if (error.status && error.code) {
        const body = { error: error.message, code: error.code };
        if (error.mainFolder) body.mainFolder = error.mainFolder;
        return res.status(error.status).json(body);
      }
      logger.error({ err: error }, 'Failed to create subfolder');
      return res.status(500).json({ error: 'Failed to create subfolder' });
    }
  });

  /**
   * @swagger
   * /api/subfolders/{name}:
   *   delete:
   *     summary: Delete a subfolder
   *     description: >
   *       Deletes a subfolder only when no subscribed channel or followed playlist uses it, it is not the
   *       global default nor the TV shows folder new channels start in (newChannelTvFolder), and it holds
   *       no files on disk and no videos on record. Unsubscribed channels and
   *       unfollowed playlists that use it are set back to the default folder (their active TV shows in it
   *       are retired) in the same transaction as the removal, and its Plex library mapping is removed.
   *       A folder known only from a Plex mapping is deleted the same way (there is no registry row to remove).
   *     tags: [Subfolders]
   *     parameters:
   *       - in: path
   *         name: name
   *         required: true
   *         schema: { type: string }
   *     responses:
   *       200:
   *         description: Deleted
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 deleted: { type: boolean }
   *                 resets:
   *                   type: object
   *                   description: The channels and playlists set back to the default folder
   *                   properties:
   *                     channels:
   *                       type: array
   *                       items:
   *                         type: object
   *                         properties:
   *                           channelId: { type: string }
   *                           name: { type: string }
   *                           retiresShow: { type: boolean }
   *                     playlists:
   *                       type: array
   *                       items:
   *                         type: object
   *                         properties:
   *                           playlistId: { type: string }
   *                           name: { type: string }
   *                 removedPlexMapping: { type: boolean }
   *                 plexSubfolderLibraryMappings:
   *                   type: array
   *                   description: The Plex mapping list as saved; present only when an entry was removed
   *                   items:
   *                     type: object
   *                     properties:
   *                       subfolder: { type: string, nullable: true }
   *                       libraryId: { type: string, nullable: true }
   *       400: { description: Invalid name }
   *       404: { description: "Not found: not registered, not in a Plex mapping, and not the default folder" }
   *       409:
   *         description: "Blocked, also when a channel or playlist started using the folder during the delete (nothing is changed), and always while a move of downloaded files runs (then the body is error and code REORGANIZE_RUNNING, with no blockers). error is the first reason; blockers names every one (code channels, playlists, default, newChannels or files; channels and playlists list at most 20 items, files lists the first-level folders of the videos on record and the untracked entries on disk)"
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error: { type: string }
   *                 blockers:
   *                   type: array
   *                   items:
   *                     type: object
   *                     properties:
   *                       code: { type: string, enum: [channels, playlists, default, newChannels, files] }
   *                       count: { type: integer }
   *                       items: { type: array, items: { type: object } }
   *                       untracked: { type: array, items: { type: string } }
   *                       more: { type: integer }
   */
  router.delete('/api/subfolders/:name', verifyToken, async (req, res) => {
    const name = req.params.name; // Express has already URL-decoded this
    const validation = validateSubFolderName(name);
    if (!name || name === GLOBAL_DEFAULT_SENTINEL || name === ROOT_SENTINEL || !validation.valid) {
      return res.status(400).json({ error: validation.error || 'Invalid subfolder name' });
    }
    try {
      const result = await subfolderModule.delete(name);
      const body = { deleted: true, resets: result.resets, removedPlexMapping: result.removedPlexMapping };
      if (result.plexSubfolderLibraryMappings) body.plexSubfolderLibraryMappings = result.plexSubfolderLibraryMappings;
      return res.json(body);
    } catch (error) {
      if (error.status) {
        const body = { error: error.message };
        if (error.blockers) body.blockers = error.blockers;
        return res.status(error.status).json(body);
      }
      logger.error({ err: error, name }, 'Failed to delete subfolder');
      return res.status(500).json({ error: 'Failed to delete subfolder' });
    }
  });

  return router;
}

module.exports = createSubfolderRoutes;
