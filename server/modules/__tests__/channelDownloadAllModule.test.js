jest.mock('../membersAccess');
jest.mock('../../models/channelvideo', () => ({ findAll: jest.fn() }));
jest.mock('../../models', () => ({
  Video: { findAll: jest.fn() },
  Channel: { findOne: jest.fn() },
}));
jest.mock('../downloadModule', () => ({ doSpecificDownloads: jest.fn() }));
jest.mock('../tvShows/titleShowQueries', () => ({ showEpisodeIds: jest.fn() }));
jest.mock('../tvShows/channelFolders', () => ({
  channelTvFolder: jest.fn((channel) => (channel && channel.sub_folder === 'TV Shows' ? 'TV Shows' : null)),
}));
jest.mock('../archiveOnlyIds', () => ({ findArchiveOnlyIds: jest.fn() }));
jest.mock('../../logger', () => ({
  info: jest.fn(),
  debug: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}));

const ChannelVideo = require('../../models/channelvideo');
const { Video, Channel } = require('../../models');
const downloadModule = require('../downloadModule');
const { findArchiveOnlyIds } = require('../archiveOnlyIds');
const channelDownloadAllModule = require('../channelDownloadAllModule');

const CHANNEL_ID = 'UC123';
const channelRow = { channel_id: CHANNEL_ID, title: 'My Channel' };

function cv(youtubeId, overrides = {}) {
  return {
    youtube_id: youtubeId,
    duration: 60,
    availability: null,
    live_status: null,
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  ChannelVideo.findAll.mockResolvedValue([]);
  Video.findAll.mockResolvedValue([]);
  findArchiveOnlyIds.mockResolvedValue(new Set());
  Channel.findOne.mockResolvedValue(channelRow);
  downloadModule.doSpecificDownloads.mockImplementation(async ({ body }) => ({ queued: body.urls.length }));
});

describe('getDownloadableVideos', () => {
  it('queries only non-ignored, non-removed rows for the tab media type', async () => {
    await channelDownloadAllModule.getDownloadableVideos(CHANNEL_ID, 'videos');

    expect(ChannelVideo.findAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          channel_id: CHANNEL_ID,
          media_type: 'video',
          ignored: false,
          youtube_removed: false,
        },
      })
    );
  });

  it('maps the shorts tab to the short media type', async () => {
    await channelDownloadAllModule.getDownloadableVideos(CHANNEL_ID, 'shorts');

    expect(ChannelVideo.findAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ media_type: 'short' }),
      })
    );
  });

  it('excludes members-only, live, and upcoming videos', async () => {
    ChannelVideo.findAll.mockResolvedValue([
      cv('ok1'),
      cv('members', { availability: 'subscriber_only' }),
      cv('live', { live_status: 'is_live' }),
      cv('upcoming', { live_status: 'is_upcoming' }),
      cv('ok2', { live_status: 'was_live' }),
    ]);

    const result = await channelDownloadAllModule.getDownloadableVideos(CHANNEL_ID, 'videos');

    expect(result.map((v) => v.youtube_id)).toEqual(['ok1', 'ok2']);
  });

  it('includes members-only videos the configured cookies can open', async () => {
    const membersAccess = require('../membersAccess');
    membersAccess.getStates.mockResolvedValueOnce(new Map([['members', 'confirmed'], ['denied', 'denied']]));
    ChannelVideo.findAll.mockResolvedValue([
      cv('members', { availability: 'subscriber_only' }),
      cv('denied', { availability: 'subscriber_only' }),
    ]);

    const result = await channelDownloadAllModule.getDownloadableVideos(CHANNEL_ID, 'videos');

    expect(result.map((v) => v.youtube_id)).toEqual(['members']);
  });

  it('excludes every previously downloaded video, including deleted ones', async () => {
    // Deleted videos (removed: true) stay in the yt-dlp archive, so they would
    // be silently skipped anyway; excluding them keeps the preview count honest.
    ChannelVideo.findAll.mockResolvedValue([cv('a'), cv('b'), cv('c')]);
    Video.findAll.mockResolvedValue([
      { youtubeId: 'a', removed: false },
      { youtubeId: 'b', removed: true },
    ]);

    const result = await channelDownloadAllModule.getDownloadableVideos(CHANNEL_ID, 'videos');

    expect(result.map((v) => v.youtube_id)).toEqual(['c']);
    expect(Video.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ where: { youtubeId: ['a', 'b', 'c'] } })
    );
  });

  it('excludes videos the download archive lists without a row, such as emptied from the trash', async () => {
    ChannelVideo.findAll.mockResolvedValue([cv('a'), cv('b'), cv('c')]);
    Video.findAll.mockResolvedValue([{ youtubeId: 'a', removed: true }]);
    findArchiveOnlyIds.mockResolvedValue(new Set(['b']));

    const result = await channelDownloadAllModule.getDownloadableVideos(CHANNEL_ID, 'videos');

    expect(result.map((v) => v.youtube_id)).toEqual(['c']);
  });

  it('looks up the archive only for videos without a row', async () => {
    ChannelVideo.findAll.mockResolvedValue([cv('a'), cv('b')]);
    Video.findAll.mockResolvedValue([{ youtubeId: 'a', removed: true }]);

    await channelDownloadAllModule.getDownloadableVideos(CHANNEL_ID, 'videos');

    expect(findArchiveOnlyIds).toHaveBeenCalledWith(['b']);
  });

  it('does not query the videos table when no candidates exist', async () => {
    ChannelVideo.findAll.mockResolvedValue([]);

    const result = await channelDownloadAllModule.getDownloadableVideos(CHANNEL_ID, 'videos');

    expect(result).toEqual([]);
    expect(Video.findAll).not.toHaveBeenCalled();
  });
});

