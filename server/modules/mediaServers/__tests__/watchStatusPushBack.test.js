const NEW_PATH = '/data/__TV/Chan/Season 2024/S2024E01 [id1].mp4';
const FROM_PATH = '/data/__Kids/Chan/Chan - Title - id1/Chan - Title [id1].mp4';
// A main folder move: the folders below the library folder keep their names.
const MAIN_NEW_PATH = '/data/__Videos/Chan/V/a [id1].mp4';
const MAIN_FROM_PATH = '/data/Chan/V/a [id1].mp4';
const SERVER_OLD = '/media/yt/Chan/V/a [id1].mp4';

const hold = (overrides = {}) => ({
  id: 1, video_id: 7, server_type: 'jellyfin', server_user_id: 'u1', attempts: 0, from_server_path: null,
  snapshot: JSON.stringify({ played: true, positionMs: null, fromPath: FROM_PATH }),
  update: jest.fn().mockResolvedValue(undefined),
  ...overrides,
});

const matches = (byPath) => new Map(Object.entries(byPath));

// Applies the where clauses pushPendingHolds uses to a plain row, so a test
// can follow one hold through several runs.
const { Op } = require('sequelize');
const meetsCondition = (value, condition) => {
  if (Array.isArray(condition)) return condition.includes(value);
  if (condition !== null && typeof condition === 'object' && !(condition instanceof Date)) {
    if (Op.ne in condition) return value !== condition[Op.ne];
    if (Op.lt in condition) return value !== null && value < condition[Op.lt];
    throw new Error('condition not supported by the stand-in table');
  }
  return value === condition;
};
const meetsWhere = (row, where) => Object.entries(where).every(([key, condition]) => meetsCondition(row[key], condition))
  && (!where[Op.or] || where[Op.or].some((alternative) => meetsWhere(row, alternative)));

