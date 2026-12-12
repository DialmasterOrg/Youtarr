import React from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ServerCard } from '../ServerCard';
import { folder, makePageValue, renderInPage } from '../../__tests__/renderPage';
import { ServerStatus, serverStatuses } from '../../../../utils/libraryAttention';

jest.mock('../PlexRefreshLine', () => ({ PlexRefreshLine: () => {
  const React = require('react');
  return React.createElement('div', null, 'plex refresh line');
} }));
jest.mock('../OverlapFixBlock', () => ({ OverlapFixBlock: () => {
  const React = require('react');
  return React.createElement('div', null, 'overlap fix');
} }));

const statusOf = (extra: Partial<ServerStatus>): ServerStatus => ({
  serverType: 'jellyfin', name: 'Jellyfin', display: 'issues', word: '1 issue',
  report: { serverType: 'jellyfin', status: 'warning', libraries: [{ id: '9', name: 'YouTube', type: 'videos', location: '/yt', relation: 'exact' }], issues: [] },
  ...extra,
});

describe('ServerCard', () => {
  test('marks a library-wide issue and gives its hint', () => {
    const status = statusOf({ report: { ...statusOf({}).report!, issues: [{ code: 'nfoSaver', message: 'YouTube saves NFO files.', libraryId: '9' }] } });
    renderInPage(<ServerCard folder={folder('Kids', { channels: 1 })} status={status} downloadsPath="/yt" />);
    expect(screen.getByText('Library setting')).toBeInTheDocument();
    expect(screen.getByText('In Jellyfin: Dashboard > Libraries, YouTube > Manage library, then turn off Nfo under Metadata savers.')).toBeInTheDocument();
  });

  test('says Youtarr asked the server to scan after a step\'s check found the folder held', () => {
    const status = statusOf({ report: { ...statusOf({}).report!, issues: [{ code: 'nfoSaver', message: 'YouTube saves NFO files.', libraryId: '9' }] } });
    const value = makePageValue({ scanFor: () => ({ serverType: 'jellyfin' as const, ok: true, error: null }) });
    renderInPage(<ServerCard folder={folder('TV', { layout: 'tv', channels: 1 })} status={status} downloadsPath="/yt" />, { value });
    expect(screen.getByText('Youtarr asked Jellyfin to scan. If videos do not show up: go to Dashboard > Libraries, open the library\'s menu (the three dots) and choose Scan library.'))
      .toBeInTheDocument();
  });

  test('the compact card in Add folder says so too', () => {
    const status = statusOf({ display: 'ok', word: 'YouTube', report: { ...statusOf({}).report!, status: 'ok' } });
    const value = makePageValue({ scanFor: () => ({ serverType: 'jellyfin' as const, ok: false, error: 'HTTP 503' }) });
    renderInPage(<ServerCard folder={folder('TV', { layout: 'tv' })} status={status} downloadsPath="/yt" compact />, { value });
    expect(screen.getByText('Youtarr could not ask Jellyfin to scan (HTTP 503). Your step: go to Dashboard > Libraries, open the library\'s menu (the three dots) and choose Scan library.'))
      .toBeInTheDocument();
  });

  test('no library: the line and a setup box for the folder', () => {
    const status = statusOf({ display: 'noLibrary', word: 'No library', report: { serverType: 'jellyfin', status: 'missing', libraries: [], issues: [{ code: 'noLibrary', message: 'x' }] } });
    renderInPage(<ServerCard folder={folder('TV', { layout: 'tv', channels: 1 })} status={status} downloadsPath="/yt" />);
    expect(screen.getByText('No Jellyfin Shows library holds __TV.')).toBeInTheDocument();
    expect(screen.getByText('In Jellyfin: Dashboard > Libraries > Add Media Library')).toBeInTheDocument();
    expect(screen.getByText('/yt/__TV')).toBeInTheDocument();
  });

  test('an unused TV shows folder with no library gets the setup box too', () => {
    const tv = folder('TV', { layout: 'tv' });
    const missing = { serverType: 'jellyfin' as const, status: 'missing' as const, libraries: [], issues: [{ code: 'noLibrary', message: 'x' }] };
    const [status] = serverStatuses(tv, {
      data: {
        servers: [{ serverType: 'jellyfin', name: 'Jellyfin', reachable: true, error: null, downloadsPath: '/yt' }],
        folders: [{ name: 'TV', layout: 'tv', hasFiles: false, channels: 0, servers: [missing] }],
      },
      loading: false, error: null, lastCheckedAt: 1,
    }, ['jellyfin']);
    renderInPage(<ServerCard folder={tv} status={status} downloadsPath="/yt" />);
    expect(screen.getByText('No Jellyfin Shows library holds __TV.')).toBeInTheDocument();
    expect(screen.getByText('Your step: Youtarr does not create media server libraries.')).toBeInTheDocument();
    expect(screen.getByText('/yt/__TV')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'I added it, check again' })).toBeInTheDocument();
  });

  test('no library for the main folder beside a TV shows folder: the line, but no setup box', () => {
    const value = makePageValue({ folders: [folder('', { isDefault: true, channels: 1 }), folder('TV', { layout: 'tv', channels: 1 })] });
    const status = statusOf({ display: 'noLibrary', word: 'No library', report: { serverType: 'jellyfin', status: 'missing', libraries: [], issues: [{ code: 'noLibrary', message: 'x' }] } });
    renderInPage(<ServerCard folder={value.folders[0]} status={status} downloadsPath="/yt" />, { value });
    expect(screen.getByText('No Jellyfin Movies library holds the main folder.')).toBeInTheDocument();
    expect(screen.queryByText('Your step: Youtarr does not create media server libraries.')).not.toBeInTheDocument();
  });

  test('an overlap issue gets the fix block', () => {
    const status = statusOf({ report: { ...statusOf({}).report!, issues: [{ code: 'nestedLibrary', message: 'nested', libraryId: '9' }] } });
    renderInPage(<ServerCard folder={folder('TV', { layout: 'tv', channels: 1 })} status={status} downloadsPath="/yt" />);
    expect(screen.getByText('overlap fix')).toBeInTheDocument();
  });

  describe('a TV library hidden under a root library', () => {
    const nestedMessage = 'YouTube (at /yt) includes __TV. Jellyfin shows a folder in only one library, so __TV\'s episodes appear '
      + 'in YouTube and the TV library for it stays empty. Point YouTube at its own folders instead of a folder that contains __TV.';
    const rootLibrary = { id: '2', name: 'YouTube', type: 'videos' as const, location: '/yt', relation: 'covers' as const };
    const tv = folder('TV', { layout: 'tv', channels: 1 });
    const statusFor = (libraries: Array<typeof rootLibrary | { id: string; name: string; type: 'tv'; location: string; relation: 'exact' }>,
      issues: Array<{ code: string; message: string; libraryId?: string }>) => serverStatuses(tv, {
      data: {
        servers: [{ serverType: 'jellyfin', name: 'Jellyfin', reachable: true, error: null, downloadsPath: '/yt' }],
        folders: [{ name: 'TV', layout: 'tv', hasFiles: true, channels: 1, servers: [{ serverType: 'jellyfin', status: 'missing', libraries, issues }] }],
      },
      loading: false, error: null, lastCheckedAt: 1,
    }, ['jellyfin'])[0];

    test('names the folder\'s own library and shows the issue and its fix, without the no-library line or setup box', () => {
      const status = statusFor(
        [{ id: '1', name: 'Shows', type: 'tv', location: '/yt/__TV', relation: 'exact' }, rootLibrary],
        [{ code: 'nestedLibrary', message: nestedMessage, libraryId: '2' }]
      );
      renderInPage(<ServerCard folder={tv} status={status} downloadsPath="/yt" />);

      expect(screen.getByText('1 issue')).toBeInTheDocument();
      expect(screen.getByText(/^Shows/)).toBeInTheDocument();
      expect(screen.getByText(nestedMessage)).toBeInTheDocument();
      expect(screen.getByText('overlap fix')).toBeInTheDocument();
      expect(screen.queryByText('No Jellyfin Shows library holds __TV.')).not.toBeInTheDocument();
      expect(screen.queryByText('Your step: Youtarr does not create media server libraries.')).not.toBeInTheDocument();
    });

    test('without a library of its own, keeps the no-library line and the setup box', () => {
      const status = statusFor(
        [rootLibrary],
        [{ code: 'noLibrary', message: 'x' }, { code: 'nestedLibrary', message: nestedMessage, libraryId: '2' }]
      );
      renderInPage(<ServerCard folder={tv} status={status} downloadsPath="/yt" />);

      expect(screen.getByText('No library')).toBeInTheDocument();
      expect(screen.getByText('No Jellyfin Shows library holds __TV.')).toBeInTheDocument();
      expect(screen.getByText('Your step: Youtarr does not create media server libraries.')).toBeInTheDocument();
      expect(screen.getByText('overlap fix')).toBeInTheDocument();
    });
  });

  test('Refresh this library applies the suggested Plex mapping', async () => {
    const value = makePageValue();
    const status: ServerStatus = { serverType: 'plex', name: 'Plex', display: 'issues', word: '1 issue', report: {
      serverType: 'plex', status: 'warning', libraries: [{ id: '41', name: 'YouTube TV', type: 'tv', location: 'Q:\\Y\\__TV', relation: 'exact' }],
      issues: [{ code: 'plexMappingMissing', message: "New episodes in __TV don't refresh YouTube TV.", libraryId: '41' }],
    } };
    renderInPage(<ServerCard folder={folder('TV', { layout: 'tv', channels: 1 })} status={status} downloadsPath={'Q:\\Y'} />, { value });
    await userEvent.click(screen.getByRole('button', { name: 'Refresh this library' }));
    expect(value.check.applyPlexMapping).toHaveBeenCalledWith('TV', '41');
  });

  test('a Plex card carries the refresh line, a compact one does not', () => {
    const status: ServerStatus = { serverType: 'plex', name: 'Plex', display: 'issues', word: '1 issue', report: {
      serverType: 'plex', status: 'warning', libraries: [{ id: '9', name: 'YouTube', type: 'videos', location: '/yt', relation: 'exact' }],
      issues: [{ code: 'plexSeriesAgent', message: 'x', libraryId: '9' }],
    } };
    const { unmount } = renderInPage(<ServerCard folder={folder('Kids', { channels: 1 })} status={status} downloadsPath="/yt" />);
    expect(screen.getByText('plex refresh line')).toBeInTheDocument();
    unmount();
    renderInPage(<ServerCard folder={folder('Kids', { channels: 1 })} status={status} downloadsPath="/yt" compact />);
    expect(screen.queryByText('plex refresh line')).not.toBeInTheDocument();
  });

  test('leaves the section id off a compact card', () => {
    const status = statusOf({ report: { ...statusOf({}).report!, issues: [{ code: 'nfoSaver', message: 'x', libraryId: '9' }] } });
    const { unmount } = renderInPage(<ServerCard folder={folder('Kids', { channels: 1 })} status={status} downloadsPath="/yt" />);
    expect(screen.getByRole('region', { name: 'Jellyfin' })).toHaveAttribute('id', 'server-card-jellyfin');
    unmount();
    renderInPage(<ServerCard folder={folder('Kids', { channels: 1 })} status={status} downloadsPath="/yt" compact />);
    expect(screen.getByRole('region', { name: 'Jellyfin' })).not.toHaveAttribute('id');
  });
});
