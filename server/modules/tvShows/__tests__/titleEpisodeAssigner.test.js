jest.mock('../../../models/videoclassification', () => ({ findByPk: jest.fn(), findAll: jest.fn(), create: jest.fn(), update: jest.fn() }));
jest.mock('../../../models/tvshow', () => ({ findByPk: jest.fn() }));
jest.mock('../../../models/video', () => ({ findOne: jest.fn() }));
jest.mock('../../../models/jobvideodownload', () => ({ findOne: jest.fn() }));
jest.mock('../../../db', () => ({ sequelize: { transaction: jest.fn(async (fn) => fn('t')) } }));
jest.mock('../titleShowStore', () => ({ listTitleShows: jest.fn(), highWaterMarks: jest.fn(), raiseHighWater: jest.fn() }));
jest.mock('../titleMatcher', () => ({ ...jest.requireActual('../titleMatcher'), matchVideos: jest.fn() }));
jest.mock('../episodeConflicts', () => ({
  recordDuplicate: jest.fn(), recordError: jest.fn(), release: jest.fn(), duplicateClaimOf: jest.fn(),
}));
jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

const { MATCH_KIND } = jest.requireActual('../titleMatcher');

const CHANNEL_ID = 'UCDrqiuwNRbEahL1UEB0hkKQ';
const VIDEO_ID = 'y7xVT7DTt2k';
// 2020-08-09 12:30 UTC
const INFO = { id: VIDEO_ID, title: 'BEYBLADE EN Episode 20: It\'s All Relative', timestamp: 1596976200 };

function show(id, patterns) {
  return { id, key: `title:${id}`, name: 'Beyblade', patterns, excludeTerms: [], seasonNames: {} };
}

function pattern(id, sources) {
  return { id, key: `p${id}`, compiledRegex: 'x', ...sources };
}

