import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import LibraryFolders from '..';
import { DEFAULT_CONFIG } from '../../../config/configSchema';
import WebSocketContext from '../../../contexts/WebSocketContext';
import { createMockWebSocketContext, deliverSocketMessage } from '../../../test-utils';
import { TooltipProvider } from '../../ui/tooltip';
import type { LibraryFolder } from '../../../types/tvShows';
import type { LibraryCheckResponse } from '../../../types/libraryCheck';
import { folder } from './renderPage';
import { useLibraryFolders } from '../../../hooks/useLibraryFolders';
import { useLibraryCheck } from '../../../hooks/useLibraryCheck';
import { useMediaServerStatus } from '../../../hooks/useMediaServerStatus';
import { useContainerWidth } from '../../../hooks/useContainerWidth';
import { useMediaQuery } from '../../../hooks/useMediaQuery';

jest.mock('axios', () => ({ get: jest.fn() }));
const axios = require('axios');
const SUMMARY_URL = '/api/tv/reorganize/summary';
const mockMoveFinished = jest.fn();
const mockClosedWhileRunning = jest.fn();
const mockCloseAutoFocus = jest.fn();
const mockTvFolderCreated = jest.fn();
const mockFinishedRun = {
  id: 3, kind: 'mainFolder', scope: '', label: 'the main folder', status: 'completed', total: 1, moved: 1, failed: 0, error: null,
  startedAt: null, finishedAt: null, failures: [], failuresOmitted: 0, detail: { target: 'Videos', tvFolder: 'Shows', tvFolderCreated: true },
};

jest.mock('../../shared/Reorganize', () => ({
  ...jest.requireActual('../../shared/Reorganize'),
  ReorganizeDialog: ({ change, initialRunId, onStarted, onFinished, onClose, onCloseAutoFocus }: {
    change: { tvFolder?: string } | null; initialRunId?: number | null; onStarted?: (runId: number, started: unknown) => void;
    onFinished?: (run: unknown) => void; onClose: () => void; onCloseAutoFocus?: (event: Event) => void;
  }) => {
    const React = require('react');
    return React.createElement('div', null,
      React.createElement('p', null, change ? `move review ${change.tvFolder}` : `move run ${initialRunId}`),
      React.createElement('p', null, `change ${JSON.stringify(change)}`),
      React.createElement('p', null, `close focus ${onCloseAutoFocus ? 'given' : 'left to Radix'}`),
      React.createElement('button', { type: 'button', onClick: () => onCloseAutoFocus?.(new Event('close')) }, 'Run close focus'),
      React.createElement('button', { type: 'button', onClick: () => onStarted?.(3, change) }, 'Start move'),
      React.createElement('button', { type: 'button', onClick: () => onFinished?.(mockFinishedRun) }, 'Finish move'),
      React.createElement('button', { type: 'button', onClick: onClose }, 'Close move'));
  },
}));
jest.mock('../../../hooks/useLibraryFolders', () => ({ useLibraryFolders: jest.fn(), LIBRARY_FOLDERS_UPDATED_EVENT: 'library-folders-updated' }));
jest.mock('../../../hooks/useLibraryCheck', () => ({ useLibraryCheck: jest.fn() }));
jest.mock('../../../hooks/useMediaServerStatus', () => ({ useMediaServerStatus: jest.fn() }));
jest.mock('../../../hooks/useContainerWidth', () => ({ useContainerWidth: jest.fn() }));
jest.mock('../../../hooks/useMediaQuery', () => ({ __esModule: true, default: jest.fn(), useMediaQuery: jest.fn() }));
jest.mock('../hooks/useLibraryFolderDetail', () => ({ useLibraryFolderDetail: () => ({ detail: null }) }));
jest.mock('../components/FolderInspector', () => ({ FolderInspector: ({ folder: selected }: { folder: LibraryFolder }) => {
  const React = require('react');
  const { useLibraryPage } = require('../LibraryFoldersContext');
  const page = useLibraryPage();
  const target = page.focusTarget ? `${page.focusTarget.folder}:${page.focusTarget.serverType ?? ''}` : 'none';
  return React.createElement('div', null,
    React.createElement('p', null, `inspector ${selected.name || 'main'}`),
    React.createElement('p', null, `focus target ${target}`),
    React.createElement('button', { type: 'button', onClick: () => page.openDelete(selected) }, 'Open delete'),
    React.createElement('button', { type: 'button', onClick: () => page.openRun(5) }, 'Open last move'),
    React.createElement('button', {
      type: 'button',
      onClick: () => page.reviewMainFolderMove('Shows', {
        onFinished: mockMoveFinished, onClosedWhileRunning: mockClosedWhileRunning, onCloseAutoFocus: mockCloseAutoFocus,
        onTvFolderCreated: jest.fn(),
      }),
    }, 'Review a move'),
    React.createElement('button', { type: 'button', onClick: () => page.openAddFolder('videos') }, 'Open add folder'),
    React.createElement('button', { type: 'button', onClick: () => page.reviewMainFolderMove('Shows') }, 'Review main folder move'),
    React.createElement('button', { type: 'button', onClick: () => page.reviewMainFolderMove(null) }, 'Review move without TV'),
    React.createElement('button', {
      type: 'button', onClick: () => page.reviewMainFolderMove('Shows', { onTvFolderCreated: mockTvFolderCreated }),
    }, 'Review main folder move with its own step'));
} }));
jest.mock('../components/dialogs/DeleteFolderDialog', () => ({
  DeleteFolderDialog: ({ folder: target, onDeleted }: { folder: LibraryFolder; onDeleted: (deleted: LibraryFolder, stepServers?: string[]) => void }) => {
    const React = require('react');
    return React.createElement(React.Fragment, null,
      React.createElement('button', { type: 'button', onClick: () => onDeleted(target) }, 'Confirm delete'),
      React.createElement('button', { type: 'button', onClick: () => onDeleted(target, ['Plex', 'Jellyfin']) }, 'Confirm delete with steps'));
  },
}));

