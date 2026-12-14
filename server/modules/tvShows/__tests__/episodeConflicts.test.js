jest.mock('../../../models/episodeconflict', () => ({
  findByPk: jest.fn(), findAll: jest.fn(), create: jest.fn(), update: jest.fn(), destroy: jest.fn(),
}));
jest.mock('../../../models/channelvideo', () => ({ findAll: jest.fn(), update: jest.fn() }));
jest.mock('../../archiveModule', () => ({
  addVideoToArchive: jest.fn().mockResolvedValue(true),
  removeVideoFromArchive: jest.fn().mockResolvedValue(true),
  isVideoInArchive: jest.fn(),
}));
jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

const CHANNEL_ID = 'UCDrqiuwNRbEahL1UEB0hkKQ';
// A real video id: complete.list lines are written only for those.
const DUP = 'dupVideo001';

function row(values) {
  const conflict = { youtube_id: DUP, channel_id: CHANNEL_ID, kind: 'duplicate', archive_suppressed: false, archive_pending: null, ...values };
  conflict.update = jest.fn(async (patch) => Object.assign(conflict, patch));
  conflict.destroy = jest.fn();
  return conflict;
}

const duplicate = { youtubeId: DUP, channelId: CHANNEL_ID, showId: 3, season: 1, episode: 20, duplicateOf: 'win' };

