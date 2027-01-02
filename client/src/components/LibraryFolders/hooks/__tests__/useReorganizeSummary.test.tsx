import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import WebSocketContext from '../../../../contexts/WebSocketContext';
import { createMockWebSocketContext, deliverSocketMessage } from '../../../../test-utils';
import type { ReorganizeRun } from '../../../../types/reorganize';
import { useReorganizeSummary } from '../useReorganizeSummary';
import { WATCH_RESTORE_REFRESH_MS } from '../../../shared/Reorganize/hooks/useReorganizeRun';

jest.mock('axios', () => ({ get: jest.fn() }));

const axios = require('axios');

const SUMMARY_URL = '/api/tv/reorganize/summary';
const RUN: ReorganizeRun = {
  id: 9, kind: 'mainFolder', scope: '', label: 'the main folder', status: 'completed', total: 3, moved: 3, failed: 0, error: null,
  startedAt: null, finishedAt: null, failures: [], failuresOmitted: 0, detail: { target: 'Videos', tvFolder: 'TV Shows', tvFolderCreated: true },
};
const SUMMARY = {
  activeRun: null,
  lastMainFolderRun: RUN,
  watchState: [{ serverType: 'jellyfin', held: 40, restored: 31, pending: 9, unchanged: 0 }],
};

const progress = (status: string) => ({
  type: 'reorganizeProgress',
  payload: { runId: 9, kind: 'mainFolder', scope: '', label: 'the main folder', status, total: 3, moved: 1, failed: 0 },
});

const summaryCalls = () => axios.get.mock.calls.filter(([url]: [string]) => url === SUMMARY_URL).length;

function setup(token: string | null = 'token') {
  const socket = createMockWebSocketContext();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <WebSocketContext.Provider value={socket}>{children}</WebSocketContext.Provider>
  );
  const view = renderHook(() => useReorganizeSummary(token), { wrapper });
  return { socket, ...view };
}

describe('useReorganizeSummary', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    axios.get.mockResolvedValue({ data: SUMMARY });
  });

  test('loads the summary once when it mounts', async () => {
    const { result } = setup();

    await waitFor(() => expect(result.current.summary).toEqual(SUMMARY));
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(axios.get).toHaveBeenCalledWith(SUMMARY_URL, { headers: { 'x-access-token': 'token' } });
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  test('a running progress message sends no request', async () => {
    const { socket, result } = setup();
    await waitFor(() => expect(result.current.summary).not.toBeNull());

    act(() => deliverSocketMessage(socket, progress('running')));

    expect(summaryCalls()).toBe(1);
  });

  test.each(['completed', 'partial', 'failed'])('a %s progress message loads it again, once', async (status) => {
    const { socket, result } = setup();
    await waitFor(() => expect(result.current.summary).not.toBeNull());

    act(() => deliverSocketMessage(socket, progress(status)));

    await waitFor(() => expect(summaryCalls()).toBe(2));
  });

  test('a change to the library folders loads it again', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.summary).not.toBeNull());

    act(() => { window.dispatchEvent(new Event('library-folders-updated')); });

    await waitFor(() => expect(summaryCalls()).toBe(2));
  });

  test('a reconnect loads it again, since a final message may have been missed', async () => {
    const { socket, result } = setup();
    await waitFor(() => expect(result.current.summary).not.toBeNull());

    act(() => deliverSocketMessage(socket, { type: 'connectionRestored' }));

    await waitFor(() => expect(summaryCalls()).toBe(2));
  });

  test('sends nothing without a token', () => {
    const { result } = setup(null);

    expect(axios.get).not.toHaveBeenCalled();
    expect(result.current.summary).toBeNull();
  });

  test('a failed request reports the server message and keeps no summary', async () => {
    axios.get.mockRejectedValue({ response: { status: 500, data: { error: 'Failed to load the move summary' } } });
    const { result } = setup();

    await waitFor(() => expect(result.current.error).toBe('Failed to load the move summary'));
    expect(result.current.summary).toBeNull();
  });

  test('an answer without lists reads as no runs and no restores', async () => {
    axios.get.mockResolvedValue({ data: {} });
    const { result } = setup();

    await waitFor(() => expect(result.current.summary).toEqual({ activeRun: null, lastMainFolderRun: null, watchState: [] }));
  });

  describe('watch state restores still waiting', () => {
    const restored = { serverType: 'jellyfin', held: 40, restored: 40, pending: 0, unchanged: 0 };
    const tick = () => act(async () => { jest.advanceTimersByTime(WATCH_RESTORE_REFRESH_MS); });

    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(async () => {
      await act(async () => { jest.runOnlyPendingTimers(); });
      jest.useRealTimers();
    });

    test('loads the summary again every 30 seconds and shows the new counts', async () => {
      const later = { ...SUMMARY, watchState: [{ ...SUMMARY.watchState[0], restored: 35, pending: 5 }] };
      axios.get.mockResolvedValueOnce({ data: SUMMARY }).mockResolvedValueOnce({ data: later });
      const { result } = setup();
      await waitFor(() => expect(result.current.summary).toEqual(SUMMARY));

      await act(async () => { jest.advanceTimersByTime(WATCH_RESTORE_REFRESH_MS - 1); });
      expect(summaryCalls()).toBe(1);
      await act(async () => { jest.advanceTimersByTime(1); });

      expect(summaryCalls()).toBe(2);
      expect(result.current.summary).toEqual(later);
    });

    test('stops once nothing is waiting', async () => {
      axios.get.mockResolvedValueOnce({ data: SUMMARY }).mockResolvedValueOnce({ data: { ...SUMMARY, watchState: [restored] } });
      const { result } = setup();
      await waitFor(() => expect(result.current.summary).toEqual(SUMMARY));

      await tick();
      await tick();
      await tick();

      expect(summaryCalls()).toBe(2);
    });

    test('a page where no move ever ran sends nothing more', async () => {
      axios.get.mockResolvedValue({ data: { activeRun: null, lastMainFolderRun: null, watchState: [] } });
      const { result } = setup();
      await waitFor(() => expect(result.current.summary).not.toBeNull());

      await tick();
      await tick();

      expect(axios.get).toHaveBeenCalledTimes(1);
      expect(jest.getTimerCount()).toBe(0);
    });

    test('sends no second request while the last one has not answered', async () => {
      axios.get.mockResolvedValueOnce({ data: SUMMARY }).mockReturnValueOnce(new Promise(() => {}));
      const { result } = setup();
      await waitFor(() => expect(result.current.summary).not.toBeNull());

      await tick();
      await tick();

      expect(summaryCalls()).toBe(2);
    });

    test('stops when unmounted', async () => {
      const { result, unmount } = setup();
      await waitFor(() => expect(result.current.summary).not.toBeNull());

      unmount();
      await tick();
      await tick();

      expect(summaryCalls()).toBe(1);
    });
  });

  test('stops listening when unmounted', async () => {
    const { socket, result, unmount } = setup();
    await waitFor(() => expect(result.current.summary).not.toBeNull());
    unmount();

    act(() => deliverSocketMessage(socket, progress('completed')));
    act(() => { window.dispatchEvent(new Event('library-folders-updated')); });

    expect(summaryCalls()).toBe(1);
  });
});
