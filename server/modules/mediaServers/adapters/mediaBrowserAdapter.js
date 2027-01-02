const axios = require('axios');
const BaseAdapter = require('./baseAdapter');
const {
  extractBasename,
  normalizeBaseUrl,
  normalizeLibraryIds,
  LIBRARY_SCAN_PARAMS,
  REQUEST_TIMEOUT_MS,
  isServerUnavailableError,
  describeHttpError,
  MediaServerUnavailableError,
} = require('./baseAdapter');
const logger = require('../../../logger');

// Jellyfin/Emby report playback position in ticks (100ns units).
const TICKS_PER_MS = 10000;

const WATCH_STATE_FILTERS = [{ isPlayed: true }, { filters: 'IsResumable' }];
const WATCH_STATE_PAGE_SIZE = 1000;
// Playlist lookup used to download the whole /Items listing once per file.
// A large server can take longer than REQUEST_TIMEOUT_MS to answer that, so
// the listing is paged the same way watch-state sync already pages.
const ITEM_LOOKUP_PAGE_SIZE = 1000;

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

  async triggerLibraryScan() {
    try {
      await axios.post(`${this.url}/Library/Refresh`, null, { headers: this._headers(), timeout: REQUEST_TIMEOUT_MS });
    } catch (err) {
      logger.warn({ serverType: this.serverType, ...describeHttpError(err) }, 'Media server library refresh request failed');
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
    try {
      const resolved = await this._resolveItemIdsByFilepaths([filepath]);
      return resolved.get(filepath) || null;
    } catch (err) {
      if (err instanceof MediaServerUnavailableError) throw err;
      logger.warn(
        { serverType: this.serverType, ...describeHttpError(err), filepath },
        'Could not look up media server library item by file path'
      );
      return null;
    }
  }

  // List each needed item type once per call, in pages. Callers polling
  // for an in-flight library scan re-call this and must see fresh server state,
  // so the listing is not cached across calls.
  async resolveItemIdsByFilepaths(filepaths) {
    const results = new Map();
    const targets = filepaths || [];
    if (targets.length === 0) return results;
    try {
      const resolved = await this._resolveItemIdsByFilepaths(targets);
      for (const filepath of targets) results.set(filepath, resolved.get(filepath) || null);
      return results;
    } catch (err) {
      if (err instanceof MediaServerUnavailableError) throw err;
      logger.warn(
        { serverType: this.serverType, ...describeHttpError(err) },
        'Could not look up media server library items by file path'
      );
      for (const filepath of targets) results.set(filepath, null);
      return results;
    }
  }

  async _resolveItemIdsByFilepaths(filepaths) {
    const results = new Map();
    const targets = [...new Set(filepaths.filter(Boolean))];
    if (targets.length === 0) return results;

    // Match by filename across different mount views (supports Windows paths
    // via extractBasename which splits on both / and \). Audio-only downloads
    // are Audio items on the server, not Video.
    const needAudio = targets.some((filepath) => /\.mp3$/i.test(extractBasename(filepath)));
    const needVideo = targets.some((filepath) => !/\.mp3$/i.test(extractBasename(filepath)));
    const items = [];
    try {
      if (needVideo) items.push(...await this._listItemsForLookup('Video,Movie,Episode'));
      if (needAudio) items.push(...await this._listItemsForLookup('Audio'));
    } catch (err) {
      if (isServerUnavailableError(err)) throw new MediaServerUnavailableError(describeHttpError(err));
      throw err;
    }

    const idByBasename = new Map();
    for (const item of items) {
      if (!item.Path) continue;
      const base = extractBasename(item.Path);
      if (!idByBasename.has(base)) idByBasename.set(base, item.Id);
    }
    for (const filepath of targets) {
      results.set(filepath, idByBasename.get(extractBasename(filepath)) || null);
    }
    return results;
  }

  async _listItemsForLookup(includeItemTypes) {
    const items = [];
    const seen = new Set();
    for (let startIndex = 0; ; startIndex += ITEM_LOOKUP_PAGE_SIZE) {
      const params = {
        userId: this.userId,
        includeItemTypes,
        ...this._itemListParams(),
        recursive: true,
        fields: 'Path',
        startIndex,
        limit: ITEM_LOOKUP_PAGE_SIZE,
      };
      const res = await axios.get(`${this.url}/Items`, { headers: this._headers(), params, timeout: REQUEST_TIMEOUT_MS });
      const page = res.data?.Items || [];
      let added = 0;
      for (const item of page) {
        if (item.Id && seen.has(item.Id)) continue;
        if (item.Id) seen.add(item.Id);
        items.push(item);
        added += 1;
      }
      // A short page ends the listing. A longer one means the server ignored
      // limit and returned everything. A full page that adds nothing new means
      // the server ignored startIndex.
      if (page.length !== ITEM_LOOKUP_PAGE_SIZE) break;
      if (added === 0) break;
    }
    return items;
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
