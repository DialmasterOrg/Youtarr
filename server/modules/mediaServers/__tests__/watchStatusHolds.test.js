const VIDEO = { id: 7, filePath: '/data/__TV/Chan/Season 2024/S2024E03151200 - Title [id1].mp4' };
const NEW_PATH = '/srv/media/__TV/Chan/Season 2024/S2024E03151200 - Title [id1].mp4';
const OLD_PATH = '/srv/media/Chan/Chan - Title - id1/Chan - Title [id1].mp4';
const FROM_PATH = '/data/Chan/Chan - Title - id1/Chan - Title [id1].mp4';
// A move between two TV folders keeps the show, season and file names.
const TV_VIDEO = { id: 7, filePath: '/data/__NewTV/Chan/Season 2024/S2024E03151200 - Title [id1].mp4' };
const TV_FROM_PATH = '/data/__OldTV/Chan/Season 2024/S2024E03151200 - Title [id1].mp4';
// A main folder move keeps every folder below the library folder.
const MAIN_VIDEO = { id: 7, filePath: '/data/__Videos/Chan/V/a [id1].mp4' };
const MAIN_FROM_PATH = '/data/Chan/V/a [id1].mp4';

const entry = (overrides = {}) => ({
  path: NEW_PATH, serverUserId: '1', played: false, playCount: 0, positionMs: 0, percentWatched: 0, lastWatchedAt: null,
  ...overrides,
});

const holdRow = (snapshot, overrides = {}) => ({
  id: 3, video_id: 7, server_type: 'plex', server_user_id: '1', state: 'pending', snapshot: JSON.stringify(snapshot),
  attempts: 0, last_error: null, last_pushed_at: null, from_server_path: null, unchanged_seen_at: null,
  update: jest.fn().mockResolvedValue(undefined),
  ...overrides,
});

// A stand-in for watch_status_holds that applies the where clauses the module
// uses, so a test can follow a hold through several calls.
const { Op } = require('sequelize');
const meetsCondition = (value, condition) => {
  if (Array.isArray(condition)) return condition.includes(value);
  if (condition !== null && typeof condition === 'object' && !(condition instanceof Date)) {
    if (Op.ne in condition) return value !== condition[Op.ne];
    if (Op.notIn in condition) return !condition[Op.notIn].includes(value);
    if (Op.gt in condition) return value !== null && value > condition[Op.gt];
    throw new Error('condition not supported by the stand-in table');
  }
  return value === condition;
};
const meetsWhere = (row, where) => Object.entries(where).every(([key, condition]) => meetsCondition(row[key], condition))
  && (!where[Op.or] || where[Op.or].some((alternative) => meetsWhere(row, alternative)));
const standInTable = (rows) => ({
  rows,
  findAll: async ({ where }) => rows.filter((row) => meetsWhere(row, where)),
  update: async (values, { where }) => {
    const hit = rows.filter((row) => meetsWhere(row, where));
    hit.forEach((row) => Object.assign(row, values));
    return [hit.length];
  },
});

