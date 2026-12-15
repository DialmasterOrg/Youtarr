/* eslint-env jest */

// Mock dependencies before requiring the module under test
jest.mock('../../models/channel', () => {
  const Channel = jest.requireActual('../../models/channel');
  Channel.findAll = jest.fn();
  return Channel;
});

jest.mock('../configModule', () => ({
  directoryPath: '/mock/youtube/output',
  config: {
    preferredResolution: '1080'
  },
  getConfig: jest.fn().mockReturnValue({}),
  getDefaultSubfolder: jest.fn().mockReturnValue(null)
}));

jest.mock('../tvShows/titleShowStore', () => ({ showFiltersByChannel: jest.fn().mockResolvedValue(new Map()) }));
jest.mock('../tvShows/channelFolders', () => ({ channelTvFolder: jest.fn(() => null) }));
jest.mock('../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

const channelDownloadGrouper = require('../channelDownloadGrouper');
const Channel = require('../../models/channel');
const configModule = require('../configModule');
const titleShowStore = require('../tvShows/titleShowStore');
const channelFolders = require('../tvShows/channelFolders');
const logger = require('../../logger');
const path = require('path');

describe('ChannelDownloadGrouper', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    configModule.getConfig.mockReturnValue({});
    configModule.config.preferredResolution = '1080';
    configModule.config.defaultSkipVideoFolder = false;
  });

  describe('ChannelFilterConfig', () => {
    const { ChannelFilterConfig } = channelDownloadGrouper;

    describe('constructor', () => {
      it('should create instance with all parameters', () => {
        const filterConfig = new ChannelFilterConfig(300, 3600, 'test.*regex');

        expect(filterConfig.minDuration).toBe(300);
        expect(filterConfig.maxDuration).toBe(3600);
        expect(filterConfig.titleFilterRegex).toBe('test.*regex');
      });

      it('should create instance with null parameters', () => {
        const filterConfig = new ChannelFilterConfig(null, null, null);

        expect(filterConfig.minDuration).toBeNull();
        expect(filterConfig.maxDuration).toBeNull();
        expect(filterConfig.titleFilterRegex).toBeNull();
      });

      it('should create instance with default parameters', () => {
        const filterConfig = new ChannelFilterConfig();

        expect(filterConfig.minDuration).toBeNull();
        expect(filterConfig.maxDuration).toBeNull();
        expect(filterConfig.titleFilterRegex).toBeNull();
      });
    });

    describe('buildFilterKey', () => {
      it('should build unique key with all filters', () => {
        const filterConfig = new ChannelFilterConfig(300, 3600, 'test.*regex');
        const key = filterConfig.buildFilterKey();

        expect(key).toBe('{"min":300,"max":3600,"regex":"test.*regex","audio":null,"skipVF":false}');
      });

      it('should build unique key with null values', () => {
        const filterConfig = new ChannelFilterConfig(null, null, null);
        const key = filterConfig.buildFilterKey();

        expect(key).toBe('{"min":null,"max":null,"regex":null,"audio":null,"skipVF":false}');
      });

      it('should build different keys for different filters', () => {
        const filter1 = new ChannelFilterConfig(300, null, null);
        const filter2 = new ChannelFilterConfig(null, 3600, null);

        expect(filter1.buildFilterKey()).not.toBe(filter2.buildFilterKey());
      });

      it('should build same key for identical filters', () => {
        const filter1 = new ChannelFilterConfig(300, 3600, 'regex');
        const filter2 = new ChannelFilterConfig(300, 3600, 'regex');

        expect(filter1.buildFilterKey()).toBe(filter2.buildFilterKey());
      });
    });

    describe('hasGroupingCriteria', () => {
      it('should return true when minDuration is set', () => {
        const filterConfig = new ChannelFilterConfig(300, null, null);
        expect(filterConfig.hasGroupingCriteria()).toBe(true);
      });

      it('should return true when maxDuration is set', () => {
        const filterConfig = new ChannelFilterConfig(null, 3600, null);
        expect(filterConfig.hasGroupingCriteria()).toBe(true);
      });

      it('should return true when titleFilterRegex is set', () => {
        const filterConfig = new ChannelFilterConfig(null, null, 'test');
        expect(filterConfig.hasGroupingCriteria()).toBe(true);
      });

      it('should return true when all filters are set', () => {
        const filterConfig = new ChannelFilterConfig(300, 3600, 'test');
        expect(filterConfig.hasGroupingCriteria()).toBe(true);
      });

      it('should return false when no filters are set', () => {
        const filterConfig = new ChannelFilterConfig(null, null, null);
        expect(filterConfig.hasGroupingCriteria()).toBe(false);
      });

      it('should return false for default constructor', () => {
        const filterConfig = new ChannelFilterConfig();
        expect(filterConfig.hasGroupingCriteria()).toBe(false);
      });
    });

    describe('fromChannel', () => {
      it('should create filter config from channel record', () => {
        const channel = {
          min_duration: 300,
          max_duration: 3600,
          title_filter_regex: 'test.*regex'
        };

        const filterConfig = ChannelFilterConfig.fromChannel(channel);

        expect(filterConfig.minDuration).toBe(300);
        expect(filterConfig.maxDuration).toBe(3600);
        expect(filterConfig.titleFilterRegex).toBe('test.*regex');
      });

      it('should handle channel with null filters', () => {
        const channel = {
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        };

        const filterConfig = ChannelFilterConfig.fromChannel(channel);

        expect(filterConfig.minDuration).toBeNull();
        expect(filterConfig.maxDuration).toBeNull();
        expect(filterConfig.titleFilterRegex).toBeNull();
      });

      it('should handle partial filters', () => {
        const channel = {
          min_duration: 300,
          max_duration: null,
          title_filter_regex: null
        };

        const filterConfig = ChannelFilterConfig.fromChannel(channel);

        expect(filterConfig.minDuration).toBe(300);
        expect(filterConfig.maxDuration).toBeNull();
        expect(filterConfig.titleFilterRegex).toBeNull();
      });
    });

    describe('title show filters', () => {
      const SHOWS = [{ filterRegex: '(?i:a)', excludeRegexes: [] }];

      it('counts title show filters as grouping criteria', () => {
        expect(new ChannelFilterConfig(null, null, null, null, false, SHOWS).hasGroupingCriteria()).toBe(true);
      });

      it('tells channels with different show filters apart', () => {
        const other = [{ filterRegex: '(?i:b)', excludeRegexes: [] }];
        expect(new ChannelFilterConfig(null, null, null, null, false, SHOWS).buildFilterKey())
          .not.toBe(new ChannelFilterConfig(null, null, null, null, false, other).buildFilterKey());
      });

      it('keeps the filter key of a channel without show filters as it was', () => {
        expect(new ChannelFilterConfig(300, null, 'x', null, false, []).buildFilterKey())
          .toBe('{"min":300,"max":null,"regex":"x","audio":null,"skipVF":false}');
      });

      it('applies show filters to a channel downloading only its title shows', () => {
        const filterConfig = ChannelFilterConfig.fromChannel({ tv_show_only_downloads: true }, {}, SHOWS);
        expect(filterConfig.showFilters).toEqual(SHOWS);
      });

      it('ignores show filters of a channel downloading every video', () => {
        const filterConfig = ChannelFilterConfig.fromChannel({ tv_show_only_downloads: false }, {}, SHOWS);
        expect(filterConfig.showFilters).toBeNull();
      });

      it('ignores the switch while the channel has no title shows', () => {
        const filterConfig = ChannelFilterConfig.fromChannel({ tv_show_only_downloads: true }, {}, []);
        expect(filterConfig.hasGroupingCriteria()).toBe(false);
      });
    });

    describe('fromChannel with global flat default', () => {
      const baseChannel = {
        min_duration: null,
        max_duration: null,
        title_filter_regex: null,
        audio_format: null,
      };

      it('inherits the global default when channel setting is null', () => {
        const filterConfig = ChannelFilterConfig.fromChannel(
          { ...baseChannel, skip_video_folder: null },
          { defaultSkipVideoFolder: true }
        );
        expect(filterConfig.skipVideoFolder).toBe(true);
      });

      it('keeps per-video subfolders when channel explicitly sets false', () => {
        const filterConfig = ChannelFilterConfig.fromChannel(
          { ...baseChannel, skip_video_folder: false },
          { defaultSkipVideoFolder: true }
        );
        expect(filterConfig.skipVideoFolder).toBe(false);
      });

      it('stays flat when channel sets true and global default is off', () => {
        const filterConfig = ChannelFilterConfig.fromChannel(
          { ...baseChannel, skip_video_folder: true },
          { defaultSkipVideoFolder: false }
        );
        expect(filterConfig.skipVideoFolder).toBe(true);
      });

      it('defaults to configModule.config when no config argument is given', () => {
        configModule.config.defaultSkipVideoFolder = true;
        const filterConfig = ChannelFilterConfig.fromChannel(
          { ...baseChannel, skip_video_folder: null }
        );
        expect(filterConfig.skipVideoFolder).toBe(true);
      });
    });
  });

  describe('getEnabledChannelsWithSettings', () => {
    it('should fetch enabled channels with correct attributes', async () => {
      const mockChannels = [
        {
          channel_id: 'channel1',
          uploader: 'Uploader 1',
          sub_folder: null,
          video_quality: '1080',
          auto_download_enabled_tabs: 'all',
          min_duration: null,
          max_duration: null,
          title_filter_regex: null,
          audio_format: null
        }
      ];

      Channel.findAll.mockResolvedValue(mockChannels);

      const result = await channelDownloadGrouper.getEnabledChannelsWithSettings();

      expect(Channel.findAll).toHaveBeenCalledWith({
        where: { enabled: true },
        attributes: [
          'channel_id',
          'uploader',
          'sub_folder',
          'video_quality',
          'auto_download_enabled_tabs',
          'min_duration',
          'max_duration',
          'title_filter_regex',
          'audio_format',
          'skip_video_folder',
          'tv_show_only_downloads'
        ]
      });
      expect(result).toEqual(mockChannels);
    });

    it('should return empty array when no enabled channels exist', async () => {
      Channel.findAll.mockResolvedValue([]);

      const result = await channelDownloadGrouper.getEnabledChannelsWithSettings();

      expect(result).toEqual([]);
    });

    it('should handle database errors', async () => {
      const error = new Error('Database error');
      Channel.findAll.mockRejectedValue(error);

      await expect(
        channelDownloadGrouper.getEnabledChannelsWithSettings()
      ).rejects.toThrow('Database error');
    });
  });

  describe('groupChannels', () => {
    it('should group channels by quality only when no other differences', () => {
      const channels = [
        {
          channel_id: 'channel1',
          video_quality: '1080',
          sub_folder: null,
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        },
        {
          channel_id: 'channel2',
          video_quality: '1080',
          sub_folder: null,
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        }
      ];

      const groups = channelDownloadGrouper.groupChannels(channels, '1080');

      expect(groups).toHaveLength(1);
      expect(groups[0].quality).toBe('1080');
      expect(groups[0].subFolder).toBeNull();
      expect(groups[0].channels).toHaveLength(2);
    });

    it('should group channels separately when quality differs', () => {
      const channels = [
        {
          channel_id: 'channel1',
          video_quality: '1080',
          sub_folder: null,
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        },
        {
          channel_id: 'channel2',
          video_quality: '720',
          sub_folder: null,
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        }
      ];

      const groups = channelDownloadGrouper.groupChannels(channels, '1080');

      expect(groups).toHaveLength(2);
      expect(groups[0].quality).toBe('1080');
      expect(groups[0].channels).toHaveLength(1);
      expect(groups[1].quality).toBe('720');
      expect(groups[1].channels).toHaveLength(1);
    });

    it('should use global quality when channel quality is null', () => {
      const channels = [
        {
          channel_id: 'channel1',
          video_quality: null,
          sub_folder: null,
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        }
      ];

      const groups = channelDownloadGrouper.groupChannels(channels, '720');

      expect(groups).toHaveLength(1);
      expect(groups[0].quality).toBe('720');
    });

    it('should use channel quality over global quality', () => {
      const channels = [
        {
          channel_id: 'channel1',
          video_quality: '480',
          sub_folder: null,
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        }
      ];

      const groups = channelDownloadGrouper.groupChannels(channels, '1080');

      expect(groups).toHaveLength(1);
      expect(groups[0].quality).toBe('480');
    });

    it('should group channels separately when subfolder differs', () => {
      const channels = [
        {
          channel_id: 'channel1',
          video_quality: '1080',
          sub_folder: 'Category1',
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        },
        {
          channel_id: 'channel2',
          video_quality: '1080',
          sub_folder: 'Category2',
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        }
      ];

      const groups = channelDownloadGrouper.groupChannels(channels, '1080');

      expect(groups).toHaveLength(2);
      expect(groups[0].subFolder).toBe('Category1');
      expect(groups[1].subFolder).toBe('Category2');
    });

    it('should trim subfolder whitespace', () => {
      const channels = [
        {
          channel_id: 'channel1',
          video_quality: '1080',
          sub_folder: '  Category1  ',
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        },
        {
          channel_id: 'channel2',
          video_quality: '1080',
          sub_folder: 'Category1',
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        }
      ];

      const groups = channelDownloadGrouper.groupChannels(channels, '1080');

      expect(groups).toHaveLength(1);
      expect(groups[0].subFolder).toBe('Category1');
      expect(groups[0].channels).toHaveLength(2);
    });

    it('should treat null and empty subfolder as same (root)', () => {
      const channels = [
        {
          channel_id: 'channel1',
          video_quality: '1080',
          sub_folder: null,
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        },
        {
          channel_id: 'channel2',
          video_quality: '1080',
          sub_folder: '',
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        }
      ];

      const groups = channelDownloadGrouper.groupChannels(channels, '1080');

      expect(groups).toHaveLength(1);
      expect(groups[0].subFolder).toBeNull();
      expect(groups[0].channels).toHaveLength(2);
    });

    it('should group channels separately when filters differ', () => {
      const channels = [
        {
          channel_id: 'channel1',
          video_quality: '1080',
          sub_folder: null,
          min_duration: 300,
          max_duration: null,
          title_filter_regex: null
        },
        {
          channel_id: 'channel2',
          video_quality: '1080',
          sub_folder: null,
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        }
      ];

      const groups = channelDownloadGrouper.groupChannels(channels, '1080');

      expect(groups).toHaveLength(2);
      expect(groups[0].filterConfig.minDuration).toBe(300);
      expect(groups[1].filterConfig.minDuration).toBeNull();
    });

    it('should group channels together when all settings match', () => {
      const channels = [
        {
          channel_id: 'channel1',
          video_quality: '1080',
          sub_folder: 'Tech',
          min_duration: 300,
          max_duration: 3600,
          title_filter_regex: 'test'
        },
        {
          channel_id: 'channel2',
          video_quality: '1080',
          sub_folder: 'Tech',
          min_duration: 300,
          max_duration: 3600,
          title_filter_regex: 'test'
        }
      ];

      const groups = channelDownloadGrouper.groupChannels(channels, '1080');

      expect(groups).toHaveLength(1);
      expect(groups[0].channels).toHaveLength(2);
      expect(groups[0].quality).toBe('1080');
      expect(groups[0].subFolder).toBe('Tech');
      expect(groups[0].filterConfig.minDuration).toBe(300);
      expect(groups[0].filterConfig.maxDuration).toBe(3600);
      expect(groups[0].filterConfig.titleFilterRegex).toBe('test');
    });

    it('should handle empty channels array', () => {
      const groups = channelDownloadGrouper.groupChannels([], '1080');

      expect(groups).toHaveLength(0);
    });

    it('should default to 1080 when no global quality provided', () => {
      const channels = [
        {
          channel_id: 'channel1',
          video_quality: null,
          sub_folder: null,
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        }
      ];

      const groups = channelDownloadGrouper.groupChannels(channels, null);

      expect(groups).toHaveLength(1);
      expect(groups[0].quality).toBe('1080');
    });

    it('separates explicitly-nested channels from inheriting channels when global flat is on', () => {
      configModule.config.defaultSkipVideoFolder = true;
      const channels = [
        { channel_id: 'a', uploader: 'A', sub_folder: null, video_quality: null, min_duration: null, max_duration: null, title_filter_regex: null, audio_format: null, skip_video_folder: null },
        { channel_id: 'b', uploader: 'B', sub_folder: null, video_quality: null, min_duration: null, max_duration: null, title_filter_regex: null, audio_format: null, skip_video_folder: false },
      ];

      const groups = channelDownloadGrouper.groupChannels(channels, '1080');

      expect(groups).toHaveLength(2);
      const flags = groups.map((g) => g.filterConfig.skipVideoFolder).sort();
      expect(flags).toEqual([false, true]);
    });
  });

  describe('groupChannelsBySubfolderOnly', () => {
    it('should group channels by subfolder only', () => {
      const channels = [
        {
          channel_id: 'channel1',
          video_quality: '1080',
          sub_folder: 'Tech',
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        },
        {
          channel_id: 'channel2',
          video_quality: '720',
          sub_folder: 'Tech',
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        }
      ];

      const groups = channelDownloadGrouper.groupChannelsBySubfolderOnly(channels);

      expect(groups).toHaveLength(1);
      expect(groups[0].subFolder).toBe('Tech');
      expect(groups[0].channels).toHaveLength(2);
    });

    it('should still respect filter differences', () => {
      const channels = [
        {
          channel_id: 'channel1',
          video_quality: '1080',
          sub_folder: 'Tech',
          min_duration: 300,
          max_duration: null,
          title_filter_regex: null
        },
        {
          channel_id: 'channel2',
          video_quality: '720',
          sub_folder: 'Tech',
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        }
      ];

      const groups = channelDownloadGrouper.groupChannelsBySubfolderOnly(channels);

      expect(groups).toHaveLength(2);
    });

    it('should group channels with same subfolder and filters regardless of quality', () => {
      const channels = [
        {
          channel_id: 'channel1',
          video_quality: '1080',
          sub_folder: 'Tech',
          min_duration: 300,
          max_duration: 3600,
          title_filter_regex: 'test'
        },
        {
          channel_id: 'channel2',
          video_quality: '720',
          sub_folder: 'Tech',
          min_duration: 300,
          max_duration: 3600,
          title_filter_regex: 'test'
        }
      ];

      const groups = channelDownloadGrouper.groupChannelsBySubfolderOnly(channels);

      expect(groups).toHaveLength(1);
      expect(groups[0].channels).toHaveLength(2);
    });

    it('should handle null subfolder', () => {
      const channels = [
        {
          channel_id: 'channel1',
          video_quality: '1080',
          sub_folder: null,
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        }
      ];

      const groups = channelDownloadGrouper.groupChannelsBySubfolderOnly(channels);

      expect(groups).toHaveLength(1);
      expect(groups[0].subFolder).toBeNull();
    });
  });

  describe('buildOutputPathTemplate', () => {
    it('should build root level path when subfolder is null', () => {
      const template = channelDownloadGrouper.buildOutputPathTemplate(null);

      // Template uses .NB for byte-based truncation to avoid path length issues with UTF-8
      const expectedPath = path.join(
        '/mock/youtube/output',
        '%(uploader,channel,uploader_id).80B',
        '%(uploader,channel,uploader_id).80B - %(title).64B - %(id)s',
        '%(uploader,channel,uploader_id).80B - %(title).64B [%(id)s].%(ext)s'
      );

      expect(template).toBe(expectedPath);
    });

    it('should build subfolder path with __ prefix', () => {
      const template = channelDownloadGrouper.buildOutputPathTemplate('Tech');

      // Template uses .NB for byte-based truncation to avoid path length issues with UTF-8
      const expectedPath = path.join(
        '/mock/youtube/output',
        '__Tech',
        '%(uploader,channel,uploader_id).80B',
        '%(uploader,channel,uploader_id).80B - %(title).64B - %(id)s',
        '%(uploader,channel,uploader_id).80B - %(title).64B [%(id)s].%(ext)s'
      );

      expect(template).toBe(expectedPath);
    });

    it('should handle subfolder with special characters', () => {
      const template = channelDownloadGrouper.buildOutputPathTemplate('My Folder');

      expect(template).toContain('__My Folder');
    });

    it('should use configModule.directoryPath', () => {
      const template = channelDownloadGrouper.buildOutputPathTemplate(null);

      expect(template).toContain('/mock/youtube/output');
    });

    it('uses configured videoFilenamePrefix for grouped output paths', () => {
      configModule.getConfig.mockReturnValue({
        videoFilenamePrefix: '%(upload_date>%Y-%m-%d)s - %(title).76B'
      });

      const template = channelDownloadGrouper.buildOutputPathTemplate(null);

      expect(template).toContain('%(upload_date>%Y-%m-%d)s - %(title).76B - %(id)s');
      expect(template).toContain('%(upload_date>%Y-%m-%d)s - %(title).76B [%(id)s].%(ext)s');
    });
  });

  describe('buildThumbnailPathTemplate', () => {
    it('should build root level thumbnail path when subfolder is null', () => {
      const template = channelDownloadGrouper.buildThumbnailPathTemplate(null);

      // Template uses .NB for byte-based truncation to avoid path length issues with UTF-8
      const expectedPath = path.join(
        '/mock/youtube/output',
        '%(uploader,channel,uploader_id).80B',
        '%(uploader,channel,uploader_id).80B - %(title).64B - %(id)s',
        'poster'
      );

      expect(template).toBe(expectedPath);
    });

    it('should build subfolder thumbnail path with __ prefix', () => {
      const template = channelDownloadGrouper.buildThumbnailPathTemplate('Tech');

      // Template uses .NB for byte-based truncation to avoid path length issues with UTF-8
      const expectedPath = path.join(
        '/mock/youtube/output',
        '__Tech',
        '%(uploader,channel,uploader_id).80B',
        '%(uploader,channel,uploader_id).80B - %(title).64B - %(id)s',
        'poster'
      );

      expect(template).toBe(expectedPath);
    });

    it('should end path with poster folder', () => {
      const template = channelDownloadGrouper.buildThumbnailPathTemplate('Gaming');

      expect(template).toMatch(/poster$/);
    });

    it('uses configured videoFilenamePrefix for grouped thumbnail folder paths', () => {
      configModule.getConfig.mockReturnValue({
        videoFilenamePrefix: '%(upload_date>%Y-%m-%d)s - %(title).76B'
      });

      const template = channelDownloadGrouper.buildThumbnailPathTemplate(null);

      expect(template).toContain('%(upload_date>%Y-%m-%d)s - %(title).76B - %(id)s');
      expect(template).toMatch(/poster$/);
    });
  });

  describe('generateDownloadGroups', () => {
    it('should generate groups with output paths', async () => {
      const mockChannels = [
        {
          channel_id: 'channel1',
          uploader: 'Uploader 1',
          video_quality: '1080',
          sub_folder: null,
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        }
      ];

      Channel.findAll.mockResolvedValue(mockChannels);

      const groups = await channelDownloadGrouper.generateDownloadGroups();

      expect(groups).toHaveLength(1);
      expect(groups[0].quality).toBe('1080');
      expect(groups[0].outputPath).toBeDefined();
      expect(groups[0].thumbnailPath).toBeDefined();
      expect(groups[0].channels).toHaveLength(1);
      expect(groups[0].filterConfig).toBeDefined();
    });

    it('should use override quality for all channels when provided', async () => {
      const mockChannels = [
        {
          channel_id: 'channel1',
          video_quality: '1080',
          sub_folder: null,
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        },
        {
          channel_id: 'channel2',
          video_quality: '720',
          sub_folder: null,
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        }
      ];

      Channel.findAll.mockResolvedValue(mockChannels);

      const groups = await channelDownloadGrouper.generateDownloadGroups('480');

      expect(groups).toHaveLength(1);
      expect(groups[0].quality).toBe('480');
      expect(groups[0].channels).toHaveLength(2);
    });

    it('should respect per-channel quality when no override', async () => {
      const mockChannels = [
        {
          channel_id: 'channel1',
          video_quality: '1080',
          sub_folder: null,
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        },
        {
          channel_id: 'channel2',
          video_quality: '720',
          sub_folder: null,
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        }
      ];

      Channel.findAll.mockResolvedValue(mockChannels);

      const groups = await channelDownloadGrouper.generateDownloadGroups();

      expect(groups).toHaveLength(2);
      expect(groups.find(g => g.quality === '1080')).toBeDefined();
      expect(groups.find(g => g.quality === '720')).toBeDefined();
    });

    it('should use config preferred resolution when available', async () => {
      const mockChannels = [
        {
          channel_id: 'channel1',
          video_quality: null,
          sub_folder: null,
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        }
      ];

      Channel.findAll.mockResolvedValue(mockChannels);
      configModule.config.preferredResolution = '720';

      const groups = await channelDownloadGrouper.generateDownloadGroups();

      expect(groups).toHaveLength(1);
      expect(groups[0].quality).toBe('720');
    });

    it('should still apply filters when override quality is used', async () => {
      const mockChannels = [
        {
          channel_id: 'channel1',
          video_quality: '1080',
          sub_folder: null,
          min_duration: 300,
          max_duration: null,
          title_filter_regex: null
        },
        {
          channel_id: 'channel2',
          video_quality: '720',
          sub_folder: null,
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        }
      ];

      Channel.findAll.mockResolvedValue(mockChannels);

      const groups = await channelDownloadGrouper.generateDownloadGroups('480');

      expect(groups).toHaveLength(2);
      expect(groups[0].filterConfig.minDuration).toBe(300);
      expect(groups[1].filterConfig.minDuration).toBeNull();
    });

    it('should generate correct output and thumbnail paths', async () => {
      const mockChannels = [
        {
          channel_id: 'channel1',
          video_quality: '1080',
          sub_folder: 'Tech',
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        }
      ];

      Channel.findAll.mockResolvedValue(mockChannels);

      const groups = await channelDownloadGrouper.generateDownloadGroups();

      expect(groups[0].outputPath).toContain('__Tech');
      expect(groups[0].thumbnailPath).toContain('__Tech');
      expect(groups[0].thumbnailPath).toMatch(/poster$/);
    });

    it('includes configured videoFilenamePrefix in generated group paths', async () => {
      const mockChannels = [
        {
          channel_id: 'channel1',
          video_quality: '1080',
          sub_folder: null,
          min_duration: null,
          max_duration: null,
          title_filter_regex: null
        }
      ];

      Channel.findAll.mockResolvedValue(mockChannels);
      configModule.getConfig.mockReturnValue({
        videoFilenamePrefix: '%(upload_date>%Y-%m-%d)s - %(title).76B'
      });

      const groups = await channelDownloadGrouper.generateDownloadGroups();

      expect(groups[0].outputPath).toContain('%(upload_date>%Y-%m-%d)s - %(title).76B [%(id)s].%(ext)s');
      expect(groups[0].thumbnailPath).toContain('%(upload_date>%Y-%m-%d)s - %(title).76B - %(id)s');
    });

    it('should handle empty channels array', async () => {
      Channel.findAll.mockResolvedValue([]);

      const groups = await channelDownloadGrouper.generateDownloadGroups();

      expect(groups).toHaveLength(0);
    });

    it('should maintain filter config in groups', async () => {
      const mockChannels = [
        {
          channel_id: 'channel1',
          video_quality: '1080',
          sub_folder: null,
          min_duration: 300,
          max_duration: 3600,
          title_filter_regex: 'test.*'
        }
      ];

      Channel.findAll.mockResolvedValue(mockChannels);

      const groups = await channelDownloadGrouper.generateDownloadGroups();

      expect(groups[0].filterConfig.minDuration).toBe(300);
      expect(groups[0].filterConfig.maxDuration).toBe(3600);
      expect(groups[0].filterConfig.titleFilterRegex).toBe('test.*');
    });
  });

  describe('generateDownloadGroups with the show-only switch', () => {
    const SHOWS = [{ filterRegex: '(?i:a)', excludeRegexes: [] }];
    const channelRow = (channelId, overrides = {}) => ({
      channel_id: channelId,
      video_quality: null,
      sub_folder: 'TV Shows',
      min_duration: null,
      max_duration: null,
      title_filter_regex: null,
      audio_format: null,
      skip_video_folder: null,
      tv_show_only_downloads: false,
      ...overrides,
    });
    const summarize = (groups) => groups.map((group) => [
      group.channels.map((channel) => channel.channel_id),
      group.filterConfig.showFilters,
    ]);

    beforeEach(() => {
      channelFolders.channelTvFolder.mockImplementation((channel) => (channel.sub_folder === 'TV Shows' ? 'TV Shows' : null));
    });

    afterEach(() => {
      channelFolders.channelTvFolder.mockImplementation(() => null);
    });

    it('asks for no show filters while no channel has the switch on', async () => {
      Channel.findAll.mockResolvedValue([channelRow('tv'), channelRow('videos', { sub_folder: 'Tech' })]);

      await channelDownloadGrouper.generateDownloadGroups();
      await channelDownloadGrouper.generateDownloadGroups('480');

      expect(titleShowStore.showFiltersByChannel).not.toHaveBeenCalled();
    });

    it('keeps the filter keys of channels without the switch as they were', async () => {
      Channel.findAll.mockResolvedValue([channelRow('tv'), channelRow('videos', { sub_folder: 'Tech', min_duration: 60 })]);

      const groups = await channelDownloadGrouper.generateDownloadGroups();

      expect(groups.map((group) => group.filterConfig.buildFilterKey())).toEqual([
        '{"min":null,"max":null,"regex":null,"audio":null,"skipVF":false}',
        '{"min":60,"max":null,"regex":null,"audio":null,"skipVF":false}',
      ]);
    });

    it('loads the show filters of TV channels with the switch on, and only theirs', async () => {
      Channel.findAll.mockResolvedValue([
        channelRow('shows', { tv_show_only_downloads: true }),
        channelRow('all'),
        channelRow('resting', { sub_folder: 'Tech', tv_show_only_downloads: true }),
      ]);

      await channelDownloadGrouper.generateDownloadGroups();

      expect(titleShowStore.showFiltersByChannel).toHaveBeenCalledWith(['shows']);
    });

    it('downloads a channel limited to its title shows in its own group', async () => {
      Channel.findAll.mockResolvedValue([channelRow('shows', { tv_show_only_downloads: true }), channelRow('all')]);
      titleShowStore.showFiltersByChannel.mockResolvedValueOnce(new Map([['shows', SHOWS]]));

      const groups = await channelDownloadGrouper.generateDownloadGroups();

      expect(summarize(groups)).toEqual([[['shows'], SHOWS], [['all'], null]]);
    });

    it('keeps the show filters when a quality override groups by folder only', async () => {
      Channel.findAll.mockResolvedValue([channelRow('shows', { tv_show_only_downloads: true }), channelRow('all')]);
      titleShowStore.showFiltersByChannel.mockResolvedValueOnce(new Map([['shows', SHOWS]]));

      const groups = await channelDownloadGrouper.generateDownloadGroups('480');

      expect(summarize(groups)).toEqual([[['shows'], SHOWS], [['all'], null]]);
    });

    it('downloads a TV channel with the switch on and no active show as usual', async () => {
      Channel.findAll.mockResolvedValue([channelRow('shows', { tv_show_only_downloads: true }), channelRow('all')]);

      const groups = await channelDownloadGrouper.generateDownloadGroups();

      expect(summarize(groups)).toEqual([[['shows', 'all'], null]]);
    });

    it('downloads a channel resting as Videos with the switch on as usual', async () => {
      Channel.findAll.mockResolvedValue([
        channelRow('resting', { sub_folder: 'Tech', tv_show_only_downloads: true }),
        channelRow('other', { sub_folder: 'Tech' }),
      ]);

      const groups = await channelDownloadGrouper.generateDownloadGroups();

      expect([titleShowStore.showFiltersByChannel.mock.calls, summarize(groups)]).toEqual([[], [[['resting', 'other'], null]]]);
    });

    describe('when the show filters cannot be read', () => {
      const error = new Error('Database unavailable');
      const channels = () => [
        channelRow('shows', { tv_show_only_downloads: true }),
        channelRow('all'),
        channelRow('videos', { sub_folder: 'Tech', min_duration: 60 }),
      ];
      const keysOf = (groups) => groups.map((group) => [
        group.channels.map((channel) => channel.channel_id),
        group.filterConfig.buildFilterKey(),
      ]);
      const EXPECTED = [
        [['all'], '{"min":null,"max":null,"regex":null,"audio":null,"skipVF":false}'],
        [['videos'], '{"min":60,"max":null,"regex":null,"audio":null,"skipVF":false}'],
      ];

      beforeEach(() => {
        Channel.findAll.mockResolvedValue(channels());
        titleShowStore.showFiltersByChannel.mockRejectedValueOnce(error);
      });

      it('leaves the switch channels out and groups the others as usual', async () => {
        const groups = await channelDownloadGrouper.generateDownloadGroups();

        expect(keysOf(groups)).toEqual(EXPECTED);
      });

      it('leaves the switch channels out with a quality override too', async () => {
        const groups = await channelDownloadGrouper.generateDownloadGroups('480');

        expect(keysOf(groups)).toEqual(EXPECTED);
      });

      it('logs one warning with the error and the channels left out', async () => {
        await channelDownloadGrouper.generateDownloadGroups();

        expect(logger.warn).toHaveBeenCalledTimes(1);
        expect(logger.warn).toHaveBeenCalledWith({ err: error, channelIds: ['shows'] }, expect.any(String));
      });

      it('names the channels left out on the groups it returns', async () => {
        const groups = await channelDownloadGrouper.generateDownloadGroups();

        expect(groups.channelsLeftOut).toEqual(['shows']);
      });

      it('names the channels left out with a quality override too', async () => {
        const groups = await channelDownloadGrouper.generateDownloadGroups('480');

        expect(groups.channelsLeftOut).toEqual(['shows']);
      });

      it('names the channels left out when no channel is left to group', async () => {
        Channel.findAll.mockResolvedValue([channelRow('shows', { tv_show_only_downloads: true })]);

        const groups = await channelDownloadGrouper.generateDownloadGroups();

        expect([groups.length, groups.channelsLeftOut]).toEqual([0, ['shows']]);
      });
    });

    it('names no channel left out when the show filters are read', async () => {
      Channel.findAll.mockResolvedValue([channelRow('shows', { tv_show_only_downloads: true }), channelRow('all')]);
      titleShowStore.showFiltersByChannel.mockResolvedValueOnce(new Map([['shows', SHOWS]]));

      const groups = await channelDownloadGrouper.generateDownloadGroups();

      expect(groups.channelsLeftOut).toBeUndefined();
    });

    it('gives a lone switch channel with show filters a group that needs grouping', async () => {
      Channel.findAll.mockResolvedValue([channelRow('shows', { tv_show_only_downloads: true })]);
      titleShowStore.showFiltersByChannel.mockResolvedValueOnce(new Map([['shows', SHOWS]]));

      const groups = await channelDownloadGrouper.generateDownloadGroups();

      expect(groups.map((group) => [group.subFolder, group.filterConfig.hasGroupingCriteria()])).toEqual([['TV Shows', true]]);
    });
  });
});
