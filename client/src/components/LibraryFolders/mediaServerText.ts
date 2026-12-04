import type { LibraryFolder, LibraryLayout } from '../../types/tvShows';
import type { LibraryCheckLibrary, LibraryCheckResponse, LibraryCheckServerReport, MediaServerType } from '../../types/libraryCheck';
import {
  CheckStatus, SERVER_NAMES, SERVER_ORDER, ServerRef, ServerStatus, folderState, holdingLibraries, isOverlapIssue, joinNames, reportFor, timeAgo,
} from '../../utils/libraryAttention';
import { LIBRARY_TYPE_NAMES, libraryTypeName } from '../shared/LibraryCheck/libraryTypes';
import { countOf, folderLabel, SEP, units } from './folderText';

/** Inspector Media servers copy (UI 5.7.2). */

export const NO_SERVERS_INTRO = "No media server is connected, so Youtarr can't check your libraries. Libraries you set up "
  + 'by hand keep working; connecting Plex, Jellyfin or Emby lets Youtarr check them.';
export const MAIN_ACTIVE_WITH_SUBFOLDERS = 'Channels save straight into the main folder, and you also use subfolders. That works while every '
  + 'folder is a Videos folder: one library on the whole downloads folder shows them all. Before a TV shows folder can be added, '
  + 'what is saved here has to move into a Videos folder. Moving it is not available yet.';

export type IntroLink = { kind: 'startTv' } | { kind: 'folder'; folder: string };

export interface IntroSpec {
  text: string;
  link?: IntroLink;
  /** Text after a folder link */
  trailing?: string;
}

function article(word: string): string {
  return /^[aeiou]/i.test(word) ? 'an' : 'a';
}

/** "Plex TV Shows and Jellyfin Shows" */
export function typesList(servers: ServerRef[], layout: LibraryLayout): string {
  return joinNames(servers.map((server) => `${server.name} ${libraryTypeName(server.serverType, layout)}`));
}

/** "a Plex Other Videos and a Jellyfin Movies" */
function typesWithArticles(servers: ServerRef[], layout: LibraryLayout): string {
  return joinNames(servers.map((server) => {
    const text = `${server.name} ${libraryTypeName(server.serverType, layout)}`;
    return `${article(text)} ${text}`;
  }));
}

const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Videos libraries pointed at the downloads folder itself, per server. */
export function wholeFolderLibraries(check: LibraryCheckResponse | null): Array<{ serverName: string; library: LibraryCheckLibrary }> {
  const main = reportFor(check, '');
  if (!main || !check) return [];
  return main.servers.flatMap((report) => report.libraries
    .filter((library) => library.relation === 'exact' && library.type === 'videos')
    .slice(0, 1)
    .map((library) => ({ serverName: check.servers.find((s) => s.serverType === report.serverType)?.name ?? report.serverType, library })));
}

function librariesPhrase(entries: Array<{ serverName: string; library: { name: string } }>): string {
  const names = new Set(entries.map((entry) => entry.library.name));
  if (names.size === 1) return entries[0].library.name;
  return joinNames(entries.map((entry) => `${entry.library.name} (${entry.serverName})`));
}

function firstTvOverlapFolder(folders: LibraryFolder[], check: LibraryCheckResponse | null): string | null {
  const tv = folders.filter((folder) => folder.layout === 'tv' && folder.name);
  const hit = tv.find((folder) => reportFor(check, folder.name)?.servers
    .some((report) => report.issues.some((issue) => isOverlapIssue(issue.code))));
  return hit ? hit.name : null;
}

