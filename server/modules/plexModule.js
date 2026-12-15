const axios = require('axios');
const configModule = require('./configModule');
const logger = require('../logger');

// Plex HTTP request timeout in milliseconds.
// Any call to the local Plex server should complete within a few seconds on
// a healthy LAN; anything longer almost certainly means Plex is unreachable.
// Without this timeout, axios inherits the OS-level TCP retry timeouts which
// can hang for 60+ seconds, leaving the Configuration UI stuck on "Testing..."
// while the user waits for the initial connectivity check to resolve.
const PLEX_REQUEST_TIMEOUT_MS = 10000;

// Why a refresh was not sent; a strict caller shows it to the user. The
// rejection carries REFRESH_SKIPPED_CODE so the caller can tell it apart.
const REFRESH_SKIPPED_CODE = 'PLEX_REFRESH_SKIPPED';
const REFRESH_SKIP_REASONS = Object.freeze({
  notConnected: 'Plex is not connected',
  noLibrary: 'no Plex library is selected',
  invalidLibrary: 'the Plex library ID is not a number',
});

class PlexModule {
  constructor() {}

  getBaseUrl(preferredIp, config, preferredPort, preferredUseHttps) {
    const resolvedConfig = config || configModule.getConfig();
    const managedUrl = (process.env.PLEX_URL || resolvedConfig.plexUrl || '').trim();

    if (managedUrl) {
      return managedUrl.replace(/\/+$/, '');
    }

    const ip = preferredIp || resolvedConfig.plexIP;
    if (!ip) {
      return null;
    }

    const rawPort =
      preferredPort !== undefined && preferredPort !== null && String(preferredPort).trim() !== ''
        ? String(preferredPort).trim()
        : resolvedConfig.plexPort ?? '32400';
    const numericPort = String(rawPort).replace(/[^0-9]/g, '');
    const port = numericPort || '32400';

    const useHttps = preferredUseHttps !== undefined ? preferredUseHttps : resolvedConfig.plexViaHttps;
    const protocol = useHttps ? 'https' : 'http';
    return `${protocol}://${ip}:${port}`;
  }

  /**
   * Get the Plex library ID that should be refreshed for a given resolved subfolder.
   * Falls back to the global plexYoutubeLibraryId when no specific mapping is found.
   * @param {string|null} subfolder - Resolved subfolder name (no __ prefix, null = root)
   * @returns {string} Library ID to refresh
   */
  getLibraryIdForSubfolder(subfolder) {
    const config = configModule.getConfig();
    const raw = config.plexSubfolderLibraryMappings;
    const mappings = Array.isArray(raw) ? raw : [];

    const normalizedSubfolder = subfolder || null;
    const match = mappings
      .filter((m) => m && typeof m === 'object')
      .find((m) => (m.subfolder || null) === normalizedSubfolder);
    return (match && match.libraryId) || config.plexYoutubeLibraryId || '';
  }

  /**
   * Refresh all distinct Plex libraries mapped to the provided subfolders.
   * Deduplicates library IDs so each library is only refreshed once.
   * @param {Array<string|null>} subfolders - Array of resolved subfolder names
   * @param {Object} [options]
   * @param {boolean} [options.strict=false] - Reject with the first failure (a failed or skipped
   *   refresh) once every library was tried, for callers that report whether the request went through.
   *   A folder with no library needs no refresh: that skip rejects only when no library was refreshed.
   * @returns {Promise<void>}
   */
  async refreshLibrariesForSubfolders(subfolders, { strict = false } = {}) {
    const libraryIds = new Set(subfolders.map((sf) => this.getLibraryIdForSubfolder(sf)));
    const results = await Promise.allSettled(
      [...libraryIds].map((libraryId) =>
        this.refreshLibrary(libraryId, { strict })
      )
    );
    if (!strict) return;
    const failures = results.filter((result) => result.status === 'rejected').map((result) => result.reason);
    const noLibrary = (err) => err.code === REFRESH_SKIPPED_CODE && err.message === REFRESH_SKIP_REASONS.noLibrary;
    const failure = failures.find((err) => !noLibrary(err));
    if (failure) throw failure;
    const refreshed = results.some((result) => result.status === 'fulfilled');
    if (failures.length > 0 && !refreshed) throw failures[0];
  }

