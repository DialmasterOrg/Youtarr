/* eslint-env jest */
jest.mock('../../logger', () => ({ error: jest.fn(), warn: jest.fn() }));
jest.mock('../../modules/download/videoActivity', () => ({ isActive: jest.fn(() => false) }));
const express = require('express');
const { Op } = require('sequelize');
const createPlaylistRoutes = require('../playlists');
const { findRouteHandler } = require('../../__tests__/testUtils');

const loggerMock = {
  info: jest.fn(),
  error: jest.fn(),
};

const createResponse = () => {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};

const NOT_FOUND_WITHOUT_COOKIES = 'YouTube says this playlist does not exist. If it is private (Watch Later, Liked videos or a private playlist), enable cookies from the account that owns it in Settings, then try again.';
const NOT_FOUND_WITH_COOKIES = 'YouTube says this playlist does not exist. If it is private, your cookies may have expired or belong to a different account. Use "Test cookies" in Settings to check them.';
const SIGN_IN_DEMANDED_WITH_COOKIES = 'YouTube asked for a sign-in even though cookies were sent. They may have expired. Use "Test cookies" in Settings to check them.';

const playlistFetchError = (code, usedCookies) => Object.assign(new Error(code), { usedCookies });

const makePlaylist = (overrides = {}) => ({
  id: 1,
  playlist_id: 'PLtest123',
  title: 'Test Playlist',
  enabled: true,
  update: jest.fn().mockResolvedValue(undefined),
  reload: jest.fn().mockResolvedValue(undefined),
  toJSON() {
    return Object.fromEntries(Object.entries(this).filter(([, value]) => typeof value !== 'function'));
  },
  ...overrides,
});

const buildDeps = (overrides = {}) => ({
  verifyToken: (req, res, next) => next(),
  playlistModule: {
    getPlaylistInfo: jest.fn(),
    isUnavailableTitle: jest.fn((title) => !title || /^\[(private|deleted)/i.test(title)),
    upsertPlaylist: jest.fn(),
    fetchAllPlaylistVideos: jest.fn(),
    refreshForFollowing: jest.fn().mockResolvedValue(0),
    isFollowingSetupError: (err) => ['PLAYLIST_TOO_LARGE', 'PLAYLIST_REFRESH_INCOMPLETE'].includes(err.message),
    recoverFollowingSetup: jest.fn().mockResolvedValue('Playlist saved. Auto-download setup needs attention.'),
    ...overrides.playlistModule,
  },
  m3uGenerator: {
    generatePlaylistM3U: jest.fn().mockResolvedValue(true),
    ...overrides.m3uGenerator,
  },
  downloadModule: {
    doPlaylistDownloads: jest.fn().mockResolvedValue(2),
    ...overrides.downloadModule,
  },
  mediaServers: {
    mediaServerSync: {
      syncPlaylist: jest.fn().mockResolvedValue(undefined),
      getSyncStatus: jest.fn().mockResolvedValue({ syncing: false, servers: {} }),
    },
    watchStatusQueries: {
      getWatchedByMap: jest.fn().mockResolvedValue(new Map()),
    },
    ...overrides.mediaServers,
  },
  channelSettingsModule: {
    validateSubFolder: jest.fn().mockReturnValue({ valid: true }),
    validateVideoQuality: jest.fn().mockReturnValue({ valid: true }),
    validateAudioFormat: jest.fn().mockReturnValue({ valid: true }),
    validateDurationSettings: jest.fn().mockReturnValue({ valid: true }),
    validateTitleRegex: jest.fn().mockReturnValue({ valid: true }),
    ...overrides.channelSettingsModule,
  },
  subfolderModule: {
    register: jest.fn().mockResolvedValue(undefined),
    ...overrides.subfolderModule,
  },
  folderChoice: {
    videosFolderProblem: jest.fn().mockReturnValue(null),
    channelFolderProblem: jest.fn().mockReturnValue(null),
    ...overrides.folderChoice,
  },
  // Real ratingMapper: it is a pure module with no DB/IO deps, so route tests
  // exercise the actual rating validation/normalization.
  ratingMapper: require('../../modules/ratingMapper'),
  // Real playlistVideoFilters: it receives models/watchStatusQueries at call
  // time, so the filter tests exercise the actual set logic through the route.
  playlistVideoFilters: require('../../modules/playlistVideoFilters'),
  playlistDownloadModule: require('../../modules/playlistDownloadModule'),
  playlistOutputRefresh: {
    scheduleIfListed: jest.fn().mockResolvedValue(false),
    runPending: jest.fn().mockReturnValue(false),
    ...overrides.playlistOutputRefresh,
  },
  storageGuard: {
    isPausedError: jest.fn((err) => Boolean(err && err.code === 'DOWNLOADS_PAUSED')),
    ...overrides.storageGuard,
  },
  models: {
    Playlist: {
      findAndCountAll: jest.fn(),
      // Most :playlistId routes guard on an enabled playlist existing; default
      // to one so tests only override findOne for the not-found/soft-deleted cases.
      findOne: jest.fn().mockResolvedValue(makePlaylist()),
      ...overrides.Playlist,
    },
    PlaylistVideo: {
      findAndCountAll: jest.fn(),
      findAll: jest.fn().mockResolvedValue([]),
      update: jest.fn(),
      sequelize: { query: jest.fn().mockResolvedValue([]) },
      ...overrides.PlaylistVideo,
    },
    Video: {
      findAll: jest.fn().mockResolvedValue([]),
      ...overrides.Video,
    },
    ...overrides.models,
  },
});

const getHandler = (method, path, deps) => {
  const router = createPlaylistRoutes(deps);
  const app = express();
  app.use(express.json());
  app.use(router);
  return findRouteHandler(app, method, path);
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('GET /api/playlists', () => {
  test('returns paginated playlist list', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findAndCountAll.mockResolvedValue({
      count: 2,
      rows: [makePlaylist({ id: 1 }), makePlaylist({ id: 2, playlist_id: 'PLother' })],
    });

    const handler = getHandler('get', '/api/playlists', deps);
    const req = { query: {}, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.Playlist.findAndCountAll).toHaveBeenCalledWith(
      expect.objectContaining({ where: { enabled: true }, limit: 25, offset: 0 })
    );
    expect(res.json).toHaveBeenCalledWith({ total: 2, playlists: expect.any(Array) });
  });

  test('adds each playlist\'s downloaded count, zero when it has none', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findAndCountAll.mockResolvedValue({
      count: 2,
      rows: [makePlaylist({ id: 1 }), makePlaylist({ id: 2, playlist_id: 'PLother' })],
    });
    deps.models.PlaylistVideo.sequelize.query.mockResolvedValue([{ playlist_id: 'PLtest123', downloaded: 5 }]);

    const handler = getHandler('get', '/api/playlists', deps);
    const res = createResponse();

    await handler({ query: {}, log: loggerMock }, res);

    const { playlists } = res.json.mock.calls[0][0];
    expect(playlists.map((p) => [p.playlist_id, p.downloaded_count])).toEqual([
      ['PLtest123', 5],
      ['PLother', 0],
    ]);
  });

  test('respects page and pageSize query params', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findAndCountAll.mockResolvedValue({ count: 0, rows: [] });

    const handler = getHandler('get', '/api/playlists', deps);
    const req = { query: { page: '2', pageSize: '10' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.Playlist.findAndCountAll).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 10, offset: 10 })
    );
  });

  test('caps pageSize at 100', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findAndCountAll.mockResolvedValue({ count: 0, rows: [] });

    const handler = getHandler('get', '/api/playlists', deps);
    const req = { query: { pageSize: '999' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.Playlist.findAndCountAll).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 100 })
    );
  });

  test('returns 500 on db error', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findAndCountAll.mockRejectedValue(new Error('db down'));

    const handler = getHandler('get', '/api/playlists', deps);
    const req = { query: {}, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to list playlists' });
  });
});

describe('GET /api/playlists/:playlistId', () => {
  test('returns the playlist when found', async () => {
    const deps = buildDeps();
    const playlist = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(playlist);

    const handler = getHandler('get', '/api/playlists/:playlistId', deps);
    const req = { params: { playlistId: 'PLtest123' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.Playlist.findOne).toHaveBeenCalledWith({
      where: { playlist_id: 'PLtest123', enabled: true },
    });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ playlist }));
  });

  test('returns the media server sync status for the playlist', async () => {
    const syncStatus = {
      syncing: false,
      servers: { jellyfin: { last_synced_at: null, last_error: 'No downloaded items to sync yet.' } },
    };
    const deps = buildDeps();
    deps.mediaServers.mediaServerSync.getSyncStatus.mockResolvedValue(syncStatus);
    const playlist = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(playlist);

    const handler = getHandler('get', '/api/playlists/:playlistId', deps);
    const req = { params: { playlistId: 'PLtest123' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.mediaServers.mediaServerSync.getSyncStatus).toHaveBeenCalledWith(playlist);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ sync_status: syncStatus }));
  });

  test('is not found when the playlist is soft-deleted', async () => {
    const deps = buildDeps();
    // The enabled-only lookup returns nothing for a soft-deleted playlist.
    deps.models.Playlist.findOne.mockResolvedValue(null);

    const handler = getHandler('get', '/api/playlists/:playlistId', deps);
    const req = { params: { playlistId: 'PLdeleted' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.Playlist.findOne).toHaveBeenCalledWith({
      where: { playlist_id: 'PLdeleted', enabled: true },
    });
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Playlist not found' });
  });

  test('returns 404 when playlist not found', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(null);

    const handler = getHandler('get', '/api/playlists/:playlistId', deps);
    const req = { params: { playlistId: 'PLmissing' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Playlist not found' });
  });

  test('returns 500 on db error', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockRejectedValue(new Error('db down'));

    const handler = getHandler('get', '/api/playlists/:playlistId', deps);
    const req = { params: { playlistId: 'PLtest123' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to fetch playlist' });
  });
});

describe('GET /api/playlists/:playlistId not_downloaded_count', () => {
  test('returns count of non-ignored videos without a Video row', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(makePlaylist({ video_count: 3 }));
    deps.models.PlaylistVideo.findAll.mockResolvedValue([
      { youtube_id: 'a', title: 'Video a' },
      { youtube_id: 'b', title: 'Video b' },
      { youtube_id: 'c', title: 'Video c' },
    ]);
    deps.models.Video.findAll.mockResolvedValue([{ youtubeId: 'b' }]);

    const handler = getHandler('get', '/api/playlists/:playlistId', deps);
    const req = { params: { playlistId: 'PLtest123' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.PlaylistVideo.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ where: { playlist_id: 'PLtest123', ignored: false } })
    );
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ not_downloaded_count: 2 })
    );
  });

  test('includes the downloaded count', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.sequelize.query.mockResolvedValue([{ playlist_id: 'PLtest123', downloaded: 2 }]);

    const handler = getHandler('get', '/api/playlists/:playlistId', deps);
    const res = createResponse();

    await handler({ params: { playlistId: 'PLtest123' }, log: loggerMock }, res);

    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ downloaded_count: 2 }));
  });

  test('returns 404 when playlist missing', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(null);
    const handler = getHandler('get', '/api/playlists/:playlistId', deps);
    const req = { params: { playlistId: 'missing' }, log: loggerMock };
    const res = createResponse();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });
});

describe('GET /api/playlists/:playlistId unsyncable_count', () => {
  test('counts downloads without a video file on a video-type playlist', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(makePlaylist({ audio_format: null }));
    deps.models.PlaylistVideo.findAll.mockResolvedValue([
      { youtube_id: 'a', title: 'Video a' },
      { youtube_id: 'b', title: 'Video b' },
      { youtube_id: 'c', title: 'Video c' },
    ]);
    deps.models.Video.findAll.mockResolvedValue([
      // Downloaded as mp3-only: no video file to sync.
      { youtubeId: 'a', filePath: null, audioFilePath: '/y/a.mp3' },
      { youtubeId: 'b', filePath: '/y/b.mp4', audioFilePath: null },
      // 'c' has no Video row: counted as not downloaded, not as unsyncable.
    ]);

    const handler = getHandler('get', '/api/playlists/:playlistId', deps);
    const req = { params: { playlistId: 'PLtest123' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ not_downloaded_count: 1, unsyncable_count: 1 })
    );
  });

  test('counts downloads without an mp3 on an MP3 Only playlist', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(makePlaylist({ audio_format: 'mp3_only' }));
    deps.models.PlaylistVideo.findAll.mockResolvedValue([
      { youtube_id: 'a', title: 'Video a' },
      { youtube_id: 'b', title: 'Video b' },
    ]);
    deps.models.Video.findAll.mockResolvedValue([
      // Manually downloaded as video-only: no mp3 to sync.
      { youtubeId: 'a', filePath: '/y/a.mp4', audioFilePath: null },
      // Video + MP3 download: its mp3 syncs fine.
      { youtubeId: 'b', filePath: '/y/b.mp4', audioFilePath: '/y/b.mp3' },
    ]);

    const handler = getHandler('get', '/api/playlists/:playlistId', deps);
    const req = { params: { playlistId: 'PLtest123' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ unsyncable_count: 1 })
    );
  });
});