describe('episodeConflicts', () => {
  let conflicts;
  let models;
  let ChannelVideo;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    models = { EpisodeConflict: require('../../../models/episodeconflict') };
    ChannelVideo = require('../../../models/channelvideo');
    conflicts = require('../episodeConflicts');
    models.EpisodeConflict.findByPk.mockResolvedValue(null);
    ChannelVideo.findAll.mockResolvedValue([]);
  });

  it('uses the conflict kinds of tvShows/constants', () => {
    const constants = require('../constants');
    expect([conflicts.KIND_DUPLICATE, conflicts.KIND_ERROR]).toEqual([constants.CONFLICT_KIND_DUPLICATE, constants.CONFLICT_KIND_ERROR]);
  });

  describe('recordDuplicate', () => {
    it('ignores a not-downloaded duplicate and asks for its archive line', async () => {
      await conflicts.recordDuplicate({ ...duplicate, downloaded: false });
      expect(ChannelVideo.update).toHaveBeenCalledWith(
        { ignored: true, ignored_at: expect.any(Date) },
        expect.objectContaining({ where: { channel_id: CHANNEL_ID, youtube_id: DUP } })
      );
      expect(models.EpisodeConflict.create).toHaveBeenCalledWith(expect.objectContaining({
        youtube_id: DUP, kind: 'duplicate', show_id: 3, duplicate_of: 'win', archive_pending: 'add', youtarr_ignored: true,
        details: JSON.stringify({ season: 1, episode: 20 }),
      }), expect.anything());
    });

    it('leaves a video the user already ignored as the user\'s', async () => {
      ChannelVideo.findAll.mockResolvedValue([{ ignored: true }]);
      await conflicts.recordDuplicate({ ...duplicate, downloaded: false });
      expect(ChannelVideo.update).not.toHaveBeenCalled();
      expect(models.EpisodeConflict.create.mock.calls[0][0]).toMatchObject({ archive_pending: null, youtarr_ignored: false });
    });

    it('never ignores a downloaded duplicate', async () => {
      await conflicts.recordDuplicate({ ...duplicate, downloaded: true });
      expect(ChannelVideo.update).not.toHaveBeenCalled();
      expect(models.EpisodeConflict.create.mock.calls[0][0].archive_pending).toBeNull();
    });

    it('records a downloaded duplicate with no ignore and no complete.list line of Youtarr\'s', async () => {
      await conflicts.recordDuplicate({ ...duplicate, downloaded: true });
      expect(ChannelVideo.update).not.toHaveBeenCalled();
      expect(models.EpisodeConflict.create.mock.calls[0][0]).toMatchObject({
        kind: 'duplicate', youtarr_ignored: false, archive_suppressed: false, archive_pending: null,
      });
    });

    it('points an existing duplicate at its new holder', async () => {
      const existing = row({ archive_suppressed: true, duplicate_of: 'old' });
      models.EpisodeConflict.findByPk.mockResolvedValue(existing);
      await conflicts.recordDuplicate({ ...duplicate, downloaded: false });
      expect(existing.update).toHaveBeenCalledWith(expect.objectContaining({ kind: 'duplicate', duplicate_of: 'win' }), expect.anything());
    });

    it('suppresses a released duplicate again without removing its line first', async () => {
      const existing = row({ kind: 'released', archive_suppressed: true, archive_pending: 'remove' });
      models.EpisodeConflict.findByPk.mockResolvedValue(existing);
      await conflicts.recordDuplicate({ ...duplicate, downloaded: false });
      expect(existing.update).toHaveBeenCalledWith(expect.objectContaining({ kind: 'duplicate', archive_pending: null, youtarr_ignored: true }), expect.anything());
      expect(ChannelVideo.update).toHaveBeenCalled();
    });
  });

  describe('release', () => {
    it('takes back the ignore and asks to remove the line Youtarr wrote', async () => {
      const existing = row({ youtarr_ignored: true, archive_suppressed: true });
      models.EpisodeConflict.findByPk.mockResolvedValue(existing);
      await conflicts.release(DUP);
      expect(ChannelVideo.update).toHaveBeenCalledWith(
        { ignored: false, ignored_at: null },
        expect.objectContaining({ where: { channel_id: CHANNEL_ID, youtube_id: DUP, ignored: true } })
      );
      expect(existing.update).toHaveBeenCalledWith({ kind: 'released', archive_pending: 'remove', youtarr_ignored: false }, expect.anything());
    });

    it('takes back Youtarr\'s ignore but keeps an archive line Youtarr did not write', async () => {
      const existing = row({ youtarr_ignored: true, archive_suppressed: false });
      models.EpisodeConflict.findByPk.mockResolvedValue(existing);
      await conflicts.release(DUP);
      expect(ChannelVideo.update).toHaveBeenCalledWith({ ignored: false, ignored_at: null }, expect.anything());
      expect(existing.destroy).toHaveBeenCalled();
    });

    it('never asks to remove an archive line Youtarr did not write', async () => {
      const existing = row({ youtarr_ignored: true, archive_suppressed: false });
      models.EpisodeConflict.findByPk.mockResolvedValue(existing);
      await conflicts.release(DUP);
      expect(existing.update).not.toHaveBeenCalled();
    });

    it('drops a conflict whose line was never written', async () => {
      const existing = row({ youtarr_ignored: true, archive_pending: 'add' });
      models.EpisodeConflict.findByPk.mockResolvedValue(existing);
      await conflicts.release(DUP);
      expect(ChannelVideo.update).toHaveBeenCalled();
      expect(existing.destroy).toHaveBeenCalled();
    });

    it('never touches the user\'s own ignore', async () => {
      const existing = row({});
      models.EpisodeConflict.findByPk.mockResolvedValue(existing);
      await conflicts.release(DUP);
      expect(ChannelVideo.update).not.toHaveBeenCalled();
      expect(existing.destroy).toHaveBeenCalled();
    });

    it('does nothing without a conflict', async () => {
      await expect(conflicts.release('none')).resolves.toBeUndefined();
    });
  });

  describe('noteArchiveLinesRemoved', () => {
    it('asks to write Youtarr\'s line again after an explicit download removed it', async () => {
      const existing = row({ archive_suppressed: true });
      models.EpisodeConflict.findAll.mockResolvedValue([existing]);
      await conflicts.noteArchiveLinesRemoved([DUP]);
      expect(existing.update).toHaveBeenCalledWith({ archive_suppressed: false, archive_pending: 'add' });
    });
  });

  describe('noteDownloaded', () => {
    it('hands the archive line to the download and takes back Youtarr\'s ignore', async () => {
      const existing = row({ youtarr_ignored: true, archive_pending: 'add' });
      models.EpisodeConflict.findByPk.mockResolvedValue(existing);
      await conflicts.noteDownloaded(DUP);
      expect(ChannelVideo.update).toHaveBeenCalledWith({ ignored: false, ignored_at: null }, expect.anything());
      expect(existing.update).toHaveBeenCalledWith({ youtarr_ignored: false, archive_suppressed: false, archive_pending: null });
    });

    it('leaves a conflict without Youtarr\'s suppression alone', async () => {
      const existing = row({});
      models.EpisodeConflict.findByPk.mockResolvedValue(existing);
      await conflicts.noteDownloaded(DUP);
      expect(existing.update).not.toHaveBeenCalled();
    });
  });

  describe('recordError', () => {
    it('records a classification error for a video without a conflict', async () => {
      await conflicts.recordError({ youtubeId: 'e', channelId: CHANNEL_ID });
      expect(models.EpisodeConflict.create).toHaveBeenCalledWith({
        youtube_id: 'e', channel_id: CHANNEL_ID, show_id: null, kind: 'classification_error', duplicate_of: null, details: null,
      }, expect.anything());
    });

    it('stores no error text, even when a caller passes one', async () => {
      await conflicts.recordError({ youtubeId: 'e', channelId: CHANNEL_ID, message: 'Traceback: /app/server/utils/x.py' });
      expect(models.EpisodeConflict.create.mock.calls[0][0].details).toBeNull();
    });

    it('leaves a duplicate conflict as it is', async () => {
      const existing = row({});
      models.EpisodeConflict.findByPk.mockResolvedValue(existing);
      await conflicts.recordError({ youtubeId: DUP, channelId: CHANNEL_ID });
      expect(existing.update).not.toHaveBeenCalled();
    });

    it('takes over a released row, keeping its pending archive removal', async () => {
      const existing = row({ kind: 'released', archive_suppressed: true, archive_pending: 'remove', show_id: 3, duplicate_of: 'win' });
      models.EpisodeConflict.findByPk.mockResolvedValue(existing);
      await conflicts.recordError({ youtubeId: DUP, channelId: CHANNEL_ID });
      expect(existing.update).toHaveBeenCalledWith(
        { channel_id: CHANNEL_ID, show_id: null, kind: 'classification_error', duplicate_of: null, details: null },
        expect.anything()
      );
      expect(existing).toMatchObject({ archive_suppressed: true, archive_pending: 'remove' });
    });
  });

  describe('clearErrorsForChannel', () => {
    it('removes the channel\'s classification errors', async () => {
      models.EpisodeConflict.destroy = jest.fn();
      await conflicts.clearErrorsForChannel(CHANNEL_ID, { transaction: 't' });
      expect(models.EpisodeConflict.destroy).toHaveBeenCalledWith({ where: { channel_id: CHANNEL_ID, kind: 'classification_error' }, transaction: 't' });
    });

    it('removes only the errors of the videos given', async () => {
      models.EpisodeConflict.destroy = jest.fn();
      await conflicts.clearErrorsForChannel(CHANNEL_ID, { transaction: 't', youtubeIds: ['a'] });
      expect(models.EpisodeConflict.destroy).toHaveBeenCalledWith({
        where: { channel_id: CHANNEL_ID, kind: 'classification_error', youtube_id: ['a'] }, transaction: 't',
      });
    });

    it('removes nothing when no video is given', async () => {
      models.EpisodeConflict.destroy = jest.fn();
      await conflicts.clearErrorsForChannel(CHANNEL_ID, { youtubeIds: [] });
      expect(models.EpisodeConflict.destroy).not.toHaveBeenCalled();
    });

    it('turns the errors still owing a line removal back into released rows before removing the rest', async () => {
      await conflicts.clearErrorsForChannel(CHANNEL_ID, { transaction: 't', youtubeIds: ['a'] });
      expect(models.EpisodeConflict.update).toHaveBeenCalledWith({ kind: 'released' }, {
        where: { channel_id: CHANNEL_ID, kind: 'classification_error', youtube_id: ['a'], archive_pending: 'remove' }, transaction: 't',
      });
      expect(models.EpisodeConflict.update.mock.invocationCallOrder[0])
        .toBeLessThan(models.EpisodeConflict.destroy.mock.invocationCallOrder[0]);
    });
  });

  describe('duplicateIdsForChannel', () => {
    it('returns the ids of the channel\'s duplicates', async () => {
      models.EpisodeConflict.findAll.mockResolvedValue([row({ youtube_id: 'dup1' }), row({ youtube_id: 'dup2' })]);
      expect(await conflicts.duplicateIdsForChannel(CHANNEL_ID)).toEqual(new Set(['dup1', 'dup2']));
    });

    it('asks only for duplicates of that channel', async () => {
      models.EpisodeConflict.findAll.mockResolvedValue([]);
      await conflicts.duplicateIdsForChannel(CHANNEL_ID, { transaction: 't' });
      expect(models.EpisodeConflict.findAll).toHaveBeenCalledWith(expect.objectContaining({
        where: { channel_id: CHANNEL_ID, kind: 'duplicate' }, transaction: 't',
      }));
    });
  });

  describe('duplicateClaimOf', () => {
    it('answers the number a duplicate claims, its show and its holder', async () => {
      models.EpisodeConflict.findByPk.mockResolvedValue(row({ show_id: 3, duplicate_of: 'win', details: '{"season":2,"episode":8}' }));
      expect(await conflicts.duplicateClaimOf(DUP)).toEqual({ showId: 3, season: 2, episode: 8, duplicateOf: 'win' });
      expect(models.EpisodeConflict.findByPk).toHaveBeenCalledWith(DUP);
    });

    it.each([
      ['no conflict', null],
      ['a classification error', row({ kind: 'error', show_id: null, duplicate_of: null, details: null })],
      ['a released conflict', row({ kind: 'released', show_id: 3, duplicate_of: 'win', details: '{"season":2,"episode":8}' })],
      ['details without a number', row({ show_id: 3, duplicate_of: 'win', details: 'not json' })],
    ])('answers null for %s', async (_label, stored) => {
      models.EpisodeConflict.findByPk.mockResolvedValue(stored);
      expect(await conflicts.duplicateClaimOf(DUP)).toBeNull();
    });
  });

  describe('archiveSuppressedIds', () => {
    it('returns the given videos whose complete.list line Youtarr wrote', async () => {
      models.EpisodeConflict.findAll.mockResolvedValue([row({ youtube_id: 'dup1', archive_suppressed: true })]);
      expect(await conflicts.archiveSuppressedIds(['dup1', 'other'])).toEqual(new Set(['dup1']));
      expect(models.EpisodeConflict.findAll).toHaveBeenCalledWith(expect.objectContaining({
        where: { youtube_id: ['dup1', 'other'], archive_suppressed: true },
      }));
    });

    it('asks nothing when no video is given', async () => {
      expect(await conflicts.archiveSuppressedIds([])).toEqual(new Set());
      expect(models.EpisodeConflict.findAll).not.toHaveBeenCalled();
    });
  });

  describe('listForChannel', () => {
    it('lists the channel\'s duplicates and errors with their details', async () => {
      models.EpisodeConflict.findAll.mockResolvedValue([row({ details: JSON.stringify({ season: 1, episode: 20 }), duplicate_of: 'win', show_id: 3 })]);
      expect(await conflicts.listForChannel(CHANNEL_ID)).toEqual([{
        youtubeId: DUP, kind: 'duplicate', showId: 3, duplicateOf: 'win', season: 1, episode: 20, message: null, suppressed: false,
      }]);
    });

    it('reports a duplicate Youtarr ignored as suppressed, whoever wrote its archive line', async () => {
      models.EpisodeConflict.findAll.mockResolvedValue([row({ youtarr_ignored: true, archive_suppressed: false })]);
      expect((await conflicts.listForChannel(CHANNEL_ID))[0].suppressed).toBe(true);
    });

    it('answers a classification error with no message text', async () => {
      models.EpisodeConflict.findAll.mockResolvedValue([
        row({ youtube_id: 'e1', kind: 'classification_error', details: null }),
        row({ youtube_id: 'e2', kind: 'classification_error', details: JSON.stringify({ message: 'Traceback: /app/server/utils/x.py' }) }),
      ]);
      const listed = await conflicts.listForChannel(CHANNEL_ID);
      expect(listed.map(({ kind, message }) => ({ kind, message }))).toEqual([
        { kind: 'classification_error', message: null },
        { kind: 'classification_error', message: null },
      ]);
    });
  });

  // The conflict and the deferred writer together: what Youtarr undoes is
  // only what it did.
  describe('with the deferred complete.list writer', () => {
    let archiveModule;
    let suppressor;
    let stored;

    beforeEach(() => {
      archiveModule = require('../../archiveModule');
      suppressor = require('../archiveSuppressor');
      suppressor.initialize({ isDownloadRunning: () => false });
      stored = null;
      models.EpisodeConflict.create.mockImplementation(async (values) => {
        stored = row(values);
        return stored;
      });
    });

    it('never claims or removes a complete.list line that was already there', async () => {
      archiveModule.isVideoInArchive.mockResolvedValue(true);

      await conflicts.recordDuplicate({ ...duplicate, downloaded: false });
      models.EpisodeConflict.findAll.mockResolvedValue([stored]);
      await suppressor.flush();
      expect(stored).toMatchObject({ archive_suppressed: false, archive_pending: null });

      models.EpisodeConflict.findByPk.mockResolvedValue(stored);
      await conflicts.release(DUP);
      models.EpisodeConflict.findAll.mockResolvedValue([]);
      await suppressor.flush();

      expect(stored.destroy).toHaveBeenCalled();
      expect(archiveModule.addVideoToArchive).not.toHaveBeenCalled();
      expect(archiveModule.removeVideoFromArchive).not.toHaveBeenCalled();
    });

    it('keeps the user\'s own ignore through a release', async () => {
      ChannelVideo.findAll.mockResolvedValue([{ ignored: true }]);

      await conflicts.recordDuplicate({ ...duplicate, downloaded: false });
      expect(stored.youtarr_ignored).toBe(false);
      models.EpisodeConflict.findByPk.mockResolvedValue(stored);
      await conflicts.release(DUP);

      expect(ChannelVideo.update).not.toHaveBeenCalled();
      expect(stored.destroy).toHaveBeenCalled();
    });

    // A duplicate that owns its line is released while a job runs (its
    // removal waits), then its title fails to classify: the error takes over
    // the released row and must not lose the removal it still owes.
    describe('an error that took over a released row', () => {
      let table;
      let archive;
      let downloadRunning;

      function matches(entry, where) {
        return Object.entries(where).every(([key, value]) => (Array.isArray(value) ? value.includes(entry[key]) : entry[key] === value));
      }

      function addRow(values) {
        const entry = { archive_suppressed: false, archive_pending: null, youtarr_ignored: false, ...values };
        entry.update = jest.fn(async (patch) => Object.assign(entry, patch));
        entry.destroy = jest.fn(async () => { table.delete(entry.youtube_id); });
        table.set(entry.youtube_id, entry);
        return entry;
      }

      beforeEach(async () => {
        table = new Map();
        archive = new Set();
        downloadRunning = false;
        suppressor.initialize({ isDownloadRunning: () => downloadRunning });
        models.EpisodeConflict.findByPk.mockImplementation(async (id) => table.get(id) || null);
        models.EpisodeConflict.create.mockImplementation(async (values) => addRow(values));
        models.EpisodeConflict.findAll.mockImplementation(async ({ where }) => [...table.values()].filter((entry) => matches(entry, where)));
        models.EpisodeConflict.update.mockImplementation(async (patch, { where }) => {
          for (const entry of table.values()) if (matches(entry, where)) Object.assign(entry, patch);
        });
        models.EpisodeConflict.destroy.mockImplementation(async ({ where }) => {
          for (const entry of [...table.values()]) if (matches(entry, where)) table.delete(entry.youtube_id);
        });
        archiveModule.isVideoInArchive.mockImplementation(async (id) => archive.has(id));
        archiveModule.addVideoToArchive.mockImplementation(async (id) => { archive.add(id); return true; });
        archiveModule.removeVideoFromArchive.mockImplementation(async (id) => archive.delete(id));

        await conflicts.recordDuplicate({ ...duplicate, downloaded: false });
        await suppressor.flush();
        expect([archive.has(DUP), table.get(DUP).archive_suppressed]).toEqual([true, true]);

        downloadRunning = true;
        await conflicts.release(DUP);
        await suppressor.flush();
        await conflicts.recordError({ youtubeId: DUP, channelId: CHANNEL_ID });
        expect(table.get(DUP)).toMatchObject({ kind: 'classification_error', archive_suppressed: true, archive_pending: 'remove' });
      });

      it('keeps the pending removal when the channel\'s errors are cleared, and the next flush takes the line back', async () => {
        await conflicts.clearErrorsForChannel(CHANNEL_ID);
        expect(table.get(DUP)).toMatchObject({ kind: 'released', archive_suppressed: true, archive_pending: 'remove' });

        downloadRunning = false;
        await suppressor.flush();

        expect([archive.has(DUP), table.has(DUP)]).toEqual([false, false]);
      });

      it('suppresses the video again with the line Youtarr still owns when it becomes a duplicate again', async () => {
        await conflicts.recordDuplicate({ ...duplicate, downloaded: false });
        expect(table.get(DUP)).toMatchObject({
          kind: 'duplicate', show_id: 3, duplicate_of: 'win', details: JSON.stringify({ season: 1, episode: 20 }),
          youtarr_ignored: true, archive_suppressed: true, archive_pending: null,
        });

        downloadRunning = false;
        await suppressor.flush();
        expect(archive.has(DUP)).toBe(true);
        await conflicts.release(DUP);
        await suppressor.flush();

        expect([archive.has(DUP), table.has(DUP)]).toEqual([false, false]);
      });
    });
  });
});
