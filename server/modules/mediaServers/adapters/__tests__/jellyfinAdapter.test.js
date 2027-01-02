jest.mock('axios');
jest.mock('../../../../logger', () => ({
  info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(),
}));

const axios = require('axios');
const JellyfinAdapter = require('../jellyfinAdapter');

describe('JellyfinAdapter', () => {
  const cfg = { jellyfinUrl: 'http://jf:8096', jellyfinApiKey: 'KEY', jellyfinUserId: 'USR' };

  beforeEach(() => jest.clearAllMocks());

  test('normalizes a URL with a trailing slash and whitespace around the key', () => {
    const adapter = new JellyfinAdapter({
      jellyfinUrl: 'http://jf:8096/ ',
      jellyfinApiKey: ' KEY \n',
      jellyfinUserId: ' USR ',
    });
    expect(adapter.url).toBe('http://jf:8096');
    expect(adapter.apiKey).toBe('KEY');
    expect(adapter.userId).toBe('USR');
  });

  test('leaves userId undefined when not configured', () => {
    const adapter = new JellyfinAdapter({ jellyfinUrl: 'http://jf:8096', jellyfinApiKey: 'KEY' });
    expect(adapter.userId).toBeUndefined();
  });

  test('exposes the serverType contract used by orchestration', () => {
    expect(new JellyfinAdapter(cfg).serverType).toBe('jellyfin');
  });

  test('testConnection returns ok on successful ping', async () => {
    axios.get.mockResolvedValueOnce({ data: { Version: '10.9.0' } });
    const adapter = new JellyfinAdapter(cfg);
    const result = await adapter.testConnection();
    expect(result.ok).toBe(true);
  });

  test('testConnection pings the authenticated System/Info endpoint', async () => {
    axios.get.mockResolvedValueOnce({ data: { Version: '10.9.2' } });
    const adapter = new JellyfinAdapter(cfg);
    const result = await adapter.testConnection();
    expect(result).toEqual({ ok: true, version: '10.9.2' });
    expect(axios.get).toHaveBeenCalledWith(
      'http://jf:8096/System/Info',
      expect.objectContaining({ headers: { Authorization: 'MediaBrowser Token="KEY"' } })
    );
  });

  // Jellyfin 12.0 disables the legacy X-Emby-Token header by default; the
  // Authorization: MediaBrowser scheme is accepted by both 10.x and 12.x.
  test('does not send the legacy X-Emby-Token header', async () => {
    axios.get.mockResolvedValueOnce({ data: { Version: '12.0.0' } });
    const adapter = new JellyfinAdapter(cfg);
    await adapter.testConnection();
    const { headers } = axios.get.mock.calls[0][1];
    expect(headers).not.toHaveProperty('X-Emby-Token');
  });

  test('testConnection reports a rejected API key distinctly from an unreachable server', async () => {
    axios.get.mockRejectedValueOnce({ isAxiosError: true, response: { status: 401 }, message: 'Request failed with status code 401' });
    const adapter = new JellyfinAdapter(cfg);
    const result = await adapter.testConnection();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/rejected the API key/i);
  });

  test('testConnection still reports connection errors by message', async () => {
    axios.get.mockRejectedValueOnce(Object.assign(new Error('connect ECONNREFUSED'), { isAxiosError: true, code: 'ECONNREFUSED' }));
    const adapter = new JellyfinAdapter(cfg);
    const result = await adapter.testConnection();
    expect(result).toEqual({ ok: false, error: 'connect ECONNREFUSED' });
  });

  test('listUsers returns user list', async () => {
    axios.get.mockResolvedValueOnce({ data: [{ Id: 'u1', Name: 'Alice' }, { Id: 'u2', Name: 'Bob' }] });
    const adapter = new JellyfinAdapter(cfg);
    const users = await adapter.listUsers();
    expect(users).toEqual([{ id: 'u1', name: 'Alice' }, { id: 'u2', name: 'Bob' }]);
  });

  test('listUsers throws on failure instead of returning an empty list', async () => {
    const authError = Object.assign(new Error('Request failed with status code 401'), {
      isAxiosError: true,
      response: { status: 401 },
    });
    axios.get.mockRejectedValueOnce(authError);
    const adapter = new JellyfinAdapter(cfg);
    await expect(adapter.listUsers()).rejects.toBe(authError);
  });

  test('createPlaylist POSTs with Name/Ids/UserId/MediaType/IsPublic', async () => {
    axios.post.mockResolvedValueOnce({ data: { Id: 'newplaylistid' } });
    const adapter = new JellyfinAdapter(cfg);
    const result = await adapter.createPlaylist('My PL', ['item1', 'item2'], { public: true });
    expect(result.id).toBe('newplaylistid');
    expect(axios.post).toHaveBeenCalledWith(
      expect.stringContaining('/Playlists'),
      expect.objectContaining({
        Name: 'My PL',
        Ids: ['item1', 'item2'],
        UserId: 'USR',
        MediaType: 'Video',
        IsPublic: true,
      }),
      expect.any(Object)
    );
  });

  test('resolveItemIdByFilepath matches by Path field', async () => {
    axios.get.mockResolvedValueOnce({
      data: {
        Items: [
          { Id: 'A', Path: '/youtube/ChanA/Video 1/v1.mp4' },
          { Id: 'B', Path: '/youtube/ChanB/Video 2/v2.mp4' },
        ],
      },
    });
    const adapter = new JellyfinAdapter(cfg);
    const id = await adapter.resolveItemIdByFilepath('/youtube/ChanB/Video 2/v2.mp4');
    expect(id).toBe('B');
  });

  test('resolveItemIdByFilepath matches by basename across different mount prefixes', async () => {
    axios.get.mockResolvedValueOnce({
      data: {
        Items: [{ Id: 'X', Path: '/mnt/media/youtube/Creator/Video Title [abc123].mp4' }],
      },
    });
    const adapter = new JellyfinAdapter(cfg);
    const id = await adapter.resolveItemIdByFilepath(
      '/usr/src/app/data/Creator/Video Title [abc123] - abc123/Video Title [abc123].mp4'
    );
    expect(id).toBe('X');
  });

  test('resolves a movie inside a collection when grouping is enabled', async () => {
    axios.get.mockImplementationOnce(async (_url, { params }) => ({
      data: { Items: params.collapseBoxSetItems === false
        ? [{ Id: 'movie', Type: 'Movie', Path: '/media/Chan/video.mp4' }]
        : [{ Id: 'collection', Type: 'BoxSet', Path: '/collections/Chan [boxset]' }] },
    }));

    const adapter = new JellyfinAdapter(cfg);
    await expect(adapter.resolveItemIdByFilepath('/youtube/Chan/video.mp4')).resolves.toBe('movie');
  });

  test('replacePlaylistItems deletes old playlist and recreates, returning the new id', async () => {
    axios.delete.mockResolvedValueOnce({});
    axios.post.mockResolvedValueOnce({ data: { Id: 'new-pl-id' } });
    const adapter = new JellyfinAdapter(cfg);

    const result = await adapter.replacePlaylistItems('old-pl-id', ['i1', 'i2'], {
      name: 'YT: Something', public: false,
    });

    expect(axios.delete).toHaveBeenCalledWith(
      expect.stringContaining('/Items/old-pl-id'),
      expect.any(Object),
    );
    expect(axios.post).toHaveBeenCalledWith(
      expect.stringContaining('/Playlists'),
      expect.objectContaining({ Name: 'YT: Something', Ids: ['i1', 'i2'] }),
      expect.any(Object),
    );
    expect(result).toEqual({ id: 'new-pl-id' });
  });

  test('replacePlaylistItems with no items deletes the playlist instead of creating an empty one', async () => {
    axios.delete.mockResolvedValueOnce({});
    const adapter = new JellyfinAdapter(cfg);

    const result = await adapter.replacePlaylistItems('old-pl-id', [], { name: 'YT: Something' });

    expect(axios.delete).toHaveBeenCalledWith(expect.stringContaining('/Items/old-pl-id'), expect.any(Object));
    expect(axios.post).not.toHaveBeenCalled();
    expect(result).toEqual({ id: null });
  });

  test('replacePlaylistItems throws when opts.name is missing', async () => {
    const adapter = new JellyfinAdapter(cfg);
    await expect(adapter.replacePlaylistItems('old', ['i1'], {})).rejects.toThrow(/opts\.name/);
  });

  test('applies a request timeout to HTTP calls', async () => {
    const { REQUEST_TIMEOUT_MS } = require('../baseAdapter');
    axios.get.mockResolvedValueOnce({ data: { Version: '10.9.0' } });
    const adapter = new JellyfinAdapter(cfg);
    await adapter.testConnection();
    expect(axios.get).toHaveBeenCalledWith(
      'http://jf:8096/System/Info',
      expect.objectContaining({ timeout: REQUEST_TIMEOUT_MS })
    );
  });

  test('replacePlaylistItems still creates a fresh playlist when DELETE of stored id fails', async () => {
    axios.delete.mockRejectedValueOnce({ response: { status: 404 } });
    axios.post.mockResolvedValueOnce({ data: { Id: 'new-pl-id' } });
    const adapter = new JellyfinAdapter(cfg);
    const result = await adapter.replacePlaylistItems('stale-id', ['i1'], { name: 'PL' });
    expect(axios.post).toHaveBeenCalled();
    expect(result).toEqual({ id: 'new-pl-id' });
  });

  test('resolveItemIdByFilepath throws MediaServerUnavailableError when the server is unreachable', async () => {
    const { MediaServerUnavailableError } = require('../baseAdapter');
    axios.get.mockRejectedValueOnce({ isAxiosError: true, code: 'ECONNREFUSED', message: 'connect ECONNREFUSED 192.168.1.174:8096' });
    const adapter = new JellyfinAdapter(cfg);
    await expect(adapter.resolveItemIdByFilepath('/x/v.mp4')).rejects.toBeInstanceOf(MediaServerUnavailableError);
  });

  test('resolveItemIdByFilepath throws MediaServerUnavailableError when the server returns 5xx (loading)', async () => {
    const { MediaServerUnavailableError } = require('../baseAdapter');
    axios.get.mockRejectedValueOnce({ isAxiosError: true, response: { status: 503 }, message: 'Request failed with status code 503' });
    const adapter = new JellyfinAdapter(cfg);
    await expect(adapter.resolveItemIdByFilepath('/x/v.mp4')).rejects.toBeInstanceOf(MediaServerUnavailableError);
  });

  test('resolveItemIdByFilepath returns null and logs without the API token on a non-unavailable error', async () => {
    const logger = require('../../../../logger');
    const adapter = new JellyfinAdapter({ ...cfg, jellyfinApiKey: 'SUPER_SECRET_TOKEN' });
    axios.get.mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 404 },
      message: 'Request failed with status code 404',
      config: { headers: { Authorization: 'MediaBrowser Token="SUPER_SECRET_TOKEN"' } },
    });
    const id = await adapter.resolveItemIdByFilepath('/x/v.mp4');
    expect(id).toBeNull();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    const [data] = logger.warn.mock.calls[0];
    expect(data).toMatchObject({ status: 404, filepath: '/x/v.mp4' });
    expect(data).not.toHaveProperty('config');
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('SUPER_SECRET_TOKEN');
  });

  test('resolveItemIdByFilepath uses Audio item types for mp3 files', async () => {
    axios.get.mockResolvedValueOnce({
      data: { Items: [{ Id: 'T1', Path: '/mnt/media/ChanA/Song [aud1].mp3' }] },
    });
    const adapter = new JellyfinAdapter(cfg);
    const id = await adapter.resolveItemIdByFilepath('/youtube/ChanA/Song [aud1].mp3');
    expect(id).toBe('T1');
    expect(axios.get.mock.calls[0][1].params.includeItemTypes).toBe('Audio');
  });

  test('resolveItemIdByFilepath keeps video item types for non-mp3 files', async () => {
    axios.get.mockResolvedValueOnce({ data: { Items: [] } });
    const adapter = new JellyfinAdapter(cfg);
    await adapter.resolveItemIdByFilepath('/youtube/ChanA/Video [v1].mp4');
    expect(axios.get.mock.calls[0][1].params.includeItemTypes).toBe('Video,Movie,Episode');
  });

  test('createPlaylist with mediaType audio sends MediaType Audio', async () => {
    axios.post.mockResolvedValueOnce({ data: { Id: 'pl1' } });
    const adapter = new JellyfinAdapter(cfg);
    await adapter.createPlaylist('YT: Audio PL', ['T1'], { public: false, mediaType: 'audio' });
    expect(axios.post).toHaveBeenCalledWith(
      expect.stringContaining('/Playlists'),
      expect.objectContaining({ MediaType: 'Audio' }),
      expect.any(Object)
    );
  });

  test('replacePlaylistItems recreates with the given mediaType', async () => {
    axios.delete.mockResolvedValueOnce({});
    axios.post.mockResolvedValueOnce({ data: { Id: 'new-id' } });
    const adapter = new JellyfinAdapter(cfg);
    await adapter.replacePlaylistItems('old-id', ['T1'], { name: 'YT: Audio PL', public: false, mediaType: 'audio' });
    expect(axios.post).toHaveBeenCalledWith(
      expect.stringContaining('/Playlists'),
      expect.objectContaining({ MediaType: 'Audio' }),
      expect.any(Object)
    );
  });

  describe('refreshAfterDownload', () => {
    const scanParams = {
      Recursive: true,
      ImageRefreshMode: 'Default',
      MetadataRefreshMode: 'Default',
      ReplaceAllImages: false,
      ReplaceAllMetadata: false,
    };

    test('refreshes every library when no Video Library IDs are set', async () => {
      axios.post.mockResolvedValue({ status: 204 });
      await new JellyfinAdapter(cfg).refreshAfterDownload();

      expect(axios.post).toHaveBeenCalledTimes(1);
      expect(axios.post).toHaveBeenCalledWith(
        'http://jf:8096/Library/Refresh',
        null,
        expect.objectContaining({ headers: { Authorization: 'MediaBrowser Token="KEY"' } })
      );
    });

    test('refreshes only the configured libraries when Video Library IDs are set', async () => {
      axios.post.mockResolvedValue({ status: 204 });
      await new JellyfinAdapter({ ...cfg, jellyfinVideoLibraryIds: ['lib-a', ' lib-b '] }).refreshAfterDownload();

      expect(axios.post).toHaveBeenCalledTimes(2);
      for (const id of ['lib-a', 'lib-b']) {
        expect(axios.post).toHaveBeenCalledWith(
          `http://jf:8096/Items/${id}/Refresh`,
          null,
          expect.objectContaining({
            headers: { Authorization: 'MediaBrowser Token="KEY"' },
            params: scanParams,
            timeout: expect.any(Number),
          })
        );
      }
    });

    test('URL-encodes a library id', async () => {
      axios.post.mockResolvedValue({ status: 204 });
      await new JellyfinAdapter({ ...cfg, jellyfinVideoLibraryIds: ['a/b'] }).refreshAfterDownload();

      expect(axios.post.mock.calls[0][0]).toBe('http://jf:8096/Items/a%2Fb/Refresh');
    });

    test('warns about a library that fails and still refreshes the others', async () => {
      const logger = require('../../../../logger');
      axios.post
        .mockRejectedValueOnce({ isAxiosError: true, response: { status: 400 }, message: 'Request failed with status code 400' })
        .mockResolvedValueOnce({ status: 204 });

      await expect(
        new JellyfinAdapter({ ...cfg, jellyfinVideoLibraryIds: ['bad', 'good'] }).refreshAfterDownload()
      ).resolves.toBeUndefined();

      expect(axios.post).toHaveBeenCalledTimes(2);
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ status: 400, libraryId: 'bad' }),
        expect.stringMatching(/Video Library IDs/)
      );
    });

    test('does not reject when the full refresh fails', async () => {
      const logger = require('../../../../logger');
      axios.post.mockRejectedValueOnce({ isAxiosError: true, code: 'ECONNREFUSED', message: 'connect ECONNREFUSED' });

      await expect(new JellyfinAdapter(cfg).refreshAfterDownload()).resolves.toBeUndefined();
      expect(logger.warn).toHaveBeenCalledTimes(1);
    });
  });

  describe('triggerLibraryScan', () => {
    const unauthorized = {
      isAxiosError: true,
      response: { status: 401 },
      message: 'Request failed with status code 401',
      config: { headers: { Authorization: 'MediaBrowser Token="KEY"' } },
    };

    test('rejects in strict mode after logging the failure', async () => {
      const logger = require('../../../../logger');
      axios.post.mockRejectedValueOnce(unauthorized);

      await expect(new JellyfinAdapter(cfg).triggerLibraryScan(null, { strict: true })).rejects.toBe(unauthorized);

      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ serverType: 'jellyfin', status: 401 }),
        'Media server library refresh request failed'
      );
    });

    test('resolves without strict mode when the request fails', async () => {
      axios.post.mockRejectedValueOnce(unauthorized);

      await expect(new JellyfinAdapter(cfg).triggerLibraryScan(null)).resolves.toBeUndefined();
    });

    test('resolves in strict mode when the request goes through', async () => {
      axios.post.mockResolvedValueOnce({ status: 204 });

      await expect(new JellyfinAdapter(cfg).triggerLibraryScan(null, { strict: true })).resolves.toBeUndefined();
      expect(axios.post).toHaveBeenCalledWith('http://jf:8096/Library/Refresh', null, expect.any(Object));
    });
  });

  describe('fetchWatchStates', () => {
    const singleUserCfg = { ...cfg, jellyfinWatchStatusAllUsers: false };
    const isWatchedQuery = (params) => params.isPlayed === true;
    const itemsCalls = () => axios.get.mock.calls.filter(([url]) => url.endsWith('/Items'));

    // Answers the watched listing with `watched` and the in-progress listing
    // with `inProgress`, per user id.
    const serveItems = ({ users = [], watched = {}, inProgress = {} } = {}) => {
      axios.get.mockImplementation(async (url, { params }) => {
        if (url.endsWith('/Users')) return { data: users };
        const byUser = isWatchedQuery(params) ? watched : inProgress;
        return { data: { Items: params.startIndex === 0 ? (byUser[params.userId] || []) : [] } };
      });
    };

    afterEach(() => axios.get.mockReset());

    test.each([false, true])('fetches individual movie watch states with collection grouping (allUsers=%s)', async (allUsers) => {
      const groupedResponse = async (url, { params }) => {
        if (url.endsWith('/Users')) {
          return { data: [{ Id: 'u1', Name: 'Alice' }, { Id: 'u2', Name: 'Bob' }] };
        }
        return { data: { Items: params.collapseBoxSetItems === false
          ? [{
            Id: 'movie', Type: 'Movie', Path: '/media/Chan/video.mp4',
            UserData: { Played: params.userId !== 'u2', PlayCount: params.userId !== 'u2' ? 1 : 0 },
          }]
          : [{ Id: 'collection', Type: 'BoxSet', Path: '/collections/Chan [boxset]' }] } };
      };
      axios.get.mockImplementation(groupedResponse);

      const adapter = new JellyfinAdapter({ ...cfg, jellyfinWatchStatusAllUsers: allUsers });
      const { entries } = await adapter.fetchWatchStates();
      expect(entries.map(({ path, serverUserId, played }) => ({ path, serverUserId, played }))).toEqual(
        (allUsers ? ['u1', 'u2'] : ['USR']).map((serverUserId) => ({
          path: '/media/Chan/video.mp4', serverUserId, played: serverUserId !== 'u2',
        }))
      );
    });

    test('maps UserData fields including ticks-to-ms conversion', async () => {
      serveItems({
        watched: {
          USR: [
            {
              Id: 'A',
              Path: '/media/Chan/Video A [id1].mp4',
              UserData: { Played: true, PlayCount: 3, PlaybackPositionTicks: 0, LastPlayedDate: '2026-07-10T12:00:00Z' },
            },
            { Id: 'C', UserData: { Played: true } }, // no Path -> excluded
          ],
        },
        inProgress: {
          USR: [{
            Id: 'B',
            Path: '/media/Chan/Video B [id2].mp4',
            UserData: { Played: false, PlayCount: 0, PlaybackPositionTicks: 1500000000, PlayedPercentage: 25 },
          }],
        },
      });

      const adapter = new JellyfinAdapter(singleUserCfg);
      const { entries, users } = await adapter.fetchWatchStates();

      expect(users).toEqual([]);
      expect(entries).toHaveLength(2);
      expect(entries[0]).toEqual({
        path: '/media/Chan/Video A [id1].mp4',
        serverUserId: 'USR',
        played: true,
        playCount: 3,
        positionMs: 0,
        percentWatched: 100,
        lastWatchedAt: new Date('2026-07-10T12:00:00Z'),
      });
      expect(entries[1].positionMs).toBe(150000);
      expect(entries[1].percentWatched).toBe(25);
      expect(entries[1].played).toBe(false);
    });

    test('requests items with UserData enabled for the configured user', async () => {
      serveItems();
      const adapter = new JellyfinAdapter(singleUserCfg);
      await adapter.fetchWatchStates();
      expect(axios.get).toHaveBeenCalledWith(
        expect.stringContaining('/Items'),
        expect.objectContaining({
          params: expect.objectContaining({
            userId: 'USR',
            enableUserData: true,
            fields: 'Path',
          }),
        })
      );
    });

    test('lists every user when all-users is enabled (the default)', async () => {
      serveItems({
        users: [{ Id: 'u1', Name: 'Alice' }, { Id: 'u2', Name: 'Bob' }],
        watched: { u1: [{ Id: 'a', Path: '/m/a.mp4', UserData: { Played: true, PlayCount: 2 } }] },
        inProgress: { u2: [{ Id: 'a', Path: '/m/a.mp4', UserData: { Played: false, PlaybackPositionTicks: 10 } }] },
      });

      const adapter = new JellyfinAdapter(cfg);
      const { entries, users } = await adapter.fetchWatchStates();

      expect(users).toEqual([{ id: 'u1', name: 'Alice' }, { id: 'u2', name: 'Bob' }]);
      expect(entries.map((e) => e.serverUserId)).toEqual(['u1', 'u2']);
    });

    test('asks the server for watched and in-progress items only', async () => {
      serveItems();
      await new JellyfinAdapter(singleUserCfg).fetchWatchStates();

      expect(itemsCalls().map(([, { params }]) => ({ isPlayed: params.isPlayed, filters: params.filters })))
        .toEqual([{ isPlayed: true, filters: undefined }, { isPlayed: undefined, filters: 'IsResumable' }]);
    });

    test('reports every listed user as complete', async () => {
      serveItems({ users: [{ Id: 'u1', Name: 'Alice' }, { Id: 'u2', Name: 'Bob' }] });
      const { completeUserIds } = await new JellyfinAdapter(cfg).fetchWatchStates();
      expect(completeUserIds).toEqual(['u1', 'u2']);
    });

    test('reports the configured user as complete in single-user mode', async () => {
      serveItems();
      const { completeUserIds } = await new JellyfinAdapter(singleUserCfg).fetchWatchStates();
      expect(completeUserIds).toEqual(['USR']);
    });

    test('keeps an item returned by both listings once, as watched', async () => {
      const item = (played) => ({ Id: 'A', Path: '/m/a.mp4', UserData: { Played: played, PlaybackPositionTicks: 10 } });
      serveItems({ watched: { USR: [item(true)] }, inProgress: { USR: [item(false)] } });

      const { entries } = await new JellyfinAdapter(singleUserCfg).fetchWatchStates();

      expect(entries.map((e) => e.played)).toEqual([true]);
    });

    test('pages through a listing until a short page', async () => {
      const page = (start, count) => Array.from({ length: count }, (_, i) => ({
        Id: `w${start + i}`, Path: `/m/w${start + i}.mp4`, UserData: { Played: true },
      }));
      axios.get.mockImplementation(async (url, { params }) => {
        if (!isWatchedQuery(params)) return { data: { Items: [] } };
        return { data: { Items: params.startIndex === 0 ? page(0, params.limit) : page(params.limit, 3) } };
      });

      const { entries } = await new JellyfinAdapter(singleUserCfg).fetchWatchStates();

      expect(entries).toHaveLength(itemsCalls()[0][1].params.limit + 3);
    });

    test('stops paging when the server ignores startIndex', async () => {
      axios.get.mockImplementation(async (url, { params }) => ({
        data: { Items: Array.from({ length: params.limit }, (_, i) => ({ Id: `w${i}`, Path: `/m/w${i}.mp4`, UserData: { Played: isWatchedQuery(params) } })) },
      }));

      const { entries } = await new JellyfinAdapter(singleUserCfg).fetchWatchStates();

      expect(entries).toHaveLength(itemsCalls()[0][1].params.limit);
    });

    test('does not report a user as complete when the server ignores startIndex', async () => {
      axios.get.mockImplementation(async (url, { params }) => ({
        data: { Items: Array.from({ length: params.limit }, (_, i) => ({ Id: `w${i}`, Path: `/m/w${i}.mp4`, UserData: { Played: true } })) },
      }));

      const { completeUserIds } = await new JellyfinAdapter(singleUserCfg).fetchWatchStates();

      expect(completeUserIds).toEqual([]);
    });

    test('treats a page longer than the limit as the whole listing', async () => {
      axios.get.mockImplementation(async (url, { params }) => ({
        data: { Items: Array.from({ length: params.limit + 5 }, (_, i) => ({ Id: `w${i}`, Path: `/m/w${i}.mp4`, UserData: { Played: true } })) },
      }));

      const { entries, completeUserIds } = await new JellyfinAdapter(singleUserCfg).fetchWatchStates();

      expect({ entries: entries.length, completeUserIds }).toEqual({
        entries: itemsCalls()[0][1].params.limit + 5, completeUserIds: ['USR'],
      });
    });

    test('fails the fetch when the user listing fails', async () => {
      const forbidden = new Error('Request failed with status code 403');
      forbidden.isAxiosError = true;
      forbidden.response = { status: 403 };
      axios.get.mockRejectedValueOnce(forbidden);
      const adapter = new JellyfinAdapter(cfg);
      await expect(adapter.fetchWatchStates()).rejects.toThrow('403');
    });

    test('throws MediaServerUnavailableError when the server is unreachable', async () => {
      const { MediaServerUnavailableError } = require('../baseAdapter');
      const err = new Error('timeout');
      err.isAxiosError = true;
      err.code = 'ETIMEDOUT';
      axios.get.mockRejectedValueOnce(err);
      const adapter = new JellyfinAdapter(singleUserCfg);
      await expect(adapter.fetchWatchStates()).rejects.toBeInstanceOf(MediaServerUnavailableError);
    });
  });

  describe('push-back after a reorganize', () => {
    const notFound = () => Object.assign(new Error('not found'), { response: { status: 404 } });

    test('reads one user\'s state of an item before a push', async () => {
      axios.get.mockResolvedValueOnce({ data: { Path: '/m/x.mp4', UserData: { Played: true, PlayCount: 2, PlaybackPositionTicks: 0, LastPlayedDate: '2026-10-01T10:00:00Z' } } });
      const state = await new JellyfinAdapter(cfg).getWatchState('ITEM', 'U2');
      expect(axios.get).toHaveBeenCalledWith('http://jf:8096/Users/U2/Items/ITEM', expect.anything());
      expect(state).toMatchObject({ played: true, playCount: 2, positionMs: 0, lastWatchedAt: new Date('2026-10-01T10:00:00Z') });
    });

    test('rejects when the item state cannot be read, so the push writes nothing', async () => {
      const failure = notFound();
      axios.get.mockRejectedValueOnce(failure);
      await expect(new JellyfinAdapter(cfg).getWatchState('ITEM', 'U2')).rejects.toBe(failure);
    });

    test('rejects with MediaServerUnavailableError when the server is unreachable', async () => {
      const { MediaServerUnavailableError } = require('../baseAdapter');
      axios.get.mockRejectedValueOnce(Object.assign(new Error('connect ECONNREFUSED'), { isAxiosError: true, code: 'ECONNREFUSED' }));
      await expect(new JellyfinAdapter(cfg).getWatchState('ITEM', 'U2')).rejects.toBeInstanceOf(MediaServerUnavailableError);
    });

    test('resolves null when the server answers with no item', async () => {
      axios.get.mockResolvedValueOnce({ data: '' });
      await expect(new JellyfinAdapter(cfg).getWatchState('ITEM', 'U2')).resolves.toBeNull();
    });

    test('marks an item played for a user through the 10.9+ endpoint', async () => {
      axios.post.mockResolvedValueOnce({});
      await new JellyfinAdapter(cfg).setWatchState('ITEM', 'U2', { played: true, positionMs: null });
      expect(axios.post).toHaveBeenCalledWith('http://jf:8096/UserPlayedItems/ITEM', null,
        expect.objectContaining({ params: { userId: 'U2' } }));
    });

    test('falls back to the legacy played endpoint on older servers', async () => {
      axios.post.mockRejectedValueOnce(notFound()).mockResolvedValueOnce({});
      await new JellyfinAdapter(cfg).setWatchState('ITEM', 'U2', { played: true, positionMs: null });
      expect(axios.post).toHaveBeenLastCalledWith('http://jf:8096/Users/U2/PlayedItems/ITEM', null, expect.anything());
    });

    test('sets a resume position in ticks', async () => {
      axios.post.mockResolvedValueOnce({});
      await new JellyfinAdapter(cfg).setWatchState('ITEM', 'U2', { played: false, positionMs: 1500 });
      expect(axios.post).toHaveBeenCalledWith('http://jf:8096/UserItems/ITEM/UserData',
        { PlaybackPositionTicks: 15000000, Played: false }, expect.objectContaining({ params: { userId: 'U2' } }));
    });

    test('does not fall back on other errors', async () => {
      axios.post.mockRejectedValueOnce(Object.assign(new Error('denied'), { response: { status: 401 } }));
      await expect(new JellyfinAdapter(cfg).setWatchState('ITEM', 'U2', { played: true })).rejects.toThrow('denied');
      expect(axios.post).toHaveBeenCalledTimes(1);
    });

    test('resolves a moved file to the item at its new path, not a stale one with the same name', async () => {
      axios.get.mockResolvedValueOnce({ data: { Items: [
        { Id: 'OLD', Path: '/media/Old/Season 2024/S2024E01 - T [id1].mp4' },
        { Id: 'NEW', Path: '/media/__TV/Chan/Season 2024/S2024E01 - T [id1].mp4' },
      ] } });
      const matches = await new JellyfinAdapter(cfg).resolveItemMatchesByPaths(['/data/__TV/Chan/Season 2024/S2024E01 - T [id1].mp4']);
      expect(matches.get('/data/__TV/Chan/Season 2024/S2024E01 - T [id1].mp4'))
        .toEqual({ id: 'NEW', score: 4, path: '/media/__TV/Chan/Season 2024/S2024E01 - T [id1].mp4', tied: false });
    });

    test('lists the individual videos of collections when resolving moved files', async () => {
      axios.get.mockResolvedValueOnce({ data: { Items: [] } });
      await new JellyfinAdapter(cfg).resolveItemMatchesByPaths(['/data/x [id1].mp4']);
      expect(axios.get.mock.calls[0][1].params).toEqual(expect.objectContaining({ collapseBoxSetItems: false }));
    });

    test('pages through the library to resolve moved files', async () => {
      const fullPage = Array.from({ length: 1000 }, (_, i) => ({ Id: `X${i}`, Path: `/m/other/f${i} [x${i}].mp4` }));
      axios.get
        .mockResolvedValueOnce({ data: { Items: fullPage } })
        .mockResolvedValueOnce({ data: { Items: [{ Id: 'HIT', Path: '/m/__TV/Chan/Season 2024/E [id1].mp4' }] } });
      const matches = await new JellyfinAdapter(cfg).resolveItemMatchesByPaths(['/data/__TV/Chan/Season 2024/E [id1].mp4']);
      expect(axios.get).toHaveBeenCalledTimes(2);
      expect(axios.get.mock.calls[1][1].params.startIndex).toBe(1000);
      expect(matches.get('/data/__TV/Chan/Season 2024/E [id1].mp4')).toEqual({ id: 'HIT', score: 4, path: '/m/__TV/Chan/Season 2024/E [id1].mp4', tied: false });
    });

    test('stops paging when the server repeats a full page', async () => {
      const fullPage = Array.from({ length: 1000 }, (_, i) => ({ Id: `X${i}`, Path: `/m/other/f${i} [x${i}].mp4` }));
      // A third request would get no response and reject.
      axios.get
        .mockResolvedValueOnce({ data: { Items: fullPage } })
        .mockResolvedValueOnce({ data: { Items: fullPage } });
      await new JellyfinAdapter(cfg).resolveItemMatchesByPaths(['/data/x [id1].mp4']);
      expect(axios.get).toHaveBeenCalledTimes(2);
    });

    test('never takes the item at an excluded path for a moved file', async () => {
      axios.get.mockResolvedValueOnce({ data: { Items: [
        { Id: 'OLD', Path: '/media/yt/Chan/V/a [id1].mp4' },
        { Id: 'NEW', Path: '/videos/Chan/V/a [id1].mp4' },
      ] } });
      const target = '/data/__Videos/Chan/V/a [id1].mp4';
      const matches = await new JellyfinAdapter(cfg).resolveItemMatchesByPaths([target], { excludePaths: ['/media/yt/Chan/V/a [id1].mp4'] });
      expect(matches.get(target)).toEqual({ id: 'NEW', score: 3, path: '/videos/Chan/V/a [id1].mp4', tied: false });
    });

    test('reports an unreachable server while resolving moved files', async () => {
      const { MediaServerUnavailableError } = require('../baseAdapter');
      axios.get.mockRejectedValueOnce(Object.assign(new Error('connect ECONNREFUSED'), { isAxiosError: true, code: 'ECONNREFUSED' }));
      await expect(new JellyfinAdapter(cfg).resolveItemMatchesByPaths(['/data/x [id1].mp4'])).rejects.toBeInstanceOf(MediaServerUnavailableError);
    });
  });

  describe('library check', () => {
    const virtualFolder = (overrides = {}) => ({
      Name: 'TV', ItemId: 'lib1', CollectionType: 'tvshows', Locations: ['/media/__TV Shows'],
      LibraryOptions: { SaveLocalMetadata: false, MetadataSavers: [], TypeOptions: [{ Type: 'Series', MetadataFetchers: [] }] },
      ...overrides,
    });

    test('lists libraries with their type, locations and metadata settings', async () => {
      axios.get.mockResolvedValueOnce({ data: [virtualFolder()] });

      const libraries = await new JellyfinAdapter(cfg).listLibraries();

      expect(axios.get).toHaveBeenCalledWith('http://jf:8096/Library/VirtualFolders', expect.any(Object));
      expect(libraries).toEqual([{
        id: 'lib1', name: 'TV', type: 'tv', locations: ['/media/__TV Shows'], nfoSaver: false, onlineFetchers: false, inScanList: null,
      }]);
    });

    test('reads a library without CollectionType as Mixed', async () => {
      axios.get.mockResolvedValueOnce({ data: [virtualFolder({ CollectionType: undefined })] });

      const [library] = await new JellyfinAdapter(cfg).listLibraries();

      expect(library.type).toBe('mixed');
    });

    test('reads the server default when a library leaves its savers unset', async () => {
      axios.get
        .mockResolvedValueOnce({ data: [virtualFolder({ LibraryOptions: { SaveLocalMetadata: true, MetadataSavers: null } })] })
        .mockResolvedValueOnce({ data: { MetadataOptions: [{ ItemType: 'Series', DisabledMetadataSavers: [] }] } });

      const [library] = await new JellyfinAdapter(cfg).listLibraries();

      expect(axios.get).toHaveBeenLastCalledWith('http://jf:8096/System/Configuration', expect.any(Object));
      expect(library.nfoSaver).toBe(true);
    });

    test('reports inScanList as null when no Video Library IDs are set', async () => {
      axios.get.mockResolvedValueOnce({ data: [virtualFolder()] });

      const [library] = await new JellyfinAdapter(cfg).listLibraries();

      expect(library.inScanList).toBeNull();
    });

    test('reports inScanList true for a listed library and false for an unlisted one', async () => {
      axios.get.mockResolvedValueOnce({ data: [virtualFolder(), virtualFolder({ ItemId: 'lib2', Name: 'Other' })] });

      const libraries = await new JellyfinAdapter({ ...cfg, jellyfinVideoLibraryIds: ['lib1'] }).listLibraries();

      expect(libraries.map((l) => l.inScanList)).toEqual([true, false]);
    });

    test.each([
      ['in upper case', 'F137A2DD21BBC1B99AA5C0F6BF02A805'],
      ['with dashes', 'f137a2dd-21bb-c1b9-9aa5-c0f6bf02a805'],
    ])('reports inScanList true for a library id listed %s', async (_label, listed) => {
      axios.get.mockResolvedValueOnce({ data: [virtualFolder({ ItemId: 'f137a2dd21bbc1b99aa5c0f6bf02a805' })] });

      const [library] = await new JellyfinAdapter({ ...cfg, jellyfinVideoLibraryIds: [listed] }).listLibraries();

      expect(library.inScanList).toBe(true);
    });

    test.each([
      ['an HTML page', '<html><body>Sign in</body></html>'],
      ['a JSON error object', { error: 'Unauthorized' }],
    ])('rejects listing libraries when the server answers %s', async (_label, data) => {
      axios.get.mockResolvedValueOnce({ data });

      await expect(new JellyfinAdapter(cfg).listLibraries()).rejects.toThrow(
        'Jellyfin answered with something that is not a library list. Check the server address in Youtarr\'s settings.'
      );
    });

    test('lists no libraries when the server has none', async () => {
      axios.get.mockResolvedValueOnce({ data: [] });

      expect(await new JellyfinAdapter(cfg).listLibraries()).toEqual([]);
    });

    test('rejects listing libraries when the server answers 401', async () => {
      axios.get.mockRejectedValueOnce(Object.assign(new Error('unauthorized'), { isAxiosError: true, response: { status: 401 } }));

      await expect(new JellyfinAdapter(cfg).listLibraries()).rejects.toThrow('unauthorized');
    });

    test('rejects listing libraries when the request times out', async () => {
      axios.get.mockRejectedValueOnce(Object.assign(new Error('timeout of 30000ms exceeded'), { isAxiosError: true, code: 'ECONNABORTED' }));

      await expect(new JellyfinAdapter(cfg).listLibraries()).rejects.toThrow('timeout');
    });

    test('samples a few file paths from one library', async () => {
      axios.get.mockResolvedValueOnce({ data: { Items: [{ Path: '/media/a.mp4' }, { Path: null }, { Path: '/media/b.mp4' }] } });

      const paths = await new JellyfinAdapter(cfg).sampleItemPaths({ id: 'lib1', type: 'tv' }, 10);

      expect(paths).toEqual(['/media/a.mp4', '/media/b.mp4']);
      expect(axios.get).toHaveBeenCalledWith('http://jf:8096/Items', expect.objectContaining({
        params: expect.objectContaining({ parentId: 'lib1', limit: 10 }),
      }));
    });

    test('resolves no samples when the request fails', async () => {
      axios.get.mockRejectedValueOnce(new Error('boom'));

      expect(await new JellyfinAdapter(cfg).sampleItemPaths({ id: 'lib1', type: 'tv' }, 10)).toEqual([]);
    });

    test('resolves no samples for a library with no items', async () => {
      axios.get.mockResolvedValueOnce({ data: { Items: [] } });

      expect(await new JellyfinAdapter(cfg).sampleItemPaths({ id: 'lib1', type: 'tv' }, 10)).toEqual([]);
    });

    test('lists only the scoped libraries when looking up moved files', async () => {
      axios.get
        .mockResolvedValueOnce({ data: { Items: [{ Id: 'A', Path: '/media/__TV Shows/Chan/Season 2024/E [id1].mp4' }] } })
        .mockResolvedValueOnce({ data: { Items: [] } });

      await new JellyfinAdapter(cfg).resolveItemMatchesByPaths(['/data/__TV Shows/Chan/Season 2024/E [id1].mp4'], {
        libraryIds: new Set(['lib1', 'lib2']),
      });

      const parents = axios.get.mock.calls.map(([, options]) => options.params.parentId);
      expect(parents).toEqual(['lib1', 'lib2']);
    });
  });
});