describe('POST /api/playlists/addplaylistinfo', () => {
  test('returns playlist info on success', async () => {
    const deps = buildDeps({ Playlist: { findOne: jest.fn().mockResolvedValue(null) } });
    const info = { playlist_id: 'PLtest', title: 'Test', video_count: 5 };
    deps.playlistModule.getPlaylistInfo.mockResolvedValue(info);

    const handler = getHandler('post', '/api/playlists/addplaylistinfo', deps);
    const req = { body: { url: 'https://youtube.com/playlist?list=PLtest' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.playlistModule.getPlaylistInfo).toHaveBeenCalledWith('https://youtube.com/playlist?list=PLtest');
    expect(res.json).toHaveBeenCalledWith({ ...info, existing_subscription: null });
  });

  test('reports the saved settings of a previously subscribed playlist', async () => {
    const saved = makePlaylist({
      playlist_id: 'PLtest',
      enabled: false,
      auto_download: true,
      default_sub_folder: 'Music',
      video_quality: '720',
      audio_format: 'mp3_only',
    });
    const deps = buildDeps({ Playlist: { findOne: jest.fn().mockResolvedValue(saved) } });
    deps.playlistModule.getPlaylistInfo.mockResolvedValue({ playlist_id: 'PLtest', title: 'Test' });

    const handler = getHandler('post', '/api/playlists/addplaylistinfo', deps);
    const req = { body: { url: 'https://youtube.com/playlist?list=PLtest' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.Playlist.findOne).toHaveBeenCalledWith({ where: { playlist_id: 'PLtest' } });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      existing_subscription: {
        enabled: false,
        settings: { auto_download: true, default_sub_folder: 'Music', video_quality: '720', audio_format: 'mp3_only' },
      },
    }));
  });

  test('returns 400 when url is missing', async () => {
    const deps = buildDeps();
    const handler = getHandler('post', '/api/playlists/addplaylistinfo', deps);
    const req = { body: {}, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'url is required' });
    expect(deps.playlistModule.getPlaylistInfo).not.toHaveBeenCalled();
  });

  test('returns 400 for a URL that is not YouTube', async () => {
    const deps = buildDeps();
    deps.playlistModule.getPlaylistInfo.mockRejectedValue(new Error('INVALID_PLAYLIST_URL'));

    const handler = getHandler('post', '/api/playlists/addplaylistinfo', deps);
    const req = { body: { url: 'http://127.0.0.1:9911/probe' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'Enter a YouTube playlist URL.' });
  });

  test('returns 400 for a page that lists playlists', async () => {
    const deps = buildDeps();
    deps.playlistModule.getPlaylistInfo.mockRejectedValue(new Error('NOT_A_VIDEO_PLAYLIST'));

    const handler = getHandler('post', '/api/playlists/addplaylistinfo', deps);
    const req = { body: { url: 'https://www.youtube.com/@SomeChannel/playlists' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'That page lists playlists, not videos. Add one of the playlists instead.' });
  });

  test('returns 404 when playlist not found', async () => {
    const deps = buildDeps();
    deps.playlistModule.getPlaylistInfo.mockRejectedValue(new Error('PLAYLIST_NOT_FOUND'));

    const handler = getHandler('post', '/api/playlists/addplaylistinfo', deps);
    const req = { body: { url: 'https://youtube.com/playlist?list=bad' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: NOT_FOUND_WITHOUT_COOKIES });
  });

  test('returns 404 pointing at the cookies when they were sent and the playlist was not found', async () => {
    const deps = buildDeps();
    deps.playlistModule.getPlaylistInfo.mockRejectedValue(playlistFetchError('PLAYLIST_NOT_FOUND', true));

    const handler = getHandler('post', '/api/playlists/addplaylistinfo', deps);
    const req = { body: { url: 'https://youtube.com/playlist?list=WL' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: NOT_FOUND_WITH_COOKIES });
  });

  test('returns 403 pointing at the cookies when they were sent and a sign-in was still demanded', async () => {
    const deps = buildDeps();
    deps.playlistModule.getPlaylistInfo.mockRejectedValue(playlistFetchError('COOKIES_REQUIRED', true));

    const handler = getHandler('post', '/api/playlists/addplaylistinfo', deps);
    const req = { body: { url: 'https://youtube.com/playlist?list=private' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: SIGN_IN_DEMANDED_WITH_COOKIES });
  });

  test('returns 403 when cookies required', async () => {
    const deps = buildDeps();
    deps.playlistModule.getPlaylistInfo.mockRejectedValue(new Error('COOKIES_REQUIRED'));

    const handler = getHandler('post', '/api/playlists/addplaylistinfo', deps);
    const req = { body: { url: 'https://youtube.com/playlist?list=private' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: 'This playlist requires authentication (cookies)' });
  });

  test('returns 503 on network error', async () => {
    const deps = buildDeps();
    deps.playlistModule.getPlaylistInfo.mockRejectedValue(new Error('NETWORK_ERROR'));

    const handler = getHandler('post', '/api/playlists/addplaylistinfo', deps);
    const req = { body: { url: 'https://youtube.com/playlist?list=net' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith({ error: 'Unable to reach YouTube' });
  });

  test('returns 500 on unexpected error', async () => {
    const deps = buildDeps();
    deps.playlistModule.getPlaylistInfo.mockRejectedValue(new Error('Unexpected'));

    const handler = getHandler('post', '/api/playlists/addplaylistinfo', deps);
    const req = { body: { url: 'https://youtube.com/playlist?list=x' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to fetch playlist info' });
  });
});

describe('POST /api/playlists', () => {
  test('subscribes to a playlist and returns 201', async () => {
    const deps = buildDeps();
    const info = { playlist_id: 'PLtest', title: 'Test', video_count: 5 };
    const created = makePlaylist();
    deps.playlistModule.getPlaylistInfo.mockResolvedValue(info);
    deps.playlistModule.upsertPlaylist.mockResolvedValue({ playlist: created, restored: false });
    deps.playlistModule.refreshForFollowing.mockResolvedValue(5);

    const handler = getHandler('post', '/api/playlists', deps);
    const req = { body: { url: 'https://youtube.com/playlist?list=PLtest' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.playlistModule.getPlaylistInfo).toHaveBeenCalledWith('https://youtube.com/playlist?list=PLtest');
    expect(deps.playlistModule.upsertPlaylist).toHaveBeenCalledWith(info, { enabled: true, settings: {} });
    expect(deps.playlistModule.refreshForFollowing).toHaveBeenCalledWith(created, { followFromNow: false });
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ playlist: created, restored: false });
  });

  test('restores a soft-deleted playlist and reports restored without touching its settings', async () => {
    const deps = buildDeps();
    const restoredPlaylist = makePlaylist();
    deps.playlistModule.getPlaylistInfo.mockResolvedValue({ playlist_id: 'PLtest123' });
    deps.playlistModule.upsertPlaylist.mockResolvedValue({ playlist: restoredPlaylist, restored: true });
    deps.playlistModule.refreshForFollowing.mockResolvedValue(5);

    const handler = getHandler('post', '/api/playlists', deps);
    const req = {
      body: { url: 'https://youtube.com/playlist?list=PLtest123', settings: { default_sub_folder: 'Music' } },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ playlist: restoredPlaylist, restored: true });
    // Discarded settings must not register their subfolder.
    expect(deps.subfolderModule.register).not.toHaveBeenCalled();
  });

  test('registers a real default_sub_folder so it appears in every picker', async () => {
    const deps = buildDeps();
    deps.playlistModule.getPlaylistInfo.mockResolvedValue({ playlist_id: 'PLtest' });
    deps.playlistModule.upsertPlaylist.mockResolvedValue({ playlist: makePlaylist(), restored: false });
    deps.playlistModule.refreshForFollowing.mockResolvedValue(0);

    const handler = getHandler('post', '/api/playlists', deps);
    const req = {
      body: { url: 'https://youtube.com/playlist?list=PLtest', settings: { default_sub_folder: 'Music' } },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(deps.subfolderModule.register).toHaveBeenCalledWith('Music');
  });

  test('returns 400 when url is missing', async () => {
    const deps = buildDeps();
    const handler = getHandler('post', '/api/playlists', deps);
    const req = { body: {}, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'url is required' });
    expect(deps.playlistModule.getPlaylistInfo).not.toHaveBeenCalled();
  });

  test('rejects a traversal default_sub_folder before subscribing', async () => {
    const deps = buildDeps({
      channelSettingsModule: {
        validateSubFolder: jest.fn().mockReturnValue({ valid: false, error: 'bad' }),
      },
    });
    const handler = getHandler('post', '/api/playlists', deps);
    const req = {
      body: { url: 'https://youtube.com/playlist?list=PLtest', settings: { default_sub_folder: '../../etc' } },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(deps.channelSettingsModule.validateSubFolder).toHaveBeenCalledWith('../../etc');
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid default_sub_folder' });
    expect(deps.playlistModule.getPlaylistInfo).not.toHaveBeenCalled();
    expect(deps.playlistModule.upsertPlaylist).not.toHaveBeenCalled();
  });

  test('passes only playlist settings through to the new subscription', async () => {
    const deps = buildDeps();
    const info = { playlist_id: 'PLtest' };
    deps.playlistModule.getPlaylistInfo.mockResolvedValue(info);
    deps.playlistModule.upsertPlaylist.mockResolvedValue({ playlist: makePlaylist(), restored: false });

    const handler = getHandler('post', '/api/playlists', deps);
    const req = {
      body: {
        url: 'https://youtube.com/playlist?list=PLtest',
        settings: { video_quality: '720', enabled: false, auto_download_baseline_id: 99 },
      },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(deps.playlistModule.upsertPlaylist).toHaveBeenCalledWith(info, {
      enabled: true,
      settings: { video_quality: '720' },
    });
  });

  test('rejects an invalid setting value before subscribing', async () => {
    const deps = buildDeps({
      channelSettingsModule: {
        validateVideoQuality: jest.fn().mockReturnValue({ valid: false, error: 'Invalid video quality' }),
      },
    });
    const handler = getHandler('post', '/api/playlists', deps);
    const req = {
      body: { url: 'https://youtube.com/playlist?list=PLtest', settings: { video_quality: '999' } },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid video quality' });
    expect(deps.playlistModule.getPlaylistInfo).not.toHaveBeenCalled();
  });

  test('returns 400 for a non-string title filter instead of throwing', async () => {
    const deps = buildDeps();
    const handler = getHandler('post', '/api/playlists', deps);
    const req = {
      body: { url: 'https://youtube.com/playlist?list=PLtest', settings: { title_filter_regex: 123 } },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(deps.channelSettingsModule.validateTitleRegex).not.toHaveBeenCalled();
  });

  test('returns 500 instead of rejecting when settings validation throws', async () => {
    const deps = buildDeps({
      channelSettingsModule: { validateVideoQuality: jest.fn(() => { throw new Error('boom'); }) },
    });
    const handler = getHandler('post', '/api/playlists', deps);
    const req = {
      body: { url: 'https://youtube.com/playlist?list=PLtest', settings: { video_quality: '720' } },
      log: loggerMock,
    };
    const res = createResponse();

    await expect(handler(req, res)).resolves.not.toThrow();
    expect(res.status).toHaveBeenCalledWith(500);
  });

  test('returns 404 without saving when YouTube says the playlist does not exist', async () => {
    const deps = buildDeps();
    deps.playlistModule.getPlaylistInfo.mockRejectedValue(playlistFetchError('PLAYLIST_NOT_FOUND', false));

    const handler = getHandler('post', '/api/playlists', deps);
    const req = { body: { url: 'https://youtube.com/playlist?list=WL' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: NOT_FOUND_WITHOUT_COOKIES });
    expect(deps.playlistModule.upsertPlaylist).not.toHaveBeenCalled();
  });

  test('returns 503 without saving when YouTube cannot be reached', async () => {
    const deps = buildDeps();
    deps.playlistModule.getPlaylistInfo.mockRejectedValue(new Error('NETWORK_ERROR'));

    const handler = getHandler('post', '/api/playlists', deps);
    const req = { body: { url: 'https://youtube.com/playlist?list=net' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith({ error: 'Unable to reach YouTube' });
    expect(deps.playlistModule.upsertPlaylist).not.toHaveBeenCalled();
  });

  test('returns 500 on subscribe failure', async () => {
    const deps = buildDeps();
    deps.playlistModule.getPlaylistInfo.mockRejectedValue(new Error('boom'));

    const handler = getHandler('post', '/api/playlists', deps);
    const req = { body: { url: 'https://youtube.com/playlist?list=x' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to subscribe to playlist' });
  });
});

describe('DELETE /api/playlists/:playlistId', () => {
  test('disables the playlist', async () => {
    const deps = buildDeps();
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('delete', '/api/playlists/:playlistId', deps);
    const req = { params: { playlistId: 'PLtest123' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.Playlist.findOne).toHaveBeenCalledWith({ where: { playlist_id: 'PLtest123' } });
    expect(p.update).toHaveBeenCalledWith({ enabled: false });
    expect(res.json).toHaveBeenCalledWith({ success: true });
  });

  test('returns 404 when playlist not found', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(null);

    const handler = getHandler('delete', '/api/playlists/:playlistId', deps);
    const req = { params: { playlistId: 'nonexistent' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Playlist not found' });
  });

  test('returns 500 on db error', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockRejectedValue(new Error('db error'));

    const handler = getHandler('delete', '/api/playlists/:playlistId', deps);
    const req = { params: { playlistId: 'PLtest123' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to unsubscribe' });
  });
});

describe('PATCH /api/playlists/:playlistId', () => {
  test('updates allowed fields', async () => {
    const deps = buildDeps();
    const p = makePlaylist({ auto_download: true });
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('patch', '/api/playlists/:playlistId', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { auto_download: true, ignored_field: 'should_be_skipped' },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(p.update).toHaveBeenCalledWith({ auto_download: true });
    expect(res.json).toHaveBeenCalledWith({ playlist: p });
  });

  test('returns 404 when playlist not found', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(null);

    const handler = getHandler('patch', '/api/playlists/:playlistId', deps);
    const req = {
      params: { playlistId: 'nonexistent' },
      body: { enabled: false },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Playlist not found' });
  });

  test('returns 500 on db error', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockRejectedValue(new Error('db error'));

    const handler = getHandler('patch', '/api/playlists/:playlistId', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { enabled: false },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to update playlist' });
  });

  test('ignores sort_order sent via PATCH (settings endpoint owns it)', async () => {
    const deps = buildDeps();
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('patch', '/api/playlists/:playlistId', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { auto_download: true, sort_order: 'reversed' },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(p.update).toHaveBeenCalledWith({ auto_download: true });
  });
});

describe('GET /api/playlists/:playlistId/settings', () => {
  test('returns settings for a playlist', async () => {
    const deps = buildDeps();
    const p = makePlaylist({
      default_sub_folder: 'Music',
      video_quality: '1080p',
      min_duration: null,
      max_duration: null,
      title_filter_regex: null,
      audio_format: null,
      default_rating: null,
      sort_order: 'reversed',
    });
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('get', '/api/playlists/:playlistId/settings', deps);
    const req = { params: { playlistId: 'PLtest123' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.json).toHaveBeenCalledWith({
      default_sub_folder: 'Music',
      video_quality: '1080p',
      min_duration: null,
      max_duration: null,
      title_filter_regex: null,
      audio_format: null,
      default_rating: null,
      sort_order: 'reversed',
    });
  });

  test('returns 404 when playlist not found', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(null);

    const handler = getHandler('get', '/api/playlists/:playlistId/settings', deps);
    const req = { params: { playlistId: 'nonexistent' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Playlist not found' });
  });
});

describe('PUT /api/playlists/:playlistId/settings', () => {
  test('updates allowed settings fields', async () => {
    const deps = buildDeps();
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('put', '/api/playlists/:playlistId/settings', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { video_quality: '720p', min_duration: 60, ignored_field: 'bad' },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(p.update).toHaveBeenCalledWith({ video_quality: '720p', min_duration: 60 });
    expect(res.json).toHaveBeenCalledWith({ settings: { video_quality: '720p', min_duration: 60 } });
  });

  test('updates sort_order when given a valid value', async () => {
    const deps = buildDeps();
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('put', '/api/playlists/:playlistId/settings', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { sort_order: 'reversed' },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(p.update).toHaveBeenCalledWith({ sort_order: 'reversed' });
    expect(res.json).toHaveBeenCalledWith({ settings: { sort_order: 'reversed' } });
  });

  describe('m3u rebuild on Download Type change', () => {
    const saveSettings = async (deps, body) => {
      const handler = getHandler('put', '/api/playlists/:playlistId/settings', deps);
      const res = createResponse();
      await handler({ params: { playlistId: 'PLtest123' }, body, log: loggerMock }, res);
      return res;
    };

    test('rebuilds the m3u files when audio_format changes', async () => {
      const deps = buildDeps();
      const p = makePlaylist({ audio_format: 'video_mp3' });
      deps.models.Playlist.findOne.mockResolvedValue(p);

      await saveSettings(deps, { audio_format: null });

      expect(deps.m3uGenerator.generatePlaylistM3U).toHaveBeenCalledWith(p.id);
    });

    test('waits for the save to finish before rebuilding, since the generator re-reads the row', async () => {
      const deps = buildDeps();
      let finishSave;
      const p = makePlaylist({
        audio_format: 'video_mp3',
        update: jest.fn(() => new Promise((resolve) => { finishSave = resolve; })),
      });
      deps.models.Playlist.findOne.mockResolvedValue(p);

      const saving = saveSettings(deps, { audio_format: null });
      await new Promise((resolve) => setImmediate(resolve));
      expect(p.update).toHaveBeenCalled();
      expect(deps.m3uGenerator.generatePlaylistM3U).not.toHaveBeenCalled();

      finishSave();
      await saving;

      expect(deps.m3uGenerator.generatePlaylistM3U).toHaveBeenCalledWith(p.id);
    });

    test('does not rebuild the m3u files when audio_format is sent unchanged', async () => {
      const deps = buildDeps();
      deps.models.Playlist.findOne.mockResolvedValue(makePlaylist({ audio_format: 'video_mp3' }));

      await saveSettings(deps, { audio_format: 'video_mp3', sort_order: 'reversed' });

      expect(deps.m3uGenerator.generatePlaylistM3U).not.toHaveBeenCalled();
    });

    test('does not rebuild the m3u files when audio_format is not sent', async () => {
      const deps = buildDeps();
      deps.models.Playlist.findOne.mockResolvedValue(makePlaylist({ audio_format: 'video_mp3' }));

      await saveSettings(deps, { video_quality: '720p' });

      expect(deps.m3uGenerator.generatePlaylistM3U).not.toHaveBeenCalled();
    });

    test('still saves the settings when the background m3u rebuild fails', async () => {
      const deps = buildDeps();
      const p = makePlaylist({ audio_format: null });
      deps.models.Playlist.findOne.mockResolvedValue(p);
      deps.m3uGenerator.generatePlaylistM3U.mockRejectedValue(new Error('disk'));

      const res = await saveSettings(deps, { audio_format: 'video_mp3' });

      expect(p.update).toHaveBeenCalledWith({ audio_format: 'video_mp3' });
      expect(res.json).toHaveBeenCalledWith({ settings: { audio_format: 'video_mp3' } });
      expect(res.status).not.toHaveBeenCalledWith(500);
    });
  });

  test('rejects an invalid sort_order with 400 before touching the playlist', async () => {
    const deps = buildDeps();

    const handler = getHandler('put', '/api/playlists/:playlistId/settings', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { sort_order: 'upside_down' },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid sort_order; expected default or reversed' });
    expect(deps.models.Playlist.findOne).not.toHaveBeenCalled();
  });

  test('registers a real default_sub_folder when settings are updated', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(makePlaylist());

    const handler = getHandler('put', '/api/playlists/:playlistId/settings', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { default_sub_folder: 'Music' },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(deps.subfolderModule.register).toHaveBeenCalledWith('Music');
  });

  test('rejects a title_filter_regex that is not a valid pattern, without persisting', async () => {
    const deps = buildDeps();
    deps.channelSettingsModule.validateTitleRegex.mockReturnValue({
      valid: false, error: 'Invalid regex pattern: unterminated character set at position 0',
    });

    const handler = getHandler('put', '/api/playlists/:playlistId/settings', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { title_filter_regex: '[unclosed' },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid regex pattern: unterminated character set at position 0' });
    expect(deps.models.Playlist.findOne).not.toHaveBeenCalled();
  });

  test('checks a title_filter_regex with the validator channel title filters use', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(makePlaylist());

    const handler = getHandler('put', '/api/playlists/:playlistId/settings', deps);
    await handler({ params: { playlistId: 'PLtest123' }, body: { title_filter_regex: '(?i)episode' }, log: loggerMock }, createResponse());

    expect(deps.channelSettingsModule.validateTitleRegex).toHaveBeenCalledWith('(?i)episode');
  });

  describe('duration limits', () => {
    const saveDurations = async (deps, body) => {
      const handler = getHandler('put', '/api/playlists/:playlistId/settings', deps);
      const res = createResponse();
      await handler({ params: { playlistId: 'PLtest123' }, body, log: loggerMock }, res);
      return res;
    };

    test('rejects durations the channel duration rules reject, without persisting', async () => {
      const deps = buildDeps();
      const p = makePlaylist();
      deps.models.Playlist.findOne.mockResolvedValue(p);
      deps.channelSettingsModule.validateDurationSettings.mockReturnValue({
        valid: false, error: 'Minimum duration must be less than maximum duration',
      });

      const res = await saveDurations(deps, { min_duration: 600, max_duration: 60 });

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: 'Minimum duration must be less than maximum duration' });
      expect(p.update).not.toHaveBeenCalled();
    });

    test('checks a new minimum against the saved maximum', async () => {
      const deps = buildDeps();
      deps.models.Playlist.findOne.mockResolvedValue(makePlaylist({ min_duration: null, max_duration: 300 }));

      await saveDurations(deps, { min_duration: 600 });

      expect(deps.channelSettingsModule.validateDurationSettings).toHaveBeenCalledWith(600, 300);
    });

    test('does not check durations when neither limit is sent', async () => {
      const deps = buildDeps();
      deps.models.Playlist.findOne.mockResolvedValue(makePlaylist({ min_duration: 60, max_duration: 300 }));

      await saveDurations(deps, { video_quality: '720p' });

      expect(deps.channelSettingsModule.validateDurationSettings).not.toHaveBeenCalled();
    });
  });

  test('rejects a non-string title_filter_regex', async () => {
    const deps = buildDeps();

    const handler = getHandler('put', '/api/playlists/:playlistId/settings', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { title_filter_regex: 42 },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('saves a valid title_filter_regex exactly as given', async () => {
    const deps = buildDeps();
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('put', '/api/playlists/:playlistId/settings', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { title_filter_regex: 'Episode \\d+ ' },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(p.update).toHaveBeenCalledWith({ title_filter_regex: 'Episode \\d+ ' });
  });

  test('clears title_filter_regex without checking it', async () => {
    const deps = buildDeps();
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('put', '/api/playlists/:playlistId/settings', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { title_filter_regex: null },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(p.update).toHaveBeenCalledWith({ title_filter_regex: null });
    expect(deps.channelSettingsModule.validateTitleRegex).not.toHaveBeenCalled();
  });

  test('returns 404 when playlist not found', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(null);

    const handler = getHandler('put', '/api/playlists/:playlistId/settings', deps);
    const req = {
      params: { playlistId: 'nonexistent' },
      body: { video_quality: '720p' },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Playlist not found' });
  });

  test('rejects a traversal default_sub_folder without persisting', async () => {
    const deps = buildDeps({
      channelSettingsModule: {
        validateSubFolder: jest.fn().mockReturnValue({ valid: false, error: 'bad' }),
      },
    });
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('put', '/api/playlists/:playlistId/settings', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { default_sub_folder: 'a/../../etc' },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(deps.channelSettingsModule.validateSubFolder).toHaveBeenCalledWith('a/../../etc');
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid default_sub_folder' });
    expect(p.update).not.toHaveBeenCalled();
  });

  test('refuses a default_sub_folder the folder rules refuse without persisting', async () => {
    const message = 'TV shows folders are set per channel, in Channel Settings.';
    const deps = buildDeps({ folderChoice: { videosFolderProblem: jest.fn().mockReturnValue(message) } });
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('put', '/api/playlists/:playlistId/settings', deps);
    const res = createResponse();
    await handler({ params: { playlistId: 'PLtest123' }, body: { default_sub_folder: 'Shows' }, log: loggerMock }, res);

    expect(deps.folderChoice.videosFolderProblem).toHaveBeenCalledWith('Shows', { emptyMeans: 'main' });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: message });
    expect(p.update).not.toHaveBeenCalled();
    expect(deps.subfolderModule.register).not.toHaveBeenCalled();
  });

  test('saves a default_sub_folder the folder rules allow', async () => {
    const deps = buildDeps();
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('put', '/api/playlists/:playlistId/settings', deps);
    const res = createResponse();
    await handler({ params: { playlistId: 'PLtest123' }, body: { default_sub_folder: 'Shows' }, log: loggerMock }, res);

    expect(deps.folderChoice.videosFolderProblem).toHaveBeenCalledWith('Shows', { emptyMeans: 'main' });
    expect(p.update).toHaveBeenCalledWith({ default_sub_folder: 'Shows' });
    expect(res.json).toHaveBeenCalledWith({ settings: { default_sub_folder: 'Shows' } });
  });
});

describe('while a move covers every folder', () => {
  const MOVING = { error: 'Downloads are being moved. Try again when that finishes.', code: 'REORGANIZE_RUNNING' };
  const reorganizeLock = require('../../modules/reorganize/reorganizeLock');
  let token;
  let deps;
  let playlist;

  beforeEach(() => {
    token = reorganizeLock.acquire({ label: 'the main folder' });
    reorganizeLock.setScope(token, { everything: true });
    deps = buildDeps();
    playlist = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(playlist);
  });

  afterEach(() => {
    reorganizeLock.release(token);
  });

  const call = async (method, path, req) => {
    const res = createResponse();
    await getHandler(method, path, deps)({ log: loggerMock, params: { playlistId: 'PLtest123' }, ...req }, res);
    return res;
  };

  test('a settings save that writes default_sub_folder answers the lock\'s 409', async () => {
    const res = await call('put', '/api/playlists/:playlistId/settings', { body: { default_sub_folder: 'Kids', video_quality: '720' } });

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(MOVING);
    expect(playlist.update).not.toHaveBeenCalled();
  });

  test('a settings save without default_sub_folder saves', async () => {
    await call('put', '/api/playlists/:playlistId/settings', { body: { video_quality: '720' } });

    expect(playlist.update).toHaveBeenCalledWith({ video_quality: '720' });
  });

  test('an unfollow answers the lock\'s 409', async () => {
    const res = await call('delete', '/api/playlists/:playlistId', {});

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(MOVING);
    expect(playlist.update).not.toHaveBeenCalled();
  });

  test('turning a playlist off answers the lock\'s 409', async () => {
    const res = await call('patch', '/api/playlists/:playlistId', { body: { enabled: false } });

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(MOVING);
    expect(playlist.update).not.toHaveBeenCalled();
  });

  test('other playlist flags still save', async () => {
    await call('patch', '/api/playlists/:playlistId', { body: { sync_to_plex: true } });

    expect(playlist.update).toHaveBeenCalledWith({ sync_to_plex: true });
  });

  test('subscribing answers the lock\'s 409 before asking YouTube', async () => {
    const res = await call('post', '/api/playlists', { body: { url: 'https://youtube.com/playlist?list=PLtest' } });

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(MOVING);
    expect(deps.playlistModule.getPlaylistInfo).not.toHaveBeenCalled();
    expect(deps.playlistModule.upsertPlaylist).not.toHaveBeenCalled();
  });

  test('a move that covers only a channel refuses none of them', async () => {
    reorganizeLock.release(token);
    token = reorganizeLock.acquire({ label: 'Chan' });
    reorganizeLock.setScope(token, { channelIds: ['UC1'] });

    await call('delete', '/api/playlists/:playlistId', {});

    expect(playlist.update).toHaveBeenCalledWith({ enabled: false });
  });
});

describe('GET /api/playlists/:playlistId/videos', () => {
  test('returns paginated videos for a playlist', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue({
      count: 3,
      rows: [
        { id: 1, playlist_id: 'PLtest123', youtube_id: 'vid1', position: 1, ignored: false, ignored_at: null, added_at: null, channel_id: null },
        { id: 2, playlist_id: 'PLtest123', youtube_id: 'vid2', position: 2, ignored: false, ignored_at: null, added_at: null, channel_id: null },
        { id: 3, playlist_id: 'PLtest123', youtube_id: 'vid3', position: 3, ignored: false, ignored_at: null, added_at: null, channel_id: null },
      ],
    });

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLtest123' }, query: {}, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.PlaylistVideo.findAndCountAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { playlist_id: 'PLtest123' },
        limit: 50,
        offset: 0,
        order: [['position', 'ASC']],
      })
    );
    expect(res.json).toHaveBeenCalledWith({ total: 3, videos: expect.any(Array) });
    const payload = res.json.mock.calls[0][0];
    expect(payload.videos[0]).toMatchObject({
      youtube_id: 'vid1',
      position: 1,
      thumbnail: 'https://i.ytimg.com/vi/vid1/hqdefault.jpg',
      downloaded: false,
    });
  });

  test('returns metadata stored on playlistvideos rows, with downloaded-status overlay from Videos', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue({
      count: 2,
      rows: [
        {
          id: 1,
          playlist_id: 'PLtest123',
          youtube_id: 'downloaded1',
          position: 1,
          ignored: false,
          ignored_at: null,
          added_at: null,
          channel_id: 'UC1',
          channel_name: 'Downloaded Channel',
          title: 'A downloaded video',
          thumbnail: 'https://thumb/1.jpg',
          duration: 123,
          published_at: '20260101',
        },
        {
          id: 2,
          playlist_id: 'PLtest123',
          youtube_id: 'tracked2',
          position: 2,
          ignored: false,
          ignored_at: null,
          added_at: null,
          channel_id: 'UC2',
          channel_name: 'Tracked Channel',
          title: 'A tracked video',
          thumbnail: 'https://thumb/2.jpg',
          duration: 456,
          published_at: '20260215',
        },
      ],
    });
    deps.models.Video.findAll.mockResolvedValue([
      {
        id: 42,
        youtubeId: 'downloaded1',
        youTubeVideoName: 'A downloaded video',
        youTubeChannelName: 'Downloaded Channel',
        duration: 123,
        originalDate: '20260101',
        removed: false,
        youtube_removed: false,
        filePath: '/videos/downloaded1.mp4',
        fileSize: 1024,
        audioFilePath: '/videos/downloaded1.m4a',
        audioFileSize: 2048,
        video_resolution: '1920x1080',
      },
    ]);

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLtest123' }, query: {}, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    const payload = res.json.mock.calls[0][0];
    expect(payload.videos[0]).toMatchObject({
      youtube_id: 'downloaded1',
      title: 'A downloaded video',
      channel_name: 'Downloaded Channel',
      duration: 123,
      published_at: '20260101',
      thumbnail: 'https://thumb/1.jpg',
      downloaded: true,
      previously_downloaded: false,
      video_id: 42,
      file_path: '/videos/downloaded1.mp4',
      file_size: 1024,
      audio_file_path: '/videos/downloaded1.m4a',
      audio_file_size: 2048,
      video_resolution: '1920x1080',
    });
    expect(payload.videos[1]).toMatchObject({
      youtube_id: 'tracked2',
      audio_file_path: null,
      audio_file_size: null,
      video_resolution: null,
      title: 'A tracked video',
      duration: 456,
      published_at: '20260215',
      thumbnail: 'https://thumb/2.jpg',
      downloaded: false,
      previously_downloaded: false,
      video_id: null,
    });
  });

  test('flags a video with a removed Videos row as previously_downloaded', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue({
      count: 1,
      rows: [
        { id: 1, playlist_id: 'PLtest123', youtube_id: 'gone1', position: 1, ignored: false, ignored_at: null, added_at: null, channel_id: null },
      ],
    });
    deps.models.Video.findAll.mockResolvedValue([
      {
        id: 7,
        youtubeId: 'gone1',
        youTubeVideoName: 'Deleted local file',
        removed: true,
        removed_reason: 'auto_removal',
        removed_at: new Date('2026-10-03T00:00:00Z'),
        removed_detail: 'older than 30 days',
        youtube_removed: false,
        filePath: '/videos/gone1.mp4',
        fileSize: 1024,
      },
    ]);

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLtest123' }, query: {}, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    const payload = res.json.mock.calls[0][0];
    expect(payload.videos[0]).toMatchObject({
      youtube_id: 'gone1',
      downloaded: false,
      previously_downloaded: true,
      // Why it is gone, so the page can tell Deleted from Missing.
      removed_reason: 'auto_removal',
      removed_at: new Date('2026-10-03T00:00:00Z'),
      removed_detail: 'older than 30 days',
    });
  });

  test('flags an audio-only download (no video filePath) as downloaded', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue({
      count: 1,
      rows: [
        { id: 1, playlist_id: 'PLtest123', youtube_id: 'audio1', position: 1, ignored: false, ignored_at: null, added_at: null, channel_id: null },
      ],
    });
    deps.models.Video.findAll.mockResolvedValue([
      {
        id: 9,
        youtubeId: 'audio1',
        youTubeVideoName: 'An mp3-only download',
        removed: false,
        youtube_removed: false,
        filePath: null,
        fileSize: null,
        audioFilePath: '/videos/audio1.mp3',
        audioFileSize: 512,
      },
    ]);

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLtest123' }, query: {}, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    const payload = res.json.mock.calls[0][0];
    expect(payload.videos[0]).toMatchObject({
      youtube_id: 'audio1',
      downloaded: true,
      previously_downloaded: false,
      audio_file_path: '/videos/audio1.mp3',
    });
  });

  test('orders by position DESC when sortOrder=desc', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue({ count: 0, rows: [] });

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLtest123' }, query: { sortOrder: 'desc' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.PlaylistVideo.findAndCountAll).toHaveBeenCalledWith(
      expect.objectContaining({ order: [['position', 'DESC']] })
    );
  });

  test('orders by first_seen_at DESC with position tie-break when sortOrder=recent', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue({ count: 0, rows: [] });

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLtest123' }, query: { sortOrder: 'recent' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.PlaylistVideo.findAndCountAll).toHaveBeenCalledWith(
      expect.objectContaining({ order: [['first_seen_at', 'DESC'], ['position', 'ASC']] })
    );
  });

  test('falls back to position ASC for an invalid sortOrder', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue({ count: 0, rows: [] });

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLtest123' }, query: { sortOrder: 'sideways' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.PlaylistVideo.findAndCountAll).toHaveBeenCalledWith(
      expect.objectContaining({ order: [['position', 'ASC']] })
    );
  });

  test('caps pageSize at 200', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue({ count: 0, rows: [] });

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLtest123' }, query: { pageSize: '999' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.PlaylistVideo.findAndCountAll).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 200 })
    );
  });

  test('returns 500 on db error', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAndCountAll.mockRejectedValue(new Error('db error'));

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLtest123' }, query: {}, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to list videos' });
  });

  test('returns 404 for a soft-deleted playlist without listing videos', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(null);

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLdeleted' }, query: {}, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.Playlist.findOne).toHaveBeenCalledWith({
      where: { playlist_id: 'PLdeleted', enabled: true },
    });
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Playlist not found' });
    expect(deps.models.PlaylistVideo.findAndCountAll).not.toHaveBeenCalled();
  });
});

