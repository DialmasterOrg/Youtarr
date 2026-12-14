import { isTvSubfolder, tvSubfolderMatch } from '../tvFolders';

describe('isTvSubfolder', () => {
  const tv = ['__TV Shows'];

  test('matches a TV folder ignoring case and surrounding spaces', () => {
    expect(isTvSubfolder('tv shows', tv)).toBe(true);
    expect(isTvSubfolder('  TV Shows ', tv)).toBe(true);
  });

  test('matches a TV folder ignoring accents, as the server does', () => {
    expect(isTvSubfolder('Seri\u00e9s', ['__Series'])).toBe(true);
    expect(isTvSubfolder('Series', ['__S\u00e9ries'])).toBe(true);
  });

  test('is false for a folder that is not a TV folder', () => {
    expect(isTvSubfolder('Kids', tv)).toBe(false);
  });

  test('is false for null, undefined and empty values', () => {
    expect(isTvSubfolder(null, tv)).toBe(false);
    expect(isTvSubfolder(undefined, tv)).toBe(false);
    expect(isTvSubfolder('', tv)).toBe(false);
  });

  test('is false for the two sentinels', () => {
    expect(isTvSubfolder('##USE_GLOBAL_DEFAULT##', tv)).toBe(false);
    expect(isTvSubfolder('##ROOT##', tv)).toBe(false);
  });
});

describe('tvSubfolderMatch', () => {
  test('answers the listed TV folder in its own spelling, without the __ prefix', () => {
    expect(tvSubfolderMatch(' tv shows ', ['__Kids TV', '__TV Shows'])).toBe('TV Shows');
    expect(tvSubfolderMatch('series', ['__S\u00e9ries'])).toBe('S\u00e9ries');
  });

  test('answers null for a value that names no listed TV folder', () => {
    expect(tvSubfolderMatch('Gone', ['__TV Shows'])).toBeNull();
    expect(tvSubfolderMatch('', ['__TV Shows'])).toBeNull();
    expect(tvSubfolderMatch(null, ['__TV Shows'])).toBeNull();
    expect(tvSubfolderMatch('##USE_GLOBAL_DEFAULT##', ['__TV Shows'])).toBeNull();
  });
});
