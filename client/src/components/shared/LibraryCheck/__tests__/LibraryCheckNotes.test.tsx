import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { LibraryCheckNotes } from '../LibraryCheckNotes';
import { LibraryCheckFolder, LibraryCheckServer, LibraryCheckServerReport } from '../../../../types/libraryCheck';

const SERVERS: LibraryCheckServer[] = [
  { serverType: 'plex', name: 'Plex', reachable: true, error: null },
  { serverType: 'jellyfin', name: 'Jellyfin', reachable: true, error: null, downloadsPath: 'Q:\\Youtube_test' },
  { serverType: 'emby', name: 'Emby', reachable: false, error: 'connect ECONNREFUSED' },
];

const report = (overrides: Partial<LibraryCheckServerReport>): LibraryCheckServerReport => ({
  serverType: 'plex',
  status: 'ok',
  libraries: [{ id: '41', name: 'YouTube TV', type: 'tv', location: 'Q:\\Y\\__TV', relation: 'exact' }],
  issues: [],
  ...overrides,
});

const tvFolder = (servers: LibraryCheckServerReport[]): LibraryCheckFolder => ({
  name: 'TV', layout: 'tv', hasFiles: true, channels: 1, servers,
});

const missingJellyfin = report({
  serverType: 'jellyfin',
  status: 'missing',
  libraries: [],
  issues: [{ code: 'noLibrary', message: 'No Jellyfin Shows library holds __TV.' }],
});

function itemFor(serverName: string): HTMLElement {
  const item = screen.getAllByRole('listitem').find((entry) => within(entry).queryByText(`${serverName}:`));
  if (!item) throw new Error(`No line for ${serverName}`);
  return item;
}