describe('watchStatusPushBack', () => {
  let pushBack;
  let WatchStatusHold;
  let Video;
  let serverRegistry;
  let libraryLocator;
  let logger;
  let adapter;

  // An adapter over a fixed list of server items, matched the way the real
  // adapters match them.
  const serverWith = (serverType, items) => {
    const { bestItemMatchesByPath } = require('../adapters/baseAdapter');
    return {
      serverType,
      resolveItemMatchesByPaths: jest.fn(async (paths, { excludePaths = null } = {}) => bestItemMatchesByPath(items, paths, { excludePaths })),
      getWatchState: jest.fn().mockResolvedValue(null),
      setWatchState: jest.fn().mockResolvedValue(undefined),
    };
  };

  beforeEach(() => {
    jest.resetModules();
    jest.doMock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
    jest.doMock('../../../models/watchstatushold', () => ({
      findAll: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue([1]),
    }));
    jest.doMock('../../../models/video', () => ({ findAll: jest.fn().mockResolvedValue([]) }));
    jest.doMock('../../configModule', () => ({ getConfig: jest.fn(() => ({})) }));
    jest.doMock('../serverRegistry', () => ({ getEnabledAdapters: jest.fn(() => []) }));
    jest.doMock('../watchStatusHolds', () => ({ HOLD_STATE: { PENDING: 'pending' }, CURRENT_PATH_MIN_SEGMENTS: 2 }));
    jest.doMock('../libraryLocator', () => ({ scopeFor: jest.fn().mockResolvedValue(null) }));
    WatchStatusHold = require('../../../models/watchstatushold');
    Video = require('../../../models/video');
    serverRegistry = require('../serverRegistry');
    libraryLocator = require('../libraryLocator');
    logger = require('../../../logger');
    adapter = {
      serverType: 'jellyfin',
      // The new item: a full match at the new path, no match at the old one.
      resolveItemMatchesByPaths: jest.fn(async () => matches({ [NEW_PATH]: { id: 'item-1', score: 5 }, [FROM_PATH]: null })),
      getWatchState: jest.fn().mockResolvedValue(null),
      setWatchState: jest.fn().mockResolvedValue(undefined),
    };
    serverRegistry.getEnabledAdapters.mockReturnValue([adapter]);
    Video.findAll.mockResolvedValue([{ id: 7, filePath: NEW_PATH }]);
    pushBack = require('../watchStatusPushBack');
  });

  describe('pushPendingHolds', () => {
    it('pushes the held state to the item at the video\'s current path', async () => {
      const pending = hold();
      WatchStatusHold.findAll.mockResolvedValue([pending]);

      const result = await pushBack.pushPendingHolds();

      expect(adapter.resolveItemMatchesByPaths).toHaveBeenCalledWith(expect.arrayContaining([NEW_PATH, FROM_PATH]), { libraryIds: null, excludePaths: null });
      expect(adapter.setWatchState).toHaveBeenCalledWith('item-1', 'u1', expect.objectContaining({ played: true, positionMs: null }));
      expect(result).toEqual({ pushed: 1, notIndexed: 0, failed: 0 });
      expect(pending.update).toHaveBeenCalledWith(expect.objectContaining({ attempts: 1, last_error: null, last_pushed_at: expect.any(Date) }));
    });

    it('looks moved files up only in the libraries that hold Youtarr\'s folders', async () => {
      const scope = new Set(['lib-tv']);
      libraryLocator.scopeFor.mockResolvedValue(scope);
      WatchStatusHold.findAll.mockResolvedValue([hold()]);

      await pushBack.pushPendingHolds();

      expect(adapter.resolveItemMatchesByPaths).toHaveBeenCalledWith(expect.any(Array), { libraryIds: scope, excludePaths: null });
    });

    it('records that the server has not indexed the moved file yet', async () => {
      const pending = hold();
      WatchStatusHold.findAll.mockResolvedValue([pending]);
      adapter.resolveItemMatchesByPaths.mockResolvedValue(new Map());

      const result = await pushBack.pushPendingHolds();

      expect(result.notIndexed).toBe(1);
      expect(adapter.setWatchState).not.toHaveBeenCalled();
      expect(pending.update.mock.calls[0][0].last_error).toMatch(/not indexed/);
    });

    it('does not push to a stale item that matches the old path better than the new one', async () => {
      const pending = hold({ snapshot: JSON.stringify({ played: true, positionMs: null, fromPath: '/data/__OldTV/Chan/Season 2024/S2024E01 [id1].mp4' }) });
      WatchStatusHold.findAll.mockResolvedValue([pending]);
      // Before the server rescans, the old item is the only candidate: it shares
      // Chan/Season 2024/<file> with the new path and everything with the old.
      adapter.resolveItemMatchesByPaths.mockResolvedValue(new Map([
        [NEW_PATH, { id: 'stale', score: 3 }],
        ['/data/__OldTV/Chan/Season 2024/S2024E01 [id1].mp4', { id: 'stale', score: 5 }],
      ]));

      const result = await pushBack.pushPendingHolds();

      expect(adapter.setWatchState).not.toHaveBeenCalled();
      expect(result.notIndexed).toBe(1);
    });

    it('pushes to the new item when the server still lists the old one as well', async () => {
      const oldPath = '/data/__OldTV/Chan/Season 2024/S2024E01 [id1].mp4';
      const pending = hold({ snapshot: JSON.stringify({ played: true, positionMs: null, fromPath: oldPath }) });
      WatchStatusHold.findAll.mockResolvedValue([pending]);
      adapter.resolveItemMatchesByPaths.mockResolvedValue(new Map([
        [NEW_PATH, { id: 'new', score: 5 }],
        [oldPath, { id: 'stale', score: 5 }],
      ]));

      const result = await pushBack.pushPendingHolds();

      expect(adapter.setWatchState).toHaveBeenCalledWith('new', 'u1', expect.objectContaining({ played: true }));
      expect(result.pushed).toBe(1);
    });

    it('reads the item\'s state first and leaves a state at least as watched alone', async () => {
      const pending = hold();
      WatchStatusHold.findAll.mockResolvedValue([pending]);
      adapter.getWatchState.mockResolvedValue({ played: true, playCount: 1, positionMs: 0, lastWatchedAt: new Date() });

      const result = await pushBack.pushPendingHolds();

      expect(adapter.getWatchState).toHaveBeenCalledWith('item-1', 'u1');
      expect(adapter.setWatchState).not.toHaveBeenCalled();
      expect(result.pushed).toBe(1);
      expect(pending.update).toHaveBeenCalledWith(expect.objectContaining({ attempts: 1, last_error: null }));
      expect(pending.update.mock.calls[0][0]).not.toHaveProperty('last_pushed_at');
    });

    it('does not overwrite a watch made after the snapshot', async () => {
      const pending = hold({ snapshot: JSON.stringify({ played: false, positionMs: 60000, lastWatchedAt: '2026-10-01T00:00:00.000Z' }) });
      WatchStatusHold.findAll.mockResolvedValue([pending]);
      adapter.getWatchState.mockResolvedValue({ played: false, playCount: 0, positionMs: 1000, lastWatchedAt: new Date('2026-10-03T00:00:00Z') });

      await pushBack.pushPendingHolds();

      expect(adapter.setWatchState).not.toHaveBeenCalled();
    });

    it('does not overwrite an item played at the new path after the snapshot', async () => {
      const pending = hold({ snapshot: JSON.stringify({ played: true, positionMs: null, lastWatchedAt: '2026-10-01T00:00:00.000Z', fromPath: FROM_PATH }) });
      WatchStatusHold.findAll.mockResolvedValue([pending]);
      adapter.getWatchState.mockResolvedValue({ played: true, playCount: 1, positionMs: 0, lastWatchedAt: new Date('2026-10-04T00:00:00Z') });

      await pushBack.pushPendingHolds();

      expect(adapter.setWatchState).not.toHaveBeenCalled();
      expect(pending.update.mock.calls[0][0]).not.toHaveProperty('last_pushed_at');
    });

    it('writes when the server shows less than the held state', async () => {
      const pending = hold({ snapshot: JSON.stringify({ played: false, positionMs: 60000, lastWatchedAt: null }) });
      WatchStatusHold.findAll.mockResolvedValue([pending]);
      adapter.getWatchState.mockResolvedValue({ played: false, playCount: 0, positionMs: 0, lastWatchedAt: null });

      await pushBack.pushPendingHolds();

      expect(adapter.setWatchState).toHaveBeenCalledWith('item-1', 'u1', expect.objectContaining({ positionMs: 60000 }));
    });

    it('records a failed write and carries on', async () => {
      const first = hold();
      const second = hold({ id: 2, server_user_id: 'u2' });
      WatchStatusHold.findAll.mockResolvedValue([first, second]);
      adapter.setWatchState.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(undefined);

      const result = await pushBack.pushPendingHolds();

      expect(result).toEqual({ pushed: 1, notIndexed: 0, failed: 1 });
      expect(first.update.mock.calls[0][0].last_error).toBe('boom');
    });

    it('writes when the server answers that the item has no state for the user', async () => {
      WatchStatusHold.findAll.mockResolvedValue([hold()]);
      adapter.getWatchState.mockResolvedValue(null);

      await pushBack.pushPendingHolds();

      expect(adapter.setWatchState).toHaveBeenCalledTimes(1);
    });

    describe('a failed state read', () => {
      it('writes nothing, records a short reason and leaves the hold pending', async () => {
        const { MediaServerUnavailableError } = require('../adapters/baseAdapter');
        const pending = hold();
        WatchStatusHold.findAll.mockResolvedValue([pending]);
        adapter.getWatchState.mockRejectedValue(new MediaServerUnavailableError({ code: 'ECONNREFUSED', message: 'connect ECONNREFUSED 10.0.0.5:8096' }));

        const result = await pushBack.pushPendingHolds();

        expect(adapter.setWatchState).not.toHaveBeenCalled();
        expect(result).toEqual({ pushed: 0, notIndexed: 0, failed: 1 });
        const recorded = pending.update.mock.calls[0][0];
        expect(recorded).toEqual({ attempts: 1, last_attempt_at: expect.any(Date), last_error: 'Request failed (ECONNREFUSED)' });
      });

      it('records an HTTP failure by its status alone, without the request URL or token', async () => {
        const pending = hold();
        WatchStatusHold.findAll.mockResolvedValue([pending]);
        adapter.getWatchState.mockRejectedValue({
          isAxiosError: true, response: { status: 404 }, message: 'Request failed with status code 404',
          config: { url: 'http://jf:8096/Users/u1/Items/item-1', headers: { Authorization: 'MediaBrowser Token="SECRET"' } },
        });

        await pushBack.pushPendingHolds();

        expect(pending.update.mock.calls[0][0].last_error).toBe('HTTP 404');
      });

      it('is tried again by a sync once the retry interval has passed', async () => {
        const pending = hold({ state: 'pending', last_attempt_at: null, last_error: null });
        pending.update.mockImplementation(async (values) => Object.assign(pending, values));
        WatchStatusHold.findAll.mockImplementation(async ({ where }) => [pending].filter((row) => meetsWhere(row, where)));
        adapter.getWatchState.mockRejectedValueOnce(new Error('read failed'));

        await pushBack.pushPendingHolds({ now: new Date('2026-10-03T12:00:00Z') });
        await pushBack.pushPendingHolds({ now: new Date('2026-10-03T12:30:00Z') });
        expect(adapter.getWatchState).toHaveBeenCalledTimes(1);

        await pushBack.pushPendingHolds({ now: new Date('2026-10-03T13:01:00Z') });

        expect(adapter.getWatchState).toHaveBeenCalledTimes(2);
        expect(adapter.setWatchState).toHaveBeenCalledTimes(1);
        expect(pending.state).toBe('pending');
      });
    });

    describe('a server that stops answering during the pass', () => {
      const jellyfinHolds = () => [hold({ id: 1 }), hold({ id: 2, server_user_id: 'u2' }), hold({ id: 3, server_user_id: 'u3' })];
      let plex;

      beforeEach(() => {
        plex = {
          serverType: 'plex',
          resolveItemMatchesByPaths: jest.fn(async () => matches({ [NEW_PATH]: { id: '42', score: 5 } })),
          getWatchState: jest.fn().mockResolvedValue(null),
          setWatchState: jest.fn().mockResolvedValue(undefined),
        };
        serverRegistry.getEnabledAdapters.mockReturnValue([adapter, plex]);
      });

      it('is not asked again once a read finds it unavailable, and the other server is still pushed', async () => {
        const { MediaServerUnavailableError } = require('../adapters/baseAdapter');
        const held = jellyfinHolds();
        const plexHold = hold({ id: 4, server_type: 'plex', server_user_id: '1' });
        WatchStatusHold.findAll.mockResolvedValue([...held, plexHold]);
        adapter.getWatchState.mockRejectedValueOnce(new MediaServerUnavailableError({ code: 'ETIMEDOUT', message: 'timeout of 30000ms exceeded' }));

        const result = await pushBack.pushPendingHolds();

        expect(adapter.getWatchState).toHaveBeenCalledTimes(1);
        expect(adapter.setWatchState).not.toHaveBeenCalled();
        for (const jellyfinHold of held) {
          expect(jellyfinHold.update).toHaveBeenCalledWith({
            attempts: 1, last_attempt_at: expect.any(Date), last_error: 'Request failed (ETIMEDOUT)',
          });
        }
        expect(plex.setWatchState).toHaveBeenCalledWith('42', '1', expect.objectContaining({ played: true }));
        expect(result).toEqual({ pushed: 1, notIndexed: 0, failed: 3 });
      });

      it('is not asked again once a write times out', async () => {
        const held = jellyfinHolds();
        WatchStatusHold.findAll.mockResolvedValue(held);
        adapter.setWatchState.mockRejectedValueOnce({ isAxiosError: true, code: 'ECONNABORTED', message: 'timeout of 30000ms exceeded' });

        await pushBack.pushPendingHolds();

        expect(adapter.getWatchState).toHaveBeenCalledTimes(1);
        expect(adapter.setWatchState).toHaveBeenCalledTimes(1);
        expect(held.map((h) => h.update.mock.calls[0][0].last_error)).toEqual([
          'Request failed (ECONNABORTED)', 'Request failed (ECONNABORTED)', 'Request failed (ECONNABORTED)',
        ]);
      });

      it('keeps trying its other holds after an HTTP error on one item', async () => {
        const held = jellyfinHolds();
        WatchStatusHold.findAll.mockResolvedValue(held);
        adapter.getWatchState.mockRejectedValueOnce({ isAxiosError: true, response: { status: 404 }, message: 'Request failed with status code 404' });

        const result = await pushBack.pushPendingHolds();

        expect(adapter.getWatchState).toHaveBeenCalledTimes(3);
        expect(adapter.setWatchState).toHaveBeenCalledTimes(2);
        expect(held[0].update.mock.calls[0][0].last_error).toBe('HTTP 404');
        expect(result).toEqual({ pushed: 2, notIndexed: 0, failed: 1 });
      });
    });

    describe('the push time', () => {
      afterEach(() => jest.useRealTimers());

      it('stamps each write with the time it was written, not the start of the run', async () => {
        jest.useFakeTimers({ now: new Date('2026-10-03T12:00:00Z') });
        const first = hold();
        const second = hold({ id: 2, server_user_id: 'u2' });
        WatchStatusHold.findAll.mockResolvedValue([first, second]);
        // Each write takes 12 minutes, so the second lands outside a push echo window measured from the start.
        adapter.setWatchState.mockImplementation(async () => {
          jest.setSystemTime(new Date(Date.now() + 12 * 60 * 1000));
        });

        await pushBack.pushPendingHolds();

        expect(first.update.mock.calls[0][0].last_pushed_at).toEqual(new Date('2026-10-03T12:12:00Z'));
        expect(second.update.mock.calls[0][0].last_pushed_at).toEqual(new Date('2026-10-03T12:24:00Z'));
      });
    });

    describe('overlapping runs', () => {
      it('joins a run already going instead of starting a second pass', async () => {
        WatchStatusHold.findAll.mockResolvedValue([hold()]);

        const [first, second] = await Promise.all([pushBack.pushPendingHolds(), pushBack.pushPendingHolds({ onlyDue: false })]);

        expect(adapter.setWatchState).toHaveBeenCalledTimes(1);
        expect(WatchStatusHold.findAll).toHaveBeenCalledTimes(1);
        expect(second).toBe(first);
      });

      it('starts a new pass once the earlier one finished', async () => {
        await pushBack.pushPendingHolds();
        await pushBack.pushPendingHolds();

        expect(WatchStatusHold.findAll).toHaveBeenCalledTimes(2);
      });

      it('starts a new pass after an earlier one failed', async () => {
        WatchStatusHold.findAll.mockRejectedValueOnce(new Error('db down'));

        await expect(pushBack.pushPendingHolds()).rejects.toThrow('db down');
        await pushBack.pushPendingHolds();

        expect(WatchStatusHold.findAll).toHaveBeenCalledTimes(2);
      });
    });

    it('records holds whose server is no longer configured', async () => {
      const pending = hold({ server_type: 'emby' });
      WatchStatusHold.findAll.mockResolvedValue([pending]);

      const result = await pushBack.pushPendingHolds();

      expect(result.failed).toBe(1);
      expect(pending.update.mock.calls[0][0].last_error).toMatch(/no longer configured/);
    });

    it('records a failed lookup on each hold of that server and still pushes the other server\'s', async () => {
      const unreachable = { isAxiosError: true, response: { status: 503 }, message: 'unavailable', config: { headers: { Authorization: 'SECRET' } } };
      adapter.resolveItemMatchesByPaths.mockRejectedValue(unreachable);
      const plex = {
        serverType: 'plex',
        resolveItemMatchesByPaths: jest.fn(async () => matches({ [NEW_PATH]: { id: '42', score: 5 } })),
        getWatchState: jest.fn().mockResolvedValue(null),
        setWatchState: jest.fn().mockResolvedValue(undefined),
      };
      serverRegistry.getEnabledAdapters.mockReturnValue([adapter, plex]);
      const jellyfinHolds = [hold(), hold({ id: 2, server_user_id: 'u2' })];
      const plexHold = hold({ id: 3, server_type: 'plex', server_user_id: '1' });
      WatchStatusHold.findAll.mockResolvedValue([...jellyfinHolds, plexHold]);

      const result = await pushBack.pushPendingHolds();

      expect(result).toEqual({ pushed: 1, notIndexed: 0, failed: 2 });
      for (const jellyfinHold of jellyfinHolds) {
        expect(jellyfinHold.update).toHaveBeenCalledWith(expect.objectContaining({ attempts: 1, last_error: 'HTTP 503' }));
      }
      expect(plex.setWatchState).toHaveBeenCalledWith('42', '1', expect.objectContaining({ played: true }));
      expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('SECRET');
    });

    it('records a Plex item that already shows the state as not written', async () => {
      const plex = serverWith('plex', [{ id: '42', path: '/media/yt/__Videos/Chan/V/a [id1].mp4' }]);
      plex.getWatchState.mockResolvedValue({ played: true, playCount: 1, positionMs: 0, lastWatchedAt: new Date('2026-09-01T00:00:00Z') });
      serverRegistry.getEnabledAdapters.mockReturnValue([plex]);
      Video.findAll.mockResolvedValue([{ id: 7, filePath: MAIN_NEW_PATH }]);
      const pending = hold({ server_type: 'plex', server_user_id: '1', snapshot: JSON.stringify({ played: true, positionMs: null, fromPath: MAIN_FROM_PATH }) });
      WatchStatusHold.findAll.mockResolvedValue([pending]);

      await pushBack.pushPendingHolds();

      expect(plex.setWatchState).not.toHaveBeenCalled();
      expect(pending.update).toHaveBeenCalledWith(expect.objectContaining({ attempts: 1, last_error: null }));
      expect(pending.update.mock.calls[0][0]).not.toHaveProperty('last_pushed_at');
    });

    describe('after a main folder move, while the server still lists the file at its old place', () => {
      beforeEach(() => {
        Video.findAll.mockResolvedValue([{ id: 7, filePath: MAIN_NEW_PATH }]);
      });
      const mainHold = (overrides = {}) => hold({
        snapshot: JSON.stringify({ played: true, positionMs: null, fromPath: MAIN_FROM_PATH }), from_server_path: SERVER_OLD, ...overrides,
      });

      it('takes the stale item for nothing: it records "not indexed" and writes nothing', async () => {
        const jellyfin = serverWith('jellyfin', [{ id: 'OLD', path: SERVER_OLD }]);
        serverRegistry.getEnabledAdapters.mockReturnValue([jellyfin]);
        const pending = mainHold();
        WatchStatusHold.findAll.mockResolvedValue([pending]);

        const result = await pushBack.pushPendingHolds();

        expect(result).toEqual({ pushed: 0, notIndexed: 1, failed: 0 });
        expect(jellyfin.setWatchState).not.toHaveBeenCalled();
        expect(jellyfin.getWatchState).not.toHaveBeenCalled();
        expect(pending.update.mock.calls[0][0].last_error).toMatch(/not indexed/);
      });

      it('writes nothing to an item that shares only the file name with the new path', async () => {
        const jellyfin = serverWith('jellyfin', [{ id: 'OLD', path: SERVER_OLD }, { id: 'COPY', path: '/elsewhere/a [id1].mp4' }]);
        serverRegistry.getEnabledAdapters.mockReturnValue([jellyfin]);
        const pending = mainHold();
        WatchStatusHold.findAll.mockResolvedValue([pending]);

        const result = await pushBack.pushPendingHolds();

        expect(result).toEqual({ pushed: 0, notIndexed: 1, failed: 0 });
        expect(jellyfin.getWatchState).not.toHaveBeenCalled();
        expect(jellyfin.setWatchState).not.toHaveBeenCalled();
        expect(pending.update.mock.calls[0][0].last_error).toMatch(/not indexed/);
      });

      it('takes the stale item for nothing without a recorded server path either', async () => {
        const jellyfin = serverWith('jellyfin', [{ id: 'OLD', path: SERVER_OLD }]);
        serverRegistry.getEnabledAdapters.mockReturnValue([jellyfin]);
        WatchStatusHold.findAll.mockResolvedValue([mainHold({ from_server_path: null })]);

        const result = await pushBack.pushPendingHolds();

        expect(result.notIndexed).toBe(1);
        expect(jellyfin.setWatchState).not.toHaveBeenCalled();
      });

      it('pushes to the item the server lists under another folder name, excluding the recorded old path', async () => {
        const jellyfin = serverWith('jellyfin', [{ id: 'OLD', path: SERVER_OLD }, { id: 'NEW', path: '/videos/Chan/V/a [id1].mp4' }]);
        serverRegistry.getEnabledAdapters.mockReturnValue([jellyfin]);
        WatchStatusHold.findAll.mockResolvedValue([mainHold()]);

        const result = await pushBack.pushPendingHolds();

        expect(jellyfin.resolveItemMatchesByPaths).toHaveBeenCalledWith([MAIN_NEW_PATH], { libraryIds: null, excludePaths: [SERVER_OLD] });
        expect(jellyfin.setWatchState).toHaveBeenCalledWith('NEW', 'u1', expect.objectContaining({ played: true }));
        expect(result.pushed).toBe(1);
      });

      it('does not take that item without a recorded server path: the old rule cannot tell it from the stale one', async () => {
        const jellyfin = serverWith('jellyfin', [{ id: 'OLD', path: SERVER_OLD }, { id: 'NEW', path: '/videos/Chan/V/a [id1].mp4' }]);
        serverRegistry.getEnabledAdapters.mockReturnValue([jellyfin]);
        WatchStatusHold.findAll.mockResolvedValue([mainHold({ from_server_path: null })]);

        const result = await pushBack.pushPendingHolds();

        expect(jellyfin.setWatchState).not.toHaveBeenCalled();
        expect(result.notIndexed).toBe(1);
      });
    });

    describe('after a move between TV shows folders the server names differently', () => {
      const tvNewPath = '/data/__TV2/Show/Season 2024/x [id1].mp4';
      const tvHold = (overrides = {}) => hold({
        snapshot: JSON.stringify({ played: true, positionMs: null, fromPath: '/data/__TV/Show/Season 2024/x [id1].mp4' }),
        from_server_path: '/tv/Show/Season 2024/x [id1].mp4',
        ...overrides,
      });
      const items = [{ id: 'OLD', path: '/tv/Show/Season 2024/x [id1].mp4' }, { id: 'NEW', path: '/tv2/Show/Season 2024/x [id1].mp4' }];

      beforeEach(() => {
        Video.findAll.mockResolvedValue([{ id: 7, filePath: tvNewPath }]);
      });

      it('pushes to the item at the new folder', async () => {
        const jellyfin = serverWith('jellyfin', items);
        serverRegistry.getEnabledAdapters.mockReturnValue([jellyfin]);
        WatchStatusHold.findAll.mockResolvedValue([tvHold()]);

        await pushBack.pushPendingHolds();

        expect(jellyfin.setWatchState).toHaveBeenCalledWith('NEW', 'u1', expect.objectContaining({ played: true }));
      });

      it('does not take it without a recorded server path', async () => {
        const jellyfin = serverWith('jellyfin', items);
        serverRegistry.getEnabledAdapters.mockReturnValue([jellyfin]);
        WatchStatusHold.findAll.mockResolvedValue([tvHold({ from_server_path: null })]);

        await pushBack.pushPendingHolds();

        expect(jellyfin.setWatchState).not.toHaveBeenCalled();
      });
    });

    it('pushes holds never tried and holds whose last push did not take, not ones pushed successfully', async () => {
      const { Op } = require('sequelize');
      await pushBack.pushPendingHolds({ onlyDue: false });

      expect(WatchStatusHold.findAll.mock.calls[0][0].where.state).toBe('pending');
      expect(WatchStatusHold.findAll.mock.calls[0][0].where[Op.or]).toEqual([
        { last_attempt_at: null },
        { last_error: { [Op.ne]: null } },
      ]);
    });

    it('waits an hour between pushes of a hold whose last push did not take', async () => {
      const { Op } = require('sequelize');
      const now = new Date('2026-10-03T12:00:00Z');
      await pushBack.pushPendingHolds({ now });

      expect(WatchStatusHold.findAll.mock.calls[0][0].where[Op.or]).toEqual([
        { last_attempt_at: null },
        { last_error: { [Op.ne]: null }, last_attempt_at: { [Op.lt]: new Date('2026-10-03T11:00:00Z') } },
      ]);
    });
  });

  it('schedules follow-up pushes after a reorganize', () => {
    const schedule = jest.fn(() => ({ unref: jest.fn() }));

    pushBack.scheduleFollowUps({ delaysMs: [10, 20], schedule });

    expect(schedule).toHaveBeenCalledTimes(2);
    expect(schedule.mock.calls.map((call) => call[1])).toEqual([10, 20]);
  });

  it('follows up 1, 5 and 15 minutes after a move by default', () => {
    expect(pushBack.FOLLOW_UP_DELAYS_MS).toEqual([60 * 1000, 5 * 60 * 1000, 15 * 60 * 1000]);
  });

  describe('recordServerPaths', () => {
    const runHolds = () => [
      hold({ id: 1, server_type: 'jellyfin', server_user_id: 'u1' }),
      hold({ id: 2, server_type: 'jellyfin', server_user_id: 'u2' }),
      hold({ id: 3, server_type: 'plex', server_user_id: '1' }),
    ];

    beforeEach(() => {
      Video.findAll.mockResolvedValue([{ id: 7, filePath: MAIN_FROM_PATH }]);
      WatchStatusHold.findAll.mockResolvedValue(runHolds());
    });

    it('records where each server lists each held video before the move', async () => {
      const scope = new Set(['lib1']);
      libraryLocator.scopeFor.mockResolvedValue(scope);
      const jellyfin = serverWith('jellyfin', [{ id: 'J', path: '/media/yt/Chan/V/a [id1].mp4' }]);
      const plex = serverWith('plex', [{ id: '42', path: 'Q:\\YT\\Chan\\V\\a [id1].mp4' }]);
      serverRegistry.getEnabledAdapters.mockReturnValue([jellyfin, plex]);

      await pushBack.recordServerPaths({ runId: 9 });

      expect(WatchStatusHold.findAll).toHaveBeenCalledWith({ where: { run_id: 9, state: 'pending' } });
      expect(jellyfin.resolveItemMatchesByPaths).toHaveBeenCalledWith([MAIN_FROM_PATH], { libraryIds: scope });
      expect(WatchStatusHold.update).toHaveBeenCalledWith({ from_server_path: '/media/yt/Chan/V/a [id1].mp4' }, { where: { id: [1, 2] } });
      expect(WatchStatusHold.update).toHaveBeenCalledWith({ from_server_path: 'Q:\\YT\\Chan\\V\\a [id1].mp4' }, { where: { id: [3] } });
    });

    it('with videoIds, reads and records only those videos\' holds of the run', async () => {
      const jellyfin = serverWith('jellyfin', [{ id: 'J', path: '/media/yt/Chan/V/a [id1].mp4' }]);
      serverRegistry.getEnabledAdapters.mockReturnValue([jellyfin]);
      WatchStatusHold.findAll.mockResolvedValue([hold({ id: 1, server_type: 'jellyfin', server_user_id: 'u1' })]);

      await pushBack.recordServerPaths({ runId: 9, videoIds: [7] });

      expect(WatchStatusHold.findAll).toHaveBeenCalledWith({ where: { run_id: 9, state: 'pending', video_id: [7] } });
      expect(WatchStatusHold.update).toHaveBeenCalledWith({ from_server_path: '/media/yt/Chan/V/a [id1].mp4' }, { where: { id: [1] } });
    });

    it('with an empty videoIds, reads and records nothing', async () => {
      await pushBack.recordServerPaths({ runId: 9, videoIds: [] });

      expect(WatchStatusHold.findAll).not.toHaveBeenCalled();
      expect(WatchStatusHold.update).not.toHaveBeenCalled();
    });

    it('stores nothing for a match on the file name alone', async () => {
      const jellyfin = serverWith('jellyfin', [{ id: 'J', path: '/media/other/a [id1].mp4' }]);
      serverRegistry.getEnabledAdapters.mockReturnValue([jellyfin]);

      await pushBack.recordServerPaths({ runId: 9 });

      expect(jellyfin.resolveItemMatchesByPaths).toHaveBeenCalled();
      expect(WatchStatusHold.update).not.toHaveBeenCalled();
    });

    it('stores nothing when two items share the top score', async () => {
      const jellyfin = serverWith('jellyfin', [
        { id: 'A', path: '/media/yt/Chan/V/a [id1].mp4' },
        { id: 'B', path: '/mirror/Chan/V/a [id1].mp4' },
      ]);
      serverRegistry.getEnabledAdapters.mockReturnValue([jellyfin]);

      await pushBack.recordServerPaths({ runId: 9 });

      expect(jellyfin.resolveItemMatchesByPaths).toHaveBeenCalled();
      expect(WatchStatusHold.update).not.toHaveBeenCalled();
    });

    it('leaves a failing server\'s holds without a path and still records the other server\'s', async () => {
      const jellyfin = serverWith('jellyfin', []);
      jellyfin.resolveItemMatchesByPaths.mockRejectedValue({ isAxiosError: true, response: { status: 401 }, message: 'unauthorized', config: { headers: { Authorization: 'SECRET' } } });
      const plex = serverWith('plex', [{ id: '42', path: '/plex/Chan/V/a [id1].mp4' }]);
      serverRegistry.getEnabledAdapters.mockReturnValue([jellyfin, plex]);

      await pushBack.recordServerPaths({ runId: 9 });

      expect(WatchStatusHold.update).toHaveBeenCalledTimes(1);
      expect(WatchStatusHold.update).toHaveBeenCalledWith({ from_server_path: '/plex/Chan/V/a [id1].mp4' }, { where: { id: [3] } });
      expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ serverType: 'jellyfin' }), expect.any(String));
      expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('SECRET');
    });

    it('resolves when every server fails', async () => {
      const jellyfin = serverWith('jellyfin', []);
      const plex = serverWith('plex', []);
      jellyfin.resolveItemMatchesByPaths.mockRejectedValue(new Error('down'));
      plex.resolveItemMatchesByPaths.mockRejectedValue(new Error('down'));
      serverRegistry.getEnabledAdapters.mockReturnValue([jellyfin, plex]);

      await expect(pushBack.recordServerPaths({ runId: 9 })).resolves.toBeUndefined();

      expect(WatchStatusHold.update).not.toHaveBeenCalled();
    });

    it('resolves when the holds cannot be read', async () => {
      WatchStatusHold.findAll.mockRejectedValue(new Error('db down'));

      await expect(pushBack.recordServerPaths({ runId: 9 })).resolves.toBeUndefined();
    });

    it('asks no server when the run holds nothing', async () => {
      WatchStatusHold.findAll.mockResolvedValue([]);
      const jellyfin = serverWith('jellyfin', []);
      serverRegistry.getEnabledAdapters.mockReturnValue([jellyfin]);

      await pushBack.recordServerPaths({ runId: 9 });

      expect(jellyfin.resolveItemMatchesByPaths).not.toHaveBeenCalled();
    });

    it('asks only the servers the run holds rows for', async () => {
      WatchStatusHold.findAll.mockResolvedValue([hold({ id: 3, server_type: 'plex', server_user_id: '1' })]);
      const jellyfin = serverWith('jellyfin', []);
      const plex = serverWith('plex', []);
      serverRegistry.getEnabledAdapters.mockReturnValue([jellyfin, plex]);

      await pushBack.recordServerPaths({ runId: 9 });

      expect(jellyfin.resolveItemMatchesByPaths).not.toHaveBeenCalled();
      expect(plex.resolveItemMatchesByPaths).toHaveBeenCalled();
    });

    describe('a server that does not answer', () => {
      afterEach(() => jest.useRealTimers());

      it('is given up on after 30 seconds and nothing is written for it', async () => {
        jest.useFakeTimers();
        const jellyfin = serverWith('jellyfin', []);
        jellyfin.resolveItemMatchesByPaths.mockReturnValue(new Promise(() => {}));
        serverRegistry.getEnabledAdapters.mockReturnValue([jellyfin]);

        const recording = pushBack.recordServerPaths({ runId: 9 });
        await jest.advanceTimersByTimeAsync(30 * 1000);

        await expect(recording).resolves.toBeUndefined();
        expect(WatchStatusHold.update).not.toHaveBeenCalled();
        expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ serverType: 'jellyfin' }), expect.any(String));
      });
    });
  });
});
