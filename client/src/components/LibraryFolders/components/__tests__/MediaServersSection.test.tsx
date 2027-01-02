import React from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MediaServersSection } from '../MediaServersSection';
import { emptyCheck, folder, makePageValue, renderInPage } from '../../__tests__/renderPage';
import type { LibraryFolderDetail } from '../../../../types/tvShows';

const YOUR_STEP = 'Your step: Youtarr does not create media server libraries.';
const NOT_ON_DISK = 'Youtarr creates this folder on disk with the first download into it. Add it to your library then.';
const OWN_PATH_CAVEAT = 'This is the path Youtarr was set up with. The path on your media server may be different.';
const mainDetail = (extra: Partial<LibraryFolderDetail> = {}): LibraryFolderDetail => ({
  name: '', layout: 'videos', channels: [{ channelId: 'UC1', name: 'Blippi', videoCount: 3 }],
  followers: { count: 0, sample: [] }, playlists: [], example: null, deletion: null, ...extra,
});

jest.mock('../ServerCard', () => ({ ServerCard: ({ status }: { status: { name: string } }) => {
  const React = require('react');
  return React.createElement('div', null, `card ${status.name}`);
} }));
jest.mock('../ServerRow', () => ({ ServerRow: ({ status }: { status: { name: string } }) => {
  const React = require('react');
  return React.createElement('div', null, `row ${status.name}`);
} }));

const plexOnly = (extra: Partial<ReturnType<typeof makePageValue>> = {}) => {
  const check = { ...makePageValue().check, data: { ...emptyCheck, servers: [{ serverType: 'plex' as const, name: 'Plex', reachable: true, error: null, downloadsPath: null }] } };
  return makePageValue({ servers: [{ serverType: 'plex', name: 'Plex' }], configuredServers: ['plex'], check, ...extra });
};

