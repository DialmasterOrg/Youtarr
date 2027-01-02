/* eslint-env jest */

// Required once, into a `mock`-prefixed const; see mockFactories.js for the rules.
const mockFactories = require('./mockFactories');

jest.mock('../../membersAccess');
jest.mock('../../tvShows/episodeInfo', () => ({ getEpisodeInfoMap: jest.fn().mockResolvedValue(new Map()) }));
jest.mock('../../../logger');
jest.mock('../../../models/channel', () => mockFactories.mockChannelModel());
jest.mock('../../../models/channelvideo', () => mockFactories.mockChannelVideoModel());
jest.mock('../../../models/video', () => mockFactories.mockVideoModel());
jest.mock('../../mediaServers/watchStatusQueries', () => ({
  getWatchedByMap: jest.fn().mockResolvedValue(new Map()),
}));
jest.mock('../../configModule', () => mockFactories.mockConfigModule());
jest.mock('../../fileCheckModule', () => mockFactories.mockFileCheckModule());
jest.mock('../../youtubeApi', () => mockFactories.mockYoutubeApi());
jest.mock('../../tvShows/titleShowStore', () => ({ hasActiveShows: jest.fn(() => false) }));
jest.mock('../../tvShows/titleShowSaver', () => ({ classifyNew: jest.fn() }));
jest.mock('../../archiveModule', () => ({ filterArchivedVideoIds: jest.fn() }));
jest.mock('../../tvShows/titleShowQueries', () => ({ youtubeIdsForShow: jest.fn(), plannedEpisodes: jest.fn() }));
jest.mock('../../tvShows/channelFolders', () => ({ channelTvFolder: jest.fn(() => null) }));
jest.mock('../../../db', () => mockFactories.mockDb());
jest.mock('../../youtubeExistenceCheck', () => ({
  check: jest.fn().mockResolvedValue('exists'),
  EXISTENCE: { EXISTS: 'exists', REMOVED: 'removed', UNKNOWN: 'unknown' },
}));

// yt-dlp --dump-json output: one JSON document per line.
const toEntryLines = (entries) => entries.map((entry) => `${JSON.stringify(entry)}\n`).join('');

// Lets work the service started without awaiting (background refresh,
// existence checks) run to completion.
const flushPromises = () => new Promise(setImmediate);