describe('LibraryCheckNotes', () => {
  describe('the scan after a library step', () => {
    const HINT = 'If videos do not show up in Jellyfin afterwards: go to Dashboard > Libraries, open the library\'s menu (the three dots) and choose Scan library.';

    test('is not named by default, as in the move review', () => {
      render(<LibraryCheckNotes folder={tvFolder([missingJellyfin])} servers={SERVERS} />);

      expect(screen.queryByText(HINT)).not.toBeInTheDocument();
    });

    test('ends a server\'s library setup with its scan menu when asked', () => {
      render(<LibraryCheckNotes folder={tvFolder([missingJellyfin])} servers={SERVERS} scanHint />);

      expect(within(itemFor('Jellyfin')).getByText(HINT)).toBeInTheDocument();
    });

    test('says under a server what came of Youtarr\'s scan request', () => {
      const scanFor = jest.fn(() => ({ serverType: 'plex' as const, ok: true, error: null }));
      render(<LibraryCheckNotes folder={tvFolder([report({})])} servers={SERVERS} scanHint scanFor={scanFor} />);

      expect(within(itemFor('Plex')).getByText('Youtarr asked Plex to scan. If videos do not show up: '
        + 'hover over the library, open Actions (the three dots) and choose Scan Library Files.')).toBeInTheDocument();
      expect(scanFor).toHaveBeenCalledWith('TV', 'plex');
    });
  });

  test('names the library that holds the folder on each server', () => {
    render(<LibraryCheckNotes folder={tvFolder([report({})])} servers={SERVERS} />);

    expect(itemFor('Plex')).toHaveTextContent('YouTube TV');
  });

  test('lists the issues the server reported', () => {
    render(<LibraryCheckNotes
      folder={tvFolder([report({ status: 'warning', issues: [{ code: 'plexSeriesAgent', message: 'YouTube TV uses the Plex Series agent.', libraryId: '41' }] })])}
      servers={SERVERS}
    />);

    expect(within(itemFor('Plex')).getByText('YouTube TV uses the Plex Series agent.')).toBeInTheDocument();
  });

  test('shows the hint for an issue under its message', () => {
    render(<LibraryCheckNotes
      folder={tvFolder([report({ status: 'warning', issues: [{ code: 'plexSeriesAgent', message: 'YouTube TV uses the Plex Series agent.', libraryId: '41' }] })])}
      servers={SERVERS}
    />);

    expect(within(itemFor('Plex')).getByText('In Plex: Edit Library on YouTube TV, then Advanced, then Agent.')).toBeInTheDocument();
  });

  test('lists two issues of the same kind without complaint', () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<LibraryCheckNotes
      folder={tvFolder([report({
        status: 'warning',
        issues: [
          { code: 'duplicateLibrary', message: 'TV A, TV B all point at __TV.' },
          { code: 'duplicateLibrary', message: 'TV C, TV D all point at __TV.' },
        ],
      })])}
      servers={SERVERS}
    />);

    const item = itemFor('Plex');
    expect(within(item).getByText('TV A, TV B all point at __TV.')).toBeInTheDocument();
    expect(within(item).getByText('TV C, TV D all point at __TV.')).toBeInTheDocument();
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  describe('a server with no library for a TV shows folder', () => {
    test('says it is the user who creates it, and what happens until then', () => {
      render(<LibraryCheckNotes folder={tvFolder([missingJellyfin])} servers={SERVERS} />);

      expect(screen.getByText('Your step: Youtarr does not create media server libraries.')).toBeInTheDocument();
      expect(itemFor('Jellyfin')).toHaveTextContent('no TV library holds this folder');
      expect(within(itemFor('Jellyfin')).getByText(
        'Until this library exists, episodes download but do not appear in Jellyfin.'
      )).toBeInTheDocument();
    });

    test("shows the setup rows with the server's own path and a copy button", () => {
      render(<LibraryCheckNotes folder={tvFolder([missingJellyfin])} servers={SERVERS} />);

      const item = itemFor('Jellyfin');
      expect(within(item).getByText('In Jellyfin: Dashboard > Libraries > Add Media Library')).toBeInTheDocument();
      expect(within(item).getByText('Q:\\Youtube_test\\__TV')).toBeInTheDocument();
      expect(within(item).getByRole('button', { name: 'Copy path' })).toBeInTheDocument();
    });

    test('says where the folder is when the server path is not known', () => {
      render(<LibraryCheckNotes
        folder={tvFolder([{ ...missingJellyfin, serverType: 'plex' }])}
        servers={SERVERS}
      />);

      const item = itemFor('Plex');
      expect(within(item).getByText('__TV in your downloads folder, as Plex sees it')).toBeInTheDocument();
      expect(within(item).queryByRole('button', { name: 'Copy path' })).not.toBeInTheDocument();
    });

    test('does not list the noLibrary issue as a note of its own', () => {
      render(<LibraryCheckNotes folder={tvFolder([missingJellyfin])} servers={SERVERS} />);

      expect(screen.queryByText('No Jellyfin Shows library holds __TV.')).not.toBeInTheDocument();
    });

    test('names a library hidden under a root library and adds no setup steps for it', () => {
      const nestedMessage = 'YouTube (at Q:\\Youtube_test) includes __TV. Jellyfin shows a folder in only one library, so the TV library for it stays empty.';
      const hidden = report({
        serverType: 'jellyfin',
        status: 'missing',
        libraries: [
          { id: '7', name: 'Shows', type: 'tv', location: 'Q:\\Youtube_test\\__TV', relation: 'exact' },
          { id: '8', name: 'YouTube', type: 'videos', location: 'Q:\\Youtube_test', relation: 'covers' },
        ],
        issues: [{ code: 'nestedLibrary', message: nestedMessage, libraryId: '8' }],
      });
      render(<LibraryCheckNotes folder={tvFolder([hidden])} servers={SERVERS} scanHint />);

      const item = itemFor('Jellyfin');
      expect(item).toHaveTextContent('Jellyfin: Shows, YouTube');
      expect(within(item).getByText(nestedMessage)).toBeInTheDocument();
      expect(item).not.toHaveTextContent('no TV library holds this folder');
      expect(screen.queryByText('Your step: Youtarr does not create media server libraries.')).not.toBeInTheDocument();
      expect(within(item).queryByText('Until this library exists, episodes download but do not appear in Jellyfin.')).not.toBeInTheDocument();
    });

    test('keeps the setup steps under a root library when the folder has no TV library of its own', () => {
      const underRoot = report({
        serverType: 'jellyfin',
        status: 'missing',
        libraries: [{ id: '8', name: 'YouTube', type: 'videos', location: 'Q:\\Youtube_test', relation: 'covers' }],
        issues: [
          { code: 'noLibrary', message: 'No Jellyfin Shows library holds __TV.' },
          { code: 'nestedLibrary', message: 'YouTube (at Q:\\Youtube_test) includes __TV.', libraryId: '8' },
        ],
      });
      render(<LibraryCheckNotes folder={tvFolder([underRoot])} servers={SERVERS} />);

      const item = itemFor('Jellyfin');
      expect(item).toHaveTextContent('no TV library holds this folder');
      expect(screen.getByText('Your step: Youtarr does not create media server libraries.')).toBeInTheDocument();
      expect(within(item).getByText('In Jellyfin: Dashboard > Libraries > Add Media Library')).toBeInTheDocument();
    });

    test('adds no setup steps when every server has its library', () => {
      render(<LibraryCheckNotes folder={tvFolder([report({})])} servers={SERVERS} />);

      expect(screen.queryByText('Your step: Youtarr does not create media server libraries.')).not.toBeInTheDocument();
    });
  });

  test("says when a server couldn't be checked", () => {
    render(<LibraryCheckNotes
      folder={tvFolder([report({ serverType: 'emby', status: 'unreachable', libraries: [], issues: [{ code: 'unreachable', message: "Couldn't read Emby's libraries: connect ECONNREFUSED" }] })])}
      servers={SERVERS}
    />);

    expect(itemFor('Emby')).toHaveTextContent("couldn't be checked");
    expect(screen.queryByText('Your step: Youtarr does not create media server libraries.')).not.toBeInTheDocument();
  });

  test("gives the reason a server couldn't be checked, once", () => {
    render(<LibraryCheckNotes
      folder={tvFolder([report({ serverType: 'emby', status: 'unreachable', libraries: [], issues: [{ code: 'unreachable', message: "Couldn't read Emby's libraries: connect ECONNREFUSED" }] })])}
      servers={SERVERS}
    />);

    expect(itemFor('Emby')).toHaveTextContent("Emby: couldn't be checked: connect ECONNREFUSED");
    expect(screen.queryByText("Couldn't read Emby's libraries: connect ECONNREFUSED")).not.toBeInTheDocument();
  });

  test('maps the folder for Plex refreshes from a missing mapping', async () => {
    const user = userEvent.setup();
    const onApplyPlexMapping = jest.fn().mockResolvedValue(undefined);
    render(<LibraryCheckNotes
      folder={tvFolder([report({ status: 'warning', issues: [{ code: 'plexMappingMissing', message: "New episodes don't refresh YouTube TV.", libraryId: '41' }] })])}
      servers={SERVERS}
      onApplyPlexMapping={onApplyPlexMapping}
    />);

    await user.click(screen.getByRole('button', { name: 'Refresh this library' }));

    expect(onApplyPlexMapping).toHaveBeenCalledWith('TV', '41');
  });

  test("shows the server's refusal when the mapping fails", async () => {
    const user = userEvent.setup();
    const onApplyPlexMapping = jest.fn().mockRejectedValue(new Error('__TV already refreshes another Plex library.'));
    render(<LibraryCheckNotes
      folder={tvFolder([report({ status: 'warning', issues: [{ code: 'plexMappingMissing', message: 'Not refreshed.', libraryId: '41' }] })])}
      servers={SERVERS}
      onApplyPlexMapping={onApplyPlexMapping}
    />);

    await user.click(screen.getByRole('button', { name: 'Refresh this library' }));

    expect(await screen.findByText('__TV already refreshes another Plex library.')).toBeInTheDocument();
  });
});
