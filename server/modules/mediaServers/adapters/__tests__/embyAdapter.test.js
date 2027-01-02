jest.mock('axios');
jest.mock('../../../../logger', () => ({
  info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(),
}));

const axios = require('axios');
const EmbyAdapter = require('../embyAdapter');

describe('EmbyAdapter', () => {
  const cfg = { embyUrl: 'http://emby:8096', embyApiKey: 'KEY', embyUserId: 'USR' };

  beforeEach(() => jest.clearAllMocks());

  test('normalizes a URL with a trailing slash and whitespace around the key', () => {
    const adapter = new EmbyAdapter({
      embyUrl: 'http://emby:8096/ ',
      embyApiKey: ' KEY \n',
      embyUserId: ' USR ',
    });
    expect(adapter.url).toBe('http://emby:8096');
    expect(adapter.apiKey).toBe('KEY');
    expect(adapter.userId).toBe('USR');
  });

  test('leaves userId undefined when not configured', () => {
    const adapter = new EmbyAdapter({ embyUrl: 'http://emby:8096', embyApiKey: 'KEY' });
    expect(adapter.userId).toBeUndefined();
  });

  test('exposes the serverType contract used by orchestration', () => {
    expect(new EmbyAdapter(cfg).serverType).toBe('emby');
  });

  test('testConnection returns ok on successful ping', async () => {
    axios.get.mockResolvedValueOnce({ data: { Version: '4.8.0' } });
    const adapter = new EmbyAdapter(cfg);
    const result = await adapter.testConnection();
    expect(result.ok).toBe(true);
  });

  test('testConnection pings the authenticated System/Info endpoint', async () => {
    axios.get.mockResolvedValueOnce({ data: { Version: '4.9.2' } });
    const adapter = new EmbyAdapter(cfg);
    const result = await adapter.testConnection();
    expect(result).toEqual({ ok: true, version: '4.9.2' });
    expect(axios.get).toHaveBeenCalledWith(
      'http://emby:8096/System/Info',
      expect.objectContaining({ headers: { 'X-Emby-Token': 'KEY' } })
    );
  });

  test('testConnection reports a rejected API key distinctly from an unreachable server', async () => {
    axios.get.mockRejectedValueOnce({ isAxiosError: true, response: { status: 401 }, message: 'Request failed with status code 401' });
    const adapter = new EmbyAdapter(cfg);
    const result = await adapter.testConnection();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/rejected the API key/i);
  });

  test('testConnection still reports connection errors by message', async () => {
    axios.get.mockRejectedValueOnce(Object.assign(new Error('connect ECONNREFUSED'), { isAxiosError: true, code: 'ECONNREFUSED' }));
    const adapter = new EmbyAdapter(cfg);
    const result = await adapter.testConnection();
    expect(result).toEqual({ ok: false, error: 'connect ECONNREFUSED' });
  });

  test('listUsers returns user list', async () => {
    axios.get.mockResolvedValueOnce({ data: [{ Id: 'u1', Name: 'Alice' }, { Id: 'u2', Name: 'Bob' }] });
    const adapter = new EmbyAdapter(cfg);
    const users = await adapter.listUsers();
    expect(users).toEqual([{ id: 'u1', name: 'Alice' }, { id: 'u2', name: 'Bob' }]);
  });

  test('listUsers throws on failure instead of returning an empty list', async () => {
    const authError = Object.assign(new Error('Request failed with status code 401'), {
      isAxiosError: true,
      response: { status: 401 },
    });
    axios.get.mockRejectedValueOnce(authError);
    const adapter = new EmbyAdapter(cfg);
    await expect(adapter.listUsers()).rejects.toBe(authError);
  });

  test('createPlaylist POSTs with query params and CSV Ids (Emby-style)', async () => {
    axios.post.mockResolvedValueOnce({ data: { Id: 'newplaylistid' } });
    const adapter = new EmbyAdapter(cfg);
    const result = await adapter.createPlaylist('My PL', ['item1', 'item2']);
    expect(result.id).toBe('newplaylistid');
    // Emby expects the body to be null and the data in query params with Ids
    // joined by commas. Sending a JSON body (as Jellyfin accepts) yields a 500.
    expect(axios.post).toHaveBeenCalledWith(
      expect.stringContaining('/Playlists'),
      null,
      expect.objectContaining({
        params: expect.objectContaining({
          Name: 'My PL',
          Ids: 'item1,item2',
          UserId: 'USR',
          MediaType: 'Video',
        }),
      })
    );
  });

  const playlistsCall = () =>
    axios.post.mock.calls.find((c) => String(c[0]).includes('/Playlists'));

  test('createPlaylist with public:false is owner-scoped (UserId present)', async () => {
    axios.post.mockResolvedValueOnce({ data: { Id: 'pl-2' } });
    const adapter = new EmbyAdapter(cfg);
    await adapter.createPlaylist('My PL', ['item1'], { public: false });
    expect(axios.post).toHaveBeenCalledWith(
      expect.stringContaining('/Playlists'),
      null,
      expect.objectContaining({ params: expect.objectContaining({ UserId: 'USR' }) }),
    );
  });

  test('createPlaylist with public:true omits UserId (server-global playlist)', async () => {
    axios.post.mockResolvedValueOnce({ data: { Id: 'pl-1' } });
    const adapter = new EmbyAdapter(cfg);
    await adapter.createPlaylist('My PL', ['item1'], { public: true });
    expect(playlistsCall()[2].params).not.toHaveProperty('UserId');
  });

  test('replacePlaylistItems with public:true recreates as a server-global playlist', async () => {
    axios.delete.mockResolvedValueOnce({});
    axios.post.mockResolvedValueOnce({ data: { Id: 'recreated-id' } });
    const adapter = new EmbyAdapter(cfg);
    const result = await adapter.replacePlaylistItems('old-id', ['i1'], { name: 'YT: PL', public: true });
    expect(playlistsCall()[2].params).not.toHaveProperty('UserId');
    expect(result).toEqual({ id: 'recreated-id' });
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
    const adapter = new EmbyAdapter(cfg);
    const id = await adapter.resolveItemIdByFilepath('/youtube/ChanB/Video 2/v2.mp4');
    expect(id).toBe('B');
  });

  test('resolveItemIdByFilepath matches by basename across different mount prefixes', async () => {
    axios.get.mockResolvedValueOnce({
      data: {
        Items: [{ Id: 'Y', Path: '/mnt/media/youtube/Creator/Video Title [abc123].mp4' }],
      },
    });
    const adapter = new EmbyAdapter(cfg);
    const id = await adapter.resolveItemIdByFilepath(
      '/usr/src/app/data/Creator/Video Title [abc123] - abc123/Video Title [abc123].mp4'
    );
    expect(id).toBe('Y');
  });

  test('replacePlaylistItems deletes old playlist and recreates, returning the new id', async () => {
    axios.delete.mockResolvedValueOnce({});
    axios.post.mockResolvedValueOnce({ data: { Id: 'new-pl-id' } });
    const adapter = new EmbyAdapter(cfg);

    const result = await adapter.replacePlaylistItems('old-pl-id', ['i1', 'i2'], {
      name: 'YT: Something', public: false,
    });

    expect(axios.delete).toHaveBeenCalledWith(
      expect.stringContaining('/Items/old-pl-id'),
      expect.any(Object),
    );
    expect(axios.post).toHaveBeenCalledWith(
      expect.stringContaining('/Playlists'),
      null,
      expect.objectContaining({
        params: expect.objectContaining({ Name: 'YT: Something', Ids: 'i1,i2' }),
      }),
    );
    expect(result).toEqual({ id: 'new-pl-id' });
  });

  test('replacePlaylistItems with no items deletes the playlist instead of creating an empty one', async () => {
    axios.delete.mockResolvedValueOnce({});
    const adapter = new EmbyAdapter(cfg);

    const result = await adapter.replacePlaylistItems('old-pl-id', [], { name: 'YT: Something' });

    expect(axios.delete).toHaveBeenCalledWith(expect.stringContaining('/Items/old-pl-id'), expect.any(Object));
    expect(axios.post).not.toHaveBeenCalled();
    expect(result).toEqual({ id: null });
  });

  test('replacePlaylistItems still creates a fresh playlist when DELETE of stored id fails', async () => {
    axios.delete.mockRejectedValueOnce({ response: { status: 400 } });
    axios.post.mockResolvedValueOnce({ data: { Id: 'new-pl-id' } });
    const adapter = new EmbyAdapter(cfg);
    const result = await adapter.replacePlaylistItems('stale-id', ['i1'], { name: 'PL' });
    expect(axios.post).toHaveBeenCalled();
    expect(result).toEqual({ id: 'new-pl-id' });
  });

  test('applies a request timeout to HTTP calls', async () => {
    const { REQUEST_TIMEOUT_MS } = require('../baseAdapter');
    axios.get.mockResolvedValueOnce({ data: { Version: '4.8' } });
    const adapter = new EmbyAdapter(cfg);
    await adapter.testConnection();
    expect(axios.get).toHaveBeenCalledWith(
      expect.stringContaining('/System/Info'),
      expect.objectContaining({ timeout: REQUEST_TIMEOUT_MS })
    );
  });

  test('resolveItemIdByFilepath throws MediaServerUnavailableError when the server is unreachable', async () => {
    const { MediaServerUnavailableError } = require('../baseAdapter');
    axios.get.mockRejectedValueOnce({ isAxiosError: true, code: 'ETIMEDOUT', message: 'timeout of 30000ms exceeded' });
    const adapter = new EmbyAdapter(cfg);
    await expect(adapter.resolveItemIdByFilepath('/x/v.mp4')).rejects.toBeInstanceOf(MediaServerUnavailableError);
  });

  test('resolveItemIdByFilepath throws MediaServerUnavailableError when the server returns 5xx', async () => {
    const { MediaServerUnavailableError } = require('../baseAdapter');
    axios.get.mockRejectedValueOnce({ isAxiosError: true, response: { status: 500 }, message: 'Request failed with status code 500' });
    const adapter = new EmbyAdapter(cfg);
    await expect(adapter.resolveItemIdByFilepath('/x/v.mp4')).rejects.toBeInstanceOf(MediaServerUnavailableError);
  });

  test('resolveItemIdByFilepath returns null and logs without the API token on a non-unavailable error', async () => {
    const logger = require('../../../../logger');
    const adapter = new EmbyAdapter({ ...cfg, embyApiKey: 'SUPER_SECRET_TOKEN' });
    axios.get.mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 404 },
      message: 'Request failed with status code 404',
      config: { headers: { 'X-Emby-Token': 'SUPER_SECRET_TOKEN' } },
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
    const adapter = new EmbyAdapter(cfg);
    const id = await adapter.resolveItemIdByFilepath('/youtube/ChanA/Song [aud1].mp3');
    expect(id).toBe('T1');
    expect(axios.get.mock.calls[0][1].params.includeItemTypes).toBe('Audio');
  });

  test('resolveItemIdByFilepath keeps video item types for non-mp3 files', async () => {
    axios.get.mockResolvedValueOnce({ data: { Items: [] } });
    const adapter = new EmbyAdapter(cfg);
    await adapter.resolveItemIdByFilepath('/youtube/ChanA/Video [v1].mp4');
    expect(axios.get.mock.calls[0][1].params.includeItemTypes).toBe('Video,Movie,Episode');
  });

  test('resolveItemIdByFilepath leaves out the Jellyfin-only collapseBoxSetItems option', async () => {
    axios.get.mockResolvedValueOnce({ data: { Items: [] } });
    await new EmbyAdapter(cfg).resolveItemIdByFilepath('/youtube/ChanA/Video [v1].mp4');
    expect(axios.get.mock.calls[0][1].params).not.toHaveProperty('collapseBoxSetItems');
  });

  test('createPlaylist with mediaType audio sends MediaType Audio', async () => {
    axios.post.mockResolvedValueOnce({ data: { Id: 'pl1' } });
    const adapter = new EmbyAdapter(cfg);
    await adapter.createPlaylist('YT: Audio PL', ['T1'], { public: false, mediaType: 'audio' });
    expect(axios.post.mock.calls[0][2].params.MediaType).toBe('Audio');
  });

  test('replacePlaylistItems recreates with the given mediaType', async () => {
    axios.delete.mockResolvedValueOnce({});
    axios.post.mockResolvedValueOnce({ data: { Id: 'new-id' } });
    const adapter = new EmbyAdapter(cfg);
    await adapter.replacePlaylistItems('old-id', ['T1'], { name: 'YT: Audio PL', public: false, mediaType: 'audio' });
    expect(axios.post.mock.calls[0][2].params.MediaType).toBe('Audio');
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
      await new EmbyAdapter(cfg).refreshAfterDownload();

      expect(axios.post).toHaveBeenCalledTimes(1);
      expect(axios.post).toHaveBeenCalledWith(
        'http://emby:8096/Library/Refresh',
        null,
        expect.objectContaining({ headers: { 'X-Emby-Token': 'KEY' } })
      );
    });

    test('refreshes only the configured libraries when Video Library IDs are set', async () => {
      axios.post.mockResolvedValue({ status: 204 });
      await new EmbyAdapter({ ...cfg, embyVideoLibraryIds: ['14438', ' 14545 '] }).refreshAfterDownload();

      expect(axios.post).toHaveBeenCalledTimes(2);
      for (const id of ['14438', '14545']) {
        expect(axios.post).toHaveBeenCalledWith(
          `http://emby:8096/Items/${id}/Refresh`,
          null,
          expect.objectContaining({
            headers: { 'X-Emby-Token': 'KEY' },
            params: scanParams,
            timeout: expect.any(Number),
          })
        );
      }
    });

    test('URL-encodes a library id', async () => {
      axios.post.mockResolvedValue({ status: 204 });
      await new EmbyAdapter({ ...cfg, embyVideoLibraryIds: ['a/b'] }).refreshAfterDownload();

      expect(axios.post.mock.calls[0][0]).toBe('http://emby:8096/Items/a%2Fb/Refresh');
    });

    test('warns about a library that fails and still refreshes the others', async () => {
      const logger = require('../../../../logger');
      axios.post
        .mockRejectedValueOnce({ isAxiosError: true, response: { status: 500 }, message: 'Request failed with status code 500' })
        .mockResolvedValueOnce({ status: 204 });

      await expect(
        new EmbyAdapter({ ...cfg, embyVideoLibraryIds: ['bad', 'good'] }).refreshAfterDownload()
      ).resolves.toBeUndefined();

      expect(axios.post).toHaveBeenCalledTimes(2);
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ status: 500, libraryId: 'bad' }),
        expect.stringMatching(/Video Library IDs/)
      );
    });

    test('does not reject when the full refresh fails', async () => {
      const logger = require('../../../../logger');
      axios.post.mockRejectedValueOnce({ isAxiosError: true, code: 'ECONNREFUSED', message: 'connect ECONNREFUSED' });

      await expect(new EmbyAdapter(cfg).refreshAfterDownload()).resolves.toBeUndefined();
      expect(logger.warn).toHaveBeenCalledTimes(1);
    });
  });

  describe('fetchWatchStates', () => {
    const singleUserCfg = { ...cfg, embyWatchStatusAllUsers: false };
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

      const adapter = new EmbyAdapter(singleUserCfg);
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
      const adapter = new EmbyAdapter(singleUserCfg);
      await adapter.fetchWatchStates();
      // Emby list responses drop LastPlayedDate and zero PlayCount unless the
      // UserData* fields are requested explicitly.
      expect(axios.get).toHaveBeenCalledWith(
        expect.stringContaining('/Items'),
        expect.objectContaining({
          params: expect.objectContaining({
            userId: 'USR',
            enableUserData: true,
            fields: 'Path,UserDataLastPlayedDate,UserDataPlayCount',
          }),
        })
      );
    });

    test('leaves the Jellyfin-only collapseBoxSetItems option out of both listings', async () => {
      serveItems();
      await new EmbyAdapter(singleUserCfg).fetchWatchStates();
      expect(itemsCalls().map(([, { params }]) => 'collapseBoxSetItems' in params)).toEqual([false, false]);
    });

    test('lists every user when all-users is enabled (the default)', async () => {
      serveItems({
        users: [{ Id: 'u1', Name: 'Alice' }, { Id: 'u2', Name: 'Bob' }],
        watched: { u1: [{ Id: 'a', Path: '/m/a.mp4', UserData: { Played: true, PlayCount: 2 } }] },
        inProgress: { u2: [{ Id: 'a', Path: '/m/a.mp4', UserData: { Played: false, PlaybackPositionTicks: 10 } }] },
      });

      const adapter = new EmbyAdapter(cfg);
      const { entries, users } = await adapter.fetchWatchStates();

      expect(users).toEqual([{ id: 'u1', name: 'Alice' }, { id: 'u2', name: 'Bob' }]);
      expect(entries.map((e) => e.serverUserId)).toEqual(['u1', 'u2']);
    });

    test('asks the server for watched and in-progress items only', async () => {
      serveItems();
      await new EmbyAdapter(singleUserCfg).fetchWatchStates();

      expect(itemsCalls().map(([, { params }]) => ({ isPlayed: params.isPlayed, filters: params.filters })))
        .toEqual([{ isPlayed: true, filters: undefined }, { isPlayed: undefined, filters: 'IsResumable' }]);
    });

    test('reports every listed user as complete', async () => {
      serveItems({ users: [{ Id: 'u1', Name: 'Alice' }, { Id: 'u2', Name: 'Bob' }] });
      const { completeUserIds } = await new EmbyAdapter(cfg).fetchWatchStates();
      expect(completeUserIds).toEqual(['u1', 'u2']);
    });

    test('reports the configured user as complete in single-user mode', async () => {
      serveItems();
      const { completeUserIds } = await new EmbyAdapter(singleUserCfg).fetchWatchStates();
      expect(completeUserIds).toEqual(['USR']);
    });

    test('keeps an item returned by both listings once, as watched', async () => {
      const item = (played) => ({ Id: 'A', Path: '/m/a.mp4', UserData: { Played: played, PlaybackPositionTicks: 10 } });
      serveItems({ watched: { USR: [item(true)] }, inProgress: { USR: [item(false)] } });

      const { entries } = await new EmbyAdapter(singleUserCfg).fetchWatchStates();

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

      const { entries } = await new EmbyAdapter(singleUserCfg).fetchWatchStates();

      expect(entries).toHaveLength(itemsCalls()[0][1].params.limit + 3);
    });

    test('stops paging when the server ignores startIndex', async () => {
      axios.get.mockImplementation(async (url, { params }) => ({
        data: { Items: Array.from({ length: params.limit }, (_, i) => ({ Id: `w${i}`, Path: `/m/w${i}.mp4`, UserData: { Played: isWatchedQuery(params) } })) },
      }));

      const { entries } = await new EmbyAdapter(singleUserCfg).fetchWatchStates();

      expect(entries).toHaveLength(itemsCalls()[0][1].params.limit);
    });

    test('does not report a user as complete when the server ignores startIndex', async () => {
      axios.get.mockImplementation(async (url, { params }) => ({
        data: { Items: Array.from({ length: params.limit }, (_, i) => ({ Id: `w${i}`, Path: `/m/w${i}.mp4`, UserData: { Played: true } })) },
      }));

      const { completeUserIds } = await new EmbyAdapter(singleUserCfg).fetchWatchStates();

      expect(completeUserIds).toEqual([]);
    });

    test('treats a page longer than the limit as the whole listing', async () => {
      axios.get.mockImplementation(async (url, { params }) => ({
        data: { Items: Array.from({ length: params.limit + 5 }, (_, i) => ({ Id: `w${i}`, Path: `/m/w${i}.mp4`, UserData: { Played: true } })) },
      }));

      const { entries, completeUserIds } = await new EmbyAdapter(singleUserCfg).fetchWatchStates();

      expect({ entries: entries.length, completeUserIds }).toEqual({
        entries: itemsCalls()[0][1].params.limit + 5, completeUserIds: ['USR'],
      });
    });

    test('fails the fetch when the user listing fails', async () => {
      const forbidden = new Error('Request failed with status code 403');
      forbidden.isAxiosError = true;
      forbidden.response = { status: 403 };
      axios.get.mockRejectedValueOnce(forbidden);
      const adapter = new EmbyAdapter(cfg);
      await expect(adapter.fetchWatchStates()).rejects.toThrow('403');
    });

    test('throws MediaServerUnavailableError when the server is unreachable', async () => {
      const { MediaServerUnavailableError } = require('../baseAdapter');
      const err = new Error('timeout');
      err.isAxiosError = true;
      err.code = 'ETIMEDOUT';
      axios.get.mockRejectedValueOnce(err);
      const adapter = new EmbyAdapter(singleUserCfg);
      await expect(adapter.fetchWatchStates()).rejects.toBeInstanceOf(MediaServerUnavailableError);
    });
  });

  // The lookup and the state read are shared with Jellyfin and tested there.
  describe('push-back after a reorganize', () => {
    test('marks an item played for a user', async () => {
      axios.post.mockResolvedValueOnce({});
      await new EmbyAdapter(cfg).setWatchState('ITEM', 'U2', { played: true, positionMs: null });
      expect(axios.post).toHaveBeenCalledWith('http://emby:8096/Users/U2/PlayedItems/ITEM', null, expect.anything());
    });

    test('sets a resume position in ticks', async () => {
      axios.post.mockResolvedValueOnce({});
      await new EmbyAdapter(cfg).setWatchState('ITEM', 'U2', { played: false, positionMs: 2000 });
      expect(axios.post).toHaveBeenCalledWith('http://emby:8096/Users/U2/Items/ITEM/UserData',
        { PlaybackPositionTicks: 20000000, Played: false }, expect.anything());
    });

    test('has no other endpoint to fall back to when the write is refused', async () => {
      axios.post.mockRejectedValueOnce(Object.assign(new Error('not found'), { response: { status: 404 } }));
      await expect(new EmbyAdapter(cfg).setWatchState('ITEM', 'U2', { played: true })).rejects.toThrow('not found');
      expect(axios.post).toHaveBeenCalledTimes(1);
    });

    test('resolves moved files without the Jellyfin-only collection parameter', async () => {
      axios.get.mockResolvedValueOnce({ data: { Items: [{ Id: 'HIT', Path: '/m/__TV/Chan/Season 2024/E [id1].mp4' }] } });
      const matches = await new EmbyAdapter(cfg).resolveItemMatchesByPaths(['/data/__TV/Chan/Season 2024/E [id1].mp4']);
      expect(axios.get.mock.calls[0][1].params).not.toHaveProperty('collapseBoxSetItems');
      expect(matches.get('/data/__TV/Chan/Season 2024/E [id1].mp4')).toEqual({ id: 'HIT', score: 4, path: '/m/__TV/Chan/Season 2024/E [id1].mp4', tied: false });
    });
  });

  describe('library check', () => {
    test('lists libraries from /Library/VirtualFolders/Query', async () => {
      axios.get.mockResolvedValueOnce({
        data: {
          Items: [{
            Name: 'TV', ItemId: '8112', CollectionType: 'tvshows', Locations: ['Q:\\Media\\__TV'],
            LibraryOptions: { SaveLocalMetadata: true, MetadataSavers: ['Nfo'], TypeOptions: [{ Type: 'Episode', MetadataFetchers: ['TheTVDB'] }] },
          }],
        },
      });

      const libraries = await new EmbyAdapter(cfg).listLibraries();

      expect(axios.get).toHaveBeenCalledWith('http://emby:8096/Library/VirtualFolders/Query', expect.any(Object));
      expect(libraries).toEqual([{
        id: '8112', name: 'TV', type: 'tv', locations: ['Q:\\Media\\__TV'], nfoSaver: true, onlineFetchers: true, inScanList: null,
      }]);
    });

    test('rejects listing libraries when the server answers 401', async () => {
      axios.get.mockRejectedValueOnce(Object.assign(new Error('unauthorized'), { isAxiosError: true, response: { status: 401 } }));

      await expect(new EmbyAdapter(cfg).listLibraries()).rejects.toThrow('unauthorized');
    });

    test('reports inScanList against embyVideoLibraryIds', async () => {
      axios.get.mockResolvedValueOnce({
        data: { Items: [{ Name: 'A', ItemId: '1', CollectionType: 'movies' }, { Name: 'B', ItemId: '2', CollectionType: 'movies' }] },
      });

      const libraries = await new EmbyAdapter({ ...cfg, embyVideoLibraryIds: ['2'] }).listLibraries();

      expect(libraries.map((l) => l.inScanList)).toEqual([false, true]);
    });

    test.each([
      ['an HTML page', '<html><body>Sign in</body></html>'],
      ['a JSON error object', { error: 'Unauthorized' }],
    ])('rejects listing libraries when the server answers %s', async (_label, data) => {
      axios.get.mockResolvedValueOnce({ data });

      await expect(new EmbyAdapter(cfg).listLibraries()).rejects.toThrow(
        'Emby answered with something that is not a library list. Check the server address in Youtarr\'s settings.'
      );
    });

    test('lists no libraries when the server has none', async () => {
      axios.get.mockResolvedValueOnce({ data: { Items: [], TotalRecordCount: 0 } });

      expect(await new EmbyAdapter(cfg).listLibraries()).toEqual([]);
    });

    test('returns no samples when a library cannot be read', async () => {
      axios.get.mockRejectedValueOnce(new Error('boom'));

      expect(await new EmbyAdapter(cfg).sampleItemPaths({ id: '8112', type: 'tv' }, 10)).toEqual([]);
    });
  });
});