export function inspectorIntro({ folder, folders, check, servers }: {
  folder: LibraryFolder; folders: LibraryFolder[]; check: LibraryCheckResponse | null; servers: ServerRef[];
}): IntroSpec | null {
  if (servers.length === 0) return { text: NO_SERVERS_INTRO };
  const state = folderState(folder);
  const tvExists = folders.some((entry) => entry.layout === 'tv');
  const label = folderLabel(folder.name, true);
  if (!folder.name) {
    const whole = wholeFolderLibraries(check);
    const count = folder.fileCount ?? 0;
    const unit = units(folder.layout);
    const subfolderActive = folders.some((entry) => entry.name && folderState(entry) === 'active');
    if (state === 'active' && !subfolderActive) {
      return { text: `Everything downloads here. ${capitalize(typesWithArticles(servers, 'videos'))} library on the downloads folder shows it.` };
    }
    if (state === 'active') return { text: MAIN_ACTIVE_WITH_SUBFOLDERS, link: { kind: 'startTv' } };
    if (whole.length > 0 && !tvExists) {
      const held = count > 0 ? ` It also shows the ${countOf(count, unit.one, unit.many)} still in the main folder.` : '';
      return { text: `${librariesPhrase(whole)} shows your whole downloads folder, including every subfolder. That works while every folder is a Videos folder.${held}` };
    }
    if (whole.length > 0) {
      const target = firstTvOverlapFolder(folders, check);
      const text = `${librariesPhrase(whole)} shows your whole downloads folder. Now that you have TV shows folders, point it at your Videos folders instead`;
      return target ? { text: `${text}: see the fix on `, link: { kind: 'folder', folder: target }, trailing: '.' } : { text: `${text}.` };
    }
    if (state === 'holdsVideos') {
      return {
        text: `No library shows the ${count > 0 ? countOf(count, unit.one, unit.many) : 'files'} still in the main folder. To watch them, `
          + 'point a library at the whole downloads folder while every folder is a Videos folder.',
      };
    }
    return { text: 'Nothing is saved in the main folder itself, so it needs no library of its own while you use subfolders.' };
  }
  // A TV shows folder needs its library before anything downloads, so it takes the TV intro below.
  if (state === 'unused' && folder.layout === 'videos') {
    return { text: `Nothing downloads here yet. Once something does, a Videos library on each server should show ${label}.` };
  }
  if (folder.layout === 'tv') {
    return { text: `TV shows folders need their own ${typesList(servers, 'tv')} library, pointed at ${label} itself. A library on a parent folder doesn't count on Jellyfin and Emby.` };
  }
  const report = reportFor(check, folder.name);
  const holding = (report?.servers ?? []).filter((entry) => entry.status === 'ok' || entry.status === 'warning');
  const throughWhole = holding.length > 0 && holding.every((entry) => {
    const holders = holdingLibraries(entry);
    return holders.length > 0 && holders.every((library) => library.relation === 'covers');
  });
  if (throughWhole) {
    const entries = holding.map((entry) => ({
      serverName: check?.servers.find((s) => s.serverType === entry.serverType)?.name ?? entry.serverType,
      library: holdingLibraries(entry)[0],
    }));
    return { text: `Shown by ${librariesPhrase(entries)}, which is pointed at the whole downloads folder.` };
  }
  return null;
}

export function libraryTypeLabel(serverType: MediaServerType, type: LibraryCheckLibrary['type']): string {
  switch (type) {
    case 'tv': return LIBRARY_TYPE_NAMES[serverType].tv;
    case 'videos': return serverType === 'plex' ? 'Movies or Other Videos' : 'Movies';
    case 'mixed': return 'Mixed';
    case 'music': return 'Music';
    default: return 'Other';
  }
}

/** The card header's library list: the library name, its type and "whole downloads folder", joined with the separator. */
export function holdersText(serverType: MediaServerType, report: LibraryCheckServerReport): string {
  return holdingLibraries(report)
    .map((library) => [library.name, libraryTypeLabel(serverType, library.type), library.relation === 'covers' ? 'whole downloads folder' : null]
      .filter(Boolean).join(SEP))
    .join(', ');
}

export function statusDescription(status: ServerStatus): string {
  if (status.display !== 'ok' || !status.report) return `${status.name}: ${status.word}${status.word.endsWith('.') ? '' : '.'}`;
  const holder = holdingLibraries(status.report)[0];
  if (!holder) return `${status.name}: OK.`;
  return holder.relation === 'covers'
    ? `${status.name}: OK, shown by ${holder.name} through the whole downloads folder.`
    : `${status.name}: OK, ${holder.name}.`;
}

