jest.mock('../../../models/channel', () => ({ findAll: jest.fn() }));
jest.mock('../../../models/playlist', () => ({ findAll: jest.fn() }));
jest.mock('../../configModule', () => ({ getDefaultSubfolder: jest.fn(), getConfig: jest.fn() }));
jest.mock('../folderVideos', () => ({ countVideosByFolder: jest.fn() }));
jest.mock('../libraryLayouts', () => ({ tvFolderName: jest.fn() }));

const Channel = require('../../../models/channel');
const Playlist = require('../../../models/playlist');
const configModule = require('../../configModule');
const folderVideos = require('../folderVideos');
const libraryLayouts = require('../libraryLayouts');
const { describeUsage, chosenFolderOf } = require('../folderUsage');

const DEFAULT = '##USE_GLOBAL_DEFAULT##';
const base = (name, extra = {}) => ({ name, layout: 'videos', isDefault: false, hasFiles: false, channels: 0, ...extra });

describe('folderUsage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    configModule.getDefaultSubfolder.mockReturnValue('Kids');
    configModule.getConfig.mockReturnValue({ plexSubfolderLibraryMappings: [{ subfolder: 'KIDS', libraryId: '38' }] });
    Channel.findAll.mockResolvedValue([
      { channel_id: 'UC1', sub_folder: 'kids', enabled: true },
      { channel_id: 'UC2', sub_folder: DEFAULT, enabled: true },
      { channel_id: 'UC3', sub_folder: DEFAULT, enabled: false },
      { channel_id: 'UC4', sub_folder: 'Kids', enabled: false },
      { channel_id: 'UC5', sub_folder: null, enabled: true },
      { channel_id: 'UC6', sub_folder: 'TV', enabled: true },
    ]);
    Playlist.findAll.mockResolvedValue([
      { default_sub_folder: DEFAULT, enabled: true },
      { default_sub_folder: 'Kids', enabled: true },
      { default_sub_folder: 'Kids', enabled: false },
    ]);
    folderVideos.countVideosByFolder.mockResolvedValue(new Map([['kids', 2], ['', 1]]));
    libraryLayouts.tvFolderName.mockImplementation((name) => (name.toLowerCase() === 'tv' ? 'TV' : null));
  });

  test('chosenFolderOf reads the default sentinel as following, root values as the main folder', () => {
    expect(chosenFolderOf(DEFAULT)).toBeNull();
    expect(chosenFolderOf('##ROOT##')).toBe('');
    expect(chosenFolderOf(null)).toBe('');
    expect(chosenFolderOf(' Kids ')).toBe('Kids');
  });

  test('without include, folders come back unchanged and nothing is read', async () => {
    const folders = [base('')];

    await expect(describeUsage(folders, {})).resolves.toBe(folders);
    expect(Channel.findAll).not.toHaveBeenCalled();
    expect(folderVideos.countVideosByFolder).not.toHaveBeenCalled();
  });

  test('splits subscribed channels into chosen and following, ignoring case', async () => {
    const [kids] = await describeUsage([base('Kids', { isDefault: true, channels: 2 })], { usage: true });

    expect(kids).toMatchObject({ channelsChosen: 1, channelsFollowing: 1, playlists: 2 });
  });

  test('counts main folder choosers', async () => {
    const [main, tv] = await describeUsage([base(''), base('TV', { layout: 'tv' })], { usage: true });

    expect(main).toMatchObject({ channelsChosen: 1, channelsFollowing: 0 });
    expect(tv).toMatchObject({ channelsChosen: 1 });
  });

  test('reports the Plex mapping ignoring case', async () => {
    const [kids] = await describeUsage([base('Kids')], { usage: true });

    expect(kids.plexMapping).toEqual({ choice: 'library', libraryId: '38' });
  });

  test('lists the delete blockers: subscribed channels, followed playlists, default and files', async () => {
    const [kids] = await describeUsage([base('Kids', { isDefault: true, hasFiles: true })], { usage: true });

    expect(kids.deleteBlockers).toEqual([
      { code: 'channels', count: 1 },
      { code: 'playlists', count: 1 },
      { code: 'default' },
      { code: 'files', count: 2 },
    ]);
    expect(kids.deletable).toBe(false);
  });

  test('the TV shows folder new channels start in is blocked', async () => {
    configModule.getConfig.mockReturnValue({ plexSubfolderLibraryMappings: [], newChannelTvFolder: 'tv' });

    const [tv] = await describeUsage([base('TV', { layout: 'tv' })], { usage: true });

    expect(tv.deleteBlockers).toEqual([{ code: 'channels', count: 1 }, { code: 'newChannels' }]);
    expect(tv.deletable).toBe(false);
  });

  test('a folder with videos on record but an empty directory is blocked by files', async () => {
    const [kids] = await describeUsage([base('Kids', { hasFiles: false })], { usage: true });

    expect(kids.deleteBlockers).toContainEqual({ code: 'files', count: 2 });
  });

  test('a folder nothing uses is deletable', async () => {
    const [empty] = await describeUsage([base('Empty')], { usage: true });

    expect(empty.deleteBlockers).toEqual([]);
    expect(empty.deletable).toBe(true);
  });

  test('the main folder is never deletable', async () => {
    const [main] = await describeUsage([base('')], { usage: true });

    expect(main.deleteBlockers).toEqual([{ code: 'main' }]);
    expect(main.deletable).toBe(false);
  });

  test('fileCount comes from the video counts and usage is left out when only files are asked for', async () => {
    const [main, kids] = await describeUsage([base(''), base('Kids')], { files: true });

    expect(main.fileCount).toBe(1);
    expect(kids.fileCount).toBe(2);
    expect(kids.channelsChosen).toBeUndefined();
    expect(Channel.findAll).not.toHaveBeenCalled();
  });

  test('usage alone loads the video counts but does not add fileCount', async () => {
    const [kids] = await describeUsage([base('Kids')], { usage: true });

    expect(folderVideos.countVideosByFolder).toHaveBeenCalledTimes(1);
    expect(kids.fileCount).toBeUndefined();
  });
});
