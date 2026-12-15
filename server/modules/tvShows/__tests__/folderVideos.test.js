jest.mock('../../../models/video', () => ({ findAll: jest.fn() }));
jest.mock('../../configModule', () => ({ directoryPath: '/data' }));

const { Op } = require('sequelize');
const Video = require('../../../models/video');
const configModule = require('../../configModule');
const { videosInFolder, countVideosByFolder } = require('../folderVideos');

const video = (id, filePath, extra = {}) => ({
  id, youtubeId: `yt${id}`, channel_id: 'UC1', youTubeChannelName: 'Blippi', youTubeVideoName: `Title ${id}`,
  filePath, audioFilePath: null, last_downloaded_at: null, ...extra,
});

describe('videosInFolder', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('keeps the videos in this folder only, with their library root', async () => {
    Video.findAll.mockResolvedValue([
      video(1, '/data/__Kids/Blippi/Blippi - Title 1 [yt1].mp4'),
      video(2, '/data/__Kids/Blippi/Blippi - Title 2 [yt2].mp4'),
      video(3, '/data/__Kidsville/X/x [yt3].mp4'),
    ]);

    const videos = await videosInFolder('kids');

    expect(videos.map((v) => [v.youtubeId, v.libraryRoot])).toEqual([
      ['yt1', '/data/__Kids'],
      ['yt2', '/data/__Kids'],
    ]);
    expect(Video.findAll).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ removed: false }),
    }));
  });

  test('takes the library root from the folder as it is spelled on disk', async () => {
    Video.findAll.mockResolvedValue([video(9, '/data/__kids/Blippi/Blippi - Title 9 [yt9].mp4')]);

    const videos = await videosInFolder('Kids');

    expect(videos).toEqual([expect.objectContaining({ youtubeId: 'yt9', libraryRoot: '/data/__kids' })]);
  });

  test('reads the main folder when the downloads path ends with a separator', async () => {
    configModule.directoryPath = '/data/';
    const rows = [video(4, '/data/Chan/c [yt4].mp4'), video(5, '/data/__Kids/A/a [yt5].mp4')];
    Video.findAll.mockImplementation(async ({ where }) => {
      const prefixes = where[Op.or].map((clause) => Object.values(clause)[0][Op.startsWith]);
      return rows.filter((row) => prefixes.some((prefix) => (row.filePath || '').startsWith(prefix)));
    });

    try {
      const videos = await videosInFolder('');

      expect(videos).toEqual([expect.objectContaining({ youtubeId: 'yt4', libraryRoot: '/data' })]);
    } finally {
      configModule.directoryPath = '/data';
    }
  });
});

describe('countVideosByFolder', () => {
  test('buckets videos and audio-only files by folder, skipping paths outside the downloads folder', async () => {
    Video.findAll.mockResolvedValue([
      { filePath: '/data/__Kids/A/a [x].mp4', audioFilePath: null },
      { filePath: null, audioFilePath: '/data/__Kids/A/b [y].mp3' },
      { filePath: '/data/Chan/c [z].mp4', audioFilePath: null },
      { filePath: '/elsewhere/d [w].mp4', audioFilePath: null },
    ]);

    const counts = await countVideosByFolder();

    expect(counts.get('')).toBe(1);
    expect(counts.get('kids')).toBe(2);
    expect(counts.size).toBe(2);
    expect(Video.findAll).toHaveBeenCalledWith(expect.objectContaining({ where: { removed: false } }));
  });
});
