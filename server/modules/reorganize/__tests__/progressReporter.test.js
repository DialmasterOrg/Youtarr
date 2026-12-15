jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock('../../messageEmitter', () => ({ emitMessage: jest.fn() }));
jest.mock('../runStore', () => ({ updateProgress: jest.fn() }));

describe('reorganize progressReporter', () => {
  let ProgressReporter;
  let messageEmitter;
  let runStore;
  let logger;
  let reporter;

  const run = { id: 7, total: 0, moved: 0, failed: 0 };
  const job = { kind: 'channel', scope: 'UC1', label: 'Chan' };
  const done = { total: 3, moved: 3, failed: 0 };
  const payloads = () => messageEmitter.emitMessage.mock.calls.map((call) => call[4]);

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    jest.useFakeTimers();
    messageEmitter = require('../../messageEmitter');
    runStore = require('../runStore');
    logger = require('../../../logger');
    runStore.updateProgress.mockResolvedValue(undefined);
    ({ ProgressReporter } = require('../progressReporter'));
    reporter = new ProgressReporter(run, job, 0);
  });

  afterEach(() => {
    reporter.stop('completed', done);
    jest.useRealTimers();
  });

  test('announces the run when it starts', () => {
    reporter.start();

    expect(messageEmitter.emitMessage).toHaveBeenCalledWith('broadcast', null, 'reorganize', 'reorganizeProgress', {
      runId: 7, kind: 'channel', scope: 'UC1', label: 'Chan', status: 'running', total: 0, moved: 0, failed: 0,
    });
  });

  test('stores every update but broadcasts at most once a second', async () => {
    reporter.start();
    await reporter.update({ total: 3, moved: 1, failed: 0 });
    jest.advanceTimersByTime(999);
    await reporter.update({ total: 3, moved: 2, failed: 0 });
    jest.advanceTimersByTime(1);
    await reporter.update({ total: 3, moved: 3, failed: 0 });

    expect(runStore.updateProgress).toHaveBeenCalledTimes(3);
    expect(runStore.updateProgress).toHaveBeenLastCalledWith(run, { total: 3, moved: 3, failed: 0 });
    expect(payloads().map((payload) => payload.moved)).toEqual([0, 3]);
  });

  test('broadcasts at least every 5 seconds while running, and once at the end', () => {
    reporter.start();
    jest.advanceTimersByTime(5000);
    expect(messageEmitter.emitMessage).toHaveBeenCalledTimes(2);
    jest.advanceTimersByTime(4999);
    expect(messageEmitter.emitMessage).toHaveBeenCalledTimes(2);
    jest.advanceTimersByTime(1);
    expect(messageEmitter.emitMessage).toHaveBeenCalledTimes(3);

    reporter.stop('partial', { total: 3, moved: 2, failed: 1 });
    jest.advanceTimersByTime(20000);

    expect(messageEmitter.emitMessage).toHaveBeenCalledTimes(4);
    expect(payloads()[3]).toEqual(expect.objectContaining({ status: 'partial', total: 3, moved: 2, failed: 1 }));
  });

  test('adds what moved before a restart to the counts it stores', async () => {
    reporter = new ProgressReporter({ ...run, total: 5, moved: 2 }, job, 2);
    reporter.start();
    await reporter.update({ total: 3, moved: 1, failed: 0 });

    expect(payloads()[0]).toEqual(expect.objectContaining({ total: 5, moved: 2 }));
    expect(runStore.updateProgress).toHaveBeenLastCalledWith(expect.anything(), { total: 5, moved: 3, failed: 0 });
  });

  test('a throwing broadcast never throws', async () => {
    messageEmitter.emitMessage.mockImplementation(() => { throw new Error('no socket'); });

    expect(() => reporter.start()).not.toThrow();
    jest.advanceTimersByTime(1000);
    await expect(reporter.update({ total: 1, moved: 1, failed: 0 })).resolves.toBeUndefined();
    expect(() => jest.advanceTimersByTime(5000)).not.toThrow();
    expect(() => reporter.stop('completed', { total: 1, moved: 1, failed: 0 })).not.toThrow();
  });

  test('a failed row write never throws', async () => {
    runStore.updateProgress.mockRejectedValue(new Error('database gone'));
    reporter.start();

    await expect(reporter.update({ total: 1, moved: 0, failed: 1 })).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ runId: 7 }), expect.any(String));
  });
});
