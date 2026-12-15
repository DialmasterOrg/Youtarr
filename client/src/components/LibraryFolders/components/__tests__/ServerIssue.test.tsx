import React from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ServerIssue } from '../ServerIssue';
import { folder, makePageValue, renderInPage } from '../../__tests__/renderPage';
import type { ServerStatus } from '../../../../utils/libraryAttention';

jest.mock('../OverlapFixBlock', () => ({ OverlapFixBlock: () => {
  const React = require('react');
  return React.createElement('div', null, 'overlap fix');
} }));

const status: ServerStatus = {
  serverType: 'jellyfin', name: 'Jellyfin', display: 'issues', word: '1 issue',
  report: { serverType: 'jellyfin', status: 'warning', libraries: [{ id: '9', name: 'YouTube', type: 'videos', location: '/yt', relation: 'exact' }], issues: [] },
};
const plexStatus: ServerStatus = {
  serverType: 'plex', name: 'Plex', display: 'issues', word: '1 issue',
  report: { serverType: 'plex', status: 'warning', libraries: [{ id: '41', name: 'YouTube TV', type: 'tv', location: '/yt/__TV', relation: 'exact' }], issues: [] },
};
const tv = folder('TV', { layout: 'tv', channels: 1 });

describe('ServerIssue', () => {
  test('shows the message and the hint of a library-wide issue', () => {
    renderInPage(<ServerIssue folder={folder('Kids')} issue={{ code: 'nfoSaver', message: 'YouTube saves NFO files.', libraryId: '9' }} status={status} downloadsPath="/yt" />);
    expect(screen.getByText(/YouTube saves NFO files\./)).toBeInTheDocument();
    expect(screen.getByText('In Jellyfin: Dashboard > Libraries, YouTube > Manage library, then turn off Nfo under Metadata savers.')).toBeInTheDocument();
  });

  test('an overlap issue gets the fix block', () => {
    renderInPage(<ServerIssue folder={folder('TV', { layout: 'tv' })} issue={{ code: 'overlap', message: 'overlaps', libraryId: '9' }} status={status} downloadsPath="/yt" />);
    expect(screen.getByText('overlap fix')).toBeInTheDocument();
  });

  test('a missing Plex mapping offers Refresh this library, which applies the mapping', async () => {
    const value = makePageValue();
    renderInPage(<ServerIssue folder={tv} issue={{ code: 'plexMappingMissing', message: "New episodes in __TV don't refresh YouTube TV.", libraryId: '41' }}
      status={plexStatus} downloadsPath="/yt" />, { value });
    await userEvent.click(screen.getByRole('button', { name: 'Refresh this library' }));
    expect(value.check.applyPlexMapping).toHaveBeenCalledWith('TV', '41');
  });

  test('a mapping that could not be saved shows the reason', async () => {
    const value = makePageValue();
    (value.check.applyPlexMapping as jest.Mock).mockRejectedValue(new Error('Plex settings are locked'));
    renderInPage(<ServerIssue folder={tv} issue={{ code: 'plexMappingMissing', message: 'x', libraryId: '41' }}
      status={plexStatus} downloadsPath="/yt" />, { value });
    await userEvent.click(screen.getByRole('button', { name: 'Refresh this library' }));
    expect(await screen.findByText('Plex settings are locked')).toBeInTheDocument();
  });

  test('a mismatched Plex mapping has no button and points at Plex settings', () => {
    renderInPage(<ServerIssue folder={tv} issue={{ code: 'plexMappingMismatch', message: 'New episodes in __TV refresh YouTube.', libraryId: '41' }}
      status={plexStatus} downloadsPath="/yt" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('Change it in Youtarr: Settings > Plex > Per-Subfolder Library Mappings.')).toBeInTheDocument();
  });

  test('a library missing from the scan list says where to add it', () => {
    renderInPage(<ServerIssue folder={tv} issue={{ code: 'notInScanList', message: 'Shows is not scanned after downloads.', libraryId: '9' }}
      status={{ ...status, report: { ...status.report!, libraries: [{ id: '9', name: 'Shows', type: 'tv', location: '/yt/__TV', relation: 'exact' }] } }}
      downloadsPath="/yt" />);
    expect(screen.getByText('In Youtarr: Settings > Jellyfin > Video Library IDs. Add Shows, or clear the list to scan every library.')).toBeInTheDocument();
  });
});
