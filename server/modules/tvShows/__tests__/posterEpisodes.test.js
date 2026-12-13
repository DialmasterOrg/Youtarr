jest.mock('../../../models/video', () => ({ findAll: jest.fn(), findOne: jest.fn() }));
jest.mock('../../../models/videoclassification', () => ({ findAll: jest.fn(), findOne: jest.fn() }));

const { Op } = require('sequelize');

const STATUSES = ['assigned', 'pending_number'];

describe('posterEpisodes', () => {
  let posterEpisodes;
  let Video;
  let VideoClassification;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    Video = require('../../../models/video');
    VideoClassification = require('../../../models/videoclassification');
    VideoClassification.findOne.mockResolvedValue(null);
    VideoClassification.findAll.mockResolvedValue([]);
    Video.findOne.mockResolvedValue(null);
    Video.findAll.mockResolvedValue([]);
    posterEpisodes = require('../posterEpisodes');
  });

  const whereOf = (call) => VideoClassification.findOne.mock.calls[call][0].where;
  const orderOf = (call) => VideoClassification.findOne.mock.calls[call][0].order;
  const literalText = (column) => (typeof column === 'string' ? column : column.val);

  describe('firstEpisode', () => {
    it('answers a season 1+ row without asking further', async () => {
      VideoClassification.findOne.mockResolvedValueOnce({ youtube_id: 'season6ep01', season: 6, episode: 1 });
      expect(await posterEpisodes.firstEpisode(3)).toEqual({
        youtubeId: 'season6ep01', season: 6, episode: 1, uploadDate: null, rowId: null,
      });
      expect(VideoClassification.findOne).toHaveBeenCalledTimes(1);
      expect(whereOf(0)).toEqual({ show_id: 3, status: STATUSES, season: { [Op.gte]: 1 }, episode: { [Op.ne]: null } });
      expect(orderOf(0)).toEqual([['season', 'ASC'], ['episode', 'ASC']]);
    });

    it('asks for season 0 when no season 1+ episode is known', async () => {
      VideoClassification.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ youtube_id: 'specialsp00', season: 0, episode: 1 });
      expect((await posterEpisodes.firstEpisode(3)).youtubeId).toBe('specialsp00');
      expect(VideoClassification.findOne).toHaveBeenCalledTimes(2);
      expect(whereOf(1)).toEqual({ show_id: 3, status: STATUSES, season: 0, episode: { [Op.ne]: null } });
      expect(orderOf(1)).toEqual([['episode', 'ASC']]);
    });

    it('asks for a pending episode last, known seasons before none and season 0 last', async () => {
      VideoClassification.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ youtube_id: 'pendingpend', season: 2024, episode: null });
      expect((await posterEpisodes.firstEpisode(3)).youtubeId).toBe('pendingpend');
      expect(whereOf(2)).toEqual({ show_id: 3, status: STATUSES, [Op.or]: [{ season: null }, { episode: null }] });
      expect(orderOf(2).map(([column, direction]) => [literalText(column), direction])).toEqual([
        ['season IS NULL', 'ASC'], ['season = 0', 'ASC'], ['season', 'ASC'], ['episode', 'ASC'], ['youtube_id', 'ASC'],
      ]);
    });

    it('answers null when the show has no known episode', async () => {
      expect(await posterEpisodes.firstEpisode(3)).toBeNull();
      expect(VideoClassification.findOne).toHaveBeenCalledTimes(3);
    });

    it('asks for one row of the episode columns at every step', async () => {
      await posterEpisodes.firstEpisode(3);
      for (const [options] of VideoClassification.findOne.mock.calls) {
        expect(options).toMatchObject({ attributes: ['youtube_id', 'season', 'episode'], raw: true });
      }
    });
  });

  describe('chosenEpisode', () => {
    it('answers the chosen video when it is a known episode of this show', async () => {
      VideoClassification.findOne.mockResolvedValueOnce({ youtube_id: 'chosenvideo', season: 2, episode: 4 });
      expect(await posterEpisodes.chosenEpisode(3, 'chosenvideo')).toMatchObject({ youtubeId: 'chosenvideo', season: 2, episode: 4 });
      expect(whereOf(0)).toEqual({ show_id: 3, youtube_id: 'chosenvideo', status: STATUSES });
    });

    it('answers null for a video that is not a known episode of this show (another show\'s, say)', async () => {
      expect(await posterEpisodes.chosenEpisode(3, 'othershow01')).toBeNull();
    });
  });

  describe('episodeFilePath', () => {
    it('answers the present download\'s file, else its audio file', async () => {
      Video.findOne.mockResolvedValueOnce({ filePath: '/downloads/a.mp4', audioFilePath: null });
      expect(await posterEpisodes.episodeFilePath('videovideo1')).toBe('/downloads/a.mp4');
      expect(Video.findOne.mock.calls[0][0].where).toEqual({ youtubeId: 'videovideo1', removed: false });
      Video.findOne.mockResolvedValueOnce({ filePath: null, audioFilePath: '/downloads/a.mp3' });
      expect(await posterEpisodes.episodeFilePath('videovideo1')).toBe('/downloads/a.mp3');
    });

    it('answers null without a present download', async () => {
      expect(await posterEpisodes.episodeFilePath('videovideo1')).toBeNull();
    });
  });

  describe('knownEpisodes', () => {
    it('reads every episode row of the show and the present downloads among them', async () => {
      VideoClassification.findAll.mockResolvedValue([
        { youtube_id: 'downloaded1', season: 1, episode: 1 },
        { youtube_id: 'notdownload', season: 1, episode: 2 },
      ]);
      Video.findAll.mockResolvedValue([{ id: 7, youtubeId: 'downloaded1', originalDate: '20240101', filePath: '/downloads/d.mp4' }]);
      expect(await posterEpisodes.knownEpisodes({ id: 3 }, null)).toEqual([
        { youtubeId: 'downloaded1', season: 1, episode: 1, uploadDate: '20240101', rowId: 7, filePath: '/downloads/d.mp4' },
        { youtubeId: 'notdownload', season: 1, episode: 2, uploadDate: null, rowId: null, filePath: null },
      ]);
      expect(VideoClassification.findAll.mock.calls[0][0].where).toEqual({ show_id: 3, status: STATUSES });
      expect(Video.findAll.mock.calls[0][0].where).toEqual({ youtubeId: ['downloaded1', 'notdownload'], removed: false });
    });

    it('gives the passed download its file and upload date', async () => {
      VideoClassification.findAll.mockResolvedValue([{ youtube_id: 'justplaced1', season: null, episode: null }]);
      const [episode] = await posterEpisodes.knownEpisodes({ id: 3 }, { youtubeId: 'justplaced1', filePath: '/downloads/j.mp4', uploadDate: '20240505' });
      expect(episode).toMatchObject({ youtubeId: 'justplaced1', filePath: '/downloads/j.mp4', uploadDate: '20240505' });
    });

    it('reads no downloads for a show without episodes', async () => {
      expect(await posterEpisodes.knownEpisodes({ id: 3 }, null)).toEqual([]);
      expect(Video.findAll).not.toHaveBeenCalled();
    });
  });

  describe('isNumbered', () => {
    it.each([[{ season: 1, episode: 2 }, true], [{ season: 2024, episode: null }, false], [{ season: null, episode: 3 }, false]])(
      '%j -> %s', (episode, numbered) => {
        expect(posterEpisodes.isNumbered(episode)).toBe(numbered);
      }
    );
  });
});
