jest.mock('../../logger', () => ({ error: jest.fn(), info: jest.fn(), warn: jest.fn(), debug: jest.fn() }));

jest.mock('../../models/subfolder', () => ({
  findAll: jest.fn(),
  findOrCreate: jest.fn(),
  destroy: jest.fn(),
  count: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn(),
}));
jest.mock('fs', () => ({ promises: { readdir: jest.fn() } }));
jest.mock('../tvShows/libraryLayouts', () => ({
  noteFolder: jest.fn(),
  forgetFolder: jest.fn(),
  tvFolderNames: jest.fn(() => []),
}));
jest.mock('../tvShows/mainFolder', () => ({ describeMainFolderUse: jest.fn() }));
jest.mock('../libraryRootCheck', () => ({ downloadsFolderBlock: jest.fn(), checkLibraryAvailable: jest.fn() }));
jest.mock('../../models/video', () => ({ name: 'Video' }));
jest.mock('../../models/channel', () => ({ count: jest.fn(), findAll: jest.fn() }));
jest.mock('../../models/playlist', () => ({ count: jest.fn(), findAll: jest.fn() }));
jest.mock('../configModule', () => ({
  getDefaultSubfolder: jest.fn(),
  getConfig: jest.fn(),
  directoryPath: '/data',
}));
jest.mock('../filesystem', () => ({
  buildSubfolderSegment: (n) => (n ? `__${n}` : null),
  directoryHasFiles: jest.fn(),
  removeIfEmpty: jest.fn(),
  ensureDir: jest.fn(),
}));

const Subfolder = require('../../models/subfolder');
const Channel = require('../../models/channel');
const Playlist = require('../../models/playlist');
const configModule = require('../configModule');
const filesystem = require('../filesystem');
const fs = require('fs');
const libraryLayouts = require('../tvShows/libraryLayouts');
const { describeMainFolderUse } = require('../tvShows/mainFolder');
const libraryRootCheck = require('../libraryRootCheck');
const Video = require('../../models/video');
const logger = require('../../logger');

let subfolderModule;
beforeEach(() => {
  jest.clearAllMocks();
  configModule.getDefaultSubfolder.mockReturnValue(null);
  configModule.getConfig.mockReturnValue({ plexSubfolderLibraryMappings: [] });
  subfolderModule = require('../subfolderModule');
});

describe('getAll', () => {
  test('unions registry rows with config default and plex mappings, prefixed and sorted', async () => {
    Subfolder.findAll.mockResolvedValue([{ name: 'Music' }, { name: 'Tech' }]);
    configModule.getDefaultSubfolder.mockReturnValue('Default');
    configModule.getConfig.mockReturnValue({
      plexSubfolderLibraryMappings: [{ subfolder: 'Kids', libraryId: '2' }, { subfolder: null, libraryId: '1' }],
    });

    const result = await subfolderModule.getAll();

    expect(result).toEqual(['__Default', '__Kids', '__Music', '__Tech']);
  });

  test('a config-only name appears even when not in the table; dedupes case-insensitively', async () => {
    Subfolder.findAll.mockResolvedValue([{ name: 'Music' }]);
    configModule.getDefaultSubfolder.mockReturnValue('music');
    const result = await subfolderModule.getAll();
    expect(result).toEqual(['__Music']);
  });
});

