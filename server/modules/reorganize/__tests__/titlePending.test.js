jest.mock('../../../models/videoclassification', () => ({ update: jest.fn(), findOne: jest.fn(), create: jest.fn() }));
jest.mock('../../tvShows/titleShowStore', () => ({ raiseHighWater: jest.fn() }));
jest.mock('../../tvShows/episodeConflicts', () => ({
  recordDuplicate: jest.fn(),
  release: jest.fn(),
  clearErrorsForChannel: jest.fn(),
  duplicateIdsForChannel: jest.fn().mockResolvedValue(new Set()),
}));

const { interpretMatch } = require('../../tvShows/titleMatcher');
const { planNumbers } = require('../../tvShows/titleNumbering');

const SHOW = { id: 3, key: 'title:3', name: 'Beyblade', channelId: 'UC1' };
// 2020-08-09 12:30 UTC
const TIMESTAMP = 1596976200;
const ROW_CHANGED = 'The video changed while its files were moving; the next rescan corrects its path.';

function entry(youtubeId, after, extra = {}) {
  return {
    youtubeId,
    title: `Video ${youtubeId}`,
    info: { timestamp: TIMESTAMP },
    after: { showKey: 'title:3', status: 'assigned', season: 1, episode: 20, source: 'title', episodeTitle: 'Relative', ...after },
    pattern: { seasonSource: 'fixed', episodeSource: 'title' },
    stored: null,
    ...extra,
  };
}

