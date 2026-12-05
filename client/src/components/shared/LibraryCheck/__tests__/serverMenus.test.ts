import { LIBRARY_LIST_MENUS, SCAN_STEPS, overlapEditStep } from '../serverMenus';

describe('overlapEditStep', () => {
  test.each([
    ['plex' as const, 'In Plex: Settings > Manage > Libraries, YouTube > Edit Library > Add folders. Remove Q:\\Y.'],
    ['jellyfin' as const, 'In Jellyfin: Dashboard > Libraries, YouTube > Manage library. Under Folders, remove Q:\\Y.'],
    ['emby' as const, 'In Emby: Settings > Library, YouTube > Edit. Under Folders, remove Q:\\Y.'],
  ])('names the screen on %s', (serverType, text) => {
    expect(overlapEditStep(serverType, 'YouTube', 'Q:\\Y')).toBe(text);
  });
});

describe('server menus', () => {
  test('name where each server lists its libraries', () => {
    expect(LIBRARY_LIST_MENUS).toEqual({ plex: 'Settings > Manage > Libraries', jellyfin: 'Dashboard > Libraries', emby: 'Settings > Library' });
  });

  test('name how each server scans a library by hand', () => {
    expect(SCAN_STEPS).toEqual({
      plex: 'hover over the library, open More Actions and choose Scan Library Files',
      jellyfin: 'open the library card menu and choose Scan library',
      emby: 'right-click the library card and choose Scan Library Files',
    });
  });
});
