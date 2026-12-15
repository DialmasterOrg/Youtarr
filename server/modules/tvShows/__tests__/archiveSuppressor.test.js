jest.mock('../../../models/episodeconflict', () => ({ findAll: jest.fn() }));
jest.mock('../../archiveModule', () => ({
  addVideoToArchive: jest.fn().mockResolvedValue(true),
  removeVideoFromArchive: jest.fn().mockResolvedValue(true),
  isVideoInArchive: jest.fn(),
}));
jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

const ID_A = 'aaaaaaaaaaa';
const ID_B = 'bbbbbbbbbbb';

function conflict(youtubeId, values) {
  const row = { youtube_id: youtubeId, kind: 'duplicate', archive_suppressed: false, archive_pending: null, ...values };
  row.update = jest.fn(async (patch) => Object.assign(row, patch));
  row.destroy = jest.fn();
  return row;
}

describe('archiveSuppressor', () => {
  let suppressor;
  let models;
  let archiveModule;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    models = { EpisodeConflict: require('../../../models/episodeconflict') };
    archiveModule = require('../../archiveModule');
    suppressor = require('../archiveSuppressor');
  });

  it('exports the pending kinds and the released conflict kind of tvShows/constants', () => {
    const { CONFLICT_KIND_RELEASED } = require('../constants');
    expect([suppressor.ARCHIVE_ADD, suppressor.ARCHIVE_REMOVE, suppressor.KIND_RELEASED]).toEqual(['add', 'remove', CONFLICT_KIND_RELEASED]);
  });

  it('writes nothing until it knows whether a download is running', async () => {
    models.EpisodeConflict.findAll.mockResolvedValue([conflict(ID_A, { archive_pending: 'add' })]);
    await suppressor.flush();
    expect(archiveModule.addVideoToArchive).not.toHaveBeenCalled();
  });

  it('writes nothing while a download job runs', async () => {
    suppressor.initialize({ isDownloadRunning: () => true });
    models.EpisodeConflict.findAll.mockResolvedValue([conflict(ID_A, { archive_pending: 'add' })]);
    await suppressor.flush();
    expect(archiveModule.addVideoToArchive).not.toHaveBeenCalled();
  });

  it('leaves every row pending while a download job runs', async () => {
    suppressor.initialize({ isDownloadRunning: () => true });
    const add = conflict(ID_A, { archive_pending: 'add' });
    const remove = conflict(ID_B, { kind: 'released', archive_pending: 'remove', archive_suppressed: true });
    models.EpisodeConflict.findAll.mockResolvedValue([add, remove]);

    await suppressor.flush();

    expect([add.archive_pending, remove.archive_pending]).toEqual(['add', 'remove']);
    expect([add.update, remove.update, remove.destroy].map((fn) => fn.mock.calls.length)).toEqual([0, 0, 0]);
    expect([archiveModule.addVideoToArchive, archiveModule.removeVideoFromArchive, archiveModule.isVideoInArchive]
      .map((fn) => fn.mock.calls.length)).toEqual([0, 0, 0]);
  });

  describe('when no download runs', () => {
    beforeEach(() => {
      suppressor.initialize({ isDownloadRunning: () => false });
      archiveModule.isVideoInArchive.mockImplementation(async (id) => archiveModule.addVideoToArchive.mock.calls.some(([added]) => added === id));
    });

    // Callers flush after their own write committed; a failed read must not
    // turn that into a failure (the rows stay pending for the next flush).
    it('resolves when the pending rows cannot be read', async () => {
      models.EpisodeConflict.findAll.mockRejectedValue(new Error('connection lost'));
      await expect(suppressor.flush()).resolves.toBeUndefined();
    });

    it('adds a pending line and records that Youtarr wrote it', async () => {
      const row = conflict(ID_A, { archive_pending: 'add' });
      models.EpisodeConflict.findAll.mockResolvedValue([row]);
      await suppressor.flush();
      expect(archiveModule.addVideoToArchive).toHaveBeenCalledWith(ID_A);
      expect(row).toMatchObject({ archive_pending: null, archive_suppressed: true });
    });

    it('records that the line is Youtarr\'s before appending it', async () => {
      const row = conflict(ID_A, { archive_pending: 'add' });
      models.EpisodeConflict.findAll.mockResolvedValue([row]);
      await suppressor.flush();
      const owned = row.update.mock.calls.findIndex(([patch]) => patch.archive_suppressed === true);
      expect(owned).toBeGreaterThanOrEqual(0);
      expect(row.update.mock.invocationCallOrder[owned]).toBeLessThan(archiveModule.addVideoToArchive.mock.invocationCallOrder[0]);
    });

    it('keeps ownership of a line it appended when the retry finds it there', async () => {
      // The append went through but the row was not updated (a restart in between).
      archiveModule.isVideoInArchive.mockResolvedValue(true);
      const row = conflict(ID_A, { archive_pending: 'add', archive_suppressed: true });
      models.EpisodeConflict.findAll.mockResolvedValue([row]);
      await suppressor.flush();
      expect(archiveModule.addVideoToArchive).not.toHaveBeenCalled();
      expect(row).toMatchObject({ archive_pending: null, archive_suppressed: true });
    });

    it('leaves a line that was already in the archive as not Youtarr\'s', async () => {
      archiveModule.isVideoInArchive.mockResolvedValue(true);
      const row = conflict(ID_A, { archive_pending: 'add' });
      models.EpisodeConflict.findAll.mockResolvedValue([row]);
      await suppressor.flush();
      expect(archiveModule.addVideoToArchive).not.toHaveBeenCalled();
      expect(row.update).toHaveBeenCalledWith({ archive_pending: null, archive_suppressed: false });
    });

    it('removes a pending line and forgets that Youtarr wrote it', async () => {
      const row = conflict(ID_B, { archive_pending: 'remove', archive_suppressed: true });
      models.EpisodeConflict.findAll.mockResolvedValue([row]);
      await suppressor.flush();
      expect(archiveModule.removeVideoFromArchive).toHaveBeenCalledWith(ID_B);
      expect(row.update).toHaveBeenCalledWith({ archive_pending: null, archive_suppressed: false });
    });

    it('keeps the request when the line did not reach the archive', async () => {
      archiveModule.addVideoToArchive.mockResolvedValueOnce(false);
      archiveModule.isVideoInArchive.mockResolvedValue(false);
      const row = conflict(ID_A, { archive_pending: 'add' });
      models.EpisodeConflict.findAll.mockResolvedValue([row]);
      await suppressor.flush();
      expect(row.archive_pending).toBe('add');
    });

    it('deletes a released conflict once its line is removed', async () => {
      const row = conflict('c', { kind: 'released', archive_pending: 'remove', archive_suppressed: true });
      models.EpisodeConflict.findAll.mockResolvedValue([row]);
      await suppressor.flush();
      expect(row.destroy).toHaveBeenCalled();
    });

    it('never appends a line for a row whose id is not a video id, and stops asking for it', async () => {
      const bad = conflict('bad id\nx', { channel_id: 'UC1', show_id: 3, archive_pending: 'add' });
      const good = conflict(ID_A, { archive_pending: 'add' });
      models.EpisodeConflict.findAll.mockResolvedValue([bad, good]);

      await suppressor.flush();

      expect(archiveModule.addVideoToArchive.mock.calls).toEqual([[ID_A]]);
      expect(archiveModule.isVideoInArchive).not.toHaveBeenCalledWith('bad id\nx');
      expect(bad.archive_pending).toBeNull();
      const logger = require('../../../logger');
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(logger.warn.mock.calls[0])).not.toContain('bad id');
    });

    it('keeps the request when the archive write fails', async () => {
      archiveModule.addVideoToArchive.mockRejectedValueOnce(new Error('EACCES'));
      const row = conflict(ID_A, { archive_pending: 'add' });
      models.EpisodeConflict.findAll.mockResolvedValue([row]);
      await suppressor.flush();
      expect(row.archive_pending).toBe('add');
    });

    it('stops before the next row once a download job starts', async () => {
      let running = false;
      suppressor.initialize({ isDownloadRunning: () => running });
      const first = conflict(ID_A, { archive_pending: 'add' });
      const second = conflict(ID_B, { archive_pending: 'add' });
      first.update.mockImplementation(async (patch) => {
        Object.assign(first, patch);
        if (patch.archive_pending === null) running = true;
      });
      models.EpisodeConflict.findAll.mockResolvedValue([first, second]);

      await suppressor.flush();

      expect(archiveModule.addVideoToArchive.mock.calls).toEqual([[ID_A]]);
      expect(second.archive_pending).toBe('add');
    });

    it('runs one flush at a time', async () => {
      let release;
      models.EpisodeConflict.findAll.mockReturnValue(new Promise((resolve) => { release = resolve; }));
      const first = suppressor.flush();
      const second = suppressor.flush();
      release([]);
      await Promise.all([first, second]);
      expect(models.EpisodeConflict.findAll).toHaveBeenCalledTimes(1);
    });
  });
});