describe('GET /api/playlists/:playlistId/videos watched_by', () => {
  const playlistRows = (youtubeIds) => ({
    count: youtubeIds.length,
    rows: youtubeIds.map((youtubeId, i) => ({
      id: i + 1,
      playlist_id: 'PLtest123',
      youtube_id: youtubeId,
      position: i + 1,
      ignored: false,
      ignored_at: null,
      added_at: null,
      channel_id: null,
    })),
  });

  test('stamps watched_by from watch-status rows keyed by the Videos id', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue(playlistRows(['watched1', 'tracked2']));
    deps.models.Video.findAll.mockResolvedValue([
      {
        id: 42,
        youtubeId: 'watched1',
        removed: false,
        youtube_removed: false,
        filePath: '/videos/watched1.mp4',
        fileSize: 1024,
      },
    ]);
    deps.mediaServers.watchStatusQueries.getWatchedByMap.mockResolvedValue(
      new Map([[42, ['plex', 'jellyfin']]])
    );

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLtest123' }, query: {}, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.mediaServers.watchStatusQueries.getWatchedByMap).toHaveBeenCalledWith([42]);
    const payload = res.json.mock.calls[0][0];
    expect(payload.videos[0].watched_by).toEqual(['plex', 'jellyfin']);
    expect(payload.videos[1].watched_by).toEqual([]);
  });

  test('sets members_access from the recorded members-only state', async () => {
    const deps = buildDeps();
    deps.membersAccess = { getStates: jest.fn().mockResolvedValue(new Map([['members1', 'denied']])) };
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue(playlistRows(['members1', 'public2']));

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const res = createResponse();

    await handler({ params: { playlistId: 'PLtest123' }, query: {}, log: loggerMock }, res);

    const payload = res.json.mock.calls[0][0];
    expect(payload.videos.map((v) => v.members_access)).toEqual(['denied', null]);
  });

  test('keeps listing videos when members-only state cannot be read', async () => {
    const deps = buildDeps();
    deps.membersAccess = { getStates: jest.fn().mockRejectedValue(new Error('db down')) };
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue(playlistRows(['members1']));

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const res = createResponse();

    await handler({ params: { playlistId: 'PLtest123' }, query: {}, log: { ...loggerMock, warn: jest.fn() } }, res);

    expect(res.json.mock.calls[0][0].videos[0].members_access).toBeNull();
  });

  test('keeps watched_by for a previously-downloaded video whose file is gone', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue(playlistRows(['gone1']));
    deps.models.Video.findAll.mockResolvedValue([
      {
        id: 7,
        youtubeId: 'gone1',
        removed: true,
        youtube_removed: false,
        filePath: '/videos/gone1.mp4',
        fileSize: 1024,
      },
    ]);
    deps.mediaServers.watchStatusQueries.getWatchedByMap.mockResolvedValue(
      new Map([[7, ['emby']]])
    );

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLtest123' }, query: {}, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    const payload = res.json.mock.calls[0][0];
    expect(payload.videos[0]).toMatchObject({
      previously_downloaded: true,
      watched_by: ['emby'],
    });
  });
});

