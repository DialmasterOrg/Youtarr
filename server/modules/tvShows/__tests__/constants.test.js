jest.mock('../../../models/videoclassification', () => ({}));
jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn() }));

const episodeAllocator = require('../episodeAllocator');
const {
  folderKey, LAYOUT_VIDEOS, LAYOUT_TV, LAYOUTS, KIND_CHANNEL_SHOW, isMp3Format,
  KIND_TITLE_SHOW, CONFLICT_KIND_DUPLICATE, CONFLICT_KIND_ERROR, CONFLICT_KIND_RELEASED,
  STATUS, SOURCE, MAX_SEASON, MIN_YEAR_SEASON, MAX_YEAR_SEASON, MAX_EPISODE,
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

  test('exposes the title show kind', () => {
    expect(KIND_TITLE_SHOW).toBe('title');
  });

  test('exposes the episode conflict kinds', () => {
    expect(CONFLICT_KIND_DUPLICATE).toBe('duplicate');
    expect(CONFLICT_KIND_ERROR).toBe('classification_error');
    expect(CONFLICT_KIND_RELEASED).toBe('released');
  });

  test('exposes the classification statuses', () => {
    expect(STATUS).toEqual({
      ASSIGNED: 'assigned',
      PENDING_NUMBER: 'pending_number',
      DUPLICATE: 'duplicate',
      UNSUPPORTED: 'unsupported',
      OPTED_OUT: 'opted_out',
      ERROR: 'error',
      RELEASED: 'released',
    });
  });

  test('exposes the episode number sources', () => {
    expect(SOURCE).toEqual({
      DATE: 'date',
      TITLE: 'title',
      ORDER: 'order',
      MANUAL: 'manual',
      ADOPTED: 'adopted',
    });
  });

  test('STATUS and SOURCE are frozen', () => {
    expect(Object.isFrozen(STATUS)).toBe(true);
    expect(Object.isFrozen(SOURCE)).toBe(true);
  });

  test('exposes the season and episode limits', () => {
    expect(MAX_SEASON).toBe(199);
    expect(MIN_YEAR_SEASON).toBe(1928);
    expect(MAX_YEAR_SEASON).toBe(2500);
    expect(MAX_EPISODE).toBe(2147483647);
  });
});

describe('episodeAllocator status and source names', () => {
  test('match the shared constants', () => {
    expect(episodeAllocator.STATUS_ASSIGNED).toBe(STATUS.ASSIGNED);
    expect(episodeAllocator.SOURCE_DATE).toBe(SOURCE.DATE);
    expect(episodeAllocator.SOURCE_ADOPTED).toBe(SOURCE.ADOPTED);
  });
});
