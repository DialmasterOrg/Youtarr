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
   *     description: Returns every known subfolder with where it is used (channels, playlists, global default, Plex mapping, downloaded files) and whether it can be deleted.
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
   *       409: { description: "Layout fixed, folder not empty, downloads folder unavailable, or main folder in use (error code in the code field)" }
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
   *     description: Deletes a subfolder only when it is empty on disk and unused by any channel, playlist, the global default, or a Plex mapping.
   *     tags: [Subfolders]
   *     parameters:
   *       - in: path
   *         name: name
   *         required: true
   *         schema: { type: string }
   *     responses:
   *       200: { description: Deleted }
   *       400: { description: Invalid name }
   *       404: { description: Not found }
   *       409: { description: In use or not empty }
   */
  router.delete('/api/subfolders/:name', verifyToken, async (req, res) => {
    const name = req.params.name; // Express has already URL-decoded this
    const validation = validateSubFolderName(name);
    if (!name || name === GLOBAL_DEFAULT_SENTINEL || name === ROOT_SENTINEL || !validation.valid) {
      return res.status(400).json({ error: validation.error || 'Invalid subfolder name' });
    }
    try {
      await subfolderModule.delete(name);
      return res.json({ deleted: true });
    } catch (error) {
      if (error.status) {
        return res.status(error.status).json({ error: error.message });
      }
      logger.error({ err: error, name }, 'Failed to delete subfolder');
      return res.status(500).json({ error: 'Failed to delete subfolder' });
    }
  });

  return router;
}

module.exports = createSubfolderRoutes;