describe('GET /api/playlists/:playlistId/videos downloadState filter', () => {
  // dl1 has a usable file; gone2 was downloaded then lost its file
  // (previously_downloaded); new3 has no Video row at all.
  const memberRows = [
    { youtube_id: 'dl1' },
    { youtube_id: 'gone2' },
    { youtube_id: 'new3' },
  ];
  const videoRows = [
    { youtubeId: 'dl1', removed: false, filePath: '/videos/dl1.mp4', audioFilePath: null },
    { youtubeId: 'gone2', removed: false, filePath: null, audioFilePath: null },
  ];

  test('downloadState=downloaded restricts the page query to ids with a usable file', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAll.mockResolvedValue(memberRows);
    deps.models.Video.findAll.mockResolvedValue(videoRows);
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue({
      count: 1,
      rows: [{ id: 1, playlist_id: 'PLtest123', youtube_id: 'dl1', position: 1, ignored: false, ignored_at: null, added_at: null, channel_id: null }],
    });

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLtest123' }, query: { downloadState: 'downloaded' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.PlaylistVideo.findAndCountAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { playlist_id: 'PLtest123', youtube_id: { [Op.in]: ['dl1'] } },
      })
    );
    const payload = res.json.mock.calls[0][0];
    expect(payload.total).toBe(1);
    expect(payload.videos[0]).toMatchObject({ youtube_id: 'dl1', downloaded: true });
  });

  test('downloadState=not_downloaded excludes ids with a usable file; previously-downloaded rows still shown', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAll.mockResolvedValue(memberRows);
    deps.models.Video.findAll.mockResolvedValue(videoRows);
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue({
      count: 2,
      rows: [
        { id: 2, playlist_id: 'PLtest123', youtube_id: 'gone2', position: 2, ignored: false, ignored_at: null, added_at: null, channel_id: null },
        { id: 3, playlist_id: 'PLtest123', youtube_id: 'new3', position: 3, ignored: false, ignored_at: null, added_at: null, channel_id: null },
      ],
    });

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLtest123' }, query: { downloadState: 'not_downloaded' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.PlaylistVideo.findAndCountAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { playlist_id: 'PLtest123', youtube_id: { [Op.notIn]: ['dl1'] } },
      })
    );
    const payload = res.json.mock.calls[0][0];
    expect(payload.videos.map((v) => v.youtube_id)).toEqual(['gone2', 'new3']);
    expect(payload.videos[0]).toMatchObject({ downloaded: false, previously_downloaded: true });
  });

  test('downloadState=downloaded short-circuits to an empty page when nothing is downloaded', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAll.mockResolvedValue(memberRows);
    deps.models.Video.findAll.mockResolvedValue([]);

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLtest123' }, query: { downloadState: 'downloaded' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.json).toHaveBeenCalledWith({ total: 0, videos: [] });
    expect(deps.models.PlaylistVideo.findAndCountAll).not.toHaveBeenCalled();
  });

  test('downloadState=not_downloaded applies no id filter when nothing is downloaded', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAll.mockResolvedValue(memberRows);
    deps.models.Video.findAll.mockResolvedValue([]);
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue({ count: 0, rows: [] });

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLtest123' }, query: { downloadState: 'not_downloaded' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.PlaylistVideo.findAndCountAll).toHaveBeenCalledWith(
      expect.objectContaining({ where: { playlist_id: 'PLtest123' } })
    );
  });

  test('rejects an invalid downloadState with 400', async () => {
    const deps = buildDeps();

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLtest123' }, query: { downloadState: 'sideways' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: expect.stringContaining('downloadState') });
    expect(deps.models.PlaylistVideo.findAndCountAll).not.toHaveBeenCalled();
  });
});

