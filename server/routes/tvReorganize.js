const express = require('express');
const logger = require('../logger');
const { createClassificationLimiter } = require('../middleware/rateLimiter');

const MAX_CHANNEL_ID_LENGTH = 64;
const MAX_FOLDER_NAME_LENGTH = 100;
const MAX_TITLE_SHOWS = 50;
const MAX_TITLE_OVERRIDES = 100;
const CHANGE_KINDS = ['channel', 'mainFolder', 'titleShows'];
const LAYOUTS = ['videos', 'tv'];
const KIND_MAIN_FOLDER = 'mainFolder';
const RUN_STATUS_RUNNING = 'running';

const isFolderName = (value) => typeof value === 'string' && value.length <= MAX_FOLDER_NAME_LENGTH;
const isListOfAtMost = (max) => (value) => Array.isArray(value) && value.length <= max;

// The fields a change may carry, each with its check; subFolder and tvFolder
// (a main folder move without a TV shows folder) alone may be null. A title
// show change's shows and overrides are checked in full by the runner (the
// same rules as a direct save).
const CHANGE_FIELDS = {
  channelId: (value) => typeof value === 'string' && value.length <= MAX_CHANNEL_ID_LENGTH,
  layout: (value) => LAYOUTS.includes(value),
  folder: isFolderName,
  tvFolder: (value) => value === null || isFolderName(value),
  target: isFolderName,
  subFolder: (value) => value === null || isFolderName(value),
  shows: isListOfAtMost(MAX_TITLE_SHOWS),
  overrides: isListOfAtMost(MAX_TITLE_OVERRIDES),
};

/**
 * Check a request's change and keep only the keys the runner knows.
 * @returns {{change: Object}|{error: string}}
 */
function cleanChange(change) {
  if (!change || typeof change !== 'object' || Array.isArray(change)) {
    return { error: 'change must be an object' };
  }
  if (!CHANGE_KINDS.includes(change.kind)) {
    return { error: 'change.kind must be "channel", "mainFolder" or "titleShows"' };
  }
  const clean = { kind: change.kind };
  for (const [key, isValid] of Object.entries(CHANGE_FIELDS)) {
    if (change[key] === undefined) continue;
    if (!isValid(change[key])) return { error: `change.${key} is not valid` };
    clean[key] = change[key];
  }
  return { change: clean };
}

function parseRunId(value) {
  return /^\d{1,15}$/.test(value) ? Number(value) : null;
}

/**
 * Routes for moving downloaded files between Videos and TV show folders.
 * @param {Object} deps
 * @param {Function} deps.verifyToken
 * @param {Object} deps.reorganizeRunner - reorganize/runner
 * @param {Object} deps.watchStatusHolds - A run's watch state restore progress
 * @returns {express.Router}
 */