describe('reorganize titlePending', () => {
  let titlePending;
  let VideoClassification;
  let titleShowStore;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    VideoClassification = require('../../../models/videoclassification');
    titleShowStore = require('../../tvShows/titleShowStore');
    titlePending = require('../titlePending');
  });

  describe('numberPending', () => {
    const assign = (entries, { taken = new Map(), highWater = new Map() } = {}) => titlePending.numberPending({
      show: SHOW, entries, taken, highWater,
    });

    it('gives a numbered episode its planned number and a new stem', () => {
      const { assignments } = assign([entry('aaaaaaaaaaa')]);
      expect(assignments.get('aaaaaaaaaaa')).toEqual({
        showKey: 'title:3', season: 1, episode: 20, source: 'title', timestampSource: null,
        episodeTitle: 'Relative', fileStem: 'S01E20 - Relative [aaaaaaaaaaa]',
      });
    });

    it('keeps the stored stem of an episode whose number stays', () => {
      const stored = { showKey: 'title:3', season: 1, episode: 20, fileStem: 'S01E20 - Old [aaaaaaaaaaa]' };
      const { assignments } = assign([entry('aaaaaaaaaaa', {}, { stored })]);
      expect(assignments.get('aaaaaaaaaaa').fileStem).toBe('S01E20 - Old [aaaaaaaaaaa]');
    });

    it('keeps the stored time source of an episode whose number stays', () => {
      const stored = { showKey: 'title:3', season: 1, episode: 20, fileStem: 'S01E20 - Old [aaaaaaaaaaa]', timestampSource: 'timestamp' };
      const { assignments } = assign([entry('aaaaaaaaaaa', {}, { stored })]);
      expect(assignments.get('aaaaaaaaaaa').timestampSource).toBe('timestamp');
    });

    it('builds a new stem when the stored number is another one', () => {
      const stored = { showKey: 'title:3', season: 1, episode: 19, fileStem: 'S01E19 - Old [aaaaaaaaaaa]', timestampSource: 'timestamp' };
      const { assignments } = assign([entry('aaaaaaaaaaa', {}, { stored })]);
      expect(assignments.get('aaaaaaaaaaa')).toMatchObject({ fileStem: 'S01E20 - Relative [aaaaaaaaaaa]', timestampSource: null });
    });

    it('numbers a waiting date episode from its upload time', () => {
      const pending = entry('aaaaaaaaaaa', { status: 'pending_number', season: null, episode: null, source: null }, {
        pattern: { seasonSource: 'year', episodeSource: 'date' },
      });
      expect(assign([pending]).assignments.get('aaaaaaaaaaa')).toMatchObject({
        season: 2020, episode: 8091230, source: 'date', timestampSource: 'timestamp', fileStem: 'S2020E08091230 - Relative [aaaaaaaaaaa]',
      });
    });

    it('numbers a year-season episode with the episode its title gave the plan', () => {
      const pattern = { seasonSource: 'year', episodeSource: 'title' };
      const match = { showKey: 'title:3', patternKey: 'title:3#0', ...interpretMatch(pattern, { episode: '7', title: 'Relative' }) };
      const { rows } = planNumbers({
        videos: [{ youtubeId: 'aaaaaaaaaaa', publishedAtMs: 0, available: true, downloaded: true }],
        matches: new Map([['aaaaaaaaaaa', match]]),
        stored: new Map(),
        highWater: new Map(),
      });
      const planned = { ...entry('aaaaaaaaaaa', {}, { pattern }), after: rows.get('aaaaaaaaaaa') };
      expect(assign([planned]).assignments.get('aaaaaaaaaaa')).toMatchObject({
        season: 2020, episode: 7, source: 'title', fileStem: 'S2020E07 - Relative [aaaaaaaaaaa]',
      });
    });

    it('bumps a date number another episode holds', () => {
      const pending = entry('aaaaaaaaaaa', { status: 'pending_number', season: null, episode: null }, {
        pattern: { seasonSource: 'year', episodeSource: 'date' },
      });
      const taken = new Map([[2020, new Set([8091230])]]);
      expect(assign([pending], { taken }).assignments.get('aaaaaaaaaaa').episode).toBe(8091231);
    });

    it('numbers a waiting title episode in its upload year', () => {
      const pending = entry('aaaaaaaaaaa', { status: 'pending_number', season: null, episode: 4 }, {
        pattern: { seasonSource: 'year', episodeSource: 'title' },
      });
      expect(assign([pending]).assignments.get('aaaaaaaaaaa')).toMatchObject({ season: 2020, episode: 4, source: 'title' });
    });

    it('takes the waiting title episode from the planned row\'s titleEpisode', () => {
      const pending = entry('aaaaaaaaaaa', { status: 'pending_number', season: null, episode: null, titleEpisode: 9 }, {
        pattern: { seasonSource: 'year', episodeSource: 'title' },
      });
      expect(assign([pending]).assignments.get('aaaaaaaaaaa')).toMatchObject({
        season: 2020, episode: 9, fileStem: 'S2020E09 - Relative [aaaaaaaaaaa]',
      });
    });

    it('leaves out a waiting title episode whose number is taken', () => {
      const pending = entry('aaaaaaaaaaa', { status: 'pending_number', season: null, episode: 4 }, {
        pattern: { seasonSource: 'year', episodeSource: 'title' },
      });
      const result = assign([pending], { taken: new Map([[2020, new Set([4])]]) });
      expect([result.assignments.has('aaaaaaaaaaa'), [...result.taken]]).toEqual([false, ['aaaaaaaaaaa']]);
      expect(result.claims.get('aaaaaaaaaaa')).toEqual({ season: 2020, episode: 4 });
    });

    it('gives a title episode two waiting videos claim to the older upload', () => {
      const pending = (id, timestamp) => entry(id, { status: 'pending_number', season: null, episode: 4 }, {
        info: { timestamp }, pattern: { seasonSource: 'year', episodeSource: 'title' },
      });
      const result = assign([pending('bbbbbbbbbbb', TIMESTAMP + 60), pending('aaaaaaaaaaa', TIMESTAMP)]);
      expect([[...result.assignments.keys()], [...result.taken]]).toEqual([['aaaaaaaaaaa'], ['bbbbbbbbbbb']]);
    });

    it('allocates order numbers in a year season past its high-water mark', () => {
      const pending = (id, timestamp) => entry(id, { status: 'pending_number', season: null, episode: null }, {
        info: { timestamp }, pattern: { seasonSource: 'year', episodeSource: 'order' },
      });
      const { assignments } = assign([pending('bbbbbbbbbbb', TIMESTAMP + 60), pending('aaaaaaaaaaa', TIMESTAMP)], {
        highWater: new Map([[2020, 2]]),
      });
      expect([assignments.get('aaaaaaaaaaa').episode, assignments.get('bbbbbbbbbbb').episode]).toEqual([3, 4]);
    });

    it('numbers a waiting episode without an upload time by its download time', () => {
      const pending = entry('aaaaaaaaaaa', { status: 'pending_number', season: null, episode: null }, {
        info: {}, downloadedAt: '2021-01-02T03:04:00.000Z', pattern: { seasonSource: 'year', episodeSource: 'date' },
      });
      expect(assign([pending]).assignments.get('aaaaaaaaaaa')).toMatchObject({ season: 2021, episode: 1020304, timestampSource: null });
    });

    // The move review counts these, as it does for channel shows.
    it('flags a waiting episode numbered by its download time', () => {
      const pending = entry('aaaaaaaaaaa', { status: 'pending_number', season: null, episode: null }, {
        info: {}, downloadedAt: '2021-01-02T03:04:00.000Z', pattern: { seasonSource: 'year', episodeSource: 'order' },
      });
      expect(assign([pending]).flags.get('aaaaaaaaaaa')).toEqual(['download-time']);
    });

    it('flags a waiting date episode numbered by its upload day', () => {
      const pending = entry('aaaaaaaaaaa', { status: 'pending_number', season: null, episode: null }, {
        info: { upload_date: '20200809' }, pattern: { seasonSource: 'year', episodeSource: 'date' },
      });
      expect(assign([pending]).flags.get('aaaaaaaaaaa')).toEqual(['upload-date-only']);
    });

    it('does not flag a year-season episode whose upload day gives its year', () => {
      const pending = entry('aaaaaaaaaaa', { status: 'pending_number', season: null, episode: 4 }, {
        info: { upload_date: '20200809' }, pattern: { seasonSource: 'year', episodeSource: 'title' },
      });
      expect(assign([pending]).flags.has('aaaaaaaaaaa')).toBe(false);
    });

    it('leaves out a waiting episode with no time at all', () => {
      const pending = entry('aaaaaaaaaaa', { status: 'pending_number', season: null, episode: null }, {
        info: {}, pattern: { seasonSource: 'year', episodeSource: 'date' },
      });
      expect([...assign([pending]).noDate]).toEqual(['aaaaaaaaaaa']);
    });
  });

  describe('stems', () => {
    // The stem a move gives an episode must be the one a direct save stores
    // for the same row, or a title episode would read as not in place.
    it.each([
      ['a date episode', { season: 2020, episode: 8091230, source: 'date' }, 'S2020E08091230 - Relative [aaaaaaaaaaa]'],
      ['a title episode', { season: 1, episode: 20, source: 'title' }, 'S01E20 - Relative [aaaaaaaaaaa]'],
      ['an order episode', { season: 2020, episode: 3, source: 'order' }, 'S2020E03 - Relative [aaaaaaaaaaa]'],
    ])('gives %s the stem titleRowWriter stores for the same row', async (label, numbers, stem) => {
      const after = {
        showKey: 'title:3', status: 'assigned', ...numbers, patternKey: null, episodeTitle: 'Relative', titleOptOut: false, keep: false,
      };
      VideoClassification.create.mockResolvedValue({});
      await require('../../tvShows/titleRowWriter').applyPlan({
        channel: { channel_id: 'UC1' },
        drafts: [],
        plan: {
          entries: [{ youtubeId: 'aaaaaaaaaaa', title: 'Video aaaaaaaaaaa', before: null, after, downloaded: true, classified: true }],
          duplicates: [],
          highWater: new Map(),
        },
        highWaterBefore: new Map(),
        transaction: null,
        definitions: { showIds: new Map([['title:3', 3]]), patternIds: new Map() },
      });

      const { assignments } = titlePending.numberPending({
        show: SHOW, entries: [entry('aaaaaaaaaaa', after)], taken: new Map(), highWater: new Map(),
      });

      expect([assignments.get('aaaaaaaaaaa').fileStem, VideoClassification.create.mock.calls[0][0].file_stem]).toEqual([stem, stem]);
    });

    it('codes a date episode with eight digits and a title episode with two', () => {
      expect([titlePending.isDateNumbered('date'), titlePending.isDateNumbered('title'), titlePending.isDateNumbered('order')])
        .toEqual([true, false, false]);
    });
  });

  describe('storeNumber', () => {
    const assignment = (overrides = {}) => ({
      season: 2020, episode: 4, source: 'title', timestampSource: null, episodeTitle: 'Relative',
      fileStem: 'S2020E04 - Relative [aaaaaaaaaaa]', ...overrides,
    });
    const store = (overrides = {}) => titlePending.storeNumber({
      show: SHOW, youtubeId: 'aaaaaaaaaaa', channelId: 'UC1', assignment: assignment(overrides), patternId: 11,
    });

    it('writes the row assigned only while it still waits for its number in the show', async () => {
      VideoClassification.update.mockResolvedValue([1]);

      const stored = await store();

      expect(VideoClassification.update).toHaveBeenCalledWith({
        channel_id: 'UC1', status: 'assigned', season: 2020, episode: 4, source: 'title', timestamp_source: null,
        pattern_id: 11, episode_title: 'Relative', file_stem: 'S2020E04 - Relative [aaaaaaaaaaa]',
      }, { where: { youtube_id: 'aaaaaaaaaaa', show_id: 3, status: 'pending_number' } });
      expect(stored).toEqual({
        season: 2020, episode: 4, dateNumbered: false, episodeTitle: 'Relative', fileStem: 'S2020E04 - Relative [aaaaaaaaaaa]',
      });
      expect(titleShowStore.raiseHighWater).not.toHaveBeenCalled();
    });

    it('raises the order high-water mark for an order number', async () => {
      VideoClassification.update.mockResolvedValue([1]);

      await store({ source: 'order', episode: 3, fileStem: 'S2020E03 - Relative [aaaaaaaaaaa]' });

      expect(titleShowStore.raiseHighWater).toHaveBeenCalledWith(3, 2020, 3);
    });

    it('answers a date episode as date-numbered', async () => {
      VideoClassification.update.mockResolvedValue([1]);

      const stored = await store({ source: 'date', episode: 8091230, fileStem: 'S2020E08091230 - Relative [aaaaaaaaaaa]' });

      expect(stored.dateNumbered).toBe(true);
    });

    it('refuses with the mover\'s sentence when the row changed meanwhile', async () => {
      VideoClassification.update.mockResolvedValue([0]);

      await expect(store()).rejects.toMatchObject({ message: ROW_CHANGED });
      await expect(store()).rejects.not.toHaveProperty('filesMoved');
      expect(titleShowStore.raiseHighWater).not.toHaveBeenCalled();
    });

    it('names the video holding the number when another one took it meanwhile', async () => {
      VideoClassification.update.mockRejectedValue(Object.assign(new Error('Duplicate entry'), { name: 'SequelizeUniqueConstraintError' }));
      VideoClassification.findOne.mockResolvedValue({ youtube_id: 'zzzzzzzzzzz' });

      const error = await store().catch((err) => err);

      expect(titlePending.isEpisodeTaken(error)).toBe(true);
      expect(error).toMatchObject({ holder: 'zzzzzzzzzzz', season: 2020, episode: 4 });
      expect(VideoClassification.findOne).toHaveBeenCalledWith(expect.objectContaining({
        where: { show_id: 3, season: 2020, episode: 4 },
      }));
    });

    it('passes any other error on', async () => {
      const failure = new Error('Deadlock found');
      VideoClassification.update.mockRejectedValue(failure);

      await expect(store()).rejects.toBe(failure);
    });
  });
});
