import React from 'react';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FolderInspector } from '../FolderInspector';
import { folder, inPage, makePageValue, renderInPage } from '../../__tests__/renderPage';
import { useLibraryFolderDetail } from '../../hooks/useLibraryFolderDetail';
import type { ReorganizeRun } from '../../../../types/reorganize';

const lastMainFolderRun: ReorganizeRun = {
  id: 12, kind: 'mainFolder', scope: '', label: 'the main folder', status: 'completed', total: 2, moved: 2, failed: 0, error: null,
  startedAt: null, finishedAt: null, failures: [], failuresOmitted: 0, detail: { target: 'Videos', tvFolder: 'TV Shows', tvFolderCreated: true },
};
const withLastMove = () => makePageValue({ summary: { activeRun: null, lastMainFolderRun, watchState: [] } });

jest.mock('../../hooks/useLibraryFolderDetail', () => ({ useLibraryFolderDetail: jest.fn() }));
jest.mock('../MediaServersSection', () => ({ MediaServersSection: () => {
  const React = require('react');
  return React.createElement('p', null, 'media servers');
} }));
jest.mock('../LayoutSection', () => ({ LayoutSection: () => {
  const React = require('react');
  return React.createElement('p', null, 'layout section');
} }));
jest.mock('../DownloadsHereSection', () => ({ DownloadsHereSection: ({ detail }: { detail: { channels: Array<{ name: string }> } | null }) => {
  const React = require('react');
  return React.createElement('p', null, `downloads here${detail ? `: ${detail.channels.map((channel) => channel.name).join(', ')}` : ''}`);
} }));

describe('FolderInspector', () => {
  beforeEach(() => (useLibraryFolderDetail as jest.Mock).mockReturnValue({ detail: null }));

  test('renders the sections in order and loads the detail', () => {
    renderInPage(<FolderInspector folder={folder('Kids')} />);
    expect(screen.getByRole('heading', { name: '__Kids' })).toBeInTheDocument();
    expect(screen.getByText('media servers')).toBeInTheDocument();
    expect(useLibraryFolderDetail).toHaveBeenCalledWith('token', 'Kids');
  });

  test('puts the servers first, then what downloads here, then the type', () => {
    const { container } = renderInPage(<FolderInspector folder={folder('Kids')} />);
    const text = container.textContent ?? '';
    expect(text.indexOf('media servers')).toBeLessThan(text.indexOf('downloads here'));
    expect(text.indexOf('downloads here')).toBeLessThan(text.indexOf('layout section'));
  });

  test('leaves Delete to the header menu', () => {
    renderInPage(<FolderInspector folder={folder('Kids')} />);
    expect(screen.queryByRole('button', { name: 'Delete folder' })).not.toBeInTheDocument();
  });

  test('the main folder takes the page\'s main folder detail instead of loading it again', () => {
    const value = makePageValue({ mainDetail: {
      name: '', layout: 'videos', channels: [{ channelId: 'UC1', name: 'Blippi', videoCount: 3 }],
      followers: { count: 0, sample: [] }, playlists: [], example: null, deletion: null,
    } });
    renderInPage(<FolderInspector folder={folder('', { isDefault: true })} />, { value });
    expect(screen.getByText('downloads here: Blippi')).toBeInTheDocument();
    expect(useLibraryFolderDetail).toHaveBeenCalledWith('token', null);
  });

  test('the main folder links its last move, which opens that move', async () => {
    const value = withLastMove();
    renderInPage(<FolderInspector folder={folder('', { isDefault: true })} />, { value });

    await userEvent.click(screen.getByRole('button', { name: 'View the last move' }));

    expect(value.openRun).toHaveBeenCalledWith(12);
  });

  test('the main folder has no link before any main folder move', () => {
    renderInPage(<FolderInspector folder={folder('', { isDefault: true })} />,
      { value: makePageValue({ summary: { activeRun: null, lastMainFolderRun: null, watchState: [] } }) });
    expect(screen.queryByRole('button', { name: 'View the last move' })).not.toBeInTheDocument();
  });

  describe('the main folder notice', () => {
    const NOTICE = 'Videos are saved directly in the downloads folder';

    test('shows on the main folder while it is in use, under the header and above the servers', () => {
      const main = folder('', { channels: 2 });
      const { container } = renderInPage(<FolderInspector folder={main} />, { value: makePageValue({ folders: [main, folder('Kids')] }) });
      expect(screen.getByRole('region', { name: NOTICE })).toBeInTheDocument();
      const text = container.textContent ?? '';
      expect(text.indexOf('Main folder')).toBeLessThan(text.indexOf(NOTICE));
      expect(text.indexOf(NOTICE)).toBeLessThan(text.indexOf('media servers'));
    });

    test('is absent while the main folder is empty', () => {
      const main = folder('');
      renderInPage(<FolderInspector folder={main} />, { value: makePageValue({ folders: [main, folder('Kids', { isDefault: true, channels: 1 })] }) });
      expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    });

    test('after a move from the notice that emptied the main folder, closing the move dialog focuses the panel heading', async () => {
      const used = folder('', { channels: 2 });
      const value = makePageValue({ folders: [used, folder('Kids')] });
      const { rerender } = renderInPage(<FolderInspector folder={used} />, { value });
      await userEvent.click(screen.getByRole('button', { name: 'Move into a Videos folder' }));
      const [, options] = (value.reviewMainFolderMove as jest.Mock).mock.calls[0];

      const emptied = folder('');
      rerender(inPage(<FolderInspector folder={emptied} />, { ...value, folders: [emptied, folder('Kids', { isDefault: true, channels: 2 })] }));
      expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
      act(() => options.onCloseAutoFocus(new Event('close', { cancelable: true })));

      expect(screen.getByRole('heading', { name: 'Main folder' })).toHaveFocus();
    });

    test('is never on a subfolder, even while the main folder is in use', () => {
      renderInPage(<FolderInspector folder={folder('Kids')} />, { value: makePageValue({ folders: [folder('', { isDefault: true }), folder('Kids')] }) });
      expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    });
  });

  test('a subfolder never links the main folder move', () => {
    renderInPage(<FolderInspector folder={folder('Kids')} />, { value: withLastMove() });
    expect(screen.queryByRole('button', { name: 'View the last move' })).not.toBeInTheDocument();
  });

  test('takes focus after an attention jump and clears the target', () => {
    const value = makePageValue({ focusTarget: { folder: 'kids' } });
    renderInPage(<FolderInspector folder={folder('Kids')} />, { value });
    expect(screen.getByRole('heading', { name: '__Kids' })).toHaveFocus();
    expect(value.clearFocusTarget).toHaveBeenCalled();
  });

  test('an attention jump to a server focuses the heading without scrolling and scrolls the card', () => {
    const card = document.createElement('div');
    card.id = 'server-card-plex';
    card.scrollIntoView = jest.fn();
    document.body.appendChild(card);
    const focusSpy = jest.spyOn(HTMLElement.prototype, 'focus');
    const value = makePageValue({ focusTarget: { folder: 'kids', serverType: 'plex' } });
    renderInPage(<FolderInspector folder={folder('Kids')} />, { value });
    expect(card.scrollIntoView).toHaveBeenCalled();
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
    expect(screen.getByRole('heading', { name: '__Kids' })).toHaveFocus();
    expect(value.clearFocusTarget).toHaveBeenCalled();
    focusSpy.mockRestore();
    card.remove();
  });
});
