import { renderHook, waitFor, act } from '@testing-library/react';

// Mock axios (factory + require per project testing conventions)
// The layouts request is routed to its own mock so the folder-list tests keep
// counting and sequencing only the folder-list calls.
const mockFolderGet = jest.fn();
const mockLayoutsGet = jest.fn();
jest.mock('axios', () => ({
  // A plain function: the project's resetMocks would wipe a jest.fn implementation.
  get: (url: string, config: unknown) =>
    url === '/api/subfolders/layouts' ? mockLayoutsGet(url, config) : mockFolderGet(url, config),
  post: jest.fn(),
  delete: jest.fn(),
  isAxiosError: (e: unknown) => Boolean(e && (e as { isAxiosError?: boolean }).isAxiosError),
}));

const axios = require('axios');

import { useSubfolders, SUBFOLDERS_UPDATED_EVENT } from '../useSubfolders';
import { CONFIG_PATCHED_EVENT } from '../useConfig';

describe('useSubfolders', () => {
  const mockToken = 'test-token-123';
  const mockSubfolders = ['__Sports', '__Music', '__Tech'];

  beforeEach(() => {
    jest.clearAllMocks();
    mockLayoutsGet.mockResolvedValue({ data: { tv: [] } });
    // Suppress console.error for expected errors
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('Initial State', () => {
    test('returns empty array when token is null', () => {
      const { result } = renderHook(() => useSubfolders(null));

      expect(result.current.subfolders).toEqual([]);
      expect(result.current.loading).toBe(false);
      expect(result.current.error).toBeNull();
    });

    test('does not fetch when token is null', () => {
      renderHook(() => useSubfolders(null));

      expect(mockFolderGet).not.toHaveBeenCalled();
    });

    test('starts loading when token is provided', () => {
      mockFolderGet.mockImplementation(() => new Promise(() => {})); // Never resolves

      const { result } = renderHook(() => useSubfolders(mockToken));

      expect(result.current.loading).toBe(true);
    });
  });

  describe('Successful Data Fetching', () => {
    test('fetches and returns subfolders successfully', async () => {
      mockFolderGet.mockResolvedValueOnce({ data: mockSubfolders });

      const { result } = renderHook(() => useSubfolders(mockToken));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.subfolders).toEqual(mockSubfolders);
      expect(result.current.error).toBeNull();
    });

    test('includes correct authentication header', async () => {
      mockFolderGet.mockResolvedValueOnce({ data: mockSubfolders });

      renderHook(() => useSubfolders(mockToken));

      await waitFor(() => {
        expect(mockFolderGet).toHaveBeenCalledTimes(1);
      });

      expect(mockFolderGet).toHaveBeenCalledWith('/api/channels/subfolders', {
        headers: {
          'x-access-token': mockToken,
        },
      });
    });

    test('handles empty subfolders array', async () => {
      mockFolderGet.mockResolvedValueOnce({ data: [] });

      const { result } = renderHook(() => useSubfolders(mockToken));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.subfolders).toEqual([]);
      expect(result.current.error).toBeNull();
    });
  });

  describe('Error Handling', () => {
    test('handles API error response', async () => {
      mockFolderGet.mockRejectedValueOnce(new Error('Request failed: Not Found'));

      const { result } = renderHook(() => useSubfolders(mockToken));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.subfolders).toEqual([]);
      expect(result.current.error).toBeInstanceOf(Error);
      expect(result.current.error?.message).toContain('Not Found');
    });

    test('handles network error', async () => {
      mockFolderGet.mockRejectedValueOnce(new Error('Network error'));

      const { result } = renderHook(() => useSubfolders(mockToken));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.subfolders).toEqual([]);
      expect(result.current.error).toBeInstanceOf(Error);
      expect(result.current.error?.message).toBe('Network error');
    });

    test('handles non-Error throw', async () => {
      mockFolderGet.mockRejectedValueOnce('String error');

      const { result } = renderHook(() => useSubfolders(mockToken));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.error).toBeInstanceOf(Error);
      expect(result.current.error?.message).toBe('Unknown error');
    });
  });

  describe('TV folder layouts', () => {
    test('resolves subfolders and tvSubfolders from the two endpoints', async () => {
      mockFolderGet.mockResolvedValueOnce({ data: ['__Kids', '__TV Shows'] });
      mockLayoutsGet.mockResolvedValueOnce({ data: { tv: ['__TV Shows'] } });

      const { result } = renderHook(() => useSubfolders(mockToken));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.subfolders).toEqual(['__Kids', '__TV Shows']);
      expect(result.current.tvSubfolders).toEqual(['__TV Shows']);
      expect(mockLayoutsGet).toHaveBeenCalledWith('/api/subfolders/layouts', {
        headers: { 'x-access-token': mockToken },
      });
    });

    test('keeps the folder list and leaves tvSubfolders empty when the layouts request fails', async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      mockFolderGet.mockResolvedValueOnce({ data: mockSubfolders });
      mockLayoutsGet.mockRejectedValueOnce(new Error('Layouts unavailable'));

      const { result } = renderHook(() => useSubfolders(mockToken));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.subfolders).toEqual(mockSubfolders);
      expect(result.current.tvSubfolders).toEqual([]);
      expect(result.current.error).toBeNull();
    });

    test('tvSubfolders is empty when the layouts answer has no tv list', async () => {
      mockFolderGet.mockResolvedValueOnce({ data: mockSubfolders });
      mockLayoutsGet.mockResolvedValueOnce({ data: {} });

      const { result } = renderHook(() => useSubfolders(mockToken));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.tvSubfolders).toEqual([]);
    });
  });

  describe('Token Changes', () => {
    test('re-fetches when token changes', async () => {
      mockFolderGet.mockResolvedValue({ data: mockSubfolders });

      const { result, rerender } = renderHook(
        ({ token }: { token: string | null }) => useSubfolders(token),
        { initialProps: { token: mockToken } }
      );

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(mockFolderGet).toHaveBeenCalledTimes(1);

      // Change to a different token
      rerender({ token: 'new-token' });

      await waitFor(() => {
        expect(mockFolderGet).toHaveBeenCalledTimes(2);
      });

      expect(mockFolderGet).toHaveBeenLastCalledWith('/api/channels/subfolders', {
        headers: {
          'x-access-token': 'new-token',
        },
      });
    });

    test('does not fetch when token changes to null', async () => {
      mockFolderGet.mockResolvedValueOnce({ data: mockSubfolders });

      const { result, rerender } = renderHook(
        ({ token }: { token: string | null }) => useSubfolders(token),
        { initialProps: { token: mockToken } as { token: string | null } }
      );

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(mockFolderGet).toHaveBeenCalledTimes(1);

      // Change to null token
      rerender({ token: null });

      // Should not have made another fetch call
      expect(mockFolderGet).toHaveBeenCalledTimes(1);
    });
  });

  describe('Refetch Function', () => {
    test('refetch triggers a new API call', async () => {
      const firstResponse = ['__Sports'];
      const secondResponse = ['__Sports', '__Music'];

      mockFolderGet
        .mockResolvedValueOnce({ data: firstResponse })
        .mockResolvedValueOnce({ data: secondResponse });

      const { result } = renderHook(() => useSubfolders(mockToken));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.subfolders).toEqual(firstResponse);
      expect(mockFolderGet).toHaveBeenCalledTimes(1);

      // Call refetch
      await act(async () => {
        await result.current.refetch();
      });

      expect(mockFolderGet).toHaveBeenCalledTimes(2);
      expect(result.current.subfolders).toEqual(secondResponse);
    });

    test('refetch sets loading state correctly', async () => {
      let resolvePromise: (value: unknown) => void;
      const promise = new Promise((resolve) => {
        resolvePromise = resolve;
      });

      mockFolderGet
        .mockResolvedValueOnce({ data: mockSubfolders })
        .mockImplementationOnce(() => promise);

      const { result } = renderHook(() => useSubfolders(mockToken));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Start refetch
      act(() => {
        result.current.refetch();
      });

      // Should be loading now
      expect(result.current.loading).toBe(true);

      // Resolve the promise
      await act(async () => {
        resolvePromise!({ data: mockSubfolders });
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });
    });

    test('refetch does nothing when token is null', async () => {
      const { result } = renderHook(() => useSubfolders(null));

      await act(async () => {
        await result.current.refetch();
      });

      expect(mockFolderGet).not.toHaveBeenCalled();
    });

    test('refetch clears previous error', async () => {
      mockFolderGet
        .mockRejectedValueOnce(new Error('Error'))
        .mockResolvedValueOnce({ data: mockSubfolders });

      const { result } = renderHook(() => useSubfolders(mockToken));

      await waitFor(() => {
        expect(result.current.error).not.toBeNull();
      });

      // Refetch successfully
      await act(async () => {
        await result.current.refetch();
      });

      expect(result.current.error).toBeNull();
      expect(result.current.subfolders).toEqual(mockSubfolders);
    });
  });

  describe('Loading State', () => {
    test('loading transitions correctly during successful fetch', async () => {
      let resolvePromise: (value: unknown) => void;
      const promise = new Promise((resolve) => {
        resolvePromise = resolve;
      });

      mockFolderGet.mockImplementationOnce(() => promise);

      const { result } = renderHook(() => useSubfolders(mockToken));

      // Should start loading
      expect(result.current.loading).toBe(true);
      expect(result.current.subfolders).toEqual([]);

      // Resolve the fetch
      await act(async () => {
        resolvePromise!({ data: mockSubfolders });
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.subfolders).toEqual(mockSubfolders);
    });

    test('loading transitions correctly during failed fetch', async () => {
      let rejectPromise: (error: Error) => void;
      const promise = new Promise((_, reject) => {
        rejectPromise = reject;
      });

      mockFolderGet.mockImplementationOnce(() => promise);

      const { result } = renderHook(() => useSubfolders(mockToken));

      // Should start loading
      expect(result.current.loading).toBe(true);

      // Reject the fetch
      await act(async () => {
        rejectPromise!(new Error('Failed'));
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.error).toBeInstanceOf(Error);
    });
  });

  describe('mutations', () => {
    test('createSubfolder POSTs and dispatches the update event', async () => {
      mockFolderGet.mockResolvedValue({ data: ['__A', '__B'] });
      axios.post.mockResolvedValueOnce({ data: { name: 'B' } });

      const dispatchSpy = jest.spyOn(window, 'dispatchEvent');
      const { result } = renderHook(() => useSubfolders('t'));
      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () => { await result.current.createSubfolder('B'); });

      expect(axios.post).toHaveBeenCalledWith(
        '/api/subfolders',
        { name: 'B' },
        { headers: { 'x-access-token': 't' } }
      );
      expect(dispatchSpy.mock.calls.some(([e]) => (e as Event).type === SUBFOLDERS_UPDATED_EVENT)).toBe(true);
    });

    test('createSubfolder posts the layout when one is given', async () => {
      mockFolderGet.mockResolvedValue({ data: [] });
      axios.post.mockResolvedValueOnce({ data: { name: 'TV Shows', layout: 'tv', created: true } });
      const { result } = renderHook(() => useSubfolders('t'));
      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () => { await result.current.createSubfolder('TV Shows', 'tv'); });

      expect(axios.post).toHaveBeenCalledWith(
        '/api/subfolders',
        { name: 'TV Shows', layout: 'tv' },
        { headers: { 'x-access-token': 't' } }
      );
    });

    test('createSubfolder posts only the name when no layout is given', async () => {
      mockFolderGet.mockResolvedValue({ data: [] });
      axios.post.mockResolvedValueOnce({ data: { name: 'Kids' } });
      const { result } = renderHook(() => useSubfolders('t'));
      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () => { await result.current.createSubfolder('Kids'); });

      expect(axios.post.mock.calls[0][1]).toEqual({ name: 'Kids' });
    });

    test('createSubfolder rejects with the server message on 409', async () => {
      mockFolderGet.mockResolvedValue({ data: [] });
      axios.post.mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 409, data: { error: 'Folder is already a Videos folder' } },
      });
      const { result } = renderHook(() => useSubfolders('t'));
      await waitFor(() => expect(result.current.loading).toBe(false));

      await expect(result.current.createSubfolder('TV Shows', 'tv')).rejects.toThrow('Folder is already a Videos folder');
    });

    test('createSubfolder keeps the code of a refusal', async () => {
      mockFolderGet.mockResolvedValue({ data: [] });
      axios.post.mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 409, data: { error: 'Videos are still saved directly in the downloads folder.', code: 'MAIN_FOLDER_IN_USE' } },
      });
      const { result } = renderHook(() => useSubfolders('t'));
      await waitFor(() => expect(result.current.loading).toBe(false));

      await expect(result.current.createSubfolder('TV Shows', 'tv')).rejects.toMatchObject({
        message: 'Videos are still saved directly in the downloads folder.', code: 'MAIN_FOLDER_IN_USE',
      });
    });

    test('deleteSubfolder throws the server error message on 409', async () => {
      mockFolderGet.mockResolvedValueOnce({ data: [] });
      axios.delete.mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 409, data: { error: 'Subfolder is in use by 1 channel(s)' } },
      });

      const { result } = renderHook(() => useSubfolders('t'));
      await waitFor(() => expect(result.current.loading).toBe(false));

      await expect(result.current.deleteSubfolder('Used')).rejects.toThrow('Subfolder is in use by 1 channel(s)');
    });

    test('deleteSubfolder rejects with the blockers the server named', async () => {
      mockFolderGet.mockResolvedValueOnce({ data: [] });
      const blockers = [{ code: 'channels', count: 1, items: [{ channelId: 'UC1', name: 'One' }], more: 0 }];
      axios.delete.mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 409, data: { error: 'Subfolder is in use by 1 channel(s)', blockers } },
      });
      const { result } = renderHook(() => useSubfolders('t'));
      await waitFor(() => expect(result.current.loading).toBe(false));

      await expect(result.current.deleteSubfolder('Used')).rejects.toMatchObject({
        message: 'Subfolder is in use by 1 channel(s)',
        blockers,
      });
    });

    test('deleteSubfolder resolves the response body and announces the change', async () => {
      mockFolderGet.mockResolvedValue({ data: [] });
      const body = { deleted: true, resets: { channels: [], playlists: [] }, removedPlexMapping: false };
      axios.delete.mockResolvedValueOnce({ data: body });
      const dispatchSpy = jest.spyOn(window, 'dispatchEvent');
      const { result } = renderHook(() => useSubfolders('t'));
      await waitFor(() => expect(result.current.loading).toBe(false));

      let resolved;
      await act(async () => { resolved = await result.current.deleteSubfolder('Old'); });

      expect(resolved).toEqual(body);
      expect(axios.delete).toHaveBeenCalledWith('/api/subfolders/Old', { headers: { 'x-access-token': 't' } });
      expect(dispatchSpy.mock.calls.some(([e]) => (e as Event).type === SUBFOLDERS_UPDATED_EVENT)).toBe(true);
    });

    test('deleteSubfolder hands a removed Plex mapping list to the config before it resolves', async () => {
      mockFolderGet.mockResolvedValue({ data: [] });
      const mappings = [{ subfolder: 'Kids', libraryId: '12' }];
      axios.delete.mockResolvedValueOnce({
        data: {
          deleted: true, resets: { channels: [], playlists: [] }, removedPlexMapping: true,
          plexSubfolderLibraryMappings: mappings,
        },
      });
      const patches: unknown[] = [];
      const listener = (event: Event) => { patches.push((event as CustomEvent).detail); };
      window.addEventListener(CONFIG_PATCHED_EVENT, listener);
      const { result } = renderHook(() => useSubfolders('t'));
      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () => { await result.current.deleteSubfolder('TV'); });

      expect(patches).toEqual([{ plexSubfolderLibraryMappings: mappings }]);
      window.removeEventListener(CONFIG_PATCHED_EVENT, listener);
    });

    test('deleteSubfolder sends no config patch when no mapping was removed', async () => {
      mockFolderGet.mockResolvedValue({ data: [] });
      axios.delete.mockResolvedValueOnce({
        data: { deleted: true, resets: { channels: [], playlists: [] }, removedPlexMapping: false },
      });
      const listener = jest.fn();
      window.addEventListener(CONFIG_PATCHED_EVENT, listener);
      const { result } = renderHook(() => useSubfolders('t'));
      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () => { await result.current.deleteSubfolder('Old'); });

      expect(listener).not.toHaveBeenCalled();
      window.removeEventListener(CONFIG_PATCHED_EVENT, listener);
    });
  });
});
