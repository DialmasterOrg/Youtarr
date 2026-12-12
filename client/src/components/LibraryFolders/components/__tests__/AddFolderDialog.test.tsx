import React, { useState } from 'react';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn(), isAxiosError: jest.fn() }));
jest.mock('../../../../hooks/useLibraryCheck', () => ({ useLibraryCheck: jest.fn() }));
const axios = require('axios');
import { useLibraryCheck } from '../../../../hooks/useLibraryCheck';
import { AddFolderDialog } from '../dialogs/AddFolderDialog';
import { folderNameError } from '../dialogs/AddFolderNameStep';
import { folder, inPage, makePageValue, renderInPage } from '../../__tests__/renderPage';
import { LibraryPageProvider, LibraryPageValue, MainFolderMoveOptions, useLibraryPage } from '../../LibraryFoldersContext';
import { Dialog } from '../../../ui';
import type { LibraryFolder, LibraryLayout } from '../../../../types/tvShows';
import type { ReorganizeRun } from '../../../../types/reorganize';

// The main folder holds nothing and is not the default: a TV shows folder can be created directly.
const unusedMain = [folder(''), folder('Kids', { isDefault: true, channels: 1 })];
// The main folder is the default folder: a TV shows folder starts with the main folder move.
const usedMain = [folder('', { isDefault: true }), folder('Kids', { channels: 1 })];
const MOVE_FIRST = 'Videos are still saved directly in the downloads folder. Adding a TV shows folder starts with moving them into a '
  + 'Videos folder; you review the move first.';

const renderDialog = (initialLayout: LibraryLayout = 'tv', onCreated = jest.fn(), onClose = jest.fn(), folders: LibraryFolder[] = unusedMain) => {
  const value = makePageValue({ folders });
  renderInPage(<AddFolderDialog open initialLayout={initialLayout} onClose={onClose} onCreated={onCreated} />, { value });
  return { onCreated, onClose, value };
};

const createFolder = async (name: string) => {
  await userEvent.type(screen.getByLabelText('Folder name'), name);
  await userEvent.click(screen.getByRole('button', { name: `Create __${name}` }));
};

const checkResult = (extra: Record<string, unknown> = {}) => ({
  data: null, loading: false, error: null, lastCheckedAt: null, refetch: jest.fn(), applyPlexMapping: jest.fn(), ...extra,
});

