jest.mock('../../../models/reorganizerun', () => require('./fixtures/reorganizeRunModel').createReorganizeRunModel());

describe('reorganize runStore', () => {
  let runStore;
  let ReorganizeRun;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    ReorganizeRun = require('../../../models/reorganizerun');
    runStore = require('../runStore');
  });

  const failure = (n) => ({ youtubeId: `video${String(n).padStart(6, '0')}`, title: `Video ${n}`, reason: 'Retry in a minute.' });

  test('createRun stores a running row with its detail as JSON', async () => {
    const run = await runStore.createRun({ kind: 'channel', scope: 'UC1', detail: { label: 'Chan' }, total: 3 });

    expect(run).toEqual(expect.objectContaining({
      kind: 'channel', scope: 'UC1', status: 'running', total: 3, moved: 0, failed: 0, finished_at: null,
    }));
    expect(JSON.parse(run.detail)).toEqual({ label: 'Chan' });
    expect(run.started_at).toBeInstanceOf(Date);
  });

  test('a main folder run is stored with an empty scope', async () => {
    const run = await runStore.createRun({ kind: 'mainFolder', detail: {} });
    expect(run.scope).toBe('');
  });

  test('updateProgress writes only the counts it is given', async () => {
    const run = await runStore.createRun({ kind: 'channel', scope: 'UC1', total: 4 });
    await runStore.updateProgress(run, { moved: 2, failed: 1 });

    expect(run).toEqual(expect.objectContaining({ total: 4, moved: 2, failed: 1 }));
  });

  test('finishRun stores 50 of 60 failures and counts the rest in detail.failuresOmitted', async () => {
    const run = await runStore.createRun({ kind: 'channel', scope: 'UC1', detail: { label: 'Chan' } });
    const failures = Array.from({ length: 60 }, (_, i) => failure(i));

    await runStore.finishRun(run, { status: 'partial', failures, error: null, detail: { scans: [] } });

    const described = runStore.describeRun(run);
    expect(described.failures).toHaveLength(50);
    expect(described.failures[0]).toEqual(failure(0));
    expect(described.failuresOmitted).toBe(10);
    expect(described.detail).toEqual({ label: 'Chan', scans: [], failuresOmitted: 10 });
    expect(described.status).toBe('partial');
    expect(described.finishedAt).toBeInstanceOf(Date);
  });

  test('mergeDetail keeps what detail held and adds the patch', async () => {
    const run = await runStore.createRun({ kind: 'mainFolder', detail: { target: 'Videos', tvFolder: 'TV Shows' } });
    await runStore.mergeDetail(run, { servers: [] });

    expect(runStore.detailOf(run)).toEqual({ target: 'Videos', tvFolder: 'TV Shows', servers: [] });
  });

  test('describeRun parses detail and failures and tolerates null in both', () => {
    const base = {
      id: 3, kind: 'channel', scope: 'UC1', status: 'failed', total: 2, moved: 0, failed: 2, error: 'Stopped',
      started_at: new Date('2026-12-04T10:00:00Z'), finished_at: null,
    };

    expect(runStore.describeRun({ ...base, detail: null, failures: null })).toEqual({
      id: 3, kind: 'channel', scope: 'UC1', label: 'UC1', status: 'failed', total: 2, moved: 0, failed: 2,
      error: 'Stopped', startedAt: base.started_at, finishedAt: null, failures: [], failuresOmitted: 0, detail: {},
    });
    const described = runStore.describeRun({
      ...base, detail: JSON.stringify({ label: 'Chan', failuresOmitted: 4 }), failures: JSON.stringify([failure(1)]),
    });
    expect(described.label).toBe('Chan');
    expect(described.failures).toEqual([failure(1)]);
    expect(described.failuresOmitted).toBe(4);
  });

  test('describeRun labels a main folder run without a stored label', () => {
    expect(runStore.describeRun({ id: 1, kind: 'mainFolder', scope: '', detail: '{}', failures: '[]' }).label)
      .toBe('the main folder');
  });

  test('describeRun answers null for no row', () => {
    expect(runStore.describeRun(null)).toBeNull();
  });

  test('findRun, findRunning and latestRun read the rows of a scope', async () => {
    const first = await runStore.createRun({ kind: 'channel', scope: 'UC1' });
    const other = await runStore.createRun({ kind: 'channel', scope: 'UC2' });
    const second = await runStore.createRun({ kind: 'channel', scope: 'UC1' });
    await runStore.finishRun(other, { status: 'completed' });

    expect(await runStore.findRun(second.id)).toBe(second);
    expect(await runStore.findRun(99)).toBeNull();
    expect((await runStore.findRunning()).map((row) => row.id)).toEqual([first.id, second.id]);
    expect(await runStore.latestRun('channel', 'UC1')).toBe(second);
    expect(await runStore.latestRun('mainFolder', '')).toBeNull();
  });

  describe('unmovedFor', () => {
    test('reports the latest run of the scope when it ended partial', async () => {
      const run = await runStore.createRun({ kind: 'channel', scope: 'UC1' });
      await runStore.updateProgress(run, { total: 3, moved: 2, failed: 1 });
      await runStore.finishRun(run, { status: 'partial', failures: [failure(1)] });

      expect(await runStore.unmovedFor('channel', 'UC1')).toEqual({ runId: run.id, moved: 2, failed: 1, status: 'partial' });
    });

    test('reports a failed run that has failed videos', async () => {
      const run = await runStore.createRun({ kind: 'channel', scope: 'UC1' });
      await runStore.updateProgress(run, { total: 2, moved: 0, failed: 2 });
      await runStore.finishRun(run, { status: 'failed', failures: [failure(1), failure(2)] });

      expect(await runStore.unmovedFor('channel', 'UC1')).toEqual({ runId: run.id, moved: 0, failed: 2, status: 'failed' });
    });

    test('is null for a failed run with no failed video', async () => {
      const run = await runStore.createRun({ kind: 'channel', scope: 'UC1' });
      await runStore.finishRun(run, { status: 'failed', error: 'Stopped' });

      expect(await runStore.unmovedFor('channel', 'UC1')).toBeNull();
    });

    test('is null after a later completed run of the same scope', async () => {
      const partial = await runStore.createRun({ kind: 'channel', scope: 'UC1' });
      await runStore.updateProgress(partial, { total: 3, moved: 2, failed: 1 });
      await runStore.finishRun(partial, { status: 'partial', failures: [failure(1)] });
      const later = await runStore.createRun({ kind: 'channel', scope: 'UC1' });
      await runStore.updateProgress(later, { total: 1, moved: 1, failed: 0 });
      await runStore.finishRun(later, { status: 'completed' });

      expect(await runStore.unmovedFor('channel', 'UC1')).toBeNull();
    });

    test('looks past a refused settings save to the run before it', async () => {
      const partial = await runStore.createRun({ kind: 'channel', scope: 'UC1' });
      await runStore.updateProgress(partial, { total: 3, moved: 2, failed: 1 });
      await runStore.finishRun(partial, { status: 'partial', failures: [failure(1)] });
      const refused = await runStore.createRun({ kind: 'channel', scope: 'UC1' });
      await runStore.finishRun(refused, { status: 'failed', error: 'Refused.', detail: { saveRefused: true } });
      const refusedAgain = await runStore.createRun({ kind: 'channel', scope: 'UC1' });
      await runStore.finishRun(refusedAgain, { status: 'failed', error: 'Refused.', detail: { saveRefused: true } });

      expect(await runStore.unmovedFor('channel', 'UC1')).toEqual({ runId: partial.id, moved: 2, failed: 1, status: 'partial' });
    });

    test('is null when only refused settings saves were recorded', async () => {
      const refused = await runStore.createRun({ kind: 'channel', scope: 'UC1' });
      await runStore.finishRun(refused, { status: 'failed', error: 'Refused.', detail: { saveRefused: true } });

      expect(await runStore.unmovedFor('channel', 'UC1')).toBeNull();
    });

    test('reads a title show run of the channel when asked for both channel kinds', async () => {
      const run = await runStore.createRun({ kind: 'titleShows', scope: 'UC1' });
      await runStore.updateProgress(run, { total: 3, moved: 1, failed: 2 });
      await runStore.finishRun(run, { status: 'partial', failures: [failure(1)] });

      expect(await runStore.unmovedFor(['channel', 'titleShows'], 'UC1')).toEqual({ runId: run.id, moved: 1, failed: 2, status: 'partial' });
      expect(await runStore.unmovedFor('channel', 'UC1')).toBeNull();
    });

    test('lets the latest run of either kind decide', async () => {
      const partial = await runStore.createRun({ kind: 'titleShows', scope: 'UC1' });
      await runStore.updateProgress(partial, { total: 3, moved: 1, failed: 2 });
      await runStore.finishRun(partial, { status: 'partial', failures: [failure(1)] });
      const later = await runStore.createRun({ kind: 'channel', scope: 'UC1' });
      await runStore.finishRun(later, { status: 'completed' });

      expect(await runStore.unmovedFor(['channel', 'titleShows'], 'UC1')).toBeNull();
    });

    test('looks past a refused title show save to the channel run before it', async () => {
      const partial = await runStore.createRun({ kind: 'channel', scope: 'UC1' });
      await runStore.updateProgress(partial, { total: 3, moved: 2, failed: 1 });
      await runStore.finishRun(partial, { status: 'partial', failures: [failure(1)] });
      const refused = await runStore.createRun({ kind: 'titleShows', scope: 'UC1' });
      await runStore.finishRun(refused, { status: 'failed', error: 'Refused.', detail: { saveRefused: true } });

      expect(await runStore.unmovedFor(['channel', 'titleShows'], 'UC1')).toEqual({ runId: partial.id, moved: 2, failed: 1, status: 'partial' });
    });

    test('is null for a scope with no run, and ignores other scopes', async () => {
      const run = await runStore.createRun({ kind: 'channel', scope: 'UC2' });
      await runStore.updateProgress(run, { total: 1, moved: 0, failed: 1 });
      await runStore.finishRun(run, { status: 'failed', failures: [failure(1)] });

      expect(await runStore.unmovedFor('channel', 'UC1')).toBeNull();
      expect(ReorganizeRun.findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { kind: 'channel', scope: 'UC1' } }));
    });
  });
});
