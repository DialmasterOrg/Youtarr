import { nothingToChangeLine, scanLines, stepsIntro } from '../mainFolderText';

describe('mainFolderText', () => {
  describe('scan lines of a result', () => {
    const ok = (serverType: 'plex' | 'jellyfin' | 'emby') => ({ serverType, ok: true, error: null });

    test('one server asked: its own sentence', () => {
      expect(scanLines([ok('jellyfin')])).toEqual(['Youtarr asked Jellyfin to scan.']);
    });

    test("two or three servers asked: one line naming them in the run's order", () => {
      expect(scanLines([ok('plex'), ok('emby')])).toEqual(['Youtarr asked Plex and Emby to scan.']);
      expect(scanLines([ok('plex'), ok('jellyfin'), ok('emby')])).toEqual(['Youtarr asked Plex, Jellyfin and Emby to scan.']);
    });

    test('a failed request keeps its own sentence, on its own line after the others', () => {
      expect(scanLines([{ serverType: 'emby', ok: false, error: 'HTTP 401' }, ok('plex'), ok('jellyfin')])).toEqual([
        'Youtarr asked Plex and Jellyfin to scan.',
        'Youtarr could not ask Emby to scan (HTTP 401). Your step: right-click the library card and choose Scan Library Files.',
      ]);
    });
  });

  describe('the steps after a main folder move', () => {
    test('the intro names the one server, else says each media server', () => {
      expect(stepsIntro(['Plex'])).toBe('Two things to do on Plex. Youtarr cannot change your libraries for you.');
      expect(stepsIntro(['Plex', 'Emby'])).toBe('Two things to do on each media server. Youtarr cannot change your libraries for you.');
    });

    test('a server without a library on the whole downloads folder has nothing to change', () => {
      expect(nothingToChangeLine('Emby')).toBe('Nothing to change: no library on Emby shows your whole downloads folder.');
    });
  });
});
