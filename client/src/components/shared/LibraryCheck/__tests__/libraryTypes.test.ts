import {
  folderServerPath, guideLink, joinServerPath, libraryTypeLabel, ownFolderPath, serverLibraryType, setupGuide,
} from '../libraryTypes';

const PATH = { text: '/yt/__TV', copyable: true };
const pairs = (rows: Array<{ key: string; value: string }>) => rows.map((row) => [row.key, row.value]);

describe('libraryTypes', () => {
  test('joins a folder onto the server path in its own spelling', () => {
    expect(joinServerPath('/data/yt', 'Kids')).toBe('/data/yt/__Kids');
    expect(joinServerPath('Q:\\Youtube_test\\', 'Kids')).toBe('Q:\\Youtube_test\\__Kids');
    expect(joinServerPath('\\\\nas\\media\\yt', '')).toBe('\\\\nas\\media\\yt');
  });

  test('joins onto a Windows drive path and a POSIX mount', () => {
    expect(joinServerPath('Q:\\Youtube_test', 'TV Shows')).toBe('Q:\\Youtube_test\\__TV Shows');
    expect(joinServerPath('/media/yt', 'Kids')).toBe('/media/yt/__Kids');
  });

  test('keeps the UNC separator for a subfolder', () => {
    expect(folderServerPath('Kids', '\\\\nas\\media\\yt', 'Plex')).toEqual({ text: '\\\\nas\\media\\yt\\__Kids', copyable: true });
  });

  test('describes the path when the server path is unknown', () => {
    expect(folderServerPath('Kids', null, 'Plex')).toEqual({ text: '__Kids in your downloads folder, as Plex sees it', copyable: false });
    expect(folderServerPath('', undefined, 'Emby')).toEqual({ text: 'Your downloads folder, as Emby sees it', copyable: false });
  });

  test('the path of a folder is not copyable when the downloads path is unknown', () => {
    expect(folderServerPath('Kids', null, 'Emby').copyable).toBe(false);
  });

  test('with no server, offers Youtarr\'s own path, or the description when that is unknown too', () => {
    expect(ownFolderPath('Kids', '/usr/src/app/data', 'plex')).toEqual({ text: '/usr/src/app/data/__Kids', copyable: true });
    expect(ownFolderPath('Kids', '', 'kodi')).toEqual({ text: '__Kids in your downloads folder, as Kodi sees it', copyable: false });
  });

  test('names library types per server and layout', () => {
    expect(serverLibraryType('plex', 'videos')).toBe('Plex Other Videos');
    expect(serverLibraryType('emby', 'tv')).toBe('Emby TV shows');
  });

  describe('setupGuide', () => {
    test('Plex TV shows', () => {
      const guide = setupGuide('plex', 'tv', PATH);

      expect(guide.title).toBe('In Plex: Settings > Manage > Libraries > Add Library');
      expect(pairs(guide.rows)).toEqual([
        ['Library type', 'TV Shows'],
        ['Folder (as Plex sees it)', '/yt/__TV'],
        ['Agent (Advanced tab)', 'Plex NFO Series (or Plex Personal Media)'],
        ['Use local assets', 'On (the default)'],
        ['Use season titles', 'On, if you name seasons of a show in Youtarr (off is the default; needs the Plex NFO Series agent)'],
      ]);
      expect(guide.closing).toBe(
        'Everything else keeps its default, including Use original titles. '
        + 'If your Plex shows a Scanner choice, pick Plex TV Series.'
      );
    });

    test('Plex TV shows has no Scanner row and names Use season titles in its own row', () => {
      const guide = setupGuide('plex', 'tv', PATH);

      expect(guide.rows.map((row) => row.key)).not.toContain('Scanner');
      expect(guide.rows.map((row) => row.key)).toContain('Use season titles');
      expect(guide.closing).not.toContain('Use season titles');
    });

    test('Plex Videos', () => {
      const guide = setupGuide('plex', 'videos', PATH);

      expect(guide.title).toBe('In Plex: Settings > Manage > Libraries > Add Library');
      expect(pairs(guide.rows)).toEqual([
        ['Library type', 'Other Videos'],
        ['Folder (as Plex sees it)', '/yt/__TV'],
        ['Agent (Advanced tab)', 'Plex Personal Media'],
      ]);
      expect(guide.closing).toBeNull();
    });

    test('Jellyfin TV shows', () => {
      const guide = setupGuide('jellyfin', 'tv', PATH);

      expect(guide.title).toBe('In Jellyfin: Dashboard > Libraries > Add Media Library');
      expect(pairs(guide.rows)).toEqual([
        ['Content type', 'Shows'],
        ['Folder (as Jellyfin sees it)', '/yt/__TV'],
        ['Metadata savers', 'Nfo off (the default)'],
        ['Metadata downloaders', 'All off, for every type listed'],
        ['Image fetchers', 'TheMovieDb and The Open Movie Database off'],
      ]);
      expect(guide.closing).toBe('Screen Grabber and Embedded Image Extractor can stay on. Everything else keeps its default.');
    });

    test('Jellyfin Videos', () => {
      const guide = setupGuide('jellyfin', 'videos', PATH);

      expect(guide.title).toBe('In Jellyfin: Dashboard > Libraries > Add Media Library');
      expect(pairs(guide.rows)).toEqual([
        ['Content type', 'Movies'],
        ['Folder (as Jellyfin sees it)', '/yt/__TV'],
        ['Metadata downloaders', 'All off'],
        ['Image fetchers', 'TheMovieDb and The Open Movie Database off'],
      ]);
      expect(guide.closing).toBeNull();
    });

    test('Emby TV shows', () => {
      const guide = setupGuide('emby', 'tv', PATH);

      expect(guide.title).toBe('In Emby: Settings > Library > New Library');
      expect(pairs(guide.rows)).toEqual([
        ['Content type', 'TV shows'],
        ['Folder (as Emby sees it)', '/yt/__TV'],
        ['Metadata Readers', 'Nfo on (the default)'],
        ['Metadata Savers', 'Nfo off (the default)'],
        ['Metadata Downloaders', 'All off, for every type listed'],
        ['Image Fetchers', 'TheTVDB, FanArt, TheMovieDb and The Open Movie Database off'],
      ]);
      expect(guide.closing).toBe('Image Capture can stay on. Everything else keeps its default.');
    });

    test('Emby Videos', () => {
      const guide = setupGuide('emby', 'videos', PATH);

      expect(guide.title).toBe('In Emby: Settings > Library > New Library');
      expect(pairs(guide.rows)).toEqual([
        ['Content type', 'Movies'],
        ['Folder (as Emby sees it)', '/yt/__TV'],
        ['Metadata Downloaders', 'All off'],
      ]);
      expect(guide.closing).toBeNull();
    });

    test('Kodi TV shows and Videos', () => {
      const tv = setupGuide('kodi', 'tv', PATH);
      const videos = setupGuide('kodi', 'videos', PATH);

      expect(tv.title).toBe('In Kodi: add a video source');
      expect(pairs(tv.rows)).toEqual([
        ['Source type', 'TV shows'],
        ['Folder', '/yt/__TV'],
        ['Information provider', 'Local information only'],
      ]);
      expect(pairs(videos.rows)).toEqual([['Source type', 'Movies'], ['Folder', '/yt/__TV']]);
      expect([tv.closing, videos.closing]).toEqual([null, null]);
    });

    test('marks only the folder row as the path', () => {
      const rows = setupGuide('plex', 'tv', PATH).rows;

      expect(rows.filter((row) => row.isPath).map((row) => row.key)).toEqual(['Folder (as Plex sees it)']);
    });

    test('shows the description when the path is unknown', () => {
      const path = folderServerPath('Kids', null, 'Plex');

      expect(setupGuide('plex', 'videos', path).rows[1].value).toBe('__Kids in your downloads folder, as Plex sees it');
    });
  });

  test("each server's guide link points at its TV shows section", () => {
    expect(guideLink('jellyfin')).toEqual({
      href: 'https://dialmasterorg.github.io/Youtarr/docs/media-servers/jellyfin/#tv-shows', text: 'Full Jellyfin guide',
    });
    expect(guideLink('kodi').text).toBe('Full Kodi guide');
  });

  test('names a library type as the card does', () => {
    expect(libraryTypeLabel('plex', 'tv')).toBe('TV Shows');
    expect(libraryTypeLabel('emby', 'tv')).toBe('TV shows');
    expect(libraryTypeLabel('plex', 'videos')).toBe('Movies or Other Videos');
    expect(libraryTypeLabel('jellyfin', 'videos')).toBe('Movies');
    expect(libraryTypeLabel('jellyfin', 'mixed')).toBe('Mixed');
  });
});
