/* eslint-env jest */

const { Op } = require('sequelize');
const mockFactories = require('./mockFactories');

jest.mock('fs');
jest.mock('child_process');
jest.mock('../../../logger');
jest.mock('../../../models/channel', () => mockFactories.mockChannelModel());
jest.mock('../../configModule', () => mockFactories.mockConfigModule());
jest.mock('../../filesystem', () => mockFactories.mockFilesystem());
jest.mock('../../m3uGenerator', () => ({
  generateChannelM3UInBackground: jest.fn(),
  deleteChannelM3UInBackground: jest.fn(),
}));
jest.mock('../../tvShows/channelFolders', () => ({
  channelTvFolder: jest.fn().mockReturnValue(null),
  layoutWhere: jest.fn(),
}));
jest.mock('../tabDownloadStats', () => ({ getForChannels: jest.fn().mockResolvedValue(new Map()) }));
jest.mock('../../tvShows/libraryLayouts', () => ({ hasTvFolders: jest.fn().mockReturnValue(false) }));

describe('channelCatalog', () => {
  let channelCatalog;
  let Channel;
  let logger;
  let m3uGenerator;
  let tabDownloadStats;
  let channelFolders;
  let libraryLayouts;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.resetModules();

    Channel = require('../../../models/channel');
    Channel.findOne.mockResolvedValue(null);

    logger = require('../../../logger');
    m3uGenerator = require('../../m3uGenerator');
    tabDownloadStats = require('../tabDownloadStats');
    channelFolders = require('../../tvShows/channelFolders');
    channelFolders.channelTvFolder.mockReturnValue(null);
    libraryLayouts = require('../../tvShows/libraryLayouts');
    libraryLayouts.hasTvFolders.mockReturnValue(false);

    channelCatalog = require('../channelCatalog');
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('readChannels', () => {
    test('should read channels from file and fetch from database', async () => {
      const mockChannels = [
        {
          url: 'https://youtube.com/@channel1',
          uploader: 'Channel 1',
          channel_id: 'UC111',
          enabled: true,
          auto_download_enabled_tabs: 'video,short',
          available_tabs: 'videos,shorts,livestream',
          sub_folder: null,
          video_quality: null,
        },
        {
          url: 'https://youtube.com/@channel2',
          uploader: 'Channel 2',
          channel_id: 'UC222',
          enabled: true,
          auto_download_enabled_tabs: 'video',
          available_tabs: 'videos,shorts',
          sub_folder: null,
          video_quality: null,
        }
      ];

      Channel.findAll = jest.fn().mockResolvedValue(mockChannels);

      const result = await channelCatalog.readChannels();

      expect(Channel.findAll).toHaveBeenCalledWith({
        where: { enabled: true }
      });

      expect(result).toEqual([
        {
          url: 'https://youtube.com/@channel1',
          uploader: 'Channel 1',
          channel_id: 'UC111',
          auto_download_enabled_tabs: 'video,short',
          available_tabs: 'videos,shorts,livestream',
          sub_folder: null,
          video_quality: null,
          min_duration: null,
          max_duration: null,
          title_filter_regex: null,
          audio_format: null,
          terminated_at: null,
          auto_removal_protected: false,
          auto_removal_keep_recent_count: null,
          layout: 'videos',
        },
        {
          url: 'https://youtube.com/@channel2',
          uploader: 'Channel 2',
          channel_id: 'UC222',
          auto_download_enabled_tabs: 'video',
          available_tabs: 'videos,shorts',
          sub_folder: null,
          video_quality: null,
          min_duration: null,
          max_duration: null,
          title_filter_regex: null,
          audio_format: null,
          terminated_at: null,
          auto_removal_protected: false,
          auto_removal_keep_recent_count: null,
          layout: 'videos',
        }
      ]);
    });

    test('should handle missing channel in database', async () => {
      Channel.findAll = jest.fn().mockResolvedValue([]);

      const result = await channelCatalog.readChannels();

      expect(result).toEqual([]);
    });

    test('should use default value for auto_download_enabled_tabs when null', async () => {
      const mockChannels = [
        {
          url: 'https://youtube.com/@channel1',
          uploader: 'Channel 1',
          channel_id: 'UC111',
          enabled: true,
          auto_download_enabled_tabs: null
        }
      ];

      Channel.findAll = jest.fn().mockResolvedValue(mockChannels);

      const result = await channelCatalog.readChannels();

      expect(result[0].auto_download_enabled_tabs).toBe('video');
    });
  });

  describe('getChannelsPaginated', () => {
    beforeEach(() => {
      Channel.findAndCountAll = jest.fn().mockResolvedValue({
        rows: [],
        count: 0
      });
      Channel.findAll = jest.fn().mockResolvedValue([]);
    });

    test('returns paginated data with defaults applied', async () => {
      const mockChannels = [
        {
          url: 'https://youtube.com/@channel1',
          uploader: 'Channel 1',
          channel_id: 'UC111',
          auto_download_enabled_tabs: 'video'
        }
      ];

      Channel.findAndCountAll.mockResolvedValueOnce({
        rows: mockChannels,
        count: 25
      });
      Channel.findAll.mockResolvedValueOnce([
        { sub_folder: null },
        { sub_folder: '_Kids' },
      ]);

      const result = await channelCatalog.getChannelsPaginated({
        page: 2,
        pageSize: 10,
        sortBy: 'name',
        sortOrder: 'desc'
      });

      expect(Channel.findAndCountAll).toHaveBeenCalledWith(expect.objectContaining({
        limit: 10,
        offset: 10,
        order: [['uploader', 'DESC'], ['id', 'DESC']]
      }));

      expect(result).toEqual({
        channels: [
          {
            url: 'https://youtube.com/@channel1',
            uploader: 'Channel 1',
            channel_id: 'UC111',
            auto_download_enabled_tabs: 'video',
            available_tabs: null,
            sub_folder: null,
            video_quality: null,
            min_duration: null,
            max_duration: null,
            title_filter_regex: null,
            audio_format: null,
            terminated_at: null,
            auto_removal_protected: false,
            auto_removal_keep_recent_count: null,
            layout: 'videos',
          }
        ],
        total: 25,
        page: 2,
        pageSize: 10,
        totalPages: 3,
        subFolders: ['__default__', '_Kids'],
        hasTvFolders: false,
      });
    });

    test('reports hasTvFolders from the layout cache without another query', async () => {
      libraryLayouts.hasTvFolders.mockReturnValue(true);

      const result = await channelCatalog.getChannelsPaginated();

      expect(result.hasTvFolders).toBe(true);
      expect(libraryLayouts.hasTvFolders).toHaveBeenCalled();
      expect(Channel.findAndCountAll).toHaveBeenCalledTimes(1);
      expect(Channel.findAll).toHaveBeenCalledTimes(1);
    });

    test('reports hasTvFolders false when no TV shows folder exists', async () => {
      const result = await channelCatalog.getChannelsPaginated();

      expect(result.hasTvFolders).toBe(false);
    });

    test('answers hasTvFolders false when the list query fails', async () => {
      libraryLayouts.hasTvFolders.mockReturnValue(true);
      Channel.findAndCountAll.mockRejectedValueOnce(new Error('db down'));

      const result = await channelCatalog.getChannelsPaginated();

      expect(result).toEqual(expect.objectContaining({ channels: [], total: 0, hasTvFolders: false }));
    });

    test('applies search filtering when a term is provided', async () => {
      await channelCatalog.getChannelsPaginated({ searchTerm: 'Tech' });

      expect(Channel.findAndCountAll).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({
          enabled: true,
          [Op.or]: expect.any(Array)
        })
      }));
    });

    test('applies sub-folder filtering for default folder key', async () => {
      await channelCatalog.getChannelsPaginated({ subFolder: '__default__' });

      expect(Channel.findAndCountAll).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({
          sub_folder: expect.objectContaining({ [Op.or]: [null, ''] })
        })
      }));
    });

    test('applies sub-folder filtering for specific folder name', async () => {
      await channelCatalog.getChannelsPaginated({ subFolder: '_Kids' });

      expect(Channel.findAndCountAll).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({
          sub_folder: '_Kids'
        })
      }));
    });

    test('adds the layout condition when layout is tv', async () => {
      channelFolders.layoutWhere.mockReturnValue({ sub_folder: { [Op.in]: ['Shows'] } });

      await channelCatalog.getChannelsPaginated({ layout: 'tv' });

      expect(channelFolders.layoutWhere).toHaveBeenCalledWith('tv');
      expect(Channel.findAndCountAll).toHaveBeenCalledWith(expect.objectContaining({
        where: { enabled: true, [Op.and]: [{ sub_folder: { [Op.in]: ['Shows'] } }] }
      }));
    });

    test('changes nothing when layout is videos and layoutWhere answers null', async () => {
      channelFolders.layoutWhere.mockReturnValue(null);

      await channelCatalog.getChannelsPaginated({ layout: 'videos' });

      expect(channelFolders.layoutWhere).toHaveBeenCalledWith('videos');
      expect(Channel.findAndCountAll).toHaveBeenCalledWith(expect.objectContaining({
        where: { enabled: true }
      }));
    });

    test('ignores an unknown layout and calls layoutWhere zero times', async () => {
      await channelCatalog.getChannelsPaginated({ layout: 'bogus' });

      expect(channelFolders.layoutWhere).not.toHaveBeenCalled();
      expect(Channel.findAndCountAll).toHaveBeenCalledWith(expect.objectContaining({
        where: { enabled: true }
      }));
    });

    test('calls layoutWhere zero times when no layout is given', async () => {
      await channelCatalog.getChannelsPaginated();

      expect(channelFolders.layoutWhere).not.toHaveBeenCalled();
    });

    test('adds tab download stats to each channel', async () => {
      const stats = { videos: { total: 10, fetchedAt: null, downloaded: 5, ignored: 0, percent: 50 } };
      Channel.findAndCountAll.mockResolvedValueOnce({ rows: [{ channel_id: 'UC1', url: 'u', available_tabs: 'videos' }], count: 1 });
      tabDownloadStats.getForChannels.mockResolvedValueOnce(new Map([['UC1', stats]]));

      const result = await channelCatalog.getChannelsPaginated();

      expect(result.channels[0].tab_download_stats).toEqual(stats);
    });

    test('returns the largest page size the client offers', async () => {
      const result = await channelCatalog.getChannelsPaginated({ pageSize: 128 });

      expect(Channel.findAndCountAll).toHaveBeenCalledWith(expect.objectContaining({ limit: 128 }));
      expect(result.pageSize).toBe(128);
    });

    test('caps a larger page size at 128', async () => {
      const result = await channelCatalog.getChannelsPaginated({ pageSize: 500 });

      expect(Channel.findAndCountAll).toHaveBeenCalledWith(expect.objectContaining({ limit: 128 }));
      expect(result.pageSize).toBe(128);
    });

    test('lists channels without waiting for the folder image check', async () => {
      const fsExtra = require('fs-extra');
      const originalPathExists = fsExtra.pathExists;
      fsExtra.pathExists = jest.fn(() => new Promise(() => {}));
      Channel.findAndCountAll.mockResolvedValueOnce({ rows: [{ channel_id: 'UC1', uploader: 'Channel 1', url: 'u' }], count: 1 });

      const result = await channelCatalog.getChannelsPaginated();
      const diskChecks = fsExtra.pathExists.mock.calls.length;
      fsExtra.pathExists = originalPathExists;

      expect(diskChecks).toBeGreaterThan(0);
      expect(result.channels).toHaveLength(1);
    });

    test('still lists channels when the stats query fails', async () => {
      Channel.findAndCountAll.mockResolvedValueOnce({ rows: [{ channel_id: 'UC1', url: 'u', available_tabs: 'videos' }], count: 1 });
      tabDownloadStats.getForChannels.mockRejectedValueOnce(new Error('db down'));

      const result = await channelCatalog.getChannelsPaginated();

      expect(result.channels).toHaveLength(1);
    });
  });

  describe('writeChannels', () => {
    test('enables only newly added and disables removed channels', async () => {
      const channelUrls = [
        'https://youtube.com/@channel1',
        'https://youtube.com/@channel2'
      ];

      Channel.findAll = jest.fn().mockResolvedValue([
        { url: 'https://youtube.com/@channel1', enabled: true },
        { url: 'https://youtube.com/@channel3', enabled: true }
      ]);

      Channel.update = jest.fn().mockResolvedValue([1]);
      const channelProvisioning = require('../channelProvisioning');
      jest.spyOn(channelProvisioning, 'getChannelInfo').mockResolvedValue({
        id: 'UC_channel2_id'
      });

      await channelCatalog.writeChannels(channelUrls);

      expect(channelProvisioning.getChannelInfo).toHaveBeenCalledTimes(1);
      expect(channelProvisioning.getChannelInfo).toHaveBeenCalledWith(
        'https://youtube.com/@channel2',
        false,
        true
      );

      expect(Channel.update).toHaveBeenCalledWith(
        { enabled: true },
        { where: { channel_id: 'UC_channel2_id' } }
      );

      expect(Channel.update).toHaveBeenCalledWith(
        { enabled: false },
        { where: { url: ['https://youtube.com/@channel3'] } }
      );
    });

    test('should handle write error gracefully', async () => {
      Channel.findAll = jest
        .fn()
        .mockResolvedValue([{ url: 'https://youtube.com/@old', enabled: true }]);

      Channel.update = jest.fn().mockRejectedValue(new Error('DB Error'));

      const channelProvisioning = require('../channelProvisioning');
      jest.spyOn(channelProvisioning, 'getChannelInfo').mockResolvedValue({ id: 'UCnew' });

      await channelCatalog.writeChannels(['https://youtube.com/@new']);

      expect(logger.error).toHaveBeenCalledWith(
        expect.objectContaining({
          err: expect.any(Error)
        }),
        'Error updating channels in database'
      );
    });
  });

  describe('updateChannelsByDelta', () => {
    test('enables existing channel without fetching from YouTube', async () => {
      // Mock existing channel
      const mockChannel = {
        channel_id: 'UCexisting',
        url: 'https://youtube.com/@existingChannel',
        update: jest.fn().mockResolvedValue(true)
      };

      Channel.findOne = jest.fn().mockResolvedValue(mockChannel);
      Channel.findAll = jest.fn().mockResolvedValue([]);
      Channel.update = jest.fn().mockResolvedValue([1]);
      const channelProvisioning = require('../channelProvisioning');
      jest.spyOn(channelProvisioning, 'getChannelInfo');

      await channelCatalog.updateChannelsByDelta({
        enableUrls: ['https://youtube.com/@existingChannel'],
        disableUrls: ['https://youtube.com/@oldChannel']
      });

      // Should find channel by URL
      expect(Channel.findOne).toHaveBeenCalledWith({ where: { url: 'https://youtube.com/@existingChannel' } });

      // Should NOT call getChannelInfo since channel exists
      expect(channelProvisioning.getChannelInfo).not.toHaveBeenCalled();

      // Should update the existing channel
      expect(mockChannel.update).toHaveBeenCalledWith({ enabled: true });

      // Should disable old channel
      expect(Channel.update).toHaveBeenCalledWith(
        { enabled: false },
        { where: { url: ['https://youtube.com/@oldChannel'] } }
      );
    });

    test('enables channel by channel_id when URL not found', async () => {
      // Mock channel found by channel_id, not URL
      const mockChannel = {
        channel_id: 'UCexisting',
        url: 'https://youtube.com/@differentUrl',
        update: jest.fn().mockResolvedValue(true)
      };

      Channel.findOne = jest.fn()
        .mockResolvedValueOnce(null) // Not found by URL
        .mockResolvedValueOnce(mockChannel); // Found by channel_id
      const channelProvisioning = require('../channelProvisioning');
      jest.spyOn(channelProvisioning, 'getChannelInfo');

      await channelCatalog.updateChannelsByDelta({
        enableUrls: [{ url: 'https://youtube.com/@userInputUrl', channel_id: 'UCexisting' }]
      });

      // Should try to find by URL first
      expect(Channel.findOne).toHaveBeenCalledWith({ where: { url: 'https://youtube.com/@userInputUrl' } });

      // Should try to find by channel_id second
      expect(Channel.findOne).toHaveBeenCalledWith({ where: { channel_id: 'UCexisting' } });

      // Should NOT call getChannelInfo since channel exists
      expect(channelProvisioning.getChannelInfo).not.toHaveBeenCalled();

      // Should update the existing channel
      expect(mockChannel.update).toHaveBeenCalledWith({ enabled: true });
    });

    test('fetches from YouTube when channel not found', async () => {
      Channel.findOne = jest.fn().mockResolvedValue(null);
      Channel.update = jest.fn().mockResolvedValue([1]);
      const channelProvisioning = require('../channelProvisioning');
      jest.spyOn(channelProvisioning, 'getChannelInfo').mockResolvedValue({
        id: 'UCnew'
      });

      await channelCatalog.updateChannelsByDelta({
        enableUrls: ['https://youtube.com/@newChannel']
      });

      // Should try to find channel
      expect(Channel.findOne).toHaveBeenCalledWith({ where: { url: 'https://youtube.com/@newChannel' } });

      // Should call getChannelInfo as fallback, provisioning the channel disabled
      expect(channelProvisioning.getChannelInfo).toHaveBeenCalledWith(
        'https://youtube.com/@newChannel',
        false,
        false
      );

      // Should update with the fetched channel_id
      expect(Channel.update).toHaveBeenCalledWith(
        { enabled: true },
        { where: { channel_id: 'UCnew' } }
      );
    });

    describe('with settings chosen in the Add Channel dialog', () => {
      let channelSettingsModule;
      const settings = { video_quality: '720', auto_download_enabled_tabs: 'short' };

      beforeEach(() => {
        channelSettingsModule = {
          validateNewChannelSettings: jest.fn(() => ({ valid: true })),
          updateChannelSettings: jest.fn().mockResolvedValue({}),
        };
      });

      test('applies the settings to an existing channel before enabling it', async () => {
        const mockChannel = { channel_id: 'UCpending', update: jest.fn().mockResolvedValue(true) };
        Channel.findOne = jest.fn().mockResolvedValue(mockChannel);

        await channelCatalog.updateChannelsByDelta({
          enableUrls: [{ url: 'https://youtube.com/@pending', channel_id: 'UCpending', settings }],
          channelSettingsModule,
        });

        expect(channelSettingsModule.updateChannelSettings)
          .toHaveBeenCalledWith('UCpending', settings, { isDownloadRunning: undefined });
        expect(channelSettingsModule.updateChannelSettings.mock.invocationCallOrder[0])
          .toBeLessThan(mockChannel.update.mock.invocationCallOrder[0]);
      });

      test('passes the running-download check to the settings save of an existing channel', async () => {
        const mockChannel = { channel_id: 'UCpending', update: jest.fn().mockResolvedValue(true) };
        Channel.findOne = jest.fn().mockResolvedValue(mockChannel);
        const isDownloadRunning = jest.fn(() => false);

        await channelCatalog.updateChannelsByDelta({
          enableUrls: [{ url: 'https://youtube.com/@pending', channel_id: 'UCpending', settings }],
          channelSettingsModule,
          isDownloadRunning,
        });

        expect(channelSettingsModule.updateChannelSettings)
          .toHaveBeenCalledWith('UCpending', settings, { isDownloadRunning });
      });

      test('passes the running-download check to the settings save of a fetched channel', async () => {
        Channel.findOne = jest.fn().mockResolvedValue(null);
        Channel.update = jest.fn().mockResolvedValue([1]);
        const channelProvisioning = require('../channelProvisioning');
        jest.spyOn(channelProvisioning, 'getChannelInfo').mockResolvedValue({ id: 'UCfetched' });
        const isDownloadRunning = jest.fn(() => false);

        await channelCatalog.updateChannelsByDelta({
          enableUrls: [{ url: 'https://youtube.com/@fetched', settings }],
          channelSettingsModule,
          isDownloadRunning,
        });

        expect(channelSettingsModule.updateChannelSettings)
          .toHaveBeenCalledWith('UCfetched', settings, { isDownloadRunning });
      });

      test('leaves settings untouched for an add item without settings', async () => {
        const mockChannel = { channel_id: 'UCplain', update: jest.fn().mockResolvedValue(true) };
        Channel.findOne = jest.fn().mockResolvedValue(mockChannel);

        await channelCatalog.updateChannelsByDelta({
          enableUrls: ['https://youtube.com/@plain'],
          channelSettingsModule,
        });

        expect(channelSettingsModule.updateChannelSettings).not.toHaveBeenCalled();
      });

      test('applies the settings to a channel fetched from YouTube as a fallback', async () => {
        Channel.findOne = jest.fn().mockResolvedValue(null);
        Channel.update = jest.fn().mockResolvedValue([1]);
        const channelProvisioning = require('../channelProvisioning');
        jest.spyOn(channelProvisioning, 'getChannelInfo').mockResolvedValue({ id: 'UCfetched' });

        await channelCatalog.updateChannelsByDelta({
          enableUrls: [{ url: 'https://youtube.com/@fetched', settings }],
          channelSettingsModule,
        });

        expect(channelSettingsModule.updateChannelSettings)
          .toHaveBeenCalledWith('UCfetched', settings, { isDownloadRunning: undefined });
      });

      test('leaves an unchanged subfolder out so active downloads do not block the save', async () => {
        const mockChannel = {
          channel_id: 'UCpending',
          sub_folder: '##USE_GLOBAL_DEFAULT##',
          update: jest.fn().mockResolvedValue(true),
        };
        Channel.findOne = jest.fn().mockResolvedValue(mockChannel);

        await channelCatalog.updateChannelsByDelta({
          enableUrls: [{
            url: 'https://youtube.com/@pending',
            settings: { video_quality: '720', sub_folder: '##USE_GLOBAL_DEFAULT##' },
          }],
          channelSettingsModule,
        });

        expect(channelSettingsModule.updateChannelSettings)
          .toHaveBeenCalledWith('UCpending', { video_quality: '720' }, { isDownloadRunning: undefined });
      });

      test('passes a changed subfolder through', async () => {
        const mockChannel = { channel_id: 'UCpending', sub_folder: null, update: jest.fn().mockResolvedValue(true) };
        Channel.findOne = jest.fn().mockResolvedValue(mockChannel);

        await channelCatalog.updateChannelsByDelta({
          enableUrls: [{ url: 'https://youtube.com/@pending', settings: { sub_folder: 'Kids' } }],
          channelSettingsModule,
        });

        expect(channelSettingsModule.updateChannelSettings)
          .toHaveBeenCalledWith('UCpending', { sub_folder: 'Kids' }, { isDownloadRunning: undefined });
      });

      test('provisions a fetched channel disabled and enables it only after applying settings', async () => {
        Channel.findOne = jest.fn().mockResolvedValue(null);
        Channel.update = jest.fn().mockResolvedValue([1]);
        const channelProvisioning = require('../channelProvisioning');
        jest.spyOn(channelProvisioning, 'getChannelInfo').mockResolvedValue({ id: 'UCfetched' });

        await channelCatalog.updateChannelsByDelta({
          enableUrls: [{ url: 'https://youtube.com/@fetched', settings }],
          channelSettingsModule,
        });

        expect(channelProvisioning.getChannelInfo).toHaveBeenCalledWith('https://youtube.com/@fetched', false, false);
        expect(channelSettingsModule.updateChannelSettings.mock.invocationCallOrder[0])
          .toBeLessThan(Channel.update.mock.invocationCallOrder[0]);
      });

      test('enables no channel when any add item has invalid settings', async () => {
        const mockChannel = { channel_id: 'UCok', update: jest.fn().mockResolvedValue(true) };
        Channel.findOne = jest.fn().mockResolvedValue(mockChannel);
        channelSettingsModule.validateNewChannelSettings
          .mockReturnValueOnce({ valid: true })
          .mockReturnValueOnce({ valid: false, error: 'Invalid video quality' });

        await expect(channelCatalog.updateChannelsByDelta({
          enableUrls: [
            { url: 'https://youtube.com/@ok', settings },
            { url: 'https://youtube.com/@bad', settings: { video_quality: '999' } },
          ],
          channelSettingsModule,
        })).rejects.toMatchObject({ code: 'INVALID_CHANNEL_SETTINGS', message: 'Invalid video quality' });
        expect(mockChannel.update).not.toHaveBeenCalled();
      });
    });

    test('propagates errors from getChannelInfo', async () => {
      Channel.findOne = jest.fn().mockResolvedValue(null); // Channel not found
      Channel.update = jest.fn();
      const channelProvisioning = require('../channelProvisioning');
      jest.spyOn(channelProvisioning, 'getChannelInfo').mockRejectedValueOnce(new Error('Failed'));

      await expect(
        channelCatalog.updateChannelsByDelta({ enableUrls: ['https://youtube.com/@new'] })
      ).rejects.toThrow('Failed');
    });
  });

  describe('channel m3u hooks', () => {
    describe('writeChannels', () => {
      test('regenerates m3u for newly enabled channels', async () => {
        Channel.findAll = jest.fn().mockResolvedValue([
          { url: 'https://youtube.com/@channel1', enabled: true }
        ]);
        Channel.update = jest.fn().mockResolvedValue([1]);
        const channelProvisioning = require('../channelProvisioning');
        jest.spyOn(channelProvisioning, 'getChannelInfo').mockResolvedValue({
          id: 'UCnew'
        });

        await channelCatalog.writeChannels([
          'https://youtube.com/@channel1',
          'https://youtube.com/@new'
        ]);

        expect(m3uGenerator.generateChannelM3UInBackground).toHaveBeenCalledWith('UCnew', expect.any(String));
      });

      test('deletes m3u files for channels being disabled with m3u enabled', async () => {
        Channel.findAll = jest
          .fn()
          .mockResolvedValueOnce([
            { url: 'https://youtube.com/@old', enabled: true, channel_id: 'UCold' }
          ]) // existing channels lookup
          .mockResolvedValueOnce([{ channel_id: 'UCold' }]); // disabling lookup (m3u_enabled channels)
        Channel.update = jest.fn().mockResolvedValue([1]);

        await channelCatalog.writeChannels([]);

        expect(Channel.findAll).toHaveBeenNthCalledWith(2, {
          where: { url: ['https://youtube.com/@old'], m3u_enabled: true },
          attributes: ['channel_id'],
        });
        expect(m3uGenerator.deleteChannelM3UInBackground).toHaveBeenCalledWith('UCold', expect.any(String));
      });
    });

    describe('updateChannelsByDelta', () => {
      test('regenerates m3u when falling back to a fresh YouTube fetch on enable', async () => {
        Channel.findOne = jest.fn().mockResolvedValue(null);
        Channel.update = jest.fn().mockResolvedValue([1]);
        const channelProvisioning = require('../channelProvisioning');
        jest.spyOn(channelProvisioning, 'getChannelInfo').mockResolvedValue({
          id: 'UCfallback'
        });

        await channelCatalog.updateChannelsByDelta({
          enableUrls: ['https://youtube.com/@fallback']
        });

        expect(m3uGenerator.generateChannelM3UInBackground).toHaveBeenCalledWith('UCfallback', expect.any(String));
      });

      test('regenerates m3u for re-enabled channel found in the database', async () => {
        const found = { channel_id: 'UC1', update: jest.fn().mockResolvedValue({}) };
        Channel.findOne = jest.fn().mockResolvedValue(found);

        await channelCatalog.updateChannelsByDelta({
          enableUrls: ['https://youtube.com/@chan']
        });

        expect(m3uGenerator.generateChannelM3UInBackground).toHaveBeenCalledWith('UC1', expect.any(String));
      });

      test('deletes m3u files for channels being disabled with m3u enabled', async () => {
        Channel.findAll = jest.fn().mockResolvedValue([{ channel_id: 'UCdisabled' }]);
        Channel.update = jest.fn().mockResolvedValue([1]);

        await channelCatalog.updateChannelsByDelta({
          disableUrls: ['https://youtube.com/@toDisable']
        });

        expect(Channel.findAll).toHaveBeenCalledWith({
          where: { url: ['https://youtube.com/@toDisable'], m3u_enabled: true },
          attributes: ['channel_id'],
        });
        expect(m3uGenerator.deleteChannelM3UInBackground).toHaveBeenCalledWith('UCdisabled', expect.any(String));
      });

      test('does not delete m3u for disabled channels without m3u enabled', async () => {
        Channel.findAll = jest.fn().mockResolvedValue([]);
        Channel.update = jest.fn().mockResolvedValue([1]);

        await channelCatalog.updateChannelsByDelta({
          disableUrls: ['https://youtube.com/@toDisable']
        });

        expect(m3uGenerator.deleteChannelM3UInBackground).not.toHaveBeenCalled();
      });
    });
  });
});
