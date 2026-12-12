import { isTvSubfolder } from '../tvFolders';

describe('isTvSubfolder', () => {
  const tv = ['__TV Shows'];

  test('matches a TV folder ignoring case and surrounding spaces', () => {
    expect(isTvSubfolder('tv shows', tv)).toBe(true);
    expect(isTvSubfolder('  TV Shows ', tv)).toBe(true);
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
