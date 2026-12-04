import {
  checkStatusText, footerNote, inspectorIntro, MAIN_ACTIVE_WITH_SUBFOLDERS, overlapEditStep, statusDescription,
} from '../mediaServerText';
import type { LibraryFolder } from '../../../types/tvShows';
import type { LibraryCheckResponse } from '../../../types/libraryCheck';

const f = (name: string, extra: Partial<LibraryFolder> = {}): LibraryFolder => ({
  name, layout: 'videos', isDefault: false, hasFiles: false, channels: 0, ...extra,
});
const plex = { serverType: 'plex' as const, name: 'Plex' };
const jellyfin = { serverType: 'jellyfin' as const, name: 'Jellyfin' };
const wholeFolder: LibraryCheckResponse = {
  servers: [{ serverType: 'plex', name: 'Plex', reachable: true, error: null, downloadsPath: '/yt' }],
  folders: [
    { name: '', layout: 'videos', hasFiles: false, channels: 0, servers: [{ serverType: 'plex', status: 'ok', issues: [],
      libraries: [{ id: '37', name: 'YouTube', type: 'videos', location: '/yt', relation: 'exact' }] }] },
    { name: 'Kids', layout: 'videos', hasFiles: true, channels: 2, servers: [{ serverType: 'plex', status: 'ok', issues: [],
      libraries: [{ id: '37', name: 'YouTube', type: 'videos', location: '/yt', relation: 'covers' }] }] },
  ],
};

describe('mediaServerText', () => {
  test('a Videos subfolder held by a whole-folder library says so', () => {
    expect(inspectorIntro({ folder: f('Kids', { channels: 2 }), folders: [f(''), f('Kids', { channels: 2 })], check: wholeFolder, servers: [plex] }))
      .toEqual({ text: 'Shown by YouTube, which is pointed at the whole downloads folder.' });
  });

  test('the main folder of a whole-folder setup without TV shows folders', () => {
    expect(inspectorIntro({ folder: f(''), folders: [f(''), f('Kids', { channels: 2 })], check: wholeFolder, servers: [plex] }))
      .toEqual({ text: 'YouTube shows your whole downloads folder, including every subfolder. That works while every folder is a Videos folder.' });
  });

  test('a fresh install where everything downloads into the main folder', () => {
    expect(inspectorIntro({ folder: f('', { isDefault: true }), folders: [f('', { isDefault: true })], check: null, servers: [plex, jellyfin] }))
      .toEqual({ text: 'Everything downloads here. A Plex Other Videos and a Jellyfin Movies library on the downloads folder shows it.' });
  });

  test('a main folder that only holds old videos says no library shows them, with no move offer', () => {
    const main = f('', { hasFiles: true, fileCount: 3 });
    expect(inspectorIntro({ folder: main, folders: [main, f('Kids', { channels: 1 })], check: null, servers: [plex] })).toEqual({
      text: 'No library shows the 3 videos still in the main folder. To watch them, point a library at the whole downloads folder '
        + 'while every folder is a Videos folder.',
    });
  });

  test('an active main folder beside Videos subfolders says moving is not available yet', () => {
    const main = f('', { isDefault: true, channels: 2 });
    const intro = inspectorIntro({ folder: main, folders: [main, f('Kids', { channels: 1 })], check: null, servers: [plex] });
    expect(intro?.text).toBe(MAIN_ACTIVE_WITH_SUBFOLDERS);
    expect(MAIN_ACTIVE_WITH_SUBFOLDERS).toBe(
      'Channels save straight into the main folder, and you also use subfolders. That works while every folder is a Videos folder: '
      + 'one library on the whole downloads folder shows them all. Before a TV shows folder can be added, what is saved here has to '
      + 'move into a Videos folder. Moving it is not available yet.'
    );
    expect(intro?.link).toEqual({ kind: 'startTv' });
  });

  test('a TV shows subfolder needs its own library', () => {
    expect(inspectorIntro({ folder: f('TV', { layout: 'tv', channels: 1 }), folders: [f(''), f('TV', { layout: 'tv', channels: 1 })], check: null, servers: [plex, jellyfin] }))
      .toEqual({ text: "TV shows folders need their own Plex TV Shows and Jellyfin Shows library, pointed at __TV itself. A library on a parent folder doesn't count on Jellyfin and Emby." });
  });

  test('an unused TV shows folder needs its own library already', () => {
    expect(inspectorIntro({ folder: f('TV', { layout: 'tv' }), folders: [f(''), f('TV', { layout: 'tv' })], check: null, servers: [plex] }))
      .toEqual({ text: "TV shows folders need their own Plex TV Shows library, pointed at __TV itself. A library on a parent folder doesn't count on Jellyfin and Emby." });
  });

  test('an unused Videos folder waits for its first download', () => {
    expect(inspectorIntro({ folder: f('Kids'), folders: [f(''), f('Kids')], check: null, servers: [plex] }))
      .toEqual({ text: 'Nothing downloads here yet. Once something does, a Videos library on each server should show __Kids.' });
  });

  test('footer note names the servers not connected and Kodi', () => {
    expect(footerNote(f('TV', { layout: 'tv' }), [plex])).toBe(
      "Jellyfin and Emby aren't connected. Kodi isn't checked: add __TV as a TV shows source set to Local information only."
    );
    expect(footerNote(f(''), [plex, jellyfin, { serverType: 'emby', name: 'Emby' }])).toBe("Kodi isn't checked.");
  });

  test('status description for screen readers', () => {
    expect(statusDescription({ ...plex, display: 'ok', word: 'YouTube', report: wholeFolder.folders[1].servers[0] }))
      .toBe('Plex: OK, shown by YouTube through the whole downloads folder.');
  });

  test('holding videos in the main folder with no counted files does not say 0 videos', () => {
    expect(inspectorIntro({ folder: f('', { hasFiles: true, fileCount: 0 }), folders: [f('', { hasFiles: true, fileCount: 0 })], check: null, servers: [plex] })?.text)
      .toMatch(/^No library shows the files still in the main folder\. To watch them,/);
  });

  test('status description while checking has three dots', () => {
    expect(statusDescription({ ...plex, display: 'checking', word: 'Checking...', report: null })).toBe('Plex: Checking...');
  });
});

