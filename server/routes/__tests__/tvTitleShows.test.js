/* eslint-env jest */
const express = require('express');
const request = require('supertest');
const { POSTER_MESSAGES } = require('../../modules/tvShows/titleShowDrafts');

jest.mock('../../logger', () => ({ error: jest.fn(), info: jest.fn(), warn: jest.fn(), debug: jest.fn() }));
// For the list size checks, which run the real service, saver and drafts:
// everything past the drafts (database, planner, Python) is replaced.
jest.mock('../../db', () => ({ sequelize: { transaction: jest.fn() } }));
jest.mock('../../models/channel', () => ({}));
jest.mock('../../models/video', () => ({}));
jest.mock('../../models/videoclassification', () => ({}));
jest.mock('../../models/episodeconflict', () => ({}));
jest.mock('../../models/tvshow', () => ({}));
jest.mock('../../models/channelvideo', () => ({}));
jest.mock('../../modules/configModule', () => ({ directoryPath: '/d' }));
jest.mock('../../modules/sidecarWriter', () => ({ writeShowMetadata: jest.fn() }));
jest.mock('../../modules/download/videoActivity', () => ({ isActive: jest.fn(() => false) }));
jest.mock('../../modules/titleFilterRegex', () => ({ checkPatterns: jest.fn(), classifyTitles: jest.fn() }));
jest.mock('../../modules/tvShows/channelFolders', () => ({ channelTvFolder: jest.fn(() => 'TV Shows'), showDirectory: jest.fn() }));
jest.mock('../../modules/tvShows/libraryLayouts', () => ({ hasTvFolders: jest.fn(() => true) }));
jest.mock('../../modules/tvShows/titleShowStore', () => ({
  listTitleShows: jest.fn(), toDraft: jest.fn(), assertOwnShows: jest.fn(), assertFolderNamesFree: jest.fn(), highWaterMarks: jest.fn(),
}));
jest.mock('../../modules/tvShows/titlePlanner', () => ({ planChannel: jest.fn() }));
jest.mock('../../modules/tvShows/titleRowWriter', () => ({ applyPlan: jest.fn(), isRowChangedError: jest.fn(() => false) }));
jest.mock('../../modules/tvShows/archiveSuppressor', () => ({ flush: jest.fn() }));
jest.mock('../../modules/tvShows/titleShowQueries', () => ({}));
jest.mock('../../modules/tvShows/episodeConflicts', () => ({}));

const CHANNEL_ID = 'UCDrqiuwNRbEahL1UEB0hkKQ';
const VIDEO_ID = 'y7xVT7DTt2k';
const TOKEN = 'session-token';
const RATE_LIMIT = 60;
// Wording sheet A18.
const RATE_LIMITED = 'Too many requests, please try again shortly';
const NOT_A_TV_CHANNEL = 'Shows need this channel to be a TV show. Switch it in Channel Settings > TV Show first.';

function refusal(message, status, extra = {}) {
  return Object.assign(new Error(message), { status }, extra);
}

const notTvChannel = () => refusal(NOT_A_TV_CHANNEL, 409, { code: 'NOT_A_TV_CHANNEL' });

