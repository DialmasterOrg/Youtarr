const express = require('express');
const multer = require('multer');
const { SCHEDULES, getScheduleError, getSchedule } = require('../modules/scheduleConfig');
const customArgsParser = require('../modules/download/customArgsParser');
const filenamePreview = require('../modules/filenamePreview');
const { getExternalCookiesPath } = require('../modules/externalCookies');
const { isExternalApiEnabled } = require('../modules/externalApi/externalApiConfig');
const { isValidLevelSetting } = require('../logging/logLevel');
const { getLinkTemplateError } = require('../modules/notifications/utils');
const { getItemLimitError, getMediaTypesError } = require('../modules/feeds/feedSettings');
const arrBridgeConfig = require('../modules/arrBridge/arrBridgeConfig');
const libraryLayouts = require('../modules/tvShows/libraryLayouts');
const reorganizeLock = require('../modules/reorganize/reorganizeLock');

// Summarize the allowlist check of a saved custom-args string for the client,
// without the resolved args (which may carry secret values). Returns null when
// nothing is configured.
function summarizeCustomArgs(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  return customArgsParser.summarize(customArgsParser.checkCustomArgs(value));
}

// Mirror of the frontend RATE_LIMIT_REGEX. Matches yt-dlp's --limit-rate
// format: digits with optional decimal, optional K/M/G suffix.
const RATE_LIMIT_REGEX = /^\d+(\.\d+)?[KkMmGg]?$/;
// Storage limits: a positive whole number with a unit, or blank for off.
// Zero would pause downloads (or remove videos) as soon as anything exists.
const STORAGE_SIZE_REGEX = /^[1-9]\d*(MB|GB|TB)$/;
const STORAGE_SIZE_FIELDS = {
  downloadPauseUsageLimit: 'Storage limits: total size of downloads',
  downloadPauseMinFreeSpace: 'Storage limits: minimum free space',
  autoRemovalUsageLimit: 'Auto removal: total size of downloads',
};
const MAX_VIDEO_FILENAME_PREFIX_LENGTH = 160;
const NEW_CHANNEL_TV_FOLDER_MESSAGE = 'Choose Videos or a TV shows folder for new channels.';

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Validate the safety/UX rules for a videoFilenamePrefix. Mirrors the client's
 * validatePrefix in client/src/utils/filenameTemplate/validate.ts.
 *
 * Returns null on success, otherwise `{ status, error }`. Template-grammar
 * validation (conversion chars, format flags, modifiers) is handled by the
 * filenamePreview module via yt-dlp itself.
 *
 * @param {unknown} prefix
 * @returns {{ trimmed: string } | { status: number, error: string }}
 */
function basicValidatePrefix(prefix) {
  if (typeof prefix !== 'string') {
    return { status: 400, error: 'videoFilenamePrefix must be a string.' };
  }
  const trimmed = prefix.replace(/\s+$/, '');
  if (trimmed.trim().length === 0) {
    return { status: 400, error: 'videoFilenamePrefix may not be empty.' };
  }
  if (trimmed.length > MAX_VIDEO_FILENAME_PREFIX_LENGTH) {
    return {
      status: 400,
      error: `videoFilenamePrefix may not exceed ${MAX_VIDEO_FILENAME_PREFIX_LENGTH} characters.`,
    };
  }
  if (trimmed.includes('/') || trimmed.includes('\\')) {
    return {
      status: 400,
      error: 'videoFilenamePrefix may not contain path separators (/ or \\).',
    };
  }
  if (trimmed.includes('..')) {
    return {
      status: 400,
      error: 'videoFilenamePrefix may not contain ".." (path traversal).',
    };
  }
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f]/.test(trimmed)) {
    return {
      status: 400,
      error: 'videoFilenamePrefix may not contain ASCII control characters.',
    };
  }
  return { trimmed };
}

// Configure multer for cookie file upload
const cookieUpload = multer({
  limits: { fileSize: 1024 * 1024 }, // 1MB limit
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('text/') || file.originalname.endsWith('.txt')) {
      cb(null, true);
    } else {
      cb(new Error('Only text files are allowed'), false);
    }
  }
});

/**
 * Creates configuration routes
 * @param {Object} deps - Dependencies
 * @param {Function} deps.verifyToken - Token verification middleware
 * @param {Object} deps.configModule - Config module
 * @param {Function} deps.validateEnvAuthCredentials - Function to validate ENV auth credentials
 * @param {boolean} deps.isWslEnvironment - Whether running in WSL
 * @param {Function} deps.getLoggingStatus - Returns LOG_LEVEL and log file status
 * @returns {express.Router}
 */