describe('getUsage', () => {
  beforeEach(() => {
    Channel.findAll.mockResolvedValue([]);
    Playlist.findAll.mockResolvedValue([]);
    filesystem.directoryHasFiles.mockResolvedValue(false);
  });

  test('reports an unused, empty subfolder as deletable with no usage', async () => {
    Subfolder.findAll.mockResolvedValue([{ name: 'Spare' }]);

    const result = await subfolderModule.getUsage();

    expect(result).toEqual([
      {
        name: 'Spare',
        displayName: '__Spare',
        layout: 'videos',
        usage: { channels: 0, playlists: 0, isDefault: false, plexMapped: false, hasFiles: false },
        deletable: true,
      },
    ]);
  });

  test('counts channel and playlist references case-insensitively and blocks deletion', async () => {
    Subfolder.findAll.mockResolvedValue([{ name: 'Music' }]);
    Channel.findAll.mockResolvedValue([{ sub_folder: 'Music' }, { sub_folder: 'music' }, { sub_folder: '##USE_GLOBAL_DEFAULT##' }]);
    Playlist.findAll.mockResolvedValue([{ default_sub_folder: 'MUSIC' }]);

    const [item] = await subfolderModule.getUsage();

    expect(item.usage.channels).toBe(2);
    expect(item.usage.playlists).toBe(1);
    expect(item.deletable).toBe(false);
  });

  test('items carry the stored layout', async () => {
    Subfolder.findAll.mockResolvedValue([{ name: 'TV Shows', layout: 'tv' }, { name: 'Kids', layout: 'videos' }]);

    const items = await subfolderModule.getUsage();

    expect(items.map((i) => [i.name, i.layout])).toEqual([['Kids', 'videos'], ['TV Shows', 'tv']]);
  });

  test('flags the global default and is not deletable', async () => {
    Subfolder.findAll.mockResolvedValue([]);
    configModule.getDefaultSubfolder.mockReturnValue('Default');

    const [item] = await subfolderModule.getUsage();

    expect(item.displayName).toBe('__Default');
    expect(item.usage.isDefault).toBe(true);
    expect(item.deletable).toBe(false);
  });

  test('flags a Plex-mapped and on-disk subfolder as not deletable', async () => {
    Subfolder.findAll.mockResolvedValue([{ name: 'Movies' }]);
    configModule.getConfig.mockReturnValue({ plexSubfolderLibraryMappings: [{ subfolder: 'Movies', libraryId: '5' }] });
    filesystem.directoryHasFiles.mockResolvedValue(true);

    const [item] = await subfolderModule.getUsage();

    expect(item.usage.plexMapped).toBe(true);
    expect(item.usage.hasFiles).toBe(true);
    expect(item.deletable).toBe(false);
  });
});

describe('register', () => {
  test('upserts a real name', async () => {
    Subfolder.findOrCreate.mockResolvedValue([{ name: 'Sports' }, true]);
    await subfolderModule.register('  Sports ');
    expect(Subfolder.findOrCreate).toHaveBeenCalledWith({ where: { name: 'Sports' }, defaults: { name: 'Sports' } });
  });

  test('ignores sentinels, null, and empty', async () => {
    await subfolderModule.register('##USE_GLOBAL_DEFAULT##');
    await subfolderModule.register('##ROOT##');
    await subfolderModule.register(null);
    await subfolderModule.register('   ');
    expect(Subfolder.findOrCreate).not.toHaveBeenCalled();
  });

  test('tolerates a unique-constraint race', async () => {
    const err = new Error('dup'); err.name = 'SequelizeUniqueConstraintError';
    Subfolder.findOrCreate.mockRejectedValueOnce(err);
    await expect(subfolderModule.register('Dup')).resolves.toBeUndefined();
  });
});

describe('delete', () => {
  beforeEach(() => {
    Channel.count.mockResolvedValue(0);
    Playlist.count.mockResolvedValue(0);
    configModule.getDefaultSubfolder.mockReturnValue(null);
    configModule.getConfig.mockReturnValue({ plexSubfolderLibraryMappings: [] });
    filesystem.directoryHasFiles.mockResolvedValue(false);
    Subfolder.count.mockResolvedValue(1);
  });

  test('deletes when empty and unused', async () => {
    Subfolder.destroy.mockResolvedValue(1);
    await subfolderModule.delete('Old');
    expect(Subfolder.destroy).toHaveBeenCalledWith({ where: { name: 'Old' } });
    expect(filesystem.removeIfEmpty).toHaveBeenCalledWith('/data/__Old');
    expect(libraryLayouts.forgetFolder).toHaveBeenCalledWith('Old');
  });

  test('404 when the name is not in the registry', async () => {
    Subfolder.count.mockResolvedValue(0);
    await expect(subfolderModule.delete('Ghost')).rejects.toMatchObject({ status: 404 });
  });

  test('409 when a channel uses it', async () => {
    Channel.count.mockResolvedValue(2);
    await expect(subfolderModule.delete('Used')).rejects.toMatchObject({ status: 409 });
    expect(Subfolder.destroy).not.toHaveBeenCalled();
  });

  test('409 when a playlist uses it', async () => {
    Playlist.count.mockResolvedValue(2);
    await expect(subfolderModule.delete('Used')).rejects.toMatchObject({ status: 409 });
    expect(Subfolder.destroy).not.toHaveBeenCalled();
  });

  test('409 when it is the global default', async () => {
    configModule.getDefaultSubfolder.mockReturnValue('Used');
    await expect(subfolderModule.delete('used')).rejects.toMatchObject({ status: 409 });
  });

  test('409 when a plex mapping references it', async () => {
    configModule.getConfig.mockReturnValue({ plexSubfolderLibraryMappings: [{ subfolder: 'Used', libraryId: '3' }] });
    await expect(subfolderModule.delete('used')).rejects.toMatchObject({ status: 409 });
  });

  test('409 when the directory still holds files', async () => {
    filesystem.directoryHasFiles.mockResolvedValue(true);
    await expect(subfolderModule.delete('Full')).rejects.toMatchObject({ status: 409 });
  });
});