describe('GET /api/playlists/:playlistId/videos watchedState filter', () => {
  // watched1 is downloaded and watched; dl2 is downloaded and unwatched;
  // new3 has no Video row at all (unknown watch state, never downloaded).
  const memberRows = [
    { youtube_id: 'watched1' },
    { youtube_id: 'dl2' },
    { youtube_id: 'new3' },
  ];
  const videoRows = [
    { id: 11, youtubeId: 'watched1', removed: false, filePath: '/videos/watched1.mp4', audioFilePath: null },
    { id: 12, youtubeId: 'dl2', removed: false, filePath: '/videos/dl2.mp4', audioFilePath: null },
  ];

  test('watchedState=watched restricts the page query to watched ids', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAll.mockResolvedValue(memberRows);
    deps.models.Video.findAll.mockResolvedValue(videoRows);
    deps.mediaServers.watchStatusQueries.getWatchedByMap.mockResolvedValue(
      new Map([[11, ['plex']]])
    );
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue({
      count: 1,
      rows: [{ id: 1, playlist_id: 'PLtest123', youtube_id: 'watched1', position: 1, ignored: false, ignored_at: null, added_at: null, channel_id: null }],
    });

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLtest123' }, query: { watchedState: 'watched' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.PlaylistVideo.findAndCountAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { playlist_id: 'PLtest123', youtube_id: { [Op.in]: ['watched1'] } },
      })
    );
  });

  test('watchedState=not_watched excludes watched ids but keeps unknown ones', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAll.mockResolvedValue(memberRows);
    deps.models.Video.findAll.mockResolvedValue(videoRows);
    deps.mediaServers.watchStatusQueries.getWatchedByMap.mockResolvedValue(
      new Map([[11, ['plex']]])
    );
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue({ count: 0, rows: [] });

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLtest123' }, query: { watchedState: 'not_watched' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.PlaylistVideo.findAndCountAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { playlist_id: 'PLtest123', youtube_id: { [Op.notIn]: ['watched1'] } },
      })
    );
  });

  test('watchedState=watched short-circuits to an empty page when nothing is watched', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAll.mockResolvedValue(memberRows);
    deps.models.Video.findAll.mockResolvedValue(videoRows);

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLtest123' }, query: { watchedState: 'watched' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.json).toHaveBeenCalledWith({ total: 0, videos: [] });
    expect(deps.models.PlaylistVideo.findAndCountAll).not.toHaveBeenCalled();
  });

  test('combines downloadState=downloaded with watchedState=not_watched', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAll.mockResolvedValue(memberRows);
    deps.models.Video.findAll.mockResolvedValue(videoRows);
    deps.mediaServers.watchStatusQueries.getWatchedByMap.mockResolvedValue(
      new Map([[11, ['plex']]])
    );
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue({ count: 0, rows: [] });

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      query: { downloadState: 'downloaded', watchedState: 'not_watched' },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.PlaylistVideo.findAndCountAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { playlist_id: 'PLtest123', youtube_id: { [Op.in]: ['dl2'] } },
      })
    );
  });

  test('rejects an invalid watchedState with 400', async () => {
    const deps = buildDeps();

    const handler = getHandler('get', '/api/playlists/:playlistId/videos', deps);
    const req = { params: { playlistId: 'PLtest123' }, query: { watchedState: 'sideways' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: expect.stringContaining('watchedState') });
    expect(deps.models.PlaylistVideo.findAndCountAll).not.toHaveBeenCalled();
  });
});

