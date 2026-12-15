import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import ReorganizePreviewBody from '../ReorganizePreviewBody';
import type {
  ChannelReorganizePreview, MainFolderReorganizePreview, ReorganizePreviewItem, TitleShowsReorganizePreview,
} from '../../../../types/reorganize';
import type { LibraryCheckResponse } from '../../../../types/libraryCheck';

const mockUseLibraryCheck = jest.fn();
const mockUseConfig = jest.fn();
jest.mock('../../../../hooks/useConfig', () => ({
  useConfig: (token: string | null) => mockUseConfig(token),
}));
jest.mock('../../../../hooks/useLibraryCheck', () => ({
  useLibraryCheck: (token: string | null, options: unknown) => mockUseLibraryCheck(token, options),
}));

const checkResult = (data: LibraryCheckResponse | null, extra: Record<string, unknown> = {}) => ({
  data, loading: false, error: null, lastCheckedAt: null, refetch: jest.fn(), applyPlexMapping: jest.fn(), ...extra,
});

const channelPreview = (over: Partial<ChannelReorganizePreview> = {}): ChannelReorganizePreview => ({
  kind: 'channel',
  label: 'Rick Astley',
  needed: true,
  change: { kind: 'channel', channelId: 'UC1', subFolder: 'TV Shows' },
  channel: {
    channelId: 'UC1',
    name: 'Rick Astley',
    from: { layout: 'videos', libraryFolder: 'Videos' },
    to: { layout: 'tv', libraryFolder: 'TV Shows' },
    show: { action: 'create', id: null, name: 'Rick Astley', libraryFolder: 'TV Shows', folderName: 'Rick Astley', from: null },
    showFolderMove: null,
  },
  totals: {
    videos: 12, toTv: 10, toVideos: 0, otherFolders: 2, adopted: 4, downloadTime: 0, audioToTv: 1, moving: 10, unchanged: 0, problems: 1,
  },
  items: [],
  itemsMore: 0,
  problems: [{ youtubeId: 'c3', title: 'Third', problem: 'collision', detail: '__TV Shows/Rick Astley/Season 2024/S2024E0101 - Third [c3].mp4' }],
  problemsMore: 0,
  watchState: [{ serverType: 'jellyfin', videos: 5, users: 1, restores: 'push' }],
  blocked: null,
  ...over,
});

const item = (n: number): ReorganizePreviewItem => ({
  youtubeId: `id${n}`,
  title: `Video ${n}`,
  from: `__Videos/Rick Astley/Video ${n} [id${n}]/Video ${n} [id${n}].mp4`,
  to: `__TV Shows/Rick Astley/Season 2024/S2024E01010${n} - Video ${n} [id${n}].mp4`,
  episode: `S2024E01010${n}`,
  flags: [],
});

const TV = { layout: 'tv' as const, libraryFolder: 'TV Shows' };
const titlePreview = (over: Partial<TitleShowsReorganizePreview> = {}): TitleShowsReorganizePreview => ({
  kind: 'titleShows',
  label: 'Hermitcraft',
  needed: true,
  change: { kind: 'titleShows', channelId: 'UC2', shows: [], overrides: [] },
  channel: { channelId: 'UC2', name: 'Hermitcraft', from: TV, to: TV },
  shows: [
    { key: 'new:0', name: 'Recaps', folderName: 'Recaps', action: 'create', items: 3, arriving: 3, renumbered: 0, leaving: 0, folderChanged: false },
    { key: 'title:4', name: 'Old Show', folderName: 'Old Show', action: 'remove', items: 0, arriving: 0, renumbered: 0, leaving: 2, folderChanged: false },
  ],
  totals: {
    videos: 9, toTv: 5, toVideos: 0, otherFolders: 0, adopted: 0, downloadTime: 0, audioToTv: 0, toShows: 3, duplicates: 1,
    moving: 5, unchanged: 4, problems: 1,
  },
  items: [{
    youtubeId: 'r1',
    title: 'Recap 1',
    from: '__TV Shows/Hermitcraft/Season 2024/S2024E01010101 - Recap 1 [r1].mp4',
    to: '__TV Shows/Recaps/Season 01/S01E01 - Recap 1 [r1].mp4',
    episode: 'S01E01',
    flags: ['to-show'],
  }],
  itemsMore: 0,
  problems: [{ youtubeId: 'm1', title: 'Lost', problem: 'missing', detail: null }],
  problemsMore: 0,
  watchState: [{ serverType: 'jellyfin', videos: 2, users: 1, restores: 'push' }],
  blocked: null,
  ...over,
});

