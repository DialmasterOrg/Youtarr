jest.mock('../../../models/videoclassification', () => ({
  findByPk: jest.fn(),
  findAll: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

const YOUTUBE_ID = 'abcdefghijk';
const SHOW = { id: 4, channel_id: 'UC123' };
// 2024-03-15 12:00:00 UTC
const TIMESTAMP = Date.UTC(2024, 2, 15, 12, 0, 0) / 1000;

function uniqueError() {
  const err = new Error('Validation error');
  err.name = 'SequelizeUniqueConstraintError';
  return err;
}

describe('episodeAllocator.assignDateEpisode', () => {
  let VideoClassification;
  let assignDateEpisode;

  const assign = (info = { timestamp: TIMESTAMP, title: 'Big Build' }, extra = {}) =>
    assignDateEpisode({ show: SHOW, youtubeId: YOUTUBE_ID, channelId: 'UC123', info, ...extra });

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    VideoClassification = require('../../../models/videoclassification');
    ({ assignDateEpisode } = require('../episodeAllocator'));
    VideoClassification.findByPk.mockResolvedValue(null);
    VideoClassification.findAll.mockResolvedValue([]);
    VideoClassification.create.mockImplementation(async (values) => values);
  });

  it('numbers a new video by its upload time', async () => {
    await expect(assign()).resolves.toEqual({
      season: 2024,
      episode: 3151200,
      dateNumbered: true,
      episodeTitle: 'Big Build',
      fileStem: `S2024E03151200 - Big Build [${YOUTUBE_ID}]`,
    });
  });

  it('stores the assignment with its sources', async () => {
    await assign();
    expect(VideoClassification.create).toHaveBeenCalledWith(expect.objectContaining({
      youtube_id: YOUTUBE_ID,
      channel_id: 'UC123',
      show_id: 4,
      status: 'assigned',
      season: 2024,
      episode: 3151200,
      source: 'date',
      timestamp_source: 'timestamp',
      file_stem: `S2024E03151200 - Big Build [${YOUTUBE_ID}]`,
    }));
  });

  it('takes the next free number when the upload minute is taken', async () => {
    VideoClassification.findAll.mockResolvedValue([{ episode: 3151200 }, { episode: 3151201 }]);
    const result = await assign();
    expect(result.episode).toBe(3151202);
  });

  // A move stores the number its review listed: uploads sharing a minute are
  // numbered by upload second there, whatever order the run moves them in.
  describe('with the number a move planned', () => {
    const planned = { season: 2024, episode: 3151202 };

    it('stores the planned number, by date, when it is free', async () => {
      const result = await assign(undefined, { planned });
      expect([result.episode, VideoClassification.create.mock.calls[0][0]]).toEqual([
        3151202, expect.objectContaining({ season: 2024, episode: 3151202, source: 'date', timestamp_source: 'timestamp' }),
      ]);
    });

    it('takes the next free number after it when another video took it meanwhile', async () => {
      VideoClassification.findAll.mockResolvedValue([{ episode: 3151202 }]);
      const result = await assign(undefined, { planned });
      expect(result.episode).toBe(3151203);
    });
  });

  it('falls back to upload_date and records it', async () => {
    await assign({ upload_date: '20240315', title: 'Big Build' });
    expect(VideoClassification.create).toHaveBeenCalledWith(expect.objectContaining({
      episode: 3150000,
      timestamp_source: 'upload_date',
    }));
  });

  it('numbers from the current time when the info has no release time', async () => {
    const now = () => Date.UTC(2025, 0, 2, 3, 4, 0);
    const result = await assign({ title: 'Big Build' }, { now });
    expect([result.season, result.episode]).toEqual([2025, 1020304]);
  });

  it('reuses a stored assignment in the same show without writing', async () => {
    VideoClassification.findByPk.mockResolvedValue({
      show_id: 4, status: 'assigned', season: 2023, episode: 1010000,
      file_stem: `S2023E01010000 - Old Title [${YOUTUBE_ID}]`, episode_title: 'Old Title',
    });
    const result = await assign();
    expect(result).toEqual({
      season: 2023,
      episode: 1010000,
      dateNumbered: true,
      episodeTitle: 'Old Title',
      fileStem: `S2023E01010000 - Old Title [${YOUTUBE_ID}]`,
    });
    expect(VideoClassification.create).not.toHaveBeenCalled();
  });

  it('renumbers a stored row that belongs to another show in place', async () => {
    const stored = { show_id: 9, status: 'assigned', season: 2023, episode: 1, update: jest.fn() };
    VideoClassification.findByPk.mockResolvedValue(stored);
    await assign();
    expect(stored.update).toHaveBeenCalledWith(expect.objectContaining({ show_id: 4, season: 2024, episode: 3151200 }));
  });

  it('re-reads the season and retries once when another writer takes the number', async () => {
    VideoClassification.create.mockRejectedValueOnce(uniqueError());
    VideoClassification.findAll
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ episode: 3151200 }]);
    const result = await assign();
    expect(result.episode).toBe(3151201);
  });

  it('gives up when the retry also collides', async () => {
    VideoClassification.create.mockRejectedValue(uniqueError());
    await expect(assign()).rejects.toThrow('Validation error');
  });

  describe('with a preferred number', () => {
    const preferred = { season: 2024, episode: 3151230 };

    it('stores the preferred number as adopted when it is free', async () => {
      const result = await assign(undefined, { preferred });
      expect(VideoClassification.create).toHaveBeenCalledWith(expect.objectContaining({
        youtube_id: YOUTUBE_ID,
        season: 2024,
        episode: 3151230,
        source: 'adopted',
        timestamp_source: 'timestamp',
        file_stem: `S2024E03151230 - Big Build [${YOUTUBE_ID}]`,
      }));
      expect(result.fileStem).toBe(`S2024E03151230 - Big Build [${YOUTUBE_ID}]`);
    });

    it('checks the preferred number among the other videos of its season', async () => {
      await assign(undefined, { preferred: { season: 2019, episode: 4050000 } });
      expect(VideoClassification.findAll).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ show_id: 4, season: 2019 }),
      }));
    });

    it('numbers by upload time when another video holds the preferred number', async () => {
      VideoClassification.findAll.mockResolvedValue([{ episode: 3151230 }]);
      const result = await assign(undefined, { preferred });
      expect([result.season, result.episode]).toEqual([2024, 3151200]);
      expect(VideoClassification.create).toHaveBeenCalledWith(expect.objectContaining({ episode: 3151200, source: 'date' }));
    });

    it('numbers by upload time when the preferred number is taken meanwhile', async () => {
      VideoClassification.create.mockRejectedValueOnce(uniqueError());
      const result = await assign(undefined, { preferred });
      expect(result.episode).toBe(3151200);
      expect(VideoClassification.create).toHaveBeenLastCalledWith(expect.objectContaining({ episode: 3151200, source: 'date' }));
    });

    it('keeps a number the video already holds in the show', async () => {
      VideoClassification.findByPk.mockResolvedValue({
        show_id: 4, status: 'assigned', season: 2023, episode: 1010000,
        file_stem: `S2023E01010000 - Old Title [${YOUTUBE_ID}]`, episode_title: 'Old Title',
      });
      const result = await assign(undefined, { preferred });
      expect(result.episode).toBe(1010000);
      expect(VideoClassification.create).not.toHaveBeenCalled();
    });
  });
});
