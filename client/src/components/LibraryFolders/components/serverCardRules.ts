import type { LibraryFolder } from '../../../types/tvShows';
import { ServerStatus, folderState, listedIssues, needsLibrary } from '../../../utils/libraryAttention';

/** A server without a report, or one that is fine, unchecked or checking, shows as one line instead of a card. */
export function rendersAsLine(status: ServerStatus): boolean {
  return !status.report || status.display === 'fine' || status.display === 'unchecked' || status.display === 'checking';
}

/** A server with nothing to fix takes one line in the inspector's server box; problems keep a card. */
export function rendersAsRow(status: ServerStatus): boolean {
  if (rendersAsLine(status)) return true;
  return status.display === 'ok' && status.report !== null && listedIssues(status.report).length === 0;
}

/**
 * Whether to show the setup for a new library on this folder. Never the main folder while a TV shows folder exists: a
 * library on the whole downloads folder leaves Jellyfin and Emby TV libraries empty and makes Plex show episodes twice.
 */
export function offersSetup(folder: LibraryFolder, folders: LibraryFolder[]): boolean {
  return Boolean(folder.name) || !folders.some((entry) => entry.layout === 'tv');
}

/** A Videos folder added from the page exists on disk only after its first download; the main folder always exists. */
export function notOnDiskYet(folder: LibraryFolder): boolean {
  return Boolean(folder.name) && folder.layout === 'videos' && !folder.hasFiles && folder.fileCount === 0;
}

/** The Plex refresh line belongs to folders that need a library, or that already have a mapping entry. */
export function showsPlexControl(folder: LibraryFolder): boolean {
  return needsLibrary(folderState(folder)) || (folder.plexMapping?.choice ?? 'none') !== 'none';
}
