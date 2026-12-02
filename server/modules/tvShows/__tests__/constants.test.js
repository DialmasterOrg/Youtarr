const { folderKey, LAYOUT_VIDEOS, LAYOUT_TV, LAYOUTS } = require('../constants');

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
});
