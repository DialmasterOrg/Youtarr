import { exampleFrom, previewRows, readsAs } from '../layoutPreview';

const stored = {
  channelName: 'Blippi', title: 'Fire Trucks', youtubeId: 'abcDEF12345',
  relativePath: 'Blippi/Blippi - Fire Trucks - abcDEF12345/Blippi - Fire Trucks [abcDEF12345].mp4',
  episode: null,
};
const example = exampleFrom(stored);
const tvExample = exampleFrom({
  channelName: 'Show', title: 'T', youtubeId: 'abcdefghijk',
  relativePath: 'Show/Season 2026/S2026E10061600 - T [abcdefghijk].mp4',
  episode: { showName: 'Show', season: 2026, episode: 10061600, code: 'S2026E10061600' },
});

describe('layoutPreview', () => {
  test('a Videos folder uses the real path', () => {
    const rows = previewRows({ folderName: 'Kids', baseName: 'data', layout: 'videos', example });
    expect(rows.map((row) => `${row.prefix}${row.name}`)).toEqual([
      '__Kids/',
      '`-- Blippi/',
      '    |-- poster.jpg',
      '    `-- Blippi - Fire Trucks - abcDEF12345/',
      '        `-- Blippi - Fire Trucks [abcDEF12345].mp4',
    ]);
  });

  test('a TV shows folder uses the real episode path', () => {
    const rows = previewRows({ folderName: 'TV', baseName: 'data', layout: 'tv', example: tvExample });
    expect(rows.map((row) => `${row.prefix}${row.name}`)).toEqual([
      '__TV/',
      '`-- Show/',
      '    |-- tvshow.nfo, poster.jpg',
      '    `-- Season 2026/',
      '        `-- S2026E10061600 - T [abcdefghijk].mp4',
    ]);
    expect(rows.map((row) => row.note ?? '')).toEqual(['library folder', 'the show', '', 'upload year', 'the episode, plus an .nfo']);
  });

  test('a TV episode reads as its show, season and episode', () => {
    expect(readsAs('tv', tvExample)).toBe('Shows up as the show Show, Season 2026, episode 10061600.');
  });

  test('without a download, a TV shows folder shows the sample episode', () => {
    const rows = previewRows({ folderName: 'TV', baseName: 'data', layout: 'tv', example: exampleFrom(null) });
    expect(rows.map((row) => row.name)).toEqual([
      '__TV/', 'Channel Name/', 'tvshow.nfo, poster.jpg', 'Season 2026/', 'S2026E09281530 - Video Title [aBcD3fGh1jK].mp4',
    ]);
    expect(readsAs('tv', exampleFrom(null))).toBe('Shows up as the show Channel Name, Season 2026, episode 9281530.');
  });

  test('never lists a .plexignore, even for the main folder', () => {
    const rows = previewRows({ folderName: '', baseName: 'data', layout: 'tv', example: exampleFrom(null) });
    expect(rows.map((row) => row.name)).not.toContain('.plexignore');
  });

  test('flat structure drops the per-video folder', () => {
    const flat = exampleFrom({ ...stored, relativePath: '' });
    const rows = previewRows({ folderName: 'Kids', baseName: 'data', layout: 'videos', example: flat, flat: true });
    expect(rows.map((row) => row.name)).toEqual(['__Kids/', 'Blippi/', 'poster.jpg', 'Blippi - Fire Trucks [abcDEF12345].mp4']);
  });

  test('the main folder is named after the downloads folder', () => {
    const rows = previewRows({ folderName: '', baseName: 'data', layout: 'videos', example: exampleFrom(null) });
    expect(rows[0]).toMatchObject({ name: 'data/', note: 'downloads folder' });
  });

  test('a Videos folder reads as one movie per video', () => {
    expect(readsAs('videos', example)).toBe('Shows up as one movie per video, titled "Fire Trucks".');
  });

  test('falls back to the sample video without a download', () => {
    expect(exampleFrom(null)).toMatchObject({ channelName: 'Channel Name', title: 'Video Title', youtubeId: 'aBcD3fGh1jK', real: false });
  });
});
