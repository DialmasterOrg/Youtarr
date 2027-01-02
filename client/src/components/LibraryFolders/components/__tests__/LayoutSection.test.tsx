import React from 'react';
import { screen, within } from '@testing-library/react';
import { LayoutSection } from '../LayoutSection';
import { folder, renderInPage } from '../../__tests__/renderPage';
import type { LibraryFolderDetail } from '../../../../types/tvShows';

const TYPE_FIXED = "A folder's type is set when it is created and cannot be changed. "
  + 'To save a channel as a TV show, switch it in Channel Settings > TV Show.';
const tvDetail: LibraryFolderDetail = {
  name: 'TV', layout: 'tv', channels: [], followers: { count: 0, sample: [] }, playlists: [], deletion: null,
  example: {
    channelName: 'Show', title: 'T', youtubeId: 'abcdefghijk',
    relativePath: 'Show (2019)/Season 2026/S2026E10061600 - T [abcdefghijk].mp4',
    episode: { showName: 'Show', season: 2026, episode: 10061600, code: 'S2026E10061600' },
  },
};

describe('LayoutSection', () => {
  test('a Videos folder: the Type heading and its type line', () => {
    renderInPage(<LayoutSection folder={folder('Kids', { channels: 1 })} detail={null} />);
    expect(screen.getByRole('heading', { name: 'Type' })).toBeInTheDocument();
    expect(screen.getByText('Videos folder')).toBeInTheDocument();
  });

  test('a TV shows folder: its type line', () => {
    renderInPage(<LayoutSection folder={folder('TV', { layout: 'tv', channels: 1 })} detail={tvDetail} />);
    expect(screen.getByText('TV shows folder')).toBeInTheDocument();
  });

  test('draws the tree from the example\'s path', () => {
    renderInPage(<LayoutSection folder={folder('TV', { layout: 'tv', channels: 1 })} detail={tvDetail} />);
    const tree = screen.getByRole('list', { name: 'Example file structure' });
    expect(within(tree).getByText(/Show \(2019\)\/$/)).toBeInTheDocument();
    expect(within(tree).getByText(/S2026E10061600 - T \[abcdefghijk\]\.mp4/)).toBeInTheDocument();
    expect(screen.getByText('Shows up as the show Show, Season 2026, episode 10061600.')).toBeInTheDocument();
  });

  test('says the type cannot be changed and where a channel becomes a TV show', () => {
    renderInPage(<LayoutSection folder={folder('Kids', { channels: 1 })} detail={null} />);
    expect(screen.getByText(TYPE_FIXED)).toBeInTheDocument();
  });

  test.each([
    ['in use', { isDefault: true }],
    ['empty', {}],
  ])('the main folder, %s, says it holds regular videos only instead of the generic text', (_label, extra) => {
    renderInPage(<LayoutSection folder={folder('', extra)} detail={null} />);
    expect(screen.getByText('The main folder is the downloads folder itself and holds regular videos only. '
      + 'A TV shows folder cannot be added while videos are saved here.')).toBeInTheDocument();
    expect(screen.queryByText(TYPE_FIXED)).not.toBeInTheDocument();
  });

  test('offers no way to change the type', () => {
    renderInPage(<LayoutSection folder={folder('TV', { layout: 'tv', channels: 1 })} detail={tvDetail} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });
});
