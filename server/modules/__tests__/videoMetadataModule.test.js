/* eslint-env jest */

describe('VideoMetadataModule', () => {
  let videoMetadataModule;
  let mockFs;
  let mockVideo;
  let mockChannelVideo;
  let mockLogger;
  let mockConfigModule;
  let mockYtDlpRunner;
  let mockYoutubeApi;
  let mockChannelVideoReanchor;
  let mockCommandBuilder;
  let mockEpisodeInfo;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();

    mockFs = {
      access: jest.fn(),
      readFile: jest.fn(),
      writeFile: jest.fn(),
      mkdir: jest.fn(),
      stat: jest.fn(),
      readdir: jest.fn(),
    };

    mockVideo = {
      findOne: jest.fn(),
      findAll: jest.fn(),
      findByPk: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
    };

    mockChannelVideo = {
      update: jest.fn().mockResolvedValue([1]),
    };

    mockLogger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
      debug: jest.fn(),
      trace: jest.fn(),
      fatal: jest.fn(),
    };

    mockConfigModule = {
      directoryPath: '/test/data',
      getJobsPath: jest.fn().mockReturnValue('/test/jobs'),
    };

    mockYtDlpRunner = {
      fetchMetadata: jest.fn(),
      run: jest.fn(),
      isMembersOnlyError: jest.fn((message = '') => {
        const normalized = String(message);
        return [
          /join this channel to get access to members-only content/i,
          /available to this channel'?s members/i,
          /members[- ]only/i,
          /subscriber[_ -]?only/i,
        ].some(pattern => pattern.test(normalized));
      }),
    };

    mockYoutubeApi = {
      isAvailable: jest.fn(() => false),
      getApiKey: jest.fn(() => null),
      client: {
        getVideoMetadata: jest.fn(),
      },
      YoutubeApiErrorCode: { QUOTA_EXCEEDED: 'QUOTA_EXCEEDED' },
    };

    mockChannelVideoReanchor = {
      applyExactDateForVideo: jest.fn().mockResolvedValue(undefined),
      applyExactDateForGroup: jest.fn().mockResolvedValue(undefined),
    };

    // Like the real builder with a cookies file configured: cookies unless turned off.
    mockCommandBuilder = {
      buildMetadataFetchArgs: jest.fn((url, { cookiesEnabled = true } = {}) => [
        ...(cookiesEnabled ? ['--cookies', '/config/cookies.user.txt'] : []),
        '--skip-download', '--dump-single-json', url,
      ]),
    };

    mockEpisodeInfo = { getEpisodeInfoMap: jest.fn().mockResolvedValue(new Map()) };
    jest.doMock('../tvShows/episodeInfo', () => mockEpisodeInfo);
    jest.doMock('fs', () => ({ promises: mockFs }));
    jest.doMock('../../models', () => ({ Video: mockVideo }));
    jest.doMock('../../models/channelvideo', () => mockChannelVideo);
    jest.doMock('../configModule', () => mockConfigModule);
    jest.doMock('../../logger', () => mockLogger);
    jest.doMock('../ytDlpRunner', () => mockYtDlpRunner);
    jest.doMock('../youtubeApi', () => mockYoutubeApi);
    jest.doMock('../channelVideoReanchor', () => mockChannelVideoReanchor);
    jest.doMock('../membersAccess');
    jest.doMock('../download/ytdlpCommandBuilder', () => mockCommandBuilder);

    videoMetadataModule = require('../videoMetadataModule');
  });

  describe('getVideoMetadata', () => {
    test('returns curated metadata from cached .info.json file', async () => {
      const rawInfoJson = {
        description: 'A great video',
        view_count: 12345,
        like_count: 100,
        comment_count: 50,
        tags: ['test', 'video'],
        categories: ['Entertainment'],
        upload_date: '20240315',
        resolution: '1920x1080',
        height: 1080,
        width: 1920,
        aspect_ratio: 1.78,
        fps: 30,
        language: 'en',
        is_live: false,
        was_live: false,
        availability: 'public',
        channel_follower_count: 5000,
        age_limit: 0,
        webpage_url: 'https://www.youtube.com/watch?v=abc123',
        // These bulk fields should NOT appear in output
        formats: [{ format_id: '137' }],
        automatic_captions: { en: [] },
        thumbnails: [{ url: 'http://example.com/thumb.jpg' }],
      };

      mockFs.access.mockResolvedValue(undefined);
      mockFs.readFile.mockResolvedValue(JSON.stringify(rawInfoJson));
      mockVideo.findOne.mockResolvedValue({
        youtubeId: 'abc123',
        originalDate: '20240315',
        update: jest.fn(),
      });

      const result = await videoMetadataModule.getVideoMetadata('abc123');

      expect(result.description).toBe('A great video');
      expect(result.viewCount).toBe(12345);
      expect(result.likeCount).toBe(100);
      expect(result.commentCount).toBe(50);
      expect(result.tags).toEqual(['test', 'video']);
      expect(result.categories).toEqual(['Entertainment']);
      expect(result.uploadDate).toBe('20240315');
      expect(result.resolution).toBe('1920x1080');
      expect(result.fps).toBe(30);
      expect(result.aspectRatio).toBe(1.78);
      expect(result.language).toBe('en');
      expect(result.isLive).toBe(false);
      expect(result.wasLive).toBe(false);
      expect(result.availability).toBe('public');
      expect(result.channelFollowerCount).toBe(5000);
      expect(result.ageLimit).toBe(0);
      expect(result.webpageUrl).toBe('https://www.youtube.com/watch?v=abc123');

      // Bulk arrays should NOT be in result
      expect(result.formats).toBeUndefined();
      expect(result.automatic_captions).toBeUndefined();
      expect(result.thumbnails).toBeUndefined();
    });

    test('does not include a downloadedTier field (tier is derived client-side)', async () => {
      const rawInfoJson = {
        width: 608,
        height: 1080,
        format_note: '480p',
        upload_date: '20240315',
      };

      mockFs.access.mockResolvedValue(undefined);
      mockFs.readFile.mockResolvedValue(JSON.stringify(rawInfoJson));
      mockVideo.findOne.mockResolvedValue(null);

      const result = await videoMetadataModule.getVideoMetadata('vert123');

      expect(result.width).toBe(608);
      expect(result.height).toBe(1080);
      expect(result).not.toHaveProperty('downloadedTier');
    });

    test('extracts landscape available resolutions from format_note', async () => {
      const rawInfoJson = {
        width: 1920,
        height: 1080,
        formats: [
          { vcodec: 'avc1', width: 1280, height: 720, format_note: '720p' },
          { vcodec: 'avc1', width: 1920, height: 1080, format_note: '1080p' },
          { vcodec: 'avc1', width: 1920, height: 1080, format_note: '1080p60' },
          { vcodec: 'none', format_note: '2160p' },
        ],
      };

      mockFs.access.mockResolvedValue(undefined);
      mockFs.readFile.mockResolvedValue(JSON.stringify(rawInfoJson));
      mockVideo.findOne.mockResolvedValue(null);

      const result = await videoMetadataModule.getVideoMetadata('land123');

      expect(result.availableResolutions).toEqual([720, 1080]);
    });

    test('maps vertical available resolutions to selection classes, not format_note', async () => {
      // Real shorts ladder: YouTube labels vertical formats by short edge
      // (1080x1920 -> "1080p", 608x1080 -> "480p"); the app labels by
      // selection class (smallest rung >= height).
      const rawInfoJson = {
        width: 1080,
        height: 1920,
        formats: [
          { vcodec: 'avc1', width: 144, height: 256, format_note: '144p' },
          { vcodec: 'avc1', width: 240, height: 426, format_note: '240p' },
          { vcodec: 'avc1', width: 360, height: 640, format_note: '360p' },
          { vcodec: 'avc1', width: 480, height: 854, format_note: '480p' },
          { vcodec: 'avc1', width: 608, height: 1080, format_note: '480p' },
          { vcodec: 'avc1', width: 720, height: 1280, format_note: '720p' },
          { vcodec: 'avc1', width: 1080, height: 1920, format_note: '1080p' },
        ],
      };

      mockFs.access.mockResolvedValue(undefined);
      mockFs.readFile.mockResolvedValue(JSON.stringify(rawInfoJson));
      mockVideo.findOne.mockResolvedValue(null);

      const result = await videoMetadataModule.getVideoMetadata('short123');

      // 256->360, 426->480, 640->720, 854 and 1080->1080, 1280->1440, 1920->2160
      expect(result.availableResolutions).toEqual([360, 480, 720, 1080, 1440, 2160]);
    });

    test('includes the 4320 class for native-4K vertical sources', async () => {
      const rawInfoJson = {
        width: 2160,
        height: 3840,
        formats: [
          { vcodec: 'avc1', width: 1080, height: 1920, format_note: '1080p' },
          { vcodec: 'avc1', width: 2160, height: 3840, format_note: '2160p' },
        ],
      };

      mockFs.access.mockResolvedValue(undefined);
      mockFs.readFile.mockResolvedValue(JSON.stringify(rawInfoJson));
      mockVideo.findOne.mockResolvedValue(null);

      const result = await videoMetadataModule.getVideoMetadata('vert4k');

      expect(result.availableResolutions).toEqual([2160, 4320]);
    });

    test('fetches from yt-dlp when cached file does not exist', async () => {
      const ytdlpData = {
        description: 'Fetched description',
        view_count: 999,
        like_count: 10,
        upload_date: '20240101',
        resolution: '1280x720',
        height: 720,
        width: 1280,
        aspect_ratio: 1.78,
      };

      // fs.access rejects (file not found)
      mockFs.access.mockRejectedValue(new Error('ENOENT'));
      mockYtDlpRunner.fetchMetadata.mockResolvedValue(ytdlpData);
      mockFs.mkdir.mockResolvedValue(undefined);
      mockFs.writeFile.mockResolvedValue(undefined);
      mockVideo.findOne.mockResolvedValue(null);

      const result = await videoMetadataModule.getVideoMetadata('xyz789');

      expect(mockYtDlpRunner.fetchMetadata).toHaveBeenCalledWith(
        'https://www.youtube.com/watch?v=xyz789',
        60000
      );
      expect(result.description).toBe('Fetched description');
      expect(result.viewCount).toBe(999);
      expect(result.resolution).toBe('1280x720');

      // Should have cached the result
      expect(mockFs.mkdir).toHaveBeenCalledWith(
        expect.stringContaining('info'),
        { recursive: true }
      );
      expect(mockFs.writeFile).toHaveBeenCalled();
    });

    test('leaves automatic_captions out of the cached file', async () => {
      mockFs.access.mockRejectedValue(new Error('ENOENT'));
      mockYtDlpRunner.fetchMetadata.mockResolvedValue({
        description: 'Fetched description',
        upload_date: '20240101',
        subtitles: { en: [{ ext: 'vtt' }] },
        automatic_captions: { 'en-de': [{ ext: 'vtt' }] },
      });
      mockFs.mkdir.mockResolvedValue(undefined);
      mockFs.writeFile.mockResolvedValue(undefined);
      mockVideo.findOne.mockResolvedValue(null);

      await videoMetadataModule.getVideoMetadata('xyz789');

      const [, written] = mockFs.writeFile.mock.calls[0];
      expect(JSON.parse(written)).toEqual({
        description: 'Fetched description',
        upload_date: '20240101',
        subtitles: { en: [{ ext: 'vtt' }] },
      });
    });

    test('returns all-null metadata when yt-dlp also fails', async () => {
      mockFs.access.mockRejectedValue(new Error('ENOENT'));
      mockYtDlpRunner.fetchMetadata.mockRejectedValue(new Error('yt-dlp failed'));

      const result = await videoMetadataModule.getVideoMetadata('fail123');

      expect(result.description).toBeNull();
      expect(result.viewCount).toBeNull();
      expect(result.resolution).toBeNull();
      expect(result.webpageUrl).toBeNull();
    });

    test('backfills originalDate when DB record has no date', async () => {
      const rawInfoJson = {
        upload_date: '20240515',
        description: 'test',
      };

      mockFs.access.mockResolvedValue(undefined);
      mockFs.readFile.mockResolvedValue(JSON.stringify(rawInfoJson));

      const mockVideoRecord = {
        youtubeId: 'backfill1',
        originalDate: null,
        update: jest.fn().mockResolvedValue(undefined),
      };
      mockVideo.findOne.mockResolvedValue(mockVideoRecord);

      await videoMetadataModule.getVideoMetadata('backfill1');

      expect(mockVideoRecord.update).toHaveBeenCalledWith({ originalDate: '20240515' });
    });

    test('backfills originalDate when DB record has different date', async () => {
      const rawInfoJson = {
        upload_date: '20240515',
        description: 'test',
      };

      mockFs.access.mockResolvedValue(undefined);
      mockFs.readFile.mockResolvedValue(JSON.stringify(rawInfoJson));

      const mockVideoRecord = {
        youtubeId: 'backfill2',
        originalDate: '20240514',
        update: jest.fn().mockResolvedValue(undefined),
      };
      mockVideo.findOne.mockResolvedValue(mockVideoRecord);

      await videoMetadataModule.getVideoMetadata('backfill2');

      expect(mockVideoRecord.update).toHaveBeenCalledWith({ originalDate: '20240515' });
    });

    test('does not backfill when dates match', async () => {
      const rawInfoJson = {
        upload_date: '20240515',
        description: 'test',
      };

      mockFs.access.mockResolvedValue(undefined);
      mockFs.readFile.mockResolvedValue(JSON.stringify(rawInfoJson));

      const mockVideoRecord = {
        youtubeId: 'nobackfill',
        originalDate: '20240515',
        update: jest.fn(),
      };
      mockVideo.findOne.mockResolvedValue(mockVideoRecord);

      await videoMetadataModule.getVideoMetadata('nobackfill');

      expect(mockVideoRecord.update).not.toHaveBeenCalled();
    });

    test('backfills ChannelVideo.availability when yt-dlp returns subscriber_only', async () => {
      const rawInfoJson = {
        availability: 'subscriber_only',
        description: 'members-only video',
      };

      mockFs.access.mockResolvedValue(undefined);
      mockFs.readFile.mockResolvedValue(JSON.stringify(rawInfoJson));
      mockVideo.findOne.mockResolvedValue(null);

      await videoMetadataModule.getVideoMetadata('memvid1');

      expect(mockChannelVideo.update).toHaveBeenCalledWith(
        { availability: 'subscriber_only' },
        { where: { youtube_id: 'memvid1' } },
      );
    });

    test('backfills ChannelVideo.availability when yt-dlp returns public', async () => {
      const rawInfoJson = {
        availability: 'public',
        description: 'public video',
      };

      mockFs.access.mockResolvedValue(undefined);
      mockFs.readFile.mockResolvedValue(JSON.stringify(rawInfoJson));
      mockVideo.findOne.mockResolvedValue(null);

      await videoMetadataModule.getVideoMetadata('pubvid1');

      expect(mockChannelVideo.update).toHaveBeenCalledWith(
        { availability: 'public' },
        { where: { youtube_id: 'pubvid1' } },
      );
    });

    test('does not call ChannelVideo.update when rawData has no availability', async () => {
      const rawInfoJson = {
        description: 'video without availability field',
      };

      mockFs.access.mockResolvedValue(undefined);
      mockFs.readFile.mockResolvedValue(JSON.stringify(rawInfoJson));
      mockVideo.findOne.mockResolvedValue(null);

      await videoMetadataModule.getVideoMetadata('noavail1');

      expect(mockChannelVideo.update).not.toHaveBeenCalled();
    });

    test('logs and swallows ChannelVideo.update errors', async () => {
      const rawInfoJson = {
        availability: 'subscriber_only',
        description: 'members-only video',
      };

      mockFs.access.mockResolvedValue(undefined);
      mockFs.readFile.mockResolvedValue(JSON.stringify(rawInfoJson));
      mockVideo.findOne.mockResolvedValue(null);
      mockChannelVideo.update.mockRejectedValueOnce(new Error('db down'));

      const result = await videoMetadataModule.getVideoMetadata('errvid1');

      // Backfill failure must not break the metadata return
      expect(result.availability).toBe('subscriber_only');
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ youtubeId: 'errvid1' }),
        'Failed to backfill ChannelVideo.availability',
      );
    });

    test('re-anchors ChannelVideo order with the exact date when info.json has upload_date', async () => {
      const rawInfoJson = {
        upload_date: '20240315',
        description: 'dated video',
      };

      mockFs.access.mockResolvedValue(undefined);
      mockFs.readFile.mockResolvedValue(JSON.stringify(rawInfoJson));
      mockVideo.findOne.mockResolvedValue(null);

      await videoMetadataModule.getVideoMetadata('datedvid1');

      expect(mockChannelVideoReanchor.applyExactDateForVideo).toHaveBeenCalledWith(
        'datedvid1',
        '2024-03-15T00:00:00.000Z',
      );
    });

    test('does not re-anchor ChannelVideo when upload_date is malformed', async () => {
      const rawInfoJson = {
        upload_date: 'garbage',
        description: 'video with bad date',
      };

      mockFs.access.mockResolvedValue(undefined);
      mockFs.readFile.mockResolvedValue(JSON.stringify(rawInfoJson));
      mockVideo.findOne.mockResolvedValue(null);

      await videoMetadataModule.getVideoMetadata('badvid1');

      expect(mockChannelVideoReanchor.applyExactDateForVideo).not.toHaveBeenCalled();
    });

    test('handles missing optional fields gracefully', async () => {
      const rawInfoJson = {
        description: 'minimal video',
        // Most fields are missing
      };

      mockFs.access.mockResolvedValue(undefined);
      mockFs.readFile.mockResolvedValue(JSON.stringify(rawInfoJson));

      const result = await videoMetadataModule.getVideoMetadata('minimal1');

      expect(result.description).toBe('minimal video');
      expect(result.viewCount).toBeNull();
      expect(result.likeCount).toBeNull();
      expect(result.resolution).toBeNull();
      expect(result.aspectRatio).toBeNull();
      expect(result.fps).toBeNull();
      expect(result.language).toBeNull();
    });

    test('caching failure does not prevent metadata return', async () => {
      const ytdlpData = {
        description: 'Should still return',
        view_count: 42,
      };

      mockFs.access.mockRejectedValue(new Error('ENOENT'));
      mockYtDlpRunner.fetchMetadata.mockResolvedValue(ytdlpData);
      mockFs.mkdir.mockRejectedValue(new Error('Permission denied'));

      const result = await videoMetadataModule.getVideoMetadata('cachefail1');

      expect(result.description).toBe('Should still return');
      expect(result.viewCount).toBe(42);
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ youtubeId: 'cachefail1' }),
        'Failed to cache .info.json'
      );
    });
  });

  describe('members-only access', () => {
    let membersAccess;

    beforeEach(() => {
      membersAccess = require('../membersAccess');
      mockFs.mkdir.mockResolvedValue(undefined);
      mockFs.writeFile.mockResolvedValue(undefined);
      mockFs.readdir.mockResolvedValue([]);
      mockVideo.findOne.mockResolvedValue(null);
    });

    test('a fresh fetch reports the access it just checked', async () => {
      mockFs.access.mockRejectedValue(new Error('ENOENT'));
      mockYtDlpRunner.fetchMetadata.mockResolvedValue({ availability: 'subscriber_only' });
      membersAccess.recordFetchOutcome.mockResolvedValue('confirmed');

      const result = await videoMetadataModule.getVideoMetadata('abcdefghijk');

      expect(result.membersAccess).toBe('confirmed');
    });

    test('a cached file reports the recorded access', async () => {
      mockFs.access.mockResolvedValue(undefined);
      mockFs.readFile.mockResolvedValue(JSON.stringify({ availability: 'subscriber_only' }));
      membersAccess.getStates.mockResolvedValue(new Map([['abcdefghijk', 'denied']]));

      const result = await videoMetadataModule.getVideoMetadata('abcdefghijk');

      expect(result.membersAccess).toBe('denied');
    });

    test('checkMembersAccess records what YouTube answered', async () => {
      mockYtDlpRunner.fetchMetadata.mockRejectedValue(new Error('ERROR: Join this channel to get access to members-only content'));
      membersAccess.recordFetchOutcome.mockResolvedValue('denied');

      await expect(videoMetadataModule.checkMembersAccess('abcdefghijk'))
        .resolves.toEqual({ membersAccess: 'denied', checked: true });
    });

    test('checkMembersAccess records nothing when YouTube could not be asked', async () => {
      mockYtDlpRunner.fetchMetadata.mockRejectedValue(new Error('Failed to fetch video metadata: Request timed out'));

      const result = await videoMetadataModule.checkMembersAccess('abcdefghijk');

      expect(result.checked).toBe(false);
    });
  });

  describe('getCachedVideoMetadata', () => {
    test('returns curated metadata from a cached .info.json', async () => {
      mockFs.readFile.mockResolvedValue(JSON.stringify({
        description: 'Cached description',
        view_count: 7,
        upload_date: '20240315',
        availability: 'public',
      }));
      mockVideo.findOne.mockResolvedValue(null);

      const result = await videoMetadataModule.getCachedVideoMetadata('abc123');

      expect(result).toEqual(expect.objectContaining({
        description: 'Cached description', viewCount: 7, uploadDate: '20240315',
      }));
      expect(mockFs.readFile).toHaveBeenCalledWith('/test/jobs/info/abc123.info.json', 'utf8');
    });

    test('returns null without running yt-dlp when nothing is cached', async () => {
      mockFs.readFile.mockRejectedValue(Object.assign(new Error('missing'), { code: 'ENOENT' }));

      await expect(videoMetadataModule.getCachedVideoMetadata('abc123')).resolves.toBeNull();
      expect(mockYtDlpRunner.fetchMetadata).not.toHaveBeenCalled();
      expect(mockYoutubeApi.client.getVideoMetadata).not.toHaveBeenCalled();
    });

    test('returns null for an unparseable cache file', async () => {
      mockFs.readFile.mockResolvedValue('not json');

      await expect(videoMetadataModule.getCachedVideoMetadata('abc123')).resolves.toBeNull();
    });

    test('never writes backfills to the database', async () => {
      const update = jest.fn();
      mockFs.readFile.mockResolvedValue(JSON.stringify({
        upload_date: '20240316', availability: 'subscriber_only',
      }));
      mockVideo.findOne.mockResolvedValue({ youtubeId: 'abc123', originalDate: null, update });

      await videoMetadataModule.getCachedVideoMetadata('abc123');

      expect(update).not.toHaveBeenCalled();
      expect(mockChannelVideo.update).not.toHaveBeenCalled();
      expect(mockChannelVideoReanchor.applyExactDateForVideo).not.toHaveBeenCalled();
      expect(mockFs.writeFile).not.toHaveBeenCalled();
    });
  });

  describe('episode details', () => {
    const EPISODE = { showName: 'Show', season: 2024, episode: 3151200, code: 'S2024E03151200' };
    const info = JSON.stringify({ description: 'd', _actual_filepath: '/data/Show/Season 2024/ep.mp4' });

    beforeEach(() => {
      mockFs.access.mockResolvedValue(undefined);
      mockFs.readFile.mockResolvedValue(info);
      mockVideo.findOne.mockResolvedValue(null);
    });

    test.each(['getVideoMetadata', 'getCachedVideoMetadata'])('%s returns episode from the map', async (method) => {
      mockEpisodeInfo.getEpisodeInfoMap.mockResolvedValue(new Map([['abc123', EPISODE]]));

      const result = await videoMetadataModule[method]('abc123');

      expect(mockEpisodeInfo.getEpisodeInfoMap).toHaveBeenCalledWith([
        { youtubeId: 'abc123', filePath: '/data/Show/Season 2024/ep.mp4' }
      ]);
      expect(result.episode).toEqual(EPISODE);
    });

    test.each(['getVideoMetadata', 'getCachedVideoMetadata'])('%s returns episode null when the video is not an episode', async (method) => {
      const result = await videoMetadataModule[method]('abc123');

      expect(result.episode).toBeNull();
    });

    test.each(['getVideoMetadata', 'getCachedVideoMetadata'])('%s leaves episode null and warns when the lookup rejects', async (method) => {
      mockEpisodeInfo.getEpisodeInfoMap.mockRejectedValue(new Error('db down'));

      const result = await videoMetadataModule[method]('abc123');

      expect(result.episode).toBeNull();
      expect(result.description).toBe('d');
      expect(mockLogger.warn).toHaveBeenCalled();
    });
  });

  describe('probeAvailableResolutions', () => {
    const formats = [
      { height: 360, width: 640, vcodec: 'avc1', format_note: '360p' },
      { height: 1080, width: 1920, vcodec: 'vp9', format_note: '1080p' },
      { vcodec: 'none', acodec: 'opus', format_note: 'medium' },
    ];

    test('runs one fresh yt-dlp fetch without cookies and returns the tiers', async () => {
      mockYtDlpRunner.run.mockResolvedValue(JSON.stringify({ formats }));

      const tiers = await videoMetadataModule.probeAvailableResolutions('abcdefghijk');

      expect(tiers).toEqual([360, 1080]);
      expect(mockYtDlpRunner.run).toHaveBeenCalledTimes(1);
      const [args, options] = mockYtDlpRunner.run.mock.calls[0];
      expect(args).not.toContain('--cookies');
      expect(args).toContain('https://www.youtube.com/watch?v=abcdefghijk');
      expect(options).toEqual({ timeoutMs: 30000 });
      expect(mockYtDlpRunner.fetchMetadata).not.toHaveBeenCalled();
    });

    test('takes a shorter time limit', async () => {
      mockYtDlpRunner.run.mockResolvedValue(JSON.stringify({ formats }));

      await videoMetadataModule.probeAvailableResolutions('abcdefghijk', { timeoutMs: 5000 });

      expect(mockYtDlpRunner.run.mock.calls[0][1]).toEqual({ timeoutMs: 5000 });
    });

    test('neither reads nor writes the info.json cache, nor touches any row', async () => {
      mockFs.access.mockResolvedValue(undefined);
      mockFs.readFile.mockResolvedValue(JSON.stringify({ formats: [{ height: 360, vcodec: 'avc1', format_note: '360p' }] }));
      mockYtDlpRunner.run.mockResolvedValue(JSON.stringify({ formats, upload_date: '20240301', availability: 'public' }));

      const tiers = await videoMetadataModule.probeAvailableResolutions('abcdefghijk');

      expect(tiers).toEqual([360, 1080]);
      expect(mockFs.access).not.toHaveBeenCalled();
      expect(mockFs.readFile).not.toHaveBeenCalled();
      expect(mockFs.writeFile).not.toHaveBeenCalled();
      expect(mockFs.mkdir).not.toHaveBeenCalled();
      expect(mockVideo.findOne).not.toHaveBeenCalled();
      expect(mockChannelVideo.update).not.toHaveBeenCalled();
      expect(mockChannelVideoReanchor.applyExactDateForVideo).not.toHaveBeenCalled();
    });

    test('records no members-only access and never asks the API', async () => {
      const membersAccess = require('../membersAccess');
      mockYoutubeApi.isAvailable.mockReturnValue(true);
      mockYoutubeApi.getApiKey.mockReturnValue('api-key');
      mockYtDlpRunner.run.mockRejectedValue(new Error('ERROR: Join this channel to get access to members-only content'));

      await expect(videoMetadataModule.probeAvailableResolutions('abcdefghijk')).resolves.toBeNull();

      expect(membersAccess.recordFetchOutcome).not.toHaveBeenCalled();
      expect(mockYoutubeApi.client.getVideoMetadata).not.toHaveBeenCalled();
      expect(mockChannelVideo.update).not.toHaveBeenCalled();
    });

    test.each([
      ['yt-dlp fails', () => mockYtDlpRunner.run.mockRejectedValue(new Error('Sign in to confirm you are not a bot'))],
      ['the output is not JSON', () => mockYtDlpRunner.run.mockResolvedValue('not json')],
      ['no format has a video stream', () => mockYtDlpRunner.run.mockResolvedValue(JSON.stringify({ formats: [] }))],
    ])('answers null without rejecting when %s', async (_label, arrange) => {
      arrange();

      await expect(videoMetadataModule.probeAvailableResolutions('abcdefghijk')).resolves.toBeNull();
      expect(mockLogger.warn).not.toHaveBeenCalled();
      expect(mockLogger.error).not.toHaveBeenCalled();
    });
  });

  describe('_extractAvailableResolutions', () => {
    test('extracts supported resolutions from formats with video+audio streams', () => {
      const formats = [
        { height: 360, vcodec: 'avc1', acodec: 'mp4a' },
        { height: 720, vcodec: 'avc1', acodec: 'mp4a' },
        { height: 1080, vcodec: 'avc1', acodec: 'mp4a' },
      ];

      const result = videoMetadataModule._extractAvailableResolutions(formats);

      expect(result).toEqual([360, 720, 1080]);
    });

    test('excludes audio-only streams (vcodec is none)', () => {
      const formats = [
        { height: 720, vcodec: 'avc1', acodec: 'mp4a' },
        { height: null, vcodec: 'none', acodec: 'mp4a' },
        { height: 0, vcodec: 'none', acodec: 'opus' },
      ];

      const result = videoMetadataModule._extractAvailableResolutions(formats);

      expect(result).toEqual([720]);
    });

    test('deduplicates heights', () => {
      const formats = [
        { height: 1080, vcodec: 'avc1', acodec: 'mp4a' },
        { height: 1080, vcodec: 'vp9', acodec: 'opus' },
        { height: 1080, vcodec: 'av01', acodec: 'mp4a' },
        { height: 720, vcodec: 'avc1', acodec: 'mp4a' },
      ];

      const result = videoMetadataModule._extractAvailableResolutions(formats);

      expect(result).toEqual([720, 1080]);
    });

    test('returns null for empty array', () => {
      const result = videoMetadataModule._extractAvailableResolutions([]);

      expect(result).toBeNull();
    });

    test('returns null for null input', () => {
      const result = videoMetadataModule._extractAvailableResolutions(null);

      expect(result).toBeNull();
    });

    test('returns null for undefined input', () => {
      const result = videoMetadataModule._extractAvailableResolutions(undefined);

      expect(result).toBeNull();
    });

    test('returns null when no formats have supported heights', () => {
      const formats = [
        { height: 144, vcodec: 'avc1', acodec: 'mp4a' },
        { height: 240, vcodec: 'avc1', acodec: 'mp4a' },
      ];

      const result = videoMetadataModule._extractAvailableResolutions(formats);

      expect(result).toBeNull();
    });

    test('returns sorted resolutions', () => {
      const formats = [
        { height: 2160, vcodec: 'vp9', acodec: 'opus' },
        { height: 360, vcodec: 'avc1', acodec: 'mp4a' },
        { height: 1440, vcodec: 'vp9', acodec: 'opus' },
        { height: 480, vcodec: 'avc1', acodec: 'mp4a' },
      ];

      const result = videoMetadataModule._extractAvailableResolutions(formats);

      expect(result).toEqual([360, 480, 1440, 2160]);
    });

    test('uses format_note tier for non-16:9 videos (actual height differs from tier)', () => {
      // 2:1 aspect video: actual heights are half the width, but tier labels match standard buckets
      const formats = [
        { height: 320, format_note: '360p', vcodec: 'avc1', acodec: 'mp4a' },
        { height: 428, format_note: '480p', vcodec: 'avc1', acodec: 'mp4a' },
        { height: 640, format_note: '720p', vcodec: 'avc1', acodec: 'mp4a' },
        { height: 960, format_note: '1080p', vcodec: 'avc1', acodec: 'mp4a' },
      ];

      const result = videoMetadataModule._extractAvailableResolutions(formats);

      expect(result).toEqual([360, 480, 720, 1080]);
    });

    test('format_note with framerate suffix still extracts base tier', () => {
      const formats = [
        { height: 1080, format_note: '1080p60', vcodec: 'avc1', acodec: 'mp4a' },
        { height: 720, format_note: '720p60', vcodec: 'avc1', acodec: 'mp4a' },
      ];

      const result = videoMetadataModule._extractAvailableResolutions(formats);

      expect(result).toEqual([720, 1080]);
    });
  });

  describe('_extractTierFromFormatNote', () => {
    test('parses plain tier like "1080p"', () => {
      expect(videoMetadataModule._extractTierFromFormatNote('1080p')).toBe(1080);
    });

    test('parses tier with framerate like "1080p60"', () => {
      expect(videoMetadataModule._extractTierFromFormatNote('1080p60')).toBe(1080);
    });

    test('parses tier with audio suffix like "1080p+medium"', () => {
      expect(videoMetadataModule._extractTierFromFormatNote('1080p+medium')).toBe(1080);
    });

    test('returns null for null, undefined, or empty input', () => {
      expect(videoMetadataModule._extractTierFromFormatNote(null)).toBeNull();
      expect(videoMetadataModule._extractTierFromFormatNote(undefined)).toBeNull();
      expect(videoMetadataModule._extractTierFromFormatNote('')).toBeNull();
    });

    test('returns null when string does not start with a tier', () => {
      expect(videoMetadataModule._extractTierFromFormatNote('medium')).toBeNull();
      expect(videoMetadataModule._extractTierFromFormatNote('high quality')).toBeNull();
    });
  });

  describe('_getVideoRelatedFiles', () => {
    test('returns related files with correct categorization', async () => {
      mockVideo.findOne.mockResolvedValue({
        youtubeId: 'rel123',
        filePath: '/data/channel/My Video [rel123].mp4',
        audioFilePath: null,
      });

      mockFs.readdir.mockResolvedValue([
        'My Video [rel123].mp4',
        'My Video [rel123].jpg',
        'My Video [rel123].nfo',
        'My Video [rel123].info.json',
        'Other Video [other1].mp4',
      ]);

      mockFs.stat
        .mockResolvedValueOnce({ size: 50000 })   // .jpg
        .mockResolvedValueOnce({ size: 1200 })     // .nfo
        .mockResolvedValueOnce({ size: 85000 });   // .info.json

      const result = await videoMetadataModule._getVideoRelatedFiles('rel123');

      expect(result).toHaveLength(3);
      expect(result[0]).toEqual({ fileName: 'My Video [rel123].jpg', fileSize: 50000, type: 'Thumbnail' });
      expect(result[1]).toEqual({ fileName: 'My Video [rel123].nfo', fileSize: 1200, type: 'NFO Metadata' });
      expect(result[2]).toEqual({ fileName: 'My Video [rel123].info.json', fileSize: 85000, type: 'Info JSON' });
    });

    test('does not include filePath in results', async () => {
      mockVideo.findOne.mockResolvedValue({
        youtubeId: 'nopath1',
        filePath: '/data/channel/Video [nopath1].mp4',
        audioFilePath: null,
      });

      mockFs.readdir.mockResolvedValue([
        'Video [nopath1].mp4',
        'Video [nopath1].jpg',
      ]);

      mockFs.stat.mockResolvedValueOnce({ size: 1000 });

      const result = await videoMetadataModule._getVideoRelatedFiles('nopath1');

      expect(result).toHaveLength(1);
      expect(result[0].filePath).toBeUndefined();
      expect(result[0].fileName).toBe('Video [nopath1].jpg');
    });

    test('excludes main video and audio files', async () => {
      mockVideo.findOne.mockResolvedValue({
        youtubeId: 'excl1',
        filePath: '/data/channel/Video [excl1].mp4',
        audioFilePath: '/data/channel/Video [excl1].mp3',
      });

      mockFs.readdir.mockResolvedValue([
        'Video [excl1].mp4',
        'Video [excl1].mp3',
        'Video [excl1].jpg',
      ]);

      mockFs.stat.mockResolvedValueOnce({ size: 2000 });

      const result = await videoMetadataModule._getVideoRelatedFiles('excl1');

      expect(result).toHaveLength(1);
      expect(result[0].fileName).toBe('Video [excl1].jpg');
    });

    test('returns null when video not found in database', async () => {
      mockVideo.findOne.mockResolvedValue(null);

      const result = await videoMetadataModule._getVideoRelatedFiles('missing1');

      expect(result).toBeNull();
    });

    test('returns null when video has no filePath', async () => {
      mockVideo.findOne.mockResolvedValue({
        youtubeId: 'nofp1',
        filePath: null,
      });

      const result = await videoMetadataModule._getVideoRelatedFiles('nofp1');

      expect(result).toBeNull();
    });

    test('returns null when directory does not exist', async () => {
      mockVideo.findOne.mockResolvedValue({
        youtubeId: 'nodir1',
        filePath: '/data/missing-channel/Video [nodir1].mp4',
        audioFilePath: null,
      });

      mockFs.readdir.mockRejectedValue(new Error('ENOENT: no such file or directory'));

      const result = await videoMetadataModule._getVideoRelatedFiles('nodir1');

      expect(result).toBeNull();
    });

    test('returns null when no matching related files exist', async () => {
      mockVideo.findOne.mockResolvedValue({
        youtubeId: 'nomatch1',
        filePath: '/data/channel/Video [nomatch1].mp4',
        audioFilePath: null,
      });

      mockFs.readdir.mockResolvedValue([
        'Video [nomatch1].mp4',
        'Other Video [other1].jpg',
        'unrelated-file.txt',
      ]);

      const result = await videoMetadataModule._getVideoRelatedFiles('nomatch1');

      expect(result).toBeNull();
    });

    test('excludes files of a video whose title mentions this video\'s ID', async () => {
      mockVideo.findOne.mockResolvedValue({
        youtubeId: 'aaaaaaaaaaa',
        filePath: '/data/channel/Real [aaaaaaaaaaa].mp4',
        audioFilePath: null,
      });

      mockFs.readdir.mockResolvedValue([
        'Real [aaaaaaaaaaa].mp4',
        'Real [aaaaaaaaaaa].en.srt',
        'Reference [aaaaaaaaaaa] [bbbbbbbbbbb].jpg',
        'talk - aaaaaaaaaaa rant [ccccccccccc].srt',
      ]);

      mockFs.stat.mockResolvedValue({ size: 500 });

      const result = await videoMetadataModule._getVideoRelatedFiles('aaaaaaaaaaa');

      expect(result).toEqual([{ fileName: 'Real [aaaaaaaaaaa].en.srt', fileSize: 500, type: 'Subtitles' }]);
    });

    test('handles stat failure for individual files gracefully', async () => {
      mockVideo.findOne.mockResolvedValue({
        youtubeId: 'statfail1',
        filePath: '/data/channel/Video [statfail1].mp4',
        audioFilePath: null,
      });

      mockFs.readdir.mockResolvedValue([
        'Video [statfail1].mp4',
        'Video [statfail1].jpg',
        'Video [statfail1].nfo',
      ]);

      // First stat call fails, second succeeds
      mockFs.stat
        .mockRejectedValueOnce(new Error('ENOENT'))
        .mockResolvedValueOnce({ size: 800 });

      const result = await videoMetadataModule._getVideoRelatedFiles('statfail1');

      expect(result).toHaveLength(1);
      expect(result[0].fileName).toBe('Video [statfail1].nfo');
    });
  });

  describe('getVideoMetadata - API fallback when yt-dlp fails', () => {
    // All tests here simulate the same baseline: no cached .info.json, yt-dlp errors.
    beforeEach(() => {
      mockFs.access.mockRejectedValue(new Error('not cached'));
      mockYtDlpRunner.fetchMetadata.mockRejectedValue(new Error('yt-dlp bot-blocked'));
      // No related files on disk in these scenarios.
      mockVideo.findOne.mockResolvedValue(null);
      mockFs.readdir.mockResolvedValue([]);
    });

    test('returns NULL_METADATA when yt-dlp fails and no API key is configured', async () => {
      // isAvailable defaults to false from beforeEach
      const result = await videoMetadataModule.getVideoMetadata('abc12345678');

      expect(mockYoutubeApi.client.getVideoMetadata).not.toHaveBeenCalled();
      expect(result.description).toBeNull();
      expect(result.viewCount).toBeNull();
      expect(result.fps).toBeNull();
    });

    test('returns partial metadata from API when yt-dlp fails and a key is configured', async () => {
      mockYoutubeApi.isAvailable.mockReturnValue(true);
      mockYoutubeApi.getApiKey.mockReturnValue('test-key');
      mockYoutubeApi.client.getVideoMetadata.mockResolvedValueOnce([{
        id: 'abc12345678',
        title: 'Video',
        description: 'desc',
        duration: 300,
        viewCount: 10,
        likeCount: 2,
        commentCount: 1,
        uploadDate: '20240101',
        tags: ['t'],
        categories: ['22'],
        availability: 'public',
        liveBroadcastContent: 'none',
      }]);

      const result = await videoMetadataModule.getVideoMetadata('abc12345678');

      expect(mockYoutubeApi.client.getVideoMetadata).toHaveBeenCalledWith('test-key', ['abc12345678']);
      expect(result).toMatchObject({
        description: 'desc',
        viewCount: 10,
        likeCount: 2,
        commentCount: 1,
        uploadDate: '20240101',
        tags: ['t'],
        categories: ['22'],
        availability: 'public',
        isLive: false,
        webpageUrl: 'https://www.youtube.com/watch?v=abc12345678',
      });
      // File-detail fields the API cannot provide must remain null.
      expect(result.fps).toBeNull();
      expect(result.aspectRatio).toBeNull();
      expect(result.width).toBeNull();
      expect(result.height).toBeNull();
      expect(result.availableResolutions).toBeNull();
    });

    test('marks currently-live videos as isLive=true via API fallback', async () => {
      mockYoutubeApi.isAvailable.mockReturnValue(true);
      mockYoutubeApi.getApiKey.mockReturnValue('test-key');
      mockYoutubeApi.client.getVideoMetadata.mockResolvedValueOnce([{
        id: 'livevid',
        liveBroadcastContent: 'live',
        availability: 'public',
      }]);

      const result = await videoMetadataModule.getVideoMetadata('livevid');

      expect(result.isLive).toBe(true);
    });

    test('backfills originalDate from API uploadDate in fallback path', async () => {
      mockYoutubeApi.isAvailable.mockReturnValue(true);
      mockYoutubeApi.getApiKey.mockReturnValue('test-key');
      mockYoutubeApi.client.getVideoMetadata.mockResolvedValueOnce([{
        id: 'abc12345678',
        uploadDate: '20240101',
        availability: 'public',
      }]);
      const updateMock = jest.fn();
      mockVideo.findOne.mockResolvedValue({ originalDate: null, update: updateMock });

      await videoMetadataModule.getVideoMetadata('abc12345678');

      expect(updateMock).toHaveBeenCalledWith({ originalDate: '20240101' });
    });

    test('does not backfill ChannelVideo.availability from API fallback path', async () => {
      // The YouTube Data API never returns 'subscriber_only' (only public/unlisted/private),
      // so backfilling from this path would silently downgrade real values to 'public'.
      mockYoutubeApi.isAvailable.mockReturnValue(true);
      mockYoutubeApi.getApiKey.mockReturnValue('test-key');
      mockYoutubeApi.client.getVideoMetadata.mockResolvedValueOnce([{
        id: 'apivid1',
        availability: 'public',
      }]);

      await videoMetadataModule.getVideoMetadata('apivid1');

      expect(mockChannelVideo.update).not.toHaveBeenCalled();
    });

    test('stamps subscriber_only when yt-dlp errors with members-only message', async () => {
      // Real-world error text from yt-dlp for a members-only video
      const membersOnlyError = new Error(
        'Failed to fetch video metadata: ERROR: [youtube] memvid2: ' +
        'This video is available to this channel\'s members on level: LTT Members Plus (or any higher level). ' +
        'Join this channel to get access to members-only content and other exclusive perks.'
      );
      mockYtDlpRunner.fetchMetadata.mockRejectedValue(membersOnlyError);

      await videoMetadataModule.getVideoMetadata('memvid2');

      expect(mockChannelVideo.update).toHaveBeenCalledWith(
        { availability: 'subscriber_only' },
        { where: { youtube_id: 'memvid2' } },
      );
    });

    test('returned metadata reports availability=subscriber_only after members-only detection', async () => {
      // The API fallback would normally set availability from the API response
      // (which never reports subscriber_only). We must override so the modal
      // can render the Members Only state on first open.
      mockYtDlpRunner.fetchMetadata.mockRejectedValue(
        new Error('ERROR: [youtube] memvid4: Join this channel to get access to members-only content.')
      );
      // No API key configured -> API fallback returns NULL_METADATA, which has
      // availability: null. Verify our override flips it to subscriber_only.
      const result = await videoMetadataModule.getVideoMetadata('memvid4');

      expect(result.availability).toBe('subscriber_only');
    });

    test('members-only override does not mutate null fallback metadata for later calls', async () => {
      mockYtDlpRunner.fetchMetadata
        .mockRejectedValueOnce(
          new Error('ERROR: [youtube] memvid4: Join this channel to get access to members-only content.')
        )
        .mockRejectedValueOnce(
          new Error('Failed to fetch video metadata: ERROR: [youtube] xyz: HTTP Error 403: Forbidden')
        );

      const membersOnlyResult = await videoMetadataModule.getVideoMetadata('memvid4');
      const unrelatedResult = await videoMetadataModule.getVideoMetadata('xyz');

      expect(membersOnlyResult.availability).toBe('subscriber_only');
      expect(unrelatedResult.availability).toBeNull();
    });

    test('returned metadata reports availability=subscriber_only even when API fallback returns public', async () => {
      mockYtDlpRunner.fetchMetadata.mockRejectedValue(
        new Error('ERROR: [youtube] memvid5: members-only content.')
      );
      mockYoutubeApi.isAvailable.mockReturnValue(true);
      mockYoutubeApi.getApiKey.mockReturnValue('test-key');
      mockYoutubeApi.client.getVideoMetadata.mockResolvedValueOnce([{
        id: 'memvid5',
        availability: 'public', // API can't see members-only gating
        description: 'cached desc from api',
      }]);

      const result = await videoMetadataModule.getVideoMetadata('memvid5');

      expect(result.availability).toBe('subscriber_only');
      // Other API-derived fields should still come through
      expect(result.description).toBe('cached desc from api');
    });

    test('does not stamp subscriber_only on unrelated yt-dlp errors', async () => {
      mockYtDlpRunner.fetchMetadata.mockRejectedValue(
        new Error('Failed to fetch video metadata: ERROR: [youtube] xyz: HTTP Error 403: Forbidden')
      );

      await videoMetadataModule.getVideoMetadata('xyz');

      expect(mockChannelVideo.update).not.toHaveBeenCalled();
    });

    test('logs and swallows backfill error when stamping after members-only fetch failure', async () => {
      mockYtDlpRunner.fetchMetadata.mockRejectedValue(
        new Error('ERROR: [youtube] memvid3: Join this channel to get access to members-only content.')
      );
      mockChannelVideo.update.mockRejectedValueOnce(new Error('db down'));

      // Should still resolve (returning fallback) despite the backfill failure
      const result = await videoMetadataModule.getVideoMetadata('memvid3');

      expect(result).toBeDefined();
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ youtubeId: 'memvid3' }),
        'Failed to backfill ChannelVideo.availability after members-only fetch error',
      );
    });

    test('returns NULL_METADATA when both yt-dlp and API fail', async () => {
      mockYoutubeApi.isAvailable.mockReturnValue(true);
      mockYoutubeApi.getApiKey.mockReturnValue('test-key');
      const apiErr = new Error('quota');
      apiErr.name = 'YoutubeApiError';
      apiErr.code = 'QUOTA_EXCEEDED';
      mockYoutubeApi.client.getVideoMetadata.mockRejectedValueOnce(apiErr);

      const result = await videoMetadataModule.getVideoMetadata('abc12345678');

      expect(result.description).toBeNull();
      expect(result.viewCount).toBeNull();
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'QUOTA_EXCEEDED' }),
        expect.stringContaining('fallback also failed')
      );
    });

    test('does not call API fallback when yt-dlp succeeds (cached .info.json)', async () => {
      // Override: cached file exists and parses
      mockFs.access.mockResolvedValue(undefined);
      mockFs.readFile.mockResolvedValue(JSON.stringify({ description: 'cached', fps: 60 }));
      mockYoutubeApi.isAvailable.mockReturnValue(true);

      const result = await videoMetadataModule.getVideoMetadata('abc12345678');

      expect(mockYoutubeApi.client.getVideoMetadata).not.toHaveBeenCalled();
      expect(result.description).toBe('cached');
      expect(result.fps).toBe(60);
    });
  });

});
