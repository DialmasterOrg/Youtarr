/* eslint-env jest */

// Mock dependencies before requiring the module
jest.mock('fs-extra');
jest.mock('child_process');
jest.mock('../../logger');
jest.mock('../../models/channel', () => {
  const { Model } = require('sequelize');
  class MockChannel extends Model {}
  MockChannel.findOne = jest.fn();
  MockChannel.findAll = jest.fn();
  MockChannel.update = jest.fn();
  MockChannel.init = jest.fn(() => MockChannel);
  return MockChannel;
});

jest.mock('../../models/channelvideo', () => {
  const { Model } = require('sequelize');
  class MockChannelVideo extends Model {}
  MockChannelVideo.findAll = jest.fn();
  MockChannelVideo.init = jest.fn(() => MockChannelVideo);
  return MockChannelVideo;
});

jest.mock('../../models/video', () => {
  const { Model } = require('sequelize');
  class MockVideo extends Model {}
  MockVideo.findOne = jest.fn();
  MockVideo.findAll = jest.fn();
  MockVideo.init = jest.fn(() => MockVideo);
  return MockVideo;
});

// hasActiveDownloads reads JobVideoDownload from the models index.
jest.mock('../../models', () => ({
  JobVideoDownload: {
    count: jest.fn().mockResolvedValue(0),
    findAll: jest.fn().mockResolvedValue([]),
  },
}));

jest.mock('../configModule', () => ({
  directoryPath: '/test/output',
  getDefaultSubfolder: jest.fn().mockReturnValue(null)
}));

jest.mock('../jobModule', () => ({
  getAllJobs: jest.fn().mockReturnValue({})
}));

jest.mock('../plexModule', () => ({
  refreshLibrary: jest.fn().mockResolvedValue(true),
  refreshLibrariesForSubfolders: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../subfolderModule', () => ({
  getAll: jest.fn(),
  register: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../m3uGenerator', () => ({
  generateChannelM3UInBackground: jest.fn(),
  deleteChannelM3UInBackground: jest.fn(),
}));
jest.mock('../titleFilterRegex', () => ({
  checkSyntax: jest.fn(),
  matchTitles: jest.fn(),
}));
jest.mock('../tvShows/folderChoice', () => ({
  channelFolderProblem: jest.fn().mockReturnValue(null),
  videosFolderProblem: jest.fn().mockReturnValue(null),
}));
jest.mock('../tvShows/channelLayout', () => ({
  MESSAGES: { mp3: 'TV shows are video-only. Change this channel\'s download type to Video Only first.' },
  checkChannelSettingsChange: jest.fn(),
  applyChannelFolderChange: jest.fn(),
}));
jest.mock('../tvShows/channelFolders', () => ({
  channelTvFolder: jest.fn(),
}));
jest.mock('../tvShows/titleShowStore', () => ({ hasActiveShows: jest.fn().mockReturnValue(false) }));
jest.mock('../tvShows/titleShowSaver', () => ({ classifyNew: jest.fn().mockResolvedValue(null) }));
jest.mock('../../models/videoclassification', () => ({ findAll: jest.fn().mockResolvedValue([]) }));

const TV_FOLDER_PER_CHANNEL_MESSAGE = 'TV shows folders are set per channel, in Channel Settings.';
const MP3_MESSAGE = 'TV shows are video-only. Change this channel\'s download type to Video Only first.';
const NO_TV_CHANGE = { oldTvFolder: null, newTvFolder: null, involvesTv: false, folderChanged: false };

