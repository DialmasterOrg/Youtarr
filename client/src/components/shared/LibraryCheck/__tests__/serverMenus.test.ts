import { LIBRARY_LIST_MENUS, SCAN_STEPS, overlapAddStep, overlapEditStep, overlapRemoveStep } from '../serverMenus';

describe('overlapEditStep', () => {
  test.each([
    ['plex' as const, 'In Plex: Settings > Manage > Libraries, YouTube > Edit Library > Add folders. Remove Q:\\Y.'],
    ['jellyfin' as const, 'In Jellyfin: Dashboard > Libraries, YouTube > Manage library. Under Folders, remove Q:\\Y.'],
    ['emby' as const, 'In Emby: Settings > Library, YouTube > Edit. Under Folders, remove Q:\\Y.'],
  ])('names the screen on %s', (serverType, text) => {
    expect(overlapEditStep(serverType, 'YouTube', 'Q:\\Y')).toBe(text);
  });
});

describe('overlapAddStep and overlapRemoveStep', () => {
  test.each([
    ['plex' as const, 'In Plex: Settings > Manage > Libraries, Youtarr > Edit Library > Add folders. Add your Videos folders:'],
    ['jellyfin' as const, 'In Jellyfin: Dashboard > Libraries, Youtarr > Manage library. Under Folders, add your Videos folders:'],
    ['emby' as const, 'In Emby: Settings > Library, Youtarr > Edit. Under Folders, add your Videos folders:'],
  ])('add the Videos folders first on %s', (serverType, text) => {
    expect(overlapAddStep(serverType, 'Youtarr')).toBe(text);
  });

  test('then remove the old folder in the same place', () => {
    expect(overlapRemoveStep('Q:\\Youtube_test')).toBe('Then remove Q:\\Youtube_test in the same place.');
  });
});

describe('server menus', () => {
  test('name where each server lists its libraries', () => {
    expect(LIBRARY_LIST_MENUS).toEqual({ plex: 'Settings > Manage > Libraries', jellyfin: 'Dashboard > Libraries', emby: 'Settings > Library' });
  });

  test('name how each server scans a library by hand', () => {
    expect(SCAN_STEPS).toEqual({
      plex: 'hover over the library, open Actions (the three dots) and choose Scan Library Files',
      jellyfin: 'go to Dashboard > Libraries, open the library\'s menu (the three dots) and choose Scan library',
      emby: 'right-click the library card and choose Scan Library Files',
    });
  });
});
