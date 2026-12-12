import { renderHook, waitFor } from '@testing-library/react';

jest.mock('axios', () => ({
  get: jest.fn(),
}));

const axios = require('axios');

import { useMissingEpisodes } from '../useMissingEpisodes';

const MISSING = { showId: 3, name: 'Beyblade', seasons: [] };

describe('useMissingEpisodes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    axios.get.mockResolvedValue({ data: MISSING });
  });

  test('loads a show\'s missing episodes', async () => {
    const { result } = renderHook(() => useMissingEpisodes('UC1', 3, 'token'));
    await waitFor(() => expect(result.current.data).toEqual(MISSING));
    expect(axios.get).toHaveBeenCalledWith('/api/channels/UC1/tv/shows/3/missing', { headers: { 'x-access-token': 'token' } });
  });

  test('loads nothing without a show', () => {
    renderHook(() => useMissingEpisodes('UC1', null, 'token'));
    expect(axios.get).not.toHaveBeenCalled();
  });

  test('forgets the previous show when another one is chosen', async () => {
    const { result, rerender } = renderHook(({ showId }: { showId: number | null }) => useMissingEpisodes('UC1', showId, 'token'), {
      initialProps: { showId: 3 as number | null },
    });
    await waitFor(() => expect(result.current.data).toEqual(MISSING));
    axios.get.mockImplementationOnce(() => new Promise(() => {}));
    rerender({ showId: 4 });
    expect(result.current.data).toBeNull();
  });

  test('reports a failed load with the server\'s text', async () => {
    axios.get.mockRejectedValueOnce({ response: { status: 404, data: { error: 'Show not found' } } });
    const { result } = renderHook(() => useMissingEpisodes('UC1', 3, 'token'));
    await waitFor(() => expect(result.current.error).toBe('Show not found'));
  });

  test('reports a failed load without a server text by its fallback', async () => {
    axios.get.mockRejectedValueOnce(new Error('Network Error'));
    const { result } = renderHook(() => useMissingEpisodes('UC1', 3, 'token'));
    await waitFor(() => expect(result.current.error).toBe('Failed to load the missing episodes'));
  });
});
