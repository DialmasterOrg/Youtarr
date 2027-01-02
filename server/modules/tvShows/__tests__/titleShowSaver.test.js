jest.mock('../../../db', () => ({ sequelize: { transaction: jest.fn(async (fn) => fn('t')) } }));
jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock('../../configModule', () => ({ directoryPath: '/d' }));
jest.mock('../channelFolders', () => ({ channelTvFolder: jest.fn(() => 'TV Shows') }));
jest.mock('../titleShowDrafts', () => {
  const actual = jest.requireActual('../titleShowDrafts');
  return { ...actual, normalizeDrafts: jest.fn(actual.normalizeDrafts), assertDraftsCompile: jest.fn() };
});
jest.mock('../titleShowStore', () => ({
  assertOwnShows: jest.fn(),
  folderNamesOf: jest.fn(async () => new Map()),
  assertFolderNamesFree: jest.fn(),
  highWaterMarks: jest.fn(async () => new Map()),
  listTitleShows: jest.fn(async () => []),
  toDraft: jest.fn((show) => ({
    id: show.id,
    name: show.name,
    folderName: show.folderName,
    patterns: show.patterns.map(({ text, kind, seasonSource, seasonFixed, episodeSource }) => ({
      text, kind, seasonSource, seasonFixed, episodeSource,
    })),
  })),
}));
jest.mock('../titlePlanner', () => ({ planChannel: jest.fn() }));
jest.mock('../titleRowWriter', () => ({
  applyPlan: jest.fn(),
  isRowChangedError: jest.fn((err) => Boolean(err) && err.code === 'ROW_CHANGED'),
}));
jest.mock('../archiveSuppressor', () => ({ flush: jest.fn() }));
jest.mock('../../reorganize/reorganizeLock', () => ({ assertChannelFree: jest.fn(), coversChannel: jest.fn(() => false) }));