const TITLE_SHOW = show(3, [pattern(30, { seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title' })]);
const SHOW_ROW = { id: 3, kind: 'title', name: 'Beyblade', folder_name: 'Beyblade', library_folder: 'TV Shows', channel_id: CHANNEL_ID, external_key: 'u' };

function match(values) {
  return new Map([[VIDEO_ID, { showKey: 'title:3', patternKey: 'p30', reason: null, episodeTitle: 'It\'s All Relative', ...values }]]);
}

describe('titleEpisodeAssigner.resolveTitlePlacement', () => {
  let assigner;
  let VideoClassification;
  let TvShow;
  let store;
  let matcher;
  let conflicts;
  let logger;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    VideoClassification = require('../../../models/videoclassification');
    TvShow = require('../../../models/tvshow');
    store = require('../titleShowStore');
    matcher = require('../titleMatcher');
    conflicts = require('../episodeConflicts');
    logger = require('../../../logger');
    assigner = require('../titleEpisodeAssigner');
    store.listTitleShows.mockResolvedValue([TITLE_SHOW]);
    store.highWaterMarks.mockResolvedValue(new Map());
    VideoClassification.findByPk.mockResolvedValue(null);
    VideoClassification.findAll.mockResolvedValue([]);
    VideoClassification.create.mockImplementation(async (values) => values);
    TvShow.findByPk.mockResolvedValue(SHOW_ROW);
  });

  const resolve = (overrides = {}) => assigner.resolveTitlePlacement({
    youtubeId: VIDEO_ID, info: INFO, ownerChannelId: CHANNEL_ID, ...overrides,
  });

  it('answers null without asking for shows when the owner channel is unknown', async () => {
    expect(await resolve({ ownerChannelId: null })).toBeNull();
    expect(store.listTitleShows).not.toHaveBeenCalled();
  });

  it('leaves a channel without title shows to its own show after one lookup, with no row read and no Python call', async () => {
    store.listTitleShows.mockResolvedValue([]);

    expect(await resolve()).toBeNull();

    expect(store.listTitleShows).toHaveBeenCalledTimes(1);
    expect(store.listTitleShows).toHaveBeenCalledWith(CHANNEL_ID);
    expect(VideoClassification.findByPk).not.toHaveBeenCalled();
    expect(matcher.matchVideos).not.toHaveBeenCalled();
  });

  it('reuses a stored episode without classifying again', async () => {
    VideoClassification.findByPk.mockResolvedValue({
      youtube_id: VIDEO_ID, channel_id: CHANNEL_ID, show_id: 3, status: 'assigned', season: 1, episode: 20, source: 'title',
      episode_title: 'It\'s All Relative', file_stem: 'S01E20 - It\'s All Relative [y7xVT7DTt2k]', title_opt_out: false,
    });
    const placement = await resolve();
    expect(placement).toEqual({
      show: SHOW_ROW,
      assignment: { season: 1, episode: 20, dateNumbered: false, episodeTitle: 'It\'s All Relative', fileStem: 'S01E20 - It\'s All Relative [y7xVT7DTt2k]' },
      seasonNames: {},
    });
    expect(matcher.matchVideos).not.toHaveBeenCalled();
  });

  it('answers the season names of the show it places the video in', async () => {
    store.listTitleShows.mockResolvedValue([{ ...TITLE_SHOW, seasonNames: { 1: 'Metal Fusion' } }]);
    matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.NUMBERED, season: 1, episode: 20 }));

    expect((await resolve()).seasonNames).toEqual({ 1: 'Metal Fusion' });
  });

  it('leaves a video marked "Not an episode" to the channel layout', async () => {
    VideoClassification.findByPk.mockResolvedValue({ channel_id: CHANNEL_ID, show_id: 3, status: 'opted_out', title_opt_out: true });
    expect(await resolve()).toBeNull();
  });

  it('leaves a stored duplicate to the channel layout', async () => {
    VideoClassification.findByPk.mockResolvedValue({ channel_id: CHANNEL_ID, show_id: 3, status: 'duplicate', title_opt_out: false });
    expect(await resolve()).toBeNull();
  });

  it('leaves a stored unsupported match to the channel layout without classifying again', async () => {
    VideoClassification.findByPk.mockResolvedValue({ channel_id: CHANNEL_ID, show_id: 3, status: 'unsupported', title_opt_out: false });
    expect(await resolve()).toBeNull();
    expect(matcher.matchVideos).not.toHaveBeenCalled();
  });

  it('leaves a channel-show episode to the channel layout', async () => {
    VideoClassification.findByPk.mockResolvedValue({ channel_id: CHANNEL_ID, show_id: 9, status: 'assigned', season: 2020, episode: 8091230, file_stem: 's', title_opt_out: false });
    TvShow.findByPk.mockResolvedValue({ id: 9, kind: 'channel' });
    expect(await resolve()).toBeNull();
    expect(matcher.matchVideos).not.toHaveBeenCalled();
  });

  it('leaves a video classified for another channel alone', async () => {
    VideoClassification.findByPk.mockResolvedValue({ channel_id: 'UCother', show_id: 3, status: 'assigned', season: 1, episode: 20, file_stem: 's', title_opt_out: false });
    expect(await resolve()).toBeNull();
    expect(matcher.matchVideos).not.toHaveBeenCalled();
  });

  it('classifies again a video whose stored row is in a removed title show', async () => {
    VideoClassification.findByPk.mockResolvedValue({
      channel_id: CHANNEL_ID, show_id: 4, status: 'assigned', season: 2, episode: 5, file_stem: 'S02E05 - x', title_opt_out: false, update: jest.fn(),
    });
    TvShow.findByPk.mockImplementation(async (id) => (id === 4 ? { id: 4, kind: 'title' } : SHOW_ROW));
    matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.NUMBERED, season: 1, episode: 20 }));

    const placement = await resolve();

    expect(matcher.matchVideos).toHaveBeenCalled();
    expect(placement.show).toBe(SHOW_ROW);
  });

  it('classifies a video it hasn\'t seen by its full title', async () => {
    matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.NUMBERED, season: 1, episode: 20 }));
    await resolve();
    expect(matcher.matchVideos).toHaveBeenCalledWith([TITLE_SHOW], [{ youtubeId: VIDEO_ID, title: INFO.title }]);
  });

  it('prefers the info\'s full title to its title', async () => {
    matcher.matchVideos.mockResolvedValue(new Map());
    await resolve({ info: { ...INFO, fulltitle: 'BEYBLADE EN Episode 20: Full' } });
    expect(matcher.matchVideos).toHaveBeenCalledWith([TITLE_SHOW], [{ youtubeId: VIDEO_ID, title: 'BEYBLADE EN Episode 20: Full' }]);
  });

  it('numbers a title-numbered match and stores it', async () => {
    matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.NUMBERED, season: 1, episode: 20 }));
    const placement = await resolve();
    expect(placement.assignment).toEqual({
      season: 1, episode: 20, dateNumbered: false, episodeTitle: 'It\'s All Relative', fileStem: 'S01E20 - It\'s All Relative [y7xVT7DTt2k]',
    });
    expect(VideoClassification.create).toHaveBeenCalledWith(expect.objectContaining({
      youtube_id: VIDEO_ID, channel_id: CHANNEL_ID, show_id: 3, status: 'assigned', source: 'title', pattern_id: 30,
    }));
  });

  it('numbers a stored row that waits for its number in place', async () => {
    const pending = {
      youtube_id: VIDEO_ID, channel_id: CHANNEL_ID, show_id: 3, status: 'pending_number', season: null, episode: null, title_opt_out: false, update: jest.fn(),
    };
    VideoClassification.findByPk.mockResolvedValue(pending);
    matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.NUMBERED, season: 1, episode: 20 }));

    await resolve();

    expect(pending.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'assigned', season: 1, episode: 20 }));
    expect(VideoClassification.create).not.toHaveBeenCalled();
  });

  it('records a duplicate when another video holds the number', async () => {
    matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.NUMBERED, season: 1, episode: 20 }));
    VideoClassification.findAll.mockResolvedValue([{ youtube_id: 'heldBy00001', season: 1, episode: 20 }]);
    expect(await resolve()).toBeNull();
    expect(conflicts.recordDuplicate).toHaveBeenCalledWith(expect.objectContaining({
      youtubeId: VIDEO_ID, showId: 3, season: 1, episode: 20, duplicateOf: 'heldBy00001', downloaded: true,
    }));
    expect(VideoClassification.create.mock.calls[0][0]).toMatchObject({ status: 'duplicate', season: null, episode: null });
  });

  it('takes a title number held only in another season', async () => {
    matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.NUMBERED, season: 1, episode: 20 }));
    VideoClassification.findAll.mockResolvedValue([{ youtube_id: 'heldBy00001', season: 2, episode: 20 }]);

    expect((await resolve()).assignment).toMatchObject({ season: 1, episode: 20 });
    expect(conflicts.recordDuplicate).not.toHaveBeenCalled();
  });

  it('allocates the next order number past the high-water mark', async () => {
    const orderShow = show(3, [pattern(31, { seasonSource: 'fixed', seasonFixed: 0, episodeSource: 'order' })]);
    store.listTitleShows.mockResolvedValue([orderShow]);
    store.highWaterMarks.mockResolvedValue(new Map([['title:3|0', 6]]));
    matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.ORDER, patternKey: 'p31', season: 0, episode: null }));
    const placement = await resolve();
    expect(placement.assignment).toMatchObject({ season: 0, episode: 7 });
    expect(store.raiseHighWater).toHaveBeenCalledWith(3, 0, 7);
  });

  it('skips order numbers other videos hold past the high-water mark', async () => {
    const orderShow = show(3, [pattern(31, { seasonSource: 'fixed', seasonFixed: 0, episodeSource: 'order' })]);
    store.listTitleShows.mockResolvedValue([orderShow]);
    store.highWaterMarks.mockResolvedValue(new Map([['title:3|0', 6]]));
    VideoClassification.findAll.mockResolvedValue([{ youtube_id: 'manual00001', season: 0, episode: 7 }]);
    matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.ORDER, patternKey: 'p31', season: 0, episode: null }));

    expect((await resolve()).assignment).toMatchObject({ season: 0, episode: 8 });
  });

  it('reads no high-water mark for a title-numbered match', async () => {
    matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.NUMBERED, season: 1, episode: 20 }));
    await resolve();
    expect(store.highWaterMarks).not.toHaveBeenCalled();
    expect(store.raiseHighWater).not.toHaveBeenCalled();
  });

  it('numbers an upload-time episode from the release time', async () => {
    const dateShow = show(3, [pattern(32, { seasonSource: 'year', episodeSource: 'date' })]);
    store.listTitleShows.mockResolvedValue([dateShow]);
    matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.PENDING, patternKey: 'p32', season: null, episode: null }));
    const placement = await resolve();
    expect(placement.assignment).toMatchObject({ season: 2020, episode: 8091230, dateNumbered: true });
  });

  it('numbers an upload-time episode by the download time, with a warning, when the video has no upload time', async () => {
    const dateShow = show(3, [pattern(32, { seasonSource: 'year', episodeSource: 'date' })]);
    store.listTitleShows.mockResolvedValue([dateShow]);
    matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.PENDING, patternKey: 'p32', season: null, episode: null }));

    const placement = await resolve({ info: { id: VIDEO_ID, title: INFO.title }, now: () => 1596976200 * 1000 });

    expect(placement.assignment).toMatchObject({ season: 2020, episode: 8091230, dateNumbered: true });
    expect(logger.warn).toHaveBeenCalledWith({ youtubeId: VIDEO_ID }, expect.stringContaining('no upload time'));
  });

  it('numbers a title episode of a year season by the upload year', async () => {
    const yearShow = show(3, [pattern(33, { seasonSource: 'year', episodeSource: 'title' })]);
    store.listTitleShows.mockResolvedValue([yearShow]);
    matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.PENDING, patternKey: 'p33', season: null, episode: 20 }));
    expect((await resolve()).assignment).toMatchObject({ season: 2020, episode: 20 });
  });

  it('records an unsupported match and leaves it to the channel layout', async () => {
    matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.UNSUPPORTED, reason: 'part', season: 1, episode: 1 }));
    expect(await resolve()).toBeNull();
    expect(VideoClassification.create.mock.calls[0][0]).toMatchObject({ status: 'unsupported', show_id: 3 });
  });

  it('releases a pending row whose full title no longer matches', async () => {
    const pending = { channel_id: CHANNEL_ID, show_id: 3, status: 'pending_number', title_opt_out: false, destroy: jest.fn() };
    VideoClassification.findByPk.mockResolvedValue(pending);
    matcher.matchVideos.mockResolvedValue(new Map());
    expect(await resolve()).toBeNull();
    expect(pending.destroy).toHaveBeenCalled();
  });

  it('records a classification error without its text, logs the error and leaves the video to the channel layout when Python fails', async () => {
    const failure = new Error('Traceback (most recent call last): File "/app/server/utils/title-filter-regex.py"');
    matcher.matchVideos.mockRejectedValue(failure);

    expect(await resolve()).toBeNull();

    expect(conflicts.recordError).toHaveBeenCalledWith({ youtubeId: VIDEO_ID, channelId: CHANNEL_ID });
    expect(logger.error).toHaveBeenCalledWith({ err: failure, youtubeId: VIDEO_ID, channelId: CHANNEL_ID }, expect.any(String));
    expect(VideoClassification.create).not.toHaveBeenCalled();
  });

  it('numbers again once when the number was taken meanwhile', async () => {
    matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.NUMBERED, season: 1, episode: 20 }));
    VideoClassification.create
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { name: 'SequelizeUniqueConstraintError' }))
      .mockImplementationOnce(async (values) => values);
    VideoClassification.findAll
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ youtube_id: 'heldBy00001', season: 1, episode: 20 }]);
    expect(await resolve()).toBeNull();
    expect(conflicts.recordDuplicate).toHaveBeenCalled();
    expect(VideoClassification.findByPk).toHaveBeenCalledTimes(2);
  });

  it('rejects when the number is taken again on the second try', async () => {
    matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.NUMBERED, season: 1, episode: 20 }));
    VideoClassification.create.mockRejectedValue(Object.assign(new Error('dup'), { name: 'SequelizeUniqueConstraintError' }));

    await expect(resolve()).rejects.toMatchObject({ name: 'SequelizeUniqueConstraintError' });
    expect(VideoClassification.create).toHaveBeenCalledTimes(2);
  });

  it('rejects at once on a write failure that is not a taken number', async () => {
    matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.NUMBERED, season: 1, episode: 20 }));
    VideoClassification.create.mockRejectedValue(new Error('db down'));

    await expect(resolve()).rejects.toThrow('db down');
    expect(VideoClassification.create).toHaveBeenCalledTimes(1);
  });

  // A downloaded copy takes a title number from a holder the user does not have.
  describe('a downloaded duplicate whose holder is not downloaded', () => {
    const HOLDER_ID = 'heldBy00001';
    const STEM = 'S01E20 - It\'s All Relative [y7xVT7DTt2k]';
    let Video;
    let JobVideoDownload;
    let sequelize;
    let rows;
    // jobvideodownloads rows: { id, job_id, youtube_id }
    let downloadRows;
    let savedJobId;

    function holderRow(extra = {}) {
      return {
        youtube_id: HOLDER_ID, channel_id: CHANNEL_ID, show_id: 3, status: 'assigned', season: 1, episode: 20, source: 'title',
        pattern_id: 30, episode_title: 'It\'s All Relative', file_stem: 'S01E20 - It\'s All Relative [heldBy00001]', title_opt_out: false,
        ...extra,
      };
    }

    function storedDuplicate(extra = {}) {
      return {
        youtube_id: VIDEO_ID, channel_id: CHANNEL_ID, show_id: 3, status: 'duplicate', season: null, episode: null, source: 'title',
        pattern_id: 30, episode_title: 'It\'s All Relative', file_stem: null, title_opt_out: false, update: jest.fn(), ...extra,
      };
    }

    const holderFreed = () => VideoClassification.update.mock.calls.find(([, options]) => options.where.youtube_id === HOLDER_ID);

    beforeEach(() => {
      Video = require('../../../models/video');
      JobVideoDownload = require('../../../models/jobvideodownload');
      ({ sequelize } = require('../../../db'));
      rows = new Map([[HOLDER_ID, holderRow()]]);
      VideoClassification.findByPk.mockImplementation(async (id) => rows.get(id) || null);
      VideoClassification.update.mockResolvedValue([1]);
      Video.findOne.mockResolvedValue(null);
      downloadRows = [];
      JobVideoDownload.findOne.mockImplementation(async ({ where }) => downloadRows
        .find((row) => Object.entries(where).every(([column, value]) => row[column] === value)) || null);
      conflicts.duplicateClaimOf.mockResolvedValue({ showId: 3, season: 1, episode: 20, duplicateOf: HOLDER_ID });
      savedJobId = process.env.YOUTARR_JOB_ID;
      process.env.YOUTARR_JOB_ID = 'job-1';
    });

    afterEach(() => {
      if (savedJobId === undefined) delete process.env.YOUTARR_JOB_ID;
      else process.env.YOUTARR_JOB_ID = savedJobId;
    });

    describe('stored as a duplicate at the show\'s save (the conflict names the holder)', () => {
      let stored;

      beforeEach(() => {
        stored = storedDuplicate();
        rows.set(VIDEO_ID, stored);
      });

      it('places the download in the title show under the claimed number, its episode title and stem', async () => {
        expect(await resolve()).toEqual({
          show: SHOW_ROW,
          assignment: { season: 1, episode: 20, dateNumbered: false, episodeTitle: 'It\'s All Relative', fileStem: STEM },
          seasonNames: {},
        });
        expect(stored.update).toHaveBeenCalledWith({
          status: 'assigned', season: 1, episode: 20, source: 'title', timestamp_source: null, pattern_id: 30,
          episode_title: 'It\'s All Relative', file_stem: STEM,
        }, { transaction: 't' });
        expect(matcher.matchVideos).not.toHaveBeenCalled();
        expect(store.raiseHighWater).not.toHaveBeenCalled();
      });

      it('turns the holder into a duplicate without a number, freeing the number before the download takes it', async () => {
        await resolve();
        expect(holderFreed()).toEqual([
          { status: 'duplicate', season: null, episode: null, file_stem: null, timestamp_source: null },
          { where: { youtube_id: HOLDER_ID, show_id: 3, status: 'assigned', source: 'title', season: 1, episode: 20 }, transaction: 't' },
        ]);
        expect(VideoClassification.update.mock.invocationCallOrder[0]).toBeLessThan(stored.update.mock.invocationCallOrder[0]);
      });

      it('records the holder as a duplicate that is not downloaded and releases the download\'s own conflict, in one transaction', async () => {
        await resolve();
        expect(conflicts.recordDuplicate).toHaveBeenCalledWith({
          youtubeId: HOLDER_ID, channelId: CHANNEL_ID, showId: 3, season: 1, episode: 20, duplicateOf: VIDEO_ID, downloaded: false, transaction: 't',
        });
        expect(conflicts.release).toHaveBeenCalledWith(VIDEO_ID, { transaction: 't' });
        expect(sequelize.transaction).toHaveBeenCalledTimes(1);
      });

      it('asks the running job about the holder only after its Videos row said it is not downloaded', async () => {
        await resolve();
        expect(JobVideoDownload.findOne).toHaveBeenCalledWith({ where: { job_id: 'job-1', youtube_id: HOLDER_ID }, attributes: ['id'] });
        expect(Video.findOne.mock.invocationCallOrder[0]).toBeLessThan(JobVideoDownload.findOne.mock.invocationCallOrder[0]);
      });

      it('leaves the download to the channel layout when the running job downloaded the holder but its Videos row is missing', async () => {
        downloadRows.push({ id: 7, job_id: 'job-1', youtube_id: HOLDER_ID });
        expect(await resolve()).toBeNull();
        expect(sequelize.transaction).not.toHaveBeenCalled();
        expect(stored.update).not.toHaveBeenCalled();
      });

      // A job whose finalizing failed keeps its download rows for ever.
      it('takes the number although another job\'s download row for the holder was left behind', async () => {
        downloadRows.push({ id: 7, job_id: 'old-job', youtube_id: HOLDER_ID });
        expect((await resolve()).assignment).toMatchObject({ season: 1, episode: 20 });
        expect(sequelize.transaction).toHaveBeenCalledTimes(1);
      });

      it.each([
        ['missing', undefined],
        ['empty', ''],
      ])('counts any job\'s download row of the holder when the running job\'s id is %s', async (_label, jobId) => {
        if (jobId === undefined) delete process.env.YOUTARR_JOB_ID;
        else process.env.YOUTARR_JOB_ID = jobId;
        downloadRows.push({ id: 7, job_id: 'old-job', youtube_id: HOLDER_ID });
        expect(await resolve()).toBeNull();
        expect(JobVideoDownload.findOne).toHaveBeenCalledWith({ where: { youtube_id: HOLDER_ID }, attributes: ['id'] });
        expect(sequelize.transaction).not.toHaveBeenCalled();
      });

      it('asks the running job nothing when the holder\'s Videos row has its file', async () => {
        Video.findOne.mockResolvedValue({ filePath: '/x.mp4', audioFilePath: null });
        await resolve();
        expect(JobVideoDownload.findOne).not.toHaveBeenCalled();
      });

      it('reads the show before the swap and leaves the download to the channel layout when it is gone', async () => {
        TvShow.findByPk.mockResolvedValue(null);
        expect(await resolve()).toBeNull();
        expect(sequelize.transaction).not.toHaveBeenCalled();
        expect(stored.update).not.toHaveBeenCalled();
      });

      it('swaps nothing when the show cannot be read', async () => {
        TvShow.findByPk.mockRejectedValue(new Error('db down'));
        await expect(resolve()).rejects.toThrow('db down');
        expect(sequelize.transaction).not.toHaveBeenCalled();
      });

      it('passes the show\'s season names with the placement', async () => {
        store.listTitleShows.mockResolvedValue([{ ...TITLE_SHOW, seasonNames: { 1: 'Metal Fusion' } }]);
        expect((await resolve()).seasonNames).toEqual({ 1: 'Metal Fusion' });
      });

      it('leaves the download to the channel layout when the holder is downloaded', async () => {
        Video.findOne.mockResolvedValue({ filePath: '/d/__TV Shows/Beyblade/Season 01/x.mp4', audioFilePath: null });
        expect(await resolve()).toBeNull();
        expect(Video.findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { youtubeId: HOLDER_ID, removed: false } }));
        expect(sequelize.transaction).not.toHaveBeenCalled();
        expect(conflicts.recordDuplicate).not.toHaveBeenCalled();
        expect(stored.update).not.toHaveBeenCalled();
      });

      it('counts an audio-only download of the holder as downloaded', async () => {
        Video.findOne.mockResolvedValue({ filePath: null, audioFilePath: '/d/__Music/x.mp3' });
        expect(await resolve()).toBeNull();
      });

      it('counts a holder\'s Videos row without a file as not downloaded', async () => {
        Video.findOne.mockResolvedValue({ filePath: null, audioFilePath: null });
        expect((await resolve()).assignment).toMatchObject({ season: 1, episode: 20 });
      });

      it.each([
        ['a manual number', { source: 'manual' }],
        ['an order number', { source: 'order' }],
        ['a date number', { source: 'date' }],
        ['a pending upload-time number', { status: 'pending_number', season: null, episode: null }],
        ['"Not an episode"', { title_opt_out: true }],
      ])('leaves the download to the channel layout when the holder holds %s', async (_label, extra) => {
        rows.set(HOLDER_ID, holderRow(extra));
        expect(await resolve()).toBeNull();
        expect(sequelize.transaction).not.toHaveBeenCalled();
        expect(Video.findOne).not.toHaveBeenCalled();
      });

      it('leaves the download to the channel layout when the holder\'s title number is an upload-year season\'s', async () => {
        const yearPattern = pattern(33, { seasonSource: 'year', episodeSource: 'title' });
        store.listTitleShows.mockResolvedValue([show(3, [...TITLE_SHOW.patterns, yearPattern])]);
        rows.set(HOLDER_ID, holderRow({ pattern_id: 33 }));
        expect(await resolve()).toBeNull();
        expect(sequelize.transaction).not.toHaveBeenCalled();
      });

      it('leaves a duplicate decided by an upload-year pattern to the channel layout', async () => {
        const yearPattern = pattern(33, { seasonSource: 'year', episodeSource: 'title' });
        store.listTitleShows.mockResolvedValue([show(3, [...TITLE_SHOW.patterns, yearPattern])]);
        rows.set(VIDEO_ID, storedDuplicate({ pattern_id: 33 }));
        expect(await resolve()).toBeNull();
        expect(sequelize.transaction).not.toHaveBeenCalled();
      });

      it.each([
        ['holds another number', () => rows.set(HOLDER_ID, holderRow({ episode: 21 }))],
        ['holds the number in another show', () => rows.set(HOLDER_ID, holderRow({ show_id: 4 }))],
        ['has no row', () => rows.delete(HOLDER_ID)],
        ['is not named', () => conflicts.duplicateClaimOf.mockResolvedValue({ showId: 3, season: 1, episode: 20, duplicateOf: null })],
        ['is named for another show', () => conflicts.duplicateClaimOf.mockResolvedValue({ showId: 4, season: 1, episode: 20, duplicateOf: HOLDER_ID })],
      ])('leaves the download to the channel layout when the stored conflict\'s holder %s', async (_label, arrange) => {
        arrange();
        expect(await resolve()).toBeNull();
        expect(sequelize.transaction).not.toHaveBeenCalled();
        expect(stored.update).not.toHaveBeenCalled();
      });

      it('leaves the download to the channel layout when no conflict is stored', async () => {
        conflicts.duplicateClaimOf.mockResolvedValue(null);
        expect(await resolve()).toBeNull();
        expect(VideoClassification.findByPk).not.toHaveBeenCalledWith(HOLDER_ID);
      });

      it('leaves the download to the channel layout when the holder changed after it was read', async () => {
        VideoClassification.update.mockResolvedValue([0]);
        expect(await resolve()).toBeNull();
        expect(stored.update).not.toHaveBeenCalled();
        expect(conflicts.recordDuplicate).not.toHaveBeenCalled();
        expect(conflicts.release).not.toHaveBeenCalled();
      });

      // The first copy to finish took the number; the old holder finishes later in the same job.
      it('leaves the second copy a duplicate once the first copy holds the number and is downloaded', async () => {
        rows.set('heldBy00001', storedDuplicate({ youtube_id: HOLDER_ID }));
        rows.set(VIDEO_ID, holderRow({ youtube_id: VIDEO_ID, file_stem: STEM }));
        conflicts.duplicateClaimOf.mockResolvedValue({ showId: 3, season: 1, episode: 20, duplicateOf: VIDEO_ID });
        Video.findOne.mockResolvedValue({ filePath: `/d/__TV Shows/Beyblade/Season 01/${STEM}.mp4`, audioFilePath: null });

        expect(await assigner.resolveTitlePlacement({ youtubeId: HOLDER_ID, info: { id: HOLDER_ID, title: INFO.title }, ownerChannelId: CHANNEL_ID })).toBeNull();
        expect(sequelize.transaction).not.toHaveBeenCalled();
      });

      it('tries once more when the number is taken meanwhile, then keeps today\'s answer', async () => {
        stored.update.mockRejectedValueOnce(Object.assign(new Error('dup'), { name: 'SequelizeUniqueConstraintError' }));
        Video.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ filePath: '/x.mp4', audioFilePath: null });
        expect(await resolve()).toBeNull();
        expect(sequelize.transaction).toHaveBeenCalledTimes(1);
        expect(Video.findOne).toHaveBeenCalledTimes(2);
      });

      it('rejects when the number is taken again on the second try', async () => {
        stored.update.mockRejectedValue(Object.assign(new Error('dup'), { name: 'SequelizeUniqueConstraintError' }));
        await expect(resolve()).rejects.toMatchObject({ name: 'SequelizeUniqueConstraintError' });
        expect(sequelize.transaction).toHaveBeenCalledTimes(2);
      });
    });

    describe('classified at its download (no stored row)', () => {
      beforeEach(() => {
        matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.NUMBERED, season: 1, episode: 20 }));
        VideoClassification.findAll.mockResolvedValue([holderRow()]);
      });

      it('takes the number from a holder that is not downloaded', async () => {
        expect(await resolve()).toEqual({
          show: SHOW_ROW,
          assignment: { season: 1, episode: 20, dateNumbered: false, episodeTitle: 'It\'s All Relative', fileStem: STEM },
          seasonNames: {},
        });
        expect(VideoClassification.create).toHaveBeenCalledWith({
          youtube_id: VIDEO_ID, channel_id: CHANNEL_ID, show_id: 3, pattern_id: 30, title_opt_out: false, status: 'assigned',
          season: 1, episode: 20, source: 'title', timestamp_source: null, episode_title: 'It\'s All Relative', file_stem: STEM,
        }, { transaction: 't' });
        expect(holderFreed()[0]).toMatchObject({ status: 'duplicate', season: null, episode: null });
        expect(VideoClassification.update.mock.invocationCallOrder[0]).toBeLessThan(VideoClassification.create.mock.invocationCallOrder[0]);
        expect(conflicts.recordDuplicate).toHaveBeenCalledWith(expect.objectContaining({
          youtubeId: HOLDER_ID, duplicateOf: VIDEO_ID, downloaded: false, transaction: 't',
        }));
        expect(conflicts.release).toHaveBeenCalledWith(VIDEO_ID, { transaction: 't' });
        expect(sequelize.transaction).toHaveBeenCalledTimes(1);
      });

      it('records a duplicate as before when the holder is downloaded', async () => {
        Video.findOne.mockResolvedValue({ filePath: '/x.mp4', audioFilePath: null });
        expect(await resolve()).toBeNull();
        expect(conflicts.recordDuplicate).toHaveBeenCalledWith(expect.objectContaining({ youtubeId: VIDEO_ID, duplicateOf: HOLDER_ID, downloaded: true }));
        expect(VideoClassification.create.mock.calls[0][0]).toMatchObject({ status: 'duplicate', season: null, episode: null });
        expect(sequelize.transaction).not.toHaveBeenCalled();
      });

      it('records a duplicate as before when the holder holds the number by hand', async () => {
        VideoClassification.findAll.mockResolvedValue([holderRow({ source: 'manual' })]);
        expect(await resolve()).toBeNull();
        expect(conflicts.recordDuplicate).toHaveBeenCalledWith(expect.objectContaining({ youtubeId: VIDEO_ID, downloaded: true }));
      });

      it('records a duplicate as before when the holder changed after it was read', async () => {
        VideoClassification.update.mockResolvedValue([0]);
        expect(await resolve()).toBeNull();
        expect(conflicts.recordDuplicate).toHaveBeenCalledTimes(1);
        expect(conflicts.recordDuplicate).toHaveBeenCalledWith(expect.objectContaining({ youtubeId: VIDEO_ID, duplicateOf: HOLDER_ID, downloaded: true }));
        expect(conflicts.release).not.toHaveBeenCalled();
      });

      // The holder's own number is title-numbered (a fixed season 2020), so only
      // the claim's kind stops an upload-year claim from taking it.
      it('keeps an upload-year claim a duplicate even when the holder\'s number is title-numbered', async () => {
        const mixedShow = show(3, [
          pattern(30, { seasonSource: 'fixed', seasonFixed: 2020, episodeSource: 'title' }),
          pattern(33, { seasonSource: 'year', episodeSource: 'title' }),
        ]);
        store.listTitleShows.mockResolvedValue([mixedShow]);
        matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.PENDING, patternKey: 'p33', season: null, episode: 20 }));
        VideoClassification.findAll.mockResolvedValue([holderRow({ season: 2020, pattern_id: 30 })]);
        expect(await resolve()).toBeNull();
        expect(conflicts.recordDuplicate).toHaveBeenCalledWith(expect.objectContaining({ youtubeId: VIDEO_ID, duplicateOf: HOLDER_ID, downloaded: true }));
        expect(sequelize.transaction).not.toHaveBeenCalled();
      });

      it('records a duplicate as before when the running job downloaded the holder but its Videos row is missing', async () => {
        downloadRows.push({ id: 7, job_id: 'job-1', youtube_id: HOLDER_ID });
        expect(await resolve()).toBeNull();
        expect(conflicts.recordDuplicate).toHaveBeenCalledWith(expect.objectContaining({ youtubeId: VIDEO_ID, duplicateOf: HOLDER_ID, downloaded: true }));
        expect(sequelize.transaction).not.toHaveBeenCalled();
      });

      it('keeps an upload-year title episode\'s claim a duplicate', async () => {
        const yearShow = show(3, [pattern(33, { seasonSource: 'year', episodeSource: 'title' })]);
        store.listTitleShows.mockResolvedValue([yearShow]);
        matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.PENDING, patternKey: 'p33', season: null, episode: 20 }));
        VideoClassification.findAll.mockResolvedValue([holderRow({ season: 2020, pattern_id: 33 })]);
        expect(await resolve()).toBeNull();
        expect(conflicts.recordDuplicate).toHaveBeenCalledWith(expect.objectContaining({ youtubeId: VIDEO_ID, downloaded: true }));
        expect(sequelize.transaction).not.toHaveBeenCalled();
      });

      it('numbers again once when the number is taken meanwhile, ending a duplicate of the new holder', async () => {
        VideoClassification.create
          .mockRejectedValueOnce(Object.assign(new Error('dup'), { name: 'SequelizeUniqueConstraintError' }))
          .mockImplementation(async (values) => values);
        VideoClassification.findAll
          .mockResolvedValueOnce([holderRow()])
          .mockResolvedValueOnce([holderRow({ youtube_id: 'racer000001' })]);
        Video.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ filePath: '/x.mp4', audioFilePath: null });

        expect(await resolve()).toBeNull();
        expect(conflicts.recordDuplicate).toHaveBeenCalledWith(expect.objectContaining({ youtubeId: VIDEO_ID, duplicateOf: 'racer000001', downloaded: true }));
      });

      it('rejects when the number is taken again on the second try', async () => {
        VideoClassification.create.mockRejectedValue(Object.assign(new Error('dup'), { name: 'SequelizeUniqueConstraintError' }));
        await expect(resolve()).rejects.toMatchObject({ name: 'SequelizeUniqueConstraintError' });
        expect(VideoClassification.create).toHaveBeenCalledTimes(2);
      });
    });

    // Both copies in one job, each Videos row write failed (the post-processor
    // only logs it): the running job's download rows still tell, in either order.
    describe('both copies in one job without their Videos rows', () => {
      let claims;

      const resolveFor = (youtubeId) => {
        downloadRows.push({ id: downloadRows.length + 1, job_id: 'job-1', youtube_id: youtubeId });
        return assigner.resolveTitlePlacement({ youtubeId, info: { ...INFO, id: youtubeId }, ownerChannelId: CHANNEL_ID });
      };
      const holdersOfTheNumber = () => [...rows.values()].filter((row) => row.status === 'assigned' && row.season === 1 && row.episode === 20)
        .map((row) => row.youtube_id);

      beforeEach(() => {
        const updatable = (row) => Object.assign(row, { update: jest.fn(async (values) => Object.assign(row, values)) });
        rows.set(HOLDER_ID, updatable(holderRow()));
        rows.set(VIDEO_ID, updatable(storedDuplicate()));
        claims = new Map([[VIDEO_ID, { showId: 3, season: 1, episode: 20, duplicateOf: HOLDER_ID }]]);
        conflicts.duplicateClaimOf.mockImplementation(async (id) => claims.get(id) || null);
        conflicts.recordDuplicate.mockImplementation(async ({ youtubeId, showId, season, episode, duplicateOf }) => {
          claims.set(youtubeId, { showId, season, episode, duplicateOf });
        });
        conflicts.release.mockImplementation(async (id) => { claims.delete(id); });
        VideoClassification.update.mockImplementation(async (values, { where }) => {
          const row = rows.get(where.youtube_id);
          if (!row || row.status !== where.status || row.season !== where.season || row.episode !== where.episode) return [0];
          Object.assign(row, values);
          return [1];
        });
      });

      it('keeps the holder\'s number when the holder finished first', async () => {
        expect((await resolveFor(HOLDER_ID)).assignment).toMatchObject({ season: 1, episode: 20 });
        expect(await resolveFor(VIDEO_ID)).toBeNull();
        expect(holdersOfTheNumber()).toEqual([HOLDER_ID]);
        expect(sequelize.transaction).not.toHaveBeenCalled();
      });

      it('leaves the old holder a duplicate when the duplicate finished first and took the number', async () => {
        expect((await resolveFor(VIDEO_ID)).assignment).toMatchObject({ season: 1, episode: 20 });
        expect(await resolveFor(HOLDER_ID)).toBeNull();
        expect(holdersOfTheNumber()).toEqual([VIDEO_ID]);
        expect(rows.get(HOLDER_ID)).toMatchObject({ status: 'duplicate', season: null, episode: null });
        expect(sequelize.transaction).toHaveBeenCalledTimes(1);
      });
    });

    it('reads nothing more for a download that is no duplicate', async () => {
      matcher.matchVideos.mockResolvedValue(match({ kind: MATCH_KIND.NUMBERED, season: 1, episode: 20 }));
      VideoClassification.findAll.mockResolvedValue([]);
      await resolve();
      expect(VideoClassification.findByPk).toHaveBeenCalledTimes(1);
      expect(Video.findOne).not.toHaveBeenCalled();
      expect(JobVideoDownload.findOne).not.toHaveBeenCalled();
      expect(conflicts.duplicateClaimOf).not.toHaveBeenCalled();
      expect(sequelize.transaction).not.toHaveBeenCalled();
    });
  });
});
