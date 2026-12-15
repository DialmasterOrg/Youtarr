jest.mock('../../../models/channel', () => ({ findAll: jest.fn() }));
jest.mock('../../configModule', () => ({ getDefaultSubfolder: jest.fn() }));
jest.mock('../../subfolderModule', () => ({ getUsage: jest.fn() }));
jest.mock('../libraryLayouts', () => ({ layoutOf: jest.fn() }));
jest.mock('../mainFolder', () => ({ describeMainFolderUse: jest.fn() }));
jest.mock('../folderUsage', () => ({
  describeUsage: jest.fn(),
  effectiveFolderOf: (value) => {
    const { resolveEffectiveSubfolder } = jest.requireActual('../../filesystem/pathBuilder');
    return resolveEffectiveSubfolder(value, require('../../configModule').getDefaultSubfolder()) || '';
  },
}));

const Channel = require('../../../models/channel');
const configModule = require('../../configModule');
const subfolderModule = require('../../subfolderModule');
const libraryLayouts = require('../libraryLayouts');
const { describeMainFolderUse } = require('../mainFolder');
const folderUsage = require('../folderUsage');
const { listLibraryFolders } = require('../libraryFolders');

const DEFAULT = '##USE_GLOBAL_DEFAULT##';
const item = (name, usage = {}) => ({
  name, usage: { isDefault: false, hasFiles: false, ...usage },
});

describe('listLibraryFolders', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    configModule.getDefaultSubfolder.mockReturnValue('');
    subfolderModule.getUsage.mockResolvedValue([item('Kids'), item('TV', { hasFiles: true })]);
    libraryLayouts.layoutOf.mockImplementation((name) => (name === 'TV' ? 'tv' : 'videos'));
    describeMainFolderUse.mockResolvedValue({ folders: [] });
    Channel.findAll.mockResolvedValue([]);
  });

  test('lists the main folder first, always as Videos', async () => {
    libraryLayouts.layoutOf.mockReturnValue('tv');

    const folders = await listLibraryFolders();

    expect(folders.map((folder) => folder.name)).toEqual(['', 'Kids', 'TV']);
    expect(folders[0]).toMatchObject({ layout: 'videos', hasFiles: false });
  });

  test('the main folder holds files when videos on record sit in it', async () => {
    describeMainFolderUse.mockResolvedValue({ folders: ['Chan'] });

    const [main] = await listLibraryFolders();

    expect(main.hasFiles).toBe(true);
  });

  test('the main folder carries the server\'s own in-use answer, even with no subscribed channel on it', async () => {
    describeMainFolderUse.mockResolvedValue({ inUse: true, folders: [], channels: 1, playlists: 0 });

    const [main] = await listLibraryFolders();

    expect(main).toMatchObject({ inUse: true, channels: 0, hasFiles: false });
  });

  test('the main folder is not in use when the server says so', async () => {
    describeMainFolderUse.mockResolvedValue({ inUse: false, folders: [] });

    const [main] = await listLibraryFolders();

    expect(main.inUse).toBe(false);
  });

  test('subfolders carry no in-use field', async () => {
    describeMainFolderUse.mockResolvedValue({ inUse: true, folders: ['Chan'] });

    const [, ...subfolders] = await listLibraryFolders();

    for (const folder of subfolders) expect(folder).not.toHaveProperty('inUse');
  });

  test('with include the main folder handed to describeUsage carries its in-use field', async () => {
    describeMainFolderUse.mockResolvedValue({ inUse: true, folders: [] });
    folderUsage.describeUsage.mockImplementation(async (folders) => folders);

    await listLibraryFolders({ include: ['files'] });

    const [handed] = folderUsage.describeUsage.mock.calls[0];
    expect(handed[0]).toMatchObject({ name: '', inUse: true });
    expect(handed[1]).not.toHaveProperty('inUse');
  });

  test('only the main folder is the default while the default folder is empty', async () => {
    const folders = await listLibraryFolders();

    expect(folders.map((folder) => folder.isDefault)).toEqual([true, false, false]);
  });

  test('a registered default folder is not the main folder', async () => {
    configModule.getDefaultSubfolder.mockReturnValue('Kids');
    subfolderModule.getUsage.mockResolvedValue([item('Kids', { isDefault: true }), item('TV')]);

    const folders = await listLibraryFolders();

    expect(folders.map((folder) => folder.isDefault)).toEqual([false, true, false]);
  });

  test('a channel on the default sentinel counts toward the default folder', async () => {
    configModule.getDefaultSubfolder.mockReturnValue('Kids');
    Channel.findAll.mockResolvedValue([
      { sub_folder: DEFAULT }, { sub_folder: 'kids' }, { sub_folder: null }, { sub_folder: 'TV' },
    ]);

    const folders = await listLibraryFolders();

    expect(folders.map((folder) => folder.channels)).toEqual([1, 2, 1]);
  });

  test('the query reads subscribed channels only', async () => {
    await listLibraryFolders();

    expect(Channel.findAll).toHaveBeenCalledWith(expect.objectContaining({ where: { enabled: true } }));
  });

  test('without include describeUsage is not asked for anything', async () => {
    await listLibraryFolders();

    expect(folderUsage.describeUsage).not.toHaveBeenCalled();
  });

  test('with include it hands the folders to describeUsage', async () => {
    folderUsage.describeUsage.mockImplementation(async (folders) => folders.map((folder) => ({ ...folder, extra: 1 })));

    const folders = await listLibraryFolders({ include: ['usage'] });

    expect(folderUsage.describeUsage).toHaveBeenCalledWith(expect.any(Array), { usage: true, files: false });
    expect(folders[0].extra).toBe(1);
  });
});