describe('POST /api/playlists/:playlistId/refresh', () => {
  test('refreshes playlist videos and returns count', async () => {
    const deps = buildDeps();
    deps.playlistModule.fetchAllPlaylistVideos.mockResolvedValue(10);
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('post', '/api/playlists/:playlistId/refresh', deps);
    const req = { params: { playlistId: 'PLtest123' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.playlistModule.fetchAllPlaylistVideos).toHaveBeenCalledWith('PLtest123');
    expect(res.json).toHaveBeenCalledWith({ fetched: 10 });
  });

  test('ignores a legacy fetchAll body field from older cached clients', async () => {
    const deps = buildDeps();
    deps.playlistModule.fetchAllPlaylistVideos.mockResolvedValue(42);
    deps.models.Playlist.findOne.mockResolvedValue(makePlaylist());

    const handler = getHandler('post', '/api/playlists/:playlistId/refresh', deps);
    const req = { params: { playlistId: 'PLtest123' }, body: { fetchAll: 'not-a-boolean' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.playlistModule.fetchAllPlaylistVideos).toHaveBeenCalledWith('PLtest123');
    expect(res.json).toHaveBeenCalledWith({ fetched: 42 });
    expect(res.status).not.toHaveBeenCalledWith(400);
  });

  test('returns 404 for a soft-deleted playlist without fetching', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(null);

    const handler = getHandler('post', '/api/playlists/:playlistId/refresh', deps);
    const req = { params: { playlistId: 'PLdeleted' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.Playlist.findOne).toHaveBeenCalledWith({
      where: { playlist_id: 'PLdeleted', enabled: true },
    });
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Playlist not found' });
    expect(deps.playlistModule.fetchAllPlaylistVideos).not.toHaveBeenCalled();
  });

  test('returns 409 when a fetch is already in progress', async () => {
    const deps = buildDeps();
    deps.playlistModule.fetchAllPlaylistVideos.mockRejectedValue(new Error('FETCH_IN_PROGRESS'));

    const handler = getHandler('post', '/api/playlists/:playlistId/refresh', deps);
    const req = { params: { playlistId: 'PLtest123' }, body: { fetchAll: true }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({ error: 'A refresh is already in progress for this playlist. Wait for it to finish, then try again.' });
  });

  test('returns 404 pointing at the cookies when YouTube says the playlist does not exist', async () => {
    const deps = buildDeps();
    deps.playlistModule.fetchAllPlaylistVideos.mockRejectedValue(playlistFetchError('PLAYLIST_NOT_FOUND', true));

    const handler = getHandler('post', '/api/playlists/:playlistId/refresh', deps);
    const req = { params: { playlistId: 'PLtest123' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: NOT_FOUND_WITH_COOKIES });
  });

  test('returns 500 on fetch error', async () => {
    const deps = buildDeps();
    deps.playlistModule.fetchAllPlaylistVideos.mockRejectedValue(new Error('yt-dlp failed'));

    const handler = getHandler('post', '/api/playlists/:playlistId/refresh', deps);
    const req = { params: { playlistId: 'PLtest123' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to refresh playlist' });
  });
});

describe('POST /api/playlists/:playlistId/sync', () => {
  test('returns 202 immediately without awaiting the sync', async () => {
    const playlist = makePlaylist();
    let releaseSync;
    const syncGate = new Promise((resolve) => { releaseSync = resolve; });
    const deps = buildDeps({
      Playlist: { findOne: jest.fn().mockResolvedValue(playlist) },
      mediaServers: { mediaServerSync: { syncPlaylist: jest.fn().mockReturnValue(syncGate) } },
    });
    const handler = getHandler('post', '/api/playlists/:playlistId/sync', deps);
    const res = createResponse();

    await handler({ params: { playlistId: 'PLtest123' }, log: loggerMock }, res);

    // Responded while the sync promise is still pending.
    expect(deps.mediaServers.mediaServerSync.syncPlaylist).toHaveBeenCalledWith(playlist.id);
    expect(res.status).toHaveBeenCalledWith(202);
    expect(res.json).toHaveBeenCalledWith({ success: true });
    releaseSync();
  });

  test('runs a refresh waiting after an ignore change instead of syncing twice', async () => {
    const playlist = makePlaylist();
    const deps = buildDeps({
      Playlist: { findOne: jest.fn().mockResolvedValue(playlist) },
      playlistOutputRefresh: { runPending: jest.fn().mockReturnValue(true) },
    });
    const handler = getHandler('post', '/api/playlists/:playlistId/sync', deps);
    const res = createResponse();

    await handler({ params: { playlistId: 'PLtest123' }, log: loggerMock }, res);

    expect(deps.playlistOutputRefresh.runPending).toHaveBeenCalledWith(playlist.id);
    expect(deps.mediaServers.mediaServerSync.syncPlaylist).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(202);
  });

  test('returns 404 when the playlist does not exist or is soft-deleted', async () => {
    const deps = buildDeps({
      Playlist: { findOne: jest.fn().mockResolvedValue(null) },
    });
    const handler = getHandler('post', '/api/playlists/:playlistId/sync', deps);
    const res = createResponse();
    await handler({ params: { playlistId: 'nope' }, log: loggerMock }, res);
    expect(deps.models.Playlist.findOne).toHaveBeenCalledWith({
      where: { playlist_id: 'nope', enabled: true },
    });
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Playlist not found' });
  });

  test('returns 500 on db error', async () => {
    const deps = buildDeps({
      Playlist: { findOne: jest.fn().mockRejectedValue(new Error('db down')) },
    });
    const handler = getHandler('post', '/api/playlists/:playlistId/sync', deps);
    const res = createResponse();
    await handler({ params: { playlistId: 'PLtest123' }, log: loggerMock }, res);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Sync failed' });
  });

  test('logs sync failures that happen after the response was sent', async () => {
    const playlist = makePlaylist();
    const deps = buildDeps({
      Playlist: { findOne: jest.fn().mockResolvedValue(playlist) },
      mediaServers: { mediaServerSync: { syncPlaylist: jest.fn().mockRejectedValue(new Error('plex down')) } },
    });
    const handler = getHandler('post', '/api/playlists/:playlistId/sync', deps);
    const res = createResponse();
    await handler({ params: { playlistId: 'PLtest123' }, log: loggerMock }, res);
    await new Promise((resolve) => setImmediate(resolve));

    expect(res.status).toHaveBeenCalledWith(202);
    expect(loggerMock.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error), playlist_id: 'PLtest123' }),
      expect.stringContaining('background playlist sync failed')
    );
  });
});

describe('POST /api/playlists/:playlistId/download', () => {
  test('returns 202 and fires doPlaylistDownloads', async () => {
    const deps = buildDeps();
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('post', '/api/playlists/:playlistId/download', deps);
    const req = { params: { playlistId: 'PLtest123' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.downloadModule.doPlaylistDownloads).toHaveBeenCalledWith(p, {
      youtubeIds: undefined,
      overrideSettings: undefined,
    });
    expect(res.status).toHaveBeenCalledWith(202);
    expect(res.json).toHaveBeenCalledWith({ status: 'accepted', message: 'Playlist download started', queued: 2 });
  });

  test('reports an empty admission without claiming downloads started', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(makePlaylist());
    deps.downloadModule.doPlaylistDownloads.mockResolvedValue(0);
    const handler = getHandler('post', '/api/playlists/:playlistId/download', deps);
    const res = createResponse();
    await handler({ params: { playlistId: 'PLtest123' }, log: loggerMock }, res);
    expect(res.status).toHaveBeenCalledWith(202);
    expect(res.json).toHaveBeenCalledWith({ status: 'accepted', message: 'No eligible videos to queue', queued: 0 });
  });

  test('returns 404 when playlist not found or soft-deleted, without starting downloads', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(null);

    const handler = getHandler('post', '/api/playlists/:playlistId/download', deps);
    const req = { params: { playlistId: 'nope' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.Playlist.findOne).toHaveBeenCalledWith({
      where: { playlist_id: 'nope', enabled: true },
    });
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Playlist not found' });
    expect(deps.downloadModule.doPlaylistDownloads).not.toHaveBeenCalled();
  });

  test('returns 500 when enqueueing playlist downloads fails', async () => {
    const deps = buildDeps();
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);
    deps.downloadModule.doPlaylistDownloads.mockRejectedValue(new Error('yt-dlp missing'));

    const handler = getHandler('post', '/api/playlists/:playlistId/download', deps);
    const req = { params: { playlistId: 'PLtest123' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to start playlist download' });
  });

  test('returns 409 with the reason when downloads are paused for storage', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(makePlaylist());
    deps.downloadModule.doPlaylistDownloads.mockRejectedValue(
      Object.assign(new Error('Downloads are paused: over the limit'), { code: 'DOWNLOADS_PAUSED' })
    );

    const handler = getHandler('post', '/api/playlists/:playlistId/download', deps);
    const req = { params: { playlistId: 'PLtest123' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({ error: 'Downloads are paused: over the limit' });
  });

  test('passes videoIds through to doPlaylistDownloads when provided', async () => {
    const deps = buildDeps();
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('post', '/api/playlists/:playlistId/download', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { videoIds: ['vidA', 'vidB'] },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(deps.downloadModule.doPlaylistDownloads).toHaveBeenCalledWith(p, {
      youtubeIds: ['vidA', 'vidB'],
      overrideSettings: undefined,
    });
    expect(res.status).toHaveBeenCalledWith(202);
  });

  test('returns 400 when videoIds is not an array of non-empty strings', async () => {
    const deps = buildDeps();
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('post', '/api/playlists/:playlistId/download', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { videoIds: ['ok', ''] },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'videoIds must be an array of video ids' });
    expect(deps.downloadModule.doPlaylistDownloads).not.toHaveBeenCalled();
  });

  test('returns 400 when videoIds is not an array', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(makePlaylist());

    const handler = getHandler('post', '/api/playlists/:playlistId/download', deps);
    const req = { params: { playlistId: 'PLtest123' }, body: { videoIds: 'notanarray' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(deps.downloadModule.doPlaylistDownloads).not.toHaveBeenCalled();
  });

  test('returns 400 when videoIds is an empty array', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(makePlaylist());

    const handler = getHandler('post', '/api/playlists/:playlistId/download', deps);
    const req = { params: { playlistId: 'PLtest123' }, body: { videoIds: [] }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(deps.downloadModule.doPlaylistDownloads).not.toHaveBeenCalled();
  });

  test('forwards validated overrideSettings to doPlaylistDownloads', async () => {
    const deps = buildDeps();
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('post', '/api/playlists/:playlistId/download', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { videoIds: ['vidA'], overrideSettings: { resolution: '720', allowRedownload: true } },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(202);
    expect(deps.downloadModule.doPlaylistDownloads).toHaveBeenCalledWith(p, {
      youtubeIds: ['vidA'],
      overrideSettings: { resolution: '720', allowRedownload: true },
    });
  });

  test('rejects malformed overrideSettings with 400', async () => {
    const deps = buildDeps();
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('post', '/api/playlists/:playlistId/download', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { overrideSettings: { resolution: 'banana' } },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid overrideSettings' });
    expect(deps.downloadModule.doPlaylistDownloads).not.toHaveBeenCalled();
  });

  test('rejects a subfolder override the subfolder validator deems invalid', async () => {
    const deps = buildDeps({
      channelSettingsModule: {
        validateSubFolder: jest.fn().mockReturnValue({ valid: false, error: 'bad' }),
      },
    });
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('post', '/api/playlists/:playlistId/download', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { overrideSettings: { subfolder: 'a/../../etc' } },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(deps.channelSettingsModule.validateSubFolder).toHaveBeenCalledWith('a/../../etc');
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid overrideSettings' });
    expect(deps.downloadModule.doPlaylistDownloads).not.toHaveBeenCalled();
  });

  test('forwards a valid subfolder override', async () => {
    const deps = buildDeps();
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('post', '/api/playlists/:playlistId/download', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { overrideSettings: { subfolder: 'Movies' } },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(deps.channelSettingsModule.validateSubFolder).toHaveBeenCalledWith('Movies');
    expect(res.status).toHaveBeenCalledWith(202);
    expect(deps.downloadModule.doPlaylistDownloads).toHaveBeenCalledWith(p, {
      youtubeIds: undefined,
      overrideSettings: { subfolder: 'Movies' },
    });
  });

  test('rejects an invalid rating override with 400', async () => {
    const deps = buildDeps();
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('post', '/api/playlists/:playlistId/download', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { overrideSettings: { rating: 'banana' } },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid overrideSettings' });
    expect(deps.downloadModule.doPlaylistDownloads).not.toHaveBeenCalled();
  });

  test('forwards a valid rating override, normalized', async () => {
    const deps = buildDeps();
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('post', '/api/playlists/:playlistId/download', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { overrideSettings: { rating: 'pg-13' } },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(202);
    expect(deps.downloadModule.doPlaylistDownloads).toHaveBeenCalledWith(p, {
      youtubeIds: undefined,
      overrideSettings: { rating: 'PG-13' },
    });
  });

  test('normalizes an NR rating override to null', async () => {
    const deps = buildDeps();
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);

    const handler = getHandler('post', '/api/playlists/:playlistId/download', deps);
    const req = {
      params: { playlistId: 'PLtest123' },
      body: { overrideSettings: { rating: 'NR' } },
      log: loggerMock,
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(202);
    expect(deps.downloadModule.doPlaylistDownloads).toHaveBeenCalledWith(p, {
      youtubeIds: undefined,
      overrideSettings: { rating: null },
    });
  });
});

describe('POST /api/playlists/:playlistId/regenerate-m3u', () => {
  test('regenerates m3u and returns success', async () => {
    const deps = buildDeps();
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);
    deps.m3uGenerator.generatePlaylistM3U.mockResolvedValue(true);

    const handler = getHandler('post', '/api/playlists/:playlistId/regenerate-m3u', deps);
    const req = { params: { playlistId: 'PLtest123' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.m3uGenerator.generatePlaylistM3U).toHaveBeenCalledWith(p.id);
    expect(res.json).toHaveBeenCalledWith({ success: true });
  });

  // The page shows a success message for any 2xx answer, whatever its body.
  test('answers with an error when the generator reports the file was not written', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(makePlaylist());
    deps.m3uGenerator.generatePlaylistM3U.mockResolvedValue(false);

    const handler = getHandler('post', '/api/playlists/:playlistId/regenerate-m3u', deps);
    const req = { params: { playlistId: 'PLtest123' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'The .m3u file was not rebuilt. The server log has the reason.' });
  });

  test('returns 404 when playlist not found', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(null);

    const handler = getHandler('post', '/api/playlists/:playlistId/regenerate-m3u', deps);
    const req = { params: { playlistId: 'nonexistent' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Playlist not found' });
  });

  test('returns 500 on m3u error', async () => {
    const deps = buildDeps();
    const p = makePlaylist();
    deps.models.Playlist.findOne.mockResolvedValue(p);
    deps.m3uGenerator.generatePlaylistM3U.mockRejectedValue(new Error('write failed'));

    const handler = getHandler('post', '/api/playlists/:playlistId/regenerate-m3u', deps);
    const req = { params: { playlistId: 'PLtest123' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'M3U regen failed' });
  });
});

describe('POST /api/playlists/:playlistId/videos/:ytId/ignore', () => {
  test('returns 404 for a soft-deleted playlist without updating the row', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(null);

    const handler = getHandler('post', '/api/playlists/:playlistId/videos/:ytId/ignore', deps);
    const req = { params: { playlistId: 'PLdeleted', ytId: 'v1' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Playlist not found' });
    expect(deps.models.PlaylistVideo.update).not.toHaveBeenCalled();
  });

  test('marks a video as ignored', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.update.mockResolvedValue([1]);

    const handler = getHandler('post', '/api/playlists/:playlistId/videos/:ytId/ignore', deps);
    const req = { params: { playlistId: 'PLtest123', ytId: 'vid1' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.PlaylistVideo.update).toHaveBeenCalledWith(
      { ignored: true, ignored_at: expect.any(Date) },
      { where: { playlist_id: 'PLtest123', youtube_id: 'vid1' } }
    );
    expect(res.json).toHaveBeenCalledWith({ success: true });
  });

  test('schedules the playlist refresh for the ignored video', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.update.mockResolvedValue([1]);

    const handler = getHandler('post', '/api/playlists/:playlistId/videos/:ytId/ignore', deps);
    await handler({ params: { playlistId: 'PLtest123', ytId: 'vid1' }, log: loggerMock }, createResponse());

    expect(deps.playlistOutputRefresh.scheduleIfListed).toHaveBeenCalledWith(1, ['vid1']);
  });

  test('returns 500 on db error', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.update.mockRejectedValue(new Error('db error'));

    const handler = getHandler('post', '/api/playlists/:playlistId/videos/:ytId/ignore', deps);
    const req = { params: { playlistId: 'PLtest123', ytId: 'vid1' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Ignore failed' });
  });
});

describe('POST /api/playlists/:playlistId/videos/:ytId/unignore', () => {
  test('returns 404 for a soft-deleted playlist without updating the row', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(null);

    const handler = getHandler('post', '/api/playlists/:playlistId/videos/:ytId/unignore', deps);
    const req = { params: { playlistId: 'PLdeleted', ytId: 'v1' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Playlist not found' });
    expect(deps.models.PlaylistVideo.update).not.toHaveBeenCalled();
  });

  test('removes ignored status from a video', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.update.mockResolvedValue([1]);

    const handler = getHandler('post', '/api/playlists/:playlistId/videos/:ytId/unignore', deps);
    const req = { params: { playlistId: 'PLtest123', ytId: 'vid1' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(deps.models.PlaylistVideo.update).toHaveBeenCalledWith(
      { ignored: false, ignored_at: null },
      { where: { playlist_id: 'PLtest123', youtube_id: 'vid1' } }
    );
    expect(res.json).toHaveBeenCalledWith({ success: true });
  });

  test('returns 500 on db error', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.update.mockRejectedValue(new Error('db error'));

    const handler = getHandler('post', '/api/playlists/:playlistId/videos/:ytId/unignore', deps);
    const req = { params: { playlistId: 'PLtest123', ytId: 'vid1' }, log: loggerMock };
    const res = createResponse();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Unignore failed' });
  });

  test('schedules the playlist refresh for the unignored video', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.update.mockResolvedValue([1]);

    const handler = getHandler('post', '/api/playlists/:playlistId/videos/:ytId/unignore', deps);
    await handler({ params: { playlistId: 'PLtest123', ytId: 'vid1' }, log: loggerMock }, createResponse());

    expect(deps.playlistOutputRefresh.scheduleIfListed).toHaveBeenCalledWith(1, ['vid1']);
  });
});

describe('POST /api/playlists/:playlistId/videos/bulk-ignore', () => {
  const ROUTE = '/api/playlists/:playlistId/videos/bulk-ignore';
  const run = async (deps, body, playlistId = 'PLtest123') => {
    const res = createResponse();
    await getHandler('post', ROUTE, deps)({ params: { playlistId }, body, log: loggerMock }, res);
    return res;
  };

  test('ignores the given videos that are not ignored yet and reports how many', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.update.mockResolvedValue([2]);

    const res = await run(deps, { videoIds: ['vid1', 'vid2', 'vid3'] });

    expect(deps.models.PlaylistVideo.update).toHaveBeenCalledWith(
      { ignored: true, ignored_at: expect.any(Date) },
      { where: { playlist_id: 'PLtest123', youtube_id: ['vid1', 'vid2', 'vid3'], ignored: false } }
    );
    expect(res.json).toHaveBeenCalledWith({ success: true, ignored: 2 });
  });

  test('schedules one playlist refresh for the whole selection', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.update.mockResolvedValue([2]);

    await run(deps, { videoIds: ['vid1', 'vid2'] });

    expect(deps.playlistOutputRefresh.scheduleIfListed).toHaveBeenCalledTimes(1);
    expect(deps.playlistOutputRefresh.scheduleIfListed).toHaveBeenCalledWith(1, ['vid1', 'vid2']);
  });

  test('schedules no refresh when every video was already ignored', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.update.mockResolvedValue([0]);

    const res = await run(deps, { videoIds: ['vid1'] });

    expect(res.json).toHaveBeenCalledWith({ success: true, ignored: 0 });
    expect(deps.playlistOutputRefresh.scheduleIfListed).not.toHaveBeenCalled();
  });

  test.each([
    ['a missing list', {}],
    ['an empty list', { videoIds: [] }],
    ['a non-array', { videoIds: 'vid1' }],
    ['a non-string id', { videoIds: ['vid1', 7] }],
    ['an empty id', { videoIds: [''] }],
    ['more ids than the limit', { videoIds: Array.from({ length: 1001 }, (_, i) => `vid${i}`) }],
  ])('returns 400 for %s', async (_name, body) => {
    const deps = buildDeps();

    const res = await run(deps, body);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'Select between 1 and 1000 videos' });
    expect(deps.models.PlaylistVideo.update).not.toHaveBeenCalled();
  });

  test('returns 404 for a soft-deleted playlist without updating rows', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(null);

    const res = await run(deps, { videoIds: ['vid1'] }, 'PLdeleted');

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Playlist not found' });
    expect(deps.models.PlaylistVideo.update).not.toHaveBeenCalled();
  });

  test('returns 500 on db error', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.update.mockRejectedValue(new Error('db error'));

    const res = await run(deps, { videoIds: ['vid1'] });

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Ignore failed' });
    expect(deps.playlistOutputRefresh.scheduleIfListed).not.toHaveBeenCalled();
  });
});

describe('POST /api/playlists/:playlistId/run-pending-refresh', () => {
  const ROUTE = '/api/playlists/:playlistId/run-pending-refresh';

  test('starts a waiting refresh and reports it', async () => {
    const deps = buildDeps({ playlistOutputRefresh: { runPending: jest.fn().mockReturnValue(true) } });
    const res = createResponse();

    await getHandler('post', ROUTE, deps)({ params: { playlistId: 'PLtest123' }, log: loggerMock }, res);

    expect(deps.playlistOutputRefresh.runPending).toHaveBeenCalledWith(1);
    expect(res.json).toHaveBeenCalledWith({ started: true });
  });

  test('reports that nothing was waiting', async () => {
    const deps = buildDeps();
    const res = createResponse();

    await getHandler('post', ROUTE, deps)({ params: { playlistId: 'PLtest123' }, log: loggerMock }, res);

    expect(res.json).toHaveBeenCalledWith({ started: false });
  });

  test('returns 404 for a soft-deleted playlist', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(null);
    const res = createResponse();

    await getHandler('post', ROUTE, deps)({ params: { playlistId: 'PLdeleted' }, log: loggerMock }, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(deps.playlistOutputRefresh.runPending).not.toHaveBeenCalled();
  });

  test('returns 500 on db error', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockRejectedValue(new Error('db down'));
    const res = createResponse();

    await getHandler('post', ROUTE, deps)({ params: { playlistId: 'PLtest123' }, log: loggerMock }, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Could not start the playlist refresh' });
  });
});


describe('playlist following and existing batches', () => {
  const request = (body = {}, query = {}) => ({ params: { playlistId: 'PLtest123' }, body, query, log: loggerMock });
  const candidates = [
    { youtube_id: 'newest', title: 'Newest', position: 1, published_at: '20260901' },
    { youtube_id: 'oldest', title: 'Oldest', position: 2, published_at: '20200101' },
  ];

  test('previews eligible entries across the full playlist', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAll.mockResolvedValue(candidates);
    const res = createResponse();
    await getHandler('get', '/api/playlists/:playlistId/download-preview', deps)(request({}, { order: 'published', count: '1' }), res);
    expect(res.json).toHaveBeenCalledWith({
      candidates: candidates.map((candidate) => ({ ...candidate, filtered: false })),
      selectedIds: ['newest'],
      missingDates: 0,
    });
    expect(deps.downloadModule.doPlaylistDownloads).not.toHaveBeenCalled();
  });

  test('the preview does not suggest videos the playlist download filters skip', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(makePlaylist({ min_duration: 600, max_duration: null, title_filter_regex: null }));
    deps.models.PlaylistVideo.findAll.mockResolvedValue([
      { ...candidates[0], duration: 30 }, { ...candidates[1], duration: 900 },
    ]);
    const res = createResponse();
    await getHandler('get', '/api/playlists/:playlistId/download-preview', deps)(request({}, { order: 'asc', count: '5' }), res);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ selectedIds: ['oldest'] }));
  });

  test('date gaps are visible rather than silently selecting from an end', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAll.mockResolvedValue([{ ...candidates[0], published_at: null }, candidates[1]]);
    const res = createResponse();
    await getHandler('get', '/api/playlists/:playlistId/download-preview', deps)(request({}, { order: 'published', count: '1' }), res);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ selectedIds: [], missingDates: 1 }));
  });

  test.each(['0', '1001', '1.5', 'invalid'])('rejects invalid preview count %s', async (count) => {
    const deps = buildDeps();
    const res = createResponse();
    await getHandler('get', '/api/playlists/:playlistId/download-preview', deps)(request({}, { count }), res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(deps.models.PlaylistVideo.findAll).not.toHaveBeenCalled();
  });

  test('first setup refreshes the snapshot without downloading existing entries', async () => {
    const deps = buildDeps();
    const p = makePlaylist({ auto_download: false });
    deps.models.Playlist.findOne.mockResolvedValue(p);
    const res = createResponse();
    await getHandler('post', '/api/playlists/:playlistId/following', deps)(request(), res);
    expect(deps.playlistModule.refreshForFollowing).toHaveBeenCalledWith(p, { resetFollowing: false });
    expect(p.update).toHaveBeenCalledWith({ auto_download: true });
    expect(deps.downloadModule.doPlaylistDownloads).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ queued: 0 }));
  });

  test('a failed initial refresh does not enable following or queue a batch', async () => {
    const deps = buildDeps();
    const p = makePlaylist({ auto_download: false });
    deps.models.Playlist.findOne.mockResolvedValue(p);
    deps.playlistModule.refreshForFollowing.mockRejectedValue(new Error('PLAYLIST_REFRESH_INCOMPLETE'));
    const res = createResponse();
    await getHandler('post', '/api/playlists/:playlistId/following', deps)(request({ videoIds: ['newest'] }), res);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(p.update).not.toHaveBeenCalled();
    expect(deps.downloadModule.doPlaylistDownloads).not.toHaveBeenCalled();
  });

  test('resuming preserves the saved cutoff', async () => {
    const deps = buildDeps();
    const p = makePlaylist({ auto_download_baseline_at: new Date('2026-01-01'), auto_download_baseline_id: 10 });
    deps.models.Playlist.findOne.mockResolvedValue(p);
    const res = createResponse();
    await getHandler('post', '/api/playlists/:playlistId/following', deps)(request(), res);
    expect(deps.playlistModule.refreshForFollowing).not.toHaveBeenCalled();
    expect(p.update).toHaveBeenCalledWith({ auto_download: true });
  });

  test('follow from now explicitly replaces the snapshot without queuing', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(makePlaylist({ auto_download_baseline_at: new Date('2026-01-01') }));
    const res = createResponse();
    await getHandler('post', '/api/playlists/:playlistId/following', deps)(request({ restart: true }), res);
    expect(deps.playlistModule.refreshForFollowing).toHaveBeenCalledWith(expect.objectContaining({ playlist_id: 'PLtest123' }), { resetFollowing: true });
    expect(deps.downloadModule.doPlaylistDownloads).not.toHaveBeenCalled();
  });

  test('keeps a selected older batch retryable when queuing fails', async () => {
    const deps = buildDeps();
    const p = makePlaylist({ auto_download: true, auto_download_baseline_at: new Date('2026-01-01') });
    deps.models.Playlist.findOne.mockResolvedValue(p);
    deps.models.PlaylistVideo.findAll.mockResolvedValue(candidates);
    deps.downloadModule.doPlaylistDownloads.mockRejectedValue(new Error('queue failed'));
    const res = createResponse();
    await getHandler('post', '/api/playlists/:playlistId/download-batch', deps)(request({ videoIds: ['oldest', 'not-in-playlist'] }), res);
    expect(deps.models.PlaylistVideo.update).toHaveBeenCalledWith({ auto_download_requested: true }, {
      where: { playlist_id: 'PLtest123', youtube_id: ['oldest'] },
    });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ queued: 0, warning: expect.any(String) }));
    expect(p.update).not.toHaveBeenCalled();
  });

  test('an empty batch never turns into download-all', async () => {
    const deps = buildDeps();
    const res = createResponse();
    await getHandler('post', '/api/playlists/:playlistId/download-batch', deps)(request({ videoIds: [] }), res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(deps.downloadModule.doPlaylistDownloads).not.toHaveBeenCalled();
  });

  test.each(['recent', 'downloaded'])('sorts %s before paginating', async (sortOrder) => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue({ count: 0, rows: [] });
    await getHandler('get', '/api/playlists/:playlistId/videos', deps)(request({}, { sortOrder, page: '2', pageSize: '20' }), createResponse());
    expect(deps.models.PlaylistVideo.findAndCountAll).toHaveBeenCalledWith(expect.objectContaining({
      order: [[sortOrder === 'recent' ? 'first_seen_at' : 'downloaded_at', 'DESC'], ['position', 'ASC']],
      offset: 20, limit: 20,
    }));
  });
});

