import type { LibraryLayout } from '../../../types/tvShows';

const PLEX_AGENT_HINT = (libraryName: string) => `In Plex: Edit Library on ${libraryName}, then Advanced, then Agent.`;

function libraryEditHint(serverName: string, libraryName: string): string {
  return serverName === 'Emby'
    ? `In Emby: Settings > Library, ${libraryName} > Edit, then`
    : `In ${serverName}: Dashboard > Libraries, ${libraryName} > Manage library, then`;
}

export function issueHint(code: string, serverName: string, libraryName: string, layout: LibraryLayout): string | null {
  switch (code) {
    case 'plexSeriesAgent':
    case 'plexLegacyAgent':
      return PLEX_AGENT_HINT(libraryName);
    case 'nfoSaver':
      return `${libraryEditHint(serverName, libraryName)} turn off Nfo under Metadata ${serverName === 'Emby' ? 'Savers' : 'savers'}.`;
    case 'onlineFetchers':
      return `${libraryEditHint(serverName, libraryName)} turn off every metadata downloader for shows, seasons and episodes.`;
    case 'notInScanList':
      return `In Youtarr: Settings > ${serverName} > Video Library IDs. Add ${libraryName}, or clear the list to scan every library.`;
    case 'plexMappingMismatch':
      return 'Change it in Youtarr: Settings > Plex > Per-Subfolder Library Mappings.';
    case 'overlapTv':
      return layout === 'videos' ? `Point ${libraryName} at your TV shows folders only.` : null;
    default:
      return null;
  }
}
