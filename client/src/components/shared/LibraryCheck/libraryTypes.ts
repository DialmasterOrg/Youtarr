import type { LibraryLayout } from '../../../types/tvShows';
import type { LibraryCheckLibrary, MediaServerType } from '../../../types/libraryCheck';

/** Library type names and the setup guide per server and folder type, shared by the Library folders page, Add folder and Channel Settings. */

export type SetupServer = MediaServerType | 'kodi';

export const SETUP_SERVER_NAMES: Record<SetupServer, string> = { plex: 'Plex', jellyfin: 'Jellyfin', emby: 'Emby', kodi: 'Kodi' };

export const LIBRARY_TYPE_NAMES: Record<SetupServer, Record<LibraryLayout, string>> = {
  plex: { videos: 'Other Videos', tv: 'TV Shows' },
  jellyfin: { videos: 'Movies', tv: 'Shows' },
  emby: { videos: 'Movies', tv: 'TV shows' },
  kodi: { videos: 'Movies source', tv: 'TV shows source' },
};

/** The library type text when no server is connected. */
export const GENERIC_LIBRARY_TYPES: Record<LibraryLayout, string> = {
  videos: 'Plex Other Videos, Jellyfin or Emby Movies, Kodi Movies source',
  tv: 'Plex TV Shows, Jellyfin Shows, Emby TV shows, Kodi TV shows source',
};

export function libraryTypeName(server: SetupServer, layout: LibraryLayout): string {
  return LIBRARY_TYPE_NAMES[server][layout];
}

/** A library's type as the check reports it, in the server's words. */
export function libraryTypeLabel(serverType: MediaServerType, type: LibraryCheckLibrary['type']): string {
  switch (type) {
    case 'tv': return LIBRARY_TYPE_NAMES[serverType].tv;
    case 'videos': return serverType === 'plex' ? 'Movies or Other Videos' : 'Movies';
    case 'mixed': return 'Mixed';
    case 'music': return 'Music';
    default: return 'Other';
  }
}

const GUIDE_BASE_URL = 'https://dialmasterorg.github.io/Youtarr/docs/media-servers';

/** The docs site's TV shows section for a server. */
export function guideLink(server: SetupServer): { href: string; text: string } {
  return { href: `${GUIDE_BASE_URL}/${server}/#tv-shows`, text: `Full ${SETUP_SERVER_NAMES[server]} guide` };
}

/** "Plex Other Videos" */
export function serverLibraryType(server: SetupServer, layout: LibraryLayout): string {
  return `${SETUP_SERVER_NAMES[server]} ${libraryTypeName(server, layout)}`;
}

/** A folder's path under a server's downloads folder, keeping the server's separator. */
export function joinServerPath(base: string, folder: string): string {
  const separator = base.includes('\\') && !base.includes('/') ? '\\' : '/';
  const trimmed = base.length > 1 ? base.replace(/[\\/]+$/, '') : base;
  if (!folder) return trimmed;
  return trimmed.endsWith(separator) ? `${trimmed}__${folder}` : `${trimmed}${separator}__${folder}`;
}

export interface ServerPath {
  text: string;
  /** A real path (copy button), not a description */
  copyable: boolean;
}

export function folderServerPath(folder: string, downloadsPath: string | null | undefined, serverName: string): ServerPath {
  if (downloadsPath) return { text: joinServerPath(downloadsPath, folder), copyable: true };
  return {
    text: folder ? `__${folder} in your downloads folder, as ${serverName} sees it` : `Your downloads folder, as ${serverName} sees it`,
    copyable: false,
  };
}

/** With no server to ask: the folder under Youtarr's own downloads path, else the description of where it is. */
export function ownFolderPath(folder: string, ownBase: string, server: SetupServer): ServerPath {
  return ownBase ? { text: joinServerPath(ownBase, folder), copyable: true } : folderServerPath(folder, null, SETUP_SERVER_NAMES[server]);
}

export interface SetupRow {
  key: string;
  value: string;
  /** The folder row: the value is the path, shown with a copy button when it is real */
  isPath?: boolean;
}

export interface SetupGuide {
  title: string;
  rows: SetupRow[];
  /** What to leave at its default, or null */
  closing: string | null;
}

const SETUP_TITLES: Record<SetupServer, string> = {
  plex: 'In Plex: Settings > Manage > Libraries > Add Library',
  jellyfin: 'In Jellyfin: Dashboard > Libraries > Add Media Library',
  emby: 'In Emby: Settings > Library > New Library',
  kodi: 'In Kodi: add a video source',
};

const PLEX_TV_CLOSING = 'Everything else keeps its default, including Use original titles. '
  + 'If your Plex shows a Scanner choice, pick Plex TV Series.';
const PLEX_SEASON_TITLES_VALUE = 'On, if you name seasons of a show in Youtarr (off is the default; '
  + 'needs the Plex NFO Series agent)';
const JELLYFIN_TV_CLOSING = 'Screen Grabber and Embedded Image Extractor can stay on. Everything else keeps its default.';
const EMBY_TV_CLOSING = 'Image Capture can stay on. Everything else keeps its default.';

export function setupGuide(server: SetupServer, layout: LibraryLayout, path: ServerPath): SetupGuide {
  const folderKey = server === 'kodi' ? 'Folder' : `Folder (as ${SETUP_SERVER_NAMES[server]} sees it)`;
  const folder: SetupRow = { key: folderKey, value: path.text, isPath: true };
  const row = (key: string, value: string): SetupRow => ({ key, value });
  const guide = (rows: SetupRow[], closing: string | null = null): SetupGuide => ({ title: SETUP_TITLES[server], rows, closing });
  switch (`${server}:${layout}`) {
    case 'plex:tv':
      return guide([row('Library type', 'TV Shows'), folder,
        row('Agent (Advanced tab)', 'Plex NFO Series (or Plex Personal Media)'),
        row('Use local assets', 'On (the default)'), row('Use season titles', PLEX_SEASON_TITLES_VALUE)], PLEX_TV_CLOSING);
    case 'plex:videos':
      return guide([row('Library type', 'Other Videos'), folder, row('Agent (Advanced tab)', 'Plex Personal Media')]);
    case 'jellyfin:tv':
      return guide([row('Content type', 'Shows'), folder, row('Metadata savers', 'Nfo off (the default)'),
        row('Metadata downloaders', 'All off, for every type listed'),
        row('Image fetchers', 'TheMovieDb and The Open Movie Database off')], JELLYFIN_TV_CLOSING);
    case 'jellyfin:videos':
      return guide([row('Content type', 'Movies'), folder, row('Metadata downloaders', 'All off'),
        row('Image fetchers', 'TheMovieDb and The Open Movie Database off')]);
    case 'emby:tv':
      return guide([row('Content type', 'TV shows'), folder, row('Metadata Readers', 'Nfo on (the default)'),
        row('Metadata Savers', 'Nfo off (the default)'), row('Metadata Downloaders', 'All off, for every type listed'),
        row('Image Fetchers', 'TheTVDB, FanArt, TheMovieDb and The Open Movie Database off')], EMBY_TV_CLOSING);
    case 'emby:videos':
      return guide([row('Content type', 'Movies'), folder, row('Metadata Downloaders', 'All off')]);
    case 'kodi:tv':
      return guide([row('Source type', 'TV shows'), folder, row('Information provider', 'Local information only')]);
    default:
      return guide([row('Source type', 'Movies'), folder]);
  }
}