describe('channels downloading only their title shows', () => {
  const titleShowQueries = require('../tvShows/titleShowQueries');
  const showOnly = { ...channelRow, sub_folder: 'TV Shows', tv_show_only_downloads: true };

  beforeEach(() => {
    ChannelVideo.findAll.mockResolvedValue([cv('ep1'), cv('loose')]);
  });

  it('keeps only videos classified into a title show', async () => {
    titleShowQueries.showEpisodeIds.mockResolvedValue(new Set(['ep1']));
    const videos = await channelDownloadAllModule.getDownloadableVideos(CHANNEL_ID, 'videos', showOnly);
    expect(videos.map((video) => video.youtube_id)).toEqual(['ep1']);
  });

  it('asks which of the downloadable videos are title show episodes', async () => {
    titleShowQueries.showEpisodeIds.mockResolvedValue(new Set(['ep1']));
    await channelDownloadAllModule.getDownloadableVideos(CHANNEL_ID, 'videos', showOnly);
    expect(titleShowQueries.showEpisodeIds).toHaveBeenCalledWith(CHANNEL_ID, ['ep1', 'loose']);
  });

  it('keeps every video while the channel has no title show', async () => {
    titleShowQueries.showEpisodeIds.mockResolvedValue(null);
    const videos = await channelDownloadAllModule.getDownloadableVideos(CHANNEL_ID, 'videos', showOnly);
    expect(videos).toHaveLength(2);
  });

  it('keeps every video of a channel with the switch off', async () => {
    const videos = await channelDownloadAllModule.getDownloadableVideos(CHANNEL_ID, 'videos', { ...showOnly, tv_show_only_downloads: false });
    expect(videos).toHaveLength(2);
    expect(titleShowQueries.showEpisodeIds).not.toHaveBeenCalled();
  });

  it('keeps every video of a channel resting as Videos with the switch on', async () => {
    const videos = await channelDownloadAllModule.getDownloadableVideos(CHANNEL_ID, 'videos', { ...showOnly, sub_folder: 'Tech' });
    expect(videos).toHaveLength(2);
    expect(titleShowQueries.showEpisodeIds).not.toHaveBeenCalled();
  });

  it('keeps every video when no channel row is given', async () => {
    const videos = await channelDownloadAllModule.getDownloadableVideos(CHANNEL_ID, 'videos');
    expect(videos).toHaveLength(2);
    expect(titleShowQueries.showEpisodeIds).not.toHaveBeenCalled();
  });

  it('previews only the title show episodes from the channel row it loaded', async () => {
    Channel.findOne.mockResolvedValue(showOnly);
    titleShowQueries.showEpisodeIds.mockResolvedValue(new Set(['ep1']));
    expect((await channelDownloadAllModule.getPreview(CHANNEL_ID, 'videos')).count).toBe(1);
    expect(Channel.findOne).toHaveBeenCalledTimes(1);
  });

  it('queues only the title show episodes from the channel row it loaded', async () => {
    Channel.findOne.mockResolvedValue(showOnly);
    titleShowQueries.showEpisodeIds.mockResolvedValue(new Set(['ep1']));
    const result = await channelDownloadAllModule.startDownloadAll(CHANNEL_ID, 'videos', {});
    expect(result).toEqual({ queued: 1 });
    expect(downloadModule.doSpecificDownloads).toHaveBeenCalledWith({
      body: expect.objectContaining({ urls: ['https://www.youtube.com/watch?v=ep1'] }),
    });
    expect(Channel.findOne).toHaveBeenCalledTimes(1);
  });
});

