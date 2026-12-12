import React from 'react';
import { renderHook, waitFor, act } from '@testing-library/react';
import WebSocketContext from '../../../../contexts/WebSocketContext';
import { createMockWebSocketContext, deliverSocketMessage } from '../../../../test-utils';
import type { ReorganizeProgressMessage } from '../../../../types/reorganize';
import type { ChannelTitleShows, TitleShowDraft } from '../../../../types/titleShows';

jest.mock('axios', () => ({
  get: jest.fn(),
  post: jest.fn(),
  put: jest.fn(),
  delete: jest.fn(),
  isAxiosError: (e: unknown) => Boolean(e && (e as { isAxiosError?: boolean }).isAxiosError),
}));

const axios = require('axios');

import { useTitleShows, ShowFolderTakenError } from '../useTitleShows';
import { LIBRARY_FOLDERS_UPDATED_EVENT } from '../../../../hooks/useLibraryFolders';
import { ReorganizeRequiredError } from '../../../shared/Reorganize/reorganizeErrors';

const HEADERS = { headers: { 'x-access-token': 'token' } };
const STATE: ChannelTitleShows = { tvChannel: true, libraryFolder: 'TV', shows: [], conflicts: [], showOnlyDownloads: false };
const AFTER = { ...STATE, shows: [{ id: 3, name: 'Beyblade' }] };
const DRAFT: TitleShowDraft = { name: 'Beyblade', patterns: [] };
const SHOWS_URL = '/api/channels/UC1/tv/shows';

function refusal(status: number, data: Record<string, unknown>) {
  return { isAxiosError: true, response: { status, data } };
}

async function thrownBy(action: () => Promise<void>): Promise<unknown> {
  let thrown: unknown = null;
  await act(async () => {
    try {
      await action();
    } catch (err) {
      thrown = err;
    }
  });
  return thrown;
}