  async refreshLibrary(libraryId, { strict = false } = {}) {
    const config = configModule.getConfig();
    const resolvedLibraryId = libraryId || config.plexYoutubeLibraryId;
    let skipReason = null;
    try {
      const baseUrl = this.getBaseUrl(config.plexIP, config, config.plexPort, config.plexViaHttps);

      if (!baseUrl || !resolvedLibraryId || !config.plexApiKey) {
        logger.warn('Skipping Plex refresh - missing server details or credentials');
        skipReason = resolvedLibraryId ? REFRESH_SKIP_REASONS.notConnected : REFRESH_SKIP_REASONS.noLibrary;
      } else if (!/^\d+$/.test(String(resolvedLibraryId))) {
        logger.warn({ libraryId: resolvedLibraryId }, 'Skipping Plex refresh - invalid non-numeric library ID');
        skipReason = REFRESH_SKIP_REASONS.invalidLibrary;
      } else {
        logger.info({ libraryId: resolvedLibraryId }, 'Refreshing Plex library');
        const response = await axios.get(
          `${baseUrl}/library/sections/${encodeURIComponent(resolvedLibraryId)}/refresh?X-Plex-Token=${config.plexApiKey}`,
          { timeout: PLEX_REQUEST_TIMEOUT_MS }
        );
        logger.info({ libraryId: resolvedLibraryId }, 'Plex library refresh initiated successfully');
        return response;
      }
    } catch (error) {
      logger.error({ err: error }, 'Failed to refresh Plex library');
      if (error.code === 'ECONNREFUSED') {
        logger.warn('Could not connect to Plex server - continuing without refresh');
      } else if (error.code === 'ECONNABORTED') {
        logger.warn('Plex request timed out - continuing without refresh');
      }
      if (strict) throw error;
      // Return null or empty response to indicate failure, but don't throw
      return null;
    }
    if (strict) throw Object.assign(new Error(skipReason), { code: REFRESH_SKIPPED_CODE });
    return null;
  }

  async getLibraries() {
    const config = configModule.getConfig();
    return this.getLibrariesWithParams(config.plexIP, config.plexApiKey, config.plexPort, config.plexViaHttps);
  }

  async getLibrariesWithParams(plexIP, plexApiKey, plexPort, plexViaHttps) {
    try {
      if (!plexApiKey) {
        logger.warn('Missing Plex API key');
        return [];
      }

      const config = configModule.getConfig();
      const baseUrl = this.getBaseUrl(plexIP, config, plexPort, plexViaHttps);

      if (!baseUrl) {
        logger.warn('Missing Plex server URL');
        return [];
      }

      logger.info(`Attempting to fetch Plex libraries via URL: ${baseUrl}`);

      const response = await axios.get(
        `${baseUrl}/library/sections?X-Plex-Token=${plexApiKey}`,
        { timeout: PLEX_REQUEST_TIMEOUT_MS }
      );

      const libraries = response.data.MediaContainer.Directory.map(
        (directory) => ({
          id: directory.key,
          title: directory.title,
          type: directory.type,
          locations: directory.Location.map((location) => ({
            // map the Location array
            id: location.id,
            path: location.path,
          })),
        })
      );

      return libraries;
    } catch (error) {
      logger.error({ err: error }, 'Failed to get Plex libraries');
      if (error.code === 'ECONNREFUSED') {
        logger.warn('Could not connect to Plex server - returning empty library list');
      } else if (error.code === 'ECONNABORTED') {
        logger.warn('Plex request timed out - returning empty library list');
      }
      // Return empty array instead of throwing to prevent frontend crashes
      return [];
    }
  }

