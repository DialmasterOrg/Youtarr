import React from 'react';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StartTvShowsDialog } from '../dialogs/StartTvShowsDialog';
import { folder, makePageValue, renderInPage } from '../../__tests__/renderPage';
import type { LibraryCheckResponse } from '../../../../types/libraryCheck';
import type { LibraryPageValue } from '../../LibraryFoldersContext';

const jellyfinWhole: LibraryCheckResponse = {
  servers: [{ serverType: 'jellyfin', name: 'Jellyfin', reachable: true, error: null, downloadsPath: 'Q:\\Youtube_test' }],
  folders: [{
    name: '', layout: 'videos', hasFiles: true, channels: 0,
    servers: [{ serverType: 'jellyfin', status: 'ok', issues: [], libraries: [
      { id: '1', name: 'YouTube', type: 'videos', location: 'Q:\\Youtube_test', relation: 'exact' },
    ] }],
  }],
};

const folders = [folder('', { channels: 0 }), folder('Kids', { channels: 1 }), folder('Videos', { channels: 2 })];

const renderDialog = (value: LibraryPageValue = makePageValue({ folders })) => {
  const onClose = jest.fn();
  renderInPage(<StartTvShowsDialog open onClose={onClose} />, { value });
  return { onClose, value };
};

describe('StartTvShowsDialog', () => {
  test('explains TV shows folders and offers the two Youtarr steps, the move as a note of the second', () => {
    renderDialog();
    expect(screen.getByText(/^TV shows folders save each channel as a show: Season folders by upload year/)).toBeInTheDocument();
    expect(screen.getByText('Add a TV shows folder.')).toBeInTheDocument();
    const list = screen.getAllByRole('list').find((candidate) => within(candidate).queryByText('Add a TV shows folder.')) as HTMLElement;
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[1]).toHaveTextContent('Switch the channels you want as shows: Channel Settings > TV Show > TV show.');
    expect(within(items[1]).getByText('A channel that already has downloaded videos moves them when it switches; you review the move first.'))
      .toHaveClass('text-muted-foreground');
    expect(screen.getByText('2 Videos folders in use: __Kids, __Videos.')).toBeInTheDocument();
  });

  test('Add TV shows folder closes this dialog and opens Add folder with the TV shows type', async () => {
    const { onClose, value } = renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Add TV shows folder' }));
    expect(onClose).toHaveBeenCalled();
    expect(value.openAddFolder).toHaveBeenCalledWith('tv');
  });

  test('a used main folder gives the single step that starts with the move, with the Add TV shows folder button', async () => {
    const { onClose, value } = renderDialog(makePageValue({ folders: [folder('', { channels: 3 }), folder('Kids', { channels: 1 })] }));
    const list = screen.getAllByRole('list').find((candidate) => within(candidate).queryByText(/^Videos are still saved/)) as HTMLElement;
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent('Videos are still saved directly in the downloads folder. Adding a TV shows folder starts with '
      + 'moving them into a Videos folder; you review the move first.');
    expect(screen.queryByText('Add a TV shows folder.')).not.toBeInTheDocument();
    expect(screen.queryByText(/not available yet/)).not.toBeInTheDocument();

    await userEvent.click(within(items[0]).getByRole('button', { name: 'Add TV shows folder' }));

    expect(onClose).toHaveBeenCalled();
    expect(value.openAddFolder).toHaveBeenCalledWith('tv');
  });

  test('a used main folder lists no media server steps and says when they appear', () => {
    renderDialog(makePageValue({ folders: [folder('', { channels: 3 }), folder('Kids', { channels: 1 })] }));
    expect(screen.getByText('The steps for your media servers are shown when the move has finished.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^On / })).not.toBeInTheDocument();
    expect(screen.queryByText(/library for the new TV shows folder only/)).not.toBeInTheDocument();
  });

  test('a library on the whole downloads folder is edited to the Videos folders, with the TV shows rows below', () => {
    renderDialog(makePageValue({
      folders, configuredServers: ['jellyfin'], servers: [{ serverType: 'jellyfin', name: 'Jellyfin' }],
      check: { ...makePageValue().check, data: jellyfinWhole },
    }));
    expect(screen.getByRole('heading', { name: 'On Jellyfin' })).toBeInTheDocument();
    expect(screen.getByText('Edit YouTube: add your Videos folders, then remove Q:\\Youtube_test:')).toBeInTheDocument();
    expect(screen.getByText('Q:\\Youtube_test\\__Kids')).toBeInTheDocument();
    expect(screen.getByText('Q:\\Youtube_test\\__Videos')).toBeInTheDocument();
    expect(screen.getByText('Add a Shows library for the new TV shows folder only:')).toBeInTheDocument();
    expect(screen.getByText('In Jellyfin: Dashboard > Libraries > Add Media Library')).toBeInTheDocument();
    expect(screen.getByText('It keeps its type.')).toBeInTheDocument();
  });

  test('without a connected server each server type gets its own list', () => {
    renderDialog();
    expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
      'Your setup now', 'In Youtarr', 'On Plex', 'On Jellyfin', 'On Emby',
    ]);
  });

  test('says a recreated library starts over and links each server guide on the docs site', () => {
    renderDialog();
    expect(screen.getByText('A library you remove and create again starts over: played state and resume positions in it are not restored.')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Full Jellyfin guide' });
    expect(link).toHaveAttribute('href', 'https://dialmasterorg.github.io/Youtarr/docs/media-servers/jellyfin/#tv-shows');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByRole('link', { name: 'Full Kodi guide' })).toHaveAttribute('href', 'https://dialmasterorg.github.io/Youtarr/docs/media-servers/kodi/#tv-shows');
  });

  test('with a connected server only its guide and Kodi are linked', () => {
    renderDialog(makePageValue({ folders, configuredServers: ['plex'], servers: [{ serverType: 'plex', name: 'Plex' }] }));
    expect(screen.getByRole('link', { name: 'Full Plex guide' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Full Emby guide' })).not.toBeInTheDocument();
  });

  test('Close closes', async () => {
    const { onClose } = renderDialog();
    const closers = screen.getAllByRole('button', { name: 'Close' });
    await userEvent.click(closers[closers.length - 1]);
    expect(onClose).toHaveBeenCalled();
  });
});