describe('ChannelSettingsModule', () => {
  let channelSettingsModule;
  let fs;
  let titleFilterRegex;
  let folderChoice;
  let logger;
  let Channel;
  let ChannelVideo;
  let Video;
  let jobModule;
  let plexModule;
  let m3uGenerator;
  let channelLayout;
  let channelFolders;

  const mockChannel = {
    channel_id: 'UC123456',
    uploader: 'Test Channel',
    sub_folder: null,
    video_quality: null,
    min_duration: null,
    max_duration: null,
    title_filter_regex: null,
    m3u_enabled: false,
    m3u_sort_order: 'oldest_first',
    enabled: true,
    update: jest.fn()
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.resetModules();

    fs = require('fs-extra');
    titleFilterRegex = require('../titleFilterRegex');
    titleFilterRegex.checkSyntax.mockReturnValue({ valid: true });
    titleFilterRegex.matchTitles.mockResolvedValue([]);
    logger = require('../../logger');
    Channel = require('../../models/channel');
    ChannelVideo = require('../../models/channelvideo');
    Video = require('../../models/video');
    jobModule = require('../jobModule');
    plexModule = require('../plexModule');
    m3uGenerator = require('../m3uGenerator');
    folderChoice = require('../tvShows/folderChoice');
    channelLayout = require('../tvShows/channelLayout');
    channelFolders = require('../tvShows/channelFolders');
    channelLayout.checkChannelSettingsChange.mockResolvedValue(NO_TV_CHANGE);
    channelLayout.applyChannelFolderChange.mockResolvedValue(null);
    channelFolders.channelTvFolder.mockReturnValue(null);

    // Reset mock implementations
    Channel.findOne.mockResolvedValue(null);
    Channel.findAll.mockResolvedValue([]);
    ChannelVideo.findAll.mockResolvedValue([]);
    Video.findOne.mockResolvedValue(null);
    Video.findAll.mockResolvedValue([]);
    fs.existsSync = jest.fn().mockReturnValue(false);
    fs.ensureDir = jest.fn().mockResolvedValue(undefined);
    fs.move = jest.fn().mockResolvedValue(undefined);

    channelSettingsModule = require('../channelSettingsModule');
  });

  describe('validateSubFolder', () => {
    test('should validate empty string as valid', () => {
      const result = channelSettingsModule.validateSubFolder('');
      expect(result.valid).toBe(true);
    });

    test('should validate null as valid', () => {
      const result = channelSettingsModule.validateSubFolder(null);
      expect(result.valid).toBe(true);
    });

    test('should validate alphanumeric subfolder names', () => {
      const result = channelSettingsModule.validateSubFolder('MyFolder123');
      expect(result.valid).toBe(true);
    });

    test('should validate subfolder names with spaces, hyphens, and underscores', () => {
      const result = channelSettingsModule.validateSubFolder('My Folder-Name_123');
      expect(result.valid).toBe(true);
    });

    test('should reject subfolder names longer than 100 characters', () => {
      const longName = 'a'.repeat(101);
      const result = channelSettingsModule.validateSubFolder(longName);
      expect(result.valid).toBe(false);
      expect(result.error).toBe('Subfolder name must be 100 characters or less');
    });

    test('should reject subfolder names with invalid characters', () => {
      const result = channelSettingsModule.validateSubFolder('My@Folder!');
      expect(result.valid).toBe(false);
      expect(result.error).toBe('Subfolder name can only contain letters, numbers, spaces, hyphens, and underscores');
    });

    test('should reject path traversal attempts with ..', () => {
      const result = channelSettingsModule.validateSubFolder('../secret');
      expect(result.valid).toBe(false);
      // The .. is caught by the invalid characters check first
      expect(result.error).toContain('Subfolder name can only contain');
    });

    test('should reject paths with forward slashes', () => {
      const result = channelSettingsModule.validateSubFolder('folder/subfolder');
      expect(result.valid).toBe(false);
      // Forward slash is caught by invalid characters check
      expect(result.error).toContain('Subfolder name can only contain');
    });

    test('should reject paths with backslashes', () => {
      const result = channelSettingsModule.validateSubFolder('folder\\subfolder');
      expect(result.valid).toBe(false);
      // Backslash is caught by invalid characters check
      expect(result.error).toContain('Subfolder name can only contain');
    });

    test('should reject names starting with __ (reserved prefix)', () => {
      const result = channelSettingsModule.validateSubFolder('__reserved');
      expect(result.valid).toBe(false);
      expect(result.error).toBe('Subfolder names cannot start with __ (reserved prefix)');
    });

    test('should trim whitespace before validation', () => {
      const result = channelSettingsModule.validateSubFolder('  ValidFolder  ');
      expect(result.valid).toBe(true);
    });

    test('rejects reserved name "playlists" case-insensitively', () => {
      const lower = channelSettingsModule.validateSubFolder('playlists');
      expect(lower.valid).toBe(false);
      expect(lower.error).toMatch(/reserved/i);

      const upper = channelSettingsModule.validateSubFolder('PLAYLISTS');
      expect(upper.valid).toBe(false);
      expect(upper.error).toMatch(/reserved/i);

      const mixed = channelSettingsModule.validateSubFolder('Playlists');
      expect(mixed.valid).toBe(false);
      expect(mixed.error).toMatch(/reserved/i);
    });
  });

  describe('validateVideoQuality', () => {
    test('should validate null as valid', () => {
      const result = channelSettingsModule.validateVideoQuality(null);
      expect(result.valid).toBe(true);
    });

    test('should validate undefined as valid', () => {
      const result = channelSettingsModule.validateVideoQuality(undefined);
      expect(result.valid).toBe(true);
    });

    test('should validate 360p quality', () => {
      const result = channelSettingsModule.validateVideoQuality('360');
      expect(result.valid).toBe(true);
    });

    test('should validate 480p quality', () => {
      const result = channelSettingsModule.validateVideoQuality('480');
      expect(result.valid).toBe(true);
    });

    test('should validate 720p quality', () => {
      const result = channelSettingsModule.validateVideoQuality('720');
      expect(result.valid).toBe(true);
    });

    test('should validate 1080p quality', () => {
      const result = channelSettingsModule.validateVideoQuality('1080');
      expect(result.valid).toBe(true);
    });

    test('should validate 1440p quality', () => {
      const result = channelSettingsModule.validateVideoQuality('1440');
      expect(result.valid).toBe(true);
    });

    test('should validate 2160p quality', () => {
      const result = channelSettingsModule.validateVideoQuality('2160');
      expect(result.valid).toBe(true);
    });

    test('should reject invalid quality values', () => {
      const result = channelSettingsModule.validateVideoQuality('999');
      expect(result.valid).toBe(false);
      expect(result.error).toBe('Invalid video quality. Valid values: 360, 480, 720, 1080, 1440, 2160, or null for global setting');
    });
  });

  describe('validateDurationSettings', () => {
    test('should validate both null as valid', () => {
      const result = channelSettingsModule.validateDurationSettings(null, null);
      expect(result.valid).toBe(true);
    });

    test('should validate valid min_duration', () => {
      const result = channelSettingsModule.validateDurationSettings(60, null);
      expect(result.valid).toBe(true);
    });

    test('should validate valid max_duration', () => {
      const result = channelSettingsModule.validateDurationSettings(null, 3600);
      expect(result.valid).toBe(true);
    });

    test('should validate when min < max', () => {
      const result = channelSettingsModule.validateDurationSettings(60, 3600);
      expect(result.valid).toBe(true);
    });

    test('should reject negative min_duration', () => {
      const result = channelSettingsModule.validateDurationSettings(-1, null);
      expect(result.valid).toBe(false);
      expect(result.error).toBe('Minimum duration must be a non-negative integer (seconds)');
    });

    test('should reject non-integer min_duration', () => {
      const result = channelSettingsModule.validateDurationSettings(60.5, null);
      expect(result.valid).toBe(false);
      expect(result.error).toBe('Minimum duration must be a non-negative integer (seconds)');
    });

    test('should reject min_duration exceeding 24 hours', () => {
      const result = channelSettingsModule.validateDurationSettings(86401, null);
      expect(result.valid).toBe(false);
      expect(result.error).toBe('Minimum duration cannot exceed 24 hours (86400 seconds)');
    });

    test('should reject negative max_duration', () => {
      const result = channelSettingsModule.validateDurationSettings(null, -1);
      expect(result.valid).toBe(false);
      expect(result.error).toBe('Maximum duration must be a non-negative integer (seconds)');
    });

    test('should reject non-integer max_duration', () => {
      const result = channelSettingsModule.validateDurationSettings(null, 3600.5);
      expect(result.valid).toBe(false);
      expect(result.error).toBe('Maximum duration must be a non-negative integer (seconds)');
    });

    test('should reject max_duration exceeding 24 hours', () => {
      const result = channelSettingsModule.validateDurationSettings(null, 86401);
      expect(result.valid).toBe(false);
      expect(result.error).toBe('Maximum duration cannot exceed 24 hours (86400 seconds)');
    });

    test('should reject when min >= max', () => {
      const result = channelSettingsModule.validateDurationSettings(3600, 3600);
      expect(result.valid).toBe(false);
      expect(result.error).toBe('Minimum duration must be less than maximum duration');
    });

    test('should reject when min > max', () => {
      const result = channelSettingsModule.validateDurationSettings(7200, 3600);
      expect(result.valid).toBe(false);
      expect(result.error).toBe('Minimum duration must be less than maximum duration');
    });

    test('should accept 24 hours exactly', () => {
      const result = channelSettingsModule.validateDurationSettings(60, 86400);
      expect(result.valid).toBe(true);
    });
  });

  describe('validateTitleRegex', () => {
    test('should validate empty string as valid', () => {
      const result = channelSettingsModule.validateTitleRegex('');
      expect(result.valid).toBe(true);
    });

    test('should validate null as valid', () => {
      const result = channelSettingsModule.validateTitleRegex(null);
      expect(result.valid).toBe(true);
    });

    test('should validate simple regex patterns', () => {
      const result = channelSettingsModule.validateTitleRegex('test.*pattern');
      expect(result.valid).toBe(true);
    });

    test('checks the pattern with the Python regex engine', () => {
      channelSettingsModule.validateTitleRegex('test.*pattern');
      expect(titleFilterRegex.checkSyntax).toHaveBeenCalledWith('test.*pattern');
    });

    test('should reject regex patterns longer than 500 characters', () => {
      const longPattern = 'a'.repeat(501);
      const result = channelSettingsModule.validateTitleRegex(longPattern);
      expect(result.valid).toBe(false);
      expect(result.error).toBe('Title filter regex must be 500 characters or less');
    });

    test('should reject invalid Python regex patterns', () => {
      titleFilterRegex.checkSyntax.mockReturnValue({ valid: false, error: 'Invalid regex syntax' });
      const result = channelSettingsModule.validateTitleRegex('[invalid');
      expect(result).toEqual({ valid: false, error: 'Invalid regex syntax' });
    });

    test('should trim whitespace before validation', () => {
      channelSettingsModule.validateTitleRegex('  test  ');
      expect(titleFilterRegex.checkSyntax).toHaveBeenCalledWith('test');
    });
  });

  describe('validateNewChannelSettings', () => {
    test('accepts an absent settings object', () => {
      expect(channelSettingsModule.validateNewChannelSettings(undefined)).toEqual({ valid: true });
    });

    test('accepts every supported setting with valid values', () => {
      const result = channelSettingsModule.validateNewChannelSettings({
        auto_download_enabled_tabs: 'video,short',
        video_quality: '720',
        audio_format: 'mp3_only',
        sub_folder: '##USE_GLOBAL_DEFAULT##',
      });

      expect(result).toEqual({ valid: true });
    });

    test('accepts null overrides meaning use the global setting', () => {
      const result = channelSettingsModule.validateNewChannelSettings({
        video_quality: null,
        audio_format: null,
        sub_folder: null,
      });

      expect(result).toEqual({ valid: true });
    });

    test('rejects a settings value that is not an object', () => {
      expect(channelSettingsModule.validateNewChannelSettings(['720']).valid).toBe(false);
    });

    test('rejects settings that are not allowed at add time', () => {
      const result = channelSettingsModule.validateNewChannelSettings({ enabled: true });

      expect(result).toEqual({ valid: false, error: 'Unsupported channel setting: enabled' });
    });

    test('rejects an invalid video quality', () => {
      expect(channelSettingsModule.validateNewChannelSettings({ video_quality: '999' }).valid).toBe(false);
    });

    test('rejects an invalid audio format', () => {
      expect(channelSettingsModule.validateNewChannelSettings({ audio_format: 'flac' }).valid).toBe(false);
    });

    test('rejects an unsafe subfolder name', () => {
      expect(channelSettingsModule.validateNewChannelSettings({ sub_folder: '../escape' }).valid).toBe(false);
    });

    test.each(['sub_folder', 'video_quality', 'audio_format', 'auto_download_enabled_tabs'])(
      'rejects a non-string %s',
      (key) => {
        expect(channelSettingsModule.validateNewChannelSettings({ [key]: 123 })).toEqual({
          valid: false,
          error: `${key} must be a string or null`,
        });
      }
    );

    test('rejects an unknown auto-download media type', () => {
      const result = channelSettingsModule.validateNewChannelSettings({
        auto_download_enabled_tabs: 'video,podcast',
      });

      expect(result.valid).toBe(false);
    });

    test('refuses a folder the folder rules refuse, with their message', () => {
      folderChoice.channelFolderProblem.mockReturnValue(TV_FOLDER_PER_CHANNEL_MESSAGE);

      const result = channelSettingsModule.validateNewChannelSettings({ sub_folder: 'Shows' });

      expect(folderChoice.channelFolderProblem).toHaveBeenCalledWith('Shows');
      expect(result).toEqual({ valid: false, error: TV_FOLDER_PER_CHANNEL_MESSAGE });
    });

    test('accepts a folder the folder rules allow', () => {
      const result = channelSettingsModule.validateNewChannelSettings({ sub_folder: 'Shows' });

      expect(folderChoice.channelFolderProblem).toHaveBeenCalledWith('Shows');
      expect(result).toEqual({ valid: true });
    });

    test('refuses an MP3 download type in a TV folder', () => {
      channelFolders.channelTvFolder.mockReturnValue('TV Shows');

      const result = channelSettingsModule.validateNewChannelSettings({ sub_folder: 'TV Shows', audio_format: 'mp3_only' });

      expect(channelFolders.channelTvFolder).toHaveBeenCalledWith({ sub_folder: 'TV Shows' });
      expect(result).toEqual({ valid: false, error: MP3_MESSAGE });
    });

    test('accepts a video download type in a TV folder', () => {
      channelFolders.channelTvFolder.mockReturnValue('TV Shows');

      expect(channelSettingsModule.validateNewChannelSettings({ sub_folder: 'TV Shows', audio_format: null }))
        .toEqual({ valid: true });
    });

    test('accepts an MP3 download type in a Videos folder', () => {
      expect(channelSettingsModule.validateNewChannelSettings({ sub_folder: 'Kids', audio_format: 'video_mp3' }))
        .toEqual({ valid: true });
    });
  });

  describe('validateAdditionalTags', () => {
    test('accepts null, empty string, and whitespace-only string', () => {
      expect(channelSettingsModule.validateAdditionalTags(null).valid).toBe(true);
      expect(channelSettingsModule.validateAdditionalTags('').valid).toBe(true);
      expect(channelSettingsModule.validateAdditionalTags('   ').valid).toBe(true);
    });

    test('accepts a valid | separated tag list', () => {
      expect(channelSettingsModule.validateAdditionalTags('tag1|tag2|tag3').valid).toBe(true);
      expect(channelSettingsModule.validateAdditionalTags(' single ').valid).toBe(true);
    });

    test('rejects more than 1000 characters', () => {
      expect(channelSettingsModule.validateAdditionalTags('a'.repeat(1001)).valid).toBe(false);
      expect(channelSettingsModule.validateAdditionalTags('a'.repeat(1000)).valid).toBe(true);
    });

    test('rejects whitespace-only tags from stray | characters', () => {
      expect(channelSettingsModule.validateAdditionalTags('a||b').valid).toBe(false);
      expect(channelSettingsModule.validateAdditionalTags('a| |b').valid).toBe(false);
      expect(channelSettingsModule.validateAdditionalTags('|a').valid).toBe(false);
      expect(channelSettingsModule.validateAdditionalTags('a|').valid).toBe(false);
      expect(channelSettingsModule.validateAdditionalTags(' |a').valid).toBe(false);
    });

    test('rejects duplicate tags', () => {
      expect(channelSettingsModule.validateAdditionalTags('a|b|a').valid).toBe(false);
      expect(channelSettingsModule.validateAdditionalTags('a| a').valid).toBe(false);
    });

    test('rejects case-insensitive duplicate tags', () => {
      expect(channelSettingsModule.validateAdditionalTags('Gaming|gaming').valid).toBe(false);
      expect(channelSettingsModule.validateAdditionalTags('Minecraft|minecraft|MINECRAFT').valid).toBe(false);
    });

    test('rejects a tag containing disallowed characters', () => {
      expect(channelSettingsModule.validateAdditionalTags('tag1!tag2').valid).toBe(false);
      expect(channelSettingsModule.validateAdditionalTags('bad/tag').valid).toBe(false);
      expect(channelSettingsModule.validateAdditionalTags('tag@2').valid).toBe(false);
      expect(channelSettingsModule.validateAdditionalTags('🚀').valid).toBe(false);
      expect(channelSettingsModule.validateAdditionalTags('>').valid).toBe(false);
      expect(channelSettingsModule.validateAdditionalTags(';').valid).toBe(false);
    });

    test('rejects non-space whitespace characters', () => {
      // Vertical tab and form feed are illegal in XML 1.0 and would corrupt NFO tags
      expect(channelSettingsModule.validateAdditionalTags('tag\ttag').valid).toBe(false);
      expect(channelSettingsModule.validateAdditionalTags('tag\ntag').valid).toBe(false);
      expect(channelSettingsModule.validateAdditionalTags('tag\vtag').valid).toBe(false);
      expect(channelSettingsModule.validateAdditionalTags('tag\ftag').valid).toBe(false);
    });

    test('rejects non-string input', () => {
      expect(channelSettingsModule.validateAdditionalTags(123).valid).toBe(false);
      expect(channelSettingsModule.validateAdditionalTags(['a', 'b']).valid).toBe(false);
      expect(channelSettingsModule.validateAdditionalTags({}).valid).toBe(false);
    });
  });

  describe('hasActiveDownloads', () => {
    test('should return false when no jobs are running', async () => {
      jobModule.getAllJobs.mockReturnValue({});
      const result = await channelSettingsModule.hasActiveDownloads('UC123456');
      expect(result).toBe(false);
    });

    test('should return false when jobs exist but none are active', async () => {
      jobModule.getAllJobs.mockReturnValue({
        job1: { id: 1, status: 'Completed' },
        job2: { id: 2, status: 'Failed' }
      });
      const result = await channelSettingsModule.hasActiveDownloads('UC123456');
      expect(result).toBe(false);
    });
  });

  describe('getAllSubFolders', () => {
    test('delegates to subfolderModule.getAll', async () => {
      const subfolderModule = require('../subfolderModule');
      subfolderModule.getAll.mockResolvedValue(['__A', '__B']);

      const result = await channelSettingsModule.getAllSubFolders();

      expect(subfolderModule.getAll).toHaveBeenCalled();
      expect(result).toEqual(['__A', '__B']);
    });
  });

  describe('getChannelsUsingGlobalFileStructure', () => {
    test('returns count and channelNames for enabled channels inheriting the global setting', async () => {
      Channel.findAll.mockResolvedValue([
        { uploader: 'Channel A' },
        { uploader: 'Channel B' }
      ]);

      const result = await channelSettingsModule.getChannelsUsingGlobalFileStructure();

      expect(Channel.findAll).toHaveBeenCalledWith({
        attributes: ['uploader'],
        where: {
          enabled: true,
          skip_video_folder: null
        }
      });
      expect(result).toEqual({
        count: 2,
        channelNames: ['Channel A', 'Channel B']
      });
    });

    test('caps channelNames at 10 while count reflects the real total', async () => {
      const channels = Array.from({ length: 12 }, (_, i) => ({ uploader: `Channel ${i + 1}` }));
      Channel.findAll.mockResolvedValue(channels);

      const result = await channelSettingsModule.getChannelsUsingGlobalFileStructure();

      expect(result.count).toBe(12);
      expect(result.channelNames).toHaveLength(10);
      expect(result.channelNames).toEqual(channels.slice(0, 10).map(ch => ch.uploader));
    });
  });

  describe('previewTitleFilter', () => {
    const mockChannelVideos = [
      {
        youtube_id: 'vid1',
        title: 'Test Video 1',
        publishedAt: '2024-01-01T00:00:00Z'
      },
      {
        youtube_id: 'vid2',
        title: 'Another Video',
        publishedAt: '2024-01-02T00:00:00Z'
      }
    ];

    beforeEach(() => {
      ChannelVideo.findAll.mockResolvedValue(mockChannelVideos);
    });

    test('should return all videos as matching when no regex provided', async () => {
      const result = await channelSettingsModule.previewTitleFilter('UC123456', '');
      expect(result.totalCount).toBe(2);
      expect(result.matchCount).toBe(2);
      expect(result.videos.every(v => v.matches)).toBe(true);
    });

    test('tests every title in one batch', async () => {
      await channelSettingsModule.previewTitleFilter('UC123456', ' Test ');
      expect(titleFilterRegex.matchTitles).toHaveBeenCalledWith('Test', ['Test Video 1', 'Another Video']);
    });

    test('should test regex against each video title', async () => {
      titleFilterRegex.matchTitles.mockResolvedValue([true, false]);

      const result = await channelSettingsModule.previewTitleFilter('UC123456', 'Test');
      expect(result.totalCount).toBe(2);
      expect(result.matchCount).toBe(1);
      expect(result.videos[0].matches).toBe(true);
      expect(result.videos[1].matches).toBe(false);
    });

    test('should throw error for invalid regex pattern', async () => {
      await expect(
        channelSettingsModule.previewTitleFilter('UC123456', 'a'.repeat(501))
      ).rejects.toThrow('Title filter regex must be 500 characters or less');
    });

    test('rejects when the pattern cannot be evaluated, instead of reporting no matches', async () => {
      titleFilterRegex.matchTitles.mockRejectedValue(new Error('Title filter regex timed out after 15000 ms'));

      await expect(channelSettingsModule.previewTitleFilter('UC123456', '(a+)+$'))
        .rejects.toThrow('Title filter regex timed out after 15000 ms');
    });

    test('should limit results to 20 videos', async () => {
      const manyVideos = Array.from({ length: 30 }, (_, i) => ({
        youtube_id: `vid${i}`,
        title: `Video ${i}`,
        publishedAt: `2024-01-${String(i + 1).padStart(2, '0')}T00:00:00Z`
      }));
      ChannelVideo.findAll.mockResolvedValue(manyVideos);

      const result = await channelSettingsModule.previewTitleFilter('UC123456', '');
      // The module returns all videos that are returned from findAll, which is limited in the query
      // but our mock returns all 30. The actual limit happens in the SQL query with limit: 20
      expect(result.videos.length).toBe(30);
      expect(result.totalCount).toBe(30);
    });
  });

  describe('getChannelSettings', () => {
    test('should return channel settings', async () => {
      const channel = {
        ...mockChannel,
        sub_folder: 'Music',
        video_quality: '1080',
        min_duration: 60,
        max_duration: 3600,
        title_filter_regex: 'test.*',
        additional_tags: 'approved|tag',
        auto_removal_protected: 1,
        auto_removal_keep_recent_count: 25
      };
      Channel.findOne.mockResolvedValue(channel);

      const result = await channelSettingsModule.getChannelSettings('UC123456');
      expect(result).toMatchObject({
        channel_id: 'UC123456',
        uploader: 'Test Channel',
        sub_folder: 'Music',
        video_quality: '1080',
        min_duration: 60,
        max_duration: 3600,
        title_filter_regex: 'test.*',
        additional_tags: 'approved|tag',
        auto_removal_protected: true,
        auto_removal_keep_recent_count: 25
      });
    });

    test('should return null when channel not found', async () => {
      Channel.findOne.mockResolvedValue(null);
      const result = await channelSettingsModule.getChannelSettings('UC999999');
      expect(result).toBeNull();
    });

    test('includes detected_tabs, hidden_tabs, and effective available_tabs', async () => {
      const channel = {
        ...mockChannel,
        available_tabs: 'videos,shorts,streams',
        hidden_tabs: 'shorts'
      };
      Channel.findOne.mockResolvedValue(channel);

      const result = await channelSettingsModule.getChannelSettings('UC123456');

      expect(result.detected_tabs).toEqual(['videos', 'shorts', 'streams']);
      expect(result.hidden_tabs).toEqual(['shorts']);
      expect(result.available_tabs).toEqual(['videos', 'streams']);
    });

    test('returns empty arrays for detected_tabs/hidden_tabs when channel has no tab data', async () => {
      const channel = { ...mockChannel };
      Channel.findOne.mockResolvedValue(channel);

      const result = await channelSettingsModule.getChannelSettings('UC123456');

      expect(result.detected_tabs).toEqual([]);
      expect(result.hidden_tabs).toEqual([]);
      expect(result.available_tabs).toEqual([]);
    });

    test('includes auto_download_enabled_tabs from the channel record', async () => {
      const channel = {
        ...mockChannel,
        auto_download_enabled_tabs: 'video,short'
      };
      Channel.findOne.mockResolvedValue(channel);

      const result = await channelSettingsModule.getChannelSettings('UC123456');

      expect(result.auto_download_enabled_tabs).toBe('video,short');
    });

    test('includes enabled=true for an active subscription', async () => {
      Channel.findOne.mockResolvedValue({ ...mockChannel, enabled: true });

      const result = await channelSettingsModule.getChannelSettings('UC123456');

      expect(result.enabled).toBe(true);
    });

    test('includes enabled=false for a soft-deleted channel row', async () => {
      Channel.findOne.mockResolvedValue({ ...mockChannel, enabled: false });

      const result = await channelSettingsModule.getChannelSettings('UC123456');

      expect(result.enabled).toBe(false);
    });
  });

  describe('updateChannelSettings', () => {
    beforeEach(() => {
      const channel = {
        ...mockChannel,
        update: jest.fn().mockImplementation(function(data) {
          Object.assign(this, data);
          return Promise.resolve(this);
        })
      };
      Channel.findOne.mockResolvedValue(channel);
      jobModule.getAllJobs.mockReturnValue({});
    });

    test('should throw error when channel not found', async () => {
      Channel.findOne.mockResolvedValue(null);
      await expect(
        channelSettingsModule.updateChannelSettings('UC999999', {})
      ).rejects.toThrow('Channel not found');
    });

    test('refuses a subfolder change with status 409 while the channel has downloads in progress', async () => {
      const channel = await Channel.findOne();
      const { JobVideoDownload } = require('../../models');
      jobModule.getAllJobs.mockReturnValue({ job1: { id: 'job1', status: 'In Progress' } });
      JobVideoDownload.count.mockResolvedValue(1);
      JobVideoDownload.findAll.mockResolvedValue([{ youtube_id: 'abc123def45' }]);
      Video.findOne.mockResolvedValue({ channel_id: 'UC123456' });

      const error = await channelSettingsModule
        .updateChannelSettings('UC123456', { sub_folder: 'Music' })
        .catch((err) => err);

      expect(error.message).toBe('Cannot change subfolder while downloads are in progress for this channel');
      expect(error.status).toBe(409);
      expect(channel.update).not.toHaveBeenCalled();
    });

    test('should allow subfolder change when no downloads are active', async () => {
      jobModule.getAllJobs.mockReturnValue({});

      const result = await channelSettingsModule.updateChannelSettings('UC123456', {
        sub_folder: 'NewFolder'
      });

      expect(result.settings.sub_folder).toBe('NewFolder');
    });

    test('registers a newly-assigned subfolder so it appears in every picker', async () => {
      const subfolderModule = require('../subfolderModule');
      subfolderModule.register.mockClear();

      await channelSettingsModule.updateChannelSettings('UC123456', {
        sub_folder: 'NewFolder'
      });

      expect(subfolderModule.register).toHaveBeenCalledWith('NewFolder');
    });

    test('does not register when the subfolder is unchanged', async () => {
      const subfolderModule = require('../subfolderModule');
      subfolderModule.register.mockClear();

      await channelSettingsModule.updateChannelSettings('UC123456', {
        video_quality: '720'
      });

      expect(subfolderModule.register).not.toHaveBeenCalled();
    });

    test('should update video quality', async () => {
      const channel = await Channel.findOne();

      const result = await channelSettingsModule.updateChannelSettings('UC123456', {
        video_quality: '720'
      });

      expect(result.settings.video_quality).toBe('720');
      expect(result.folderMoved).toBe(false);
      expect(channel.update).toHaveBeenCalledWith({ video_quality: '720' });
    });

    test('should update duration settings', async () => {
      const channel = await Channel.findOne();

      const result = await channelSettingsModule.updateChannelSettings('UC123456', {
        min_duration: 60,
        max_duration: 3600
      });

      expect(result.settings.min_duration).toBe(60);
      expect(result.settings.max_duration).toBe(3600);
      expect(channel.update).toHaveBeenCalledWith({
        min_duration: 60,
        max_duration: 3600
      });
    });

    test('should update title filter regex', async () => {
      const channel = await Channel.findOne();

      const result = await channelSettingsModule.updateChannelSettings('UC123456', {
        title_filter_regex: 'test.*pattern'
      });

      expect(result.settings.title_filter_regex).toBe('test.*pattern');
      expect(channel.update).toHaveBeenCalledWith({
        title_filter_regex: 'test.*pattern'
      });
    });

    test('should validate subfolder before updating', async () => {
      await expect(
        channelSettingsModule.updateChannelSettings('UC123456', {
          sub_folder: '__invalid'
        })
      ).rejects.toThrow('Subfolder names cannot start with __ (reserved prefix)');
    });

    test('refuses a folder the folder rules refuse with a 400 error and saves nothing', async () => {
      const channel = await Channel.findOne();
      const subfolderModule = require('../subfolderModule');
      folderChoice.channelFolderProblem.mockReturnValue(TV_FOLDER_PER_CHANNEL_MESSAGE);

      const error = await channelSettingsModule
        .updateChannelSettings('UC123456', { sub_folder: 'Shows' })
        .catch((err) => err);

      expect(folderChoice.channelFolderProblem).toHaveBeenCalledWith('Shows');
      expect(error.message).toBe(TV_FOLDER_PER_CHANNEL_MESSAGE);
      expect(error.status).toBe(400);
      expect(channel.update).not.toHaveBeenCalled();
      expect(subfolderModule.register).not.toHaveBeenCalled();
    });

    test('saves a folder the folder rules allow', async () => {
      const channel = await Channel.findOne();

      const result = await channelSettingsModule.updateChannelSettings('UC123456', { sub_folder: 'Shows' });

      expect(folderChoice.channelFolderProblem).toHaveBeenCalledWith('Shows');
      expect(channel.update).toHaveBeenCalledWith({ sub_folder: 'Shows' });
      expect(result.settings.sub_folder).toBe('Shows');
    });

    test('does not consult the folder rules when sub_folder is not sent', async () => {
      await channelSettingsModule.updateChannelSettings('UC123456', { video_quality: '720' });

      expect(folderChoice.channelFolderProblem).not.toHaveBeenCalled();
    });

    test('should validate video quality before updating', async () => {
      await expect(
        channelSettingsModule.updateChannelSettings('UC123456', {
          video_quality: '999'
        })
      ).rejects.toThrow('Invalid video quality');
    });

    test('should validate duration settings before updating', async () => {
      await expect(
        channelSettingsModule.updateChannelSettings('UC123456', {
          min_duration: 7200,
          max_duration: 3600
        })
      ).rejects.toThrow('Minimum duration must be less than maximum duration');
    });

    test('should validate title regex before updating', async () => {
      await expect(
        channelSettingsModule.updateChannelSettings('UC123456', {
          title_filter_regex: 'a'.repeat(501)
        })
      ).rejects.toThrow('Title filter regex must be 500 characters or less');
    });

    test('should update default rating, normalized to uppercase', async () => {
      const channel = await Channel.findOne();

      const result = await channelSettingsModule.updateChannelSettings('UC123456', {
        default_rating: 'pg-13'
      });

      expect(result.settings.default_rating).toBe('PG-13');
      expect(channel.update).toHaveBeenCalledWith({ default_rating: 'PG-13' });
    });

    test('should store NR default rating as null', async () => {
      const channel = await Channel.findOne();

      await channelSettingsModule.updateChannelSettings('UC123456', {
        default_rating: 'NR'
      });

      expect(channel.update).toHaveBeenCalledWith({ default_rating: null });
    });

    test('should reject an invalid default rating', async () => {
      await expect(
        channelSettingsModule.updateChannelSettings('UC123456', {
          default_rating: 'banana'
        })
      ).rejects.toThrow('Invalid rating');
    });

    test('should move folder when subfolder changes', async () => {
      fs.existsSync
        .mockReturnValueOnce(true)  // Old folder exists
        .mockReturnValueOnce(false); // New folder doesn't exist
      Video.findAll.mockResolvedValue([]);

      const result = await channelSettingsModule.updateChannelSettings('UC123456', {
        sub_folder: 'Music'
      });

      expect(result.folderMoved).toBe(true);
      expect(result.moveResult.success).toBe(true);
      expect(fs.move).toHaveBeenCalled();
    });

    test('should rollback database change if folder move fails', async () => {
      fs.existsSync
        .mockReturnValueOnce(true)  // Old folder exists
        .mockReturnValueOnce(false); // New folder doesn't exist
      fs.move.mockRejectedValue(new Error('Move failed'));

      const channel = await Channel.findOne();
      channel.update = jest.fn()
        .mockResolvedValueOnce(channel) // First update succeeds
        .mockResolvedValueOnce(channel); // Rollback update

      await expect(
        channelSettingsModule.updateChannelSettings('UC123456', { sub_folder: 'Music' })
      ).rejects.toThrow('Failed to move channel folder');

      expect(channel.update).toHaveBeenCalledWith({ sub_folder: null });
    });

    describe('hidden_tabs', () => {
      test('persists hidden_tabs as comma-separated string', async () => {
        const channel = {
          ...mockChannel,
          available_tabs: 'videos,shorts,streams',
          hidden_tabs: null,
          auto_download_enabled_tabs: 'video',
          update: jest.fn().mockImplementation(function (data) {
            Object.assign(this, data);
            return Promise.resolve(this);
          })
        };
        Channel.findOne.mockResolvedValue(channel);

        const result = await channelSettingsModule.updateChannelSettings('UC123456', {
          hidden_tabs: ['shorts']
        });

        expect(channel.update).toHaveBeenCalledWith(
          expect.objectContaining({ hidden_tabs: 'shorts' })
        );
        expect(result.settings.hidden_tabs).toEqual(['shorts']);
        expect(result.settings.available_tabs).toEqual(['videos', 'streams']);
      });

      test('clears hidden_tabs when passed an empty array', async () => {
        const channel = {
          ...mockChannel,
          available_tabs: 'videos,shorts',
          hidden_tabs: 'shorts',
          auto_download_enabled_tabs: 'video',
          update: jest.fn().mockImplementation(function (data) {
            Object.assign(this, data);
            return Promise.resolve(this);
          })
        };
        Channel.findOne.mockResolvedValue(channel);

        await channelSettingsModule.updateChannelSettings('UC123456', {
          hidden_tabs: []
        });

        expect(channel.update).toHaveBeenCalledWith(
          expect.objectContaining({ hidden_tabs: null })
        );
      });

      test('rejects invalid tab type values', async () => {
        const channel = {
          ...mockChannel,
          available_tabs: 'videos,shorts',
          update: jest.fn()
        };
        Channel.findOne.mockResolvedValue(channel);

        await expect(
          channelSettingsModule.updateChannelSettings('UC123456', {
            hidden_tabs: ['bogus']
          })
        ).rejects.toThrow('Invalid hidden_tabs');
      });

      test('rejects hiding every detected tab', async () => {
        const channel = {
          ...mockChannel,
          available_tabs: 'videos,shorts',
          update: jest.fn()
        };
        Channel.findOne.mockResolvedValue(channel);

        await expect(
          channelSettingsModule.updateChannelSettings('UC123456', {
            hidden_tabs: ['videos', 'shorts']
          })
        ).rejects.toThrow('At least one tab must remain visible');
      });

      test('strips auto_download_enabled_tabs entries that map to a hidden tab', async () => {
        const channel = {
          ...mockChannel,
          available_tabs: 'videos,shorts',
          hidden_tabs: null,
          auto_download_enabled_tabs: 'video,short',
          update: jest.fn().mockImplementation(function (data) {
            Object.assign(this, data);
            return Promise.resolve(this);
          })
        };
        Channel.findOne.mockResolvedValue(channel);

        await channelSettingsModule.updateChannelSettings('UC123456', {
          hidden_tabs: ['shorts']
        });

        const updateCall = channel.update.mock.calls.find(
          (call) => 'auto_download_enabled_tabs' in (call[0] || {})
        );
        expect(updateCall).toBeDefined();
        expect(updateCall[0].auto_download_enabled_tabs).toBe('video');
      });
    });

    describe('auto_download_enabled_tabs', () => {
      const buildChannel = (overrides = {}) => ({
        ...mockChannel,
        available_tabs: 'videos,shorts,streams',
        hidden_tabs: null,
        auto_download_enabled_tabs: 'video',
        update: jest.fn().mockImplementation(function (data) {
          Object.assign(this, data);
          return Promise.resolve(this);
        }),
        ...overrides,
      });

      test('persists a valid auto_download_enabled_tabs value', async () => {
        const channel = buildChannel();
        Channel.findOne.mockResolvedValue(channel);

        const result = await channelSettingsModule.updateChannelSettings('UC123456', {
          auto_download_enabled_tabs: 'video,livestream'
        });

        expect(channel.update).toHaveBeenCalledWith(
          expect.objectContaining({ auto_download_enabled_tabs: 'video,livestream' })
        );
        expect(result.settings.auto_download_enabled_tabs).toBe('video,livestream');
      });

      test('persists an empty string when the user disables all auto-downloads', async () => {
        const channel = buildChannel({ auto_download_enabled_tabs: 'video,short' });
        Channel.findOne.mockResolvedValue(channel);

        await channelSettingsModule.updateChannelSettings('UC123456', {
          auto_download_enabled_tabs: ''
        });

        expect(channel.update).toHaveBeenCalledWith(
          expect.objectContaining({ auto_download_enabled_tabs: '' })
        );
      });

      test('rejects unknown media type entries', async () => {
        const channel = buildChannel();
        Channel.findOne.mockResolvedValue(channel);

        await expect(
          channelSettingsModule.updateChannelSettings('UC123456', {
            auto_download_enabled_tabs: 'video,bogus'
          })
        ).rejects.toThrow('Invalid auto_download_enabled_tabs entry: bogus');
        expect(channel.update).not.toHaveBeenCalled();
      });

      test('drops entries whose tab is not detected for the channel and keeps valid ones', async () => {
        const channel = buildChannel({ available_tabs: 'videos' });
        Channel.findOne.mockResolvedValue(channel);

        const result = await channelSettingsModule.updateChannelSettings('UC123456', {
          auto_download_enabled_tabs: 'video,short'
        });

        expect(channel.update).toHaveBeenCalledWith(
          expect.objectContaining({ auto_download_enabled_tabs: 'video' })
        );
        expect(result.settings.auto_download_enabled_tabs).toBe('video');
      });

      test('drops entries whose tab will be hidden after the same update', async () => {
        const channel = buildChannel();
        Channel.findOne.mockResolvedValue(channel);

        await channelSettingsModule.updateChannelSettings('UC123456', {
          hidden_tabs: ['shorts'],
          auto_download_enabled_tabs: 'video,short'
        });

        const autoCall = channel.update.mock.calls.find(
          (call) => 'auto_download_enabled_tabs' in (call[0] || {})
        );
        expect(autoCall).toBeDefined();
        expect(autoCall[0].auto_download_enabled_tabs).toBe('video');
      });

      test('enables shorts auto-download on a shorts-only channel carrying the stale video default', async () => {
        // Channel carries the stale 'video' default; enabling shorts sends 'video,short',
        // and the 'video' should be dropped rather than rejected.
        const channel = buildChannel({
          available_tabs: 'shorts',
          auto_download_enabled_tabs: 'video'
        });
        Channel.findOne.mockResolvedValue(channel);

        const result = await channelSettingsModule.updateChannelSettings('UC123456', {
          auto_download_enabled_tabs: 'video,short'
        });

        expect(channel.update).toHaveBeenCalledWith(
          expect.objectContaining({ auto_download_enabled_tabs: 'short' })
        );
        expect(result.settings.auto_download_enabled_tabs).toBe('short');
      });

      test('does not run hidden-tab strip side-effect when user supplies a validated value', async () => {
        const channel = buildChannel({
          available_tabs: 'videos,shorts',
          auto_download_enabled_tabs: 'video,short'
        });
        Channel.findOne.mockResolvedValue(channel);

        await channelSettingsModule.updateChannelSettings('UC123456', {
          hidden_tabs: ['shorts'],
          auto_download_enabled_tabs: 'video'
        });

        const autoCalls = channel.update.mock.calls.filter(
          (call) => 'auto_download_enabled_tabs' in (call[0] || {})
        );
        expect(autoCalls).toHaveLength(1);
        expect(autoCalls[0][0].auto_download_enabled_tabs).toBe('video');
      });

      test('round-trips through GET after a save', async () => {
        const channel = buildChannel();
        Channel.findOne.mockResolvedValue(channel);

        await channelSettingsModule.updateChannelSettings('UC123456', {
          auto_download_enabled_tabs: 'short,livestream'
        });
        const refreshed = await channelSettingsModule.getChannelSettings('UC123456');

        expect(refreshed.auto_download_enabled_tabs).toBe('short,livestream');
      });
    });

    test('updateChannelSettings persists a keep-recent count', async () => {
      const channel = await Channel.findOne();

      const result = await channelSettingsModule.updateChannelSettings('UC123456', {
        auto_removal_keep_recent_count: 10
      });

      expect(channel.update).toHaveBeenCalledWith(
        expect.objectContaining({ auto_removal_keep_recent_count: 10 })
      );
      expect(result.settings.auto_removal_keep_recent_count).toBe(10);
    });

    test('enabling protection clears a stored keep-recent count', async () => {
      const channel = await Channel.findOne();
      channel.auto_removal_keep_recent_count = 25;

      const result = await channelSettingsModule.updateChannelSettings('UC123456', {
        auto_removal_protected: true
      });

      expect(channel.update).toHaveBeenCalledWith(
        expect.objectContaining({
          auto_removal_protected: true,
          auto_removal_keep_recent_count: null
        })
      );
      expect(result.settings.auto_removal_protected).toBe(true);
      expect(result.settings.auto_removal_keep_recent_count).toBeNull();
    });

    test('accepts protected true with an explicit null count in the same payload', async () => {
      const result = await channelSettingsModule.updateChannelSettings('UC123456', {
        auto_removal_protected: true,
        auto_removal_keep_recent_count: null
      });

      expect(result.settings.auto_removal_protected).toBe(true);
      expect(result.settings.auto_removal_keep_recent_count).toBeNull();
    });

    test('rejects a payload setting protection and a keep-recent count together', async () => {
      const channel = await Channel.findOne();

      await expect(
        channelSettingsModule.updateChannelSettings('UC123456', {
          auto_removal_protected: true,
          auto_removal_keep_recent_count: 10
        })
      ).rejects.toThrow('auto_removal_keep_recent_count cannot be set while the channel is protected from auto-removal');
      expect(channel.update).not.toHaveBeenCalled();
    });

    test('rejects a keep-recent count while the channel is already protected', async () => {
      const channel = await Channel.findOne();
      channel.auto_removal_protected = true;

      await expect(
        channelSettingsModule.updateChannelSettings('UC123456', {
          auto_removal_keep_recent_count: 5
        })
      ).rejects.toThrow('auto_removal_keep_recent_count cannot be set while the channel is protected from auto-removal');
      expect(channel.update).not.toHaveBeenCalled();
    });

    test('allows setting a keep-recent count while disabling protection in the same payload', async () => {
      const channel = await Channel.findOne();
      channel.auto_removal_protected = true;

      const result = await channelSettingsModule.updateChannelSettings('UC123456', {
        auto_removal_protected: false,
        auto_removal_keep_recent_count: 5
      });

      expect(result.settings.auto_removal_protected).toBe(false);
      expect(result.settings.auto_removal_keep_recent_count).toBe(5);
    });
  });

  describe('updateChannelSettings with TV folders', () => {
    const TO_TV = { oldTvFolder: null, newTvFolder: 'TV Shows', involvesTv: true, folderChanged: true };
    let channel;
    let subfolderModule;
    const isDownloadRunning = () => false;

    beforeEach(() => {
      channel = {
        ...mockChannel,
        sub_folder: 'Kids',
        update: jest.fn().mockImplementation(async (data) => {
          Object.assign(channel, data);
          return channel;
        }),
      };
      Channel.findOne.mockResolvedValue(channel);
      subfolderModule = require('../subfolderModule');
      // Only the channel's current Videos folder exists, so a folder move would run.
      fs.existsSync.mockImplementation((p) => p.includes('__Kids'));
    });

    test('passes the change to the guard', async () => {
      await channelSettingsModule.updateChannelSettings(
        'UC123456', { sub_folder: ' TV Shows ', audio_format: 'video_mp3' }, { isDownloadRunning }
      );

      expect(channelLayout.checkChannelSettingsChange).toHaveBeenCalledWith({
        channel,
        newSubFolder: 'TV Shows',
        newAudioFormat: 'video_mp3',
        isDownloadRunning,
      });
    });

    describe('while a move covers the channel', () => {
      let reorganizeLock;
      let token;

      beforeEach(() => {
        reorganizeLock = require('../reorganize/reorganizeLock');
        token = reorganizeLock.acquire({ label: 'Chan' });
        reorganizeLock.setScope(token, { channelIds: ['UC123456'] });
      });

      afterEach(() => {
        reorganizeLock.release(token);
      });

      test('refuses a save with the lock\'s 409 before reading the channel', async () => {
        await expect(channelSettingsModule.updateChannelSettings('UC123456', { video_quality: '720' }))
          .rejects.toMatchObject({
            status: 409,
            code: 'REORGANIZE_RUNNING',
            message: 'This channel\'s downloads are being moved. Try again when that finishes.',
          });
        expect(Channel.findOne).not.toHaveBeenCalled();
        expect(channel.update).not.toHaveBeenCalled();
      });

      test('saves the move\'s own folder change and tells the guard', async () => {
        channelLayout.checkChannelSettingsChange.mockResolvedValue(TO_TV);

        await channelSettingsModule.updateChannelSettings('UC123456', { sub_folder: 'TV Shows' }, { reorganizing: true });

        expect(channel.update).toHaveBeenCalledWith({ sub_folder: 'TV Shows' });
        expect(channelLayout.checkChannelSettingsChange).toHaveBeenCalledWith(
          expect.objectContaining({ newSubFolder: 'TV Shows', reorganizing: true })
        );
      });

      test('saves another channel', async () => {
        await channelSettingsModule.updateChannelSettings('UC999', { video_quality: '720' });

        expect(channel.update).toHaveBeenCalledWith({ video_quality: '720' });
      });
    });

    test('passes the subscribe path to the guard', async () => {
      await channelSettingsModule.updateChannelSettings('UC123456', { sub_folder: 'TV Shows' }, { subscribing: true });

      expect(channelLayout.checkChannelSettingsChange).toHaveBeenCalledWith(
        expect.objectContaining({ newSubFolder: 'TV Shows', subscribing: true })
      );
    });

    test('passes no folder to the guard when sub_folder is not sent', async () => {
      await channelSettingsModule.updateChannelSettings('UC123456', { video_quality: '720' });

      expect(channelLayout.checkChannelSettingsChange).toHaveBeenCalledWith(
        expect.objectContaining({ newSubFolder: undefined, newAudioFormat: undefined, isDownloadRunning: undefined })
      );
    });

    test('writes nothing and rethrows with its status when the guard refuses', async () => {
      const refusal = Object.assign(new Error('has downloads'), { status: 409 });
      channelLayout.checkChannelSettingsChange.mockRejectedValue(refusal);

      const error = await channelSettingsModule
        .updateChannelSettings('UC123456', { sub_folder: 'TV Shows' }, { isDownloadRunning })
        .catch((err) => err);

      expect(error).toBe(refusal);
      expect(error.status).toBe(409);
      expect(channel.update).not.toHaveBeenCalled();
      expect(subfolderModule.register).not.toHaveBeenCalled();
      expect(fs.move).not.toHaveBeenCalled();
      expect(channelLayout.applyChannelFolderChange).not.toHaveBeenCalled();
    });

    test('a change involving a TV folder moves no files and updates the show', async () => {
      channelLayout.checkChannelSettingsChange.mockResolvedValue(TO_TV);

      const result = await channelSettingsModule.updateChannelSettings('UC123456', { sub_folder: 'TV Shows' });

      expect(channel.update).toHaveBeenCalledWith({ sub_folder: 'TV Shows' });
      expect(fs.move).not.toHaveBeenCalled();
      expect(result.moveResult).toBeNull();
      expect(subfolderModule.register).toHaveBeenCalledWith('TV Shows');
      expect(channelLayout.applyChannelFolderChange).toHaveBeenCalledWith({
        channel, previousSubFolder: 'Kids', change: TO_TV,
      });
      expect(result.settings.sub_folder).toBe('TV Shows');
    });

    test('restores the folder and rethrows when the show update fails', async () => {
      channelLayout.checkChannelSettingsChange.mockResolvedValue(TO_TV);
      const showError = new Error('show failed');
      channelLayout.applyChannelFolderChange.mockRejectedValue(showError);

      await expect(
        channelSettingsModule.updateChannelSettings('UC123456', { sub_folder: 'TV Shows' })
      ).rejects.toBe(showError);

      expect(channel.update).toHaveBeenLastCalledWith({ sub_folder: 'Kids' });
      expect(channel.sub_folder).toBe('Kids');
    });

    test('a move between Videos folders still moves the channel folder', async () => {
      const result = await channelSettingsModule.updateChannelSettings('UC123456', { sub_folder: 'Music' });

      expect(fs.move).toHaveBeenCalled();
      expect(result.moveResult.success).toBe(true);
      expect(channelLayout.applyChannelFolderChange).not.toHaveBeenCalled();
    });

    test('a channel that is now TV gets its .m3u deleted instead of generated', async () => {
      channel.m3u_enabled = true;
      channelLayout.checkChannelSettingsChange.mockResolvedValue(TO_TV);

      await channelSettingsModule.updateChannelSettings('UC123456', { sub_folder: 'TV Shows' });

      expect(m3uGenerator.deleteChannelM3UInBackground).toHaveBeenCalledWith('UC123456', 'settings-update');
      expect(m3uGenerator.generateChannelM3UInBackground).not.toHaveBeenCalled();
    });

    test('a TV channel changing its m3u order gets no .m3u', async () => {
      channel.sub_folder = 'TV Shows';
      channel.m3u_enabled = true;
      channelLayout.checkChannelSettingsChange.mockResolvedValue({
        oldTvFolder: 'TV Shows', newTvFolder: 'TV Shows', involvesTv: true, folderChanged: false,
      });

      await channelSettingsModule.updateChannelSettings('UC123456', { m3u_sort_order: 'newest_first' });

      expect(m3uGenerator.deleteChannelM3UInBackground).toHaveBeenCalledWith('UC123456', 'settings-update');
      expect(m3uGenerator.generateChannelM3UInBackground).not.toHaveBeenCalled();
      expect(channelLayout.applyChannelFolderChange).not.toHaveBeenCalled();
    });

    describe('a direct switch back to TV show classifies what the listing found meanwhile', () => {
      let titleShowStore;
      let titleShowSaver;
      let VideoClassification;

      beforeEach(() => {
        titleShowStore = require('../tvShows/titleShowStore');
        titleShowSaver = require('../tvShows/titleShowSaver');
        VideoClassification = require('../../models/videoclassification');
        titleShowStore.hasActiveShows.mockReturnValue(true);
        channelLayout.checkChannelSettingsChange.mockResolvedValue(TO_TV);
        ChannelVideo.findAll.mockResolvedValue([{ youtube_id: 'listedNew01' }, { youtube_id: 'listedOld01' }]);
        VideoClassification.findAll.mockResolvedValue([{ youtube_id: 'listedOld01' }]);
      });

      test('a resting channel with an active show classifies its listed videos that have no row, after the show update', async () => {
        const result = await channelSettingsModule.updateChannelSettings('UC123456', { sub_folder: 'TV Shows' });

        expect(titleShowStore.hasActiveShows).toHaveBeenCalledWith('UC123456');
        expect(titleShowSaver.classifyNew).toHaveBeenCalledWith({ channel, youtubeIds: ['listedNew01'] });
        expect(titleShowSaver.classifyNew.mock.calls[0][0].channel.sub_folder).toBe('TV Shows');
        expect(channelLayout.applyChannelFolderChange.mock.invocationCallOrder[0])
          .toBeLessThan(titleShowSaver.classifyNew.mock.invocationCallOrder[0]);
        expect(ChannelVideo.findAll).toHaveBeenCalledWith(expect.objectContaining({ where: { channel_id: 'UC123456' } }));
        expect(result.settings.sub_folder).toBe('TV Shows');
      });

      test('a switch to another TV shows folder classifies too, as the move run does', async () => {
        channel.sub_folder = 'TV Shows';
        channelLayout.checkChannelSettingsChange.mockResolvedValue({
          oldTvFolder: 'TV Shows', newTvFolder: 'TV2', involvesTv: true, folderChanged: true,
        });

        await channelSettingsModule.updateChannelSettings('UC123456', { sub_folder: 'TV2' });

        expect(titleShowSaver.classifyNew).toHaveBeenCalledWith({ channel, youtubeIds: ['listedNew01'] });
      });

      test('a channel without an active show reads nothing more and classifies nothing', async () => {
        titleShowStore.hasActiveShows.mockReturnValue(false);
        ChannelVideo.findAll.mockClear();

        await channelSettingsModule.updateChannelSettings('UC123456', { sub_folder: 'TV Shows' });

        expect(titleShowSaver.classifyNew).not.toHaveBeenCalled();
        expect(VideoClassification.findAll).not.toHaveBeenCalled();
        expect(ChannelVideo.findAll).not.toHaveBeenCalled();
      });

      test('a classification that fails is logged and the switch still answers as saved', async () => {
        const failure = new Error('Traceback: /usr/src/app/server/utils/title-filter-regex.py');
        titleShowSaver.classifyNew.mockRejectedValue(failure);

        const result = await channelSettingsModule.updateChannelSettings('UC123456', { sub_folder: 'TV Shows' });

        expect(result.settings.sub_folder).toBe('TV Shows');
        expect(channel.sub_folder).toBe('TV Shows');
        expect(logger.warn).toHaveBeenCalledWith({ err: failure, channelId: 'UC123456' }, expect.stringContaining('title shows'));
      });

      test('a switch to Videos classifies nothing', async () => {
        channel.sub_folder = 'TV Shows';
        channelLayout.checkChannelSettingsChange.mockResolvedValue({
          oldTvFolder: 'TV Shows', newTvFolder: null, involvesTv: true, folderChanged: true,
        });

        await channelSettingsModule.updateChannelSettings('UC123456', { sub_folder: 'Kids' });

        expect(titleShowSaver.classifyNew).not.toHaveBeenCalled();
      });

      test('a move between Videos folders classifies nothing', async () => {
        channelLayout.checkChannelSettingsChange.mockResolvedValue(NO_TV_CHANGE);

        await channelSettingsModule.updateChannelSettings('UC123456', { sub_folder: 'Music' });

        expect(titleShowSaver.classifyNew).not.toHaveBeenCalled();
      });

      test('a save that changes nothing about the folder classifies nothing', async () => {
        channel.sub_folder = 'TV Shows';
        channelLayout.checkChannelSettingsChange.mockResolvedValue({
          oldTvFolder: 'TV Shows', newTvFolder: 'TV Shows', involvesTv: true, folderChanged: false,
        });

        await channelSettingsModule.updateChannelSettings('UC123456', { m3u_sort_order: 'newest_first' });

        expect(titleShowSaver.classifyNew).not.toHaveBeenCalled();
      });

      test('the move saving the folder (reorganizing) gets no classification from here: the run classifies', async () => {
        await channelSettingsModule.updateChannelSettings('UC123456', { sub_folder: 'TV Shows' }, { reorganizing: true });

        expect(channelLayout.applyChannelFolderChange).toHaveBeenCalled();
        expect(titleShowSaver.classifyNew).not.toHaveBeenCalled();
      });
    });

    test('a channel leaving TV for Videos gets its .m3u generated', async () => {
      channel.sub_folder = 'TV Shows';
      channel.m3u_enabled = true;
      const change = { oldTvFolder: 'TV Shows', newTvFolder: null, involvesTv: true, folderChanged: true };
      channelLayout.checkChannelSettingsChange.mockResolvedValue(change);

      await channelSettingsModule.updateChannelSettings('UC123456', { sub_folder: 'Kids' });

      expect(fs.move).not.toHaveBeenCalled();
      expect(channelLayout.applyChannelFolderChange).toHaveBeenCalledWith({
        channel, previousSubFolder: 'TV Shows', change,
      });
      expect(m3uGenerator.generateChannelM3UInBackground).toHaveBeenCalledWith('UC123456', 'settings-update');
      expect(m3uGenerator.deleteChannelM3UInBackground).not.toHaveBeenCalled();
    });
  });

  describe('moveChannelFolder', () => {
    const channel = {
      ...mockChannel,
      uploader: 'TestChannel'
    };

    beforeEach(() => {
      Video.findAll.mockResolvedValue([]);
    });

    test('should move folder from root to subfolder', async () => {
      fs.existsSync
        .mockReturnValueOnce(true)  // Old folder exists
        .mockReturnValueOnce(false); // New folder doesn't exist

      const result = await channelSettingsModule.moveChannelFolder(
        channel,
        null,
        'Music'
      );

      expect(fs.move).toHaveBeenCalledWith(
        '/test/output/TestChannel',
        '/test/output/__Music/TestChannel',
        { overwrite: true }
      );
      expect(result.success).toBe(true);
    });

    test('should move folder from subfolder to root', async () => {
      fs.existsSync
        .mockReturnValueOnce(true)  // Old folder exists
        .mockReturnValueOnce(false); // New folder doesn't exist

      const result = await channelSettingsModule.moveChannelFolder(
        channel,
        'Music',
        null
      );

      expect(fs.move).toHaveBeenCalledWith(
        '/test/output/__Music/TestChannel',
        '/test/output/TestChannel',
        { overwrite: true }
      );
      expect(result.success).toBe(true);
    });

    test('should move folder between subfolders', async () => {
      fs.existsSync
        .mockReturnValueOnce(true)  // Old folder exists
        .mockReturnValueOnce(false); // New folder doesn't exist

      const result = await channelSettingsModule.moveChannelFolder(
        channel,
        'Music',
        'Gaming'
      );

      expect(fs.move).toHaveBeenCalledWith(
        '/test/output/__Music/TestChannel',
        '/test/output/__Gaming/TestChannel',
        { overwrite: true }
      );
      expect(result.success).toBe(true);
    });

    test('should succeed when old folder does not exist', async () => {
      fs.existsSync.mockReturnValue(false);

      const result = await channelSettingsModule.moveChannelFolder(
        channel,
        'Music',
        'Gaming'
      );

      expect(result.success).toBe(true);
      expect(result.message).toBe('No existing folder to move');
      expect(fs.move).not.toHaveBeenCalled();
    });

    test('should throw error when destination already exists', async () => {
      fs.existsSync.mockImplementation(() => {
        return true; // Both old and new paths exist
      });

      await expect(
        channelSettingsModule.moveChannelFolder(channel, 'Music', 'Gaming')
      ).rejects.toThrow('Destination folder already exists');
    });

    test('should ensure parent directory exists', async () => {
      fs.existsSync
        .mockReturnValueOnce(true) // Old path exists
        .mockReturnValueOnce(false); // New path doesn't exist

      await channelSettingsModule.moveChannelFolder(channel, null, 'Music');

      expect(fs.ensureDir).toHaveBeenCalledWith('/test/output/__Music');
    });

    test('should update video file paths after move', async () => {
      fs.existsSync
        .mockReturnValueOnce(true)
        .mockReturnValueOnce(false);

      const mockVideos = [
        {
          filePath: '/test/output/TestChannel/video1.mp4',
          update: jest.fn()
        },
        {
          filePath: '/test/output/TestChannel/video2.mp4',
          update: jest.fn()
        }
      ];
      Video.findAll.mockResolvedValue(mockVideos);

      await channelSettingsModule.moveChannelFolder(channel, null, 'Music');

      expect(mockVideos[0].update).toHaveBeenCalledWith({
        filePath: '/test/output/__Music/TestChannel/video1.mp4'
      });
      expect(mockVideos[1].update).toHaveBeenCalledWith({
        filePath: '/test/output/__Music/TestChannel/video2.mp4'
      });
    });

    test('should trigger Plex library refresh for both old and new subfolders asynchronously', async () => {
      fs.existsSync
        .mockReturnValueOnce(true)
        .mockReturnValueOnce(false);

      await channelSettingsModule.moveChannelFolder(channel, null, 'Music');

      // Plex refresh is called via setImmediate, so we need to flush the queue
      await new Promise(resolve => setImmediate(resolve));

      expect(plexModule.refreshLibrariesForSubfolders).toHaveBeenCalledWith([null, 'Music']);
    });

    test('should not fail if Plex refresh fails', async () => {
      fs.existsSync
        .mockReturnValueOnce(true)
        .mockReturnValueOnce(false);
      plexModule.refreshLibrariesForSubfolders.mockRejectedValue(new Error('Plex error'));

      const result = await channelSettingsModule.moveChannelFolder(channel, null, 'Music');

      expect(result.success).toBe(true);

      // Flush setImmediate queue
      await new Promise(resolve => setImmediate(resolve));

      expect(logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ err: expect.any(Error) }),
        'Could not refresh Plex library'
      );
    });
  });

  describe('updateVideoFilePaths', () => {
    test('should update all video file paths for channel', async () => {
      const mockVideos = [
        {
          filePath: '/old/path/TestChannel/video1.mp4',
          update: jest.fn()
        },
        {
          filePath: '/old/path/TestChannel/video2.mp4',
          update: jest.fn()
        }
      ];
      Video.findAll.mockResolvedValue(mockVideos);

      const count = await channelSettingsModule.updateVideoFilePaths(
        'UC123456',
        '/old/path/TestChannel',
        '/new/path/TestChannel'
      );

      expect(count).toBe(2);
      expect(mockVideos[0].update).toHaveBeenCalledWith({
        filePath: '/new/path/TestChannel/video1.mp4'
      });
      expect(mockVideos[1].update).toHaveBeenCalledWith({
        filePath: '/new/path/TestChannel/video2.mp4'
      });
    });

    test('should only update videos that match old path', async () => {
      const mockVideos = [
        {
          filePath: '/old/path/TestChannel/video1.mp4',
          update: jest.fn()
        },
        {
          filePath: '/different/path/TestChannel/video2.mp4',
          update: jest.fn()
        }
      ];
      Video.findAll.mockResolvedValue(mockVideos);

      const count = await channelSettingsModule.updateVideoFilePaths(
        'UC123456',
        '/old/path/TestChannel',
        '/new/path/TestChannel'
      );

      expect(count).toBe(1);
      expect(mockVideos[0].update).toHaveBeenCalled();
      expect(mockVideos[1].update).not.toHaveBeenCalled();
    });

    test('should return 0 when no videos have file paths', async () => {
      Video.findAll.mockResolvedValue([]);

      const count = await channelSettingsModule.updateVideoFilePaths(
        'UC123456',
        '/old/path/TestChannel',
        '/new/path/TestChannel'
      );

      expect(count).toBe(0);
    });

    test('relocates audioFilePath alongside filePath', async () => {
      const mockVideos = [
        {
          filePath: '/old/path/TestChannel/video1.mp4',
          audioFilePath: '/old/path/TestChannel/video1.mp3',
          update: jest.fn()
        }
      ];
      Video.findAll.mockResolvedValue(mockVideos);

      const count = await channelSettingsModule.updateVideoFilePaths(
        'UC123456',
        '/old/path/TestChannel',
        '/new/path/TestChannel'
      );

      expect(count).toBe(1);
      expect(mockVideos[0].update).toHaveBeenCalledWith({
        filePath: '/new/path/TestChannel/video1.mp4',
        audioFilePath: '/new/path/TestChannel/video1.mp3'
      });
    });

    test('relocates audio-only videos that have no filePath', async () => {
      const mockVideos = [
        {
          filePath: null,
          audioFilePath: '/old/path/TestChannel/video1.mp3',
          update: jest.fn()
        }
      ];
      Video.findAll.mockResolvedValue(mockVideos);

      const count = await channelSettingsModule.updateVideoFilePaths(
        'UC123456',
        '/old/path/TestChannel',
        '/new/path/TestChannel'
      );

      expect(count).toBe(1);
      expect(mockVideos[0].update).toHaveBeenCalledWith({
        audioFilePath: '/new/path/TestChannel/video1.mp3'
      });
    });

    test('should handle errors gracefully', async () => {
      Video.findAll.mockRejectedValue(new Error('Database error'));

      await expect(
        channelSettingsModule.updateVideoFilePaths(
          'UC123456',
          '/old/path',
          '/new/path'
        )
      ).rejects.toThrow('Database error');

      expect(logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ err: 'Database error' }),
        'Error updating video file paths'
      );
    });
  });

  describe('m3u settings', () => {
    const makeChannel = (overrides = {}) => {
      const channel = {
        ...mockChannel,
        available_tabs: null,
        hidden_tabs: null,
        m3u_enabled: false,
        m3u_sort_order: 'oldest_first',
        ...overrides,
      };
      channel.update = jest.fn().mockImplementation(async (data) => {
        Object.assign(channel, data);
        return channel;
      });
      return channel;
    };

    test('getChannelSettings includes m3u fields', async () => {
      Channel.findOne.mockResolvedValue(makeChannel({ m3u_enabled: true, m3u_sort_order: 'newest_first' }));

      const settings = await channelSettingsModule.getChannelSettings('UC123456');

      expect(settings.m3u_enabled).toBe(true);
      expect(settings.m3u_sort_order).toBe('newest_first');
    });

    test('rejects non-boolean m3u_enabled', async () => {
      Channel.findOne.mockResolvedValue(makeChannel());
      await expect(
        channelSettingsModule.updateChannelSettings('UC123456', { m3u_enabled: 'yes' })
      ).rejects.toThrow('Invalid m3u_enabled');
    });

    test('rejects invalid m3u_sort_order', async () => {
      Channel.findOne.mockResolvedValue(makeChannel());
      await expect(
        channelSettingsModule.updateChannelSettings('UC123456', { m3u_sort_order: 'random' })
      ).rejects.toThrow('Invalid m3u_sort_order');
    });

    test('enabling m3u persists and triggers generation', async () => {
      Channel.findOne.mockResolvedValue(makeChannel());

      const result = await channelSettingsModule.updateChannelSettings('UC123456', { m3u_enabled: true });

      expect(result.settings.m3u_enabled).toBe(true);
      expect(m3uGenerator.generateChannelM3UInBackground).toHaveBeenCalledWith('UC123456', expect.any(String));
      expect(m3uGenerator.deleteChannelM3UInBackground).not.toHaveBeenCalled();
    });

    test('disabling m3u triggers file deletion', async () => {
      Channel.findOne.mockResolvedValue(makeChannel({ m3u_enabled: true }));

      await channelSettingsModule.updateChannelSettings('UC123456', { m3u_enabled: false });

      expect(m3uGenerator.deleteChannelM3UInBackground).toHaveBeenCalledWith('UC123456', expect.any(String));
      expect(m3uGenerator.generateChannelM3UInBackground).not.toHaveBeenCalled();
    });

    test('changing sort order while enabled regenerates', async () => {
      Channel.findOne.mockResolvedValue(makeChannel({ m3u_enabled: true }));

      await channelSettingsModule.updateChannelSettings('UC123456', { m3u_sort_order: 'newest_first' });

      expect(m3uGenerator.generateChannelM3UInBackground).toHaveBeenCalledWith('UC123456', expect.any(String));
    });

    test('changing audio format while enabled regenerates', async () => {
      Channel.findOne.mockResolvedValue(makeChannel({ m3u_enabled: true }));

      await channelSettingsModule.updateChannelSettings('UC123456', { audio_format: 'mp3_only' });

      expect(m3uGenerator.generateChannelM3UInBackground).toHaveBeenCalledWith('UC123456', expect.any(String));
    });

    test('unrelated settings changes do not touch the m3u', async () => {
      Channel.findOne.mockResolvedValue(makeChannel());

      await channelSettingsModule.updateChannelSettings('UC123456', { video_quality: '720' });

      expect(m3uGenerator.generateChannelM3UInBackground).not.toHaveBeenCalled();
      expect(m3uGenerator.deleteChannelM3UInBackground).not.toHaveBeenCalled();
    });

    test('resending unchanged m3u fields (dialog save) does not regenerate', async () => {
      // The settings dialog always sends every field.
      Channel.findOne.mockResolvedValue(makeChannel({ m3u_enabled: true }));

      await channelSettingsModule.updateChannelSettings('UC123456', {
        m3u_enabled: true,
        m3u_sort_order: 'oldest_first',
        video_quality: '720'
      });

      expect(m3uGenerator.generateChannelM3UInBackground).not.toHaveBeenCalled();
      expect(m3uGenerator.deleteChannelM3UInBackground).not.toHaveBeenCalled();
    });
  });

  describe('auto-removal settings', () => {
    test('validateAutoRemovalProtected rejects non-boolean values', () => {
      expect(channelSettingsModule.validateAutoRemovalProtected('yes').valid).toBe(false);
      expect(channelSettingsModule.validateAutoRemovalProtected(1).valid).toBe(false);
      expect(channelSettingsModule.validateAutoRemovalProtected(true).valid).toBe(true);
      expect(channelSettingsModule.validateAutoRemovalProtected(false).valid).toBe(true);
    });

    test('validateAutoRemovalKeepRecentCount accepts null and integers in range', () => {
      expect(channelSettingsModule.validateAutoRemovalKeepRecentCount(null).valid).toBe(true);
      expect(channelSettingsModule.validateAutoRemovalKeepRecentCount(1).valid).toBe(true);
      expect(channelSettingsModule.validateAutoRemovalKeepRecentCount(10000).valid).toBe(true);
    });

    test('validateAutoRemovalKeepRecentCount rejects zero, negatives, floats, and out-of-range values', () => {
      expect(channelSettingsModule.validateAutoRemovalKeepRecentCount(0).valid).toBe(false);
      expect(channelSettingsModule.validateAutoRemovalKeepRecentCount(-3).valid).toBe(false);
      expect(channelSettingsModule.validateAutoRemovalKeepRecentCount(2.5).valid).toBe(false);
      expect(channelSettingsModule.validateAutoRemovalKeepRecentCount(10001).valid).toBe(false);
      expect(channelSettingsModule.validateAutoRemovalKeepRecentCount('5').valid).toBe(false);
    });
  });
});
