import React from 'react';
import { screen } from '@testing-library/react';
import { LayoutPreviewTree } from '../LayoutPreviewTree';
import { folder, makePageValue, renderInPage } from '../../__tests__/renderPage';

describe('LayoutPreviewTree', () => {
  test('labels the tree as an example and links the template for Videos', () => {
    renderInPage(<LayoutPreviewTree folder={folder('Kids')} example={null} />);
    expect(screen.getByText('Example structure, with Channel Name')).toBeInTheDocument();
    expect(screen.queryByText('Example structure.')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Filename template: Settings > Core' })).toHaveAttribute('href', '/settings/core#naming');
  });

  test('gives the template link a 44px target on phones', () => {
    renderInPage(<LayoutPreviewTree folder={folder('Kids')} example={null} />, { value: makePageValue({ phone: true }) });
    expect(screen.getByRole('link', { name: 'Filename template: Settings > Core' })).toHaveClass('inline-flex', 'min-h-[44px]', 'items-center');
  });

  test('long file names scroll inside the tree instead of widening the panel', () => {
    renderInPage(<LayoutPreviewTree folder={folder('Kids')} example={null} />);
    expect(screen.getByRole('list', { name: 'Example file structure' })).toHaveClass('overflow-x-auto');
  });

  test('a TV shows folder\'s real episode reads as its show, season and episode, with no template link', () => {
    renderInPage(<LayoutPreviewTree folder={folder('TV', { layout: 'tv' })} example={{
      channelName: 'Blippi', title: 'Fire Trucks', youtubeId: 'abcDEF12345',
      relativePath: 'Blippi/Season 2026/S2026E09281530 - Fire Trucks [abcDEF12345].mp4',
      episode: { showName: 'Blippi', season: 2026, episode: 9281530, code: 'S2026E09281530' },
    }} />);
    expect(screen.getByText('Shows up as the show Blippi, Season 2026, episode 9281530.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Filename template: Settings > Core' })).not.toBeInTheDocument();
  });

  test('follows the skip-video-folder setting for the sample', () => {
    const value = makePageValue({ config: { ...makePageValue().config, defaultSkipVideoFolder: true } });
    renderInPage(<LayoutPreviewTree folder={folder('Kids')} example={null} />, { value });
    expect(screen.queryByText(/Channel Name - Video Title - aBcD3fGh1jK\//)).not.toBeInTheDocument();
    expect(screen.getByText(/Channel Name - Video Title \[aBcD3fGh1jK\]\.mp4/)).toBeInTheDocument();
  });
});
