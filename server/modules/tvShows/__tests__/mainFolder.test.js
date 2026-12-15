jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock('../../../models/channel', () => ({ count: jest.fn() }));
jest.mock('../../../models/playlist', () => ({ count: jest.fn() }));
jest.mock('../../../models/video', () => ({ findAll: jest.fn(), sequelize: { query: jest.fn() } }));
jest.mock('../../configModule', () => ({
  directoryPath: '',
  getDefaultSubfolder: jest.fn(),
}));

const fs = require('fs');
const os = require('os');
const path = require('path');
const { Op, QueryTypes } = require('sequelize');
const { useVideosTable } = require('./fixtures/videosTable');

describe('tvShows/mainFolder', () => {
  let base;
  let root;
  let Channel;
  let Playlist;
  let Video;
  let configModule;
  let mainFolder;

  beforeEach(async () => {
    jest.resetModules();
    jest.clearAllMocks();
    base = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'main-folder-'));
    root = path.join(base, 'library');
    await fs.promises.mkdir(root);
    Channel = require('../../../models/channel');
    Playlist = require('../../../models/playlist');
    Video = require('../../../models/video');
    configModule = require('../../configModule');
    configModule.directoryPath = root;
    mainFolder = require('../mainFolder');

    Channel.count.mockResolvedValue(0);
    Playlist.count.mockResolvedValue(0);
    configModule.getDefaultSubfolder.mockReturnValue('Videos');
    useVideosTable(Video, []);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await fs.promises.rm(base, { recursive: true, force: true });
  });

  const at = (...segments) => path.join(root, ...segments);
  const mkdir = (rel) => fs.mkdirSync(at(rel), { recursive: true });
  const write = (rel, content = 'x') => {
    fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
    fs.writeFileSync(at(rel), content);
  };
  const row = (id, filePath, audioFilePath = null) => ({
    id, youtubeId: `vid${String(id).padStart(8, '0')}`, filePath, audioFilePath,
  });

  describe('describeMainFolderUse', () => {
    test('reports nothing in use when nothing points at the main folder', async () => {
      mkdir('__Videos');
      mkdir('.arr-staging');

      await expect(mainFolder.describeMainFolderUse()).resolves.toEqual({
        inUse: false, channels: 0, playlists: 0, isDefault: false, folders: [],
      });
    });

    test('counts channels and playlists on the main folder and an empty default', async () => {
      Channel.count.mockResolvedValue(2);
      Playlist.count.mockResolvedValue(1);
      configModule.getDefaultSubfolder.mockReturnValue(null);

      const result = await mainFolder.describeMainFolderUse();

      expect(result).toEqual({ inUse: true, channels: 2, playlists: 1, isDefault: true, folders: [] });
    });

    test('counts every channel and playlist, enabled or not, with an unset or root folder', async () => {
      await mainFolder.describeMainFolderUse();

      const { where } = Channel.count.mock.calls[0][0];
      expect(where).toEqual({ sub_folder: { [Op.or]: [null, '', '##ROOT##'] } });
      expect(Playlist.count.mock.calls[0][0].where).toEqual({ default_sub_folder: { [Op.or]: [null, '', '##ROOT##'] } });
    });

    test('lists top-level folders that hold videos rows without loading the rows', async () => {
      mkdir('Chan A');
      mkdir('Chan B');
      mkdir('Stray');
      mkdir('__Kids');
      useVideosTable(Video, [
        row(1, at('Chan A', 'Chan A - x [abcdefghijk]', 'v.mp4')),
        row(2, at('Gone', 'v.mp4')),
        row(3, at('__Kids', 'Chan C', 'v.mp4')),
      ]);

      const result = await mainFolder.describeMainFolderUse();

      expect(result.folders).toEqual(['Chan A']);
      expect(result.inUse).toBe(true);
      expect(Video.findAll).not.toHaveBeenCalled();
      expect(Video.sequelize.query).toHaveBeenCalledTimes(2);
      for (const [sql, options] of Video.sequelize.query.mock.calls) {
        expect(sql).toMatch(/SELECT DISTINCT/);
        expect(sql).not.toContain(root);
        expect(options.type).toBe(QueryTypes.SELECT);
      }
    });

    test('does not count a folder that rows point into but that is gone from disk', async () => {
      mkdir('__Videos');
      useVideosTable(Video, [row(1, at('Gone', 'Gone - x [abcdefghijk]', 'v.mp4'))]);

      await expect(mainFolder.describeMainFolderUse()).resolves.toEqual({
        inUse: false, channels: 0, playlists: 0, isDefault: false, folders: [],
      });
    });

    test('counts a folder when only the audio file is under it', async () => {
      mkdir('Chan B');
      useVideosTable(Video, [row(1, null, at('Chan B', 'a', 'a.mp3'))]);

      expect((await mainFolder.describeMainFolderUse()).folders).toEqual(['Chan B']);
    });

    test('skips dot entries, the staging folder and files no row points at, and sorts the names', async () => {
      mkdir('Zed');
      mkdir('.hidden');
      write('.loose [abcdefghijk].mp4');
      mkdir('.arr-staging');
      write('notes.txt');
      mkdir('Alpha');
      useVideosTable(Video, [
        row(1, at('Zed', 'v.mp4')),
        row(2, at('.hidden', 'v.mp4')),
        row(3, at('.loose [abcdefghijk].mp4')),
        row(4, at('.arr-staging', 'v.mp4')),
        row(5, at('Alpha', 'v.mp4')),
      ]);

      expect((await mainFolder.describeMainFolderUse()).folders).toEqual(['Alpha', 'Zed']);
    });

    test('counts a video file saved directly in the downloads folder', async () => {
      write('loose [abc].mp4');
      mkdir('__Videos');
      useVideosTable(Video, [row(1, at('loose [abc].mp4'))]);

      const result = await mainFolder.describeMainFolderUse();

      expect(result.folders).toEqual(['loose [abc].mp4']);
      expect(result.inUse).toBe(true);
    });

    test('counts a symlinked channel folder that holds videos rows', async () => {
      const elsewhere = path.join(base, 'elsewhere');
      fs.mkdirSync(elsewhere);
      fs.symlinkSync(elsewhere, at('Linked Chan'));
      useVideosTable(Video, [row(1, at('Linked Chan', 'Linked Chan - x [abcdefghijk]', 'v.mp4'))]);

      expect((await mainFolder.describeMainFolderUse()).folders).toEqual(['Linked Chan']);
    });

    test('ignores paths outside the root and a sibling that shares its prefix', async () => {
      mkdir('Chan A');
      useVideosTable(Video, [
        row(1, path.join(`${root}2`, 'Chan A', 'v.mp4')),
        row(2, path.join(base, 'elsewhere', 'Chan A', 'v.mp4')),
      ]);

      expect((await mainFolder.describeMainFolderUse()).folders).toEqual([]);
    });

    test('matches a downloads folder whose name holds % or _ only to itself', async () => {
      root = path.join(base, 'my_lib%');
      configModule.directoryPath = root;
      mkdir('Chan A');
      useVideosTable(Video, [row(1, path.join(base, 'myXlib100', 'Chan A', 'v.mp4'))]);

      expect((await mainFolder.describeMainFolderUse()).folders).toEqual([]);
      expect(Video.sequelize.query.mock.calls[0][1].replacements.prefix).toMatch(/my\\_lib\\%\/%$/);
    });

    test('lists folders under a downloads folder setting that is not normalized', async () => {
      configModule.directoryPath = `${base}${path.sep}.${path.sep}library${path.sep}`;
      mkdir('Chan A');
      useVideosTable(Video, [row(1, at('Chan A', 'v.mp4'))]);

      expect((await mainFolder.describeMainFolderUse()).folders).toEqual(['Chan A']);
    });

    test('finds a folder by its own spelling when rows also name it in another case', async () => {
      mkdir('chan');
      useVideosTable(Video, [
        row(1, at('Chan', 'v.mp4')),
        row(2, at('chan', 'w.mp4')),
      ]);

      expect((await mainFolder.describeMainFolderUse()).folders).toEqual(['chan']);
    });

    test('treats a downloads folder that does not exist as holding nothing', async () => {
      configModule.directoryPath = path.join(base, 'absent');
      useVideosTable(Video, [row(1, path.join(base, 'absent', 'Chan A', 'v.mp4'))]);
      Channel.count.mockResolvedValue(1);

      await expect(mainFolder.describeMainFolderUse()).resolves.toEqual({
        inUse: true, channels: 1, playlists: 0, isDefault: false, folders: [],
      });
    });

    test('rejects when the downloads folder cannot be listed for another reason', async () => {
      const error = Object.assign(new Error('denied'), { code: 'EACCES' });
      jest.spyOn(fs.promises, 'readdir').mockRejectedValue(error);

      await expect(mainFolder.describeMainFolderUse()).rejects.toBe(error);
    });
  });

  describe('topLevelRowCounts', () => {
    test('counts each row once per top-level entry it has a file in', async () => {
      useVideosTable(Video, [
        row(1, at('Chan A', 'a [aaaaaaaaaaa]', 'a.mp4'), at('Chan A', 'a [aaaaaaaaaaa]', 'a.mp3')),
        row(2, at('Chan A', 'b.mp4')),
        row(3, at('Chan A', 'c.mp4'), at('Chan B', 'c.mp3')),
        row(4, at('loose [ddddddddddd].mp4')),
        row(5, at('__Kids', 'Chan C', 'e.mp4')),
        row(6, path.join(base, 'elsewhere', 'Chan A', 'f.mp4')),
      ]);

      const counts = await mainFolder.topLevelRowCounts();

      expect(counts).toEqual(new Map([
        ['Chan A', 3],
        ['Chan B', 1],
        ['loose [ddddddddddd].mp4', 1],
        ['__Kids', 1],
      ]));
    });

    test('counts under a downloads folder setting that is not normalized', async () => {
      configModule.directoryPath = `${base}${path.sep}.${path.sep}library${path.sep}`;
      useVideosTable(Video, [row(1, at('Chan A', 'v.mp4'))]);

      expect(await mainFolder.topLevelRowCounts()).toEqual(new Map([['Chan A', 1]]));
    });

    test('counts only rows not removed when asked for videos present', async () => {
      useVideosTable(Video, [
        row(1, at('Chan A', 'v.mp4')),
        { ...row(2, at('Chan A', 'w.mp4')), removed: true },
        { ...row(3, at('Gone', 'x.mp4')), removed: true },
      ]);

      expect(await mainFolder.topLevelRowCounts({ presentOnly: true })).toEqual(new Map([['Chan A', 1]]));
      expect(await mainFolder.topLevelRowCounts()).toEqual(new Map([['Chan A', 2], ['Gone', 1]]));
    });

    test('counts folders whose names differ only in case apart', async () => {
      useVideosTable(Video, [
        row(1, at('Chan', 'v.mp4')),
        row(2, at('chan', 'w.mp4')),
        row(3, at('chan', 'x.mp4')),
      ]);

      expect(await mainFolder.topLevelRowCounts()).toEqual(new Map([['Chan', 1], ['chan', 2]]));
    });

    test('reads the counts in one parameterized query', async () => {
      await mainFolder.topLevelRowCounts();

      expect(Video.findAll).not.toHaveBeenCalled();
      expect(Video.sequelize.query).toHaveBeenCalledTimes(1);
      const [sql, options] = Video.sequelize.query.mock.calls[0];
      expect(sql).not.toContain(root);
      expect(options).toEqual({
        replacements: {
          prefix: `${`${root}${path.sep}`.replace(/[\\%_]/g, '\\$&')}%`,
          start: Array.from(root).length + 2,
          sep: path.sep,
          presentOnly: 0,
        },
        type: QueryTypes.SELECT,
      });
    });
  });
});
