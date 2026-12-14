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
  tvFolderName: jest.fn(() => null),
}));
jest.mock('../tvShows/mainFolder', () => ({ describeMainFolderUse: jest.fn() }));
jest.mock('../libraryRootCheck', () => ({ downloadsFolderBlock: jest.fn(), checkLibraryAvailable: jest.fn() }));
jest.mock('../../models/video', () => ({ name: 'Video' }));
jest.mock('../../models/channel', () => ({ count: jest.fn(), findAll: jest.fn(), update: jest.fn() }));
jest.mock('../../models/playlist', () => ({ count: jest.fn(), findAll: jest.fn(), update: jest.fn() }));
jest.mock('../../models/tvshow', () => ({ findAll: jest.fn(), update: jest.fn() }));
jest.mock('../../db', () => ({ sequelize: { transaction: jest.fn() } }));
jest.mock('../tvShows/folderVideos', () => ({ videosInFolder: jest.fn(), countVideosByFolder: jest.fn() }));
jest.mock('../configModule', () => ({
  getDefaultSubfolder: jest.fn(),
  getConfig: jest.fn(),
  updateConfig: jest.fn(),
  directoryPath: '/data',
}));
jest.mock('../filesystem', () => ({
  buildSubfolderSegment: (n) => (n ? `__${n}` : null),
  directoryHasFiles: jest.fn(),
  removeIfEmpty: jest.fn(),
  ensureDir: jest.fn(),
  listDirectory: jest.fn(),
  isIgnorableEntry: (name) => name === 'poster.jpg',
  // Same lexical check as directoryManager's.
  isStrictlyInside: (dirPath, baseDir) => {
    const relative = require('path').relative(baseDir, dirPath);
    return Boolean(relative) && !relative.startsWith('..') && !require('path').isAbsolute(relative);
  },
}));

const Subfolder = require('../../models/subfolder');
const Channel = require('../../models/channel');
const Playlist = require('../../models/playlist');
const TvShow = require('../../models/tvshow');
const { sequelize } = require('../../db');
const folderVideos = require('../tvShows/folderVideos');
const configModule = require('../configModule');
const filesystem = require('../filesystem');
const fs = require('fs');
const libraryLayouts = require('../tvShows/libraryLayouts');
const { describeMainFolderUse } = require('../tvShows/mainFolder');
const libraryRootCheck = require('../libraryRootCheck');
const Video = require('../../models/video');
const logger = require('../../logger');

// Model answers filtered by the where clause, ignoring case like the
// database collation.
const matches = (row, where = {}) => Object.entries(where).every(([key, value]) => {
  if (Array.isArray(value)) return value.includes(row[key]);
  if (typeof value === 'string' && typeof row[key] === 'string') return value.toLowerCase() === row[key].toLowerCase();
  return row[key] === value;
});
const answerWith = (rows) => async ({ where } = {}) => rows.filter((row) => matches(row, where));
const dirent = (name, isDir = true) => ({ name, isDirectory: () => isDir });
const onRecord = (count, channelId, folder, extra = {}) => Array.from({ length: count }, (_, i) => ({
  id: i + 1,
  youtubeId: `yt${channelId}${i}`,
  channel_id: channelId,
  youTubeChannelName: folder,
  youTubeVideoName: `Video ${i}`,
  filePath: `/data/__Kids/${folder}/Video ${i} [yt${i}].mp4`,
  audioFilePath: null,
  last_downloaded_at: null,
  libraryRoot: '/data/__Kids',
  ...extra,
}));

function noUsage() {
  Channel.findAll.mockImplementation(answerWith([]));
  Playlist.findAll.mockImplementation(answerWith([]));
  TvShow.findAll.mockImplementation(answerWith([]));
  folderVideos.videosInFolder.mockResolvedValue([]);
  filesystem.directoryHasFiles.mockResolvedValue(false);
  filesystem.listDirectory.mockResolvedValue([]);
  configModule.getDefaultSubfolder.mockReturnValue(null);
  configModule.getConfig.mockReturnValue({ plexSubfolderLibraryMappings: [] });
}