const mainPreview = (): MainFolderReorganizePreview => ({
  kind: 'mainFolder',
  label: 'the main folder',
  needed: true,
  change: { kind: 'mainFolder', tvFolder: 'TV Shows' },
  totals: { directories: 2, videos: 33 },
  items: [],
  itemsMore: 0,
  problems: [],
  problemsMore: 0,
  watchState: [{ serverType: 'plex', videos: 7, users: 1, restores: 'kept' }],
  blocked: null,
  videosFolders: ['Videos', 'Archive', 'Kids'],
  mainFolder: {
    target: 'Videos',
    targetExists: true,
    tvFolder: 'TV Shows',
    settings: { channels: 2, playlists: 0, isDefault: true },
    directories: [
      { name: 'Rick', destination: 'Videos', channelId: 'UC1', channelName: 'Rick Astley', videos: 30, merge: true },
      { name: 'KidsChan', destination: 'Kids', channelId: 'UCk', channelName: 'Kids Channel', videos: 3, merge: false },
    ],
    rootFiles: 0,
    joins: [{ channelName: 'Kids Channel', destination: 'Kids', videos: 3 }],
    stays: ['Stray'],
    staysMore: 0,
    totals: { directories: 2, videos: 33 },
  },
});

const WHOLE_LIBRARY_CHECK: LibraryCheckResponse = {
  servers: [{ serverType: 'jellyfin', name: 'Jellyfin', reachable: true, error: null, downloadsPath: '/yt' }],
  folders: [{
    name: '', layout: 'videos', hasFiles: true, channels: 2,
    servers: [{ serverType: 'jellyfin', status: 'ok', issues: [], libraries: [{ id: '1', name: 'YouTube', type: 'videos', location: '/yt', relation: 'exact' }] }],
  }],
};

