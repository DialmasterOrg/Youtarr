import React from 'react';
import { screen } from '@testing-library/react';
import { PlexRefreshLine } from '../PlexRefreshLine';
import { folder, makePageValue, renderInPage } from '../../__tests__/renderPage';

const libraries = [{ id: '7', title: 'YouTube' }, { id: '41', title: 'YouTube TV' }];
const withDefault = (plexYoutubeLibraryId: string) => makePageValue({
  config: { ...makePageValue().config, plexYoutubeLibraryId }, plexLibraries: libraries,
});

describe('PlexRefreshLine', () => {
  test('a folder with its own library names it', () => {
    renderInPage(<PlexRefreshLine folder={folder('TV', { layout: 'tv', plexMapping: { choice: 'library', libraryId: '41' } })} />,
      { value: withDefault('7') });
    expect(screen.getByText('After downloads here, Plex refreshes YouTube TV.')).toBeInTheDocument();
  });

  test('a folder without its own library refreshes the default library', () => {
    renderInPage(<PlexRefreshLine folder={folder('Kids', { channels: 1 })} />, { value: withDefault('7') });
    expect(screen.getByText('After downloads here, Plex refreshes the default library (YouTube).')).toBeInTheDocument();
  });

  test('a folder set to the default by choice refreshes the default library', () => {
    renderInPage(<PlexRefreshLine folder={folder('Kids', { channels: 1, plexMapping: { choice: 'default', libraryId: null } })} />,
      { value: withDefault('7') });
    expect(screen.getByText('After downloads here, Plex refreshes the default library (YouTube).')).toBeInTheDocument();
  });

  test('without a default library nothing refreshes', () => {
    renderInPage(<PlexRefreshLine folder={folder('Kids', { channels: 1 })} />, { value: withDefault('') });
    expect(screen.getByText('After downloads here, Plex refreshes nothing: no default library is set.')).toBeInTheDocument();
  });

  test('a mapped library Plex no longer lists reads as its id', () => {
    renderInPage(<PlexRefreshLine folder={folder('TV', { layout: 'tv', plexMapping: { choice: 'library', libraryId: '99' } })} />,
      { value: withDefault('7') });
    expect(screen.getByText('After downloads here, Plex refreshes library 99.')).toBeInTheDocument();
  });

  test('a default library Plex does not list reads as its id', () => {
    renderInPage(<PlexRefreshLine folder={folder('Kids', { channels: 1 })} />,
      { value: makePageValue({ config: { ...makePageValue().config, plexYoutubeLibraryId: '12' } }) });
    expect(screen.getByText('After downloads here, Plex refreshes the default library (library 12).')).toBeInTheDocument();
  });

  test('links to Plex settings, where the setting changes', () => {
    renderInPage(<PlexRefreshLine folder={folder('Kids', { channels: 1 })} />, { value: withDefault('7') });
    expect(screen.getByRole('link', { name: 'Change in Plex settings' })).toHaveAttribute('href', '/settings/plex');
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  test('gives the link a 44px target on phones', () => {
    renderInPage(<PlexRefreshLine folder={folder('Kids', { channels: 1 })} />, { value: makePageValue({ phone: true }) });
    expect(screen.getByRole('link', { name: 'Change in Plex settings' })).toHaveClass('inline-flex', 'min-h-[44px]', 'items-center');
  });
});
