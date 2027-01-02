import type { LibraryFolder, LibraryLayout } from '../../types/tvShows';
import { folderState } from '../../utils/libraryAttention';

/** Labels, plurals and the sentences built from a folder's usage (UI 5.6.1, 5.7.3, 5.7.5, 7.3). */

export const SEP = ' - ';

export function formatCount(count: number): string {
  return count.toLocaleString('en-US');
}

export function countOf(count: number, one: string, many: string): string {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}

/** "2 shows" for a TV channel's active title shows; nothing for none. */
export function showsCount(count: number): string | null {
  return count > 0 ? countOf(count, 'show', 'shows') : null;
}

export function joinList(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

export function units(layout: LibraryLayout): { one: string; many: string } {
  return layout === 'tv' ? { one: 'episode', many: 'episodes' } : { one: 'video', many: 'videos' };
}

export function layoutName(layout: LibraryLayout): string {
  return layout === 'tv' ? 'TV shows' : 'Videos';
}

export function otherLayout(layout: LibraryLayout): LibraryLayout {
  return layout === 'tv' ? 'videos' : 'tv';
}

/** "__Kids"; the main folder is "Main folder" alone or at a sentence start, "the main folder" mid-sentence. */
export function folderLabel(name: string, midSentence = false): string {
  if (name) return `__${name}`;
  return midSentence ? 'the main folder' : 'Main folder';
}

export function filesSummary(folder: LibraryFolder): string | null {
  const count = folder.fileCount ?? 0;
  if (count > 0) {
    const unit = units(folder.layout);
    return `${countOf(count, unit.one, unit.many)} on disk`;
  }
  return folder.hasFiles ? "Holds files Youtarr doesn't track" : null;
}

function channelsSummary(folder: LibraryFolder): string | null {
  const chosen = folder.channelsChosen ?? 0;
  const following = folder.channelsFollowing ?? 0;
  if (folder.isDefault && following > 0) {
    const follow = `${formatCount(following)} ${following === 1 ? 'follows' : 'follow'} the default`;
    return chosen > 0 ? `${formatCount(chosen)} chose this folder, ${follow}` : follow;
  }
  return folder.channels > 0 ? countOf(folder.channels, 'channel', 'channels') : null;
}

export function rowSummary(folder: LibraryFolder): string {
  const state = folderState(folder);
  if (state === 'emptyMain') return `Nothing saved here${SEP}Downloads go to subfolders`;
  if (state === 'unused') return unusedSummary(folder);
  const files = filesSummary(folder);
  if (state === 'holdsVideos') return ['Nothing downloads here now', files].filter(Boolean).join(SEP);
  const parts = [
    channelsSummary(folder),
    (folder.playlists ?? 0) > 0 ? countOf(folder.playlists ?? 0, 'playlist', 'playlists') : null,
    files,
  ].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(SEP) : 'Nothing downloaded yet';
}

export function unusedSummary(folder: LibraryFolder): string {
  return [`Unused${SEP}Empty`, deleteReasons(folder)[0]].filter(Boolean).join(SEP);
}

const blockerCount = (folder: LibraryFolder, code: string): number => (
  folder.deleteBlockers?.find((blocker) => blocker.code === code)?.count ?? 0
);
const hasBlocker = (folder: LibraryFolder, code: string): boolean => Boolean(folder.deleteBlockers?.some((b) => b.code === code));

/** Every reason delete is refused, in guard order (UI 5.7.5). */
export function deleteReasons(folder: LibraryFolder): string[] {
  const reasons: string[] = [];
  const channels = blockerCount(folder, 'channels');
  if (channels > 0) reasons.push(`${channels === 1 ? '1 channel downloads' : `${formatCount(channels)} channels download`} here`);
  const playlists = blockerCount(folder, 'playlists');
  if (playlists > 0) reasons.push(`${playlists === 1 ? '1 playlist saves' : `${formatCount(playlists)} playlists save`} here`);
  if (hasBlocker(folder, 'default')) reasons.push("it's the default folder");
  if (hasBlocker(folder, 'newChannels')) reasons.push('new channels start in it');
  if (hasBlocker(folder, 'files')) {
    const count = blockerCount(folder, 'files');
    const unit = units(folder.layout);
    reasons.push(count > 0 ? `it holds ${countOf(count, `downloaded ${unit.one}`, `downloaded ${unit.many}`)}` : 'it still holds files on disk');
  }
  return reasons;
}
