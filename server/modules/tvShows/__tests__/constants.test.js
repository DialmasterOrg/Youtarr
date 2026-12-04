const {
  folderKey, LAYOUT_VIDEOS, LAYOUT_TV, LAYOUTS, KIND_CHANNEL_SHOW, isMp3Format,
} = require('../constants');

describe('tvShows constants', () => {
  test('folderKey ignores case, diacritics and surrounding whitespace', () => {
    expect(folderKey('  TV Shows ')).toBe(folderKey('tv shöws'));
  });

  test('folderKey is empty for null, empty and the main folder', () => {
    expect(folderKey(null)).toBe('');
    expect(folderKey('')).toBe('');
    expect(folderKey('##ROOT##')).toBe('');
  });

  test('exposes the layouts', () => {
    expect(LAYOUT_VIDEOS).toBe('videos');
    expect(LAYOUT_TV).toBe('tv');
    expect(LAYOUTS).toEqual(['videos', 'tv']);
  });

  test('exposes the channel show kind', () => {
    expect(KIND_CHANNEL_SHOW).toBe('channel');
  });

  test.each([['mp3_only'], ['video_mp3']])('isMp3Format is true for %p', (format) => {
    expect(isMp3Format(format)).toBe(true);
  });

  test.each([[null], [''], [undefined], ['video']])('isMp3Format is false for %p', (format) => {
    expect(isMp3Format(format)).toBe(false);
  });
});
