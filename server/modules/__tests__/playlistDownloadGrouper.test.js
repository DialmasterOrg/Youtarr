jest.mock('../../models/channel', () => ({ findAll: jest.fn() }));
jest.mock('../configModule', () => ({
  config: { preferredResolution: '1080' },
  getDefaultSubfolder: jest.fn().mockReturnValue(null),
}));
jest.mock('../tvShows/channelFolders', () => ({ tvChannelIdsAmong: jest.fn() }));
jest.mock('../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

const Channel = require('../../models/channel');
const { tvChannelIdsAmong } = require('../tvShows/channelFolders');
const logger = require('../../logger');
const grouper = require('../playlistDownloadGrouper');

const playlist = {
  playlist_id: 'PL1',
  title: 'P',
  default_sub_folder: 'PlaylistFolder',
  video_quality: '720',
  audio_format: null,
  default_rating: null,
};

beforeEach(() => {
  jest.clearAllMocks();
  Channel.findAll.mockResolvedValue([]);
  tvChannelIdsAmong.mockResolvedValue(new Set());
});

test('groups contain only command settings (no subFolder/rating)', async () => {
  const groups = await grouper.buildGroups(playlist, [{ youtube_id: 'a', channel_id: 'UCnone' }], {});
  expect(groups).toHaveLength(1);
  expect(groups[0]).toEqual({
    resolution: '720',
    audioFormat: null,
    skipVideoFolder: false,
    youtubeIds: ['a'],
  });
  expect(groups[0]).not.toHaveProperty('subFolder');
  expect(groups[0]).not.toHaveProperty('rating');
});

test('uses channel command settings when the channel is configured', async () => {
  Channel.findAll.mockResolvedValue([
    { channel_id: 'UCc', video_quality: '1080', audio_format: 'mp3_only', skip_video_folder: true },
  ]);
  const groups = await grouper.buildGroups(playlist, [{ youtube_id: 'b', channel_id: 'UCc' }], {});
  expect(groups[0]).toEqual({
    resolution: '1080',
    audioFormat: 'mp3_only',
    skipVideoFolder: true,
    youtubeIds: ['b'],
  });
});

test('only loads enabled channels for settings resolution', async () => {
  await grouper.buildGroups(playlist, [{ youtube_id: 'b', channel_id: 'UCc' }], {});
  expect(Channel.findAll).toHaveBeenCalledWith(
    expect.objectContaining({ where: { channel_id: ['UCc'], enabled: true } })
  );
});

test('falls through to playlist settings when the channel is disabled', async () => {
  // The enabled filter excludes the row, so findAll returns nothing and resolution
  // falls through to playlist -> global.
  Channel.findAll.mockResolvedValue([]);
  const groups = await grouper.buildGroups(
    { ...playlist, audio_format: 'video_mp3' },
    [{ youtube_id: 'b', channel_id: 'UCdisabled' }],
    {}
  );
  expect(groups[0]).toEqual({
    resolution: '720',
    audioFormat: 'video_mp3',
    skipVideoFolder: false,
    youtubeIds: ['b'],
  });
});

test('override beats channel and playlist for command settings', async () => {
  Channel.findAll.mockResolvedValue([
    { channel_id: 'UCc', video_quality: '1080', audio_format: 'mp3_only', skip_video_folder: true },
  ]);
  const groups = await grouper.buildGroups(playlist, [{ youtube_id: 'b', channel_id: 'UCc' }], {
    resolution: '2160', audioFormat: 'video_mp3', skipVideoFolder: false,
  });
  expect(groups[0]).toMatchObject({ resolution: '2160', audioFormat: 'video_mp3', skipVideoFolder: false });
});

test('explicit null audioFormat override forces video-only despite channel/playlist MP3 settings', async () => {
  Channel.findAll.mockResolvedValue([
    { channel_id: 'UCc', video_quality: null, audio_format: 'mp3_only', skip_video_folder: false },
  ]);
  const groups = await grouper.buildGroups(
    { ...playlist, audio_format: 'mp3_only' },
    [{ youtube_id: 'b', channel_id: 'UCc' }],
    { audioFormat: null }
  );
  expect(groups).toHaveLength(1);
  expect(groups[0].audioFormat).toBeNull();
});

test('videos sharing command settings group together even with different channels', async () => {
  Channel.findAll.mockResolvedValue([
    { channel_id: 'UCa', video_quality: null, audio_format: null, skip_video_folder: false },
    { channel_id: 'UCb', video_quality: null, audio_format: null, skip_video_folder: false },
  ]);
  const groups = await grouper.buildGroups(playlist, [
    { youtube_id: 'x', channel_id: 'UCa' },
    { youtube_id: 'y', channel_id: 'UCb' },
  ], {});
  expect(groups).toHaveLength(1);
  expect(groups[0].youtubeIds).toEqual(['x', 'y']);
  expect(groups[0].resolution).toBe('720');
});

test('videos with differing command settings split into separate groups', async () => {
  Channel.findAll.mockResolvedValue([
    { channel_id: 'UCc', video_quality: '1080', audio_format: null, skip_video_folder: false },
  ]);
  const groups = await grouper.buildGroups(playlist, [
    { youtube_id: 'configured', channel_id: 'UCc' },
    { youtube_id: 'unconfigured', channel_id: 'UCnone' },
  ], {});
  expect(groups).toHaveLength(2);
  const byVideo = Object.fromEntries(groups.flatMap((g) => g.youtubeIds.map((id) => [id, g.resolution])));
  expect(byVideo.configured).toBe('1080');
  expect(byVideo.unconfigured).toBe('720');
});

test('routing values (subfolder/rating) never split groups', async () => {
  Channel.findAll.mockResolvedValue([]);
  const groups = await grouper.buildGroups(
    { ...playlist, default_rating: 'PG' },
    [{ youtube_id: 'a', channel_id: 'UC1' }, { youtube_id: 'b', channel_id: 'UC2' }],
    {}
  );
  expect(groups).toHaveLength(1);
});

describe('MP3 download types for TV channels', () => {
  const mixedEntries = [
    { youtube_id: 'tv1', channel_id: 'UCtv' },
    { youtube_id: 'other', channel_id: 'UCother' },
    { youtube_id: 'tv2', channel_id: 'UCtv' },
  ];

  beforeEach(() => {
    tvChannelIdsAmong.mockResolvedValue(new Set(['UCtv']));
  });

  test('asks once which entry channels are TV channels', async () => {
    await grouper.buildGroups(playlist, mixedEntries, { audioFormat: 'mp3_only' });
    expect(tvChannelIdsAmong).toHaveBeenCalledTimes(1);
    expect(tvChannelIdsAmong).toHaveBeenCalledWith(['UCtv', 'UCother', 'UCtv']);
  });

  test('downgrades an MP3 override to video for the TV channel videos only', async () => {
    const groups = await grouper.buildGroups(playlist, mixedEntries, { audioFormat: 'mp3_only' });
    expect(groups).toHaveLength(2);
    expect(groups).toContainEqual({ resolution: '720', audioFormat: null, skipVideoFolder: false, youtubeIds: ['tv1', 'tv2'] });
    expect(groups).toContainEqual({ resolution: '720', audioFormat: 'mp3_only', skipVideoFolder: false, youtubeIds: ['other'] });
  });

  test('logs one warning with the number of downgraded videos', async () => {
    await grouper.buildGroups(playlist, mixedEntries, { audioFormat: 'mp3_only' });
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith({ playlistId: 'PL1', downgraded: 2 }, expect.any(String));
  });

  test('keeps the MP3 type for every video when the download names a folder', async () => {
    const groups = await grouper.buildGroups(playlist, mixedEntries, { audioFormat: 'mp3_only', subfolder: 'Kids' });
    expect(groups).toEqual([
      { resolution: '720', audioFormat: 'mp3_only', skipVideoFolder: false, youtubeIds: ['tv1', 'other', 'tv2'] },
    ]);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  test('downgrades a playlist MP3 type for the TV channel videos', async () => {
    const groups = await grouper.buildGroups({ ...playlist, audio_format: 'video_mp3' }, mixedEntries, {});
    expect(groups).toContainEqual({ resolution: '720', audioFormat: null, skipVideoFolder: false, youtubeIds: ['tv1', 'tv2'] });
    expect(groups).toContainEqual({ resolution: '720', audioFormat: 'video_mp3', skipVideoFolder: false, youtubeIds: ['other'] });
  });

  test('logs no warning when nothing is downgraded', async () => {
    await grouper.buildGroups(playlist, mixedEntries, {});
    expect(logger.warn).not.toHaveBeenCalled();
  });
});