describe('title show routes', () => {
  let app;
  let titleShowService;
  let models;
  let logger;
  const channel = { channel_id: CHANNEL_ID, title: 'BEYBLADE Official' };
  const SHOWS = { tvChannel: true, libraryFolder: 'TV Shows', shows: [], conflicts: [], showOnlyDownloads: false };

  const api = (method, path) => request(app)[method](path).set('x-access-token', TOKEN);

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    logger = require('../../logger');
    titleShowService = {
      getChannelShows: jest.fn().mockResolvedValue(SHOWS),
      createShow: jest.fn().mockResolvedValue(SHOWS),
      updateShow: jest.fn().mockResolvedValue(SHOWS),
      retireShow: jest.fn().mockResolvedValue(SHOWS),
      restoreShow: jest.fn().mockResolvedValue(SHOWS),
      reorderShows: jest.fn().mockResolvedValue(SHOWS),
      recheck: jest.fn().mockResolvedValue(SHOWS),
      setShowOnly: jest.fn().mockResolvedValue({ showOnlyDownloads: true }),
      preview: jest.fn().mockResolvedValue({ shows: [] }),
      useDuplicateCopy: jest.fn().mockResolvedValue(SHOWS),
      missingEpisodes: jest.fn().mockResolvedValue({ seasons: [] }),
      getVideoEpisode: jest.fn().mockResolvedValue({ channelId: CHANNEL_ID }),
      assignEpisode: jest.fn().mockResolvedValue({ channelId: CHANNEL_ID }),
    };
    models = { Channel: { findOne: jest.fn().mockResolvedValue(channel) } };
    const createRoutes = require('../tvTitleShows');
    app = express();
    app.use(express.json());
    app.use(createRoutes({
      verifyToken: (req, res, next) => (req.headers['x-access-token'] ? next() : res.status(401).json({ error: 'No token' })),
      titleShowService,
      models,
    }));
  });

  // [method, path, body, service method]
  const ROUTES = [
    ['get', `/api/channels/${CHANNEL_ID}/tv/shows`, undefined, 'getChannelShows'],
    ['post', `/api/channels/${CHANNEL_ID}/tv/shows`, { name: 'x' }, 'createShow'],
    ['put', `/api/channels/${CHANNEL_ID}/tv/shows/order`, { showIds: [4, 3] }, 'reorderShows'],
    ['put', `/api/channels/${CHANNEL_ID}/tv/shows/4`, { name: 'x' }, 'updateShow'],
    ['delete', `/api/channels/${CHANNEL_ID}/tv/shows/4`, undefined, 'retireShow'],
    ['post', `/api/channels/${CHANNEL_ID}/tv/shows/5/restore`, undefined, 'restoreShow'],
    ['get', `/api/channels/${CHANNEL_ID}/tv/shows/3/missing`, undefined, 'missingEpisodes'],
    ['post', `/api/channels/${CHANNEL_ID}/tv/preview`, { shows: [] }, 'preview'],
    ['put', `/api/channels/${CHANNEL_ID}/tv/show-only`, { enabled: true }, 'setShowOnly'],
    ['post', `/api/channels/${CHANNEL_ID}/tv/conflicts/${VIDEO_ID}/use-copy`, undefined, 'useDuplicateCopy'],
    ['post', `/api/channels/${CHANNEL_ID}/tv/recheck`, undefined, 'recheck'],
    ['get', `/api/videos/${VIDEO_ID}/episode`, undefined, 'getVideoEpisode'],
    ['put', `/api/videos/${VIDEO_ID}/episode`, { automatic: true }, 'assignEpisode'],
  ];
  const CHANGE_ROUTES = ROUTES.filter(([, , , method]) => (
    !['getChannelShows', 'missingEpisodes', 'preview', 'getVideoEpisode'].includes(method)
  ));

  describe('every route', () => {
    test.each(ROUTES)('%s %s answers 401 without a token', async (method, path, body, serviceMethod) => {
      const res = await request(app)[method](path).send(body);
      expect(res.status).toBe(401);
      expect(titleShowService[serviceMethod]).not.toHaveBeenCalled();
    });
  });

  describe('the save routes', () => {
    const SAVE_METHODS = ['createShow', 'reorderShows', 'updateShow', 'retireShow', 'restoreShow', 'useDuplicateCopy', 'recheck'];
    const SAVE_ROUTES = ROUTES.filter(([, , , method]) => SAVE_METHODS.includes(method));
    const savesCalled = () => SAVE_METHODS.reduce((total, method) => total + titleShowService[method].mock.calls.length, 0);

    test(`share one limit of ${RATE_LIMIT} requests a minute`, async () => {
      for (let i = 0; i < RATE_LIMIT; i += 1) {
        const [method, path, body] = SAVE_ROUTES[i % SAVE_ROUTES.length];
        await api(method, path).send(body);
      }

      for (const [method, path, body] of SAVE_ROUTES) {
        const res = await api(method, path).send(body);
        expect([res.status, res.body]).toEqual([429, { error: RATE_LIMITED }]);
      }
      expect(savesCalled()).toBe(RATE_LIMIT);
    });

    test('leave the preview limit alone', async () => {
      for (let i = 0; i < RATE_LIMIT; i += 1) await api('post', `/api/channels/${CHANNEL_ID}/tv/recheck`);

      const res = await api('post', `/api/channels/${CHANNEL_ID}/tv/preview`).send({ shows: [] });
      expect(res.status).toBe(200);
    });
  });

  describe('a channel that is not a TV channel', () => {
    test.each(CHANGE_ROUTES)('%s %s answers the saver\'s 409 NOT_A_TV_CHANNEL', async (method, path, body, serviceMethod) => {
      titleShowService[serviceMethod].mockRejectedValue(notTvChannel());
      const res = await api(method, path).send(body);
      expect([res.status, res.body]).toEqual([409, { error: NOT_A_TV_CHANNEL, code: 'NOT_A_TV_CHANNEL' }]);
    });

    test('GET .../tv/shows lists its resting shows', async () => {
      const resting = { ...SHOWS, tvChannel: false, libraryFolder: null, shows: [{ id: 3, name: 'Beyblade' }] };
      titleShowService.getChannelShows.mockResolvedValue(resting);
      const res = await api('get', `/api/channels/${CHANNEL_ID}/tv/shows`);
      expect([res.status, res.body]).toEqual([200, resting]);
    });
  });

  describe('GET /api/channels/:channelId/tv/shows', () => {
    test('returns the channel\'s shows', async () => {
      const res = await api('get', `/api/channels/${CHANNEL_ID}/tv/shows`);
      expect([res.status, res.body]).toEqual([200, SHOWS]);
      expect(titleShowService.getChannelShows).toHaveBeenCalledWith(channel);
    });

    test('answers 404 for an unknown channel', async () => {
      models.Channel.findOne.mockResolvedValue(null);
      const res = await api('get', `/api/channels/${CHANNEL_ID}/tv/shows`);
      expect([res.status, res.body]).toEqual([404, { error: 'Channel not found' }]);
    });

    test('answers its own sentence when the channel read fails', async () => {
      models.Channel.findOne.mockRejectedValue(new Error('ECONNREFUSED 10.0.0.5:3306'));
      const res = await api('get', `/api/channels/${CHANNEL_ID}/tv/shows`);
      expect([res.status, res.body]).toEqual([500, { error: 'Failed to load the channel\'s shows' }]);
    });
  });

  describe('POST /api/channels/:channelId/tv/shows', () => {
    test('adds a show', async () => {
      const draft = { name: 'Beyblade', patterns: [] };
      const res = await api('post', `/api/channels/${CHANNEL_ID}/tv/shows`).send(draft);
      expect([res.status, res.body]).toEqual([200, SHOWS]);
      expect(titleShowService.createShow).toHaveBeenCalledWith(channel, draft);
    });

    test('passes a save that moves files through with its change', async () => {
      const change = { kind: 'titleShows', channelId: CHANNEL_ID, shows: [{ name: 'x' }], overrides: [] };
      titleShowService.createShow.mockRejectedValue(refusal(
        'Downloaded videos of this channel move with this change. Review the move first.', 409,
        { code: 'REORGANIZE_REQUIRED', change },
      ));
      const res = await api('post', `/api/channels/${CHANNEL_ID}/tv/shows`).send({ name: 'x' });
      expect([res.status, res.body]).toEqual([409, {
        error: 'Downloaded videos of this channel move with this change. Review the move first.',
        code: 'REORGANIZE_REQUIRED',
        change,
      }]);
    });

    test('adds the suggestion of a folder refusal to the body', async () => {
      titleShowService.createShow.mockRejectedValue(refusal('taken', 409, { details: { suggestion: 'Beyblade (BEYBLADE Official)', retiredShowId: 5 } }));
      const res = await api('post', `/api/channels/${CHANNEL_ID}/tv/shows`).send({ name: 'x' });
      expect([res.status, res.body]).toEqual([409, { error: 'taken', suggestion: 'Beyblade (BEYBLADE Official)', retiredShowId: 5 }]);
    });

    test('a refusal\'s details add only a text suggestion and a numeric removed show id', async () => {
      titleShowService.createShow.mockRejectedValue(refusal('Review the move first.', 409, {
        code: 'REORGANIZE_REQUIRED',
        change: { kind: 'titleShows' },
        details: { error: 'other', code: 'OTHER', change: { kind: 'channel' }, extra: '/app/x', suggestion: 'Beyblade (B)', retiredShowId: 5 },
      }));
      const res = await api('post', `/api/channels/${CHANNEL_ID}/tv/shows`).send({ name: 'x' });
      expect([res.status, res.body]).toEqual([409, {
        error: 'Review the move first.', code: 'REORGANIZE_REQUIRED', change: { kind: 'titleShows' }, suggestion: 'Beyblade (B)', retiredShowId: 5,
      }]);
    });

    test.each([
      [['a', 'b']],
      [{ suggestion: ['Beyblade'], retiredShowId: '5' }],
      [{ code: 'OTHER', change: { kind: 'channel' }, error: 'other' }],
    ])('details %j add nothing to the body', async (details) => {
      titleShowService.createShow.mockRejectedValue(refusal('taken', 409, { details }));
      const res = await api('post', `/api/channels/${CHANNEL_ID}/tv/shows`).send({ name: 'x' });
      expect([res.status, res.body]).toEqual([409, { error: 'taken' }]);
    });

    test('answers a pattern refusal with its sentence', async () => {
      const { PatternError } = require('../../modules/tvShows/patternCompiler');
      titleShowService.createShow.mockRejectedValue(new PatternError('Beyblade, pattern 1: The pattern is empty.'));
      const res = await api('post', `/api/channels/${CHANNEL_ID}/tv/shows`).send({ name: 'x' });
      expect([res.status, res.body]).toEqual([400, { error: 'Beyblade, pattern 1: The pattern is empty.' }]);
    });

    test('passes a valid poster choice on', async () => {
      const draft = { name: 'Beyblade', poster: { source: 'episode', youtubeId: VIDEO_ID } };
      const res = await api('post', `/api/channels/${CHANNEL_ID}/tv/shows`).send(draft);
      expect(res.status).toBe(200);
      expect(titleShowService.createShow).toHaveBeenCalledWith(channel, draft);
    });

    test.each([
      [{ source: 'upload' }, POSTER_MESSAGES.source],
      ['first', POSTER_MESSAGES.source],
      [{ source: 'episode' }, POSTER_MESSAGES.youtubeId],
      [{ source: 'episode', youtubeId: '../../etc/x' }, POSTER_MESSAGES.youtubeId],
    ])('refuses the poster %j before the service', async (poster, message) => {
      const res = await api('post', `/api/channels/${CHANNEL_ID}/tv/shows`).send({ name: 'x', poster });
      expect([res.status, res.body]).toEqual([400, { error: message }]);
      expect(titleShowService.createShow).not.toHaveBeenCalled();
    });

    test('refuses a body that is not a show', async () => {
      const res = await api('post', `/api/channels/${CHANNEL_ID}/tv/shows`).send([1, 2]);
      expect([res.status, res.body]).toEqual([400, { error: 'The body must be a show' }]);
      expect(titleShowService.createShow).not.toHaveBeenCalled();
    });

    test('answers its own sentence for an unexpected failure, logs it, and keeps the error text out', async () => {
      const error = new Error('Title filter regex check exited with code 1: /app/server/utils/title-filter-regex.py');
      titleShowService.createShow.mockRejectedValue(error);
      const res = await api('post', `/api/channels/${CHANNEL_ID}/tv/shows`).send({ name: 'x' });
      expect([res.status, res.body]).toEqual([500, { error: 'Failed to add the show' }]);
      expect(JSON.stringify(res.body)).not.toContain('title-filter-regex');
      expect(logger.error).toHaveBeenCalledWith({ err: error, channelId: CHANNEL_ID }, 'Failed to add the show');
    });

    test('answers its own sentence for an error with a status of 500 or more', async () => {
      titleShowService.createShow.mockRejectedValue(refusal('internal detail', 503));
      const res = await api('post', `/api/channels/${CHANNEL_ID}/tv/shows`).send({ name: 'x' });
      expect([res.status, res.body]).toEqual([500, { error: 'Failed to add the show' }]);
    });
  });

  describe('PUT /api/channels/:channelId/tv/shows/order', () => {
    test('reorders the shows', async () => {
      await api('put', `/api/channels/${CHANNEL_ID}/tv/shows/order`).send({ showIds: [4, 3] });
      expect(titleShowService.reorderShows).toHaveBeenCalledWith(channel, [4, 3]);
    });

    test('refuses showIds that are not a list', async () => {
      const res = await api('put', `/api/channels/${CHANNEL_ID}/tv/shows/order`).send({ showIds: '4,3' });
      expect([res.status, res.body]).toEqual([400, { error: 'showIds must be a list' }]);
      expect(titleShowService.reorderShows).not.toHaveBeenCalled();
    });
  });

  describe('PUT /api/channels/:channelId/tv/shows/:showId', () => {
    test('edits a show', async () => {
      await api('put', `/api/channels/${CHANNEL_ID}/tv/shows/4`).send({ name: 'Renamed' });
      expect(titleShowService.updateShow).toHaveBeenCalledWith(channel, 4, { name: 'Renamed' });
    });

    test('refuses a bad poster choice before the service', async () => {
      const res = await api('put', `/api/channels/${CHANNEL_ID}/tv/shows/4`).send({ name: 'x', poster: { source: 'episode', youtubeId: 'nope' } });
      expect([res.status, res.body]).toEqual([400, { error: POSTER_MESSAGES.youtubeId }]);
      expect(titleShowService.updateShow).not.toHaveBeenCalled();
    });

    test('passes a show without a poster on unchanged, so the stored choice stays', async () => {
      await api('put', `/api/channels/${CHANNEL_ID}/tv/shows/4`).send({ name: 'Renamed' });
      expect(titleShowService.updateShow.mock.calls[0][2]).not.toHaveProperty('poster');
    });

    test.each(['abc', '0', '-3', '1.5'])('refuses the show id %s', async (showId) => {
      const res = await api('put', `/api/channels/${CHANNEL_ID}/tv/shows/${showId}`).send({ name: 'x' });
      expect([res.status, res.body]).toEqual([400, { error: 'showId must be a positive whole number' }]);
      expect(titleShowService.updateShow).not.toHaveBeenCalled();
    });

    test('refuses a body that is not a show', async () => {
      const res = await api('put', `/api/channels/${CHANNEL_ID}/tv/shows/4`).send([1]);
      expect([res.status, res.body]).toEqual([400, { error: 'The body must be a show' }]);
    });

    test('answers 404 for a show the channel doesn\'t have', async () => {
      titleShowService.updateShow.mockRejectedValue(refusal('Show not found', 404));
      const res = await api('put', `/api/channels/${CHANNEL_ID}/tv/shows/9`).send({ name: 'x' });
      expect([res.status, res.body]).toEqual([404, { error: 'Show not found' }]);
    });
  });

  describe('DELETE /api/channels/:channelId/tv/shows/:showId', () => {
    test('retires a show', async () => {
      await api('delete', `/api/channels/${CHANNEL_ID}/tv/shows/4`);
      expect(titleShowService.retireShow).toHaveBeenCalledWith(channel, 4);
    });

    test('refuses a show id that is not a number', async () => {
      const res = await api('delete', `/api/channels/${CHANNEL_ID}/tv/shows/abc`);
      expect(res.status).toBe(400);
      expect(titleShowService.retireShow).not.toHaveBeenCalled();
    });
  });

  describe('POST /api/channels/:channelId/tv/shows/:showId/restore', () => {
    test('restores a show', async () => {
      await api('post', `/api/channels/${CHANNEL_ID}/tv/shows/5/restore`);
      expect(titleShowService.restoreShow).toHaveBeenCalledWith(channel, 5);
    });
  });

  describe('GET /api/channels/:channelId/tv/shows/:showId/missing', () => {
    test('returns a show\'s missing episodes', async () => {
      const res = await api('get', `/api/channels/${CHANNEL_ID}/tv/shows/3/missing`);
      expect([res.status, titleShowService.missingEpisodes.mock.calls[0]]).toEqual([200, [channel, 3]]);
    });
  });

  describe('POST /api/channels/:channelId/tv/preview', () => {
    test('previews draft shows', async () => {
      const shows = [{ name: 'Beyblade' }];
      await api('post', `/api/channels/${CHANNEL_ID}/tv/preview`).send({ shows });
      expect(titleShowService.preview).toHaveBeenCalledWith(channel, { shows, overrides: [] });
    });

    test('passes the ask for the suggestion titles on', async () => {
      await api('post', `/api/channels/${CHANNEL_ID}/tv/preview`).send({ shows: [], suggestionTitles: true });
      expect(titleShowService.preview).toHaveBeenCalledWith(channel, { shows: [], overrides: [], suggestionTitles: true });
    });

    test('passes nothing for the suggestion titles when not asked', async () => {
      await api('post', `/api/channels/${CHANNEL_ID}/tv/preview`).send({ shows: [], suggestionTitles: false });
      expect(titleShowService.preview.mock.calls[0][1]).toStrictEqual({ shows: [], overrides: [] });
    });

    test.each(['yes', 1, null])('refuses suggestionTitles %j', async (suggestionTitles) => {
      const res = await api('post', `/api/channels/${CHANNEL_ID}/tv/preview`).send({ shows: [], suggestionTitles });
      expect([res.status, res.body]).toEqual([400, { error: 'suggestionTitles must be true or false' }]);
      expect(titleShowService.preview).not.toHaveBeenCalled();
    });

    test.each([[{ shows: 'x' }], [{ shows: [], overrides: {} }], [{}]])('refuses %j', async (body) => {
      const res = await api('post', `/api/channels/${CHANNEL_ID}/tv/preview`).send(body);
      expect([res.status, res.body]).toEqual([400, { error: 'shows and overrides must be lists' }]);
      expect(titleShowService.preview).not.toHaveBeenCalled();
    });

    test('answers a timed-out pattern check with its sentence', async () => {
      const sentence = 'A title pattern took too long to check (over 15 seconds). Simplify the pattern.';
      titleShowService.preview.mockRejectedValue(refusal(sentence, 400));
      const res = await api('post', `/api/channels/${CHANNEL_ID}/tv/preview`).send({ shows: [] });
      expect([res.status, res.body]).toEqual([400, { error: sentence }]);
    });

    test(`is limited to ${RATE_LIMIT} requests a minute`, async () => {
      for (let i = 0; i < RATE_LIMIT; i += 1) {
        await api('post', `/api/channels/${CHANNEL_ID}/tv/preview`).send({ shows: [] });
      }
      const res = await api('post', `/api/channels/${CHANNEL_ID}/tv/preview`).send({ shows: [] });
      expect(res.status).toBe(429);
      expect(res.body).toEqual({ error: RATE_LIMITED });
      expect(titleShowService.preview).toHaveBeenCalledTimes(RATE_LIMIT);
    });
  });

  describe('PUT /api/channels/:channelId/tv/show-only', () => {
    test('sets the switch', async () => {
      const res = await api('put', `/api/channels/${CHANNEL_ID}/tv/show-only`).send({ enabled: true });
      expect([res.status, res.body, titleShowService.setShowOnly.mock.calls[0]]).toEqual([200, { showOnlyDownloads: true }, [channel, true]]);
    });

    test('refuses a value that is not a boolean', async () => {
      const res = await api('put', `/api/channels/${CHANNEL_ID}/tv/show-only`).send({ enabled: 'yes' });
      expect([res.status, res.body]).toEqual([400, { error: 'enabled must be true or false' }]);
    });
  });

  describe('POST /api/channels/:channelId/tv/conflicts/:youtubeId/use-copy', () => {
    test('swaps a duplicate in', async () => {
      await api('post', `/api/channels/${CHANNEL_ID}/tv/conflicts/${VIDEO_ID}/use-copy`);
      expect(titleShowService.useDuplicateCopy).toHaveBeenCalledWith(channel, VIDEO_ID);
    });

    test('refuses an invalid video id', async () => {
      const res = await api('post', `/api/channels/${CHANNEL_ID}/tv/conflicts/bad/use-copy`);
      expect([res.status, res.body]).toEqual([400, { error: 'Invalid video id' }]);
    });
  });

  describe('POST /api/channels/:channelId/tv/recheck', () => {
    test('classifies the channel\'s titles again', async () => {
      await api('post', `/api/channels/${CHANNEL_ID}/tv/recheck`);
      expect(titleShowService.recheck).toHaveBeenCalledWith(channel);
    });
  });

  describe('GET /api/videos/:youtubeId/episode', () => {
    test('returns the video\'s episode', async () => {
      const res = await api('get', `/api/videos/${VIDEO_ID}/episode`);
      expect([res.status, res.body]).toEqual([200, { channelId: CHANNEL_ID }]);
    });

    test('refuses an invalid video id', async () => {
      const res = await api('get', '/api/videos/x/episode');
      expect([res.status, res.body]).toEqual([400, { error: 'Invalid video id' }]);
    });

    test('answers its own sentence for an unexpected failure', async () => {
      titleShowService.getVideoEpisode.mockRejectedValue(new Error('SequelizeConnectionError'));
      const res = await api('get', `/api/videos/${VIDEO_ID}/episode`);
      expect([res.status, res.body]).toEqual([500, { error: 'Failed to load the episode' }]);
      expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ youtubeId: VIDEO_ID }), 'Failed to load the episode');
    });

    test(`is limited to ${RATE_LIMIT} requests a minute`, async () => {
      for (let i = 0; i < RATE_LIMIT; i += 1) await api('get', `/api/videos/${VIDEO_ID}/episode`);
      const res = await api('get', `/api/videos/${VIDEO_ID}/episode`);
      expect(res.status).toBe(429);
      expect(res.body).toEqual({ error: RATE_LIMITED });
      expect(titleShowService.getVideoEpisode).toHaveBeenCalledTimes(RATE_LIMIT);
    });
  });

  describe('PUT /api/videos/:youtubeId/episode', () => {
    test('assigns an episode', async () => {
      await api('put', `/api/videos/${VIDEO_ID}/episode`).send({ showId: 3, season: 1, episode: 20 });
      expect(titleShowService.assignEpisode).toHaveBeenCalledWith(VIDEO_ID, { showId: 3, season: 1, episode: 20 });
    });

    test('refuses an invalid video id', async () => {
      const res = await api('put', '/api/videos/x/episode').send({ notAnEpisode: true });
      expect(res.status).toBe(400);
      expect(titleShowService.assignEpisode).not.toHaveBeenCalled();
    });

    test('refuses a body that is not an assignment', async () => {
      const res = await api('put', `/api/videos/${VIDEO_ID}/episode`).send([1]);
      expect([res.status, res.body]).toEqual([400, { error: 'The body must be an assignment' }]);
    });

    test('passes a move request through with its change', async () => {
      const change = { kind: 'titleShows', channelId: CHANNEL_ID, shows: [], overrides: [{ youtubeId: VIDEO_ID, automatic: true }] };
      titleShowService.assignEpisode.mockRejectedValue(refusal('Review the move first.', 409, { code: 'REORGANIZE_REQUIRED', change }));
      const res = await api('put', `/api/videos/${VIDEO_ID}/episode`).send({ automatic: true });
      expect([res.status, res.body.code, res.body.change]).toEqual([409, 'REORGANIZE_REQUIRED', change]);
    });

    test(`is limited to ${RATE_LIMIT} requests a minute`, async () => {
      for (let i = 0; i < RATE_LIMIT; i += 1) await api('put', `/api/videos/${VIDEO_ID}/episode`).send({ automatic: true });
      const res = await api('put', `/api/videos/${VIDEO_ID}/episode`).send({ automatic: true });
      expect(res.status).toBe(429);
      expect(res.body).toEqual({ error: RATE_LIMITED });
      expect(titleShowService.assignEpisode).toHaveBeenCalledTimes(RATE_LIMIT);
    });
  });

  // The route checks list shapes only; the drafts and overrides checks refuse
  // sizes, before any Python run or query past the channel lookup.
  describe('list sizes, through the real service and saver', () => {
    const SHOW = {
      name: 'Beyblade',
      patterns: [{ text: 'BEYBLADE EN Episode {episode}', kind: 'simple', seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title' }],
    };
    let titleFilterRegex;
    let titlePlanner;
    let titleShowStore;
    let realApp;

    beforeEach(() => {
      titleFilterRegex = require('../../modules/titleFilterRegex');
      titlePlanner = require('../../modules/tvShows/titlePlanner');
      titleShowStore = require('../../modules/tvShows/titleShowStore');
      const createRoutes = require('../tvTitleShows');
      realApp = express();
      realApp.use(express.json());
      realApp.use(createRoutes({
        verifyToken: (req, res, next) => next(),
        titleShowService: require('../../modules/tvShows/titleShowService'),
        models,
      }));
    });

    const expectNothingRan = () => {
      expect(titleFilterRegex.checkPatterns).not.toHaveBeenCalled();
      expect(titleFilterRegex.classifyTitles).not.toHaveBeenCalled();
      expect(titlePlanner.planChannel).not.toHaveBeenCalled();
      expect(titleShowStore.assertOwnShows).not.toHaveBeenCalled();
    };

    test('a preview of 51 shows answers 400 with the drafts\' sentence', async () => {
      const res = await request(realApp).post(`/api/channels/${CHANNEL_ID}/tv/preview`).send({ shows: Array.from({ length: 51 }, () => SHOW) });
      expect([res.status, res.body]).toEqual([400, { error: 'A channel can have at most 50 shows.' }]);
      expectNothingRan();
    });

    test('a preview accepts a draft carrying a poster choice and plans it', async () => {
      titleFilterRegex.checkPatterns.mockResolvedValue([null, null]);
      titlePlanner.planChannel.mockRejectedValue(refusal('planned', 409));
      const poster = { source: 'episode', youtubeId: VIDEO_ID };
      const res = await request(realApp).post(`/api/channels/${CHANNEL_ID}/tv/preview`).send({ shows: [{ ...SHOW, poster }] });
      expect([res.status, res.body]).toEqual([409, { error: 'planned' }]);
      expect(titlePlanner.planChannel).toHaveBeenCalledTimes(1);
    });

    test('a preview with 101 overrides answers 400 with the assignments\' sentence', async () => {
      const overrides = Array.from({ length: 101 }, () => ({ youtubeId: VIDEO_ID, automatic: true }));
      const res = await request(realApp).post(`/api/channels/${CHANNEL_ID}/tv/preview`).send({ shows: [SHOW], overrides });
      expect([res.status, res.body]).toEqual([400, { error: 'At most 100 episode assignments at a time.' }]);
      expectNothingRan();
    });
  });
});
