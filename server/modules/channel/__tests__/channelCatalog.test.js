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
jest.mock('../../tvShows/channelLayout', () => ({ checkChannelSettingsChange: jest.fn().mockResolvedValue({}) }));
jest.mock('../../tvShows/titleShowQueries', () => ({ countActiveByChannel: jest.fn().mockResolvedValue(new Map()) }));
jest.mock('../../tvShows/titleShowStore', () => ({ hasActiveShows: jest.fn(() => false) }));

describe('channelCatalog', () => {
  let channelCatalog;
  let Channel;
  let logger;
  let m3uGenerator;
  let tabDownloadStats;
  let channelFolders;
  let libraryLayouts;
  let titleShowQueries;
  let titleShowStore;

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
    titleShowQueries = require('../../tvShows/titleShowQueries');
    titleShowStore = require('../../tvShows/titleShowStore');
    titleShowStore.hasActiveShows.mockReturnValue(false);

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

    describe('title show counts', () => {
      // UC1 is a TV channel; UC2 rests as Videos with its stored shows.
      const twoChannels = () => Channel.findAndCountAll.mockResolvedValueOnce({
        rows: [{ channel_id: 'UC1', url: 'u1', sub_folder: 'TV Shows' }, { channel_id: 'UC2', url: 'u2', sub_folder: 'Kids' }],
        count: 2,
      });
      const firstIsTv = () => channelFolders.channelTvFolder.mockImplementation(
        (channel) => (channel && channel.sub_folder === 'TV Shows' ? 'TV Shows' : null)
      );
      const bothTv = () => channelFolders.channelTvFolder.mockReturnValue('TV Shows');

      // Both channels have active shows unless a test says otherwise, so the
      // layout is what decides.
      beforeEach(() => {
        titleShowStore.hasActiveShows.mockReturnValue(true);
      });

      test('a page of TV channels none of which has an active show makes no count query', async () => {
        libraryLayouts.hasTvFolders.mockReturnValue(true);
        bothTv();
        titleShowStore.hasActiveShows.mockReturnValue(false);
        twoChannels();

        const result = await channelCatalog.getChannelsPaginated();

        expect(titleShowStore.hasActiveShows).toHaveBeenCalledWith('UC1');
        expect(titleShowQueries.countActiveByChannel).not.toHaveBeenCalled();
        expect(result.channels.some((channel) => 'titleShows' in channel)).toBe(false);
      });

      test('a page with one TV channel that has shows counts only that channel', async () => {
        libraryLayouts.hasTvFolders.mockReturnValue(true);
        bothTv();
        titleShowStore.hasActiveShows.mockImplementation((channelId) => channelId === 'UC1');
        twoChannels();
        titleShowQueries.countActiveByChannel.mockResolvedValueOnce(new Map([['UC1', 2], ['UC2', 3]]));

        const result = await channelCatalog.getChannelsPaginated();

        expect(titleShowQueries.countActiveByChannel).toHaveBeenCalledWith(['UC1']);
        expect(result.channels.map((channel) => channel.titleShows)).toEqual([2, undefined]);
        expect(result.channels[1]).not.toHaveProperty('titleShows');
      });

      test('adds the number of active title shows to a TV channel, and none to a resting one', async () => {
        libraryLayouts.hasTvFolders.mockReturnValue(true);
        firstIsTv();
        twoChannels();
        titleShowQueries.countActiveByChannel.mockResolvedValueOnce(new Map([['UC1', 2], ['UC2', 2]]));

        const result = await channelCatalog.getChannelsPaginated();

        expect(titleShowQueries.countActiveByChannel).toHaveBeenCalledWith(['UC1']);
        expect(result.channels.map((channel) => [channel.layout, channel.titleShows])).toEqual([['tv', 2], ['videos', undefined]]);
        expect(result.channels[1]).not.toHaveProperty('titleShows');
      });

      test('asks nothing when no channel of the page is a TV channel', async () => {
        libraryLayouts.hasTvFolders.mockReturnValue(true);
        twoChannels();

        const result = await channelCatalog.getChannelsPaginated();

        expect(titleShowQueries.countActiveByChannel).not.toHaveBeenCalled();
        expect(result.channels.some((channel) => 'titleShows' in channel)).toBe(false);
      });

      test('asks nothing without a TV shows folder', async () => {
        twoChannels();

        const result = await channelCatalog.getChannelsPaginated();

        expect(titleShowQueries.countActiveByChannel).not.toHaveBeenCalled();
        expect(result.channels.some((channel) => 'titleShows' in channel)).toBe(false);
      });

      test('still lists channels when the count fails, and logs it', async () => {
        libraryLayouts.hasTvFolders.mockReturnValue(true);
        firstIsTv();
        twoChannels();
        const error = new Error('db down');
        titleShowQueries.countActiveByChannel.mockRejectedValueOnce(error);

        const result = await channelCatalog.getChannelsPaginated();

        expect(result.channels).toHaveLength(2);
        expect(result.channels.some((channel) => 'titleShows' in channel)).toBe(false);
        expect(logger.warn).toHaveBeenCalledWith({ err: error }, expect.any(String));
      });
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

    test('reads the channels once and changes them as before when no move runs', async () => {
      Channel.findAll = jest.fn().mockResolvedValue([
        { url: 'https://youtube.com/@keep', enabled: true, channel_id: 'UCkeep' },
        { url: 'https://youtube.com/@old', enabled: true, channel_id: 'UCold' },
      ]);
      Channel.update = jest.fn().mockResolvedValue([1]);

      await channelCatalog.writeChannels(['https://youtube.com/@keep']);

      expect(Channel.findAll).toHaveBeenCalledTimes(2);
      expect(Channel.findAll).toHaveBeenNthCalledWith(1, { attributes: ['url', 'enabled', 'channel_id'] });
      expect(Channel.update).toHaveBeenCalledWith({ enabled: false }, { where: { url: ['https://youtube.com/@old'] } });
    });

    describe('while downloads are being moved', () => {
      let reorganizeLock;
      let token;
      let channelProvisioning;

      beforeEach(() => {
        reorganizeLock = require('../../reorganize/reorganizeLock');
        token = reorganizeLock.acquire({ label: 'Covered' });
        Channel.findAll = jest.fn().mockResolvedValue([
          { url: 'https://youtube.com/@keep', enabled: true, channel_id: 'UCkeep' },
          { url: 'https://youtube.com/@covered', enabled: true, channel_id: 'UCcovered' },
        ]);
        Channel.update = jest.fn().mockResolvedValue([1]);
        channelProvisioning = require('../channelProvisioning');
        jest.spyOn(channelProvisioning, 'getChannelInfo').mockResolvedValue({ id: 'UCnew' });
      });

      afterEach(() => {
        reorganizeLock.release(token);
      });

      test('refuses the whole list with nothing written when it would disable a covered channel', async () => {
        reorganizeLock.setScope(token, { channelIds: ['UCcovered'] });

        await expect(channelCatalog.writeChannels(['https://youtube.com/@keep', 'https://youtube.com/@new']))
          .rejects.toMatchObject({
            status: 409,
            code: 'REORGANIZE_RUNNING',
            message: 'This channel\'s downloads are being moved. Try again when that finishes.',
          });

        expect(Channel.findAll).toHaveBeenCalledTimes(1);
        expect(channelProvisioning.getChannelInfo).not.toHaveBeenCalled();
        expect(Channel.update).not.toHaveBeenCalled();
      });

      test('refuses any change while the move covers everything', async () => {
        reorganizeLock.setScope(token, { everything: true });

        await expect(channelCatalog.writeChannels([
          'https://youtube.com/@keep', 'https://youtube.com/@covered', 'https://youtube.com/@new',
        ])).rejects.toMatchObject({
          status: 409, code: 'REORGANIZE_RUNNING', message: 'Downloads are being moved. Try again when that finishes.',
        });

        expect(channelProvisioning.getChannelInfo).not.toHaveBeenCalled();
        expect(Channel.update).not.toHaveBeenCalled();
      });

      test('applies a list that leaves the covered channel subscribed', async () => {
        reorganizeLock.setScope(token, { channelIds: ['UCcovered'] });

        await channelCatalog.writeChannels(['https://youtube.com/@covered']);

        expect(Channel.update).toHaveBeenCalledWith({ enabled: false }, { where: { url: ['https://youtube.com/@keep'] } });
      });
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
          .toHaveBeenCalledWith('UCpending', settings, { subscribing: true });
        expect(channelSettingsModule.updateChannelSettings.mock.invocationCallOrder[0])
          .toBeLessThan(mockChannel.update.mock.invocationCallOrder[0]);
      });

      test('checks an existing channel\'s settings change as part of subscribing', async () => {
        const mockChannel = { channel_id: 'UCpending', sub_folder: null, update: jest.fn().mockResolvedValue(true) };
        Channel.findOne = jest.fn().mockResolvedValue(mockChannel);
        const channelLayout = require('../../tvShows/channelLayout');

        await channelCatalog.updateChannelsByDelta({
          enableUrls: [{ url: 'https://youtube.com/@pending', settings: { sub_folder: ' TV Shows ', audio_format: null } }],
          channelSettingsModule,
        });

        expect(channelLayout.checkChannelSettingsChange).toHaveBeenCalledWith({
          channel: mockChannel, newSubFolder: 'TV Shows', newAudioFormat: null, subscribing: true,
        });
      });

      test('tells the settings save of a fetched channel that it comes from subscribing', async () => {
        Channel.findOne = jest.fn().mockResolvedValue(null);
        Channel.update = jest.fn().mockResolvedValue([1]);
        const channelProvisioning = require('../channelProvisioning');
        jest.spyOn(channelProvisioning, 'getChannelInfo').mockResolvedValue({ id: 'UCfetched' });

        await channelCatalog.updateChannelsByDelta({
          enableUrls: [{ url: 'https://youtube.com/@fetched', settings }],
          channelSettingsModule,
        });

        expect(channelSettingsModule.updateChannelSettings)
          .toHaveBeenCalledWith('UCfetched', settings, { subscribing: true });
      });

      test('applies no add item when a later item\'s settings change is refused', async () => {
        const first = { channel_id: 'UCfirst', sub_folder: null, update: jest.fn().mockResolvedValue(true) };
        const second = { channel_id: 'UCsecond', sub_folder: null, update: jest.fn().mockResolvedValue(true) };
        Channel.findOne = jest.fn(async ({ where }) => (where.url === 'https://youtube.com/@first' ? first : second));
        Channel.update = jest.fn().mockResolvedValue([1]);
        const channelLayout = require('../../tvShows/channelLayout');
        const refusal = Object.assign(new Error('This channel has downloaded videos. Subscribe to it first, then switch it in Channel Settings > TV Show.'), {
          status: 409, code: 'REORGANIZE_REQUIRED',
        });
        channelLayout.checkChannelSettingsChange
          .mockResolvedValueOnce({})
          .mockRejectedValueOnce(refusal);

        await expect(channelCatalog.updateChannelsByDelta({
          enableUrls: [
            { url: 'https://youtube.com/@first', settings: { sub_folder: 'Kids' } },
            { url: 'https://youtube.com/@second', settings: { sub_folder: 'TV Shows' } },
          ],
          disableUrls: ['https://youtube.com/@old'],
          channelSettingsModule,
        })).rejects.toBe(refusal);

        expect(channelSettingsModule.updateChannelSettings).not.toHaveBeenCalled();
        expect(first.update).not.toHaveBeenCalled();
        expect(second.update).not.toHaveBeenCalled();
        expect(Channel.update).not.toHaveBeenCalled();
      });

      test('applies no add item when a later item\'s channel is being moved', async () => {
        const reorganizeLock = require('../../reorganize/reorganizeLock');
        const token = reorganizeLock.acquire({ label: 'Second' });
        reorganizeLock.setScope(token, { channelIds: ['UCsecond'] });
        const first = { channel_id: 'UCfirst', sub_folder: null, update: jest.fn().mockResolvedValue(true) };
        const second = { channel_id: 'UCsecond', sub_folder: null, update: jest.fn().mockResolvedValue(true) };
        Channel.findOne = jest.fn(async ({ where }) => (where.url === 'https://youtube.com/@first' ? first : second));

        try {
          await expect(channelCatalog.updateChannelsByDelta({
            enableUrls: [
              { url: 'https://youtube.com/@first', settings },
              { url: 'https://youtube.com/@second', settings },
            ],
            channelSettingsModule,
          })).rejects.toMatchObject({
            status: 409,
            code: 'REORGANIZE_RUNNING',
            message: 'This channel\'s downloads are being moved. Try again when that finishes.',
          });
          expect(channelSettingsModule.updateChannelSettings).not.toHaveBeenCalled();
          expect(first.update).not.toHaveBeenCalled();
        } finally {
          reorganizeLock.release(token);
        }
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
          .toHaveBeenCalledWith('UCfetched', settings, { subscribing: true });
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
          .toHaveBeenCalledWith('UCpending', { video_quality: '720' }, { subscribing: true });
      });

      test('passes a changed subfolder through', async () => {
        const mockChannel = { channel_id: 'UCpending', sub_folder: null, update: jest.fn().mockResolvedValue(true) };
        Channel.findOne = jest.fn().mockResolvedValue(mockChannel);

        await channelCatalog.updateChannelsByDelta({
          enableUrls: [{ url: 'https://youtube.com/@pending', settings: { sub_folder: 'Kids' } }],
          channelSettingsModule,
        });

        expect(channelSettingsModule.updateChannelSettings)
          .toHaveBeenCalledWith('UCpending', { sub_folder: 'Kids' }, { subscribing: true });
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

    describe('while downloads are being moved', () => {
      let reorganizeLock;
      let token;
      let other;

      beforeEach(() => {
        reorganizeLock = require('../../reorganize/reorganizeLock');
        token = reorganizeLock.acquire({ label: 'Covered' });
        other = { channel_id: 'UCother', update: jest.fn().mockResolvedValue(true) };
        Channel.findOne = jest.fn().mockResolvedValue(other);
        Channel.findAll = jest.fn().mockResolvedValue([{ channel_id: 'UCcovered' }]);
        Channel.update = jest.fn().mockResolvedValue([1]);
      });

      afterEach(() => {
        reorganizeLock.release(token);
      });

      test('a delta that disables a covered channel and enables another applies neither', async () => {
        reorganizeLock.setScope(token, { channelIds: ['UCcovered'] });

        await expect(channelCatalog.updateChannelsByDelta({
          enableUrls: ['https://youtube.com/@other'],
          disableUrls: ['https://youtube.com/@covered'],
        })).rejects.toMatchObject({
          status: 409,
          code: 'REORGANIZE_RUNNING',
          message: 'This channel\'s downloads are being moved. Try again when that finishes.',
        });

        expect(Channel.findAll).toHaveBeenCalledWith({
          where: { url: ['https://youtube.com/@covered'] }, attributes: ['channel_id'],
        });
        expect(other.update).not.toHaveBeenCalled();
        expect(Channel.update).not.toHaveBeenCalled();
      });

      test('disables a channel the move does not cover', async () => {
        reorganizeLock.setScope(token, { channelIds: ['UCelse'] });

        await channelCatalog.updateChannelsByDelta({ disableUrls: ['https://youtube.com/@covered'] });

        expect(Channel.update).toHaveBeenCalledWith({ enabled: false }, { where: { url: ['https://youtube.com/@covered'] } });
      });

      test('refuses any channel change while the move covers everything', async () => {
        reorganizeLock.setScope(token, { everything: true });

        await expect(channelCatalog.updateChannelsByDelta({ enableUrls: ['https://youtube.com/@other'] }))
          .rejects.toMatchObject({
            status: 409, code: 'REORGANIZE_RUNNING', message: 'Downloads are being moved. Try again when that finishes.',
          });

        expect(Channel.findOne).not.toHaveBeenCalled();
        expect(other.update).not.toHaveBeenCalled();
      });
    });

    test('looks up no disabled channel when no move runs', async () => {
      Channel.findAll = jest.fn().mockResolvedValue([]);
      Channel.update = jest.fn().mockResolvedValue([1]);

      await channelCatalog.updateChannelsByDelta({ disableUrls: ['https://youtube.com/@old'] });

      expect(Channel.findAll).toHaveBeenCalledTimes(1);
      expect(Channel.findAll).toHaveBeenCalledWith({
        where: { url: ['https://youtube.com/@old'], m3u_enabled: true }, attributes: ['channel_id'],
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
