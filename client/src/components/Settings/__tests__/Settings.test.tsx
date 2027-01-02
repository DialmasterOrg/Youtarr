import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import axios from 'axios';
import { Settings } from '../Settings';
import { DEFAULT_CONFIG } from '../../../config/configSchema';
import { TooltipProvider } from '../../ui/tooltip';
import { useContainerWidth } from '../../../hooks/useContainerWidth';

jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn(), put: jest.fn() }));
jest.mock('../../../hooks/useContainerWidth', () => ({ useContainerWidth: jest.fn() }));
jest.mock('../../../hooks/useStorageStatus', () => ({ useStorageStatus: () => ({ available: false }) }));
jest.mock('../../Configuration/hooks/useYouTubeApiKey', () => ({
  useYouTubeApiKey: () => ({ status: null, lastValidatedAt: null, lastReason: null, testKey: jest.fn(), clear: jest.fn() }),
}));
let mockHasTvFolders = false;
// The saved config; the draft starts as a copy and changes as the page edits it.
let mockSavedConfig = { ...DEFAULT_CONFIG, youtubeOutputDirectory: '/data' };
jest.mock('../../../hooks/useConfig', () => ({
  ...jest.requireActual('../../../hooks/useConfig'),
  useConfig: () => {
    const { useState } = require('react');
    const [config, setConfig] = useState(mockSavedConfig);
    return mockConfigResult(config, setConfig);
  },
}));

function mockConfigResult(
  config: typeof mockSavedConfig, setConfig: React.Dispatch<React.SetStateAction<typeof mockSavedConfig>>,
) {
  return {
    config,
    initialConfig: mockSavedConfig,
    isPlatformManaged: { plexUrl: false, authEnabled: true, useTmpForDownloads: false, ytdlpUpdates: false, externalApiEnabled: false },
    deploymentEnvironment: { platform: null, isWsl: false, timezone: 'UTC' },
    loggingStatus: null,
    hasTvFolders: mockHasTvFolders,
    customArgsCheck: null,
    loading: false,
    error: null,
    refetch: jest.fn(),
    setConfig,
    setInitialConfig: jest.fn(),
    setCustomArgsCheck: jest.fn(),
  };
}

const mockedGet = axios.get as jest.Mock;

function urlsRequested(): string[] {
  return mockedGet.mock.calls.map(([url]) => url as string);
}

async function renderAt(path: string) {
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <TooltipProvider>
        <Routes>
          <Route path="/settings/*" element={<Settings token="token" />} />
        </Routes>
      </TooltipProvider>
    </MemoryRouter>
  );
  // Let the page's own requests answer inside act.
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  return view;
}

describe('Settings routing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockHasTvFolders = false;
    mockSavedConfig = { ...DEFAULT_CONFIG, youtubeOutputDirectory: '/data' };
    (useContainerWidth as jest.Mock).mockReturnValue([jest.fn(), 1100]);
    jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    mockedGet.mockImplementation((url: string) => {
      if (url === '/api/library-folders') {
        return Promise.resolve({ data: { folders: [{
          name: '', layout: 'videos', isDefault: false, hasFiles: false, channels: 0,
          plexMapping: { choice: 'none', libraryId: null }, deleteBlockers: [], deletable: false,
        }, {
          name: 'Kids', layout: 'videos', isDefault: true, hasFiles: false, channels: 0,
          plexMapping: { choice: 'none', libraryId: null }, deleteBlockers: [], deletable: true,
        }] } });
      }
      if (url === '/api/library-folders/check') return Promise.resolve({ data: { servers: [], folders: [] } });
      if (url === '/api/mediaservers/status') return Promise.resolve({ data: { plex: false, jellyfin: false, emby: false } });
      if (url.startsWith('/api/library-folders/folder/')) return Promise.resolve({ data: { channels: [], followers: [] } });
      if (url === '/api/subfolders/layouts') return Promise.resolve({ data: { tv: ['__TV Shows'] } });
      if (url === '/api/channels/subfolders') return Promise.resolve({ data: ['__Kids', '__TV Shows'] });
      return Promise.resolve({ data: {} });
    });
  });

  test('the Library folders page at a folder URL renders its own heading and no second one', async () => {
    await renderAt('/settings/library/Kids');
    expect(await screen.findByRole('heading', { level: 1, name: 'Library folders' })).toBeInTheDocument();
    expect(screen.queryByText(/^Settings \//)).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  test('the Library folders page asks for the folders and the check once each', async () => {
    await renderAt('/settings/library');
    await screen.findByRole('heading', { level: 1, name: 'Library folders' });
    await waitFor(() => expect(urlsRequested()).toContain('/api/library-folders/check'));
    expect(mockedGet).toHaveBeenCalledWith('/api/library-folders', expect.objectContaining({ params: { include: 'usage,files' } }));
    expect(urlsRequested().filter((url) => url === '/api/library-folders')).toHaveLength(1);
    expect(urlsRequested().filter((url) => url === '/api/library-folders/check')).toHaveLength(1);
  });

  test('an existing page keeps its Settings heading', async () => {
    await renderAt('/settings/core');
    expect(screen.getByRole('heading', { level: 5 })).toHaveTextContent('Settings / Core');
  });

  test('a saved "New channels start as" naming no TV shows folder leaves Core clean on open', async () => {
    mockSavedConfig = { ...DEFAULT_CONFIG, youtubeOutputDirectory: '/data', newChannelTvFolder: 'Gone' };
    await renderAt('/settings/core');
    // The row shows once the folder list has loaded.
    expect(await screen.findByRole('button', { name: 'New channels start as' })).toHaveTextContent('Videos');
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(screen.getByText('Save configuration settings')).toBeInTheDocument();
  });

  test('the index heading is Settings and it makes no library request', async () => {
    await renderAt('/settings');
    expect(screen.getByRole('heading', { level: 5 })).toHaveTextContent(/^Settings$/);
    expect(urlsRequested().filter((url) => url.startsWith('/api/library-folders'))).toEqual([]);
  });

  test('the index asks for the library check when useConfig reports a TV shows folder', async () => {
    mockHasTvFolders = true;
    await renderAt('/settings');
    await waitFor(() => expect(urlsRequested()).toContain('/api/library-folders/check'));
  });
});
