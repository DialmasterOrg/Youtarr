import { renderHook, waitFor, act } from '@testing-library/react';

jest.mock('axios', () => ({
  get: jest.fn(),
  post: jest.fn(),
  isAxiosError: (e: unknown) => Boolean(e && (e as { isAxiosError?: boolean }).isAxiosError),
}));

const axios = require('axios');

import { useLibraryFolders, LIBRARY_FOLDERS_UPDATED_EVENT } from '../useLibraryFolders';
import { SUBFOLDERS_UPDATED_EVENT } from '../useSubfolders';
import { useCreateLibraryFolder } from '../../components/LibraryFolders/hooks/useCreateLibraryFolder';

const FOLDERS = [
  { name: '', layout: 'videos', isDefault: true, hasFiles: true, channels: 3 },
  { name: 'TV Shows', layout: 'tv', isDefault: false, hasFiles: false, channels: 1 },
];

describe('useLibraryFolders', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    axios.get.mockResolvedValue({ data: { folders: FOLDERS } });
  });

  test('does not fetch without a token', () => {
    renderHook(() => useLibraryFolders(null));
    expect(axios.get).not.toHaveBeenCalled();
  });

  test('loads the folders with the auth header', async () => {
    const { result } = renderHook(() => useLibraryFolders('token'));
    await waitFor(() => expect(result.current.folders).toEqual(FOLDERS));
    expect(axios.get).toHaveBeenCalledWith('/api/library-folders', { headers: { 'x-access-token': 'token' } });
  });

  test('reports a load failure with the server message', async () => {
    axios.get.mockRejectedValueOnce({ isAxiosError: true, response: { data: { error: 'boom' } } });
    const { result } = renderHook(() => useLibraryFolders('token'));
    await waitFor(() => expect(result.current.error).toBe('boom'));
  });

  test('asks for the included fields', async () => {
    axios.get.mockResolvedValueOnce({ data: { folders: [] } });

    renderHook(() => useLibraryFolders('token', { include: ['usage', 'files'] }));

    await waitFor(() => expect(axios.get).toHaveBeenCalledWith('/api/library-folders', {
      headers: { 'x-access-token': 'token' },
      params: { include: 'usage,files' },
    }));
  });

  test('is loaded only after the first answer', async () => {
    axios.get.mockResolvedValueOnce({ data: { folders: [{ name: '', layout: 'videos', isDefault: true, hasFiles: false, channels: 0 }] } });

    const { result } = renderHook(() => useLibraryFolders('token'));

    expect(result.current.loaded).toBe(false);
    await waitFor(() => expect(result.current.loaded).toBe(true));
  });

  test('an older answer that arrives last does not overwrite the newer one, and loading lasts until the latest answers', async () => {
    const answers: Array<(value: unknown) => void> = [];
    axios.get.mockImplementation(() => new Promise((resolve) => { answers.push(resolve); }));
    const { result } = renderHook(() => useLibraryFolders('token', { include: ['usage', 'files'] }));
    await waitFor(() => expect(answers).toHaveLength(1));
    act(() => { void result.current.refetch(); });
    await waitFor(() => expect(answers).toHaveLength(2));

    await act(async () => { answers[1]({ data: { folders: [FOLDERS[1]] } }); });
    await act(async () => { answers[0]({ data: { folders: FOLDERS } }); });

    expect(result.current.folders).toEqual([FOLDERS[1]]);
    expect(result.current.loading).toBe(false);
  });

  test('loading stays on while a newer request is still running', async () => {
    const answers: Array<(value: unknown) => void> = [];
    axios.get.mockImplementation(() => new Promise((resolve) => { answers.push(resolve); }));
    const { result } = renderHook(() => useLibraryFolders('token', { include: ['usage', 'files'] }));
    await waitFor(() => expect(answers).toHaveLength(1));
    act(() => { void result.current.refetch(); });
    await waitFor(() => expect(answers).toHaveLength(2));

    await act(async () => { answers[0]({ data: { folders: FOLDERS } }); });

    expect(result.current.loading).toBe(true);
    expect(result.current.folders).toEqual([]);
  });

  test('refetches when the folder list is announced as changed', async () => {
    renderHook(() => useLibraryFolders('token'));
    await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(1));

    act(() => { window.dispatchEvent(new Event(LIBRARY_FOLDERS_UPDATED_EVENT)); });

    await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(2));
  });

  test('leaves the pickers\' subfolder event alone', async () => {
    renderHook(() => useLibraryFolders('token'));
    await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(1));

    act(() => { window.dispatchEvent(new Event(SUBFOLDERS_UPDATED_EVENT)); });

    expect(axios.get).toHaveBeenCalledTimes(1);
  });

  test('a folder created from the page refreshes the list once', async () => {
    axios.post.mockResolvedValue({ data: { name: 'Science', layout: 'tv', created: true } });
    const { result } = renderHook(() => ({ list: useLibraryFolders('token'), create: useCreateLibraryFolder('token') }));
    await waitFor(() => expect(result.current.list.loaded).toBe(true));

    await act(async () => { await result.current.create.createFolder('Science', 'tv'); });

    await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(2));
    await act(async () => { await Promise.resolve(); });
    expect(axios.get).toHaveBeenCalledTimes(2);
  });
});
