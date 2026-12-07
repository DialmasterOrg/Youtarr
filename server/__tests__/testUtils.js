// Test utility module, not a test suite: jest's testMatch only collects
// *.test.js files, so this helper is never run directly.

/**
 * Finds route handlers in an Express app, including nested routers
 * @param {Object} app - Express application
 * @param {string} method - HTTP method (get, post, etc.)
 * @param {string} routePath - Route path to find
 * @param {boolean} debug - Enable debug output
 * @returns {Array} Array of handler functions for the route
 */
const findRouteHandlers = (app, method, routePath, debug = false) => {
  const stack = app?._router?.stack || [];

  if (debug) {
    console.error(`Looking for ${method.toUpperCase()} ${routePath}`);
    console.error(`App router stack has ${stack.length} layers`);
  }

  // First, try to find the route directly on the app
  for (const layer of stack) {
    if (debug && layer.route) {
      console.error(`  Direct route: ${layer.route.path}, methods: ${JSON.stringify(layer.route.methods)}`);
    }
    if (layer.route && layer.route.path === routePath && layer.route.methods[method]) {
      return layer.route.stack.map((routeLayer) => routeLayer.handle);
    }
  }

  // If not found directly, search in nested routers
  // Express Router middleware can be identified by having a handle function with its own stack
  for (const layer of stack) {
    // Check if this layer has a handle with a stack (indicates it's a router)
    if (layer.handle && layer.handle.stack && Array.isArray(layer.handle.stack)) {
      if (debug) {
        console.error(`  Router layer (${layer.name}): ${layer.handle.stack.length} nested routes`);
      }
      const routerStack = layer.handle.stack;
      for (const routerLayer of routerStack) {
        if (debug && routerLayer.route) {
          console.error(`    Nested route: ${routerLayer.route.path}, methods: ${JSON.stringify(routerLayer.route.methods)}`);
        }
        if (routerLayer.route && routerLayer.route.path === routePath && routerLayer.route.methods[method]) {
          return routerLayer.route.stack.map((routeLayer) => routeLayer.handle);
        }
      }
    }
  }

  throw new Error(`Route ${method.toUpperCase()} ${routePath} not found`);
};

/**
 * Finds a single route handler (the last one in the chain) in an Express app
 * @param {Object} app - Express application
 * @param {string} method - HTTP method (get, post, etc.)
 * @param {string} routePath - Route path to find
 * @returns {Function} The route handler function
 */
const findRouteHandler = (app, method, routePath) => {
  const handlers = findRouteHandlers(app, method, routePath);
  return handlers[handlers.length - 1];
};

/**
 * Runs a route's full handler chain (route-level middleware such as
 * verifyToken included) against mock req/res objects, stopping at the first
 * handler that responds instead of calling next().
 * @param {Object} app - Express application
 * @param {string} method - HTTP method (get, post, etc.)
 * @param {string} routePath - Route path to run
 * @param {Object} req - Mock request
 * @param {Object} res - Mock response
 */
const runRouteHandlers = async (app, method, routePath, req, res) => {
  const handlers = findRouteHandlers(app, method, routePath);
  for (const handler of handlers) {
    let nextCalled = false;
    await handler(req, res, (err) => {
      if (err) {
        throw err;
      }
      nextCalled = true;
    });
    if (!nextCalled) {
      return;
    }
  }
};

/**
 * Registers jest.doMock stand-ins for the tvShows modules (no TV folders), so
 * a harness that mocks the database by hand never loads their real models.
 * Call it where the harness registers its other module mocks.
 */