describe('MediaServersSection', () => {
  test('without servers: the intro, settings links and a setup box per server type', () => {
    renderInPage(<MediaServersSection folder={folder('Kids', { channels: 1 })} />);
    expect(screen.getByText(/No media server is connected, so Youtarr can't check your libraries/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Jellyfin settings' })).toHaveAttribute('href', '/settings/jellyfin');
    expect(screen.getByText('In Kodi: add a video source')).toBeInTheDocument();
  });

  test('without servers: the step and the not-on-disk line show once, above the four boxes', () => {
    renderInPage(<MediaServersSection folder={folder('Kids', { channels: 1 })} />);
    expect(screen.getAllByText(YOUR_STEP)).toHaveLength(1);
    expect(screen.getAllByText(NOT_ON_DISK)).toHaveLength(1);
    expect(screen.getAllByText(/^In (Plex|Jellyfin|Emby|Kodi):/)).toHaveLength(4);
  });

  test('without servers, the main folder beside a TV shows folder gets no setup: the intro stands alone', () => {
    const value = makePageValue({ folders: [folder('', { isDefault: true, channels: 1 }), folder('TV', { layout: 'tv', channels: 1 })] });
    renderInPage(<MediaServersSection folder={value.folders[0]} />, { value });
    expect(screen.getByText(/No media server is connected, so Youtarr can't check your libraries/)).toBeInTheDocument();
    expect(screen.queryByText(YOUR_STEP)).not.toBeInTheDocument();
    expect(screen.queryByText(/^In (Plex|Jellyfin|Emby|Kodi):/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy path' })).not.toBeInTheDocument();
    expect(screen.queryByText(OWN_PATH_CAVEAT)).not.toBeInTheDocument();
  });

  test('without servers, the main folder of a Videos-only install still gets its setup', () => {
    const value = makePageValue({ folders: [folder('', { isDefault: true, channels: 1 }), folder('Kids', { channels: 1 })] });
    renderInPage(<MediaServersSection folder={value.folders[0]} />, { value });
    expect(screen.getByText(YOUR_STEP)).toBeInTheDocument();
    expect(screen.getAllByText('/usr/src/app/data')).toHaveLength(4);
  });

  test('without servers: Youtarr\'s own path, copyable, with one line saying the server\'s path may differ', () => {
    renderInPage(<MediaServersSection folder={folder('Kids', { channels: 1 })} />);
    expect(screen.getAllByText('/usr/src/app/data/__Kids')).toHaveLength(4);
    expect(screen.getAllByRole('button', { name: 'Copy path' })).toHaveLength(4);
    expect(screen.getAllByText(OWN_PATH_CAVEAT)).toHaveLength(1);
  });

  test('without servers or a configured downloads path: the path-unknown text, nothing to copy, no caveat', () => {
    const value = makePageValue({ config: { ...makePageValue().config, youtubeOutputDirectory: '' } });
    renderInPage(<MediaServersSection folder={folder('Kids', { channels: 1 })} />, { value });
    expect(screen.getByText('__Kids in your downloads folder, as Plex sees it')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy path' })).not.toBeInTheDocument();
    expect(screen.queryByText(OWN_PATH_CAVEAT)).not.toBeInTheDocument();
  });

  test('shows no no-server intro, links or setup boxes until the servers are known', () => {
    renderInPage(<MediaServersSection folder={folder('Kids', { channels: 1 })} />, { value: makePageValue({ serversKnown: false }) });
    expect(screen.queryByText(/No media server is connected/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Plex settings' })).not.toBeInTheDocument();
    expect(screen.queryByText(YOUR_STEP)).not.toBeInTheDocument();
    expect(screen.queryByText(/aren't connected/)).not.toBeInTheDocument();
  });

  test('a server with nothing to fix takes a row', () => {
    renderInPage(<MediaServersSection folder={folder('Kids', { channels: 1 })} />, { value: plexOnly() });
    expect(screen.getByText('row Plex')).toBeInTheDocument();
  });

  test('a server missing the folder\'s library keeps its card', () => {
    const value = plexOnly();
    const data = { ...value.check.data!, folders: [{ name: 'Kids', layout: 'videos' as const, hasFiles: false, channels: 1, servers: [
      { serverType: 'plex' as const, status: 'missing' as const, libraries: [], issues: [{ code: 'noLibrary', message: 'x' }] },
    ] }] };
    renderInPage(<MediaServersSection folder={folder('Kids', { channels: 1 })} />, { value: { ...value, check: { ...value.check, data } } });
    expect(screen.getByText('card Plex')).toBeInTheDocument();
  });

  test('the connection and Kodi note sit behind the info button', async () => {
    renderInPage(<MediaServersSection folder={folder('Kids', { channels: 1 })} />, { value: plexOnly() });
    const note = "Jellyfin and Emby aren't connected. Kodi isn't checked: add __Kids as a Movies source.";
    expect(screen.queryByText(note)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'About media servers for __Kids' }));
    expect(screen.getByText(note)).toBeInTheDocument();
  });

  test('an intro that only explains sits behind the info button too', async () => {
    renderInPage(<MediaServersSection folder={folder('Shows', { layout: 'tv', channels: 1 })} />, { value: plexOnly() });
    expect(screen.queryByText(/TV shows folders need their own/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'About media servers for __Shows' }));
    expect(screen.getByText(/TV shows folders need their own/)).toBeInTheDocument();
  });

  test('the refresh button checks the servers again', async () => {
    const value = plexOnly();
    renderInPage(<MediaServersSection folder={folder('Kids', { channels: 1 })} />, { value });
    await userEvent.click(screen.getByRole('button', { name: 'Check media servers again' }));
    expect(value.check.refetch).toHaveBeenCalled();
  });

  test('while a check runs, the refresh button waits', () => {
    const value = plexOnly();
    renderInPage(<MediaServersSection folder={folder('Kids', { channels: 1 })} />, { value: { ...value, check: { ...value.check, loading: true } } });
    expect(screen.getByRole('button', { name: 'Checking media servers...' })).toBeDisabled();
  });

  test('a detail screen, without the page header, says when the servers were checked', () => {
    renderInPage(<MediaServersSection folder={folder('Kids', { channels: 1 })} />, { value: plexOnly({ twoColumn: false }) });
    expect(screen.getByText('Checked just now')).toBeInTheDocument();
  });

  test('gives the settings links 44px targets on phones', () => {
    renderInPage(<MediaServersSection folder={folder('Kids', { channels: 1 })} />, { value: makePageValue({ phone: true }) });
    expect(screen.getByRole('link', { name: 'Plex settings' })).toHaveClass('min-h-[44px]');
  });

  test('an active main folder beside a TV shows folder offers no move', () => {
    const value = makePageValue({
      servers: [{ serverType: 'plex', name: 'Plex' }], configuredServers: ['plex'],
      folders: [folder('', { isDefault: true, channels: 3 }), folder('TV', { layout: 'tv', channels: 1 })],
    });
    renderInPage(<MediaServersSection folder={value.folders[0]} />, { value });
    expect(screen.queryByRole('button', { name: /^Move/ })).not.toBeInTheDocument();
  });

  test('no longer lists channels to fix one at a time', () => {
    const value = makePageValue({
      servers: [{ serverType: 'plex', name: 'Plex' }], configuredServers: ['plex'],
      folders: [folder('', { isDefault: true, channels: 1 }), folder('TV', { layout: 'tv', channels: 1 })],
      mainDetail: mainDetail(),
    });
    renderInPage(<MediaServersSection folder={value.folders[0]} />, { value });
    expect(screen.queryByRole('link', { name: 'Blippi' })).not.toBeInTheDocument();
  });

  test('gives the intro\'s Start using TV shows button a 44px target on phones', () => {
    const value = makePageValue({
      phone: true, servers: [{ serverType: 'plex', name: 'Plex' }], configuredServers: ['plex'],
      folders: [folder('', { isDefault: true, channels: 2 }), folder('Kids', { channels: 1 })],
    });
    renderInPage(<MediaServersSection folder={value.folders[0]} />, { value });
    expect(screen.getByRole('button', { name: 'Start using TV shows' })).toHaveClass('inline-flex', 'min-h-[44px]', 'items-center');
  });

  test('gives the intro\'s folder link a 44px target on phones', () => {
    const plex = { serverType: 'plex' as const, name: 'Plex', reachable: true, error: null, downloadsPath: '/data' };
    const data = { servers: [plex], folders: [
      { name: '', layout: 'videos' as const, hasFiles: false, channels: 0, servers: [{
        serverType: 'plex' as const, status: 'ok' as const, issues: [],
        libraries: [{ id: '1', name: 'YouTube', type: 'videos' as const, location: '/data', relation: 'exact' as const }],
      }] },
      { name: 'Shows', layout: 'tv' as const, hasFiles: false, channels: 1, servers: [{
        serverType: 'plex' as const, status: 'warning' as const, issues: [{ code: 'overlap', message: 'Shown twice', libraryId: '1' }],
        libraries: [{ id: '1', name: 'YouTube', type: 'videos' as const, location: '/data', relation: 'covers' as const }],
      }] },
    ] };
    const value = makePageValue({
      phone: true, servers: [{ serverType: 'plex', name: 'Plex' }], configuredServers: ['plex'],
      check: { ...makePageValue().check, data },
      folders: [folder(''), folder('Shows', { layout: 'tv', isDefault: true, channels: 1 })],
    });
    renderInPage(<MediaServersSection folder={value.folders[0]} />, { value });
    expect(screen.getByRole('button', { name: '__Shows' })).toHaveClass('inline-flex', 'min-h-[44px]', 'items-center');
  });
});