describe('useTitleShows', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    axios.get.mockResolvedValue({ data: STATE });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  async function loaded() {
    const { result } = renderHook(() => useTitleShows('UC1', 'token'));
    await waitFor(() => expect(result.current.data).toEqual(STATE));
    return { result };
  }

  test('loads the channel\'s shows', async () => {
    await loaded();
    expect(axios.get).toHaveBeenCalledWith(SHOWS_URL, HEADERS);
  });

  test('does not load again when library folders change', async () => {
    const { result } = await loaded();
    act(() => { window.dispatchEvent(new Event(LIBRARY_FOLDERS_UPDATED_EVENT)); });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(axios.get).toHaveBeenCalledTimes(1);
  });

  test('does not load while disabled', () => {
    renderHook(() => useTitleShows('UC1', 'token', false));
    expect(axios.get).not.toHaveBeenCalled();
  });

  test('does not load without a token', () => {
    renderHook(() => useTitleShows('UC1', null));
    expect(axios.get).not.toHaveBeenCalled();
  });

  test('reports a failed load with the server\'s text', async () => {
    axios.get.mockRejectedValueOnce(refusal(404, { error: 'Channel not found' }));
    const { result } = renderHook(() => useTitleShows('UC1', 'token'));
    await waitFor(() => expect(result.current.error).toBe('Channel not found'));
  });

  test('reports a failed load with its own sentence when the server gives none', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    axios.get.mockRejectedValueOnce(new Error('Network Error'));
    const { result } = renderHook(() => useTitleShows('UC1', 'token'));
    await waitFor(() => expect(result.current.error).toBe('Failed to load the channel\'s shows'));
  });

  test('logs a failed load without the request', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    axios.get.mockRejectedValueOnce(Object.assign(new Error('Request failed with status code 500'), {
      ...refusal(500, { error: 'Failed to load the channel\'s shows' }),
      config: { headers: { 'x-access-token': 'token' } },
    }));
    renderHook(() => useTitleShows('UC1', 'token'));
    await waitFor(() => expect(log).toHaveBeenCalledWith(
      'Failed to load the channel\'s shows:',
      { message: 'Request failed with status code 500', status: 500 }
    ));
  });

  test('does not log a refusal the user can act on', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    axios.post.mockRejectedValueOnce(refusal(400, { error: 'Every show needs a name.' }));
    const { result } = await loaded();
    await thrownBy(() => result.current.createShow(DRAFT));
    expect(log).not.toHaveBeenCalledWith('Failed to add the show:', expect.anything());
  });

  test('adds a show and keeps the returned state', async () => {
    axios.post.mockResolvedValueOnce({ data: AFTER });
    const { result } = await loaded();
    await act(async () => { await result.current.createShow(DRAFT); });
    expect(axios.post).toHaveBeenCalledWith(SHOWS_URL, DRAFT, HEADERS);
    expect(result.current.data).toEqual(AFTER);
  });

  test('edits a show', async () => {
    axios.put.mockResolvedValueOnce({ data: AFTER });
    const { result } = await loaded();
    await act(async () => { await result.current.updateShow(3, DRAFT); });
    expect(axios.put).toHaveBeenCalledWith(`${SHOWS_URL}/3`, DRAFT, HEADERS);
  });

  test('removes a show', async () => {
    axios.delete.mockResolvedValueOnce({ data: STATE });
    const { result } = await loaded();
    await act(async () => { await result.current.retireShow(3); });
    expect(axios.delete).toHaveBeenCalledWith(`${SHOWS_URL}/3`, HEADERS);
  });

  test('restores a show', async () => {
    axios.post.mockResolvedValueOnce({ data: AFTER });
    const { result } = await loaded();
    await act(async () => { await result.current.restoreShow(3); });
    expect(axios.post).toHaveBeenCalledWith(`${SHOWS_URL}/3/restore`, {}, HEADERS);
  });

  test('reorders the shows', async () => {
    axios.put.mockResolvedValueOnce({ data: AFTER });
    const { result } = await loaded();
    await act(async () => { await result.current.reorderShows([4, 3]); });
    expect(axios.put).toHaveBeenCalledWith(`${SHOWS_URL}/order`, { showIds: [4, 3] }, HEADERS);
  });

  test('sets the show-only switch', async () => {
    axios.put.mockResolvedValueOnce({ data: { showOnlyDownloads: true } });
    const { result } = await loaded();
    await act(async () => { await result.current.setShowOnly(true); });
    expect(axios.put).toHaveBeenCalledWith('/api/channels/UC1/tv/show-only', { enabled: true }, HEADERS);
    expect(result.current.data?.showOnlyDownloads).toBe(true);
  });

  test('throws the server\'s refusal of the show-only switch', async () => {
    const sentence = 'Shows need this channel to be a TV show. Switch it in Channel Settings > TV Show first.';
    axios.put.mockRejectedValueOnce(refusal(409, { error: sentence, code: 'NOT_A_TV_CHANNEL' }));
    const { result } = await loaded();
    const thrown = await thrownBy(() => result.current.setShowOnly(true));
    expect([thrown instanceof Error, (thrown as Error).message]).toEqual([true, sentence]);
  });

  test('uses a duplicate\'s copy', async () => {
    axios.post.mockResolvedValueOnce({ data: AFTER });
    const { result } = await loaded();
    await act(async () => { await result.current.takeDuplicateCopy('abcdefghijk'); });
    expect(axios.post).toHaveBeenCalledWith('/api/channels/UC1/tv/conflicts/abcdefghijk/use-copy', {}, HEADERS);
  });

  test('checks the titles again', async () => {
    axios.post.mockResolvedValueOnce({ data: AFTER });
    const { result } = await loaded();
    await act(async () => { await result.current.recheck(); });
    expect(axios.post).toHaveBeenCalledWith('/api/channels/UC1/tv/recheck', {}, HEADERS);
  });

  test('throws the change to review when downloaded videos would move', async () => {
    const change = { kind: 'titleShows', channelId: 'UC1', shows: [DRAFT], overrides: [] };
    axios.post.mockRejectedValueOnce(refusal(409, {
      error: 'Downloaded videos of this channel move with this change. Review the move first.',
      code: 'REORGANIZE_REQUIRED',
      change,
    }));
    const { result } = await loaded();
    const thrown = await thrownBy(() => result.current.createShow(DRAFT));
    expect(thrown).toBeInstanceOf(ReorganizeRequiredError);
    expect((thrown as ReorganizeRequiredError).change).toEqual(change);
  });

  test('throws a taken folder with its suggestion and the show to restore', async () => {
    axios.post.mockRejectedValueOnce(refusal(409, { error: 'taken', suggestion: 'Beyblade (Chan)', retiredShowId: 5 }));
    const { result } = await loaded();
    const thrown = await thrownBy(() => result.current.createShow(DRAFT));
    expect(thrown).toBeInstanceOf(ShowFolderTakenError);
    const taken = thrown as ShowFolderTakenError;
    expect([taken.message, taken.suggestion, taken.retiredShowId]).toEqual(['taken', 'Beyblade (Chan)', 5]);
  });

  test('throws a taken folder with no show to restore', async () => {
    axios.put.mockRejectedValueOnce(refusal(409, { error: 'taken', suggestion: 'Beyblade (Chan)' }));
    const { result } = await loaded();
    const thrown = await thrownBy(() => result.current.updateShow(3, DRAFT));
    expect((thrown as ShowFolderTakenError).retiredShowId).toBeNull();
  });

  test('throws the server\'s message for any other refusal', async () => {
    axios.post.mockRejectedValueOnce(refusal(400, { error: 'Beyblade, pattern 1: Unknown placeholder {ep}' }));
    const { result } = await loaded();
    const thrown = await thrownBy(() => result.current.createShow(DRAFT));
    expect([thrown instanceof ShowFolderTakenError, (thrown as Error).message])
      .toEqual([false, 'Beyblade, pattern 1: Unknown placeholder {ep}']);
  });

  test('throws its own sentence when the server gives none', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    axios.delete.mockRejectedValueOnce(new Error('Network Error'));
    const { result } = await loaded();
    const thrown = await thrownBy(() => result.current.retireShow(3));
    expect((thrown as Error).message).toBe('Failed to remove the show');
  });

  test('keeps the state as it was after a refused change', async () => {
    axios.post.mockRejectedValueOnce(refusal(400, { error: 'Every show needs a name.' }));
    const { result } = await loaded();
    await thrownBy(() => result.current.createShow(DRAFT));
    expect(result.current.data).toEqual(STATE);
  });

  describe('another channel, or disabled', () => {
    const renderSwitchable = () => renderHook(
      ({ id, on }: { id: string; on: boolean }) => useTitleShows(id, 'token', on),
      { initialProps: { id: 'UC1', on: true } }
    );

    test('shows nothing of the channel before while the next channel loads', async () => {
      const view = renderSwitchable();
      await waitFor(() => expect(view.result.current.data).toEqual(STATE));
      axios.get.mockImplementationOnce(() => new Promise(() => undefined));

      view.rerender({ id: 'UC2', on: true });

      expect([view.result.current.data, view.result.current.error]).toEqual([null, null]);
    });

    test('drops the failed load of the channel before', async () => {
      axios.get.mockRejectedValueOnce(refusal(404, { error: 'Channel not found' }));
      const view = renderSwitchable();
      await waitFor(() => expect(view.result.current.error).toBe('Channel not found'));
      axios.get.mockImplementationOnce(() => new Promise(() => undefined));

      view.rerender({ id: 'UC2', on: true });

      expect(view.result.current.error).toBeNull();
    });

    test('keeps nothing once disabled', async () => {
      const view = renderSwitchable();
      await waitFor(() => expect(view.result.current.data).toEqual(STATE));

      view.rerender({ id: 'UC1', on: false });

      expect([view.result.current.data, view.result.current.error, view.result.current.loading]).toEqual([null, null, false]);
    });

    test('stops loading when disabled while a load is in flight', async () => {
      axios.get.mockImplementationOnce(() => new Promise(() => undefined));
      const view = renderSwitchable();
      expect(view.result.current.loading).toBe(true);

      view.rerender({ id: 'UC1', on: false });

      expect(view.result.current.loading).toBe(false);
    });

    test('keeps the shows on screen while they load again', async () => {
      const { result } = await loaded();
      axios.get.mockImplementationOnce(() => new Promise(() => undefined));

      act(() => { void result.current.refetch(); });

      expect([result.current.data, result.current.loading]).toEqual([STATE, true]);
    });
  });

  describe('answers arriving out of order', () => {
    test('drops an earlier channel\'s answer that arrives after the next channel\'s', async () => {
      let answerFirst: (value: unknown) => void = () => undefined;
      axios.get.mockReset();
      axios.get.mockImplementationOnce(() => new Promise((resolve) => { answerFirst = resolve; }));
      axios.get.mockResolvedValueOnce({ data: AFTER });
      const { result, rerender } = renderHook(({ id }: { id: string }) => useTitleShows(id, 'token'), { initialProps: { id: 'UC1' } });
      rerender({ id: 'UC2' });
      await waitFor(() => expect(result.current.data).toEqual(AFTER));

      await act(async () => { answerFirst({ data: STATE }); });

      expect([result.current.data, result.current.loading]).toEqual([AFTER, false]);
    });

    test('keeps a change\'s answer over a reload sent before it, and stops loading', async () => {
      const { result } = await loaded();
      let answerGet: (value: unknown) => void = () => undefined;
      axios.get.mockImplementationOnce(() => new Promise((resolve) => { answerGet = resolve; }));
      act(() => { void result.current.refetch(); });
      axios.post.mockResolvedValueOnce({ data: AFTER });
      await act(async () => { await result.current.createShow(DRAFT); });

      await act(async () => { answerGet({ data: STATE }); });

      expect([result.current.data, result.current.loading]).toEqual([AFTER, false]);
    });

    test('keeps a change\'s answer over a reload sent while the change was in flight', async () => {
      const { result } = await loaded();
      let answerPost: (value: unknown) => void = () => undefined;
      axios.post.mockImplementationOnce(() => new Promise((resolve) => { answerPost = resolve; }));
      let pending: Promise<void> = Promise.resolve();
      act(() => { pending = result.current.createShow(DRAFT); });
      axios.get.mockResolvedValueOnce({ data: STATE });
      await act(async () => { await result.current.refetch(); });

      await act(async () => { answerPost({ data: AFTER }); await pending; });

      expect([result.current.data, result.current.loading]).toEqual([AFTER, false]);
    });
  });

  describe('move progress', () => {
    const progress = (overrides: Partial<ReorganizeProgressMessage> = {}): ReorganizeProgressMessage => ({
      runId: 3, kind: 'titleShows', scope: 'UC1', label: 'Beyblade Official', status: 'running', total: 10, moved: 2, failed: 0, ...overrides,
    });

    const renderWithSocket = (enabled = true) => {
      const socket = createMockWebSocketContext();
      const wrapper = ({ children }: { children: React.ReactNode }) =>
        React.createElement(WebSocketContext.Provider, { value: socket }, children);
      const view = renderHook(
        ({ on }: { on: boolean }) => useTitleShows('UC1', 'token', on),
        { wrapper, initialProps: { on: enabled } }
      );
      const deliver = (message: ReorganizeProgressMessage) => act(() => {
        deliverSocketMessage(socket, { type: 'reorganizeProgress', payload: message });
      });
      return { ...view, deliver };
    };

    test('loads the shows again once when a move of this channel reaches its final status', async () => {
      const { result, deliver } = renderWithSocket();
      await waitFor(() => expect(result.current.data).toEqual(STATE));

      deliver(progress({ status: 'partial', failed: 2 }));

      expect(axios.get).toHaveBeenCalledTimes(2);
      expect(axios.get).toHaveBeenLastCalledWith(SHOWS_URL, HEADERS);
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(axios.get).toHaveBeenCalledTimes(2);
    });

    test('loads the shows again when a channel switch of this channel ends', async () => {
      const { result, deliver } = renderWithSocket();
      await waitFor(() => expect(result.current.data).toEqual(STATE));

      deliver(progress({ kind: 'channel', status: 'completed' }));

      expect(axios.get).toHaveBeenCalledTimes(2);
      await waitFor(() => expect(result.current.loading).toBe(false));
    });

    test('does not load again for a move of another channel', async () => {
      const { result, deliver } = renderWithSocket();
      await waitFor(() => expect(result.current.data).toEqual(STATE));

      deliver(progress({ scope: 'UC2', status: 'completed' }));

      expect(axios.get).toHaveBeenCalledTimes(1);
    });

    // The server saves a show change before its move starts, so the list is read again as the run begins.
    test('loads the shows once at the first message of a new run of this channel', async () => {
      const { result, deliver } = renderWithSocket();
      await waitFor(() => expect(result.current.data).toEqual(STATE));

      deliver(progress({ moved: 0 }));

      expect(axios.get).toHaveBeenCalledTimes(2);
      await waitFor(() => expect(result.current.loading).toBe(false));
    });

    test('does not load again for a later running message of the same run', async () => {
      const { result, deliver } = renderWithSocket();
      await waitFor(() => expect(result.current.data).toEqual(STATE));
      deliver(progress({ moved: 0 }));
      await waitFor(() => expect(result.current.loading).toBe(false));

      deliver(progress({ moved: 4 }));

      expect(axios.get).toHaveBeenCalledTimes(2);
    });

    test('loads again when that run reaches its final status', async () => {
      const { result, deliver } = renderWithSocket();
      await waitFor(() => expect(result.current.data).toEqual(STATE));
      deliver(progress({ moved: 0 }));
      deliver(progress({ moved: 4 }));
      await waitFor(() => expect(result.current.loading).toBe(false));

      deliver(progress({ status: 'completed', moved: 10 }));

      expect(axios.get).toHaveBeenCalledTimes(3);
      await waitFor(() => expect(result.current.loading).toBe(false));
    });

    test('never loads for a running move of another channel', async () => {
      const { result, deliver } = renderWithSocket();
      await waitFor(() => expect(result.current.data).toEqual(STATE));

      deliver(progress({ scope: 'UC2', moved: 0 }));
      deliver(progress({ scope: 'UC2', moved: 4 }));

      expect(axios.get).toHaveBeenCalledTimes(1);
    });

    test('does not load again when a main folder move ends', async () => {
      const { result, deliver } = renderWithSocket();
      await waitFor(() => expect(result.current.data).toEqual(STATE));

      deliver(progress({ kind: 'mainFolder', scope: '', status: 'completed' }));

      expect(axios.get).toHaveBeenCalledTimes(1);
    });

    test('sends nothing while disabled, even when a move of this channel ends', () => {
      const { deliver } = renderWithSocket(false);

      deliver(progress({ status: 'completed' }));

      expect(axios.get).not.toHaveBeenCalled();
    });

    test('once enabled, loads once, without acting again on a move that ended before', async () => {
      const { result, deliver, rerender } = renderWithSocket(false);
      deliver(progress({ status: 'completed' }));

      rerender({ on: true });

      await waitFor(() => expect(result.current.data).toEqual(STATE));
      expect(axios.get).toHaveBeenCalledTimes(1);
    });
  });
});
