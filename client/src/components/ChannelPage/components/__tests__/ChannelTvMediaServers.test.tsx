import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import ChannelTvMediaServers from '../ChannelTvMediaServers';
import type { UseLibraryCheckResult } from '../../../../hooks/useLibraryCheck';
import type { LibraryCheckResponse, PlexMappingState } from '../../../../types/libraryCheck';

let mockCheck: UseLibraryCheckResult;
const mockUseLibraryCheck = jest.fn();

jest.mock('../../../../hooks/useLibraryCheck', () => ({
  useLibraryCheck: (...args: unknown[]) => {
    mockUseLibraryCheck(...args);
    return mockCheck;
  },
}));
jest.mock('axios', () => ({ post: jest.fn() }));

const axios = require('axios');

const PATH_NOTE = 'This is the path inside Youtarr. The path on your media server may be different.';

const checkWith = (plexMapping: PlexMappingState): LibraryCheckResponse => ({
  servers: [{ serverType: 'plex', name: 'Plex', reachable: true, error: null }],
  folders: [{
    name: 'TV Shows',
    layout: 'tv',
    hasFiles: true,
    channels: 1,
    servers: [{
      serverType: 'plex',
      status: 'ok',
      libraries: [{ id: '41', name: 'YouTube TV', type: 'tv', location: 'Q:\\Y\\__TV Shows', relation: 'exact' }],
      issues: [],
      plexMapping,
    }],
  }],
});