const OVERLAP_EDIT_STEPS: Record<MediaServerType, (libraryName: string, location: string) => string> = {
  plex: (libraryName, location) => `In Plex: Settings > Manage > Libraries, ${libraryName} > Edit Library > Add folders. Remove ${location}.`,
  jellyfin: (libraryName, location) => `In Jellyfin: Dashboard > Libraries, ${libraryName} > Manage library. Under Folders, remove ${location}.`,
  emby: (libraryName, location) => `In Emby: Settings > Library, ${libraryName} > Edit. Under Folders, remove ${location}.`,
};

/** The overlap fix's first step: where the library's folders are edited on this server, and which folder goes. */
export function overlapEditStep(serverType: MediaServerType, libraryName: string, location: string): string {
  return OVERLAP_EDIT_STEPS[serverType](libraryName, location);
}

/** What a fine, checking or unchecked server says about a folder, and the retry it offers. */
export function serverLineText(status: ServerStatus, folder: LibraryFolder, checkFailed: boolean): { text: string; action: string | null } {
  if (status.display === 'checking') return { text: 'Checking...', action: null };
  if (status.display === 'fine') {
    return {
      text: folderState(folder) === 'emptyMain'
        ? "Not in a library, and doesn't need one while you use subfolders."
        : 'Not in a library. Fine while nothing downloads here.',
      action: null,
    };
  }
  if (status.report?.status === 'unreachable') return { text: "Couldn't be reached, so this folder wasn't checked.", action: 'Check again' };
  if (checkFailed) return { text: 'Not checked. The library check failed.', action: 'Try again' };
  return { text: 'Not checked yet.', action: 'Check again' };
}

export function noLibraryLine(server: ServerRef, folder: LibraryFolder): string {
  return `No ${server.name} ${libraryTypeName(server.serverType, folder.layout)} library holds ${folderLabel(folder.name, true)}.`;
}

export function footerNote(folder: LibraryFolder, servers: ServerRef[]): string {
  const missing = SERVER_ORDER.filter((type) => !servers.some((server) => server.serverType === type)).map((type) => SERVER_NAMES[type]);
  const parts: string[] = [];
  if (missing.length > 0) parts.push(`${joinNames(missing)} ${missing.length === 1 ? "isn't" : "aren't"} connected.`);
  if (!folder.name) parts.push("Kodi isn't checked.");
  else if (folder.layout === 'tv') parts.push(`Kodi isn't checked: add __${folder.name} as a TV shows source set to Local information only.`);
  else parts.push(`Kodi isn't checked: add __${folder.name} as a Movies source.`);
  return parts.join(' ');
}

/** The check status line (UI 4.6); a partial check never reads as full success. */
export function checkStatusText(status: CheckStatus, servers: ServerRef[], now: number, timeZone: string | null): string {
  if (status.kind === 'none' || servers.length === 0) return 'No media server connected.';
  if (status.running) return `Checking ${joinNames(servers.map((server) => server.name))}...`;
  const when = status.lastCheckedAt !== null ? timeAgo(status.lastCheckedAt, now, timeZone) : null;
  switch (status.kind) {
    case 'full':
      return `Checked ${joinNames(status.checked)}${when ? ` ${when}` : ''}`;
    case 'partial':
      return [`Checked ${joinNames(status.checked)}${when ? ` ${when}` : ''}.`,
        ...status.unreachable.map((server) => `${server.name} couldn't be reached.`)].join(' ');
    case 'unreachable':
      return `Not checked: ${joinNames(status.unreachable.map((server) => server.name), 'or')} couldn't be reached.`;
    case 'failed':
      return status.hasEarlierResults && when ? `Last checked ${when}. The latest check failed.` : 'Not checked';
    default:
      return 'Not checked';
  }
}
