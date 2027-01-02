/* eslint-env jest */
const express = require('express');
const request = require('supertest');

jest.mock('../../logger', () => ({ error: jest.fn(), info: jest.fn(), warn: jest.fn(), debug: jest.fn() }));

function refusal(message, status, code) {
  return Object.assign(new Error(message), { status, ...(code ? { code } : {}) });
}

describe('TV reorganize routes', () => {
  let app;
  let logger;
  let reorganizeRunner;
  let watchStatusHolds;
  let verifyToken;
  const channelChange = { kind: 'channel', channelId: 'UC1', layout: 'tv', folder: 'TV Shows' };

  beforeEach(() => {
    jest.resetModules();
    logger = require('../../logger');
    logger.error.mockClear();
    reorganizeRunner = {
      preview: jest.fn().mockResolvedValue({ items: [], blocked: null }),
      start: jest.fn().mockResolvedValue({ runId: 7 }),
      retry: jest.fn().mockResolvedValue({ runId: 8 }),
      getRun: jest.fn().mockResolvedValue({ id: 7, kind: 'channel', scope: 'UC1', status: 'running' }),
      libraryEdits: jest.fn().mockResolvedValue([{ folder: 'Videos' }]),
      summary: jest.fn().mockResolvedValue({ activeRun: null, lastMainFolderRun: null, watchState: [] }),
    };
    watchStatusHolds = { restoreProgress: jest.fn().mockResolvedValue([{ serverType: 'plex', held: 2 }]) };
    verifyToken = jest.fn((req, res, next) => next());
    const createTvReorganizeRoutes = require('../tvReorganize');
    app = express();
    app.use(express.json());
    app.use(createTvReorganizeRoutes({ verifyToken, reorganizeRunner, watchStatusHolds }));
  });

  describe('POST /api/tv/reorganize/preview', () => {
    test('returns the preview of a channel change', async () => {
      const res = await request(app).post('/api/tv/reorganize/preview').send({ change: channelChange });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ items: [], blocked: null });
      expect(reorganizeRunner.preview).toHaveBeenCalledWith(channelChange);
      expect(verifyToken).toHaveBeenCalled();
    });

    test('accepts the resolved channel and main folder shapes', async () => {
      await request(app).post('/api/tv/reorganize/preview')
        .send({ change: { kind: 'channel', channelId: 'UC1', subFolder: null } });
      await request(app).post('/api/tv/reorganize/preview')
        .send({ change: { kind: 'mainFolder', tvFolder: 'TV Shows' } });
      expect(reorganizeRunner.preview).toHaveBeenNthCalledWith(1, { kind: 'channel', channelId: 'UC1', subFolder: null });
      expect(reorganizeRunner.preview).toHaveBeenNthCalledWith(2, { kind: 'mainFolder', tvFolder: 'TV Shows' });
    });

    test.each([
      ['an array', [channelChange]],
      ['a string', 'channel'],
      ['an unknown kind', { kind: 'folderLayout', channelId: 'UC1' }],
      ['a title shows change with 51 shows', { kind: 'titleShows', channelId: 'UC1', shows: Array.from({ length: 51 }, () => ({})) }],
      ['a title shows change with 101 overrides', {
        kind: 'titleShows', channelId: 'UC1', shows: [], overrides: Array.from({ length: 101 }, () => ({})),
      }],
      ['shows that are not a list', { kind: 'titleShows', channelId: 'UC1', shows: { name: 'x' } }],
      ['overrides that are not a list', { kind: 'titleShows', channelId: 'UC1', shows: [], overrides: 'x' }],
      ['a 101 character tvFolder', { kind: 'mainFolder', tvFolder: 'x'.repeat(101) }],
      ['a numeric channelId', { kind: 'channel', channelId: 5, layout: 'tv' }],
      ['a channelId over 64 characters', { kind: 'channel', channelId: 'x'.repeat(65), layout: 'tv' }],
      ['an unknown layout', { kind: 'channel', channelId: 'UC1', layout: 'both' }],
      ['a numeric folder', { kind: 'channel', channelId: 'UC1', layout: 'tv', folder: 3 }],
      ['a numeric subFolder', { kind: 'channel', channelId: 'UC1', subFolder: 3 }],
    ])('returns 400 for %s without reaching the runner', async (name, change) => {
      const res = await request(app).post('/api/tv/reorganize/preview').send({ change });
      expect(res.status).toBe(400);
      expect(res.body.error).toEqual(expect.any(String));
      expect(reorganizeRunner.preview).not.toHaveBeenCalled();
    });

    test('passes a main folder change\'s Videos folder name on', async () => {
      const change = { kind: 'mainFolder', tvFolder: 'TV Shows', target: 'Media' };
      const res = await request(app).post('/api/tv/reorganize/preview').send({ change });
      expect(res.status).toBe(200);
      expect(reorganizeRunner.preview).toHaveBeenCalledWith(change);
    });

    test.each([
      ['absent', { kind: 'mainFolder' }],
      ['null', { kind: 'mainFolder', tvFolder: null }],
      ['empty', { kind: 'mainFolder', tvFolder: '' }],
    ])('passes a main folder change without a TV shows folder (%s) on', async (label, change) => {
      const res = await request(app).post('/api/tv/reorganize/preview').send({ change });
      expect(res.status).toBe(200);
      expect(reorganizeRunner.preview).toHaveBeenCalledWith(change);
    });

    test.each([
      ['a numeric target', { kind: 'mainFolder', tvFolder: 'TV Shows', target: 5 }],
      ['a 101 character target', { kind: 'mainFolder', target: 'x'.repeat(101) }],
      ['a null target', { kind: 'mainFolder', target: null }],
      ['a numeric tvFolder', { kind: 'mainFolder', tvFolder: 5 }],
    ])('returns 400 for %s', async (name, change) => {
      const res = await request(app).post('/api/tv/reorganize/preview').send({ change });
      expect(res.status).toBe(400);
      expect(res.body.error).toEqual(expect.any(String));
      expect(reorganizeRunner.preview).not.toHaveBeenCalled();
    });

    test('names the three kinds when the kind is unknown', async () => {
      const res = await request(app).post('/api/tv/reorganize/preview').send({ change: { kind: 'folderLayout', channelId: 'UC1' } });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'change.kind must be "channel", "mainFolder" or "titleShows"' });
    });

    test('returns 400 when change is missing', async () => {
      const res = await request(app).post('/api/tv/reorganize/preview').send({});
      expect(res.status).toBe(400);
      expect(reorganizeRunner.preview).not.toHaveBeenCalled();
    });

    test('accepts a title shows change with its shows and overrides', async () => {
      const change = {
        kind: 'titleShows', channelId: 'UC1', shows: [{ id: 9, name: 'Series' }], overrides: [{ youtubeId: 'abcdefghijk', notAnEpisode: true }],
      };
      const res = await request(app).post('/api/tv/reorganize/preview').send({ change: { ...change, extra: 'x' } });
      expect(res.status).toBe(200);
      expect(reorganizeRunner.preview).toHaveBeenCalledWith(change);
    });

    test('does not forward unknown keys', async () => {
      await request(app).post('/api/tv/reorganize/preview')
        .send({ change: { ...channelChange, titleTargets: [1], extra: 'x' } });
      expect(reorganizeRunner.preview).toHaveBeenCalledWith(channelChange);
    });

    test('passes a runner refusal through', async () => {
      reorganizeRunner.preview.mockRejectedValueOnce(refusal('Channel not found', 404));
      const res = await request(app).post('/api/tv/reorganize/preview').send({ change: channelChange });
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'Channel not found' });
    });

    test('returns 500 and logs a plain error', async () => {
      reorganizeRunner.preview.mockRejectedValueOnce(new Error('boom /data/x'));
      const res = await request(app).post('/api/tv/reorganize/preview').send({ change: channelChange });
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'Failed to preview the move' });
      expect(logger.error).toHaveBeenCalled();
    });
  });

  describe('POST /api/tv/reorganize', () => {
    test('starts a move and answers 202 with the run id', async () => {
      const res = await request(app).post('/api/tv/reorganize').send({ change: channelChange });
      expect(res.status).toBe(202);
      expect(res.body).toEqual({ runId: 7 });
      expect(reorganizeRunner.start).toHaveBeenCalledWith(channelChange);
    });

    test('returns 400 for an invalid change without reaching the runner', async () => {
      const res = await request(app).post('/api/tv/reorganize').send({ change: [] });
      expect(res.status).toBe(400);
      expect(reorganizeRunner.start).not.toHaveBeenCalled();
    });

    test('starts a main folder move with a named Videos folder and no TV shows folder', async () => {
      const change = { kind: 'mainFolder', tvFolder: null, target: 'Media' };
      const res = await request(app).post('/api/tv/reorganize').send({ change });
      expect(res.status).toBe(202);
      expect(reorganizeRunner.start).toHaveBeenCalledWith(change);
    });

    test('returns 400 for an over-long target without reaching the runner', async () => {
      const res = await request(app).post('/api/tv/reorganize').send({ change: { kind: 'mainFolder', target: 'x'.repeat(101) } });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'change.target is not valid' });
      expect(reorganizeRunner.start).not.toHaveBeenCalled();
    });

    test('starts a title shows move', async () => {
      const change = { kind: 'titleShows', channelId: 'UC1', shows: [] };
      const res = await request(app).post('/api/tv/reorganize').send({ change });
      expect(res.status).toBe(202);
      expect(reorganizeRunner.start).toHaveBeenCalledWith(change);
    });

    test('returns 400 for a title shows change with 51 shows without reaching the runner', async () => {
      const res = await request(app).post('/api/tv/reorganize')
        .send({ change: { kind: 'titleShows', channelId: 'UC1', shows: Array.from({ length: 51 }, () => ({})) } });
      expect(res.status).toBe(400);
      expect(reorganizeRunner.start).not.toHaveBeenCalled();
    });

    test('passes a 409 refusal through with its code', async () => {
      reorganizeRunner.start.mockRejectedValueOnce(
        refusal('Wait for running and queued downloads to finish, then try again.', 409, 'download-running')
      );
      const res = await request(app).post('/api/tv/reorganize').send({ change: channelChange });
      expect(res.status).toBe(409);
      expect(res.body).toEqual({
        error: 'Wait for running and queued downloads to finish, then try again.',
        code: 'download-running',
      });
    });

    test('passes a 404 through', async () => {
      reorganizeRunner.start.mockRejectedValueOnce(refusal('Channel not found', 404));
      const res = await request(app).post('/api/tv/reorganize').send({ change: channelChange });
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'Channel not found' });
    });

    test('answers a refusal with a 500 status with the plain message, and logs it', async () => {
      reorganizeRunner.start.mockRejectedValueOnce(refusal('Youtarr could not save /data/x', 500));
      const res = await request(app).post('/api/tv/reorganize').send({ change: channelChange });
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'Failed to start the move' });
      expect(logger.error).toHaveBeenCalled();
    });

    test('returns 500 and logs a plain error', async () => {
      reorganizeRunner.start.mockRejectedValueOnce(new Error('boom'));
      const res = await request(app).post('/api/tv/reorganize').send({ change: channelChange });
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'Failed to start the move' });
      expect(logger.error).toHaveBeenCalled();
    });
  });

  describe('GET /api/tv/reorganize/runs/:runId', () => {
    test('returns the run with its watch state', async () => {
      const res = await request(app).get('/api/tv/reorganize/runs/7');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        id: 7, kind: 'channel', scope: 'UC1', status: 'running', watchState: [{ serverType: 'plex', held: 2 }],
      });
      expect(reorganizeRunner.getRun).toHaveBeenCalledWith(7);
      expect(watchStatusHolds.restoreProgress).toHaveBeenCalledWith({ runId: 7 });
      expect(reorganizeRunner.libraryEdits).not.toHaveBeenCalled();
    });

    test('adds libraryEdits for a main folder run', async () => {
      const run = { id: 9, kind: 'mainFolder', scope: '', status: 'completed' };
      reorganizeRunner.getRun.mockResolvedValueOnce(run);
      const res = await request(app).get('/api/tv/reorganize/runs/9');
      expect(res.status).toBe(200);
      expect(res.body.libraryEdits).toEqual([{ folder: 'Videos' }]);
      expect(reorganizeRunner.libraryEdits).toHaveBeenCalledWith(run);
    });

    test('answers an empty libraryEdits for a main folder run without a TV shows folder', async () => {
      const run = { id: 9, kind: 'mainFolder', scope: '', status: 'completed', detail: { target: 'Videos', tvFolder: null } };
      reorganizeRunner.getRun.mockResolvedValueOnce(run);
      reorganizeRunner.libraryEdits.mockResolvedValueOnce([]);
      const res = await request(app).get('/api/tv/reorganize/runs/9');
      expect(res.status).toBe(200);
      expect(res.body.libraryEdits).toEqual([]);
      expect(res.body.detail.tvFolder).toBeNull();
    });

    test('leaves libraryEdits out while a main folder run is running', async () => {
      reorganizeRunner.getRun.mockResolvedValueOnce({ id: 9, kind: 'mainFolder', scope: '', status: 'running' });
      const res = await request(app).get('/api/tv/reorganize/runs/9');
      expect(res.status).toBe(200);
      expect(res.body).not.toHaveProperty('libraryEdits');
      expect(reorganizeRunner.libraryEdits).not.toHaveBeenCalled();
    });

    test('returns 400 for a non-numeric id', async () => {
      const res = await request(app).get('/api/tv/reorganize/runs/abc');
      expect(res.status).toBe(400);
      expect(reorganizeRunner.getRun).not.toHaveBeenCalled();
    });

    test('returns 404 for an unknown run', async () => {
      reorganizeRunner.getRun.mockResolvedValueOnce(null);
      const res = await request(app).get('/api/tv/reorganize/runs/99');
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'Move not found' });
    });

    test('returns 500 and logs a failure', async () => {
      reorganizeRunner.getRun.mockRejectedValueOnce(new Error('db'));
      const res = await request(app).get('/api/tv/reorganize/runs/7');
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'Failed to load the move' });
      expect(logger.error).toHaveBeenCalled();
    });
  });

  describe('POST /api/tv/reorganize/runs/:runId/retry', () => {
    test('retries and answers 202', async () => {
      const res = await request(app).post('/api/tv/reorganize/runs/7/retry');
      expect(res.status).toBe(202);
      expect(res.body).toEqual({ runId: 8 });
      expect(reorganizeRunner.retry).toHaveBeenCalledWith(7);
    });

    test('returns 400 for a non-numeric id', async () => {
      const res = await request(app).post('/api/tv/reorganize/runs/abc/retry');
      expect(res.status).toBe(400);
      expect(reorganizeRunner.retry).not.toHaveBeenCalled();
    });

    test('passes 404, 400 and 409 refusals through', async () => {
      reorganizeRunner.retry.mockRejectedValueOnce(refusal('Move not found', 404));
      reorganizeRunner.retry.mockRejectedValueOnce(refusal('This move is already complete.', 400));
      reorganizeRunner.retry.mockRejectedValueOnce(refusal('Downloads are being moved. Try again when that finishes.', 409, 'moving-downloads'));
      const notFound = await request(app).post('/api/tv/reorganize/runs/7/retry');
      const complete = await request(app).post('/api/tv/reorganize/runs/7/retry');
      const running = await request(app).post('/api/tv/reorganize/runs/7/retry');
      expect(notFound.status).toBe(404);
      expect(complete.status).toBe(400);
      expect(complete.body).toEqual({ error: 'This move is already complete.' });
      expect(running.status).toBe(409);
      expect(running.body.code).toBe('moving-downloads');
    });

    test('returns 500 and logs a plain error', async () => {
      reorganizeRunner.retry.mockRejectedValueOnce(new Error('boom'));
      const res = await request(app).post('/api/tv/reorganize/runs/7/retry');
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'Failed to retry the move' });
      expect(logger.error).toHaveBeenCalled();
    });
  });

  describe('GET /api/tv/reorganize/summary', () => {
    test('returns the runner summary', async () => {
      const res = await request(app).get('/api/tv/reorganize/summary');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ activeRun: null, lastMainFolderRun: null, watchState: [] });
    });

    test('returns 500 and logs a failure', async () => {
      reorganizeRunner.summary.mockRejectedValueOnce(new Error('db'));
      const res = await request(app).get('/api/tv/reorganize/summary');
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'Failed to load the move summary' });
    });
  });

  test('every route requires a token', async () => {
    verifyToken.mockImplementation((req, res) => res.status(401).json({ error: 'Unauthorized' }));
    const responses = await Promise.all([
      request(app).post('/api/tv/reorganize/preview').send({ change: channelChange }),
      request(app).post('/api/tv/reorganize').send({ change: channelChange }),
      request(app).get('/api/tv/reorganize/runs/7'),
      request(app).post('/api/tv/reorganize/runs/7/retry'),
      request(app).get('/api/tv/reorganize/summary'),
    ]);
    expect(responses.map((res) => res.status)).toEqual([401, 401, 401, 401, 401]);
    expect(reorganizeRunner.preview).not.toHaveBeenCalled();
    expect(reorganizeRunner.start).not.toHaveBeenCalled();
  });

  // A preview can start a Python classification, like the show preview.
  describe('rate limit', () => {
    const LIMIT = 60;

    test('the 61st preview in a minute answers 429 with the sentence', async () => {
      const statuses = [];
      for (let i = 0; i < LIMIT; i += 1) {
        statuses.push((await request(app).post('/api/tv/reorganize/preview').send({ change: channelChange })).status);
      }
      const res = await request(app).post('/api/tv/reorganize/preview').send({ change: channelChange });

      expect(statuses.every((status) => status === 200)).toBe(true);
      expect([res.status, res.body]).toEqual([429, { error: 'Too many requests, please try again shortly' }]);
      expect(reorganizeRunner.preview).toHaveBeenCalledTimes(LIMIT);
    });

    test('the other routes of the file are not limited', async () => {
      const statuses = new Set();
      for (let i = 0; i <= LIMIT; i += 1) {
        const responses = [
          await request(app).post('/api/tv/reorganize').send({ change: channelChange }),
          await request(app).get('/api/tv/reorganize/runs/7'),
          await request(app).post('/api/tv/reorganize/runs/7/retry'),
          await request(app).get('/api/tv/reorganize/summary'),
        ];
        for (const response of responses) statuses.add(response.status);
      }

      // Start and retry answer 202, the reads 200; none is ever 429.
      expect([...statuses].sort()).toEqual([200, 202]);
      expect(reorganizeRunner.start).toHaveBeenCalledTimes(LIMIT + 1);
    });
  });
});