function createTvReorganizeRoutes({ verifyToken, reorganizeRunner, watchStatusHolds }) {
  const router = express.Router();
  // A preview of a title show change, or of a channel going into a TV shows
  // folder, starts a Python classification like the show preview.
  const previewLimiter = createClassificationLimiter();

  // A refusal (status below 500) is written for the user; anything else is
  // logged and answered plainly.
  const sendError = (res, error, failure, context) => {
    if (error.status && error.status < 500) {
      return res.status(error.status).json({
        error: error.message,
        ...(error.code ? { code: error.code } : {}),
      });
    }
    logger.error({ err: error, ...context }, failure);
    return res.status(500).json({ error: failure });
  };

  const readChange = (req, res) => {
    const result = cleanChange((req.body || {}).change);
    if (result.error) {
      res.status(400).json({ error: result.error });
      return null;
    }
    return result.change;
  };

  const readRunId = (req, res) => {
    const runId = parseRunId(req.params.runId);
    if (runId === null) res.status(400).json({ error: 'runId must be a number' });
    return runId;
  };

  /**
   * @swagger
   * /api/tv/reorganize/preview:
   *   post:
   *     summary: Preview a move of downloaded files
   *     description: What a change would move, without moving anything. The change is a channel switching between Videos and TV show (channelId with layout and optional folder, or with subFolder), a change to a TV channel's title shows (channelId with shows, the channel's whole list of shows after the change, and optional overrides, its episode assignments) or the main folder move (optional tvFolder, the TV shows folder created once the main folder is empty, none when absent, null or empty; optional target, the Videos folder the videos move into, chosen by Youtarr when absent). The answer's change is the resolved change to send when starting the move. Limited to 60 requests a minute.
   *     tags: [TV Shows]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [change]
   *             properties:
   *               change:
   *                 type: object
   *                 required: [kind]
   *                 properties:
   *                   kind: { type: string, enum: [channel, mainFolder, titleShows] }
   *                   channelId: { type: string, maxLength: 64 }
   *                   layout: { type: string, enum: [videos, tv] }
   *                   folder: { type: string, maxLength: 100 }
   *                   tvFolder: { type: string, nullable: true, maxLength: 100, description: 'mainFolder only: the TV shows folder to create; absent, null or empty for none' }
   *                   target: { type: string, maxLength: 100, description: 'mainFolder only: the Videos folder the videos move into; absent for Youtarr''s choice (Videos)' }
   *                   subFolder: { type: string, nullable: true, maxLength: 100 }
   *                   shows: { type: array, maxItems: 50, items: { type: object } }
   *                   overrides: { type: array, maxItems: 100, items: { type: object } }
   *     responses:
   *       200: { description: 'The preview: what moves, what cannot, and blocked (why a move cannot start now, or null); a title show change also lists what happens to each show' }
   *       400: { description: Invalid change }
   *       404: { description: Channel not found }
   *       409: { description: 'A title show change for a channel that is not a TV show (code NOT_A_TV_CHANNEL), or a folder name another show uses' }
   *       429: { description: Too many requests }
   *       500: { description: Failed to preview the move }
   */
  router.post('/api/tv/reorganize/preview', verifyToken, previewLimiter, async (req, res) => {
    const change = readChange(req, res);
    if (!change) return undefined;
    try {
      return res.json(await reorganizeRunner.preview(change));
    } catch (error) {
      return sendError(res, error, 'Failed to preview the move', { kind: change.kind });
    }
  });

  /**
   * @swagger
   * /api/tv/reorganize:
   *   post:
   *     summary: Start a move of downloaded files
   *     description: Starts the move and answers once a channel's folder (or its title shows) is saved; the files move in the background. Refused while a move runs, a download runs or is queued, a task that uses downloaded files runs, or the downloads folder looks unavailable.
   *     tags: [TV Shows]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [change]
   *             properties:
   *               change:
   *                 type: object
   *                 description: The change from a preview
   *                 required: [kind]
   *                 properties:
   *                   kind: { type: string, enum: [channel, mainFolder, titleShows] }
   *                   channelId: { type: string, maxLength: 64 }
   *                   layout: { type: string, enum: [videos, tv] }
   *                   folder: { type: string, maxLength: 100 }
   *                   tvFolder: { type: string, nullable: true, maxLength: 100, description: 'mainFolder only: the TV shows folder to create; absent, null or empty for none' }
   *                   target: { type: string, maxLength: 100, description: 'mainFolder only: the Videos folder the videos move into; absent for Youtarr''s choice (Videos)' }
   *                   subFolder: { type: string, nullable: true, maxLength: 100 }
   *                   shows: { type: array, maxItems: 50, items: { type: object } }
   *                   overrides: { type: array, maxItems: 100, items: { type: object } }
   *     responses:
   *       202:
   *         description: The move started
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 runId: { type: integer }
   *       400: { description: Invalid change }
   *       404: { description: Channel not found }
   *       409:
   *         description: The move cannot start now
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error: { type: string }
   *                 code: { type: string, enum: [starting, moving-downloads, download-running, task-running, library-unavailable, destination-unwritable] }
   *       500: { description: Failed to start the move }
   */
  router.post('/api/tv/reorganize', verifyToken, async (req, res) => {
    const change = readChange(req, res);
    if (!change) return undefined;
    try {
      const { runId } = await reorganizeRunner.start(change);
      return res.status(202).json({ runId });
    } catch (error) {
      return sendError(res, error, 'Failed to start the move', {
        kind: change.kind,
        channelId: change.kind === KIND_MAIN_FOLDER ? undefined : change.channelId,
      });
    }
  });

  /**
   * @swagger
   * /api/tv/reorganize/runs/{runId}:
   *   get:
   *     summary: Get a move
   *     description: A move with its counts, its failures, the watch state restore progress of its videos and, for a main folder move that is no longer running, the media server library edits it leaves (none for a move without a TV shows folder; each one reads that server's libraries, so they are left out while the move runs).
   *     tags: [TV Shows]
   *     parameters:
   *       - in: path
   *         name: runId
   *         required: true
   *         schema: { type: integer }
   *     responses:
   *       200: { description: 'The move, with watchState and, for a main folder move that is not running, libraryEdits' }
   *       400: { description: runId is not a number }
   *       404: { description: Move not found }
   *       500: { description: Failed to load the move }
   */
  router.get('/api/tv/reorganize/runs/:runId', verifyToken, async (req, res) => {
    const runId = readRunId(req, res);
    if (runId === null) return undefined;
    try {
      const run = await reorganizeRunner.getRun(runId);
      if (!run) return res.status(404).json({ error: 'Move not found' });
      const watchState = await watchStatusHolds.restoreProgress({ runId });
      // Each read lists every recorded server's libraries; the open dialog refetches every 2 s while it runs.
      const libraryEdits = run.kind === KIND_MAIN_FOLDER && run.status !== RUN_STATUS_RUNNING
        ? await reorganizeRunner.libraryEdits(run)
        : undefined;
      return res.json({ ...run, watchState, ...(libraryEdits ? { libraryEdits } : {}) });
    } catch (error) {
      return sendError(res, error, 'Failed to load the move', { runId });
    }
  });

  /**
   * @swagger
   * /api/tv/reorganize/runs/{runId}/retry:
   *   post:
   *     summary: Retry a move
   *     description: Runs a move of the same channel or main folder again, for the videos that did not move. Refused while it still runs or when it is already complete.
   *     tags: [TV Shows]
   *     parameters:
   *       - in: path
   *         name: runId
   *         required: true
   *         schema: { type: integer }
   *     responses:
   *       202:
   *         description: The move started again
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 runId: { type: integer }
   *       400: { description: 'runId is not a number, the move is already complete, or it cannot be retried' }
   *       404: { description: Move or channel not found }
   *       409:
   *         description: The move cannot start now
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error: { type: string }
   *                 code: { type: string, enum: [starting, moving-downloads, download-running, task-running, library-unavailable, destination-unwritable] }
   *       500: { description: Failed to retry the move }
   */
  router.post('/api/tv/reorganize/runs/:runId/retry', verifyToken, async (req, res) => {
    const runId = readRunId(req, res);
    if (runId === null) return undefined;
    try {
      const result = await reorganizeRunner.retry(runId);
      return res.status(202).json({ runId: result.runId });
    } catch (error) {
      return sendError(res, error, 'Failed to retry the move', { runId });
    }
  });

  /**
   * @swagger
   * /api/tv/reorganize/summary:
   *   get:
   *     summary: Summarize the current move state
   *     description: The move running now (or null), the last main folder move (or null) and the watch state restore progress of videos still waiting.
   *     tags: [TV Shows]
   *     responses:
   *       200:
   *         description: The move summary
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 activeRun: { type: object, nullable: true }
   *                 lastMainFolderRun: { type: object, nullable: true }
   *                 watchState: { type: array, items: { type: object } }
   *       500: { description: Failed to load the move summary }
   */
  router.get('/api/tv/reorganize/summary', verifyToken, async (req, res) => {
    try {
      return res.json(await reorganizeRunner.summary());
    } catch (error) {
      return sendError(res, error, 'Failed to load the move summary', {});
    }
  });

  return router;
}

module.exports = createTvReorganizeRoutes;
