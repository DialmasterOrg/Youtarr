const express = require('express');
const logger = require('../logger');

const MAX_FOLDER_KEY_LENGTH = 100;
const MAX_SCAN_FOLDERS = 100;
const MAX_SCAN_LIBRARY_IDS = 20;
const LIBRARY_ID_PATTERN = /^\d+$/;
const SCAN_SERVER_TYPES = new Set(['plex', 'jellyfin', 'emby']);
const INCLUDE_OPTIONS = new Set(['usage', 'files']);

/**
 * Library folder routes: the folder listing, one folder in detail, the
 * media server library check, its Plex mapping suggestion, and the scan
 * request the client sends once a check finds a library edit done.
 * @param {Object} deps
 * @param {Function} deps.verifyToken
 * @param {Object} deps.libraryFolders - tvShows/libraryFolders
 * @param {Object} deps.folderDetail - tvShows/folderDetail
 * @param {Object} deps.libraryCheck - mediaServers/libraryCheck
 * @param {Object} deps.libraryScanRequest - mediaServers/libraryScanRequest
 * @returns {express.Router}
 */
function createLibraryFolderRoutes({ verifyToken, libraryFolders, folderDetail, libraryCheck, libraryScanRequest }) {
  const router = express.Router();

  // Refusals carry .status; anything else is unexpected.
  const sendError = (res, error, failure, context) => {
    if (error.status) return res.status(error.status).json({ error: error.message });
    logger.error({ err: error, ...context }, failure);
    return res.status(500).json({ error: failure });
  };

  /**
   * @swagger
   * /api/library-folders:
   *   get:
   *     summary: List library folders
   *     description: The main downloads folder (name "") and every subfolder, each with its type (videos or tv), whether it is the default folder, whether it holds downloaded files, and how many subscribed channels save to it.
   *     tags: [Library folders]
   *     parameters:
   *       - in: query
   *         name: include
   *         required: false
   *         schema: { type: string, example: 'usage,files' }
   *         description: "usage adds what uses each folder and what blocks deleting it; files adds fileCount (one scan of the videos table)"
   *     responses:
   *       200:
   *         description: Library folders
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 folders:
   *                   type: array
   *                   items:
   *                     type: object
   *                     properties:
   *                       name: { type: string, description: '"" for the main folder, else the subfolder name without __' }
   *                       layout: { type: string, enum: [videos, tv] }
   *                       isDefault: { type: boolean }
   *                       hasFiles: { type: boolean }
   *                       channels: { type: integer }
   *                       inUse: { type: boolean, description: 'On the main folder only; whether anything uses it: channels or playlists that save to it (subscribed or not), the default folder, or downloaded files; a TV shows folder cannot be added while true' }
   *                       channelsChosen: { type: integer, description: 'usage: subscribed channels whose own setting names this folder' }
   *                       channelsFollowing: { type: integer, description: 'usage: subscribed channels following the default folder (default folder only)' }
   *                       playlists: { type: integer, description: 'usage: followed playlists downloading here by default' }
   *                       plexMapping:
   *                         type: object
   *                         properties:
   *                           choice: { type: string, enum: [library, default, none] }
   *                           libraryId: { type: string, nullable: true }
   *                       deleteBlockers:
   *                         type: array
   *                         items:
   *                           type: object
   *                           properties:
   *                             code: { type: string, enum: [channels, playlists, default, newChannels, files, main] }
   *                             count: { type: integer }
   *                       deletable: { type: boolean }
   *                       fileCount: { type: integer, description: 'files: downloaded videos whose file sits in this folder' }
   *       400: { description: Unknown include value }
   *       500: { description: Failed to list library folders }
   */
  router.get('/api/library-folders', verifyToken, async (req, res) => {
    const include = [].concat(req.query.include ?? [])
      .flatMap((value) => String(value).split(','))
      .map((value) => value.trim())
      .filter(Boolean);
    if (include.some((value) => !INCLUDE_OPTIONS.has(value))) {
      return res.status(400).json({ error: 'include must be usage and/or files' });
    }
    try {
      const folders = include.length
        ? await libraryFolders.listLibraryFolders({ include })
        : await libraryFolders.listLibraryFolders();
      return res.json({ folders });
    } catch (error) {
      return sendError(res, error, 'Failed to list library folders');
    }
  });

  /**
   * @swagger
   * /api/library-folders/check:
   *   get:
   *     summary: Check the media server libraries that hold each library folder
   *     description: For each library folder and each configured media server (Plex, Jellyfin, Emby), the libraries that hold the folder and what works against Youtarr's files there - no library of the right kind, a library of the wrong type, the Plex Series agent or a legacy Plex agent, a Jellyfin/Emby library that saves NFO files or looks items up online, another library showing the same files again, or a Jellyfin/Emby library left out of Youtarr's Video Library IDs for that server. Server paths differ from Youtarr's, so a folder is found by its __name and by matching a few files from each library to Youtarr's downloads. A TV shows subfolder held by exactly one Plex TV library also reports its Plex refresh mapping. A server that cannot be read is reported as unreachable; the others are still checked. Reads the media servers only; changes nothing.
   *     tags: [Library folders]
   *     parameters:
   *       - in: query
   *         name: folder
   *         required: false
   *         schema:
   *           type: array
   *           items: { type: string }
   *         description: Only report these folders ("" for the main folder); repeat for more than one
   *     responses:
   *       200:
   *         description: Per-server reachability and a report per folder
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 servers:
   *                   type: array
   *                   items:
   *                     type: object
   *                     properties:
   *                       serverType: { type: string, enum: [plex, jellyfin, emby] }
   *                       name: { type: string }
   *                       reachable: { type: boolean }
   *                       error: { type: string, nullable: true }
   *                       downloadsPath: { type: string, nullable: true, description: "Where the server sees the downloads folder, in its own path spelling; null unless exactly one place is known" }
   *                 folders:
   *                   type: array
   *                   items:
   *                     type: object
   *                     properties:
   *                       name: { type: string }
   *                       layout: { type: string, enum: [videos, tv] }
   *                       hasFiles: { type: boolean }
   *                       channels: { type: integer }
   *                       servers:
   *                         type: array
   *                         items:
   *                           type: object
   *                           properties:
   *                             serverType: { type: string }
   *                             status: { type: string, enum: [ok, warning, missing, unreachable] }
   *                             libraries:
   *                               type: array
   *                               items:
   *                                 type: object
   *                                 properties:
   *                                   id: { type: string }
   *                                   name: { type: string }
   *                                   type: { type: string, enum: [videos, tv, mixed, music, other] }
   *                                   location: { type: string }
   *                                   relation: { type: string, enum: [exact, covers, inside] }
   *                             issues:
   *                               type: array
   *                               items:
   *                                 type: object
   *                                 properties:
   *                                   code: { type: string }
   *                                   message: { type: string }
   *                                   libraryId: { type: string }
   *                             plexMapping:
   *                               type: object
   *                               description: Plex only, TV shows subfolders only
   *                               properties:
   *                                 mappedLibraryId: { type: string, nullable: true }
   *                                 suggestedLibraryId: { type: string, nullable: true }
   *                                 choice: { type: string, enum: [library, default, none] }
   *       400: { description: Invalid folder parameter }
   *       500: { description: Failed to check the media server libraries }
   */
  router.get('/api/library-folders/check', verifyToken, async (req, res) => {
    const raw = req.query.folder;
    const folders = raw === undefined ? null : [].concat(raw);
    if (folders && folders.some((name) => typeof name !== 'string' || name.length > MAX_FOLDER_KEY_LENGTH)) {
      return res.status(400).json({ error: 'folder must be a folder name ("" for the main folder)' });
    }
    try {
      return res.json(await libraryCheck.check(folders ? { folders } : {}));
    } catch (error) {
      return sendError(res, error, 'Failed to check the media server libraries');
    }
  });

  /**
   * @swagger
   * /api/library-folders/plex-mapping:
   *   put:
   *     summary: Add the Plex library a TV shows folder refreshes
   *     description: Adds the mapping a TV shows subfolder's library check suggests (the one Plex TV Shows library holding it) to plexSubfolderLibraryMappings, so new episodes there refresh that library. Never replaces an existing entry, including an explicit choice of the default library. Answers with the saved mappings.
   *     tags: [Library folders]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [folder, libraryId]
   *             properties:
   *               folder: { type: string, description: Subfolder name without __ }
   *               libraryId: { type: string, description: The Plex library id (digits) }
   *     responses:
   *       200: { description: "{ mappedLibraryId, choice (library|default|none), plexSubfolderLibraryMappings }" }
   *       400: { description: "Invalid folder or library id, or not a TV shows subfolder" }
   *       409: { description: "Plex isn't configured or can't be reached, the folder already has a setting, or that library isn't the suggested one" }
   *       500: { description: Failed to save the mapping }
   */
  router.put('/api/library-folders/plex-mapping', verifyToken, async (req, res) => {
    const { folder, libraryId } = req.body || {};
    if (typeof folder !== 'string' || !folder.trim() || folder.length > MAX_FOLDER_KEY_LENGTH) {
      return res.status(400).json({ error: 'folder must be a subfolder name' });
    }
    if (typeof libraryId !== 'string' || !/^\d+$/.test(libraryId)) {
      return res.status(400).json({ error: 'libraryId must be a Plex library id' });
    }
    try {
      return res.json(await libraryCheck.applyPlexMapping(folder.trim(), libraryId));
    } catch (error) {
      return sendError(res, error, 'Failed to save the Plex library mapping', { folder, libraryId });
    }
  });

  /**
   * @swagger
   * /api/library-folders/scan:
   *   post:
   *     summary: Ask one media server to scan
   *     description: Sent by the client when a library check started from one of the user's library steps finds the folders now held by that server. Plex refreshes the libraries named in libraryIds, else those mapped to the folders; Jellyfin and Emby scan every library and ignore libraryIds. When every library in libraryIds answers 404 (a library deleted and made again has a new id), Plex refreshes instead the libraries a fresh library check finds holding the folders. Answers whether the request went through, like one entry of a move's detail.scans. The library check itself stays read-only.
   *     tags: [Library folders]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [serverType, folders]
   *             properties:
   *               serverType: { type: string, enum: [plex, jellyfin, emby] }
   *               folders:
   *                 type: array
   *                 minItems: 1
   *                 maxItems: 100
   *                 items: { type: string, maxLength: 100 }
   *                 description: Folder names without __ ("" for the main folder)
   *               libraryIds:
   *                 type: array
   *                 minItems: 1
   *                 maxItems: 20
   *                 items: { type: string, pattern: '^\d+$' }
   *                 description: Plex only, optional. The libraries the check found holding the folders, refreshed instead of the folders' mapped libraries (a new TV shows folder is mapped only after that check)
   *     responses:
   *       200:
   *         description: Whether the scan request went through
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 serverType: { type: string, enum: [plex, jellyfin, emby] }
   *                 ok: { type: boolean }
   *                 error: { type: string, nullable: true, description: 'Why the request did not go through, in plain words (not reachable, timed out, request failed, HTTP <status>, or why Plex skipped the refresh)' }
   *       400: { description: Invalid server type, folders or library ids }
   *       409: { description: That media server is not connected to Youtarr }
   *       500: { description: Failed to ask the media server to scan }
   */
  router.post('/api/library-folders/scan', verifyToken, async (req, res) => {
    const { serverType, folders, libraryIds } = req.body || {};
    if (typeof serverType !== 'string' || !SCAN_SERVER_TYPES.has(serverType)) {
      return res.status(400).json({ error: 'serverType must be plex, jellyfin or emby' });
    }
    const validFolders = Array.isArray(folders)
      && folders.length > 0
      && folders.length <= MAX_SCAN_FOLDERS
      && folders.every((name) => typeof name === 'string' && name.length <= MAX_FOLDER_KEY_LENGTH);
    if (!validFolders) {
      return res.status(400).json({ error: 'folders must be 1 to 100 folder names ("" for the main folder)' });
    }
    const validLibraryIds = libraryIds === undefined || (Array.isArray(libraryIds)
      && libraryIds.length > 0
      && libraryIds.length <= MAX_SCAN_LIBRARY_IDS
      && libraryIds.every((id) => typeof id === 'string' && LIBRARY_ID_PATTERN.test(id)));
    if (!validLibraryIds) {
      return res.status(400).json({ error: 'libraryIds must be 1 to 20 library ids (digits)' });
    }
    try {
      const scan = await libraryScanRequest.requestServerScan(serverType, folders, { libraryIds });
      if (!scan) return res.status(409).json({ error: 'That media server is not connected to Youtarr' });
      return res.json(scan);
    } catch (error) {
      return sendError(res, error, 'Failed to ask the media server to scan', { serverType });
    }
  });

  /**
   * @swagger
   * /api/library-folders/folder/{key}:
   *   get:
   *     summary: Get one library folder in detail
   *     description: The subscribed channels that chose the folder, the channels following the default folder into it (default folder only), the playlists that use it, each with its downloaded videos in this folder, the most recently downloaded video as an example (with its episode when it is one), and what a delete would refuse or change (null for the main folder).
   *     tags: [Library folders]
   *     parameters:
   *       - in: path
   *         name: key
   *         required: true
   *         schema: { type: string }
   *         description: The subfolder name without __, or ~main for the main folder
   *     responses:
   *       200: { description: "{ name, layout, channels, followers: { count, sample }, playlists, example, deletion }. In a TV shows folder each channel entry also has titleShows, its number of active shows (title shows), unless counting them failed." }
   *       400: { description: The key is longer than 100 characters }
   *       404: { description: Library folder not found }
   *       500: { description: Failed to load the library folder }
   */
  router.get('/api/library-folders/folder/:key', verifyToken, async (req, res) => {
    const { key } = req.params;
    if (key.length > MAX_FOLDER_KEY_LENGTH) return res.status(400).json({ error: 'key must be a folder name or ~main' });
    try {
      return res.json(await folderDetail.getFolderDetail(key));
    } catch (error) {
      return sendError(res, error, 'Failed to load the library folder', { key });
    }
  });

  return router;
}

module.exports = createLibraryFolderRoutes;
