import React from 'react';
import { renderHook, waitFor, act } from '@testing-library/react';
import WebSocketContext from '../../../../contexts/WebSocketContext';
import { createMockWebSocketContext, deliverSocketMessage } from '../../../../test-utils';
import type { ReorganizeProgressMessage } from '../../../../types/reorganize';
import { ReorganizeRequiredError } from '../../../shared/Reorganize/reorganizeErrors';

jest.mock('axios', () => ({
  get: jest.fn(),
  put: jest.fn(),
  isAxiosError: (e: unknown) => Boolean(e && (e as { isAxiosError?: boolean }).isAxiosError),
}));

const axios = require('axios');

import { useChannelTv } from '../useChannelTv';
import { SUBFOLDERS_UPDATED_EVENT } from '../../../../hooks/useSubfolders';

const TV_STATE = {
  layout: 'videos',
  libraryFolder: 'Kids',
  folderPath: null,
  show: null,
  tvFolders: ['TV'],
  defaultFolder: 'Kids',
  hasDownloads: false,
  canSwitch: true,
};

describe('useChannelTv', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    axios.get.mockResolvedValue({ data: TV_STATE });
  });

  test('loads the channel TV state', async () => {
    const { result } = renderHook(() => useChannelTv('UC1', 'token'));
    await waitFor(() => expect(result.current.tv).toEqual(TV_STATE));
    expect(axios.get).toHaveBeenCalledWith('/api/channels/UC1/tv', { headers: { 'x-access-token': 'token' } });
  });

  test('does not fetch while disabled', () => {
    renderHook(() => useChannelTv('UC1', 'token', false));
    expect(axios.get).not.toHaveBeenCalled();
  });

  test('shows the server message when loading fails', async () => {
    axios.get.mockRejectedValueOnce({ isAxiosError: true, response: { status: 404, data: { error: 'Channel not found' } } });
    const { result } = renderHook(() => useChannelTv('UC1', 'token'));
    await waitFor(() => expect(result.current.error).toBe('Channel not found'));
  });

  test('switches the layout and keeps the returned state', async () => {
    const tvAfter = { ...TV_STATE, layout: 'tv', libraryFolder: 'TV' };
    axios.put.mockResolvedValueOnce({ data: { settings: { sub_folder: 'TV' }, tv: tvAfter } });
    const { result } = renderHook(() => useChannelTv('UC1', 'token'));
    await waitFor(() => expect(result.current.tv).toEqual(TV_STATE));

    let switched;
    await act(async () => { switched = await result.current.switchLayout('tv', 'TV'); });

    expect(axios.put).toHaveBeenCalledWith(
      '/api/channels/UC1/tv/layout', { layout: 'tv', folder: 'TV' }, { headers: { 'x-access-token': 'token' } }
    );
    expect(switched).toEqual({ settings: { sub_folder: 'TV' }, tv: tvAfter });
    expect(result.current.tv).toEqual(tvAfter);
  });

  test('sends no folder when none is chosen', async () => {
    axios.put.mockResolvedValueOnce({ data: { settings: { sub_folder: 'TV' }, tv: TV_STATE } });
    const { result } = renderHook(() => useChannelTv('UC1', 'token'));
    await waitFor(() => expect(result.current.tv).not.toBeNull());

    await act(async () => { await result.current.switchLayout('videos'); });

    expect(axios.put.mock.calls[0][1]).toEqual({ layout: 'videos' });
  });

  test('throws the server refusal', async () => {
    axios.put.mockRejectedValueOnce({ isAxiosError: true, response: { status: 409, data: { error: 'has downloads' } } });
    const { result } = renderHook(() => useChannelTv('UC1', 'token'));
    await waitFor(() => expect(result.current.tv).not.toBeNull());

    await expect(result.current.switchLayout('tv')).rejects.toThrow('has downloads');
  });

  test("rejects with the server's change when the switch needs a move", async () => {
    const refusal = 'This channel has downloaded videos. Review the move to switch it.';
    const change = { kind: 'channel', channelId: 'UC1', subFolder: 'TV' };
    axios.put.mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 409, data: { error: refusal, code: 'REORGANIZE_REQUIRED', change } },
    });
    const { result } = renderHook(() => useChannelTv('UC1', 'token'));
    await waitFor(() => expect(result.current.tv).not.toBeNull());

    let caught: unknown = null;
    await act(async () => {
      caught = await result.current.switchLayout('tv').catch((err: unknown) => err);
    });

    expect(caught).toBeInstanceOf(ReorganizeRequiredError);
    expect((caught as ReorganizeRequiredError).change).toEqual(change);
    expect((caught as ReorganizeRequiredError).message).toBe(refusal);
  });

  test('refetches when a folder layout changes', async () => {
    renderHook(() => useChannelTv('UC1', 'token'));
    await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(1));

    act(() => { window.dispatchEvent(new Event(SUBFOLDERS_UPDATED_EVENT)); });

    await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(2));
  });

  test('keeps a switch result over an older refetch that finishes later', async () => {
    const tvAfter = { ...TV_STATE, layout: 'tv', libraryFolder: 'TV' };
    const { result } = renderHook(() => useChannelTv('UC1', 'token'));
    await waitFor(() => expect(result.current.tv).toEqual(TV_STATE));

    let resolveStaleFetch: (value: unknown) => void = () => {};
    axios.get.mockImplementationOnce(() => new Promise((resolve) => { resolveStaleFetch = resolve; }));
    act(() => { window.dispatchEvent(new Event(SUBFOLDERS_UPDATED_EVENT)); });
    axios.put.mockResolvedValueOnce({ data: { settings: { sub_folder: 'TV' }, tv: tvAfter } });
    await act(async () => { await result.current.switchLayout('tv'); });
    await act(async () => { resolveStaleFetch({ data: TV_STATE }); });

    expect(result.current.tv).toEqual(tvAfter);
  });

  describe('another channel', () => {
    const OTHER_TV_STATE = { ...TV_STATE, layout: 'tv', libraryFolder: 'TV' };
    const renderForChannel = () => renderHook(
      ({ id }: { id: string }) => useChannelTv(id, 'token'),
      { initialProps: { id: 'UC1' } }
    );

    test('shows no state until the new channel answers', async () => {
      const { result, rerender } = renderForChannel();
      await waitFor(() => expect(result.current.tv).toEqual(TV_STATE));

      let resolveOther: (value: unknown) => void = () => {};
      axios.get.mockImplementationOnce(() => new Promise((resolve) => { resolveOther = resolve; }));
      rerender({ id: 'UC2' });

      expect(result.current.tv).toBeNull();
      await act(async () => { resolveOther({ data: OTHER_TV_STATE }); });
      expect(result.current.tv).toEqual(OTHER_TV_STATE);
    });

    test("drops a late answer of the previous channel", async () => {
      let resolveFirst: (value: unknown) => void = () => {};
      axios.get.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }));
      let resolveOther: (value: unknown) => void = () => {};
      axios.get.mockImplementationOnce(() => new Promise((resolve) => { resolveOther = resolve; }));
      const { result, rerender } = renderForChannel();

      rerender({ id: 'UC2' });
      await act(async () => { resolveFirst({ data: TV_STATE }); });
      expect(result.current.tv).toBeNull();

      await act(async () => { resolveOther({ data: OTHER_TV_STATE }); });
      expect(result.current.tv).toEqual(OTHER_TV_STATE);
    });

    test('drops a late answer of the previous channel when the new one sends no request', async () => {
      let resolveFirst: (value: unknown) => void = () => {};
      axios.get.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }));
      const { result, rerender } = renderHook(
        ({ id, on }: { id: string; on: boolean }) => useChannelTv(id, 'token', on),
        { initialProps: { id: 'UC1', on: true } }
      );

      rerender({ id: 'UC2', on: false });
      await act(async () => { resolveFirst({ data: TV_STATE }); });

      expect(result.current.tv).toBeNull();
      expect(axios.get).toHaveBeenCalledTimes(1);
    });

    test('keeps the state on screen while the same channel reloads', async () => {
      const { result } = renderForChannel();
      await waitFor(() => expect(result.current.tv).toEqual(TV_STATE));

      axios.get.mockImplementationOnce(() => new Promise(() => {}));
      act(() => { window.dispatchEvent(new Event(SUBFOLDERS_UPDATED_EVENT)); });

      expect(result.current.loading).toBe(true);
      expect(result.current.tv).toEqual(TV_STATE);
    });
  });

  describe('move progress', () => {
    const progress = (overrides: Partial<ReorganizeProgressMessage> = {}): ReorganizeProgressMessage => ({
      runId: 3, kind: 'channel', scope: 'UC1', label: 'Rick Astley', status: 'running', total: 10, moved: 2, failed: 0, ...overrides,
    });

    const renderWithSocket = (enabled = true) => {
      const socket = createMockWebSocketContext();
      const wrapper = ({ children }: { children: React.ReactNode }) =>
        React.createElement(WebSocketContext.Provider, { value: socket }, children);
      const view = renderHook(
        ({ on }: { on: boolean }) => useChannelTv('UC1', 'token', on),
        { wrapper, initialProps: { on: enabled } }
      );
      const deliver = (message: ReorganizeProgressMessage) => act(() => {
        deliverSocketMessage(socket, { type: 'reorganizeProgress', payload: message });
      });
      return { ...view, deliver };
    };

    afterEach(() => {
      jest.restoreAllMocks();
    });

    test("refetches once when a move of this channel reaches its final status", async () => {
      const { result, deliver } = renderWithSocket();
      await waitFor(() => expect(result.current.tv).toEqual(TV_STATE));

      deliver(progress({ status: 'partial', failed: 2 }));

      expect(axios.get).toHaveBeenCalledTimes(2);
      expect(axios.get).toHaveBeenLastCalledWith('/api/channels/UC1/tv', { headers: { 'x-access-token': 'token' } });
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(axios.get).toHaveBeenCalledTimes(2);
    });

    test('does not refetch for a move of another channel', async () => {
      const { result, deliver } = renderWithSocket();
      await waitFor(() => expect(result.current.tv).toEqual(TV_STATE));

      deliver(progress({ scope: 'UC2', status: 'completed' }));

      expect(axios.get).toHaveBeenCalledTimes(1);
    });

    test('refetches when a main folder move ends, since it covers every channel', async () => {
      const { result, deliver } = renderWithSocket();
      await waitFor(() => expect(result.current.tv).toEqual(TV_STATE));

      deliver(progress({ kind: 'mainFolder', scope: '', status: 'completed' }));

      expect(axios.get).toHaveBeenCalledTimes(2);
      await waitFor(() => expect(result.current.loading).toBe(false));
    });

    test('refetches at most once every 2 seconds while a move of this channel runs', async () => {
      const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
      const { result, deliver } = renderWithSocket();
      await waitFor(() => expect(result.current.tv).toEqual(TV_STATE));

      deliver(progress({ moved: 3 }));
      expect(axios.get).toHaveBeenCalledTimes(1);

      now.mockReturnValue(1_002_000);
      deliver(progress({ moved: 4 }));
      expect(axios.get).toHaveBeenCalledTimes(2);
      await waitFor(() => expect(result.current.loading).toBe(false));

      now.mockReturnValue(1_003_000);
      deliver(progress({ moved: 5 }));
      expect(axios.get).toHaveBeenCalledTimes(2);
    });

    test('sends nothing while disabled, even when a move of this channel ends', () => {
      const { deliver } = renderWithSocket(false);

      deliver(progress({ status: 'completed' }));

      expect(axios.get).not.toHaveBeenCalled();
    });

    test('once enabled, loads the state once, without acting again on a move that ended before', async () => {
      const { result, deliver, rerender } = renderWithSocket(false);
      deliver(progress({ status: 'completed' }));

      rerender({ on: true });

      await waitFor(() => expect(result.current.tv).toEqual(TV_STATE));
      expect(axios.get).toHaveBeenCalledTimes(1);
    });
  });
});