describe('create', () => {
  const enoent = () => Object.assign(new Error('nope'), { code: 'ENOENT' });

  beforeEach(() => {
    Subfolder.findOne.mockResolvedValue(null);
    Subfolder.create.mockResolvedValue({});
    Subfolder.findAll.mockResolvedValue([]);
    fs.promises.readdir.mockRejectedValue(enoent());
    describeMainFolderUse.mockResolvedValue({ inUse: false, channels: 0, playlists: 0, isDefault: false, folders: [] });
    libraryRootCheck.downloadsFolderBlock.mockResolvedValue(null);
  });

  test('creates a Videos folder without making a directory', async () => {
    const result = await subfolderModule.create('Kids');

    expect(result).toEqual({ name: 'Kids', layout: 'videos', created: true });
    expect(Subfolder.create).toHaveBeenCalledWith({ name: 'Kids', layout: 'videos' });
    expect(filesystem.ensureDir).not.toHaveBeenCalled();
    expect(libraryLayouts.noteFolder).toHaveBeenCalledWith('Kids', 'videos');
    expect(libraryRootCheck.downloadsFolderBlock).not.toHaveBeenCalled();
  });

  test('creates a TV folder and its directory when the main folder is free', async () => {
    const result = await subfolderModule.create('TV Shows', { layout: 'tv' });

    expect(result).toEqual({ name: 'TV Shows', layout: 'tv', created: true });
    expect(filesystem.ensureDir).toHaveBeenCalledWith('/data/__TV Shows');
    expect(Subfolder.create).toHaveBeenCalledWith({ name: 'TV Shows', layout: 'tv' });
    expect(libraryLayouts.noteFolder).toHaveBeenCalledWith('TV Shows', 'tv');
  });

  test('an existing row with the same layout answers with the row spelling and inserts nothing', async () => {
    Subfolder.findOne.mockResolvedValue({ name: 'TV Shows', layout: 'tv' });

    const result = await subfolderModule.create('tv shows', { layout: 'tv' });

    expect(result).toEqual({ name: 'TV Shows', layout: 'tv', created: false });
    expect(Subfolder.create).not.toHaveBeenCalled();
  });

  test('a row with the other layout is LAYOUT_FIXED', async () => {
    Subfolder.findOne.mockResolvedValue({ name: 'Kids', layout: 'videos' });

    await expect(subfolderModule.create('Kids', { layout: 'tv' })).rejects.toMatchObject({
      status: 409,
      code: 'LAYOUT_FIXED',
      message: '__Kids already exists as a Videos folder. A folder\'s type cannot be changed.',
    });
  });

  test('reads the database row, not the layout cache', async () => {
    libraryLayouts.tvFolderNames.mockReturnValue([]);
    Subfolder.findOne.mockResolvedValue({ name: 'TV Shows', layout: 'tv' });

    await expect(subfolderModule.create('TV Shows', { layout: 'videos' })).rejects.toMatchObject({
      status: 409,
      code: 'LAYOUT_FIXED',
    });
  });

  test('a name known only as the default folder cannot become a TV folder', async () => {
    configModule.getDefaultSubfolder.mockReturnValue('Stuff');

    await expect(subfolderModule.create('stuff', { layout: 'tv' })).rejects.toMatchObject({
      status: 409,
      code: 'LAYOUT_FIXED',
    });
    expect(Subfolder.create).not.toHaveBeenCalled();
    expect(libraryRootCheck.downloadsFolderBlock).not.toHaveBeenCalled();
  });

  test('a directory with entries is FOLDER_NOT_EMPTY', async () => {
    fs.promises.readdir.mockResolvedValue(['.hidden']);

    await expect(subfolderModule.create('TV Shows', { layout: 'tv' })).rejects.toMatchObject({
      status: 409,
      code: 'FOLDER_NOT_EMPTY',
      message: '__TV Shows already has files in it. A TV shows folder has to start empty.',
    });
    expect(Subfolder.create).not.toHaveBeenCalled();
    expect(libraryRootCheck.downloadsFolderBlock).not.toHaveBeenCalled();
  });

  describe('downloads folder check', () => {
    const LIBRARY_UNAVAILABLE_MESSAGE =
      'The downloads folder looks unavailable right now. A TV shows folder cannot be added until it is back.';

    test('an unavailable downloads folder is LIBRARY_UNAVAILABLE and nothing is created', async () => {
      libraryRootCheck.downloadsFolderBlock.mockResolvedValue({
        ok: false, reason: 'empty', path: '/data', message: 'The downloads folder is empty.',
      });

      await expect(subfolderModule.create('TV Shows', { layout: 'tv' })).rejects.toMatchObject({
        status: 409,
        code: 'LIBRARY_UNAVAILABLE',
        message: LIBRARY_UNAVAILABLE_MESSAGE,
      });
      expect(describeMainFolderUse).not.toHaveBeenCalled();
      expect(filesystem.ensureDir).not.toHaveBeenCalled();
      expect(Subfolder.create).not.toHaveBeenCalled();
      expect(libraryLayouts.noteFolder).not.toHaveBeenCalled();
    });

    test('with no block reported, the TV folder is created as before', async () => {
      const result = await subfolderModule.create('TV Shows', { layout: 'tv' });

      expect(libraryRootCheck.downloadsFolderBlock).toHaveBeenCalledWith('/data', Video);
      expect(describeMainFolderUse).toHaveBeenCalled();
      expect(filesystem.ensureDir).toHaveBeenCalledWith('/data/__TV Shows');
      expect(result).toEqual({ name: 'TV Shows', layout: 'tv', created: true });
    });

    test('a new install with an empty __Videos and no videos on record can add a TV folder', async () => {
      // checkLibraryAvailable fails this library ('subfolder-empty' for the
      // empty __Videos a new install creates; 'empty' for an empty root), so
      // create asks the download pause's check, which blocks only a failure
      // of the downloads folder itself that covers videos on record.
      libraryRootCheck.checkLibraryAvailable.mockResolvedValue({
        ok: false, reason: 'subfolder-empty', path: '/data/__Videos', message: 'The subfolder __Videos is empty.',
      });
      libraryRootCheck.downloadsFolderBlock.mockResolvedValue(null);

      const result = await subfolderModule.create('TV Shows', { layout: 'tv' });

      expect(result).toEqual({ name: 'TV Shows', layout: 'tv', created: true });
      expect(Subfolder.create).toHaveBeenCalledWith({ name: 'TV Shows', layout: 'tv' });
    });

    test('a check that throws fails open with a warning', async () => {
      const err = new Error('database unavailable');
      libraryRootCheck.downloadsFolderBlock.mockRejectedValue(err);

      const result = await subfolderModule.create('TV Shows', { layout: 'tv' });

      expect(result).toEqual({ name: 'TV Shows', layout: 'tv', created: true });
      expect(logger.warn).toHaveBeenCalledWith({ err }, expect.any(String));
      expect(filesystem.ensureDir).toHaveBeenCalledWith('/data/__TV Shows');
    });
  });

  test('an existing empty directory is accepted', async () => {
    fs.promises.readdir.mockResolvedValue([]);

    const result = await subfolderModule.create('TV Shows', { layout: 'tv' });

    expect(result.created).toBe(true);
  });

  test('main folder in use is MAIN_FOLDER_IN_USE with the usage attached', async () => {
    const usage = { inUse: true, channels: 2, playlists: 0, isDefault: false, folders: [] };
    describeMainFolderUse.mockResolvedValue(usage);

    const err = await subfolderModule.create('TV Shows', { layout: 'tv' }).catch((e) => e);

    expect(err).toMatchObject({ status: 409, code: 'MAIN_FOLDER_IN_USE' });
    expect(err.mainFolder).toEqual(usage);
    expect(filesystem.ensureDir).not.toHaveBeenCalled();
    expect(Subfolder.create).not.toHaveBeenCalled();
  });

  test('rejects an unknown layout', async () => {
    await expect(subfolderModule.create('X', { layout: 'movies' })).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_LAYOUT',
      message: 'layout must be "videos" or "tv"',
    });
  });

  test('a unique-constraint race re-reads the row', async () => {
    const err = new Error('dup'); err.name = 'SequelizeUniqueConstraintError';
    Subfolder.create.mockRejectedValueOnce(err);
    Subfolder.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ name: 'Kids', layout: 'videos' });

    await expect(subfolderModule.create('kids')).resolves.toEqual({ name: 'Kids', layout: 'videos', created: false });
  });
});
