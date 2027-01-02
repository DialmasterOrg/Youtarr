jest.mock('../../../models/videoclassification', () => ({
  update: jest.fn(), findByPk: jest.fn(), create: jest.fn(), destroy: jest.fn(),
}));
jest.mock('../titleShowStore', () => ({ saveDefinitions: jest.fn(), raiseHighWater: jest.fn() }));
jest.mock('../episodeConflicts', () => ({
  recordDuplicate: jest.fn(), release: jest.fn(), clearErrorsForChannel: jest.fn(), duplicateIdsForChannel: jest.fn(),
}));

const CHANNEL_ID = 'UCDrqiuwNRbEahL1UEB0hkKQ';
const channel = { channel_id: CHANNEL_ID };

// By default a video only listed: no Videos row (videoId null).
function entry(youtubeId, before, after, extra = {}) {
  return { youtubeId, title: `Video ${youtubeId}`, downloaded: false, videoId: null, before, after, moves: false, ...extra };
}

function titleRow(episode, extra = {}) {
  return {
    showKey: 'new:0', status: 'assigned', season: 1, episode, source: 'title', patternKey: 'new:0#0',
    episodeTitle: `Ep ${episode}`, titleOptOut: false, keep: false, ...extra,
  };
}

function plan(entries, extra = {}) {
  return { entries, duplicates: [], highWater: new Map(), ...extra };
}