describe('channelVideosService', () => {
  let channelVideosService;
  let Channel;
  let ChannelVideo;
  let logger;
  let youtubeApi;
  let archiveModule;

  const mockChannelData = {
    channel_id: 'UC123456',
    title: 'Test Channel',
    description: 'Test Description',
    uploader: 'Test Uploader',
    url: 'https://www.youtube.com/@testchannel',
    lastFetchedByTab: JSON.stringify({ video: new Date('2024-01-01').toISOString() })
  };

  const mockVideoData = {
    youtube_id: 'video123',
    title: 'Test Video',
    thumbnail: 'https://i.ytimg.com/vi/video123/mqdefault.jpg',
    duration: 600,
    publishedAt: '2024-01-01T00:00:00Z',
    availability: 'public'
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.resetModules();

    Channel = require('../../../models/channel');
    Channel.findOne.mockResolvedValue(null);

    ChannelVideo = require('../../../models/channelvideo');

    logger = require('../../../logger');

    youtubeApi = require('../../youtubeApi');
    youtubeApi.isAvailable.mockReturnValue(false);
    youtubeApi.getApiKey.mockReturnValue(null);

    archiveModule = require('../../archiveModule');
    archiveModule.filterArchivedVideoIds.mockReturnValue(new Set());

    channelVideosService = require('../channelVideosService');
  });

  describe('applyMembersAccess', () => {
    test('sets members_access on members-only videos only', async () => {
      const membersAccess = require('../../membersAccess');
      membersAccess.getStates.mockResolvedValueOnce(new Map([['members1234', 'confirmed']]));
      const response = {
        videos: [
          { ...mockVideoData, youtube_id: 'members1234', availability: 'subscriber_only' },
          { ...mockVideoData, youtube_id: 'public12345', availability: 'public' },
        ],
      };

      const result = await channelVideosService.applyMembersAccess(response);

      expect(result.videos.map((video) => video.members_access)).toEqual(['confirmed', undefined]);
    });

    test('leaves the videos unchanged when the state cannot be read', async () => {
      const membersAccess = require('../../membersAccess');
      membersAccess.getStates.mockRejectedValueOnce(new Error('db down'));
      const videos = [{ ...mockVideoData, youtube_id: 'members1234', availability: 'subscriber_only' }];

      const result = await channelVideosService.applyMembersAccess({ videos });

      expect(result.videos).toBe(videos);
    });
  });

  describe('buildChannelVideosResponse', () => {
    test('should build successful response with tab-specific lastFetched', () => {
      const videos = [mockVideoData];
      const channel = mockChannelData;

      const result = channelVideosService.buildChannelVideosResponse(videos, channel, 'yt_dlp', null, false, 'video');

      expect(result).toEqual({
        videos: [{ ...mockVideoData, inArchive: false }],
        dataSource: 'yt_dlp',
        lastFetched: new Date('2024-01-01'),
        totalCount: videos.length,
        oldestVideoDate: null,
        autoDownloadsEnabled: false,
        availableTabs: []
      });
    });

    test('should build response with empty videos array', () => {
      const result = channelVideosService.buildChannelVideosResponse([], mockChannelData, 'cache', null, false, 'video');

      expect(result).toEqual({
        videos: [],
        dataSource: 'cache',
        lastFetched: new Date('2024-01-01'),
        totalCount: 0,
        oldestVideoDate: null,
        autoDownloadsEnabled: false,
        availableTabs: []
      });
    });

    describe('channel default rating', () => {
      const ratedChannel = { ...mockChannelData, default_rating: 'TV-Y' };

      test('applies the channel default to a video that is not downloaded', () => {
        const result = channelVideosService.buildChannelVideosResponse([{ ...mockVideoData, added: false }], ratedChannel);

        expect(result.videos[0]).toMatchObject({ normalized_rating: 'TV-Y', rating_source: 'Channel Default' });
      });

      test('keeps the recorded rating of a downloaded video', () => {
        const downloaded = { ...mockVideoData, added: true, normalized_rating: 'PG' };

        const result = channelVideosService.buildChannelVideosResponse([downloaded], ratedChannel);

        expect(result.videos[0].normalized_rating).toBe('PG');
      });

      test('leaves videos unrated when the channel has no default', () => {
        const result = channelVideosService.buildChannelVideosResponse([{ ...mockVideoData, added: false }], mockChannelData);

        expect(result.videos[0].normalized_rating).toBeUndefined();
      });

      test('leaves videos unrated when the channel default is NR', () => {
        const nrChannel = { ...mockChannelData, default_rating: 'NR' };

        const result = channelVideosService.buildChannelVideosResponse([{ ...mockVideoData, added: false }], nrChannel);

        expect(result.videos[0].normalized_rating).toBeUndefined();
      });
    });

    describe('inArchive', () => {
      // Every downloaded or ignored video is in the archive too, so the mock
      // answers the way the real lookup does: only for the ids it is asked about.
      const archived = new Set(['orphan', 'ignored', 'downloaded']);
      const inArchiveFor = (video) => {
        archiveModule.filterArchivedVideoIds.mockImplementation(
          (ids) => new Set(ids.filter((id) => archived.has(id)))
        );
        const result = channelVideosService.buildChannelVideosResponse([video], mockChannelData);
        return result.videos[0].inArchive;
      };

      test('flags a never-downloaded video that is listed in the archive', () => {
        expect(inArchiveFor({ ...mockVideoData, youtube_id: 'orphan', added: false })).toBe(true);
      });

      test('does not flag a never-downloaded video that is not in the archive', () => {
        expect(inArchiveFor({ ...mockVideoData, youtube_id: 'fresh', added: false })).toBe(false);
      });

      test('does not flag an ignored video, whose archive entry is deliberate', () => {
        expect(inArchiveFor({ ...mockVideoData, youtube_id: 'ignored', added: false, ignored: true })).toBe(false);
      });

      test('does not flag a video that has a database record', () => {
        expect(inArchiveFor({ ...mockVideoData, youtube_id: 'downloaded', added: true, removed: true })).toBe(false);
      });
    });

    test('should return null lastFetched for unfetched tab', () => {
      const result = channelVideosService.buildChannelVideosResponse([mockVideoData], mockChannelData, 'cache', null, false, 'short');
      expect(result.lastFetched).toBeNull();
    });

    test('should handle null channel', () => {
      const result = channelVideosService.buildChannelVideosResponse([mockVideoData], null);

      expect(result.lastFetched).toBeNull();
    });

    test('should include stats when provided', () => {
      const stats = {
        totalCount: 150,
        oldestVideoDate: '2023-01-01T00:00:00Z'
      };
      const result = channelVideosService.buildChannelVideosResponse([mockVideoData], mockChannelData, 'cache', stats);

      expect(result.totalCount).toBe(150);
      expect(result.oldestVideoDate).toBe('2023-01-01T00:00:00Z');
    });

    test('should reflect stats totalCount when videos are empty', () => {
      const stats = {
        totalCount: 50,
        oldestVideoDate: '2023-01-01T00:00:00Z'
      };
      const result = channelVideosService.buildChannelVideosResponse([], mockChannelData, 'cache', stats);

      expect(result.totalCount).toBe(50);
      expect(result.oldestVideoDate).toBe('2023-01-01T00:00:00Z');
    });

    test('should include autoDownloadsEnabled parameter', () => {
      const result = channelVideosService.buildChannelVideosResponse([mockVideoData], mockChannelData, 'cache', null, true);

      expect(result.autoDownloadsEnabled).toBe(true);
    });

    test('should default autoDownloadsEnabled to false', () => {
      const result = channelVideosService.buildChannelVideosResponse([mockVideoData], mockChannelData, 'cache');

      expect(result.autoDownloadsEnabled).toBe(false);
    });
  });

  describe('getChannelVideos', () => {
    test('rejects an unknown channel with CHANNEL_NOT_FOUND', async () => {
      await expect(channelVideosService.getChannelVideos('UCmissing')).rejects.toMatchObject({
        code: 'CHANNEL_NOT_FOUND',
      });
    });

    test('should return paginated videos with stats', async () => {
      const Video = require('../../../models/video');
      const mockChannel = {
        ...mockChannelData,
        lastFetchedByTab: JSON.stringify({ video: new Date().toISOString() }),
        auto_download_enabled_tabs: 'video'
      };
      const mockVideos = [
        { youtube_id: 'video1', publishedAt: new Date().toISOString(), toJSON() { return this; } }
      ];

      Channel.findOne.mockResolvedValue(mockChannel);
      ChannelVideo.findAll.mockResolvedValue(mockVideos);
      ChannelVideo.count.mockResolvedValue(10);
      ChannelVideo.findOne.mockResolvedValue({ publishedAt: '2023-01-01' });
      Video.findAll = jest.fn().mockResolvedValue([]);

      const result = await channelVideosService.getChannelVideos('UC123', 1, 50);

      expect(result.videos).toBeDefined();
      expect(result.totalCount).toBe(10);
      expect(result.oldestVideoDate).toBe('2023-01-01');
    });

    test('passes watchedFilter through to the video query and stats', async () => {
      const Video = require('../../../models/video');
      const watchStatusQueries = require('../../mediaServers/watchStatusQueries');
      const fileCheckModule = require('../../fileCheckModule');
      fileCheckModule.checkVideoFiles.mockImplementation(async (videos) => ({ videos, updates: [] }));
      const mockChannel = {
        ...mockChannelData,
        lastFetchedByTab: JSON.stringify({ video: new Date().toISOString() }),
        auto_download_enabled_tabs: 'video'
      };
      const mockVideos = [
        { youtube_id: 'video1', publishedAt: new Date().toISOString(), toJSON() { return this; } },
        { youtube_id: 'video2', publishedAt: new Date().toISOString(), toJSON() { return this; } }
      ];

      Channel.findOne.mockResolvedValue(mockChannel);
      ChannelVideo.findAll.mockResolvedValue(mockVideos);
      Video.findAll = jest.fn().mockResolvedValue([
        { id: 1, youtubeId: 'video1', removed: false, fileSize: 1000, filePath: '/path' },
        { id: 2, youtubeId: 'video2', removed: false, fileSize: 1000, filePath: '/path' }
      ]);
      watchStatusQueries.getWatchedByMap.mockResolvedValue(new Map([[1, ['plex']]]));

      const result = await channelVideosService.getChannelVideos(
        'UC123', 1, 50, 'off', '', 'date', 'desc', 'videos',
        null, null, null, null, 'off', 'off', 'off', 'only'
      );

      expect(result.videos.map((v) => v.youtube_id)).toEqual(['video1']);
      expect(result.totalCount).toBe(1);
    });

    describe('show filter', () => {
      let titleShowQueries;

      beforeEach(() => {
        const Video = require('../../../models/video');
        const fileCheckModule = require('../../fileCheckModule');
        fileCheckModule.checkVideoFiles.mockImplementation(async (videos) => ({ videos, updates: [] }));
        titleShowQueries = require('../../tvShows/titleShowQueries');
        Channel.findOne.mockResolvedValue({
          ...mockChannelData,
          lastFetchedByTab: JSON.stringify({ video: new Date().toISOString() }),
          auto_download_enabled_tabs: 'video',
        });
        const checkedAt = new Date();
        ChannelVideo.findAll.mockResolvedValue([
          { youtube_id: 'episode1', publishedAt: new Date().toISOString(), youtube_removed_checked_at: checkedAt, toJSON() { return this; } },
          { youtube_id: 'other', publishedAt: new Date().toISOString(), youtube_removed_checked_at: checkedAt, toJSON() { return this; } },
        ]);
        ChannelVideo.count.mockResolvedValue(2);
        ChannelVideo.findOne.mockResolvedValue({ publishedAt: '2023-01-01' });
        Video.findAll = jest.fn().mockResolvedValue([]);
      });

      test('limits the list and the count to a title show\'s videos', async () => {
        titleShowQueries.youtubeIdsForShow.mockResolvedValue(new Set(['episode1']));

        const result = await channelVideosService.getChannelVideos(
          'UC123', 1, 50, 'off', '', 'date', 'desc', 'videos',
          null, null, null, null, 'off', 'off', 'off', 'off', null, 'off', 3
        );

        expect(titleShowQueries.youtubeIdsForShow).toHaveBeenCalledTimes(1);
        expect(titleShowQueries.youtubeIdsForShow).toHaveBeenCalledWith(3);
        expect([result.videos.map((v) => v.youtube_id), result.totalCount]).toEqual([['episode1'], 1]);
      });

      test('asks for no show\'s videos without a show', async () => {
        const result = await channelVideosService.getChannelVideos('UC123', 1, 50);

        expect(titleShowQueries.youtubeIdsForShow).not.toHaveBeenCalled();
        expect(result.totalCount).toBe(2);
      });
    });

    describe('planned episodes', () => {
      const PLANNED = { showName: 'Beyblade', season: 1, episode: 20, code: 'S01E20' };
      let titleShowQueries;
      let titleShowStore;
      let channelFolders;
      let rows;

      beforeEach(() => {
        const Video = require('../../../models/video');
        const fileCheckModule = require('../../fileCheckModule');
        fileCheckModule.checkVideoFiles.mockImplementation(async (videos) => ({ videos, updates: [] }));
        titleShowQueries = require('../../tvShows/titleShowQueries');
        titleShowQueries.plannedEpisodes.mockResolvedValue(new Map([['newest', PLANNED]]));
        titleShowStore = require('../../tvShows/titleShowStore');
        channelFolders = require('../../tvShows/channelFolders');
        Channel.findOne.mockResolvedValue({
          ...mockChannelData,
          sub_folder: 'TV Shows',
          lastFetchedByTab: JSON.stringify({ video: new Date().toISOString() }),
          auto_download_enabled_tabs: 'video',
        });
        const checkedAt = new Date();
        // Newest first: the newest-video probe sees a video that is not downloaded.
        rows = [
          { youtube_id: 'newest', publishedAt: '2024-01-03T00:00:00Z', youtube_removed_checked_at: checkedAt, toJSON() { return this; } },
          { youtube_id: 'downloaded', publishedAt: '2024-01-02T00:00:00Z', youtube_removed_checked_at: checkedAt, toJSON() { return this; } },
          { youtube_id: 'missing', publishedAt: '2024-01-01T00:00:00Z', youtube_removed_checked_at: checkedAt, toJSON() { return this; } },
        ];
        ChannelVideo.findAll.mockResolvedValue(rows);
        ChannelVideo.count.mockResolvedValue(3);
        ChannelVideo.findOne.mockResolvedValue({ publishedAt: '2024-01-01' });
        Video.findAll = jest.fn().mockResolvedValue([
          { id: 1, youtubeId: 'downloaded', removed: false, filePath: '/path/d.mp4' },
          { id: 2, youtubeId: 'missing', removed: true, removed_reason: 'not_found', filePath: '/path/m.mp4' },
        ]);
      });

      const tvChannelWithShows = () => {
        channelFolders.channelTvFolder.mockReturnValue('TV Shows');
        titleShowStore.hasActiveShows.mockReturnValue(true);
      };
      const plannedOf = (result) => result.videos.map((video) => [video.youtube_id, video.plannedEpisode]);

      test('a TV channel with shows gets them for the page\'s videos not downloaded, asked once', async () => {
        tvChannelWithShows();

        const result = await channelVideosService.getChannelVideos('UC123', 1, 50);

        expect(titleShowStore.hasActiveShows).toHaveBeenCalledWith(mockChannelData.channel_id);
        expect(titleShowQueries.plannedEpisodes).toHaveBeenCalledTimes(1);
        expect(titleShowQueries.plannedEpisodes).toHaveBeenCalledWith(['newest', 'missing']);
        expect(plannedOf(result)).toEqual([['newest', PLANNED], ['downloaded', undefined], ['missing', null]]);
        expect(result.videos[1]).not.toHaveProperty('plannedEpisode');
      });

      test('a channel resting as Videos with stored shows gets none and asks nothing', async () => {
        titleShowStore.hasActiveShows.mockReturnValue(true);

        const result = await channelVideosService.getChannelVideos('UC123', 1, 50);

        expect(titleShowQueries.plannedEpisodes).not.toHaveBeenCalled();
        expect(result.videos.some((video) => 'plannedEpisode' in video)).toBe(false);
      });

      test('a TV channel without an active show asks nothing', async () => {
        channelFolders.channelTvFolder.mockReturnValue('TV Shows');

        const result = await channelVideosService.getChannelVideos('UC123', 1, 50);

        expect(titleShowQueries.plannedEpisodes).not.toHaveBeenCalled();
        expect(result.videos.some((video) => 'plannedEpisode' in video)).toBe(false);
      });

      test('the cached page served after a failed refresh gets them too', async () => {
        tvChannelWithShows();
        ChannelVideo.findAll.mockRejectedValueOnce(new Error('db hiccup'));

        const result = await channelVideosService.getChannelVideos('UC123', 1, 50);

        expect(plannedOf(result)[0]).toEqual(['newest', PLANNED]);
      });

      test('the page a full listing answers gets them too', async () => {
        tvChannelWithShows();
        Channel.findOne.mockResolvedValue({ ...mockChannelData, sub_folder: 'TV Shows', save: jest.fn(), reload: jest.fn(), url: 'https://youtube.com/@test' });
        const channelYtdlpExecutor = require('../channelYtdlpExecutor');
        jest.spyOn(channelYtdlpExecutor, 'executeYtDlpCommand').mockResolvedValue(toEntryLines([
          { id: 'newest', title: 'Newest', timestamp: 1704240000, playlist_uploader_id: '@test' },
        ]));
        ChannelVideo.findOrCreate.mockResolvedValue([{}, true]);

        const result = await channelVideosService.fetchAllChannelVideos('UC123', 1, 50);

        expect(plannedOf(result)[0]).toEqual(['newest', PLANNED]);
      });

      test('a failed lookup logs a warning and still answers the page', async () => {
        tvChannelWithShows();
        const error = new Error('db down');
        titleShowQueries.plannedEpisodes.mockRejectedValue(error);

        const result = await channelVideosService.getChannelVideos('UC123', 1, 50);

        expect(result.videos).toHaveLength(3);
        expect(logger.warn).toHaveBeenCalledWith({ err: error, channelId: mockChannelData.channel_id }, expect.any(String));
      });
    });

    describe('YouTube existence check', () => {
      let youtubeExistenceCheck;

      const getUncheckedVideo = async () => {
        const Video = require('../../../models/video');
        Channel.findOne.mockResolvedValue({
          ...mockChannelData,
          lastFetchedByTab: JSON.stringify({ video: new Date().toISOString() }),
          auto_download_enabled_tabs: 'video'
        });
        ChannelVideo.findAll.mockResolvedValue([
          { youtube_id: 'video1', publishedAt: new Date().toISOString(), toJSON() { return this; } }
        ]);
        ChannelVideo.count.mockResolvedValue(1);
        Video.findAll = jest.fn().mockResolvedValue([]);
        return channelVideosService.getChannelVideos('UC123', 1, 50);
      };

      beforeEach(() => {
        youtubeExistenceCheck = require('../../youtubeExistenceCheck');
      });

      test('records the check time when YouTube still has the video', async () => {
        await getUncheckedVideo();
        await flushPromises();

        expect(ChannelVideo.update).toHaveBeenCalledWith(
          { youtube_removed_checked_at: expect.any(Date) },
          { where: { youtube_id: 'video1', channel_id: 'UC123' } }
        );
      });

      test('marks the video removed when YouTube reports it gone', async () => {
        youtubeExistenceCheck.check.mockResolvedValueOnce('removed');

        await getUncheckedVideo();
        await flushPromises();

        expect(ChannelVideo.update).toHaveBeenCalledWith(
          { youtube_removed: true, youtube_removed_checked_at: expect.any(Date) },
          { where: { youtube_id: 'video1', channel_id: 'UC123' } }
        );
      });

      test('leaves the video unchecked when YouTube does not answer', async () => {
        youtubeExistenceCheck.check.mockResolvedValueOnce('unknown');

        const result = await getUncheckedVideo();
        await flushPromises();

        expect(ChannelVideo.update).not.toHaveBeenCalled();
        expect(result.videos[0].youtube_removed_checked_at).toBeUndefined();
      });

      test('answers before the checks finish', async () => {
        let answer;
        youtubeExistenceCheck.check.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));

        const result = await getUncheckedVideo();

        expect(result.videos).toHaveLength(1);
        expect(ChannelVideo.update).not.toHaveBeenCalled();

        answer('removed');
        await flushPromises();

        expect(ChannelVideo.update).toHaveBeenCalledWith(
          { youtube_removed: true, youtube_removed_checked_at: expect.any(Date) },
          { where: { youtube_id: 'video1', channel_id: 'UC123' } }
        );
      });

      test('logs a failed check run without rejecting', async () => {
        ChannelVideo.update.mockRejectedValueOnce(new Error('db down'));

        const result = await getUncheckedVideo();
        await flushPromises();

        expect(result.videos).toHaveLength(1);
        expect(logger.warn).toHaveBeenCalledWith(
          expect.objectContaining({ err: expect.any(Error), channelId: 'UC123' }),
          'Video existence checks failed'
        );
      });
    });

    describe('maxRating', () => {
      const setupRatedChannel = (defaultRating) => {
        const Video = require('../../../models/video');
        const fileCheckModule = require('../../fileCheckModule');
        fileCheckModule.checkVideoFiles.mockImplementation(async (videos) => ({ videos, updates: [] }));
        Channel.findOne.mockResolvedValue({
          ...mockChannelData,
          lastFetchedByTab: JSON.stringify({ video: new Date().toISOString() }),
          auto_download_enabled_tabs: 'video',
          default_rating: defaultRating,
        });
        // A fresh check timestamp skips the live YouTube existence check.
        const checkedAt = new Date();
        ChannelVideo.findAll.mockResolvedValue([
          { youtube_id: 'downloaded', publishedAt: new Date().toISOString(), youtube_removed_checked_at: checkedAt, toJSON() { return this; } },
          { youtube_id: 'notDownloaded', publishedAt: new Date().toISOString(), youtube_removed_checked_at: checkedAt, toJSON() { return this; } },
        ]);
        Video.findAll = jest.fn().mockResolvedValue([
          { id: 1, youtubeId: 'downloaded', removed: false, fileSize: 1000, filePath: '/path', normalized_rating: 'PG' },
        ]);
      };

      const getWithMaxRating = (maxRating) => channelVideosService.getChannelVideos(
        'UC123', 1, 50, 'off', '', 'date', 'desc', 'videos',
        null, null, null, null, 'off', 'off', 'off', 'off', maxRating
      );

      test('hides videos whose channel default rating is above the maximum', async () => {
        setupRatedChannel('TV-MA');

        const result = await getWithMaxRating('PG');

        expect(result.videos.map((v) => v.youtube_id)).toEqual(['downloaded']);
      });

      test('counts only videos within the maximum', async () => {
        setupRatedChannel('TV-MA');

        const result = await getWithMaxRating('PG');

        expect(result.totalCount).toBe(1);
      });

      test('keeps unrated videos when the channel has no default rating', async () => {
        setupRatedChannel(null);

        const result = await getWithMaxRating('PG');

        expect(result.totalCount).toBe(2);
      });
    });

    test('should skip auto-refresh when fetch already in progress', async () => {
      const Video = require('../../../models/video');
      const mockChannel = { ...mockChannelData, lastFetchedByTab: null, auto_download_enabled_tabs: 'video' };

      Channel.findOne.mockResolvedValue(mockChannel);
      ChannelVideo.findAll.mockResolvedValue([]);
      ChannelVideo.count.mockResolvedValue(0);
      Video.findAll = jest.fn().mockResolvedValue([]);

      // Simulate an active fetch using composite key (channelId:tabType)
      const fetchRegistry = require('../fetchRegistry');
      fetchRegistry.set('UC123:videos', {
        startTime: new Date().toISOString(),
        type: 'fetchAll',
        tabType: 'videos'
      });

      const result = await channelVideosService.getChannelVideos('UC123');

      // Should not throw, should return cached data
      expect(result.videos).toBeDefined();
      expect(logger.info).toHaveBeenCalledWith(
        expect.objectContaining({ channelId: 'UC123', tabType: 'videos' }),
        'Skipping auto-refresh - fetch already in progress for this tab'
      );

      // Clean up
      fetchRegistry.delete('UC123:videos');
    });

    test('should handle errors and return cached data', async () => {
      const Video = require('../../../models/video');
      // Never listed: the request waits for the listing, so its failure is the request's.
      const mockChannel = { ...mockChannelData, lastFetchedByTab: null, auto_download_enabled_tabs: 'video' };
      const mockVideos = [
        { youtube_id: 'video1', toJSON() { return this; } }
      ];

      Channel.findOne.mockResolvedValue(mockChannel);
      ChannelVideo.findAll.mockResolvedValue(mockVideos);
      ChannelVideo.count.mockResolvedValue(1);
      Video.findAll = jest.fn().mockResolvedValue([]);

      // Make fetchAndSaveVideosViaYtDlp throw an error
      const channelVideoFetcher = require('../channelVideoFetcher');
      jest.spyOn(channelVideoFetcher, 'fetchAndSaveVideosViaYtDlp').mockRejectedValue(new Error('Network error'));

      const result = await channelVideosService.getChannelVideos('UC123');

      expect(result.videos).toBeDefined();
      // Cached fallback has content, so no user-visible error.
      expect(result.fetchError).toBeUndefined();
      expect(logger.error).toHaveBeenCalledWith(
        expect.objectContaining({
          err: expect.any(Error),
          channelId: 'UC123'
        }),
        'Error fetching channel videos'
      );
    });

    test('should set fetchError=true when catch path yields no cached videos', async () => {
      const Video = require('../../../models/video');
      const mockChannel = { ...mockChannelData, auto_download_enabled_tabs: 'video' };

      Channel.findOne.mockResolvedValue(mockChannel);
      ChannelVideo.findAll.mockResolvedValue([]);
      ChannelVideo.count.mockResolvedValue(0);
      Video.findAll = jest.fn().mockResolvedValue([]);

      const channelVideoFetcher = require('../channelVideoFetcher');
      jest.spyOn(channelVideoFetcher, 'fetchAndSaveVideosViaYtDlp').mockRejectedValue(new Error('Network error'));

      const result = await channelVideosService.getChannelVideos('UC123');

      expect(result.videos).toEqual([]);
      expect(result.fetchError).toBe(true);
    });

    // freshFetchPerformed is the contract the frontend onFirstLoad latch
    // depends on. It must flip true only when the request waited for a
    // listing that resolved; the cache, background-refresh and
    // cached-fallback paths must NOT set it true.
    // These videos are flagged as recently-checked so the removal-validation
    // loop short-circuits and we don't hit the unmocked ChannelVideo.update path.
    const freshlyChecked = (extra = {}) => ({
      youtube_id: 'video1',
      youtube_removed: false,
      youtube_removed_checked_at: new Date(),
      toJSON() { return this; },
      ...extra,
    });

    const MINUTE_MS = 60 * 1000;
    const HOUR_MS = 60 * MINUTE_MS;
    const listedAgo = (ms) => JSON.stringify({ video: new Date(Date.now() - ms).toISOString() });

    // Stores a channel and its tab rows, and returns the spy on the yt-dlp listing.
    const setupTab = ({ lastFetchedByTab, rows = [freshlyChecked()], channel = {} }) => {
      const Video = require('../../../models/video');
      Channel.findOne.mockResolvedValue({
        ...mockChannelData,
        lastFetchedByTab,
        auto_download_enabled_tabs: 'video',
        ...channel,
      });
      ChannelVideo.findAll.mockResolvedValue(rows);
      ChannelVideo.count.mockResolvedValue(rows.length);
      Video.findAll = jest.fn().mockResolvedValue([]);
      const channelVideoFetcher = require('../channelVideoFetcher');
      return jest.spyOn(channelVideoFetcher, 'fetchAndSaveVideosViaYtDlp');
    };
    const neverSettles = () => new Promise(() => {});

    test('returns freshFetchPerformed=true when the request waited for a listing', async () => {
      const listing = setupTab({ lastFetchedByTab: null });
      listing.mockResolvedValue({ newVideos: 0 });

      const result = await channelVideosService.getChannelVideos('UC123');

      expect(listing).toHaveBeenCalled();
      expect(result.freshFetchPerformed).toBe(true);
    });

    test('names the listing it waited for by the finish time of its fetch-status result', async () => {
      const listing = setupTab({ lastFetchedByTab: null });
      listing.mockResolvedValue({ newVideos: 3 });

      const result = await channelVideosService.getChannelVideos('UC123');

      const { lastResult } = require('../fetchRegistry').isFetchInProgress('UC123', 'videos');
      expect(lastResult.newVideos).toBe(3);
      expect(result.listingFinishedAt).toBe(lastResult.finishedAt);
    });

    test('waits for the listing when the tab has never been listed', async () => {
      const listing = setupTab({ lastFetchedByTab: JSON.stringify({ short: new Date().toISOString() }) });
      listing.mockResolvedValue({ newVideos: 3 });

      const result = await channelVideosService.getChannelVideos('UC123');

      expect(listing).toHaveBeenCalledTimes(1);
      expect(result.refreshing).toBe(false);
    });

    test('waits for the listing when the tab has no rows', async () => {
      const listing = setupTab({ lastFetchedByTab: listedAgo(5 * MINUTE_MS), rows: [] });
      listing.mockResolvedValue({ newVideos: 0 });

      const result = await channelVideosService.getChannelVideos('UC123');

      expect(listing).toHaveBeenCalledTimes(1);
      expect(result.freshFetchPerformed).toBe(true);
    });

    test('answers from the database without waiting when the tab has rows and is stale', async () => {
      const listing = setupTab({ lastFetchedByTab: listedAgo(6 * HOUR_MS) });
      listing.mockReturnValue(neverSettles());

      const result = await channelVideosService.getChannelVideos('UC123');

      expect(result.videos).toHaveLength(1);
      expect(result.refreshing).toBe(true);
      expect(result.freshFetchPerformed).toBe(false);
    });

    test('reports no refresh for a tab listed within the hour', async () => {
      const listing = setupTab({ lastFetchedByTab: listedAgo(5 * MINUTE_MS) });

      const result = await channelVideosService.getChannelVideos('UC123');

      expect(listing).not.toHaveBeenCalled();
      expect(result.refreshing).toBe(false);
    });

    test('reports refreshing without starting a second refresh when one is in flight', async () => {
      const listing = setupTab({ lastFetchedByTab: listedAgo(6 * HOUR_MS) });
      const fetchRegistry = require('../fetchRegistry');
      fetchRegistry.set('UC123:videos', { startTime: new Date().toISOString(), type: 'feedCheck', tabType: 'videos' });

      const result = await channelVideosService.getChannelVideos('UC123');

      expect(result.refreshing).toBe(true);
      expect(listing).not.toHaveBeenCalled();
    });

    // A Load More is the user's own fetch: the client already follows it and
    // reloads the list when it ends, which a "refreshing" answer would stop.
    test('does not report a Load More in flight as a background refresh', async () => {
      const listing = setupTab({ lastFetchedByTab: listedAgo(6 * HOUR_MS) });
      const fetchRegistry = require('../fetchRegistry');
      fetchRegistry.set('UC123:videos', { startTime: new Date().toISOString(), type: 'fetchAll', tabType: 'videos' });

      const result = await channelVideosService.getChannelVideos('UC123');

      expect(result.refreshing).toBe(false);
      expect(listing).not.toHaveBeenCalled();
    });

    test('does not report a Load More in flight as refreshing for a never-listed tab', async () => {
      const listing = setupTab({ lastFetchedByTab: null });
      const fetchRegistry = require('../fetchRegistry');
      fetchRegistry.set('UC123:videos', { startTime: new Date().toISOString(), type: 'fetchAll', tabType: 'videos' });

      const result = await channelVideosService.getChannelVideos('UC123');

      expect(result.refreshing).toBe(false);
      expect(listing).not.toHaveBeenCalled();
    });

    // The hourly feed check, or another request's first listing, is already
    // listing the tab: the client follows that listing to its end.
    test('reports a background listing in flight as refreshing for a never-listed tab', async () => {
      const listing = setupTab({ lastFetchedByTab: null, rows: [] });
      const fetchRegistry = require('../fetchRegistry');
      fetchRegistry.set('UC123:videos', { startTime: new Date().toISOString(), type: 'feedCheck', tabType: 'videos' });

      const result = await channelVideosService.getChannelVideos('UC123');

      expect(result.refreshing).toBe(true);
      expect(result.freshFetchPerformed).toBe(false);
      expect(listing).not.toHaveBeenCalled();
    });

    test('a failed background refresh is logged and does not reject', async () => {
      const listing = setupTab({ lastFetchedByTab: listedAgo(6 * HOUR_MS) });
      listing.mockRejectedValue(new Error('yt-dlp failed'));
      const fetchRegistry = require('../fetchRegistry');

      const result = await channelVideosService.getChannelVideos('UC123');
      await flushPromises();

      expect(result.videos).toHaveLength(1);
      expect(result.fetchError).toBeUndefined();
      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ err: expect.any(Error), channelId: 'UC123', tabType: 'videos' }),
        'Background channel listing refresh failed'
      );
      expect(fetchRegistry.has('UC123:videos')).toBe(false);
    });

    test('does not start another background refresh right after a failed one', async () => {
      const listing = setupTab({ lastFetchedByTab: listedAgo(6 * HOUR_MS) });
      listing.mockRejectedValue(new Error('yt-dlp failed'));
      await channelVideosService.getChannelVideos('UC123');
      await flushPromises();

      const result = await channelVideosService.getChannelVideos('UC123');

      expect(result.refreshing).toBe(false);
      expect(listing).toHaveBeenCalledTimes(1);
    });

    test('skips the refresh when the feed was checked recently', async () => {
      const listing = setupTab({
        lastFetchedByTab: listedAgo(2 * HOUR_MS),
        channel: { feed_checked_at: new Date(Date.now() - 5 * MINUTE_MS) },
      });

      const result = await channelVideosService.getChannelVideos('UC123');

      expect(listing).not.toHaveBeenCalled();
      expect(result.refreshing).toBe(false);
    });

    test('treats a page with a live row as stale after an hour', async () => {
      const listing = setupTab({
        lastFetchedByTab: listedAgo(2 * HOUR_MS),
        rows: [freshlyChecked({ live_status: 'is_live' })],
        channel: { feed_checked_at: new Date(Date.now() - 5 * MINUTE_MS) },
      });
      listing.mockReturnValue(neverSettles());

      const result = await channelVideosService.getChannelVideos('UC123');

      expect(result.refreshing).toBe(true);
    });

    test('never lists a tab the channel does not have', async () => {
      const listing = setupTab({
        lastFetchedByTab: null,
        rows: [],
        channel: { available_tabs: 'videos' },
      });

      const result = await channelVideosService.getChannelVideos(
        'UC123', 1, 50, 'off', '', 'date', 'desc', 'shorts'
      );

      expect(listing).not.toHaveBeenCalled();
      expect(result.refreshing).toBe(false);
    });

    test('returns freshFetchPerformed=false when cache is fresh enough to skip yt-dlp', async () => {
      const Video = require('../../../models/video');
      const mockChannel = {
        ...mockChannelData,
        lastFetchedByTab: JSON.stringify({ video: new Date().toISOString() }),
        auto_download_enabled_tabs: 'video'
      };

      Channel.findOne.mockResolvedValue(mockChannel);
      ChannelVideo.findAll.mockResolvedValue([freshlyChecked()]);
      ChannelVideo.count.mockResolvedValue(1);
      Video.findAll = jest.fn().mockResolvedValue([]);

      const channelVideoFetcher = require('../channelVideoFetcher');
      const ytdlpSpy = jest.spyOn(channelVideoFetcher, 'fetchAndSaveVideosViaYtDlp').mockResolvedValue({ newVideos: 0 });

      const result = await channelVideosService.getChannelVideos('UC123');

      expect(ytdlpSpy).not.toHaveBeenCalled();
      expect(result.freshFetchPerformed).toBe(false);
    });

    test('does not set freshFetchPerformed=true when yt-dlp throws and cache fallback fires', async () => {
      const Video = require('../../../models/video');
      const mockChannel = {
        ...mockChannelData,
        // Never listed: the request waits for the listing and falls back to the cache.
        lastFetchedByTab: null,
        auto_download_enabled_tabs: 'video'
      };

      Channel.findOne.mockResolvedValue(mockChannel);
      ChannelVideo.findAll.mockResolvedValue([freshlyChecked()]);
      ChannelVideo.count.mockResolvedValue(1);
      Video.findAll = jest.fn().mockResolvedValue([]);

      const channelVideoFetcher = require('../channelVideoFetcher');
      jest.spyOn(channelVideoFetcher, 'fetchAndSaveVideosViaYtDlp').mockRejectedValue(new Error('yt-dlp failed'));

      const result = await channelVideosService.getChannelVideos('UC123');

      expect(result.freshFetchPerformed).toBeFalsy();
    });
  });

  describe('fetchAllChannelVideos', () => {
    test('should fetch all videos and return paginated results', async () => {
      const Video = require('../../../models/video');
      const mockChannel = { ...mockChannelData, save: jest.fn(), reload: jest.fn(), url: 'https://youtube.com/@test' };

      Channel.findOne.mockResolvedValue(mockChannel);

      // Mock executeYtDlpCommand to return video data
      const channelYtdlpExecutor = require('../channelYtdlpExecutor');
      jest.spyOn(channelYtdlpExecutor, 'executeYtDlpCommand').mockResolvedValue(toEntryLines([
        { id: 'video1', title: 'Video 1', timestamp: 1704067200, playlist_uploader_id: '@test' },
        { id: 'video2', title: 'Video 2', timestamp: 1704067300, playlist_uploader_id: '@test' }
      ]));

      ChannelVideo.findOrCreate.mockResolvedValue([{}, true]);
      ChannelVideo.findAll.mockResolvedValue([
        { youtube_id: 'video1', title: 'Video 1', publishedAt: '2024-01-01', toJSON() { return this; } },
        { youtube_id: 'video2', title: 'Video 2', publishedAt: '2024-01-02', toJSON() { return this; } }
      ]);
      ChannelVideo.count.mockResolvedValue(2);
      ChannelVideo.findOne.mockResolvedValue({ publishedAt: '2024-01-01' });
      Video.findAll = jest.fn().mockResolvedValue([]);

      const result = await channelVideosService.fetchAllChannelVideos('UC123', 1, 50);

      expect(result.success).toBe(true);
      expect(result.videosFound).toBe(2);
      expect(result.videos).toBeDefined();
      expect(mockChannel.reload).toHaveBeenCalled();
    });

    test('should throw error when fetch already in progress', async () => {
      // Composite key is channelId:tabType
      const fetchRegistry = require('../fetchRegistry');
      fetchRegistry.set('UC123:videos', {
        startTime: new Date().toISOString(),
        type: 'autoRefresh',
        tabType: 'videos'
      });

      await expect(channelVideosService.fetchAllChannelVideos('UC123')).rejects.toThrow('fetch operation is already in progress');

      // Clean up
      fetchRegistry.delete('UC123:videos');
    });

    test('should throw error when channel not found', async () => {
      Channel.findOne.mockResolvedValue(null);

      await expect(channelVideosService.fetchAllChannelVideos('UC999')).rejects.toThrow('Channel not found in database');
    });

    test('should clean up activeFetches on error', async () => {
      const fetchRegistry = require('../fetchRegistry');
      const mockChannel = { ...mockChannelData };
      Channel.findOne.mockResolvedValue(mockChannel);

      const channelYtdlpExecutor = require('../channelYtdlpExecutor');
      jest.spyOn(channelYtdlpExecutor, 'executeYtDlpCommand').mockRejectedValue(new Error('yt-dlp error'));

      await expect(channelVideosService.fetchAllChannelVideos('UC123')).rejects.toThrow('yt-dlp error');

      // Verify activeFetches was cleaned up
      expect(fetchRegistry.has('UC123:videos')).toBe(false);
    });

    test('clears terminated_at when a full fetch succeeds on a previously terminated channel', async () => {
      const Video = require('../../../models/video');
      const mockChannel = {
        ...mockChannelData,
        save: jest.fn(),
        reload: jest.fn(),
        update: jest.fn().mockResolvedValue(),
        url: 'https://youtube.com/@test',
        terminated_at: new Date('2026-03-01T00:00:00Z')
      };

      Channel.findOne.mockResolvedValue(mockChannel);

      const channelYtdlpExecutor = require('../channelYtdlpExecutor');
      jest.spyOn(channelYtdlpExecutor, 'executeYtDlpCommand').mockResolvedValue(toEntryLines([
        { id: 'v1', title: 'V1', timestamp: 1704067200, playlist_uploader_id: '@test' }
      ]));

      ChannelVideo.findOrCreate.mockResolvedValue([{}, true]);
      ChannelVideo.findAll.mockResolvedValue([
        { youtube_id: 'v1', toJSON() { return this; } }
      ]);
      ChannelVideo.count.mockResolvedValue(1);
      Video.findAll = jest.fn().mockResolvedValue([]);

      await channelVideosService.fetchAllChannelVideos('UC123', 1, 50);

      expect(mockChannel.update).toHaveBeenCalledWith({ terminated_at: null });
    });

    test('does not touch terminated_at on a never-terminated channel', async () => {
      const Video = require('../../../models/video');
      const mockChannel = {
        ...mockChannelData,
        save: jest.fn(),
        reload: jest.fn(),
        update: jest.fn().mockResolvedValue(),
        url: 'https://youtube.com/@test',
        terminated_at: null
      };

      Channel.findOne.mockResolvedValue(mockChannel);

      const channelYtdlpExecutor = require('../channelYtdlpExecutor');
      jest.spyOn(channelYtdlpExecutor, 'executeYtDlpCommand').mockResolvedValue(toEntryLines([
        { id: 'v1', title: 'V1', timestamp: 1704067200, playlist_uploader_id: '@test' }
      ]));

      ChannelVideo.findOrCreate.mockResolvedValue([{}, true]);
      ChannelVideo.findAll.mockResolvedValue([
        { youtube_id: 'v1', toJSON() { return this; } }
      ]);
      ChannelVideo.count.mockResolvedValue(1);
      Video.findAll = jest.fn().mockResolvedValue([]);

      await channelVideosService.fetchAllChannelVideos('UC123', 1, 50);

      expect(mockChannel.update).not.toHaveBeenCalled();
    });

    test('uses yt-dlp for full fetch even when YouTube API is available', async () => {
      const Video = require('../../../models/video');
      const mockChannel = { ...mockChannelData, save: jest.fn(), reload: jest.fn(), url: 'https://www.youtube.com/@test' };

      Channel.findOne.mockResolvedValue(mockChannel);

      youtubeApi.isAvailable.mockReturnValue(true);
      youtubeApi.getApiKey.mockReturnValue('key');
      const channelYtdlpExecutor = require('../channelYtdlpExecutor');
      jest.spyOn(channelYtdlpExecutor, 'executeYtDlpCommand').mockResolvedValue(toEntryLines([
        { id: 'yt-v1', title: 'yt-dlp V1', timestamp: 1714521600, playlist_uploader_id: '@test' }
      ]));

      ChannelVideo.findOrCreate.mockResolvedValue([{}, true]);
      ChannelVideo.findAll.mockResolvedValue([
        { youtube_id: 'yt-v1', title: 'yt-dlp V1', toJSON() { return this; } },
      ]);
      ChannelVideo.count.mockResolvedValue(1);
      Video.findAll = jest.fn().mockResolvedValue([]);

      const result = await channelVideosService.fetchAllChannelVideos('UC123', 1, 50, 'off', 'videos');

      expect(channelYtdlpExecutor.executeYtDlpCommand).toHaveBeenCalled();
      expect(result.success).toBe(true);
      expect(result.videosFound).toBe(1);
    });

    test('should update channel URL if changed', async () => {
      const Video = require('../../../models/video');
      const newUrl = 'https://www.youtube.com/@newhandle';
      const mockChannel = {
        ...mockChannelData,
        url: 'https://youtube.com/@oldhandle',
        save: jest.fn(),
        reload: jest.fn()
      };

      Channel.findOne.mockResolvedValue(mockChannel);

      const channelYtdlpExecutor = require('../channelYtdlpExecutor');
      jest.spyOn(channelYtdlpExecutor, 'executeYtDlpCommand').mockResolvedValue(toEntryLines([
        { id: 'video1', title: 'Video 1', timestamp: 1704067200, playlist_uploader_id: '@newhandle' }
      ]));

      ChannelVideo.findOrCreate.mockResolvedValue([{}, true]);
      ChannelVideo.findAll.mockResolvedValue([
        { youtube_id: 'video1', toJSON() { return this; } }
      ]);
      ChannelVideo.count.mockResolvedValue(1);
      Video.findAll = jest.fn().mockResolvedValue([]);

      await channelVideosService.fetchAllChannelVideos('UC123');

      expect(mockChannel.url).toBe(newUrl);
      expect(logger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          channelTitle: expect.any(String),
          oldUrl: expect.any(String),
          newUrl: newUrl
        }),
        'Channel URL updated'
      );
    });

    test('saves a handle in another script in the encoded form the tab refresh uses', async () => {
      const Video = require('../../../models/video');
      const mockChannel = {
        channel_id: 'UC123',
        title: 'Test Channel',
        url: 'https://www.youtube.com/@old',
        save: jest.fn(),
        reload: jest.fn()
      };
      Channel.findOne.mockResolvedValue(mockChannel);

      const channelYtdlpExecutor = require('../channelYtdlpExecutor');
      jest.spyOn(channelYtdlpExecutor, 'executeYtDlpCommand').mockResolvedValue(toEntryLines([
        { id: 'video1', title: 'Video 1', timestamp: 1704067200, playlist_uploader_id: '@\u0939\u093f\u0902\u0926\u0940' }
      ]));
      ChannelVideo.findOrCreate.mockResolvedValue([{}, true]);
      ChannelVideo.findAll.mockResolvedValue([
        { youtube_id: 'video1', toJSON() { return this; } }
      ]);
      ChannelVideo.count.mockResolvedValue(1);
      Video.findAll = jest.fn().mockResolvedValue([]);

      await channelVideosService.fetchAllChannelVideos('UC123');

      expect(mockChannel.url).toBe('https://www.youtube.com/@%E0%A4%B9%E0%A4%BF%E0%A4%82%E0%A4%A6%E0%A5%80');
    });
  });

  describe('fetchAllChannelVideos progress', () => {
    let channelYtdlpExecutor;
    let fetchRegistry;
    let mockChannel;

    beforeEach(() => {
      const Video = require('../../../models/video');
      mockChannel = { ...mockChannelData, save: jest.fn(), reload: jest.fn(), url: 'https://www.youtube.com/@test' };
      Channel.findOne.mockResolvedValue(mockChannel);
      ChannelVideo.findOrCreate.mockResolvedValue([{}, true]);
      ChannelVideo.findAll.mockResolvedValue([]);
      ChannelVideo.count.mockResolvedValue(0);
      Video.findAll = jest.fn().mockResolvedValue([]);

      channelYtdlpExecutor = require('../channelYtdlpExecutor');
      fetchRegistry = require('../fetchRegistry');
    });

    const entry = (id) => ({ id, title: id, timestamp: 1704067200, playlist_uploader_id: '@test' });

    test('reports the number of entries yt-dlp has printed so far', async () => {
      let progressMidFetch;
      jest.spyOn(channelYtdlpExecutor, 'executeYtDlpCommand').mockImplementation(async (args, file, { onStdoutData }) => {
        onStdoutData(Buffer.from(toEntryLines([entry('v1'), entry('v2')])));
        onStdoutData(Buffer.from(toEntryLines([entry('v3')])));
        progressMidFetch = fetchRegistry.isFetchInProgress('UC123', 'videos').progress;
        return toEntryLines([entry('v1'), entry('v2'), entry('v3')]);
      });

      await channelVideosService.fetchAllChannelVideos('UC123', 1, 50);

      expect(progressMidFetch).toEqual({ itemsFetched: 3, stage: 'listing' });
    });

    test('reports zero entries before yt-dlp prints anything', async () => {
      let progressAtStart;
      jest.spyOn(channelYtdlpExecutor, 'executeYtDlpCommand').mockImplementation(async () => {
        progressAtStart = fetchRegistry.isFetchInProgress('UC123', 'videos').progress;
        return '';
      });

      await channelVideosService.fetchAllChannelVideos('UC123', 1, 50);

      expect(progressAtStart).toEqual({ itemsFetched: 0, stage: 'listing' });
    });

    test('reports the saving stage while the listing is written to the database', async () => {
      const channelVideoWriter = require('../channelVideoWriter');
      let progressWhileSaving;
      jest.spyOn(channelVideoWriter, 'insertVideosIntoDb').mockImplementation(async () => {
        progressWhileSaving = fetchRegistry.isFetchInProgress('UC123', 'videos').progress;
      });
      jest.spyOn(channelYtdlpExecutor, 'executeYtDlpCommand').mockResolvedValue(toEntryLines([entry('v1'), entry('v2')]));

      await channelVideosService.fetchAllChannelVideos('UC123', 1, 50);

      expect(progressWhileSaving).toEqual({ itemsFetched: 2, stage: 'saving' });
    });

    test('asks yt-dlp to stream entries as each page arrives', async () => {
      jest.spyOn(channelYtdlpExecutor, 'executeYtDlpCommand').mockResolvedValue('');

      await channelVideosService.fetchAllChannelVideos('UC123', 1, 50);

      const [args] = channelYtdlpExecutor.executeYtDlpCommand.mock.calls[0];
      expect(args).toEqual(expect.arrayContaining(['--dump-json', '--lazy-playlist']));
    });

    test('falls back to the /channel/ URL for a channel without a handle', async () => {
      jest.spyOn(channelYtdlpExecutor, 'executeYtDlpCommand').mockResolvedValue(toEntryLines([
        { id: 'v1', title: 'V1', timestamp: 1704067200, playlist_uploader_id: null, playlist_channel_id: 'UC123' }
      ]));

      await channelVideosService.fetchAllChannelVideos('UC123', 1, 50);

      expect(mockChannel.url).toBe('https://www.youtube.com/channel/UC123');
    });

    test('keeps the stored URL when the tab lists no videos', async () => {
      jest.spyOn(channelYtdlpExecutor, 'executeYtDlpCommand').mockResolvedValue('');

      const result = await channelVideosService.fetchAllChannelVideos('UC123', 1, 50);

      expect(result.videosFound).toBe(0);
      expect(mockChannel.url).toBe('https://www.youtube.com/@test');
    });
  });

  describe('buildChannelVideosResponse with hidden_tabs', () => {
    test('returns effective availableTabs excluding hidden tabs', () => {
      const channel = {
        ...mockChannelData,
        available_tabs: 'videos,shorts,streams',
        hidden_tabs: 'shorts'
      };

      const result = channelVideosService.buildChannelVideosResponse([mockVideoData], channel, 'cache', null, false, 'video');

      expect(result.availableTabs).toEqual(['videos', 'streams']);
    });
  });
});
