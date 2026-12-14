jest.mock('../../../models/tvshow', () => ({
  findAll: jest.fn(), findOne: jest.fn(), create: jest.fn(), update: jest.fn(), destroy: jest.fn(),
}));
jest.mock('../../../models/tvshowpattern', () => ({ destroy: jest.fn(), bulkCreate: jest.fn() }));
jest.mock('../../../models/tvshowseason', () => ({
  findAll: jest.fn(), findOne: jest.fn(), create: jest.fn(), update: jest.fn(),
}));
jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

const CHANNEL_ID = 'UCDrqiuwNRbEahL1UEB0hkKQ';

function uniqueError() {
  return Object.assign(new Error('dup'), { name: 'SequelizeUniqueConstraintError' });
}

function patternRow(id, position, extra = {}) {
  return {
    id, position, pattern_text: 'Ep {episode}', pattern_kind: 'simple', compiled_regex: '(?i)Ep\\s+(?P<episode>[0-9]+)',
    filter_regex: '(?i:Ep\\s+(?:[0-9]+))', season_source: 'fixed', season_fixed: 1, episode_source: 'title', ...extra,
  };
}

function showRow(id, extra = {}) {
  return {
    id, channel_id: CHANNEL_ID, kind: 'title', name: `Show ${id}`, folder_name: `Show ${id}`, library_folder: 'TV Shows',
    position: 0, exclude_terms: JSON.stringify(['Official Clip']), external_key: `uuid-${id}`, retired_at: null,
    patterns: [patternRow(id * 10 + 1, 1), patternRow(id * 10, 0)],
    seasons: [{ season: 1, name: 'Beyblade', order_high_water: 4 }, { season: 2, name: null, order_high_water: 0 }],
    ...extra,
  };
}

function draft(key, extra = {}) {
  return {
    id: key.startsWith('title:') ? Number(key.slice(6)) : null,
    key, position: 0, name: 'Beyblade', folderName: 'Beyblade', libraryFolder: 'TV Shows', excludeTerms: [], seasonNames: { 1: 'Beyblade' },
    patterns: [{
      key: `${key}#0`, position: 0, text: 'Ep {episode}', kind: 'simple', compiledRegex: 'c', filterRegex: 'f',
      seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title',
    }],
    ...extra,
  };
}