describe('playlist following validation and errors', () => {
  const req = (body = {}, query = {}) => ({ params: { playlistId: 'PLtest123' }, body, query, log: loggerMock });

  test.each([
    ['get', '/api/playlists/:playlistId/download-preview'],
    ['post', '/api/playlists/:playlistId/download-batch'],
    ['post', '/api/playlists/:playlistId/following'],
  ])('%s %s returns 404 for a missing or disabled playlist', async (method, path) => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(null);
    const res = createResponse();
    await getHandler(method, path, deps)(req({ videoIds: ['video'] }), res);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(deps.downloadModule.doPlaylistDownloads).not.toHaveBeenCalled();
  });

  test.each([
    { restart: 'true' }, { restart: null }, { videoIds: 'video' }, { videoIds: null },
    { videoIds: Array.from({ length: 1001 }, (_, i) => `video${i}`) },
    { restart: true, videoIds: ['video'] },
  ])('rejects invalid following options %#', async (body) => {
    const deps = buildDeps();
    const res = createResponse();
    await getHandler('post', '/api/playlists/:playlistId/following', deps)(req(body), res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(deps.playlistModule.refreshForFollowing).not.toHaveBeenCalled();
  });

  test('rejects an unknown preview order', async () => {
    const deps = buildDeps();
    const res = createResponse();
    await getHandler('get', '/api/playlists/:playlistId/download-preview', deps)(req({}, { order: 'random' }), res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(deps.models.PlaylistVideo.findAll).not.toHaveBeenCalled();
  });

  test('successfully queues the selected batch without resetting following', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAll.mockResolvedValue([{ youtube_id: 'video', title: 'Video' }]);
    deps.downloadModule.doPlaylistDownloads.mockResolvedValue(1);
    const res = createResponse();
    await getHandler('post', '/api/playlists/:playlistId/download-batch', deps)(req({ videoIds: ['video'] }), res);
    expect(res.status).toHaveBeenCalledWith(202);
    expect(res.json).toHaveBeenCalledWith({ queued: 1 });
    expect(deps.playlistModule.refreshForFollowing).not.toHaveBeenCalled();
  });

  test('a legacy playlist without a baseline gets an honest queue failure', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(makePlaylist({ auto_download: true, auto_download_baseline_at: null }));
    deps.models.PlaylistVideo.findAll.mockResolvedValue([{ youtube_id: 'video', title: 'Video' }]);
    deps.downloadModule.doPlaylistDownloads.mockRejectedValue(new Error('queue down'));
    const res = createResponse();
    await getHandler('post', '/api/playlists/:playlistId/download-batch', deps)(req({ videoIds: ['video'] }), res);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(deps.models.PlaylistVideo.update).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to queue selected videos; please retry' });
  });

  test('PATCH establishes the first starting point before enabling downloads', async () => {
    const deps = buildDeps();
    const p = makePlaylist({ auto_download: false, auto_download_baseline_at: null });
    deps.models.Playlist.findOne.mockResolvedValue(p);
    await getHandler('patch', '/api/playlists/:playlistId', deps)(req({ auto_download: true }), createResponse());
    expect(deps.playlistModule.refreshForFollowing).toHaveBeenCalledWith(p);
    expect(p.update).toHaveBeenCalledWith({ auto_download: true });
    expect(deps.playlistModule.refreshForFollowing.mock.invocationCallOrder[0]).toBeLessThan(p.update.mock.invocationCallOrder[0]);
  });

  test.each([true, false])('resetting preserves auto_download=%s', async (autoDownload) => {
    const deps = buildDeps();
    const p = makePlaylist({ auto_download: autoDownload, auto_download_baseline_at: new Date() });
    deps.models.Playlist.findOne.mockResolvedValue(p);
    const res = createResponse();
    await getHandler('post', '/api/playlists/:playlistId/following', deps)(req({ restart: true }), res);
    expect(p.update).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ playlist: expect.objectContaining({ auto_download: autoDownload }) }));
  });

  describe.each([
    ['patch', '/api/playlists/:playlistId', { auto_download: true }],
    ['post', '/api/playlists/:playlistId/following', {}],
  ])('%s %s', (method, path, body) => {
    test.each([
      ['FETCH_IN_PROGRESS', 409, 'already in progress'],
      ['PLAYLIST_TOO_LARGE', 422, '5,000'],
      ['PLAYLIST_REFRESH_INCOMPLETE', 503, 'starting point was not changed'],
    ])('maps %s to %s without enabling downloads', async (error, status, message) => {
      const deps = buildDeps();
      const p = makePlaylist({ auto_download: false });
      deps.models.Playlist.findOne.mockResolvedValue(p);
      deps.playlistModule.refreshForFollowing.mockRejectedValue(new Error(error));
      const res = createResponse();
      await getHandler(method, path, deps)(req(body), res);
      expect(res.status).toHaveBeenCalledWith(status);
      expect(res.json).toHaveBeenCalledWith({ error: expect.stringContaining(message) });
      expect(p.update).not.toHaveBeenCalled();
    });
  });

  test('returns the older existing count separately from future and requested entries', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(makePlaylist({ auto_download_baseline_at: new Date(), auto_download_baseline_id: 10 }));
    deps.models.PlaylistVideo.findAll.mockResolvedValue([
      { id: 1, youtube_id: 'old', title: 'Old' },
      { id: 2, youtube_id: 'chosen', title: 'Chosen', auto_download_requested: true },
      { id: 11, youtube_id: 'new', title: 'New' },
    ]);
    const res = createResponse();
    await getHandler('get', '/api/playlists/:playlistId', deps)(req(), res);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ not_downloaded_count: 3, following_existing_count: 1, following_requested_count: 1 }));
  });

  test('orders by publication with downloaded metadata fallback before paginating', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue({ rows: [], count: 0 });
    await getHandler('get', '/api/playlists/:playlistId/videos', deps)(req({}, { sortOrder: 'published', page: '2', pageSize: '20' }), createResponse());
    expect(deps.models.PlaylistVideo.findAndCountAll).toHaveBeenCalledWith(expect.objectContaining({
      order: [[expect.objectContaining({ val: 'COALESCE(STR_TO_DATE(PlaylistVideo.published_at, \'%Y%m%d\'), (SELECT STR_TO_DATE(v.original_date, \'%Y%m%d\') FROM videos v WHERE v.youtube_id = PlaylistVideo.youtube_id LIMIT 1))' }), 'DESC'], ['position', 'ASC']],
      offset: 20, limit: 20,
    }));
  });
});


