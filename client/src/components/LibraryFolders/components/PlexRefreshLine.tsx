import React from 'react';
import { Link } from 'react-router-dom';
import { cn } from '../../../lib/cn';
import type { LibraryFolder } from '../../../types/tvShows';
import { useLibraryPage } from '../LibraryFoldersContext';

/** Which Plex library a download into the folder refreshes (UI 5.7.2.5); read-only, changed in Plex settings. */
export function PlexRefreshLine({ folder }: { folder: LibraryFolder }) {
  const { phone, config, plexLibraries } = useLibraryPage();
  // A library Plex no longer lists (or one listed before Plex answered) reads as its id.
  const titleOf = (id: string) => plexLibraries.find((library) => String(library.id) === id)?.title ?? `library ${id}`;
  const mapping = folder.plexMapping;
  const defaultId = config.plexYoutubeLibraryId ? String(config.plexYoutubeLibraryId) : null;
  let text = 'After downloads here, Plex refreshes nothing: no default library is set.';
  if (mapping?.choice === 'library' && mapping.libraryId) text = `After downloads here, Plex refreshes ${titleOf(mapping.libraryId)}.`;
  else if (defaultId) text = `After downloads here, Plex refreshes the default library (${titleOf(defaultId)}).`;
  return (
    <div className="text-[12.5px]">
      <span>{text}</span>{' '}
      <Link to="/settings/plex" className={cn('text-primary underline', phone && 'inline-flex min-h-[44px] items-center')}>
        Change in Plex settings
      </Link>
    </div>
  );
}
