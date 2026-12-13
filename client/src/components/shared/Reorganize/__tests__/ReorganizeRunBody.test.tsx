import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import ReorganizeRunBody from '../ReorganizeRunBody';
import type { ReorganizeLibraryEdit, ReorganizeRun } from '../../../../types/reorganize';

const mockUseConfig = jest.fn();
jest.mock('../../../../hooks/useConfig', () => ({
  useConfig: (token: string | null) => mockUseConfig(token),
}));
const mockUseLibraryFolders = jest.fn();
jest.mock('../../../../hooks/useLibraryFolders', () => ({
  useLibraryFolders: (token: string | null) => mockUseLibraryFolders(token),
}));
const mockUseLibraryCheck = jest.fn();
jest.mock('../../../../hooks/useLibraryCheck', () => ({
  useLibraryCheck: (token: string | null, options: unknown) => mockUseLibraryCheck(token, options),
}));

const run = (over: Partial<ReorganizeRun> = {}): ReorganizeRun => ({
  id: 4,
  kind: 'channel',
  scope: 'UC1',
  label: 'Rick Astley',
  status: 'completed',
  total: 12,
  moved: 12,
  failed: 0,
  error: null,
  startedAt: null,
  finishedAt: null,
  failures: [],
  failuresOmitted: 0,
  detail: {},
  watchState: [],
  ...over,
});

const EDIT: ReorganizeLibraryEdit = {
  serverType: 'jellyfin', serverName: 'Jellyfin', downloadsPath: 'Q:\\Youtube_test', libraryId: '1', libraryName: 'Youtarr',
  location: 'Q:\\Youtube_test', state: 'todo', videosFolders: ['Videos'],
};
const JELLYFIN = { serverType: 'jellyfin' as const, name: 'Jellyfin', downloadsPath: 'Q:\\Youtube_test', rootLibraries: [] };
const mainRun = (over: Partial<ReorganizeRun> = {}): ReorganizeRun => run({
  kind: 'mainFolder', scope: '', label: 'the main folder', total: 3, moved: 3,
  detail: { target: 'Videos', tvFolder: 'TV Shows', servers: [JELLYFIN], videos: 40 },
  libraryEdits: [EDIT],
  ...over,
});

function renderBody(props: Partial<React.ComponentProps<typeof ReorganizeRunBody>> & { run: ReorganizeRun }) {
  const onRetry = jest.fn();
  const onCheckAgain = jest.fn();
  render(<ReorganizeRunBody token="token" onRetry={onRetry} retrying={false} onCheckAgain={onCheckAgain} {...props} />);
  return { onRetry, onCheckAgain, user: userEvent.setup() };
}