const CHANNEL_ID = 'UCDrqiuwNRbEahL1UEB0hkKQ';
const NOT_A_TV_CHANNEL_MESSAGE = 'Shows need this channel to be a TV show. Switch it in Channel Settings > TV Show first.';
const MOVE_MESSAGE = 'Downloaded videos of this channel move with this change. Review the move first.';
const CHANGED_MESSAGE = 'The shows changed while this was being saved. Try again.';
const DUPLICATE_EPISODE_MESSAGE = 'Two videos can\'t be given the same episode.';
const channel = { channel_id: CHANNEL_ID, title: 'BEYBLADE Official', sub_folder: 'TV Shows' };
const rawShows = [{
  name: 'Beyblade',
  patterns: [{ text: 'BEYBLADE EN Episode {episode}: {title}', kind: 'simple', seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title' }],
}];

const NOT_AN_EPISODE_MESSAGE = 'Only an episode of one of this channel\'s shows can be marked "Not an episode".';
const showThree = [{ ...rawShows[0], id: 3 }];
const optOut = [{ youtubeId: 'abcdefghijk', notAnEpisode: true }];

function plan(requiresReorganize, stored = new Map()) {
  return { requiresReorganize, entries: [], duplicates: [], highWater: new Map(), storedShows: new Map(), stored };
}

// A stored row of the video abcdefghijk.
function storedAs(row) {
  return new Map([['abcdefghijk', { showActive: true, status: 'assigned', titleOptOut: false, ...row }]]);
}

const inShowThree = () => storedAs({ showKey: 'title:3', showKind: 'title' });

function rowChanged() {
  return Object.assign(new Error('The episode row of abcdefghijk changed while the shows were saved'), { code: 'ROW_CHANGED' });
}

function uniqueError() {
  return Object.assign(new Error('dup'), { name: 'SequelizeUniqueConstraintError' });
}

describe('titleShowSaver', () => {
  let saver;
  let planner;
  let writer;
  let suppressor;
  let lock;
  let store;
  let drafts;
  let channelFolders;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    planner = require('../titlePlanner');
    writer = require('../titleRowWriter');
    suppressor = require('../archiveSuppressor');
    lock = require('../../reorganize/reorganizeLock');
    store = require('../titleShowStore');
    drafts = require('../titleShowDrafts');
    channelFolders = require('../channelFolders');
    saver = require('../titleShowSaver');
  });

  describe('assertTvChannel', () => {
    it('answers the channel\'s TV shows folder', () => {
      expect(saver.assertTvChannel(channel)).toBe('TV Shows');
    });

    it('refuses a channel that is not a TV show with the 409 the saves use', () => {
      channelFolders.channelTvFolder.mockReturnValue(null);
      expect(() => saver.assertTvChannel({ ...channel, sub_folder: 'Kids' })).toThrow(expect.objectContaining({
        status: 409, code: 'NOT_A_TV_CHANNEL', message: NOT_A_TV_CHANNEL_MESSAGE,
      }));
    });
  });

  describe('prepare', () => {
    it('gives every show the channel\'s TV shows folder', async () => {
      planner.planChannel.mockResolvedValue(plan(false));
      const { drafts: normalized } = await saver.prepare({ channel, rawShows });
      expect([normalized[0].libraryFolder, drafts.normalizeDrafts.mock.calls[0][1].libraryFolder]).toEqual(['TV Shows', 'TV Shows']);
    });

    describe('folder names', () => {
      it('plans a new show in a folder that starts with the channel\'s name (what the preview answers)', async () => {
        planner.planChannel.mockResolvedValue(plan(false));
        await saver.prepare({ channel, rawShows });
        expect(planner.planChannel.mock.calls[0][0].drafts[0].folderName).toBe('BEYBLADE Official - Beyblade');
      });

      it.each([
        [{ title: null, uploader: 'Beyblade Uploads', folder_name: 'BB' }, 'Beyblade Uploads - Beyblade'],
        [{ title: null, uploader: null, folder_name: 'BB Folder' }, 'BB Folder - Beyblade'],
        [{ title: null, uploader: null, folder_name: null }, 'Beyblade'],
      ])('takes the channel\'s name as its own show carries it (%p)', async (names, expected) => {
        planner.planChannel.mockResolvedValue(plan(false));
        const { drafts: normalized } = await saver.prepare({ channel: { ...channel, ...names }, rawShows });
        expect(normalized[0].folderName).toBe(expected);
      });

      it.each([undefined, ''])('keeps an existing show\'s stored folder when its draft has no folder name (%p), so nothing moves', async (folderName) => {
        store.folderNamesOf.mockResolvedValue(new Map([[3, 'Beyblade Classic']]));
        planner.planChannel.mockResolvedValue(plan(false));
        await saver.prepare({ channel, rawShows: [{ ...showThree[0], folderName }] });
        expect(store.folderNamesOf).toHaveBeenCalledWith({ channelId: CHANNEL_ID, ids: [3] });
        expect(planner.planChannel.mock.calls[0][0].drafts[0].folderName).toBe('Beyblade Classic');
      });

      it('reads no stored folder for drafts that type theirs', async () => {
        planner.planChannel.mockResolvedValue(plan(false));
        await saver.prepare({ channel, rawShows: [{ ...showThree[0], folderName: 'Beyblade Classic' }] });
        expect(store.folderNamesOf).not.toHaveBeenCalled();
      });
    });

    it('refuses a channel that is not a TV show before reading its shows', async () => {
      channelFolders.channelTvFolder.mockReturnValue(null);
      await expect(saver.prepare({ channel: { ...channel, sub_folder: 'Kids' }, rawShows })).rejects.toMatchObject({
        status: 409, code: 'NOT_A_TV_CHANNEL', message: NOT_A_TV_CHANNEL_MESSAGE,
      });
      expect([drafts.normalizeDrafts, drafts.assertDraftsCompile, planner.planChannel].map((fn) => fn.mock.calls.length)).toEqual([0, 0, 0]);
    });

    it('plans the channel with the normalized drafts and overrides', async () => {
      planner.planChannel.mockResolvedValue(plan(false, inShowThree()));
      await saver.prepare({ channel, rawShows: showThree, rawOverrides: optOut });
      expect(planner.planChannel).toHaveBeenCalledWith({
        channel,
        drafts: [expect.objectContaining({ key: 'title:3' })],
        overrides: new Map([['abcdefghijk', { optOut: true }]]),
        downloadsDir: '/d',
      });
    });

    it('maps a return to automatic classification', async () => {
      planner.planChannel.mockResolvedValue(plan(false));
      await saver.prepare({ channel, rawShows, rawOverrides: [{ youtubeId: 'abcdefghijk', automatic: true }] });
      expect(planner.planChannel.mock.calls[0][0].overrides.get('abcdefghijk')).toEqual({ reset: true });
    });

    it('maps an assignment to a show of the drafts', async () => {
      planner.planChannel.mockResolvedValue(plan(false));
      await saver.prepare({
        channel,
        rawShows: [{ ...rawShows[0], id: 3 }],
        rawOverrides: [{ youtubeId: 'abcdefghijk', showId: 3, season: 1, episode: 49 }],
      });
      expect(planner.planChannel.mock.calls[0][0].overrides.get('abcdefghijk')).toEqual({ showKey: 'title:3', season: 1, episode: 49 });
    });

    it('refuses an assignment to a show the channel doesn\'t have', async () => {
      await expect(saver.prepare({ channel, rawShows, rawOverrides: [{ youtubeId: 'abcdefghijk', showId: 77, season: 1, episode: 2 }] }))
        .rejects.toMatchObject({ status: 400 });
    });

    it('accepts an assignment to an upload-year season', async () => {
      planner.planChannel.mockResolvedValue(plan(false));
      await saver.prepare({
        channel,
        rawShows: [{ ...rawShows[0], id: 3 }],
        rawOverrides: [{ youtubeId: 'abcdefghijk', showId: 3, season: 2024, episode: 5 }],
      });
      expect(planner.planChannel.mock.calls[0][0].overrides.get('abcdefghijk')).toEqual({ showKey: 'title:3', season: 2024, episode: 5 });
    });

    it('refuses a season between the title and year ranges', async () => {
      await expect(saver.prepare({
        channel, rawShows: [{ ...rawShows[0], id: 3 }], rawOverrides: [{ youtubeId: 'abcdefghijk', showId: 3, season: 200, episode: 5 }],
      })).rejects.toMatchObject({ status: 400, message: 'The season must be 0 to 199, or an upload year from 1928 to 2500.' });
    });

    it('refuses an episode number out of range', async () => {
      await expect(saver.prepare({
        channel, rawShows: [{ ...rawShows[0], id: 3 }], rawOverrides: [{ youtubeId: 'abcdefghijk', showId: 3, season: 1, episode: 0 }],
      })).rejects.toMatchObject({ status: 400 });
    });

    // The preview would otherwise let such a draft keep that show's folder.
    it('refuses a show the channel doesn\'t have before planning', async () => {
      store.assertOwnShows.mockRejectedValue(Object.assign(new Error('Show not found'), { status: 404 }));
      await expect(saver.prepare({ channel, rawShows: [{ ...rawShows[0], id: 9 }] })).rejects.toMatchObject({ status: 404 });
      expect(planner.planChannel).not.toHaveBeenCalled();
    });

    it('refuses an override for an invalid video id', async () => {
      await expect(saver.prepare({ channel, rawShows, rawOverrides: [{ youtubeId: '../x', notAnEpisode: true }] }))
        .rejects.toMatchObject({ status: 400 });
    });

    it('refuses two videos given the same episode before planning', async () => {
      await expect(saver.prepare({
        channel,
        rawShows: [{ ...rawShows[0], id: 3 }],
        rawOverrides: [
          { youtubeId: 'aaaaaaaaaaa', showId: 3, season: 1, episode: 5 },
          { youtubeId: 'bbbbbbbbbbb', showId: 3, season: 1, episode: 5 },
        ],
      })).rejects.toMatchObject({ status: 400, message: DUPLICATE_EPISODE_MESSAGE });
      expect(planner.planChannel).not.toHaveBeenCalled();
    });
  });

  describe('normalizeOverrides', () => {
    const showDrafts = [{ key: 'title:3' }, { key: 'title:4' }];
    const manual = (youtubeId, showId, season, episode) => ({ youtubeId, showId, season, episode });

    it('refuses two videos given the same show, season and episode', () => {
      expect(() => saver.normalizeOverrides([manual('aaaaaaaaaaa', 3, 1, 5), manual('bbbbbbbbbbb', 3, 1, 5)], showDrafts))
        .toThrow(expect.objectContaining({ status: 400, message: DUPLICATE_EPISODE_MESSAGE }));
    });

    it('accepts the same episode number in two seasons', () => {
      const overrides = saver.normalizeOverrides([manual('aaaaaaaaaaa', 3, 1, 5), manual('bbbbbbbbbbb', 3, 2, 5)], showDrafts);
      expect(overrides.size).toBe(2);
    });

    it('accepts the same season and episode in two shows', () => {
      const overrides = saver.normalizeOverrides([manual('aaaaaaaaaaa', 3, 1, 5), manual('bbbbbbbbbbb', 4, 1, 5)], showDrafts);
      expect(overrides.size).toBe(2);
    });

    it('never counts "Not an episode" or back to automatic as taking an episode', () => {
      const overrides = saver.normalizeOverrides([
        { youtubeId: 'aaaaaaaaaaa', notAnEpisode: true },
        { youtubeId: 'bbbbbbbbbbb', automatic: true },
        manual('ccccccccccc', 3, 1, 5),
      ], showDrafts);
      expect(overrides.size).toBe(3);
    });

    // Two overrides for one video: the later one replaces the earlier one.
    it('keeps only the last override given for a video', () => {
      const overrides = saver.normalizeOverrides([
        manual('aaaaaaaaaaa', 3, 1, 5),
        { youtubeId: 'aaaaaaaaaaa', notAnEpisode: true },
        manual('bbbbbbbbbbb', 3, 1, 5),
      ], showDrafts);
      expect([...overrides]).toEqual([
        ['aaaaaaaaaaa', { optOut: true }],
        ['bbbbbbbbbbb', { showKey: 'title:3', season: 1, episode: 5 }],
      ]);
    });

    it('accepts one video given the same episode twice', () => {
      const overrides = saver.normalizeOverrides([manual('aaaaaaaaaaa', 3, 1, 5), manual('aaaaaaaaaaa', 3, 1, 5)], showDrafts);
      expect([...overrides]).toEqual([['aaaaaaaaaaa', { showKey: 'title:3', season: 1, episode: 5 }]]);
    });
  });

  describe('save', () => {
    it('refuses a channel saved as Videos without matching titles or writing anything', async () => {
      channelFolders.channelTvFolder.mockReturnValue(null);
      await expect(saver.save({ channel: { ...channel, sub_folder: 'Kids' }, rawShows })).rejects.toMatchObject({
        status: 409, code: 'NOT_A_TV_CHANNEL', message: NOT_A_TV_CHANNEL_MESSAGE,
      });
      expect([drafts.normalizeDrafts, drafts.assertDraftsCompile, planner.planChannel, writer.applyPlan]
        .map((fn) => fn.mock.calls.length)).toEqual([0, 0, 0, 0]);
    });

    it('asks for the move review when downloaded videos would move, and writes nothing', async () => {
      planner.planChannel.mockResolvedValue(plan(true));
      await expect(saver.save({ channel, rawShows })).rejects.toMatchObject({
        status: 409,
        code: 'REORGANIZE_REQUIRED',
        message: MOVE_MESSAGE,
        change: { kind: 'titleShows', channelId: CHANNEL_ID, shows: rawShows, overrides: [] },
      });
      expect([writer.applyPlan, suppressor.flush].map((fn) => fn.mock.calls.length)).toEqual([0, 0]);
    });

    it('names the overrides in the change it asks to review', async () => {
      planner.planChannel.mockResolvedValue(plan(true, inShowThree()));
      await expect(saver.save({ channel, rawShows: showThree, rawOverrides: optOut })).rejects.toMatchObject({
        change: { kind: 'titleShows', channelId: CHANNEL_ID, shows: showThree, overrides: optOut },
      });
    });

    it('refuses when a move of the channel starts while it plans, and writes nothing', async () => {
      planner.planChannel.mockResolvedValue(plan(false));
      lock.assertChannelFree
        .mockImplementationOnce(() => {})
        .mockImplementationOnce(() => { throw Object.assign(new Error('busy'), { status: 409 }); });
      await expect(saver.save({ channel, rawShows })).rejects.toMatchObject({ status: 409, message: 'busy' });
      expect([planner.planChannel.mock.calls.length, writer.applyPlan.mock.calls.length, suppressor.flush.mock.calls.length])
        .toEqual([1, 0, 0]);
    });

    it('writes the plan and then the archive changes when nothing moves', async () => {
      planner.planChannel.mockResolvedValue(plan(false));
      await saver.save({ channel, rawShows });
      expect(writer.applyPlan).toHaveBeenCalledWith(expect.objectContaining({ channel, transaction: 't' }));
      expect(suppressor.flush.mock.invocationCallOrder[0]).toBeGreaterThan(writer.applyPlan.mock.invocationCallOrder[0]);
    });

    it('returns the plan it saved', async () => {
      const saved = plan(false);
      planner.planChannel.mockResolvedValue(saved);
      await expect(saver.save({ channel, rawShows })).resolves.toBe(saved);
    });

    it('plans again once when a download took a number meanwhile', async () => {
      planner.planChannel.mockResolvedValue(plan(false));
      writer.applyPlan.mockRejectedValueOnce(uniqueError());
      await saver.save({ channel, rawShows });
      expect(planner.planChannel).toHaveBeenCalledTimes(2);
    });

    it('plans again once when a download changed an episode row meanwhile', async () => {
      planner.planChannel.mockResolvedValue(plan(false));
      writer.applyPlan.mockRejectedValueOnce(rowChanged());
      await saver.save({ channel, rawShows });
      expect([planner.planChannel.mock.calls.length, writer.applyPlan.mock.calls.length]).toEqual([2, 2]);
    });

    it('refuses with a fixed sentence when the rows change again on the second try', async () => {
      planner.planChannel.mockResolvedValue(plan(false));
      writer.applyPlan.mockRejectedValueOnce(rowChanged()).mockRejectedValueOnce(rowChanged());
      const err = await saver.save({ channel, rawShows }).catch((caught) => caught);
      expect([err.status, err.message, planner.planChannel.mock.calls.length]).toEqual([409, CHANGED_MESSAGE, 2]);
    });

    it('passes a second unique-key failure on as it is', async () => {
      const second = uniqueError();
      planner.planChannel.mockResolvedValue(plan(false));
      writer.applyPlan.mockRejectedValueOnce(uniqueError()).mockRejectedValueOnce(second);
      await expect(saver.save({ channel, rawShows })).rejects.toBe(second);
    });

    it('asks for the move review when the second plan moves files', async () => {
      planner.planChannel.mockResolvedValueOnce(plan(false)).mockResolvedValueOnce(plan(true));
      writer.applyPlan.mockRejectedValueOnce(rowChanged());
      await expect(saver.save({ channel, rawShows })).rejects.toMatchObject({ status: 409, code: 'REORGANIZE_REQUIRED' });
    });

    it('refuses while a move covers the channel\'s files', async () => {
      lock.assertChannelFree.mockImplementation(() => { throw Object.assign(new Error('busy'), { status: 409 }); });
      await expect(saver.save({ channel, rawShows })).rejects.toMatchObject({ status: 409, message: 'busy' });
      expect(planner.planChannel).not.toHaveBeenCalled();
    });
  });

  describe('"Not an episode"', () => {
    const refused = { status: 400, message: NOT_AN_EPISODE_MESSAGE };

    it('refuses it for a downloaded episode of the channel\'s own show, and writes nothing', async () => {
      planner.planChannel.mockResolvedValue(plan(false, storedAs({ showKey: `channel:${CHANNEL_ID}`, showKind: 'channel' })));
      await expect(saver.save({ channel, rawShows: showThree, rawOverrides: optOut })).rejects.toMatchObject(refused);
      expect(writer.applyPlan).not.toHaveBeenCalled();
    });

    it('refuses it for a kept number of a removed show, and writes nothing', async () => {
      planner.planChannel.mockResolvedValue(plan(false, storedAs({ showKey: 'title:7', showKind: 'title', showActive: false, source: 'order' })));
      await expect(saver.save({ channel, rawShows: showThree, rawOverrides: optOut })).rejects.toMatchObject(refused);
      expect(writer.applyPlan).not.toHaveBeenCalled();
    });

    it('refuses it for a video already marked "Not an episode"', async () => {
      planner.planChannel.mockResolvedValue(plan(false, storedAs({ showKey: 'title:3', showKind: 'title', status: 'opted_out', titleOptOut: true })));
      await expect(saver.save({ channel, rawShows: showThree, rawOverrides: optOut })).rejects.toMatchObject(refused);
      expect(writer.applyPlan).not.toHaveBeenCalled();
    });

    // M1: a released row is kept only so the channel keeps the video.
    it('refuses it for a video released from a show, which is no show\'s episode yet', async () => {
      planner.planChannel.mockResolvedValue(plan(false, storedAs({ showKey: 'title:3', showKind: 'title', status: 'released' })));
      await expect(saver.save({ channel, rawShows: showThree, rawOverrides: optOut })).rejects.toMatchObject(refused);
      expect(writer.applyPlan).not.toHaveBeenCalled();
    });

    it('refuses it for a video in no show', async () => {
      planner.planChannel.mockResolvedValue(plan(false));
      await expect(saver.save({ channel, rawShows: showThree, rawOverrides: optOut })).rejects.toMatchObject(refused);
      expect(writer.applyPlan).not.toHaveBeenCalled();
    });

    it('saves it for an episode of one of the channel\'s shows', async () => {
      planner.planChannel.mockResolvedValue(plan(false, inShowThree()));
      await saver.save({ channel, rawShows: showThree, rawOverrides: optOut });
      expect(writer.applyPlan).toHaveBeenCalledTimes(1);
    });

    // The move hands overrides straight to saveForMove.
    it('refuses it on the move\'s save too', async () => {
      planner.planChannel.mockResolvedValue(plan(true, storedAs({ showKey: `channel:${CHANNEL_ID}`, showKind: 'channel' })));
      await expect(saver.saveForMove({ channel, rawShows: showThree, rawOverrides: optOut })).rejects.toMatchObject(refused);
      expect(writer.applyPlan).not.toHaveBeenCalled();
    });
  });

  describe('saveForMove', () => {
    it('writes a plan that moves files, without asking the lock', async () => {
      planner.planChannel.mockResolvedValue(plan(true, inShowThree()));
      await saver.saveForMove({ channel, rawShows: showThree, rawOverrides: optOut });
      expect(writer.applyPlan).toHaveBeenCalledWith(expect.objectContaining({ channel, transaction: 't' }));
      expect([suppressor.flush.mock.calls.length, lock.assertChannelFree.mock.calls.length]).toEqual([1, 0]);
    });

    it('refuses a channel that is not a TV show', async () => {
      channelFolders.channelTvFolder.mockReturnValue(null);
      await expect(saver.saveForMove({ channel, rawShows })).rejects.toMatchObject({ status: 409, code: 'NOT_A_TV_CHANNEL' });
      expect(writer.applyPlan).not.toHaveBeenCalled();
    });

    it('plans again once when a download changed an episode row meanwhile', async () => {
      planner.planChannel.mockResolvedValue(plan(true));
      writer.applyPlan.mockRejectedValueOnce(rowChanged());
      await saver.saveForMove({ channel, rawShows });
      expect(writer.applyPlan).toHaveBeenCalledTimes(2);
    });

    it('refuses with a fixed sentence when the rows change again on the second try', async () => {
      planner.planChannel.mockResolvedValue(plan(true));
      writer.applyPlan.mockRejectedValueOnce(rowChanged()).mockRejectedValueOnce(rowChanged());
      await expect(saver.saveForMove({ channel, rawShows })).rejects.toMatchObject({ status: 409, message: CHANGED_MESSAGE });
    });
  });

  describe('applyPrepared', () => {
    it('writes a prepared plan in a transaction and returns the saved show ids', async () => {
      writer.applyPlan.mockResolvedValue({ showIds: new Map([['new:0', 9]]), patternIds: new Map() });
      const result = await saver.applyPrepared({ channel, drafts: [], plan: plan(true) });
      expect([result.showIds.get('new:0'), writer.applyPlan.mock.calls[0][0].transaction]).toEqual([9, 't']);
      expect(suppressor.flush).toHaveBeenCalled();
    });

    it('hands the writer the high-water marks of the stored title shows', async () => {
      const marks = new Map([['title:3|1', 4]]);
      store.highWaterMarks.mockResolvedValue(marks);
      writer.applyPlan.mockResolvedValue({ showIds: new Map(), patternIds: new Map() });
      const planned = { ...plan(false), storedShows: new Map([['title:3', { id: 3, kind: 'title' }], ['channel:UC1', { id: 5, kind: 'channel' }]]) };
      await saver.applyPrepared({ channel, drafts: [], plan: planned });
      expect([store.highWaterMarks.mock.calls[0][0], writer.applyPlan.mock.calls[0][0].highWaterBefore]).toEqual([[3], marks]);
    });

    it('applies no archive change when the write fails', async () => {
      writer.applyPlan.mockRejectedValue(new Error('write failed'));
      await expect(saver.applyPrepared({ channel, drafts: [], plan: plan(false) })).rejects.toThrow('write failed');
      expect(suppressor.flush).not.toHaveBeenCalled();
    });
  });

  describe('reclassify', () => {
    const storedShow = {
      id: 3, key: 'title:3', name: 'Beyblade', folderName: 'Beyblade', libraryFolder: 'TV Shows', position: 0,
      excludeTerms: [], seasonNames: {},
      patterns: [{
        id: 30, key: 'title:3#0', text: 'BEYBLADE EN Episode {episode}', kind: 'simple',
        seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title',
      }],
    };

    it('reads only the stored shows of a channel without any', async () => {
      await saver.reclassify({ channel });
      expect(store.listTitleShows).toHaveBeenCalledWith(CHANNEL_ID);
      expect([
        drafts.normalizeDrafts, drafts.assertDraftsCompile, store.assertOwnShows, store.assertFolderNamesFree,
        store.highWaterMarks, planner.planChannel, writer.applyPlan, suppressor.flush,
      ].map((fn) => fn.mock.calls.length)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    });

    it('saves the stored shows again with no overrides, whatever moves', async () => {
      store.listTitleShows.mockResolvedValue([storedShow]);
      planner.planChannel.mockResolvedValue(plan(true));
      await saver.reclassify({ channel });
      expect(planner.planChannel).toHaveBeenCalledWith({
        channel, drafts: [expect.objectContaining({ key: 'title:3', libraryFolder: 'TV Shows' })], overrides: new Map(), downloadsDir: '/d',
      });
      expect([writer.applyPlan.mock.calls.length, lock.assertChannelFree.mock.calls.length]).toEqual([1, 0]);
    });
  });

  describe('classifyNew', () => {
    const storedShow = {
      id: 3, key: 'title:3', name: 'Beyblade', folderName: 'Beyblade', libraryFolder: 'TV Shows', position: 0,
      excludeTerms: [], seasonNames: {}, patterns: [{ id: 30, key: 'title:3#0', compiledRegex: 'x', filterRegex: 'f' }],
    };

    it('does nothing for a channel without title shows', async () => {
      await expect(saver.classifyNew({ channel, youtubeIds: ['abcdefghijk'] })).resolves.toBeNull();
      expect(planner.planChannel).not.toHaveBeenCalled();
    });

    it('does nothing without new videos', async () => {
      store.listTitleShows.mockResolvedValue([storedShow]);
      await expect(saver.classifyNew({ channel, youtubeIds: [] })).resolves.toBeNull();
      expect(store.listTitleShows).not.toHaveBeenCalled();
    });

    // A resting channel (saved as Videos) classifies nothing.
    it('does nothing for a channel that is not a TV show, without a query or a title check', async () => {
      channelFolders.channelTvFolder.mockReturnValue(null);
      store.listTitleShows.mockResolvedValue([storedShow]);
      await expect(saver.classifyNew({ channel, youtubeIds: ['abcdefghijk'] })).resolves.toBeNull();
      expect([store.listTitleShows, planner.planChannel, writer.applyPlan].map((fn) => fn.mock.calls.length)).toEqual([0, 0, 0]);
    });

    it('classifies only the new videos with the stored shows, without saving them again', async () => {
      store.listTitleShows.mockResolvedValue([storedShow]);
      planner.planChannel.mockResolvedValue(plan(false));
      await saver.classifyNew({ channel, youtubeIds: ['abcdefghijk'] });
      expect(planner.planChannel).toHaveBeenCalledWith({ channel, drafts: [storedShow], onlyIds: new Set(['abcdefghijk']), downloadsDir: '/d' });
      expect(writer.applyPlan.mock.calls[0][0].definitions).toEqual({
        showIds: new Map([['title:3', 3]]), patternIds: new Map([['title:3#0', 30]]),
      });
    });

    it('leaves out downloaded videos whose files would have to move', async () => {
      store.listTitleShows.mockResolvedValue([storedShow]);
      planner.planChannel.mockResolvedValue({ ...plan(true), entries: [{ youtubeId: 'a', moves: true }, { youtubeId: 'b', moves: false }] });
      await saver.classifyNew({ channel, youtubeIds: ['a', 'b'] });
      expect(writer.applyPlan.mock.calls[0][0].plan.entries).toEqual([{ youtubeId: 'b', moves: false }]);
    });

    it('plans again without the videos that would move, so they spend no episode numbers', async () => {
      store.listTitleShows.mockResolvedValue([storedShow]);
      planner.planChannel
        .mockResolvedValueOnce({ ...plan(true), entries: [{ youtubeId: 'a', moves: true }, { youtubeId: 'b', moves: false }], highWater: new Map([['title:3|1', 2]]) })
        .mockResolvedValueOnce({ ...plan(false), entries: [{ youtubeId: 'b', moves: false }], highWater: new Map([['title:3|1', 1]]) });
      await saver.classifyNew({ channel, youtubeIds: ['a', 'b'] });
      expect([planner.planChannel.mock.calls[1][0].onlyIds, writer.applyPlan.mock.calls[0][0].plan.highWater])
        .toEqual([new Set(['b']), new Map([['title:3|1', 1]])]);
    });

    // A and B are downloaded and claim the same episode as C, oldest first:
    // each winner that has to move is left out in turn, until C wins.
    it('plans again until no winner has to move, so no duplicate points at a video left out', async () => {
      store.listTitleShows.mockResolvedValue([storedShow]);
      const duplicateOf = (youtubeId, winner) => ({ youtubeId, showKey: 'title:3', season: 1, episode: 20, duplicateOf: winner });
      planner.planChannel
        .mockResolvedValueOnce({
          ...plan(true),
          entries: [{ youtubeId: 'a', moves: true }, { youtubeId: 'b', moves: false }, { youtubeId: 'c', moves: false }],
          duplicates: [duplicateOf('b', 'a'), duplicateOf('c', 'a')],
        })
        .mockResolvedValueOnce({
          ...plan(true),
          entries: [{ youtubeId: 'b', moves: true }, { youtubeId: 'c', moves: false }],
          duplicates: [duplicateOf('c', 'b')],
        })
        .mockResolvedValueOnce({ ...plan(false), entries: [{ youtubeId: 'c', moves: false }] });
      await saver.classifyNew({ channel, youtubeIds: ['a', 'b', 'c'] });
      const written = writer.applyPlan.mock.calls[0][0];
      expect([planner.planChannel.mock.calls[2][0].onlyIds, written.plan.entries, written.plan.duplicates, written.clearErrorsOf])
        .toEqual([new Set(['c']), [{ youtubeId: 'c', moves: false }], [], ['c']]);
    });

    // A frozen entry is left as stored; its file moving or not is no reason to plan again.
    it('plans once when only a video it did not classify would move', async () => {
      store.listTitleShows.mockResolvedValue([storedShow]);
      const entries = [{ youtubeId: 'frozen00001', moves: true, classified: false }, { youtubeId: 'abcdefghijk', moves: false, classified: true }];
      planner.planChannel.mockResolvedValue({ ...plan(true), entries });
      await saver.classifyNew({ channel, youtubeIds: ['abcdefghijk'] });
      expect([planner.planChannel.mock.calls.length, writer.applyPlan.mock.calls[0][0].plan.entries]).toEqual([1, entries]);
    });

    it('clears only the classification errors of the videos it classified', async () => {
      store.listTitleShows.mockResolvedValue([storedShow]);
      planner.planChannel.mockResolvedValue({ ...plan(true), entries: [{ youtubeId: 'a', moves: true }, { youtubeId: 'b', moves: false }] });
      await saver.classifyNew({ channel, youtubeIds: ['a', 'b'] });
      expect(writer.applyPlan.mock.calls[0][0].clearErrorsOf).toEqual(['b']);
    });

    it('classifies again once when a download changed an episode row meanwhile', async () => {
      store.listTitleShows.mockResolvedValue([storedShow]);
      planner.planChannel.mockResolvedValue(plan(false));
      writer.applyPlan.mockRejectedValueOnce(rowChanged());
      await saver.classifyNew({ channel, youtubeIds: ['abcdefghijk'] });
      expect(planner.planChannel).toHaveBeenCalledTimes(2);
    });

    it('flushes the archive changes after the write', async () => {
      store.listTitleShows.mockResolvedValue([storedShow]);
      planner.planChannel.mockResolvedValue(plan(false));
      await saver.classifyNew({ channel, youtubeIds: ['abcdefghijk'] });
      expect(suppressor.flush.mock.invocationCallOrder[0]).toBeGreaterThan(writer.applyPlan.mock.invocationCallOrder[0]);
    });

    it('waits for a running move of the channel', async () => {
      store.listTitleShows.mockResolvedValue([storedShow]);
      lock.coversChannel.mockReturnValue(true);
      await expect(saver.classifyNew({ channel, youtubeIds: ['a'] })).resolves.toBeNull();
      expect(planner.planChannel).not.toHaveBeenCalled();
    });
  });
});
