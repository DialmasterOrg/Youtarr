import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import WebSocketContext from '../../../../../contexts/WebSocketContext';
import { createMockWebSocketContext, deliverSocketMessage } from '../../../../../test-utils';
import { RUN_REFETCH_MIN_MS, WATCH_RESTORE_REFRESH_MS, useReorganizeRun } from '../useReorganizeRun';

jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn() }));

const axios = require('axios');

const RUN = {
  id: 3, kind: 'channel', scope: 'UC1', label: 'Rick Astley', status: 'running', total: 10, moved: 0, failed: 0, error: null,
  startedAt: null, finishedAt: null, failures: [], failuresOmitted: 0, detail: {}, watchState: [],
};
const progress = (fields: Record<string, unknown> = {}) => ({
  type: 'reorganizeProgress',
  payload: { runId: 3, kind: 'channel', scope: 'UC1', label: 'Rick Astley', status: 'running', total: 10, moved: 1, failed: 0, ...fields },
});

function setup(runId: number | null = 3, options?: { refreshWatchRestores: boolean }) {
  const socket = createMockWebSocketContext();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <WebSocketContext.Provider value={socket}>{children}</WebSocketContext.Provider>
  );
  const view = renderHook(
    ({ id }: { id: number | null }) => useReorganizeRun('token', id, options),
    { wrapper, initialProps: { id: runId } }
  );
  return { socket, ...view };
}

