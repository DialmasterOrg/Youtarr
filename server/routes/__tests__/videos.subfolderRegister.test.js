/* eslint-env jest */
const express = require('express');
const request = require('supertest');

jest.mock('../../logger', () => ({ error: jest.fn(), info: jest.fn(), warn: jest.fn(), debug: jest.fn() }));
jest.mock('../../modules/subfolderModule', () => ({ register: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../modules/videoValidationModule', () => ({
  validateVideo: jest.fn().mockResolvedValue({ isValidUrl: true, title: 'T' }),
}));
jest.mock('../../modules/channelSettingsModule', () => ({
  validateSubFolder: jest.fn().mockReturnValue({ valid: true }),
}));
jest.mock('../../modules/jobModule', () => ({
  getRunningJobs: jest.fn().mockReturnValue([]),
}));

const subfolderModule = require('../../modules/subfolderModule');
const videoValidationModule = require('../../modules/videoValidationModule');

const folderChoice = {
  videosFolderProblem: jest.fn(),
  channelFolderProblem: jest.fn(),
};
const TV_FOLDER_PER_CHANNEL_MESSAGE = 'TV shows folders are set per channel, in Channel Settings.';

describe('POST /api/videos/download subfolder registration', () => {
  let app;
  let downloadModule;

  beforeEach(() => {
    jest.clearAllMocks();
    // Reset the mock to ensure register is callable after clearAllMocks
    subfolderModule.register.mockResolvedValue(undefined);
    folderChoice.videosFolderProblem.mockReturnValue(null);
    downloadModule = {
      doSpecificDownloads: jest.fn(),
      doGroupedManualDownloads: jest.fn().mockResolvedValue({ queued: 1, acceptedIds: [], alreadyActiveIds: [] }),
    };
    const createVideoRoutes = require('../videos');
    app = express();
    app.use(express.json());
    app.use((req, res, next) => { req.log = { warn: jest.fn(), error: jest.fn(), info: jest.fn() }; next(); });
    app.use(createVideoRoutes({
      verifyToken: (req, res, next) => next(),
      videosModule: {},
      downloadModule,
      videoOembedEnricher: {},
      storageGuard: { isPausedError: (err) => Boolean(err && err.code === 'DOWNLOADS_PAUSED') },
      youtubeUrlParser: require('../../modules/youtubeUrlParser'),
      folderChoice,
    }));
  });

  test('returns 409 with the reason when downloads are paused for storage', async () => {
    downloadModule.doGroupedManualDownloads.mockRejectedValue(
      Object.assign(new Error('Downloads are paused: over the limit'), { code: 'DOWNLOADS_PAUSED' })
    );

    const response = await request(app).post('/api/videos/download')
      .send({ url: 'https://youtu.be/abcdefghijk' });

    expect(response.status).toBe(409);
    expect(response.body.error).toBe('Downloads are paused: over the limit');
  });

  test('registers a real subfolder override', async () => {
    await request(app).post('/api/videos/download')
      .send({ url: 'https://youtu.be/abcdefghijk', subfolder: 'Sports' });
    expect(subfolderModule.register).toHaveBeenCalledWith('Sports');
  });

  test('does not register a root sentinel override', async () => {
    await request(app).post('/api/videos/download')
      .send({ url: 'https://youtu.be/abcdefghijk', subfolder: '##ROOT##' });
    expect(subfolderModule.register).not.toHaveBeenCalled();
  });

  test('does not register a use-global-default sentinel override', async () => {
    await request(app).post('/api/videos/download')
      .send({ url: 'https://youtu.be/abcdefghijk', subfolder: '##USE_GLOBAL_DEFAULT##' });
    expect(subfolderModule.register).not.toHaveBeenCalled();
  });

  test('does not register when no subfolder is given', async () => {
    await request(app).post('/api/videos/download')
      .send({ url: 'https://youtu.be/abcdefghijk' });
    expect(subfolderModule.register).not.toHaveBeenCalled();
  });
});