const folders = [folder('', { channels: 1 }), folder('Kids', { isDefault: true, channels: 3 }), folder('Empty')];

function libraryResult(overrides: Record<string, unknown> = {}) {
  return { folders, loading: false, loaded: true, error: null, refetch: jest.fn(), ...overrides };
}

const setSnackbar = jest.fn();
const page = (
  <LibraryFolders token="token" config={{ ...DEFAULT_CONFIG, youtubeOutputDirectory: '/data' }}
    isPlatformManaged={{ plexUrl: false, authEnabled: true, useTmpForDownloads: false, ytdlpUpdates: false, externalApiEnabled: false }}
    deploymentEnvironment={{ isWsl: false, timezone: 'UTC' }} plexLibraries={[]} setSnackbar={setSnackbar} />
);

let socket = createMockWebSocketContext();

function pageAt(path: string) {
  return (
    <MemoryRouter initialEntries={[path]}>
      <WebSocketContext.Provider value={socket}>
        <TooltipProvider>
          <Routes>
            <Route path="/settings/library/*" element={page} />
          </Routes>
        </TooltipProvider>
      </WebSocketContext.Provider>
    </MemoryRouter>
  );
}

const progress = (kind: string, status: string) => ({
  type: 'reorganizeProgress',
  payload: { runId: 3, kind, scope: kind === 'mainFolder' ? '' : 'UC1', label: 'x', status, total: 2, moved: 1, failed: 0 },
});

function HistoryBack() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(-1)}>history back</button>;
}

function checkResult(data: LibraryCheckResponse | null, extra: Record<string, unknown> = {}) {
  return { data, loading: false, error: null, lastCheckedAt: 0, refetch: jest.fn(), applyPlexMapping: jest.fn(), ...extra };
}

function renderAt(path: string, width: number) {
  (useContainerWidth as jest.Mock).mockReturnValue([jest.fn(), width]);
  return render(pageAt(path));
}

