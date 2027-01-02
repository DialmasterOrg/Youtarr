/* eslint-env jest */

// Mock fs first to prevent configModule from reading files
jest.mock('../membersAccess');
jest.mock('fs');

// Mock all modules before requiring them
jest.mock('../configModule', () => {
  const EventEmitter = require('events');
  const mockConfigModule = new EventEmitter();
  mockConfigModule.getConfig = jest.fn().mockReturnValue({
    preferredResolution: '1080',
    channelFilesToDownload: 3,
  });
  mockConfigModule.config = {
    preferredResolution: '1080',
    channelFilesToDownload: 3
  };
  mockConfigModule.on = jest.fn();
  mockConfigModule.getDefaultSubfolder = jest.fn().mockReturnValue(null);
  mockConfigModule.getCookiesPath = jest.fn().mockReturnValue('/cookies/file.txt');
  return mockConfigModule;
});

jest.mock('../jobModule', () => ({
  addOrUpdateJob: jest.fn(),
  updateJob: jest.fn(),
  getJob: jest.fn().mockReturnValue({ status: 'Pending' }),
  startNextJob: jest.fn().mockResolvedValue()
}));

jest.mock('../mediaServers/libraryRefresh', () => ({
  refreshAfterDownload: jest.fn().mockResolvedValue()
}));
jest.mock('../download/downloadExecutor');
jest.mock('../download/ytdlpCommandBuilder');
jest.mock('../channelModule', () => ({
  generateChannelsFile: jest.fn(),
  getEnabledChannelDownloadUrls: jest.fn(),
}));
jest.mock('../../models/channel', () => {
  const Channel = jest.requireActual('../../models/channel');
  Channel.findOne = jest.fn();
  return Channel;
});
jest.mock('../../models/channelvideo', () => ({
  findAll: jest.fn()
}));
jest.mock('../videoValidationModule', () => ({ getCachedChannelId: jest.fn(() => null) }));
jest.mock('../tvShows/episodeConflicts', () => ({ noteArchiveLinesRemoved: jest.fn().mockResolvedValue() }));
jest.mock('../channelDownloadGrouper', () => ({
  generateDownloadGroups: jest.fn()
}));
jest.mock('../tvShows/channelFolders', () => ({
  channelTvFolder: jest.fn(() => null),
  tvChannelIdsAmong: jest.fn(async () => new Set())
}));
jest.mock('../videoOwner', () => ({
  storedOwnerIds: jest.fn(async () => new Map())
}));
jest.mock('../../logger', () => ({
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
  debug: jest.fn()
}));
jest.mock('uuid', () => ({
  v4: jest.fn(() => 'test-uuid-123')
}));
jest.mock('../storageGuard', () => ({
  assertDownloadsAllowed: jest.fn().mockResolvedValue(),
  isPausedError: jest.fn(() => false)
}));
jest.mock('../messageEmitter', () => ({
  emitMessage: jest.fn(),
  getLastMessages: jest.fn(() => []),
  getLastFinalActivity: jest.fn(() => null)
}));

const fs = require('fs');

