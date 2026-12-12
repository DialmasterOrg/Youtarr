jest.mock('../../../models/subfolder', () => ({ findAll: jest.fn() }));
jest.mock('../../../logger', () => ({
  warn: jest.fn(),
  info: jest.fn(),
  error: jest.fn(),
  debug: jest.fn(),
}));

describe('libraryLayouts', () => {
  let Subfolder;
  let logger;
  let libraryLayouts;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    Subfolder = require('../../../models/subfolder');
    logger = require('../../../logger');
    libraryLayouts = require('../libraryLayouts');
    libraryLayouts.reset();
  });

  afterEach(() => {
    libraryLayouts.reset();
  });

  const loadRows = async () => {
    Subfolder.findAll.mockResolvedValue([
      { name: 'TV Shows', layout: 'tv' },
      { name: 'Kids', layout: 'videos' },
    ]);
    await libraryLayouts.load();
  };

  test('load fills the cache from the registry', async () => {
    await loadRows();
    expect(Subfolder.findAll).toHaveBeenCalledWith({ attributes: ['name', 'layout'] });
    expect(libraryLayouts.tvFolderNames()).toEqual(['TV Shows']);
    expect(libraryLayouts.layoutOf('Kids')).toBe('videos');
    expect(libraryLayouts.hasTvFolders()).toBe(true);
  });

  test('lookups ignore case and diacritics', async () => {
    await loadRows();
    expect(libraryLayouts.isTvFolder('tv shows')).toBe(true);
    expect(libraryLayouts.isTvFolder('Tv Shöws')).toBe(true);
  });

  test('load resolves true when the registry is read', async () => {
    Subfolder.findAll.mockResolvedValue([]);
    await expect(libraryLayouts.load()).resolves.toBe(true);
  });

  test('load resolves false and leaves the cache empty when the database fails', async () => {
    Subfolder.findAll.mockRejectedValue(new Error('db down'));
    await expect(libraryLayouts.load()).resolves.toBe(false);
    expect(libraryLayouts.hasTvFolders()).toBe(false);
    expect(libraryLayouts.layoutOf('TV Shows')).toBe('videos');
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      expect.any(String)
    );
  });

  test('load replaces earlier cache contents', async () => {
    await loadRows();
    Subfolder.findAll.mockResolvedValue([]);
    await libraryLayouts.load();
    expect(libraryLayouts.hasTvFolders()).toBe(false);
  });

  test.each([[null], [''], ['##ROOT##'], ['##USE_GLOBAL_DEFAULT##'], ['Unknown']])(
    'layoutOf answers videos for %p',
    (name) => {
      expect(libraryLayouts.layoutOf(name)).toBe('videos');
    }
  );

  describe('tvFolderName', () => {
    test('returns the registry spelling of a TV folder', async () => {
      await loadRows();
      expect(libraryLayouts.tvFolderName('tv shows')).toBe('TV Shows');
    });

    test.each([['Kids'], ['##ROOT##'], [null], [''], ['##USE_GLOBAL_DEFAULT##'], ['Unknown']])(
      'returns null for %p',
      async (name) => {
        await loadRows();
        expect(libraryLayouts.tvFolderName(name)).toBeNull();
      }
    );
  });

  test('noteFolder then forgetFolder removes the folder', () => {
    libraryLayouts.noteFolder('Anime', 'tv');
    expect(libraryLayouts.isTvFolder('Anime')).toBe(true);
    libraryLayouts.forgetFolder('anime');
    expect(libraryLayouts.isTvFolder('Anime')).toBe(false);
  });

  test('reset empties the cache', async () => {
    await loadRows();
    libraryLayouts.reset();
    expect(libraryLayouts.hasTvFolders()).toBe(false);
  });

  describe('changes made while a load is reading the registry', () => {
    const pendingQuery = () => {
      let resolve;
      const promise = new Promise((done) => { resolve = done; });
      return { promise, resolve };
    };

    test('a folder noted while the query is pending is still cached after load resolves', async () => {
      const first = pendingQuery();
      Subfolder.findAll
        .mockImplementationOnce(() => first.promise)
        .mockResolvedValueOnce([{ name: 'Anime', layout: 'tv' }]);

      const loading = libraryLayouts.load();
      libraryLayouts.noteFolder('Anime', 'tv');
      first.resolve([]);

      await expect(loading).resolves.toBe(true);
      expect(libraryLayouts.isTvFolder('Anime')).toBe(true);
      expect(Subfolder.findAll).toHaveBeenCalledTimes(2);
    });

    test('a folder forgotten while the query is pending stays forgotten', async () => {
      libraryLayouts.noteFolder('Anime', 'tv');
      const first = pendingQuery();
      Subfolder.findAll
        .mockImplementationOnce(() => first.promise)
        .mockResolvedValueOnce([]);

      const loading = libraryLayouts.load();
      libraryLayouts.forgetFolder('Anime');
      first.resolve([{ name: 'Anime', layout: 'tv' }]);

      await expect(loading).resolves.toBe(true);
      expect(libraryLayouts.isTvFolder('Anime')).toBe(false);
    });

    describe('with fake timers', () => {
      beforeEach(() => {
        jest.useFakeTimers();
      });

      afterEach(() => {
        libraryLayouts.reset();
        jest.useRealTimers();
      });

      test('gives up after three changed reads, keeps noted folders and schedules a retry', async () => {
        let notes = 0;
        Subfolder.findAll.mockImplementation(async () => {
          notes += 1;
          libraryLayouts.noteFolder(`Show ${notes}`, 'tv');
          return [];
        });

        await expect(libraryLayouts.load()).resolves.toBe(false);

        expect(Subfolder.findAll).toHaveBeenCalledTimes(3);
        expect(libraryLayouts.tvFolderNames()).toEqual(['Show 1', 'Show 2', 'Show 3']);
        expect(jest.getTimerCount()).toBe(1);
      });
    });
  });

  describe('retry after a failed load', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      libraryLayouts.reset();
      jest.useRealTimers();
    });

    test('a failed load is retried and the retry fills the cache', async () => {
      Subfolder.findAll
        .mockRejectedValueOnce(new Error('db down'))
        .mockResolvedValueOnce([{ name: 'TV Shows', layout: 'tv' }]);

      await libraryLayouts.load();
      expect(libraryLayouts.hasTvFolders()).toBe(false);

      await jest.advanceTimersByTimeAsync(15000);

      expect(Subfolder.findAll).toHaveBeenCalledTimes(2);
      expect(libraryLayouts.tvFolderNames()).toEqual(['TV Shows']);
      expect(jest.getTimerCount()).toBe(0);
    });

    test('a failed retry schedules another one', async () => {
      Subfolder.findAll
        .mockRejectedValueOnce(new Error('db down'))
        .mockRejectedValueOnce(new Error('still down'))
        .mockResolvedValueOnce([{ name: 'TV Shows', layout: 'tv' }]);

      await libraryLayouts.load();
      await jest.advanceTimersByTimeAsync(15000);
      expect(jest.getTimerCount()).toBe(1);

      await jest.advanceTimersByTimeAsync(15000);
      expect(Subfolder.findAll).toHaveBeenCalledTimes(3);
      expect(libraryLayouts.isTvFolder('TV Shows')).toBe(true);
    });

    test('a failed retry keeps a folder noted since the first failure', async () => {
      Subfolder.findAll
        .mockRejectedValueOnce(new Error('db down'))
        .mockRejectedValueOnce(new Error('still down'));

      await libraryLayouts.load();
      libraryLayouts.noteFolder('Anime', 'tv');
      await jest.advanceTimersByTimeAsync(15000);

      expect(Subfolder.findAll).toHaveBeenCalledTimes(2);
      expect(libraryLayouts.isTvFolder('Anime')).toBe(true);
    });

    test('a successful load schedules nothing', async () => {
      await loadRows();
      expect(jest.getTimerCount()).toBe(0);
    });

    test('two failed loads leave one pending retry', async () => {
      Subfolder.findAll.mockRejectedValue(new Error('db down'));
      await libraryLayouts.load();
      await libraryLayouts.load();
      expect(jest.getTimerCount()).toBe(1);
    });

    test('a successful load cancels a pending retry', async () => {
      Subfolder.findAll.mockRejectedValueOnce(new Error('db down'));
      await libraryLayouts.load();
      await loadRows();
      expect(jest.getTimerCount()).toBe(0);
    });

    test('reset cancels a pending retry', async () => {
      Subfolder.findAll.mockRejectedValue(new Error('db down'));
      await libraryLayouts.load();
      libraryLayouts.reset();
      expect(jest.getTimerCount()).toBe(0);

      await jest.advanceTimersByTimeAsync(15000);
      expect(Subfolder.findAll).toHaveBeenCalledTimes(1);
    });
  });
});
