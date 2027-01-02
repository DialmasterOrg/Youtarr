const axios = require('axios');
const BaseAdapter = require('./baseAdapter');
const {
  extractBasename,
  bestItemMatchesByPath,
  normalizeBaseUrl,
  normalizeLibraryIds,
  LIBRARY_SCAN_PARAMS,
  REQUEST_TIMEOUT_MS,
  isServerUnavailableError,
  describeHttpError,
  MediaServerUnavailableError,
  UnexpectedLibraryListError,
} = require('./baseAdapter');
const { libraryTypeOf, nfoSaverOf, onlineFetchersOf, needsServerDefaults } = require('./libraryOptions');
const logger = require('../../../logger');

// Jellyfin/Emby report playback position in ticks (100ns units).
const TICKS_PER_MS = 10000;

const WATCH_STATE_FILTERS = [{ isPlayed: true }, { filters: 'IsResumable' }];
const WATCH_STATE_PAGE_SIZE = 1000;
// Statuses meaning an endpoint doesn't exist in this server version.
const MISSING_ENDPOINT_STATUSES = new Set([404, 405]);

// Video Library IDs are typed by hand: an id pasted in upper case or with
// dashes is the same library.
function libraryIdKey(id) {
  return String(id).replace(/-/g, '').toLowerCase();
}

/**
 * Shared adapter for Jellyfin and Emby, which both descend from MediaBrowser
 * and still share most of its REST API. A subclass supplies its settings,
 * `_headers()` and `createPlaylist()`, and overrides the query hooks where its
 * server differs.
 */
class MediaBrowserAdapter extends BaseAdapter {
  /**
   * @param {Object} config - the Youtarr config
   * @param {Object} settings - this server's values from config, as stored
   */
  constructor(config, { serverType, url, apiKey, userId, allUsers, videoLibraryIds }) {
    super(config);
    this.serverType = serverType;
    this.url = normalizeBaseUrl(url);
    this.apiKey = String(apiKey || '').trim();
    this.userId = String(userId || '').trim() || undefined;
    this.allUsers = allUsers !== false;
    this.videoLibraryIds = normalizeLibraryIds(videoLibraryIds);
  }

  _headers() { throw new Error('not implemented'); }

  // Extra query params for every /Items listing.
  _itemListParams() { return {}; }

  // The `fields` value for the watch-state listing.
  _watchStateFields() { return 'Path'; }

  // Where a user's played flag and resume position are written, as
  // [path, query] pairs tried in order while the server lacks the endpoint.
  _watchStateEndpoints(itemId, userId) {
    return {
      played: [[`/Users/${userId}/PlayedItems/${itemId}`, {}]],
      userData: [[`/Users/${userId}/Items/${itemId}/UserData`, {}]],
    };
  }

  async testConnection() {
    try {
      const res = await axios.get(`${this.url}/System/Info`, { headers: this._headers(), timeout: REQUEST_TIMEOUT_MS });
      return { ok: true, version: res.data?.Version };
    } catch (err) {
      const status = err.response?.status;
      if (status === 401 || status === 403) {
        return {
          ok: false,
          error: 'The server is reachable but rejected the API key. Re-copy the key from the server dashboard (select only the key itself) and try again.',
        };
      }
      return { ok: false, error: err.message };
    }
  }

  async listUsers() {
    const res = await axios.get(`${this.url}/Users`, { headers: this._headers(), timeout: REQUEST_TIMEOUT_MS });
    return (res.data || []).map((u) => ({ id: u.Id, name: u.Name }));
  }

  // strict: reject when the request failed, for callers that report whether it went through.
  async triggerLibraryScan(subfolder, { strict = false } = {}) {
    try {
      await axios.post(`${this.url}/Library/Refresh`, null, { headers: this._headers(), timeout: REQUEST_TIMEOUT_MS });
    } catch (err) {
      logger.warn({ serverType: this.serverType, ...describeHttpError(err) }, 'Media server library refresh request failed');
      if (strict) throw err;
    }
  }

  // Only the libraries listed in "Video Library IDs" when any are set, so a
  // download does not rescan unrelated libraries; every library otherwise.
  async refreshAfterDownload() {
    if (this.videoLibraryIds.length === 0) {
      logger.info({ serverType: this.serverType }, 'Refreshing all media server libraries after download');
      return this.triggerLibraryScan();
    }
    logger.info(
      { serverType: this.serverType, libraryIds: this.videoLibraryIds },
      'Refreshing media server video libraries after download'
    );
    await Promise.all(this.videoLibraryIds.map((libraryId) => this._scanLibrary(libraryId)));
  }