describe('folder rules on manual downloads', () => {
  let app;
  let downloadModule;

  beforeEach(() => {
    jest.clearAllMocks();
    subfolderModule.register.mockResolvedValue(undefined);
    folderChoice.videosFolderProblem.mockReturnValue(null);
    downloadModule = {
      doGroupedManualDownloads: jest.fn().mockResolvedValue({ queued: 1, acceptedIds: [], alreadyActiveIds: [] }),
    };
    const createVideoRoutes = require('../videos');
    app = express();
    app.use(express.json());
    app.use((req, res, next) => { req.log = { warn: jest.fn(), error: jest.fn(), info: jest.fn() }; next(); });
    app.use(createVideoRoutes({
      verifyToken: (req, res, next) => next(),
      videosModule: {},
      downloadModule,
      videoOembedEnricher: {},
      storageGuard: { isPausedError: () => false },
      youtubeUrlParser: require('../../modules/youtubeUrlParser'),
      folderChoice,
    }));
  });

  test('POST /api/videos/download refuses a subfolder the folder rules refuse', async () => {
    folderChoice.videosFolderProblem.mockReturnValue(TV_FOLDER_PER_CHANNEL_MESSAGE);

    const response = await request(app).post('/api/videos/download')
      .send({ url: 'https://youtu.be/abcdefghijk', subfolder: 'Shows' });

    expect(folderChoice.videosFolderProblem).toHaveBeenCalledWith('Shows', { emptyMeans: 'none' });
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ success: false, error: TV_FOLDER_PER_CHANNEL_MESSAGE });
    expect(subfolderModule.register).not.toHaveBeenCalled();
    expect(videoValidationModule.validateVideo).not.toHaveBeenCalled();
    expect(downloadModule.doGroupedManualDownloads).not.toHaveBeenCalled();
  });

  test('POST /api/videos/download queues a subfolder the folder rules allow', async () => {
    const response = await request(app).post('/api/videos/download')
      .send({ url: 'https://youtu.be/abcdefghijk', subfolder: 'Shows' });

    expect(folderChoice.videosFolderProblem).toHaveBeenCalledWith('Shows', { emptyMeans: 'none' });
    expect(response.status).toBe(200);
    expect(subfolderModule.register).toHaveBeenCalledWith('Shows');
    expect(downloadModule.doGroupedManualDownloads).toHaveBeenCalled();
  });

  test.each(['subfolder', 'subfolderFallback'])(
    'POST /triggerspecificdownloads refuses an overrideSettings.%s the folder rules refuse',
    async (key) => {
      folderChoice.videosFolderProblem.mockReturnValue(TV_FOLDER_PER_CHANNEL_MESSAGE);

      const response = await request(app).post('/triggerspecificdownloads')
        .send({ urls: ['https://youtu.be/abcdefghijk'], overrideSettings: { [key]: 'Shows' } });

      expect(folderChoice.videosFolderProblem).toHaveBeenCalledWith('Shows', { emptyMeans: 'none' });
      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: TV_FOLDER_PER_CHANNEL_MESSAGE });
      expect(downloadModule.doGroupedManualDownloads).not.toHaveBeenCalled();
    }
  );

  test.each(['subfolder', 'subfolderFallback'])(
    'POST /triggerspecificdownloads queues an overrideSettings.%s the folder rules allow',
    async (key) => {
      const response = await request(app).post('/triggerspecificdownloads')
        .send({ urls: ['https://youtu.be/abcdefghijk'], overrideSettings: { [key]: 'Shows' } });

      expect(folderChoice.videosFolderProblem).toHaveBeenCalledWith('Shows', { emptyMeans: 'none' });
      expect(response.status).toBe(200);
      expect(downloadModule.doGroupedManualDownloads).toHaveBeenCalled();
    }
  );
});
