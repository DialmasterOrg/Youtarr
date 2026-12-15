import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { MainFolderResultSteps } from '../MainFolderResultSteps';
import { LIBRARY_FOLDERS_UPDATED_EVENT } from '../../../../hooks/useLibraryFolders';
import type { LibraryCheckResponse, LibraryCheckServerReport } from '../../../../types/libraryCheck';
import type { ReorganizeRun } from '../../../../types/reorganize';

// The real library check: what this file proves is when the TV shows folder's check asks the servers.
jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn(), put: jest.fn() }));
const axios = require('axios');

const RUN: ReorganizeRun = {
  id: 1, kind: 'mainFolder', scope: '', label: 'the main folder', status: 'completed', total: 1, moved: 1, failed: 0, error: null,
  startedAt: null, finishedAt: null, failures: [], failuresOmitted: 0, libraryEdits: [],
  detail: {
    target: 'Videos', tvFolder: 'TV Shows', tvFolderCreated: true,
    servers: [{ serverType: 'jellyfin', name: 'Jellyfin', downloadsPath: '/yt', rootLibraries: [] }],
  },
};
const answer = (report: LibraryCheckServerReport): { data: LibraryCheckResponse } => ({ data: {
  servers: [{ serverType: 'jellyfin', name: 'Jellyfin', reachable: true, error: null, downloadsPath: '/yt' }],
  folders: [{ name: 'TV Shows', layout: 'tv', hasFiles: false, channels: 0, servers: [report] }],
} });
const MISSING = answer({ serverType: 'jellyfin', status: 'missing', issues: [], libraries: [] });
const FOUND = answer({
  serverType: 'jellyfin', status: 'ok', issues: [],
  libraries: [{ id: '2', name: 'Shows', type: 'tv', location: '/yt/__TV Shows', relation: 'exact' }],
});
const checkRequests = () => axios.get.mock.calls.filter(([url]: [string]) => url === '/api/library-folders/check').length;

describe('MainFolderResultSteps and its TV shows folder check', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    axios.get.mockResolvedValue(MISSING);
    axios.post.mockResolvedValue({ data: { serverType: 'jellyfin', ok: true, error: null } });
  });

  test('a folder list event while the result is open asks nothing; Check again that finds the library sends its scan', async () => {
    render(<MainFolderResultSteps run={RUN} token="token" onCheckAgain={jest.fn().mockResolvedValue(true)} scanForEdit={() => null} />);
    expect(await screen.findByText('To do')).toBeInTheDocument();
    expect(checkRequests()).toBe(1);

    // The user adds the library; the move's end reloads the folder list.
    axios.get.mockResolvedValue(FOUND);
    act(() => { window.dispatchEvent(new Event(LIBRARY_FOLDERS_UPDATED_EVENT)); });

    expect(checkRequests()).toBe(1);
    expect(screen.getByText('To do')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));

    await waitFor(() => expect(axios.post).toHaveBeenCalledWith('/api/library-folders/scan', { serverType: 'jellyfin', folders: ['TV Shows'] },
      { headers: { 'x-access-token': 'token' } }));
    expect(checkRequests()).toBe(2);
    expect(await screen.findByText(/^Youtarr asked Jellyfin to scan\./)).toBeInTheDocument();
  });
});
