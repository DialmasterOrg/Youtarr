import { renderHook, waitFor, act } from '@testing-library/react';

jest.mock('axios', () => ({
  get: jest.fn(),
  put: jest.fn(),
}));

const axios = require('axios');

import { useVideoEpisode } from '../useVideoEpisode';
import { ReorganizeRequiredError } from '../../Reorganize/reorganizeErrors';

const HEADERS = { headers: { 'x-access-token': 'token' } };
const EPISODE = { channelId: 'UC1', assignable: true, classification: null, shows: [{ id: 3, name: 'Beyblade', seasonNames: {} }] };

describe('useVideoEpisode', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    axios.get.mockResolvedValue({ data: EPISODE });
  });

  test('loads the video\'s episode', async () => {
    const { result } = renderHook(() => useVideoEpisode('abcdefghijk', 'token'));
    await waitFor(() => expect(result.current.data).toEqual(EPISODE));
    expect(axios.get).toHaveBeenCalledWith('/api/videos/abcdefghijk/episode', HEADERS);
  });

  test('loads nothing without a video', () => {
    renderHook(() => useVideoEpisode(null, 'token'));
    expect(axios.get).not.toHaveBeenCalled();
  });

  test('loads nothing without a token', () => {
    renderHook(() => useVideoEpisode('abcdefghijk', null));
    expect(axios.get).not.toHaveBeenCalled();
  });

  test('forgets the previous video while the next one loads', async () => {
    const { result, rerender } = renderHook(({ id }: { id: string }) => useVideoEpisode(id, 'token'), {
      initialProps: { id: 'aaaaaaaaaaa' },
    });
    await waitFor(() => expect(result.current.data).toEqual(EPISODE));
    axios.get.mockImplementationOnce(() => new Promise(() => {}));
    rerender({ id: 'bbbbbbbbbbb' });
    expect(result.current.data).toBeNull();
  });

  test('drops the first video\'s answer when it arrives after the second video\'s', async () => {
    const SECOND = { ...EPISODE, channelId: 'UC2' };
    let answerFirst: (value: unknown) => void = () => undefined;
    axios.get.mockImplementation((url: string) => (url.includes('aaaaaaaaaaa')
      ? new Promise((resolve) => { answerFirst = resolve; })
      : Promise.resolve({ data: SECOND })));
    const { result, rerender } = renderHook(({ id }: { id: string }) => useVideoEpisode(id, 'token'), {
      initialProps: { id: 'aaaaaaaaaaa' },
    });
    rerender({ id: 'bbbbbbbbbbb' });
    await waitFor(() => expect(result.current.data).toEqual(SECOND));

    await act(async () => { answerFirst({ data: EPISODE }); });

    expect(result.current).toMatchObject({ data: SECOND, loading: false });
  });

  test('assigns an episode and keeps the answer', async () => {
    const after = { ...EPISODE, classification: { showId: 3, code: 'S01E20' } };
    axios.put.mockResolvedValueOnce({ data: after });
    const { result } = renderHook(() => useVideoEpisode('abcdefghijk', 'token'));
    await waitFor(() => expect(result.current.data).toEqual(EPISODE));
    await act(async () => { await result.current.assign({ showId: 3, season: 1, episode: 20 }); });
    expect(axios.put).toHaveBeenCalledWith('/api/videos/abcdefghijk/episode', { showId: 3, season: 1, episode: 20 }, HEADERS);
    expect(result.current.data).toEqual(after);
  });

  test('throws the move to review when the file has to move', async () => {
    const change = { kind: 'titleShows', channelId: 'UC1', shows: [], overrides: [] };
    axios.put.mockRejectedValueOnce({ response: { status: 409, data: { error: 'Review', code: 'REORGANIZE_REQUIRED', change } } });
    const { result } = renderHook(() => useVideoEpisode('abcdefghijk', 'token'));
    await waitFor(() => expect(result.current.data).toEqual(EPISODE));
    let thrown: unknown;
    await act(async () => { try { await result.current.assign({ notAnEpisode: true }); } catch (err) { thrown = err; } });
    expect(thrown).toBeInstanceOf(ReorganizeRequiredError);
    expect((thrown as ReorganizeRequiredError).change).toEqual(change);
  });

  test('throws the server\'s refusal as its own text', async () => {
    axios.put.mockRejectedValueOnce({ response: { status: 400, data: { error: 'Choose one of this channel\'s shows.' } } });
    const { result } = renderHook(() => useVideoEpisode('abcdefghijk', 'token'));
    await waitFor(() => expect(result.current.data).toEqual(EPISODE));
    let thrown: unknown;
    await act(async () => { try { await result.current.assign({ showId: 9, season: 1, episode: 1 }); } catch (err) { thrown = err; } });
    expect((thrown as Error).message).toBe('Choose one of this channel\'s shows.');
  });

  test('falls back to its own sentence when a save fails without one', async () => {
    axios.put.mockRejectedValueOnce(new Error('Network Error'));
    const { result } = renderHook(() => useVideoEpisode('abcdefghijk', 'token'));
    await waitFor(() => expect(result.current.data).toEqual(EPISODE));
    let thrown: unknown;
    await act(async () => { try { await result.current.assign({ automatic: true }); } catch (err) { thrown = err; } });
    expect((thrown as Error).message).toBe('Failed to save the episode');
  });

  test('reports a failed load with the server\'s text', async () => {
    axios.get.mockRejectedValueOnce({ response: { status: 400, data: { error: 'Invalid video id' } } });
    const { result } = renderHook(() => useVideoEpisode('abcdefghijk', 'token'));
    await waitFor(() => expect(result.current.error).toBe('Invalid video id'));
  });

  test('reports a failed load without a server text by its fallback', async () => {
    axios.get.mockRejectedValueOnce(new Error('Request failed with status code 502'));
    const { result } = renderHook(() => useVideoEpisode('abcdefghijk', 'token'));
    await waitFor(() => expect(result.current.error).toBe('Failed to load the episode'));
  });
});