describe('LibraryFolders page', () => {
  beforeEach(() => {
    window.localStorage.clear();
    jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    (useLibraryFolders as jest.Mock).mockReturnValue(libraryResult());
    (useLibraryCheck as jest.Mock).mockReturnValue(checkResult({ servers: [], folders: [] }));
    (useMediaServerStatus as jest.Mock).mockReturnValue({ status: { plex: false, jellyfin: false, emby: false }, loading: false });
    (useMediaQuery as jest.Mock).mockReturnValue(false);
    axios.get.mockReset();
    // The summary never answers here: the request is what these tests check, and an answer after a test ends is an act warning.
    axios.get.mockReturnValue(new Promise(() => undefined));
    mockMoveFinished.mockReset();
    mockClosedWhileRunning.mockReset();
    mockCloseAutoFocus.mockReset();
    mockTvFolderCreated.mockReset();
    socket = createMockWebSocketContext();
  });

  const summaryCalls = () => axios.get.mock.calls.filter(([url]: [string]) => url === SUMMARY_URL);

  test('opening the page requests the move summary once', async () => {
    renderAt('/settings/library', 1100);
    await screen.findByText('inspector Kids');
    await waitFor(() => expect(summaryCalls()).toHaveLength(1));
    expect(summaryCalls()[0]).toEqual([SUMMARY_URL, { headers: { 'x-access-token': 'token' } }]);
  });

  test('View the last move shows that move, and closing it closes it', async () => {
    renderAt('/settings/library', 1100);
    await userEvent.click(await screen.findByRole('button', { name: 'Open last move' }));
    expect(screen.getByText('move run 5')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close move' }));
    expect(screen.queryByText('move run 5')).not.toBeInTheDocument();
  });

  test('the move dialog takes where focus goes after it from the review that opened it, and leaves it to Radix otherwise', async () => {
    renderAt('/settings/library', 1100);
    await userEvent.click(await screen.findByRole('button', { name: 'Review a move' }));
    expect(screen.getByText('close focus given')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Run close focus' }));
    expect(mockCloseAutoFocus).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Close move' }));

    await userEvent.click(screen.getByRole('button', { name: 'Open last move' }));
    expect(screen.getByText('close focus left to Radix')).toBeInTheDocument();
  });

  const listen = () => {
    const folders = jest.fn();
    const subfolders = jest.fn();
    window.addEventListener('library-folders-updated', folders);
    window.addEventListener('subfolders-updated', subfolders);
    return {
      folders, subfolders,
      stop: () => {
        window.removeEventListener('library-folders-updated', folders);
        window.removeEventListener('subfolders-updated', subfolders);
      },
    };
  };

  describe('a move that finishes', () => {
    test('reviewed on this page, it reloads the folders once and reports the run to the caller', async () => {
      renderAt('/settings/library', 1100);
      await userEvent.click(await screen.findByRole('button', { name: 'Review a move' }));
      expect(screen.getByText('move review Shows')).toBeInTheDocument();
      const events = listen();

      await userEvent.click(screen.getByRole('button', { name: 'Finish move' }));

      expect(events.folders).toHaveBeenCalledTimes(1);
      expect(events.subfolders).toHaveBeenCalledTimes(1);
      expect(mockMoveFinished).toHaveBeenCalledWith(mockFinishedRun);
      events.stop();
    });

    test('only viewed, it reloads nothing', async () => {
      renderAt('/settings/library', 1100);
      await userEvent.click(await screen.findByRole('button', { name: 'Open last move' }));
      const events = listen();

      await userEvent.click(screen.getByRole('button', { name: 'Finish move' }));

      expect(events.folders).not.toHaveBeenCalled();
      expect(events.subfolders).not.toHaveBeenCalled();
      events.stop();
    });
  });

  describe('progress messages', () => {
    test.each(['completed', 'partial', 'failed'])('a %s main folder move reloads the folder list with the move dialog closed', async (status) => {
      renderAt('/settings/library', 1100);
      await screen.findByText('inspector Kids');
      const events = listen();

      act(() => deliverSocketMessage(socket, progress('mainFolder', status)));

      expect(events.folders).toHaveBeenCalledTimes(1);
      expect(events.subfolders).toHaveBeenCalledTimes(1);
      events.stop();
    });

    test('a running main folder move reloads nothing', async () => {
      renderAt('/settings/library', 1100);
      await screen.findByText('inspector Kids');
      const events = listen();

      act(() => deliverSocketMessage(socket, progress('mainFolder', 'running')));

      expect(events.folders).not.toHaveBeenCalled();
      expect(events.subfolders).not.toHaveBeenCalled();
      expect(summaryCalls()).toHaveLength(1);
      events.stop();
    });

    test('a finished channel move does not reload the folder list', async () => {
      renderAt('/settings/library', 1100);
      await screen.findByText('inspector Kids');
      const events = listen();

      act(() => deliverSocketMessage(socket, progress('channel', 'completed')));

      expect(events.folders).not.toHaveBeenCalled();
      expect(events.subfolders).not.toHaveBeenCalled();
      events.stop();
    });

    test('a reconnect reloads no folder list', async () => {
      renderAt('/settings/library', 1100);
      await screen.findByText('inspector Kids');
      const events = listen();

      act(() => deliverSocketMessage(socket, { type: 'connectionRestored' }));

      expect(events.folders).not.toHaveBeenCalled();
      events.stop();
    });
  });

  describe('closing the move dialog', () => {
    const openReview = async () => {
      renderAt('/settings/library', 1100);
      await userEvent.click(await screen.findByRole('button', { name: 'Review a move' }));
    };
    const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));

    test('while the move it started runs tells the caller', async () => {
      await openReview();
      await click('Start move');
      await click('Close move');
      expect(mockClosedWhileRunning).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('move review Shows')).not.toBeInTheDocument();
    });

    test('before the move starts (Cancel on the review) does not', async () => {
      await openReview();
      await click('Close move');
      expect(mockClosedWhileRunning).not.toHaveBeenCalled();
    });

    test('after the move finished does not', async () => {
      await openReview();
      await click('Start move');
      await click('Finish move');
      await click('Close move');
      expect(mockClosedWhileRunning).not.toHaveBeenCalled();
    });

    test('while a Retry of the finished move runs tells the caller', async () => {
      await openReview();
      await click('Start move');
      await click('Finish move');
      act(() => deliverSocketMessage(socket, progress('mainFolder', 'running')));
      await click('Close move');
      expect(mockClosedWhileRunning).toHaveBeenCalledTimes(1);
    });

    test('a main folder move running elsewhere while the review is open is not this one', async () => {
      await openReview();
      act(() => deliverSocketMessage(socket, progress('mainFolder', 'running')));
      await click('Close move');
      expect(mockClosedWhileRunning).not.toHaveBeenCalled();
    });
  });

  describe('the main folder move', () => {
    const withShows = () => (useLibraryFolders as jest.Mock).mockReturnValue(libraryResult({ folders: [...folders, folder('Shows', { layout: 'tv' })] }));

    test('without a TV shows folder name, the review gets a change with no TV shows folder', async () => {
      renderAt('/settings/library', 1100);
      await userEvent.click(await screen.findByRole('button', { name: 'Review move without TV' }));
      expect(screen.getByText('change {"kind":"mainFolder"}')).toBeInTheDocument();
    });

    test('with a name, the review gets that TV shows folder', async () => {
      renderAt('/settings/library', 1100);
      await userEvent.click(await screen.findByRole('button', { name: 'Review main folder move' }));
      expect(screen.getByText('change {"kind":"mainFolder","tvFolder":"Shows"}')).toBeInTheDocument();
    });

    test('a move that created the TV shows folder selects it and, once the move dialog closes, opens its media server step', async () => {
      renderAt('/settings/library', 1100);
      await userEvent.click(await screen.findByRole('button', { name: 'Review main folder move' }));
      withShows();
      await userEvent.click(screen.getByRole('button', { name: 'Finish move' }));
      expect(screen.queryByRole('heading', { name: 'Set up your media servers' })).not.toBeInTheDocument();
      expect(await screen.findByText('inspector Shows')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Close move' }));

      expect(await screen.findByRole('heading', { name: 'Set up your media servers' })).toBeInTheDocument();
      expect(screen.getByRole('dialog', { name: 'Add folder' })).toBeInTheDocument();
    });

    test('a caller that shows the media server step itself gets the folder, and no Add folder opens', async () => {
      renderAt('/settings/library', 1100);
      await userEvent.click(await screen.findByRole('button', { name: 'Review main folder move with its own step' }));
      withShows();
      await userEvent.click(screen.getByRole('button', { name: 'Finish move' }));
      await userEvent.click(screen.getByRole('button', { name: 'Close move' }));
      expect(mockTvFolderCreated).toHaveBeenCalledWith('Shows');
      expect(screen.queryByRole('dialog', { name: 'Add folder' })).not.toBeInTheDocument();
    });

    test('a move that created no TV shows folder opens nothing after it', async () => {
      mockFinishedRun.detail.tvFolderCreated = false;
      try {
        renderAt('/settings/library', 1100);
        await userEvent.click(await screen.findByRole('button', { name: 'Review move without TV' }));
        await userEvent.click(screen.getByRole('button', { name: 'Finish move' }));
        await userEvent.click(screen.getByRole('button', { name: 'Close move' }));
        expect(screen.queryByRole('dialog', { name: 'Add folder' })).not.toBeInTheDocument();
      } finally {
        mockFinishedRun.detail.tvFolderCreated = true;
      }
    });
  });

  describe('?start=tv', () => {
    function LocationProbe() {
      const location = useLocation();
      return <p>{`at ${location.pathname}${location.search}`}</p>;
    }

    const startTree = (path: string) => (
      <MemoryRouter initialEntries={[path]}>
        <WebSocketContext.Provider value={socket}>
          <TooltipProvider>
            <Routes>
              <Route path="/settings/library/*" element={<>{page}<LocationProbe /></>} />
            </Routes>
          </TooltipProvider>
        </WebSocketContext.Provider>
      </MemoryRouter>
    );
    const renderStart = (path: string, width = 1100) => {
      (useContainerWidth as jest.Mock).mockReturnValue([jest.fn(), width]);
      return render(startTree(path));
    };

    test('opens Start using TV shows and removes the parameter from the address', async () => {
      renderStart('/settings/library?start=tv', 800);
      expect(await screen.findByRole('dialog', { name: 'Start using TV shows' })).toBeInTheDocument();
      expect(screen.getByText('at /settings/library')).toBeInTheDocument();
    });

    test('opens it once: closed, it stays closed', async () => {
      const user = userEvent.setup({ pointerEventsCheck: 0 });
      renderStart('/settings/library?start=tv');
      const dialog = await screen.findByRole('dialog', { name: 'Start using TV shows' });
      const closers = within(dialog).getAllByRole('button', { name: 'Close' });
      await user.click(closers[closers.length - 1]);
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Start using TV shows' })).not.toBeInTheDocument());
      expect(await screen.findByText('inspector Kids')).toBeInTheDocument();
      expect(screen.queryByRole('dialog', { name: 'Start using TV shows' })).not.toBeInTheDocument();
    });

    test('without the parameter nothing opens', async () => {
      renderStart('/settings/library');
      await screen.findByText('inspector Kids');
      expect(screen.queryByRole('dialog', { name: 'Start using TV shows' })).not.toBeInTheDocument();
    });

    test('a move started from Start using TV shows closes it and opens the new folder\'s media server step once the move dialog closes', async () => {
      const user = userEvent.setup({ pointerEventsCheck: 0 });
      renderStart('/settings/library?start=tv');
      const dialog = await screen.findByRole('dialog', { name: 'Start using TV shows' });
      await user.click(within(dialog).getByRole('button', { name: 'Review the move' }));
      expect(screen.getByText('change {"kind":"mainFolder","tvFolder":"TV Shows"}')).toBeInTheDocument();
      withShowsNamed('TV Shows');
      // The stand-in move dialog is no modal of its own, so the modal Start dialog hides it from the accessibility tree,
      // and a pointer click on it would count as a click outside the Start dialog, which closes it: click without one.
      fireEvent(screen.getByRole('button', { name: 'Finish move', hidden: true }), new MouseEvent('click', { bubbles: true }));
      fireEvent(screen.getByRole('button', { name: 'Close move', hidden: true }), new MouseEvent('click', { bubbles: true }));
      expect(await screen.findByRole('dialog', { name: 'Add folder' })).toBeInTheDocument();
      // By its text: a modal Add folder hides a Start dialog left open behind it from the accessibility tree.
      expect(screen.queryByText('What happens')).not.toBeInTheDocument();
    });

    test('waits for the folder list before opening, so it never shows the steps for the wrong setup', async () => {
      (useLibraryFolders as jest.Mock).mockReturnValue(libraryResult({ folders: [], loaded: false, loading: true }));
      const { rerender } = renderStart('/settings/library?start=tv');
      expect(screen.queryByRole('dialog', { name: 'Start using TV shows' })).not.toBeInTheDocument();
      expect(screen.queryByText('Add a TV shows folder.')).not.toBeInTheDocument();

      (useLibraryFolders as jest.Mock).mockReturnValue(libraryResult());
      rerender(startTree('/settings/library?start=tv'));

      const dialog = await screen.findByRole('dialog', { name: 'Start using TV shows' });
      expect(within(dialog).getByRole('heading', { name: 'What happens' })).toBeInTheDocument();
    });

    test('with a failed folder list it opens nothing and the page shows its error', async () => {
      // As the hook answers a failure: loaded, with the error.
      (useLibraryFolders as jest.Mock).mockReturnValue(libraryResult({ folders: [], loaded: true, error: 'Failed to load library folders' }));
      renderStart('/settings/library?start=tv');
      expect(await screen.findByText('Failed to load library folders')).toBeInTheDocument();
      expect(screen.queryByRole('dialog', { name: 'Start using TV shows' })).not.toBeInTheDocument();
    });

    test('an open Start dialog survives a failed reload of the folder list, with its typed name', async () => {
      const user = userEvent.setup({ pointerEventsCheck: 0 });
      const { rerender } = renderStart('/settings/library?start=tv', 800);
      const dialog = await screen.findByRole('dialog', { name: 'Start using TV shows' });
      const field = within(dialog).getByLabelText('TV shows folder name');
      await user.clear(field);
      await user.type(field, 'Science');

      (useLibraryFolders as jest.Mock).mockReturnValue(libraryResult({ loaded: true, error: 'Failed to load library folders' }));
      rerender(startTree('/settings/library?start=tv'));

      expect(screen.getByRole('dialog', { name: 'Start using TV shows' })).toBeInTheDocument();
      expect(screen.getByLabelText('TV shows folder name')).toHaveValue('Science');
    });
  });

  describe('Add folder after a main folder move', () => {
    const pointer = () => userEvent.setup({ pointerEventsCheck: 0 });

    test('an Add folder already open moves to the created folder\'s media server step', async () => {
      const user = pointer();
      renderAt('/settings/library', 1100);
      await user.click(await screen.findByRole('button', { name: 'Open add folder' }));
      expect(await screen.findByRole('dialog', { name: 'Add folder' })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Review main folder move', hidden: true }));
      withShowsNamed('Shows');
      await user.click(screen.getByRole('button', { name: 'Finish move', hidden: true }));
      await user.click(screen.getByRole('button', { name: 'Close move', hidden: true }));

      expect(await screen.findByRole('heading', { name: 'Set up your media servers' })).toBeInTheDocument();
    });

    test('a later Add folder starts on step 1 again', async () => {
      const user = pointer();
      renderAt('/settings/library', 1100);
      await user.click(await screen.findByRole('button', { name: 'Review main folder move' }));
      withShowsNamed('Shows');
      await user.click(screen.getByRole('button', { name: 'Finish move' }));
      await user.click(screen.getByRole('button', { name: 'Close move' }));
      const handed = await screen.findByRole('dialog', { name: 'Add folder' });
      await user.click(within(handed).getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add folder' })).not.toBeInTheDocument());

      await user.click(screen.getByRole('button', { name: 'Open add folder' }));

      const again = await screen.findByRole('dialog', { name: 'Add folder' });
      expect(within(again).getByLabelText('Folder name')).toBeInTheDocument();
      expect(within(again).queryByRole('heading', { name: 'Set up your media servers' })).not.toBeInTheDocument();
    });
  });

  const withShowsNamed = (name: string) => {
    mockFinishedRun.detail.tvFolder = name;
    (useLibraryFolders as jest.Mock).mockReturnValue(libraryResult({ folders: [...folders, folder(name, { layout: 'tv' })] }));
  };
  afterEach(() => { mockFinishedRun.detail.tvFolder = 'Shows'; });

  test('narrow: Back returns to the list and focuses the folder\'s row', async () => {
    renderAt('/settings/library', 800);
    await userEvent.click(screen.getByRole('button', { name: /__Kids/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Library folders' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /__Kids/ })).toHaveFocus());
  });

  test('narrow: the guide stays expanded after Back when a TV folder was created meanwhile', async () => {
    const { rerender } = renderAt('/settings/library', 800);
    expect(screen.getByRole('button', { name: 'Hide the guide' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /__Kids/ }));
    await screen.findByText('inspector Kids');
    (useLibraryFolders as jest.Mock).mockReturnValue(libraryResult({ folders: [...folders, folder('Shows', { layout: 'tv' })] }));
    rerender(pageAt('/settings/library/Kids'));

    await userEvent.click(await screen.findByRole('button', { name: 'Library folders' }));

    expect(await screen.findByRole('button', { name: 'Hide the guide' })).toHaveAttribute('aria-expanded', 'true');
  });

  test('narrow: deleting from a detail opened from the list goes back instead of adding a list entry', async () => {
    (useContainerWidth as jest.Mock).mockReturnValue([jest.fn(), 800]);
    render(
      <MemoryRouter initialEntries={['/settings', '/settings/library']} initialIndex={1}>
        <TooltipProvider>
          <HistoryBack />
          <Routes>
            <Route path="/settings" element={<p>settings index</p>} />
            <Route path="/settings/library/*" element={page} />
          </Routes>
        </TooltipProvider>
      </MemoryRouter>
    );
    await userEvent.click(screen.getByRole('button', { name: /__Kids/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Open delete' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(await screen.findByRole('region', { name: /Videos folders/ })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'history back' }));

    expect(await screen.findByText('settings index')).toBeInTheDocument();
  });

  test.each([
    ['Confirm delete', 'Deleted __Kids'],
    ['Confirm delete with steps', 'Deleted __Kids. Your step: remove or edit its library on Plex and Jellyfin.'],
  ])('after %s the toast says what was deleted and repeats any step the dialog showed', async (button, message) => {
    setSnackbar.mockClear();
    renderAt('/settings/library', 800);
    await userEvent.click(screen.getByRole('button', { name: /__Kids/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Open delete' }));
    await userEvent.click(screen.getByRole('button', { name: button }));
    expect(setSnackbar).toHaveBeenCalledWith({ open: true, message, severity: 'success' });
  });

  test('an attention jump selects the folder and points the inspector at the server', async () => {
    (useMediaServerStatus as jest.Mock).mockReturnValue({ status: { plex: false, jellyfin: true, emby: false }, loading: false });
    (useLibraryCheck as jest.Mock).mockReturnValue(checkResult({
      servers: [{ serverType: 'jellyfin', name: 'Jellyfin', reachable: true, error: null, downloadsPath: '/data' }],
      folders: [{ name: 'Empty', layout: 'videos', hasFiles: false, channels: 0, servers: [{
        serverType: 'jellyfin', status: 'warning', issues: [{ code: 'nfoSaver', message: 'Saves NFO files', libraryId: '5' }],
        libraries: [{ id: '5', name: 'Spare', type: 'videos', location: '/data/__Empty', relation: 'exact' }],
      }] }],
    }));
    renderAt('/settings/library', 1100);
    await screen.findByText('inspector Kids');

    await userEvent.click(screen.getByRole('button', { name: 'Jellyfin library Spare saves NFO files' }));

    expect(await screen.findByText('inspector Empty')).toBeInTheDocument();
    expect(screen.getByText('focus target Empty:jellyfin')).toBeInTheDocument();
  });

  test('while the media server status loads, nothing says no server is connected', () => {
    (useMediaServerStatus as jest.Mock).mockReturnValue({ status: { plex: false, jellyfin: false, emby: false }, loading: true });
    (useLibraryCheck as jest.Mock).mockReturnValue(checkResult(null, { loading: true }));
    renderAt('/settings/library', 1100);
    expect(screen.queryByText(/No media server connected/)).not.toBeInTheDocument();
  });

  test('two columns select the default folder and show its inspector', async () => {
    renderAt('/settings/library', 1100);
    expect(await screen.findByText('inspector Kids')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Library folders' })).toBeInTheDocument();
  });

  test('narrow: the list, then a pushed detail screen', async () => {
    renderAt('/settings/library', 800);
    expect(screen.queryByText(/^inspector/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /__Kids/ }));
    expect(await screen.findByText('inspector Kids')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Library folders' })).toBeInTheDocument();
  });

  test('a folder list error shows Retry and keeps the header', async () => {
    const refetch = jest.fn();
    (useLibraryFolders as jest.Mock).mockReturnValue(libraryResult({ folders: [], error: 'Failed to load library folders', refetch }));
    renderAt('/settings/library', 1100);
    expect(screen.getByText('Failed to load library folders')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 1, name: 'Library folders' })).toBeInTheDocument();
  });

  test('without TV folders, the No TV shows folders row follows the Videos folders shelf', () => {
    renderAt('/settings/library', 1100);
    const regions = screen.getAllByRole('region');
    const videos = screen.getByRole('region', { name: /Videos folders/ });
    const tv = screen.getByRole('region', { name: 'TV shows folders' });
    expect(regions.indexOf(videos)).toBeLessThan(regions.indexOf(tv));
  });

  test('with a TV folder, the TV shows folders shelf comes first', () => {
    (useLibraryFolders as jest.Mock).mockReturnValue(libraryResult({ folders: [...folders, folder('Shows', { layout: 'tv', channels: 2 })] }));
    renderAt('/settings/library', 1100);
    const regions = screen.getAllByRole('region');
    const tv = screen.getByRole('region', { name: 'TV shows folders' });
    const videos = screen.getByRole('region', { name: /Videos folders/ });
    expect(regions.indexOf(tv)).toBeLessThan(regions.indexOf(videos));
  });

  test('an unknown folder URL shows the not-found notice', async () => {
    renderAt('/settings/library/Gone', 1100);
    expect(await screen.findByText("Folder __Gone wasn't found. It may have been deleted.")).toBeInTheDocument();
  });

  test('a folder URL waits while the list reloads instead of reporting it missing', () => {
    (useLibraryFolders as jest.Mock).mockReturnValue(libraryResult({ loading: true }));
    renderAt('/settings/library/New', 1100);
    expect(screen.queryByText(/wasn't found/)).not.toBeInTheDocument();
  });

  test('selecting another folder starts the inspector scrolled to the top', async () => {
    renderAt('/settings/library', 1100);
    await screen.findByText('inspector Kids');
    screen.getByRole('complementary').scrollTop = 240;
    await userEvent.click(screen.getByRole('button', { name: /^Main folder/ }));
    await screen.findByText('inspector main');
    expect(screen.getByRole('complementary').scrollTop).toBe(0);
  });

  test('after deleting the last TV folder, focus lands on the Videos folders heading once the list drops it', async () => {
    (useLibraryFolders as jest.Mock).mockReturnValue(libraryResult({ folders: [...folders, folder('Shows', { layout: 'tv' })] }));
    const { rerender } = renderAt('/settings/library/Shows', 1100);
    await userEvent.click(await screen.findByRole('button', { name: 'Open delete' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
    (useLibraryFolders as jest.Mock).mockReturnValue(libraryResult());
    rerender(pageAt('/settings/library/Shows'));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Videos folders' })).toHaveFocus());
  });

  test('narrow: opening a folder scrolls the window to the top', async () => {
    renderAt('/settings/library', 800);
    await userEvent.click(screen.getByRole('button', { name: /__Kids/ }));
    await screen.findByText('inspector Kids');
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
  });
});