const mockTvShowsModules = () => {
  const libraryLayouts = {
    load: jest.fn().mockResolvedValue(undefined),
    layoutOf: jest.fn().mockReturnValue('videos'),
    isTvFolder: jest.fn().mockReturnValue(false),
    tvFolderName: jest.fn().mockReturnValue(null),
    hasTvFolders: jest.fn().mockReturnValue(false),
    tvFolderNames: jest.fn().mockReturnValue([]),
    noteFolder: jest.fn(),
    forgetFolder: jest.fn(),
    reset: jest.fn(),
  };
  const folderChoice = {
    videosFolderProblem: jest.fn().mockReturnValue(null),
    channelFolderProblem: jest.fn().mockReturnValue(null),
  };
  const mainFolder = {
    describeMainFolderUse: jest.fn().mockResolvedValue({
      inUse: false, channels: 0, playlists: 0, isDefault: false, folders: [],
    }),
  };
  const channelLayout = {
    MESSAGES: {
      mp3: 'TV shows are video-only. Change this channel\'s download type to Video Only first.',
      running: 'Wait for the current download to finish before switching this channel between Videos and TV show.',
      moveRequired: 'This channel has downloaded videos. Review the move to switch it.',
      moveRequiredWhenSubscribing: 'This channel has downloaded videos. Subscribe to it first, then switch it in Channel Settings > TV Show.',
    },
    checkChannelSettingsChange: jest.fn().mockResolvedValue({
      oldTvFolder: null, newTvFolder: null, involvesTv: false, folderChanged: false,
    }),
    applyChannelFolderChange: jest.fn().mockResolvedValue(null),
    resolveLayoutTarget: jest.fn().mockResolvedValue('##USE_GLOBAL_DEFAULT##'),
    getChannelTvState: jest.fn().mockResolvedValue({
      layout: 'videos', libraryFolder: '', folderPath: null, show: null, tvFolders: [],
      defaultFolder: '', hasDownloads: false, canSwitch: true,
    }),
  };
  const channelFolders = {
    channelTvFolder: jest.fn().mockReturnValue(null),
    showDirectory: jest.fn(),
    tvFolderDirectory: jest.fn(),
    isTvFolderDirectory: jest.fn().mockReturnValue(false),
    layoutWhere: jest.fn().mockReturnValue(null),
    tvChannelIdsAmong: jest.fn().mockResolvedValue(new Set()),
    channelHasDownloads: jest.fn().mockResolvedValue(false),
  };
  const showStore = { findChannelShow: jest.fn().mockResolvedValue(null) };
  const episodeInfo = { getEpisodeInfoMap: jest.fn().mockResolvedValue(new Map()) };
  const episodePlacement = { rewriteEpisodeNfo: jest.fn().mockResolvedValue(false) };
  const folderVideos = {
    videosInFolder: jest.fn().mockResolvedValue([]),
    countVideosByFolder: jest.fn().mockResolvedValue(new Map()),
  };
  jest.doMock('../modules/tvShows/channelFolders', () => channelFolders);
  jest.doMock('../modules/tvShows/showStore', () => showStore);
  jest.doMock('../modules/tvShows/episodeInfo', () => episodeInfo);
  jest.doMock('../modules/tvShows/episodePlacement', () => episodePlacement);
  jest.doMock('../modules/tvShows/libraryLayouts', () => libraryLayouts);
  jest.doMock('../modules/tvShows/folderChoice', () => folderChoice);
  jest.doMock('../modules/tvShows/mainFolder', () => mainFolder);
  jest.doMock('../modules/tvShows/channelLayout', () => channelLayout);
  const folderUsage = {
    chosenFolderOf: jest.fn().mockReturnValue(''),
    effectiveFolderOf: jest.fn().mockReturnValue(''),
    describeUsage: jest.fn().mockImplementation(async (folders) => folders),
  };
  const folderDetail = {
    MAIN_FOLDER_KEY: '~main',
    getFolderDetail: jest.fn().mockResolvedValue({}),
  };
  const libraryFolders = { listLibraryFolders: jest.fn().mockResolvedValue([]) };
  const titleShowStore = {
    loadChannelsWithShows: jest.fn().mockResolvedValue(true),
    hasActiveShows: jest.fn().mockReturnValue(false),
  };
  const archiveSuppressor = { initialize: jest.fn(), flush: jest.fn().mockResolvedValue(undefined) };
  const titleShowQueries = {
    showEpisodeIds: jest.fn().mockResolvedValue(null),
    countActiveByChannel: jest.fn().mockResolvedValue(new Map()),
    youtubeIdsForShow: jest.fn().mockResolvedValue(new Set()),
    plannedEpisodes: jest.fn().mockResolvedValue(new Map()),
  };
  const titleShowService = {
    getChannelShows: jest.fn(),
    createShow: jest.fn(),
    updateShow: jest.fn(),
    retireShow: jest.fn(),
    restoreShow: jest.fn(),
    reorderShows: jest.fn(),
    recheck: jest.fn(),
    setShowOnly: jest.fn(),
    preview: jest.fn(),
    useDuplicateCopy: jest.fn(),
    missingEpisodes: jest.fn(),
    getVideoEpisode: jest.fn(),
    assignEpisode: jest.fn(),
  };
  jest.doMock('../modules/tvShows/folderVideos', () => folderVideos);
  jest.doMock('../modules/tvShows/folderUsage', () => folderUsage);
  jest.doMock('../modules/tvShows/folderDetail', () => folderDetail);
  jest.doMock('../modules/tvShows/libraryFolders', () => libraryFolders);
  jest.doMock('../modules/tvShows/titleShowStore', () => titleShowStore);
  jest.doMock('../modules/tvShows/titleShowQueries', () => titleShowQueries);
  jest.doMock('../modules/tvShows/titleShowService', () => titleShowService);
  jest.doMock('../modules/tvShows/archiveSuppressor', () => archiveSuppressor);
  jest.doMock('../modules/tvShows', () => ({
    libraryLayouts, folderChoice, mainFolder, channelLayout, folderVideos, folderUsage, folderDetail, libraryFolders,
    titleShowStore, titleShowQueries, titleShowService,
  }));
};

