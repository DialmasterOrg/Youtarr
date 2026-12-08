import { SCAN_REQUEST_FAILED, scanAnswerLine, scanAskedLine, scanFailedLine, scanHintLine } from '../scanText';
import { scanLine } from '../../Reorganize/reorganizeText';

describe('scan text', () => {
  test.each([
    ['plex' as const, 'If videos do not show up in Plex afterwards: hover over the library, open Actions (the three dots) and choose Scan Library Files.'],
    ['jellyfin' as const, 'If videos do not show up in Jellyfin afterwards: go to Dashboard > Libraries, open the library\'s menu (the three dots) and choose Scan library.'],
    ['emby' as const, 'If videos do not show up in Emby afterwards: right-click the library card and choose Scan Library Files.'],
  ])('names the scan menu under a library step on %s', (serverType, text) => {
    expect(scanHintLine(serverType)).toBe(text);
  });

  test('says Youtarr asked the server to scan, with the menu for when videos still do not show', () => {
    expect(scanAskedLine('jellyfin'))
      .toBe('Youtarr asked Jellyfin to scan. If videos do not show up: go to Dashboard > Libraries, open the library\'s menu (the three dots) and choose Scan library.');
  });

  test('a failed request reads as the move result says it', () => {
    const failed = { serverType: 'emby' as const, ok: false, error: 'HTTP 401' };
    expect(scanFailedLine('emby', 'HTTP 401'))
      .toBe('Youtarr could not ask Emby to scan (HTTP 401). Your step: right-click the library card and choose Scan Library Files.');
    expect(scanAnswerLine(failed)).toBe(scanLine(failed));
  });

  test('a failure without a reason is a failed request', () => {
    expect(SCAN_REQUEST_FAILED).toBe('request failed');
    expect(scanAnswerLine({ serverType: 'plex', ok: false, error: null })).toBe('Youtarr could not ask Plex to scan (request failed). '
      + 'Your step: hover over the library, open Actions (the three dots) and choose Scan Library Files.');
  });

  test('an answer that went through reads as asked', () => {
    expect(scanAnswerLine({ serverType: 'plex', ok: true, error: null })).toBe(scanAskedLine('plex'));
  });
});
