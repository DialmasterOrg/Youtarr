/**
 * Asks a connected media server to scan, for callers that tell the user
 * whether the request went through: a move of downloads, and the library
 * check once it finds a library holding a folder after the user's step.
 * Plex refreshes the libraries the caller names, else those mapped to the
 * given folders; Jellyfin and Emby scan every library.
 */

const configModule = require('../configModule');
const plexModule = require('../plexModule');
const logger = require('../../logger');
const serverRegistry = require('./serverRegistry');
const libraryCheck = require('./libraryCheck');
const { RELATION_INSIDE } = require('./libraryMatcher');

const PLEX_SERVER_TYPE = 'plex';
const HTTP_NOT_FOUND = 404;
const UNREACHABLE_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH']);
// axios reports its own timeout as ECONNABORTED (ETIMEDOUT with clarifyTimeoutError).
const TIMEOUT_CODES = new Set(['ETIMEDOUT', 'ECONNABORTED']);
const SCAN_FAILURE = Object.freeze({
  unreachable: 'not reachable',
  timedOut: 'timed out',
  failed: 'request failed',
});
const REQUESTED_BY_LIBRARY_CHECK = 'library check';

// The reason shown beside a scan request that did not go through, in plain
// words: an error's own message names the server's address as the container
// sees it, or its URL with the token.
function scanFailureReason(err) {
  const status = err && err.response && err.response.status;
  if (status) return `HTTP ${status}`;
  const code = err && err.code;
  if (code && code === plexModule.REFRESH_SKIPPED_CODE) return err.message;
  if (UNREACHABLE_CODES.has(code)) return SCAN_FAILURE.unreachable;
  if (TIMEOUT_CODES.has(code)) return SCAN_FAILURE.timedOut;
  return SCAN_FAILURE.failed;
}

function isNotFound(err) {
  return Boolean(err && err.response && err.response.status === HTTP_NOT_FOUND);
}

// Every library is asked; answers the failures in the order of the ids.
async function refreshPlexLibraries(libraryIds) {
  const results = await Promise.allSettled(libraryIds.map((libraryId) => plexModule.refreshLibrary(libraryId, { strict: true })));
  return results.filter((result) => result.status === 'rejected').map((result) => result.reason);
}

// The Plex libraries holding the folders now, by a fresh library check; none
// when the check fails.
async function plexLibrariesHolding(libraryFolders) {
  try {
    const { folders } = await libraryCheck.check({ folders: libraryFolders, serverTypes: [PLEX_SERVER_TYPE] });
    const ids = folders
      .flatMap((folder) => folder.servers)
      .filter((server) => server.serverType === PLEX_SERVER_TYPE)
      .flatMap((server) => server.libraries)
      .filter((library) => library.relation !== RELATION_INSIDE)
      .map((library) => library.id);
    return [...new Set(ids)];
  } catch (err) {
    logger.warn({ err }, 'Could not check which Plex libraries hold the folders');
    return [];
  }
}

// Every named Plex library is asked; the first failure is the request's. When
// every one answers 404 (a library deleted and made again has a new id), the
// libraries holding the folders now are asked instead.
async function refreshNamedPlexLibraries(libraryIds, libraryFolders) {
  const failures = await refreshPlexLibraries(libraryIds);
  if (failures.length === 0) return;
  if (failures.length < libraryIds.length || !failures.every(isNotFound)) throw failures[0];
  const currentIds = await plexLibrariesHolding(libraryFolders);
  if (currentIds.length === 0) throw failures[0];
  logger.info({ libraryIds, currentLibraryIds: currentIds }, 'Named Plex libraries are gone; refreshing the libraries holding the folders now');
  const retryFailures = await refreshPlexLibraries(currentIds);
  if (retryFailures.length > 0) throw retryFailures[0];
}

class LibraryScanRequest {
  /**
   * @param {Object} adapter - A serverRegistry adapter
   * @param {string[]} libraryFolders - Folder names without __ ('' = the main folder)
   * @param {Object} options
   * @param {string} options.requestedBy - What asked, for the log ('move', 'library check')
   * @param {string[]} [options.libraryIds] - Plex only: refresh exactly these libraries instead of
   *   the folders' mapped ones (a new TV folder is mapped only after the check that found its library);
   *   when every one answers 404, the libraries a fresh check finds holding the folders
   * @returns {Promise<{serverType: string, ok: boolean, error: string|null}>} Never rejects
   */
  async requestScan(adapter, libraryFolders, { requestedBy, libraryIds = null }) {
    try {
      if (adapter.serverType === PLEX_SERVER_TYPE && libraryIds && libraryIds.length > 0) {
        await refreshNamedPlexLibraries(libraryIds, libraryFolders);
      } else if (adapter.serverType === PLEX_SERVER_TYPE) {
        await plexModule.refreshLibrariesForSubfolders(libraryFolders.map((folder) => folder || null), { strict: true });
      } else {
        await adapter.triggerLibraryScan(null, { strict: true });
      }
      return { serverType: adapter.serverType, ok: true, error: null };
    } catch (err) {
      const reason = scanFailureReason(err);
      // Not the error itself: an HTTP error carries the request, token included.
      logger.warn({ serverType: adapter.serverType, reason, requestedBy }, 'Could not ask a media server to scan');
      return { serverType: adapter.serverType, ok: false, error: reason };
    }
  }

  /**
   * Ask the connected server of one type to scan, after a library check
   * found a library holding the folders.
   * @param {string} serverType - plex, jellyfin or emby
   * @param {string[]} libraryFolders - Folder names without __ ('' = the main folder)
   * @param {Object} [options]
   * @param {string[]} [options.libraryIds] - Plex libraries the check found holding the folders
   * @returns {Promise<{serverType: string, ok: boolean, error: string|null}|null>} null when no
   *   server of that type is connected
   */
  async requestServerScan(serverType, libraryFolders, { libraryIds = null } = {}) {
    const adapter = serverRegistry.getEnabledAdapters(configModule.getConfig())
      .find((candidate) => candidate.serverType === serverType);
    if (!adapter) return null;
    return this.requestScan(adapter, libraryFolders, { requestedBy: REQUESTED_BY_LIBRARY_CHECK, libraryIds });
  }
}

module.exports = new LibraryScanRequest();