describe('playlist setup recovery and validation', () => {
  const request = (body = {}) => ({ params: { playlistId: 'PLtest123' }, body, log: loggerMock });

  test.each(['true', 1, null])('PATCH rejects non-boolean auto_download %j', async (value) => {
    const deps = buildDeps();
    const res = createResponse();
    await getHandler('patch', '/api/playlists/:playlistId', deps)(request({ auto_download: value }), res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(deps.models.Playlist.findOne).not.toHaveBeenCalled();
  });

  test.each([
    [true, new Date('2026-09-01')], [false, new Date('2026-09-01')], [false, null],
  ])('PATCH auto_download=%s with baseline=%s skips refresh', async (enabled, baseline) => {
    const deps = buildDeps();
    const p = makePlaylist({ auto_download_baseline_at: baseline });
    deps.models.Playlist.findOne.mockResolvedValue(p);
    await getHandler('patch', '/api/playlists/:playlistId', deps)(request({ auto_download: enabled }), createResponse());
    expect(deps.playlistModule.refreshForFollowing).not.toHaveBeenCalled();
    expect(p.update).toHaveBeenCalledWith({ auto_download: enabled });
  });

  test.each(['following', 'download-batch'])('%s rejects a non-string id element', async (endpoint) => {
    const deps = buildDeps();
    const res = createResponse();
    await getHandler('post', `/api/playlists/:playlistId/${endpoint}`, deps)(request({ videoIds: ['valid', 42] }), res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(deps.downloadModule.doPlaylistDownloads).not.toHaveBeenCalled();
  });

  describe.each([false, true])('subscribing with restored=%s', (restored) => {
    const setup = () => {
      const deps = buildDeps();
      const p = makePlaylist({ auto_download: true });
      deps.playlistModule.getPlaylistInfo.mockResolvedValue({ playlist_id: p.playlist_id });
      deps.playlistModule.upsertPlaylist.mockResolvedValue({ playlist: p, restored });
      return { deps, p };
    };

    test('sets up following when the saved setting is enabled', async () => {
      const { deps, p } = setup();
      const res = createResponse();
      await getHandler('post', '/api/playlists', deps)(request({ url: 'https://youtube.com/playlist?list=PLtest123' }), res);
      expect(deps.playlistModule.refreshForFollowing).toHaveBeenCalledWith(p, { followFromNow: true });
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({ playlist: p, restored });
    });

    test.each(['PLAYLIST_TOO_LARGE', 'PLAYLIST_REFRESH_INCOMPLETE'])('returns the saved subscription with a warning after %s', async (code) => {
      const { deps, p } = setup();
      const err = new Error(code);
      deps.playlistModule.refreshForFollowing.mockRejectedValue(err);
      const res = createResponse();
      await getHandler('post', '/api/playlists', deps)(request({ url: 'https://youtube.com/playlist?list=PLtest123' }), res);
      expect(deps.playlistModule.recoverFollowingSetup).toHaveBeenCalledWith(p, err, { disableAutoDownload: true });
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({ playlist: p, restored, warning: 'Playlist saved. Auto-download setup needs attention.' });
    });

    test('does not disable following just because another refresh is running', async () => {
      const { deps, p } = setup();
      deps.playlistModule.refreshForFollowing.mockRejectedValue(new Error('FETCH_IN_PROGRESS'));
      const res = createResponse();
      await getHandler('post', '/api/playlists', deps)(request({ url: 'https://youtube.com/playlist?list=PLtest123' }), res);
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({ playlist: p, restored, warning: expect.stringContaining('refresh is already in progress') });
      expect(deps.playlistModule.recoverFollowingSetup).not.toHaveBeenCalled();
      expect(p.update).not.toHaveBeenCalled();
    });
  });
});

describe('GET /api/playlists/:playlistId/videos download filters', () => {
  const row = (youtube_id, duration, overrides = {}) => ({
    id: 1, playlist_id: 'PLtest123', youtube_id, position: 1, title: youtube_id, duration,
    ignored: false, ignored_at: null, channel_id: null, ...overrides,
  });
  const listVideos = async (deps, rows) => {
    deps.models.PlaylistVideo.findAndCountAll.mockResolvedValue({ count: rows.length, rows });
    const res = createResponse();
    await getHandler('get', '/api/playlists/:playlistId/videos', deps)(
      { params: { playlistId: 'PLtest123' }, query: {}, log: loggerMock }, res
    );
    return Object.fromEntries(res.json.mock.calls[0][0].videos.map((video) => [video.youtube_id, video.filtered]));
  };
  const depsWithFilters = (filters) => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(makePlaylist({
      min_duration: null, max_duration: null, title_filter_regex: null, ...filters,
    }));
    return deps;
  };

  test('marks the undownloaded videos the filters skip', async () => {
    const deps = depsWithFilters({ min_duration: 600 });
    expect(await listVideos(deps, [row('short', 30), row('long', 900)])).toEqual({ short: true, long: false });
  });

  test('marks nothing on a playlist without filters', async () => {
    expect(await listVideos(depsWithFilters({}), [row('short', 30)])).toEqual({ short: false });
  });

  test('does not mark a video that is already downloaded', async () => {
    const deps = depsWithFilters({ min_duration: 600 });
    deps.models.Video.findAll.mockResolvedValue([{ id: 7, youtubeId: 'short', removed: false, filePath: '/v/short.mp4' }]);
    expect(await listVideos(deps, [row('short', 30)])).toEqual({ short: false });
  });

  test('does not mark a video the user selected for download', async () => {
    const deps = depsWithFilters({ min_duration: 600 });
    expect(await listVideos(deps, [row('short', 30, { auto_download_requested: true })])).toEqual({ short: false });
  });

  // The page shows the playlist's filter_error instead of flagging every row.
  test('marks nothing when the title filter cannot be evaluated', async () => {
    const deps = depsWithFilters({ title_filter_regex: '[unclosed' });
    expect(await listVideos(deps, [row('short', 30)])).toEqual({ short: false });
  });
});

describe('POST /api/playlists/:playlistId/filter-preview', () => {
  const tracked = [
    { id: 2, youtube_id: 'ep', title: 'Episode 2', duration: 900 },
    { id: 1, youtube_id: 'trailer', title: 'Trailer', duration: 60 },
  ];
  const preview = async (deps, body) => {
    const res = createResponse();
    await getHandler('post', '/api/playlists/:playlistId/filter-preview', deps)(
      { params: { playlistId: 'PLtest123' }, body, log: loggerMock }, res
    );
    return res;
  };

  test('previews the proposed filters against the tracked videos', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAll.mockResolvedValue(tracked);
    const res = await preview(deps, { title_filter_regex: 'Episode', min_duration: null, max_duration: null });
    expect(res.json).toHaveBeenCalledWith({
      totalCount: 2, matchCount: 1, waitingCount: null, truncated: false,
      videos: [
        { youtube_id: 'ep', title: 'Episode 2', duration: 900, matches: true },
        { youtube_id: 'trailer', title: 'Trailer', duration: 60, matches: false },
      ],
    });
  });

  test('treats missing fields as no filter', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAll.mockResolvedValue(tracked);
    const res = await preview(deps, {});
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ totalCount: 2, matchCount: 2 }));
  });

  test('rejects a pattern the title filter validator rejects, before reading the playlist', async () => {
    const deps = buildDeps();
    deps.channelSettingsModule.validateTitleRegex.mockReturnValue({ valid: false, error: 'Invalid regex pattern: nope' });
    const res = await preview(deps, { title_filter_regex: '[unclosed' });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid regex pattern: nope' });
    expect(deps.models.Playlist.findOne).not.toHaveBeenCalled();
  });

  test.each([{ title_filter_regex: 42 }, { title_filter_regex: ['a'] }])('rejects a non-string pattern %j', async (body) => {
    const deps = buildDeps();
    const res = await preview(deps, body);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(deps.channelSettingsModule.validateTitleRegex).not.toHaveBeenCalled();
  });

  test('rejects durations the channel duration rules reject', async () => {
    const deps = buildDeps();
    deps.channelSettingsModule.validateDurationSettings.mockReturnValue({ valid: false, error: 'Minimum duration must be less than maximum duration' });
    const res = await preview(deps, { min_duration: 600, max_duration: 60 });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'Minimum duration must be less than maximum duration' });
  });

  test('returns 404 for a missing or disabled playlist', async () => {
    const deps = buildDeps();
    deps.models.Playlist.findOne.mockResolvedValue(null);
    const res = await preview(deps, { title_filter_regex: 'Episode' });
    expect(res.status).toHaveBeenCalledWith(404);
  });

  test('returns 400 with the reason when the pattern cannot be evaluated', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAll.mockResolvedValue(tracked);
    const res = await preview(deps, { title_filter_regex: '[unclosed' });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: expect.stringMatching(/Invalid regex pattern/) });
  });

  test('returns 500 when the preview fails', async () => {
    const deps = buildDeps();
    deps.models.PlaylistVideo.findAll.mockRejectedValue(new Error('db down'));
    const res = await preview(deps, { title_filter_regex: 'Episode' });
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to preview the filters' });
  });
});
