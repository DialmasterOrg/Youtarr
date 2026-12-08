import type { MediaServerType } from '../../../types/libraryCheck';
import { SERVER_NAMES } from '../../../utils/libraryAttention';

/** Media server menu names for editing and scanning a library, each checked in the servers' own web UIs (Plex 1.43, Jellyfin 12.1, Emby 4.10). */

/** Where each server lists its libraries. */
export const LIBRARY_LIST_MENUS: Record<MediaServerType, string> = {
  plex: 'Settings > Manage > Libraries',
  jellyfin: 'Dashboard > Libraries',
  emby: 'Settings > Library',
};

/** The control that opens a library's folders, after the library's name in that list. */
export const LIBRARY_EDIT_CONTROLS: Record<MediaServerType, string> = {
  plex: 'Edit Library > Add folders',
  jellyfin: 'Manage library',
  emby: 'Edit',
};

/** How to have a server scan a library by hand. */
export const SCAN_STEPS: Record<MediaServerType, string> = {
  plex: 'hover over the library, open Actions (the three dots) and choose Scan Library Files',
  jellyfin: "go to Dashboard > Libraries, open the library's menu (the three dots) and choose Scan library",
  emby: 'right-click the library card and choose Scan Library Files',
};

const editMenu = (serverType: MediaServerType, libraryName: string): string =>
  `In ${SERVER_NAMES[serverType]}: ${LIBRARY_LIST_MENUS[serverType]}, ${libraryName} > ${LIBRARY_EDIT_CONTROLS[serverType]}.`;

/** The overlap fix's step when no Videos folder is to be added: where the library's folders are edited on this server, and which folder goes. */
export function overlapEditStep(serverType: MediaServerType, libraryName: string, location: string): string {
  const menu = editMenu(serverType, libraryName);
  return serverType === 'plex' ? `${menu} Remove ${location}.` : `${menu} Under Folders, remove ${location}.`;
}

/**
 * The overlap fix's first step when there are Videos folders to add; the folders follow it. They are added before
 * the old folder is removed (overlapRemoveStep): a scan in between would find no folder holding the videos.
 */
export function overlapAddStep(serverType: MediaServerType, libraryName: string): string {
  const menu = editMenu(serverType, libraryName);
  return serverType === 'plex' ? `${menu} Add your Videos folders:` : `${menu} Under Folders, add your Videos folders:`;
}

export function overlapRemoveStep(location: string): string {
  return `Then remove ${location} in the same place.`;
}
