import React, { useState } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { MainFolderResultSteps } from '../MainFolderResultSteps';
import type { LibraryCheckResponse, LibraryCheckServerReport, MediaServerType } from '../../../../types/libraryCheck';
import type { ReorganizeLibraryEdit, ReorganizeRun } from '../../../../types/reorganize';

jest.mock('axios', () => ({ post: jest.fn() }));
const mockUseLibraryCheck = jest.fn();
jest.mock('../../../../hooks/useLibraryCheck', () => ({
  useLibraryCheck: (token: string | null, options: unknown) => mockUseLibraryCheck(token, options),
}));
const mockUseLibraryFolders = jest.fn();
jest.mock('../../../../hooks/useLibraryFolders', () => ({
  useLibraryFolders: (token: string | null) => mockUseLibraryFolders(token),
}));
jest.mock('../../../../hooks/useConfig', () => ({
  useConfig: () => ({ config: { youtubeOutputDirectory: '/data/youtube' } }),
}));
const axios = require('axios');

const NAMES: Record<MediaServerType, string> = { plex: 'Plex', jellyfin: 'Jellyfin', emby: 'Emby' };
const edit = (serverType: MediaServerType, state: ReorganizeLibraryEdit['state']): ReorganizeLibraryEdit => ({
  serverType, serverName: NAMES[serverType], downloadsPath: '/yt', libraryId: '1', libraryName: 'YouTube', location: '/yt', state,
  videosFolders: ['Videos'],
});
const recorded = (serverType: MediaServerType) => ({ serverType, name: NAMES[serverType], downloadsPath: '/yt', rootLibraries: [] });
const run = (servers: MediaServerType[], libraryEdits: ReorganizeLibraryEdit[]): ReorganizeRun => ({
  id: 1, kind: 'mainFolder', scope: '', label: 'the main folder', status: 'completed', total: 1, moved: 1, failed: 0, error: null,
  startedAt: null, finishedAt: null, failures: [], failuresOmitted: 0, libraryEdits,
  detail: { target: 'Videos', tvFolder: 'TV Shows', tvFolderCreated: true, servers: servers.map(recorded) },
});
const tvReport = (serverType: MediaServerType, status: LibraryCheckServerReport['status']): LibraryCheckServerReport => ({
  serverType, status, issues: [],
  libraries: status === 'ok' ? [{ id: '7', name: 'Shows', type: 'tv', location: '/yt/__TV Shows', relation: 'exact' }] : [],
});
const check = (reports: LibraryCheckServerReport[]): LibraryCheckResponse => ({
  servers: reports.map((report) => ({
    serverType: report.serverType, name: NAMES[report.serverType], reachable: report.status !== 'unreachable', error: null, downloadsPath: '/yt',
  })),
  folders: [{ name: 'TV Shows', layout: 'tv', hasFiles: false, channels: 0, servers: reports }],
});
const checkResult = (data: LibraryCheckResponse | null, extra: Record<string, unknown> = {}) => ({
  data, loading: false, error: null, lastCheckedAt: 1, refetch: jest.fn().mockResolvedValue(data),
  applyPlexMapping: jest.fn().mockResolvedValue(undefined), ...extra,
});

function renderSteps(value: ReorganizeRun, onCheckAgain = jest.fn()) {
  render(<MainFolderResultSteps run={value} token="token" onCheckAgain={onCheckAgain} scanForEdit={() => null} />);
  return { onCheckAgain };
}