describe('AddFolderDialog', () => {
  beforeEach(() => {
    axios.post.mockReset();
    axios.post.mockResolvedValue({ data: { name: 'Science', layout: 'tv', created: true } });
    (useLibraryCheck as jest.Mock).mockReturnValue(checkResult());
  });

  test('step 1 names the types Videos and TV shows and says the type cannot be changed', () => {
    renderDialog();
    expect(screen.getByRole('radio', { name: /^Videos/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^TV shows/ })).toBeChecked();
    expect(screen.getByText("A folder's type cannot be changed later.")).toBeInTheDocument();
  });

  test('the help line says a TV shows folder is created now and a Videos folder with the first download', async () => {
    renderDialog('tv');
    await userEvent.type(screen.getByLabelText('Folder name'), 'Science');
    expect(screen.getByText('Youtarr creates /usr/src/app/data/__Science now.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: /^Videos/ }));
    expect(screen.getByText('Youtarr creates /usr/src/app/data/__Science with the first download into it.')).toBeInTheDocument();
  });

  test('a created folder moves to step 2 and is reported to the page', async () => {
    axios.post.mockResolvedValue({ data: { name: 'Science', layout: 'tv', created: true } });
    const { onCreated } = renderDialog('tv');
    await createFolder('Science');
    expect(axios.post).toHaveBeenCalledWith('/api/subfolders', { name: 'Science', layout: 'tv' }, { headers: { 'x-access-token': 'token' } });
    expect(onCreated).toHaveBeenCalledWith('Science');
    expect(await screen.findByRole('heading', { name: 'Set up your media servers' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
  });

  describe('a TV shows folder while the main folder is in use', () => {
    const renderInUse = (initialLayout: LibraryLayout = 'tv') => renderDialog(initialLayout, jest.fn(), jest.fn(), usedMain);

    test('as soon as TV shows is the type, the neutral text replaces the help line and the primary button reads Review the move', () => {
      renderInUse('tv');
      const note = screen.getByRole('status');
      expect(note).toHaveTextContent(MOVE_FIRST);
      expect(note).toHaveClass('text-info');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.queryByText(/^Youtarr creates .* now\.$/)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Review the move' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Create __/ })).not.toBeInTheDocument();
    });

    test('choosing TV shows after Videos brings the text and the button; going back to Videos gives Create again', async () => {
      renderInUse('videos');
      expect(screen.queryByText(MOVE_FIRST)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Create __Name' })).toBeInTheDocument();
      await userEvent.click(screen.getByRole('radio', { name: /^TV shows/ }));
      expect(screen.getByText(MOVE_FIRST)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Review the move' })).toBeInTheDocument();
      await userEvent.click(screen.getByRole('radio', { name: /^Videos/ }));
      expect(screen.queryByText(MOVE_FIRST)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Create __Name' })).toBeInTheDocument();
    });

    test('a Videos folder is created as before', async () => {
      axios.post.mockResolvedValue({ data: { name: 'Science', layout: 'videos', created: true } });
      const { onCreated } = renderInUse('videos');
      await createFolder('Science');
      expect(axios.post).toHaveBeenCalledWith('/api/subfolders', { name: 'Science', layout: 'videos' }, { headers: { 'x-access-token': 'token' } });
      expect(onCreated).toHaveBeenCalledWith('Science');
    });

    test('Review the move opens the main folder move review for the typed name and creates nothing', async () => {
      const { value } = renderInUse();
      await userEvent.type(screen.getByLabelText('Folder name'), ' Science ');
      await userEvent.click(screen.getByRole('button', { name: 'Review the move' }));
      expect(value.reviewMainFolderMove).toHaveBeenCalledTimes(1);
      expect((value.reviewMainFolderMove as jest.Mock).mock.calls[0][0]).toBe('Science');
      expect(axios.post).not.toHaveBeenCalled();
    });

    test('Review the move stays disabled while the name is empty or breaks a rule', async () => {
      renderInUse();
      expect(screen.getByRole('button', { name: 'Review the move' })).toBeDisabled();
      await userEvent.type(screen.getByLabelText('Folder name'), 'Kids');
      expect(screen.getByText('There is already a folder named __Kids.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Review the move' })).toBeDisabled();
    });

    test('no small Review the move button sits under the text', async () => {
      renderInUse();
      await userEvent.type(screen.getByLabelText('Folder name'), 'Science');
      expect(screen.getAllByRole('button', { name: 'Review the move' })).toHaveLength(1);
    });
  });

  const refuseMainFolderInUse = () => axios.post.mockRejectedValue({ response: { status: 409, data: {
    error: 'The downloads folder is still in use.', code: 'MAIN_FOLDER_IN_USE',
    mainFolder: { inUse: true, channels: 3, playlists: 0, isDefault: true, folders: ['A', 'B'] },
  } } });

  test('a create refused because the main folder is in use turns into the move, in the neutral tone, with what uses it', async () => {
    refuseMainFolderInUse();
    const { onCreated } = renderDialog('tv');
    await createFolder('Science');
    const note = await screen.findByRole('status');
    expect(note).toHaveTextContent(MOVE_FIRST);
    expect(note).toHaveTextContent('In use by: 3 channels, the default folder, 2 folders in the downloads folder (A, B).');
    expect(screen.queryByText('The downloads folder is still in use.')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Folder name')).not.toHaveAttribute('aria-invalid');
    expect(screen.getByRole('button', { name: 'Review the move' })).toBeEnabled();
    expect(onCreated).not.toHaveBeenCalled();
  });

  describe('Review the move', () => {
    const mainRun = (detail: ReorganizeRun['detail'], status: ReorganizeRun['status'] = 'completed'): ReorganizeRun => ({
      id: 9, kind: 'mainFolder', scope: '', label: 'the main folder', status, total: 2, moved: 2, failed: 0, error: null,
      startedAt: null, finishedAt: null, failures: [], failuresOmitted: 0, detail,
    });

    const reviewTheMove = async () => {
      const { value, onCreated, onClose } = renderDialog('tv', jest.fn(), jest.fn(), usedMain);
      await userEvent.type(screen.getByLabelText('Folder name'), 'Science');
      await userEvent.click(screen.getByRole('button', { name: 'Review the move' }));
      const [tvFolder, options] = (value.reviewMainFolderMove as jest.Mock).mock.calls[0] as [string, MainFolderMoveOptions];
      return {
        value, onCreated, onClose, tvFolder,
        finish: (run: ReorganizeRun) => act(() => options.onFinished?.(run)),
        created: (name: string) => act(() => options.onTvFolderCreated?.(name)),
        closeWhileRunning: () => act(() => options.onClosedWhileRunning?.()),
      };
    };

    test('closing the move dialog while the move runs closes Add folder too', async () => {
      const { closeWhileRunning, onClose, onCreated } = await reviewTheMove();
      closeWhileRunning();
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(onCreated).not.toHaveBeenCalled();
    });

    test('a move that created the TV shows folder goes on to step 2 for it, as after a create', async () => {
      const { finish, created } = await reviewTheMove();
      finish(mainRun({ target: 'Videos', tvFolder: 'Science', tvFolderCreated: true }));
      created('Science');
      expect(await screen.findByRole('heading', { name: 'Set up your media servers' })).toBeInTheDocument();
      expect(useLibraryCheck).toHaveBeenLastCalledWith('token', { folders: ['Science'], enabled: false });
    });

    test('a move that did not create the TV shows folder stays on step 1', async () => {
      const { finish, onCreated, onClose } = await reviewTheMove();
      finish({ ...mainRun({ target: 'Videos', tvFolder: 'Science', tvFolderCreated: false }, 'partial'), failed: 1 });
      expect(screen.getByLabelText('Folder name')).toHaveValue('Science');
      expect(screen.queryByRole('heading', { name: 'Set up your media servers' })).not.toBeInTheDocument();
      expect(onCreated).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    });

    test('a finished move clears a refusal from before it, whatever it moved', async () => {
      refuseMainFolderInUse();
      const { value } = renderDialog('tv');
      await createFolder('Science');
      await userEvent.click(await screen.findByRole('button', { name: 'Review the move' }));
      const [, options] = (value.reviewMainFolderMove as jest.Mock).mock.calls[0] as [string, MainFolderMoveOptions];
      act(() => options.onFinished?.({ ...mainRun({ target: 'Videos', tvFolder: 'Science', tvFolderCreated: false }, 'partial'), failed: 1 }));
      expect(screen.queryByText(/^In use by:/)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Create __Science' })).toBeInTheDocument();
    });

    describe('focus once the move dialog over it closes', () => {
      // The page's move dialog: a modal dialog opened over Add folder with the review's options, as index.tsx does.
      function UnderMoveDialog({ run }: { run: ReorganizeRun }) {
        const outer = useLibraryPage();
        const [move, setMove] = useState<MainFolderMoveOptions | null>(null);
        const value: LibraryPageValue = { ...outer, reviewMainFolderMove: (_tvFolder, options = {}) => setMove(options) };
        const finish = () => {
          move?.onFinished?.(run);
          if (run.detail.tvFolderCreated) move?.onTvFolderCreated?.(run.detail.tvFolder ?? '');
        };
        return (
          <LibraryPageProvider value={value}>
            <AddFolderDialog open initialLayout="tv" onClose={jest.fn()} onCreated={jest.fn()} />
            {move && (
              <Dialog open onClose={() => setMove(null)} aria-label="Move" onCloseAutoFocus={move.onCloseAutoFocus}>
                <button type="button" onClick={finish}>Finish move</button>
                <button type="button" onClick={() => setMove(null)}>Close move</button>
              </Dialog>
            )}
          </LibraryPageProvider>
        );
      }

      const moveThenClose = async (run: ReorganizeRun, servers: LibraryPageValue['servers'], {
        finish = true, folders = usedMain, refused = false,
      }: { finish?: boolean; folders?: LibraryFolder[]; refused?: boolean } = {}) => {
        renderInPage(<UnderMoveDialog run={run} />, { value: makePageValue({
          folders, servers, configuredServers: servers.map((server) => server.serverType),
        }) });
        if (refused) {
          refuseMainFolderInUse();
          await createFolder('Science');
        } else {
          await userEvent.type(screen.getByLabelText('Folder name'), 'Science');
        }
        await userEvent.click(await screen.findByRole('button', { name: 'Review the move' }));
        if (finish) await userEvent.click(await screen.findByRole('button', { name: 'Finish move' }));
        await userEvent.click(await screen.findByRole('button', { name: 'Close move' }));
        await waitFor(() => expect(screen.queryByRole('button', { name: 'Close move' })).not.toBeInTheDocument());
      };

      test('on step 2 it goes to the first server section, as when step 2 opens', async () => {
        await moveThenClose(mainRun({ target: 'Videos', tvFolder: 'Science', tvFolderCreated: true }), [{ serverType: 'plex', name: 'Plex' }]);
        await waitFor(() => expect(screen.getByTestId('add-folder-server-plex')).toHaveFocus());
      });

      test('on step 2 with no server connected it goes to the heading', async () => {
        await moveThenClose(mainRun({ target: 'Videos', tvFolder: 'Science', tvFolderCreated: true }), []);
        await waitFor(() => expect(screen.getByRole('heading', { name: 'Set up your media servers' })).toHaveFocus());
      });

      test('on step 1 with Review the move still shown, as after a cancelled review, it goes back to that button', async () => {
        await moveThenClose(mainRun({ target: 'Videos', tvFolder: 'Science', tvFolderCreated: false }), [{ serverType: 'plex', name: 'Plex' }],
          { finish: false });
        await waitFor(() => expect(screen.getByRole('button', { name: 'Review the move' })).toHaveFocus());
      });

      test('on step 1 once Review the move is gone it goes to the folder name', async () => {
        await moveThenClose({ ...mainRun({ target: 'Videos', tvFolder: 'Science', tvFolderCreated: false }, 'partial'), failed: 1 },
          [{ serverType: 'plex', name: 'Plex' }], { folders: unusedMain, refused: true });
        expect(screen.queryByRole('button', { name: 'Review the move' })).not.toBeInTheDocument();
        await waitFor(() => expect(screen.getByLabelText('Folder name')).toHaveFocus());
      });
    });
  });

  test('a server error on step 1 marks the field invalid', async () => {
    axios.post.mockRejectedValue({ response: { status: 500, data: { error: "Couldn't create the folder on disk: EACCES" } } });
    renderDialog('videos');
    await createFolder('Science');
    expect(await screen.findByText("Couldn't create the folder on disk: EACCES")).toBeInTheDocument();
    expect(screen.getByLabelText('Folder name')).toHaveAttribute('aria-invalid', 'true');
  });

  test.each([
    ['a malformed main folder body', { channels: 'x' }],
    ['no main folder body', undefined],
  ])('a MAIN_FOLDER_IN_USE refusal with %s still turns into the move, without the In use by line', async (_label, mainFolder) => {
    axios.post.mockRejectedValue({ response: { status: 409, data: { error: 'In use.', code: 'MAIN_FOLDER_IN_USE', mainFolder } } });
    renderDialog('tv');
    await createFolder('Science');
    expect(await screen.findByRole('status')).toHaveTextContent(MOVE_FIRST);
    expect(screen.queryByText(/In use by/)).not.toBeInTheDocument();
    expect(screen.queryByText('In use.')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review the move' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /^Create __/ })).not.toBeInTheDocument();
  });

  test('step 2 moves focus to its heading when no media server is connected', async () => {
    renderDialog('videos');
    await createFolder('Science');
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Set up your media servers' })).toHaveFocus());
  });

  test('step 2 moves focus to the first server section, which stays put when the check answers', async () => {
    const checking = checkResult({ loading: true });
    (useLibraryCheck as jest.Mock).mockReturnValue(checking);
    const value = makePageValue({
      servers: [{ serverType: 'plex', name: 'Plex' }, { serverType: 'jellyfin', name: 'Jellyfin' }], configuredServers: ['plex', 'jellyfin'],
    });
    const ui = () => <AddFolderDialog open initialLayout="videos" onClose={jest.fn()} onCreated={jest.fn()} />;
    const { rerender } = renderInPage(ui(), { value });
    await createFolder('Science');
    await waitFor(() => expect(screen.getByTestId('add-folder-server-plex')).toHaveFocus());
    expect(within(screen.getByTestId('add-folder-server-plex')).getByText('Checking Plex...')).toBeInTheDocument();

    (useLibraryCheck as jest.Mock).mockReturnValue({ ...checking, loading: false, data: {
      servers: [{ serverType: 'plex', name: 'Plex', reachable: true, error: null, downloadsPath: '/data' },
        { serverType: 'jellyfin', name: 'Jellyfin', reachable: true, error: null, downloadsPath: '/data' }],
      folders: [],
    } });
    rerender(inPage(ui(), value));
    expect(screen.queryByText('Checking Plex...')).not.toBeInTheDocument();
    expect(screen.getByTestId('add-folder-server-plex')).toHaveFocus();
  });

  test('step 2 gives See your options a 44px target on phones', async () => {
    (useLibraryCheck as jest.Mock).mockReturnValue(checkResult({ data: {
      servers: [{ serverType: 'jellyfin', name: 'Jellyfin', reachable: true, error: null, downloadsPath: '/data' }],
      folders: [{ name: 'Science', layout: 'tv', hasFiles: false, channels: 0, servers: [{
        serverType: 'jellyfin', status: 'missing', issues: [{ code: 'nestedLibrary', message: 'Nested', libraryId: '1' }],
        libraries: [{ id: '1', name: 'YouTube', type: 'videos', location: '/data', relation: 'covers' }],
      }] }],
    } }));
    renderInPage(<AddFolderDialog open initialLayout="tv" onClose={jest.fn()} onCreated={jest.fn()} />, {
      value: makePageValue({ folders: unusedMain, phone: true, servers: [{ serverType: 'jellyfin', name: 'Jellyfin' }], configuredServers: ['jellyfin'] }),
    });
    await createFolder('Science');
    expect(await screen.findByRole('button', { name: 'See your options' })).toHaveClass('inline-flex', 'min-h-[44px]', 'items-center');
  });

  const stepTwoNote = async (configured: Array<'plex' | 'jellyfin' | 'emby'>) => {
    const names = { plex: 'Plex', jellyfin: 'Jellyfin', emby: 'Emby' };
    (useLibraryCheck as jest.Mock).mockReturnValue(checkResult({ data: { servers: [], folders: [] } }));
    renderInPage(<AddFolderDialog open initialLayout="tv" onClose={jest.fn()} onCreated={jest.fn()} />, {
      value: makePageValue({ folders: unusedMain, servers: configured.map((serverType) => ({ serverType, name: names[serverType] })), configuredServers: configured }),
    });
    await createFolder('Science');
    await screen.findByRole('heading', { name: 'Set up your media servers' });
  };

  test('step 2 mentions only Kodi when every server is connected', async () => {
    await stepTwoNote(['plex', 'jellyfin', 'emby']);
    expect(screen.getByText("Kodi isn't checked.")).toBeInTheDocument();
  });

  test('step 2 names each server that is not connected', async () => {
    await stepTwoNote(['plex']);
    expect(screen.getByText("Jellyfin and Emby aren't connected to Youtarr, so they weren't checked. Kodi isn't checked.")).toBeInTheDocument();
  });

  describe('closing step 2 and the page check', () => {
    const plexServers = { servers: [{ serverType: 'plex' as const, name: 'Plex' }], configuredServers: ['plex' as const] };
    const missingData = {
      servers: [{ serverType: 'plex', name: 'Plex', reachable: true, error: null, downloadsPath: '/yt' }],
      folders: [{ name: 'Science', layout: 'tv', hasFiles: false, channels: 0, servers: [{
        serverType: 'plex', status: 'missing', libraries: [], plexMapping: { mappedLibraryId: null, suggestedLibraryId: null, choice: 'none' },
        issues: [{ code: 'noLibrary', message: 'No Plex TV Shows library holds __Science.' }],
      }] }],
    };

    const openStepTwo = async () => {
      const dialogCheck = checkResult({ data: missingData });
      (useLibraryCheck as jest.Mock).mockReturnValue(dialogCheck);
      const onClose = jest.fn();
      const value = makePageValue({ folders: unusedMain, ...plexServers });
      renderInPage(<AddFolderDialog open initialLayout="tv" onClose={onClose} onCreated={jest.fn()} />, { value });
      await createFolder('Science');
      await screen.findByRole('heading', { name: 'Set up your media servers' });
      return { dialogCheck, onClose, value };
    };

    test('refetches the page check once when the footer Check now ran, then Done', async () => {
      const { dialogCheck, onClose, value } = await openStepTwo();
      await userEvent.click(screen.getByRole('button', { name: 'Check now' }));
      expect(dialogCheck.refetch).toHaveBeenCalledTimes(1);
      await userEvent.click(screen.getByRole('button', { name: 'Done' }));
      expect(value.check.refetch).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    test('refetches the page check once when an in-card check ran, then Finish later', async () => {
      const { dialogCheck, onClose, value } = await openStepTwo();
      await userEvent.click(screen.getByRole('button', { name: 'I added it, check again' }));
      expect(dialogCheck.refetch).toHaveBeenCalledTimes(1);
      await userEvent.click(screen.getByRole('button', { name: 'Finish later' }));
      expect(value.check.refetch).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    test('Check now that finds the folder held asks that server to scan, once', async () => {
      const heldData = {
        ...missingData,
        folders: [{ ...missingData.folders[0], servers: [{
          serverType: 'plex', status: 'ok', issues: [], plexMapping: { mappedLibraryId: null, suggestedLibraryId: '7', choice: 'none' },
          libraries: [{ id: '7', name: 'Science Shows', type: 'tv', location: '/yt/__Science', relation: 'exact' }],
        }] }],
      };
      const { dialogCheck } = await openStepTwo();
      dialogCheck.refetch.mockResolvedValue(heldData);
      const scans = () => axios.post.mock.calls.filter(([url]: [string]) => url === '/api/library-folders/scan');

      await userEvent.click(screen.getByRole('button', { name: 'Check now' }));

      await waitFor(() => expect(scans()).toHaveLength(1));
      expect(scans()[0]).toEqual([
        '/api/library-folders/scan', { serverType: 'plex', folders: ['Science'], libraryIds: ['7'] }, { headers: { 'x-access-token': 'token' } },
      ]);
    });

    test('sends nothing when the dialog check was not run again, then Done', async () => {
      const { onClose, value } = await openStepTwo();
      await userEvent.click(screen.getByRole('button', { name: 'Done' }));
      expect(value.check.refetch).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  test('opened on a TV shows folder a main folder move created, it starts at step 2 for that folder', async () => {
    const onCreated = jest.fn();
    renderInPage(<AddFolderDialog open initialLayout="tv" createdFolder="Shows" onClose={jest.fn()} onCreated={onCreated} />,
      { value: makePageValue({ folders: [...unusedMain, folder('Shows', { layout: 'tv' })] }) });
    expect(await screen.findByRole('heading', { name: 'Set up your media servers' })).toBeInTheDocument();
    expect(useLibraryCheck).toHaveBeenLastCalledWith('token', { folders: ['Shows'], enabled: false });
    expect(onCreated).not.toHaveBeenCalled();
  });

  test('without servers the step states the first-download line once, however many boxes follow', async () => {
    renderDialog('videos');
    axios.post.mockResolvedValue({ data: { name: 'Science', layout: 'videos', created: true } });
    await createFolder('Science');
    await screen.findByRole('heading', { name: 'Set up your media servers' });
    expect(screen.getAllByText('Youtarr creates this folder on disk with the first download into it. Add it to your library then.')).toHaveLength(1);
    expect(screen.getAllByText('Your step: Youtarr does not create media server libraries.')).toHaveLength(1);
  });

  test('reopening shows step 1 again, and a changed initialLayout while open keeps a typed name', async () => {
    const value = makePageValue({ folders: unusedMain });
    const dialog = (open: boolean, layout: LibraryLayout) => inPage(<AddFolderDialog open={open} initialLayout={layout} onClose={jest.fn()} onCreated={jest.fn()} />, value);
    const { rerender } = renderInPage(<AddFolderDialog open initialLayout="tv" onClose={jest.fn()} onCreated={jest.fn()} />, { value });
    await createFolder('Science');
    await screen.findByRole('heading', { name: 'Set up your media servers' });
    rerender(dialog(false, 'tv'));
    rerender(dialog(true, 'videos'));
    expect(screen.queryByRole('heading', { name: 'Set up your media servers' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Folder name')).toHaveValue('');
    expect(screen.getByRole('radio', { name: /^Videos/ })).toBeChecked();
    await userEvent.type(screen.getByLabelText('Folder name'), 'Kept');
    rerender(dialog(true, 'tv'));
    expect(screen.getByLabelText('Folder name')).toHaveValue('Kept');
  });

  test('a refusal for a folder that is not empty shows only the server message', async () => {
    axios.post.mockRejectedValue({ response: { status: 409, data: { error: '__Science already holds files.', code: 'FOLDER_NOT_EMPTY' } } });
    renderDialog('tv');
    await createFolder('Science');
    expect(await screen.findByText('__Science already holds files.')).toBeInTheDocument();
    expect(screen.queryByText(/In use by/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review the move' })).not.toBeInTheDocument();
  });

  test('a create refused while files are being moved shows the server text and no move', async () => {
    axios.post.mockRejectedValue({ response: { status: 409, data: {
      error: 'Downloads are being moved. Try again when that finishes.', code: 'REORGANIZE_RUNNING',
    } } });
    renderDialog('tv');
    await createFolder('Science');
    expect(await screen.findByText('Downloads are being moved. Try again when that finishes.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review the move' })).not.toBeInTheDocument();
  });

  test('editing the name clears a refusal', async () => {
    axios.post.mockRejectedValue({ response: { status: 409, data: { error: 'Refused.', code: 'LAYOUT_FIXED' } } });
    renderDialog('tv');
    await createFolder('Science');
    expect(await screen.findByText('Refused.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Folder name'), 's');
    expect(screen.queryByText('Refused.')).not.toBeInTheDocument();
  });

  test('Create stays disabled while the name breaks a rule', async () => {
    renderDialog('tv');
    await userEvent.type(screen.getByLabelText('Folder name'), 'Kids');
    expect(screen.getByText('There is already a folder named __Kids.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create __Kids' })).toBeDisabled();
  });
});

describe('folderNameError', () => {
  test.each([
    ['_x', 'Leave out the underscores: Youtarr adds __ for you.'],
    ['a/b', 'Use letters, numbers, spaces, hyphens and underscores only.'],
    ['x'.repeat(101), 'Use 100 characters or fewer.'],
    ['Playlists', '"playlists" is reserved for Youtarr\'s playlist files.'],
    ['kids', 'There is already a folder named __kids.'],
  ])('%s', (name, message) => {
    expect(folderNameError(name, ['Kids'])).toBe(message);
  });

  test('accepts a valid name and an empty one', () => {
    expect(folderNameError('Science 2', ['Kids'])).toBeNull();
    expect(folderNameError('  ', [])).toBeNull();
  });
});