  // Reads /identity to determine whether the Plex server is claimed by a Plex
  // account. Used by the UI to warn that an unclaimed server needs the
  // "unclaimed server" playlist scope for playlists to be visible in Plex Web.
  // claimed is null when the server is unreachable or the response is unexpected.
  async getServerIdentityWithParams(plexIP, plexApiKey, plexPort, plexViaHttps) {
    try {
      const config = configModule.getConfig();
      const baseUrl = this.getBaseUrl(plexIP, config, plexPort, plexViaHttps);
      if (!baseUrl) {
        logger.warn('Missing Plex server URL for identity check');
        return { claimed: null, machineIdentifier: null };
      }

      const params = plexApiKey ? { 'X-Plex-Token': plexApiKey } : {};
      const response = await axios.get(`${baseUrl}/identity`, {
        params,
        timeout: PLEX_REQUEST_TIMEOUT_MS,
      });

      const container = response.data?.MediaContainer || {};
      const claimed = typeof container.claimed === 'boolean' ? container.claimed : null;
      return { claimed, machineIdentifier: container.machineIdentifier || null };
    } catch (error) {
      logger.warn({ err: error }, 'Failed to read Plex server identity');
      return { claimed: null, machineIdentifier: null };
    }
  }

  async getAuthUrl() {
    try {
      const response = await axios.post(
        'https://plex.tv/api/v2/pins',
        { strong: true },
        {
          headers: {
            // Plex can return XML for Axios's default mixed Accept header.
            Accept: 'application/json',
            'X-Plex-Product': 'Youtarr',
            'X-Plex-Client-Identifier': configModule.getConfig().uuid,
          },
        }
      );
      const { id, code } = response.data || {};
      if (!Number.isInteger(id) || id <= 0 || typeof code !== 'string' || !code.trim()) {
        throw new Error('Plex returned an invalid PIN response');
      }
      const authUrl = `https://app.plex.tv/auth#?clientID=${
        configModule.getConfig().uuid
      }&code=${code}&context%5Bdevice%5D%5Bproduct%5D=Youtarr`;
      return { authUrl, pinId: id };
    } catch (error) {
      logger.error({ err: error }, 'Failed to generate Plex auth URL');
      throw error;
    }
  }

  /**
   * Check the PIN with plex.tv and return its auth token to the caller.
   * The token is never written to config here: the Settings page saves it
   * through the authenticated test-connection and config routes.
   * With a key already stored, the token is validated against the configured
   * server and must match the stored key.
   *
   * @returns {Promise<{ authToken: string | null }>}
   */
  async checkPin(pinId) {
    logger.debug({ pinId }, 'Checking Plex PIN');
    let authToken = '';
    try {
      const response = await axios.get(`https://plex.tv/api/v2/pins/${pinId}`, {
        headers: {
          Accept: 'application/json',
          'X-Plex-Client-Identifier': configModule.getConfig().uuid,
        },
      });
      authToken = response.data.authToken;
    } catch (error) {
      logger.error({ err: error, pinId }, 'Failed to check Plex PIN');
      if (error.response && error.response.data) {
        logger.error({ responseData: error.response.data }, 'Plex PIN check error response');
      }
    }

    const currentPlexApiKey = configModule.getConfig().plexApiKey;
    if (!currentPlexApiKey) {
      return { authToken: authToken || null };
    }

    if (authToken) {
      // Verify authToken against your Plex server
      try {
        const config = configModule.getConfig();
        const baseUrl = this.getBaseUrl(config.plexIP, config, config.plexPort, config.plexViaHttps);

        if (!baseUrl) {
          throw new Error('Missing Plex server URL');
        }

        await axios.get(`${baseUrl}/identity`, {
          headers: {
            'X-Plex-Token': authToken,
          },
        });

        if (authToken !== currentPlexApiKey) {
          return { authToken: 'invalid' };
        }
        return { authToken };
      } catch (error) {
        logger.warn({ err: error }, 'Invalid authToken for this Plex server');
        // If the request fails, the authToken is not valid for your server
        throw new Error('Invalid authToken for this server');
      }
    } else {
      logger.debug('No authToken returned from Plex');
      return { authToken: null };
    }
  }
}

module.exports = new PlexModule();
module.exports.REFRESH_SKIPPED_CODE = REFRESH_SKIPPED_CODE;