describe('ReorganizeRunBody', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseConfig.mockReturnValue({ config: { youtubeOutputDirectory: '/data/youtube' } });
    mockUseLibraryFolders.mockReturnValue({ folders: [], loading: false, error: null });
    // The TV shows folder's check has answered, with no server: before it answers the steps read as checking.
    mockUseLibraryCheck.mockReturnValue({
      data: { servers: [], folders: [] }, loading: false, error: null, lastCheckedAt: 1, refetch: jest.fn().mockResolvedValue(null),
      applyPlexMapping: jest.fn(),
    });
  });

  test('shows the progress of a running move and that it can be closed', () => {
    renderBody({ run: run({ status: 'running', moved: 3, failed: 1 }) });

    expect(screen.getByText('Moving 4 of 12 videos...')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.getByText('You can close this. The move continues, and downloads wait until it finishes.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  test('counts folders while a main folder move runs', () => {
    renderBody({ run: mainRun({ status: 'running', moved: 1, libraryEdits: [] }) });

    expect(screen.getByText('Moving folder 1 of 3...')).toBeInTheDocument();
  });

  test('a completed channel move says how many videos moved', () => {
    renderBody({ run: run() });

    expect(screen.getByText('Youtarr moved 12 videos.')).toBeInTheDocument();
  });

  test('a partial channel move lists what did not move, with Retry', async () => {
    const { onRetry, user } = renderBody({ run: run({
      status: 'partial', moved: 10, failed: 2,
      failures: [
        { youtubeId: 'a1', title: 'First', reason: 'Another file is already at its new place.' },
        { youtubeId: 'b2', title: 'Second', reason: 'Another program has a file open. Retry in a minute.' },
      ],
    }) });

    expect(screen.getByText('2 videos not moved yet')).toBeInTheDocument();
    expect(screen.getByText('First: Another file is already at its new place.')).toBeInTheDocument();
    expect(screen.getByText('Second: Another program has a file open. Retry in a minute.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalled();
  });

  test('says how many more did not move than are listed', () => {
    renderBody({ run: run({
      status: 'partial', moved: 1, failed: 60, failuresOmitted: 10,
      failures: [{ youtubeId: 'a1', title: 'First', reason: 'Busy.' }],
    }) });

    expect(screen.getByText('and 10 more')).toBeInTheDocument();
  });

  test('a channel move that moved nothing says, from the run, where its videos still are', () => {
    renderBody({ run: run({
      status: 'failed', moved: 0, failed: 12, failures: [{ youtubeId: 'a1', title: 'First', reason: 'Busy.' }],
      detail: { from: { layout: 'videos', libraryFolder: 'Videos' }, to: { layout: 'tv', libraryFolder: 'TV Shows' } },
    }) });

    expect(screen.getByText(/set to TV show, but its existing videos are still in __Videos/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  describe("a change to a channel's shows", () => {
    const TV = { layout: 'tv' as const, libraryFolder: 'TV Shows' };
    const titleRun = (over: Partial<ReorganizeRun> = {}): ReorganizeRun => run({
      kind: 'titleShows', scope: 'UC2', label: 'Hermitcraft', detail: { label: 'Hermitcraft', from: TV, to: TV }, ...over,
    });

    test('counts videos while it runs', () => {
      renderBody({ run: titleRun({ status: 'running', moved: 3, failed: 1 }) });

      expect(screen.getByText('Moving 4 of 12 videos...')).toBeInTheDocument();
    });

    test('that moved nothing says the shows are saved, with Retry, and never advises switching back', () => {
      renderBody({ run: titleRun({
        status: 'partial', moved: 0, failed: 12, failures: [{ youtubeId: 'a1', title: 'First', reason: 'Busy.' }],
      }) });

      expect(screen.getByText('The shows are saved, but 12 videos are still where they were. Retry to move them.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
      expect(screen.queryByText(/switch it back/)).not.toBeInTheDocument();
    });

    test('a completed move says how many videos moved', () => {
      renderBody({ run: titleRun() });

      expect(screen.getByText('Youtarr moved 12 videos.')).toBeInTheDocument();
    });

    test('a completed move with nothing to move says the shows are saved', () => {
      renderBody({ run: titleRun({ total: 0, moved: 0, failed: 0 }) });

      expect(screen.getByText('The shows are saved. No video moved.')).toBeInTheDocument();
      expect(screen.queryByText(/Youtarr moved/)).not.toBeInTheDocument();
    });
  });

  test('a run that moved nothing without its folders on record says how many did not move', () => {
    renderBody({ run: run({ status: 'failed', moved: 0, failed: 12 }) });

    expect(screen.getByText('12 videos not moved yet')).toBeInTheDocument();
  });

  test("shows the run's own error above the failures", () => {
    renderBody({ run: run({ status: 'failed', moved: 2, failed: 10, error: "The move stopped before it finished. See Youtarr's log for the cause, then use Retry." }) });

    expect(screen.getByText("The move stopped before it finished. See Youtarr's log for the cause, then use Retry.")).toBeInTheDocument();
  });

  test('one line names every server asked to scan, in the run\'s order', () => {
    renderBody({ run: mainRun({ detail: { target: 'Videos', tvFolder: 'TV Shows', servers: [JELLYFIN], scans: [
      { serverType: 'plex', ok: true, error: null },
      { serverType: 'jellyfin', ok: true, error: null },
      { serverType: 'emby', ok: true, error: null },
    ] } }) });

    expect(screen.getByText('Youtarr asked Plex, Jellyfin and Emby to scan.')).toBeInTheDocument();
    expect(screen.queryByText('Youtarr asked Plex to scan.')).not.toBeInTheDocument();
  });

  test('two servers asked share the line; a failed request keeps its own', () => {
    renderBody({ run: run({ detail: { scans: [
      { serverType: 'plex', ok: true, error: null },
      { serverType: 'emby', ok: false, error: 'HTTP 401' },
      { serverType: 'jellyfin', ok: true, error: null },
    ] } }) });

    expect(screen.getByText('Youtarr asked Plex and Jellyfin to scan.')).toBeInTheDocument();
    expect(screen.getByText('Youtarr could not ask Emby to scan (HTTP 401). Your step: right-click the library card and choose Scan Library Files.'))
      .toBeInTheDocument();
  });

  test('says which servers were asked to scan, and the step for one that could not be', () => {
    renderBody({ run: run({ detail: { scans: [
      { serverType: 'jellyfin', ok: true, error: null },
      { serverType: 'emby', ok: false, error: 'HTTP 401' },
    ] } }) });

    expect(screen.getByText('Youtarr asked Jellyfin to scan.')).toBeInTheDocument();
    expect(screen.getByText('Youtarr could not ask Emby to scan (HTTP 401). Your step: right-click the library card and choose Scan Library Files.'))
      .toBeInTheDocument();
  });

  describe('watch state', () => {
    test('waiting for the server to scan', () => {
      renderBody({ run: run({ watchState: [{ serverType: 'jellyfin', held: 40, restored: 31, pending: 9, unchanged: 0 }] }) });

      expect(screen.getByText('Watch state: 31 of 40 restored on Jellyfin; waiting for Jellyfin to scan the new files.')).toBeInTheDocument();
    });

    test('the server still lists the old place', () => {
      renderBody({ run: run({ watchState: [{ serverType: 'jellyfin', held: 40, restored: 31, pending: 9, unchanged: 9 }] }) });

      expect(screen.getByText(/Jellyfin still lists the other 9 at their old place, with their watch state\./)).toBeInTheDocument();
    });

    test('every video restored', () => {
      renderBody({ run: run({ watchState: [{ serverType: 'jellyfin', held: 5, restored: 5, pending: 0, unchanged: 0 }] }) });

      expect(screen.getByText('Watch state restored on Jellyfin (5 videos).')).toBeInTheDocument();
    });
  });

  describe('a finished main folder move', () => {
    test('says how many folders and videos moved, and what Youtarr created', () => {
      renderBody({ run: mainRun() });

      expect(screen.getByText('Youtarr moved 3 folders (40 videos) out of the main folder.')).toBeInTheDocument();
      expect(screen.getByText('Youtarr created the TV shows folder __TV Shows.')).toBeInTheDocument();
    });

    test('names each Videos folder things went into', () => {
      renderBody({ run: mainRun({
        moved: 2,
        detail: {
          target: 'Videos', tvFolder: 'TV Shows', servers: [JELLYFIN], videos: 5,
          destinations: [{ folder: 'Videos', folders: 1, videos: 3 }, { folder: 'Issue1100', folders: 1, videos: 2 }], looseVideos: 0,
        },
      }) });

      expect(screen.getByText('Youtarr moved 1 folder (3 videos) into __Videos.')).toBeInTheDocument();
      expect(screen.getByText('Youtarr moved 1 folder (2 videos) into __Issue1100.')).toBeInTheDocument();
    });

    test('names each library edit with its edit control, the new path to copy, its state, and Check again', async () => {
      const { onCheckAgain, user } = renderBody({ run: mainRun() });

      expect(screen.getByText('Your steps')).toBeInTheDocument();
      const edit = within(screen.getByRole('list', { name: 'Library edits' })).getByRole('listitem');
      expect(edit).toHaveTextContent('In Jellyfin: Dashboard > Libraries, Youtarr > Manage library. Add the folder Q:\\Youtube_test\\__Videos, '
        + 'then remove Q:\\Youtube_test.');
      expect(within(edit).getByText('Q:\\Youtube_test\\__Videos')).toBeInTheDocument();
      expect(within(edit).getByRole('button', { name: 'Copy path' })).toBeInTheDocument();
      expect(screen.getByText('To do')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Check again' }));
      expect(onCheckAgain).toHaveBeenCalled();
    });

    test('lists every Videos folder of an edit, each with its own copy button', () => {
      renderBody({ run: mainRun({ libraryEdits: [{ ...EDIT, videosFolders: ['Videos', 'Kids'] }] }) });

      // The first item is the edit; the folder lines are items of its own list.
      const [edit] = within(screen.getByRole('list', { name: 'Library edits' })).getAllByRole('listitem');
      expect(edit).toHaveTextContent('In Jellyfin: Dashboard > Libraries, Youtarr > Manage library. Add these folders, then remove Q:\\Youtube_test:');
      const paths = within(edit).getByRole('list', { name: 'Folders to add' });
      expect(within(paths).getByText('Q:\\Youtube_test\\__Videos')).toBeInTheDocument();
      expect(within(paths).getByText('Q:\\Youtube_test\\__Kids')).toBeInTheDocument();
      expect(within(paths).getAllByRole('button', { name: 'Copy path' })).toHaveLength(2);
    });

    test('keeps the server\'s scan menu behind Videos not showing up?, out of the edit', () => {
      renderBody({ run: mainRun() });

      const edit = within(screen.getByRole('list', { name: 'Library edits' })).getByRole('listitem');
      const hint = 'If videos do not show up in Jellyfin afterwards: go to Dashboard > Libraries, open the library\'s menu (the three dots) and choose Scan library.';
      expect(within(edit).queryByText(hint)).not.toBeInTheDocument();
      expect(screen.getByText(hint)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Videos not showing up?' })).toHaveAttribute('aria-expanded', 'false');
    });

    test('says under an edit that Check again found done whether Youtarr could ask its server to scan', () => {
      const scanForEdit = jest.fn(() => ({ serverType: 'jellyfin' as const, ok: false, error: 'not reachable' }));
      renderBody({ run: mainRun({ libraryEdits: [{ ...EDIT, state: 'done' }] }), scanForEdit });

      const edit = within(screen.getByRole('list', { name: 'Library edits' })).getByRole('listitem');
      expect(within(edit).getByText('Youtarr could not ask Jellyfin to scan (not reachable). Your step: '
        + 'go to Dashboard > Libraries, open the library\'s menu (the three dots) and choose Scan library.')).toBeInTheDocument();
      expect(within(edit).queryByText(/afterwards:/)).not.toBeInTheDocument();
      expect(scanForEdit).toHaveBeenCalledWith({ ...EDIT, state: 'done' });
    });

    test('a done edit reads Done, and one that could not be checked says so', () => {
      renderBody({ run: mainRun({ libraryEdits: [{ ...EDIT, state: 'done' }, { ...EDIT, serverType: 'emby', serverName: 'Emby', state: 'unknown' }] }) });

      expect(screen.getByText('Done')).toBeInTheDocument();
      expect(screen.getByText('Could not check')).toBeInTheDocument();
    });

    test('shows the TV shows folder setup for each recorded server at its own path', () => {
      renderBody({ run: mainRun() });

      expect(screen.getByText('In Jellyfin: Dashboard > Libraries > Add Media Library')).toBeInTheDocument();
      expect(screen.getByText('Q:\\Youtube_test\\__TV Shows')).toBeInTheDocument();
    });

    test("with no server recorded, gives the generic steps on Youtarr's own paths", () => {
      mockUseLibraryCheck.mockReturnValue({
        data: { servers: [], folders: [] }, loading: false, error: null, lastCheckedAt: 1, refetch: jest.fn(), applyPlexMapping: jest.fn(),
      });
      renderBody({ run: mainRun({ libraryEdits: [], detail: { target: 'Videos', tvFolder: 'TV Shows', servers: [] } }) });

      expect(mockUseConfig).toHaveBeenCalledWith('token');
      expect(screen.getByText(/^If a library on your media server shows your whole downloads folder/)).toHaveTextContent(
        'If a library on your media server shows your whole downloads folder, edit it: add the folder /data/youtube/__Videos, then remove /data/youtube.'
      );
      expect(screen.getAllByText('/data/youtube/__TV Shows').length).toBeGreaterThan(0);
      expect(screen.getByText('This is the path Youtarr was set up with. The path on your media server may be different.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Check again' })).not.toBeInTheDocument();
      expect(screen.getByText('Then scan that library on your media server, so it finds the videos at their new place.')).toBeInTheDocument();
      expect(screen.queryByText(/If videos do not show up/)).not.toBeInTheDocument();
    });

    test('the generic steps list every Videos folder, the target first', () => {
      mockUseLibraryCheck.mockReturnValue({
        data: { servers: [], folders: [] }, loading: false, error: null, lastCheckedAt: 1, refetch: jest.fn(), applyPlexMapping: jest.fn(),
      });
      mockUseLibraryFolders.mockReturnValue({
        folders: [
          { name: '', layout: 'videos', isDefault: false, hasFiles: false, channels: 0 },
          { name: 'Kids', layout: 'videos', isDefault: false, hasFiles: true, channels: 1 },
          { name: 'TV Shows', layout: 'tv', isDefault: false, hasFiles: false, channels: 0 },
          { name: 'Videos', layout: 'videos', isDefault: true, hasFiles: true, channels: 3 },
        ],
        loading: false,
        error: null,
      });
      renderBody({ run: mainRun({ libraryEdits: [], detail: { target: 'Videos', tvFolder: 'TV Shows', servers: [] } }) });

      expect(mockUseLibraryFolders).toHaveBeenCalledWith('token');
      expect(screen.getByText(/^If a library on your media server shows your whole downloads folder/)).toHaveTextContent(
        'If a library on your media server shows your whole downloads folder, edit it. Add these folders, then remove /data/youtube:'
      );
      const paths = screen.getByRole('list', { name: 'Folders to add' });
      const [first, second] = within(paths).getAllByRole('listitem');
      expect(first).toHaveTextContent('/data/youtube/__Videos');
      expect(second).toHaveTextContent('/data/youtube/__Kids');
      expect(within(paths).getAllByRole('button', { name: 'Copy path' })).toHaveLength(2);
      expect(screen.getByText('This is the path Youtarr was set up with. The path on your media server may be different.')).toBeInTheDocument();
    });

    test('with no server recorded but one in the check of the TV shows folder: that server\'s steps, not the generic ones', () => {
      mockUseLibraryCheck.mockReturnValue({
        data: {
          servers: [{ serverType: 'plex', name: 'Plex', reachable: true, error: null, downloadsPath: '/px' }],
          folders: [{ name: 'TV Shows', layout: 'tv', hasFiles: false, channels: 0, servers: [{ serverType: 'plex', status: 'missing', issues: [], libraries: [] }] }],
        },
        loading: false, error: null, lastCheckedAt: 1, refetch: jest.fn(), applyPlexMapping: jest.fn(),
      });
      renderBody({ run: mainRun({ libraryEdits: [], detail: { target: 'Videos', tvFolder: 'TV Shows', servers: [] } }) });

      expect(screen.getByText('Two things to do on Plex. Youtarr cannot change your libraries for you.')).toBeInTheDocument();
      expect(screen.getByText('/px/__TV Shows')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument();
      expect(screen.queryByText(/^Then scan that library/)).not.toBeInTheDocument();
    });

    test('repeats what stays in the main folder', () => {
      renderBody({ run: mainRun({ detail: { target: 'Videos', tvFolder: 'TV Shows', servers: [JELLYFIN], stays: ['Stray', 'Old'] } }) });

      expect(screen.getByText('These stay in the main folder: Stray, Old')).toBeInTheDocument();
    });

    test('with failures after creating the TV shows folder, lists them under Not moved yet', () => {
      renderBody({ run: mainRun({
        status: 'partial', moved: 2, failed: 1,
        detail: { target: 'Videos', tvFolder: 'TV Shows', servers: [JELLYFIN], tvFolderCreated: true },
        failures: [{ name: 'Old Chan', title: null, reason: 'Busy.' }],
      }) });

      expect(screen.getByText('Youtarr moved 2 folders out of the main folder.')).toBeInTheDocument();
      expect(screen.getByText('Youtarr created the TV shows folder __TV Shows.')).toBeInTheDocument();
      expect(screen.getByText('Not moved yet:')).toBeInTheDocument();
      expect(screen.getByText('Old Chan: Busy.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    });

    test('with failures before the TV shows folder, says it was not created and lists no steps', () => {
      renderBody({ run: mainRun({
        status: 'partial', moved: 1, failed: 2, libraryEdits: [],
        detail: { target: 'Videos', tvFolder: 'TV Shows', servers: [JELLYFIN], tvFolderCreated: false },
      }) });

      expect(screen.getByText('2 folders not moved yet, so __TV Shows was not created. Retry finishes the move.')).toBeInTheDocument();
      expect(screen.queryByText('Your steps')).not.toBeInTheDocument();
    });

    test('shows why the TV shows folder was not created, with Retry', () => {
      renderBody({ run: mainRun({
        status: 'partial', moved: 3, failed: 0, libraryEdits: [],
        detail: { target: 'Videos', tvFolder: 'TV Shows', servers: [JELLYFIN], tvFolderCreated: false, tvFolderError: 'Youtarr could not create the TV shows folder. See Youtarr\'s log.' },
      }) });

      expect(screen.getByText('Youtarr moved 3 folders out of the main folder.')).toBeInTheDocument();
      expect(screen.getByText("Youtarr could not create the TV shows folder. See Youtarr's log.")).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    });

    describe('without a TV shows folder', () => {
      const noTv = { target: 'Media', tvFolder: null, servers: [JELLYFIN], tvFolderCreated: false, videos: 40 };

      test('a completed move says what moved, names no TV shows folder and lists no media server steps', () => {
        renderBody({ run: mainRun({ libraryEdits: [], detail: noTv }) });

        expect(screen.getByText('Youtarr moved 3 folders (40 videos) out of the main folder.')).toBeInTheDocument();
        expect(screen.queryByText(/TV shows folder/)).not.toBeInTheDocument();
        expect(screen.queryByText('Your steps')).not.toBeInTheDocument();
        expect(screen.queryByText('In Jellyfin: Dashboard > Libraries > Add Media Library')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
      });

      test('with no server recorded it gives no generic steps either', () => {
        renderBody({ run: mainRun({ libraryEdits: [], detail: { ...noTv, servers: [] } }) });

        expect(screen.queryByText(/^If a library on your media server shows your whole downloads folder/)).not.toBeInTheDocument();
        expect(mockUseConfig).not.toHaveBeenCalled();
      });

      test('a partial move lists what did not move under Not moved yet, with Retry', () => {
        renderBody({ run: mainRun({
          status: 'partial', moved: 2, failed: 1, libraryEdits: [], detail: noTv,
          failures: [{ name: 'Old Chan', title: null, reason: 'Busy.' }],
        }) });

        expect(screen.getByText('Not moved yet:')).toBeInTheDocument();
        expect(screen.getByText('Old Chan: Busy.')).toBeInTheDocument();
        expect(screen.queryByText(/was not created/)).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
      });
    });
  });
});
