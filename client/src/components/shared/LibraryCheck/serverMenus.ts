import type { MediaServerType } from '../../../types/libraryCheck';
import { SERVER_NAMES } from '../../../utils/libraryAttention';

/** Media server menu names for editing and scanning a library (verified in phase 3; the scan steps come from docs/media-servers). */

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
  plex: 'hover over the library, open More Actions and choose Scan Library Files',
  jellyfin: 'open the library card menu and choose Scan library',
  emby: 'right-click the library card and choose Scan Library Files',
};

/** The overlap fix's first step: where the library's folders are edited on this server, and which folder goes. */
export function overlapEditStep(serverType: MediaServerType, libraryName: string, location: string): string {
  const menu = `In ${SERVER_NAMES[serverType]}: ${LIBRARY_LIST_MENUS[serverType]}, ${libraryName} > ${LIBRARY_EDIT_CONTROLS[serverType]}.`;
  return serverType === 'plex' ? `${menu} Remove ${location}.` : `${menu} Under Folders, remove ${location}.`;
}