describe('titleShowStore', () => {
  let store;
  let models;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    models = {
      TvShow: require('../../../models/tvshow'),
      TvShowPattern: require('../../../models/tvshowpattern'),
      TvShowSeason: require('../../../models/tvshowseason'),
    };
    store = require('../titleShowStore');
  });

  describe('listTitleShows', () => {
    it('serializes shows with their patterns in order and their named seasons', async () => {
      models.TvShow.findAll.mockResolvedValue([showRow(3)]);
      const [show] = await store.listTitleShows(CHANNEL_ID);
      expect(show).toMatchObject({
        id: 3, key: 'title:3', name: 'Show 3', excludeTerms: ['Official Clip'], seasonNames: { 1: 'Beyblade' }, retired: false,
      });
      expect(show.patterns.map((pattern) => [pattern.id, pattern.key])).toEqual([[30, 'title:3#0'], [31, 'title:3#1']]);
    });

    it('describes the poster choice, first for a NULL source', async () => {
      models.TvShow.findAll.mockResolvedValue([
        showRow(3),
        showRow(4, { poster_source: 'episode', poster_youtube_id: 'dQw4w9WgXcQ' }),
        showRow(5, { poster_source: 'channel' }),
      ]);
      const shows = await store.listTitleShows(CHANNEL_ID);
      expect(shows.map((show) => show.poster)).toEqual([
        { source: 'first', youtubeId: null },
        { source: 'episode', youtubeId: 'dQw4w9WgXcQ' },
        { source: 'channel', youtubeId: null },
      ]);
    });

    it.each([[null], ['short'], ['../../etc/x']])('answers a stored episode choice with the id %j as first', async (youtubeId) => {
      models.TvShow.findAll.mockResolvedValue([showRow(3, { poster_source: 'episode', poster_youtube_id: youtubeId })]);
      const [show] = await store.listTitleShows(CHANNEL_ID);
      expect(show.poster).toEqual({ source: 'first', youtubeId: null });
    });

    it('reads a stored poster source it does not know as first', async () => {
      models.TvShow.findAll.mockResolvedValue([showRow(3, { poster_source: 'avatar', poster_youtube_id: 'dQw4w9WgXcQ' })]);
      const [show] = await store.listTitleShows(CHANNEL_ID);
      expect(show.poster).toEqual({ source: 'first', youtubeId: null });
    });

    it('asks only for active title shows of the channel by default', async () => {
      models.TvShow.findAll.mockResolvedValue([]);
      await store.listTitleShows(CHANNEL_ID);
      expect(models.TvShow.findAll.mock.calls[0][0].where).toEqual({ channel_id: CHANNEL_ID, kind: 'title', retired_at: null });
    });

    it('includes retired shows when asked', async () => {
      models.TvShow.findAll.mockResolvedValue([]);
      await store.listTitleShows(CHANNEL_ID, { includeRetired: true });
      expect(models.TvShow.findAll.mock.calls[0][0].where).toEqual({ channel_id: CHANNEL_ID, kind: 'title' });
    });
  });

  describe('toDraft', () => {
    it('turns a stored show back into a draft', async () => {
      models.TvShow.findAll.mockResolvedValue([showRow(3)]);
      const [show] = await store.listTitleShows(CHANNEL_ID);
      expect(store.toDraft(show)).toEqual({
        id: 3, name: 'Show 3', folderName: 'Show 3', libraryFolder: 'TV Shows', excludeTerms: ['Official Clip'],
        seasonNames: { 1: 'Beyblade' },
        patterns: [
          { text: 'Ep {episode}', kind: 'simple', seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title' },
          { text: 'Ep {episode}', kind: 'simple', seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title' },
        ],
      });
    });
  });

  describe('saveDefinitions', () => {
    beforeEach(() => {
      models.TvShow.findAll.mockResolvedValue([]);
      models.TvShow.create.mockImplementation(async (values) => ({ id: 9, ...values }));
      models.TvShowPattern.bulkCreate.mockImplementation(async (rows) => rows.map((row, index) => ({ id: 100 + index, ...row })));
      models.TvShowSeason.findAll.mockResolvedValue([]);
    });

    it('creates a new show with a fresh external key and returns its id', async () => {
      const { showIds } = await store.saveDefinitions({ channelId: CHANNEL_ID, drafts: [draft('new:0')] });
      expect(showIds.get('new:0')).toBe(9);
      expect(models.TvShow.create.mock.calls[0][0]).toMatchObject({
        channel_id: CHANNEL_ID, kind: 'title', name: 'Beyblade', folder_name: 'Beyblade', library_folder: 'TV Shows',
        external_key: expect.stringMatching(/^[0-9a-f-]{36}$/),
      });
    });

    it('replaces the patterns of a show and maps their keys to the new ids', async () => {
      const { patternIds } = await store.saveDefinitions({ channelId: CHANNEL_ID, drafts: [draft('new:0')] });
      expect(models.TvShowPattern.destroy).toHaveBeenCalledWith(expect.objectContaining({ where: { show_id: 9 } }));
      expect(patternIds.get('new:0#0')).toBe(100);
    });

    it('updates an existing show of the channel and clears its retirement', async () => {
      const existing = { ...showRow(3), update: jest.fn() };
      models.TvShow.findAll.mockResolvedValue([existing]);
      await store.saveDefinitions({ channelId: CHANNEL_ID, drafts: [draft('title:3', { position: 2 })] });
      expect(existing.update).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Beyblade', position: 2, retired_at: null }),
        expect.anything()
      );
    });

    it('stores a new show\'s poster choice as NULL when the draft has none', async () => {
      await store.saveDefinitions({ channelId: CHANNEL_ID, drafts: [draft('new:0')] });
      const values = models.TvShow.create.mock.calls[0][0];
      expect(values).not.toHaveProperty('poster_source');
      expect(values).not.toHaveProperty('poster_youtube_id');
    });

    it('keeps an existing show\'s poster choice when the draft has none', async () => {
      const existing = { ...showRow(3, { poster_source: 'channel' }), update: jest.fn() };
      models.TvShow.findAll.mockResolvedValue([existing]);
      await store.saveDefinitions({ channelId: CHANNEL_ID, drafts: [draft('title:3')] });
      const values = existing.update.mock.calls[0][0];
      expect(values).not.toHaveProperty('poster_source');
      expect(values).not.toHaveProperty('poster_youtube_id');
    });

    it.each([
      [{ source: 'episode', youtubeId: 'dQw4w9WgXcQ' }, { poster_source: 'episode', poster_youtube_id: 'dQw4w9WgXcQ' }],
      [{ source: 'channel', youtubeId: null }, { poster_source: 'channel', poster_youtube_id: null }],
      [{ source: 'first', youtubeId: null }, { poster_source: null, poster_youtube_id: null }],
    ])('stores the poster choice %j', async (poster, stored) => {
      const existing = { ...showRow(3), update: jest.fn() };
      models.TvShow.findAll.mockResolvedValue([existing]);
      await store.saveDefinitions({ channelId: CHANNEL_ID, drafts: [draft('title:3', { poster })] });
      expect(existing.update).toHaveBeenCalledWith(expect.objectContaining(stored), expect.anything());
    });

    it('refuses a show id the channel does not own', async () => {
      await expect(store.saveDefinitions({ channelId: CHANNEL_ID, drafts: [draft('title:77')] })).rejects.toMatchObject({ status: 404 });
    });

    it('retires active shows the drafts leave out', async () => {
      const left = { ...showRow(5), update: jest.fn() };
      models.TvShow.findAll.mockResolvedValue([left]);
      await store.saveDefinitions({ channelId: CHANNEL_ID, drafts: [] });
      expect(left.update).toHaveBeenCalledWith({ retired_at: expect.any(Date) }, expect.anything());
    });

    it('names a season and clears the name of one no longer named', async () => {
      const named = { season: 2, name: 'Old', update: jest.fn() };
      models.TvShowSeason.findAll.mockResolvedValue([named]);
      await store.saveDefinitions({ channelId: CHANNEL_ID, drafts: [draft('new:0')] });
      expect(models.TvShowSeason.create).toHaveBeenCalledWith({ show_id: 9, season: 1, name: 'Beyblade' }, expect.anything());
      expect(named.update).toHaveBeenCalledWith({ name: null }, expect.anything());
    });
  });

  describe('hasActiveShows', () => {
    beforeEach(() => {
      models.TvShow.create.mockImplementation(async (values) => ({ id: 9, ...values }));
      models.TvShowPattern.bulkCreate.mockImplementation(async (rows) => rows.map((row, index) => ({ id: 100 + index, ...row })));
      models.TvShowSeason.findAll.mockResolvedValue([]);
    });

    const queryCount = () => models.TvShow.findAll.mock.calls.length + models.TvShowSeason.findAll.mock.calls.length;

    it('answers false before the channels with shows are loaded', () => {
      expect(store.hasActiveShows(CHANNEL_ID)).toBe(false);
      expect(queryCount()).toBe(0);
    });

    it('loads the channels with an active title show in one query', async () => {
      models.TvShow.findAll.mockResolvedValue([{ channel_id: CHANNEL_ID }, { channel_id: CHANNEL_ID }]);
      await store.loadChannelsWithShows();
      expect(models.TvShow.findAll).toHaveBeenCalledTimes(1);
      expect(models.TvShow.findAll.mock.calls[0][0]).toMatchObject({ where: { kind: 'title', retired_at: null } });
      expect([store.hasActiveShows(CHANNEL_ID), store.hasActiveShows('UCother')]).toEqual([true, false]);
    });

    it('follows saves without a query of its own', async () => {
      models.TvShow.findAll.mockResolvedValueOnce([]);
      await store.loadChannelsWithShows();
      models.TvShow.findAll.mockResolvedValueOnce([]);
      await store.saveDefinitions({ channelId: CHANNEL_ID, drafts: [draft('new:0')] });
      const queriesAfterCreate = queryCount();
      expect(store.hasActiveShows(CHANNEL_ID)).toBe(true);
      expect(queryCount()).toBe(queriesAfterCreate);

      models.TvShow.findAll.mockResolvedValueOnce([{ ...showRow(9), update: jest.fn() }]);
      await store.saveDefinitions({ channelId: CHANNEL_ID, drafts: [] });
      const queriesAfterRetire = queryCount();
      expect(store.hasActiveShows(CHANNEL_ID)).toBe(false);
      expect(queryCount()).toBe(queriesAfterRetire);
    });

    it('changes only once the save\'s transaction commits', async () => {
      models.TvShow.findAll.mockResolvedValue([]);
      const transaction = { afterCommit: jest.fn() };
      await store.saveDefinitions({ channelId: CHANNEL_ID, drafts: [draft('new:0')], transaction });
      expect(store.hasActiveShows(CHANNEL_ID)).toBe(false);

      transaction.afterCommit.mock.calls[0][0]();
      expect(store.hasActiveShows(CHANNEL_ID)).toBe(true);
    });

    // A load's rows may predate a save that commits while its query runs;
    // such a load reads again instead of wiping the save's answer.
    describe('while a load query is in flight', () => {
      function pendingQuery() {
        let resolve;
        const promise = new Promise((done) => { resolve = done; });
        return { promise, resolve };
      }

      it('keeps a show saved meanwhile after the load settles', async () => {
        const first = pendingQuery();
        models.TvShow.findAll
          .mockImplementationOnce(() => first.promise)
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([{ channel_id: CHANNEL_ID }]);

        const loading = store.loadChannelsWithShows();
        await store.saveDefinitions({ channelId: CHANNEL_ID, drafts: [draft('new:0')] });
        first.resolve([]);

        await expect(loading).resolves.toBe(true);
        expect(store.hasActiveShows(CHANNEL_ID)).toBe(true);
      });

      it('keeps a retirement saved meanwhile after the load settles', async () => {
        models.TvShow.findAll.mockResolvedValueOnce([{ channel_id: CHANNEL_ID }]);
        await store.loadChannelsWithShows();
        const first = pendingQuery();
        models.TvShow.findAll
          .mockImplementationOnce(() => first.promise)
          .mockResolvedValueOnce([{ ...showRow(9), update: jest.fn() }])
          .mockResolvedValueOnce([]);

        const loading = store.loadChannelsWithShows();
        await store.saveDefinitions({ channelId: CHANNEL_ID, drafts: [] });
        first.resolve([{ channel_id: CHANNEL_ID }]);

        await expect(loading).resolves.toBe(true);
        expect(store.hasActiveShows(CHANNEL_ID)).toBe(false);
      });

      describe('with fake timers', () => {
        beforeEach(() => {
          jest.useFakeTimers();
        });

        afterEach(() => {
          jest.useRealTimers();
        });

        it('gives up after three changed reads, keeps what saves noted and retries later', async () => {
          const commits = [];
          const transaction = { afterCommit: (note) => commits.push(note) };
          models.TvShow.findAll.mockResolvedValue([]);
          for (const channelId of ['UC1', 'UC2', 'UC3']) {
            await store.saveDefinitions({ channelId, drafts: [draft('new:0')], transaction });
          }
          models.TvShow.findAll.mockClear();
          models.TvShow.findAll.mockImplementation(async () => {
            commits.shift()();
            return [];
          });

          await expect(store.loadChannelsWithShows()).resolves.toBe(false);

          expect(models.TvShow.findAll).toHaveBeenCalledTimes(3);
          expect(['UC1', 'UC2', 'UC3'].map((id) => store.hasActiveShows(id))).toEqual([true, true, true]);
          expect(jest.getTimerCount()).toBe(1);
        });
      });
    });

    // The server starts while the database may be down and reconnects
    // without a restart, so a failed load retries until one succeeds.
    describe('after a failed load', () => {
      let logger;

      beforeEach(() => {
        jest.useFakeTimers();
        logger = require('../../../logger');
      });

      afterEach(() => {
        jest.useRealTimers();
      });

      it('logs the failure, keeps answering false and does not reject', async () => {
        models.TvShow.findAll.mockRejectedValueOnce(new Error('db down'));

        await expect(store.loadChannelsWithShows()).resolves.toBe(false);

        expect(logger.warn).toHaveBeenCalledWith({ err: expect.any(Error), retryInMs: 15000 }, expect.any(String));
        expect(store.hasActiveShows(CHANNEL_ID)).toBe(false);
      });

      it('retries every 15 seconds until a load succeeds, then stops', async () => {
        models.TvShow.findAll
          .mockRejectedValueOnce(new Error('db down'))
          .mockRejectedValueOnce(new Error('still down'))
          .mockResolvedValueOnce([{ channel_id: CHANNEL_ID }]);

        await store.loadChannelsWithShows();
        await jest.advanceTimersByTimeAsync(15000);
        expect([models.TvShow.findAll.mock.calls.length, store.hasActiveShows(CHANNEL_ID)]).toEqual([2, false]);

        await jest.advanceTimersByTimeAsync(15000);
        expect([models.TvShow.findAll.mock.calls.length, store.hasActiveShows(CHANNEL_ID)]).toEqual([3, true]);
        expect(jest.getTimerCount()).toBe(0);
      });

      it('drops the pending retry when another load succeeds first', async () => {
        models.TvShow.findAll
          .mockRejectedValueOnce(new Error('db down'))
          .mockResolvedValueOnce([{ channel_id: CHANNEL_ID }]);

        await store.loadChannelsWithShows();
        await expect(store.loadChannelsWithShows()).resolves.toBe(true);
        await jest.advanceTimersByTimeAsync(15000);

        expect(models.TvShow.findAll).toHaveBeenCalledTimes(2);
        expect(jest.getTimerCount()).toBe(0);
      });
    });
  });

  describe('followChannel', () => {
    function titleRow(id, extra = {}) {
      return {
        id, channel_id: CHANNEL_ID, kind: 'title', name: 'Beyblade', folder_name: 'Beyblade', library_folder: 'TV Shows',
        retired_at: null, update: jest.fn().mockResolvedValue(undefined), ...extra,
      };
    }
    const follow = () => store.followChannel({ channelId: CHANNEL_ID, libraryFolder: 'TV Shows 2' });

    it('reads every title show of the channel, retired ones included, in one query and writes nothing without one', async () => {
      models.TvShow.findAll.mockResolvedValue([]);
      await expect(store.followChannel({ channelId: CHANNEL_ID, libraryFolder: 'TV Shows 2', transaction: 't' })).resolves.toEqual([]);
      expect(models.TvShow.findAll).toHaveBeenCalledTimes(1);
      expect(models.TvShow.findAll).toHaveBeenCalledWith(expect.objectContaining({
        where: { channel_id: CHANNEL_ID, kind: 'title' }, transaction: 't',
      }));
    });

    it('moves a show to the new folder under its own folder name', async () => {
      const row = titleRow(3);
      models.TvShow.findAll.mockResolvedValue([row]);
      await expect(follow()).resolves.toEqual([{
        id: 3,
        from: { libraryFolder: 'TV Shows', folderName: 'Beyblade' },
        to: { libraryFolder: 'TV Shows 2', folderName: 'Beyblade' },
      }]);
      expect(row.update).toHaveBeenCalledWith({ library_folder: 'TV Shows 2', folder_name: 'Beyblade' }, { transaction: null });
    });

    it('adds the channel id when the folder name is taken in the new folder', async () => {
      const row = titleRow(3, { update: jest.fn().mockRejectedValueOnce(uniqueError()).mockResolvedValueOnce(undefined) });
      models.TvShow.findAll.mockResolvedValue([row]);
      const [changed] = await follow();
      expect(changed.to).toEqual({ libraryFolder: 'TV Shows 2', folderName: `Beyblade (${CHANNEL_ID})` });
      expect(row.update).toHaveBeenLastCalledWith(
        { library_folder: 'TV Shows 2', folder_name: `Beyblade (${CHANNEL_ID})` }, { transaction: null }
      );
    });

    it('moves a retired show too', async () => {
      const row = titleRow(4, { retired_at: new Date() });
      models.TvShow.findAll.mockResolvedValue([row]);
      await expect(follow()).resolves.toEqual([expect.objectContaining({ id: 4 })]);
      expect(row.update).toHaveBeenCalled();
    });

    it('leaves out a show already in the folder under the same spelling', async () => {
      const there = titleRow(5, { library_folder: 'TV Shows 2' });
      const moving = titleRow(6, { folder_name: 'V-Force' });
      models.TvShow.findAll.mockResolvedValue([there, moving]);
      await expect(follow()).resolves.toEqual([expect.objectContaining({ id: 6 })]);
      expect(there.update).not.toHaveBeenCalled();
    });

    it('rewrites the spelling of a show\'s folder that differs only in case, keeping its folder name', async () => {
      const row = titleRow(5, { library_folder: 'tv shows' });
      models.TvShow.findAll.mockResolvedValue([row]);

      await expect(store.followChannel({ channelId: CHANNEL_ID, libraryFolder: 'TV Shows' })).resolves.toEqual([{
        id: 5,
        from: { libraryFolder: 'tv shows', folderName: 'Beyblade' },
        to: { libraryFolder: 'TV Shows', folderName: 'Beyblade' },
      }]);
      expect(row.update).toHaveBeenCalledTimes(1);
      expect(row.update).toHaveBeenCalledWith({ library_folder: 'TV Shows' }, { transaction: null });
    });

    it('writes nothing for a show already at the folder\'s exact spelling', async () => {
      const row = titleRow(5, { library_folder: 'TV Shows' });
      models.TvShow.findAll.mockResolvedValue([row]);

      await expect(store.followChannel({ channelId: CHANNEL_ID, libraryFolder: 'TV Shows' })).resolves.toEqual([]);
      expect(row.update).not.toHaveBeenCalled();
    });

    it('passes a failed write on', async () => {
      models.TvShow.findAll.mockResolvedValue([titleRow(3, { update: jest.fn().mockRejectedValue(new Error('gone')) })]);
      await expect(follow()).rejects.toThrow('gone');
    });
  });

  describe('assertFolderNamesFree', () => {
    it('refuses a folder another show uses, suggesting the name with the channel', async () => {
      models.TvShow.findAll.mockResolvedValue([{ id: 2, name: 'Beyblade', folder_name: 'beyblade', library_folder: 'TV Shows', channel_id: 'UCother', kind: 'title', retired_at: null }]);
      await expect(store.assertFolderNamesFree({ channelTitle: 'BEYBLADE Official', channelId: CHANNEL_ID, drafts: [draft('new:0')] }))
        .rejects.toMatchObject({ status: 409, details: { suggestion: 'Beyblade (BEYBLADE Official)' } });
    });

    it('offers to restore a retired show of the same channel at that folder', async () => {
      models.TvShow.findAll.mockResolvedValue([{ id: 2, name: 'Beyblade', folder_name: 'Beyblade', library_folder: 'TV Shows', channel_id: CHANNEL_ID, kind: 'title', retired_at: new Date() }]);
      await expect(store.assertFolderNamesFree({ channelTitle: 'x', channelId: CHANNEL_ID, drafts: [draft('new:0')] }))
        .rejects.toMatchObject({ details: { retiredShowId: 2 } });
    });

    // The location index is unique, so a hand-off within one change would fail
    // partway through the save, depending on the order of the writes.
    it('refuses a folder another show of the channel gives up in the same change', async () => {
      models.TvShow.findAll.mockResolvedValue([{ id: 3, name: 'Beyblade', folder_name: 'Beyblade', library_folder: 'TV Shows', channel_id: CHANNEL_ID, kind: 'title', retired_at: null }]);
      const drafts = [draft('title:3', { folderName: 'Beyblade (2001)' }), draft('new:1')];
      await expect(store.assertFolderNamesFree({ channelTitle: 'x', channelId: CHANNEL_ID, drafts })).rejects.toMatchObject({ status: 409 });
    });

    it('suggests the name with the channel id when the show\'s name already starts with the channel\'s', async () => {
      models.TvShow.findAll.mockResolvedValue([{ id: 2, name: 'Grian', folder_name: 'Grian', library_folder: 'TV Shows', channel_id: CHANNEL_ID, kind: 'channel', retired_at: null }]);
      const drafts = [draft('new:0', { name: 'Grian', folderName: 'Grian' })];
      await expect(store.assertFolderNamesFree({ channelTitle: 'Grian', channelId: CHANNEL_ID, drafts }))
        .rejects.toMatchObject({ status: 409, details: { suggestion: `Grian (${CHANNEL_ID})` } });
    });

    it('suggests the name with the channel when the channel\'s name only starts a longer word of it', async () => {
      models.TvShow.findAll.mockResolvedValue([{ id: 2, name: 'Grianland', folder_name: 'Grianland', library_folder: 'TV Shows', channel_id: 'UCother', kind: 'title', retired_at: null }]);
      const drafts = [draft('new:0', { name: 'Grianland', folderName: 'Grianland' })];
      await expect(store.assertFolderNamesFree({ channelTitle: 'Grian', channelId: CHANNEL_ID, drafts }))
        .rejects.toMatchObject({ status: 409, details: { suggestion: 'Grianland (Grian)' } });
    });

    it('suggests the name with the channel id when the name with the channel is taken too', async () => {
      models.TvShow.findAll.mockResolvedValue([
        { id: 2, name: 'Hermitcraft', folder_name: 'Grian - Hermitcraft', library_folder: 'TV Shows', channel_id: 'UCother', kind: 'title', retired_at: null },
        { id: 5, name: 'Hermitcraft', folder_name: 'hermitcraft (grian)', library_folder: 'TV Shows', channel_id: 'UCthird', kind: 'title', retired_at: null },
      ]);
      const drafts = [draft('new:0', { name: 'Hermitcraft', folderName: 'Grian - Hermitcraft' })];
      await expect(store.assertFolderNamesFree({ channelTitle: 'Grian', channelId: CHANNEL_ID, drafts }))
        .rejects.toMatchObject({ status: 409, details: { suggestion: `Hermitcraft (${CHANNEL_ID})` } });
    });

    it('suggests the name with the channel for a default folder another channel of that name uses', async () => {
      models.TvShow.findAll.mockResolvedValue([{ id: 2, name: 'Hermitcraft', folder_name: 'Grian - Hermitcraft', library_folder: 'TV Shows', channel_id: 'UCother', kind: 'title', retired_at: null }]);
      const drafts = [draft('new:0', { name: 'Hermitcraft', folderName: 'Grian - Hermitcraft' })];
      await expect(store.assertFolderNamesFree({ channelTitle: 'Grian', channelId: CHANNEL_ID, drafts }))
        .rejects.toMatchObject({ status: 409, details: { suggestion: 'Hermitcraft (Grian)' } });
    });

    it('lets two channels each add a show of one name', async () => {
      const { normalizeDrafts } = require('../titleShowDrafts');
      const raw = [{ name: 'Hermitcraft', patterns: [{ text: 'Hermitcraft {episode}', kind: 'simple', seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title' }] }];
      const [grian] = normalizeDrafts(raw, { libraryFolder: 'TV Shows', channelName: 'Grian' });
      models.TvShow.findAll.mockResolvedValue([{ id: 2, name: 'Hermitcraft', folder_name: grian.folderName, library_folder: 'TV Shows', channel_id: 'UCgrian', kind: 'title', retired_at: null }]);
      const mumbo = normalizeDrafts(raw, { libraryFolder: 'TV Shows', channelName: 'Mumbo Jumbo' });
      await expect(store.assertFolderNamesFree({ channelTitle: 'Mumbo Jumbo', channelId: CHANNEL_ID, drafts: mumbo })).resolves.toBeUndefined();
    });

    it('lets a show keep its own folder', async () => {
      models.TvShow.findAll.mockResolvedValue([{ id: 3, name: 'Beyblade', folder_name: 'Beyblade', library_folder: 'TV Shows', channel_id: CHANNEL_ID, kind: 'title', retired_at: null }]);
      await expect(store.assertFolderNamesFree({ channelTitle: 'x', channelId: CHANNEL_ID, drafts: [draft('title:3')] })).resolves.toBeUndefined();
    });
  });

  describe('folderNamesOf', () => {
    it('reads the stored folders of the channel\'s title shows, retired ones included', async () => {
      models.TvShow.findAll.mockResolvedValue([{ id: 4, folder_name: 'Beyblade Classic' }]);
      await expect(store.folderNamesOf({ channelId: CHANNEL_ID, ids: [4, 9] })).resolves.toEqual(new Map([[4, 'Beyblade Classic']]));
      expect(models.TvShow.findAll).toHaveBeenCalledWith({
        where: { channel_id: CHANNEL_ID, kind: 'title', id: [4, 9] }, attributes: ['id', 'folder_name'],
      });
    });

    it('reads nothing without ids', async () => {
      await expect(store.folderNamesOf({ channelId: CHANNEL_ID, ids: [] })).resolves.toEqual(new Map());
      expect(models.TvShow.findAll).not.toHaveBeenCalled();
    });
  });

  describe('assertOwnShows', () => {
    it('refuses a draft naming a show of another channel', async () => {
      models.TvShow.findAll.mockResolvedValue([{ id: 3 }]);
      await expect(store.assertOwnShows({ channelId: CHANNEL_ID, drafts: [draft('title:3'), draft('title:9')] }))
        .rejects.toMatchObject({ status: 404 });
    });

    it('accepts the channel\'s own shows and new ones', async () => {
      models.TvShow.findAll.mockResolvedValue([{ id: 3 }]);
      await expect(store.assertOwnShows({ channelId: CHANNEL_ID, drafts: [draft('title:3'), draft('new:0')] })).resolves.toBeUndefined();
    });

    it('reads nothing when every draft is new', async () => {
      await store.assertOwnShows({ channelId: CHANNEL_ID, drafts: [draft('new:0')] });
      expect(models.TvShow.findAll).not.toHaveBeenCalled();
    });
  });

  describe('highWaterMarks', () => {
    it('reads the order high-water mark of each show season', async () => {
      models.TvShowSeason.findAll.mockResolvedValue([{ show_id: 3, season: 1, order_high_water: 4 }]);
      expect(await store.highWaterMarks([3])).toEqual(new Map([['title:3|1', 4]]));
    });
  });

  describe('raiseHighWater', () => {
    it('creates the season row when it is missing', async () => {
      models.TvShowSeason.findOne.mockResolvedValue(null);
      await store.raiseHighWater(3, 0, 5);
      expect(models.TvShowSeason.create).toHaveBeenCalledWith({ show_id: 3, season: 0, order_high_water: 5 }, expect.anything());
    });

    it('raises the mark another writer created meanwhile', async () => {
      const season = { order_high_water: 3, update: jest.fn() };
      models.TvShowSeason.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(season);
      models.TvShowSeason.create.mockRejectedValueOnce(uniqueError());
      await store.raiseHighWater(3, 0, 5);
      expect(season.update).toHaveBeenCalledWith({ order_high_water: 5 }, expect.anything());
    });

    it('never lowers the mark', async () => {
      const season = { order_high_water: 9, update: jest.fn() };
      models.TvShowSeason.findOne.mockResolvedValue(season);
      await store.raiseHighWater(3, 0, 5);
      expect(season.update).not.toHaveBeenCalled();
    });
  });

  describe('showFiltersByChannel', () => {
    it('gives each channel one download filter per active title show', async () => {
      models.TvShow.findAll.mockResolvedValue([showRow(3)]);
      const filters = await store.showFiltersByChannel([CHANNEL_ID]);
      expect(filters.get(CHANNEL_ID)).toEqual([{
        filterRegex: '(?i:Ep\\s+(?:[0-9]+))|(?i:Ep\\s+(?:[0-9]+))',
        excludeRegexes: ['(?i:Official\\s+Clip)'],
      }]);
    });

    it('lists nothing for no channels', async () => {
      expect(await store.showFiltersByChannel([])).toEqual(new Map());
      expect(models.TvShow.findAll).not.toHaveBeenCalled();
    });
  });

  describe('what is not ported', () => {
    it('has no hard delete and no id list of its own', () => {
      expect(store).not.toHaveProperty('deleteShows');
      expect(store).not.toHaveProperty('titleShowIds');
    });
  });
});