describe('getPreview', () => {
  it('returns count, total duration, and missing-duration count', async () => {
    ChannelVideo.findAll.mockResolvedValue([
      cv('a', { duration: 120 }),
      cv('b', { duration: 30 }),
      cv('c', { duration: null }),
    ]);

    const preview = await channelDownloadAllModule.getPreview(CHANNEL_ID, 'videos');

    expect(preview).toEqual({
      count: 3,
      totalDurationSeconds: 150,
      missingDurations: 1,
    });
  });

  it('throws CHANNEL_NOT_FOUND for an unknown channel', async () => {
    Channel.findOne.mockResolvedValue(null);

    await expect(
      channelDownloadAllModule.getPreview('UCmissing', 'videos')
    ).rejects.toThrow('CHANNEL_NOT_FOUND');
  });
});

describe('startDownloadAll', () => {
  it('queues a specific-downloads job with watch URLs, channel id, and job label', async () => {
    ChannelVideo.findAll.mockResolvedValue([cv('a'), cv('b')]);

    const result = await channelDownloadAllModule.startDownloadAll(CHANNEL_ID, 'videos', {
      resolution: '720',
    });

    expect(result).toEqual({ queued: 2 });
    expect(downloadModule.doSpecificDownloads).toHaveBeenCalledWith({
      body: {
        urls: [
          'https://www.youtube.com/watch?v=a',
          'https://www.youtube.com/watch?v=b',
        ],
        overrideSettings: { resolution: '720' },
        channelId: CHANNEL_ID,
        jobLabel: 'Channel Download All: My Channel',
      },
    });
  });

  it('strips allowRedownload from override settings before queueing', async () => {
    ChannelVideo.findAll.mockResolvedValue([cv('a')]);

    await channelDownloadAllModule.startDownloadAll(CHANNEL_ID, 'videos', {
      resolution: '720',
      allowRedownload: true,
    });

    expect(downloadModule.doSpecificDownloads).toHaveBeenCalledWith({
      body: expect.objectContaining({
        overrideSettings: { resolution: '720' },
      }),
    });
  });

  it('does not queue a job when there is nothing to download', async () => {
    ChannelVideo.findAll.mockResolvedValue([]);

    const result = await channelDownloadAllModule.startDownloadAll(CHANNEL_ID, 'videos', {});

    expect(result).toEqual({ queued: 0 });
    expect(downloadModule.doSpecificDownloads).not.toHaveBeenCalled();
  });

  it('throws CHANNEL_NOT_FOUND for an unknown channel', async () => {
    Channel.findOne.mockResolvedValue(null);

    await expect(
      channelDownloadAllModule.startDownloadAll('UCmissing', 'videos', {})
    ).rejects.toThrow('CHANNEL_NOT_FOUND');
  });
});
