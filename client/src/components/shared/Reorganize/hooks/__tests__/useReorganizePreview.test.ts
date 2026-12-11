import { act, renderHook, waitFor } from '@testing-library/react';
import { BLOCKED_RECHECK_MS, useReorganizePreview } from '../useReorganizePreview';
import type { ReorganizeChange } from '../../../../../types/reorganize';

jest.mock('axios', () => ({ post: jest.fn() }));

const axios = require('axios');

const CHANGE: ReorganizeChange = { kind: 'channel', channelId: 'UC1', layout: 'tv' };
const PREVIEW = { kind: 'channel', needed: true, blocked: null };
const BLOCKED = { ...PREVIEW, blocked: { reason: 'download-running', message: 'Wait for running and queued downloads to finish, then try again.' } };

describe('useReorganizePreview', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('previews the change', async () => {
    axios.post.mockResolvedValueOnce({ data: PREVIEW });

    const { result } = renderHook(() => useReorganizePreview('token', CHANGE, { enabled: true }));

    await waitFor(() => expect(result.current.preview).toEqual(PREVIEW));
    expect(axios.post).toHaveBeenCalledWith('/api/tv/reorganize/preview', { change: CHANGE }, { headers: { 'x-access-token': 'token' } });
    expect(result.current.loading).toBe(false);
  });

  test('does nothing while disabled, without a change or without a token', () => {
    renderHook(() => useReorganizePreview('token', CHANGE, { enabled: false }));
    renderHook(() => useReorganizePreview('token', null, { enabled: true }));
    renderHook(() => useReorganizePreview(null, CHANGE, { enabled: true }));

    expect(axios.post).not.toHaveBeenCalled();
  });

  test("shows the server's refusal", async () => {
    axios.post.mockRejectedValueOnce({ response: { status: 400, data: { error: 'Name the TV shows folder.' } } });

    const { result } = renderHook(() => useReorganizePreview('token', CHANGE, { enabled: true }));

    await waitFor(() => expect(result.current.error).toBe('Name the TV shows folder.'));
    expect(result.current.preview).toBeNull();
  });

  test('falls back to its own text, never the transport message', async () => {
    axios.post.mockRejectedValueOnce(Object.assign(new Error('Request failed with status code 502'), { response: { status: 502 } }));

    const { result } = renderHook(() => useReorganizePreview('token', CHANGE, { enabled: true }));

    await waitFor(() => expect(result.current.error).toBe('Failed to preview the move'));
  });

  test('previews again on refetch', async () => {
    axios.post.mockResolvedValueOnce({ data: PREVIEW }).mockResolvedValueOnce({ data: { ...PREVIEW, needed: false } });
    const { result } = renderHook(() => useReorganizePreview('token', CHANGE, { enabled: true }));
    await waitFor(() => expect(result.current.preview).toEqual(PREVIEW));

    await act(async () => { await result.current.refetch(); });

    expect(result.current.preview).toEqual({ ...PREVIEW, needed: false });
  });

  describe('a changed change', () => {
    const OTHER: ReorganizeChange = { kind: 'mainFolder', tvFolder: null, target: 'Media' };
    const renderChanging = (keepWhileReloading?: boolean) => renderHook(
      ({ change }: { change: ReorganizeChange }) => useReorganizePreview('token', change, { enabled: true, keepWhileReloading }),
      { initialProps: { change: CHANGE as ReorganizeChange } },
    );

    test('clears the preview while the new one loads', async () => {
      axios.post.mockResolvedValueOnce({ data: PREVIEW }).mockReturnValueOnce(new Promise(() => undefined));
      const { result, rerender } = renderChanging();
      await waitFor(() => expect(result.current.preview).toEqual(PREVIEW));

      rerender({ change: OTHER });

      expect(result.current.preview).toBeNull();
      expect(result.current.loading).toBe(true);
    });

    test('with keepWhileReloading keeps the last preview until the new one answers', async () => {
      const next = { ...PREVIEW, needed: false };
      axios.post.mockResolvedValueOnce({ data: PREVIEW }).mockResolvedValueOnce({ data: next });
      const { result, rerender } = renderChanging(true);
      await waitFor(() => expect(result.current.preview).toEqual(PREVIEW));

      rerender({ change: OTHER });

      expect(result.current.preview).toEqual(PREVIEW);
      expect(result.current.loading).toBe(true);
      await waitFor(() => expect(result.current.preview).toEqual(next));
    });

    test('says whether the held preview answers the change asked for now', async () => {
      axios.post.mockResolvedValueOnce({ data: PREVIEW }).mockReturnValueOnce(new Promise(() => undefined));
      const { result, rerender } = renderChanging(true);
      await waitFor(() => expect(result.current.current).toBe(true));

      rerender({ change: OTHER });

      expect(result.current.preview).toEqual(PREVIEW);
      expect(result.current.current).toBe(false);
    });

    test('with keepWhileReloading, a hook that stops being active drops its kept preview', async () => {
      axios.post.mockResolvedValueOnce({ data: PREVIEW });
      const { result, rerender } = renderHook(
        ({ enabled }: { enabled: boolean }) => useReorganizePreview('token', CHANGE, { enabled, keepWhileReloading: true }),
        { initialProps: { enabled: true } },
      );
      await waitFor(() => expect(result.current.preview).toEqual(PREVIEW));

      rerender({ enabled: false });

      expect(result.current.preview).toBeNull();
      expect(result.current.current).toBe(false);
    });

    test('reports the status of a failed preview', async () => {
      axios.post.mockRejectedValueOnce({ response: { status: 400, data: { error: 'Refused.' } } });
      const { result } = renderChanging();
      await waitFor(() => expect(result.current.errorStatus).toBe(400));
    });

    test('with keepWhileReloading a refusal still clears it', async () => {
      axios.post.mockResolvedValueOnce({ data: PREVIEW })
        .mockRejectedValueOnce({ response: { status: 400, data: { error: 'Refused.' } } });
      const { result, rerender } = renderChanging(true);
      await waitFor(() => expect(result.current.preview).toEqual(PREVIEW));

      rerender({ change: OTHER });

      await waitFor(() => expect(result.current.error).toBe('Refused.'));
      expect(result.current.preview).toBeNull();
    });
  });

  describe('a blocked preview', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.runOnlyPendingTimers();
      jest.useRealTimers();
    });

    test('is previewed again every 5 seconds until nothing blocks it', async () => {
      axios.post
        .mockResolvedValueOnce({ data: BLOCKED })
        .mockResolvedValueOnce({ data: BLOCKED })
        .mockResolvedValueOnce({ data: PREVIEW });
      const { result } = renderHook(() => useReorganizePreview('token', CHANGE, { enabled: true }));
      await waitFor(() => expect(result.current.preview?.blocked).toBeTruthy());

      await act(async () => { jest.advanceTimersByTime(BLOCKED_RECHECK_MS); });
      await waitFor(() => expect(axios.post).toHaveBeenCalledTimes(2));
      await act(async () => { jest.advanceTimersByTime(BLOCKED_RECHECK_MS); });

      await waitFor(() => expect(result.current.preview?.blocked).toBeNull());
      expect(axios.post).toHaveBeenCalledTimes(3);
      await act(async () => { jest.advanceTimersByTime(BLOCKED_RECHECK_MS * 3); });
      expect(axios.post).toHaveBeenCalledTimes(3);
    });

    test('keeps the preview when a recheck fails, and checks again', async () => {
      axios.post
        .mockResolvedValueOnce({ data: BLOCKED })
        .mockRejectedValueOnce({ response: { status: 500, data: { error: 'Failed to preview the move' } } })
        .mockResolvedValueOnce({ data: PREVIEW });
      const { result } = renderHook(() => useReorganizePreview('token', CHANGE, { enabled: true }));
      await waitFor(() => expect(result.current.preview).toEqual(BLOCKED));

      await act(async () => { jest.advanceTimersByTime(BLOCKED_RECHECK_MS); });
      await waitFor(() => expect(axios.post).toHaveBeenCalledTimes(2));
      expect(result.current.preview).toEqual(BLOCKED);
      expect(result.current.error).toBeNull();

      await act(async () => { jest.advanceTimersByTime(BLOCKED_RECHECK_MS); });
      await waitFor(() => expect(result.current.preview?.blocked).toBeNull());
    });

    test.each([400, 404])('stops checking and shows the refusal when a recheck is refused with %s', async (status) => {
      const refusal = '__TV Shows already exists. Choose another name for the TV shows folder.';
      axios.post
        .mockResolvedValueOnce({ data: BLOCKED })
        .mockRejectedValueOnce({ response: { status, data: { error: refusal } } })
        .mockResolvedValue({ data: PREVIEW });
      const { result } = renderHook(() => useReorganizePreview('token', CHANGE, { enabled: true }));
      await waitFor(() => expect(result.current.preview).toEqual(BLOCKED));

      await act(async () => { jest.advanceTimersByTime(BLOCKED_RECHECK_MS); });
      await waitFor(() => expect(result.current.error).toBe(refusal));
      expect(result.current.preview).toBeNull();
      await act(async () => { jest.advanceTimersByTime(BLOCKED_RECHECK_MS * 3); });

      expect(axios.post).toHaveBeenCalledTimes(2);
    });

    test('stops checking once unmounted', async () => {
      axios.post.mockResolvedValue({ data: BLOCKED });
      const { result, unmount } = renderHook(() => useReorganizePreview('token', CHANGE, { enabled: true }));
      await waitFor(() => expect(result.current.preview?.blocked).toBeTruthy());

      unmount();
      await act(async () => { jest.advanceTimersByTime(BLOCKED_RECHECK_MS * 3); });

      expect(axios.post).toHaveBeenCalledTimes(1);
    });
  });
});