describe('ReorganizePreviewBody', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseLibraryCheck.mockReturnValue(checkResult(null));
  });

  test('a channel moving to TV: what moves, what cannot, watch state and the steps afterwards', () => {
    mockUseLibraryCheck.mockReturnValue(checkResult({
      servers: [{ serverType: 'jellyfin', name: 'Jellyfin', reachable: true, error: null, downloadsPath: '/yt' }],
      folders: [{
        name: 'TV Shows', layout: 'tv', hasFiles: true, channels: 1,
        servers: [{ serverType: 'jellyfin', status: 'ok', issues: [], libraries: [{ id: '2', name: 'Youtarr TV', type: 'tv', location: '/yt/__TV Shows', relation: 'exact' }] }],
      }],
    }));
    render(<ReorganizePreviewBody preview={channelPreview()} token="token" />);

    // totals: 12 videos, 10 moving (the apply button's count), 1 that cannot move.
    expect(screen.getByText('10 downloaded videos move to __TV Shows/Rick Astley/ and are renamed as episodes: a season per upload year, '
      + 'numbered by upload time.')).toBeInTheDocument();
    expect(screen.getByText('2 of them are saved in other folders today and move too.')).toBeInTheDocument();
    expect(screen.getByText('4 keep the episode number in their file name.')).toBeInTheDocument();
    expect(screen.getByText('1 MP3 file moves too; TV libraries do not show it.')).toBeInTheDocument();
    expect(screen.getByText('1 video cannot move:')).toBeInTheDocument();
    expect(screen.getByText('Third: Another file is already at __TV Shows/Rick Astley/Season 2024/S2024E0101 - Third [c3].mp4.')).toBeInTheDocument();
    expect(screen.getByText('5 watched or in-progress videos on Jellyfin: Jellyfin will show the moved files as new. Youtarr restores their '
      + 'watch state after Jellyfin scans them; this can take a few minutes.')).toBeInTheDocument();
    expect(screen.getByText('Downloads wait in the queue until the move finishes.')).toBeInTheDocument();
    expect(screen.getByText('There is no automatic undo. Videos that fail to move are listed afterwards with Retry.')).toBeInTheDocument();
    expect(screen.getByText('Your steps afterwards')).toBeInTheDocument();
  });

  test("checks only the destination folder's libraries", () => {
    render(<ReorganizePreviewBody preview={channelPreview()} token="token" />);

    expect(mockUseLibraryCheck).toHaveBeenCalledWith('token', { folders: ['TV Shows'] });
  });

  test("shows the destination folder's library notes once checked", () => {
    mockUseLibraryCheck.mockReturnValue(checkResult({
      servers: [{ serverType: 'emby', name: 'Emby', reachable: true, error: null, downloadsPath: '/yt' }],
      folders: [{ name: 'TV Shows', layout: 'tv', hasFiles: true, channels: 1, servers: [{ serverType: 'emby', status: 'missing', libraries: [], issues: [] }] }],
    }));
    render(<ReorganizePreviewBody preview={channelPreview()} token="token" />);

    expect(screen.getByRole('list', { name: 'Media server libraries for __TV Shows' })).toBeInTheDocument();
    expect(screen.getByText('/yt/__TV Shows')).toBeInTheDocument();
  });

  test('lists the first 20 moves, from then to with the episode code, and how many more', () => {
    const items = Array.from({ length: 22 }, (_, index) => item(index + 1));
    render(<ReorganizePreviewBody preview={channelPreview({ items, itemsMore: 5 })} token="token" />);

    const list = screen.getByRole('list', { name: 'Videos that move' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(20);
    expect(within(list).getByText('S2024E010101')).toBeInTheDocument();
    expect(within(list).getByText('From: __Videos/Rick Astley/Video 1 [id1]/Video 1 [id1].mp4')).toBeInTheDocument();
    expect(within(list).getByText('To: __TV Shows/Rick Astley/Season 2024/S2024E010101 - Video 1 [id1].mp4')).toBeInTheDocument();
    expect(within(list).queryByText('Video 21')).not.toBeInTheDocument();
    expect(screen.getByText('and 7 more')).toBeInTheDocument();
  });

  test('a Plex channel move says only the owner is restored', () => {
    render(<ReorganizePreviewBody preview={channelPreview({ watchState: [{ serverType: 'plex', videos: 2, users: 3, restores: 'push' }] })} token="token" />);

    expect(screen.getByText("Only the Plex owner's watch state is restored on Plex.")).toBeInTheDocument();
  });

  test("a channel move names the downloaded videos that go to the channel's own show as duplicates", () => {
    const preview = channelPreview({ totals: { ...channelPreview().totals, toShows: 0, duplicates: 2 } });
    render(<ReorganizePreviewBody preview={preview} token="token" />);

    expect(screen.getByText('2 downloaded videos hold an episode number another video already has. '
      + "They go to Rick Astley's own show and are listed as duplicates.")).toBeInTheDocument();
  });

  test('a channel with shows switching back to Videos says its show episodes become regular videos', () => {
    const preview = channelPreview({ titleShows: [{ name: 'Recaps', items: 2 }] });
    preview.channel = {
      ...preview.channel, from: { layout: 'tv', libraryFolder: 'TV Shows' }, to: { layout: 'videos', libraryFolder: 'Videos' }, show: null,
    };
    render(<ReorganizePreviewBody preview={preview} token="token" />);

    expect(screen.getByText("2 of them are episodes of this channel's shows (Recaps). They become regular videos too. "
      + 'The shows and their episode numbers are kept for when the channel is a TV show again.')).toBeInTheDocument();
  });

  test('a channel saved as Videos moving to another Videos folder says nothing of shows', () => {
    const preview = channelPreview({ titleShows: [{ name: 'Recaps', items: 2 }] });
    preview.channel = {
      ...preview.channel, from: { layout: 'videos', libraryFolder: 'Old' }, to: { layout: 'videos', libraryFolder: 'Videos' }, show: null,
    };
    render(<ReorganizePreviewBody preview={preview} token="token" />);

    expect(screen.queryByText(/this channel's shows/)).not.toBeInTheDocument();
  });

  describe("a change to a channel's shows", () => {
    test('says which show receives videos and which sends its episodes back', () => {
      render(<ReorganizePreviewBody preview={titlePreview()} token="token" />);

      expect(screen.getByText('3 downloaded videos move into Recaps (__TV Shows/Recaps/) and are renamed as its episodes.')).toBeInTheDocument();
      expect(screen.getByText("2 downloaded episodes of Old Show go back to Hermitcraft's own show, numbered by upload time.")).toBeInTheDocument();
    });

    test('names its duplicates, what cannot move, watch state, the lines always shown and the steps afterwards', () => {
      mockUseLibraryCheck.mockReturnValue(checkResult({
        servers: [{ serverType: 'jellyfin', name: 'Jellyfin', reachable: true, error: null, downloadsPath: '/yt' }],
        folders: [{
          name: 'TV Shows', layout: 'tv', hasFiles: true, channels: 1,
          servers: [{ serverType: 'jellyfin', status: 'ok', issues: [], libraries: [{ id: '2', name: 'Youtarr TV', type: 'tv', location: '/yt/__TV Shows', relation: 'exact' }] }],
        }],
      }));
      render(<ReorganizePreviewBody preview={titlePreview()} token="token" />);

      expect(screen.getByText('1 downloaded video holds an episode number another video already has. '
        + "It goes to Hermitcraft's own show and is listed as a duplicate.")).toBeInTheDocument();
      expect(screen.getByText('1 video cannot move:')).toBeInTheDocument();
      expect(screen.getByText('Lost: Its file is not where Youtarr recorded it.')).toBeInTheDocument();
      expect(screen.getByText('2 watched or in-progress videos on Jellyfin: Jellyfin will show the moved files as new. Youtarr restores their '
        + 'watch state after Jellyfin scans them; this can take a few minutes.')).toBeInTheDocument();
      expect(screen.getByText('Downloads wait in the queue until the move finishes.')).toBeInTheDocument();
      expect(screen.getByText('There is no automatic undo. Videos that fail to move are listed afterwards with Retry.')).toBeInTheDocument();
      expect(screen.getByText('Your steps afterwards')).toBeInTheDocument();
    });

    test('lists the moves with their episode codes', () => {
      render(<ReorganizePreviewBody preview={titlePreview()} token="token" />);

      const list = screen.getByRole('list', { name: 'Videos that move' });
      expect(within(list).getByText('S01E01')).toBeInTheDocument();
      expect(within(list).getByText('To: __TV Shows/Recaps/Season 01/S01E01 - Recap 1 [r1].mp4')).toBeInTheDocument();
    });

    test("checks only the channel's TV shows folder", () => {
      render(<ReorganizePreviewBody preview={titlePreview()} token="token" />);

      expect(mockUseLibraryCheck).toHaveBeenCalledWith('token', { folders: ['TV Shows'] });
    });

    test('shows two identical lines of two shows with the same name, without a key clash', () => {
      const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
      const removed = { folderName: 'Recaps', action: 'remove' as const, items: 0, arriving: 0, renumbered: 0, leaving: 1, folderChanged: false };
      const preview = titlePreview({
        shows: [{ key: 'title:4', name: 'Recaps', ...removed }, { key: 'title:5', name: 'Recaps', ...removed, folderName: 'Recaps 2' }],
        totals: { ...titlePreview().totals, moving: 2, duplicates: 0 },
      });
      render(<ReorganizePreviewBody preview={preview} token="token" />);

      expect(screen.getAllByText("1 downloaded episode of Recaps goes back to Hermitcraft's own show, numbered by upload time.")).toHaveLength(2);
      expect(errors.mock.calls.map(([message]) => String(message))).not.toContainEqual(expect.stringContaining('two children with the same key'));
      errors.mockRestore();
    });

    test('Plex restores only the owner', () => {
      render(<ReorganizePreviewBody preview={titlePreview({ watchState: [{ serverType: 'plex', videos: 1, users: 2, restores: 'push' }] })} token="token" />);

      expect(screen.getByText("Only the Plex owner's watch state is restored on Plex.")).toBeInTheDocument();
    });
  });

  describe('the main folder move', () => {
    test('starts with the required first step, then merges, joins, what stays and Plex', () => {
      mockUseLibraryCheck.mockReturnValue(checkResult(WHOLE_LIBRARY_CHECK));
      render(<ReorganizePreviewBody preview={mainPreview()} token="token" />);

      const first = screen.getByText(/^This is a required first step\./);
      const merge = screen.getByText('__Videos already exists; folders are merged into it and nothing is overwritten.');
      expect(first.compareDocumentPosition(merge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.getByText("1 channel's older videos join its own folder: Kids Channel to __Kids (3).")).toBeInTheDocument();
      expect(screen.getByText('These stay in the main folder: Stray')).toBeInTheDocument();
      expect(screen.getByText('Youtarr has no videos in them. After you narrow your library they will no longer appear in Jellyfin.'))
        .toBeInTheDocument();
      expect(screen.getByText('Plex keeps watch state through this move.')).toBeInTheDocument();
      expect(screen.queryByText(/order/)).not.toBeInTheDocument();
    });

    test('the steps read only the folders the move fills from the every-folder check: an untouched folder\'s library changes nothing', () => {
      mockUseLibraryCheck.mockReturnValue(checkResult({
        servers: WHOLE_LIBRARY_CHECK.servers,
        folders: [
          { name: '', layout: 'videos', hasFiles: true, channels: 2, servers: [{ serverType: 'jellyfin', status: 'missing', issues: [], libraries: [] }] },
          { name: 'Archive', layout: 'videos', hasFiles: true, channels: 0, servers: [{ serverType: 'jellyfin', status: 'ok', issues: [],
            libraries: [{ id: '9', name: 'Old stuff', type: 'videos', location: '/yt/__Archive', relation: 'exact' }] }] },
        ],
      }));
      render(<ReorganizePreviewBody preview={mainPreview()} token="token" />);

      expect(screen.getByText(/^Your Videos folders need a .+ library too\.$/)).toBeInTheDocument();
    });

    test('checks every folder once, whatever the Videos folder is named', () => {
      const { rerender } = render(<ReorganizePreviewBody preview={mainPreview()} token="token" />);
      const renamed = mainPreview();
      rerender(<ReorganizePreviewBody preview={{ ...renamed, mainFolder: { ...renamed.mainFolder, target: 'Media' } }} token="token" />);

      expect(mockUseLibraryCheck.mock.calls.every(([, options]) => JSON.stringify(options) === JSON.stringify({ folders: null })))
        .toBe(true);
    });

    test('gives each server its library edit and the new TV shows library, after the move', () => {
      mockUseLibraryCheck.mockReturnValue(checkResult(WHOLE_LIBRARY_CHECK));
      render(<ReorganizePreviewBody preview={mainPreview()} token="token" />);

      expect(screen.getByText('Do these after the move finishes.')).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: '1. Re-point your existing library' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: '2. Add a TV shows library' })).toBeInTheDocument();
      expect(screen.getByText('In Jellyfin: Dashboard > Libraries, YouTube > Manage library. Add these folders, then remove /yt:'))
        .toBeInTheDocument();
      const paths = screen.getByRole('list', { name: 'Folders to add' });
      const [videos, archive, kids] = within(paths).getAllByRole('listitem');
      expect(videos).toHaveTextContent('/yt/__Videos');
      expect(archive).toHaveTextContent('/yt/__Archive');
      expect(kids).toHaveTextContent('/yt/__Kids');
      expect(within(paths).getAllByRole('button', { name: 'Copy path' })).toHaveLength(3);
      expect(screen.queryByText(/add your Videos folders/)).not.toBeInTheDocument();
      expect(screen.getByText('Add a Shows library for the new TV shows folder only:')).toBeInTheDocument();
      expect(screen.getByText('/yt/__TV Shows')).toBeInTheDocument();
    });

    describe('grouped by server', () => {
      const THREE_SERVERS: LibraryCheckResponse = {
        servers: [
          { serverType: 'plex', name: 'Plex', reachable: true, error: null, downloadsPath: '/px' },
          { serverType: 'jellyfin', name: 'Jellyfin', reachable: true, error: null, downloadsPath: '/yt' },
          { serverType: 'emby', name: 'Emby', reachable: true, error: null, downloadsPath: '/em' },
        ],
        folders: [{
          name: '', layout: 'videos', hasFiles: true, channels: 2,
          servers: [
            { serverType: 'plex', status: 'ok', issues: [], libraries: [{ id: '3', name: 'Tube', type: 'videos', location: '/px', relation: 'exact' }] },
            { serverType: 'jellyfin', status: 'ok', issues: [], libraries: [{ id: '1', name: 'YouTube', type: 'videos', location: '/yt', relation: 'exact' }] },
            { serverType: 'emby', status: 'missing', issues: [], libraries: [] },
          ],
        }],
      };

      test('three servers: a tab per server named by the server alone, the line to do them afterwards above the tabs', async () => {
        mockUseLibraryCheck.mockReturnValue(checkResult(THREE_SERVERS));
        render(<ReorganizePreviewBody preview={mainPreview()} token="token" />);

        const tabs = screen.getAllByRole('tab');
        expect(tabs.map((tab) => tab.textContent)).toEqual(['Plex', 'Jellyfin', 'Emby']);
        expect(screen.getByText('Do these after the move finishes.')).toBeInTheDocument();
        expect(within(screen.getByRole('tabpanel')).getByText(/^In Plex: Settings > Manage > Libraries, Tube > Edit Library > Add folders\./))
          .toBeInTheDocument();
        expect(within(screen.getByRole('tabpanel')).getByText('/px/__TV Shows')).toBeInTheDocument();
      });

      test('a server without a library on the whole downloads folder has nothing to change in step 1', async () => {
        mockUseLibraryCheck.mockReturnValue(checkResult(THREE_SERVERS));
        render(<ReorganizePreviewBody preview={mainPreview()} token="token" />);

        await userEvent.click(screen.getByRole('tab', { name: 'Emby' }));

        const panel = within(screen.getByRole('tabpanel'));
        expect(panel.getByText('Nothing to change: no library on Emby shows your whole downloads folder.')).toBeInTheDocument();
        const need = panel.getByText(/^Your Videos folders need a Movies library too\.$/);
        const addTv = panel.getByText('Add a TV shows library for the new TV shows folder only:');
        expect(addTv.compareDocumentPosition(need) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      });

      test('"Your steps afterwards" is the heading of the step titles', () => {
        mockUseLibraryCheck.mockReturnValue(checkResult(THREE_SERVERS));
        render(<ReorganizePreviewBody preview={mainPreview()} token="token" />);

        expect(screen.getByRole('heading', { level: 3, name: 'Your steps afterwards' })).toBeInTheDocument();
      });

      test('no states, no Check again and no disclosure before the move', () => {
        mockUseLibraryCheck.mockReturnValue(checkResult(THREE_SERVERS));
        render(<ReorganizePreviewBody preview={mainPreview()} token="token" />);

        expect(screen.queryByText('To do')).not.toBeInTheDocument();
        expect(screen.queryByText('Done')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Check again' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Videos not showing up?' })).not.toBeInTheDocument();
      });

      test('one server: no tabs', () => {
        mockUseLibraryCheck.mockReturnValue(checkResult(WHOLE_LIBRARY_CHECK));
        render(<ReorganizePreviewBody preview={mainPreview()} token="token" />);

        expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
        expect(screen.queryByText('On Jellyfin')).not.toBeInTheDocument();
      });
    });

    test('names the one Videos folder in a sentence when it is the only one', () => {
      mockUseLibraryCheck.mockReturnValue(checkResult(WHOLE_LIBRARY_CHECK));
      render(<ReorganizePreviewBody preview={{ ...mainPreview(), videosFolders: ['Videos'] }} token="token" />);

      expect(screen.getByText(/^In Jellyfin: Dashboard > Libraries, YouTube > Manage library\. Add the folder/))
        .toHaveTextContent('In Jellyfin: Dashboard > Libraries, YouTube > Manage library. Add the folder /yt/__Videos, then remove /yt.');
    });

    test('lists no moves of single videos', () => {
      render(<ReorganizePreviewBody preview={mainPreview()} token="token" />);

      expect(screen.queryByRole('list', { name: 'Videos that move' })).not.toBeInTheDocument();
    });

    test('the stays note names only servers with a library on the downloads folder itself', () => {
      mockUseLibraryCheck.mockReturnValue(checkResult({
        ...WHOLE_LIBRARY_CHECK,
        servers: [...WHOLE_LIBRARY_CHECK.servers, { serverType: 'plex', name: 'Plex', reachable: true, error: null, downloadsPath: '/yt' }],
      }));
      render(<ReorganizePreviewBody preview={mainPreview()} token="token" />);

      expect(screen.getByText('Youtarr has no videos in them. After you narrow your library they will no longer appear in Jellyfin.'))
        .toBeInTheDocument();
    });

    test('the stays note stops at the first sentence when no server shows the downloads folder', () => {
      mockUseLibraryCheck.mockReturnValue(checkResult({
        servers: WHOLE_LIBRARY_CHECK.servers,
        folders: [{ name: '', layout: 'videos', hasFiles: true, channels: 2, servers: [{ serverType: 'jellyfin', status: 'missing', issues: [], libraries: [] }] }],
      }));
      render(<ReorganizePreviewBody preview={mainPreview()} token="token" />);

      expect(screen.getByText('Youtarr has no videos in them.')).toBeInTheDocument();
      expect(screen.queryByText(/no longer appear/)).not.toBeInTheDocument();
    });

    test('the stays note falls back to your media server while no check answered', () => {
      render(<ReorganizePreviewBody preview={mainPreview()} token="token" />);

      expect(screen.getByText(/no longer appear in your media server\.$/)).toBeInTheDocument();
    });

    test("with no media server connected, gives the result's generic library edit on Youtarr's own paths", () => {
      mockUseConfig.mockReturnValue({ config: { youtubeOutputDirectory: '/data/youtube' } });
      mockUseLibraryCheck.mockReturnValue(checkResult({ servers: [], folders: [] }));
      render(<ReorganizePreviewBody preview={mainPreview()} token="token" />);

      expect(screen.getByText(/^If a library on your media server shows your whole downloads folder/)).toHaveTextContent(
        'If a library on your media server shows your whole downloads folder, edit it. Add these folders, then remove /data/youtube:'
      );
      const [videos, archive, kids] = within(screen.getByRole('list', { name: 'Folders to add' })).getAllByRole('listitem');
      expect(videos).toHaveTextContent('/data/youtube/__Videos');
      expect(archive).toHaveTextContent('/data/youtube/__Archive');
      expect(kids).toHaveTextContent('/data/youtube/__Kids');
      expect(screen.getByText('This is the path Youtarr was set up with. The path on your media server may be different.')).toBeInTheDocument();
    });

    test('with a failed check, gives the same generic library edit', () => {
      mockUseConfig.mockReturnValue({ config: { youtubeOutputDirectory: '/data/youtube' } });
      mockUseLibraryCheck.mockReturnValue(checkResult(null, { error: 'Could not check the media server libraries' }));
      render(<ReorganizePreviewBody preview={{ ...mainPreview(), videosFolders: ['Videos'] }} token="token" />);

      expect(screen.getByText(/^If a library on your media server shows your whole downloads folder/)).toHaveTextContent(
        'If a library on your media server shows your whole downloads folder, edit it: add the folder /data/youtube/__Videos, then remove /data/youtube.'
      );
    });

    test('does not read the config while a server is checked', () => {
      mockUseLibraryCheck.mockReturnValue(checkResult(WHOLE_LIBRARY_CHECK));
      render(<ReorganizePreviewBody preview={mainPreview()} token="token" />);

      expect(mockUseConfig).not.toHaveBeenCalled();
    });

    describe('without a TV shows folder', () => {
      const noTv = (): MainFolderReorganizePreview => {
        const preview = mainPreview();
        return { ...preview, change: { kind: 'mainFolder', tvFolder: null }, mainFolder: { ...preview.mainFolder, tvFolder: null } };
      };
      const NOTHING_TO_CHANGE = 'Nothing to change on your media servers: a library on your whole downloads folder still shows these videos.';

      test('opens with its own introduction and names no TV shows folder', () => {
        mockUseLibraryCheck.mockReturnValue(checkResult(WHOLE_LIBRARY_CHECK));
        render(<ReorganizePreviewBody preview={noTv()} token="token" />);

        expect(screen.getByText('Your videos move out of the downloads folder itself into a Videos folder. It is also the first step '
          + 'before a TV shows folder can be added.')).toBeInTheDocument();
        expect(screen.queryByText(/^This is a required first step/)).not.toBeInTheDocument();
        expect(screen.queryByText(/creates the TV shows folder/)).not.toBeInTheDocument();
      });

      test('Your steps afterwards says nothing changes on the media servers, with no library edit or TV shows library', () => {
        mockUseLibraryCheck.mockReturnValue(checkResult(WHOLE_LIBRARY_CHECK));
        render(<ReorganizePreviewBody preview={noTv()} token="token" />);

        expect(screen.getByText('Your steps afterwards')).toBeInTheDocument();
        expect(screen.getByText(NOTHING_TO_CHANGE)).toBeInTheDocument();
        expect(screen.queryByText('Do these after the move finishes.')).not.toBeInTheDocument();
        expect(screen.queryByText('On Jellyfin')).not.toBeInTheDocument();
        expect(screen.queryByRole('list', { name: 'Folders to add' })).not.toBeInTheDocument();
        expect(screen.queryByText(/library for the new TV shows folder only/)).not.toBeInTheDocument();
      });

      test('asks no media server library check', () => {
        render(<ReorganizePreviewBody preview={noTv()} token="token" />);

        expect(mockUseLibraryCheck).toHaveBeenCalled();
        expect(mockUseLibraryCheck.mock.calls.every(([, options]) => (options as { enabled?: boolean }).enabled === false)).toBe(true);
      });

      test('gives no generic library edit with no media server connected', () => {
        mockUseConfig.mockReturnValue({ config: { youtubeOutputDirectory: '/data/youtube' } });
        mockUseLibraryCheck.mockReturnValue(checkResult({ servers: [], folders: [] }));
        render(<ReorganizePreviewBody preview={noTv()} token="token" />);

        expect(screen.getByText(NOTHING_TO_CHANGE)).toBeInTheDocument();
        expect(screen.queryByText(/^If a library on your media server shows your whole downloads folder/)).not.toBeInTheDocument();
      });

      test('the stays note does not speak of narrowing a library', () => {
        mockUseLibraryCheck.mockReturnValue(checkResult(WHOLE_LIBRARY_CHECK));
        render(<ReorganizePreviewBody preview={noTv()} token="token" />);

        expect(screen.getByText('Youtarr has no videos in them.')).toBeInTheDocument();
        expect(screen.queryByText(/no longer appear/)).not.toBeInTheDocument();
      });
    });
  });
});
