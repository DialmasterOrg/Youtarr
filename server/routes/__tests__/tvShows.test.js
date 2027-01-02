/* eslint-env jest */
const express = require('express');
const request = require('supertest');

jest.mock('../../logger', () => ({ error: jest.fn(), info: jest.fn(), warn: jest.fn(), debug: jest.fn() }));

function refusal(message, status) {
  return Object.assign(new Error(message), { status });
}

describe('TV show routes', () => {
  let app;
  let channelLayout;
  let channelSettingsModule;
  let jobModule;
  let models;
  let verifyToken;
  let reorganizeRunner;
  const channel = { channel_id: 'UC1', sub_folder: 'Kids' };
  const updatedChannel = { channel_id: 'UC1', sub_folder: 'TV Shows' };
  const moveState = { running: false, runId: null, unmoved: null };

  beforeEach(() => {
    jest.resetModules();
    channelLayout = {
      getChannelTvState: jest.fn().mockResolvedValue({ layout: 'tv' }),
      resolveLayoutTarget: jest.fn().mockResolvedValue('TV Shows'),
    };
    channelSettingsModule = {
      updateChannelSettings: jest.fn().mockResolvedValue({ settings: { sub_folder: 'TV Shows' } }),
      getChannelSettings: jest.fn().mockResolvedValue({ sub_folder: 'Kids' }),
    };
    jobModule = {
      getInProgressJobId: jest.fn().mockReturnValue(null),
      hasPendingDownloadJobs: jest.fn().mockReturnValue(false),
    };
    models = {
      Channel: {
        findOne: jest.fn().mockResolvedValueOnce(channel).mockResolvedValueOnce(updatedChannel),
      },
    };
    verifyToken = jest.fn((req, res, next) => next());
    reorganizeRunner = { channelState: jest.fn().mockResolvedValue(moveState) };
    const createTvShowRoutes = require('../tvShows');
    app = express();
    app.use(express.json());
    app.use(createTvShowRoutes({ verifyToken, channelLayout, channelSettingsModule, jobModule, models, reorganizeRunner }));
  });

  describe('GET /api/channels/:channelId/tv', () => {
    test('returns the channel TV state with its move state', async () => {
      const res = await request(app).get('/api/channels/UC1/tv');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ layout: 'tv' });
      expect(models.Channel.findOne).toHaveBeenCalledWith({ where: { channel_id: 'UC1' } });
      expect(reorganizeRunner.channelState).toHaveBeenCalledWith('UC1');
      expect(channelLayout.getChannelTvState).toHaveBeenCalledWith(channel, { reorganize: moveState });
      expect(verifyToken).toHaveBeenCalled();
    });

    test('returns 404 for an unknown channel', async () => {
      models.Channel.findOne.mockReset().mockResolvedValue(null);
      const res = await request(app).get('/api/channels/UCX/tv');
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'Channel not found' });
    });

    test('returns 500 for an unexpected failure', async () => {
      channelLayout.getChannelTvState.mockRejectedValueOnce(new Error('db'));
      const res = await request(app).get('/api/channels/UC1/tv');
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'Failed to load the channel\'s TV state' });
    });
  });

  describe('PUT /api/channels/:channelId/tv/layout', () => {
    test('saves the resolved folder through the channel settings', async () => {
      const res = await request(app).put('/api/channels/UC1/tv/layout').send({ layout: 'tv', folder: 'TV Shows' });
      expect(res.status).toBe(200);
      expect(channelLayout.resolveLayoutTarget).toHaveBeenCalledWith({ channel, layout: 'tv', folder: 'TV Shows' });
      expect(channelSettingsModule.updateChannelSettings).toHaveBeenCalledWith(
        'UC1', { sub_folder: 'TV Shows' }, { isDownloadRunning: expect.any(Function) }
      );
      expect(reorganizeRunner.channelState).toHaveBeenCalledWith('UC1');
      expect(channelLayout.getChannelTvState).toHaveBeenCalledWith(updatedChannel, { reorganize: moveState });
      expect(res.body).toEqual({ settings: { sub_folder: 'TV Shows' }, tv: { layout: 'tv' } });
      expect(verifyToken).toHaveBeenCalled();
    });

    test('tells the settings save whether a download is running', async () => {
      await request(app).put('/api/channels/UC1/tv/layout').send({ layout: 'tv' });
      const { isDownloadRunning } = channelSettingsModule.updateChannelSettings.mock.calls[0][2];
      expect(isDownloadRunning()).toBe(false);
      jobModule.getInProgressJobId.mockReturnValue('job-1');
      expect(isDownloadRunning()).toBe(true);
    });

    test('counts a queued download job as a running download', async () => {
      await request(app).put('/api/channels/UC1/tv/layout').send({ layout: 'tv' });
      const { isDownloadRunning } = channelSettingsModule.updateChannelSettings.mock.calls[0][2];
      jobModule.hasPendingDownloadJobs.mockReturnValue(true);
      expect(isDownloadRunning()).toBe(true);
    });

    test('passes a needs-a-move refusal through with its code and change', async () => {
      const change = { kind: 'channel', channelId: 'UC1', subFolder: 'TV Shows' };
      channelSettingsModule.updateChannelSettings.mockRejectedValueOnce(Object.assign(
        refusal('This channel has downloaded videos. Review the move to switch it.', 409),
        { code: 'REORGANIZE_REQUIRED', change }
      ));
      const res = await request(app).put('/api/channels/UC1/tv/layout').send({ layout: 'tv' });
      expect(res.status).toBe(409);
      expect(res.body).toEqual({
        error: 'This channel has downloaded videos. Review the move to switch it.', code: 'REORGANIZE_REQUIRED', change,
      });
    });

    test('passes the lock\'s refusal through with its code', async () => {
      const message = 'This channel\'s downloads are being moved. Try again when that finishes.';
      channelSettingsModule.updateChannelSettings.mockRejectedValueOnce(
        Object.assign(refusal(message, 409), { code: 'REORGANIZE_RUNNING' })
      );
      const res = await request(app).put('/api/channels/UC1/tv/layout').send({ layout: 'tv' });
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: message, code: 'REORGANIZE_RUNNING' });
    });

    test.each([undefined, 1, null])('rejects layout %p with 400', async (layout) => {
      const res = await request(app).put('/api/channels/UC1/tv/layout').send({ layout });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'layout must be "videos" or "tv"' });
      expect(channelSettingsModule.updateChannelSettings).not.toHaveBeenCalled();
    });

    test.each([3, 'x'.repeat(101)])('rejects folder %p with 400', async (folder) => {
      const res = await request(app).put('/api/channels/UC1/tv/layout').send({ layout: 'tv', folder });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'folder must be a folder name ("" for the main folder)' });
      expect(channelSettingsModule.updateChannelSettings).not.toHaveBeenCalled();
    });

    test('accepts a folder of 100 characters', async () => {
      const res = await request(app).put('/api/channels/UC1/tv/layout').send({ layout: 'tv', folder: 'x'.repeat(100) });
      expect(res.status).toBe(200);
    });

    test('returns 404 for an unknown channel', async () => {
      models.Channel.findOne.mockReset().mockResolvedValue(null);
      const res = await request(app).put('/api/channels/UCX/tv/layout').send({ layout: 'tv' });
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'Channel not found' });
      expect(channelSettingsModule.updateChannelSettings).not.toHaveBeenCalled();
    });

    test('passes a choose-a-folder refusal through as 400', async () => {
      channelLayout.resolveLayoutTarget.mockRejectedValueOnce(refusal('Choose a TV shows folder.', 400));
      const res = await request(app).put('/api/channels/UC1/tv/layout').send({ layout: 'tv' });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'Choose a TV shows folder.' });
      expect(channelSettingsModule.updateChannelSettings).not.toHaveBeenCalled();
    });

    test('passes a guard refusal through with its status', async () => {
      const message = 'This channel already has downloaded videos. Moving them between Videos and TV shows is not available yet.';
      channelSettingsModule.updateChannelSettings.mockRejectedValueOnce(refusal(message, 409));
      const res = await request(app).put('/api/channels/UC1/tv/layout').send({ layout: 'tv' });
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: message });
    });

    test('answers 409 while the channel has downloads in progress', async () => {
      const message = 'Cannot change subfolder while downloads are in progress for this channel';
      channelSettingsModule.updateChannelSettings.mockRejectedValueOnce(refusal(message, 409));
      const res = await request(app).put('/api/channels/UC1/tv/layout').send({ layout: 'tv' });
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: message });
    });

    test('returns 500 for an unexpected failure', async () => {
      channelSettingsModule.updateChannelSettings.mockRejectedValueOnce(new Error('db'));
      const res = await request(app).put('/api/channels/UC1/tv/layout').send({ layout: 'tv' });
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'Failed to switch the channel\'s layout' });
    });

    test('changes nothing when the channel already has the layout', async () => {
      channelLayout.resolveLayoutTarget.mockResolvedValueOnce('Kids');
      channelLayout.getChannelTvState.mockResolvedValueOnce({ layout: 'videos' });

      const res = await request(app).put('/api/channels/UC1/tv/layout').send({ layout: 'videos' });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ settings: { sub_folder: 'Kids' }, tv: { layout: 'videos' } });
      expect(channelSettingsModule.updateChannelSettings).not.toHaveBeenCalled();
      expect(channelSettingsModule.getChannelSettings).toHaveBeenCalledWith('UC1');
      expect(channelLayout.getChannelTvState).toHaveBeenCalledWith(channel, { reorganize: moveState });
    });
  });

  describe('PUT /api/channels/:channelId/tv/layout with the real folder rules', () => {
    beforeEach(() => {
      jest.doMock('../../models/channel', () => ({ findAll: jest.fn() }));
      jest.doMock('../../models/video', () => ({ count: jest.fn().mockResolvedValue(0) }));
      jest.doMock('../../models/videoclassification', () => ({ findAll: jest.fn().mockResolvedValue([]) }));
      jest.doMock('../../modules/configModule', () => ({ getDefaultSubfolder: jest.fn(() => 'Videos'), directoryPath: '/data' }));
      jest.doMock('../../modules/tvShows/libraryLayouts', () => ({
        tvFolderName: jest.fn(() => null),
        tvFolderNames: jest.fn(() => []),
        isTvFolder: jest.fn(() => false),
        hasTvFolders: jest.fn(() => false),
        layoutOf: jest.fn(() => 'videos'),
      }));
      jest.doMock('../../modules/tvShows/showStore', () => ({ findChannelShow: jest.fn().mockResolvedValue(null) }));
      jest.doMock('../../modules/filesystem/showFolderCleanup', () => ({ cleanupOrphanShowFolder: jest.fn() }));
      const createTvShowRoutes = require('../tvShows');
      const realChannelLayout = require('../../modules/tvShows/channelLayout');
      app = express();
      app.use(express.json());
      app.use(createTvShowRoutes({
        verifyToken, channelLayout: realChannelLayout, channelSettingsModule, jobModule, models, reorganizeRunner,
      }));
    });

    test('answers 400 for an invalid Videos folder name and saves nothing', async () => {
      const res = await request(app).put('/api/channels/UC1/tv/layout').send({ layout: 'videos', folder: '../x' });

      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        error: 'Subfolder name can only contain letters, numbers, spaces, hyphens, and underscores',
      });
      expect(channelSettingsModule.updateChannelSettings).not.toHaveBeenCalled();
    });

    test('moves no files when a Videos channel asks for Videos with no folder', async () => {
      const res = await request(app).put('/api/channels/UC1/tv/layout').send({ layout: 'videos' });

      expect(res.status).toBe(200);
      expect(channelSettingsModule.updateChannelSettings).not.toHaveBeenCalled();
      expect(res.body.settings).toEqual({ sub_folder: 'Kids' });
      expect(res.body.tv).toMatchObject({ layout: 'videos', libraryFolder: 'Kids' });
    });
  });
});
