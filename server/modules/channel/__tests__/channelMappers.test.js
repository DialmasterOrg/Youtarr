/* eslint-env jest */

jest.mock('../../../logger');
jest.mock('../../tvShows/channelFolders', () => ({ channelTvFolder: jest.fn() }));

describe('channelMappers', () => {
  let channelMappers;
  let channelFolders;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();

    channelFolders = require('../../tvShows/channelFolders');
    channelFolders.channelTvFolder.mockReturnValue(null);
    channelMappers = require('../channelMappers');
  });

  describe('layout', () => {
    const channel = { id: 1, channel_id: 'UC1', url: 'u', sub_folder: 'Shows' };

    test('mapChannelToResponse reports tv when the channel has a TV folder', () => {
      channelFolders.channelTvFolder.mockReturnValue('Shows');
      expect(channelMappers.mapChannelToResponse(channel).layout).toBe('tv');
    });

    test('mapChannelToResponse reports videos when it has none', () => {
      expect(channelMappers.mapChannelToResponse(channel).layout).toBe('videos');
    });

    test('mapChannelListEntry reports tv when the channel has a TV folder', () => {
      channelFolders.channelTvFolder.mockReturnValue('Shows');
      expect(channelMappers.mapChannelListEntry(channel).layout).toBe('tv');
    });

    test('mapChannelListEntry reports videos when it has none', () => {
      expect(channelMappers.mapChannelListEntry(channel).layout).toBe('videos');
    });
  });

  describe('mapChannelToResponse', () => {
    test('should map channel database record to response format', () => {
      const channel = {
        channel_id: 'UC123',
        uploader: 'Test User',
        uploader_id: 'UC123',
        title: 'Test Channel',
        description: 'Test Description',
        url: 'https://youtube.com/@test',
        auto_download_enabled_tabs: 'video,short'
      };

      const result = channelMappers.mapChannelToResponse(channel);

      expect(result).toEqual({
        id: 'UC123',
        uploader: 'Test User',
        uploader_id: 'UC123',
        title: 'Test Channel',
        description: 'Test Description',
        url: 'https://youtube.com/@test',
        enabled: false,
        auto_download_enabled_tabs: 'video,short',
        available_tabs: null,
        sub_folder: null,
        video_quality: null,
        audio_format: null,
        min_duration: null,
        max_duration: null,
        title_filter_regex: null,
        terminated_at: null,
        layout: 'videos',
      });
    });

    test('should use default value for auto_download_enabled_tabs when null', () => {
      const channel = {
        channel_id: 'UC123',
        uploader: 'Test User',
        uploader_id: 'UC123',
        title: 'Test Channel',
        description: 'Test Description',
        url: 'https://youtube.com/@test',
        auto_download_enabled_tabs: null
      };

      const result = channelMappers.mapChannelToResponse(channel);

      expect(result.auto_download_enabled_tabs).toBe('video');
      expect(result.available_tabs).toBeNull();
      expect(result.sub_folder).toBeNull();
      expect(result.video_quality).toBeNull();
      expect(result.min_duration).toBeNull();
      expect(result.max_duration).toBeNull();
      expect(result.title_filter_regex).toBeNull();
    });
  });

  describe('mapChannelToResponse with hidden_tabs', () => {
    test('returns effective available_tabs excluding hidden tabs', () => {
      const channel = {
        channel_id: 'UC123',
        uploader: 'Test',
        uploader_id: 'UC123',
        title: 'Test',
        description: 'Test',
        url: 'https://youtube.com/@test',
        auto_download_enabled_tabs: 'video',
        available_tabs: 'videos,shorts,streams',
        hidden_tabs: 'shorts'
      };

      const result = channelMappers.mapChannelToResponse(channel);

      expect(result.available_tabs).toBe('videos,streams');
    });

    test('leaves available_tabs unchanged when hidden_tabs is null', () => {
      const channel = {
        channel_id: 'UC123',
        uploader: 'Test',
        uploader_id: 'UC123',
        title: 'Test',
        description: 'Test',
        url: 'https://youtube.com/@test',
        auto_download_enabled_tabs: 'video',
        available_tabs: 'videos,shorts',
        hidden_tabs: null
      };

      const result = channelMappers.mapChannelToResponse(channel);

      expect(result.available_tabs).toBe('videos,shorts');
    });

    test('returns null available_tabs when all detected are hidden', () => {
      const channel = {
        channel_id: 'UC123',
        uploader: 'Test',
        uploader_id: 'UC123',
        title: 'Test',
        description: 'Test',
        url: 'https://youtube.com/@test',
        auto_download_enabled_tabs: 'video',
        available_tabs: 'videos',
        hidden_tabs: 'videos'
      };

      const result = channelMappers.mapChannelToResponse(channel);

      expect(result.available_tabs).toBeNull();
    });
  });

  describe('mapChannelListEntry with hidden_tabs', () => {
    test('returns effective available_tabs excluding hidden tabs', () => {
      const channel = {
        url: 'https://youtube.com/@test',
        uploader: 'Test',
        channel_id: 'UC123',
        auto_download_enabled_tabs: 'video',
        available_tabs: 'videos,shorts,streams',
        hidden_tabs: 'shorts,streams'
      };

      const result = channelMappers.mapChannelListEntry(channel);

      expect(result.available_tabs).toBe('videos');
    });
  });

  describe('mapChannelListEntry', () => {
    test('exposes auto_removal_protected as a boolean', () => {
      const entry = channelMappers.mapChannelListEntry({
        url: 'https://youtube.com/@x',
        uploader: 'X',
        channel_id: 'UC-x',
        auto_removal_protected: 1
      });
      expect(entry.auto_removal_protected).toBe(true);

      const unprotectedEntry = channelMappers.mapChannelListEntry({
        url: 'https://youtube.com/@y',
        uploader: 'Y',
        channel_id: 'UC-y'
      });
      expect(unprotectedEntry.auto_removal_protected).toBe(false);
    });

    test('exposes auto_removal_keep_recent_count, defaulting to null', () => {
      const entry = channelMappers.mapChannelListEntry({
        url: 'https://youtube.com/@x',
        uploader: 'X',
        channel_id: 'UC-x',
        auto_removal_keep_recent_count: 25
      });
      expect(entry.auto_removal_keep_recent_count).toBe(25);

      const unsetEntry = channelMappers.mapChannelListEntry({
        url: 'https://youtube.com/@y',
        uploader: 'Y',
        channel_id: 'UC-y'
      });
      expect(unsetEntry.auto_removal_keep_recent_count).toBeNull();
    });

    test('adds tab download stats when given', () => {
      const stats = { videos: { total: 10, fetchedAt: null, downloaded: 5, ignored: 0, percent: 50 } };

      const entry = channelMappers.mapChannelListEntry({ channel_id: 'UC1', available_tabs: 'videos' }, stats);

      expect(entry.tab_download_stats).toEqual(stats);
    });

    test('omits tab download stats when none were computed', () => {
      const entry = channelMappers.mapChannelListEntry({ channel_id: 'UC1', available_tabs: 'videos' });

      expect(entry).not.toHaveProperty('tab_download_stats');
    });
  });
});

// database_id is required by API-key channel grants.
test('mapChannelListEntry includes database_id', () => {
  const result = require('../channelMappers').mapChannelListEntry({ id: 42, url: 'https://youtube.com/@test', uploader: 'Test', channel_id: 'UC123' });
  expect(result.database_id).toBe(42);
});
