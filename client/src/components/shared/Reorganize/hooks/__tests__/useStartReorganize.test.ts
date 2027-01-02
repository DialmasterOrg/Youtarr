import { act, renderHook } from '@testing-library/react';
import { useStartReorganize } from '../useStartReorganize';
import type { ReorganizeChange } from '../../../../../types/reorganize';

jest.mock('axios', () => ({ post: jest.fn() }));

const axios = require('axios');

const CHANGE: ReorganizeChange = { kind: 'channel', channelId: 'UC1', subFolder: 'TV Shows' };

describe('useStartReorganize', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('starts the move and resolves its run id', async () => {
    axios.post.mockResolvedValueOnce({ data: { runId: 7 } });
    const { result } = renderHook(() => useStartReorganize('token'));

    let started: { runId: number } | undefined;
    await act(async () => { started = await result.current.start(CHANGE); });

    expect(started).toEqual({ runId: 7 });
    expect(axios.post).toHaveBeenCalledWith('/api/tv/reorganize', { change: CHANGE }, { headers: { 'x-access-token': 'token' } });
    expect(result.current.starting).toBe(false);
    expect(result.current.error).toBeNull();
  });

  test("rejects with the server's refusal and keeps it as the error", async () => {
    axios.post.mockRejectedValueOnce({
      response: { status: 409, data: { error: 'Wait for running and queued downloads to finish, then try again.', code: 'download-running' } },
    });
    const { result } = renderHook(() => useStartReorganize('token'));

    let caught: unknown;
    await act(async () => {
      try {
        await result.current.start(CHANGE);
      } catch (err: unknown) {
        caught = err;
      }
    });

    expect((caught as Error).message).toBe('Wait for running and queued downloads to finish, then try again.');
    expect(result.current.error).toBe('Wait for running and queued downloads to finish, then try again.');
  });

  test('sends one request while a start is pending', async () => {
    let answer: (value: unknown) => void = () => {};
    axios.post.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    const { result } = renderHook(() => useStartReorganize('token'));

    let first: Promise<{ runId: number }> | undefined;
    let second: Promise<{ runId: number }> | undefined;
    act(() => {
      first = result.current.start(CHANGE);
      second = result.current.start(CHANGE);
    });
    await act(async () => {
      answer({ data: { runId: 3 } });
      await first;
      await second?.catch(() => undefined);
    });

    expect(axios.post).toHaveBeenCalledTimes(1);
  });
});
