import React from 'react';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn(), delete: jest.fn(), isAxiosError: jest.fn() }));
const axios = require('axios');
import { DeleteFolderDialog } from '../dialogs/DeleteFolderDialog';
import { useLibraryFolders } from '../../../../hooks/useLibraryFolders';
import { folder, makePageValue, renderInPage } from '../../__tests__/renderPage';
import type { FolderDeletion, FolderDeletionBlocker, LibraryFolderDetail } from '../../../../types/tvShows';
import type { LibraryCheckResponse } from '../../../../types/libraryCheck';
import type { LibraryPageValue } from '../../LibraryFoldersContext';

const comedy = folder('Comedy');

const deletion = (extra: Partial<FolderDeletion> = {}): FolderDeletion => ({
  deletable: true, blockers: [], resets: { channels: [], playlists: [] }, removesPlexMapping: false, ...extra,
});

const detailOf = (deletionValue: FolderDeletion): LibraryFolderDetail => ({
  name: 'Comedy', layout: 'videos', channels: [], followers: { count: 0, sample: [] }, playlists: [], example: null, deletion: deletionValue,
});

const serveDetail = (detail: LibraryFolderDetail) => {
  axios.get.mockImplementation((url: string) => {
    if (url.startsWith('/api/library-folders/folder/')) return Promise.resolve({ data: detail });
    if (url === '/api/subfolders/layouts') return Promise.resolve({ data: { tv: [] } });
    return Promise.resolve({ data: [] });
  });
};

const allBlockers: FolderDeletionBlocker[] = [
  { code: 'channels', count: 2, items: [{ channelId: 'c1', name: 'Ann' }, { channelId: 'c2', name: 'Bob' }], more: 0 },
  { code: 'playlists', count: 1, items: [{ playlistId: 'p1', name: 'Best of' }], more: 0 },
  { code: 'default' },
  { code: 'newChannels' },
  {
    code: 'files', count: 3, more: 0, untracked: ['notes.txt'],
    items: [
      { name: 'Comedy Central', videoCount: 2, channelId: 'x', channelName: 'Comedy Central', subscribed: false },
      { name: 'Ann', videoCount: 1, channelId: 'c1', channelName: 'Ann', subscribed: true },
    ],
  },
];

const renderDialog = (value: LibraryPageValue = makePageValue()) => {
  const onClose = jest.fn();
  const onDeleted = jest.fn();
  renderInPage(<DeleteFolderDialog folder={comedy} onClose={onClose} onDeleted={onDeleted} />, { value });
  return { onClose, onDeleted };
};

