/* eslint-env jest */

// channels.js requires these directly at factory top; mock them so requiring
// the route file does not pull in the real database.
jest.mock('../../modules/channelSettingsModule', () => ({
  validateSubFolder: jest.fn().mockReturnValue({ valid: true }),
  updateChannelSettings: jest.fn(),
}));
jest.mock('../../models/channelvideo', () => ({}));

const express = require('express');
const channelSettingsModule = require('../../modules/channelSettingsModule');
const createChannelRoutes = require('../channels');
const { findRouteHandler } = require('../../__tests__/testUtils');

const PATH = '/api/channels/:channelId/settings';
const TV_FOLDER_PER_CHANNEL_MESSAGE = 'TV shows folders are set per channel, in Channel Settings.';
const DOWNLOAD_RUNNING_MESSAGE = 'Wait for the current download to finish before switching this channel between Videos and TV show.';

const jobModule = { getInProgressJobId: jest.fn(), hasPendingDownloadJobs: jest.fn().mockReturnValue(false) };

const createResponse = () => {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};

const getHandler = () => {
  const router = createChannelRoutes({
    verifyToken: (req, res, next) => next(),
    channelModule: {},
    archiveModule: {},
    channelDownloadAllModule: {},
    ratingMapper: require('../../modules/ratingMapper'),
    storageGuard: { isPausedError: jest.fn(() => false) },
    folderChoice: { videosFolderProblem: jest.fn().mockReturnValue(null) },
    jobModule,
  });
  const app = express();
  app.use(router);
  return findRouteHandler(app, 'put', PATH);
};

const request = (body) => ({ params: { channelId: 'UC123' }, body });

beforeEach(() => {
  jest.clearAllMocks();
});

describe('PUT /api/channels/:channelId/settings', () => {
  test('answers 400 with the message when the module refuses the folder', async () => {
    channelSettingsModule.updateChannelSettings.mockRejectedValue(
      Object.assign(new Error(TV_FOLDER_PER_CHANNEL_MESSAGE), { status: 400 })
    );
    const res = createResponse();

    await getHandler()(request({ sub_folder: 'Shows' }), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: TV_FOLDER_PER_CHANNEL_MESSAGE });
  });

  test('returns the saved settings when the module accepts them', async () => {
    const result = { settings: { sub_folder: 'Shows' }, folderMoved: false };
    channelSettingsModule.updateChannelSettings.mockResolvedValue(result);
    const res = createResponse();

    await getHandler()(request({ sub_folder: 'Shows' }), res);

    expect(channelSettingsModule.updateChannelSettings).toHaveBeenCalledWith(
      'UC123', { sub_folder: 'Shows' }, { isDownloadRunning: expect.any(Function) }
    );
    expect(res.json).toHaveBeenCalledWith(result);
  });

  test('tells the module whether a download is running', async () => {
    channelSettingsModule.updateChannelSettings.mockResolvedValue({ settings: {} });
    jobModule.getInProgressJobId.mockReturnValue(null);

    await getHandler()(request({ sub_folder: 'TV Shows' }), createResponse());

    const { isDownloadRunning } = channelSettingsModule.updateChannelSettings.mock.calls[0][2];
    expect(isDownloadRunning()).toBe(false);
    jobModule.getInProgressJobId.mockReturnValue('job-1');
    expect(isDownloadRunning()).toBe(true);
  });

  test('counts a queued download job as a running download', async () => {
    channelSettingsModule.updateChannelSettings.mockResolvedValue({ settings: {} });
    jobModule.getInProgressJobId.mockReturnValue(null);
    jobModule.hasPendingDownloadJobs.mockReturnValue(true);

    await getHandler()(request({ sub_folder: 'TV Shows' }), createResponse());

    const { isDownloadRunning } = channelSettingsModule.updateChannelSettings.mock.calls[0][2];
    expect(isDownloadRunning()).toBe(true);
    jobModule.hasPendingDownloadJobs.mockReturnValue(false);
  });

  test('answers 409 with the code and change when the change needs a move', async () => {
    const message = 'This channel has downloaded videos. Review the move to switch it.';
    const change = { kind: 'channel', channelId: 'UC123', subFolder: 'TV Shows' };
    channelSettingsModule.updateChannelSettings.mockRejectedValue(
      Object.assign(new Error(message), { status: 409, code: 'REORGANIZE_REQUIRED', change })
    );
    const res = createResponse();

    await getHandler()(request({ sub_folder: 'TV Shows' }), res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({ error: message, code: 'REORGANIZE_REQUIRED', change });
  });

  test('answers 409 with the code while a move covers the channel', async () => {
    const message = 'This channel\'s downloads are being moved. Try again when that finishes.';
    channelSettingsModule.updateChannelSettings.mockRejectedValue(
      Object.assign(new Error(message), { status: 409, code: 'REORGANIZE_RUNNING' })
    );
    const res = createResponse();

    await getHandler()(request({ video_quality: '720' }), res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({ error: message, code: 'REORGANIZE_RUNNING' });
  });

  test('answers 409 with the message when the layout guard refuses the change', async () => {
    channelSettingsModule.updateChannelSettings.mockRejectedValue(
      Object.assign(new Error(DOWNLOAD_RUNNING_MESSAGE), { status: 409 })
    );
    const res = createResponse();

    await getHandler()(request({ sub_folder: 'TV Shows' }), res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({ error: DOWNLOAD_RUNNING_MESSAGE });
  });

  test('still answers 409 while downloads for the channel are in progress', async () => {
    const message = 'Cannot change subfolder while downloads are in progress for this channel';
    channelSettingsModule.updateChannelSettings.mockRejectedValue(new Error(message));
    const res = createResponse();

    await getHandler()(request({ sub_folder: 'Shows' }), res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({ error: message });
  });

  test('still answers 500 for an error without a status', async () => {
    channelSettingsModule.updateChannelSettings.mockRejectedValue(new Error('Invalid video quality'));
    const res = createResponse();

    await getHandler()(request({ video_quality: '999' }), res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid video quality' });
  });

  test('answers 500 for an error carrying a status other than 400 or 409', async () => {
    channelSettingsModule.updateChannelSettings.mockRejectedValue(
      Object.assign(new Error('Request failed with status code 401'), { status: 401 })
    );
    const res = createResponse();

    await getHandler()(request({ sub_folder: 'Shows' }), res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Request failed with status code 401' });
  });
});