  async _scanLibrary(libraryId) {
    try {
      await axios.post(`${this.url}/Items/${encodeURIComponent(libraryId)}/Refresh`, null, {
        headers: this._headers(),
        params: LIBRARY_SCAN_PARAMS,
        timeout: REQUEST_TIMEOUT_MS,
      });
    } catch (err) {
      logger.warn(
        { serverType: this.serverType, ...describeHttpError(err), libraryId },
        'Media server refresh request for a library in Video Library IDs failed'
      );
    }
  }

  async resolveItemIdByFilepath(filepath) {
    // Match by filename across different mount views (supports Windows paths
    // via extractBasename which splits on both / and \).
    const target = extractBasename(filepath);
    // Audio-only downloads are Audio items on the server, not Video.
    const isAudio = /\.mp3$/i.test(target);
    try {
      const params = {
        userId: this.userId,
        includeItemTypes: isAudio ? 'Audio' : 'Video,Movie,Episode',
        ...this._itemListParams(),
        recursive: true,
        fields: 'Path',
      };
      const res = await axios.get(`${this.url}/Items`, { headers: this._headers(), params, timeout: REQUEST_TIMEOUT_MS });
      const items = res.data?.Items || [];
      const match = items.find((i) => i.Path && extractBasename(i.Path) === target);
      return match ? match.Id : null;
    } catch (err) {
      if (isServerUnavailableError(err)) throw new MediaServerUnavailableError(describeHttpError(err));
      logger.warn(
        { serverType: this.serverType, ...describeHttpError(err), filepath },
        'Could not look up media server library item by file path'
      );
      return null;
    }
  }

  // Watch state per target user: every server user when the server's
  // WatchStatusAllUsers setting is on (the default), else just the configured
  // one. Only watched and in-progress items are listed; a whole-server listing
  // takes minutes on large libraries and would outlast the request timeout.
  // Everything unlisted is unwatched, so users listed in full come back as
  // completeUserIds. UserData rides along when enableUserData is set and a
  // userId is supplied (API-key auth returns no UserData otherwise). A failed
  // /Users fetch fails the whole call: silently syncing nobody would
  // masquerade as an empty success.
  async fetchWatchStates() {
    try {
      let users = [];
      let targets;
      if (this.allUsers) {
        const res = await axios.get(`${this.url}/Users`, { headers: this._headers(), timeout: REQUEST_TIMEOUT_MS });
        users = (res.data || []).map((u) => ({ id: String(u.Id), name: u.Name || null }));
        targets = users;
      } else {
        targets = [{ id: this.userId, name: null }];
      }
      const entries = [];
      const completeUserIds = [];
      for (const user of targets) {
        const { items, complete } = await this._listItemsWithWatchState(user.id);
        for (const item of items) {
          if (item.Path) entries.push(this._itemWatchState(item, user.id));
        }
        if (!user.id) continue;
        if (complete) {
          completeUserIds.push(user.id);
        } else {
          logger.warn(
            { serverType: this.serverType, serverUserId: user.id },
            'Media server repeated a page of items; keeping stored watch state for this user'
          );
        }
      }
      return { entries, users, completeUserIds };
    } catch (err) {
      if (isServerUnavailableError(err)) throw new MediaServerUnavailableError(describeHttpError(err));
      throw err;
    }
  }

