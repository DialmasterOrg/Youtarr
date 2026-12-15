import { issueHint } from '../issueHints';

describe('issueHint', () => {
  test.each([
    ['plexSeriesAgent', 'Plex', 'YouTube', 'In Plex: Edit Library on YouTube, then Advanced, then Agent.'],
    ['plexLegacyAgent', 'Plex', 'YouTube', 'In Plex: Edit Library on YouTube, then Advanced, then Agent.'],
    ['nfoSaver', 'Jellyfin', 'Shows', 'In Jellyfin: Dashboard > Libraries, Shows > Manage library, then turn off Nfo under Metadata savers.'],
    ['nfoSaver', 'Emby', 'Shows', 'In Emby: Settings > Library, Shows > Edit, then turn off Nfo under Metadata Savers.'],
    ['onlineFetchers', 'Jellyfin', 'Shows',
      'In Jellyfin: Dashboard > Libraries, Shows > Manage library, then turn off every metadata downloader for shows, seasons and episodes.'],
    ['onlineFetchers', 'Emby', 'Shows',
      'In Emby: Settings > Library, Shows > Edit, then turn off every metadata downloader for shows, seasons and episodes.'],
    ['notInScanList', 'Jellyfin', 'Shows',
      'In Youtarr: Settings > Jellyfin > Video Library IDs. Add Shows, or clear the list to scan every library.'],
    ['plexMappingMismatch', 'Plex', 'YouTube', 'Change it in Youtarr: Settings > Plex > Per-Subfolder Library Mappings.'],
  ])('%s on %s', (code, server, library, text) => {
    expect(issueHint(code, server, library, 'videos')).toBe(text);
  });

  test('overlapTv hints only for a Videos folder, and an unknown code has no hint', () => {
    expect(issueHint('overlapTv', 'Plex', 'YouTube', 'videos')).toBe('Point YouTube at your TV shows folders only.');
    expect(issueHint('overlapTv', 'Plex', 'YouTube', 'tv')).toBeNull();
    expect(issueHint('other', 'Plex', 'YouTube', 'videos')).toBeNull();
  });
});
