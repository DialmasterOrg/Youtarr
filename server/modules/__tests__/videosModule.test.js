/* eslint-env jest */
const { Sequelize } = require('sequelize');
const { stateWhere, notStateWhere } = require('../videoRemovalState');

const { Op } = Sequelize;

// What the rescan and the page-load check write when a file is gone or (back) on disk.
const MISSING_COLUMNS = { removed: true, removed_reason: 'not_found', removed_at: expect.any(Date), removed_detail: null };
const PRESENT_COLUMNS = { removed: false, removed_reason: null, removed_at: null, removed_detail: null };

describe('VideosModule', () => {
  let VideosModule;
  let mockSequelize;
  let mockVideo;
  let mockLibraryRootCheck;
  let mockMissingGate;
  let mockStorageGuard;
  let mockWatchStatusQueries;
  let mockFs;
  let mockConfigModule;
  let mockYoutubeExistenceCheck;
  let mockLogger;
  let mockNfoGenerator;
  let mockMessageEmitter;
  let mockM3uGenerator;
  let mockInfoJsonCachePruner;
  let mockScheduledTaskRuns;
  let mockExecFile;
  let mockEpisodeInfo;
  let mockEpisodePlacement;

  beforeEach(() => {
    jest.resetModules();

    // Mock the Video model
    mockVideo = {
      count: jest.fn(),
      findAll: jest.fn(),
      aggregate: jest.fn(),
      update: jest.fn().mockResolvedValue([0]),
      findByPk: jest.fn().mockResolvedValue(null)
    };

    // Mock the Channel model
    const mockChannel = {
      findAll: jest.fn().mockResolvedValue([])
    };

    mockWatchStatusQueries = {
      getWatchedByMap: jest.fn().mockResolvedValue(new Map()),
      buildWatchedExistsSql: jest.fn().mockReturnValue({
        sql: 'EXISTS (SELECT 1 FROM video_watch_status vws WHERE vws.video_id = videos.id AND vws.played = 1)',
        replacements: {}
      })
    };

    // Mock the sequelize instance
    mockSequelize = {
      query: jest.fn(),
      dialect: {},
      col: jest.fn((name) => name),
      fn: jest.fn((...args) => ['fn', args]),
      literal: jest.fn((sql) => sql),
    };

    // Mock fs promises
    mockFs = {
      stat: jest.fn(),
      readdir: jest.fn(),
      access: jest.fn(),
      readFile: jest.fn(),
      writeFile: jest.fn()
    };

    // Mock configModule
    mockConfigModule = {
      directoryPath: '/test/output/dir',
      getConfig: jest.fn().mockReturnValue({}),
      updateConfig: jest.fn(),
      getJobsPath: jest.fn().mockReturnValue('/test/jobs')
    };

    mockYoutubeExistenceCheck = {
      check: jest.fn().mockResolvedValue('exists'),
      EXISTENCE: { EXISTS: 'exists', REMOVED: 'removed', UNKNOWN: 'unknown' }
    };

    // Mock logger - use the mock from __mocks__/logger.js
    mockLogger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
      debug: jest.fn(),
      trace: jest.fn(),
      fatal: jest.fn()
    };

    mockNfoGenerator = {
      writeVideoNfoFile: jest.fn().mockReturnValue(true),
      readDateAdded: jest.fn().mockReturnValue(null)
    };

    mockMessageEmitter = {
      emitMessage: jest.fn()
    };

    mockM3uGenerator = {
      regenerateAllChannelM3Us: jest.fn().mockResolvedValue({ attempted: 0, succeeded: 0 })
    };

    mockInfoJsonCachePruner = {
      pruneUntracked: jest.fn().mockResolvedValue({ scanned: 0, removed: 0, failed: 0 })
    };

    // Mock the database module
    jest.doMock('../../db.js', () => ({
      Sequelize,
      sequelize: mockSequelize
    }));

    // Mock the models
    jest.doMock('../../models', () => ({
      Video: mockVideo,
      Job: { _name: 'Job' },
      JobVideo: { _name: 'JobVideo' },
    }));

    // Mock the watch status query module (owns the watchedBy aggregation)
    jest.doMock('../mediaServers/watchStatusQueries', () => mockWatchStatusQueries);

    // Mock the Channel model
    jest.doMock('../../models/channel', () => mockChannel);

    // Mock fs
    jest.doMock('fs', () => ({
      promises: mockFs
    }));

    // Mock child_process for the ffprobe resolution fallback; fails by
    // default so only tests that opt in exercise the success path.
    mockExecFile = jest.fn((file, args, opts, cb) => cb(new Error('ffprobe unavailable')));
    jest.doMock('child_process', () => ({
      execFile: mockExecFile
    }));

    // Mock configModule
    jest.doMock('../configModule', () => mockConfigModule);

    jest.doMock('../youtubeExistenceCheck', () => mockYoutubeExistenceCheck);

    // The downloads folder looks mounted unless a test says otherwise.
    // checkLibraryRoot for the rescan, checkLibraryAvailable for the page-load file check.
    mockLibraryRootCheck = {
      ...jest.requireActual('../libraryRootCheck'),
      checkLibraryRoot: jest.fn().mockResolvedValue({ ok: true }),
      checkLibraryAvailable: jest.fn().mockResolvedValue({ ok: true }),
      forgetStoredFilesProbe: jest.fn(),
    };
    jest.doMock('../libraryRootCheck', () => mockLibraryRootCheck);

    // The walk finds the library unless a test says otherwise.
    mockMissingGate = {
      loadMissingGate: jest.fn().mockResolvedValue({ held: [], holdsBack: () => false, message: null }),
    };
    jest.doMock('../rescanMissingGate', () => mockMissingGate);

    mockStorageGuard = { recheckLibrary: jest.fn().mockResolvedValue({ paused: false, reasons: [] }) };
    jest.doMock('../storageGuard', () => mockStorageGuard);

    jest.doMock('../nfoGenerator', () => mockNfoGenerator);

    mockEpisodeInfo = { getEpisodeInfoMap: jest.fn().mockResolvedValue(new Map()) };
    jest.doMock('../tvShows/episodeInfo', () => mockEpisodeInfo);
    mockEpisodePlacement = { rewriteEpisodeNfo: jest.fn().mockResolvedValue(false) };
    jest.doMock('../tvShows/episodePlacement', () => mockEpisodePlacement);

    jest.doMock('../messageEmitter', () => mockMessageEmitter);

    jest.doMock('../m3uGenerator', () => mockM3uGenerator);

    jest.doMock('../infoJsonCachePruner', () => mockInfoJsonCachePruner);

    mockScheduledTaskRuns = { record: jest.fn().mockResolvedValue(undefined) };
    jest.doMock('../scheduledTaskRuns', () => mockScheduledTaskRuns);

    // Mock logger
    jest.doMock('../../logger', () => mockLogger);

    // Require the module after mocks are in place
    VideosModule = require('../videosModule');
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('constructor', () => {
    test('should create an instance of VideosModule', () => {
      expect(VideosModule).toBeDefined();
      expect(VideosModule.getVideosPaginated).toBeDefined();
      expect(typeof VideosModule.getVideosPaginated).toBe('function');
      expect(VideosModule.backfillVideoMetadata).toBeDefined();
      expect(typeof VideosModule.backfillVideoMetadata).toBe('function');
      expect(VideosModule.scanForVideoFiles).toBeDefined();
      expect(typeof VideosModule.scanForVideoFiles).toBe('function');
    });
  });

  describe('getVideosPaginated', () => {
    test('should successfully return paginated videos with default options', async () => {
      const mockVideos = [
        {
          id: 1,
          youtubeId: 'abc123',
          youTubeChannelName: 'Test Channel',
          youTubeVideoName: 'Test Video',
          duration: 300,
          originalDate: '20240101',
          description: 'Test description',
          channel_id: 'channel123',
          filePath: '/test/output/dir/Test Channel/video [abc123].mp4',
          fileSize: '1000',
          removed: false,
          youtube_removed: false,
          youtube_removed_checked_at: null,
          timeCreated: new Date('2024-01-01')
        },
        {
          id: 2,
          youtubeId: 'def456',
          youTubeChannelName: 'Another Channel',
          youTubeVideoName: 'Another Video',
          duration: 600,
          originalDate: '20240102',
          description: 'Another description',
          channel_id: 'channel456',
          filePath: '/test/output/dir/Another Channel/video [def456].mp4',
          fileSize: '2000',
          removed: false,
          youtube_removed: false,
          youtube_removed_checked_at: null,
          timeCreated: new Date('2024-01-02')
        }
      ];

      // Mock count query
      mockVideo.count.mockResolvedValue(2);
      mockVideo.findAll.mockResolvedValue(mockVideos);
      mockVideo.aggregate.mockResolvedValue([]);

      // Mock file stat checks for both videos
      mockFs.stat.mockResolvedValueOnce({ size: 1000 });
      mockFs.stat.mockResolvedValueOnce({ size: 2000 });

      const result = await VideosModule.getVideosPaginated();

      expect(result).toEqual({
        channels: [],
        enabledChannels: [],
        videos: mockVideos,
        total: 2,
        page: 1,
        totalPages: 1,
        libraryWarning: null,
        hiddenDeletedCount: null
      });
      // Count query + videos query + getAllUniqueChannels query + no update queries needed
      expect(mockVideo.count).toHaveBeenCalledTimes(1);
      expect(mockVideo.count).toHaveBeenCalledWith(expect.objectContaining({
        distinct: true,
      }));
      expect(mockVideo.findAll).toHaveBeenCalledTimes(1);
      expect(mockVideo.aggregate).toHaveBeenCalledTimes(1);
      expect(mockYoutubeExistenceCheck.check).toHaveBeenCalledTimes(2);
      expect(mockVideo.update).toHaveBeenCalledTimes(1);
      expect(mockVideo.update).toHaveBeenCalledWith(
        { youtube_removed_checked_at: expect.any(Date) },
        { where: { id: [1, 2] } }
      );
    });

    test('lists a video once when it is linked to several jobs (groups the jobvideos join)', async () => {
      const { JobVideo, Job } = require('../../models');

      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockVideo.aggregate.mockResolvedValue([]);
      mockSequelize.fn.mockImplementation((...args) => ['fn', ...args]);

      await VideosModule.getVideosPaginated();

      expect(mockVideo.findAll).toHaveBeenCalledWith({
        attributes: {
          include: [
            [
              mockSequelize.fn(
                'COALESCE',
                mockSequelize.col('Video.last_downloaded_at'),
                mockSequelize.fn('MAX', mockSequelize.col('jobVideos->job.time_created')),
                mockSequelize.fn('STR_TO_DATE', mockSequelize.col('Video.original_date'), '%Y%m%d'),
              ),
              'timeCreated',
            ],
          ],
        },
        include: [{
          model: JobVideo,
          as: 'jobVideos',
          attributes: [],
          include: [{
            model: Job,
            as: 'job',
            attributes: [],
          }],
        }],
        where: {},
        group: 'Video.id',
        order: [['timeCreated', 'DESC']],
        limit: 12,
        offset: 0,
        subQuery: false,
        raw: true,
      });
    });

    test('should execute the correct SQL query for channel names', async () => {
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockVideo.aggregate.mockResolvedValue([]);

      await VideosModule.getVideosPaginated();

      expect(mockVideo.aggregate).toHaveBeenCalledWith('youTubeChannelName', 'distinct', expect.objectContaining({
        where: {
          youTubeChannelName: {
            [Sequelize.Op.not]: null,
          },
        },
      }));
    });

    test('should return empty array when no videos found', async () => {
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockVideo.aggregate.mockResolvedValue([]);

      const result = await VideosModule.getVideosPaginated();

      expect(result.videos).toEqual([]);
      expect(result.total).toBe(0);
      expect(result.totalPages).toBe(0);
      expect(mockVideo.count).toHaveBeenCalledTimes(1);
      expect(mockVideo.findAll).toHaveBeenCalledTimes(1);
      expect(mockVideo.aggregate).toHaveBeenCalledTimes(1);
    });

    test('should handle database query errors', async () => {
      const mockError = new Error('Database connection failed');
      mockVideo.count.mockRejectedValue(mockError);

      await expect(VideosModule.getVideosPaginated()).rejects.toThrow('Database connection failed');

      expect(mockLogger.error).toHaveBeenCalledWith({ err: mockError }, 'Error in getVideosPaginated');
      expect(mockVideo.count).toHaveBeenCalledTimes(1);
    });

    test('should handle sequelize-specific errors', async () => {
      const sequelizeError = new Error('SequelizeDatabaseError: Table videos does not exist');
      mockVideo.count.mockRejectedValue(sequelizeError);

      await expect(VideosModule.getVideosPaginated()).rejects.toThrow('SequelizeDatabaseError');

      expect(mockLogger.error).toHaveBeenCalledWith({ err: sequelizeError }, 'Error in getVideosPaginated');
    });

    test('should handle search filter correctly', async () => {
      mockVideo.count.mockResolvedValue(1);
      mockVideo.findAll.mockResolvedValue([]);
      mockVideo.aggregate.mockResolvedValue([]);

      await VideosModule.getVideosPaginated({ search: 'test video' });

      expect(mockVideo.findAll).toHaveBeenCalledWith(expect.objectContaining({
        where: {
          [Sequelize.Op.and]: [{
            [Sequelize.Op.or]: [
              { youTubeVideoName: { [Sequelize.Op.like]: '%test video%' } },
              { youTubeChannelName: { [Sequelize.Op.like]: '%test video%' } },
            ],
          }],
        },
      }));
    });

    test('should handle pagination parameters correctly', async () => {
      mockVideo.count.mockResolvedValue(100);
      mockVideo.findAll.mockResolvedValue([]);
      mockVideo.aggregate.mockResolvedValue([]);

      await VideosModule.getVideosPaginated({ page: 3, limit: 20 });

      expect(mockVideo.findAll).toHaveBeenCalledWith(expect.objectContaining({
        limit: 20,
        offset: 40, // (page 3 - 1) * limit 20 = 40
      }));
    });

    test('should handle sort options correctly', async () => {
      // Test sort by published date ascending
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockVideo.aggregate.mockResolvedValue([]);

      await VideosModule.getVideosPaginated({ sortBy: 'published', sortOrder: 'asc' });

      expect(mockVideo.findAll).toHaveBeenCalledWith(expect.objectContaining({
        order: [['originalDate', 'ASC']],
      }));

      jest.clearAllMocks();

      // Test default sort (added date descending)
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockVideo.aggregate.mockResolvedValue([]);

      await VideosModule.getVideosPaginated();

      expect(mockVideo.findAll).toHaveBeenCalledWith(expect.objectContaining({
        order: [['timeCreated', 'DESC']],
      }));
    });

    test('should handle date filters correctly', async () => {
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockVideo.aggregate.mockResolvedValue([]);

      await VideosModule.getVideosPaginated({
        dateFrom: '2024-01-01',
        dateTo: '2024-12-31'
      });

      expect(mockVideo.count).toHaveBeenCalledWith(expect.objectContaining({
        where: {
          originalDate: {
            // Dates formatted without dashes
            [Sequelize.Op.gte]: '20240101',
            [Sequelize.Op.lte]: '20241231'
          },
        },
      }));
    });

    test('should handle channel filter correctly', async () => {
      mockVideo.count.mockResolvedValue(5);
      mockVideo.findAll.mockResolvedValue([]);
      mockVideo.aggregate.mockResolvedValue([]);

      await VideosModule.getVideosPaginated({ channelFilter: 'Test Channel' });

      expect(mockVideo.count).toHaveBeenCalledWith(expect.objectContaining({
        where: {
          youTubeChannelName: 'Test Channel',
        },
      }));
    });

    test('should filter on a single youtubeId', async () => {
      mockVideo.count.mockResolvedValue(1);
      mockVideo.findAll.mockResolvedValue([]);
      mockVideo.aggregate.mockResolvedValue([]);

      await VideosModule.getVideosPaginated({ youtubeId: 'dQw4w9WgXcQ' });

      expect(mockVideo.count).toHaveBeenCalledWith(expect.objectContaining({
        where: {
          youtubeId: 'dQw4w9WgXcQ',
        },
      }));
    });

    describe('getVideoByYoutubeId', () => {
      test('returns the matching row and applies no removal-state filter', async () => {
        const row = { id: 3, youtubeId: 'dQw4w9WgXcQ', removed: true };
        const listing = jest.spyOn(VideosModule, 'getVideosPaginated').mockResolvedValue({ videos: [row] });

        await expect(VideosModule.getVideoByYoutubeId('dQw4w9WgXcQ')).resolves.toBe(row);

        expect(listing).toHaveBeenCalledWith({ youtubeId: 'dQw4w9WgXcQ', limit: 1 });
      });

      test('returns null when no row matches', async () => {
        jest.spyOn(VideosModule, 'getVideosPaginated').mockResolvedValue({ videos: [] });

        await expect(VideosModule.getVideoByYoutubeId('dQw4w9WgXcQ')).resolves.toBeNull();
      });
    });

    test('should apply protectedFilter=only to the WHERE clause', async () => {
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockSequelize.query.mockResolvedValueOnce([]);

      await VideosModule.getVideosPaginated({ protectedFilter: 'only' });

      expect(mockVideo.count).toHaveBeenCalledWith(expect.objectContaining({
        where: {
          protected: true,
        },
      }));
    });

    test('should apply protectedFilter=exclude to the WHERE clause', async () => {
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockSequelize.query.mockResolvedValueOnce([]);

      await VideosModule.getVideosPaginated({ protectedFilter: 'exclude' });

      expect(mockVideo.count).toHaveBeenCalledWith(expect.objectContaining({
        where: {
          protected: false,
        },
      }));
    });

    // The removal-state filters land in the WHERE's AND list; read it back from the count call.
    const countWhereAnd = (call = 0) => mockVideo.count.mock.calls[call][0].where[Op.and];

    test('missingFilter=only keeps only rows whose file was not found, not deleted ones', async () => {
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockSequelize.query.mockResolvedValueOnce([]);

      await VideosModule.getVideosPaginated({ missingFilter: 'only' });

      expect(countWhereAnd()).toEqual([stateWhere('missing')]);
    });

    test('missingFilter=exclude keeps deleted rows, dropping only the missing ones', async () => {
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockSequelize.query.mockResolvedValueOnce([]);

      await VideosModule.getVideosPaginated({ missingFilter: 'exclude' });

      expect(countWhereAnd()).toEqual([notStateWhere('missing')]);
    });

    test('deletedFilter=only keeps rows removed by Youtarr, including ones without a recorded reason', async () => {
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockSequelize.query.mockResolvedValueOnce([]);

      await VideosModule.getVideosPaginated({ deletedFilter: 'only' });

      expect(countWhereAnd()).toEqual([stateWhere('deleted')]);
      expect(countWhereAnd()[0][Op.or]).toEqual(expect.arrayContaining([{ removed_reason: null }]));
    });

    test('deletedFilter=exclude hides deleted rows and reports how many it hid', async () => {
      mockVideo.count.mockResolvedValueOnce(10).mockResolvedValueOnce(3);
      mockVideo.findAll.mockResolvedValue([]);
      mockSequelize.query.mockResolvedValueOnce([]);

      const result = await VideosModule.getVideosPaginated({ deletedFilter: 'exclude', protectedFilter: 'only' });

      expect(countWhereAnd(0)).toEqual([notStateWhere('deleted')]);
      // The hidden count keeps every other filter and swaps in "deleted only".
      expect(mockVideo.count).toHaveBeenCalledTimes(2);
      expect(mockVideo.count.mock.calls[1][0].where.protected).toBe(true);
      expect(countWhereAnd(1)).toEqual([stateWhere('deleted')]);
      expect(result.total).toBe(10);
      expect(result.hiddenDeletedCount).toBe(3);
    });

    test('does not count hidden deleted rows unless the deleted filter excludes them', async () => {
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockSequelize.query.mockResolvedValueOnce([]);

      const result = await VideosModule.getVideosPaginated({ deletedFilter: 'only' });

      expect(mockVideo.count).toHaveBeenCalledTimes(1);
      expect(result.hiddenDeletedCount).toBeNull();
    });

    test('should omit missingFilter from the WHERE clause by default', async () => {
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockSequelize.query.mockResolvedValueOnce([]);

      await VideosModule.getVideosPaginated();

      expect(mockVideo.count).toHaveBeenCalledWith(expect.objectContaining({
        where: {
          removed: undefined,
        },
      }));
    });

    test('should apply watchedFilter=only as an EXISTS clause in count and page queries', async () => {
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockSequelize.query.mockResolvedValueOnce([]);

      await VideosModule.getVideosPaginated({ watchedFilter: 'only' });

      const countOptions = mockVideo.count.mock.calls[0][0];
      const pageOptions = mockVideo.findAll.mock.calls[0][0];
      expect(countOptions.where[Sequelize.Op.and][0]).toContain('EXISTS (SELECT 1 FROM video_watch_status');
      expect(countOptions.where[Sequelize.Op.and][0]).not.toContain('NOT EXISTS');
      expect(pageOptions.where[Sequelize.Op.and][0]).toContain('EXISTS (SELECT 1 FROM video_watch_status');
      expect(pageOptions.where[Sequelize.Op.and][0]).not.toContain('NOT EXISTS');
    });

    test('should apply watchedFilter=exclude as a NOT EXISTS clause', async () => {
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockSequelize.query.mockResolvedValueOnce([]);

      await VideosModule.getVideosPaginated({ watchedFilter: 'exclude' });

      const countOptions = mockVideo.count.mock.calls[0][0];
      expect(countOptions.where[Sequelize.Op.and][0]).toContain('NOT EXISTS (SELECT 1 FROM video_watch_status');
    });

    test('should merge watched-rule replacements into the query replacements', async () => {
      mockWatchStatusQueries.buildWatchedExistsSql.mockReturnValue({
        sql: 'EXISTS (SELECT 1 FROM video_watch_status vws WHERE vws.video_id = videos.id AND vws.played = 1 AND vws.server_user_id = :watchedPlexOwnerId)',
        replacements: { watchedPlexOwnerId: 42 }
      });
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockSequelize.query.mockResolvedValueOnce([]);

      await VideosModule.getVideosPaginated({ watchedFilter: 'only' });

      expect(mockVideo.count).toHaveBeenCalledWith(expect.objectContaining({
        where: {
          [Sequelize.Op.and]: [
            'EXISTS (SELECT 1 FROM video_watch_status vws WHERE vws.video_id = videos.id AND vws.played = 1 AND vws.server_user_id = 42)',
          ],
        },
      }));
    });

    test('should keep unrated videos and ratings at or below maxRating', async () => {
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockSequelize.query.mockResolvedValueOnce([]);

      await VideosModule.getVideosPaginated({ maxRating: 'PG' });

      const ratingClause = mockVideo.count.mock.calls[0][0].where[Sequelize.Op.and][0];
      const [unrated, rated] = ratingClause[Sequelize.Op.or];
      expect(unrated).toEqual({ normalized_rating: null });
      expect([...rated.normalized_rating[Sequelize.Op.in]].sort()).toEqual(['G', 'PG', 'TV-G', 'TV-PG', 'TV-Y', 'TV-Y7']);
    });

    test('should apply maxRating to the page query as well as the count', async () => {
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockSequelize.query.mockResolvedValueOnce([]);

      await VideosModule.getVideosPaginated({ maxRating: 'R' });

      const pageClause = mockVideo.findAll.mock.calls[0][0].where[Sequelize.Op.and][0];
      expect(pageClause[Sequelize.Op.or][1].normalized_rating[Sequelize.Op.in]).not.toContain('NC-17');
    });

    test('should combine maxRating with search', async () => {
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockSequelize.query.mockResolvedValueOnce([]);

      await VideosModule.getVideosPaginated({ search: 'cats', maxRating: 'PG' });

      expect(mockVideo.count.mock.calls[0][0].where[Sequelize.Op.and]).toHaveLength(2);
    });

    test('should not filter on rating when maxRating is not set', async () => {
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockSequelize.query.mockResolvedValueOnce([]);

      await VideosModule.getVideosPaginated();

      expect(mockVideo.count.mock.calls[0][0].where[Sequelize.Op.and]).toBeUndefined();
    });

    test('should omit the watched clause by default', async () => {
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockSequelize.query.mockResolvedValueOnce([]);

      await VideosModule.getVideosPaginated();

      const countOptions = mockVideo.count.mock.calls[0][0];
      expect(JSON.stringify(countOptions.where)).not.toContain('video_watch_status');
      expect(mockWatchStatusQueries.buildWatchedExistsSql).not.toHaveBeenCalled();
    });

    test('should update file metadata when file exists', async () => {
      const mockVideos = [
        {
          id: 1,
          youtubeId: 'abc123',
          youTubeChannelName: 'Test Channel',
          youTubeVideoName: 'Test Video',
          filePath: '/test/output/dir/Test Channel/video [abc123].mp4',
          fileSize: '1000',
          removed: false,
          youtube_removed: false,
          youtube_removed_checked_at: null
        }
      ];

      mockVideo.count.mockResolvedValue(1);
      mockVideo.findAll.mockResolvedValue(mockVideos);
      mockSequelize.query.mockResolvedValueOnce(); // Update query
      mockVideo.aggregate.mockResolvedValue([]);

      // Mock file exists with different size
      mockFs.stat.mockResolvedValueOnce({ size: 2000 });

      const result = await VideosModule.getVideosPaginated();

      expect(mockFs.stat).toHaveBeenCalledWith('/test/output/dir/Test Channel/video [abc123].mp4');
      expect(result.videos[0].fileSize).toBe('2000');
      expect(result.videos[0].removed).toBe(false);

      // Check update was called
      expect(mockVideo.update).toHaveBeenCalledTimes(2);
      expect(mockVideo.update).toHaveBeenNthCalledWith(
        1,
        { fileSize: 2000 },
        { where: { id: 1 } },
      );
      expect(mockVideo.update).toHaveBeenNthCalledWith(
        2,
        { youtube_removed_checked_at: result.videos[0].youtube_removed_checked_at },
        { where: { id: [1] } },
      );
    });

    test('should mark video as removed when file does not exist', async () => {
      const mockVideos = [
        {
          id: 1,
          youtubeId: 'abc123',
          youTubeChannelName: 'Test Channel',
          youTubeVideoName: 'Test Video',
          filePath: '/test/output/dir/Test Channel/video [abc123].mp4',
          fileSize: '1000',
          removed: false,
          youtube_removed: false,
          youtube_removed_checked_at: null
        }
      ];

      mockVideo.count.mockResolvedValue(1);
      mockVideo.findAll.mockResolvedValue(mockVideos);
      mockSequelize.query.mockResolvedValueOnce(); // Update query
      mockVideo.aggregate.mockResolvedValue([]);

      // Mock file does not exist; fileCheckModule's same-dir fallback will
      // also try .webm/.mkv/.m4v/.avi variants, all of which must ENOENT.
      mockFs.stat.mockRejectedValue({ code: 'ENOENT' });

      const result = await VideosModule.getVideosPaginated();

      expect(result.videos[0].removed).toBe(true);

      // Check update was called
      expect(mockVideo.update).toHaveBeenCalledTimes(2);
      // Marked missing only while still present: a delete landing meanwhile keeps its reason.
      expect(mockVideo.update).toHaveBeenNthCalledWith(
        1,
        { ...MISSING_COLUMNS },
        { where: { id: 1, removed: false } },
      );
      expect(mockVideo.update).toHaveBeenNthCalledWith(
        2,
        { youtube_removed_checked_at: result.videos[0].youtube_removed_checked_at },
        { where: { id: [1] } },
      );
    });

    test('holds back the missing mark and reports a library warning while the downloads folder looks unmounted', async () => {
      const mockVideos = [
        {
          id: 1,
          youtubeId: 'abc123',
          youTubeChannelName: 'Test Channel',
          youTubeVideoName: 'Test Video',
          filePath: '/test/output/dir/Test Channel/video [abc123].mp4',
          fileSize: '1000',
          removed: false,
          youtube_removed: false,
          youtube_removed_checked_at: null
        }
      ];
      const failedCheck = { ok: false, reason: 'empty', path: '/test/output/dir', message: 'The downloads folder is empty.' };
      mockLibraryRootCheck.checkLibraryAvailable.mockResolvedValue(failedCheck);
      mockVideo.count.mockResolvedValue(1);
      mockVideo.findAll.mockResolvedValue(mockVideos);
      mockVideo.aggregate.mockResolvedValue([]);
      mockFs.stat.mockRejectedValue({ code: 'ENOENT' });

      const result = await VideosModule.getVideosPaginated();

      expect(result.videos[0].removed).toBe(false);
      expect(result.libraryWarning).toEqual({ reason: 'empty', path: '/test/output/dir', message: failedCheck.message, heldBack: 1 });
      expect(mockVideo.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ removed: true }),
        expect.anything()
      );
    });

    test('should mark video as YouTube removed when validation fails', async () => {
      const mockVideos = [
        {
          id: 1,
          youtubeId: 'abc123',
          youTubeChannelName: 'Test Channel',
          youTubeVideoName: 'Test Video',
          filePath: '/test/output/dir/Test Channel/video [abc123].mp4',
          fileSize: '1000',
          removed: false,
          youtube_removed: false,
          youtube_removed_checked_at: null
        }
      ];

      mockVideo.count.mockResolvedValue(1);
      mockVideo.findAll.mockResolvedValue(mockVideos);
      mockVideo.aggregate.mockResolvedValue([]);

      mockFs.stat.mockResolvedValueOnce({ size: 1000 });
      mockYoutubeExistenceCheck.check.mockResolvedValueOnce('removed');

      const result = await VideosModule.getVideosPaginated();

      expect(mockYoutubeExistenceCheck.check).toHaveBeenCalledWith('abc123');
      expect(mockVideo.update).toHaveBeenCalledTimes(1);
      const [updateData, updateOptions] = mockVideo.update.mock.calls[0];
      expect(updateData.youtube_removed).toBe(true);
      expect(updateData.youtube_removed_checked_at).toBeInstanceOf(Date);
      expect(updateOptions).toEqual({ where: { id: [1] } });
      expect(result.videos[0].youtube_removed).toBe(true);
      expect(result.videos[0].youtube_removed_checked_at).toBeInstanceOf(Date);
    });

    test('leaves the video unchecked when YouTube does not answer', async () => {
      mockVideo.count.mockResolvedValue(1);
      mockVideo.findAll.mockResolvedValue([
        {
          id: 1,
          youtubeId: 'abc123',
          youTubeChannelName: 'Test Channel',
          youTubeVideoName: 'Test Video',
          filePath: '/test/output/dir/Test Channel/video [abc123].mp4',
          fileSize: '1000',
          removed: false,
          youtube_removed: false,
          youtube_removed_checked_at: null
        }
      ]);
      mockVideo.aggregate.mockResolvedValue([]);
      mockFs.stat.mockResolvedValueOnce({ size: 1000 });
      mockYoutubeExistenceCheck.check.mockResolvedValueOnce('unknown');

      const result = await VideosModule.getVideosPaginated();

      expect(mockVideo.update).not.toHaveBeenCalled();
      expect(result.videos[0].youtube_removed_checked_at).toBeNull();
    });

    test('should write the same checked-at timestamp it returns', async () => {
      const RealDate = Date;
      const base = RealDate.now();
      let ticks = 0;
      // Every no-argument construction lands a millisecond later, so two
      // separate new Date() calls can't agree by luck.
      global.Date = class TickingDate extends RealDate {
        constructor(...args) {
          if (args.length === 0) {
            super(base + ticks++);
          } else {
            super(...args);
          }
        }
      };

      try {
        mockVideo.count.mockResolvedValue(1);
        mockVideo.findAll.mockResolvedValue([
          {
            id: 1,
            youtubeId: 'abc123',
            youTubeChannelName: 'Test Channel',
            youTubeVideoName: 'Test Video',
            filePath: '/test/output/dir/Test Channel/video [abc123].mp4',
            fileSize: '1000',
            removed: false,
            youtube_removed: false,
            youtube_removed_checked_at: null
          }
        ]);
        mockVideo.aggregate.mockResolvedValue([]);
        mockFs.stat.mockResolvedValueOnce({ size: 1000 });
        mockYoutubeExistenceCheck.check.mockResolvedValueOnce('exists');

        const result = await VideosModule.getVideosPaginated();

        expect(mockVideo.update).toHaveBeenCalledWith(
          { youtube_removed_checked_at: result.videos[0].youtube_removed_checked_at },
          { where: { id: [1] } },
        );
      } finally {
        global.Date = RealDate;
      }
    });

    test('should skip YouTube validation when recently checked', async () => {
      const twentyThreeHoursAgo = new Date(Date.now() - 23 * 60 * 60 * 1000);
      const recentIso = twentyThreeHoursAgo.toISOString();

      const mockVideos = [
        {
          id: 1,
          youtubeId: 'abc123',
          youTubeChannelName: 'Test Channel',
          youTubeVideoName: 'Test Video',
          filePath: '/test/output/dir/Test Channel/video [abc123].mp4',
          fileSize: '1000',
          removed: false,
          youtube_removed: false,
          youtube_removed_checked_at: recentIso
        }
      ];

      mockVideo.count.mockResolvedValue(1);
      mockVideo.findAll.mockResolvedValue(mockVideos);
      mockVideo.aggregate.mockResolvedValue([]);

      mockFs.stat.mockResolvedValueOnce({ size: 1000 });

      const result = await VideosModule.getVideosPaginated();

      expect(mockYoutubeExistenceCheck.check).not.toHaveBeenCalled();
      expect(mockVideo.update).not.toHaveBeenCalled();
      expect(result.videos[0].youtube_removed).toBe(false);
      expect(result.videos[0].youtube_removed_checked_at).toBe(recentIso);
    });

    test('should not scan for video files when no filePath stored', async () => {
      // This behavior is intentional to avoid performance issues
      // Videos without filePath are handled by the backfill process
      const mockVideos = [
        {
          id: 1,
          youtubeId: 'abc123',
          youTubeChannelName: 'Test Channel',
          youTubeVideoName: 'Test Video',
          filePath: null, // No file path stored
          fileSize: null,
          removed: false,
          youtube_removed: false,
          youtube_removed_checked_at: null
        }
      ];

      mockVideo.count.mockResolvedValue(1);
      mockVideo.findAll.mockResolvedValue(mockVideos);
      mockVideo.aggregate.mockResolvedValue([]);

      const result = await VideosModule.getVideosPaginated();

      // Should NOT attempt to scan directories for videos without filePath
      expect(mockFs.readdir).not.toHaveBeenCalled();
      expect(mockFs.stat).not.toHaveBeenCalled();

      // Video should be returned as-is without modification
      expect(result.videos[0].filePath).toBe(null);
      expect(result.videos[0].fileSize).toBe(null);
      expect(result.videos[0].removed).toBe(false);
    });

    test('should handle multiple WHERE conditions', async () => {
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockVideo.aggregate.mockResolvedValue([]);

      await VideosModule.getVideosPaginated({
        search: 'test',
        channelFilter: 'Channel',
        dateFrom: '2024-01-01',
        dateTo: '2024-12-31'
      });

      const expectedOptions = expect.objectContaining({
        where: {
          [Sequelize.Op.and]: [{
            [Sequelize.Op.or]: [
              { youTubeVideoName: { [Sequelize.Op.like]: '%test%' } },
              { youTubeChannelName: { [Sequelize.Op.like]: '%test%' } },
            ],
          }],
          youTubeChannelName: 'Channel',
          originalDate: {
            [Sequelize.Op.gte]: '20240101',
            [Sequelize.Op.lte]: '20241231'
          },
        },
      });
      expect(mockVideo.count).toHaveBeenCalledWith(expectedOptions);
      expect(mockVideo.findAll).toHaveBeenCalledWith(expectedOptions);
    });

    test('attaches watchedBy server list from video_watch_status rows', async () => {
      const mockVideos = [
        {
          id: 1,
          youtubeId: 'abc123',
          youTubeChannelName: 'Test Channel',
          youTubeVideoName: 'Test Video',
          filePath: null,
          fileSize: null,
          removed: false,
          youtube_removed: false,
          youtube_removed_checked_at: null
        },
        {
          id: 2,
          youtubeId: 'def456',
          youTubeChannelName: 'Another Channel',
          youTubeVideoName: 'Another Video',
          filePath: null,
          fileSize: null,
          removed: false,
          youtube_removed: false,
          youtube_removed_checked_at: null
        }
      ];

      mockVideo.count.mockResolvedValue(2);
      mockVideo.findAll.mockResolvedValue(mockVideos);
      mockVideo.aggregate.mockResolvedValue([]);

      mockWatchStatusQueries.getWatchedByMap.mockResolvedValueOnce(
        new Map([[1, ['plex', 'jellyfin']]])
      );

      const result = await VideosModule.getVideosPaginated({ page: 1, limit: 12 });

      expect(mockWatchStatusQueries.getWatchedByMap).toHaveBeenCalledWith([1, 2]);
      expect(result.videos[0].watchedBy).toEqual(['plex', 'jellyfin']);
      expect(result.videos[1].watchedBy).toEqual([]);
    });

    test('attaches episode details from the episode map, null otherwise', async () => {
      const episode = { showName: 'Show', season: 2024, episode: 3151200, code: 'S2024E03151200' };
      const row = (id, youtubeId) => ({
        id, youtubeId, youTubeChannelName: 'C', youTubeVideoName: 'V', filePath: `/d/${youtubeId}.mp4`,
        fileSize: null, removed: false, youtube_removed: false, youtube_removed_checked_at: null
      });
      mockVideo.count.mockResolvedValue(2);
      mockVideo.findAll.mockResolvedValue([row(1, 'abc123'), row(2, 'def456')]);
      mockVideo.aggregate.mockResolvedValue([]);
      mockEpisodeInfo.getEpisodeInfoMap.mockResolvedValue(new Map([['abc123', episode]]));

      const result = await VideosModule.getVideosPaginated({ page: 1, limit: 12 });

      expect(mockEpisodeInfo.getEpisodeInfoMap).toHaveBeenCalledWith([
        { youtubeId: 'abc123', filePath: '/d/abc123.mp4' },
        { youtubeId: 'def456', filePath: '/d/def456.mp4' }
      ]);
      expect(result.videos[0].episode).toEqual(episode);
      expect(result.videos[1].episode).toBeNull();
    });

    test('leaves episode null, warns and still resolves when the episode lookup fails', async () => {
      mockVideo.count.mockResolvedValue(1);
      mockVideo.findAll.mockResolvedValue([{
        id: 1, youtubeId: 'abc123', youTubeChannelName: 'C', youTubeVideoName: 'V', filePath: null,
        fileSize: null, removed: false, youtube_removed: false, youtube_removed_checked_at: null
      }]);
      mockVideo.aggregate.mockResolvedValue([]);
      mockEpisodeInfo.getEpisodeInfoMap.mockRejectedValue(new Error('db down'));

      const result = await VideosModule.getVideosPaginated({ page: 1, limit: 12 });

      expect(result.videos[0].episode).toBeNull();
      expect(mockLogger.warn).toHaveBeenCalled();
    });

    test('passes an empty id list when the page has no videos', async () => {
      mockVideo.count.mockResolvedValue(0);
      mockVideo.findAll.mockResolvedValue([]);
      mockVideo.aggregate.mockResolvedValue([]);

      await VideosModule.getVideosPaginated();

      expect(mockWatchStatusQueries.getWatchedByMap).toHaveBeenCalledWith([]);
    });
  });

  describe('scanForVideoFiles', () => {
    test('should recursively scan directories for video files', async () => {
      // Mock directory structure
      mockFs.readdir
        .mockResolvedValueOnce([
          { name: 'Channel1', isDirectory: () => true, isFile: () => false },
          { name: 'video [root123].mp4', isDirectory: () => false, isFile: () => true }
        ])
        .mockResolvedValueOnce([
          { name: 'video [channel1_123].mp4', isDirectory: () => false, isFile: () => true }
        ]);

      // First stat is for the channel subdirectory file (directory processed first)
      mockFs.stat.mockResolvedValueOnce({ size: 2000 });
      // Second stat for root video
      mockFs.stat.mockResolvedValueOnce({ size: 1000 });

      const { fileMap, duplicates } = await VideosModule.scanForVideoFiles('/test/dir');

      expect(fileMap.size).toBe(2);
      expect(fileMap.get('root123')).toEqual({
        videoFilePath: '/test/dir/video [root123].mp4',
        videoFileSize: 1000,
        audioFilePath: null,
        audioFileSize: null
      });
      expect(fileMap.get('channel1_123')).toEqual({
        videoFilePath: '/test/dir/Channel1/video [channel1_123].mp4',
        videoFileSize: 2000,
        audioFilePath: null,
        audioFileSize: null
      });
      expect(duplicates.size).toBe(0);
    });

    test('never walks the Sonarr/Radarr staging folder, whose hardlinks are not library files', async () => {
      mockFs.readdir.mockImplementation(async (dir) => {
        if (dir === '/test/dir') {
          return [
            { name: '.arr-staging', isDirectory: () => true, isFile: () => false },
            { name: 'Channel1', isDirectory: () => true, isFile: () => false },
          ];
        }
        return [{ name: 'video [abc123].mp4', isDirectory: () => false, isFile: () => true }];
      });
      mockFs.stat.mockResolvedValue({ size: 2000 });

      const { fileMap, duplicates } = await VideosModule.scanForVideoFiles('/test/dir');

      expect(mockFs.readdir).not.toHaveBeenCalledWith('/test/dir/.arr-staging', expect.anything());
      expect(fileMap.get('abc123').videoFilePath).toBe('/test/dir/Channel1/video [abc123].mp4');
      expect(duplicates.size).toBe(0);
    });

    test('never walks the staging copy of a folder a move is copying across drives', async () => {
      mockFs.readdir.mockImplementation(async (dir) => {
        if (dir === '/test/dir') {
          return [
            { name: 'Channel1.reorganize.part', isDirectory: () => true, isFile: () => false },
            { name: 'Channel1', isDirectory: () => true, isFile: () => false },
          ];
        }
        return [{ name: 'video [abc123].mp4', isDirectory: () => false, isFile: () => true }];
      });
      mockFs.stat.mockResolvedValue({ size: 2000 });

      const { fileMap } = await VideosModule.scanForVideoFiles('/test/dir');

      expect(mockFs.readdir).not.toHaveBeenCalledWith('/test/dir/Channel1.reorganize.part', expect.anything());
      expect(fileMap.get('abc123').videoFilePath).toBe('/test/dir/Channel1/video [abc123].mp4');
    });

    test('should handle duplicate files and keep larger one', async () => {
      mockFs.readdir.mockResolvedValueOnce([
        { name: 'video1 [abc123].mp4', isDirectory: () => false, isFile: () => true },
        { name: 'video2 [abc123].mp4', isDirectory: () => false, isFile: () => true }
      ]);

      mockFs.stat
        .mockResolvedValueOnce({ size: 1000 })
        .mockResolvedValueOnce({ size: 2000 });

      const { fileMap, duplicates } = await VideosModule.scanForVideoFiles('/test');

      expect(fileMap.size).toBe(1);
      expect(fileMap.get('abc123').videoFileSize).toBe(2000);
      expect(duplicates.size).toBe(1);
      expect(duplicates.get('abc123')).toHaveLength(1); // Only one duplicate path tracked (the smaller one)
    });

    test('should ignore non-mp4 files', async () => {
      mockFs.readdir.mockResolvedValueOnce([
        { name: 'video [abc123].mp4', isDirectory: () => false, isFile: () => true },
        { name: 'thumbnail [abc123].jpg', isDirectory: () => false, isFile: () => true },
        { name: 'info [abc123].json', isDirectory: () => false, isFile: () => true }
      ]);

      mockFs.stat.mockResolvedValueOnce({ size: 1000 });

      const { fileMap } = await VideosModule.scanForVideoFiles('/test');

      expect(fileMap.size).toBe(1);
      expect(fileMap.has('abc123')).toBe(true);
      expect(mockFs.stat).toHaveBeenCalledTimes(1);
    });

    test('should handle filesystem errors gracefully', async () => {
      const mockError = new Error('Permission denied');
      mockFs.readdir.mockRejectedValueOnce(mockError);

      const { fileMap, duplicates } = await VideosModule.scanForVideoFiles('/restricted');

      expect(fileMap.size).toBe(0);
      expect(duplicates.size).toBe(0);
      expect(mockLogger.error).toHaveBeenCalledWith(
        { err: mockError, dir: '/restricted' },
        'Error scanning directory'
      );
    });

    test('counts a folder it cannot read as unreadable', async () => {
      mockFs.readdir.mockRejectedValueOnce(Object.assign(new Error('EACCES'), { code: 'EACCES' }));

      const { unreadable } = await VideosModule.scanForVideoFiles('/restricted');

      expect(unreadable).toBe(1);
    });

    test('keeps walking the folder past a file deleted mid-walk, without counting it unreadable', async () => {
      mockFs.readdir.mockResolvedValueOnce([
        { name: 'Gone [aaaaaaaaaaa].mp4', isDirectory: () => false, isFile: () => true },
        { name: 'Kept [bbbbbbbbbbb].mp4', isDirectory: () => false, isFile: () => true }
      ]);
      mockFs.stat
        .mockRejectedValueOnce(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }))
        .mockResolvedValueOnce({ size: 200 });

      const { fileMap, unreadable } = await VideosModule.scanForVideoFiles('/videos');

      expect([...fileMap.keys()]).toEqual(['bbbbbbbbbbb']);
      expect(unreadable).toBe(0);
    });

    test('keeps walking the folder past a file it cannot check, counting it unreadable', async () => {
      mockFs.readdir.mockResolvedValueOnce([
        { name: 'Locked [aaaaaaaaaaa].mp4', isDirectory: () => false, isFile: () => true },
        { name: 'Kept [bbbbbbbbbbb].mp4', isDirectory: () => false, isFile: () => true }
      ]);
      mockFs.stat
        .mockRejectedValueOnce(Object.assign(new Error('EIO'), { code: 'EIO' }))
        .mockResolvedValueOnce({ size: 200 });

      const { fileMap, unreadable } = await VideosModule.scanForVideoFiles('/videos');

      expect([...fileMap.keys()]).toEqual(['bbbbbbbbbbb']);
      expect(unreadable).toBe(1);
    });

    test('logs files it cannot check once per folder, with a count', async () => {
      const denied = Object.assign(new Error('EACCES'), { code: 'EACCES' });
      mockFs.readdir.mockResolvedValueOnce([
        { name: 'A [aaaaaaaaaaa].mp4', isDirectory: () => false, isFile: () => true },
        { name: 'B [bbbbbbbbbbb].mp4', isDirectory: () => false, isFile: () => true },
        { name: 'C [ccccccccccc].mp4', isDirectory: () => false, isFile: () => true }
      ]);
      mockFs.stat.mockRejectedValue(denied);

      const { unreadable } = await VideosModule.scanForVideoFiles('/videos');

      expect(unreadable).toBe(3);
      expect(mockLogger.warn).toHaveBeenCalledTimes(1);
      expect(mockLogger.warn).toHaveBeenCalledWith(
        { err: denied, dir: '/videos', uncheckedFiles: 3 },
        'Could not check files while scanning'
      );
    });

    test('should detect .mkv files', async () => {
      mockFs.readdir.mockResolvedValueOnce([
        { name: 'Channel - Title [vid12345abc].mkv', isDirectory: () => false, isFile: () => true }
      ]);
      mockFs.stat.mockResolvedValueOnce({ size: 9000 });

      const { fileMap } = await VideosModule.scanForVideoFiles('/videos');

      expect(fileMap.size).toBe(1);
      expect(fileMap.get('vid12345abc')).toMatchObject({
        videoFilePath: expect.stringMatching(/\.mkv$/),
        videoFileSize: 9000
      });
    });

    test('should detect .webm, .m4v, and .avi files', async () => {
      mockFs.readdir.mockResolvedValueOnce([
        { name: 'A [aaaaaaaaaaa].webm', isDirectory: () => false, isFile: () => true },
        { name: 'B [bbbbbbbbbbb].m4v', isDirectory: () => false, isFile: () => true },
        { name: 'C [ccccccccccc].avi', isDirectory: () => false, isFile: () => true }
      ]);
      mockFs.stat
        .mockResolvedValueOnce({ size: 100 })
        .mockResolvedValueOnce({ size: 200 })
        .mockResolvedValueOnce({ size: 300 });

      const { fileMap } = await VideosModule.scanForVideoFiles('/videos');

      expect(fileMap.size).toBe(3);
      expect(fileMap.get('aaaaaaaaaaa').videoFilePath).toMatch(/\.webm$/);
      expect(fileMap.get('bbbbbbbbbbb').videoFilePath).toMatch(/\.m4v$/);
      expect(fileMap.get('ccccccccccc').videoFilePath).toMatch(/\.avi$/);
    });

    test('should still ignore unsupported extensions like .txt', async () => {
      mockFs.readdir.mockResolvedValueOnce([
        { name: 'note [zzzzzzzzzzz].txt', isDirectory: () => false, isFile: () => true }
      ]);

      const { fileMap } = await VideosModule.scanForVideoFiles('/videos');

      expect(fileMap.size).toBe(0);
      expect(mockFs.stat).not.toHaveBeenCalled();
    });
  });

  describe('backfillVideoMetadata', () => {
    // A raw row as the rescan reads it: every guarded column present.
    const dbRow = (overrides = {}) => ({
      id: 1,
      youtubeId: 'abc12345678',
      removed: 0,
      filePath: null,
      fileSize: null,
      audioFilePath: null,
      audioFileSize: null,
      video_resolution: null,
      last_downloaded_at: null,
      ...overrides,
    });
    const fsError = (code) => Object.assign(new Error(code), { code });
    const fileStat = (size) => ({ size, isFile: () => true });

    beforeEach(() => {
      mockVideo.update.mockResolvedValue([1]);
    });

    test('should backfill video metadata successfully', async () => {
      // Mock file system scan
      mockFs.readdir.mockResolvedValueOnce([
        { name: 'video [abc123].mp4', isDirectory: () => false, isFile: () => true }
      ]);
      mockFs.stat.mockResolvedValue(fileStat(5000));

      // Mock video count
      mockVideo.count.mockResolvedValueOnce(1);

      // Mock video fetch
      mockVideo.findAll.mockResolvedValueOnce([dbRow({ youtubeId: 'abc123' })]);

      // Mock update query
      mockSequelize.query.mockResolvedValueOnce();

      const result = await VideosModule.backfillVideoMetadata();

      expect(result.processed).toBe(1);
      expect(result.filesOnDisk).toBe(1);
      expect(result.updated).toBe(1);
      expect(result.removed).toBe(0);
      expect(result.timeElapsed).toBeDefined();
    });

    test('probes the file with ffprobe when video_resolution is NULL', async () => {
      mockFs.readdir.mockResolvedValueOnce([
        { name: 'Video [abc12345678].mp4', isDirectory: () => false, isFile: () => true }
      ]);
      mockFs.stat.mockResolvedValue(fileStat(1000));
      mockExecFile.mockImplementation((file, args, opts, cb) => cb(null, '1280,720\n'));

      mockVideo.count.mockResolvedValueOnce(1);
      mockVideo.findAll.mockResolvedValueOnce([
        dbRow({ filePath: '/test/output/dir/Video [abc12345678].mp4', fileSize: '1000' })
      ]);
      mockSequelize.query.mockResolvedValue([]);

      await VideosModule.backfillVideoMetadata();

      expect(mockExecFile).toHaveBeenCalledWith(
        'ffprobe',
        expect.arrayContaining(['/test/output/dir/Video [abc12345678].mp4']),
        expect.objectContaining({ timeout: expect.any(Number) }),
        expect.any(Function)
      );
      expect(mockVideo.update).toHaveBeenCalledTimes(1);
      expect(mockVideo.update).toHaveBeenCalledWith(
        { ...PRESENT_COLUMNS, video_resolution: '1280x720' },
        { where: expect.objectContaining({ id: 1, video_resolution: null }) },
      );
    });

    test('stops probing once the probe budget is spent but finishes the run', async () => {
      // Fake clock: each ffprobe costs 1s, so the 50s budget is spent during
      // the first 100-row slice; the second slice is reconciled unprobed.
      let clock = 0;
      const nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => clock);
      mockExecFile.mockImplementation((file, args, opts, cb) => {
        clock += 1000;
        cb(null, '1920,1080\n');
      });

      const VIDEO_COUNT = 150;
      mockFs.readdir.mockResolvedValueOnce(
        Array.from({ length: VIDEO_COUNT }, (_, i) => ({
          name: `Video [id${i}].mp4`,
          isDirectory: () => false,
          isFile: () => true
        }))
      );
      mockFs.stat.mockResolvedValue(fileStat(1000));

      mockVideo.count.mockResolvedValueOnce(VIDEO_COUNT);
      mockVideo.findAll.mockResolvedValueOnce(
        Array.from({ length: VIDEO_COUNT }, (_, i) => ({
          id: i + 1,
          youtubeId: `id${i}`,
          filePath: `/test/output/dir/Video [id${i}].mp4`,
          fileSize: '1000',
          audioFilePath: null,
          audioFileSize: null,
          removed: false,
          video_resolution: null,
          last_downloaded_at: null
        }))
      );
      mockSequelize.query.mockResolvedValue([]);

      const result = await VideosModule.backfillVideoMetadata({ timeLimit: 50000 });
      nowSpy.mockRestore();

      expect(result.status).toBe('completed');
      expect(result.processed).toBe(VIDEO_COUNT);
      expect(result.probesDeferred).toBe(50);
      expect(mockExecFile).toHaveBeenCalledTimes(100);
      expect(mockVideo.update).toHaveBeenCalledTimes(100);
    });

    test('starts the probe budget after the walk, however long the walk took', async () => {
      let clock = 0;
      const nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => clock);
      // The walk alone takes far longer than the budget.
      mockFs.readdir.mockImplementationOnce(async () => {
        clock += 60 * 60 * 1000;
        return [{ name: 'Video [abc12345678].mp4', isDirectory: () => false, isFile: () => true }];
      });
      mockFs.stat.mockResolvedValue(fileStat(1000));
      mockExecFile.mockImplementation((file, args, opts, cb) => cb(null, '1920,1080\n'));
      mockVideo.count.mockResolvedValueOnce(1);
      mockVideo.findAll.mockResolvedValueOnce([
        dbRow({ filePath: '/test/output/dir/Video [abc12345678].mp4', fileSize: '1000' })
      ]);

      const result = await VideosModule.backfillVideoMetadata({ timeLimit: 50000 });
      nowSpy.mockRestore();

      expect(result.status).toBe('completed');
      expect(result.probesDeferred).toBe(0);
      expect(mockVideo.update).toHaveBeenCalledWith(
        { ...PRESENT_COLUMNS, video_resolution: '1920x1080' },
        { where: expect.objectContaining({ id: 1 }) },
      );
    });

    test('runs ffprobes concurrently but never more than 4 at once', async () => {
      const VIDEO_COUNT = 20;
      mockFs.readdir.mockResolvedValueOnce(
        Array.from({ length: VIDEO_COUNT }, (_, i) => ({
          name: `Video [id${i}].mp4`,
          isDirectory: () => false,
          isFile: () => true
        }))
      );
      mockFs.stat.mockResolvedValue(fileStat(1000));

      let inFlight = 0;
      let maxInFlight = 0;
      mockExecFile.mockImplementation((file, args, opts, cb) => {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        setImmediate(() => {
          inFlight--;
          cb(null, '1920,1080\n');
        });
      });

      mockVideo.count.mockResolvedValueOnce(VIDEO_COUNT);
      mockVideo.findAll.mockResolvedValueOnce(
        Array.from({ length: VIDEO_COUNT }, (_, i) => ({
          id: i + 1,
          youtubeId: `id${i}`,
          filePath: `/test/output/dir/Video [id${i}].mp4`,
          fileSize: '1000',
          audioFilePath: null,
          audioFileSize: null,
          removed: false,
          video_resolution: null,
          last_downloaded_at: null
        }))
      );
      mockSequelize.query.mockResolvedValue([]);

      await VideosModule.backfillVideoMetadata();

      expect(mockExecFile).toHaveBeenCalledTimes(VIDEO_COUNT);
      expect(maxInFlight).toBeGreaterThan(1);
      expect(maxInFlight).toBeLessThanOrEqual(4);
      expect(mockVideo.update).toHaveBeenCalledTimes(VIDEO_COUNT);
    });

    test('stamps the 0 sentinel when ffprobe fails', async () => {
      mockFs.readdir.mockResolvedValueOnce([
        { name: 'Video [abc12345678].mp4', isDirectory: () => false, isFile: () => true }
      ]);
      mockFs.stat.mockResolvedValue(fileStat(1000));

      mockVideo.count.mockResolvedValueOnce(1);
      mockVideo.findAll.mockResolvedValueOnce([
        dbRow({ filePath: '/test/output/dir/Video [abc12345678].mp4', fileSize: '1000' })
      ]);

      await VideosModule.backfillVideoMetadata();

      expect(mockVideo.update).toHaveBeenCalledTimes(1);
      expect(mockVideo.update).toHaveBeenCalledWith(
        { ...PRESENT_COLUMNS, video_resolution: '0x0' },
        { where: expect.objectContaining({ id: 1 }) },
      );
    });

    test('clears video_resolution when the video file is gone but audio remains', async () => {
      mockFs.readdir.mockResolvedValueOnce([
        { name: 'Video [abc12345678].mp3', isDirectory: () => false, isFile: () => true }
      ]);
      mockFs.stat.mockImplementation(async (filePath) => {
        if (filePath.endsWith('.mp4')) throw fsError('ENOENT');
        return fileStat(500);
      });

      mockVideo.count.mockResolvedValueOnce(1);
      mockVideo.findAll.mockResolvedValueOnce([
        dbRow({
          filePath: '/test/output/dir/Video [abc12345678].mp4',
          fileSize: '1000',
          audioFilePath: '/test/output/dir/Video [abc12345678].mp3',
          audioFileSize: '500',
          video_resolution: '1920x1080'
        })
      ]);

      await VideosModule.backfillVideoMetadata();

      expect(mockExecFile).not.toHaveBeenCalled();
      expect(mockVideo.update).toHaveBeenCalledTimes(1);
      expect(mockVideo.update).toHaveBeenCalledWith(
        { filePath: null, fileSize: null, video_resolution: null, ...PRESENT_COLUMNS },
        { where: expect.objectContaining({ id: 1 }) },
      );
    });

    test('does not probe when video_resolution is already set', async () => {
      mockFs.readdir.mockResolvedValueOnce([
        { name: 'Video [abc12345678].mp4', isDirectory: () => false, isFile: () => true }
      ]);
      mockFs.stat.mockResolvedValueOnce(fileStat(1000));

      mockVideo.count.mockResolvedValueOnce(1);
      mockVideo.findAll.mockResolvedValueOnce([
        {
          id: 1,
          youtubeId: 'abc12345678',
          filePath: '/test/output/dir/Video [abc12345678].mp4',
          fileSize: '1000',
          audioFilePath: null,
          audioFileSize: null,
          removed: false,
          video_resolution: '1920x1080'
        }
      ]);
      mockSequelize.query.mockResolvedValue([]);

      const result = await VideosModule.backfillVideoMetadata();

      expect(mockExecFile).not.toHaveBeenCalled();
      expect(result.updated).toBe(0);
    });

    test('finishes a walk that takes longer than the time limit and reconciles every row', async () => {
      mockFs.readdir.mockImplementation(() =>
        new Promise(resolve => setTimeout(() => resolve([]), 200))
      );
      mockVideo.count.mockResolvedValueOnce(1);
      mockVideo.findAll.mockResolvedValueOnce([
        dbRow({ youtubeId: 'missing123', filePath: '/test/missing.mp4', fileSize: '1000', video_resolution: '1920x1080' })
      ]);
      mockFs.stat.mockRejectedValue(fsError('ENOENT'));

      const result = await VideosModule.backfillVideoMetadata(100); // 100ms limit

      expect(result.status).toBe('completed');
      expect(result.timedOut).toBeUndefined();
      expect(result.processed).toBe(1);
      expect(result.removed).toBe(1);
    });

    test('logs walk progress while a long walk runs', async () => {
      let clock = 0;
      const nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => clock);
      // Each folder listing takes 20 seconds: the 30-second log interval passes during the walk.
      mockFs.readdir.mockImplementation(async (dir) => {
        clock += 20 * 1000;
        if (dir === '/test/output/dir') {
          return ['A', 'B', 'C'].map((name) => ({ name, isDirectory: () => true, isFile: () => false }));
        }
        return [];
      });
      mockVideo.count.mockResolvedValueOnce(0);

      await VideosModule.backfillVideoMetadata();
      nowSpy.mockRestore();

      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({ context: 'backfill' }),
        expect.stringMatching(/^Scanning the downloads folder: \d+ folders, 0 video files so far$/)
      );
    });

    test('broadcasts walk and row progress to open Maintenance pages', async () => {
      let clock = 0;
      const nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => clock);
      mockFs.readdir.mockImplementation(async () => {
        clock += 2000;
        return [{ name: 'Video [abc12345678].mp4', isDirectory: () => false, isFile: () => true }];
      });
      mockFs.stat.mockResolvedValue(fileStat(1000));
      mockVideo.count.mockResolvedValueOnce(1);
      mockVideo.findAll.mockResolvedValueOnce([
        dbRow({ filePath: '/test/output/dir/Video [abc12345678].mp4', fileSize: '1000', video_resolution: '1920x1080' })
      ]);

      await VideosModule.backfillVideoMetadata({ trigger: 'manual' });
      nowSpy.mockRestore();

      expect(mockMessageEmitter.emitMessage).toHaveBeenCalledWith(
        'broadcast', null, 'server', 'rescanStatus',
        expect.objectContaining({
          running: true,
          trigger: 'manual',
          progress: expect.objectContaining({ phase: 'walk', foldersScanned: 1, filesFound: 1 }),
        })
      );
    });

    test('keeps scanning when a progress broadcast fails', async () => {
      mockMessageEmitter.emitMessage.mockImplementation((...args) => {
        if (args[4]?.progress) throw new Error('websocket unavailable');
      });
      mockFs.readdir.mockResolvedValueOnce([]);
      mockVideo.count.mockResolvedValueOnce(0);

      const result = await VideosModule.backfillVideoMetadata();

      expect(result.status).toBe('completed');
    });

    test('reports its progress while running and nothing once finished', async () => {
      let seenDuringWalk;
      mockFs.readdir.mockImplementationOnce(async () => {
        seenDuringWalk = VideosModule.getRescanProgress();
        return [];
      });
      mockVideo.count.mockResolvedValueOnce(0);

      await VideosModule.backfillVideoMetadata();

      expect(seenDuringWalk).toEqual(expect.objectContaining({ phase: 'walk', startedAt: expect.any(String) }));
      expect(VideosModule.getRescanProgress()).toBeNull();
    });

    test('counts the videos still missing after the scan', async () => {
      mockFs.readdir.mockResolvedValueOnce([]);
      mockVideo.count.mockResolvedValueOnce(0); // total rows
      mockVideo.count.mockResolvedValueOnce(42); // missing rows afterwards

      const result = await VideosModule.backfillVideoMetadata();

      expect(result.missing).toBe(42);
      expect(mockVideo.count).toHaveBeenLastCalledWith({ where: stateWhere('missing') });
    });

    test('leaves the missing count unknown when it cannot be read', async () => {
      mockFs.readdir.mockResolvedValueOnce([]);
      mockVideo.count.mockResolvedValueOnce(0); // total rows
      mockVideo.count.mockRejectedValueOnce(new Error('db gone')); // missing rows afterwards

      const result = await VideosModule.backfillVideoMetadata();

      expect(result.status).toBe('completed');
      expect(result.missing).toBeNull();
    });

    describe('when most downloaded videos are not found', () => {
      const heldRoot = {
        held: [{ dir: '/test/output/dir', total: 16801, notFound: 16799 }],
        holdsBack: () => true,
        message: 'Only 2 of the 16,801 downloaded videos stored in the downloads folder were found.',
      };

      test('marks nothing missing there and says why', async () => {
        mockMissingGate.loadMissingGate.mockResolvedValue(heldRoot);
        mockFs.readdir.mockResolvedValueOnce([]);
        mockVideo.count.mockResolvedValueOnce(1);
        mockVideo.findAll.mockResolvedValueOnce([
          dbRow({ youtubeId: 'missing123', filePath: '/test/output/dir/Channel/missing.mp4', fileSize: '1000' })
        ]);
        mockFs.stat.mockRejectedValue(fsError('ENOENT'));

        const result = await VideosModule.backfillVideoMetadata();

        expect(mockMissingGate.loadMissingGate).toHaveBeenCalledWith(mockVideo, expect.any(Map), '/test/output/dir');
        expect(result.removed).toBe(0);
        expect(result.notMarkedMissing).toBe(1);
        expect(result.libraryCheckMessage).toBe(heldRoot.message);
        expect(mockVideo.update).not.toHaveBeenCalled();
      });

      test('still restores a video whose file it did find', async () => {
        mockMissingGate.loadMissingGate.mockResolvedValue(heldRoot);
        mockFs.readdir.mockResolvedValueOnce([
          { name: 'video [restored1].mp4', isDirectory: () => false, isFile: () => true }
        ]);
        mockFs.stat.mockResolvedValue(fileStat(1000));
        mockVideo.count.mockResolvedValueOnce(1);
        mockVideo.findAll.mockResolvedValueOnce([
          dbRow({ youtubeId: 'restored1', filePath: '/test/output/dir/video [restored1].mp4', fileSize: '1000', removed: 1, video_resolution: '1920x1080' })
        ]);

        const result = await VideosModule.backfillVideoMetadata();

        expect(result.updated).toBe(1);
      });

      test('is skipped by Rescan anyway', async () => {
        mockMissingGate.loadMissingGate.mockResolvedValue(heldRoot);
        mockFs.readdir.mockResolvedValueOnce([]);
        mockVideo.count.mockResolvedValueOnce(1);
        mockVideo.findAll.mockResolvedValueOnce([
          dbRow({ youtubeId: 'missing123', filePath: '/test/output/dir/Channel/missing.mp4', fileSize: '1000' })
        ]);
        mockFs.stat.mockRejectedValue(fsError('ENOENT'));

        const result = await VideosModule.backfillVideoMetadata({ trigger: 'manual', ignoreLibraryCheck: true });

        expect(mockMissingGate.loadMissingGate).not.toHaveBeenCalled();
        expect(result.removed).toBe(1);
      });
    });

    test('should handle no output directory configured', async () => {
      // Remove output directory from config
      mockConfigModule.directoryPath = null;

      const result = await VideosModule.backfillVideoMetadata();

      expect(result).toBeUndefined();
      expect(mockLogger.info).toHaveBeenCalledWith(
        'No YouTube output directory configured, skipping backfill'
      );
      expect(mockFs.readdir).not.toHaveBeenCalled();
    });

    test('should mark videos as removed when files not found', async () => {
      // Mock empty filesystem
      mockFs.readdir.mockResolvedValueOnce([]);

      // Mock video count
      mockVideo.count.mockResolvedValueOnce(1);

      // Mock video with file path that doesn't exist
      mockVideo.findAll.mockResolvedValueOnce([
        dbRow({ youtubeId: 'missing123', filePath: '/test/missing.mp4', fileSize: '1000' })
      ]);
      mockFs.stat.mockRejectedValue(fsError('ENOENT'));

      const result = await VideosModule.backfillVideoMetadata();

      expect(result.removed).toBe(1);
      expect(result.updated).toBe(0);
      // Stored paths are kept so a file returning to its location is found again.
      expect(mockVideo.update).toHaveBeenCalledWith(
        { ...MISSING_COLUMNS },
        { where: expect.objectContaining({ id: 1, filePath: '/test/missing.mp4' }) },
      );
    });

    describe('when the downloads folder looks unmounted', () => {
      const missingRoot = { ok: false, reason: 'missing', path: '/test/output/dir', message: 'The downloads folder does not exist.' };
      const emptySubfolder = { ok: false, reason: 'subfolder-empty', path: '/test/output/dir/__Music', message: 'The subfolder __Music is empty.' };

      test('stops before the walk, changing nothing, while videos are present', async () => {
        mockLibraryRootCheck.checkLibraryRoot.mockResolvedValue(missingRoot);
        mockVideo.count.mockResolvedValueOnce(5); // present rows

        const result = await VideosModule.backfillVideoMetadata();

        expect(result.status).toBe('error');
        expect(result.errorMessage).toBe(
          'The downloads folder does not exist. Nothing was marked missing. Check that the drive or network share '
          + 'is mounted and that the volume mapping points at your library.'
        );
        expect(result.libraryCheckMessage).toBe(missingRoot.message);
        expect(mockFs.readdir).not.toHaveBeenCalled();
        expect(mockVideo.update).not.toHaveBeenCalled();
      });

      test('runs normally on a fresh install with no present videos', async () => {
        mockLibraryRootCheck.checkLibraryRoot.mockResolvedValue({ ...missingRoot, reason: 'empty' });
        mockVideo.count.mockResolvedValueOnce(0); // present rows
        mockVideo.count.mockResolvedValueOnce(0); // total rows
        mockFs.readdir.mockResolvedValueOnce([]);

        const result = await VideosModule.backfillVideoMetadata();

        expect(result.status).toBe('completed');
        expect(result.notMarkedMissing).toBe(0);
        expect(result.libraryCheckMessage).toBeNull();
      });

      test('finishes the scan but holds back missing marks while a subfolder is empty, counting them', async () => {
        mockLibraryRootCheck.checkLibraryRoot.mockResolvedValue(emptySubfolder);
        mockVideo.count.mockResolvedValueOnce(1); // present rows
        mockVideo.count.mockResolvedValueOnce(1); // total rows
        mockFs.readdir.mockResolvedValueOnce([]);
        mockVideo.findAll.mockResolvedValueOnce([
          dbRow({ youtubeId: 'missing123', filePath: '/test/output/dir/__Music/missing.mp4', fileSize: '1000' })
        ]);
        mockFs.stat.mockRejectedValue(fsError('ENOENT'));

        const result = await VideosModule.backfillVideoMetadata();

        expect(result.status).toBe('completed');
        expect(result.removed).toBe(0);
        expect(result.notMarkedMissing).toBe(1);
        expect(result.libraryCheckMessage).toBe(emptySubfolder.message);
        expect(mockVideo.update).not.toHaveBeenCalled();
      });

      test('stays quiet about an empty subfolder no present video is stored in', async () => {
        mockLibraryRootCheck.checkLibraryRoot.mockResolvedValue(emptySubfolder);
        // Present rows under the subfolder: none. Then the total row count.
        mockVideo.count.mockImplementationOnce(async ({ where }) => (where[Op.and] ? 0 : 1));
        mockVideo.count.mockResolvedValueOnce(0);
        mockFs.readdir.mockResolvedValueOnce([]);

        const result = await VideosModule.backfillVideoMetadata();

        expect(result.status).toBe('completed');
        expect(result.libraryCheckMessage).toBeNull();
        expect(mockLogger.warn).not.toHaveBeenCalledWith(expect.anything(), expect.stringMatching(/looks unmounted or unreadable/));
      });

      test('still marks missing a video stored outside the empty subfolder', async () => {
        mockLibraryRootCheck.checkLibraryRoot.mockResolvedValue(emptySubfolder);
        mockVideo.count.mockResolvedValueOnce(1); // present rows
        mockVideo.count.mockResolvedValueOnce(1); // total rows
        mockFs.readdir.mockResolvedValueOnce([]);
        mockVideo.findAll.mockResolvedValueOnce([
          dbRow({ youtubeId: 'missing123', filePath: '/test/output/dir/__Videos/missing.mp4', fileSize: '1000' })
        ]);
        mockFs.stat.mockRejectedValue(fsError('ENOENT'));
        mockVideo.update.mockResolvedValue([1]);

        const result = await VideosModule.backfillVideoMetadata();

        expect(result.status).toBe('completed');
        expect(result.removed).toBe(1);
        expect(result.notMarkedMissing).toBe(0);
      });

      test('finishes the scan but holds back missing marks while a subfolder cannot be read', async () => {
        const unreadableSubfolder = { ok: false, reason: 'subfolder-unreadable', path: '/test/output/dir/__Music', message: 'The subfolder __Music could not be read.' };
        mockLibraryRootCheck.checkLibraryRoot.mockResolvedValue(unreadableSubfolder);
        mockVideo.count.mockResolvedValueOnce(1); // present rows
        mockVideo.count.mockResolvedValueOnce(1); // total rows
        mockFs.readdir.mockResolvedValueOnce([]);
        mockVideo.findAll.mockResolvedValueOnce([
          dbRow({ youtubeId: 'missing123', filePath: '/test/output/dir/__Music/missing.mp4', fileSize: '1000' })
        ]);
        mockFs.stat.mockRejectedValue(fsError('ENOENT'));

        const result = await VideosModule.backfillVideoMetadata();

        expect(result.status).toBe('completed');
        expect(result.removed).toBe(0);
        expect(result.notMarkedMissing).toBe(1);
        expect(result.libraryCheckMessage).toBe(unreadableSubfolder.message);
        expect(mockVideo.update).not.toHaveBeenCalled();
      });

      test('skips the folder check when a manual run asks to, marking missing and saying so', async () => {
        mockLibraryRootCheck.checkLibraryRoot.mockResolvedValue(missingRoot);
        mockVideo.count.mockResolvedValueOnce(1); // total rows
        mockFs.readdir.mockResolvedValueOnce([]);
        mockVideo.findAll.mockResolvedValueOnce([
          dbRow({ youtubeId: 'missing123', filePath: '/test/output/dir/Channel/missing.mp4', fileSize: '1000' })
        ]);
        mockFs.stat.mockRejectedValue(fsError('ENOENT'));
        mockVideo.update.mockResolvedValue([1]);

        const result = await VideosModule.backfillVideoMetadata({ trigger: 'manual', ignoreLibraryCheck: true });

        expect(mockLibraryRootCheck.checkLibraryRoot).not.toHaveBeenCalled();
        expect(result.status).toBe('completed');
        expect(result.removed).toBe(1);
        expect(result.notMarkedMissing).toBe(0);
        expect(result.libraryCheckSkipped).toBe(true);
      });
    });

    test('should clear removed flag when a previously-missing file reappears (raw row removed=1)', async () => {
      // Sequelize raw mode returns BOOLEAN columns as 0/1, not true/false.
      // This test exercises that path to ensure restoration is detected.
      mockFs.readdir.mockResolvedValueOnce([
        { name: 'video [restored1].mp4', isDirectory: () => false, isFile: () => true }
      ]);
      mockFs.stat.mockResolvedValue(fileStat(1000));

      mockVideo.count.mockResolvedValueOnce(1);

      mockVideo.findAll.mockResolvedValueOnce([
        dbRow({
          youtubeId: 'restored1',
          filePath: '/test/output/dir/video [restored1].mp4',
          fileSize: '1000',
          removed: 1
        })
      ]);

      mockSequelize.query.mockResolvedValueOnce();

      const result = await VideosModule.backfillVideoMetadata();

      expect(result.updated).toBe(1);
      expect(result.removed).toBe(0);
    });

    describe('changes that land after the walk', () => {
      const mp4 = '/test/output/dir/Video [abc12345678].mp4';
      const mp3 = '/test/output/dir/Video [abc12345678].mp3';
      const walkFinds = (...names) => mockFs.readdir.mockResolvedValueOnce(
        names.map((name) => ({ name, isDirectory: () => false, isFile: () => true }))
      );
      const readRow = (row) => {
        mockVideo.count.mockResolvedValueOnce(1);
        mockVideo.findAll.mockResolvedValueOnce([row]);
      };

      test('does not mark a download that finished after the walk as missing', async () => {
        walkFinds();
        readRow(dbRow({ filePath: mp4, fileSize: '1000', video_resolution: '1920x1080' }));
        mockFs.stat.mockResolvedValue(fileStat(1000));

        const result = await VideosModule.backfillVideoMetadata();

        expect(mockVideo.update).not.toHaveBeenCalled();
        expect(result.removed).toBe(0);
      });

      test('does not restore a video deleted after the walk', async () => {
        walkFinds('Video [abc12345678].mp4');
        readRow(dbRow({ removed: 1, filePath: mp4, fileSize: '1000', video_resolution: '1920x1080' }));
        mockFs.stat
          .mockResolvedValueOnce(fileStat(1000)) // the walk
          .mockRejectedValue(fsError('ENOENT')); // the fresh check

        const result = await VideosModule.backfillVideoMetadata();

        expect(mockVideo.update).not.toHaveBeenCalled();
        expect(result.updated).toBe(0);
      });

      test('keeps an audio file added after the walk', async () => {
        walkFinds('Video [abc12345678].mp4');
        readRow(dbRow({
          filePath: mp4, fileSize: '1000', video_resolution: '1920x1080',
          audioFilePath: mp3, audioFileSize: '500'
        }));
        mockFs.stat.mockImplementation(async (filePath) => (fileStat(filePath.endsWith('.mp3') ? 500 : 1000)));

        await VideosModule.backfillVideoMetadata();

        expect(mockVideo.update).not.toHaveBeenCalled();
      });

      test('keeps a video file added after the walk, with its resolution', async () => {
        walkFinds('Video [abc12345678].mp3');
        readRow(dbRow({
          filePath: mp4, fileSize: '1000', video_resolution: '1920x1080',
          audioFilePath: mp3, audioFileSize: '500'
        }));
        mockFs.stat.mockImplementation(async (filePath) => (fileStat(filePath.endsWith('.mp3') ? 500 : 1000)));

        await VideosModule.backfillVideoMetadata();

        expect(mockVideo.update).not.toHaveBeenCalled();
      });

      test('does not write back the size of a file replaced after the walk', async () => {
        walkFinds('Video [abc12345678].mp4');
        readRow(dbRow({ filePath: mp4, fileSize: '2000', video_resolution: '1920x1080' }));
        mockFs.stat
          .mockResolvedValueOnce(fileStat(1000)) // the walk saw the old file
          .mockResolvedValue(fileStat(2000)); // the replacement is on disk now

        await VideosModule.backfillVideoMetadata();

        expect(mockVideo.update).not.toHaveBeenCalled();
      });

      test('leaves the row alone when a file check fails for a reason other than a missing file', async () => {
        walkFinds();
        readRow(dbRow({ filePath: mp4, fileSize: '1000' }));
        mockFs.stat.mockRejectedValue(fsError('EACCES'));

        const result = await VideosModule.backfillVideoMetadata();

        expect(mockVideo.update).not.toHaveBeenCalled();
        expect(result.removed).toBe(0);
      });

      test('does not clear a missing format while the other format cannot be checked', async () => {
        walkFinds();
        readRow(dbRow({ filePath: mp4, fileSize: '1000', audioFilePath: mp3, audioFileSize: '500' }));
        mockFs.stat.mockImplementation(async (filePath) => {
          throw fsError(filePath.endsWith('.mp4') ? 'ENOENT' : 'EIO');
        });

        await VideosModule.backfillVideoMetadata();

        expect(mockVideo.update).not.toHaveBeenCalled();
      });

      test('writes only if the row is unchanged since it was read', async () => {
        const downloadedAt = new Date('2026-09-27T03:31:07Z');
        walkFinds('Video [abc12345678].mp4');
        readRow(dbRow({ removed: 1, filePath: mp4, fileSize: '1000', video_resolution: '1920x1080', last_downloaded_at: downloadedAt }));
        mockFs.stat.mockResolvedValue(fileStat(1000));

        await VideosModule.backfillVideoMetadata();

        expect(mockVideo.update).toHaveBeenCalledWith(PRESENT_COLUMNS, {
          where: {
            id: 1,
            removed: true,
            filePath: mp4,
            fileSize: '1000',
            audioFilePath: null,
            audioFileSize: null,
            video_resolution: '1920x1080',
            last_downloaded_at: downloadedAt,
          },
        });
      });

      test('counts a row changed by another writer before the write as skipped', async () => {
        walkFinds();
        readRow(dbRow({ filePath: mp4, fileSize: '1000' }));
        mockFs.stat.mockRejectedValue(fsError('ENOENT'));
        mockVideo.update.mockResolvedValue([0]);

        const result = await VideosModule.backfillVideoMetadata();

        expect(result).toEqual(expect.objectContaining({ removed: 0, updated: 0, skippedChanged: 1, failed: 0 }));
      });

      test('counts a write that throws as failed, not updated', async () => {
        walkFinds('Video [abc12345678].mp4');
        readRow(dbRow({ removed: 1, filePath: mp4, fileSize: '1000', video_resolution: '1920x1080' }));
        mockFs.stat.mockResolvedValue(fileStat(1000));
        mockVideo.update.mockRejectedValue(new Error('lock wait timeout'));

        const result = await VideosModule.backfillVideoMetadata();

        expect(result).toEqual(expect.objectContaining({ updated: 0, failed: 1 }));
      });

      test('broadcasts a scan with failed writes as an error, matching the run history', async () => {
        walkFinds('Video [abc12345678].mp4');
        readRow(dbRow({ removed: 1, filePath: mp4, fileSize: '1000', video_resolution: '1920x1080' }));
        mockFs.stat.mockResolvedValue(fileStat(1000));
        mockVideo.update.mockRejectedValue(new Error('lock wait timeout'));

        await VideosModule.backfillVideoMetadata({ trigger: 'manual' });

        expect(mockMessageEmitter.emitMessage).toHaveBeenCalledWith(
          'broadcast', null, 'server', 'rescanStatus',
          expect.objectContaining({
            running: false,
            lastRun: expect.objectContaining({
              status: 'error',
              errorMessage: 'Scanned 1 videos and found 1 video files on disk: 0 updated, 0 marked missing, 1 failed.',
            }),
          })
        );
      });

      test('reports how much of the downloads folder could not be read', async () => {
        mockFs.readdir.mockRejectedValueOnce(Object.assign(new Error('EACCES'), { code: 'EACCES' }));
        mockVideo.count.mockResolvedValueOnce(0);

        const result = await VideosModule.backfillVideoMetadata();

        expect(result.unreadableOnDisk).toBe(1);
      });

      test('counts a nominated row whose files are already as recorded as kept', async () => {
        walkFinds();
        readRow(dbRow({ filePath: mp4, fileSize: '1000' }));
        mockFs.stat.mockResolvedValue(fileStat(1000));

        const result = await VideosModule.backfillVideoMetadata();

        expect(result).toEqual(expect.objectContaining({ kept: 1, updated: 0, removed: 0 }));
      });
    });

    test('should process videos in chunks', async () => {
      // Mock filesystem
      mockFs.readdir.mockResolvedValueOnce([]);

      // Mock large number of videos
      mockVideo.count.mockResolvedValueOnce(2500);
      // Mock findAll to return videos in chunks
      const chunk1 = Array(1000).fill({
        id: 1,
        youtubeId: 'test1',
        removed: true
      });
      const chunk2 = Array(1000).fill({
        id: 2,
        youtubeId: 'test2',
        removed: true
      });
      const chunk3 = Array(500).fill({
        id: 3,
        youtubeId: 'test3',
        removed: true
      });

      mockVideo.findAll
        .mockResolvedValueOnce(chunk1)
        .mockResolvedValueOnce(chunk2)
        .mockResolvedValueOnce(chunk3);

      const result = await VideosModule.backfillVideoMetadata();

      expect(mockVideo.findAll).toHaveBeenCalledTimes(3);
      expect(result.processed).toBe(2500);
    });

    test('resolves with the failure and its partial counters instead of throwing', async () => {
      mockFs.readdir.mockResolvedValueOnce([]);
      const mockError = new Error('Database error');
      mockVideo.count.mockRejectedValueOnce(mockError);

      await expect(VideosModule.backfillVideoMetadata()).resolves.toEqual(expect.objectContaining({
        status: 'error',
        errorMessage: 'Database error',
        processed: 0,
        updated: 0,
        removed: 0
      }));
      expect(mockLogger.error).toHaveBeenCalledWith(
        { err: mockError },
        'Error during video metadata backfill'
      );
    });

    test('should accept options object with timeLimit and trigger', async () => {
      mockFs.readdir.mockResolvedValueOnce([]);
      mockVideo.count.mockResolvedValueOnce(0);

      const result = await VideosModule.backfillVideoMetadata({ timeLimit: 1000, trigger: 'manual' });

      expect(result).toBeDefined();
      expect(result.trigger).toBe('manual');
    });

    test('should still accept legacy positional timeLimit argument', async () => {
      mockFs.readdir.mockResolvedValueOnce([]);
      mockVideo.count.mockResolvedValueOnce(0);

      const result = await VideosModule.backfillVideoMetadata(100);
      expect(result).toBeDefined();
      expect(result.trigger).toBe('scheduled');
    });

    test('should return skipped result when a backfill is already in progress', async () => {
      VideosModule._backfillRunning = true;

      const result = await VideosModule.backfillVideoMetadata({ trigger: 'manual' });

      expect(result).toEqual({ skipped: true, reason: 'already-running' });
      expect(VideosModule._backfillRunning).toBe(true);

      VideosModule._backfillRunning = false;
    });

    test('skips the scan while downloads are being moved', async () => {
      const reorganizeLock = require('../reorganize/reorganizeLock');
      const token = reorganizeLock.acquire({ label: 'Chan' });

      try {
        const result = await VideosModule.backfillVideoMetadata({ trigger: 'startup' });

        expect(result).toEqual({ skipped: true, reason: 'moving-downloads' });
        expect(mockFs.readdir).not.toHaveBeenCalled();
        expect(VideosModule._backfillRunning).toBeFalsy();
      } finally {
        reorganizeLock.release(token);
      }
    });

    test('should release lock on success', async () => {
      mockFs.readdir.mockResolvedValueOnce([]);
      mockVideo.count.mockResolvedValueOnce(0);

      await VideosModule.backfillVideoMetadata({ trigger: 'manual' });

      expect(VideosModule._backfillRunning).toBe(false);
    });

    test('kicks off a channel m3u sweep after the rescan completes', async () => {
      mockFs.readdir.mockResolvedValueOnce([]);
      mockVideo.count.mockResolvedValueOnce(0);

      await VideosModule.backfillVideoMetadata({ trigger: 'manual' });

      expect(mockM3uGenerator.regenerateAllChannelM3Us).toHaveBeenCalledTimes(1);
    });

    test('re-checks the download pause with a fresh look at stored files after the rescan completes', async () => {
      mockFs.readdir.mockResolvedValueOnce([]);
      mockVideo.count.mockResolvedValueOnce(0);

      await VideosModule.backfillVideoMetadata({ trigger: 'manual' });

      expect(mockLibraryRootCheck.forgetStoredFilesProbe).toHaveBeenCalledTimes(1);
      expect(mockStorageGuard.recheckLibrary).toHaveBeenCalledTimes(1);
    });

    test('prunes the cached metadata of never-downloaded videos after the rescan completes', async () => {
      mockFs.readdir.mockResolvedValueOnce([]);
      mockVideo.count.mockResolvedValueOnce(0);

      await VideosModule.backfillVideoMetadata({ trigger: 'manual' });

      expect(mockInfoJsonCachePruner.pruneUntracked).toHaveBeenCalledTimes(1);
    });

    test('should release lock on error', async () => {
      const error = new Error('boom');
      mockFs.readdir.mockResolvedValueOnce([]);
      mockVideo.count.mockRejectedValueOnce(error);

      await expect(VideosModule.backfillVideoMetadata({ trigger: 'manual' })).resolves.toMatchObject({ status: 'error' });
      expect(VideosModule._backfillRunning).toBe(false);
    });

    test('records a startup run in the task history instead of config', async () => {
      mockFs.readdir.mockResolvedValueOnce([]);
      mockVideo.count.mockResolvedValueOnce(0);

      await VideosModule.backfillVideoMetadata({ trigger: 'startup' });

      expect(mockScheduledTaskRuns.record).toHaveBeenCalledWith(
        expect.objectContaining({
          taskKey: 'videoRescanFrequency',
          trigger: 'startup',
          status: 'success',
          outcome: 'completed',
          startedAt: expect.any(Date),
          finishedAt: expect.any(Date),
          details: expect.objectContaining({
            videosScanned: 0,
            filesFoundOnDisk: 0,
            videosUpdated: 0,
            videosMarkedMissing: 0
          })
        })
      );
      expect(mockConfigModule.updateConfig).not.toHaveBeenCalled();
    });

    test('leaves scheduled runs for the scheduler to record', async () => {
      mockFs.readdir.mockResolvedValueOnce([]);
      mockVideo.count.mockResolvedValueOnce(0);

      await VideosModule.backfillVideoMetadata({ trigger: 'scheduled' });

      expect(mockScheduledTaskRuns.record).not.toHaveBeenCalled();
    });

    test('leaves manual runs for the scheduler to record', async () => {
      mockFs.readdir.mockResolvedValueOnce([]);
      mockVideo.count.mockResolvedValueOnce(0);

      await VideosModule.backfillVideoMetadata({ trigger: 'manual' });

      expect(mockScheduledTaskRuns.record).not.toHaveBeenCalled();
    });

    test('should still emit completion when run recording fails', async () => {
      mockFs.readdir.mockResolvedValueOnce([]);
      mockVideo.count.mockResolvedValueOnce(0);
      const persistErr = new Error('history write failed');
      mockScheduledTaskRuns.record.mockRejectedValue(persistErr);

      await VideosModule.backfillVideoMetadata({ trigger: 'startup' });

      expect(mockLogger.error).toHaveBeenCalledWith({ err: persistErr }, 'Failed to record rescan run');
      expect(mockMessageEmitter.emitMessage).toHaveBeenCalledWith(
        'broadcast',
        null,
        'server',
        'rescanStatus',
        expect.objectContaining({ running: false, lastRun: expect.any(Object) })
      );
      expect(VideosModule._backfillRunning).toBe(false);
    });

    test('should release lock when no output directory and completion emit fails', async () => {
      mockConfigModule.directoryPath = '';
      mockMessageEmitter.emitMessage.mockImplementation((...args) => {
        const payload = args[4];
        if (payload?.running === false) {
          throw new Error('websocket unavailable');
        }
      });

      const result = await VideosModule.backfillVideoMetadata({ trigger: 'manual' });

      expect(result).toBeUndefined();
      expect(VideosModule._backfillRunning).toBe(false);
      expect(mockLogger.error).toHaveBeenCalledWith(
        { err: expect.any(Error) },
        'Failed to emit rescanStatus completion'
      );
    });

    test('should emit rescanStatus WebSocket broadcasts on start and completion', async () => {
      mockFs.readdir.mockResolvedValueOnce([]);
      mockVideo.count.mockResolvedValueOnce(0);

      await VideosModule.backfillVideoMetadata({ trigger: 'manual' });

      expect(mockMessageEmitter.emitMessage).toHaveBeenCalledWith(
        'broadcast',
        null,
        'server',
        'rescanStatus',
        expect.objectContaining({ running: true, trigger: 'manual' })
      );
      expect(mockMessageEmitter.emitMessage).toHaveBeenCalledWith(
        'broadcast',
        null,
        'server',
        'rescanStatus',
        expect.objectContaining({ running: false, lastRun: expect.any(Object) })
      );
    });
  });

  describe('module export', () => {
    test('should export a singleton instance', () => {
      // Reset modules to get a fresh import
      jest.resetModules();

      // Re-mock dependencies
      jest.doMock('../../db.js', () => ({
        Sequelize,
        sequelize: mockSequelize
      }));

      jest.doMock('../../models', () => ({
        Video: mockVideo
      }));

      const VideosModule1 = require('../videosModule');
      const VideosModule2 = require('../videosModule');

      expect(VideosModule1).toBe(VideosModule2);
    });
  });

  describe('error handling edge cases', () => {
    test('should handle network timeout errors', async () => {
      const timeoutError = new Error('ETIMEDOUT');
      timeoutError.code = 'ETIMEDOUT';
      mockVideo.count.mockRejectedValue(timeoutError);

      await expect(VideosModule.getVideosPaginated()).rejects.toThrow('ETIMEDOUT');
      expect(mockLogger.error).toHaveBeenCalledWith({ err: timeoutError }, 'Error in getVideosPaginated');
    });

    test('should handle permission errors', async () => {
      const permissionError = new Error('Permission denied');
      permissionError.code = 'EACCES';
      mockVideo.count.mockRejectedValue(permissionError);

      await expect(VideosModule.getVideosPaginated()).rejects.toThrow('Permission denied');
      expect(mockLogger.error).toHaveBeenCalledWith({ err: permissionError }, 'Error in getVideosPaginated');
    });

    test('should rethrow errors after logging', async () => {
      const customError = new Error('Custom error message');
      mockVideo.count.mockRejectedValue(customError);

      try {
        await VideosModule.getVideosPaginated();
        // Should not reach here
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBe(customError);
        expect(error.message).toBe('Custom error message');
      }

      expect(mockLogger.error).toHaveBeenCalledWith({ err: customError }, 'Error in getVideosPaginated');
    });
  });

  describe('setVideoProtection', () => {
    test('sets protected to true for existing video', async () => {
      const mockVideoRecord = {
        id: 1,
        protected: false,
        update: jest.fn().mockResolvedValue(),
      };
      mockVideo.findByPk.mockResolvedValue(mockVideoRecord);

      const result = await VideosModule.setVideoProtection(1, true);

      expect(mockVideo.findByPk).toHaveBeenCalledWith(1);
      expect(mockVideoRecord.update).toHaveBeenCalledWith({ protected: true });
      expect(result).toEqual({ id: 1, protected: true });
    });

    test('sets protected to false for existing video', async () => {
      const mockVideoRecord = {
        id: 1,
        protected: true,
        update: jest.fn().mockResolvedValue(),
      };
      mockVideo.findByPk.mockResolvedValue(mockVideoRecord);

      const result = await VideosModule.setVideoProtection(1, false);

      expect(mockVideoRecord.update).toHaveBeenCalledWith({ protected: false });
      expect(result).toEqual({ id: 1, protected: false });
    });

    test('throws error when video not found', async () => {
      mockVideo.findByPk.mockResolvedValue(null);

      await expect(VideosModule.setVideoProtection(999, true)).rejects.toThrow('Video not found');
    });
  });

  describe('bulkUpdateVideoRatings', () => {
    test('clears metadata when null rating is applied and tracks missing videos', async () => {
      const existingId = 101;
      const missingId = 202;

      const videoInstance = {
        id: existingId,
        youtubeId: 'abc123',
        filePath: '/downloads/Channel/video [abc123].mp4',
        removed: false,
        update: jest.fn().mockResolvedValue()
      };

      mockVideo.findByPk.mockImplementation(async (id) => (id === existingId ? videoInstance : null));
      mockFs.readFile.mockResolvedValue(JSON.stringify({
        normalized_rating: 'PG',
        rating_source: 'Initial Source',
        fulltitle: 'Test Video'
      }));
      mockFs.writeFile.mockResolvedValue();

      const result = await VideosModule.bulkUpdateVideoRatings([existingId, missingId], null);

      expect(mockVideo.findByPk).toHaveBeenCalledWith(existingId);
      expect(mockVideo.findByPk).toHaveBeenCalledWith(missingId);
      expect(videoInstance.update).toHaveBeenCalledWith({
        normalized_rating: null,
        rating_source: 'Manual Override'
      });
      expect(result.success).toEqual([existingId]);
      expect(result.failed).toEqual([{ id: missingId, error: 'Video not found' }]);
      // The post-processor moves every info.json into jobs/info; nothing is left beside the video.
      expect(mockFs.readFile).toHaveBeenCalledWith('/test/jobs/info/abc123.info.json', 'utf8');
      expect(mockFs.writeFile).toHaveBeenCalledTimes(1);
      expect(mockFs.writeFile.mock.calls[0][0]).toBe('/test/jobs/info/abc123.info.json');

      const [, writtenData] = mockFs.writeFile.mock.calls[0];
      const parsed = JSON.parse(writtenData);
      expect(parsed.normalized_rating).toBeNull();
      expect(parsed.rating_source).toBe('Manual Override');
      expect(mockNfoGenerator.writeVideoNfoFile).toHaveBeenCalledWith(
        videoInstance.filePath,
        expect.objectContaining({ normalized_rating: null }),
        { dateAdded: undefined }
      );
    });

    function givenVideo(overrides = {}) {
      const videoInstance = {
        id: 101,
        youtubeId: 'abc123',
        filePath: '/downloads/Channel/video [abc123].mp4',
        audioFilePath: null,
        removed: false,
        last_downloaded_at: null,
        update: jest.fn().mockResolvedValue(),
        ...overrides
      };
      mockVideo.findByPk.mockResolvedValue(videoInstance);
      mockFs.readFile.mockResolvedValue(JSON.stringify({ fulltitle: 'Test Video' }));
      mockFs.writeFile.mockResolvedValue();
      return videoInstance;
    }

    const fsError = (code) => Object.assign(new Error(code), { code });

    test('warns when no cached info.json exists, since the NFO cannot be regenerated', async () => {
      givenVideo();
      mockFs.readFile.mockRejectedValue(fsError('ENOENT'));

      const result = await VideosModule.bulkUpdateVideoRatings([101], 'PG-13');

      expect(result.success).toEqual([101]);
      expect(result.warnings).toEqual([
        { id: 101, warning: 'Database updated but NFO not regenerated (no cached .info.json)' }
      ]);
      expect(mockFs.writeFile).not.toHaveBeenCalled();
      expect(mockNfoGenerator.writeVideoNfoFile).not.toHaveBeenCalled();
    });

    test('does not warn about a missing cache when no NFO was due', async () => {
      givenVideo();
      mockFs.readFile.mockRejectedValue(fsError('ENOENT'));
      mockConfigModule.getConfig.mockReturnValue({ writeVideoNfoFiles: false });

      const result = await VideosModule.bulkUpdateVideoRatings([101], 'PG-13');

      expect(result.success).toEqual([101]);
      expect(result.warnings).toEqual([]);
    });

    test('regenerates the NFO beside the audio file of an MP3-only video', async () => {
      givenVideo({ filePath: null, audioFilePath: '/downloads/Channel/song [abc123].mp3' });

      await VideosModule.bulkUpdateVideoRatings([101], 'PG-13');

      expect(mockNfoGenerator.writeVideoNfoFile).toHaveBeenCalledWith(
        '/downloads/Channel/song [abc123].mp3',
        expect.objectContaining({ normalized_rating: 'PG-13' }),
        expect.anything()
      );
    });

    test('keeps the date the existing NFO says the video was added', async () => {
      const video = givenVideo({ last_downloaded_at: new Date('2025-05-05T00:00:00Z') });
      mockNfoGenerator.readDateAdded.mockReturnValue('2020-01-01 00:00:00');

      await VideosModule.bulkUpdateVideoRatings([101], 'PG-13');

      expect(mockNfoGenerator.readDateAdded).toHaveBeenCalledWith(video.filePath);
      expect(mockNfoGenerator.writeVideoNfoFile).toHaveBeenCalledWith(
        video.filePath,
        expect.any(Object),
        { dateAdded: '2020-01-01 00:00:00' }
      );
    });

    test('falls back to the download date when there is no NFO to keep the date from', async () => {
      const downloadedAt = new Date('2025-05-05T00:00:00Z');
      const video = givenVideo({ last_downloaded_at: downloadedAt });

      await VideosModule.bulkUpdateVideoRatings([101], 'PG-13');

      expect(mockNfoGenerator.writeVideoNfoFile).toHaveBeenCalledWith(
        video.filePath,
        expect.any(Object),
        { dateAdded: downloadedAt }
      );
    });

    test('reports an unreadable info.json as a warning, since the database was updated', async () => {
      givenVideo();
      mockFs.readFile.mockRejectedValue(fsError('EACCES'));

      const result = await VideosModule.bulkUpdateVideoRatings([101], 'PG-13');

      expect(result.success).toEqual([101]);
      expect(result.failed).toEqual([]);
      expect(result.warnings).toEqual([
        { id: 101, warning: 'Database updated but NFO not regenerated (unreadable .info.json)' }
      ]);
    });

    test('counts a corrupt info.json as a success with a warning', async () => {
      givenVideo();
      mockFs.readFile.mockResolvedValue('not json');

      const result = await VideosModule.bulkUpdateVideoRatings([101], 'PG-13');

      expect(result.success).toEqual([101]);
      expect(result.warnings).toEqual([
        { id: 101, warning: 'Database updated but NFO not regenerated (corrupt .info.json)' }
      ]);
      expect(mockNfoGenerator.writeVideoNfoFile).not.toHaveBeenCalled();
    });

    test('names the cached metadata in the warning when no NFO was due', async () => {
      givenVideo({ removed: true });
      mockFs.readFile.mockResolvedValue('not json');

      const result = await VideosModule.bulkUpdateVideoRatings([101], 'PG-13');

      expect(result.warnings).toEqual([
        { id: 101, warning: 'Database updated but cached metadata not updated (corrupt .info.json)' }
      ]);
    });

    test.each(['null', '"text"', '[]'])('treats an info.json holding %s as corrupt and leaves it alone', async (content) => {
      givenVideo();
      mockFs.readFile.mockResolvedValue(content);

      const result = await VideosModule.bulkUpdateVideoRatings([101], 'PG-13');

      expect(result.success).toEqual([101]);
      expect(result.warnings).toEqual([
        { id: 101, warning: 'Database updated but NFO not regenerated (corrupt .info.json)' }
      ]);
      expect(mockFs.writeFile).not.toHaveBeenCalled();
      expect(mockNfoGenerator.writeVideoNfoFile).not.toHaveBeenCalled();
    });

    test('carries on with the batch after an info.json that does not hold an object', async () => {
      const video = givenVideo();
      mockFs.readFile.mockResolvedValue('null');

      const result = await VideosModule.bulkUpdateVideoRatings([101, 102], 'PG-13');

      expect(video.update).toHaveBeenCalledTimes(2);
      expect(result.success).toEqual([101, 102]);
    });

    test('carries on with the batch when updating the files throws unexpectedly', async () => {
      const video = givenVideo();
      mockNfoGenerator.writeVideoNfoFile.mockImplementationOnce(() => {
        throw new Error('boom');
      });

      const result = await VideosModule.bulkUpdateVideoRatings([101, 102], 'PG-13');

      expect(video.update).toHaveBeenCalledTimes(2);
      expect(result.success).toEqual([101, 102]);
      expect(result.failed).toEqual([]);
      expect(result.warnings).toEqual([
        { id: 101, warning: 'Database updated but cached metadata and NFO may not match (unexpected error)' }
      ]);
    });

    test('warns when the info.json could not be written', async () => {
      givenVideo();
      mockFs.writeFile.mockRejectedValue(fsError('EACCES'));

      const result = await VideosModule.bulkUpdateVideoRatings([101], 'PG-13');

      expect(result.success).toEqual([101]);
      expect(result.warnings).toEqual([
        { id: 101, warning: 'Database updated but NFO not regenerated (could not write .info.json)' }
      ]);
      expect(mockNfoGenerator.writeVideoNfoFile).not.toHaveBeenCalled();
    });

    test('warns when the NFO could not be written', async () => {
      givenVideo();
      mockNfoGenerator.writeVideoNfoFile.mockReturnValue(false);

      const result = await VideosModule.bulkUpdateVideoRatings([101], 'PG-13');

      expect(result.success).toEqual([101]);
      expect(result.warnings).toEqual([
        { id: 101, warning: 'Database updated but NFO not regenerated (could not write the NFO file)' }
      ]);
    });

    describe('episodes', () => {
      test('rewrites the episode NFO instead of the movie NFO', async () => {
        const video = givenVideo();
        mockEpisodePlacement.rewriteEpisodeNfo.mockResolvedValue(true);

        const result = await VideosModule.bulkUpdateVideoRatings([101], 'PG-13');

        expect(mockEpisodePlacement.rewriteEpisodeNfo).toHaveBeenCalledWith({
          youtubeId: 'abc123',
          mediaPath: video.filePath,
          info: expect.objectContaining({ normalized_rating: 'PG-13' })
        });
        expect(mockNfoGenerator.writeVideoNfoFile).not.toHaveBeenCalled();
        expect(result.success).toEqual([101]);
        expect(result.warnings).toEqual([]);
      });

      test('writes the episode NFO even when NFO files are turned off', async () => {
        givenVideo();
        mockConfigModule.getConfig.mockReturnValue({ writeVideoNfoFiles: false });
        mockEpisodePlacement.rewriteEpisodeNfo.mockResolvedValue(true);

        await VideosModule.bulkUpdateVideoRatings([101], 'PG-13');

        expect(mockEpisodePlacement.rewriteEpisodeNfo).toHaveBeenCalledTimes(1);
        expect(mockNfoGenerator.writeVideoNfoFile).not.toHaveBeenCalled();
      });

      test('does not look for an episode when the video is removed', async () => {
        givenVideo({ removed: true });

        await VideosModule.bulkUpdateVideoRatings([101], 'PG-13');

        expect(mockEpisodePlacement.rewriteEpisodeNfo).not.toHaveBeenCalled();
      });

      test('keeps the movie NFO path when the video is not an episode', async () => {
        givenVideo();

        await VideosModule.bulkUpdateVideoRatings([101], 'PG-13');

        expect(mockEpisodePlacement.rewriteEpisodeNfo).toHaveBeenCalledTimes(1);
        expect(mockNfoGenerator.writeVideoNfoFile).toHaveBeenCalledTimes(1);
      });

      test('warns, and still counts a success, when the episode NFO cannot be written', async () => {
        givenVideo();
        mockEpisodePlacement.rewriteEpisodeNfo.mockRejectedValue(new Error('EACCES'));

        const result = await VideosModule.bulkUpdateVideoRatings([101], 'PG-13');

        expect(result.success).toEqual([101]);
        expect(result.failed).toEqual([]);
        expect(result.warnings).toEqual([
          { id: 101, warning: 'Database updated but NFO not regenerated (could not write the NFO file)' }
        ]);
        expect(mockNfoGenerator.writeVideoNfoFile).not.toHaveBeenCalled();
      });
    });

    test('slims the cached info.json while rewriting it', async () => {
      givenVideo();
      mockFs.readFile.mockResolvedValue(JSON.stringify({
        fulltitle: 'Test Video',
        automatic_captions: { 'en-de': [{ ext: 'vtt' }] }
      }));

      await VideosModule.bulkUpdateVideoRatings([101], 'PG-13');

      const [, written] = mockFs.writeFile.mock.calls[0];
      expect(JSON.parse(written)).toEqual({
        fulltitle: 'Test Video',
        normalized_rating: 'PG-13',
        rating_source: 'Manual Override'
      });
    });

    test('still fails the row when the database update fails', async () => {
      const video = givenVideo();
      video.update.mockRejectedValue(new Error('db down'));

      const result = await VideosModule.bulkUpdateVideoRatings([101], 'PG-13');

      expect(result.success).toEqual([]);
      expect(result.failed).toEqual([{ id: 101, error: 'db down' }]);
      expect(mockFs.readFile).not.toHaveBeenCalled();
    });

    test('updates the cached info.json but writes no NFO when NFO files are turned off', async () => {
      givenVideo();
      mockConfigModule.getConfig.mockReturnValue({ writeVideoNfoFiles: false });

      const result = await VideosModule.bulkUpdateVideoRatings([101], 'PG-13');

      expect(result.success).toEqual([101]);
      expect(mockFs.writeFile).toHaveBeenCalledTimes(1);
      expect(mockNfoGenerator.writeVideoNfoFile).not.toHaveBeenCalled();
    });

    test('updates the cached info.json but writes no NFO for a removed video, whose file is gone', async () => {
      givenVideo({ removed: true });

      const result = await VideosModule.bulkUpdateVideoRatings([101], 'PG-13');

      expect(result.success).toEqual([101]);
      expect(mockFs.writeFile).toHaveBeenCalledTimes(1);
      expect(mockNfoGenerator.writeVideoNfoFile).not.toHaveBeenCalled();
    });
  });

});