  // Server-side filters for watched, then in-progress items; combined in one
  // request they must both hold, which matches nothing. An item in both
  // listings is kept once, as watched. `complete` is false when a full page
  // brought nothing new (the server ignored startIndex), so later pages were
  // never seen. Offset paging can also skip an item when the listing shifts
  // mid-sync (an earlier item marked unwatched between two pages); that
  // resets the skipped row until the next sync, which only defers cleanup.
  async _listItemsWithWatchState(userId) {
    const itemsById = new Map();
    let complete = true;
    for (const filter of WATCH_STATE_FILTERS) {
      const seen = new Set();
      for (let startIndex = 0; ; startIndex += WATCH_STATE_PAGE_SIZE) {
        const params = {
          userId,
          includeItemTypes: 'Video,Movie,Episode',
          ...this._itemListParams(),
          recursive: true,
          fields: this._watchStateFields(),
          enableUserData: true,
          sortBy: 'SortName',
          startIndex,
          limit: WATCH_STATE_PAGE_SIZE,
          ...filter,
        };
        const res = await axios.get(`${this.url}/Items`, { headers: this._headers(), params, timeout: REQUEST_TIMEOUT_MS });
        const page = res.data?.Items || [];
        let added = 0;
        for (const item of page) {
          if (seen.has(item.Id)) continue;
          seen.add(item.Id);
          added += 1;
          if (!itemsById.has(item.Id)) itemsById.set(item.Id, item);
        }
        // A short page ends the listing; a longer one means the server
        // ignored limit and returned everything.
        if (page.length !== WATCH_STATE_PAGE_SIZE) break;
        if (added === 0) {
          complete = false;
          break;
        }
      }
    }
    return { items: [...itemsById.values()], complete };
  }

  _itemWatchState(item, serverUserId) {
    const ud = item.UserData || {};
    const played = !!ud.Played;
    const positionTicks = ud.PlaybackPositionTicks != null ? Number(ud.PlaybackPositionTicks) : null;
    let percentWatched = null;
    if (played) {
      percentWatched = 100;
    } else if (ud.PlayedPercentage != null) {
      percentWatched = Math.round(Number(ud.PlayedPercentage) * 10) / 10;
    }
    return {
      path: item.Path,
      serverUserId,
      played,
      playCount: ud.PlayCount != null ? Number(ud.PlayCount) : 0,
      positionMs: positionTicks != null ? Math.round(positionTicks / TICKS_PER_MS) : null,
      percentWatched,
      lastWatchedAt: ud.LastPlayedDate ? new Date(ud.LastPlayedDate) : null,
    };
  }

  // The raw library list. Emby overrides this: its current API lists libraries
  // at /Library/VirtualFolders/Query, in an `Items` wrapper.
  async _listVirtualFolders() {
    const res = await axios.get(`${this.url}/Library/VirtualFolders`, { headers: this._headers(), timeout: REQUEST_TIMEOUT_MS });
    if (!Array.isArray(res.data)) throw new UnexpectedLibraryListError(this.serverType);
    return res.data;
  }

  async listLibraries() {
    const folders = await this._listVirtualFolders();
    let serverMetadataOptions = null;
    if (needsServerDefaults(folders)) {
      try {
        const config = await axios.get(`${this.url}/System/Configuration`, { headers: this._headers(), timeout: REQUEST_TIMEOUT_MS });
        serverMetadataOptions = config.data?.MetadataOptions || null;
      } catch (err) {
        logger.debug({ serverType: this.serverType, ...describeHttpError(err) }, 'Could not read the media server metadata defaults');
      }
    }
    const scanListKeys = new Set(this.videoLibraryIds.map(libraryIdKey));
    return folders.map((folder) => {
      const id = String(folder.ItemId);
      const type = libraryTypeOf(folder.CollectionType);
      return {
        id,
        name: folder.Name || id,
        type,
        locations: (folder.Locations || []).filter(Boolean),
        nfoSaver: nfoSaverOf(folder.LibraryOptions, type, serverMetadataOptions),
        onlineFetchers: onlineFetchersOf(folder.LibraryOptions, type),
        inScanList: scanListKeys.size === 0 ? null : scanListKeys.has(libraryIdKey(id)),
      };
    });
  }

  async sampleItemPaths(library, limit) {
    try {
      const res = await axios.get(`${this.url}/Items`, {
        headers: this._headers(),
        params: {
          userId: this.userId,
          parentId: library.id,
          includeItemTypes: 'Video,Movie,Episode,Audio',
          ...this._itemListParams(),
          recursive: true,
          fields: 'Path',
          limit,
        },
        timeout: REQUEST_TIMEOUT_MS,
      });
      return (res.data?.Items || []).map((item) => item.Path).filter(Boolean).slice(0, limit);
    } catch (err) {
      logger.debug({ serverType: this.serverType, ...describeHttpError(err), libraryId: library.id }, 'Could not sample a media server library');
      return [];
    }
  }

