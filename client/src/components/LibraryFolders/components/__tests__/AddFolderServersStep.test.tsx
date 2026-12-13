import React, { useState } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AddFolderServersStep } from '../dialogs/AddFolderServersStep';
import { folder, inPage, makePageValue, renderInPage } from '../../__tests__/renderPage';
import type { LibraryCheckResponse, PlexMappingState } from '../../../../types/libraryCheck';
import type { LibraryLayout } from '../../../../types/tvShows';
import type { MediaServerType } from '../../../../types/libraryCheck';
import type { useLibraryCheck } from '../../../../hooks/useLibraryCheck';
import { useScanAfterCheck } from '../../../../hooks/useScanAfterCheck';
import { DEFAULT_CONFIG } from '../../../../config/configSchema';

jest.mock('axios', () => ({ post: jest.fn() }));

const axios = require('axios');

const plexCheck = (plexMapping: PlexMappingState): LibraryCheckResponse => ({
  servers: [{ serverType: 'plex', name: 'Plex', reachable: true, error: null, downloadsPath: '/yt' }],
  folders: [{
    name: 'Science', layout: 'tv', hasFiles: false, channels: 0,
    servers: [{
      serverType: 'plex', status: 'ok', issues: [], plexMapping,
      libraries: [{ id: '7', name: 'Science Shows', type: 'tv', location: '/yt/__Science', relation: 'exact' }],
    }],
  }],
});

// A connected Plex with no library for the new folder yet.
const missingCheck: LibraryCheckResponse = {
  servers: [{ serverType: 'plex', name: 'Plex', reachable: true, error: null, downloadsPath: '/yt' }],
  folders: [{
    name: 'Science', layout: 'tv', hasFiles: false, channels: 0,
    servers: [{
      serverType: 'plex', status: 'missing', libraries: [], plexMapping: { mappedLibraryId: null, suggestedLibraryId: null, choice: 'none' },
      issues: [{ code: 'noLibrary', message: 'No Plex TV Shows library holds __Science.' }],
    }],
  }],
};

const makeCheck = (data: LibraryCheckResponse | null): ReturnType<typeof useLibraryCheck> => ({
  data, loading: false, error: null, lastCheckedAt: 1, refetch: jest.fn().mockResolvedValue(undefined),
  applyPlexMapping: jest.fn().mockResolvedValue(undefined),
});

const noStepCheck = () => ({ checkFromStep: jest.fn().mockResolvedValue(undefined), scanFor: () => null });

const renderStep = (layout: LibraryLayout, check: ReturnType<typeof useLibraryCheck>, withPlex = true) => {
  const value = makePageValue({
    folders: [folder('', { isDefault: true })],
    servers: withPlex ? [{ serverType: 'plex', name: 'Plex' }] : [],
    configuredServers: withPlex ? ['plex'] : [],
    check: { ...check, data: check.data },
  });
  return { ...renderInPage(<AddFolderServersStep name="Science" layout={layout} check={check} stepCheck={noStepCheck()} onClose={jest.fn()} />, { value }), value };
};

