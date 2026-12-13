import React from 'react';
import { act, screen, within } from '@testing-library/react';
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

  describe('while the main folder is in use', () => {
    const inUse = (extra: Partial<LibraryPageValue> = {}) => renderDialog(makePageValue({
      folders: [folder('', { channels: 3 }), folder('Kids', { channels: 1 })], ...extra,
    }));
    const whatHappens = () => screen.getAllByRole('list')
      .find((candidate) => within(candidate).queryByText(/^Youtarr moves your videos/)) as HTMLElement;

    test('What happens lists the four steps, the TV shows folder name field in the second', () => {
      inUse();
      expect(screen.getByRole('heading', { name: 'What happens' })).toBeInTheDocument();
      const items = within(whatHappens()).getAllByRole('listitem');
      expect(items).toHaveLength(4);
      expect(items[0]).toHaveTextContent(/^Youtarr moves your videos out of the downloads folder into a Videos folder\. You review the move first\.$/);
      expect(items[1]).toHaveTextContent(/^Youtarr creates your TV shows folder\./);
      expect(within(items[1]).getByLabelText('TV shows folder name')).toHaveValue('TV Shows');
      expect(within(items[1]).getByText('Saved as __TV Shows in your downloads folder.')).toBeInTheDocument();
      expect(items[2]).toHaveTextContent('You update your media server libraries. The steps for each server are in the review and again '
        + 'when the move has finished.');
      expect(items[3]).toHaveTextContent('You switch a channel to TV show in Channel Settings > TV Show.');
    });

    test('replaces In Youtarr, its Add TV shows folder button and the server steps', () => {
      inUse();
      expect(screen.queryByRole('heading', { name: 'In Youtarr' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Add TV shows folder' })).not.toBeInTheDocument();
      expect(screen.queryByText('The steps for your media servers are shown when the move has finished.')).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: /^On / })).not.toBeInTheDocument();
    });

    test('keeps the introduction, Your setup now, the library note and the guides', () => {
      inUse();
      expect(screen.getByText(/^TV shows folders save each channel as a show/)).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Your setup now' })).toBeInTheDocument();
      expect(screen.getByText('3 channels download straight into the main folder.')).toBeInTheDocument();
      expect(screen.getByText(/^A library you remove and create again starts over/)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Full Plex guide' })).toBeInTheDocument();
    });

    test('Review the move opens the main folder move review for the default name, without Add folder, and stays open under it', async () => {
      const { onClose, value } = inUse();
      await userEvent.click(screen.getByRole('button', { name: 'Review the move' }));
      expect(value.reviewMainFolderMove).toHaveBeenCalledWith('TV Shows', { onStarted: expect.any(Function) });
      expect(value.openAddFolder).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    });

    test('closes once the move starts', async () => {
      const { onClose, value } = inUse();
      await userEvent.click(screen.getByRole('button', { name: 'Review the move' }));
      const [, options] = (value.reviewMainFolderMove as jest.Mock).mock.calls[0];
      act(() => options.onStarted());
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    test('Review the move sends the typed name, trimmed, and the helper follows it', async () => {
      const { value } = inUse();
      const field = screen.getByLabelText('TV shows folder name');
      await userEvent.clear(field);
      await userEvent.type(field, ' Science ');
      expect(screen.getByText('Saved as __Science in your downloads folder.')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Review the move' }));
      expect((value.reviewMainFolderMove as jest.Mock).mock.calls[0][0]).toBe('Science');
    });

    test('an empty name or one breaking a folder rule disables Review the move, the rule shown under the field', async () => {
      inUse();
      const field = screen.getByLabelText('TV shows folder name');
      await userEvent.clear(field);
      expect(screen.getByRole('button', { name: 'Review the move' })).toBeDisabled();
      await userEvent.type(field, 'Kids');
      expect(screen.getByText('There is already a folder named __Kids.')).toBeInTheDocument();
      expect(field).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByRole('button', { name: 'Review the move' })).toBeDisabled();
    });

    test('on phones the field and Review the move take the full width', () => {
      inUse({ phone: true });
      expect(screen.getByRole('button', { name: 'Review the move' })).toHaveClass('min-h-[44px]', 'w-full');
    });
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
