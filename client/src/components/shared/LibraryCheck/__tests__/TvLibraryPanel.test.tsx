import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { TvLibraryPanel, TvLibraryPanelProps } from '../TvLibraryPanel';
import type { LibraryCheckServerReport } from '../../../../types/libraryCheck';

const PLEX = { serverType: 'plex' as const, name: 'Plex' };
const HINT = 'If videos do not show up in Plex afterwards: hover over the library, open Actions (the three dots) and choose Scan Library Files.';
const missing: LibraryCheckServerReport = {
  serverType: 'plex', status: 'missing', libraries: [], issues: [{ code: 'noLibrary', message: 'No Plex TV Shows library holds __TV Shows.' }],
};
const found: LibraryCheckServerReport = {
  serverType: 'plex', status: 'ok', issues: [],
  libraries: [{ id: '7', name: 'Science Shows', type: 'tv', location: '/yt/__TV Shows', relation: 'exact' }],
};

function renderPanel(props: Partial<TvLibraryPanelProps> = {}) {
  return render(
    <TvLibraryPanel folder="TV Shows" server={PLEX} downloadsPath="/yt" report={missing} checking={false} scan={null} {...props} />,
  );
}

describe('TvLibraryPanel', () => {
  test('with no library yet: every settings row of the new library at the server\'s own path, and what happens until it exists', () => {
    renderPanel();

    expect(screen.getByText('In Plex: Settings > Manage > Libraries > Add Library')).toBeInTheDocument();
    expect(screen.getByText('Library type')).toBeInTheDocument();
    expect(screen.getByText('Use season titles')).toBeInTheDocument();
    expect(screen.getByText('/yt/__TV Shows')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy path' })).toBeInTheDocument();
    expect(screen.getByText('Until this library exists, episodes download but do not appear in Plex.')).toBeInTheDocument();
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
    expect(screen.queryByText('Your step: Youtarr does not create media server libraries.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'I added it, check again' })).not.toBeInTheDocument();
  });

  test("Add folder's own pieces: the step line, the scan hint and its check button", async () => {
    const onCheckAgain = jest.fn();
    renderPanel({ yourStep: true, scanHint: true, onCheckAgain });

    expect(screen.getByText('Your step: Youtarr does not create media server libraries.')).toBeInTheDocument();
    expect(screen.getByText(HINT)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'I added it, check again' }));
    expect(onCheckAgain).toHaveBeenCalledTimes(1);
  });

  test('a found library names it and shows no setup', () => {
    renderPanel({ report: found });

    expect(screen.getByText('Already shown by Science Shows (TV Shows)')).toBeInTheDocument();
    expect(screen.queryByText(/Add Library$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Until this library exists/)).not.toBeInTheDocument();
  });

  test('a library of the wrong type on the folder is not the TV library: no Already shown by, and the setup stays', () => {
    renderPanel({ report: {
      serverType: 'plex', status: 'warning', issues: [{ code: 'wrongType', message: 'Clips is an Other Videos library.', libraryId: '3' }],
      libraries: [{ id: '3', name: 'Clips', type: 'videos', location: '/yt/__TV Shows', relation: 'exact' }],
    } });

    expect(screen.queryByText(/^Already shown by/)).not.toBeInTheDocument();
    expect(screen.getByText('Clips is an Other Videos library.')).toBeInTheDocument();
    expect(screen.getByText('In Plex: Settings > Manage > Libraries > Add Library')).toBeInTheDocument();
  });

  test('keepSetupRows (the move result) keeps every settings row once the library is found', () => {
    renderPanel({ report: found, keepSetupRows: true });

    expect(screen.getByText('Already shown by Science Shows (TV Shows)')).toBeInTheDocument();
    expect(screen.getByText('In Plex: Settings > Manage > Libraries > Add Library')).toBeInTheDocument();
    expect(screen.getByText('/yt/__TV Shows')).toBeInTheDocument();
    expect(screen.queryByText(/Until this library exists/)).not.toBeInTheDocument();
  });

  test('says under the step whether Youtarr could ask the server to scan, in place of the hint', () => {
    renderPanel({ report: found, scanHint: true, scan: { serverType: 'plex', ok: true, error: null } });

    expect(screen.getByText('Youtarr asked Plex to scan. If videos do not show up: hover over the library, open Actions (the three dots) '
      + 'and choose Scan Library Files.')).toBeInTheDocument();
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });

  test('a library inside another library\'s folder: the server\'s note, unchanged', () => {
    renderPanel({
      server: { serverType: 'jellyfin', name: 'Jellyfin' },
      report: {
        serverType: 'jellyfin', status: 'missing',
        issues: [{ code: 'nestedLibrary', message: 'YouTube shows the whole downloads folder, so Jellyfin leaves this library empty.', libraryId: '1' }],
        libraries: [{ id: '1', name: 'YouTube', type: 'videos', location: '/yt', relation: 'covers' }],
      },
    });

    expect(screen.getByText('YouTube shows the whole downloads folder, so Jellyfin leaves this library empty.')).toBeInTheDocument();
    expect(screen.getByText('In Jellyfin: Dashboard > Libraries > Add Media Library')).toBeInTheDocument();
  });

  test('its own TV library hidden by a root library: the note, and no library to create', () => {
    renderPanel({
      server: { serverType: 'jellyfin', name: 'Jellyfin' },
      report: {
        serverType: 'jellyfin', status: 'missing',
        issues: [{ code: 'nestedLibrary', message: 'YouTube hides this library.', libraryId: '1' }],
        libraries: [
          { id: '1', name: 'YouTube', type: 'videos', location: '/yt', relation: 'covers' },
          { id: '2', name: 'Shows', type: 'tv', location: '/yt/__TV Shows', relation: 'exact' },
        ],
      },
    });

    expect(screen.getByText('YouTube hides this library.')).toBeInTheDocument();
    expect(screen.queryByText(/Add Media Library$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Already shown by/)).not.toBeInTheDocument();
  });

  test('the Plex mapping issue offers Refresh this library, which writes the mapping', async () => {
    const onApplyPlexMapping = jest.fn().mockResolvedValue(undefined);
    renderPanel({
      report: { ...found, status: 'warning', issues: [{ code: 'plexMappingMissing', message: 'New episodes refresh another library.', libraryId: '7' }] },
      onApplyPlexMapping,
    });

    expect(screen.getByText('New episodes refresh another library.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Refresh this library' }));
    expect(onApplyPlexMapping).toHaveBeenCalledWith('TV Shows', '7');
  });

  test('says what the automatic Plex mapping did, or why it failed', () => {
    const { unmount } = renderPanel({ report: found, mapping: { mappedTo: 'Science Shows', error: null } });
    expect(screen.getByText('Youtarr set new episodes in __TV Shows to refresh the Plex library Science Shows.')).toBeInTheDocument();
    unmount();

    renderPanel({ report: found, mapping: { mappedTo: null, error: 'Plex refused the mapping.' } });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Youtarr could not set which Plex library refreshes after downloads here: Plex refused the mapping.',
    );
  });

  test('a server that could not be asked says so and still shows the settings rows', () => {
    renderPanel({ report: { serverType: 'plex', status: 'unreachable', libraries: [], issues: [] }, serverError: 'timed out' });

    expect(screen.getByText("couldn't be checked: timed out")).toBeInTheDocument();
    expect(screen.getByText('/yt/__TV Shows')).toBeInTheDocument();
  });

  test('a failed check says so', () => {
    renderPanel({ report: null, checkError: 'Could not check the media server libraries' });

    expect(screen.getByText("Couldn't check your media servers: Could not check the media server libraries")).toBeInTheDocument();
  });

  test('while the first check runs, says it is checking the server', () => {
    renderPanel({ report: null, checking: true });

    expect(screen.getByText('Checking Plex...')).toBeInTheDocument();
    expect(screen.queryByText('/yt/__TV Shows')).not.toBeInTheDocument();
  });

  test('describes the folder when the server\'s path is unknown', () => {
    renderPanel({ downloadsPath: null });

    expect(screen.getByText('__TV Shows in your downloads folder, as Plex sees it')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy path' })).not.toBeInTheDocument();
  });
});