describe('MainFolderResultSteps', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseLibraryCheck.mockReturnValue(checkResult(null));
    mockUseLibraryFolders.mockReturnValue({ folders: [], loading: false, error: null });
  });

  test('checks the TV shows folder only, and not again on folder list announcements', () => {
    renderSteps(run(['jellyfin'], [edit('jellyfin', 'todo')]));

    expect(mockUseLibraryCheck).toHaveBeenCalledWith('token', { folders: ['TV Shows'], refetchOnFolderChange: false });
  });

  test('"Your steps" is the heading of the step titles', () => {
    renderSteps(run(['jellyfin'], [edit('jellyfin', 'todo')]));

    expect(screen.getByRole('heading', { level: 3, name: 'Your steps' })).toBeInTheDocument();
  });

  test('the first frame, before the check is asked, says it is checking the server', () => {
    renderSteps(run(['jellyfin'], [edit('jellyfin', 'todo')]));

    expect(screen.getByText('Checking Jellyfin...')).toBeInTheDocument();
    expect(screen.queryByText(/couldn't be checked/)).not.toBeInTheDocument();
  });

  test('a library of the wrong type on the TV shows folder is To do, and nothing is All done', () => {
    mockUseLibraryCheck.mockReturnValue(checkResult(check([{
      serverType: 'plex', status: 'warning', issues: [{ code: 'wrongType', message: 'Clips is an Other Videos library.', libraryId: '3' }],
      libraries: [{ id: '3', name: 'Clips', type: 'videos', location: '/yt/__TV Shows', relation: 'exact' }],
    }, tvReport('jellyfin', 'ok')])));
    renderSteps(run(['plex', 'jellyfin'], []));

    expect(screen.getByRole('tab', { name: 'Plex - To do' })).toBeInTheDocument();
    expect(screen.queryByText(/^All done\./)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Already shown by/)).not.toBeInTheDocument();
  });

  test('a TV library with an issue reads its issue count, on the step and the tab, and nothing is All done', () => {
    mockUseLibraryCheck.mockReturnValue(checkResult(check([
      { ...tvReport('plex', 'ok'), status: 'warning', issues: [{ code: 'nfoSaver', message: 'Shows saves NFO files.', libraryId: '7' }] },
      tvReport('jellyfin', 'ok'),
    ])));
    renderSteps(run(['plex', 'jellyfin'], []));

    expect(screen.getByRole('tab', { name: 'Plex - 1 issue' })).toBeInTheDocument();
    expect(within(screen.getByRole('tabpanel')).getByText('1 issue')).toBeInTheDocument();
    expect(screen.queryByText(/^All done\./)).not.toBeInTheDocument();
  });

  test('keeps every settings row of step 2 once the library is found', () => {
    mockUseLibraryCheck.mockReturnValue(checkResult(check([tvReport('jellyfin', 'ok')])));
    renderSteps(run(['jellyfin'], []));

    expect(screen.getByText('Already shown by Shows (Shows)')).toBeInTheDocument();
    expect(screen.getByText('In Jellyfin: Dashboard > Libraries > Add Media Library')).toBeInTheDocument();
  });

  test('a server the move did not record gets every Videos folder in its edit, the target first', () => {
    mockUseLibraryFolders.mockReturnValue({ loading: false, error: null, folders: [
      { name: '', layout: 'videos', isDefault: false, hasFiles: false, channels: 0 },
      { name: 'Kids', layout: 'videos', isDefault: false, hasFiles: true, channels: 1 },
      { name: 'TV Shows', layout: 'tv', isDefault: false, hasFiles: false, channels: 0 },
      { name: 'Archive', layout: 'videos', isDefault: false, hasFiles: true, channels: 0 },
      { name: 'Videos', layout: 'videos', isDefault: true, hasFiles: true, channels: 3 },
    ] });
    mockUseLibraryCheck.mockReturnValue(checkResult(check([tvReport('jellyfin', 'ok'), tvReport('plex', 'missing')])));
    renderSteps(run(['jellyfin'], []));

    return userEvent.click(screen.getByRole('tab', { name: 'Plex - To do' })).then(() => {
      expect(mockUseLibraryFolders).toHaveBeenCalledWith('token');
      const paths = within(screen.getByRole('tabpanel')).getByRole('list', { name: 'Folders to add' });
      expect(within(paths).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
        '/yt/__Videos', '/yt/__Archive', '/yt/__Kids',
      ]);
    });
  });

  describe('a run that recorded no server', () => {
    test('with a server in the check: its steps, the TV library check, Check again, the scan and the Plex mapping', async () => {
      axios.post.mockResolvedValue({ data: { serverType: 'plex', ok: true, error: null } });
      const missing = check([{ ...tvReport('plex', 'missing') }]);
      const found = check([{ ...tvReport('plex', 'ok'), plexMapping: { mappedLibraryId: null, suggestedLibraryId: '7', choice: 'none' } }]);
      const applyPlexMapping = jest.fn().mockResolvedValue(undefined);
      function Steps() {
        const [data, setData] = useState(missing);
        mockUseLibraryCheck.mockImplementation(() => checkResult(data, {
          applyPlexMapping,
          refetch: async () => {
            setData(found);
            return found;
          },
        }));
        return <MainFolderResultSteps run={run([], [])} token="token" onCheckAgain={jest.fn()} scanForEdit={() => null} />;
      }
      render(<Steps />);

      expect(screen.getByText('Two things to do on Plex. Youtarr cannot change your libraries for you.')).toBeInTheDocument();
      expect(screen.getByText('In Plex: Settings > Manage > Libraries > Add Library')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Check again' }));

      expect(await screen.findByText(/^Youtarr asked Plex to scan\./)).toBeInTheDocument();
      await waitFor(() => expect(applyPlexMapping).toHaveBeenCalledWith('TV Shows', '7'));
      expect(await screen.findByText('Youtarr set new episodes in __TV Shows to refresh the Plex library Shows.')).toBeInTheDocument();
    });

    test('after a failed check: the generic steps, the failure and Check again, which switches to a server it finds', async () => {
      const found = check([tvReport('plex', 'missing')]);
      function Failed() {
        const [data, setData] = useState<LibraryCheckResponse | null>(null);
        mockUseLibraryCheck.mockImplementation(() => checkResult(data, {
          error: data ? null : 'Could not check the media server libraries',
          refetch: async () => {
            setData(found);
            return found;
          },
        }));
        return <MainFolderResultSteps run={run([], [])} token="token" onCheckAgain={jest.fn().mockResolvedValue(true)} scanForEdit={() => null} />;
      }
      render(<Failed />);

      expect(screen.getByText('Then scan that library on your media server, so it finds the videos at their new place.')).toBeInTheDocument();
      expect(screen.getByText('The latest check failed.')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Check again' }));

      expect(await screen.findByText('Two things to do on Plex. Youtarr cannot change your libraries for you.')).toBeInTheDocument();
      expect(screen.queryByText(/^Then scan that library/)).not.toBeInTheDocument();
    });

    test('with no server in the check either: the generic steps', () => {
      mockUseLibraryCheck.mockReturnValue(checkResult({ servers: [], folders: [] }));
      renderSteps(run([], []));

      expect(screen.getByText('Then scan that library on your media server, so it finds the videos at their new place.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Check again' })).not.toBeInTheDocument();
    });

    test('while the check runs: says it is checking, no generic steps yet', () => {
      mockUseLibraryCheck.mockReturnValue(checkResult(null, { loading: true }));
      renderSteps(run([], []));

      expect(screen.getByText('Checking your media servers...')).toBeInTheDocument();
      expect(screen.queryByText(/^Then scan that library/)).not.toBeInTheDocument();
    });
  });

  test('Check again shows it is checking, then says when the check failed, and the chips stay', async () => {
    let finish: (value: boolean) => void = () => undefined;
    const onCheckAgain = jest.fn(() => new Promise<boolean>((resolve) => { finish = resolve; }));
    mockUseLibraryCheck.mockReturnValue(checkResult(check([tvReport('jellyfin', 'missing')]), {
      refetch: jest.fn().mockResolvedValue(null), error: 'Could not check the media server libraries',
    }));
    renderSteps(run(['jellyfin'], [edit('jellyfin', 'todo')]), onCheckAgain);

    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));

    expect(screen.getByRole('button', { name: 'Checking...' })).toBeDisabled();
    await act(async () => { finish(true); });
    expect(screen.getByRole('button', { name: 'Check again' })).toBeEnabled();
    expect(screen.getByText('The latest check failed.')).toBeInTheDocument();
    expect(screen.getAllByText('To do')).toHaveLength(2);
  });

  test('the selected tab stays selected across Check again, also when its label changes', async () => {
    axios.post.mockResolvedValue({ data: { serverType: 'jellyfin', ok: true, error: null } });
    const before = check([tvReport('plex', 'missing'), tvReport('jellyfin', 'missing')]);
    const after = check([tvReport('plex', 'missing'), tvReport('jellyfin', 'ok')]);
    function TwoServers() {
      const [data, setData] = useState(before);
      mockUseLibraryCheck.mockImplementation(() => checkResult(data, {
        refetch: async () => {
          setData(after);
          return after;
        },
      }));
      return <MainFolderResultSteps run={run(['plex', 'jellyfin'], [edit('plex', 'done'), edit('jellyfin', 'done')])} token="token"
        onCheckAgain={jest.fn().mockResolvedValue(true)} scanForEdit={() => null} />;
    }
    render(<TwoServers />);

    await userEvent.click(screen.getByRole('tab', { name: 'Jellyfin - To do' }));
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));

    expect(await screen.findByRole('tab', { name: 'Jellyfin - Done' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Plex - To do' })).toHaveAttribute('aria-selected', 'false');
  });

  describe('when Check again failed', () => {
    test('a check overtaken by a newer one is no failure', async () => {
      mockUseLibraryCheck.mockReturnValue(checkResult(check([tvReport('jellyfin', 'missing')]), { refetch: jest.fn().mockResolvedValue(null) }));
      renderSteps(run(['jellyfin'], [edit('jellyfin', 'todo')]), jest.fn().mockResolvedValue(true));

      await userEvent.click(screen.getByRole('button', { name: 'Check again' }));

      await waitFor(() => expect(screen.getByRole('button', { name: 'Check again' })).toBeEnabled());
      expect(screen.queryByText('The latest check failed.')).not.toBeInTheDocument();
    });

    test('a run that could not be read is a failure', async () => {
      renderSteps(run(['jellyfin'], [edit('jellyfin', 'todo')]), jest.fn().mockResolvedValue(false));

      await userEvent.click(screen.getByRole('button', { name: 'Check again' }));

      expect(await screen.findByText('The latest check failed.')).toBeInTheDocument();
    });
  });

  test('Check again waits while the automatic Plex mapping is written', async () => {
    let written: () => void = () => undefined;
    const data = check([{ ...tvReport('plex', 'ok'), plexMapping: { mappedLibraryId: null, suggestedLibraryId: '7', choice: 'none' } }]);
    mockUseLibraryCheck.mockReturnValue(checkResult(data, {
      applyPlexMapping: jest.fn(() => new Promise<void>((resolve) => { written = resolve; })),
    }));
    renderSteps(run(['plex'], []));

    expect(await screen.findByRole('button', { name: 'Checking...' })).toBeDisabled();
    await act(async () => { written(); });

    expect(screen.getByRole('button', { name: 'Check again' })).toBeEnabled();
  });

  test('the Plex mapping note shows under Plex only', async () => {
    const data = check([{ ...tvReport('plex', 'ok'), plexMapping: { mappedLibraryId: null, suggestedLibraryId: '7', choice: 'none' } },
      tvReport('jellyfin', 'ok')]);
    mockUseLibraryCheck.mockReturnValue(checkResult(data));
    renderSteps(run(['plex', 'jellyfin'], []));
    const note = 'Youtarr set new episodes in __TV Shows to refresh the Plex library Shows.';
    expect(await screen.findByText(note)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: /^Jellyfin/ }));

    expect(screen.queryByText(note)).not.toBeInTheDocument();
  });

  test('below the phone breakpoint, Refresh this library, the tabs and Check again get a 44 px target', () => {
    mockUseLibraryCheck.mockReturnValue(checkResult(check([
      { ...tvReport('plex', 'ok'), status: 'warning', issues: [{ code: 'plexMappingMissing', message: 'No mapping.', libraryId: '7' }] },
      tvReport('jellyfin', 'ok'),
    ])));
    renderSteps(run(['plex', 'jellyfin'], []));

    expect(screen.getByRole('button', { name: 'Refresh this library' })).toHaveClass('max-md:min-h-[44px]');
    expect(screen.getByRole('tab', { name: /^Plex/ })).toHaveClass('max-md:min-h-[44px]');
    expect(screen.getByRole('button', { name: 'Check again' })).toHaveClass('max-md:min-h-[44px]');
  });

  test('three servers: a tab per server with its state, both steps of the open one, and the intro for all', () => {
    mockUseLibraryCheck.mockReturnValue(checkResult(check([tvReport('plex', 'missing'), tvReport('jellyfin', 'ok'), tvReport('emby', 'unreachable')])));
    renderSteps(run(['plex', 'jellyfin', 'emby'], [edit('plex', 'done'), edit('jellyfin', 'done'), edit('emby', 'unknown')]));

    expect(screen.getByText('Your steps')).toBeInTheDocument();
    expect(screen.getByText('Two things to do on each media server. Youtarr cannot change your libraries for you.')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Plex - To do' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Jellyfin - Done' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Emby - Could not check' })).toBeInTheDocument();
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByRole('heading', { name: '1. Re-point your existing library' })).toBeInTheDocument();
    expect(within(panel).getByRole('heading', { name: '2. Add a TV shows library' })).toBeInTheDocument();
    expect(within(panel).getByText('In Plex: Settings > Manage > Libraries > Add Library')).toBeInTheDocument();
    expect(within(panel).getByText('/yt/__TV Shows')).toBeInTheDocument();
  });

  test('one server: no tabs, and the intro names it', () => {
    renderSteps(run(['jellyfin'], [edit('jellyfin', 'todo')]));

    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.getByText('Two things to do on Jellyfin. Youtarr cannot change your libraries for you.')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Library edits' })).toHaveTextContent(
      'In Jellyfin: Dashboard > Libraries, YouTube > Manage library. Add the folder /yt/__Videos, then remove /yt.',
    );
  });

  test('a server with no library on the whole downloads folder has nothing to change in step 1', () => {
    mockUseLibraryCheck.mockReturnValue(checkResult(check([tvReport('jellyfin', 'ok')])));
    renderSteps(run(['jellyfin'], []));

    expect(screen.getByText('Nothing to change: no library on Jellyfin shows your whole downloads folder.')).toBeInTheDocument();
    expect(screen.getAllByText('Done')).toHaveLength(2);
  });

  test('a server connected since the move: the edit on its own path, Could not check', () => {
    mockUseLibraryCheck.mockReturnValue(checkResult(check([tvReport('jellyfin', 'ok'), tvReport('plex', 'ok')])));
    renderSteps(run(['jellyfin'], [edit('jellyfin', 'done')]));

    expect(screen.getByRole('tab', { name: 'Plex - Could not check' })).toBeInTheDocument();
  });

  test("each server's hint sits behind Videos not showing up?, with its guide link", () => {
    renderSteps(run(['jellyfin'], [edit('jellyfin', 'todo')]));

    expect(screen.getByRole('button', { name: 'Videos not showing up?' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('If videos do not show up in Jellyfin afterwards: go to Dashboard > Libraries, open the library\'s menu '
      + '(the three dots) and choose Scan library.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Full Jellyfin guide' })).toBeInTheDocument();
  });

  test('All done once every step of every server is Done, and not before', () => {
    mockUseLibraryCheck.mockReturnValue(checkResult(check([tvReport('jellyfin', 'ok'), tvReport('plex', 'missing')])));
    const { unmount } = render(<MainFolderResultSteps run={run(['jellyfin', 'plex'], [edit('jellyfin', 'done')])} token="token"
      onCheckAgain={jest.fn()} scanForEdit={() => null} />);
    expect(screen.queryByText(/^All done\./)).not.toBeInTheDocument();
    unmount();

    mockUseLibraryCheck.mockReturnValue(checkResult(check([tvReport('jellyfin', 'ok'), tvReport('plex', 'ok')])));
    renderSteps(run(['jellyfin', 'plex'], [edit('jellyfin', 'done')]));
    expect(screen.getByText('All done. Next: switch a channel to TV show in Channel Settings > TV Show.')).toBeInTheDocument();
  });

  describe('Check again', () => {
    // The run and the check as the dialog keeps them: Check again reads both again.
    function Steps({ before, after, onCheckAgain }: { before: LibraryCheckResponse; after: LibraryCheckResponse; onCheckAgain: jest.Mock }) {
      const [data, setData] = useState(before);
      mockUseLibraryCheck.mockImplementation(() => checkResult(data, {
        refetch: async () => {
          setData(after);
          return after;
        },
      }));
      return <MainFolderResultSteps run={run(['plex'], [edit('plex', 'done')])} token="token" onCheckAgain={onCheckAgain} scanForEdit={() => null} />;
    }

    test('reads the run and the TV shows folder again; a library found turns Done and its server is asked to scan, once', async () => {
      axios.post.mockResolvedValue({ data: { serverType: 'plex', ok: true, error: null } });
      const onCheckAgain = jest.fn();
      render(<Steps before={check([tvReport('plex', 'missing')])} after={check([tvReport('plex', 'ok')])} onCheckAgain={onCheckAgain} />);
      expect(screen.getByText('To do')).toBeInTheDocument();
      expect(screen.getByText('Asks your media servers whether these steps are done.')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Check again' }));

      expect(onCheckAgain).toHaveBeenCalledTimes(1);
      expect(await screen.findByText('Youtarr asked Plex to scan. If videos do not show up: hover over the library, open Actions '
        + '(the three dots) and choose Scan Library Files.')).toBeInTheDocument();
      expect(screen.queryByText('To do')).not.toBeInTheDocument();
      expect(screen.getAllByText('Done')).toHaveLength(2);
      expect(axios.post).toHaveBeenCalledTimes(1);
      expect(axios.post).toHaveBeenCalledWith('/api/library-folders/scan', { serverType: 'plex', folders: ['TV Shows'], libraryIds: ['7'] },
        { headers: { 'x-access-token': 'token' } });
    });
  });

  test("applies the Plex suggestion for the new TV shows folder, as Add folder's step does", async () => {
    const data = check([{
      ...tvReport('plex', 'ok'), plexMapping: { mappedLibraryId: null, suggestedLibraryId: '7', choice: 'none' },
    }]);
    const result = checkResult(data);
    mockUseLibraryCheck.mockReturnValue(result);
    renderSteps(run(['plex'], []));

    await waitFor(() => expect(result.applyPlexMapping).toHaveBeenCalledWith('TV Shows', '7'));
    expect(await screen.findByText('Youtarr set new episodes in __TV Shows to refresh the Plex library Shows.')).toBeInTheDocument();
  });
});
