import { act, renderHook } from '@testing-library/react';
jest.mock('axios', () => ({ post: jest.fn(), isAxiosError: jest.fn() }));
const axios = require('axios');
import { CreateFolderError, useCreateLibraryFolder } from '../useCreateLibraryFolder';

describe('useCreateLibraryFolder', () => {
  beforeEach(() => {
    axios.post.mockReset();
  });

  test('creates and announces the folder', async () => {
    axios.post.mockResolvedValue({ data: { name: 'Science', layout: 'tv', created: true } });
    const listener = jest.fn();
    const subfolders = jest.fn();
    window.addEventListener('library-folders-updated', listener);
    window.addEventListener('subfolders-updated', subfolders);
    const { result } = renderHook(() => useCreateLibraryFolder('token'));

    let created;
    await act(async () => { created = await result.current.createFolder('Science', 'tv'); });

    expect(created).toEqual({ name: 'Science', layout: 'tv', created: true });
    expect(axios.post).toHaveBeenCalledWith('/api/subfolders', { name: 'Science', layout: 'tv' }, { headers: { 'x-access-token': 'token' } });
    expect(listener).toHaveBeenCalled();
    expect(subfolders).toHaveBeenCalled();
    window.removeEventListener('library-folders-updated', listener);
    window.removeEventListener('subfolders-updated', subfolders);
  });

  test('a refusal carries the server message, code and main folder use', async () => {
    const mainFolder = { inUse: true, channels: 3, playlists: 0, isDefault: true, folders: ['A', 'B'] };
    axios.post.mockRejectedValue({ response: { status: 409, data: { error: 'Move first', code: 'MAIN_FOLDER_IN_USE', mainFolder } } });
    const { result } = renderHook(() => useCreateLibraryFolder('token'));
    let caught: unknown;
    await act(async () => {
      await result.current.createFolder('Old', 'tv').catch((err: unknown) => { caught = err; });
    });
    expect(caught).toBeInstanceOf(CreateFolderError);
    expect(caught).toMatchObject({ message: 'Move first', code: 'MAIN_FOLDER_IN_USE', mainFolder });
    expect(result.current.creating).toBe(false);
  });

  test('a failure without a body uses the fallback message', async () => {
    axios.post.mockRejectedValue(new Error('Network Error'));
    const { result } = renderHook(() => useCreateLibraryFolder('token'));
    let caught: unknown;
    await act(async () => {
      await result.current.createFolder('Old', 'tv').catch((err: unknown) => { caught = err; });
    });
    expect(caught).toMatchObject({ message: 'Failed to create the folder' });
  });
});
