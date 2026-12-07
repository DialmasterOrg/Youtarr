const createHealthRoutes = require('./health');
const createAuthRoutes = require('./auth');
const createSetupRoutes = require('./setup');
const createConfigRoutes = require('./config');
const createChannelRoutes = require('./channels');
const createVideoRoutes = require('./videos');
const createJobRoutes = require('./jobs');
const createPlexRoutes = require('./plex');
const createApiKeyRoutes = require('./apikeys');
const createStatusRoutes = require('./status');
const createSubscriptionRoutes = require('./subscriptions');
const createVideoDetailRoutes = require('./videoDetail');
const createVideoSearchRoutes = require('./videoSearch');
const createChannelSearchRoutes = require('./channelSearch');
const createPlaylistRoutes = require('./playlists');
const createMediaServerRoutes = require('./mediaServers');
const createYoutubeApiKeyRoutes = require('./youtubeApiKey');
const createYtdlpOptionsRoutes = require('./ytdlpOptions');
const createMaintenanceRoutes = require('./maintenance');
const createSubfolderRoutes = require('./subfolders');
const createSupportPromptRoutes = require('./supportPrompt');
const createSchedulesRoutes = require('./schedules');
const createLogRoutes = require('./logs');
const createVideoTrashRoutes = require('./videoTrash');
const createFeedRoutes = require('./feeds');
const createArrBridgeRoutes = require('./arrBridge');
const createArrBridgeSettingsRoutes = require('./arrBridgeSettings');
const createExternalRequestReviewRoutes = require('./externalRequests');
const createTvShowRoutes = require('./tvShows');
const createLibraryFolderRoutes = require('./libraryFolders');
const createTvReorganizeRoutes = require('./tvReorganize');
const createTvTitleShowRoutes = require('./tvTitleShows');
const { createExternalApiRoutes } = require('./externalApi');
const { sendExternalError } = require('../modules/externalApi/externalApiResponse');
const videoMetadataModule = require('../modules/videoMetadataModule');
const videoTrashModule = require('../modules/videoTrashModule');
const downloadsFeed = require('../modules/feeds/downloadsFeed');
const videoOembedEnricher = require('../modules/videoOembedEnricher');
const playlistModule = require('../modules/playlistModule');
const m3uGenerator = require('../modules/m3uGenerator');
const mediaServers = require('../modules/mediaServers');
const libraryCheck = require('../modules/mediaServers/libraryCheck');
const libraryScanRequest = require('../modules/mediaServers/libraryScanRequest');
const channelSettingsModule = require('../modules/channelSettingsModule');
const channelDownloadAllModule = require('../modules/channelDownloadAllModule');
const ratingMapper = require('../modules/ratingMapper');
const subfolderModule = require('../modules/subfolderModule');
const libraryLayouts = require('../modules/tvShows/libraryLayouts');
const folderChoice = require('../modules/tvShows/folderChoice');
const channelLayout = require('../modules/tvShows/channelLayout');
const libraryFolders = require('../modules/tvShows/libraryFolders');
const folderDetail = require('../modules/tvShows/folderDetail');
const titleShowService = require('../modules/tvShows/titleShowService');
const reorganizeRunner = require('../modules/reorganize/runner');
const watchStatusHolds = require('../modules/mediaServers/watchStatusHolds');
const supportPromptModule = require('../modules/supportPromptModule');
const playlistVideoFilters = require('../modules/playlistVideoFilters');
const playlistDownloadModule = require('../modules/playlistDownloadModule');
const playlistOutputRefresh = require('../modules/playlistOutputRefresh');
const membersAccess = require('../modules/membersAccess');
const models = require('../models');
const videoLocalStatus = require('../modules/videoLocalStatus');
const youtubeUrlParser = require('../modules/youtubeUrlParser');
const videoActivity = require('../modules/download/videoActivity');
const scheduledTaskManager = require('../modules/scheduledTaskManager');
const scheduledTaskRuns = require('../modules/scheduledTaskRuns');
const scheduleConfig = require('../modules/scheduleConfig');
const rescanRunSummary = require('../modules/rescanRunSummary');
const ytdlpUpdateRunSummary = require('../modules/ytdlpUpdateRunSummary');
const storageGuard = require('../modules/storageGuard');
const statusSummaryModule = require('../modules/statusSummaryModule');
const cookieDetails = require('../modules/cookieDetails');
const cookieTest = require('../modules/cookieTest');
const logger = require('../logger');
const logFilesModule = require('../modules/logFilesModule');
const externalCatalogService = require('../modules/externalApi/externalCatalogService');
const externalThumbnailProxy = require('../modules/externalApi/externalThumbnailProxy');
const { sharedExternalWorkLimiter } = require('../modules/externalApi/externalWorkLimiter');
const { createExternalRequestService } = require('../modules/externalApi/externalRequestService');
const { createExternalQuotaService } = require('../modules/externalApi/externalQuotaService');
const { isExternalApiEnabled } = require('../modules/externalApi/externalApiConfig');