describe('AddFolderServersStep', () => {
  test('applies the Plex suggestion once for a new TV shows folder and says so', async () => {
    const check = makeCheck(plexCheck({ mappedLibraryId: null, suggestedLibraryId: '7', choice: 'none' }));
    const { rerender, value } = renderStep('tv', check);
    await waitFor(() => expect(check.applyPlexMapping).toHaveBeenCalledWith('Science', '7'));
    expect(await screen.findByText('Youtarr set new episodes in __Science to refresh the Plex library Science Shows.')).toBeInTheDocument();
    rerender(inPage(<AddFolderServersStep name="Science" layout="tv" check={check} stepCheck={noStepCheck()} onClose={jest.fn()} />, value));
    expect(check.applyPlexMapping).toHaveBeenCalledTimes(1);
  });

  test('a failed automatic mapping becomes the user\'s step, logged, with no automatic retry', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const check = makeCheck(plexCheck({ mappedLibraryId: null, suggestedLibraryId: '7', choice: 'none' }));
    (check.applyPlexMapping as jest.Mock).mockRejectedValue(new Error('Plex refused the mapping.'));
    const { rerender, value } = renderStep('tv', check);
    expect(await screen.findByRole('alert')).toHaveTextContent('Youtarr could not set which Plex library refreshes after downloads here: Plex refused the mapping.');
    expect(error).toHaveBeenCalledWith('Failed to apply the Plex library suggestion:', { message: 'Plex refused the mapping.' });
    rerender(inPage(<AddFolderServersStep name="Science" layout="tv" check={check} stepCheck={noStepCheck()} onClose={jest.fn()} />, value));
    expect(check.applyPlexMapping).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Youtarr set new episodes/)).not.toBeInTheDocument();
    error.mockRestore();
  });

  test('does not apply it when the folder already has a library mapping', () => {
    const check = makeCheck(plexCheck({ mappedLibraryId: '7', suggestedLibraryId: '7', choice: 'library' }));
    renderStep('tv', check);
    expect(check.applyPlexMapping).not.toHaveBeenCalled();
    expect(screen.queryByText(/Youtarr set new episodes/)).not.toBeInTheDocument();
  });

  test('does not apply it for a Videos folder', () => {
    const check = makeCheck(plexCheck({ mappedLibraryId: null, suggestedLibraryId: '7', choice: 'none' }));
    renderStep('videos', check);
    expect(check.applyPlexMapping).not.toHaveBeenCalled();
  });

  test('a Videos folder leads with the first-download line', () => {
    renderStep('videos', makeCheck(null), false);
    expect(screen.getAllByText('Youtarr creates this folder on disk with the first download into it. Add it to your library then.')[0]).toBeInTheDocument();
  });

  test('a TV shows folder has no first-download line before the servers', () => {
    renderStep('tv', makeCheck(null), false);
    expect(screen.queryByText(/creates this folder on disk/)).not.toBeInTheDocument();
  });

  test('a new TV shows folder with no library on a connected server gets the setup steps', () => {
    renderStep('tv', makeCheck(missingCheck));
    const card = screen.getByRole('region', { name: 'Plex' });
    expect(within(card).getByText('Your step: Youtarr does not create media server libraries.')).toBeInTheDocument();
    expect(within(card).getByText('/yt/__Science')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Copy path' })).toBeInTheDocument();
    expect(within(card).getByText('Until this library exists, episodes download but do not appear in Plex.')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'I added it, check again' })).toBeInTheDocument();
  });

  test('a TV shows folder with two servers: a tab per server with its state, the same panel as the move\'s result in each', async () => {
    const check = makeCheck({
      servers: [...missingCheck.servers, { serverType: 'emby', name: 'Emby', reachable: true, error: null, downloadsPath: 'E:\\yt' }],
      folders: [{
        ...missingCheck.folders[0],
        servers: [...missingCheck.folders[0].servers, {
          serverType: 'emby', status: 'ok', issues: [],
          libraries: [{ id: '3', name: 'Science TV', type: 'tv', location: 'E:\\yt\\__Science', relation: 'exact' }],
        }],
      }],
    });
    const value = makePageValue({
      folders: [folder('', { isDefault: true })],
      servers: [{ serverType: 'plex', name: 'Plex' }, { serverType: 'emby', name: 'Emby' }], configuredServers: ['plex', 'emby'],
    });
    renderInPage(<AddFolderServersStep name="Science" layout="tv" check={check} stepCheck={noStepCheck()} onClose={jest.fn()} />, { value });

    expect(screen.getByRole('tab', { name: 'Plex - To do' })).toBeInTheDocument();
    expect(within(screen.getByRole('tabpanel')).getByText('In Plex: Settings > Manage > Libraries > Add Library')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Emby - Done' }));
    expect(within(screen.getByRole('tabpanel')).getByText('Already shown by Science TV (TV shows)')).toBeInTheDocument();
  });

  describe('the TV step follows the move result\'s rules', () => {
    const plexOnly = () => makePageValue({
      folders: [folder('', { isDefault: true })], servers: [{ serverType: 'plex', name: 'Plex' }], configuredServers: ['plex'],
    });
    const renderTv = (check: ReturnType<typeof useLibraryCheck>, value = plexOnly()) => renderInPage(
      <AddFolderServersStep name="Science" layout="tv" check={check} stepCheck={noStepCheck()} onClose={jest.fn()} />, { value },
    );

    test('a TV library a root library hides reads its issue count again, with no Already shown by', () => {
      renderTv(makeCheck({
        servers: [{ serverType: 'plex', name: 'Plex', reachable: true, error: null, downloadsPath: '/yt' }],
        folders: [{
          name: 'Science', layout: 'tv', hasFiles: false, channels: 0,
          servers: [{
            serverType: 'plex', status: 'missing', issues: [{ code: 'nestedLibrary', message: 'YouTube hides this library.', libraryId: '1' }],
            libraries: [
              { id: '1', name: 'YouTube', type: 'videos', location: '/yt', relation: 'covers' },
              { id: '7', name: 'Science Shows', type: 'tv', location: '/yt/__Science', relation: 'exact' },
            ],
          }],
        }],
      }));

      expect(within(screen.getByRole('region', { name: 'Plex' })).getByText('1 issue')).toBeInTheDocument();
      expect(screen.queryByText(/^Already shown by/)).not.toBeInTheDocument();
    });

    test('the first frame, before its check is asked, says it is checking the server', () => {
      renderTv(makeCheck(null));

      expect(screen.getByText('Checking Plex...')).toBeInTheDocument();
      expect(screen.queryByText(/couldn't be checked/)).not.toBeInTheDocument();
    });

    test('a found library hides the settings rows, as before', () => {
      renderTv(makeCheck(plexCheck({ mappedLibraryId: '7', suggestedLibraryId: '7', choice: 'library' })));

      expect(screen.getByText('Already shown by Science Shows (TV Shows)')).toBeInTheDocument();
      expect(screen.queryByText('In Plex: Settings > Manage > Libraries > Add Library')).not.toBeInTheDocument();
    });

    test('an overlap note carries its fix block', () => {
      renderTv(makeCheck({
        servers: [{ serverType: 'plex', name: 'Plex', reachable: true, error: null, downloadsPath: '/yt' }],
        folders: [{
          name: 'Science', layout: 'tv', hasFiles: false, channels: 0,
          servers: [{
            serverType: 'plex', status: 'warning', issues: [{ code: 'overlap', message: 'YouTube also shows __Science.', libraryId: '1' }],
            libraries: [{ id: '1', name: 'YouTube', type: 'videos', location: '/yt', relation: 'covers' }],
          }],
        }],
      }));

      expect(within(screen.getByRole('region', { name: 'Plex' })).getByText('Your step: fix it in Plex')).toBeInTheDocument();
    });
  });

  test('a Videos folder keeps its server cards with a server connected', () => {
    const value = makePageValue({
      folders: [folder('', { isDefault: true })], servers: [{ serverType: 'plex', name: 'Plex' }], configuredServers: ['plex'],
    });
    renderInPage(<AddFolderServersStep name="Science" layout="videos" stepCheck={noStepCheck()} onClose={jest.fn()} check={makeCheck({
      servers: [{ serverType: 'plex', name: 'Plex', reachable: true, error: null, downloadsPath: '/yt' }],
      folders: [{ name: 'Science', layout: 'videos', hasFiles: false, channels: 0, servers: [{ serverType: 'plex', status: 'missing', issues: [], libraries: [] }] }],
    })} />, { value });

    expect(screen.getByText('not in a library. Fine while nothing downloads here.')).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });

  test('a card with no library ends its step with the server\'s scan menu', () => {
    renderStep('tv', makeCheck(missingCheck));
    const card = screen.getByRole('region', { name: 'Plex' });
    expect(within(card).getByText('If videos do not show up in Plex afterwards: hover over the library, open Actions (the three dots) and choose Scan Library Files.'))
      .toBeInTheDocument();
  });

  describe('the check button in a card', () => {
    function StepWithCheck({ refetched, applyPlexMapping }: { refetched: jest.Mock; applyPlexMapping: jest.Mock }) {
      const [data, setData] = useState<LibraryCheckResponse>(missingCheck);
      const check: ReturnType<typeof useLibraryCheck> = {
        data, loading: false, error: null, lastCheckedAt: 1, applyPlexMapping,
        refetch: async () => {
          refetched();
          const next = plexCheck({ mappedLibraryId: null, suggestedLibraryId: '7', choice: 'none' });
          setData(next);
          return next;
        },
      };
      const stepCheck = useScanAfterCheck('token', check);
      return <AddFolderServersStep name="Science" layout="tv" check={check} stepCheck={stepCheck} onClose={jest.fn()} />;
    }
    const renderWithCheck = () => {
      const refetched = jest.fn();
      const applyPlexMapping = jest.fn().mockResolvedValue(undefined);
      const value = makePageValue({
        folders: [folder('', { isDefault: true })], servers: [{ serverType: 'plex', name: 'Plex' }], configuredServers: ['plex'],
      });
      renderInPage(<StepWithCheck refetched={refetched} applyPlexMapping={applyPlexMapping} />, { value });
      return { refetched, applyPlexMapping, value };
    };

    beforeEach(() => {
      axios.post.mockReset().mockResolvedValue({ data: { serverType: 'plex', ok: true, error: null } });
    });

    test('checks the step\'s folder again, then the card and the Plex mapping follow', async () => {
      const { refetched, applyPlexMapping, value } = renderWithCheck();

      await userEvent.click(screen.getByRole('button', { name: 'I added it, check again' }));

      expect(refetched).toHaveBeenCalledTimes(1);
      expect(value.check.refetch).not.toHaveBeenCalled();
      expect(await screen.findByText('Already shown by Science Shows (TV Shows)')).toBeInTheDocument();
      await waitFor(() => expect(applyPlexMapping).toHaveBeenCalledWith('Science', '7'));
      expect(applyPlexMapping).toHaveBeenCalledTimes(1);
    });

    test('asks the server that now holds the folder to scan, once, and says so in its card', async () => {
      renderWithCheck();

      await userEvent.click(screen.getByRole('button', { name: 'I added it, check again' }));

      const card = screen.getByRole('region', { name: 'Plex' });
      expect(await within(card).findByText('Youtarr asked Plex to scan. If videos do not show up: '
        + 'hover over the library, open Actions (the three dots) and choose Scan Library Files.')).toBeInTheDocument();
      expect(axios.post).toHaveBeenCalledTimes(1);
      expect(axios.post).toHaveBeenCalledWith('/api/library-folders/scan', { serverType: 'plex', folders: ['Science'], libraryIds: ['7'] },
        { headers: { 'x-access-token': 'token' } });
      expect(within(card).queryByText(/afterwards:/)).not.toBeInTheDocument();
    });

    test('says when the scan request failed, with the step to do by hand', async () => {
      const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      axios.post.mockRejectedValue(new Error('Network Error'));
      renderWithCheck();

      await userEvent.click(screen.getByRole('button', { name: 'I added it, check again' }));

      expect(await screen.findByText('Youtarr could not ask Plex to scan (request failed). Your step: '
        + 'hover over the library, open Actions (the three dots) and choose Scan Library Files.')).toBeInTheDocument();
      error.mockRestore();
    });
  });

  describe('with no server connected', () => {
    const renderWithout = (youtubeOutputDirectory: string) => renderInPage(
      <AddFolderServersStep name="Science" layout="tv" check={makeCheck(null)} stepCheck={noStepCheck()} onClose={jest.fn()} />,
      { value: makePageValue({ config: { ...DEFAULT_CONFIG, youtubeOutputDirectory } }) },
    );

    test('shows Youtarr\'s own path with a copy button, and says the server\'s may differ', () => {
      renderWithout('/usr/src/app/data');
      expect(screen.getAllByText('/usr/src/app/data/__Science')).toHaveLength(4);
      expect(screen.getAllByRole('button', { name: 'Copy path' })).toHaveLength(4);
      expect(screen.getAllByText('This is the path Youtarr was set up with. The path on your media server may be different.')).toHaveLength(1);
    });

    test('ends each server\'s setup with its scan menu, except Kodi\'s', () => {
      renderWithout('/usr/src/app/data');
      expect(screen.getByText('If videos do not show up in Plex afterwards: hover over the library, open Actions (the three dots) and choose Scan Library Files.'))
        .toBeInTheDocument();
      expect(screen.getByText('If videos do not show up in Jellyfin afterwards: go to Dashboard > Libraries, open the library\'s menu (the three dots) and choose Scan library.')).toBeInTheDocument();
      expect(screen.getByText('If videos do not show up in Emby afterwards: right-click the library card and choose Scan Library Files.')).toBeInTheDocument();
      expect(screen.getAllByText(/^If videos do not show up in/)).toHaveLength(3);
    });

    test('describes the folder when Youtarr\'s own path is unknown', () => {
      renderWithout('');
      expect(screen.getByText('__Science in your downloads folder, as Plex sees it')).toBeInTheDocument();
      expect(screen.getByText('__Science in your downloads folder, as Kodi sees it')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Copy path' })).not.toBeInTheDocument();
      expect(screen.queryByText(/The path on your media server may be different/)).not.toBeInTheDocument();
    });
  });

  test.each([
    [['plex', 'jellyfin', 'emby'], "Kodi isn't checked."],
    [['plex', 'jellyfin'], "Emby isn't connected to Youtarr, so it wasn't checked. Kodi isn't checked."],
    [['plex'], "Jellyfin and Emby aren't connected to Youtarr, so they weren't checked. Kodi isn't checked."],
  ])('with %j connected, the note names what was not checked', (connected, note) => {
    const names = { plex: 'Plex', jellyfin: 'Jellyfin', emby: 'Emby' };
    const configured = connected as MediaServerType[];
    renderInPage(<AddFolderServersStep name="Science" layout="tv" check={makeCheck({ servers: [], folders: [] })} stepCheck={noStepCheck()} onClose={jest.fn()} />, {
      value: makePageValue({ servers: configured.map((serverType) => ({ serverType, name: names[serverType] })), configuredServers: configured }),
    });
    expect(screen.getByText(note)).toBeInTheDocument();
  });

  test('the next-step box names the channel setting for the folder type', () => {
    const { unmount } = renderStep('tv', makeCheck(null), false);
    expect(screen.getByText('Next: choose channels for __Science. A channel saves here once you switch it in Channel Settings > TV Show.')).toBeInTheDocument();
    unmount();
    renderStep('videos', makeCheck(null), false);
    expect(screen.getByText('Next: choose channels for __Science. A channel saves here once you pick it in Channel Settings > Subfolder.')).toBeInTheDocument();
  });
});
