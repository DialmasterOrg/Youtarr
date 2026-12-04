jest.mock('../../../models/channel', () => ({ count: jest.fn() }));
jest.mock('../../../models/playlist', () => ({ count: jest.fn() }));
jest.mock('../../../models/video', () => ({ findAll: jest.fn() }));
jest.mock('../../configModule', () => ({
  directoryPath: '/library',
  getDefaultSubfolder: jest.fn(),
}));
jest.mock('fs', () => ({
  promises: { readdir: jest.fn() },
}));

const { Op } = require('sequelize');

describe('mainFolder.describeMainFolderUse', () => {
  let Channel;
  let Playlist;
  let Video;
  let configModule;
  let fs;
  let describeMainFolderUse;

  const dir = (name) => ({ name, isDirectory: () => true, isSymbolicLink: () => false });
  const file = (name) => ({ name, isDirectory: () => false, isSymbolicLink: () => false });
  const symlink = (name) => ({ name, isDirectory: () => false, isSymbolicLink: () => true });

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    Channel = require('../../../models/channel');
    Playlist = require('../../../models/playlist');
    Video = require('../../../models/video');
    configModule = require('../../configModule');
    fs = require('fs');
    ({ describeMainFolderUse } = require('../mainFolder'));

    Channel.count.mockResolvedValue(0);
    Playlist.count.mockResolvedValue(0);
    Video.findAll.mockResolvedValue([]);
    configModule.getDefaultSubfolder.mockReturnValue('Videos');
    fs.promises.readdir.mockResolvedValue([dir('__Videos'), dir('.arr-staging')]);
  });

  test('reports nothing in use when nothing points at the main folder', async () => {
    await expect(describeMainFolderUse()).resolves.toEqual({
      inUse: false, channels: 0, playlists: 0, isDefault: false, folders: [],
    });
  });

  test('counts channels and playlists on the main folder and an empty default', async () => {
    Channel.count.mockResolvedValue(2);
    Playlist.count.mockResolvedValue(1);
    configModule.getDefaultSubfolder.mockReturnValue(null);

    const result = await describeMainFolderUse();

    expect(result).toEqual({ inUse: true, channels: 2, playlists: 1, isDefault: true, folders: [] });
  });

  test('counts every channel and playlist, enabled or not, with an unset or root folder', async () => {
    await describeMainFolderUse();

    const { where } = Channel.count.mock.calls[0][0];
    expect(where).toEqual({ sub_folder: { [Op.or]: [null, '', '##ROOT##'] } });
    expect(Playlist.count.mock.calls[0][0].where).toEqual({ default_sub_folder: { [Op.or]: [null, '', '##ROOT##'] } });
  });

  test('lists top-level folders that hold videos rows', async () => {
    fs.promises.readdir.mockResolvedValue([dir('Chan A'), dir('Chan B'), dir('Stray'), dir('__Kids')]);
    Video.findAll.mockResolvedValue([
      { filePath: '/library/Chan A/Chan A - x [abcdefghijk]/v.mp4', audioFilePath: null },
      { filePath: '/library/Gone/v.mp4', audioFilePath: null },
      { filePath: '/library/__Kids/Chan C/v.mp4', audioFilePath: null },
    ]);

    const result = await describeMainFolderUse();

    expect(result.folders).toEqual(['Chan A']);
    expect(result.inUse).toBe(true);
    expect(Video.findAll).toHaveBeenCalledTimes(1);
    expect(Video.findAll).toHaveBeenCalledWith(expect.objectContaining({
      attributes: ['filePath', 'audioFilePath'],
      raw: true,
    }));
  });

  test('counts a folder when only the audio file is under it', async () => {
    fs.promises.readdir.mockResolvedValue([dir('Chan B')]);
    Video.findAll.mockResolvedValue([
      { filePath: null, audioFilePath: '/library/Chan B/a/a.mp3' },
    ]);

    expect((await describeMainFolderUse()).folders).toEqual(['Chan B']);
  });

  test('skips dot entries, the staging folder and files no row points at, and sorts the names', async () => {
    fs.promises.readdir.mockResolvedValue([
      dir('Zed'), dir('.hidden'), file('.loose [abcdefghijk].mp4'), dir('.arr-staging'), file('notes.txt'), dir('Alpha'),
    ]);
    Video.findAll.mockResolvedValue([
      { filePath: '/library/Zed/v.mp4', audioFilePath: null },
      { filePath: '/library/.hidden/v.mp4', audioFilePath: null },
      { filePath: '/library/.loose [abcdefghijk].mp4', audioFilePath: null },
      { filePath: '/library/.arr-staging/v.mp4', audioFilePath: null },
      { filePath: '/library/Alpha/v.mp4', audioFilePath: null },
    ]);

    expect((await describeMainFolderUse()).folders).toEqual(['Alpha', 'Zed']);
  });

  test('counts a video file saved directly in the downloads folder', async () => {
    fs.promises.readdir.mockResolvedValue([file('loose [abc].mp4'), dir('__Videos')]);
    Video.findAll.mockResolvedValue([{ filePath: '/library/loose [abc].mp4', audioFilePath: null }]);

    const result = await describeMainFolderUse();

    expect(result.folders).toEqual(['loose [abc].mp4']);
    expect(result.inUse).toBe(true);
  });

  test('counts a symlinked channel folder that holds videos rows', async () => {
    fs.promises.readdir.mockResolvedValue([symlink('Linked Chan')]);
    Video.findAll.mockResolvedValue([{ filePath: '/library/Linked Chan/Linked Chan - x [abcdefghijk]/v.mp4', audioFilePath: null }]);

    expect((await describeMainFolderUse()).folders).toEqual(['Linked Chan']);
  });

  test('ignores paths outside the root and a sibling that shares its prefix', async () => {
    fs.promises.readdir.mockResolvedValue([dir('Chan A')]);
    Video.findAll.mockResolvedValue([
      { filePath: '/library2/Chan A/v.mp4', audioFilePath: null },
      { filePath: '/elsewhere/Chan A/v.mp4', audioFilePath: null },
    ]);

    expect((await describeMainFolderUse()).folders).toEqual([]);
  });

  test('treats a downloads folder that does not exist as holding nothing', async () => {
    fs.promises.readdir.mockRejectedValue(Object.assign(new Error('gone'), { code: 'ENOENT' }));
    Video.findAll.mockResolvedValue([{ filePath: '/library/Chan A/v.mp4', audioFilePath: null }]);
    Channel.count.mockResolvedValue(1);

    await expect(describeMainFolderUse()).resolves.toEqual({
      inUse: true, channels: 1, playlists: 0, isDefault: false, folders: [],
    });
  });

  test('rejects when the downloads folder cannot be listed for another reason', async () => {
    const error = Object.assign(new Error('denied'), { code: 'EACCES' });
    fs.promises.readdir.mockRejectedValue(error);

    await expect(describeMainFolderUse()).rejects.toBe(error);
  });
});