describe('overlapEditStep', () => {
  test.each([
    ['plex' as const, 'In Plex: Settings > Manage > Libraries, YouTube > Edit Library > Add folders. Remove Q:\\Y.'],
    ['jellyfin' as const, 'In Jellyfin: Dashboard > Libraries, YouTube > Manage library. Under Folders, remove Q:\\Y.'],
    ['emby' as const, 'In Emby: Settings > Library, YouTube > Edit. Under Folders, remove Q:\\Y.'],
  ])('names the screen on %s', (serverType, text) => {
    expect(overlapEditStep(serverType, 'YouTube', 'Q:\\Y')).toBe(text);
  });
});

describe('checkStatusText', () => {
  const base = { running: false, checked: [] as string[], unreachable: [] as Array<{ name: string; error: string | null }>, lastCheckedAt: 0, hasEarlierResults: true, error: null };
  const servers = [{ serverType: 'plex' as const, name: 'Plex' }, { serverType: 'jellyfin' as const, name: 'Jellyfin' }];

  test('full, partial and failed checks', () => {
    expect(checkStatusText({ ...base, kind: 'full', checked: ['Plex', 'Jellyfin'] }, servers, 30_000, null)).toBe('Checked Plex and Jellyfin just now');
    expect(checkStatusText({ ...base, kind: 'partial', checked: ['Plex'], unreachable: [{ name: 'Jellyfin', error: 'x' }] }, servers, 30_000, null))
      .toBe("Checked Plex just now. Jellyfin couldn't be reached.");
    expect(checkStatusText({ ...base, kind: 'failed' }, servers, 5 * 60_000, null)).toBe('Last checked 5 min ago. The latest check failed.');
    expect(checkStatusText({ ...base, kind: 'failed', hasEarlierResults: false, lastCheckedAt: null }, servers, 0, null)).toBe('Not checked');
  });

  test('running and no servers', () => {
    expect(checkStatusText({ ...base, kind: 'full', running: true }, servers, 0, null)).toBe('Checking Plex and Jellyfin...');
    expect(checkStatusText({ ...base, kind: 'none' }, [], 0, null)).toBe('No media server connected.');
    expect(checkStatusText({ ...base, kind: 'checking', running: true }, [], 0, null)).toBe('No media server connected.');
  });
});