describe('useReorganizeRun', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    axios.get.mockResolvedValue({ data: RUN });
  });

  test('loads the run', async () => {
    const { result } = setup();

    await waitFor(() => expect(result.current.run).toEqual(RUN));
    expect(axios.get).toHaveBeenCalledWith('/api/tv/reorganize/runs/3', { headers: { 'x-access-token': 'token' } });
    expect(result.current.loading).toBe(false);
  });

  test('loads nothing without a run id', () => {
    setup(null);

    expect(axios.get).not.toHaveBeenCalled();
  });

  test("shows the server's text when the run cannot be loaded", async () => {
    axios.get.mockRejectedValueOnce({ response: { status: 404, data: { error: 'Move not found' } } });
    const { result } = setup();

    await waitFor(() => expect(result.current.error).toBe('Move not found'));
  });

  describe('progress messages', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.runOnlyPendingTimers();
      jest.useRealTimers();
    });

    test('ten messages inside a second cause one fetch, and a final one causes one more', async () => {
      const { socket, result } = setup();
      await waitFor(() => expect(result.current.run).toEqual(RUN));
      act(() => { jest.advanceTimersByTime(RUN_REFETCH_MIN_MS + 500); });
      axios.get.mockClear();

      for (let moved = 1; moved <= 10; moved += 1) {
        act(() => {
          deliverSocketMessage(socket, progress({ moved }));
          jest.advanceTimersByTime(90);
        });
      }
      await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(1));

      axios.get.mockResolvedValue({ data: { ...RUN, status: 'completed', moved: 10 } });
      act(() => deliverSocketMessage(socket, progress({ status: 'completed', moved: 10 })));

      await waitFor(() => expect(result.current.run?.status).toBe('completed'));
      expect(axios.get).toHaveBeenCalledTimes(2);
    });

    test('takes the counts of a message for its run at once', async () => {
      const { socket, result } = setup();
      await waitFor(() => expect(result.current.run).toEqual(RUN));

      act(() => deliverSocketMessage(socket, progress({ moved: 4, failed: 1 })));

      expect(result.current.run).toMatchObject({ moved: 4, failed: 1, total: 10 });
    });

    test('reads the run again for a repeated final message, even inside the throttle window', async () => {
      const { socket, result } = setup();
      await waitFor(() => expect(result.current.run).toEqual(RUN));
      const done = { ...RUN, status: 'completed', moved: 10 };
      axios.get.mockClear();
      axios.get.mockResolvedValueOnce({ data: done });

      act(() => deliverSocketMessage(socket, progress({ status: 'completed', moved: 10 })));
      await waitFor(() => expect(result.current.run).toEqual(done));
      expect(result.current.run?.detail.scans).toBeUndefined();

      const scanned = { ...done, detail: { scans: [{ serverType: 'emby', ok: false, error: 'HTTP 401' }] } };
      axios.get.mockResolvedValueOnce({ data: scanned });
      act(() => {
        jest.advanceTimersByTime(300);
        deliverSocketMessage(socket, progress({ status: 'completed', moved: 10 }));
      });

      await waitFor(() => expect(result.current.run).toEqual(scanned));
      expect(axios.get).toHaveBeenCalledTimes(2);
    });

    test("ignores another run's messages", async () => {
      const { socket, result } = setup();
      await waitFor(() => expect(result.current.run).toEqual(RUN));
      act(() => { jest.advanceTimersByTime(RUN_REFETCH_MIN_MS + 500); });
      axios.get.mockClear();

      act(() => deliverSocketMessage(socket, progress({ runId: 9, status: 'completed' })));

      expect(axios.get).not.toHaveBeenCalled();
      expect(result.current.run).toEqual(RUN);
    });
  });

  describe('watch state restores still waiting', () => {
    const waiting = { serverType: 'jellyfin', held: 2, restored: 0, pending: 2, unchanged: 0 };
    const restored = { serverType: 'jellyfin', held: 2, restored: 2, pending: 0, unchanged: 0 };
    const DONE = { ...RUN, status: 'completed', moved: 10, total: 10 };
    const REFRESH = { refreshWatchRestores: true };
    const tick = () => act(async () => { jest.advanceTimersByTime(WATCH_RESTORE_REFRESH_MS); });

    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(async () => {
      await act(async () => { jest.runOnlyPendingTimers(); });
      jest.useRealTimers();
    });

    test('reads the run again every 30 seconds and shows the new counts', async () => {
      axios.get.mockResolvedValueOnce({ data: { ...DONE, watchState: [waiting] } })
        .mockResolvedValueOnce({ data: { ...DONE, watchState: [{ ...waiting, restored: 1, pending: 1 }] } });
      const { result } = setup(3, REFRESH);
      await waitFor(() => expect(result.current.run?.watchState).toEqual([waiting]));

      await act(async () => { jest.advanceTimersByTime(WATCH_RESTORE_REFRESH_MS - 1); });
      expect(axios.get).toHaveBeenCalledTimes(1);
      await act(async () => { jest.advanceTimersByTime(1); });

      expect(axios.get).toHaveBeenCalledTimes(2);
      expect(result.current.run?.watchState).toEqual([{ ...waiting, restored: 1, pending: 1 }]);
    });

    test('stops once nothing is waiting', async () => {
      axios.get.mockResolvedValueOnce({ data: { ...DONE, watchState: [waiting] } })
        .mockResolvedValueOnce({ data: { ...DONE, watchState: [restored] } });
      const { result } = setup(3, REFRESH);
      await waitFor(() => expect(result.current.run?.watchState).toEqual([waiting]));

      await tick();
      expect(result.current.run?.watchState).toEqual([restored]);
      await tick();
      await tick();

      expect(axios.get).toHaveBeenCalledTimes(2);
    });

    test('reads nothing again when nothing is waiting', async () => {
      axios.get.mockResolvedValue({ data: { ...DONE, watchState: [restored] } });
      const { result } = setup(3, REFRESH);
      await waitFor(() => expect(result.current.run).not.toBeNull());

      await tick();
      await tick();

      expect(axios.get).toHaveBeenCalledTimes(1);
    });

    test('reads nothing again while the move still runs', async () => {
      axios.get.mockResolvedValue({ data: { ...RUN, watchState: [waiting] } });
      const { result } = setup(3, REFRESH);
      await waitFor(() => expect(result.current.run).not.toBeNull());

      await tick();

      expect(axios.get).toHaveBeenCalledTimes(1);
    });

    test('reads nothing again for a caller that does not show the restores', async () => {
      axios.get.mockResolvedValue({ data: { ...DONE, watchState: [waiting] } });
      const { result } = setup(3);
      await waitFor(() => expect(result.current.run).not.toBeNull());
      expect(jest.getTimerCount()).toBe(0);

      await tick();
      await tick();

      expect(axios.get).toHaveBeenCalledTimes(1);
    });

    test('sets no timer while a library edit is To do, and refreshes once none is', async () => {
      const edit = {
        serverType: 'jellyfin', serverName: 'Jellyfin', downloadsPath: '/yt', libraryId: '1', libraryName: 'Youtarr',
        location: '/yt', state: 'todo', videosFolders: ['Videos'],
      };
      const mainRun = (state: string) => ({ ...DONE, kind: 'mainFolder', scope: '', libraryEdits: [{ ...edit, state }], watchState: [waiting] });
      axios.get.mockResolvedValue({ data: mainRun('todo') });
      const { result } = setup(3, REFRESH);
      await waitFor(() => expect(result.current.run).not.toBeNull());
      expect(jest.getTimerCount()).toBe(0);
      await tick();
      expect(axios.get).toHaveBeenCalledTimes(1);

      axios.get.mockResolvedValue({ data: mainRun('done') });
      await act(async () => { await result.current.refetch(); });
      await tick();

      expect(axios.get).toHaveBeenCalledTimes(3);
    });

    test('sends no second read while the last one has not answered', async () => {
      axios.get.mockResolvedValueOnce({ data: { ...DONE, watchState: [waiting] } })
        .mockReturnValueOnce(new Promise(() => {}));
      const { result } = setup(3, REFRESH);
      await waitFor(() => expect(result.current.run).not.toBeNull());

      await tick();
      await tick();

      expect(axios.get).toHaveBeenCalledTimes(2);
    });

    test('stops when the dialog closes', async () => {
      axios.get.mockResolvedValue({ data: { ...DONE, watchState: [waiting] } });
      const { result, rerender } = setup(3, REFRESH);
      await waitFor(() => expect(result.current.run).not.toBeNull());

      rerender({ id: null });
      await tick();
      await tick();

      expect(axios.get).toHaveBeenCalledTimes(1);
    });

    test('stops when unmounted', async () => {
      axios.get.mockResolvedValue({ data: { ...DONE, watchState: [waiting] } });
      const { result, unmount } = setup(3, REFRESH);
      await waitFor(() => expect(result.current.run).not.toBeNull());

      unmount();
      await tick();
      await tick();

      expect(axios.get).toHaveBeenCalledTimes(1);
    });
  });

  test('loads the run again after a reconnect', async () => {
    const { socket, result } = setup();
    await waitFor(() => expect(result.current.run).toEqual(RUN));

    act(() => deliverSocketMessage(socket, { type: 'connectionRestored' }));

    await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(2));
  });

  test('retry posts to the retry route and resolves the new run id', async () => {
    axios.post.mockResolvedValueOnce({ data: { runId: 8 } });
    const { result } = setup();
    await waitFor(() => expect(result.current.run).toEqual(RUN));

    let next: number | undefined;
    await act(async () => { next = await result.current.retry(); });

    expect(next).toBe(8);
    expect(axios.post).toHaveBeenCalledWith('/api/tv/reorganize/runs/3/retry', undefined, { headers: { 'x-access-token': 'token' } });
    expect(result.current.retrying).toBe(false);
  });

  test("a refused retry rejects with the server's text", async () => {
    axios.post.mockRejectedValueOnce({
      response: { status: 409, data: { error: 'Downloads are being moved. Try again when that finishes.', code: 'moving-downloads' } },
    });
    const { result } = setup();
    await waitFor(() => expect(result.current.run).toEqual(RUN));

    let caught: unknown;
    await act(async () => {
      try {
        await result.current.retry();
      } catch (err: unknown) {
        caught = err;
      }
    });

    expect((caught as Error).message).toBe('Downloads are being moved. Try again when that finishes.');
  });

  test('after unmount, a late answer, a progress message and a retry answer change nothing and ask nothing', async () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    let answer: (value: unknown) => void = () => {};
    axios.get.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    let answerRetry: (value: unknown) => void = () => {};
    axios.post.mockReturnValueOnce(new Promise((resolve) => { answerRetry = resolve; }));
    const { socket, result, unmount } = setup();
    let retried: Promise<number> | undefined;
    act(() => { retried = result.current.retry(); });

    unmount();
    await act(async () => {
      answer({ data: RUN });
      answerRetry({ data: { runId: 8 } });
      await retried;
    });
    act(() => deliverSocketMessage(socket, progress({ status: 'completed' })));

    expect(result.current.run).toBeNull();
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  test('loads the new run when the run id changes', async () => {
    const { result, rerender } = setup();
    await waitFor(() => expect(result.current.run).toEqual(RUN));
    axios.get.mockResolvedValueOnce({ data: { ...RUN, id: 8 } });

    rerender({ id: 8 });

    await waitFor(() => expect(result.current.run?.id).toBe(8));
    expect(axios.get).toHaveBeenLastCalledWith('/api/tv/reorganize/runs/8', { headers: { 'x-access-token': 'token' } });
  });
});
