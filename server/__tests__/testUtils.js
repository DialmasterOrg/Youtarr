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
  jest.doMock('../modules/tvShows/libraryLayouts', () => libraryLayouts);
  jest.doMock('../modules/tvShows/folderChoice', () => folderChoice);
  jest.doMock('../modules/tvShows/mainFolder', () => mainFolder);
  jest.doMock('../modules/tvShows', () => ({ libraryLayouts, folderChoice, mainFolder }));
};

module.exports = {
  mockTvShowsModules,
  findRouteHandlers,
  findRouteHandler,
  runRouteHandlers
};

