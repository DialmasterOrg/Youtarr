jest.mock('../../../models/videoclassification', () => ({ findByPk: jest.fn(), findAll: jest.fn(), create: jest.fn() }));
jest.mock('../../../models/tvshow', () => ({ findByPk: jest.fn() }));
jest.mock('../titleShowStore', () => ({ listTitleShows: jest.fn(), highWaterMarks: jest.fn(), raiseHighWater: jest.fn() }));
jest.mock('../titleMatcher', () => ({ ...jest.requireActual('../titleMatcher'), matchVideos: jest.fn() }));
jest.mock('../episodeConflicts', () => ({ recordDuplicate: jest.fn(), recordError: jest.fn() }));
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
});