describe('titleRowWriter.applyPlan', () => {
  let writer;
  let VideoClassification;
  let store;
  let conflicts;
  let rows;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    VideoClassification = require('../../../models/videoclassification');
    store = require('../titleShowStore');
    conflicts = require('../episodeConflicts');
    writer = require('../titleRowWriter');
    rows = new Map();
    store.saveDefinitions.mockResolvedValue({
      showIds: new Map([['new:0', 9], ['title:3', 3]]),
      patternIds: new Map([['new:0#0', 90], ['title:3#0', 30]]),
    });
    VideoClassification.findByPk.mockImplementation(async (id) => rows.get(id) || null);
    conflicts.duplicateIdsForChannel.mockResolvedValue(new Set());
    VideoClassification.update.mockResolvedValue([1]);
    VideoClassification.destroy.mockResolvedValue(1);
  });

  // The guarded write of one row (not the pass that frees numbers).
  const rowWrite = (youtubeId) => VideoClassification.update.mock.calls
    .find(([, options]) => options.where.youtube_id === youtubeId && options.where.status !== undefined);

  const apply = (planned, highWaterBefore = new Map()) => writer.applyPlan({ channel, drafts: [], plan: planned, highWaterBefore, transaction: 't' });

  it('saves the definitions in the transaction', async () => {
    await apply(plan([]));
    expect(store.saveDefinitions).toHaveBeenCalledWith({ channelId: CHANNEL_ID, drafts: [], transaction: 't' });
  });

  it('creates a row for a newly classified video with its show, pattern and stem', async () => {
    await apply(plan([entry('abcdefghijk', null, titleRow(20))]));
    expect(VideoClassification.create).toHaveBeenCalledWith({
      youtube_id: 'abcdefghijk', channel_id: CHANNEL_ID, show_id: 9, status: 'assigned', season: 1, episode: 20,
      source: 'title', timestamp_source: null, pattern_id: 90, episode_title: 'Ep 20',
      file_stem: 'S01E20 - Ep 20 [abcdefghijk]', title_opt_out: false,
    }, { transaction: 't' });
  });

  it('falls back to the video title for the episode title', async () => {
    await apply(plan([entry('abcdefghijk', null, titleRow(20, { episodeTitle: null }))]));
    expect(VideoClassification.create.mock.calls[0][0]).toMatchObject({ episode_title: 'Video abcdefghijk', file_stem: 'S01E20 - Video abcdefghijk [abcdefghijk]' });
  });

  it('writes a row waiting for an upload-time number without a number or stem', async () => {
    await apply(plan([entry('abcdefghijk', null, titleRow(null, { status: 'pending_number', season: null, titleEpisode: 5 }))]));
    expect(VideoClassification.create.mock.calls[0][0]).toMatchObject({ status: 'pending_number', season: null, episode: null, file_stem: null });
  });

  it('frees the numbers of changing rows before writing any', async () => {
    const before = { ...titleRow(2, { showKey: 'title:3' }), showId: 3, fileStem: 'S01E02 - x [aaaaaaaaaaa]' };
    await apply(plan([entry('aaaaaaaaaaa', before, titleRow(3, { showKey: 'title:3', patternKey: 'title:3#0' }))]));
    expect(VideoClassification.update.mock.calls[0]).toEqual([
      { season: null, episode: null },
      { where: { youtube_id: ['aaaaaaaaaaa'] }, transaction: 't' },
    ]);
    expect(rowWrite('aaaaaaaaaaa')[0]).toMatchObject({ season: 1, episode: 3 });
  });

  it('writes a changed row only while it is still as planned', async () => {
    const before = { ...titleRow(null, { status: 'pending_number', season: null, showKey: 'title:3' }), showId: 3 };
    await apply(plan([entry('aaaaaaaaaaa', before, titleRow(4, { showKey: 'title:3', patternKey: 'title:3#0' }))]));
    expect(rowWrite('aaaaaaaaaaa')[1]).toEqual({
      where: { youtube_id: 'aaaaaaaaaaa', status: 'pending_number', show_id: 3, season: null, episode: null }, transaction: 't',
    });
  });

  it('refuses to overwrite a row another writer changed since the plan', async () => {
    const before = { ...titleRow(null, { status: 'pending_number', season: null, showKey: 'title:3' }), showId: 3 };
    VideoClassification.update.mockResolvedValue([0]);
    await expect(apply(plan([entry('aaaaaaaaaaa', before, titleRow(4, { showKey: 'title:3', patternKey: 'title:3#0' }))])))
      .rejects.toMatchObject({ code: 'ROW_CHANGED' });
  });

  it('refuses to delete a row another writer changed since the plan', async () => {
    const before = { ...titleRow(null, { status: 'pending_number', season: null, showKey: 'title:3' }), showId: 3 };
    VideoClassification.destroy.mockResolvedValue(0);
    await expect(apply(plan([entry('aaaaaaaaaaa', before, null)]))).rejects.toMatchObject({ code: 'ROW_CHANGED' });
  });

  it('tells a row-changed error apart from other errors', async () => {
    const before = { ...titleRow(null, { status: 'pending_number', season: null, showKey: 'title:3' }), showId: 3 };
    VideoClassification.destroy.mockResolvedValue(0);
    const err = await apply(plan([entry('aaaaaaaaaaa', before, null)])).catch((caught) => caught);
    expect([writer.isRowChangedError(err), writer.isRowChangedError(new Error('x')), writer.isRowChangedError(null)])
      .toEqual([true, false, false]);
  });

  it('keeps the stem of a row whose show and number stay', async () => {
    const before = { ...titleRow(2, { showKey: 'title:3' }), showId: 3, fileStem: 'S01E02 - Old title [aaaaaaaaaaa]' };
    await apply(plan([entry('aaaaaaaaaaa', before, titleRow(2, { showKey: 'title:3', patternKey: 'title:3#0', episodeTitle: 'New title' }))]));
    expect(rowWrite('aaaaaaaaaaa')[0]).toMatchObject({ file_stem: 'S01E02 - Old title [aaaaaaaaaaa]', pattern_id: 30 });
  });

  it('points a kept row at its pattern\'s new id', async () => {
    const before = { ...titleRow(2, { showKey: 'title:3', patternKey: 'title:3#0' }), showId: 3, fileStem: 's' };
    await apply(plan([entry('aaaaaaaaaaa', before, { ...titleRow(2, { showKey: 'title:3', patternKey: 'title:3#0' }), keep: true })]));
    expect(VideoClassification.update).toHaveBeenCalledWith({ pattern_id: 30 }, { where: { youtube_id: ['aaaaaaaaaaa'] }, transaction: 't' });
  });

  // A pattern without {title}: the stored episode title is the video title.
  const untitled = (youtubeId, patternId) => ({
    ...titleRow(20, { showKey: 'title:3', patternKey: 'title:3#0', episodeTitle: 'Video ' + youtubeId }),
    showId: 3, patternId, timestampSource: null, fileStem: `S01E20 - Video ${youtubeId} [${youtubeId}]`,
  });
  const untitledAfter = () => titleRow(20, { showKey: 'title:3', patternKey: 'title:3#0', episodeTitle: null });

  it('skips a row whose stored values already are the planned ones', async () => {
    await apply(plan([entry('aaaaaaaaaaa', untitled('aaaaaaaaaaa', 30), untitledAfter())]));
    expect(VideoClassification.update).not.toHaveBeenCalled();
  });

  it('moves rows whose only change is their pattern in one statement per pattern', async () => {
    await apply(plan([
      entry('aaaaaaaaaaa', untitled('aaaaaaaaaaa', 99), untitledAfter()),
      entry('bbbbbbbbbbb', untitled('bbbbbbbbbbb', 99), untitledAfter()),
    ]));
    expect(VideoClassification.update.mock.calls).toEqual([
      [{ pattern_id: 30 }, { where: { youtube_id: ['aaaaaaaaaaa', 'bbbbbbbbbbb'] }, transaction: 't' }],
    ]);
  });

  it('keeps the time source of a row whose number stays', async () => {
    const channelRow = {
      showKey: 'channel:UC1', showKind: 'channel', showId: 5, status: 'assigned', season: 2024, episode: 3151200, source: 'date',
      titleOptOut: true, patternKey: null, patternId: null, episodeTitle: 'x', fileStem: 'S2024E03151200 - x [aaaaaaaaaaa]', timestampSource: 'timestamp',
    };
    await apply(plan([entry('aaaaaaaaaaa', channelRow, { ...channelRow, titleOptOut: false, keep: true })]));
    expect(rowWrite('aaaaaaaaaaa')[0]).toMatchObject({ timestamp_source: 'timestamp', title_opt_out: false });
  });

  it('leaves a kept row whose pattern kept its id alone', async () => {
    const before = { ...titleRow(2, { showKey: 'title:3', patternKey: 'title:3#0' }), showId: 3, patternId: 30, fileStem: 's' };
    await apply(plan([entry('aaaaaaaaaaa', before, { ...titleRow(2, { showKey: 'title:3', patternKey: 'title:3#0' }), keep: true })]));
    expect(VideoClassification.update).not.toHaveBeenCalled();
  });

  // The rows a downloaded copy leaves when it takes the number from a holder
  // that is not downloaded (titleEpisodeAssigner): the next plan writes none.
  it('rewrites no row after a downloaded copy took the number from its holder', async () => {
    const { planNumbers } = jest.requireActual('../titleNumbering');
    const { MATCH_KIND } = jest.requireActual('../titleMatcher');
    const common = { showKey: 'title:3', showId: 3, showKind: 'title', showActive: true, source: 'title', patternKey: 'title:3#0', patternId: 30,
      episodeTitle: 'Ep 20', timestampSource: null, titleOptOut: false };
    const stored = new Map([
      ['dlCopy00001', { ...common, status: 'assigned', season: 1, episode: 20, fileStem: 'S01E20 - Ep 20 [dlCopy00001]' }],
      ['holder00001', { ...common, status: 'duplicate', season: null, episode: null, fileStem: null }],
    ]);
    const claim = { showKey: 'title:3', patternKey: 'title:3#0', kind: MATCH_KIND.NUMBERED, season: 1, episode: 20, episodeTitle: 'Ep 20', reason: null };
    const videos = [
      { youtubeId: 'holder00001', publishedAtMs: 1, available: true, downloaded: false },
      { youtubeId: 'dlCopy00001', publishedAtMs: 5, available: true, downloaded: true },
    ];
    const numbers = planNumbers({ videos, matches: new Map(videos.map(({ youtubeId }) => [youtubeId, claim])), stored, highWater: new Map() });
    conflicts.duplicateIdsForChannel.mockResolvedValue(new Set(['holder00001']));

    await apply(plan(
      videos.map(({ youtubeId, downloaded }) => entry(youtubeId, stored.get(youtubeId), numbers.rows.get(youtubeId), { downloaded, videoId: downloaded ? 1 : null })),
      { duplicates: numbers.duplicates }
    ));

    expect([VideoClassification.update, VideoClassification.create, VideoClassification.destroy].map((fn) => fn.mock.calls.length))
      .toEqual([0, 0, 0]);
    expect(conflicts.recordDuplicate).toHaveBeenCalledWith(expect.objectContaining({
      youtubeId: 'holder00001', season: 1, episode: 20, duplicateOf: 'dlCopy00001', downloaded: false,
    }));
    expect(conflicts.release).not.toHaveBeenCalled();
  });

  it('uses the stored definitions without saving them again', async () => {
    const definitions = { showIds: new Map([['title:3', 3]]), patternIds: new Map([['title:3#0', 30]]) };
    await writer.applyPlan({ channel, drafts: [], plan: plan([]), highWaterBefore: new Map(), transaction: 't', definitions });
    expect(store.saveDefinitions).not.toHaveBeenCalled();
  });

  it('leaves a kept channel-show row alone', async () => {
    const before = { showKey: 'channel:UC1', showKind: 'channel', showId: 5, status: 'assigned', season: 2024, episode: 1, source: 'date', fileStem: 's' };
    await apply(plan([entry('aaaaaaaaaaa', before, { ...before, keep: true })]));
    expect([VideoClassification.update, VideoClassification.create, VideoClassification.destroy].map((fn) => fn.mock.calls.length))
      .toEqual([0, 0, 0]);
  });

  it('deletes the released row of a video with no Videos row', async () => {
    const before = { ...titleRow(2, { showKey: 'title:3' }), showId: 3 };
    await apply(plan([entry('aaaaaaaaaaa', before, null)]));
    expect(VideoClassification.destroy).toHaveBeenCalledWith({
      where: { youtube_id: 'aaaaaaaaaaa', status: 'assigned', show_id: 3 }, transaction: 't',
    });
  });

  // M1: the row is all that makes a VEVO or Topic upload the channel's, so the
  // row of a video with a Videos row (present, or flagged missing) is kept,
  // numberless, for its next move to number it in the channel's own show.
  describe('a video with a Videos row leaving its title show', () => {
    const numberedBefore = () => ({
      ...titleRow(2, { showKey: 'title:3', patternKey: 'title:3#0' }), showId: 3, patternId: 30, fileStem: 'S01E02 - Ep 2 [aaaaaaaaaaa]',
      timestampSource: 'timestamp',
    });
    const released = () => ({
      showKey: 'title:3', showId: 3, showKind: 'title', status: 'released', season: null, episode: null, source: null,
      patternKey: null, patternId: null, episodeTitle: 'Ep 2', fileStem: null, timestampSource: null, titleOptOut: false,
    });

    it('keeps its row, released and cleared, in the show it left', async () => {
      await apply(plan([entry('aaaaaaaaaaa', numberedBefore(), null, { downloaded: true, videoId: 7 })]));
      expect(VideoClassification.destroy).not.toHaveBeenCalled();
      expect(VideoClassification.update.mock.calls[0]).toEqual([
        { season: null, episode: null },
        { where: { youtube_id: ['aaaaaaaaaaa'] }, transaction: 't' },
      ]);
      expect(rowWrite('aaaaaaaaaaa')).toEqual([{
        channel_id: CHANNEL_ID, show_id: 3, status: 'released', season: null, episode: null, source: null, timestamp_source: null,
        pattern_id: null, episode_title: 'Ep 2', file_stem: null, title_opt_out: false,
      }, { where: { youtube_id: 'aaaaaaaaaaa', status: 'assigned', show_id: 3 }, transaction: 't' }]);
    });

    // An unmounted share flags it missing; a rescan that finds it again needs the row.
    it('keeps the row of a video whose Videos row is flagged missing', async () => {
      await apply(plan([entry('aaaaaaaaaaa', numberedBefore(), null, { downloaded: false, videoId: 7 })]));
      expect([VideoClassification.destroy.mock.calls.length, rowWrite('aaaaaaaaaaa')[0].status]).toEqual([0, 'released']);
    });

    it('refuses to release a row another writer changed since the plan', async () => {
      VideoClassification.update.mockResolvedValue([0]);
      await expect(apply(plan([entry('aaaaaaaaaaa', numberedBefore(), null, { downloaded: true, videoId: 7 })])))
        .rejects.toMatchObject({ code: 'ROW_CHANGED' });
    });

    it('writes nothing for a row already released', async () => {
      await apply(plan([
        entry('aaaaaaaaaaa', released(), null, { downloaded: true, videoId: 7 }),
        entry('bbbbbbbbbbb', released(), { ...released(), keep: true }, { downloaded: true, videoId: 8 }),
      ]));
      expect([VideoClassification.update, VideoClassification.create, VideoClassification.destroy].map((fn) => fn.mock.calls.length))
        .toEqual([0, 0, 0]);
    });
  });

  it('writes an opted-out row without a number', async () => {
    await apply(plan([entry('aaaaaaaaaaa', null, titleRow(null, { status: 'opted_out', season: null, source: null, titleOptOut: true }))]));
    expect(VideoClassification.create.mock.calls[0][0]).toMatchObject({ status: 'opted_out', season: null, episode: null, file_stem: null, title_opt_out: true });
  });

  it('records duplicates against the saved show', async () => {
    await apply(plan(
      [entry('dup', null, titleRow(null, { status: 'duplicate', season: null }), { downloaded: true })],
      { duplicates: [{ youtubeId: 'dup', showKey: 'new:0', season: 1, episode: 20, duplicateOf: 'win' }] }
    ));
    expect(conflicts.recordDuplicate).toHaveBeenCalledWith({
      youtubeId: 'dup', channelId: CHANNEL_ID, showId: 9, season: 1, episode: 20, duplicateOf: 'win', downloaded: true, transaction: 't',
    });
  });

  it('releases the conflict of a video that is no longer a duplicate', async () => {
    const before = { ...titleRow(null, { status: 'duplicate', season: null, showKey: 'title:3' }), showId: 3 };
    rows.set('dupdupdup01', { update: jest.fn() });
    conflicts.duplicateIdsForChannel.mockResolvedValue(new Set(['dupdupdup01']));
    await apply(plan([entry('dupdupdup01', before, titleRow(20, { showKey: 'title:3', patternKey: 'title:3#0' }))]));
    expect(conflicts.release).toHaveBeenCalledWith('dupdupdup01', { transaction: 't' });
  });

  it('releases the conflict of a channel-show episode that no longer loses a title claim', async () => {
    const channelRow = { showKey: 'channel:UC1', showKind: 'channel', status: 'assigned', season: 2024, episode: 3151200, source: 'date', titleOptOut: false, keep: true };
    conflicts.duplicateIdsForChannel.mockResolvedValue(new Set(['episode0001']));
    await apply(plan([entry('episode0001', channelRow, channelRow)]));
    expect(conflicts.release).toHaveBeenCalledWith('episode0001', { transaction: 't' });
  });

  it('keeps the conflict of a channel-show episode that still loses a title claim', async () => {
    const channelRow = { showKey: 'channel:UC1', showKind: 'channel', status: 'assigned', season: 2024, episode: 3151200, source: 'date', titleOptOut: false, keep: true };
    conflicts.duplicateIdsForChannel.mockResolvedValue(new Set(['episode0001']));
    await apply(plan(
      [entry('episode0001', channelRow, channelRow)],
      { duplicates: [{ youtubeId: 'episode0001', showKey: 'new:0', season: 1, episode: 20, duplicateOf: 'win' }] }
    ));
    expect(conflicts.release).not.toHaveBeenCalled();
  });

  it('keeps the conflict of a downloaded duplicate whose verdict the plan kept', async () => {
    const before = { ...titleRow(null, { status: 'duplicate', season: null, showKey: 'title:3' }), showId: 3 };
    conflicts.duplicateIdsForChannel.mockResolvedValue(new Set(['keptdup0001']));
    await apply(plan([entry('keptdup0001', before, { ...before, keep: true }, { downloaded: true })]));
    expect(conflicts.release).not.toHaveBeenCalled();
  });

  it('leaves the conflicts of videos a listing refresh did not classify', async () => {
    const before = { ...titleRow(null, { status: 'duplicate', season: null, showKey: 'title:3' }), showId: 3 };
    conflicts.duplicateIdsForChannel.mockResolvedValue(new Set(['frozen00001']));
    await apply(plan([entry('frozen00001', before, { ...before, keep: true }, { classified: false })]));
    expect(conflicts.release).not.toHaveBeenCalled();
  });

  it('clears the channel\'s classification errors once its titles classified', async () => {
    await apply(plan([]));
    expect(conflicts.clearErrorsForChannel).toHaveBeenCalledWith(CHANNEL_ID, { transaction: 't', youtubeIds: null });
  });

  // A listing refresh classifies only its new videos: an error recorded at
  // download for another video stays until that title is checked again.
  it('clears only the errors of the videos it is told were classified', async () => {
    await writer.applyPlan({ channel, drafts: [], plan: plan([]), highWaterBefore: new Map(), transaction: 't', clearErrorsOf: ['abcdefghijk'] });
    expect(conflicts.clearErrorsForChannel).toHaveBeenCalledWith(CHANNEL_ID, { transaction: 't', youtubeIds: ['abcdefghijk'] });
  });

  it('raises the high-water marks of seasons that allocated order numbers', async () => {
    await apply(plan([], { highWater: new Map([['new:0|0', 4], ['title:3|1', 2]]) }), new Map([['title:3|1', 2]]));
    expect(store.raiseHighWater.mock.calls).toEqual([[9, 0, 4, { transaction: 't' }]]);
  });
});