describe('DownloadModule', () => {
  let downloadModule;
  let mockDownloadExecutor;
  let fsPromises;
  let consoleLogSpy;
  let consoleErrorSpy;
  let logger;
  let ChannelModelMock;

  beforeAll(() => {
    // Setup fs promises mock
    fsPromises = {
      unlink: jest.fn(),
      writeFile: jest.fn()
    };
    fs.promises = fsPromises;
  });

  beforeEach(() => {
    // Clear all mocks
    jest.clearAllMocks();

    // Reset fs promise mocks
    fsPromises.unlink.mockResolvedValue();
    fsPromises.writeFile.mockResolvedValue();
    // Re-assign fs.promises after clearing mocks to ensure it's available
    fs.promises = fsPromises;

    // Setup console spies
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    // Clear module cache and require fresh instance
    jest.resetModules();
    // Re-set fs.promises after resetModules
    const fsAfterReset = require('fs');
    fsAfterReset.promises = fsPromises;

    // Re-setup all mocks after resetModules
    const DownloadExecutorMock = require('../download/downloadExecutor');
    mockDownloadExecutor = {
      doDownload: jest.fn(),
      tempChannelsFile: null
    };
    DownloadExecutorMock.mockImplementation(() => mockDownloadExecutor);

    const YtdlpCommandBuilderMock = require('../download/ytdlpCommandBuilder');
    YtdlpCommandBuilderMock.getBaseCommandArgs = jest.fn().mockReturnValue([
      '--format', 'best[height<=1080]',
      '--output', '/mock/output/dir'
    ]);
    YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload = jest.fn().mockImplementation((resolution, allowRedownload) => {
      const res = resolution || '1080';
      const baseArgs = [
        '--format', `best[height<=${res}]`,
        '--output', '/mock/output/dir'
      ];
      // Include download archive flag only when NOT allowing re-downloads
      if (!allowRedownload) {
        baseArgs.push('--download-archive', './config/complete.list');
      }
      return baseArgs;
    });

    const jobModuleMock = require('../jobModule');
    jobModuleMock.addOrUpdateJob = jest.fn().mockResolvedValue('job-123');
    jobModuleMock.updateJob = jest.fn().mockResolvedValue();
    jobModuleMock.getJob = jest.fn().mockReturnValue({ status: 'Pending' });

    const channelModuleMock = require('../channelModule');
    channelModuleMock.generateChannelsFile = jest.fn();
    channelModuleMock.resolveChannelUrlFromId = jest.fn((id) => `https://youtube.com/channel/${id}`);
    channelModuleMock.getEnabledChannelDownloadUrls = jest.fn().mockResolvedValue([
      'https://youtube.com/channel/UC1/videos',
    ]);

    ChannelModelMock = require('../../models/channel');
    ChannelModelMock.findOne.mockResolvedValue(null);

    const channelDownloadGrouperMock = require('../channelDownloadGrouper');
    channelDownloadGrouperMock.generateDownloadGroups = jest.fn().mockResolvedValue(null);

    const configModuleMock = require('../configModule');
    configModuleMock.config.defaultSkipVideoFolder = false;

    logger = require('../../logger');
    logger.info.mockClear();
    logger.error.mockClear();

    downloadModule = require('../downloadModule');
  });

  afterEach(() => {
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });

  describe('constructor', () => {
    it('should initialize with config and download executor', () => {
      expect(downloadModule.config).toEqual({
        preferredResolution: '1080',
        channelFilesToDownload: 3,
      });
      expect(downloadModule.downloadExecutor).toBeDefined();
    });

    it('injects an auto-retry enqueue callback into the executor', async () => {
      const DownloadExecutorMock = require('../download/downloadExecutor');
      const ctorArgs = DownloadExecutorMock.mock.calls[0][0];
      expect(typeof ctorArgs.enqueueAutoRetry).toBe('function');

      const enqueueSpy = jest.spyOn(downloadModule, 'enqueueAutoRetryJob').mockResolvedValue(undefined);
      await ctorArgs.enqueueAutoRetry({ retryVideos: [] });

      expect(enqueueSpy).toHaveBeenCalledWith({ retryVideos: [] });
    });
  });

  describe('handleConfigChange', () => {
    it('should update config when configuration changes', () => {
      const newConfig = {
        preferredResolution: '720',
        channelFilesToDownload: 5,
      };

      downloadModule.handleConfigChange(newConfig);

      expect(downloadModule.config).toEqual(newConfig);
    });
  });

  describe('getJobDataValue', () => {
    it('should return value from direct property', () => {
      const jobData = { channelId: 'UC123', someValue: 'test' };
      expect(downloadModule.getJobDataValue(jobData, 'channelId')).toBe('UC123');
      expect(downloadModule.getJobDataValue(jobData, 'someValue')).toBe('test');
    });

    it('should return value from nested data property', () => {
      const jobData = {
        id: 'job-456',
        data: {
          channelId: 'UC789',
          overrideSettings: { resolution: '720' }
        }
      };
      expect(downloadModule.getJobDataValue(jobData, 'channelId')).toBe('UC789');
      expect(downloadModule.getJobDataValue(jobData, 'overrideSettings')).toEqual({ resolution: '720' });
    });

    it('should prioritize direct property over nested data', () => {
      const jobData = {
        channelId: 'UC123',
        data: {
          channelId: 'UC789'
        }
      };
      expect(downloadModule.getJobDataValue(jobData, 'channelId')).toBe('UC123');
    });

    it('should return undefined when property does not exist', () => {
      const jobData = { someValue: 'test' };
      expect(downloadModule.getJobDataValue(jobData, 'nonExistent')).toBeUndefined();
    });

    it('should handle null or undefined jobData', () => {
      expect(downloadModule.getJobDataValue(null, 'channelId')).toBeUndefined();
      expect(downloadModule.getJobDataValue(undefined, 'channelId')).toBeUndefined();
    });

    it('should handle jobData without nested data property', () => {
      const jobData = { channelId: 'UC123' };
      expect(downloadModule.getJobDataValue(jobData, 'channelId')).toBe('UC123');
    });
  });

  describe('setJobDataValue', () => {
    it('should set value on direct property', () => {
      const jobData = {};
      downloadModule.setJobDataValue(jobData, 'channelId', 'UC123');
      expect(jobData.channelId).toBe('UC123');
    });

    it('should set value on both direct and nested data properties', () => {
      const jobData = { data: {} };
      downloadModule.setJobDataValue(jobData, 'effectiveQuality', '720');
      expect(jobData.effectiveQuality).toBe('720');
      expect(jobData.data.effectiveQuality).toBe('720');
    });

    it('should handle null or undefined jobData', () => {
      expect(() => downloadModule.setJobDataValue(null, 'key', 'value')).not.toThrow();
      expect(() => downloadModule.setJobDataValue(undefined, 'key', 'value')).not.toThrow();
    });

    it('should create nested data property if not present', () => {
      const jobData = { channelId: 'UC123' };
      downloadModule.setJobDataValue(jobData, 'effectiveQuality', '1080');
      expect(jobData.effectiveQuality).toBe('1080');
      expect(jobData.data).toBeUndefined();
    });
  });

  describe('getOverrideSettings', () => {
    it('should return override settings from direct property', () => {
      const jobData = {
        overrideSettings: {
          resolution: '720',
          videoCount: 5,
          allowRedownload: true
        }
      };
      const result = downloadModule.getOverrideSettings(jobData);
      expect(result).toEqual({
        resolution: '720',
        videoCount: 5,
        allowRedownload: true
      });
    });

    it('should return override settings from nested data property', () => {
      const jobData = {
        data: {
          overrideSettings: {
            resolution: '480',
            videoCount: 10
          }
        }
      };
      const result = downloadModule.getOverrideSettings(jobData);
      expect(result).toEqual({
        resolution: '480',
        videoCount: 10
      });
    });

    it('should return empty object when no override settings', () => {
      const jobData = { channelId: 'UC123' };
      const result = downloadModule.getOverrideSettings(jobData);
      expect(result).toEqual({});
    });

    it('should return empty object when override settings is not an object', () => {
      const jobData = { overrideSettings: 'invalid' };
      const result = downloadModule.getOverrideSettings(jobData);
      expect(result).toEqual({});
    });

    it('should handle null or undefined jobData', () => {
      expect(downloadModule.getOverrideSettings(null)).toEqual({});
      expect(downloadModule.getOverrideSettings(undefined)).toEqual({});
    });
  });

  describe('doChannelDownloads', () => {
    let channelDownloadGrouperMock;

    beforeEach(() => {
      channelDownloadGrouperMock = require('../channelDownloadGrouper');
    });

    it('should fall back to doSingleChannelDownloadJob when no groups returned', async () => {
      channelDownloadGrouperMock.generateDownloadGroups.mockResolvedValue(null);
      const spy = jest.spyOn(downloadModule, 'doSingleChannelDownloadJob').mockResolvedValue();

      await downloadModule.doChannelDownloads();

      expect(channelDownloadGrouperMock.generateDownloadGroups).toHaveBeenCalledWith(null);
      expect(spy).toHaveBeenCalledWith({}, false);
    });

    it('should fall back to doSingleChannelDownloadJob when empty groups array', async () => {
      channelDownloadGrouperMock.generateDownloadGroups.mockResolvedValue([]);
      const spy = jest.spyOn(downloadModule, 'doSingleChannelDownloadJob').mockResolvedValue();

      await downloadModule.doChannelDownloads();

      expect(spy).toHaveBeenCalledWith({}, false);
    });

    it('should call doGroupedChannelDownloads when multiple groups exist', async () => {
      const groups = [
        { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1' }] },
        { quality: '720', subFolder: null, channels: [{ channel_id: 'UC2' }] }
      ];
      channelDownloadGrouperMock.generateDownloadGroups.mockResolvedValue(groups);
      const spy = jest.spyOn(downloadModule, 'doGroupedChannelDownloads').mockResolvedValue();

      await downloadModule.doChannelDownloads();

      expect(logger.info).toHaveBeenCalledWith({ groupCount: 2 }, 'Using grouped downloads with resolved settings');
      expect(spy).toHaveBeenCalledWith({}, groups, false);
    });

    it('should call doGroupedChannelDownloads when single group has subfolder', async () => {
      const groups = [
        { quality: '1080', subFolder: 'custom', channels: [{ channel_id: 'UC1' }] }
      ];
      channelDownloadGrouperMock.generateDownloadGroups.mockResolvedValue(groups);
      const spy = jest.spyOn(downloadModule, 'doGroupedChannelDownloads').mockResolvedValue();

      await downloadModule.doChannelDownloads();

      expect(spy).toHaveBeenCalledWith({}, groups, false);
    });

    it('should call doGroupedChannelDownloads when group quality differs from global', async () => {
      const groups = [
        { quality: '720', subFolder: null, channels: [{ channel_id: 'UC1' }] }
      ];
      channelDownloadGrouperMock.generateDownloadGroups.mockResolvedValue(groups);
      const spy = jest.spyOn(downloadModule, 'doGroupedChannelDownloads').mockResolvedValue();

      await downloadModule.doChannelDownloads();

      expect(spy).toHaveBeenCalledWith({}, groups, false);
    });

    it('should call doGroupedChannelDownloads when group has download filters', async () => {
      const groups = [
        {
          quality: '1080',
          subFolder: null,
          filterConfig: {
            minDuration: 300,
            maxDuration: 3600,
            titleFilterRegex: null,
            hasGroupingCriteria: jest.fn().mockReturnValue(true)
          },
          channels: [{ channel_id: 'UC1' }]
        }
      ];
      channelDownloadGrouperMock.generateDownloadGroups.mockResolvedValue(groups);
      const spy = jest.spyOn(downloadModule, 'doGroupedChannelDownloads').mockResolvedValue();

      await downloadModule.doChannelDownloads();

      expect(groups[0].filterConfig.hasGroupingCriteria).toHaveBeenCalled();
      expect(spy).toHaveBeenCalledWith({}, groups, false);
    });

    it('should call doSingleChannelDownloadJob with effectiveQuality for single uniform group', async () => {
      const groups = [
        { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1' }] }
      ];
      channelDownloadGrouperMock.generateDownloadGroups.mockResolvedValue(groups);
      const spy = jest.spyOn(downloadModule, 'doSingleChannelDownloadJob').mockResolvedValue();

      await downloadModule.doChannelDownloads();

      expect(spy).toHaveBeenCalledWith(expect.objectContaining({ effectiveQuality: '1080' }), false);
    });

    it('should pass override resolution to generateDownloadGroups', async () => {
      channelDownloadGrouperMock.generateDownloadGroups.mockResolvedValue([]);
      jest.spyOn(downloadModule, 'doSingleChannelDownloadJob').mockResolvedValue();

      const jobData = { overrideSettings: { resolution: '480' } };
      await downloadModule.doChannelDownloads(jobData);

      expect(channelDownloadGrouperMock.generateDownloadGroups).toHaveBeenCalledWith('480');
    });

    it('applies override settings stored in queued job data', async () => {
      const jobModuleMock = require('../jobModule');
      const channelModuleMock = require('../channelModule');
      const YtdlpCommandBuilderMock = require('../download/ytdlpCommandBuilder');

      channelDownloadGrouperMock.generateDownloadGroups.mockResolvedValue(null);
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      channelModuleMock.generateChannelsFile.mockResolvedValue('/tmp/channels.txt');
      YtdlpCommandBuilderMock.getBaseCommandArgs.mockReturnValue(['yt', 'args']);

      const queuedJob = {
        id: 'job-123',
        data: {
          overrideSettings: {
            resolution: '720',
            videoCount: 5,
            allowRedownload: true
          }
        }
      };

      await downloadModule.doChannelDownloads(queuedJob, true);

      expect(YtdlpCommandBuilderMock.getBaseCommandArgs).toHaveBeenCalledWith('720', true, null, null, null, false, { membersFilter: null });
      expect(mockDownloadExecutor.doDownload).toHaveBeenCalled();
      const doDownloadCall = mockDownloadExecutor.doDownload.mock.calls[0];
      const args = doDownloadCall[0];
      expect(args).toContain('--playlist-end');
      expect(args).toContain('5');
    });

    it('should fall back to doSingleChannelDownloadJob on error', async () => {
      const error = new Error('Grouper failed');
      channelDownloadGrouperMock.generateDownloadGroups.mockRejectedValue(error);
      const spy = jest.spyOn(downloadModule, 'doSingleChannelDownloadJob').mockResolvedValue();

      await downloadModule.doChannelDownloads();

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error generating channel download groups, falling back to single job:', error);
      expect(spy).toHaveBeenCalledWith({}, false);
    });

    it('takes the grouped path for a lone show-only channel whose group carries show filters', async () => {
      const groups = [{
        quality: '1080',
        subFolder: null,
        filterConfig: { showFilters: [{ filterRegex: '(?i:a)', excludeRegexes: [] }], hasGroupingCriteria: () => true },
        channels: [{ channel_id: 'UCshows' }],
      }];
      channelDownloadGrouperMock.generateDownloadGroups.mockResolvedValue(groups);
      const singleSpy = jest.spyOn(downloadModule, 'doSingleChannelDownloadJob').mockResolvedValue();
      const groupedSpy = jest.spyOn(downloadModule, 'doGroupedChannelDownloads').mockResolvedValue();

      await downloadModule.doChannelDownloads();

      expect([groupedSpy.mock.calls, singleSpy.mock.calls]).toEqual([[[{}, groups, false]], []]);
    });

    describe('when the grouped path fails after the groups were resolved', () => {
      const error = new Error('Job could not be saved');
      let singleSpy;

      beforeEach(() => {
        singleSpy = jest.spyOn(downloadModule, 'doSingleChannelDownloadJob').mockResolvedValue();
        jest.spyOn(downloadModule, 'doGroupedChannelDownloads').mockRejectedValue(error);
      });

      it('ends the run without the unfiltered single job when show-only channels were left out', async () => {
        channelDownloadGrouperMock.generateDownloadGroups.mockResolvedValue(Object.assign([
          { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1' }] },
        ], { channelsLeftOut: ['UCshows'] }));

        await expect(downloadModule.doChannelDownloads()).rejects.toBe(error);
        expect(singleSpy).not.toHaveBeenCalled();
      });

      it('ends the run without the unfiltered single job when a group carries show filters', async () => {
        channelDownloadGrouperMock.generateDownloadGroups.mockResolvedValue([{
          quality: '1080',
          subFolder: 'TV Shows',
          filterConfig: { showFilters: [{ filterRegex: '(?i:a)', excludeRegexes: [] }], hasGroupingCriteria: () => true },
          channels: [{ channel_id: 'UCshows' }],
        }]);

        await expect(downloadModule.doChannelDownloads()).rejects.toBe(error);
        expect(singleSpy).not.toHaveBeenCalled();
      });

      it('still falls back to the single job when no group carries show filters', async () => {
        channelDownloadGrouperMock.generateDownloadGroups.mockResolvedValue([
          { quality: '1080', subFolder: 'custom', filterConfig: { showFilters: null, hasGroupingCriteria: () => false }, channels: [{ channel_id: 'UC1' }] },
        ]);

        await downloadModule.doChannelDownloads();

        expect(singleSpy).toHaveBeenCalledWith({}, false);
      });
    });

    describe('when the grouper left show-only channels out of the run', () => {
      let jobModuleMock;
      let channelModuleMock;
      const withChannelsLeftOut = (groups) => Object.assign(groups, { channelsLeftOut: ['UCshows'] });

      beforeEach(() => {
        jobModuleMock = require('../jobModule');
        channelModuleMock = require('../channelModule');
        jobModuleMock.getJob.mockReturnValue({ status: 'In Progress', data: {} });
      });

      it('takes the grouped path for one uniform group and writes only its channels for yt-dlp', async () => {
        channelDownloadGrouperMock.generateDownloadGroups.mockResolvedValue(withChannelsLeftOut([
          { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1', auto_download_enabled_tabs: 'video' }] },
        ]));

        await downloadModule.doChannelDownloads();

        expect(channelModuleMock.generateChannelsFile).not.toHaveBeenCalled();
        expect(fsPromises.writeFile.mock.calls).toEqual([[expect.stringMatching(/channels-group-/), 'https://youtube.com/channel/UC1/videos']]);
        expect(mockDownloadExecutor.doDownload).toHaveBeenCalledTimes(1);
      });

      it('downloads nothing when every enabled channel was left out and ends the job Complete', async () => {
        const messageEmitter = require('../messageEmitter');
        channelDownloadGrouperMock.generateDownloadGroups.mockResolvedValue(withChannelsLeftOut([]));

        await downloadModule.doChannelDownloads();

        expect(channelModuleMock.generateChannelsFile).not.toHaveBeenCalled();
        expect(fsPromises.writeFile).not.toHaveBeenCalled();
        expect(mockDownloadExecutor.doDownload).not.toHaveBeenCalled();
        expect(jobModuleMock.addOrUpdateJob).toHaveBeenCalledWith(expect.objectContaining({ jobType: 'Channel Downloads - 0 group(s)' }), false);
        expect(jobModuleMock.updateJob).toHaveBeenCalledWith('job-123', { status: 'Complete' });
        expect(messageEmitter.emitMessage).toHaveBeenCalledWith('broadcast', null, 'download', 'downloadProgress', expect.objectContaining({
          text: 'Download completed: 0 downloaded across 0 groups',
          progress: expect.objectContaining({ state: 'complete' }),
        }));
      });
    });
  });

  describe('when downloads are paused for storage', () => {
    let storageGuard;
    let jobModuleMock;
    const pausedError = Object.assign(new Error('Downloads are paused: over the limit'), { code: 'DOWNLOADS_PAUSED' });

    beforeEach(() => {
      storageGuard = require('../storageGuard');
      jobModuleMock = require('../jobModule');
      storageGuard.assertDownloadsAllowed.mockRejectedValue(pausedError);
    });

    afterEach(() => {
      storageGuard.assertDownloadsAllowed.mockResolvedValue();
    });

    it('refuses new manual downloads without creating a job', async () => {
      await expect(
        downloadModule.doSpecificDownloads({ body: { urls: ['https://youtube.com/watch?v=abc123'] } })
      ).rejects.toBe(pausedError);
      expect(jobModuleMock.addOrUpdateJob).not.toHaveBeenCalled();
    });

    it('still starts a held manual job from the queue', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'Pending' });

      await downloadModule.doSpecificDownloads({ id: 'held-job', urls: ['https://youtube.com/watch?v=abc123'] }, true);

      expect(jobModuleMock.addOrUpdateJob).toHaveBeenCalled();
    });

    it('refuses new channel downloads without creating a job', async () => {
      await expect(downloadModule.doChannelDownloads({})).rejects.toBe(pausedError);
      expect(jobModuleMock.addOrUpdateJob).not.toHaveBeenCalled();
    });

    it('still starts a held channel job from the queue', async () => {
      await downloadModule.doChannelDownloads({ id: 'held-job' }, true);

      expect(jobModuleMock.addOrUpdateJob).toHaveBeenCalled();
    });

    it('refuses a channel and playlist sweep before any work starts', async () => {
      const channelSpy = jest.spyOn(downloadModule, 'doChannelDownloads');

      await expect(downloadModule.doChannelAndPlaylistDownloads({})).rejects.toBe(pausedError);
      expect(channelSpy).not.toHaveBeenCalled();
    });

    it('refuses playlist downloads before refreshing from YouTube', async () => {
      const playlist = { playlist_id: 'PL1', reload: jest.fn() };

      await expect(downloadModule.doPlaylistDownloads(playlist, { refreshFirst: true })).rejects.toBe(pausedError);
      expect(playlist.reload).not.toHaveBeenCalled();
    });
  });

  describe('doChannelAndPlaylistDownloads', () => {
    it('runs channel downloads first, then triggers playlist auto-downloads', async () => {
      const order = [];
      jest.spyOn(downloadModule, 'doChannelDownloads').mockImplementation(async () => {
        order.push('channels');
      });
      jest.doMock('../playlistModule', () => ({
        playlistAutoDownload: jest.fn().mockImplementation(async () => {
          order.push('playlists');
        }),
      }));
      const playlistModule = require('../playlistModule');

      const result = await downloadModule.doChannelAndPlaylistDownloads({ some: 'data' });

      expect(result).toEqual({ playlistError: null, playlistsFailed: 0, playlistsChecked: 0, playlistsPausedReason: null });
      expect(downloadModule.doChannelDownloads).toHaveBeenCalledWith({ some: 'data', runId: expect.any(String) });
      expect(playlistModule.playlistAutoDownload).toHaveBeenCalledTimes(1);
      expect(playlistModule.playlistAutoDownload).toHaveBeenCalledWith({}, expect.any(String));
      expect(order).toEqual(['channels', 'playlists']);
    });

    it('keeps counts that come back every run out of the sweep summary', async () => {
      const downloadRunTracker = require('../download/downloadRunTracker');
      const MessageEmitter = require('../messageEmitter');
      jest.doMock('../playlistModule', () => ({ playlistAutoDownload: jest.fn().mockResolvedValue() }));
      jest.spyOn(downloadModule, 'doChannelDownloads').mockImplementation(async (jobData) => {
        downloadRunTracker.recordJobResult(jobData.runId, 'job-1', { totalMembersOnly: 2, jobType: 'Channel Downloads' });
      });

      await downloadModule.doChannelAndPlaylistDownloads({});

      const summaryCall = MessageEmitter.emitMessage.mock.calls.find((call) => call[4] && call[4].finalSummary);
      expect(summaryCall[4].finalSummary.totalMembersOnly).toBe(0);
    });

    it('threads manual override settings through to playlist auto-download', async () => {
      jest.spyOn(downloadModule, 'doChannelDownloads').mockResolvedValue();
      jest.doMock('../playlistModule', () => ({
        playlistAutoDownload: jest.fn().mockResolvedValue(),
      }));
      const playlistModule = require('../playlistModule');

      await downloadModule.doChannelAndPlaylistDownloads({
        overrideSettings: { resolution: '480', videoCount: 7 },
      });

      expect(playlistModule.playlistAutoDownload).toHaveBeenCalledWith({
        resolution: '480',
        videoCount: 7,
      }, expect.any(String));
    });

    it('still resolves (channels already ran) and reports the playlist failure instead of hiding it', async () => {
      jest.spyOn(downloadModule, 'doChannelDownloads').mockResolvedValue();
      jest.doMock('../playlistModule', () => ({
        playlistAutoDownload: jest.fn().mockRejectedValue(new Error('boom')),
      }));

      await expect(
        downloadModule.doChannelAndPlaylistDownloads({})
      ).resolves.toEqual({ playlistError: 'boom', playlistsFailed: 0, playlistsChecked: 0, playlistsPausedReason: null });
      expect(downloadModule.doChannelDownloads).toHaveBeenCalled();
    });

    it('propagates individual playlist failures the sweep swallowed', async () => {
      jest.spyOn(downloadModule, 'doChannelDownloads').mockResolvedValue();
      jest.doMock('../playlistModule', () => ({
        playlistAutoDownload: jest.fn().mockResolvedValue({
          playlists: 3, enqueued: 2, failed: 1, errors: [{ playlistId: 'PL1', message: 'yt-dlp exited 1' }],
        }),
      }));

      await expect(
        downloadModule.doChannelAndPlaylistDownloads({})
      ).resolves.toEqual({ playlistError: null, playlistsFailed: 1, playlistsChecked: 3, playlistsPausedReason: null });
    });

    it('reports a sweep stopped by a storage pause', async () => {
      jest.spyOn(downloadModule, 'doChannelDownloads').mockResolvedValue();
      jest.doMock('../playlistModule', () => ({
        playlistAutoDownload: jest.fn().mockResolvedValue({
          playlists: 3, enqueued: 0, failed: 0, errors: [], pausedReason: 'Downloads are paused: over the limit',
        }),
      }));

      await expect(downloadModule.doChannelAndPlaylistDownloads({})).resolves.toMatchObject({
        playlistsPausedReason: 'Downloads are paused: over the limit',
      });
    });

    it('skips channel job creation but still runs playlist auto-downloads when no channel URLs exist', async () => {
      const playlistAutoDownload = jest.fn().mockResolvedValue(undefined);
      jest.doMock('../playlistModule', () => ({ playlistAutoDownload }));
      const channelModuleMock = require('../channelModule');
      channelModuleMock.getEnabledChannelDownloadUrls.mockResolvedValue([]);
      const jobModuleMock = require('../jobModule');

      const downloadModule = require('../downloadModule');
      await downloadModule.doChannelAndPlaylistDownloads({});

      expect(jobModuleMock.addOrUpdateJob).not.toHaveBeenCalled();
      expect(channelModuleMock.generateChannelsFile).not.toHaveBeenCalled();
      expect(playlistAutoDownload).toHaveBeenCalledTimes(1);
    });

    it('does not skip when invoked as a queued job even if channel URLs are empty', async () => {
      jest.doMock('../playlistModule', () => ({ playlistAutoDownload: jest.fn() }));
      const channelModuleMock = require('../channelModule');
      channelModuleMock.getEnabledChannelDownloadUrls.mockResolvedValue([]);
      const jobModuleMock = require('../jobModule');
      jobModuleMock.addOrUpdateJob.mockResolvedValue('job-1');
      jobModuleMock.getJob.mockReturnValue({ status: 'Pending' });

      const downloadModule = require('../downloadModule');
      await downloadModule.doChannelDownloads({ id: 'job-1' }, true);

      expect(jobModuleMock.addOrUpdateJob).toHaveBeenCalled();
    });
  });

  describe('doSingleChannelDownloadJob', () => {
    const mockJobId = 'job-123';
    const mockTempFile = '/tmp/channels-abc123.txt';
    let jobModuleMock;
    let channelModuleMock;
    let YtdlpCommandBuilderMock;

    beforeEach(() => {
      jobModuleMock = require('../jobModule');
      channelModuleMock = require('../channelModule');
      YtdlpCommandBuilderMock = require('../download/ytdlpCommandBuilder');
      jobModuleMock.addOrUpdateJob.mockResolvedValue(mockJobId);
      channelModuleMock.generateChannelsFile.mockResolvedValue(mockTempFile);
    });

    it('does nothing when another caller already started the queued job', async () => {
      jobModuleMock.addOrUpdateJob.mockResolvedValue(undefined);
      jobModuleMock.getJob.mockReturnValue(undefined);

      await downloadModule.doSingleChannelDownloadJob({ id: 'held-job' }, true);

      expect(mockDownloadExecutor.doDownload).not.toHaveBeenCalled();
    });

    it('should successfully execute channel downloads with default settings', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });

      await downloadModule.doSingleChannelDownloadJob();

      expect(jobModuleMock.addOrUpdateJob).toHaveBeenCalledWith(
        expect.objectContaining({
          jobType: 'Channel Downloads',
          status: '',
          output: '',
          id: '',
          data: {},
          action: expect.any(Function)
        }),
        false
      );
      expect(channelModuleMock.generateChannelsFile).toHaveBeenCalled();
      expect(YtdlpCommandBuilderMock.getBaseCommandArgs).toHaveBeenCalledWith('1080', false, null, null, null, false, { membersFilter: null });
      expect(mockDownloadExecutor.doDownload).toHaveBeenCalledWith(
        expect.arrayContaining([
          '--format', 'best[height<=1080]',
          '--output', '/mock/output/dir',
          '-a', mockTempFile,
          '--playlist-end', '3'
        ]),
        mockJobId,
        'Channel Downloads'
      );
      expect(mockDownloadExecutor.tempChannelsFile).toBe(mockTempFile);
    });

    it('should use effectiveQuality when provided', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      const jobData = { effectiveQuality: '720' };

      await downloadModule.doSingleChannelDownloadJob(jobData);

      expect(YtdlpCommandBuilderMock.getBaseCommandArgs).toHaveBeenCalledWith('720', false, null, null, null, false, { membersFilter: null });
    });

    it('should use override settings when provided', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      const jobData = {
        overrideSettings: {
          resolution: '720',
          videoCount: 10,
          allowRedownload: true
        }
      };

      await downloadModule.doSingleChannelDownloadJob(jobData);

      expect(YtdlpCommandBuilderMock.getBaseCommandArgs).toHaveBeenCalledWith('720', true, null, null, null, false, { membersFilter: null });
      expect(mockDownloadExecutor.doDownload).toHaveBeenCalledWith(
        expect.arrayContaining([
          '--playlist-end', '10'
        ]),
        mockJobId,
        'Channel Downloads'
      );
    });

    it('should prioritize effectiveQuality over override resolution', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      const jobData = {
        effectiveQuality: '480',
        overrideSettings: {
          resolution: '720'
        }
      };

      await downloadModule.doSingleChannelDownloadJob(jobData);

      expect(YtdlpCommandBuilderMock.getBaseCommandArgs).toHaveBeenCalledWith('480', false, null, null, null, false, { membersFilter: null });
    });

    it('should handle existing job id', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      const jobData = { id: 'existing-job-456' };

      await downloadModule.doSingleChannelDownloadJob(jobData, true);

      expect(jobModuleMock.addOrUpdateJob).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'existing-job-456',
          data: jobData
        }),
        true
      );
    });

    it('should handle errors and clean up temp file', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      const error = new Error('Channel generation failed');
      channelModuleMock.generateChannelsFile.mockRejectedValue(error);

      await downloadModule.doSingleChannelDownloadJob();

      expect(logger.error).toHaveBeenCalledWith({ err: error }, 'Error in channel downloads');
      expect(jobModuleMock.updateJob).toHaveBeenCalledWith(mockJobId, {
        status: 'Failed',
        output: 'Error: Channel generation failed'
      });
    });

    describe('when the channel list cannot be written because the disk is full', () => {
      const outOfSpaceText = `Out of disk space in the temporary folder (${require('os').tmpdir()}); free up space and try again`;

      beforeEach(() => {
        jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
        const error = new Error('ENOSPC: no space left on device, write');
        error.code = 'ENOSPC';
        channelModuleMock.generateChannelsFile.mockRejectedValue(error);
      });

      it('says the temporary folder is out of space in the job output', async () => {
        await downloadModule.doSingleChannelDownloadJob();

        expect(jobModuleMock.updateJob).toHaveBeenCalledWith(mockJobId, {
          status: 'Failed',
          output: `Error: ${outOfSpaceText}`
        });
      });

      it('gives its download run the same plain reason', async () => {
        const downloadRunTracker = require('../download/downloadRunTracker');
        jest.spyOn(downloadRunTracker, 'isActive').mockReturnValue(true);
        const recordSpy = jest.spyOn(downloadRunTracker, 'recordJobResult').mockReturnValue(true);

        await downloadModule.doSingleChannelDownloadJob({ runId: 'run-1' });

        expect(recordSpy).toHaveBeenCalledWith('run-1', mockJobId, {
          jobType: 'Channel Downloads',
          jobIssue: { status: 'Failed', reason: outOfSpaceText, byUser: false },
        });
      });
    });

    it('starts the next queued job after failing, so the queue does not stall', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      channelModuleMock.generateChannelsFile.mockRejectedValue(new Error('No valid channel URLs'));

      await downloadModule.doSingleChannelDownloadJob();

      expect(jobModuleMock.startNextJob).toHaveBeenCalled();
    });

    it('reports the failure to its download run so the sweep can finish', async () => {
      const downloadRunTracker = require('../download/downloadRunTracker');
      jest.spyOn(downloadRunTracker, 'isActive').mockReturnValue(true);
      const recordSpy = jest.spyOn(downloadRunTracker, 'recordJobResult').mockReturnValue(true);
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      channelModuleMock.generateChannelsFile.mockRejectedValue(new Error('No valid channel URLs'));

      await downloadModule.doSingleChannelDownloadJob({ runId: 'run-1' });

      expect(recordSpy).toHaveBeenCalledWith('run-1', mockJobId, {
        jobType: 'Channel Downloads',
        jobIssue: { status: 'Failed', reason: 'No valid channel URLs', byUser: false },
      });
    });

    it('should not execute download if job is not in progress', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'Queued' });

      await downloadModule.doSingleChannelDownloadJob();

      expect(channelModuleMock.generateChannelsFile).not.toHaveBeenCalled();
      expect(mockDownloadExecutor.doDownload).not.toHaveBeenCalled();
    });
  });

  describe('doGroupedChannelDownloads', () => {
    let jobModuleMock;

    beforeEach(() => {
      jobModuleMock = require('../jobModule');
      jobModuleMock.addOrUpdateJob.mockResolvedValue('job-123');
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      jobModuleMock.startNextJob = jest.fn();
      jobModuleMock.updateJob = jest.fn();
    });

    it('should create single job for all groups', async () => {
      const groups = [
        { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1' }] },
        { quality: '720', subFolder: 'custom', channels: [{ channel_id: 'UC2' }] }
      ];

      await downloadModule.doGroupedChannelDownloads({}, groups);

      expect(logger.info).toHaveBeenCalledWith({ groupCount: 2 }, 'Processing channel download groups in a single job');
      expect(jobModuleMock.addOrUpdateJob).toHaveBeenCalledTimes(1);
      expect(jobModuleMock.addOrUpdateJob).toHaveBeenCalledWith(
        expect.objectContaining({
          jobType: 'Channel Downloads - 2 group(s)',
          data: expect.objectContaining({
            groups,
            totalGroups: 2
          })
        }),
        false
      );
    });

    it('should process all groups sequentially', async () => {
      const groups = [
        { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1' }] },
        { quality: '720', subFolder: 'custom', channels: [{ channel_id: 'UC2' }] }
      ];
      const executeSpy = jest.spyOn(downloadModule, 'executeGroupDownload').mockResolvedValue();

      await downloadModule.doGroupedChannelDownloads({}, groups);

      expect(executeSpy).toHaveBeenCalledTimes(2);
      expect(executeSpy).toHaveBeenNthCalledWith(1,
        groups[0],
        'job-123',
        'Channel Downloads - Group 1/2 (1080p)',
        {},
        true
      );
      expect(executeSpy).toHaveBeenNthCalledWith(2,
        groups[1],
        'job-123',
        'Channel Downloads - Group 2/2 (720p, custom)',
        {},
        true
      );
    });

    it('should preserve jobData when executing groups', async () => {
      const groups = [
        { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1' }] }
      ];
      const jobData = { overrideSettings: { videoCount: 5 } };
      const executeSpy = jest.spyOn(downloadModule, 'executeGroupDownload').mockResolvedValue();

      await downloadModule.doGroupedChannelDownloads(jobData, groups);

      expect(executeSpy).toHaveBeenCalledWith(
        groups[0],
        'job-123',
        'Channel Downloads - Group 1/1 (1080p)',
        jobData,
        true
      );
    });

    it('should stop processing groups on error', async () => {
      const groups = [
        { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1' }] },
        { quality: '720', subFolder: null, channels: [{ channel_id: 'UC2' }] },
        { quality: '480', subFolder: null, channels: [{ channel_id: 'UC3' }] }
      ];
      const error = new Error('Download failed');
      const executeSpy = jest.spyOn(downloadModule, 'executeGroupDownload')
        .mockResolvedValueOnce()
        .mockRejectedValueOnce(error);

      await downloadModule.doGroupedChannelDownloads({}, groups);

      expect(executeSpy).toHaveBeenCalledTimes(2);
      expect(jobModuleMock.updateJob).toHaveBeenCalledWith('job-123', {
        status: 'Error',
        output: 'Error in Group 2/3 (720p): Download failed'
      });
    });

    describe('when a group cannot start because the disk is full', () => {
      const groups = [
        { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1' }] },
        { quality: '720', subFolder: null, channels: [{ channel_id: 'UC2' }] }
      ];
      const outOfSpaceText = `Out of disk space in the temporary folder (${require('os').tmpdir()}); free up space and try again`;

      beforeEach(() => {
        jobModuleMock.getJob.mockReturnValue({ status: 'In Progress', data: { videos: [] } });
        const error = new Error('ENOSPC: no space left on device, write');
        error.code = 'ENOSPC';
        jest.spyOn(downloadModule, 'executeGroupDownload').mockRejectedValue(error);
      });

      it('says the temporary folder is out of space in the job output', async () => {
        await downloadModule.doGroupedChannelDownloads({}, groups);

        expect(jobModuleMock.updateJob).toHaveBeenCalledWith('job-123', {
          status: 'Error',
          output: `Error in Group 1/2 (1080p): ${outOfSpaceText}`
        });
      });

      it('gives its download run the same plain reason for the stopped group', async () => {
        const downloadRunTracker = require('../download/downloadRunTracker');
        jest.spyOn(downloadRunTracker, 'isActive').mockReturnValue(true);
        const recordSpy = jest.spyOn(downloadRunTracker, 'recordJobResult').mockReturnValue(true);

        await downloadModule.doGroupedChannelDownloads({ runId: 'run-x' }, groups);

        expect(recordSpy).toHaveBeenCalledWith('run-x', 'job-123', expect.objectContaining({
          stoppedGroup: { group: 'Group 1/2 (1080p)', reason: outOfSpaceText, terminated: false },
        }));
      });
    });

    describe('when a group finishes with Error status', () => {
      const groups = [
        { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1' }] },
        { quality: '720', subFolder: null, channels: [{ channel_id: 'UC2' }] }
      ];
      let executeSpy;

      beforeEach(() => {
        const job = { status: 'In Progress', data: { videos: [] } };
        jobModuleMock.getJob.mockReturnValue(job);
        executeSpy = jest.spyOn(downloadModule, 'executeGroupDownload').mockImplementation(async () => {
          job.status = 'Error';
          job.output = 'Output directory is not accessible: EACCES';
        });
      });

      it('skips the remaining groups', async () => {
        await downloadModule.doGroupedChannelDownloads({}, groups);

        expect(executeSpy).toHaveBeenCalledTimes(1);
      });

      it('does not overwrite the Error status with Complete', async () => {
        await downloadModule.doGroupedChannelDownloads({}, groups);

        expect(jobModuleMock.updateJob).not.toHaveBeenCalledWith('job-123', { status: 'Complete' });
      });

      it('starts the next queued job', async () => {
        await downloadModule.doGroupedChannelDownloads({}, groups);

        expect(jobModuleMock.startNextJob).toHaveBeenCalled();
      });

      it('tells the run tracker which group stopped the job', async () => {
        const downloadRunTracker = require('../download/downloadRunTracker');
        jest.spyOn(downloadRunTracker, 'isActive').mockReturnValue(true);
        const recordSpy = jest.spyOn(downloadRunTracker, 'recordJobResult').mockReturnValue(true);

        await downloadModule.doGroupedChannelDownloads({ runId: 'run-x' }, groups);

        expect(recordSpy).toHaveBeenCalledWith('run-x', 'job-123', expect.objectContaining({
          stoppedGroup: {
            group: 'Group 1/2 (1080p)',
            reason: 'Output directory is not accessible: EACCES',
            terminated: false,
          },
        }));
      });

      it('puts the failure reason in the final message', async () => {
        const MessageEmitter = require('../messageEmitter');

        await downloadModule.doGroupedChannelDownloads({}, groups);

        const finalCall = MessageEmitter.emitMessage.mock.calls.find((call) => call[4] && call[4].finalSummary);
        expect(finalCall[4].text).toBe(
          'Download failed in Group 1/2 (1080p): Output directory is not accessible: EACCES. 0 downloaded'
        );
      });

      it('notifies even though nothing downloaded', async () => {
        const notificationModule = require('../notificationModule');
        const notifySpy = jest.spyOn(notificationModule, 'sendDownloadNotification').mockResolvedValue();

        await downloadModule.doGroupedChannelDownloads({}, groups);

        expect(notifySpy).toHaveBeenCalledWith(expect.objectContaining({
          finalSummary: expect.objectContaining({
            stoppedGroups: [expect.objectContaining({ group: 'Group 1/2 (1080p)', terminated: false })],
          }),
        }));
      });
    });

    describe('when a group exits without finishing', () => {
      const groups = [
        { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1' }] },
        { quality: '720', subFolder: null, channels: [{ channel_id: 'UC2' }] }
      ];
      const reason = 'Group 1/2 (1080p) did not finish: yt-dlp exited with code 1';
      let executeSpy;

      beforeEach(() => {
        const job = { status: 'In Progress', data: { videos: [] } };
        jobModuleMock.getJob.mockReturnValue(job);
        executeSpy = jest.spyOn(downloadModule, 'executeGroupDownload')
          .mockImplementationOnce(async () => {
            job.data.unexplainedExits = ['yt-dlp exited with code 1'];
          })
          .mockResolvedValue();
      });

      it('still runs the remaining groups', async () => {
        await downloadModule.doGroupedChannelDownloads({}, groups);

        expect(executeSpy).toHaveBeenCalledTimes(2);
      });

      it('completes the job with warnings and notes which group', async () => {
        await downloadModule.doGroupedChannelDownloads({}, groups);

        expect(jobModuleMock.updateJob).toHaveBeenCalledWith('job-123', {
          status: 'Complete with Warnings',
          notes: reason,
        });
      });

      it('says so in the final message and notifies', async () => {
        const MessageEmitter = require('../messageEmitter');
        const notificationModule = require('../notificationModule');
        const notifySpy = jest.spyOn(notificationModule, 'sendDownloadNotification').mockResolvedValue();

        await downloadModule.doGroupedChannelDownloads({}, groups);

        const finalCall = MessageEmitter.emitMessage.mock.calls.find((call) => call[4] && call[4].finalSummary);
        expect(finalCall[4]).toMatchObject({
          text: `Download completed: 0 downloaded across 2 groups. ${reason}`,
          warning: true,
          progress: { state: 'warning' },
        });
        expect(notifySpy).toHaveBeenCalledWith(expect.objectContaining({
          finalSummary: expect.objectContaining({
            jobIssues: [{ status: 'Error', reason, byUser: false }],
          }),
        }));
      });

      it('hands the issue to the run tracker', async () => {
        const downloadRunTracker = require('../download/downloadRunTracker');
        jest.spyOn(downloadRunTracker, 'isActive').mockReturnValue(true);
        const recordSpy = jest.spyOn(downloadRunTracker, 'recordJobResult').mockReturnValue(true);

        await downloadModule.doGroupedChannelDownloads({ runId: 'run-x' }, groups);

        expect(recordSpy).toHaveBeenCalledWith('run-x', 'job-123', expect.objectContaining({
          jobIssue: { status: 'Error', reason, byUser: false },
        }));
      });
    });

    it('leaves the videos a failed group looked at out of the message the alert shows', async () => {
      const MessageEmitter = require('../messageEmitter');
      const job = { status: 'In Progress', data: { videos: [], cumulativeSkipped: 9 } };
      jobModuleMock.getJob.mockReturnValue(job);
      jest.spyOn(downloadModule, 'executeGroupDownload').mockImplementation(async () => {
        job.status = 'Error';
        job.output = 'Bot detection encountered';
      });

      await downloadModule.doGroupedChannelDownloads({}, [
        { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1' }] },
      ]);

      const finalCall = MessageEmitter.emitMessage.mock.calls.find((call) => call[4] && call[4].finalSummary);
      expect(finalCall[4].text).toBe('Download failed in Group 1/1 (1080p): Bot detection encountered. 0 downloaded');
    });

    describe('when the user terminates the last group', () => {
      const groups = [
        { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1' }] }
      ];

      beforeEach(() => {
        const job = { status: 'In Progress', data: { videos: [] } };
        jobModuleMock.getJob.mockReturnValue(job);
        jest.spyOn(downloadModule, 'executeGroupDownload').mockImplementation(async () => {
          job.status = 'Terminated';
          job.output = '0 videos completed before termination';
          job.notes = 'User requested termination';
        });
      });

      it('keeps the Terminated status instead of stamping Complete', async () => {
        await downloadModule.doGroupedChannelDownloads({}, groups);

        expect(jobModuleMock.updateJob).not.toHaveBeenCalledWith('job-123', { status: 'Complete' });
      });

      it('reports the termination and its reason', async () => {
        const MessageEmitter = require('../messageEmitter');

        await downloadModule.doGroupedChannelDownloads({}, groups);

        const finalCall = MessageEmitter.emitMessage.mock.calls.find((call) => call[4] && call[4].finalSummary);
        expect(finalCall[4]).toMatchObject({
          text: 'Download terminated in Group 1/1 (1080p): User requested termination. 0 downloaded',
          progress: { state: 'terminated' },
        });
      });

      it('does not notify for the termination alone', async () => {
        const notificationModule = require('../notificationModule');
        const notifySpy = jest.spyOn(notificationModule, 'sendDownloadNotification').mockResolvedValue();

        await downloadModule.doGroupedChannelDownloads({}, groups);

        expect(notifySpy).not.toHaveBeenCalled();
      });

      it('starts the next queued job', async () => {
        await downloadModule.doGroupedChannelDownloads({}, groups);

        expect(jobModuleMock.startNextJob).toHaveBeenCalled();
      });
    });

    it('starts the next queued job after a group throws', async () => {
      const groups = [
        { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1' }] }
      ];
      jest.spyOn(downloadModule, 'executeGroupDownload').mockRejectedValueOnce(new Error('boom'));

      await downloadModule.doGroupedChannelDownloads({}, groups);

      expect(jobModuleMock.startNextJob).toHaveBeenCalled();
    });

    it('should refresh Plex libraries for each group subfolder after all groups complete', async () => {
      const groups = [
        { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1' }] }
      ];
      const plexModuleMock = require('../plexModule');
      plexModuleMock.refreshLibrariesForSubfolders = jest.fn().mockReturnValue(Promise.resolve());
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress', data: { videos: [{ youtubeId: 'vid00000001' }] } });

      await downloadModule.doGroupedChannelDownloads({}, groups);

      expect(plexModuleMock.refreshLibrariesForSubfolders).toHaveBeenCalledWith([null]);
      expect(jobModuleMock.startNextJob).toHaveBeenCalled();
    });

    it('should pass all group subfolders to refreshLibrariesForSubfolders', async () => {
      const groups = [
        { quality: '1080', subFolder: 'kids', channels: [{ channel_id: 'UC1' }] },
        { quality: '720', subFolder: 'music', channels: [{ channel_id: 'UC2' }] },
      ];
      const plexModuleMock = require('../plexModule');
      plexModuleMock.refreshLibrariesForSubfolders = jest.fn().mockReturnValue(Promise.resolve());
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress', data: { videos: [{ youtubeId: 'vid00000001' }] } });

      await downloadModule.doGroupedChannelDownloads({}, groups);

      expect(plexModuleMock.refreshLibrariesForSubfolders).toHaveBeenCalledTimes(1);
      expect(plexModuleMock.refreshLibrariesForSubfolders).toHaveBeenCalledWith(['kids', 'music']);
    });

    it('refreshes Jellyfin and Emby once after all groups when the job downloaded videos', async () => {
      const groups = [
        { quality: '1080', subFolder: 'kids', channels: [{ channel_id: 'UC1' }] },
        { quality: '720', subFolder: 'music', channels: [{ channel_id: 'UC2' }] },
      ];
      jest.spyOn(downloadModule, 'executeGroupDownload').mockResolvedValue();
      jobModuleMock.getJob.mockReturnValue({
        status: 'In Progress',
        data: { videos: [{ youtubeId: 'vid00000001' }, { youtubeId: 'vid00000002' }] }
      });
      const libraryRefresh = require('../mediaServers/libraryRefresh');

      await downloadModule.doGroupedChannelDownloads({}, groups);

      expect(libraryRefresh.refreshAfterDownload).toHaveBeenCalledTimes(1);
    });

    it('skips every media server refresh when no group downloaded anything', async () => {
      const groups = [
        { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1' }] }
      ];
      jest.spyOn(downloadModule, 'executeGroupDownload').mockResolvedValue();
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress', data: { videos: [] } });
      const libraryRefresh = require('../mediaServers/libraryRefresh');
      const plexModuleMock = require('../plexModule');
      plexModuleMock.refreshLibrariesForSubfolders = jest.fn().mockReturnValue(Promise.resolve());

      await downloadModule.doGroupedChannelDownloads({}, groups);

      expect(plexModuleMock.refreshLibrariesForSubfolders).not.toHaveBeenCalled();
      expect(libraryRefresh.refreshAfterDownload).not.toHaveBeenCalled();
      expect(jobModuleMock.startNextJob).toHaveBeenCalled();
    });

    it('should hand accumulated diagnoses to the run tracker on completion', async () => {
      const groups = [
        { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1' }] }
      ];
      const diagnoses = [{ key: 'http-403-cookies-enabled', title: 't', message: 'm', count: 1 }];
      jest.spyOn(downloadModule, 'executeGroupDownload').mockResolvedValue();
      jobModuleMock.getJob.mockReturnValue({
        status: 'In Progress',
        data: {
          videos: [],
          failedVideos: [{ youtubeId: 'failvid0001', error: 'HTTP Error 403: Forbidden' }],
          diagnoses,
          cumulativeSkipped: 0
        }
      });
      const downloadRunTracker = require('../download/downloadRunTracker');
      jest.spyOn(downloadRunTracker, 'isActive').mockReturnValue(true);
      const recordSpy = jest.spyOn(downloadRunTracker, 'recordJobResult').mockReturnValue(true);
      const plexModuleMock = require('../plexModule');
      plexModuleMock.refreshLibrariesForSubfolders = jest.fn().mockReturnValue(Promise.resolve());

      await downloadModule.doGroupedChannelDownloads({ runId: 'run-x' }, groups);

      expect(recordSpy).toHaveBeenCalledWith('run-x', 'job-123', expect.objectContaining({
        diagnoses,
        totalFailed: 1
      }));
    });

    it('should stop processing groups if job is terminated', async () => {
      const groups = [
        { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1' }] },
        { quality: '720', subFolder: null, channels: [{ channel_id: 'UC2' }] },
        { quality: '480', subFolder: null, channels: [{ channel_id: 'UC3' }] }
      ];
      const plexModuleMock = require('../plexModule');
      plexModuleMock.refreshLibrariesForSubfolders = jest.fn().mockReturnValue(Promise.resolve());

      // Mock executeGroupDownload to simulate the first group completing
      const executeSpy = jest.spyOn(downloadModule, 'executeGroupDownload').mockResolvedValue();

      // First call to getJob returns 'In Progress', second call returns 'Terminated'
      jobModuleMock.getJob
        .mockReturnValueOnce({ status: 'In Progress' }) // Initial check
        .mockReturnValueOnce({ status: 'In Progress' }) // First iteration check
        .mockReturnValueOnce({ status: 'In Progress' }) // Post-group failure check
        .mockReturnValueOnce({ status: 'Terminated' }); // Second iteration check (after group 1 completes)

      await downloadModule.doGroupedChannelDownloads({}, groups);

      // Should only execute first group, then stop when it detects termination
      expect(executeSpy).toHaveBeenCalledTimes(1);
    });

    it('still wraps up a job terminated between groups', async () => {
      const groups = [
        { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1' }] },
        { quality: '720', subFolder: null, channels: [{ channel_id: 'UC2' }] }
      ];
      jest.spyOn(downloadModule, 'executeGroupDownload').mockResolvedValue();
      const job = { status: 'In Progress', data: { videos: [] } };
      jobModuleMock.getJob.mockReturnValue(job);
      jobModuleMock.getJob
        .mockReturnValueOnce(job) // Initial check
        .mockReturnValueOnce(job) // First iteration check
        .mockReturnValueOnce(job) // Post-group check
        .mockReturnValue({ ...job, status: 'Terminated', notes: 'User requested termination' });

      await downloadModule.doGroupedChannelDownloads({}, groups);

      expect(jobModuleMock.startNextJob).toHaveBeenCalled();
    });
  });

  describe('executeGroupDownload', () => {
    const mockJobId = 'job-123';
    let YtdlpCommandBuilderMock;

    beforeEach(() => {
      YtdlpCommandBuilderMock = require('../download/ytdlpCommandBuilder');
    });

    it('passes the fresh-denial filter of the cookies to yt-dlp on a scheduled run', async () => {
      const membersAccess = require('../membersAccess');
      membersAccess.buildDownloadFilter.mockResolvedValueOnce('id!~=\'^(?:aaaaaaaaaaa)$\'');
      const group = { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1', auto_download_enabled_tabs: 'video' }] };

      await downloadModule.executeGroupDownload(group, mockJobId, 'Channel Downloads - Group 1/1 (1080p)', {}, true);

      expect(membersAccess.buildDownloadFilter).toHaveBeenCalledWith({ cookiesEnabled: true });
      expect(YtdlpCommandBuilderMock.getBaseCommandArgs).toHaveBeenCalledWith(
        '1080', false, null, undefined, null, false, { membersFilter: 'id!~=\'^(?:aaaaaaaaaaa)$\'' }
      );
    });

    it('keeps members-only videos out of a scheduled run without cookies', async () => {
      const membersAccess = require('../membersAccess');
      const configModule = require('../configModule');
      configModule.getCookiesPath.mockReturnValueOnce(null);
      const group = { quality: '1080', subFolder: null, channels: [{ channel_id: 'UC1', auto_download_enabled_tabs: 'video' }] };

      await downloadModule.executeGroupDownload(group, mockJobId, 'Channel Downloads - Group 1/1 (1080p)', {}, true);

      expect(membersAccess.buildDownloadFilter).toHaveBeenCalledWith({ cookiesEnabled: false });
      expect(YtdlpCommandBuilderMock.getBaseCommandArgs).toHaveBeenCalledWith(
        '1080', false, null, undefined, null, false, { membersFilter: 'availability!=subscriber_only' }
      );
    });

    it('should generate channels file from group channels', async () => {
      const group = {
        quality: '1080',
        subFolder: null,
        channels: [
          {
            channel_id: 'UC123',
            auto_download_enabled_tabs: 'video,short'
          },
          {
            channel_id: 'UC456',
            auto_download_enabled_tabs: 'livestream'
          }
        ]
      };

      await downloadModule.executeGroupDownload(group, mockJobId, 'Channel Downloads - Group 1/1 (1080p)', {}, true);

      expect(fsPromises.writeFile).toHaveBeenCalledWith(
        expect.stringMatching(/channels-group-/),
        'https://youtube.com/channel/UC123/videos\nhttps://youtube.com/channel/UC123/shorts\nhttps://youtube.com/channel/UC456/streams'
      );
    });

    it('should pass quality without subfolder to YtdlpCommandBuilder', async () => {
      const group = {
        quality: '480',
        subFolder: 'lowres',
        channels: [
          {
            channel_id: 'UC789',
            auto_download_enabled_tabs: 'video'
          }
        ]
      };
      const jobData = { overrideSettings: { videoCount: 5 } };

      await downloadModule.executeGroupDownload(group, mockJobId, 'Channel Downloads - Group 1/1 (480p, lowres)', jobData, true);

      // Subfolder should NOT be passed to download - post-processing handles subfolder routing
      expect(YtdlpCommandBuilderMock.getBaseCommandArgs).toHaveBeenCalledWith('480', false, null, undefined, null, false, { membersFilter: null });
      expect(mockDownloadExecutor.doDownload).toHaveBeenCalledWith(
        expect.arrayContaining([
          '--playlist-end', '5'
        ]),
        mockJobId,
        'Channel Downloads - Group 1/1 (480p, lowres)',
        0,
        null,
        false,
        true,
        { skipVideoFolder: false }
      );
    });

    it('should handle allowRedownload override', async () => {
      const group = {
        quality: '1080',
        subFolder: null,
        channels: [
          {
            channel_id: 'UC123',
            auto_download_enabled_tabs: 'video'
          }
        ]
      };
      const jobData = { overrideSettings: { allowRedownload: true } };

      await downloadModule.executeGroupDownload(group, mockJobId, 'Channel Downloads - Group 1/1 (1080p)', jobData, true);

      // Subfolder should NOT be passed - post-processing handles it
      expect(YtdlpCommandBuilderMock.getBaseCommandArgs).toHaveBeenCalledWith('1080', true, null, undefined, null, false, { membersFilter: null });
    });

    it('should pass filterConfig to YtdlpCommandBuilder when group has filters', async () => {
      const mockFilterConfig = {
        minDuration: 300,
        maxDuration: 3600,
        titleFilterRegex: 'test.*',
        hasGroupingCriteria: jest.fn().mockReturnValue(true)
      };
      const group = {
        quality: '1080',
        subFolder: null,
        filterConfig: mockFilterConfig,
        channels: [
          {
            channel_id: 'UC123',
            auto_download_enabled_tabs: 'video'
          }
        ]
      };

      await downloadModule.executeGroupDownload(group, mockJobId, 'Channel Downloads - Group 1/1 (1080p)', {}, true);

      // Verify filterConfig is passed as the 4th parameter, audioFormat is null when not in filterConfig
      expect(YtdlpCommandBuilderMock.getBaseCommandArgs).toHaveBeenCalledWith('1080', false, null, mockFilterConfig, null, false, { membersFilter: null });
    });

    it('should pass skipJobTransition flag to doDownload', async () => {
      const group = {
        quality: '720',
        subFolder: null,
        channels: [{ channel_id: 'UC123', auto_download_enabled_tabs: 'video' }]
      };

      await downloadModule.executeGroupDownload(group, mockJobId, 'Channel Downloads - Group 1/2 (720p)', {}, true);

      expect(mockDownloadExecutor.doDownload).toHaveBeenCalledWith(
        expect.any(Array),
        mockJobId,
        'Channel Downloads - Group 1/2 (720p)',
        0,
        null,
        false,
        true, // skipJobTransition
        { skipVideoFolder: false }
      );
    });

    it('should clean up temp file and rethrow on error', async () => {
      const error = new Error('Write failed');
      fsPromises.writeFile.mockRejectedValue(error);

      const group = {
        quality: '1080',
        subFolder: null,
        channels: [{ channel_id: 'UC123', auto_download_enabled_tabs: 'video' }]
      };

      await expect(
        downloadModule.executeGroupDownload(group, mockJobId, 'Channel Downloads - Group 1/1 (1080p)', {}, true)
      ).rejects.toThrow('Write failed');

      expect(fsPromises.unlink).toHaveBeenCalled();
    });
  });

  describe('enqueueAutoRetryJob', () => {
    let ChannelVideoMock;
    let doSpecificDownloadsSpy;
    const retryVideo = {
      youtubeId: 'abc123def45',
      url: 'https://www.youtube.com/watch?v=abc123def45',
    };

    beforeEach(() => {
      ChannelVideoMock = require('../../models/channelvideo');
      ChannelVideoMock.findAll.mockResolvedValue([]);
      doSpecificDownloadsSpy = jest
        .spyOn(downloadModule, 'doSpecificDownloads')
        .mockResolvedValue({ jobId: 'retry-job-1', acceptedIds: [retryVideo.youtubeId] });
    });

    it('enqueues a URL-list job with the auto-retry label, attempt counter, and run id', async () => {
      const links = await downloadModule.enqueueAutoRetryJob({
        retryVideos: [retryVideo],
        autoRetryAttempt: 1,
        runId: 'run-1',
        sourceJobData: { overrideSettings: { resolution: '720' } },
      });

      expect(links).toEqual({ abc123def45: 'retry-job-1' });
      expect(doSpecificDownloadsSpy).toHaveBeenCalledWith({
        body: expect.objectContaining({
          urls: ['https://www.youtube.com/watch?v=abc123def45'],
          overrideSettings: { resolution: '720' },
          jobLabel: 'Auto-retry: 1 video',
          autoRetryAttempt: 1,
          runId: 'run-1',
        }),
      }, false, { includeJobId: true });
    });

    it('marks cookie-specific retries as anonymous', async () => {
      await downloadModule.enqueueAutoRetryJob({
        retryVideos: [{
          ...retryVideo,
          anonymousRetry: true,
        }],
        autoRetryAttempt: 1,
        runId: 'run-cookie',
        sourceJobData: {},
      });

      expect(doSpecificDownloadsSpy).toHaveBeenCalledWith({
        body: expect.objectContaining({
          urls: ['https://www.youtube.com/watch?v=abc123def45'],
          anonymousRetry: true,
          autoRetryAttempt: 1,
          runId: 'run-cookie',
        }),
      }, false, { includeJobId: true });
    });

    it.each([
      ['an External API request', { jobLabel: 'Manually Added Urls (external request)' }],
      ['a retry of one', { jobLabel: 'Auto-retry: 1 video', externalRequest: true }],
    ])('marks the retry of %s as an External API request', async (_name, sourceJobData) => {
      await downloadModule.enqueueAutoRetryJob({ retryVideos: [retryVideo], autoRetryAttempt: 1, sourceJobData });

      expect(doSpecificDownloadsSpy.mock.calls[0][0].body.externalRequest).toBe(true);
    });

    it.each([
      ['a Sonarr/Radarr grab', 'Manually Added Urls (Sonarr/Radarr grab)'],
      ['a retry of one', 'Auto-retry: 1 video (Sonarr/Radarr grab)'],
    ])('names the retry of %s after the grab', async (_name, jobLabel) => {
      await downloadModule.enqueueAutoRetryJob({
        retryVideos: [retryVideo], autoRetryAttempt: 1, sourceJobData: { jobLabel },
      });

      expect(doSpecificDownloadsSpy.mock.calls[0][0].body.jobLabel).toBe('Auto-retry: 1 video (Sonarr/Radarr grab)');
    });

    it('keeps the retry of a quiet blocked grab quiet', async () => {
      await downloadModule.enqueueAutoRetryJob({
        retryVideos: [retryVideo], autoRetryAttempt: 1, sourceJobData: { quietBlockedFailure: true },
      });

      expect(doSpecificDownloadsSpy.mock.calls[0][0].body.quietBlockedFailure).toBe(true);
    });

    it('leaves the quiet flag off the retry of any other job', async () => {
      await downloadModule.enqueueAutoRetryJob({ retryVideos: [retryVideo], autoRetryAttempt: 1, sourceJobData: {} });

      expect(doSpecificDownloadsSpy.mock.calls[0][0].body).not.toHaveProperty('quietBlockedFailure');
    });

    it('leaves the retry of a manual download with the plain label', async () => {
      await downloadModule.enqueueAutoRetryJob({
        retryVideos: [retryVideo], autoRetryAttempt: 1, sourceJobData: { jobLabel: 'Manually Added Urls' },
      });

      expect(doSpecificDownloadsSpy.mock.calls[0][0].body.jobLabel).toBe('Auto-retry: 1 video');
    });

    it('splits mixed authenticated and anonymous retries into separate jobs', async () => {
      const anonymousVideo = {
        youtubeId: 'zzz999xxx11',
        url: 'https://www.youtube.com/watch?v=zzz999xxx11',
        anonymousRetry: true,
      };

      await downloadModule.enqueueAutoRetryJob({
        retryVideos: [
          { ...retryVideo, anonymousRetry: false },
          anonymousVideo,
        ],
        autoRetryAttempt: 1,
        runId: 'run-mixed',
        sourceJobData: {},
      });

      expect(doSpecificDownloadsSpy).toHaveBeenCalledTimes(2);

      const bodies = doSpecificDownloadsSpy.mock.calls.map(([{ body }]) => body);

      expect(bodies).toEqual(expect.arrayContaining([
        expect.objectContaining({
          urls: ['https://www.youtube.com/watch?v=abc123def45'],
          jobLabel: 'Auto-retry: 1 video',
          anonymousRetry: false,
          autoRetryAttempt: 1,
          runId: 'run-mixed',
        }),
        expect.objectContaining({
          urls: ['https://www.youtube.com/watch?v=zzz999xxx11'],
          jobLabel: 'Auto-retry: 1 video (no cookies)',
          anonymousRetry: true,
          autoRetryAttempt: 1,
          runId: 'run-mixed',
        }),
      ]));
    });

    it('retains the successful handoff when the other retry group fails', async () => {
      doSpecificDownloadsSpy.mockRejectedValueOnce(new Error('queue unavailable'))
        .mockResolvedValueOnce({ jobId: 'anonymous-job', acceptedIds: ['zzz999xxx11'] });
      const links = await downloadModule.enqueueAutoRetryJob({
        retryVideos: [retryVideo, { youtubeId: 'zzz999xxx11', url: 'https://youtu.be/zzz999xxx11', anonymousRetry: true }],
        autoRetryAttempt: 1, sourceJobData: {},
      });
      expect(links).toEqual({ zzz999xxx11: 'anonymous-job' });
    });

    it('does not claim a handoff when video admission was refused', async () => {
      doSpecificDownloadsSpy.mockResolvedValue({ queued: 0, acceptedIds: [], alreadyActiveIds: [retryVideo.youtubeId] });
      await expect(downloadModule.enqueueAutoRetryJob({ retryVideos: [retryVideo], autoRetryAttempt: 1 }))
        .resolves.toEqual({});
    });

    it('resolves owning channels for unmapped videos and passes channelId when unique', async () => {
      ChannelVideoMock.findAll.mockResolvedValue([
        { youtube_id: 'abc123def45', channel_id: 'UC-owner' },
      ]);

      await downloadModule.enqueueAutoRetryJob({
        retryVideos: [retryVideo],
        autoRetryAttempt: 1,
        runId: null,
        sourceJobData: {},
      });

      expect(ChannelVideoMock.findAll).toHaveBeenCalledWith({
        where: { youtube_id: ['abc123def45'] },
        attributes: ['youtube_id', 'channel_id'],
      });
      const { body } = doSpecificDownloadsSpy.mock.calls[0][0];
      expect(body.channelId).toBe('UC-owner');
      expect(body.ownerChannelMap).toEqual({ abc123def45: 'UC-owner' });
      expect(body.runId).toBeUndefined();
    });

    it('omits channelId when the failed videos span multiple channels', async () => {
      const second = { youtubeId: 'zzz999xxx11', url: 'https://www.youtube.com/watch?v=zzz999xxx11' };
      ChannelVideoMock.findAll.mockResolvedValue([
        { youtube_id: 'abc123def45', channel_id: 'UC-one' },
        { youtube_id: 'zzz999xxx11', channel_id: 'UC-two' },
      ]);

      await downloadModule.enqueueAutoRetryJob({
        retryVideos: [retryVideo, second],
        autoRetryAttempt: 1,
        runId: null,
        sourceJobData: {},
      });

      const { body } = doSpecificDownloadsSpy.mock.calls[0][0];
      expect(body.channelId).toBeUndefined();
      expect(body.ownerChannelMap).toEqual({
        abc123def45: 'UC-one',
        zzz999xxx11: 'UC-two',
      });
    });

    it('prefers the source job channel id and owner map over lookups', async () => {
      await downloadModule.enqueueAutoRetryJob({
        retryVideos: [retryVideo],
        autoRetryAttempt: 2,
        runId: null,
        sourceJobData: {
          channelId: 'UC-source',
          ownerChannelMap: { abc123def45: 'UC-mapped' },
          effectiveQuality: '1440',
        },
      });

      expect(ChannelVideoMock.findAll).not.toHaveBeenCalled();
      const { body } = doSpecificDownloadsSpy.mock.calls[0][0];
      expect(body.channelId).toBe('UC-source');
      expect(body.ownerChannelMap).toEqual({ abc123def45: 'UC-mapped' });
      expect(body.effectiveQuality).toBe('1440');
      expect(body.autoRetryAttempt).toBe(2);
    });

    it('still enqueues with global settings when the channel lookup fails', async () => {
      ChannelVideoMock.findAll.mockRejectedValue(new Error('db down'));

      await downloadModule.enqueueAutoRetryJob({
        retryVideos: [retryVideo],
        autoRetryAttempt: 1,
        runId: null,
        sourceJobData: {},
      });

      expect(logger.warn).toHaveBeenCalledWith(
        { err: expect.any(Error) },
        'Could not resolve owning channels for auto-retry; falling back to global settings'
      );
      const { body } = doSpecificDownloadsSpy.mock.calls[0][0];
      expect(body.channelId).toBeUndefined();
      expect(body.urls).toEqual(['https://www.youtube.com/watch?v=abc123def45']);
    });

    it('does nothing when there are no retry videos', async () => {
      await downloadModule.enqueueAutoRetryJob({
        retryVideos: [],
        autoRetryAttempt: 1,
        runId: null,
        sourceJobData: {},
      });

      expect(doSpecificDownloadsSpy).not.toHaveBeenCalled();
    });

    test('propagates structurePerVideo from the source job', async () => {
      await downloadModule.enqueueAutoRetryJob({
        retryVideos: [{ youtubeId: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ' }],
        autoRetryAttempt: 1,
        runId: null,
        sourceJobData: { structurePerVideo: true },
      });
      const { body } = doSpecificDownloadsSpy.mock.calls[0][0];
      expect(body.structurePerVideo).toBe(true);
    });
  });

  describe('doGroupedManualDownloads', () => {
    let manualDownloadGrouper;
    let downloadRunTracker;
    let videoValidationModule;
    let doSpecificDownloadsSpy;
    let buildGroupsSpy;
    let startRunSpy;
    let sealSpy;

    beforeEach(() => {
      // Re-require after the outer beforeEach's jest.resetModules(): these
      // singletons are unmocked, so a stale describe-scope reference would
      // point at a different instance than the one the late-required
      // production code resolves within this test.
      manualDownloadGrouper = require('../manualDownloadGrouper');
      downloadRunTracker = require('../download/downloadRunTracker');
      videoValidationModule = require('../videoValidationModule');
      doSpecificDownloadsSpy = jest
        .spyOn(downloadModule, 'doSpecificDownloads')
        .mockImplementation(async (data) => ({ queued: (data.body || data).urls.length, acceptedIds: [], alreadyActiveIds: [] }));
      buildGroupsSpy = jest.spyOn(manualDownloadGrouper, 'buildGroups');
      startRunSpy = jest.spyOn(downloadRunTracker, 'startRun').mockReturnValue('run-test');
      sealSpy = jest.spyOn(downloadRunTracker, 'seal').mockImplementation(() => {});
    });

    afterEach(() => {
      doSpecificDownloadsSpy.mockRestore();
      buildGroupsSpy.mockRestore();
      startRunSpy.mockRestore();
      sealSpy.mockRestore();
    });

    test('delegates unchanged when a channelId is provided (channel-page flow)', async () => {
      const req = { body: { urls: ['u1'], channelId: 'UCx' } };
      await downloadModule.doGroupedManualDownloads(req);
      expect(buildGroupsSpy).not.toHaveBeenCalled();
      expect(doSpecificDownloadsSpy).toHaveBeenCalledWith(req);
    });

    test('single group spawns one per-video-structure job with resolved settings', async () => {
      buildGroupsSpy.mockResolvedValue([
        { resolution: '720', audioFormat: 'mp3_only', urls: ['u1', 'u2'] },
      ]);
      await downloadModule.doGroupedManualDownloads({
        body: {
          urls: ['u1', 'u2'],
          overrideSettings: { allowRedownload: true, subfolder: 'Kids', skipVideoFolder: false },
          videoChannelMap: { abcdefghijk: 'UCx' },
          initiatedBy: { type: 'api_key', name: 'shortcut' },
        },
      });
      expect(startRunSpy).not.toHaveBeenCalled();
      expect(doSpecificDownloadsSpy).toHaveBeenCalledTimes(1);
      const { body } = doSpecificDownloadsSpy.mock.calls[0][0];
      expect(body.urls).toEqual(['u1', 'u2']);
      expect(body.overrideSettings).toEqual({
        allowRedownload: true,
        subfolder: 'Kids',
        skipVideoFolder: false,
        resolution: '720',
        audioFormat: 'mp3_only',
      });
      expect(body.structurePerVideo).toBe(true);
      expect(body.initiatedBy).toEqual({ type: 'api_key', name: 'shortcut' });
      expect(body.runId).toBeUndefined();
    });

    test('merges validation-cache channel ids over the client attribution map', async () => {
      videoValidationModule.getCachedChannelId.mockReturnValueOnce('UCuAXFkgsw1L7xaCfnd5JJOw');
      buildGroupsSpy.mockResolvedValue([
        { resolution: '1080', audioFormat: null, urls: ['https://www.youtube.com/watch?v=dQw4w9WgXcQ'] },
      ]);
      await downloadModule.doGroupedManualDownloads({
        body: { urls: ['https://www.youtube.com/watch?v=dQw4w9WgXcQ'] },
      });
      expect(buildGroupsSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          videoChannelMap: { dQw4w9WgXcQ: 'UCuAXFkgsw1L7xaCfnd5JJOw' },
        })
      );
    });

    test('multiple groups spawn one job each inside a sealed run', async () => {
      buildGroupsSpy.mockResolvedValue([
        { resolution: '1080', audioFormat: null, urls: ['u1'] },
        { resolution: '720', audioFormat: null, urls: ['u2'] },
      ]);
      await downloadModule.doGroupedManualDownloads({ body: { urls: ['u1', 'u2'] } });
      expect(startRunSpy).toHaveBeenCalledTimes(1);
      expect(doSpecificDownloadsSpy).toHaveBeenCalledTimes(2);
      expect(doSpecificDownloadsSpy.mock.calls[0][0].body.urls).toEqual(['u1']);
      expect(doSpecificDownloadsSpy.mock.calls[0][0].body.runId).toBe('run-test');
      expect(doSpecificDownloadsSpy.mock.calls[1][0].body.urls).toEqual(['u2']);
      expect(doSpecificDownloadsSpy.mock.calls[1][0].body.runId).toBe('run-test');
      expect(sealSpy).toHaveBeenCalledWith('run-test');
    });

    test('seals the run even when a group job throws', async () => {
      buildGroupsSpy.mockResolvedValue([
        { resolution: '1080', audioFormat: null, urls: ['u1'] },
        { resolution: '720', audioFormat: null, urls: ['u2'] },
      ]);
      doSpecificDownloadsSpy.mockRejectedValueOnce(new Error('boom'));
      await expect(
        downloadModule.doGroupedManualDownloads({ body: { urls: ['u1', 'u2'] } })
      ).rejects.toThrow('boom');
      expect(sealSpy).toHaveBeenCalledWith('run-test');
    });

    test('falls back to a single ungrouped job that still uses per-video structure', async () => {
      buildGroupsSpy.mockRejectedValue(new Error('db down'));
      const req = { body: { urls: ['u1'] } };
      await downloadModule.doGroupedManualDownloads(req);
      expect(doSpecificDownloadsSpy).toHaveBeenCalledWith(req);
      expect(req.body.structurePerVideo).toBe(true);
    });
  });

  describe('doSpecificDownloads', () => {
    const mockJobId = 'job-456';
    let jobModuleMock;
    let YtdlpCommandBuilderMock;

    beforeEach(() => {
      jobModuleMock = require('../jobModule');
      YtdlpCommandBuilderMock = require('../download/ytdlpCommandBuilder');
      jobModuleMock.addOrUpdateJob.mockResolvedValue(mockJobId);
    });

    describe('for an ignored video', () => {
      const youtubeId = 'abc12345678';

      beforeEach(() => {
        jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
        require('../../models/channelvideo').findAll.mockResolvedValueOnce([{ youtube_id: youtubeId }]);
        const fsAfterReset = require('fs');
        fsAfterReset.readFileSync.mockReturnValue(`youtube ${youtubeId}\n`);
      });

      it('tells title shows which ignored videos lost their archive line', async () => {
        const episodeConflicts = require('../tvShows/episodeConflicts');

        await downloadModule.doSpecificDownloads({ body: { urls: [`https://youtube.com/watch?v=${youtubeId}`] } });

        expect(require('fs').writeFileSync).toHaveBeenCalledWith(expect.stringContaining('complete.list'), '', 'utf-8');
        expect(episodeConflicts.noteArchiveLinesRemoved).toHaveBeenCalledWith([youtubeId]);
      });

      it('still downloads when title shows cannot take the note', async () => {
        const episodeConflicts = require('../tvShows/episodeConflicts');
        episodeConflicts.noteArchiveLinesRemoved.mockRejectedValueOnce(new Error('connection lost'));

        await downloadModule.doSpecificDownloads({ body: { urls: [`https://youtube.com/watch?v=${youtubeId}`] } });

        expect(mockDownloadExecutor.doDownload).toHaveBeenCalledTimes(1);
        const [args, jobId] = mockDownloadExecutor.doDownload.mock.calls[0];
        expect([args.includes(`https://youtube.com/watch?v=${youtubeId}`), jobId]).toEqual([true, mockJobId]);
      });
    });

    it('asks again about members-only videos the user picked', async () => {
      const membersAccess = require('../membersAccess');
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });

      await downloadModule.doSpecificDownloads({ body: { urls: ['https://youtube.com/watch?v=abcdefghijk'] } });

      expect(membersAccess.clearVerdicts).toHaveBeenCalledWith(['abcdefghijk']);
    });

    it('attempts denied members-only videos in a manual job', async () => {
      const membersAccess = require('../membersAccess');
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });

      await downloadModule.doSpecificDownloads({ body: { urls: ['https://youtube.com/watch?v=abcdefghijk'] } });

      expect(membersAccess.buildDownloadFilter).toHaveBeenCalledWith({ cookiesEnabled: true, skipDenied: false });
    });

    it('keeps the cookies on record for a playlist job, whose denials were left out when it was queued', async () => {
      const membersAccess = require('../membersAccess');
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });

      await downloadModule.doSpecificDownloads({
        body: { urls: ['https://youtube.com/watch?v=abcdefghijk'], jobLabel: 'Playlist: Test Playlist' },
      });

      expect(membersAccess.clearVerdicts).not.toHaveBeenCalled();
      expect(membersAccess.buildDownloadFilter).toHaveBeenCalledWith({ cookiesEnabled: true, skipDenied: false });
    });

    it('keeps members-only videos out of an External API request', async () => {
      const membersAccess = require('../membersAccess');
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });

      await downloadModule.doSpecificDownloads({
        body: { urls: ['https://youtube.com/watch?v=abcdefghijk'], jobLabel: 'Manually Added Urls (external request)' },
      });

      expect(membersAccess.clearVerdicts).not.toHaveBeenCalled();
      expect(membersAccess.buildDownloadFilter).toHaveBeenCalledWith({ cookiesEnabled: false, skipDenied: false });
      expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith(
        '1080', false, null, false,
        { cookiesEnabled: true, membersFilter: 'availability!=subscriber_only' }
      );
    });

    it('keeps members-only videos out of an auto-retry of an External API request', async () => {
      const membersAccess = require('../membersAccess');
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });

      await downloadModule.doSpecificDownloads({
        body: { urls: ['https://youtube.com/watch?v=abcdefghijk'], jobLabel: 'Auto-retry: 1 video', externalRequest: true },
      });

      expect(membersAccess.buildDownloadFilter).toHaveBeenCalledWith({ cookiesEnabled: false, skipDenied: false });
    });

    it('should handle request object with body', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      const request = {
        body: {
          urls: ['https://youtube.com/watch?v=abc123', 'https://youtube.com/watch?v=def456']
        }
      };

      await downloadModule.doSpecificDownloads(request);

      expect(logger.info).toHaveBeenCalledWith(
        { jobData: request.body },
        'Running specific downloads job'
      );
      expect(jobModuleMock.addOrUpdateJob).toHaveBeenCalledWith(
        expect.objectContaining({
          jobType: 'Manually Added Urls',
          status: '',
          output: '',
          id: '',
          data: request.body,
          action: expect.any(Function)
        }),
        false
      );
      expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith('1080', false, null, false, { cookiesEnabled: true, membersFilter: null });
      expect(mockDownloadExecutor.doDownload).toHaveBeenCalledWith(
        expect.arrayContaining([
          '--format', 'best[height<=1080]',
          '--output', '/mock/output/dir',
          '--download-archive', './config/complete.list',
          'https://youtube.com/watch?v=abc123',
          'https://youtube.com/watch?v=def456'
        ]),
        mockJobId,
        'Manually Added Urls',
        2,
        ['https://youtube.com/watch?v=abc123', 'https://youtube.com/watch?v=def456'],
        false,
        false,
        expect.objectContaining({
          subfolderOverride: null,
          subfolderFallback: null,
          ratingOverride: undefined,
          ratingFallback: null,
          skipVideoFolder: false,
          ownerChannelId: null,
          ownerChannelMap: null,
          cookiesEnabled: true,
          anonymousRetry: false
        })
      );
    });

    it('tells the executor to protect the videos of a download the user chose to protect', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });

      await downloadModule.doSpecificDownloads({
        body: { urls: ['https://youtube.com/watch?v=abc123'], overrideSettings: { protect: true } },
      });

      expect(mockDownloadExecutor.doDownload.mock.calls[0][7]).toMatchObject({ protectVideos: true });
    });

    it('does not ask the executor to protect videos by default', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });

      await downloadModule.doSpecificDownloads({ body: { urls: ['https://youtube.com/watch?v=abc123'] } });

      expect(mockDownloadExecutor.doDownload.mock.calls[0][7]).toMatchObject({ protectVideos: false });
    });

    it('uses a job id passed in options and returns it', async () => {
      const jobId = '9b89e5bc-8c90-4e72-b245-270fed2eacc2';
      jobModuleMock.addOrUpdateJob.mockResolvedValue(jobId);
      jobModuleMock.getJob.mockReturnValueOnce(undefined).mockReturnValue({ status: 'Pending' });

      const result = await downloadModule.doSpecificDownloads(
        { urls: ['https://youtube.com/watch?v=abc123'] }, false, { jobId }
      );

      expect(jobModuleMock.addOrUpdateJob).toHaveBeenCalledWith(expect.any(Object), false, jobId);
      expect(result).toBe(jobId);
    });

    it('returns the admitted identity only to internal retry callers', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'Pending' });
      const request = { body: { urls: ['https://youtu.be/abcdefghijk'], includeJobId: true } };
      const legacy = await downloadModule.doSpecificDownloads(request);
      expect(legacy).not.toHaveProperty('jobId');
      const internal = await downloadModule.doSpecificDownloads(request, false, { includeJobId: true });
      expect(internal).toMatchObject({ jobId: mockJobId, acceptedIds: ['abcdefghijk'] });
    });

    it('ignores a job id supplied in the request body', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'Pending' });

      await downloadModule.doSpecificDownloads({
        body: {
          urls: ['https://youtube.com/watch?v=abc123'],
          externalRequestId: '9b89e5bc-8c90-4e72-b245-270fed2eacc2',
        },
      });

      expect(jobModuleMock.addOrUpdateJob).toHaveBeenCalledWith(expect.any(Object), false);
    });

    it('should handle job data directly', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      const jobData = {
        data: {
          urls: ['https://youtube.com/watch?v=xyz789']
        }
      };

      await downloadModule.doSpecificDownloads(jobData);

      expect(jobModuleMock.addOrUpdateJob).toHaveBeenCalledWith(
        expect.objectContaining({
          data: jobData
        }),
        false
      );
      expect(mockDownloadExecutor.doDownload).toHaveBeenCalledWith(
        expect.arrayContaining([
          '--download-archive', './config/complete.list',
          'https://youtube.com/watch?v=xyz789'
        ]),
        mockJobId,
        'Manually Added Urls',
        1,
        ['https://youtube.com/watch?v=xyz789'],
        false,
        false,
        expect.objectContaining({
          subfolderOverride: null,
          subfolderFallback: null,
          ratingOverride: undefined,
          ratingFallback: null,
          skipVideoFolder: false,
          ownerChannelId: null,
          ownerChannelMap: null,
          cookiesEnabled: true,
          anonymousRetry: false
        })
      );
    });

    it('should handle URLs starting with dash', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      const request = {
        body: {
          urls: ['-abc123', 'https://youtube.com/watch?v=def456']
        }
      };

      await downloadModule.doSpecificDownloads(request);

      expect(mockDownloadExecutor.doDownload).toHaveBeenCalledWith(
        expect.arrayContaining([
          '--download-archive', './config/complete.list',
          '--', '-abc123',
          'https://youtube.com/watch?v=def456'
        ]),
        mockJobId,
        'Manually Added Urls',
        2,
        ['-abc123', 'https://youtube.com/watch?v=def456'],
        false,
        false,
        expect.objectContaining({
          subfolderOverride: null,
          subfolderFallback: null,
          ratingOverride: undefined,
          ratingFallback: null,
          skipVideoFolder: false,
          ownerChannelId: null,
          ownerChannelMap: null,
          cookiesEnabled: true,
          anonymousRetry: false
        })
      );
    });

    it('should use override settings when provided', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      const request = {
        body: {
          urls: ['https://youtube.com/watch?v=test'],
          overrideSettings: {
            resolution: '480'
          }
        }
      };

      await downloadModule.doSpecificDownloads(request);

      expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith(
        '480',
        false,
        null,
        false,
        { cookiesEnabled: true, membersFilter: null }
      );
    });

    it('disables cookies at command-build and execution time for anonymous auto-retry jobs', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });

      await downloadModule.doSpecificDownloads({
        body: {
          urls: ['https://youtube.com/watch?v=cookieRetry'],
          anonymousRetry: true,
        },
      });

      expect(
        YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload
      ).toHaveBeenLastCalledWith(
        '1080',
        false,
        null,
        false,
        { cookiesEnabled: false, membersFilter: 'availability!=subscriber_only' }
      );

      let directives = mockDownloadExecutor.doDownload.mock.calls[0][7];
      expect(directives.cookiesEnabled).toBe(false);
      expect(directives.anonymousRetry).toBe(true);

      YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload.mockClear();
      mockDownloadExecutor.doDownload.mockClear();

      await downloadModule.doSpecificDownloads({
        body: {
          urls: ['https://youtube.com/watch?v=normalRetry'],
        },
      });

      expect(
        YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload
      ).toHaveBeenLastCalledWith(
        '1080',
        false,
        null,
        false,
        { cookiesEnabled: true, membersFilter: null }
      );

      directives = mockDownloadExecutor.doDownload.mock.calls[0][7];
      expect(directives.cookiesEnabled).toBe(true);
      expect(directives.anonymousRetry).toBe(false);
    });

    it('should respect channel-level quality override when present', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      ChannelModelMock.findOne.mockResolvedValue({ video_quality: '720' });

      const request = {
        body: {
          urls: ['https://youtube.com/watch?v=test'],
          channelId: 'UC123456'
        }
      };

      await downloadModule.doSpecificDownloads(request);

      expect(ChannelModelMock.findOne).toHaveBeenCalledWith({
        where: { channel_id: 'UC123456' },
        attributes: ['video_quality', 'audio_format', 'skip_video_folder', 'sub_folder']
      });
      expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith('720', false, null, false, { cookiesEnabled: true, membersFilter: null });
    });

    it('should respect channel-level audio_format when no override provided', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      ChannelModelMock.findOne.mockResolvedValue({ video_quality: '720', audio_format: 'mp3_only' });

      const request = {
        body: {
          urls: ['https://youtube.com/watch?v=test'],
          channelId: 'UC123456'
        }
      };

      await downloadModule.doSpecificDownloads(request);

      expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith('720', false, 'mp3_only', false, { cookiesEnabled: true, membersFilter: null });
    });

    it('should prioritize override audioFormat over channel audio_format', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      ChannelModelMock.findOne.mockResolvedValue({ video_quality: '720', audio_format: 'mp3_only' });

      const request = {
        body: {
          urls: ['https://youtube.com/watch?v=test'],
          channelId: 'UC123456',
          overrideSettings: {
            audioFormat: 'video_mp3'
          }
        }
      };

      await downloadModule.doSpecificDownloads(request);

      expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith('720', false, 'video_mp3', false, { cookiesEnabled: true, membersFilter: null });
    });

    it('should allow null audioFormat override to bypass channel mp3_only setting', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      ChannelModelMock.findOne.mockResolvedValue({ video_quality: '720', audio_format: 'mp3_only' });

      const request = {
        body: {
          urls: ['https://youtube.com/watch?v=test'],
          channelId: 'UC123456',
          overrideSettings: {
            audioFormat: null  // Explicitly override to "Video Only"
          }
        }
      };

      await downloadModule.doSpecificDownloads(request);

      expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith('720', false, null, false, { cookiesEnabled: true, membersFilter: null });
    });

    describe('for a channel saved as a TV show', () => {
      const tvChannelRecord = { video_quality: '720', audio_format: null, sub_folder: 'TV Shows' };
      let channelFolders;

      beforeEach(() => {
        jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
        ChannelModelMock.findOne.mockResolvedValue(tvChannelRecord);
        channelFolders = require('../tvShows/channelFolders');
        channelFolders.channelTvFolder.mockImplementation((channel) =>
          (channel && channel.sub_folder === 'TV Shows' ? 'TV Shows' : null));
      });

      it('asks about the TV folder of the channel row it loaded', async () => {
        await downloadModule.doSpecificDownloads({
          body: { urls: ['https://youtube.com/watch?v=test'], channelId: 'UCtv', overrideSettings: { audioFormat: 'mp3_only' } },
        });

        expect(channelFolders.channelTvFolder).toHaveBeenCalledWith(tvChannelRecord);
      });

      it('downloads video when the download type is MP3', async () => {
        await downloadModule.doSpecificDownloads({
          body: { urls: ['https://youtube.com/watch?v=test'], channelId: 'UCtv', overrideSettings: { audioFormat: 'mp3_only' } },
        });

        expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith('720', false, null, false, { cookiesEnabled: true, membersFilter: null });
        expect(logger.warn).toHaveBeenCalledWith(
          expect.objectContaining({ channelId: 'UCtv', jobId: mockJobId }),
          expect.any(String)
        );
      });

      it('keeps the MP3 download type when the download names a folder', async () => {
        await downloadModule.doSpecificDownloads({
          body: {
            urls: ['https://youtube.com/watch?v=test'],
            channelId: 'UCtv',
            overrideSettings: { audioFormat: 'mp3_only', subfolder: 'Kids' },
          },
        });

        expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith('720', false, 'mp3_only', false, { cookiesEnabled: true, membersFilter: null });
      });

      it('keeps the MP3 download type for a channel that is not a TV channel', async () => {
        ChannelModelMock.findOne.mockResolvedValue({ ...tvChannelRecord, sub_folder: 'Kids' });

        await downloadModule.doSpecificDownloads({
          body: { urls: ['https://youtube.com/watch?v=test'], channelId: 'UCkids', overrideSettings: { audioFormat: 'mp3_only' } },
        });

        expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith('720', false, 'mp3_only', false, { cookiesEnabled: true, membersFilter: null });
        expect(logger.warn).not.toHaveBeenCalledWith(
          expect.objectContaining({ channelId: 'UCkids' }),
          expect.any(String)
        );
      });
    });

    // The Videos page sends the uploader's id, which has no channels row for a
    // VEVO upload; the post-processor then files the video under its stored owner.
    describe('for a channel id with no channels row', () => {
      const VIDEO_URL = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
      let channelFolders;
      let videoOwner;
      let libraryLayouts;
      const download = (audioFormat) => downloadModule.doSpecificDownloads({
        body: { urls: [VIDEO_URL], channelId: 'UCvevo', overrideSettings: { audioFormat } },
      });

      beforeEach(() => {
        jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
        ChannelModelMock.findOne.mockResolvedValue(null);
        channelFolders = require('../tvShows/channelFolders');
        videoOwner = require('../videoOwner');
        libraryLayouts = require('../tvShows/libraryLayouts');
        libraryLayouts.noteFolder('TV Shows', 'tv');
      });

      it('downloads video for an MP3 type when the stored owner is a TV channel', async () => {
        videoOwner.storedOwnerIds.mockResolvedValue(new Map([['aaaaaaaaaaa', 'UCtv']]));
        channelFolders.tvChannelIdsAmong.mockResolvedValue(new Set(['UCtv']));

        await download('mp3_only');

        expect(videoOwner.storedOwnerIds).toHaveBeenCalledWith(['aaaaaaaaaaa']);
        expect(channelFolders.tvChannelIdsAmong).toHaveBeenCalledWith(['UCtv']);
        expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith('1080', false, null, false, { cookiesEnabled: true, membersFilter: null });
      });

      it('keeps the MP3 type when the stored owner is a Videos channel', async () => {
        videoOwner.storedOwnerIds.mockResolvedValue(new Map([['aaaaaaaaaaa', 'UCkids']]));
        channelFolders.tvChannelIdsAmong.mockResolvedValue(new Set());

        await download('mp3_only');

        expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith('1080', false, 'mp3_only', false, { cookiesEnabled: true, membersFilter: null });
      });

      it('keeps the MP3 type, asking nothing more, when the video has no stored owner', async () => {
        await download('mp3_only');

        expect(videoOwner.storedOwnerIds).toHaveBeenCalledTimes(1);
        expect(channelFolders.tvChannelIdsAmong).not.toHaveBeenCalled();
        expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith('1080', false, 'mp3_only', false, { cookiesEnabled: true, membersFilter: null });
      });

      it('asks nothing without a TV shows folder', async () => {
        libraryLayouts.reset();

        await download('mp3_only');

        expect(videoOwner.storedOwnerIds).not.toHaveBeenCalled();
        expect(channelFolders.tvChannelIdsAmong).not.toHaveBeenCalled();
      });

      it('asks nothing for a video download type', async () => {
        await download(null);

        expect(videoOwner.storedOwnerIds).not.toHaveBeenCalled();
        expect(channelFolders.tvChannelIdsAmong).not.toHaveBeenCalled();
      });

      it('asks nothing and keeps the MP3 type for a job with no channel id (the grouper decided per URL)', async () => {
        videoOwner.storedOwnerIds.mockResolvedValue(new Map([['aaaaaaaaaaa', 'UCtv']]));
        channelFolders.tvChannelIdsAmong.mockResolvedValue(new Set(['UCtv']));

        await downloadModule.doSpecificDownloads({
          body: { urls: [VIDEO_URL], overrideSettings: { audioFormat: 'mp3_only' } },
        });

        expect(videoOwner.storedOwnerIds).not.toHaveBeenCalled();
        expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith('1080', false, 'mp3_only', false, { cookiesEnabled: true, membersFilter: null });
      });

      it('asks nothing when the channel id has a channels row', async () => {
        ChannelModelMock.findOne.mockResolvedValue({ video_quality: null, audio_format: null, sub_folder: 'Kids' });

        await download('mp3_only');

        expect(videoOwner.storedOwnerIds).not.toHaveBeenCalled();
      });
    });

    it('should handle allowRedownload override setting', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      const request = {
        body: {
          urls: ['https://youtube.com/watch?v=test1', 'https://youtube.com/watch?v=test2'],
          overrideSettings: {
            resolution: '720',
            allowRedownload: true
          }
        }
      };

      await downloadModule.doSpecificDownloads(request);

      expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith('720', true, null, false, { cookiesEnabled: true, membersFilter: null });
      expect(mockDownloadExecutor.doDownload).toHaveBeenCalledWith(
        expect.arrayContaining([
          '--format', 'best[height<=720]',
          '--output', '/mock/output/dir',
          'https://youtube.com/watch?v=test1',
          'https://youtube.com/watch?v=test2'
        ]),
        mockJobId,
        'Manually Added Urls',
        2,
        ['https://youtube.com/watch?v=test1', 'https://youtube.com/watch?v=test2'],
        true,
        false,
        expect.objectContaining({
          subfolderOverride: null,
          subfolderFallback: null,
          ratingOverride: undefined,
          ratingFallback: null,
          skipVideoFolder: false,
          ownerChannelId: null,
          ownerChannelMap: null,
          cookiesEnabled: true,
          anonymousRetry: false
        })
      );
      // Verify that --download-archive is NOT in the arguments when allowRedownload is true
      const callArgs = mockDownloadExecutor.doDownload.mock.calls[0][0];
      expect(callArgs).not.toContain('--download-archive');
    });

    it('should handle only resolution override when allowRedownload is false', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      const request = {
        body: {
          urls: ['https://youtube.com/watch?v=test'],
          overrideSettings: {
            resolution: '480',
            allowRedownload: false
          }
        }
      };

      await downloadModule.doSpecificDownloads(request);

      expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith('480', false, null, false, { cookiesEnabled: true, membersFilter: null });
      expect(mockDownloadExecutor.doDownload).toHaveBeenCalledWith(
        expect.arrayContaining([
          '--format', 'best[height<=480]',
          '--output', '/mock/output/dir',
          '--download-archive', './config/complete.list',
          'https://youtube.com/watch?v=test'
        ]),
        mockJobId,
        'Manually Added Urls',
        1,
        ['https://youtube.com/watch?v=test'],
        false,
        false,
        expect.objectContaining({
          subfolderOverride: null,
          subfolderFallback: null,
          ratingOverride: undefined,
          ratingFallback: null,
          skipVideoFolder: false,
          ownerChannelId: null,
          ownerChannelMap: null,
          cookiesEnabled: true,
          anonymousRetry: false
        })
      );
    });

    it('should default allowRedownload to false when not specified in overrideSettings', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      const request = {
        body: {
          urls: ['https://youtube.com/watch?v=default'],
          overrideSettings: {
            // No allowRedownload specified, should default to false
          }
        }
      };

      await downloadModule.doSpecificDownloads(request);

      expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith('1080', false, null, false, { cookiesEnabled: true, membersFilter: null });
      expect(mockDownloadExecutor.doDownload).toHaveBeenCalledWith(
        expect.arrayContaining([
          '--download-archive', './config/complete.list',
          'https://youtube.com/watch?v=default'
        ]),
        mockJobId,
        'Manually Added Urls',
        1,
        ['https://youtube.com/watch?v=default'],
        false,
        false,
        expect.objectContaining({
          subfolderOverride: null,
          subfolderFallback: null,
          ratingOverride: undefined,
          ratingFallback: null,
          skipVideoFolder: false,
          ownerChannelId: null,
          ownerChannelMap: null,
          cookiesEnabled: true,
          anonymousRetry: false
        })
      );
    });

    it('should pass subfolder override to doDownload when specified', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      const request = {
        body: {
          urls: ['https://youtube.com/watch?v=test'],
          overrideSettings: {
            subfolder: 'Movies'
          }
        }
      };

      await downloadModule.doSpecificDownloads(request);

      expect(mockDownloadExecutor.doDownload).toHaveBeenCalledWith(
        expect.arrayContaining([
          '--download-archive', './config/complete.list',
          'https://youtube.com/watch?v=test'
        ]),
        mockJobId,
        'Manually Added Urls',
        1,
        ['https://youtube.com/watch?v=test'],
        false,
        false,
        expect.objectContaining({
          subfolderOverride: 'Movies',
          subfolderFallback: null,
          ratingOverride: undefined,
          ratingFallback: null,
          skipVideoFolder: false,
          ownerChannelId: null,
          ownerChannelMap: null,
          cookiesEnabled: true,
          anonymousRetry: false
        })
      );
    });

    it('should pass null subfolder when subfolder is undefined in overrideSettings', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      const request = {
        body: {
          urls: ['https://youtube.com/watch?v=test'],
          overrideSettings: {
            resolution: '720'
            // subfolder not specified
          }
        }
      };

      await downloadModule.doSpecificDownloads(request);

      expect(mockDownloadExecutor.doDownload).toHaveBeenCalledWith(
        expect.any(Array),
        mockJobId,
        'Manually Added Urls',
        1,
        ['https://youtube.com/watch?v=test'],
        false,
        false,
        expect.objectContaining({
          subfolderOverride: null,
          subfolderFallback: null,
          ratingOverride: undefined,
          ratingFallback: null,
          skipVideoFolder: false,
          ownerChannelId: null,
          ownerChannelMap: null,
          cookiesEnabled: true,
          anonymousRetry: false
        })
      );
    });

    it('should handle empty string subfolder as empty string', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      const request = {
        body: {
          urls: ['https://youtube.com/watch?v=test'],
          overrideSettings: {
            subfolder: ''
          }
        }
      };

      await downloadModule.doSpecificDownloads(request);

      expect(mockDownloadExecutor.doDownload).toHaveBeenCalledWith(
        expect.any(Array),
        mockJobId,
        'Manually Added Urls',
        1,
        ['https://youtube.com/watch?v=test'],
        false,
        false,
        expect.objectContaining({
          subfolderOverride: '',
          subfolderFallback: null,
          ratingOverride: undefined,
          ratingFallback: null,
          skipVideoFolder: false,
          ownerChannelId: null,
          ownerChannelMap: null,
          cookiesEnabled: true,
          anonymousRetry: false
        })
      );
    });

    it('should apply skipVideoFolder from override settings', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      const request = {
        body: {
          urls: ['https://youtube.com/watch?v=test'],
          overrideSettings: {
            skipVideoFolder: true
          }
        }
      };

      await downloadModule.doSpecificDownloads(request);

      expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith('1080', false, null, true, { cookiesEnabled: true, membersFilter: null });
      expect(mockDownloadExecutor.doDownload).toHaveBeenCalledWith(
        expect.any(Array),
        mockJobId,
        'Manually Added Urls',
        1,
        ['https://youtube.com/watch?v=test'],
        false,
        false,
        expect.objectContaining({
          subfolderOverride: null,
          subfolderFallback: null,
          ratingOverride: undefined,
          ratingFallback: null,
          skipVideoFolder: true,
          ownerChannelId: null,
          ownerChannelMap: null,
          cookiesEnabled: true,
          anonymousRetry: false
        })
      );
    });

    it('should use channel skip_video_folder when no override provided', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      ChannelModelMock.findOne.mockResolvedValue({ video_quality: null, audio_format: null, skip_video_folder: true });

      const request = {
        body: {
          urls: ['https://youtube.com/watch?v=test'],
          channelId: 'UC123456'
        }
      };

      await downloadModule.doSpecificDownloads(request);

      expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith('1080', false, null, true, { cookiesEnabled: true, membersFilter: null });
      expect(mockDownloadExecutor.doDownload).toHaveBeenCalledWith(
        expect.any(Array),
        mockJobId,
        'Manually Added Urls',
        1,
        ['https://youtube.com/watch?v=test'],
        false,
        false,
        expect.objectContaining({
          subfolderOverride: null,
          subfolderFallback: null,
          ratingOverride: undefined,
          ratingFallback: null,
          skipVideoFolder: true,
          ownerChannelId: 'UC123456',
          ownerChannelMap: null,
          cookiesEnabled: true,
          anonymousRetry: false
        })
      );
    });

    it('should prioritize override skipVideoFolder over channel setting', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      ChannelModelMock.findOne.mockResolvedValue({ video_quality: null, audio_format: null, skip_video_folder: true });

      const request = {
        body: {
          urls: ['https://youtube.com/watch?v=test'],
          channelId: 'UC123456',
          overrideSettings: {
            skipVideoFolder: false
          }
        }
      };

      await downloadModule.doSpecificDownloads(request);

      expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith('1080', false, null, false, { cookiesEnabled: true, membersFilter: null });
      expect(mockDownloadExecutor.doDownload).toHaveBeenCalledWith(
        expect.any(Array),
        mockJobId,
        'Manually Added Urls',
        1,
        ['https://youtube.com/watch?v=test'],
        false,
        false,
        expect.objectContaining({
          subfolderOverride: null,
          subfolderFallback: null,
          ratingOverride: undefined,
          ratingFallback: null,
          skipVideoFolder: false,
          ownerChannelId: 'UC123456',
          ownerChannelMap: null,
          cookiesEnabled: true,
          anonymousRetry: false
        })
      );
    });

    it('should use global defaultSkipVideoFolder when channel has no explicit setting', async () => {
      const configModuleMock = require('../configModule');
      configModuleMock.config.defaultSkipVideoFolder = true;
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      ChannelModelMock.findOne.mockResolvedValue({ video_quality: null, audio_format: null, skip_video_folder: null });

      const request = {
        body: {
          urls: ['https://youtube.com/watch?v=test'],
          channelId: 'UC123456'
        }
      };

      await downloadModule.doSpecificDownloads(request);

      expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith('1080', false, null, true, { cookiesEnabled: true, membersFilter: null });
      expect(mockDownloadExecutor.doDownload).toHaveBeenCalledWith(
        expect.any(Array),
        mockJobId,
        'Manually Added Urls',
        1,
        ['https://youtube.com/watch?v=test'],
        false,
        false,
        expect.objectContaining({
          subfolderOverride: null,
          subfolderFallback: null,
          ratingOverride: undefined,
          ratingFallback: null,
          skipVideoFolder: true,
          ownerChannelId: 'UC123456',
          ownerChannelMap: null,
          cookiesEnabled: true,
          anonymousRetry: false
        })
      );
    });

    it('should honor channel explicit false over a global flat default', async () => {
      const configModuleMock = require('../configModule');
      configModuleMock.config.defaultSkipVideoFolder = true;
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      ChannelModelMock.findOne.mockResolvedValue({ video_quality: null, audio_format: null, skip_video_folder: false });

      const request = {
        body: {
          urls: ['https://youtube.com/watch?v=test'],
          channelId: 'UC123456'
        }
      };

      await downloadModule.doSpecificDownloads(request);

      expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload).toHaveBeenCalledWith('1080', false, null, false, { cookiesEnabled: true, membersFilter: null });
      expect(mockDownloadExecutor.doDownload).toHaveBeenCalledWith(
        expect.any(Array),
        mockJobId,
        'Manually Added Urls',
        1,
        ['https://youtube.com/watch?v=test'],
        false,
        false,
        expect.objectContaining({
          subfolderOverride: null,
          subfolderFallback: null,
          ratingOverride: undefined,
          ratingFallback: null,
          skipVideoFolder: false,
          ownerChannelId: 'UC123456',
          ownerChannelMap: null,
          cookiesEnabled: true,
          anonymousRetry: false
        })
      );
    });

    it('should handle existing job id', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      const jobData = {
        id: 'existing-job-789',
        data: {
          urls: ['https://youtube.com/watch?v=test']
        }
      };

      await downloadModule.doSpecificDownloads(jobData, true);

      expect(jobModuleMock.addOrUpdateJob).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'existing-job-789'
        }),
        true
      );
    });

    it('should not execute download if job is not in progress', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'Completed' });
      const request = {
        body: {
          urls: ['https://youtube.com/watch?v=test']
        }
      };

      await downloadModule.doSpecificDownloads(request);

      expect(mockDownloadExecutor.doDownload).not.toHaveBeenCalled();
    });

    it('should handle empty URL list', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      const request = {
        body: {
          urls: []
        }
      };

      await downloadModule.doSpecificDownloads(request);

      expect(mockDownloadExecutor.doDownload).toHaveBeenCalledWith(
        expect.arrayContaining([
          '--format', 'best[height<=1080]',
          '--output', '/mock/output/dir',
          '--download-archive', './config/complete.list'
        ]),
        mockJobId,
        'Manually Added Urls',
        0,
        [],
        false,
        false,
        expect.objectContaining({
          subfolderOverride: null,
          subfolderFallback: null,
          ratingOverride: undefined,
          ratingFallback: null,
          skipVideoFolder: false,
          ownerChannelId: null,
          ownerChannelMap: null,
          cookiesEnabled: true,
          anonymousRetry: false
        })
      );
    });

    test('structurePerVideo jobs build a nested template and forward structure directives', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload.mockReturnValue([]);
      await downloadModule.doSpecificDownloads({
        body: {
          urls: ['https://www.youtube.com/watch?v=dQw4w9WgXcQ'],
          overrideSettings: { skipVideoFolder: true },
          structurePerVideo: true,
        },
      });
      // Template always nested: 4th arg (skipVideoFolder) is false
      expect(YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload)
        .toHaveBeenCalledWith(
          expect.anything(),
          false,
          null,
          false,
          { cookiesEnabled: true, membersFilter: null }
        );
      // Executor options (8th positional arg) carry the per-video directives
      const options = mockDownloadExecutor.doDownload.mock.calls[0][7];
      expect(options.structurePerVideo).toBe(true);
      expect(options.skipVideoFolder).toBe(false);
      expect(options.skipVideoFolderOverride).toBe(true);
    });

    test('structurePerVideo jobs without a user choice omit the override directive', async () => {
      jobModuleMock.getJob.mockReturnValue({ status: 'In Progress' });
      YtdlpCommandBuilderMock.getBaseCommandArgsForManualDownload.mockReturnValue([]);
      await downloadModule.doSpecificDownloads({
        body: { urls: ['https://www.youtube.com/watch?v=dQw4w9WgXcQ'], structurePerVideo: true },
      });
      const options = mockDownloadExecutor.doDownload.mock.calls[0][7];
      expect(options.skipVideoFolderOverride).toBeUndefined();
    });
  });

  describe('doPlaylistDownloads', () => {
    let PlaylistVideoMock;
    let VideoMock;
    let ChannelMock;
    let playlistModuleMock;
    let grouperMock;

    const mockPlaylist = {
      playlist_id: 'PLtest123',
      title: 'Test Playlist',
      video_quality: null,
      audio_format: null,
      default_sub_folder: null,
      auto_download_baseline_at: null,
      enabled: true, auto_download: true,
      reload: jest.fn().mockResolvedValue(undefined),
      update: jest.fn().mockResolvedValue(true),
    };

    beforeEach(() => {
      jest.doMock('../../models/playlistvideo', () => ({
        findAll: jest.fn(),
        update: jest.fn().mockResolvedValue([1]),
      }));
      jest.doMock('../../models/video', () => ({
        findOne: jest.fn(),
        findAll: jest.fn(),
      }));
      jest.doMock('../../models/channel', () => ({
        findOne: jest.fn(),
      }));
      jest.doMock('../playlistModule', () => ({
        ensureSourceChannel: jest.fn().mockResolvedValue({}),
        refreshForFollowing: jest.fn().mockResolvedValue(0),
        isFollowingSetupError: (err) => ['PLAYLIST_TOO_LARGE', 'PLAYLIST_REFRESH_INCOMPLETE'].includes(err.message),
        recoverFollowingSetup: jest.fn().mockResolvedValue('Setup needs attention'),
        isUnavailableTitle: jest.fn(() => false),
      }));
      jest.doMock('../playlistDownloadGrouper', () => ({ buildGroups: jest.fn() }));

      PlaylistVideoMock = require('../../models/playlistvideo');
      VideoMock = require('../../models/video');
      VideoMock.findAll.mockResolvedValue([]);
      ChannelMock = require('../../models/channel');
      playlistModuleMock = require('../playlistModule');
      grouperMock = require('../playlistDownloadGrouper');
      // Default: one group containing every entry, preserving order.
      grouperMock.buildGroups.mockImplementation(async (_playlist, entries) => (
        entries.length
          ? [{ resolution: '1080', audioFormat: null, skipVideoFolder: false, youtubeIds: entries.map((e) => e.youtube_id) }]
          : []
      ));
    });

    it('returns without calling download machinery when no playlist videos exist', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([]);
      const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist);

      expect(spy).not.toHaveBeenCalled();
    });

    it('leaves videos the cookies were recently denied out of the queued URLs', async () => {
      const membersAccess = require('../membersAccess');
      membersAccess.getFreshDeniedIdSet.mockResolvedValueOnce(new Set(['vid002']));
      PlaylistVideoMock.findAll.mockResolvedValue([
        { youtube_id: 'vid001', channel_id: 'UC1' },
        { youtube_id: 'vid002', channel_id: 'UC1' },
      ]);
      VideoMock.findOne.mockResolvedValue(null);
      ChannelMock.findOne.mockResolvedValue({ channel_id: 'UC1' });
      const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist);

      expect(spy.mock.calls[0][0].body.urls).toEqual(['https://www.youtube.com/watch?v=vid001']);
    });

    it('returns without calling download machinery when all videos are already downloaded', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([
        { youtube_id: 'vid001', channel_id: 'UC1' },
        { youtube_id: 'vid002', channel_id: 'UC1' },
      ]);
      VideoMock.findOne.mockResolvedValue({ youtubeId: 'vid001' });
      const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist);

      expect(spy).not.toHaveBeenCalled();
    });

    it('calls ensureSourceChannel for videos whose source channel is missing, forwarding the stored channel name', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([
        { youtube_id: 'vid001', channel_id: 'UCmissing', channel_name: 'Little Mix' },
        { youtube_id: 'vid002', channel_id: 'UCpresent', channel_name: 'Present Co' },
      ]);
      // vid001 not downloaded, vid002 not downloaded
      VideoMock.findOne.mockResolvedValue(null);
      // UCmissing not in DB, UCpresent is in DB
      ChannelMock.findOne
        .mockResolvedValueOnce(null)   // UCmissing -> missing
        .mockResolvedValueOnce({ channel_id: 'UCpresent' }); // UCpresent -> exists
      jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist);

      expect(playlistModuleMock.ensureSourceChannel).toHaveBeenCalledTimes(1);
      expect(playlistModuleMock.ensureSourceChannel).toHaveBeenCalledWith(
        { channel_id: 'UCmissing', uploader: 'Little Mix' },
        mockPlaylist
      );
    });

    it('seeds a null uploader when the playlist row has no stored channel name', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([
        { youtube_id: 'vid001', channel_id: 'UCmissing', channel_name: null },
      ]);
      VideoMock.findOne.mockResolvedValue(null);
      ChannelMock.findOne.mockResolvedValueOnce(null);
      jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist);

      expect(playlistModuleMock.ensureSourceChannel).toHaveBeenCalledWith(
        { channel_id: 'UCmissing', uploader: null },
        mockPlaylist
      );
    });

    it('does not call ensureSourceChannel when all source channels exist', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([
        { youtube_id: 'vid001', channel_id: 'UCknown' },
      ]);
      VideoMock.findOne.mockResolvedValue(null);
      ChannelMock.findOne.mockResolvedValue({ channel_id: 'UCknown' });
      jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist);

      expect(playlistModuleMock.ensureSourceChannel).not.toHaveBeenCalled();
    });

    it('invokes download machinery with the correct youtube_ids', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([
        { youtube_id: 'vid001', channel_id: 'UC1' },
        { youtube_id: 'vid002', channel_id: 'UC1' },
        { youtube_id: 'vid003', channel_id: 'UC1' },
      ]);
      // vid002 already downloaded, vid001 and vid003 are not
      VideoMock.findOne
        .mockResolvedValueOnce(null)                       // vid001 not downloaded
        .mockResolvedValueOnce({ youtubeId: 'vid002' })   // vid002 already downloaded
        .mockResolvedValueOnce(null);                       // vid003 not downloaded
      ChannelMock.findOne.mockResolvedValue({ channel_id: 'UC1' });
      const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist);

      expect(spy).toHaveBeenCalledTimes(1);
      const callArg = spy.mock.calls[0][0];
      // doSpecificDownloads expects the Express-request shape (`body.urls`) —
      // passing a bare `{ urls }` crashes at runtime when it tries to read `.body.urls`.
      expect(callArg.body.urls).toEqual([
        'https://www.youtube.com/watch?v=vid001',
        'https://www.youtube.com/watch?v=vid003',
      ]);
    });

    it('filters out already-downloaded videos before invoking download machinery', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([
        { youtube_id: 'alreadyDone', channel_id: 'UC1' },
      ]);
      VideoMock.findOne.mockResolvedValue({ youtubeId: 'alreadyDone' });
      const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist);

      expect(spy).not.toHaveBeenCalled();
    });

    it('queries only the requested ids and drops the ignored filter when youtubeIds is provided', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([
        { youtube_id: 'vidSel1', channel_id: 'UC1' },
      ]);
      VideoMock.findOne.mockResolvedValue(null);
      ChannelMock.findOne.mockResolvedValue({ channel_id: 'UC1' });
      const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist, { youtubeIds: ['vidSel1'] });

      expect(PlaylistVideoMock.findAll).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { playlist_id: 'PLtest123', youtube_id: ['vidSel1'] },
        })
      );
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0][0].body.urls).toEqual([
        'https://www.youtube.com/watch?v=vidSel1',
      ]);
    });

    it('skips private/unavailable rows so they are never queued for download', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([
        { youtube_id: 'goodVid', channel_id: 'UC1', title: 'A Real Title' },
        { youtube_id: 'privateVid', channel_id: 'UC1', title: '[Private video]' },
      ]);
      VideoMock.findOne.mockResolvedValue(null);
      ChannelMock.findOne.mockResolvedValue({ channel_id: 'UC1' });
      playlistModuleMock.isUnavailableTitle.mockImplementation(
        (t) => !t || t === '[Private video]'
      );
      const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist);

      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0][0].body.urls).toEqual([
        'https://www.youtube.com/watch?v=goodVid',
      ]);
    });

    it('keeps the all-non-ignored behavior when youtubeIds is omitted or empty', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([
        { youtube_id: 'vid001', channel_id: 'UC1' },
      ]);
      VideoMock.findOne.mockResolvedValue(null);
      ChannelMock.findOne.mockResolvedValue({ channel_id: 'UC1' });
      jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist, { youtubeIds: [] });

      expect(PlaylistVideoMock.findAll).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { playlist_id: 'PLtest123', ignored: false },
        })
      );

      await downloadModule.doPlaylistDownloads(mockPlaylist);

      expect(PlaylistVideoMock.findAll).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: { playlist_id: 'PLtest123', ignored: false },
        })
      );
    });

    it('dispatches one doSpecificDownloads per command-settings group, forwarding the playlist root choice as the soft fallback', async () => {
      const { ROOT_SENTINEL } = require('../filesystem/constants');
      PlaylistVideoMock.findAll.mockResolvedValue([
        { youtube_id: 'a', channel_id: null },
        { youtube_id: 'b', channel_id: null },
      ]);
      VideoMock.findOne.mockResolvedValue(null);
      grouperMock.buildGroups.mockResolvedValue([
        { resolution: '720', audioFormat: null, skipVideoFolder: false, youtubeIds: ['a'] },
        { resolution: '1080', audioFormat: 'mp3_only', skipVideoFolder: true, youtubeIds: ['b'] },
      ]);
      const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist, { youtubeIds: ['a', 'b'], overrideSettings: {} });

      expect(spy).toHaveBeenCalledTimes(2);
      const first = spy.mock.calls[0][0].body;
      expect(first).toMatchObject({
        urls: ['https://www.youtube.com/watch?v=a'],
        jobLabel: 'Playlist: Test Playlist',
        overrideSettings: { resolution: '720', audioFormat: null, skipVideoFolder: false },
      });
      // mockPlaylist.default_sub_folder is null (explicit "root") -> forwarded as
      // a soft fallback sentinel, never as a hard subfolder override.
      expect(first.overrideSettings).not.toHaveProperty('subfolder');
      expect(first.overrideSettings.subfolderFallback).toBe(ROOT_SENTINEL);
      expect(first.overrideSettings).not.toHaveProperty('rating');
      expect(first.overrideSettings).not.toHaveProperty('ratingFallback');
      expect(spy.mock.calls[1][0].body.overrideSettings).toMatchObject({
        resolution: '1080', audioFormat: 'mp3_only', skipVideoFolder: true,
      });
    });

    it('builds a per-video owner-channel map from the playlist rows and forwards it to each group', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([
        { youtube_id: 'a', channel_id: 'UC-artistA' },
        { youtube_id: 'b', channel_id: 'UC-artistB' },
      ]);
      VideoMock.findOne.mockResolvedValue(null);
      ChannelMock.findOne.mockResolvedValue({ channel_id: 'exists' });
      grouperMock.buildGroups.mockResolvedValue([
        { resolution: '720', audioFormat: null, skipVideoFolder: false, youtubeIds: ['a'] },
        { resolution: '1080', audioFormat: null, skipVideoFolder: false, youtubeIds: ['b'] },
      ]);
      const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist, { youtubeIds: ['a', 'b'], overrideSettings: {} });

      // The full map goes to every group; the post-processor looks up its own id.
      const expectedMap = { a: 'UC-artistA', b: 'UC-artistB' };
      expect(spy.mock.calls[0][0].body.ownerChannelMap).toEqual(expectedMap);
      expect(spy.mock.calls[1][0].body.ownerChannelMap).toEqual(expectedMap);
    });

    it('omits rows without a channel_id from the owner-channel map', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([
        { youtube_id: 'a', channel_id: 'UC-artistA' },
        { youtube_id: 'b', channel_id: null },
      ]);
      VideoMock.findOne.mockResolvedValue(null);
      ChannelMock.findOne.mockResolvedValue({ channel_id: 'exists' });
      const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist, { youtubeIds: ['a', 'b'], overrideSettings: {} });

      expect(spy.mock.calls[0][0].body.ownerChannelMap).toEqual({ a: 'UC-artistA' });
    });

    it('passes a playlist default_sub_folder as a soft fallback, not a hard subfolder', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([{ youtube_id: 'a', channel_id: null }]);
      VideoMock.findOne.mockResolvedValue(null);
      grouperMock.buildGroups.mockResolvedValue([
        { resolution: '1080', audioFormat: null, skipVideoFolder: false, youtubeIds: ['a'] },
      ]);
      const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(
        { ...mockPlaylist, default_sub_folder: 'PLFolder', default_rating: 'PG' },
        { youtubeIds: ['a'], overrideSettings: {} }
      );

      const body = spy.mock.calls[0][0].body;
      expect(body.overrideSettings).toMatchObject({ subfolderFallback: 'PLFolder', ratingFallback: 'PG' });
      expect(body.overrideSettings).not.toHaveProperty('subfolder');
      expect(body.overrideSettings).not.toHaveProperty('rating');
    });

    it('passes a dialog subfolder/rating override as a hard override', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([{ youtube_id: 'a', channel_id: null }]);
      VideoMock.findOne.mockResolvedValue(null);
      grouperMock.buildGroups.mockResolvedValue([
        { resolution: '1080', audioFormat: null, skipVideoFolder: false, youtubeIds: ['a'] },
      ]);
      const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(
        { ...mockPlaylist, default_sub_folder: 'PLFolder' },
        { youtubeIds: ['a'], overrideSettings: { subfolder: 'DialogFolder', rating: 'R' } }
      );

      const body = spy.mock.calls[0][0].body;
      expect(body.overrideSettings).toMatchObject({ subfolder: 'DialogFolder', rating: 'R', subfolderFallback: 'PLFolder' });
    });

    it('carries the dialog protect choice into each queued playlist job', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([{ youtube_id: 'a', channel_id: null }]);
      VideoMock.findOne.mockResolvedValue(null);
      grouperMock.buildGroups.mockResolvedValue([
        { resolution: '1080', audioFormat: null, skipVideoFolder: false, youtubeIds: ['a'] },
      ]);
      const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist, { youtubeIds: ['a'], overrideSettings: { protect: true } });

      expect(spy.mock.calls[0][0].body.overrideSettings).toMatchObject({ protect: true });
    });

    it('does not send any rating keys when neither dialog nor playlist set a rating', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([{ youtube_id: 'a', channel_id: null }]);
      VideoMock.findOne.mockResolvedValue(null);
      grouperMock.buildGroups.mockResolvedValue([
        { resolution: '1080', audioFormat: null, skipVideoFolder: false, youtubeIds: ['a'] },
      ]);
      const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist, { youtubeIds: ['a'], overrideSettings: {} });

      const overrides = spy.mock.calls[0][0].body.overrideSettings;
      expect(overrides).not.toHaveProperty('rating');
      expect(overrides).not.toHaveProperty('ratingFallback');
    });

    it('skips the already-downloaded filter when allowRedownload is set', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([{ youtube_id: 'a', channel_id: null }]);
      VideoMock.findOne.mockResolvedValue({ youtubeId: 'a' }); // already downloaded
      jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist, { youtubeIds: ['a'], overrideSettings: { allowRedownload: true } });

      expect(grouperMock.buildGroups).toHaveBeenCalled();
      expect(grouperMock.buildGroups.mock.calls[0][1]).toEqual([{ youtube_id: 'a', channel_id: null }]);
    });

    it('refreshes from YouTube before selecting videos when refreshFirst is set', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([
        { youtube_id: 'vid001', channel_id: 'UC1', channel_name: 'C' },
      ]);
      VideoMock.findOne.mockResolvedValue(null);
      ChannelMock.findOne.mockResolvedValue({ channel_id: 'UC1' });
      jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist, { refreshFirst: true });

      expect(playlistModuleMock.refreshForFollowing).toHaveBeenCalledWith(mockPlaylist, { followFromNow: false });
    });

    it('does NOT refresh from YouTube by default', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([]);
      jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist);

      expect(playlistModuleMock.refreshForFollowing).not.toHaveBeenCalled();
    });

    it('delegates to the following selector (position ASC, added_at included, no DB-level limit) when limitToRecent is set', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([]);
      jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist, { limitToRecent: true });

      const callArgs = PlaylistVideoMock.findAll.mock.calls[0][0];
      expect(callArgs.order).toEqual([['position', 'ASC']]);
      expect(callArgs.attributes).toEqual(
        ['id', 'youtube_id', 'channel_id', 'channel_name', 'title', 'duration', 'position', 'published_at', 'added_at', 'first_seen_at', 'auto_download_requested', 'auto_download_last_attempt_at']
      );
      expect(callArgs.limit).toBeUndefined();
    });

    describe('with playlist download filters', () => {
      const filteredPlaylist = { ...mockPlaylist, min_duration: 600, max_duration: null, title_filter_regex: null };
      const queuedUrls = (spy) => spy.mock.calls.map(([{ body }]) => body.urls);

      beforeEach(() => {
        PlaylistVideoMock.findAll.mockResolvedValue([
          { id: 1, youtube_id: 'short', channel_id: 'UC1', title: 'Short', duration: 30 },
          { id: 2, youtube_id: 'long', channel_id: 'UC1', title: 'Long', duration: 900 },
        ]);
        VideoMock.findOne.mockResolvedValue(null);
        ChannelMock.findOne.mockResolvedValue({ channel_id: 'UC1' });
      });

      it('download all leaves out the videos the filters skip', async () => {
        const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length }));
        await downloadModule.doPlaylistDownloads(filteredPlaylist);
        expect(queuedUrls(spy)).toEqual([['https://www.youtube.com/watch?v=long']]);
      });

      it('an explicit selection downloads a video the filters skip', async () => {
        PlaylistVideoMock.findAll.mockResolvedValue([
          { id: 1, youtube_id: 'short', channel_id: 'UC1', title: 'Short', duration: 30 },
        ]);
        const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length }));
        await downloadModule.doPlaylistDownloads(filteredPlaylist, { youtubeIds: ['short'] });
        expect(queuedUrls(spy)).toEqual([['https://www.youtube.com/watch?v=short']]);
      });

      it('a scheduled run skips filtered discoveries without spending their allowance', async () => {
        const p = { ...filteredPlaylist, auto_download_baseline_at: new Date('2026-07-01'), auto_download_baseline_id: 0 };
        const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length }));
        await downloadModule.doPlaylistDownloads(p, { limitToRecent: true, overrideSettings: { videoCount: 1 } });
        expect(queuedUrls(spy)).toEqual([['https://www.youtube.com/watch?v=long']]);
      });

      // The title pattern goes through the real Python matcher, which rejects it.
      describe('when the title filter cannot be evaluated on a scheduled run', () => {
        const brokenPlaylist = () => ({
          ...filteredPlaylist, min_duration: null, title_filter_regex: '[unclosed',
          auto_download_baseline_at: new Date('2026-07-01'), auto_download_baseline_id: 0,
        });
        const run = (p) => downloadModule.doPlaylistDownloads(p, { limitToRecent: true, overrideSettings: { videoCount: 5 } });

        beforeEach(() => {
          PlaylistVideoMock.findAll.mockResolvedValue([
            { id: 1, youtube_id: 'unselected', channel_id: 'UC1', title: 'Unselected', duration: 900 },
            { id: 2, youtube_id: 'selected', channel_id: 'UC1', title: 'Selected', duration: 900, auto_download_requested: true },
          ]);
        });

        it('fails the playlist with the reason, so the sweep is not recorded as finding nothing', async () => {
          jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length }));
          await expect(run(brokenPlaylist())).rejects.toThrow(/Download filters could not be evaluated.*Invalid regex pattern/);
        });

        it('queues the videos the user selected before failing, and holds the rest', async () => {
          const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length }));
          await run(brokenPlaylist()).catch(() => {});
          expect(queuedUrls(spy)).toEqual([['https://www.youtube.com/watch?v=selected']]);
        });

        it('reports how many videos it queued on the error', async () => {
          jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length }));
          await expect(run(brokenPlaylist())).rejects.toMatchObject({ queued: 1 });
        });
      });

      it('a scheduled run still retries a filtered video the user selected', async () => {
        const p = { ...filteredPlaylist, auto_download_baseline_at: new Date('2026-07-01'), auto_download_baseline_id: 10 };
        PlaylistVideoMock.findAll.mockResolvedValue([
          { id: 1, youtube_id: 'short', channel_id: 'UC1', title: 'Short', duration: 30, auto_download_requested: true },
        ]);
        const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length }));
        await downloadModule.doPlaylistDownloads(p, { limitToRecent: true, overrideSettings: { videoCount: 1 } });
        expect(queuedUrls(spy)).toEqual([['https://www.youtube.com/watch?v=short']]);
      });
    });

    it('uses ASC order on unlimited bulk runs (no limitToRecent)', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([]);
      jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist);

      const callArgs = PlaylistVideoMock.findAll.mock.calls[0][0];
      expect(callArgs.order).toEqual([['position', 'ASC']]);
      expect(callArgs.limit).toBeUndefined();
    });

    it('does NOT apply a limit for explicit youtubeIds downloads', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([]);
      jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

      await downloadModule.doPlaylistDownloads(mockPlaylist, { youtubeIds: ['a', 'b'], limitToRecent: true });

      const callArgs = PlaylistVideoMock.findAll.mock.calls[0][0];
      expect(callArgs.limit).toBeUndefined();
      expect(playlistModuleMock.refreshForFollowing).not.toHaveBeenCalled();
    });

    describe('limitToRecent (auto-download) selection', () => {
      const autoPlaylist = () => ({
        ...mockPlaylist,
        auto_download_baseline_at: null,
        update: jest.fn().mockResolvedValue(true),
      });

      it('the scheduled path refreshes with follow-from-now enabled', async () => {
        const p = autoPlaylist();
        PlaylistVideoMock.findAll.mockResolvedValue([]);
        await downloadModule.doPlaylistDownloads(p, { refreshFirst: true, limitToRecent: true });
        expect(playlistModuleMock.refreshForFollowing).toHaveBeenCalledWith(p, { followFromNow: true });
      });

      it.each(['PLAYLIST_TOO_LARGE', 'PLAYLIST_REFRESH_INCOMPLETE'])('recovers a legacy %s failure but keeps the sweep marked unsuccessful', async (code) => {
        const p = autoPlaylist();
        const err = new Error(code);
        playlistModuleMock.refreshForFollowing.mockRejectedValue(err);
        await expect(downloadModule.doPlaylistDownloads(p, { refreshFirst: true, limitToRecent: true })).rejects.toBe(err);
        expect(playlistModuleMock.recoverFollowingSetup).toHaveBeenCalledWith(p, err);
        expect(PlaylistVideoMock.findAll).not.toHaveBeenCalled();
      });

      it('gives discoveries and saved requests separate allowances and job labels', async () => {
        const p = { ...autoPlaylist(), auto_download_baseline_at: new Date('2026-07-01'), auto_download_baseline_id: 10 };
        PlaylistVideoMock.findAll.mockResolvedValue([
          { id: 1, youtube_id: 'old', title: 'Old', position: 1 },
          { id: 2, youtube_id: 'requested', title: 'Requested', position: 2, auto_download_requested: true },
          { id: 11, youtube_id: 'new', title: 'New', position: 3, first_seen_at: new Date('2026-07-01') },
          { id: 12, youtube_id: 'newest', title: 'Newest', position: 4, first_seen_at: new Date('2026-07-02') },
        ]);
        const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length }));
        await downloadModule.doPlaylistDownloads(p, { limitToRecent: true, overrideSettings: { videoCount: 2 } });
        expect(spy.mock.calls.map(([{ body }]) => ({ urls: body.urls, label: body.jobLabel }))).toEqual([
          { urls: ['https://www.youtube.com/watch?v=newest', 'https://www.youtube.com/watch?v=new'], label: 'Playlist: Test Playlist' },
          { urls: ['https://www.youtube.com/watch?v=requested'], label: 'Playlist Retry: Test Playlist' },
        ]);
      });

      it('does not let an already queued request consume the next run slot', async () => {
        const p = { ...autoPlaylist(), auto_download_baseline_at: new Date('2026-07-01'), auto_download_baseline_id: 10 };
        const videoActivity = require('../download/videoActivity');
        videoActivity.claim('existing-job', ['https://www.youtube.com/watch?v=aaaaaaaaaaa']);
        PlaylistVideoMock.findAll.mockResolvedValue([
          { id: 1, youtube_id: 'aaaaaaaaaaa', title: 'Active request', auto_download_requested: true },
          { id: 2, youtube_id: 'bbbbbbbbbbb', title: 'Waiting request', auto_download_requested: true },
          { id: 11, youtube_id: 'ccccccccccc', title: 'New' },
        ]);
        const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length }));
        await downloadModule.doPlaylistDownloads(p, { limitToRecent: true, overrideSettings: { videoCount: 1 } });
        expect(spy.mock.calls.map(([{ body }]) => body.urls)).toEqual([
          ['https://www.youtube.com/watch?v=ccccccccccc'], ['https://www.youtube.com/watch?v=bbbbbbbbbbb'],
        ]);
        expect(PlaylistVideoMock.update).toHaveBeenCalledWith({ auto_download_last_attempt_at: expect.any(Date) }, {
          where: { playlist_id: 'PLtest123', youtube_id: ['bbbbbbbbbbb'], auto_download_requested: true },
        });
      });

      it('admits every discovery settings group before any saved retry group', async () => {
        const p = { ...autoPlaylist(), auto_download_baseline_at: new Date('2026-07-01'), auto_download_baseline_id: 10 };
        PlaylistVideoMock.findAll.mockResolvedValue([
          { id: 11, youtube_id: 'newHD', channel_id: 'UChd', title: 'New HD' },
          { id: 12, youtube_id: 'newSD', channel_id: 'UCsd', title: 'New SD', auto_download_requested: true },
          { id: 1, youtube_id: 'retryHD', channel_id: 'UChd', title: 'Retry HD', auto_download_requested: true },
          { id: 2, youtube_id: 'retrySD', channel_id: 'UCsd', title: 'Retry SD', auto_download_requested: true },
        ]);
        ChannelMock.findOne.mockResolvedValue({});
        grouperMock.buildGroups.mockImplementation(async (_playlist, entries) => entries.map((e) => ({
          resolution: e.channel_id === 'UChd' ? '1080' : '480', audioFormat: null, skipVideoFolder: false, youtubeIds: [e.youtube_id],
        })));
        const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length }));
        const queued = await downloadModule.doPlaylistDownloads(p, { limitToRecent: true, runId: 'sweep', overrideSettings: { videoCount: 2, subfolder: 'chosen', rating: 'PG' } });
        expect(queued).toBe(4);
        expect(spy.mock.calls.map(([{ body }]) => [body.jobLabel, body.urls])).toEqual([
          ['Playlist: Test Playlist', ['https://www.youtube.com/watch?v=newHD']],
          ['Playlist: Test Playlist', ['https://www.youtube.com/watch?v=newSD']],
          ['Playlist Retry: Test Playlist', ['https://www.youtube.com/watch?v=retryHD']],
          ['Playlist Retry: Test Playlist', ['https://www.youtube.com/watch?v=retrySD']],
        ]);
        expect(spy.mock.calls.map(([{ body }]) => body)).toEqual(expect.arrayContaining([
          expect.objectContaining({ runId: 'sweep', jobLabel: 'Playlist Retry: Test Playlist',
            ownerChannelMap: { retryHD: 'UChd', retrySD: 'UCsd' },
            overrideSettings: expect.objectContaining({ subfolder: 'chosen', rating: 'PG', resolution: '480' }) }),
        ]));
        expect(PlaylistVideoMock.update).toHaveBeenCalledWith({ auto_download_last_attempt_at: expect.any(Date) }, {
          where: { playlist_id: 'PLtest123', youtube_id: ['retryHD', 'retrySD'], auto_download_requested: true },
        });
      });

      it('rotates selected retries after a queue failure without clearing their requests', async () => {
        const p = { ...autoPlaylist(), auto_download_baseline_at: new Date('2026-07-01'), auto_download_baseline_id: 10 };
        const rows = [
          { id: 1, youtube_id: 'first', title: 'First', auto_download_requested: true },
          { id: 2, youtube_id: 'second', title: 'Second', auto_download_requested: true },
        ];
        PlaylistVideoMock.findAll.mockResolvedValue(rows);
        PlaylistVideoMock.update.mockImplementation(async (values, { where }) => {
          rows.filter((row) => where.youtube_id.includes(row.youtube_id)).forEach((row) => Object.assign(row, values));
          return [1];
        });
        const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockRejectedValue(new Error('queue unavailable'));
        const options = { limitToRecent: true, overrideSettings: { videoCount: 1 } };
        await expect(downloadModule.doPlaylistDownloads(p, options)).rejects.toThrow('queue unavailable');
        await expect(downloadModule.doPlaylistDownloads(p, options)).rejects.toThrow('queue unavailable');
        expect(spy.mock.calls.map(([{ body }]) => body.urls)).toEqual([
          ['https://www.youtube.com/watch?v=first'], ['https://www.youtube.com/watch?v=second'],
        ]);
        expect(rows.map((row) => row.auto_download_requested)).toEqual([true, true]);
        expect(PlaylistVideoMock.update.mock.invocationCallOrder[0]).toBeLessThan(spy.mock.invocationCallOrder[0]);
      });

      it('rotates an admitted but unfinished request without waiting for a completion hook', async () => {
        const p = { ...autoPlaylist(), auto_download_baseline_at: new Date('2026-07-01'), auto_download_baseline_id: 10 };
        const rows = [
          { id: 1, youtube_id: 'first', title: 'First', auto_download_requested: true },
          { id: 2, youtube_id: 'second', title: 'Second', auto_download_requested: true },
        ];
        PlaylistVideoMock.findAll.mockResolvedValue(rows);
        PlaylistVideoMock.update.mockImplementation(async (values, { where }) => {
          rows.filter((row) => where.youtube_id.includes(row.youtube_id)).forEach((row) => Object.assign(row, values));
          return [1];
        });
        const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockResolvedValue({ queued: 1 });
        const options = { limitToRecent: true, overrideSettings: { videoCount: 1 } };
        await downloadModule.doPlaylistDownloads(p, options);
        // No completion hook: this models an unsuccessful or terminated job.
        await downloadModule.doPlaylistDownloads(p, options);
        expect(spy.mock.calls.map(([{ body }]) => body.urls)).toEqual([
          ['https://www.youtube.com/watch?v=first'], ['https://www.youtube.com/watch?v=second'],
        ]);
      });

      it('does not guess a starting batch when no cutoff has been established', async () => {
        const p = autoPlaylist();
        PlaylistVideoMock.findAll.mockResolvedValue([{ youtube_id: 'old', title: 'Old', position: 121 }]);
        VideoMock.findAll.mockResolvedValue([]);
        const spy = jest.spyOn(downloadModule, 'doSpecificDownloads');
        expect(await downloadModule.doPlaylistDownloads(p, { limitToRecent: true })).toBe(0);
        expect(p.update).not.toHaveBeenCalled();
        expect(spy).not.toHaveBeenCalled();
      });

      it('does not select cached entries after a failed refresh', async () => {
        const p = autoPlaylist();
        playlistModuleMock.refreshForFollowing.mockRejectedValue(new Error('refresh failed'));
        await expect(downloadModule.doPlaylistDownloads(p, { refreshFirst: true, limitToRecent: true })).rejects.toThrow('refresh failed');
        expect(PlaylistVideoMock.findAll).not.toHaveBeenCalled();
      });

      it('honors a pause saved while the refresh is running', async () => {
        const p = { ...autoPlaylist(), reload: jest.fn().mockResolvedValue(undefined) };
        playlistModuleMock.refreshForFollowing.mockImplementation(async () => {
          p.auto_download = false;
          p.auto_download_baseline_at = new Date();
          return 2;
        });
        expect(await downloadModule.doPlaylistDownloads(p, { refreshFirst: true, limitToRecent: true })).toBe(0);
        expect(PlaylistVideoMock.findAll).not.toHaveBeenCalled();
        expect(p.update).not.toHaveBeenCalled();
      });

      it('tracking run downloads a new head-inserted video and ignores the downloaded tail', async () => {
        const baseline = new Date('2026-07-01T00:00:00Z');
        const p = { ...autoPlaylist(), auto_download_baseline_at: baseline };
        PlaylistVideoMock.findAll.mockResolvedValue([
          { youtube_id: 'newTop', channel_id: null, channel_name: null, title: 'n', position: 1, added_at: new Date('2026-07-02T00:00:00Z') },
          { youtube_id: 'oldTail', channel_id: null, channel_name: null, title: 'o', position: 9, added_at: new Date('2026-06-01T00:00:00Z') },
        ]);
        VideoMock.findAll.mockResolvedValue([{ youtubeId: 'oldTail' }]);
        VideoMock.findOne.mockResolvedValue(null);
        const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

        const enqueued = await downloadModule.doPlaylistDownloads(p, { limitToRecent: true, overrideSettings: {} });

        expect(p.update).not.toHaveBeenCalled();
        expect(spy.mock.calls[0][0].body.urls).toEqual(['https://www.youtube.com/watch?v=newTop']);
        expect(enqueued).toBe(1);
      });

      it('tracking run with nothing new downloads nothing and logs the selection outcome', async () => {
        const p = { ...autoPlaylist(), auto_download_baseline_at: new Date('2026-07-01T00:00:00Z') };
        PlaylistVideoMock.findAll.mockResolvedValue([
          { youtube_id: 'old', channel_id: null, channel_name: null, title: 'o', position: 1, added_at: new Date('2026-06-01T00:00:00Z') },
        ]);
        VideoMock.findAll.mockResolvedValue([]);
        const spy = jest.spyOn(downloadModule, 'doSpecificDownloads').mockImplementation(async ({ body }) => ({ queued: body.urls.length, acceptedIds: [], alreadyActiveIds: [] }));

        const enqueued = await downloadModule.doPlaylistDownloads(p, { limitToRecent: true, overrideSettings: {} });

        expect(spy).not.toHaveBeenCalled();
        expect(enqueued).toBe(0);
      });
    });
  });

  describe('afterDownloadHook', () => {
    let PlaylistVideoMock;
    let PlaylistMock;
    let m3uGeneratorMock;
    let mediaServerSyncMock;

    beforeEach(() => {
      jest.doMock('../../models/playlistvideo', () => ({
        findAll: jest.fn(),
        update: jest.fn().mockResolvedValue([1]),
      }));
      jest.doMock('../../models/playlist', () => ({
        findAll: jest.fn(),
      }));
      jest.doMock('../m3uGenerator', () => ({
        generatePlaylistM3U: jest.fn().mockResolvedValue(true),
      }));
      jest.doMock('../mediaServers', () => ({
        mediaServerSync: {
          syncPlaylist: jest.fn().mockResolvedValue(),
        },
      }));

      PlaylistVideoMock = require('../../models/playlistvideo');
      PlaylistMock = require('../../models/playlist');
      m3uGeneratorMock = require('../m3uGenerator');
      const mediaServers = require('../mediaServers');
      mediaServerSyncMock = mediaServers.mediaServerSync;
    });

    it('is a no-op when given an empty list', async () => {
      await downloadModule.afterDownloadHook([]);

      expect(PlaylistVideoMock.findAll).not.toHaveBeenCalled();
    });

    it('is a no-op when given null or undefined', async () => {
      await downloadModule.afterDownloadHook(null);
      await downloadModule.afterDownloadHook(undefined);

      expect(PlaylistVideoMock.findAll).not.toHaveBeenCalled();
    });

    it('is a no-op when no playlists contain the downloaded videos', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([]);

      await downloadModule.afterDownloadHook(['vid001', 'vid002']);

      expect(PlaylistMock.findAll).not.toHaveBeenCalled();
      expect(m3uGeneratorMock.generatePlaylistM3U).not.toHaveBeenCalled();
    });

    it('clears saved requests only for successfully downloaded video ids', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([{ playlist_id: 'PLA' }]);
      PlaylistMock.findAll.mockResolvedValue([]);
      await downloadModule.afterDownloadHook(['successful']);
      expect(PlaylistVideoMock.update).toHaveBeenCalledWith({ auto_download_requested: false }, {
        where: { youtube_id: ['successful'] },
      });
    });

    it('calls syncPlaylist and generatePlaylistM3U exactly once per affected enabled playlist', async () => {
      // 3 youtube_ids: vid001 and vid002 belong to playlist A, vid003 to playlist B
      PlaylistVideoMock.findAll.mockResolvedValue([
        { playlist_id: 'PLA' },
        { playlist_id: 'PLA' },
        { playlist_id: 'PLB' },
      ]);
      PlaylistMock.findAll.mockResolvedValue([
        { id: 10, playlist_id: 'PLA' },
        { id: 20, playlist_id: 'PLB' },
      ]);

      await downloadModule.afterDownloadHook(['vid001', 'vid002', 'vid003']);

      expect(m3uGeneratorMock.generatePlaylistM3U).toHaveBeenCalledTimes(2);
      expect(m3uGeneratorMock.generatePlaylistM3U).toHaveBeenCalledWith(10);
      expect(m3uGeneratorMock.generatePlaylistM3U).toHaveBeenCalledWith(20);
      expect(mediaServerSyncMock.syncPlaylist).toHaveBeenCalledTimes(2);
      expect(mediaServerSyncMock.syncPlaylist).toHaveBeenCalledWith(10);
      expect(mediaServerSyncMock.syncPlaylist).toHaveBeenCalledWith(20);
    });

    it('deduplicates playlist_ids before querying playlists', async () => {
      // Two rows for the same playlist
      PlaylistVideoMock.findAll.mockResolvedValue([
        { playlist_id: 'PLA' },
        { playlist_id: 'PLA' },
      ]);
      PlaylistMock.findAll.mockResolvedValue([
        { id: 10, playlist_id: 'PLA' },
      ]);

      await downloadModule.afterDownloadHook(['vid001', 'vid002']);

      expect(m3uGeneratorMock.generatePlaylistM3U).toHaveBeenCalledTimes(1);
      expect(mediaServerSyncMock.syncPlaylist).toHaveBeenCalledTimes(1);
    });

    it('passes enabled:true filter so disabled playlists are excluded', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([
        { playlist_id: 'PLA' },
        { playlist_id: 'PLB' },
      ]);
      // Only playlist A is returned (B is disabled, filtered by the query)
      PlaylistMock.findAll.mockResolvedValue([
        { id: 10, playlist_id: 'PLA' },
      ]);

      await downloadModule.afterDownloadHook(['vid001', 'vid002']);

      expect(PlaylistMock.findAll).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ enabled: true }),
        })
      );
      expect(m3uGeneratorMock.generatePlaylistM3U).toHaveBeenCalledTimes(1);
      expect(mediaServerSyncMock.syncPlaylist).toHaveBeenCalledTimes(1);
    });

    it('continues processing other playlists when one sync fails', async () => {
      PlaylistVideoMock.findAll.mockResolvedValue([
        { playlist_id: 'PLA' },
        { playlist_id: 'PLB' },
      ]);
      PlaylistMock.findAll.mockResolvedValue([
        { id: 10, playlist_id: 'PLA' },
        { id: 20, playlist_id: 'PLB' },
      ]);
      m3uGeneratorMock.generatePlaylistM3U
        .mockRejectedValueOnce(new Error('M3U generation failed'))
        .mockResolvedValueOnce(true);

      await expect(downloadModule.afterDownloadHook(['vid001', 'vid002'])).resolves.toBeUndefined();

      expect(m3uGeneratorMock.generatePlaylistM3U).toHaveBeenCalledTimes(2);
      expect(mediaServerSyncMock.syncPlaylist).toHaveBeenCalledTimes(1);
    });
  });

  describe('event listener binding', () => {
    it('should properly bind handleConfigChange to this context', () => {
      // Clear module cache and re-require to capture the constructor behavior
      jest.resetModules();

      // Reset the configModule mock to capture the on call
      const configModuleMock = require('../configModule');
      configModuleMock.on.mockClear();

      // Re-require the downloadModule to trigger constructor
      const freshDownloadModule = require('../downloadModule');

      const newConfig = {
        preferredResolution: '4K',
        channelFilesToDownload: 10
      };

      // Verify that 'on' was called
      expect(configModuleMock.on).toHaveBeenCalledWith('change', expect.any(Function));

      // Get the bound function that was passed to configModule.on
      const boundHandler = configModuleMock.on.mock.calls[0][1];

      // Call it directly
      boundHandler(newConfig);

      // Verify it updated the module's config
      expect(freshDownloadModule.config).toEqual(newConfig);
    });
  });

  describe('getCurrentActivitySnapshot', () => {
    it('returns the executor snapshot with the last final activity attached', () => {
      mockDownloadExecutor.getActivitySnapshot = jest.fn().mockReturnValue({
        jobId: 'job-9',
        capturedAt: 111,
        terminal: false,
        activity: { state: 'downloading_video' }
      });
      const messageEmitterMock = require('../messageEmitter');
      messageEmitterMock.getLastFinalActivity.mockReturnValue({
        finalSummary: { totalDownloaded: 2 }
      });

      expect(downloadModule.getCurrentActivitySnapshot()).toEqual({
        jobId: 'job-9',
        capturedAt: 111,
        terminal: false,
        activity: { state: 'downloading_video' },
        lastFinalActivity: { finalSummary: { totalDownloaded: 2 } }
      });
    });

    it('returns an empty snapshot when no download has run', () => {
      mockDownloadExecutor.getActivitySnapshot = jest.fn().mockReturnValue(null);
      const messageEmitterMock = require('../messageEmitter');
      messageEmitterMock.getLastFinalActivity.mockReturnValue(null);

      expect(downloadModule.getCurrentActivitySnapshot()).toEqual({
        jobId: null,
        capturedAt: null,
        terminal: true,
        activity: null,
        lastFinalActivity: null
      });
    });
  });
});