/**
 * Registers a jest.doMock stand-in for the reorganize runner (no move ever
 * ran), and for the aggregator server.js requires, whose lock and constants
 * stay the real dependency-free modules. Call it where the harness registers
 * its other module mocks.
 * @returns {{runner: Object}}
 */
const mockReorganizeModules = () => {
  const runner = {
    initialize: jest.fn(),
    guardInterrupted: jest.fn().mockResolvedValue(undefined),
    releaseGuard: jest.fn(),
    recover: jest.fn().mockResolvedValue(undefined),
    blocker: jest.fn().mockResolvedValue(null),
    preview: jest.fn(),
    start: jest.fn(),
    retry: jest.fn(),
    libraryEdits: jest.fn().mockResolvedValue([]),
    getRun: jest.fn().mockResolvedValue(null),
    summary: jest.fn().mockResolvedValue({ activeRun: null, lastMainFolderRun: null, watchState: [] }),
    channelState: jest.fn().mockResolvedValue({ running: false, runId: null, unmoved: null }),
    EXCLUSIVE_TASK_IDS: [
      'videoRescanFrequency', 'archiveBackfillFrequency', 'autoRemovalFrequency', 'watchStatusSyncFrequency', 'ytdlpUpdateFrequency',
    ],
  };
  jest.doMock('../modules/reorganize/runner', () => runner);
  jest.doMock('../modules/mediaServers/watchStatusHolds', () => ({
    restoreProgress: jest.fn().mockResolvedValue([]),
  }));
  jest.doMock('../modules/reorganize', () => ({
    runner,
    lock: require('../modules/reorganize/reorganizeLock'),
    constants: require('../modules/reorganize/constants'),
  }));
  return { runner };
};

module.exports = {
  mockTvShowsModules,
  mockReorganizeModules,
  findRouteHandlers,
  findRouteHandler,
  runRouteHandlers
};