// An unsubscribed TV channel with an active show, an unfollowed playlist and
// a Plex mapping, over an empty directory.
function tvFolderToReset() {
  Channel.findAll.mockImplementation(answerWith([
    { channel_id: 'UC7', uploader: 'Maker', title: 'Maker Channel', sub_folder: 'TV Shows', enabled: false },
  ]));
  Playlist.findAll.mockImplementation(answerWith([
    { playlist_id: 'PL9', title: 'Mix', default_sub_folder: 'TV Shows', enabled: false },
  ]));
  TvShow.findAll.mockImplementation(answerWith([
    { id: 3, kind: 'channel', channel_id: 'UC7', library_folder: 'TV Shows', folder_name: 'Maker', retired_at: null },
  ]));
  configModule.getConfig.mockReturnValue({
    plexSubfolderLibraryMappings: [{ subfolder: 'TV Shows', libraryId: '12' }, { subfolder: 'Kids', libraryId: '3' }],
  });
}

let subfolderModule;
beforeEach(() => {
  jest.clearAllMocks();
  configModule.getDefaultSubfolder.mockReturnValue(null);
  configModule.getConfig.mockReturnValue({ plexSubfolderLibraryMappings: [] });
  libraryLayouts.tvFolderName.mockReturnValue(null);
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
        usage: { channels: 0, playlists: 0, isDefault: false, isNewChannelStart: false, plexMapped: false, hasFiles: false },
        deletable: true,
      },
    ]);
  });

  test('counts subscribed channels and followed playlists only', async () => {
    Subfolder.findAll.mockResolvedValue([{ name: 'Music' }]);
    Channel.findAll.mockImplementation(answerWith([
      { sub_folder: 'Music', enabled: true },
      { sub_folder: 'Music', enabled: false },
    ]));
    Playlist.findAll.mockImplementation(answerWith([{ default_sub_folder: 'Music', enabled: false }]));

    const [item] = await subfolderModule.getUsage();

    expect(item.usage.channels).toBe(1);
    expect(item.usage.playlists).toBe(0);
  });

  test('a Plex-mapped, otherwise unused empty subfolder is deletable', async () => {
    Subfolder.findAll.mockResolvedValue([{ name: 'Movies' }]);
    configModule.getConfig.mockReturnValue({ plexSubfolderLibraryMappings: [{ subfolder: 'Movies', libraryId: '5' }] });

    const [item] = await subfolderModule.getUsage();

    expect(item.usage.plexMapped).toBe(true);
    expect(item.deletable).toBe(true);
  });

  test('never reads the videos on record', async () => {
    Subfolder.findAll.mockResolvedValue([{ name: 'Kids' }]);

    const [item] = await subfolderModule.getUsage();

    expect(folderVideos.countVideosByFolder).not.toHaveBeenCalled();
    expect(folderVideos.videosInFolder).not.toHaveBeenCalled();
    expect(item.deletable).toBe(true);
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

  test('flags the TV shows folder new channels start in and is not deletable', async () => {
    Subfolder.findAll.mockResolvedValue([{ name: 'TV Shows', layout: 'tv' }]);
    libraryLayouts.tvFolderName.mockImplementation((name) => (name.toLowerCase() === 'tv shows' ? 'TV Shows' : null));
    configModule.getConfig.mockReturnValue({ plexSubfolderLibraryMappings: [], newChannelTvFolder: 'TV Shows' });

    const [item] = await subfolderModule.getUsage();

    expect(item.usage.isNewChannelStart).toBe(true);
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

describe('describeDeletion', () => {
  beforeEach(() => {
    noUsage();
  });

  test('names every blocker, including an unsubscribed channel whose videos are still there', async () => {
    Channel.findAll.mockImplementation(answerWith([
      { channel_id: 'UC1', uploader: 'Blippi', title: 'Blippi TV', sub_folder: 'Kids', enabled: true },
      { channel_id: 'UC2', uploader: null, title: 'Old Show', sub_folder: 'Kids', enabled: false },
    ]));
    Playlist.findAll.mockImplementation(answerWith([
      { playlist_id: 'PL1', title: 'Songs', default_sub_folder: 'Kids', enabled: true },
    ]));
    folderVideos.videosInFolder.mockResolvedValue(onRecord(2, 'UC2', 'Old Show'));
    filesystem.directoryHasFiles.mockResolvedValue(true);
    filesystem.listDirectory.mockResolvedValue([dirent('Old Show')]);

    const result = await subfolderModule.describeDeletion('Kids');

    expect(result).toEqual({
      deletable: false,
      blockers: [
        { code: 'channels', count: 1, items: [{ channelId: 'UC1', name: 'Blippi' }], more: 0 },
        { code: 'playlists', count: 1, items: [{ playlistId: 'PL1', name: 'Songs' }], more: 0 },
        {
          code: 'files',
          count: 2,
          items: [{ name: 'Old Show', videoCount: 2, channelId: 'UC2', channelName: 'Old Show', subscribed: false }],
          untracked: [],
          more: 0,
        },
      ],
      resets: { channels: [{ channelId: 'UC2', name: 'Old Show', retiresShow: false }], playlists: [] },
      removesPlexMapping: false,
    });
    expect(folderVideos.videosInFolder).toHaveBeenCalledWith('Kids');
  });

  test('videos on record block even when the directory reads empty', async () => {
    folderVideos.videosInFolder.mockResolvedValue(onRecord(5, 'UC5', 'Chan'));

    const result = await subfolderModule.describeDeletion('Kids');

    expect(result.deletable).toBe(false);
    expect(result.blockers).toEqual([{
      code: 'files',
      count: 5,
      items: [{ name: 'Chan', videoCount: 5, channelId: 'UC5', channelName: 'Chan', subscribed: null }],
      untracked: [],
      more: 0,
    }]);
    expect(filesystem.listDirectory).not.toHaveBeenCalled();
  });

  test('the owner of a show folder is the show row\'s channel', async () => {
    TvShow.findAll.mockImplementation(answerWith([
      { id: 4, kind: 'channel', channel_id: 'UC8', library_folder: 'Kids', folder_name: 'Renamed', retired_at: null },
    ]));
    Channel.findAll.mockImplementation(answerWith([
      { channel_id: 'UC8', uploader: 'Owner', title: 'Owner', sub_folder: 'Elsewhere', enabled: true },
    ]));
    folderVideos.videosInFolder.mockResolvedValue(onRecord(1, null, 'Renamed'));

    const { blockers } = await subfolderModule.describeDeletion('Kids');

    expect(blockers[0].items).toEqual([
      { name: 'Renamed', videoCount: 1, channelId: 'UC8', channelName: 'Owner', subscribed: true },
    ]);
  });

  describe('title shows', () => {
    const titleShow = { id: 6, kind: 'title', channel_id: 'UC9', library_folder: 'TV Shows', folder_name: 'Beyblade', retired_at: null };

    beforeEach(() => {
      Channel.findAll.mockImplementation(answerWith([
        { channel_id: 'UC9', uploader: 'Beyblade Official', title: 'Beyblade Official', sub_folder: 'TV Shows', enabled: false },
      ]));
    });

    test('a title show\'s folder is named with its channel', async () => {
      TvShow.findAll.mockImplementation(answerWith([titleShow]));
      folderVideos.videosInFolder.mockResolvedValue(onRecord(2, null, 'Beyblade'));

      const { blockers } = await subfolderModule.describeDeletion('TV Shows');

      expect(blockers[0].items).toEqual([
        { name: 'Beyblade', videoCount: 2, channelId: 'UC9', channelName: 'Beyblade Official', subscribed: false },
      ]);
      expect(TvShow.findAll).toHaveBeenCalledTimes(1);
    });

    test('an active title show alone does not make the reset retire a show', async () => {
      TvShow.findAll.mockImplementation(answerWith([titleShow]));

      const { resets } = await subfolderModule.describeDeletion('TV Shows');

      expect(resets.channels).toEqual([{ channelId: 'UC9', name: 'Beyblade Official', retiresShow: false }]);
    });
  });

  test('names files on disk that no video on record covers', async () => {
    filesystem.directoryHasFiles.mockImplementation(async (dirPath) => dirPath !== '/data/__Kids/Empty Folder');
    filesystem.listDirectory.mockResolvedValue([
      dirent('Some Folder'), dirent('Empty Folder'), dirent('poster.jpg', false),
    ]);

    const result = await subfolderModule.describeDeletion('Kids');

    expect(filesystem.listDirectory).toHaveBeenCalledWith('/data/__Kids');
    expect(result.blockers).toEqual([{ code: 'files', count: 0, items: [], untracked: ['Some Folder'], more: 0 }]);
  });

  test('names at most 20 items and counts the rest', async () => {
    const channels = Array.from({ length: 25 }, (_, i) => ({
      channel_id: `UC${String(i).padStart(2, '0')}`,
      uploader: `Channel ${String(i).padStart(2, '0')}`,
      sub_folder: 'Kids',
      enabled: true,
    }));
    Channel.findAll.mockImplementation(answerWith(channels));

    const { blockers } = await subfolderModule.describeDeletion('Kids');

    expect(blockers[0]).toMatchObject({ code: 'channels', count: 25, more: 5 });
    expect(blockers[0].items).toHaveLength(20);
    expect(blockers[0].items[0]).toEqual({ channelId: 'UC00', name: 'Channel 00' });
  });

  test('an empty folder with only unsubscribed and unfollowed users and a Plex mapping is deletable', async () => {
    tvFolderToReset();

    const result = await subfolderModule.describeDeletion('TV Shows');

    expect(result).toEqual({
      deletable: true,
      blockers: [],
      resets: {
        channels: [{ channelId: 'UC7', name: 'Maker', retiresShow: true }],
        playlists: [{ playlistId: 'PL9', name: 'Mix' }],
      },
      removesPlexMapping: true,
    });
  });
});

describe('a stored name that leads out of the downloads folder', () => {
  const OUTSIDE = 'x/../../outside';
  const diskCalls = () => [filesystem.directoryHasFiles, filesystem.listDirectory, filesystem.removeIfEmpty]
    .flatMap((mock) => mock.mock.calls.map(([dirPath]) => dirPath));

  beforeEach(() => {
    noUsage();
    filesystem.directoryHasFiles.mockResolvedValue(true);
    filesystem.listDirectory.mockResolvedValue([dirent('passwd', false)]);
    configModule.getDefaultSubfolder.mockReturnValue(OUTSIDE);
  });

  test('the folder detail reports no files and no untracked entries, and reads nothing outside the downloads folder', async () => {
    folderVideos.videosInFolder.mockResolvedValue(onRecord(1, 'UC5', 'Chan'));

    const result = await subfolderModule.describeDeletion(OUTSIDE);

    expect(result.blockers.find((blocker) => blocker.code === 'files')).toMatchObject({ untracked: [] });
    expect(diskCalls()).toEqual([]);
  });

  test('the usage reports no files and reads nothing outside the downloads folder', async () => {
    Subfolder.findAll.mockResolvedValue([]);

    const [item] = await subfolderModule.getUsage();

    expect(item).toMatchObject({ name: OUTSIDE, usage: { hasFiles: false } });
    expect(diskCalls()).toEqual([]);
  });

  test('an ordinary name still reads its folder', async () => {
    Subfolder.findAll.mockResolvedValue([{ name: 'Kids' }]);
    configModule.getDefaultSubfolder.mockReturnValue(null);

    const [item] = await subfolderModule.getUsage();

    expect(item.usage.hasFiles).toBe(true);
    expect(diskCalls()).toEqual(['/data/__Kids']);
  });
});

describe('delete', () => {
  let tx;

  beforeEach(() => {
    noUsage();
    Subfolder.count.mockResolvedValue(1);
    Subfolder.destroy.mockResolvedValue(1);
    Channel.count.mockResolvedValue(0);
    Playlist.count.mockResolvedValue(0);
    Channel.update.mockResolvedValue([1]);
    Playlist.update.mockResolvedValue([1]);
    TvShow.update.mockResolvedValue([1]);
    tx = { rollback: jest.fn() };
    sequelize.transaction.mockImplementation(async (work) => {
      try {
        return await work(tx);
      } catch (err) {
        await tx.rollback();
        throw err;
      }
    });
  });

  test('deletes when empty and unused', async () => {
    const result = await subfolderModule.delete('Old');

    expect(result).toEqual({ resets: { channels: [], playlists: [] }, removedPlexMapping: false });
    expect(Subfolder.destroy).toHaveBeenCalledWith({ where: { name: 'Old' }, transaction: tx });
    expect(filesystem.removeIfEmpty).toHaveBeenCalledWith('/data/__Old');
    expect(libraryLayouts.forgetFolder).toHaveBeenCalledWith('Old');
    expect(Channel.update).not.toHaveBeenCalled();
    expect(Playlist.update).not.toHaveBeenCalled();
    expect(TvShow.update).not.toHaveBeenCalled();
    expect(configModule.updateConfig).not.toHaveBeenCalled();
  });

  test('404 when the name is not registered, not Plex-mapped and not the default folder', async () => {
    Subfolder.count.mockResolvedValue(0);
    await expect(subfolderModule.delete('Ghost')).rejects.toMatchObject({ status: 404 });
    expect(sequelize.transaction).not.toHaveBeenCalled();
  });

  test('a folder known only from a Plex mapping is deleted by removing the mapping', async () => {
    Subfolder.count.mockResolvedValue(0);
    configModule.getConfig.mockReturnValue({
      plexSubfolderLibraryMappings: [{ subfolder: 'Plex Only', libraryId: '4' }, { subfolder: 'Kids', libraryId: '3' }],
    });

    const result = await subfolderModule.delete('Plex Only');

    expect(result).toEqual({
      resets: { channels: [], playlists: [] },
      removedPlexMapping: true,
      plexSubfolderLibraryMappings: [{ subfolder: 'Kids', libraryId: '3' }],
    });
    expect(Subfolder.destroy).not.toHaveBeenCalled();
    expect(libraryLayouts.forgetFolder).not.toHaveBeenCalled();
    expect(configModule.updateConfig).toHaveBeenCalledWith({
      plexSubfolderLibraryMappings: [{ subfolder: 'Kids', libraryId: '3' }],
    });
    expect(filesystem.removeIfEmpty).toHaveBeenCalledWith('/data/__Plex Only');
  });

  test('a Plex mapping name that leads out of the downloads folder removes no directory', async () => {
    Subfolder.count.mockResolvedValue(0);
    configModule.getConfig.mockReturnValue({ plexSubfolderLibraryMappings: [{ subfolder: 'x/../../outside', libraryId: '4' }] });

    const result = await subfolderModule.delete('x/../../outside');

    expect(result.removedPlexMapping).toBe(true);
    expect(filesystem.directoryHasFiles).not.toHaveBeenCalled();
    expect(filesystem.removeIfEmpty).not.toHaveBeenCalled();
  });

  test('a folder known only as the default folder is refused 409', async () => {
    Subfolder.count.mockResolvedValue(0);
    configModule.getDefaultSubfolder.mockReturnValue('Spare');

    await expect(subfolderModule.delete('spare')).rejects.toMatchObject({
      status: 409,
      message: 'Subfolder is the global default and cannot be deleted',
      blockers: [{ code: 'default' }],
    });
    expect(sequelize.transaction).not.toHaveBeenCalled();
  });

  test('409 when a channel uses it', async () => {
    Channel.findAll.mockImplementation(answerWith([
      { channel_id: 'UC1', uploader: 'A', sub_folder: 'Used', enabled: true },
      { channel_id: 'UC2', uploader: 'B', sub_folder: 'Used', enabled: true },
    ]));
    await expect(subfolderModule.delete('Used')).rejects.toMatchObject({ status: 409 });
    expect(Subfolder.destroy).not.toHaveBeenCalled();
  });

  test('409 when a playlist uses it', async () => {
    Playlist.findAll.mockImplementation(answerWith([
      { playlist_id: 'PL1', title: 'A', default_sub_folder: 'Used', enabled: true },
      { playlist_id: 'PL2', title: 'B', default_sub_folder: 'Used', enabled: true },
    ]));
    await expect(subfolderModule.delete('Used')).rejects.toMatchObject({ status: 409 });
    expect(Subfolder.destroy).not.toHaveBeenCalled();
  });

  test('409 when it is the global default', async () => {
    configModule.getDefaultSubfolder.mockReturnValue('Used');
    await expect(subfolderModule.delete('used')).rejects.toMatchObject({ status: 409 });
  });

  test('409 while new channels start as TV shows in it', async () => {
    libraryLayouts.tvFolderName.mockImplementation((name) => (name.toLowerCase() === 'tv shows' ? 'TV Shows' : null));
    configModule.getConfig.mockReturnValue({ plexSubfolderLibraryMappings: [], newChannelTvFolder: 'TV Shows' });

    await expect(subfolderModule.delete('tv shows')).rejects.toMatchObject({
      status: 409,
      message: 'New channels start as TV shows in this subfolder, so it cannot be deleted',
      blockers: [{ code: 'newChannels' }],
    });
    expect(sequelize.transaction).not.toHaveBeenCalled();
  });

  test('a stale new-channel setting naming no TV shows folder does not block', async () => {
    configModule.getConfig.mockReturnValue({ plexSubfolderLibraryMappings: [], newChannelTvFolder: 'Spare' });

    await expect(subfolderModule.delete('Spare')).resolves.toMatchObject({ removedPlexMapping: false });
  });

  test('a Plex mapping does not block; the delete removes it', async () => {
    configModule.getConfig.mockReturnValue({ plexSubfolderLibraryMappings: [{ subfolder: 'Used', libraryId: '3' }] });

    await expect(subfolderModule.delete('used')).resolves.toMatchObject({
      removedPlexMapping: true,
      plexSubfolderLibraryMappings: [],
    });
    expect(Subfolder.destroy).toHaveBeenCalled();
    expect(configModule.updateConfig).toHaveBeenCalledWith({ plexSubfolderLibraryMappings: [] });
  });

  test('409 when the directory still holds files', async () => {
    filesystem.directoryHasFiles.mockResolvedValue(true);
    await expect(subfolderModule.delete('Full')).rejects.toMatchObject({ status: 409 });
  });

  test('resets, retires, removes the row in one transaction, then forgets the folder and its Plex mapping', async () => {
    tvFolderToReset();

    const result = await subfolderModule.delete('TV Shows');

    expect(Channel.update).toHaveBeenCalledWith(
      { sub_folder: '##USE_GLOBAL_DEFAULT##' },
      { where: { channel_id: ['UC7'], sub_folder: 'TV Shows', enabled: false }, transaction: tx }
    );
    expect(Playlist.update).toHaveBeenCalledWith(
      { default_sub_folder: '##USE_GLOBAL_DEFAULT##' },
      { where: { playlist_id: ['PL9'], default_sub_folder: 'TV Shows', enabled: false }, transaction: tx }
    );
    expect(TvShow.update).toHaveBeenCalledWith(
      { retired_at: expect.any(Date) },
      {
        where: { kind: 'channel', channel_id: ['UC7'], library_folder: 'TV Shows', retired_at: null },
        transaction: tx,
      }
    );
    expect(Channel.count).toHaveBeenCalledWith({ where: { sub_folder: 'TV Shows' }, transaction: tx });
    expect(Playlist.count).toHaveBeenCalledWith({ where: { default_sub_folder: 'TV Shows' }, transaction: tx });
    expect(Subfolder.destroy).toHaveBeenCalledWith({ where: { name: 'TV Shows' }, transaction: tx });
    expect(libraryLayouts.forgetFolder).toHaveBeenCalledWith('TV Shows');
    expect(configModule.updateConfig).toHaveBeenCalledWith({
      plexSubfolderLibraryMappings: [{ subfolder: 'Kids', libraryId: '3' }],
    });
    expect(logger.info).toHaveBeenCalledWith(
      { subfolder: 'TV Shows', libraryId: '12' },
      expect.any(String)
    );
    expect(filesystem.removeIfEmpty).toHaveBeenCalledWith('/data/__TV Shows');
    expect(result).toEqual({
      resets: {
        channels: [{ channelId: 'UC7', name: 'Maker', retiresShow: true }],
        playlists: [{ playlistId: 'PL9', name: 'Mix' }],
      },
      removedPlexMapping: true,
      plexSubfolderLibraryMappings: [{ subfolder: 'Kids', libraryId: '3' }],
    });
  });

  test('a channel re-subscribed after the description rolls the delete back with a 409 naming it', async () => {
    tvFolderToReset();
    const channelRows = [{ channel_id: 'UC7', uploader: 'Maker', sub_folder: 'TV Shows', enabled: false }];
    Channel.findAll.mockImplementation(answerWith(channelRows));
    Channel.update.mockImplementation(async () => {
      // Subscribed again just before the reset, which then matches no row.
      channelRows[0].enabled = true;
      return [0];
    });
    Channel.count.mockImplementation(async ({ where }) => (await answerWith(channelRows)({ where })).length);

    await expect(subfolderModule.delete('TV Shows')).rejects.toMatchObject({
      status: 409,
      message: 'Subfolder is in use by 1 channel(s)',
      blockers: [{ code: 'channels', count: 1, items: [{ channelId: 'UC7', name: 'Maker' }], more: 0 }],
    });

    expect(tx.rollback).toHaveBeenCalled();
    expect(Subfolder.destroy).not.toHaveBeenCalled();
    expect(libraryLayouts.forgetFolder).not.toHaveBeenCalled();
    expect(configModule.updateConfig).not.toHaveBeenCalled();
    expect(filesystem.removeIfEmpty).not.toHaveBeenCalled();
  });

  test('a user that appears during the delete without blocking it still rolls the delete back', async () => {
    const channelRows = [];
    Channel.findAll.mockImplementation(answerWith(channelRows));
    Channel.count.mockImplementation(async () => {
      // Pointed at the folder (unsubscribed) after the description.
      channelRows.push({ channel_id: 'UC3', uploader: 'Late', sub_folder: 'Old', enabled: false });
      return 1;
    });

    await expect(subfolderModule.delete('Old')).rejects.toMatchObject({
      status: 409,
      message: 'Subfolder\'s channels or playlists changed during the delete. Try again.',
      blockers: [],
    });
    expect(tx.rollback).toHaveBeenCalled();
    expect(Subfolder.destroy).not.toHaveBeenCalled();
  });

  test('a failing write rolls the transaction back and nothing after it runs', async () => {
    tvFolderToReset();
    const err = new Error('lock wait timeout');
    Playlist.update.mockRejectedValueOnce(err);

    await expect(subfolderModule.delete('TV Shows')).rejects.toBe(err);

    expect(tx.rollback).toHaveBeenCalled();
    expect(Subfolder.destroy).not.toHaveBeenCalled();
    expect(libraryLayouts.forgetFolder).not.toHaveBeenCalled();
    expect(configModule.updateConfig).not.toHaveBeenCalled();
    expect(filesystem.removeIfEmpty).not.toHaveBeenCalled();
  });

  test('with blockers it answers 409 with every blocker and writes nothing', async () => {
    tvFolderToReset();
    Channel.findAll.mockImplementation(answerWith([
      { channel_id: 'UC7', uploader: 'Maker', sub_folder: 'TV Shows', enabled: true },
    ]));

    await expect(subfolderModule.delete('TV Shows')).rejects.toMatchObject({
      status: 409,
      message: 'Subfolder is in use by 1 channel(s)',
      blockers: [{ code: 'channels', count: 1, items: [{ channelId: 'UC7', name: 'Maker' }], more: 0 }],
    });
    expect(sequelize.transaction).not.toHaveBeenCalled();
    expect(Channel.update).not.toHaveBeenCalled();
    expect(Playlist.update).not.toHaveBeenCalled();
    expect(TvShow.update).not.toHaveBeenCalled();
    expect(Subfolder.destroy).not.toHaveBeenCalled();
    expect(configModule.updateConfig).not.toHaveBeenCalled();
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

    test('a check that does not answer within 10 s lets the folder be added with a warning', async () => {
      jest.useFakeTimers();
      try {
        libraryRootCheck.downloadsFolderBlock.mockReturnValue(new Promise(() => {}));
        let settled = false;
        const pending = subfolderModule.create('TV Shows', { layout: 'tv' });
        pending.then(() => { settled = true; });

        await jest.advanceTimersByTimeAsync(10 * 1000 - 1);
        expect(settled).toBe(false);
        await jest.advanceTimersByTimeAsync(1);

        await expect(pending).resolves.toEqual({ name: 'TV Shows', layout: 'tv', created: true });
        expect(logger.warn).toHaveBeenCalledWith({ timeoutMs: 10 * 1000 }, expect.any(String));
        expect(filesystem.ensureDir).toHaveBeenCalledWith('/data/__TV Shows');
      } finally {
        jest.useRealTimers();
      }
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

  describe('while downloads are being moved', () => {
    const MOVING = { status: 409, code: 'REORGANIZE_RUNNING', message: 'Downloads are being moved. Try again when that finishes.' };
    const reorganizeLock = require('../reorganize/reorganizeLock');
    let token;

    beforeEach(() => {
      token = reorganizeLock.acquire({ label: 'the main folder' });
    });

    afterEach(() => {
      reorganizeLock.release(token);
    });

    test('refuses a TV folder before reading anything', async () => {
      await expect(subfolderModule.create('X', { layout: 'tv' })).rejects.toMatchObject(MOVING);
      expect(Subfolder.findOne).not.toHaveBeenCalled();
      expect(Subfolder.create).not.toHaveBeenCalled();
    });

    test('creates the TV folder the move itself adds', async () => {
      const result = await subfolderModule.create('TV Shows', { layout: 'tv', reorganizing: true });

      expect(result).toEqual({ name: 'TV Shows', layout: 'tv', created: true });
    });

    test('creates a Videos folder', async () => {
      await expect(subfolderModule.create('Kids')).resolves.toEqual({ name: 'Kids', layout: 'videos', created: true });
    });
  });
});

describe('delete while downloads are being moved', () => {
  test('refuses before reading anything', async () => {
    const reorganizeLock = require('../reorganize/reorganizeLock');
    const token = reorganizeLock.acquire({ label: 'Chan' });

    try {
      await expect(subfolderModule.delete('X')).rejects.toMatchObject({
        status: 409, code: 'REORGANIZE_RUNNING', message: 'Downloads are being moved. Try again when that finishes.',
      });
      expect(Subfolder.count).not.toHaveBeenCalled();
    } finally {
      reorganizeLock.release(token);
    }
  });
});