/**
 * Registers all route modules with the Express app
 * @param {Object} app - Express application
 * @param {Object} deps - Dependencies to inject into route modules
 */
function registerRoutes(app, deps) {
  // server.js owns the request service so it can wire the background
  // executor to job completion; standalone callers get their own.
  const externalRequestService = deps.externalRequestService || createExternalRequestService();
  const externalQuotaService = createExternalQuotaService();
  const {
    verifyToken,
    loginLimiter,
    setupCreateAuthLimiter,
    youtubeApiKeyTestLimiter,
    ytdlpValidationRateLimiter,
    filenamePreviewRateLimiter,
    cookieTestRateLimiter,
    feedLimiter,
    arrBridgeLimiter,
    arrBridgeConnectionLimiter,
    arrBridge,
    configModule,
    channelModule,
    plexModule,
    downloadModule,
    jobModule,
    videosModule,
    archiveModule,
    subscriptionImportModule,
    videoSearchModule,
    channelSearchModule,
    youtubeApi,
    getCachedYtDlpVersion,
    validateEnvAuthCredentials,
    setupTokenModule,
    getClientAddress,
    isWslEnvironment,
    externalApiAuth,
    externalApiIngressLimiter,
    externalApiLimiter,
    externalApiWriteLimiter,
    recordExternalApiUse,
    externalRequestReviewLimiter,
    serverVersion,
  } = deps;

  // Health routes (no auth required for health checks, but yt-dlp endpoints are authenticated)
  app.use(createHealthRoutes({
    getCachedYtDlpVersion, verifyToken, configModule, scheduledTaskRuns, ytdlpUpdateRunSummary, scheduledTaskManager,
  }));

  // Auth routes
  app.use(createAuthRoutes({ verifyToken, loginLimiter, configModule, getClientAddress }));

  // Setup routes
  app.use(createSetupRoutes({ configModule, setupTokenModule, setupCreateAuthLimiter, getClientAddress }));

  // Config routes
  app.use(createConfigRoutes({
    verifyToken, configModule, validateEnvAuthCredentials, isWslEnvironment, filenamePreviewRateLimiter,
    cookieDetails, cookieTest, cookieTestRateLimiter, getLoggingStatus: logger.getLoggingStatus, folderChoice,
  }));

  // Channel routes
  app.use(createChannelRoutes({ verifyToken, channelModule, archiveModule, channelDownloadAllModule, ratingMapper, storageGuard, folderChoice, jobModule }));

  // A channel's TV show state and its switch between Videos and TV show
  app.use(createTvShowRoutes({ verifyToken, channelLayout, channelSettingsModule, jobModule, models, reorganizeRunner }));

  // Moving downloaded files between Videos and TV show folders
  app.use(createTvReorganizeRoutes({ verifyToken, reorganizeRunner, watchStatusHolds }));

  // A TV channel's title shows, their preview, and each video's episode
  app.use(createTvTitleShowRoutes({ verifyToken, titleShowService, models }));

  // Video routes
  app.use(createVideoRoutes({
    verifyToken, videosModule, downloadModule, videoOembedEnricher, videoLocalStatus, storageGuard, scheduledTaskManager, ratingMapper,
    youtubeUrlParser, folderChoice,
  }));

  // Trash routes: deleted and missing videos (counts, mark as deleted, purge)
  app.use(createVideoTrashRoutes({ verifyToken, videoTrashModule, jobModule }));

  // Video search routes
  app.use(createVideoSearchRoutes({ verifyToken, videoSearchModule }));

  // Channel search routes
  app.use(createChannelSearchRoutes({ verifyToken, channelSearchModule }));

  // YouTube API key test route
  app.use(createYoutubeApiKeyRoutes({ verifyToken, youtubeApiKeyTestLimiter, youtubeApi, configModule }));

  // yt-dlp options validation route
  app.use(createYtdlpOptionsRoutes({ verifyToken, ytdlpValidationRateLimiter }));

  // Job routes
  app.use(createJobRoutes({ verifyToken, jobModule, downloadModule, videoActivity, storageGuard }));

  // Plex routes
  app.use(createPlexRoutes({ verifyToken, plexModule, configModule }));

  // API Key routes
  app.use(createApiKeyRoutes({ verifyToken }));

  // Read-only status summary for dashboards (session or status API key)
  app.use(createStatusRoutes({ verifyToken, statusSummaryModule, getCachedYtDlpVersion, serverVersion }));

  // Session-authenticated administrator review of external requests
  app.use(createExternalRequestReviewRoutes({
    verifyToken,
    reviewLimiter: externalRequestReviewLimiter,
    requestService: externalRequestService,
  }));

  // Subscription import routes
  app.use(createSubscriptionRoutes({ verifyToken, subscriptionImportModule }));

  // Video detail routes (single video, metadata and streaming)
  app.use(createVideoDetailRoutes({ verifyToken, videosModule, videoMetadataModule, mediaServers }));

  // Playlist routes
  app.use(createPlaylistRoutes({ verifyToken, playlistModule, downloadModule, m3uGenerator, mediaServers, models, channelSettingsModule, ratingMapper, subfolderModule, playlistVideoFilters, playlistDownloadModule, playlistOutputRefresh, storageGuard, folderChoice, membersAccess }));

  // Media server routes
  app.use(createMediaServerRoutes({ verifyToken, configModule, mediaServers, scheduledTaskManager }));

  // Maintenance routes
  app.use(createMaintenanceRoutes({
    verifyToken, videosModule, configModule, scheduledTaskRuns, rescanRunSummary, scheduledTaskManager,
  }));

  // Subfolder registry routes
  app.use(createSubfolderRoutes({ verifyToken, subfolderModule, libraryLayouts }));

  // Library folder listing, detail, media server library check and scan request routes
  app.use(createLibraryFolderRoutes({ verifyToken, libraryFolders, folderDetail, libraryCheck, libraryScanRequest }));

  // One-time support prompt routes
  app.use(createSupportPromptRoutes({ verifyToken, supportPromptModule }));

  // Scheduled task status routes
  app.use(createSchedulesRoutes({ verifyToken, scheduledTaskManager, scheduledTaskRuns, scheduleConfig }));

  // Log file download
  app.use(createLogRoutes({ verifyToken, logFilesModule, configModule }));

  // RSS feeds. The feed itself takes a token in its URL, not a session.
  app.use(createFeedRoutes({ verifyToken, feedLimiter, downloadsFeed }));

  // Sonarr/Radarr bridge. Takes its own key in the query string, not a
  // session, and answers 404 while it is switched off. Callers that register
  // routes without the bridge service (tests) get no /arr namespace.
  if (arrBridge) app.use(createArrBridgeRoutes({ arrBridgeLimiter, arrBridge }));
  // Its Settings endpoints, which do need a session.
  if (arrBridge) app.use(createArrBridgeSettingsRoutes({ verifyToken, arrBridgeConnectionLimiter, arrBridge }));

  // The versioned external API stays unreachable until a deployment opts in
  // explicitly. This fail-closed default is independent of AUTH_ENABLED.
  if (isExternalApiEnabled()) {
    app.use('/external-api/v1', createExternalApiRoutes({
      externalApiAuth,
      externalApiIngressLimiter,
      externalApiLimiter,
      externalApiWriteLimiter,
      recordExternalApiUse,
      serverVersion,
      catalogService: externalCatalogService,
      thumbnailProxy: externalThumbnailProxy,
      externalWorkLimiter: sharedExternalWorkLimiter,
      requestService: externalRequestService,
      quotaService: externalQuotaService,
    }));
  }
  // Do not allow unknown or disabled external routes to fall through to the
  // SPA. Keep the public namespace on the same versioned error contract.
  app.use('/external-api', (req, res) =>
    sendExternalError(res, 404, 'External API route not found', {
      code: 'not_found',
      requestId: req.id,
    })
  );

  // Defensive redirect: /channels -> /subscriptions (frontend handles client-side routing,
  // this fallback covers direct server-side hits during the transition period)
  app.get('/channels', (req, res) => res.redirect(301, '/subscriptions'));
}

module.exports = { registerRoutes };