describe('DeleteFolderDialog', () => {
  beforeEach(() => {
    axios.get.mockReset();
    axios.delete.mockReset();
    axios.isAxiosError.mockImplementation((err: { isAxiosError?: boolean }) => Boolean(err && err.isAxiosError));
  });

  test('while the detail loads it shows a spinner and a disabled Delete', () => {
    axios.get.mockReturnValue(new Promise(() => undefined));
    renderDialog();
    expect(screen.getByText('Delete __Comedy?')).toBeInTheDocument();
    expect(screen.getByText('Checking what __Comedy holds...')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete folder' })).toBeDisabled();
  });

  test('an empty unused folder names each reset and enables Delete', async () => {
    serveDetail(detailOf(deletion({
      resets: { channels: [{ channelId: 'c1', name: 'Ann', retiresShow: false }], playlists: [{ playlistId: 'p1', name: 'Best of' }] },
      removesPlexMapping: true,
    })));
    renderDialog();
    expect(await screen.findByText("It's empty and nothing saves to it. Youtarr removes it from this list and deletes the empty folder from disk.")).toBeInTheDocument();
    expect(screen.getByText('1 unsubscribed channel that was saved here goes back to the default folder: Ann.')).toBeInTheDocument();
    expect(screen.getByText('1 unfollowed playlist goes back to the default folder: Best of.')).toBeInTheDocument();
    expect(screen.getByText('Its Plex refresh setting is removed too.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete folder' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  test('says nothing about resets that do not apply', async () => {
    serveDetail(detailOf(deletion()));
    renderDialog();
    await screen.findByText(/It's empty and nothing saves to it/);
    expect(screen.queryByText(/go back to the default folder/)).not.toBeInTheDocument();
    expect(screen.queryByText(/goes back to the default folder/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Plex refresh setting/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Your step:/)).not.toBeInTheDocument();
  });

  test('a connected Plex with a library on the folder adds the step naming it', async () => {
    serveDetail(detailOf(deletion()));
    const data: LibraryCheckResponse = {
      servers: [{ serverType: 'plex', name: 'Plex', reachable: true, error: null }],
      folders: [{
        name: 'Comedy', layout: 'videos', hasFiles: false, channels: 0,
        servers: [{
          serverType: 'plex', status: 'ok', issues: [],
          libraries: [{ id: '3', name: 'Comedy Clips', type: 'videos', location: '/yt/__Comedy', relation: 'exact' }],
        }],
      }],
    };
    const base = makePageValue();
    renderDialog(makePageValue({ configuredServers: ['plex'], servers: [{ serverType: 'plex', name: 'Plex' }], check: { ...base.check, data } }));
    expect(await screen.findByText('Your step: remove or edit the Plex library Comedy Clips that points at /yt/__Comedy.')).toBeInTheDocument();
  });

  test('names the first library once per connected server, with how many more', async () => {
    serveDetail(detailOf(deletion()));
    const library = (id: string, name: string, location: string) => ({ id, name, type: 'videos' as const, location, relation: 'exact' as const });
    const data: LibraryCheckResponse = {
      servers: [
        { serverType: 'plex', name: 'Plex', reachable: true, error: null },
        { serverType: 'jellyfin', name: 'Jellyfin', reachable: true, error: null },
      ],
      folders: [{
        name: 'Comedy', layout: 'videos', hasFiles: false, channels: 0,
        servers: [
          { serverType: 'plex', status: 'ok', issues: [], libraries: [library('1', 'Comedy A', '/yt/__Comedy'), library('2', 'Comedy B', '/yt/__Comedy')] },
          { serverType: 'jellyfin', status: 'ok', issues: [], libraries: [library('9', 'Laughs', 'Q:\\yt\\__Comedy')] },
        ],
      }],
    };
    const base = makePageValue();
    renderDialog(makePageValue({
      configuredServers: ['plex', 'jellyfin'],
      servers: [{ serverType: 'plex', name: 'Plex' }, { serverType: 'jellyfin', name: 'Jellyfin' }],
      check: { ...base.check, data },
    }));
    expect(await screen.findByText('Your step: remove or edit the Plex library Comedy A and 1 more that point at /yt/__Comedy.')).toBeInTheDocument();
    expect(screen.getByText('Your step: remove or edit the Jellyfin library Laughs that points at Q:\\yt\\__Comedy.')).toBeInTheDocument();
    expect(screen.getAllByText(/^Your step:/)).toHaveLength(2);
  });

  test('confirming deletes the folder and reports it', async () => {
    serveDetail(detailOf(deletion()));
    axios.delete.mockResolvedValue({ data: { deleted: true, resets: { channels: [], playlists: [] }, removedPlexMapping: false } });
    const { onDeleted } = renderDialog();
    await userEvent.click(await screen.findByText(/It's empty/).then(() => screen.getByRole('button', { name: 'Delete folder' })));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(comedy, []));
    expect(axios.delete).toHaveBeenCalledWith('/api/subfolders/Comedy', { headers: { 'x-access-token': 'token' } });
  });

  test('reports the servers whose step it showed along with the delete', async () => {
    serveDetail(detailOf(deletion()));
    axios.delete.mockResolvedValue({ data: { deleted: true, resets: { channels: [], playlists: [] }, removedPlexMapping: false } });
    const data: LibraryCheckResponse = {
      servers: [{ serverType: 'plex', name: 'Plex', reachable: true, error: null }],
      folders: [{
        name: 'Comedy', layout: 'videos', hasFiles: false, channels: 0,
        servers: [{
          serverType: 'plex', status: 'ok', issues: [],
          libraries: [{ id: '3', name: 'Comedy Clips', type: 'videos', location: '/yt/__Comedy', relation: 'exact' }],
        }],
      }],
    };
    const base = makePageValue();
    const { onDeleted } = renderDialog(makePageValue({ configuredServers: ['plex'], servers: [{ serverType: 'plex', name: 'Plex' }], check: { ...base.check, data } }));
    await screen.findByText(/^Your step: remove or edit the Plex library/);
    await userEvent.click(screen.getByRole('button', { name: 'Delete folder' }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(comedy, ['Plex']));
  });

  test('a delete refreshes the folder list once and never asks for the deleted folder again', async () => {
    serveDetail(detailOf(deletion()));
    axios.delete.mockResolvedValue({ data: { deleted: true, resets: { channels: [], playlists: [] }, removedPlexMapping: false } });
    function FolderList() {
      useLibraryFolders('token');
      return null;
    }
    const onDeleted = jest.fn();
    renderInPage(<><FolderList /><DeleteFolderDialog folder={comedy} onClose={jest.fn()} onDeleted={onDeleted} /></>);
    await screen.findByText(/It's empty/);
    const requests = (url: string) => axios.get.mock.calls.filter(([called]: [string]) => called === url).length;
    expect(requests('/api/library-folders')).toBe(1);

    await userEvent.click(screen.getByRole('button', { name: 'Delete folder' }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    await waitFor(() => expect(requests('/api/library-folders')).toBe(2));

    expect(requests('/api/library-folders/folder/Comedy')).toBe(1);
  });

  test('a files blocker with no video on record names the untracked files only', async () => {
    serveDetail(detailOf(deletion({ deletable: false, blockers: [{ code: 'files', count: 0, more: 0, items: [], untracked: ['notes.txt', 'cover.jpg'] }] })));
    renderDialog();
    expect(await screen.findByText('It still holds files Youtarr does not track: notes.txt, cover.jpg.')).toBeInTheDocument();
    expect(screen.getByText('Delete or move them first. Videos of a channel you unsubscribed from can be deleted on its channel page.')).toBeInTheDocument();
    expect(screen.queryByText(/downloaded videos/)).not.toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  test('a files blocker with neither videos nor named files says it holds files on disk', async () => {
    serveDetail(detailOf(deletion({ deletable: false, blockers: [{ code: 'files', count: 0, more: 0, items: [], untracked: [] }] })));
    renderDialog();
    expect(await screen.findByText('It still holds files on disk.')).toBeInTheDocument();
    expect(screen.queryByText(/downloaded videos/)).not.toBeInTheDocument();
  });

  test('gives the playlist and Core settings links 44px targets on phones', async () => {
    serveDetail(detailOf(deletion({ deletable: false, blockers: [allBlockers[1], allBlockers[2]] })));
    renderDialog(makePageValue({ phone: true }));
    expect(await screen.findByRole('link', { name: 'Best of' })).toHaveClass('inline-flex', 'min-h-[44px]', 'items-center');
    expect(screen.getByRole('link', { name: 'Open Core settings' })).toHaveClass('inline-flex', 'min-h-[44px]', 'items-center');
  });

  test('one channel saved here says its folder, not their folder', async () => {
    serveDetail(detailOf(deletion({ deletable: false, blockers: [{ code: 'channels', count: 1, items: [{ channelId: 'c1', name: 'Ann' }], more: 0 }] })));
    renderDialog();
    expect(await screen.findByText('1 channel is saved here:')).toBeInTheDocument();
    expect(screen.getByText('Change its folder in Channel Settings first.')).toBeInTheDocument();
    expect(screen.queryByText('Change their folder in Channel Settings first.')).not.toBeInTheDocument();
  });

  test('a TV shows folder whose channels have downloads still asks to change their folder in Channel Settings first', async () => {
    serveDetail({ ...detailOf(deletion({ deletable: false, blockers: [allBlockers[0], {
      code: 'files', count: 4, more: 0, untracked: [],
      items: [{ name: 'Ann', videoCount: 3, channelId: 'c1', channelName: 'Ann', subscribed: true }, { name: 'Bob', videoCount: 1, channelId: 'c2', channelName: 'Bob', subscribed: true }],
    }] })), name: 'Shows', layout: 'tv' });
    const onDeleted = jest.fn();
    renderInPage(<DeleteFolderDialog folder={folder('Shows', { layout: 'tv', channels: 2 })} onClose={jest.fn()} onDeleted={onDeleted} />);

    expect(await screen.findByText('2 channels are saved here:')).toBeInTheDocument();
    expect(screen.getByText('Change their folder in Channel Settings first.')).toBeInTheDocument();
    expect(screen.getByText('It still holds 4 downloaded episodes:')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete folder' })).toBeDisabled();
  });

  test('a delete refused while files are being moved shows the server text', async () => {
    serveDetail(detailOf(deletion()));
    axios.delete.mockRejectedValue({ isAxiosError: true, response: { status: 409, data: {
      error: 'Downloads are being moved. Try again when that finishes.', code: 'REORGANIZE_RUNNING',
    } } });
    const { onDeleted } = renderDialog();
    await userEvent.click(await screen.findByText(/It's empty/).then(() => screen.getByRole('button', { name: 'Delete folder' })));
    expect(await screen.findByRole('alert')).toHaveTextContent('Downloads are being moved. Try again when that finishes.');
    expect(onDeleted).not.toHaveBeenCalled();
  });

  test('a folder with every blocker names each one and keeps Delete disabled', async () => {
    serveDetail(detailOf(deletion({ deletable: false, blockers: allBlockers })));
    const { onClose } = renderDialog();
    const reason = await screen.findByText("__Comedy can't be deleted yet.");

    expect(screen.getByText('2 channels are saved here:')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ann' })).toHaveAttribute('href', '/channel/c1');
    expect(screen.getByText('Change their folder in Channel Settings first.')).toBeInTheDocument();
    expect(screen.getByText('1 playlist saves here:')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Best of' })).toHaveAttribute('href', '/playlist/p1');
    expect(screen.getByText("Change the folder in each playlist's settings first.")).toBeInTheDocument();
    expect(screen.getByText('It is the default folder. Choose another one in Core settings first.')).toBeInTheDocument();
    expect(screen.getByText('New channels start as TV shows in this folder. Choose another one in Core settings first.'))
      .toBeInTheDocument();
    const coreLinks = screen.getAllByRole('link', { name: 'Open Core settings' });
    expect(coreLinks).toHaveLength(2);
    coreLinks.forEach((link) => expect(link).toHaveAttribute('href', '/settings/core#folders'));
    expect(screen.getByText('It still holds 3 downloaded videos:')).toBeInTheDocument();
    expect(screen.getByText('Comedy Central (2) - Comedy Central, not subscribed')).toBeInTheDocument();
    expect(screen.getByText('Ann (1)')).toBeInTheDocument();
    expect(screen.getByText('It also holds files Youtarr does not track: notes.txt.')).toBeInTheDocument();
    expect(screen.getByText('Delete or move them first. Videos of a channel you unsubscribed from can be deleted on its channel page.')).toBeInTheDocument();

    const del = screen.getByRole('button', { name: 'Delete folder' });
    expect(del).toBeDisabled();
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(new RegExp(`^${reason.textContent}`));
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });

  test('blockers come in the server order', async () => {
    serveDetail(detailOf(deletion({ deletable: false, blockers: [allBlockers[4], allBlockers[0]] })));
    renderDialog();
    const files = await screen.findByText('It still holds 3 downloaded videos:');
    const channels = screen.getByText('2 channels are saved here:');
    expect(files.compareDocumentPosition(channels) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('a 409 on confirm shows the new blockers and never reports a delete', async () => {
    serveDetail(detailOf(deletion()));
    axios.delete.mockRejectedValue({ isAxiosError: true, response: { status: 409, data: {
      error: 'A channel was subscribed to it.', blockers: [allBlockers[0]],
    } } });
    const { onDeleted, onClose } = renderDialog();
    await userEvent.click(await screen.findByText(/It's empty/).then(() => screen.getByRole('button', { name: 'Delete folder' })));
    expect(await screen.findByText("__Comedy can't be deleted yet.")).toBeInTheDocument();
    expect(screen.getByText('2 channels are saved here:')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete folder' })).toBeDisabled();
    expect(onDeleted).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  test('a 409 without blockers shows the server message and does not offer the delete', async () => {
    serveDetail(detailOf(deletion()));
    axios.delete.mockRejectedValue({ isAxiosError: true, response: { status: 409, data: { error: 'Not deletable.', blockers: [] } } });
    renderDialog();
    await userEvent.click(await screen.findByText(/It's empty/).then(() => screen.getByRole('button', { name: 'Delete folder' })));
    expect(await screen.findByRole('alert')).toHaveTextContent('Not deletable.');
    expect(screen.queryByText(/It's empty and nothing saves to it/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete folder' })).toBeDisabled();
  });

  test('any other failure shows the server message and stays open', async () => {
    serveDetail(detailOf(deletion()));
    axios.delete.mockRejectedValue({ isAxiosError: true, response: { status: 500, data: { error: 'Disk is read-only.' } } });
    const { onDeleted } = renderDialog();
    await userEvent.click(await screen.findByText(/It's empty/).then(() => screen.getByRole('button', { name: 'Delete folder' })));
    expect(await screen.findByRole('alert')).toHaveTextContent('Disk is read-only.');
    expect(onDeleted).not.toHaveBeenCalled();
  });

  test('a failed detail request says so and cannot delete', async () => {
    axios.get.mockImplementation((url: string) => (url.startsWith('/api/library-folders/folder/')
      ? Promise.reject({ response: { data: { error: 'Folder is gone.' } } })
      : Promise.resolve({ data: url === '/api/subfolders/layouts' ? { tv: [] } : [] })));
    renderDialog();
    expect(await screen.findByRole('alert')).toHaveTextContent('Folder is gone.');
    expect(screen.getByRole('button', { name: 'Delete folder' })).toBeDisabled();
  });
});