module.exports = function createConfigRoutes({
  verifyToken, configModule, validateEnvAuthCredentials, isWslEnvironment, filenamePreviewRateLimiter,
  cookieDetails, cookieTest, cookieTestRateLimiter, getLoggingStatus, folderChoice,
}) {
  const router = express.Router();

  /**
   * @swagger
   * /getconfig:
   *   get:
   *     summary: Get application configuration
   *     description: Retrieve the current application configuration (sensitive fields are filtered out).
   *     tags: [Configuration]
   *     responses:
   *       200:
   *         description: Application configuration
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 plexIP:
   *                   type: string
   *                 plexPort:
   *                   type: string
   *                 plexApiKey:
   *                   type: string
   *                 plexLibraryId:
   *                   type: string
   *                 downloadResolution:
   *                   type: string
   *                 videosToDownload:
   *                   type: integer
   *                 channelDownloadFrequency:
   *                   type: string
   *                 watchStatusSyncFrequency:
   *                   type: string
   *                 autoRemovalFrequency:
   *                   type: string
   *                 archiveBackfillFrequency:
   *                   type: string
   *                 sessionCleanupFrequency:
   *                   type: string
   *                 videoRescanFrequency:
   *                   type: string
   *                 ytdlpUpdateFrequency:
   *                   type: string
   *                 isPlatformManaged:
   *                   type: object
   *                   properties:
   *                     externalApiEnabled:
   *                       type: boolean
   *                 channelFeedCheckFrequency:
   *                   type: string
   *                 channelVideoCountsFrequency:
   *                   type: string
   *                 cookieCheckFrequency:
   *                   type: string
   *                 logLevel:
   *                   type: string
   *                   enum: ['', warn, info, debug]
   *                 logging:
   *                   type: object
   *                   description: LOG_LEVEL value and log file status (read-only)
   *                 customArgsCheck:
   *                   type: object
   *                   nullable: true
   *                   description: Allowlist check of the saved ytdlpCustomArgs (blocked, warnings, errors; option names only, never values). Null when no custom args are saved. Read-only.
   *                 libraryFolders:
   *                   type: object
   *                   description: Library folder facts, read from memory without a database query. Read-only.
   *                   properties:
   *                     hasTvFolders:
   *                       type: boolean
   *                       description: True while a TV shows folder exists
   */
  router.get('/getconfig', verifyToken, (req, res) => {
    const config = configModule.getConfig();
    const safeConfig = { ...config };

    delete safeConfig.passwordHash;
    delete safeConfig.username;
    delete safeConfig.downloadsFeedToken;
    delete safeConfig.arrBridgeApiKey;
    // The Settings page reads the Sonarr and Radarr connections from
    // /api/arr-bridge/status: a hand-edited URL may hold credentials.
    for (const { url, apiKey } of Object.values(arrBridgeConfig.CONNECTION_KEYS)) {
      delete safeConfig[url];
      delete safeConfig[apiKey];
    }

    safeConfig.isPlatformManaged = {
      youtubeOutputDirectory: !!process.env.DATA_PATH,
      plexUrl: !!process.env.PLEX_URL,
      authEnabled: process.env.AUTH_ENABLED === 'false' ? false : true,
      useTmpForDownloads: configModule.isElfhostedPlatform(),
      ytdlpUpdates: configModule.isElfhostedPlatform(),
      externalApiEnabled: isExternalApiEnabled()
    };

    safeConfig.deploymentEnvironment = {
      platform: process.env.PLATFORM || null,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || null,
      isWsl: isWslEnvironment
    };

    safeConfig.envAuthApplied = validateEnvAuthCredentials();
    safeConfig.youtubeOutputDirectory = process.env.YOUTUBE_OUTPUT_DIR || process.env.DATA_PATH || null;
    safeConfig.logging = getLoggingStatus();
    safeConfig.customArgsCheck = summarizeCustomArgs(config.ytdlpCustomArgs);
    safeConfig.libraryFolders = { hasTvFolders: libraryLayouts.hasTvFolders() };

    res.json(safeConfig);
  });

  /**
   * @swagger
   * /updateconfig:
   *   post:
   *     summary: Update application configuration
   *     description: Update the application configuration. Sensitive fields (passwordHash, username) are protected. The read-only libraryFolders block that /getconfig adds is ignored, never saved.
   *     tags: [Configuration]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               plexIP:
   *                 type: string
   *               plexPort:
   *                 type: string
   *               plexApiKey:
   *                 type: string
   *               plexLibraryId:
   *                 type: string
   *               downloadResolution:
   *                 type: string
   *               videosToDownload:
   *                 type: integer
   *               channelDownloadFrequency:
   *                 type: string
   *               watchStatusSyncFrequency:
   *                 type: string
   *               autoRemovalFrequency:
   *                 type: string
   *               archiveBackfillFrequency:
   *                 type: string
   *               sessionCleanupFrequency:
   *                 type: string
   *               videoRescanFrequency:
   *                 type: string
   *               ytdlpUpdateFrequency:
   *                 type: string
   *               channelFeedCheckFrequency:
   *                 type: string
   *               channelVideoCountsFrequency:
   *                 type: string
   *               cookieCheckFrequency:
   *                 type: string
   *               logLevel:
   *                 type: string
   *                 enum: ['', warn, info, debug]
   *               newChannelTvFolder:
   *                 type: string
   *                 description: The TV shows folder the Add channel dialog preselects for a new channel; "" means Videos. Saved in the folder's registered spelling.
   *     responses:
   *       400:
   *         description: Invalid configuration; schedule errors include a fieldErrors object keyed by config field, and a changed ytdlpCustomArgs that fails the allowlist check includes its customArgsCheck, and a changed notificationLinkTemplate that is not an http(s) URL with only the {youtubeId} variable returns its error message. A changed defaultSubfolder, or a changed or new Sonarr/Radarr category subfolder, that is a TV shows folder, or the main folder while TV shows folders exist, is refused with its reason. A changed newChannelTvFolder that is neither "" nor an existing TV shows folder is refused.
   *       409:
   *         description: A changed defaultSubfolder while the main folder move is running (code REORGANIZE_RUNNING); nothing is saved
   *       200:
   *         description: Configuration updated successfully
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 status:
   *                   type: string
   *                   example: success
   *                 customArgsCheck:
   *                   type: object
   *                   nullable: true
   *                   description: Allowlist check of the ytdlpCustomArgs just saved (null when blank), so the client can refresh its saved-args notices
   */
  async function handleUpdateConfig(req, res) {
    req.log.info('Updating application configuration');
    const currentConfig = configModule.getConfig();
    const updateData = { ...req.body };
    delete updateData.deploymentEnvironment;
    delete updateData.logging;
    delete updateData.libraryFolders;

    // The snackbar needs the label to say which schedule failed; the field
    // error renders under a card that already carries it, so it stands alone.
    const fieldErrors = {};
    let firstScheduleError = null;
    for (const [key, definition] of Object.entries(SCHEDULES)) {
      if (Object.prototype.hasOwnProperty.call(updateData, key)) {
        const scheduleError = getScheduleError(updateData[key]);
        if (scheduleError) {
          fieldErrors[key] = capitalize(scheduleError);
          firstScheduleError = firstScheduleError || `${definition.label}: ${scheduleError}`;
        } else {
          updateData[key] = updateData[key].trim();
        }
      } else {
        updateData[key] = getSchedule(currentConfig, key);
      }
    }
    if (firstScheduleError) {
      return res.status(400).json({ error: firstScheduleError, fieldErrors });
    }

    // Custom args allowlist gate. Only re-check when the value actually changed:
    // the client saves the whole config on every save, so re-checking an
    // unchanged value would block every Settings save for a user whose saved
    // args contain a now-disallowed option. buildCustomArgs re-checks at
    // download time as defense-in-depth.
    if (
      typeof updateData.ytdlpCustomArgs === 'string' &&
      updateData.ytdlpCustomArgs.trim() &&
      updateData.ytdlpCustomArgs !== currentConfig.ytdlpCustomArgs
    ) {
      if (updateData.ytdlpCustomArgs.length > customArgsParser.MAX_CUSTOM_ARGS_LENGTH) {
        return res.status(400).json({
          error: `Custom args exceed ${customArgsParser.MAX_CUSTOM_ARGS_LENGTH} character limit`,
        });
      }
      const check = customArgsParser.checkCustomArgs(updateData.ytdlpCustomArgs);
      if (!check.ok) {
        return res.status(400).json({
          error: customArgsParser.describeCheckFailure(check),
          customArgsCheck: customArgsParser.summarize(check),
        });
      }
    }

    // A malformed limit would be silently ignored (the guard fails open), so
    // the UI would claim a safety limit that is not enforced.
    for (const [key, label] of Object.entries(STORAGE_SIZE_FIELDS)) {
      const value = updateData[key];
      if (value === undefined || value === null || value === '') continue;
      if (typeof value !== 'string' || !STORAGE_SIZE_REGEX.test(value)) {
        return res.status(400).json({
          error: `${label}: use a whole number followed by MB, GB or TB (for example 500GB), or leave it blank`,
        });
      }
    }

    // Rate-limit format gate. yt-dlp rejects malformed values at runtime,
    // which would break every download until config is hand-fixed.
    if (typeof updateData.ytdlpDownloadRateLimit === 'string' && updateData.ytdlpDownloadRateLimit.trim()) {
      if (!RATE_LIMIT_REGEX.test(updateData.ytdlpDownloadRateLimit.trim())) {
        return res.status(400).json({
          error: 'Invalid download rate limit format. Use e.g. 5M, 500K, 1.5G',
        });
      }
    }

    // Update-channel gate: an unknown channel would make every yt-dlp update
    // silently fall back to stable, hiding the user's intent.
    if (
      Object.prototype.hasOwnProperty.call(updateData, 'ytdlpUpdateChannel') &&
      !['stable', 'nightly'].includes(updateData.ytdlpUpdateChannel)
    ) {
      return res.status(400).json({
        error: 'ytdlpUpdateChannel must be "stable" or "nightly"',
      });
    }

    // An unknown level would be ignored at runtime while Settings claimed it.
    if (
      Object.prototype.hasOwnProperty.call(updateData, 'logLevel') &&
      !isValidLevelSetting(updateData.logLevel)
    ) {
      return res.status(400).json({ error: 'Log level must be Default, Warn, Info or Debug' });
    }

    // Link template gate. Like the custom args gate, it only checks a value
    // that changed, so a hand-edited bad value cannot block every save.
    // buildVideoLink re-checks at send time.
    for (const key of ['notificationLinkTemplate', 'downloadsFeedLinkTemplate']) {
      if (
        Object.prototype.hasOwnProperty.call(updateData, key) &&
        updateData[key] !== currentConfig[key]
      ) {
        const linkTemplateError = getLinkTemplateError(updateData[key]);
        if (linkTemplateError) {
          return res.status(400).json({ error: linkTemplateError });
        }
        if (typeof updateData[key] === 'string') {
          updateData[key] = updateData[key].trim();
        }
      }
    }

    // configModule corrects hand-edited values on load, so these can be checked
    // on every save without an old value blocking Settings.
    const feedSettingChecks = [
      ['downloadsFeedItemLimit', getItemLimitError],
      ['downloadsFeedMediaTypes', getMediaTypesError],
    ];
    for (const [key, getError] of feedSettingChecks) {
      if (Object.prototype.hasOwnProperty.call(updateData, key)) {
        const feedSettingError = getError(updateData[key]);
        if (feedSettingError) {
          return res.status(400).json({ error: feedSettingError });
        }
      }
    }

    // Folder rules judge only a changed value: the client saves the whole
    // config, so an unchanged stored folder must not block every save.
    if (
      Object.prototype.hasOwnProperty.call(updateData, 'defaultSubfolder') &&
      updateData.defaultSubfolder !== currentConfig.defaultSubfolder
    ) {
      // The main folder move sets the default folder itself.
      if (reorganizeLock.coversEverything()) {
        return res.status(409).json({
          error: reorganizeLock.MOVING_MESSAGE, code: reorganizeLock.REORGANIZE_RUNNING_CODE,
        });
      }
      const folderProblem = folderChoice.videosFolderProblem(updateData.defaultSubfolder, { emptyMeans: 'main' });
      if (folderProblem) {
        return res.status(400).json({ error: folderProblem });
      }
    }

    // New channels start as: "" (Videos) or a TV shows folder, stored in the
    // registry's spelling. A stored value that names no TV shows folder (a
    // hand edit, a deleted folder) counts as Videos, so only a change is judged.
    if (
      Object.prototype.hasOwnProperty.call(updateData, 'newChannelTvFolder') &&
      updateData.newChannelTvFolder !== currentConfig.newChannelTvFolder
    ) {
      const value = updateData.newChannelTvFolder;
      const trimmed = typeof value === 'string' ? value.trim() : null;
      const tvFolder = trimmed ? libraryLayouts.tvFolderName(trimmed) : null;
      if (trimmed === null || (trimmed && !tvFolder)) {
        return res.status(400).json({ error: NEW_CHANNEL_TV_FOLDER_MESSAGE });
      }
      updateData.newChannelTvFolder = tvFolder || '';
    }

    // Sonarr/Radarr bridge settings. A tab loaded before they existed posts a
    // config without them, and a save replaces the whole config, so a setting
    // the client did not send keeps its stored value instead of being dropped.
    const arrBridgeError = arrBridgeConfig.getSettingsError(updateData);
    if (arrBridgeError) {
      return res.status(400).json({ error: arrBridgeError });
    }
    Object.assign(updateData, arrBridgeConfig.cleanSettings(updateData));
    // Judged in the saved form, where a blank subfolder is already null. A
    // category's name is its identity (names differ ignoring case), and one
    // whose subfolder is unchanged is not judged; a new category always is.
    const storedCategorySubfolders = new Map(
      (Array.isArray(currentConfig.arrBridgeCategories) ? currentConfig.arrBridgeCategories : [])
        .filter((category) => category && typeof category.name === 'string')
        .map((category) => [category.name.toLowerCase(), category.subfolder])
    );
    for (const category of updateData.arrBridgeCategories || []) {
      if (category.subfolder === null) continue;
      if (storedCategorySubfolders.get(category.name.toLowerCase()) === category.subfolder) continue;
      const folderProblem = folderChoice.videosFolderProblem(category.subfolder, { emptyMeans: 'none' });
      if (folderProblem) {
        return res.status(400).json({ error: `Sonarr/Radarr categories: ${folderProblem}` });
      }
    }
    const keptArrBridgeSettings = {};
    for (const key of arrBridgeConfig.SETTING_KEYS) {
      if (updateData[key] === undefined && currentConfig[key] !== undefined) {
        keptArrBridgeSettings[key] = currentConfig[key];
      }
    }
    for (const { key, replacement } of arrBridgeConfig.correctStoredSettings(keptArrBridgeSettings)) {
      keptArrBridgeSettings[key] = replacement;
    }
    Object.assign(updateData, keptArrBridgeSettings);

    // Video filename template prefix validation
    if (Object.prototype.hasOwnProperty.call(updateData, 'videoFilenamePrefix')) {
      const basic = basicValidatePrefix(updateData.videoFilenamePrefix);
      if ('error' in basic) {
        return res.status(basic.status).json({ error: basic.error });
      }
      // If the saved prefix differs from what's currently in config, run
      // yt-dlp against the canned fixture to confirm it accepts the template.
      // Any failure here (grammar error, timeout, fixture corruption) is
      // surfaced as 400 and blocks the save, since a template yt-dlp could
      // not check might break every download. A timeout gets its own message
      // because it says nothing about the template. yt-dlp ships inside the
      // Youtarr Docker image, so it can't be "unavailable"; if it ever truly
      // is, the rest of the app is broken too and a save error is the
      // correct signal.
      if (basic.trimmed !== currentConfig.videoFilenamePrefix) {
        const grammar = await filenamePreview.validateTemplate(basic.trimmed);
        if (!grammar.ok) {
          return res.status(400).json({
            error: grammar.timedOut
              ? grammar.error
              : `videoFilenamePrefix rejected by yt-dlp: ${grammar.error}`,
          });
        }
      }
      // Trim trailing whitespace before persisting
      updateData.videoFilenamePrefix = basic.trimmed;
    }

    delete updateData.passwordHash;
    delete updateData.username;
    // Read-only, server-computed; never persist a client-supplied copy.
    delete updateData.customArgsCheck;

    updateData.passwordHash = currentConfig.passwordHash;
    updateData.username = currentConfig.username;
    // Server-owned: /getconfig never sends it, and a save must not undo a new URL.
    updateData.downloadsFeedToken = currentConfig.downloadsFeedToken;
    // Server-owned for the same reason: the Sonarr/Radarr bridge key.
    updateData.arrBridgeApiKey = currentConfig.arrBridgeApiKey;
    // And the connections to the user's own Sonarr and Radarr. /getconfig
    // omits the keys, and the URLs are kept with them: the stored key is
    // sent to whatever URL is saved, so a client must not be able to move it.
    updateData.arrBridgeSonarrUrl = currentConfig.arrBridgeSonarrUrl;
    updateData.arrBridgeSonarrApiKey = currentConfig.arrBridgeSonarrApiKey;
    updateData.arrBridgeRadarrUrl = currentConfig.arrBridgeRadarrUrl;
    updateData.arrBridgeRadarrApiKey = currentConfig.arrBridgeRadarrApiKey;
    updateData.ytdlpLastChecked = currentConfig.ytdlpLastChecked;
    updateData.ytdlpLastUpdated = currentConfig.ytdlpLastUpdated;
    updateData.ytdlpLastResult = currentConfig.ytdlpLastResult;
    updateData.rescanLastRun = currentConfig.rescanLastRun ?? null;
    // Server-owned: a save from a tab loaded before the prompt was shown must not clear it.
    updateData.supportPromptShownAt = currentConfig.supportPromptShownAt ?? null;

    configModule.updateConfig(updateData);

    // The check of what was just saved (updateConfig replaces the whole
    // config), so the client's saved-args notices match the saved value.
    res.json({ status: 'success', customArgsCheck: summarizeCustomArgs(updateData.ytdlpCustomArgs) });
  }

  router.post('/updateconfig', verifyToken, (req, res, next) => {
    handleUpdateConfig(req, res).catch(next);
  });

  /**
   * @swagger
   * /api/config/filename-preview:
   *   post:
   *     summary: Render a videoFilenamePrefix against a canned sample video
   *     description: |
   *       Calls yt-dlp with `--load-info-json` against a bundled sample
   *       fixture and returns the rendered file and folder names. yt-dlp's
   *       template engine is the authority on grammar; a syntactically
   *       invalid template returns 400 with yt-dlp's own error message.
   *     tags: [Configuration]
   *     security:
   *       - bearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [prefix]
   *             properties:
   *               prefix:
   *                 type: string
   *     responses:
   *       200:
   *         description: Rendered preview
   *       400:
   *         description: Prefix failed safety checks, yt-dlp rejected the template, or yt-dlp timed out before checking it
   *       401:
   *         description: Missing or invalid auth token
   *       429:
   *         description: Rate limit exceeded
   */
  router.post(
    '/api/config/filename-preview',
    verifyToken,
    filenamePreviewRateLimiter,
    async (req, res) => {
      const { prefix } = req.body || {};
      const basic = basicValidatePrefix(prefix);
      if ('error' in basic) {
        return res.status(basic.status).json({ error: basic.error });
      }

      try {
        const preview = await filenamePreview.previewTemplate(basic.trimmed);
        return res.json(preview);
      } catch (err) {
        // yt-dlp ships inside the Youtarr Docker image, so any failure here
        // is a template grammar issue (the common case, e.g. "unsupported
        // format character"), a slow or busy host (timeout), or a genuine bug
        // (corrupted fixture). All surface to the user as 400; the FE shows
        // the message inline next to the Preview button. A timeout carries
        // its own message, since it is not a rejection.
        const message = err && err.message ? err.message : 'yt-dlp failed';
        const timedOut = filenamePreview.isTimeoutError(err);
        req.log.warn(
          { err },
          timedOut ? 'filenamePreview timed out' : 'filenamePreview rejected template'
        );
        return res.status(400).json({
          error: timedOut ? message : `Template rejected by yt-dlp: ${message}`,
        });
      }
    }
  );

  // Every cookie route returns details, so the client never replaces its
  // status with a copy that lacks them (the Test button depends on details).
  const getCookieStatusWithDetails = () => ({
    ...configModule.getCookiesStatus(),
    details: cookieDetails.getDetails(configModule.getCookiesPath()),
  });

  /**
   * @swagger
   * /api/cookies/status:
   *   get:
   *     summary: Get cookie file status
   *     description: Check uploaded cookies and validate the current external file with yt-dlp when configured. Unusable external cookies are omitted from operations. Does not verify YouTube authentication.
   *     tags: [Configuration]
   *     responses:
   *       200:
   *         description: Cookie status
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 cookiesEnabled:
   *                   type: boolean
   *                 customCookiesUploaded:
   *                   type: boolean
   *                 customFileExists:
   *                   type: boolean
   *                 external:
   *                   type: object
   *                   description: Present only when YOUTARR_COOKIES_FILE is configured.
   *                   properties:
   *                     path:
   *                       type: string
   *                     ready:
   *                       type: boolean
   *                       description: yt-dlp loaded cookies from the current file and a private working copy can be created.
   *                     lastModified:
   *                       type: string
   *                       format: date-time
   *                       nullable: true
   *                     warning:
   *                       type: string
   *                       nullable: true
   *                       description: Safe summary of parser warnings. Only cookies loaded by yt-dlp are used.
   *                     error:
   *                       type: string
   *                       nullable: true
   *                 details:
   *                   type: object
   *                   nullable: true
   *                   description: Summary of YouTube login cookies in the active cookie file. Null when cookies are disabled, no file is active, or the file cannot be read. Never includes cookie values.
   *                   properties:
   *                     loginCookiesFound:
   *                       type: integer
   *                       description: Distinct YouTube login cookie names (SID, SAPISID, __Secure-3PSID, LOGIN_INFO, ...) on youtube.com.
   *                     sessionLoginCookies:
   *                       type: integer
   *                       description: Login cookies with no expiry (session cookies).
   *                     expiredLoginCookies:
   *                       type: integer
   *                     earliestExpiry:
   *                       type: string
   *                       format: date-time
   *                       nullable: true
   *                       description: Earliest expiry among login cookies that have one, including already-expired ones.
   *                     earliestExpiryName:
   *                       type: string
   *                       nullable: true
   *                     lastModified:
   *                       type: string
   *                       format: date-time
   *       500:
   *         description: Failed to get cookie status
   */
  router.get('/api/cookies/status', verifyToken, (req, res) => {
    try {
      res.json(getCookieStatusWithDetails());
    } catch (error) {
      req.log.error({ err: error }, 'Failed to get cookie status');
      res.status(500).json({ error: 'Failed to get cookie status' });
    }
  });

  /**
   * @swagger
   * /api/cookies/test:
   *   post:
   *     summary: Test the active cookie file
   *     description: Requests YouTube's subscriptions feed with the active cookies, using the same proxy, IP family, and cache settings as downloads, to check whether they still belong to a signed-in session. An account with no subscriptions still passes. Rate limited.
   *     tags: [Configuration]
   *     responses:
   *       200:
   *         description: Test completed. Check `ok` for the result.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 ok:
   *                   type: boolean
   *                 message:
   *                   type: string
   *                   description: Present when ok is true.
   *                 code:
   *                   type: string
   *                   enum: [EXPIRED_COOKIES, BOT_CHECK, NETWORK, TIMEOUT, INVALID_COOKIE_FILE, UNKNOWN]
   *                   description: Present when ok is false.
   *                 error:
   *                   type: string
   *                   description: Present when ok is false.
   *       400:
   *         description: Cookies are disabled or no cookie file is active.
   *       409:
   *         description: A cookie test is already running.
   *       429:
   *         description: Too many cookie tests.
   *       500:
   *         description: Failed to run the cookie test
   */
  router.post('/api/cookies/test', verifyToken, cookieTestRateLimiter, async (req, res) => {
    if (!configModule.getCookiesPath()) {
      return res.status(400).json({ error: 'No cookie file is active. Enable cookies and upload or configure a cookie file first.' });
    }
    try {
      res.json(await cookieTest.run());
    } catch (error) {
      if (cookieTest.isBusyError(error)) {
        return res.status(409).json({ error: 'A cookie test is already running.' });
      }
      req.log.error({ err: error }, 'Failed to run cookie test');
      res.status(500).json({ error: 'Failed to run cookie test' });
    }
  });

  /**
   * @swagger
   * /api/cookies/upload:
   *   post:
   *     summary: Upload cookie file
   *     description: Upload a Netscape format cookie file for YouTube authentication.
   *     tags: [Configuration]
   *     requestBody:
   *       required: true
   *       content:
   *         multipart/form-data:
   *           schema:
   *             type: object
   *             properties:
   *               cookieFile:
   *                 type: string
   *                 format: binary
   *                 description: Netscape format cookie file
   *     responses:
   *       200:
   *         description: Cookie file uploaded successfully. `cookieStatus` has the same shape as GET /api/cookies/status, including details.
   *       400:
   *         description: Invalid file or format
   *       409:
   *         description: Cookies are managed externally via YOUTARR_COOKIES_FILE.
   *       500:
   *         description: Failed to upload cookie file
   */
  router.post('/api/cookies/upload', verifyToken, cookieUpload.single('cookieFile'), async (req, res) => {
    try {
      if (getExternalCookiesPath()) {
        return res.status(409).json({ error: 'Cookies are managed externally. Update the external file or unset YOUTARR_COOKIES_FILE to use uploads.' });
      }
      if (!req.file) {
        return res.status(400).json({ error: 'No file uploaded' });
      }

      const fileContent = req.file.buffer.toString('utf8');

      if (!fileContent.includes('# Netscape HTTP Cookie File') &&
          !fileContent.includes('# This file is generated by yt-dlp')) {
        return res.status(400).json({
          error: 'Invalid cookie file format. Please upload a valid Netscape format cookie file.'
        });
      }

      configModule.writeCustomCookiesFile(Buffer.from(fileContent));

      const status = getCookieStatusWithDetails();
      res.json({
        status: 'success',
        message: 'Cookie file uploaded successfully',
        cookieStatus: status
      });
    } catch (error) {
      req.log.error({ err: error }, 'Failed to upload cookie file');
      res.status(500).json({ error: 'Failed to upload cookie file' });
    }
  });

  /**
   * @swagger
   * /api/cookies:
   *   delete:
   *     summary: Delete cookie file
   *     description: Remove the custom YouTube cookie file.
   *     tags: [Configuration]
   *     responses:
   *       200:
   *         description: Cookie file deleted successfully. `cookieStatus` has the same shape as GET /api/cookies/status, including details.
   *       409:
   *         description: Cookies are managed externally via YOUTARR_COOKIES_FILE.
   *       500:
   *         description: Failed to delete cookie file
   */
  router.delete('/api/cookies', verifyToken, (req, res) => {
    try {
      if (getExternalCookiesPath()) {
        return res.status(409).json({ error: 'Cookies are managed externally. Unset YOUTARR_COOKIES_FILE to manage uploaded cookies.' });
      }
      configModule.deleteCustomCookiesFile();
      const status = getCookieStatusWithDetails();
      res.json({
        status: 'success',
        message: 'Custom cookie file deleted',
        cookieStatus: status
      });
    } catch (error) {
      req.log.error({ err: error }, 'Failed to delete cookie file');
      res.status(500).json({ error: 'Failed to delete cookie file' });
    }
  });

  /**
   * @swagger
   * /api/notifications/test:
   *   post:
   *     summary: Send test notification
   *     description: Send a test notification to verify notification settings.
   *     tags: [Configuration]
   *     responses:
   *       200:
   *         description: Test notification sent successfully
   *       500:
   *         description: Failed to send test notification
   */
  router.post('/api/notifications/test', verifyToken, async (req, res) => {
    try {
      const notificationModule = require('../modules/notificationModule');
      await notificationModule.sendTestNotification();
      res.json({
        status: 'success',
        message: 'Test notification sent successfully'
      });
    } catch (error) {
      req.log.error({ err: error }, 'Failed to send test notification');
      res.status(500).json({
        error: 'Failed to send test notification',
        message: error.message
      });
    }
  });

  /**
   * @swagger
   * /api/notifications/test-single:
   *   post:
   *     summary: Send test notification to a single webhook
   *     description: Send a test notification to a specific webhook URL to verify it works.
   *     tags: [Configuration]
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
   *                 description: The notification URL to test
   *               name:
   *                 type: string
   *                 description: The name of the notification service
   *               richFormatting:
   *                 type: boolean
   *                 description: Whether to use rich formatting
   *     responses:
   *       200:
   *         description: Test notification sent successfully
   *       400:
   *         description: Invalid request (missing URL)
   *       500:
   *         description: Failed to send test notification
   */
  router.post('/api/notifications/test-single', verifyToken, async (req, res) => {
    try {
      const { url, name, richFormatting } = req.body;

      if (!url || typeof url !== 'string' || url.trim().length === 0) {
        return res.status(400).json({
          error: 'Invalid request',
          message: 'Notification URL is required'
        });
      }

      const notificationModule = require('../modules/notificationModule');
      await notificationModule.sendTestNotificationToSingle({
        url: url.trim(),
        name: name || 'Test Notification',
        richFormatting: richFormatting !== false
      });

      res.json({
        status: 'success',
        message: 'Test notification sent successfully'
      });
    } catch (error) {
      req.log.error({ err: error }, 'Failed to send test notification to single URL');
      res.status(500).json({
        error: 'Failed to send test notification',
        message: error.message
      });
    }
  });

  /**
   * @swagger
   * /storage-status:
   *   get:
   *     summary: Get storage status
   *     description: Retrieve storage usage information for the downloads directory.
   *     tags: [Configuration]
   *     responses:
   *       200:
   *         description: Storage status
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 total:
   *                   type: integer
   *                   description: Total space in bytes
   *                 used:
   *                   type: integer
   *                   description: Used space in bytes
   *                 free:
   *                   type: integer
   *                   description: Free space in bytes
   *       500:
   *         description: Failed to retrieve storage status
   */
  router.get('/storage-status', verifyToken, async (req, res) => {
    try {
      const status = await configModule.getStorageStatus();
      if (status) {
        res.json(status);
      } else {
        res.status(500).json({ error: 'Could not retrieve storage status' });
      }
    } catch (error) {
      req.log.error({ err: error }, 'Failed to retrieve storage status');
      res.status(500).json({ error: error.message });
    }
  });

  return router;
};