  // Every video item's path, paged, so moved files resolve to the item at
  // their new path rather than a stale one with the same file name. With a
  // scope, only the libraries that hold Youtarr's folders are listed. A full
  // page with nothing new ends a library's listing: the server ignored
  // startIndex and would repeat it forever.
  async resolveItemMatchesByPaths(filepaths, { libraryIds = null, excludePaths = null } = {}) {
    const items = [];
    try {
      const parents = libraryIds ? [...libraryIds] : [undefined];
      for (const parentId of parents) {
        const seen = new Set();
        for (let startIndex = 0; ; startIndex += WATCH_STATE_PAGE_SIZE) {
          const params = {
            userId: this.userId,
            parentId,
            includeItemTypes: 'Video,Movie,Episode',
            ...this._itemListParams(),
            recursive: true,
            fields: 'Path',
            sortBy: 'SortName',
            startIndex,
            limit: WATCH_STATE_PAGE_SIZE,
          };
          const res = await axios.get(`${this.url}/Items`, { headers: this._headers(), params, timeout: REQUEST_TIMEOUT_MS });
          const page = res.data?.Items || [];
          let added = 0;
          for (const item of page) {
            if (seen.has(item.Id)) continue;
            seen.add(item.Id);
            added += 1;
            items.push({ id: item.Id, path: item.Path });
          }
          if (page.length !== WATCH_STATE_PAGE_SIZE || added === 0) break;
        }
      }
    } catch (err) {
      if (isServerUnavailableError(err)) throw new MediaServerUnavailableError(describeHttpError(err));
      throw err;
    }
    return bestItemMatchesByPath(items, filepaths, { excludePaths });
  }

  // A failed request rejects, so the push never writes without having read.
  async getWatchState(itemId, serverUserId) {
    const userId = serverUserId || this.userId;
    let res;
    try {
      res = await axios.get(`${this.url}/Users/${userId}/Items/${itemId}`, { headers: this._headers(), timeout: REQUEST_TIMEOUT_MS });
    } catch (err) {
      if (isServerUnavailableError(err)) throw new MediaServerUnavailableError(describeHttpError(err));
      throw err;
    }
    return res.data ? this._itemWatchState(res.data, String(userId)) : null;
  }

  async setWatchState(itemId, serverUserId, { played, positionMs }) {
    const userId = serverUserId || this.userId;
    const endpoints = this._watchStateEndpoints(itemId, userId);
    if (played) {
      await this._postFirstAvailable(endpoints.played, null);
      return;
    }
    await this._postFirstAvailable(
      endpoints.userData,
      { PlaybackPositionTicks: Math.round((positionMs || 0) * TICKS_PER_MS), Played: false }
    );
  }

  async _postFirstAvailable(endpoints, body) {
    for (let i = 0; i < endpoints.length; i += 1) {
      const [path, params] = endpoints[i];
      try {
        await axios.post(`${this.url}${path}`, body, { headers: this._headers(), params, timeout: REQUEST_TIMEOUT_MS });
        return;
      } catch (err) {
        const last = i === endpoints.length - 1;
        if (last || !MISSING_ENDPOINT_STATUSES.has(err.response?.status)) throw err;
      }
    }
  }

  async replacePlaylistItems(playlistId, itemIds, opts = {}) {
    if (!opts.name) {
      throw new Error('replacePlaylistItems requires opts.name to recreate the playlist');
    }
    // The per-item DELETE /Playlists/{id}/Items endpoint is version-flaky
    // (Jellyfin returns 400 on current versions). Simpler and more reliable:
    // delete the whole playlist via DELETE /Items/{id} and recreate.
    // Tolerate a stale playlistId (e.g. user deleted the playlist manually or
    // the server state drifted): log and fall through to create-fresh.
    try {
      await axios.delete(`${this.url}/Items/${playlistId}`, { headers: this._headers(), timeout: REQUEST_TIMEOUT_MS });
    } catch (err) {
      const status = err.response?.status;
      logger.warn(
        { serverType: this.serverType, status, playlistId },
        'Media server playlist delete failed, creating fresh'
      );
    }
    // An empty playlist cannot be created, so an emptied one stays deleted
    // (id null) until the next sync with items creates it again.
    if (itemIds.length === 0) return { id: null };
    return this.createPlaylist(opts.name, itemIds, { public: !!opts.public, mediaType: opts.mediaType });
  }
}

module.exports = MediaBrowserAdapter;
