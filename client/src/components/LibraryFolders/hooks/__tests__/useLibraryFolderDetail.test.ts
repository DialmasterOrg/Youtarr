import { act, renderHook, waitFor } from '@testing-library/react';
jest.mock('axios', () => ({ get: jest.fn(), isAxiosError: () => false }));
const axios = require('axios');
import { useLibraryFolderDetail } from '../useLibraryFolderDetail';

const detailOf = (name: string) => ({
  name, layout: 'videos', channels: [], followers: { count: 0, sample: [] }, playlists: [], example: null, deletion: null,
});

describe('useLibraryFolderDetail', () => {
  test('loads the main folder by its route key', async () => {
    axios.get.mockResolvedValue({ data: detailOf('') });
    const { result } = renderHook(() => useLibraryFolderDetail('token', ''));
    await waitFor(() => expect(result.current.detail?.name).toBe(''));
    expect(axios.get).toHaveBeenCalledWith('/api/library-folders/folder/~main', { headers: { 'x-access-token': 'token' } });
  });

  test('refetches when folders change', async () => {
    axios.get.mockResolvedValue({ data: detailOf('Kids') });
    renderHook(() => useLibraryFolderDetail('token', 'Kids'));
    await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(1));
    act(() => { window.dispatchEvent(new Event('library-folders-updated')); });
    await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(2));
  });

  test('leaves the pickers\' subfolder event alone', async () => {
    axios.get.mockResolvedValue({ data: detailOf('Kids') });
    renderHook(() => useLibraryFolderDetail('token', 'Kids'));
    await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(1));
    act(() => { window.dispatchEvent(new Event('subfolders-updated')); });
    expect(axios.get).toHaveBeenCalledTimes(1);
  });

  test('never asks again for a folder that was just deleted, but refreshes for another one', async () => {
    axios.get.mockResolvedValue({ data: detailOf('Kids') });
    renderHook(() => useLibraryFolderDetail('token', 'Kids'));
    await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(1));
    act(() => { window.dispatchEvent(new CustomEvent('library-folders-updated', { detail: { deleted: 'kids' } })); });
    expect(axios.get).toHaveBeenCalledTimes(1);
    act(() => { window.dispatchEvent(new CustomEvent('library-folders-updated', { detail: { deleted: 'Comedy' } })); });
    await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(2));
  });

  test('loads nothing without a folder', () => {
    renderHook(() => useLibraryFolderDetail('token', null));
    expect(axios.get).not.toHaveBeenCalled();
  });

  test('clears loading when the folder is deselected mid-request', async () => {
    axios.get.mockReturnValue(new Promise(() => undefined));
    const { result, rerender } = renderHook(({ name }: { name: string | null }) => useLibraryFolderDetail('token', name), { initialProps: { name: 'Kids' as string | null } });
    await waitFor(() => expect(result.current.loading).toBe(true));
    rerender({ name: null });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeNull();
  });

  test('a failed request reports the server\'s message', async () => {
    axios.get.mockRejectedValue({ response: { status: 404, data: { error: 'Library folder not found' } } });
    const { result } = renderHook(() => useLibraryFolderDetail('token', 'Gone'));
    await waitFor(() => expect(result.current.error).toBe('Library folder not found'));
  });

  test('a failed request without a server message falls back to a generic one', async () => {
    axios.get.mockRejectedValue(new Error('Network Error'));
    const { result } = renderHook(() => useLibraryFolderDetail('token', 'Kids'));
    await waitFor(() => expect(result.current.error).toBe('Failed to load the library folder'));
  });
});