function setCheck(overrides: Partial<UseLibraryCheckResult>) {
  mockCheck = {
    data: null,
    loading: false,
    error: null,
    lastCheckedAt: null,
    refetch: jest.fn().mockResolvedValue(undefined),
    applyPlexMapping: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

const renderServers = () => render(
  <ChannelTvMediaServers token="token" folder="TV Shows" folderPath="/usr/src/app/data/__TV Shows" />
);

describe('ChannelTvMediaServers', () => {
  beforeEach(() => {
    mockUseLibraryCheck.mockClear();
  });

  test('checks only the channel folder', () => {
    setCheck({ loading: true });
    renderServers();

    expect(mockUseLibraryCheck).toHaveBeenCalledWith('token', { folders: ['TV Shows'] });
  });

  test('shows progress while the check runs', () => {
    setCheck({ loading: true });
    renderServers();

    expect(screen.getByText('Checking your media servers...')).toBeInTheDocument();
  });

  describe('with no media server connected', () => {
    const renderNoServers = () => {
      setCheck({ data: { servers: [], folders: [] } });
      renderServers();
    };

    test('says the steps cannot be checked', () => {
      renderNoServers();

      expect(screen.getByText("No media server is connected to Youtarr, so these steps can't be checked.")).toBeInTheDocument();
    });

    test("shows a guide for Plex, Jellyfin, Emby and Kodi with Youtarr's own path", () => {
      renderNoServers();

      expect(screen.getByText('In Plex: Settings > Manage > Libraries > Add Library')).toBeInTheDocument();
      expect(screen.getByText('In Jellyfin: Dashboard > Libraries > Add Media Library')).toBeInTheDocument();
      expect(screen.getByText('In Emby: Settings > Library > New Library')).toBeInTheDocument();
      expect(screen.getByText('In Kodi: add a video source')).toBeInTheDocument();
      expect(screen.getAllByText('/usr/src/app/data/__TV Shows')).toHaveLength(4);
      expect(screen.getAllByRole('button', { name: 'Copy path' })).toHaveLength(4);
    });

    test('says the path on the media server may be different', () => {
      renderNoServers();

      expect(screen.getByText(PATH_NOTE)).toBeInTheDocument();
    });
  });

  test('describes the folder in words when Youtarr has no path for it', () => {
    setCheck({ data: { servers: [], folders: [] } });
    render(<ChannelTvMediaServers token="token" folder="TV Shows" folderPath={null} />);

    expect(screen.getByText('__TV Shows in your downloads folder, as Plex sees it')).toBeInTheDocument();
    expect(screen.queryByText(PATH_NOTE)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy path' })).not.toBeInTheDocument();
  });

  describe('when the check fails', () => {
    test('shows the error, Try again and the generic steps', async () => {
      const user = userEvent.setup();
      setCheck({ error: 'Plex answered 500' });
      renderServers();

      expect(screen.getByText("Couldn't check your media servers: Plex answered 500")).toBeInTheDocument();
      expect(screen.getByText('In Plex: Settings > Manage > Libraries > Add Library')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Try again' }));

      expect(mockCheck.refetch).toHaveBeenCalled();
    });
  });

  test("shows the libraries that hold the channel's folder", () => {
    setCheck({ data: checkWith({ mappedLibraryId: '41', suggestedLibraryId: '41' }) });
    renderServers();

    expect(screen.getByText(/YouTube TV/)).toBeInTheDocument();
  });

  test('maps the folder to the one Plex TV library that holds it', async () => {
    setCheck({ data: checkWith({ mappedLibraryId: null, suggestedLibraryId: '41' }) });
    renderServers();

    await waitFor(() => expect(mockCheck.applyPlexMapping).toHaveBeenCalledWith('TV Shows', '41'));
    expect(await screen.findByText('Youtarr set new episodes in __TV Shows to refresh the Plex library YouTube TV.')).toBeInTheDocument();
  });

  test('drops the "set new episodes" line when the channel moves to another folder', async () => {
    setCheck({ data: checkWith({ mappedLibraryId: null, suggestedLibraryId: '41' }) });
    const { rerender } = renderServers();
    await screen.findByText('Youtarr set new episodes in __TV Shows to refresh the Plex library YouTube TV.');

    const other = checkWith({ mappedLibraryId: '37', suggestedLibraryId: '37' });
    other.folders[0].name = 'Anime';
    setCheck({ data: other });
    rerender(<ChannelTvMediaServers token="token" folder="Anime" folderPath="/usr/src/app/data/__Anime" />);

    expect(screen.queryByText(/Youtarr set new episodes/)).not.toBeInTheDocument();
  });

  test('leaves an existing mapping alone', () => {
    setCheck({ data: checkWith({ mappedLibraryId: '37', suggestedLibraryId: '41' }) });
    renderServers();

    expect(mockCheck.applyPlexMapping).not.toHaveBeenCalled();
  });

  test('maps only once for the same folder and library', async () => {
    setCheck({ data: checkWith({ mappedLibraryId: null, suggestedLibraryId: '41' }) });
    const { rerender } = renderServers();
    await waitFor(() => expect(mockCheck.applyPlexMapping).toHaveBeenCalledTimes(1));

    rerender(<ChannelTvMediaServers token="token" folder="TV Shows" folderPath="/usr/src/app/data/__TV Shows" />);

    expect(mockCheck.applyPlexMapping).toHaveBeenCalledTimes(1);
  });

  test('a failed automatic mapping says why, is logged, keeps Refresh this library and is not retried', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const data = checkWith({ mappedLibraryId: null, suggestedLibraryId: '41', choice: 'none' });
    data.folders[0].servers[0] = {
      ...data.folders[0].servers[0],
      status: 'warning',
      issues: [{ code: 'plexMappingMissing', message: "New episodes in __TV Shows don't refresh YouTube TV.", libraryId: '41' }],
    };
    const applyPlexMapping = jest.fn().mockRejectedValue(new Error('Plex refused the mapping.'));
    setCheck({ data, applyPlexMapping });
    const { rerender } = renderServers();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Youtarr could not set which Plex library refreshes after downloads here: Plex refused the mapping.'
    );
    expect(error).toHaveBeenCalledWith('Failed to apply the Plex library suggestion:', { message: 'Plex refused the mapping.' });
    expect(screen.getByRole('button', { name: 'Refresh this library' })).toBeInTheDocument();
    rerender(<ChannelTvMediaServers token="token" folder="TV Shows" folderPath="/usr/src/app/data/__TV Shows" />);
    expect(applyPlexMapping).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });

  test('does not map a folder whose refresh library the user chose', () => {
    const applyPlexMapping = jest.fn().mockResolvedValue(undefined);
    setCheck({ data: checkWith({ mappedLibraryId: null, suggestedLibraryId: '41', choice: 'default' }), applyPlexMapping });
    renderServers();

    expect(applyPlexMapping).not.toHaveBeenCalled();
  });

  test('checks again on request and says when the last check was', async () => {
    const user = userEvent.setup();
    setCheck({ data: checkWith({ mappedLibraryId: '41', suggestedLibraryId: '41' }), lastCheckedAt: Date.now() });
    renderServers();

    expect(screen.getByText('Checked just now')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Check again' }));

    expect(mockCheck.refetch).toHaveBeenCalled();
  });

  test('ends each generic setup with its server\'s scan menu, except Kodi\'s', () => {
    setCheck({ data: { servers: [], folders: [] } });
    renderServers();

    expect(screen.getByText('If videos do not show up in Plex afterwards: hover over the library, open Actions (the three dots) and choose Scan Library Files.'))
      .toBeInTheDocument();
    expect(screen.getByText('If videos do not show up in Jellyfin afterwards: go to Dashboard > Libraries, open the library\'s menu (the three dots) and choose Scan library.')).toBeInTheDocument();
    expect(screen.getByText('If videos do not show up in Emby afterwards: right-click the library card and choose Scan Library Files.')).toBeInTheDocument();
    expect(screen.getAllByText(/^If videos do not show up in/)).toHaveLength(3);
  });

  describe('a server with no library for the folder', () => {
    const missing = (): LibraryCheckResponse => {
      const data = checkWith({ mappedLibraryId: null, suggestedLibraryId: null, choice: 'none' });
      data.folders[0].servers[0] = {
        ...data.folders[0].servers[0], status: 'missing', libraries: [],
        issues: [{ code: 'noLibrary', message: 'No Plex TV Shows library holds __TV Shows.' }],
      };
      return data;
    };
    const HINT = 'If videos do not show up in Plex afterwards: hover over the library, open Actions (the three dots) and choose Scan Library Files.';

    beforeEach(() => {
      axios.post.mockReset().mockResolvedValue({ data: { serverType: 'plex', ok: true, error: null } });
    });

    test('ends its setup with the scan menu', () => {
      setCheck({ data: missing() });
      renderServers();

      expect(screen.getByText(HINT)).toBeInTheDocument();
    });

    test('Check again that finds the library asks Plex to scan the folder and says so under Plex', async () => {
      const user = userEvent.setup();
      const held = checkWith({ mappedLibraryId: '41', suggestedLibraryId: '41' });
      setCheck({ data: missing() });
      mockCheck.refetch = jest.fn(async () => {
        setCheck({ data: held });
        return held;
      });
      renderServers();

      await user.click(screen.getByRole('button', { name: 'Check again' }));

      expect(await screen.findByText('Youtarr asked Plex to scan. If videos do not show up: '
        + 'hover over the library, open Actions (the three dots) and choose Scan Library Files.')).toBeInTheDocument();
      expect(axios.post).toHaveBeenCalledTimes(1);
      expect(axios.post).toHaveBeenCalledWith('/api/library-folders/scan', { serverType: 'plex', folders: ['TV Shows'], libraryIds: ['41'] },
        { headers: { 'x-access-token': 'token' } });
      expect(screen.queryByText(HINT)).not.toBeInTheDocument();
    });
  });
});