describe('watchStatusHolds', () => {
  let holds;
  let WatchStatusHold;
  let VideoWatchStatus;
  let logger;

  beforeEach(() => {
    jest.resetModules();
    jest.doMock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
    jest.doMock('../../../models/watchstatushold', () => ({
      findAll: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue([0]),
    }));
    jest.doMock('../../../models/videowatchstatus', () => ({ findAll: jest.fn().mockResolvedValue([]) }));
    jest.doMock('../../../models/video', () => ({ findAll: jest.fn().mockResolvedValue([]) }));
    jest.doMock('../adapters/plexAdapter', () => ({ PLEX_OWNER_ACCOUNT_ID: '1' }));
    WatchStatusHold = require('../../../models/watchstatushold');
    VideoWatchStatus = require('../../../models/videowatchstatus');
    logger = require('../../../logger');
    holds = require('../watchStatusHolds');
  });

  describe('isHoldable', () => {
    it('protects watched and in-progress rows', () => {
      expect(holds.isHoldable({ server_type: 'jellyfin', server_user_id: 'u', played: true, position_ms: null })).toBe(true);
      expect(holds.isHoldable({ server_type: 'emby', server_user_id: 'u', played: false, position_ms: 5000 })).toBe(true);
    });

    it('skips rows with nothing to protect', () => {
      expect(holds.isHoldable({ server_type: 'jellyfin', server_user_id: 'u', played: false, position_ms: 0 })).toBe(false);
    });

    it('skips Plex accounts other than the owner', () => {
      expect(holds.isHoldable({ server_type: 'plex', server_user_id: '5', played: true, position_ms: null })).toBe(false);
      expect(holds.isHoldable({ server_type: 'plex', server_user_id: '1', played: true, position_ms: null })).toBe(true);
    });
  });

  it('re-exports samePath for the adapters\' excluded paths', () => {
    expect(holds.samePath('Q:\\Youtube_test\\Chan\\a.mp4', 'q:/youtube_test/chan/A.mp4')).toBe(true);
    expect(holds.samePath('\\\\?\\Q:\\Youtube_test\\Chan\\a.mp4', 'Q:\\Youtube_test\\Chan\\a.mp4')).toBe(true);
  });

  describe('hasHolds', () => {
    it('reads false until the flag is loaded', () => {
      expect(holds.hasHolds()).toBe(false);
    });

    it('loads true when a pending or restored hold exists', async () => {
      WatchStatusHold.findOne.mockResolvedValue({ id: 1 });

      await expect(holds.loadHasHolds()).resolves.toBe(true);

      expect(holds.hasHolds()).toBe(true);
      expect(WatchStatusHold.findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { state: ['pending', 'restored'] } }));
    });

    it('loads false when there is no hold to apply', async () => {
      await expect(holds.loadHasHolds()).resolves.toBe(false);

      expect(holds.hasHolds()).toBe(false);
    });

    it('reads true when the load fails, so no held row can be lowered', async () => {
      WatchStatusHold.findOne.mockRejectedValue(new Error('db down'));

      await expect(holds.loadHasHolds()).resolves.toBe(true);

      expect(holds.hasHolds()).toBe(true);
      expect(logger.warn).toHaveBeenCalled();
    });

    it('is set once createHolds holds a row', async () => {
      VideoWatchStatus.findAll.mockResolvedValue([
        { video_id: 7, server_type: 'jellyfin', server_user_id: 'u1', played: true, play_count: 1, position_ms: null, percent_watched: 100, last_watched_at: null },
      ]);

      await holds.createHolds({ runId: 1, videoIds: [7] });

      expect(holds.hasHolds()).toBe(true);
    });

    it('stays false when createHolds finds nothing to hold', async () => {
      await holds.createHolds({ runId: 1, videoIds: [7] });

      expect(holds.hasHolds()).toBe(false);
    });

    it('keeps applyHolds from reading or writing anything while it is false', async () => {
      const matches = [{ video: VIDEO, entry: entry() }];

      await expect(holds.applyHolds('plex', matches)).resolves.toBe(matches);
      await expect(holds.applyHolds('plex', [])).resolves.toEqual([]);

      expect(WatchStatusHold.findAll).not.toHaveBeenCalled();
      expect(WatchStatusHold.update).not.toHaveBeenCalled();
    });
  });

  describe('createHolds', () => {
    it('snapshots each protected row with a 14-day deadline', async () => {
      const now = new Date('2026-10-03T00:00:00Z');
      VideoWatchStatus.findAll.mockResolvedValue([
        { video_id: 7, server_type: 'jellyfin', server_user_id: 'u1', played: true, play_count: 2, position_ms: null, percent_watched: 100, last_watched_at: '2026-09-01T00:00:00Z' },
        { video_id: 7, server_type: 'plex', server_user_id: '5', played: true, play_count: 1, position_ms: null, percent_watched: 100, last_watched_at: null },
      ]);

      require('../../../models/video').findAll.mockResolvedValue([{ id: 7, filePath: FROM_PATH }]);

      const count = await holds.createHolds({ runId: 9, videoIds: [7], now });

      expect(count).toBe(1);
      expect(WatchStatusHold.create).toHaveBeenCalledWith(expect.objectContaining({
        video_id: 7, server_type: 'jellyfin', server_user_id: 'u1', run_id: 9, state: 'pending',
        expires_at: new Date('2026-10-17T00:00:00Z'),
      }));
      expect(JSON.parse(WatchStatusHold.create.mock.calls[0][0].snapshot))
        .toMatchObject({ played: true, playCount: 2, fromPath: FROM_PATH });
    });

    it('keeps the stronger state when a pending hold already protects the row', async () => {
      VideoWatchStatus.findAll.mockResolvedValue([
        { video_id: 7, server_type: 'jellyfin', server_user_id: 'u1', played: false, play_count: 0, position_ms: 1000, percent_watched: 5, last_watched_at: null },
      ]);
      const existing = holdRow({ played: true, playCount: 1, positionMs: null, percentWatched: 100, lastWatchedAt: null },
        { server_type: 'jellyfin', server_user_id: 'u1' });
      WatchStatusHold.findAll.mockResolvedValue([existing]);

      await holds.createHolds({ runId: 10, videoIds: [7] });

      expect(WatchStatusHold.create).not.toHaveBeenCalled();
      expect(JSON.parse(existing.update.mock.calls[0][0].snapshot)).toMatchObject({ played: true, positionMs: 1000 });
    });

    it('makes a re-held row due for a fresh push and a fresh server path: the earlier ones were for the earlier location', async () => {
      VideoWatchStatus.findAll.mockResolvedValue([
        { video_id: 7, server_type: 'jellyfin', server_user_id: 'u1', played: true, play_count: 1, position_ms: null, percent_watched: 100, last_watched_at: null },
      ]);
      const existing = holdRow({ played: true, playCount: 1, positionMs: null, percentWatched: 100, lastWatchedAt: null }, {
        server_type: 'jellyfin', server_user_id: 'u1', state: 'restored', attempts: 2, last_attempt_at: new Date('2026-10-01T00:00:00Z'),
        from_server_path: '/media/old/a [id1].mp4', unchanged_seen_at: new Date('2026-10-02T00:00:00Z'),
      });
      WatchStatusHold.findAll.mockResolvedValue([existing]);

      await holds.createHolds({ runId: 11, videoIds: [7] });

      expect(existing.update).toHaveBeenCalledWith(expect.objectContaining({
        state: 'pending', run_id: 11, attempts: 0, last_attempt_at: null, last_pushed_at: null, last_error: null,
        from_server_path: null, unchanged_seen_at: null,
      }));
    });

    it('does nothing for videos without protected rows', async () => {
      await expect(holds.createHolds({ runId: 1, videoIds: [7] })).resolves.toBe(0);
      expect(WatchStatusHold.create).not.toHaveBeenCalled();
    });
  });

  describe('applyHolds', () => {
    const watched = { played: true, playCount: 1, positionMs: null, percentWatched: 100, lastWatchedAt: '2026-09-01T00:00:00.000Z' };
    const restoredUpdate = () => [expect.objectContaining({ state: 'restored' }), { where: { id: [3] } }];
    const isStampClear = ([values]) => Object.keys(values).length === 1 && values.unchanged_seen_at === null;
    // The writes a call makes besides clearing stale unchanged stamps.
    const holdWrites = () => WatchStatusHold.update.mock.calls.filter((call) => !isStampClear(call));

    beforeEach(async () => {
      WatchStatusHold.findOne.mockResolvedValue({ id: 1 });
      await holds.loadHasHolds();
    });

    it('passes matches through when no hold applies', async () => {
      const matches = [{ video: VIDEO, entry: entry() }];

      await expect(holds.applyHolds('plex', matches)).resolves.toEqual(matches);
    });

    it('reads only pending and restored holds of this server\'s videos', async () => {
      await holds.applyHolds('plex', [{ video: VIDEO, entry: entry() }]);

      expect(WatchStatusHold.findAll).toHaveBeenCalledWith({
        where: { server_type: 'plex', state: ['pending', 'restored'], video_id: [7] },
      });
    });

    it('drops a downgrade of a held row', async () => {
      WatchStatusHold.findAll.mockResolvedValue([holdRow(watched)]);

      await expect(holds.applyHolds('plex', [{ video: VIDEO, entry: entry() }])).resolves.toEqual([]);
    });

    it('drops the reset of a held row whose server still lists the old path', async () => {
      WatchStatusHold.findAll.mockResolvedValue([holdRow(watched, { server_type: 'jellyfin', server_user_id: 'u1' })]);
      const cleared = { serverUserId: 'u1', played: false, playCount: 0, positionMs: 0, percentWatched: null, lastWatchedAt: null };

      await expect(holds.applyHolds('jellyfin', [{ video: VIDEO, entry: cleared }])).resolves.toEqual([]);
    });

    it('ends the hold when the item at the new path shows the state, keeping the row\'s history', async () => {
      WatchStatusHold.findAll.mockResolvedValue([holdRow(watched)]);
      const match = { video: VIDEO, entry: entry({ played: true, playCount: 1 }) };

      const kept = await holds.applyHolds('plex', [match]);

      expect(kept).toHaveLength(1);
      expect(kept[0].entry).toMatchObject({ played: true, playCount: 1, lastWatchedAt: '2026-09-01T00:00:00.000Z' });
      expect(WatchStatusHold.update).toHaveBeenCalledWith(...restoredUpdate());
    });

    it('writes but keeps the hold when only the old path shows the state', async () => {
      WatchStatusHold.findAll.mockResolvedValue([holdRow(watched)]);
      const match = { video: VIDEO, entry: entry({ path: OLD_PATH, played: true, playCount: 1 }) };

      await expect(holds.applyHolds('plex', [match])).resolves.toEqual([match]);
      expect(holdWrites()).toEqual([]);
    });

    it('keeps the hold when only a stale item at the old TV path shows the state', async () => {
      WatchStatusHold.findAll.mockResolvedValue([holdRow({ ...watched, fromPath: TV_FROM_PATH })]);
      const stale = entry({ path: '/srv/media/__OldTV/Chan/Season 2024/S2024E03151200 - Title [id1].mp4', played: true, playCount: 1 });

      await expect(holds.applyHolds('plex', [{ video: TV_VIDEO, entry: stale }])).resolves.toHaveLength(1);
      expect(holdWrites()).toEqual([]);
    });

    it('ends the hold when the item at the new TV path shows the state', async () => {
      WatchStatusHold.findAll.mockResolvedValue([holdRow({ ...watched, fromPath: TV_FROM_PATH })]);
      const current = entry({ path: '/srv/media/__NewTV/Chan/Season 2024/S2024E03151200 - Title [id1].mp4', played: true, playCount: 1 });

      await holds.applyHolds('plex', [{ video: TV_VIDEO, entry: current }]);

      expect(WatchStatusHold.update).toHaveBeenCalledWith(...restoredUpdate());
    });

    it('accepts a newer state at the new path and ends the hold', async () => {
      WatchStatusHold.findAll.mockResolvedValue([holdRow({ played: false, playCount: 0, positionMs: 60000, percentWatched: 10, lastWatchedAt: '2026-09-01T00:00:00.000Z' })]);
      const match = { video: VIDEO, entry: entry({ positionMs: 1000, lastWatchedAt: new Date('2026-10-02T00:00:00Z') }) };

      await expect(holds.applyHolds('plex', [match])).resolves.toEqual([match]);
      expect(WatchStatusHold.update).toHaveBeenCalled();
    });

    it('ends the hold on a watch made after the move at the new path, writing it as it is', async () => {
      WatchStatusHold.findAll.mockResolvedValue([holdRow(watched)]);
      const later = entry({ played: true, playCount: 2, lastWatchedAt: new Date('2026-10-05T00:00:00Z') });

      const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: later }]);

      expect(kept[0].entry).toBe(later);
      expect(WatchStatusHold.update).toHaveBeenCalledWith(...restoredUpdate());
    });

    describe('after a push', () => {
      const pushedAt = new Date('2026-10-03T12:00:00Z');
      const history = { played: true, playCount: 3, positionMs: null, percentWatched: 100, lastWatchedAt: '2026-09-01T00:00:00.000Z' };
      const pushed = (overrides = {}) => holdRow(history, {
        attempts: 1, last_attempt_at: pushedAt, last_pushed_at: pushedAt, last_error: null, ...overrides,
      });

      it('keeps the historical count and last-watched time when the server echoes the push', async () => {
        WatchStatusHold.findAll.mockResolvedValue([pushed()]);
        const echo = entry({ played: true, playCount: 1, lastWatchedAt: new Date('2026-10-03T12:00:04Z') });

        const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: echo }]);

        expect(kept).toHaveLength(1);
        expect(kept[0].entry).toMatchObject({ played: true, playCount: 3, lastWatchedAt: '2026-09-01T00:00:00.000Z' });
        expect(WatchStatusHold.update).toHaveBeenCalledWith(...restoredUpdate());
      });

      it('reads a last-watched time up to 10 minutes from the push as its echo', async () => {
        WatchStatusHold.findAll.mockResolvedValue([pushed()]);
        const echo = entry({ played: true, playCount: 1, lastWatchedAt: new Date('2026-10-03T12:09:30Z') });

        const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: echo }]);

        expect(kept[0].entry).toMatchObject({ playCount: 3, lastWatchedAt: '2026-09-01T00:00:00.000Z' });
      });

      it('keeps preserving the history once the hold has ended', async () => {
        WatchStatusHold.findAll.mockResolvedValue([pushed({ state: 'restored' })]);
        const echo = entry({ played: true, playCount: 1, lastWatchedAt: new Date('2026-10-03T12:00:04Z') });

        const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: echo }]);

        expect(kept[0].entry).toMatchObject({ playCount: 3, lastWatchedAt: '2026-09-01T00:00:00.000Z' });
        expect(holdWrites()).toEqual([]);
      });

      it('treats a watch near a push that was skipped (nothing written) as the real watch it is', async () => {
        WatchStatusHold.findAll.mockResolvedValue([pushed({ last_pushed_at: null })]);
        const watchedEntry = entry({ played: true, playCount: 1, lastWatchedAt: new Date('2026-10-03T12:00:04Z') });

        const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: watchedEntry }]);

        expect(kept[0].entry).toBe(watchedEntry);
      });

      it('accepts a real later watch as it is', async () => {
        WatchStatusHold.findAll.mockResolvedValue([pushed({ state: 'restored' })]);
        const later = entry({ played: true, playCount: 2, lastWatchedAt: new Date('2026-10-03T15:00:00Z') });

        const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: later }]);

        expect(kept[0].entry).toBe(later);
      });

      it('asks for another push when the server shows less than the held state', async () => {
        WatchStatusHold.findAll.mockResolvedValue([pushed()]);

        await expect(holds.applyHolds('plex', [{ video: VIDEO, entry: entry() }])).resolves.toEqual([]);
        expect(WatchStatusHold.update).toHaveBeenCalledWith(
          { last_error: expect.stringMatching(/less than/) }, { where: { id: [3] } }
        );
      });

      it('does not ask for a push while the stale item at the old path is all the server lists', async () => {
        WatchStatusHold.findAll.mockResolvedValue([pushed({ snapshot: JSON.stringify({ ...history, fromPath: TV_FROM_PATH }) })]);
        const stale = entry({ path: '/srv/media/__OldTV/Chan/Season 2024/S2024E03151200 - Title [id1].mp4', played: false });

        await holds.applyHolds('plex', [{ video: TV_VIDEO, entry: stale }]);

        expect(holdWrites()).toEqual([]);
      });
    });

    describe('a replay inside the echo window', () => {
      const pushTime = new Date('2026-10-03T11:00:00Z');
      const original = '2026-09-25T11:00:00.000Z';
      const replayAt = new Date('2026-10-03T11:05:00Z');
      const playedOnce = { played: true, playCount: 1, positionMs: null, percentWatched: 100, lastWatchedAt: original };
      const pushedHold = (snapshot = playedOnce, overrides = {}) => holdRow(snapshot, {
        attempts: 1, last_attempt_at: pushTime, last_pushed_at: pushTime, last_error: null, ...overrides,
      });
      const replayed = (overrides = {}) => entry({ played: true, playCount: 2, lastWatchedAt: replayAt, ...overrides });

      it('takes the replay\'s time when the server counts a second play, for a pending hold', async () => {
        WatchStatusHold.findAll.mockResolvedValue([pushedHold()]);

        const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: replayed() }]);

        expect(kept[0].entry).toMatchObject({ playCount: 2, lastWatchedAt: replayAt });
        expect(WatchStatusHold.update).toHaveBeenCalledWith(...restoredUpdate());
      });

      it('takes the replay\'s time for a restored hold', async () => {
        WatchStatusHold.findAll.mockResolvedValue([pushedHold(playedOnce, { state: 'restored' })]);

        const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: replayed() }]);

        expect(kept[0].entry).toMatchObject({ playCount: 2, lastWatchedAt: replayAt });
      });

      it('keeps the replay\'s time on the next sync, once the hold is restored', async () => {
        const table = standInTable([pushedHold()]);
        WatchStatusHold.findAll.mockImplementation(table.findAll);
        WatchStatusHold.update.mockImplementation(table.update);

        await holds.applyHolds('plex', [{ video: VIDEO, entry: replayed() }]);
        expect(table.rows[0].state).toBe('restored');
        const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: replayed() }]);

        expect(kept[0].entry).toMatchObject({ playCount: 2, lastWatchedAt: replayAt });
      });

      it('keeps the original time when the server shows the push\'s single play', async () => {
        WatchStatusHold.findAll.mockResolvedValue([pushedHold()]);

        const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: replayed({ playCount: 1 }) }]);

        expect(kept[0].entry).toMatchObject({ playCount: 1, lastWatchedAt: original });
      });

      it('keeps the original time when the server reports no play count', async () => {
        WatchStatusHold.findAll.mockResolvedValue([pushedHold()]);
        const noCount = replayed({ playCount: null });
        const missingCount = replayed();
        delete missingCount.playCount;

        const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: noCount }, { video: VIDEO, entry: missingCount }]);

        expect(kept.map((match) => match.entry.lastWatchedAt)).toEqual([original, original]);
      });

      it('takes a single play outside the window as the watch it is', async () => {
        WatchStatusHold.findAll.mockResolvedValue([pushedHold()]);
        const later = replayed({ playCount: 1, lastWatchedAt: new Date('2026-10-03T11:30:00Z') });

        const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: later }]);

        expect(kept[0].entry).toBe(later);
      });

      it('follows a replay in progress over a played snapshot instead of dropping it', async () => {
        WatchStatusHold.findAll.mockResolvedValue([pushedHold()]);
        const inProgress = replayed({ played: false, playCount: 1, positionMs: 120000 });

        const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: inProgress }]);

        expect(kept).toHaveLength(1);
        expect(kept[0].entry).toBe(inProgress);
      });

      it('still reads the echo of an in-progress snapshot\'s push as an echo', async () => {
        const resumeAt = { played: false, playCount: 0, positionMs: 60000, percentWatched: 10, lastWatchedAt: original };
        WatchStatusHold.findAll.mockResolvedValue([pushedHold(resumeAt)]);
        const echo = entry({ positionMs: 60000, lastWatchedAt: new Date('2026-10-03T11:00:04Z') });

        const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: echo }]);

        expect(kept[0].entry).toMatchObject({ positionMs: 60000, lastWatchedAt: original });
      });
    });

    describe('a play the server reports without a time', () => {
      const novFirst = '2026-11-01T00:00:00.000Z';
      const pushTime = new Date('2026-11-20T11:00:00Z');
      const playedOnce = { played: true, playCount: 1, positionMs: null, percentWatched: 100, lastWatchedAt: novFirst };
      const playedThrice = { ...playedOnce, playCount: 3, fromPath: FROM_PATH };
      const pushed = { attempts: 1, last_attempt_at: pushTime, last_pushed_at: pushTime };
      const undated = (overrides = {}) => entry({ played: true, playCount: 2, lastWatchedAt: null, ...overrides });

      it('leaves the time unknown when a pending hold\'s item counts a second play', async () => {
        WatchStatusHold.findAll.mockResolvedValue([holdRow(playedOnce)]);

        const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: undated() }]);

        expect(kept[0].entry).toMatchObject({ played: true, playCount: 2, lastWatchedAt: null });
        expect(WatchStatusHold.update).toHaveBeenCalledWith(...restoredUpdate());
      });

      it('leaves the time unknown when a restored hold\'s item counts a second play', async () => {
        WatchStatusHold.findAll.mockResolvedValue([holdRow(playedOnce, { state: 'restored' })]);

        const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: undated() }]);

        expect(kept[0].entry).toMatchObject({ played: true, playCount: 2, lastWatchedAt: null });
      });

      it('reads a second play on the pushed item as a replay, under the snapshot\'s count', async () => {
        WatchStatusHold.findAll.mockResolvedValue([holdRow(playedThrice, pushed)]);

        const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: undated() }]);

        expect(kept[0].entry).toMatchObject({ played: true, playCount: 3, lastWatchedAt: null });
      });

      it('keeps the time when the stale item at the old path shows the snapshot\'s own count', async () => {
        WatchStatusHold.findAll.mockResolvedValue([holdRow(playedThrice, { ...pushed, state: 'restored' })]);

        const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: undated({ path: OLD_PATH, playCount: 3 }) }]);

        expect(kept[0].entry).toMatchObject({ playCount: 3, lastWatchedAt: novFirst });
      });

      it('keeps the time when an unpushed moved item shows the snapshot\'s own count', async () => {
        WatchStatusHold.findAll.mockResolvedValue([holdRow({ ...playedOnce, playCount: 3 })]);

        const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: undated({ playCount: 3 }) }]);

        expect(kept[0].entry).toMatchObject({ playCount: 3, lastWatchedAt: novFirst });
      });

      it('keeps the time for a single undated play, as before', async () => {
        WatchStatusHold.findAll.mockResolvedValue([holdRow(playedOnce, pushed)]);

        const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: undated({ playCount: 1 }) }]);

        expect(kept[0].entry).toMatchObject({ playCount: 1, lastWatchedAt: novFirst });
      });

      it('keeps the time when the server reports no play count, as before', async () => {
        WatchStatusHold.findAll.mockResolvedValue([holdRow(playedOnce, pushed)]);
        const missingCount = undated();
        delete missingCount.playCount;

        const kept = await holds.applyHolds('plex', [
          { video: VIDEO, entry: undated({ playCount: null }) }, { video: VIDEO, entry: missingCount },
        ]);

        expect(kept.map((match) => match.entry.lastWatchedAt)).toEqual([novFirst, novFirst]);
      });

      it('keeps the snapshot\'s later time over an older dated second play, as before', async () => {
        WatchStatusHold.findAll.mockResolvedValue([holdRow(playedOnce)]);
        const olderPlay = undated({ lastWatchedAt: new Date('2026-10-01T00:00:00Z') });

        const kept = await holds.applyHolds('plex', [{ video: VIDEO, entry: olderPlay }]);

        expect(kept[0].entry).toMatchObject({ playCount: 2, lastWatchedAt: novFirst });
      });
    });

    it('drops a lower resume position for an in-progress hold', async () => {
      WatchStatusHold.findAll.mockResolvedValue([holdRow({ played: false, playCount: 0, positionMs: 60000, percentWatched: 10, lastWatchedAt: null })]);

      await expect(holds.applyHolds('plex', [{ video: VIDEO, entry: entry({ positionMs: 0 }) }])).resolves.toEqual([]);
    });

    describe('a main folder move: the file keeps every folder name below the library folder', () => {
      const serverOld = '/media/yt/Chan/V/a [id1].mp4';
      const mainHold = (overrides = {}) => holdRow({ ...watched, fromPath: MAIN_FROM_PATH }, {
        server_type: 'jellyfin', server_user_id: 'u1', from_server_path: serverOld, ...overrides,
      });
      const jfEntry = (overrides) => entry({ serverUserId: 'u1', ...overrides });

      it('drops the stale unwatched item at the old path and keeps the hold pending', async () => {
        WatchStatusHold.findAll.mockResolvedValue([mainHold()]);

        await expect(holds.applyHolds('jellyfin', [{ video: MAIN_VIDEO, entry: jfEntry({ path: serverOld }) }])).resolves.toEqual([]);
        expect(holdWrites()).toEqual([]);
      });

      it('drops it the same way without a recorded server path', async () => {
        WatchStatusHold.findAll.mockResolvedValue([mainHold({ from_server_path: null })]);

        await expect(holds.applyHolds('jellyfin', [{ video: MAIN_VIDEO, entry: jfEntry({ path: serverOld }) }])).resolves.toEqual([]);
        expect(holdWrites()).toEqual([]);
      });

      it('ends the hold when the server shows the state at a folder it names differently (/videos for __Videos)', async () => {
        WatchStatusHold.findAll.mockResolvedValue([mainHold()]);
        const moved = jfEntry({ path: '/videos/Chan/V/a [id1].mp4', played: true, playCount: 1 });

        const kept = await holds.applyHolds('jellyfin', [{ video: MAIN_VIDEO, entry: moved }]);

        expect(kept).toHaveLength(1);
        expect(WatchStatusHold.update).toHaveBeenCalledWith(...restoredUpdate());
      });

      it('does not take that item without a recorded server path: the old rule cannot tell it from the stale one', async () => {
        WatchStatusHold.findAll.mockResolvedValue([mainHold({ from_server_path: null })]);
        const moved = jfEntry({ path: '/videos/Chan/V/a [id1].mp4', played: true, playCount: 1 });

        await holds.applyHolds('jellyfin', [{ video: MAIN_VIDEO, entry: moved }]);

        expect(WatchStatusHold.update).not.toHaveBeenCalledWith(...restoredUpdate());
      });

      it('keeps the row and the hold, and stamps it unchanged, when the server still shows the state at the old path', async () => {
        WatchStatusHold.findAll.mockResolvedValue([mainHold()]);
        const match = { video: MAIN_VIDEO, entry: jfEntry({ path: serverOld, played: true, playCount: 1 }) };

        await expect(holds.applyHolds('jellyfin', [match])).resolves.toEqual([match]);
        expect(holdWrites()).toEqual([[{ unchanged_seen_at: expect.any(Date) }, { where: { id: [3] } }]]);
      });

      it('matches the recorded server path in any case and separator spelling', async () => {
        WatchStatusHold.findAll.mockResolvedValue([mainHold({ from_server_path: 'Q:\\YT\\Chan\\V\\a [id1].mp4' })]);
        const match = { video: MAIN_VIDEO, entry: jfEntry({ path: 'q:/yt/chan/V/a [id1].mp4', played: true, playCount: 1 }) };

        await holds.applyHolds('jellyfin', [match]);

        expect(WatchStatusHold.update).toHaveBeenCalledWith({ unchanged_seen_at: expect.any(Date) }, { where: { id: [3] } });
      });
    });

    describe('a move between TV shows folders the server names differently', () => {
      const tvVideo = { id: 7, filePath: '/data/__TV2/Show/Season 2024/x [id1].mp4' };
      const tvHold = (overrides = {}) => holdRow({ ...watched, fromPath: '/data/__TV/Show/Season 2024/x [id1].mp4' }, {
        from_server_path: '/tv/Show/Season 2024/x [id1].mp4', ...overrides,
      });
      const moved = () => entry({ path: '/tv2/Show/Season 2024/x [id1].mp4', played: true, playCount: 1 });

      it('ends the hold when the item at the new folder shows the state', async () => {
        WatchStatusHold.findAll.mockResolvedValue([tvHold()]);

        await holds.applyHolds('plex', [{ video: tvVideo, entry: moved() }]);

        expect(WatchStatusHold.update).toHaveBeenCalledWith(...restoredUpdate());
      });

      it('does not take that item without a recorded server path', async () => {
        WatchStatusHold.findAll.mockResolvedValue([tvHold({ from_server_path: null })]);

        await holds.applyHolds('plex', [{ video: tvVideo, entry: moved() }]);

        expect(WatchStatusHold.update).not.toHaveBeenCalledWith(...restoredUpdate());
      });
    });

    describe('the unchanged stamp across syncs', () => {
      const serverOld = '/media/yt/Chan/V/a [id1].mp4';
      const embyStamp = new Date('2026-10-01T00:00:00Z');
      const stale = () => ({ video: MAIN_VIDEO, entry: entry({ serverUserId: 'u1', path: serverOld, played: true, playCount: 1 }) });
      let table;

      beforeEach(() => {
        table = standInTable([
          holdRow({ ...watched, fromPath: MAIN_FROM_PATH }, { id: 3, server_type: 'jellyfin', server_user_id: 'u1', from_server_path: serverOld }),
          holdRow({ ...watched, fromPath: MAIN_FROM_PATH }, {
            id: 4, server_type: 'emby', server_user_id: 'e1', from_server_path: serverOld, unchanged_seen_at: embyStamp,
          }),
        ]);
        WatchStatusHold.findAll.mockImplementation(table.findAll);
        WatchStatusHold.update.mockImplementation(table.update);
      });

      afterEach(() => jest.useRealTimers());

      it('clears the stamp once a sync of that server no longer finds the item at its old place', async () => {
        await holds.applyHolds('jellyfin', [stale()]);
        expect(table.rows[0].unchanged_seen_at).toEqual(expect.any(Date));

        await holds.applyHolds('jellyfin', []);

        expect(table.rows[0].unchanged_seen_at).toBeNull();
        expect(table.rows[1].unchanged_seen_at).toBe(embyStamp);
      });

      it('clears the stamp when the next sync finds the unwatched item at the new path instead', async () => {
        await holds.applyHolds('jellyfin', [stale()]);

        await holds.applyHolds('jellyfin', [{ video: MAIN_VIDEO, entry: entry({ serverUserId: 'u1', path: '/videos/Chan/V/a [id1].mp4' }) }]);

        expect(table.rows[0].unchanged_seen_at).toBeNull();
        expect(table.rows[0].state).toBe('pending');
      });

      it('keeps a newer stamp while each sync still finds the item at its old place', async () => {
        jest.useFakeTimers({ now: new Date('2026-10-05T00:00:00Z') });
        await holds.applyHolds('jellyfin', [stale()]);
        jest.setSystemTime(new Date('2026-10-05T04:00:00Z'));

        await holds.applyHolds('jellyfin', [stale()]);

        expect(table.rows[0].unchanged_seen_at).toEqual(new Date('2026-10-05T04:00:00Z'));
      });

      it('clears in one update limited to this server\'s stamped pending holds, sparing those seen unchanged now', async () => {
        await holds.applyHolds('jellyfin', [stale()]);

        expect(WatchStatusHold.update.mock.calls.filter(isStampClear)).toEqual([[
          { unchanged_seen_at: null },
          { where: { server_type: 'jellyfin', state: 'pending', unchanged_seen_at: { [Op.ne]: null }, id: { [Op.notIn]: [3] } } },
        ]]);
      });
    });
  });

  it('ends the holds of videos a run did not move', async () => {
    WatchStatusHold.update.mockResolvedValue([2]);

    await expect(holds.releaseUnmovedHolds({ runId: 9, videoIds: [7, 8] })).resolves.toBe(2);
    expect(WatchStatusHold.update).toHaveBeenCalledWith(
      { state: 'ended' },
      { where: { run_id: 9, video_id: [7, 8], state: 'pending' } }
    );
  });

  it('releases nothing for an empty list', async () => {
    await expect(holds.releaseUnmovedHolds({ runId: 9, videoIds: [] })).resolves.toBe(0);
    expect(WatchStatusHold.update).not.toHaveBeenCalled();
  });

  // A main folder Retry takes over the pending holds the run it retries has
  // for videos already out of the main folder (takeOverHolds).
  describe('takeOverHolds', () => {
    const now = new Date('2026-12-14T00:00:00Z');
    const later = new Date('2026-12-20T00:00:00Z');
    const earlier = new Date('2026-12-01T00:00:00Z');
    const snapshot = JSON.stringify({ played: true, playCount: 2, positionMs: null, percentWatched: 100, lastWatchedAt: null, fromPath: FROM_PATH });
    const stored = (overrides) => ({
      id: 3, video_id: 7, server_type: 'jellyfin', server_user_id: 'u1', run_id: 9, state: 'ended', snapshot,
      expires_at: later, attempts: 1, last_attempt_at: earlier, last_pushed_at: earlier, last_error: 'old', unchanged_seen_at: earlier,
      from_server_path: OLD_PATH, ...overrides,
    });
    let table;

    const useRows = (rows) => {
      table = standInTable(rows);
      WatchStatusHold.update.mockImplementation(table.update);
      WatchStatusHold.findAll.mockImplementation(table.findAll);
    };

    const only = (...ids) => jest.fn(async (videoIds) => videoIds.filter((videoId) => ids.includes(videoId)));

    it('moves a hold the earlier run has pending for a chosen video to the new run, everything else kept', async () => {
      useRows([stored({ state: 'pending' })]);

      await expect(holds.takeOverHolds({ fromRunId: 9, runId: 12, chooseVideos: only(7), now })).resolves.toBe(1);

      expect(table.rows[0]).toEqual(expect.objectContaining({
        state: 'pending', run_id: 12, snapshot, from_server_path: OLD_PATH, server_user_id: 'u1', expires_at: later,
        attempts: 1, last_attempt_at: earlier, last_pushed_at: earlier, last_error: 'old', unchanged_seen_at: earlier,
      }));
    });

    // An ended hold was ended on purpose, or by expiry: its video may have been
    // unwatched since, and bringing the snapshot back would mark it watched.
    it('never brings back an ended hold, ended early or by expiry', async () => {
      useRows([stored({ id: 3 }), stored({ id: 4, expires_at: earlier })]);
      const chooseVideos = only(7);

      await expect(holds.takeOverHolds({ fromRunId: 9, runId: 12, chooseVideos, now })).resolves.toBe(0);

      expect(table.rows.map(({ id, state, run_id: runId }) => ({ id, state, runId }))).toEqual([
        { id: 3, state: 'ended', runId: 9 },
        { id: 4, state: 'ended', runId: 9 },
      ]);
      expect(holds.hasHolds()).toBe(false);
    });

    it('asks the chooser only about the run\'s pending holds, and leaves unchosen ones alone', async () => {
      useRows([
        stored({ id: 3, video_id: 7, state: 'pending' }),
        stored({ id: 4, video_id: 8, state: 'pending' }),
        stored({ id: 5, video_id: 9, state: 'restored' }),
        stored({ id: 6, video_id: 10 }),
        stored({ id: 7, video_id: 11, run_id: 10, state: 'pending' }),
      ]);
      const chooseVideos = only(7);

      await expect(holds.takeOverHolds({ fromRunId: 9, runId: 12, chooseVideos, now })).resolves.toBe(1);

      expect(chooseVideos).toHaveBeenCalledWith([7, 8]);
      expect(table.rows.map(({ id, state, run_id: runId }) => ({ id, state, runId }))).toEqual([
        { id: 3, state: 'pending', runId: 12 },
        { id: 4, state: 'pending', runId: 9 },
        { id: 5, state: 'restored', runId: 9 },
        { id: 6, state: 'ended', runId: 9 },
        { id: 7, state: 'pending', runId: 10 },
      ]);
    });

    it('reads once and writes nothing when the run has no pending hold', async () => {
      useRows([stored({ state: 'restored' }), stored({ id: 4 })]);
      const chooseVideos = only(7);

      await expect(holds.takeOverHolds({ fromRunId: 9, runId: 12, chooseVideos, now })).resolves.toBe(0);

      expect(WatchStatusHold.findAll).toHaveBeenCalledTimes(1);
      expect(chooseVideos).not.toHaveBeenCalled();
      expect(WatchStatusHold.update).not.toHaveBeenCalled();
    });
  });

  describe('expireHolds', () => {
    const now = new Date('2026-10-20T00:00:00Z');

    it('ends pending holds past their deadline with one warning', async () => {
      const { Op } = require('sequelize');
      WatchStatusHold.findAll.mockResolvedValue([{ id: 3, server_type: 'jellyfin', unchanged_seen_at: null }]);
      WatchStatusHold.update.mockResolvedValue([1]);

      await expect(holds.expireHolds(now)).resolves.toBe(1);

      expect(WatchStatusHold.findAll.mock.calls[0][0].where).toEqual({ state: 'pending', expires_at: { [Op.lt]: now } });
      expect(WatchStatusHold.update).toHaveBeenCalledWith({ state: 'ended' }, { where: { id: [3], state: 'pending' } });
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(logger.warn).toHaveBeenCalledWith({ count: 1, serverTypes: ['jellyfin'] }, expect.any(String));
    });

    it('ends a hold whose state the server kept at the old path without counting it in the warning', async () => {
      WatchStatusHold.findAll.mockResolvedValue([
        { id: 3, server_type: 'jellyfin', unchanged_seen_at: null },
        { id: 4, server_type: 'emby', unchanged_seen_at: new Date('2026-10-10T00:00:00Z') },
      ]);
      WatchStatusHold.update.mockResolvedValue([2]);

      await expect(holds.expireHolds(now)).resolves.toBe(2);

      expect(WatchStatusHold.update).toHaveBeenCalledWith({ state: 'ended' }, { where: { id: [3, 4], state: 'pending' } });
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(logger.warn).toHaveBeenCalledWith({ count: 1, serverTypes: ['jellyfin'] }, expect.any(String));
    });

    it('logs nothing when every expired hold was seen unchanged', async () => {
      WatchStatusHold.findAll.mockResolvedValue([{ id: 4, server_type: 'emby', unchanged_seen_at: new Date('2026-10-10T00:00:00Z') }]);

      await holds.expireHolds(now);

      expect(logger.warn).not.toHaveBeenCalled();
    });

    it('writes nothing when no hold is past its deadline', async () => {
      await expect(holds.expireHolds(now)).resolves.toBe(0);

      expect(WatchStatusHold.update).not.toHaveBeenCalled();
      expect(logger.warn).not.toHaveBeenCalled();
    });
  });

  describe('restoreProgress', () => {
    const SEEN = new Date('2026-10-05T00:00:00Z');
    const progressRow = (videoId, serverType, state, overrides = {}) => ({
      video_id: videoId, server_type: serverType, state, attempts: 0, last_error: null, unchanged_seen_at: null, ...overrides,
    });
    const rows = [
      progressRow(1, 'jellyfin', 'restored'),
      progressRow(2, 'jellyfin', 'pending', { unchanged_seen_at: SEEN }),
      progressRow(3, 'jellyfin', 'pending'),
      progressRow(1, 'plex', 'restored'),
      progressRow(4, 'plex', 'restored'),
    ];

    it('counts a pending hold pushed without an error as restored, before a sync marks it so', async () => {
      WatchStatusHold.findAll.mockResolvedValue([
        progressRow(1, 'jellyfin', 'pending', { attempts: 1 }),
        progressRow(2, 'jellyfin', 'pending', { attempts: 2, last_error: 'Not indexed yet' }),
        progressRow(3, 'jellyfin', 'pending'),
      ]);

      await expect(holds.restoreProgress({ runId: 9 })).resolves.toEqual([
        { serverType: 'jellyfin', held: 3, restored: 1, pending: 2, unchanged: 0 },
      ]);
    });

    it('counts videos, not users: a video is restored once all its holds on the server are', async () => {
      WatchStatusHold.findAll.mockResolvedValue([
        ...['u1', 'u2', 'u3'].map(() => progressRow(1, 'jellyfin', 'restored')),
        progressRow(2, 'jellyfin', 'restored'), progressRow(2, 'jellyfin', 'restored'), progressRow(2, 'jellyfin', 'pending'),
        ...['u1', 'u2', 'u3'].map(() => progressRow(3, 'jellyfin', 'pending', { unchanged_seen_at: SEEN })),
        progressRow(4, 'jellyfin', 'pending', { unchanged_seen_at: SEEN }), progressRow(4, 'jellyfin', 'pending'),
      ]);

      await expect(holds.restoreProgress({ runId: 9 })).resolves.toEqual([
        { serverType: 'jellyfin', held: 4, restored: 1, pending: 3, unchanged: 1 },
      ]);
    });

    it('counts a run\'s holds per server', async () => {
      WatchStatusHold.findAll.mockResolvedValue(rows);

      const progress = await holds.restoreProgress({ runId: 9 });

      expect(WatchStatusHold.findAll).toHaveBeenCalledWith(expect.objectContaining({
        where: { run_id: 9, state: ['pending', 'restored'] },
      }));
      expect(progress).toEqual([
        { serverType: 'jellyfin', held: 3, restored: 1, pending: 2, unchanged: 1 },
        { serverType: 'plex', held: 2, restored: 2, pending: 0, unchanged: 0 },
      ]);
    });

    describe('without a run id: the restores still in progress', () => {
      const held = (id, runId, serverType, state) => ({
        id, video_id: id, run_id: runId, server_type: serverType, state, attempts: 0, last_error: null, unchanged_seen_at: null,
      });

      it('counts only the runs that still have a pending hold, their restored holds included', async () => {
        const table = standInTable([
          held(1, 1, 'jellyfin', 'restored'),
          held(2, 1, 'plex', 'restored'),
          held(3, 2, 'jellyfin', 'restored'),
          held(4, 2, 'jellyfin', 'pending'),
          held(5, 2, 'jellyfin', 'ended'),
        ]);
        WatchStatusHold.findAll.mockImplementation(table.findAll);

        await expect(holds.restoreProgress()).resolves.toEqual([
          { serverType: 'jellyfin', held: 2, restored: 1, pending: 1, unchanged: 0 },
        ]);
      });

      it('is empty when no hold is pending', async () => {
        const table = standInTable([held(1, 1, 'jellyfin', 'restored'), held(2, 2, 'plex', 'ended')]);
        WatchStatusHold.findAll.mockImplementation(table.findAll);

        await expect(holds.restoreProgress()).resolves.toEqual([]);
      });

      it('still reports a finished run asked for by its id', async () => {
        const table = standInTable([held(1, 1, 'jellyfin', 'restored'), held(2, 1, 'jellyfin', 'restored')]);
        WatchStatusHold.findAll.mockImplementation(table.findAll);

        await expect(holds.restoreProgress({ runId: 1 })).resolves.toEqual([
          { serverType: 'jellyfin', held: 2, restored: 2, pending: 0, unchanged: 0 },
        ]);
      });
    });
  });
});
