jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock('../../configModule', () => ({
  directoryPath: '',
  getConfig: jest.fn(),
  getDefaultSubfolder: jest.fn(),
  updateConfig: jest.fn(),
}));
jest.mock('../../../models/channel', () => ({
  findAll: jest.fn(), count: jest.fn(), update: jest.fn(), sequelize: { transaction: jest.fn() },
}));
jest.mock('../../../models/playlist', () => ({ findAll: jest.fn(), count: jest.fn(), update: jest.fn() }));
jest.mock('../../../models/video', () => ({ findAll: jest.fn(), update: jest.fn(), sequelize: { query: jest.fn() } }));
jest.mock('../../../models/subfolder', () => ({ findAll: jest.fn() }));
jest.mock('../../subfolderModule', () => ({ getAll: jest.fn(), register: jest.fn(), create: jest.fn() }));
jest.mock('../../videoInfoStore', () => ({ rebaseActualPaths: jest.fn(), rewriteActualPaths: jest.fn() }));
jest.mock('../videoMover', () => ({
  MOVE_ERROR_MESSAGES: {
    EACCES: 'No permission to move.',
    EEXIST: 'Another file is already at its new place.',
  },
  ROW_CHANGED_MESSAGE: 'The video changed while its files were moving; the next rescan corrects its path.',
  COULD_NOT_MOVE_MESSAGE: 'Youtarr could not move this video\'s files. See Youtarr\'s log.',
}));

const fs = require('fs');
const os = require('os');
const path = require('path');
const { useTable, useVideosTable } = require('../../tvShows/__tests__/fixtures/videosTable');

const FOLDER_REASONS = {
  EACCES: 'Youtarr doesn\'t have permission to move this folder. Make sure it belongs to the user Youtarr runs as '
    + '(YOUTARR_UID and YOUTARR_GID), then retry.',
  EPERM: 'Youtarr couldn\'t move this folder: another program may have a file in it open, or Youtarr lacks permission '
    + 'for it. Retry in a minute; if it keeps failing, check the folder\'s owner (YOUTARR_UID and YOUTARR_GID).',
  EBUSY: 'Another program has a file in this folder open, often the media server scanning or playing it. Retry in a minute.',
  ENOSPC: 'There wasn\'t enough free space to copy this folder. Free up space, then retry.',
};

const ID = {
  a: 'aaaaaaaaaaa', b: 'bbbbbbbbbbb', c: 'ccccccccccc', d: 'ddddddddddd', o: 'ooooooooooo', k: 'kkkkkkkkkkk', l: 'lllllllllll',
};

describe('reorganize/mainFolderMove', () => {
  let base;
  let root;
  let config;
  let channels;
  let playlists;
  let videos;
  let Channel;
  let Video;
  let configModule;
  let subfolderModule;
  let videoInfoStore;
  let libraryLayouts;
  let logger;
  let mainFolderMove;

  const at = (...segments) => path.join(root, ...segments);
  const write = (rel, content = 'x') => {
    fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
    fs.writeFileSync(at(rel), content);
  };
  const read = (rel) => fs.readFileSync(at(rel), 'utf8');
  const exists = (rel) => fs.existsSync(at(rel));
  const video = (id, youtubeId, filePath, extra = {}) => ({
    id,
    youtubeId,
    removed: false,
    filePath,
    fileSize: filePath ? 1 : null,
    audioFilePath: null,
    audioFileSize: null,
    video_resolution: null,
    last_downloaded_at: null,
    ...extra,
  });
  const storedPaths = () => videos.map((row) => row.filePath || row.audioFilePath);

  beforeEach(async () => {
    jest.resetModules();
    jest.clearAllMocks();
    base = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'main-folder-move-'));
    root = path.join(base, 'downloads');
    await fs.promises.mkdir(root);

    configModule = require('../../configModule');
    configModule.directoryPath = root;
    config = { defaultSubfolder: '', other: 'kept' };
    configModule.getConfig.mockImplementation(() => config);
    configModule.getDefaultSubfolder.mockImplementation(() => (config.defaultSubfolder || '').trim() || null);
    configModule.updateConfig.mockImplementation((next) => {
      config = next;
    });

    Channel = require('../../../models/channel');
    Channel.sequelize.transaction.mockImplementation(async (work) => work({ id: 'transaction' }));
    Video = require('../../../models/video');
    subfolderModule = require('../../subfolderModule');
    subfolderModule.getAll.mockResolvedValue(['__Kids']);
    subfolderModule.register.mockResolvedValue();
    subfolderModule.create.mockImplementation(async (name, { layout }) => ({ name, layout, created: true }));
    videoInfoStore = require('../../videoInfoStore');
    videoInfoStore.rebaseActualPaths.mockResolvedValue(true);
    videoInfoStore.rewriteActualPaths.mockResolvedValue(true);
    libraryLayouts = require('../../tvShows/libraryLayouts');
    logger = require('../../../logger');
    mainFolderMove = require('../mainFolderMove');

    channels = useTable(Channel, [
      { id: 1, channel_id: 'UCA', title: 'Chan A', uploader: 'Chan A', folder_name: 'Chan A', sub_folder: null, enabled: true },
      { id: 2, channel_id: 'UCB', title: 'Chan B', uploader: 'Chan B', folder_name: 'Chan B', sub_folder: 'Kids', enabled: true },
      { id: 3, channel_id: 'UCC', title: 'Chan C', uploader: 'Chan C', folder_name: 'Chan C', sub_folder: '##ROOT##', enabled: false },
      {
        id: 4, channel_id: 'UCD', title: 'Chan D', uploader: 'Chan D', folder_name: 'Chan D',
        sub_folder: '##USE_GLOBAL_DEFAULT##', enabled: true,
      },
    ]);
    playlists = useTable(require('../../../models/playlist'), [
      { id: 1, playlist_id: 'PL1', default_sub_folder: null },
      { id: 2, playlist_id: 'PL2', default_sub_folder: '' },
      { id: 3, playlist_id: 'PL3', default_sub_folder: '##USE_GLOBAL_DEFAULT##' },
      { id: 4, playlist_id: 'PL4', default_sub_folder: 'Kids' },
    ]);
    videos = useVideosTable(Video, []);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await fs.promises.rm(base, { recursive: true, force: true });
  });

  // Chan A saves to the main folder, Chan B to __Kids (with older videos left
  // in the root), Old belongs to no tracked channel, Stray holds no video.
  function buildTree() {
    write(`Chan A/Chan A - a1 - ${ID.a}/a1 [${ID.a}].mp4`, 'a1');
    write(`Chan A/Chan A - a1 - ${ID.a}/a1 [${ID.a}].nfo`, 'a1 nfo');
    write('Chan A/poster.jpg', 'a art');
    write(`Chan B/b1 [${ID.b}].mp4`, 'b1');
    write(`Chan B/b2 [${ID.c}].mp3`, 'b2');
    write('Chan B/poster.jpg', 'older b art');
    write(`Old/o1 [${ID.o}].mp4`, 'o1');
    write('Stray/home movie.mp4', 'mine');
    write(`__Kids/Chan B/b0 [${ID.k}].mp4`, 'b0');
    write('__Kids/Chan B/poster.jpg', 'b art');
    write('.youtarr_tmp/partial.mp4', 'tmp');
    write(`.arr-staging/x [${ID.l}].mp4`, 'staged');
    videos = useVideosTable(Video, [
      video(1, ID.a, at('Chan A', `Chan A - a1 - ${ID.a}`, `a1 [${ID.a}].mp4`)),
      video(2, ID.b, at('Chan B', `b1 [${ID.b}].mp4`)),
      video(3, ID.c, null, { audioFilePath: at('Chan B', `b2 [${ID.c}].mp3`), audioFileSize: 1 }),
      video(4, ID.o, at('Old', `o1 [${ID.o}].mp4`)),
      video(5, ID.k, at('__Kids', 'Chan B', `b0 [${ID.k}].mp4`)),
      video(6, ID.l, at('.arr-staging', `x [${ID.l}].mp4`)),
      video(7, ID.d, at('.youtarr_tmp', 'partial.mp4')),
    ]);
  }

  const run = (onProgress) => mainFolderMove.runMainFolderMove({ target: 'Videos', tvFolder: 'TV Shows', onProgress });

  describe('chooseTarget', () => {
    it('answers a registered Videos folder in its own spelling', async () => {
      subfolderModule.getAll.mockResolvedValue(['__Kids', '__videos']);

      await expect(mainFolderMove.chooseTarget()).resolves.toEqual({ name: 'videos', exists: true });
    });

    it('answers Videos, not existing yet, when no folder has that name', async () => {
      await expect(mainFolderMove.chooseTarget()).resolves.toEqual({ name: 'Videos', exists: false });
    });

    it('answers a Videos folder found only on disk in its own spelling', async () => {
      fs.mkdirSync(at('__VIDEOS'));

      await expect(mainFolderMove.chooseTarget()).resolves.toEqual({ name: 'VIDEOS', exists: true });
    });

    it('answers Videos 2 when a TV shows folder is named Videos', async () => {
      subfolderModule.getAll.mockResolvedValue(['__Kids', '__Videos']);
      libraryLayouts.noteFolder('Videos', 'tv');

      await expect(mainFolderMove.chooseTarget()).resolves.toEqual({ name: 'Videos 2', exists: false });
    });

    it('skips every name a TV shows folder holds', async () => {
      subfolderModule.getAll.mockResolvedValue(['__Videos', '__Videos 2']);
      libraryLayouts.noteFolder('Videos', 'tv');
      libraryLayouts.noteFolder('Videos 2', 'tv');

      await expect(mainFolderMove.chooseTarget()).resolves.toEqual({ name: 'Videos 3', exists: false });
    });

    describe('a name the user gave', () => {
      it('answers that name, not existing yet, when no folder has it', async () => {
        await expect(mainFolderMove.chooseTarget('Media')).resolves.toEqual({ name: 'Media', exists: false });
      });

      it('answers a registered folder of that name in its own spelling', async () => {
        await expect(mainFolderMove.chooseTarget('kids')).resolves.toEqual({ name: 'Kids', exists: true });
      });

      it('answers a folder found only on disk in its own spelling', async () => {
        fs.mkdirSync(at('__MEDIA'));

        await expect(mainFolderMove.chooseTarget('Media')).resolves.toEqual({ name: 'MEDIA', exists: true });
      });

      it('answers an existing Videos folder named Videos as the default choice does', async () => {
        subfolderModule.getAll.mockResolvedValue(['__Kids', '__videos']);

        await expect(mainFolderMove.chooseTarget('Videos')).resolves.toEqual(await mainFolderMove.chooseTarget());
      });
    });
  });

  describe('planMainFolderMove', () => {
    it('plans each folder to the folder its channel saves to after the switch', async () => {
      buildTree();

      const plan = await mainFolderMove.planMainFolderMove({ tvFolder: 'TV Shows' });

      expect(plan).toEqual({
        target: 'Videos',
        targetExists: false,
        tvFolder: 'TV Shows',
        settings: { channels: 2, playlists: 2, isDefault: true },
        directories: [
          { name: 'Chan A', destination: 'Videos', channelId: 'UCA', channelName: 'Chan A', videos: 1, merge: false },
          { name: 'Chan B', destination: 'Kids', channelId: 'UCB', channelName: 'Chan B', videos: 2, merge: true },
          { name: 'Old', destination: 'Videos', channelId: null, channelName: null, videos: 1, merge: false },
        ],
        rootFiles: 0,
        joins: [{ channelName: 'Chan B', destination: 'Kids', videos: 2 }],
        stays: ['Stray'],
        staysMore: 0,
        totals: { directories: 3, videos: 4 },
      });
      const text = JSON.stringify(plan);
      for (const skipped of ['__Kids', '.youtarr_tmp', '.arr-staging']) {
        expect(text).not.toContain(skipped);
      }
    });

    it('changes nothing', async () => {
      buildTree();

      await mainFolderMove.planMainFolderMove({ tvFolder: 'TV Shows' });

      expect(exists('Chan A')).toBe(true);
      expect(exists('__Videos')).toBe(false);
      expect(Channel.update).not.toHaveBeenCalled();
      expect(Video.update).not.toHaveBeenCalled();
      expect(subfolderModule.register).not.toHaveBeenCalled();
      expect(configModule.updateConfig).not.toHaveBeenCalled();
    });

    it('sends a folder whose channel saves to a TV shows folder to the target', async () => {
      buildTree();
      channels[1].sub_folder = 'Shows';
      libraryLayouts.noteFolder('Shows', 'tv');

      const plan = await mainFolderMove.planMainFolderMove({ tvFolder: 'TV Shows' });

      expect(plan.directories[1]).toEqual(expect.objectContaining({ name: 'Chan B', destination: 'Videos', merge: false }));
      expect(plan.joins).toEqual([]);
    });

    it('sends a folder whose channel follows the default to the default folder, or to the target when it is empty', async () => {
      write(`Chan D/d1 [${ID.d}].mp4`, 'd1');
      videos = useVideosTable(Video, [video(1, ID.d, at('Chan D', `d1 [${ID.d}].mp4`))]);

      const withoutDefault = await mainFolderMove.planMainFolderMove({ tvFolder: 'TV Shows' });
      config.defaultSubfolder = 'Kids';
      const withDefault = await mainFolderMove.planMainFolderMove({ tvFolder: 'TV Shows' });

      expect(withoutDefault.directories[0].destination).toBe('Videos');
      expect(withDefault.directories[0].destination).toBe('Kids');
      expect(withDefault.settings.isDefault).toBe(false);
    });

    it('names at most 20 entries that stay', async () => {
      for (let i = 0; i < 23; i += 1) fs.mkdirSync(at(`Stray ${String(i).padStart(2, '0')}`));

      const plan = await mainFolderMove.planMainFolderMove({ tvFolder: 'TV Shows' });

      expect(plan.stays).toHaveLength(20);
      expect(plan.stays[0]).toBe('Stray 00');
      expect(plan.staysMore).toBe(3);
    });

    it('counts videos saved directly in the downloads folder, not their sidecars as staying', async () => {
      write(`loose [${ID.l}].mp4`, 'loose');
      write(`loose [${ID.l}].nfo`, 'nfo');
      write('notes.txt', 'mine');
      videos = useVideosTable(Video, [
        video(1, ID.l, at(`loose [${ID.l}].mp4`)),
        video(2, ID.d, at(`gone [${ID.d}].mp4`)),
      ]);

      const plan = await mainFolderMove.planMainFolderMove({ tvFolder: 'TV Shows' });

      expect(plan.rootFiles).toBe(1);
      expect(plan.stays).toEqual(['notes.txt']);
      expect(plan.totals).toEqual({ directories: 0, videos: 1 });
    });

    it('counts only videos present, and still moves a folder only removed videos point into', async () => {
      buildTree();
      write('Deleted/notes.txt', 'left behind');
      videos.push(
        video(8, 'eeeeeeeeeee', at('Chan B', 'gone [eeeeeeeeeee].mp4'), { removed: true }),
        video(9, 'fffffffffff', at('Deleted', 'gone [fffffffffff].mp4'), { removed: true }),
      );

      const plan = await mainFolderMove.planMainFolderMove({ tvFolder: 'TV Shows' });

      expect(plan.directories.map(({ name, videos: count }) => [name, count])).toEqual([
        ['Chan A', 1], ['Chan B', 2], ['Deleted', 0], ['Old', 1],
      ]);
      expect(plan.joins).toEqual([{ channelName: 'Chan B', destination: 'Kids', videos: 2 }]);
      expect(plan.totals).toEqual({ directories: 4, videos: 4 });
    });

    it('plans into a Videos folder the user named', async () => {
      buildTree();

      const plan = await mainFolderMove.planMainFolderMove({ tvFolder: 'TV Shows', target: 'Media' });

      expect(plan).toEqual(expect.objectContaining({ target: 'Media', targetExists: false, tvFolder: 'TV Shows' }));
      expect(plan.directories.map(({ name, destination }) => [name, destination])).toEqual([
        ['Chan A', 'Media'], ['Chan B', 'Kids'], ['Old', 'Media'],
      ]);
    });

    it('plans into an existing Videos folder the user named, as one that exists', async () => {
      buildTree();

      const plan = await mainFolderMove.planMainFolderMove({ tvFolder: 'TV Shows', target: 'kids' });

      expect(plan).toEqual(expect.objectContaining({ target: 'Kids', targetExists: true }));
      expect(plan.directories.map(({ name, destination }) => [name, destination])).toEqual([
        ['Chan A', 'Kids'], ['Chan B', 'Kids'], ['Old', 'Kids'],
      ]);
      expect(plan.joins).toEqual([]);
    });

    it('carries no TV shows folder when none is asked for, and plans the rest as with one', async () => {
      buildTree();

      const withTv = await mainFolderMove.planMainFolderMove({ tvFolder: 'TV Shows' });
      const withoutTv = await mainFolderMove.planMainFolderMove({ tvFolder: null });

      expect(withoutTv).toEqual({ ...withTv, tvFolder: null });
    });
  });

  // The runner takes the run's first step before its downloads folder check.
  describe('repairInterruptedMove', () => {
    const movedA = () => at('__Videos', 'Chan A', `Chan A - a1 - ${ID.a}`, `a1 [${ID.a}].mp4`);

    // An earlier run switched the settings and moved Chan A, then stopped
    // before rewriting its rows.
    function stoppedAfterRename() {
      buildTree();
      channels[0].sub_folder = 'Videos';
      config.defaultSubfolder = 'Videos';
      fs.mkdirSync(at('__Videos'));
      fs.renameSync(at('Chan A'), at('__Videos', 'Chan A'));
    }

    it('points the rows of a folder already moved at its destination, and nothing else changes', async () => {
      stoppedAfterRename();

      const repaired = await mainFolderMove.repairInterruptedMove('Videos');

      expect(repaired).toEqual([{ id: 1, youtubeId: ID.a, libraryFolder: 'Videos' }]);
      expect(videos[0].filePath).toBe(movedA());
      expect(Video.update).toHaveBeenCalledTimes(1);
      expect(subfolderModule.register).not.toHaveBeenCalled();
      expect(Channel.sequelize.transaction).not.toHaveBeenCalled();
      expect(exists('Chan B')).toBe(true);
    });

    it('changes no row when the stored files are gone and not at the destination either (an unmounted library)', async () => {
      buildTree();
      const before = storedPaths();
      fs.rmSync(at('Chan A'), { recursive: true });
      fs.rmSync(at('Chan B'), { recursive: true });
      fs.rmSync(at('Old'), { recursive: true });

      const repaired = await mainFolderMove.repairInterruptedMove('Videos');

      expect(repaired).toEqual([]);
      expect(storedPaths()).toEqual(before);
      expect(Video.update).not.toHaveBeenCalled();
    });

    it('changes no row whose file is still where it is stored', async () => {
      buildTree();
      const before = storedPaths();

      expect(await mainFolderMove.repairInterruptedMove('Videos')).toEqual([]);
      expect(storedPaths()).toEqual(before);
    });

    it('repairs nothing for a target that is a TV shows folder', async () => {
      stoppedAfterRename();
      libraryLayouts.noteFolder('Videos', 'tv');

      expect(await mainFolderMove.repairInterruptedMove('Videos')).toEqual([]);
      expect(Video.update).not.toHaveBeenCalled();
    });

    it('rowsAlreadyMoved names, without writing, the rows the repair would rewrite', async () => {
      stoppedAfterRename();

      expect(await mainFolderMove.rowsAlreadyMoved('Videos')).toEqual(new Set([1]));
      expect(videos[0].filePath).toBe(at('Chan A', `Chan A - a1 - ${ID.a}`, `a1 [${ID.a}].mp4`));
      expect(Video.update).not.toHaveBeenCalled();
    });

    it('rowsAlreadyMoved names none while the library is gone from both places', async () => {
      buildTree();
      fs.rmSync(at('Chan A'), { recursive: true });

      expect(await mainFolderMove.rowsAlreadyMoved('Videos')).toEqual(new Set());
    });

    it('names the Videos folder each repaired video now sits in, a joined folder included', async () => {
      stoppedAfterRename();
      // Chan B saves to __Kids: its folder was merged into __Kids/Chan B.
      fs.renameSync(at('Chan B', `b1 [${ID.b}].mp4`), at('__Kids', 'Chan B', `b1 [${ID.b}].mp4`));
      fs.renameSync(at('Chan B', `b2 [${ID.c}].mp3`), at('__Kids', 'Chan B', `b2 [${ID.c}].mp3`));

      const repaired = await mainFolderMove.repairInterruptedMove('Videos');

      expect(repaired).toEqual([
        { id: 1, youtubeId: ID.a, libraryFolder: 'Videos' },
        { id: 2, youtubeId: ID.b, libraryFolder: 'Kids' },
        { id: 3, youtubeId: ID.c, libraryFolder: 'Kids' },
      ]);
    });

    it('leaves what it repaired before a failed write in the list it was given', async () => {
      stoppedAfterRename();
      fs.renameSync(at('Chan B', `b1 [${ID.b}].mp4`), at('__Kids', 'Chan B', `b1 [${ID.b}].mp4`));
      const write = Video.update.getMockImplementation();
      Video.update.mockImplementationOnce(write).mockRejectedValueOnce(new Error('connect ECONNREFUSED'));
      const repaired = [];

      await expect(mainFolderMove.repairInterruptedMove('Videos', repaired)).rejects.toThrow('ECONNREFUSED');

      expect(repaired).toEqual([{ id: 1, youtubeId: ID.a, libraryFolder: 'Videos' }]);
    });
  });

  describe('runMainFolderMove', () => {
    it('moves every folder, switches the settings and creates the TV shows folder', async () => {
      buildTree();
      const onProgress = jest.fn();

      const result = await run(onProgress);

      expect(result).toEqual({ total: 3, moved: 3, failed: 0, failures: [], stays: ['Stray'], tvFolderCreated: true, tvFolderError: null });
      expect(read(`__Videos/Chan A/Chan A - a1 - ${ID.a}/a1 [${ID.a}].mp4`)).toBe('a1');
      expect(read(`__Videos/Chan A/Chan A - a1 - ${ID.a}/a1 [${ID.a}].nfo`)).toBe('a1 nfo');
      expect(read('__Videos/Chan A/poster.jpg')).toBe('a art');
      expect(read(`__Kids/Chan B/b1 [${ID.b}].mp4`)).toBe('b1');
      expect(read(`__Kids/Chan B/b2 [${ID.c}].mp3`)).toBe('b2');
      expect(read(`__Kids/Chan B/b0 [${ID.k}].mp4`)).toBe('b0');
      expect(read('__Kids/Chan B/poster.jpg')).toBe('b art');
      expect(read(`__Videos/Old/o1 [${ID.o}].mp4`)).toBe('o1');
      expect(read('Stray/home movie.mp4')).toBe('mine');
      for (const moved of ['Chan A', 'Chan B', 'Old']) {
        expect(exists(moved)).toBe(false);
      }
      expect(storedPaths()).toEqual([
        at('__Videos', 'Chan A', `Chan A - a1 - ${ID.a}`, `a1 [${ID.a}].mp4`),
        at('__Kids', 'Chan B', `b1 [${ID.b}].mp4`),
        at('__Kids', 'Chan B', `b2 [${ID.c}].mp3`),
        at('__Videos', 'Old', `o1 [${ID.o}].mp4`),
        at('__Kids', 'Chan B', `b0 [${ID.k}].mp4`),
        at('.arr-staging', `x [${ID.l}].mp4`),
        at('.youtarr_tmp', 'partial.mp4'),
      ]);
      expect(videoInfoStore.rebaseActualPaths).toHaveBeenCalledWith(ID.a, at('Chan A'), at('__Videos', 'Chan A'));
      expect(channels.map((channel) => channel.sub_folder)).toEqual(['Videos', 'Kids', 'Videos', '##USE_GLOBAL_DEFAULT##']);
      expect(playlists.map((playlist) => playlist.default_sub_folder)).toEqual(['Videos', 'Videos', '##USE_GLOBAL_DEFAULT##', 'Kids']);
      expect(configModule.updateConfig).toHaveBeenCalledWith({ defaultSubfolder: 'Videos', other: 'kept' });
      expect(subfolderModule.register).toHaveBeenCalledWith('Videos');
      expect(subfolderModule.create).toHaveBeenCalledWith('TV Shows', { layout: 'tv', reorganizing: true });
      expect(onProgress.mock.calls.map(([progress]) => progress)).toEqual([
        { done: 1, total: 3, failures: [] }, { done: 2, total: 3, failures: [] }, { done: 3, total: 3, failures: [] },
      ]);
    });

    it('switches each channel and playlist only from the value it was read with', async () => {
      buildTree();

      await run();

      expect(Channel.update).toHaveBeenCalledWith({ sub_folder: 'Videos' }, { where: { id: 1, sub_folder: null }, transaction: { id: 'transaction' } });
      expect(Channel.update).toHaveBeenCalledWith(
        { sub_folder: 'Videos' }, { where: { id: 3, sub_folder: '##ROOT##' }, transaction: { id: 'transaction' } },
      );
      expect(Channel.sequelize.transaction).toHaveBeenCalledTimes(1);
    });

    it('leaves a merge collision in place, reports it, and finishes on a later run', async () => {
      buildTree();
      write(`__Kids/Chan B/b1 [${ID.b}].mp4`, 'another b1');
      const onProgress = jest.fn();

      const first = await run(onProgress);

      expect(onProgress.mock.calls.map(([progress]) => progress.failures.map(({ name }) => name))).toEqual([
        [], ['Chan B'], ['Chan B'],
      ]);
      expect(first).toEqual({
        total: 3,
        moved: 2,
        failed: 1,
        failures: [{ name: 'Chan B', reason: '1 video already has files in __Kids under the same name and was left in place.' }],
        stays: ['Stray'],
        tvFolderCreated: false,
        tvFolderError: null,
      });
      expect(subfolderModule.create).not.toHaveBeenCalled();
      expect(read(`Chan B/b1 [${ID.b}].mp4`)).toBe('b1');
      expect(read(`__Kids/Chan B/b1 [${ID.b}].mp4`)).toBe('another b1');
      expect(read(`__Kids/Chan B/b2 [${ID.c}].mp3`)).toBe('b2');
      expect(videos[1].filePath).toBe(at('Chan B', `b1 [${ID.b}].mp4`));
      expect(videos[2].audioFilePath).toBe(at('__Kids', 'Chan B', `b2 [${ID.c}].mp3`));
      expect(exists('__Videos/Chan A')).toBe(true);

      fs.unlinkSync(at('__Kids', 'Chan B', `b1 [${ID.b}].mp4`));
      const second = await run();

      expect(second).toEqual({ total: 1, moved: 1, failed: 0, failures: [], stays: ['Stray'], tvFolderCreated: true, tvFolderError: null });
      expect(read(`__Kids/Chan B/b1 [${ID.b}].mp4`)).toBe('b1');
      expect(exists('Chan B')).toBe(false);
      expect(videos[1].filePath).toBe(at('__Kids', 'Chan B', `b1 [${ID.b}].mp4`));
      expect(configModule.updateConfig).toHaveBeenCalledTimes(1);
    });

    it('counts every refused video of a folder, and none of the NAS junk at both ends', async () => {
      buildTree();
      write(`__Kids/Chan B/b1 [${ID.b}].mp4`, 'another b1');
      write(`__Kids/Chan B/b2 [${ID.c}].mp3`, 'another b2');
      write('Chan B/Thumbs.db', 'junk');
      write('__Kids/Chan B/Thumbs.db', 'other junk');

      const result = await run();

      expect(result.failures).toEqual([
        { name: 'Chan B', reason: '2 videos already have files in __Kids under the same name and were left in place.' },
      ]);
    });

    it('removes a source folder left holding only NAS junk', async () => {
      buildTree();
      write('Chan B/.DS_Store', 'junk');
      write('__Kids/Chan B/.DS_Store', 'other junk');
      write('Chan B/Extras/desktop.ini', 'junk');
      write('__Kids/Chan B/Extras/desktop.ini', 'other junk');

      const result = await run();

      expect(result).toEqual({ total: 3, moved: 3, failed: 0, failures: [], stays: ['Stray'], tvFolderCreated: true, tvFolderError: null });
      expect(exists('Chan B')).toBe(false);
      expect(read('__Kids/Chan B/.DS_Store')).toBe('other junk');
      expect(read('__Kids/Chan B/Extras/desktop.ini')).toBe('other junk');
    });

    it('keeps a file written into a junk-only source folder while it is being removed', async () => {
      buildTree();
      write('Chan B/.DS_Store', 'junk');
      write('__Kids/Chan B/.DS_Store', 'other junk');
      const realReaddir = fs.promises.readdir;
      let written = false;
      jest.spyOn(fs.promises, 'readdir').mockImplementation(async (dir, options) => {
        const listing = await realReaddir(dir, options);
        const names = listing.map((entry) => (typeof entry === 'string' ? entry : entry.name));
        // The junk check has just read the emptied folder: a media server saves art.
        if (!written && dir === at('Chan B') && names.length === 1 && names[0] === '.DS_Store') {
          written = true;
          fs.writeFileSync(at('Chan B', 'folder art.jpg'), 'new art');
        }
        return listing;
      });

      const result = await run();

      expect(written).toBe(true);
      expect(read('Chan B/folder art.jpg')).toBe('new art');
      expect(result).toEqual(expect.objectContaining({ moved: 3, failed: 0 }));
      expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ dir: at('Chan B') }), expect.any(String));
    });

    it('counts a merge whose only collisions are in NAS index folders as moved, and removes the source', async () => {
      buildTree();
      write(`Chan B/@eaDir/b1 [${ID.b}].mp4/SYNOFILE_THUMB_M.jpg`, 'thumb');
      write(`__Kids/Chan B/@eaDir/b1 [${ID.b}].mp4/SYNOFILE_THUMB_M.jpg`, 'other thumb');
      write(`Chan B/@eaDir/b1 [${ID.b}].mp4@SynoEAStream`, 'stream');
      write(`__Kids/Chan B/@eaDir/b1 [${ID.b}].mp4@SynoEAStream`, 'other stream');
      write('Chan B/.@__thumb/s100poster.jpg', 'thumb');
      write('__Kids/Chan B/.@__thumb/s100poster.jpg', 'other thumb');

      const result = await run();

      expect(result).toEqual({ total: 3, moved: 3, failed: 0, failures: [], stays: ['Stray'], tvFolderCreated: true, tvFolderError: null });
      expect(exists('Chan B')).toBe(false);
      expect(read(`__Kids/Chan B/@eaDir/b1 [${ID.b}].mp4/SYNOFILE_THUMB_M.jpg`)).toBe('other thumb');
      expect(read('__Kids/Chan B/.@__thumb/s100poster.jpg')).toBe('other thumb');
      expect(subfolderModule.create).toHaveBeenCalledWith('TV Shows', { layout: 'tv', reorganizing: true });
    });

    it('still fails a folder with a real video collision beside a NAS index collision', async () => {
      buildTree();
      write(`__Kids/Chan B/b1 [${ID.b}].mp4`, 'another b1');
      write(`Chan B/@eaDir/b2 [${ID.c}].mp3/SYNOFILE_THUMB_M.jpg`, 'thumb');
      write(`__Kids/Chan B/@eaDir/b2 [${ID.c}].mp3/SYNOFILE_THUMB_M.jpg`, 'other thumb');

      const result = await run();

      expect(result.failures).toEqual([
        { name: 'Chan B', reason: '1 video already has files in __Kids under the same name and was left in place.' },
      ]);
      expect(result.tvFolderCreated).toBe(false);
      expect(read(`Chan B/b1 [${ID.b}].mp4`)).toBe('b1');
      expect(subfolderModule.create).not.toHaveBeenCalled();
    });

    it('fails a folder whose refused video is listed by its AppleDouble file', async () => {
      buildTree();
      write(`__Kids/Chan B/b1 [${ID.b}].mp4`, 'another b1');
      write(`Chan B/._b1 [${ID.b}].mp4`, 'apple double');
      write(`__Kids/Chan B/._b1 [${ID.b}].mp4`, 'other apple double');

      const result = await run();

      expect(result).toEqual(expect.objectContaining({
        moved: 2,
        failed: 1,
        failures: [{ name: 'Chan B', reason: '1 video already has files in __Kids under the same name and was left in place.' }],
        tvFolderCreated: false,
      }));
      expect(read(`Chan B/b1 [${ID.b}].mp4`)).toBe('b1');
      expect(videos[1].filePath).toBe(at('Chan B', `b1 [${ID.b}].mp4`));
    });

    it('counts an AppleDouble file with an id at both ends as junk when no file of its video stays beside it', async () => {
      buildTree();
      write('Chan B/._gone [eeeeeeeeeee].mp4', 'apple double');
      write('__Kids/Chan B/._gone [eeeeeeeeeee].mp4', 'other apple double');

      const result = await run();

      expect(result).toEqual({ total: 3, moved: 3, failed: 0, failures: [], stays: ['Stray'], tvFolderCreated: true, tvFolderError: null });
      expect(exists('Chan B')).toBe(false);
      expect(read('__Kids/Chan B/._gone [eeeeeeeeeee].mp4')).toBe('other apple double');
    });

    it('counts a folder a file of the user\'s at both ends keeps on disk as moved, and names it as staying', async () => {
      buildTree();
      write('Chan B/notes.txt', 'mine');
      write('__Kids/Chan B/notes.txt', 'also mine');

      const result = await run();

      expect(result).toEqual({
        total: 3, moved: 3, failed: 0, failures: [], stays: ['Chan B', 'Stray'], tvFolderCreated: true, tvFolderError: null,
      });
      expect(read('Chan B/notes.txt')).toBe('mine');
      expect(read('__Kids/Chan B/notes.txt')).toBe('also mine');
      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ folder: 'Chan B', collisions: 1, examples: [at('Chan B', 'notes.txt')] }), expect.any(String),
      );
    });

    it('fails a folder with the stuck reason when a video file with no id collides and its row stays', async () => {
      buildTree();
      write('Chan B/old name.mp4', 'old');
      write('__Kids/Chan B/old name.mp4', 'another old');
      videos.push(video(8, ID.d, at('Chan B', 'old name.mp4')));

      const result = await run();

      expect(result).toEqual({
        total: 3,
        moved: 2,
        failed: 1,
        failures: [{ name: 'Chan B', reason: 'Youtarr has videos on record in this folder but could not move it. See Youtarr\'s log.' }],
        stays: ['Stray'],
        tvFolderCreated: false,
        tvFolderError: null,
      });
      expect(videos[7].filePath).toBe(at('Chan B', 'old name.mp4'));
      expect(read('Chan B/old name.mp4')).toBe('old');
    });

    it('moves the rows of videos gone from a merged folder that stays on disk with it', async () => {
      buildTree();
      write('Chan B/notes.txt', 'mine');
      write('__Kids/Chan B/notes.txt', 'also mine');
      videos.push(
        video(8, 'eeeeeeeeeee', at('Chan B', 'gone [eeeeeeeeeee].mp4'), { removed: true }),
        video(9, 'fffffffffff', at('Chan B', 'missing [fffffffffff].mp4')),
      );

      const result = await run();

      expect(result).toEqual({
        total: 3, moved: 3, failed: 0, failures: [], stays: ['Chan B', 'Stray'], tvFolderCreated: true, tvFolderError: null,
      });
      expect(videos[7].filePath).toBe(at('__Kids', 'Chan B', 'gone [eeeeeeeeeee].mp4'));
      expect(videos[8].filePath).toBe(at('__Kids', 'Chan B', 'missing [fffffffffff].mp4'));
      expect(videoInfoStore.rebaseActualPaths).toHaveBeenCalledWith('eeeeeeeeeee', at('Chan B'), at('__Kids', 'Chan B'));
    });

    it('leaves the rows of gone videos when a file stands where their folder would go', async () => {
      write('Chan B/notes.txt', 'mine');
      write('__Kids/Chan B', 'a file');
      videos = useVideosTable(Video, [video(1, 'eeeeeeeeeee', at('Chan B', 'gone [eeeeeeeeeee].mp4'), { removed: true })]);

      const result = await run();

      expect(result).toEqual({
        total: 1,
        moved: 0,
        failed: 1,
        failures: [{ name: 'Chan B', reason: 'Youtarr has videos on record in this folder but could not move it. See Youtarr\'s log.' }],
        stays: [],
        tvFolderCreated: false,
        tvFolderError: null,
      });
      expect(videos[0].filePath).toBe(at('Chan B', 'gone [eeeeeeeeeee].mp4'));
    });

    it('leaves the rows of gone videos in a merged folder that kept a refused video', async () => {
      buildTree();
      write('Chan B/r1 [rrrrrrrrrrr].mp4', 'refused');
      write('__Kids/Chan B/r1 [rrrrrrrrrrr].mp4', 'another file');
      videos.push(
        video(8, 'eeeeeeeeeee', at('Chan B', 'gone [eeeeeeeeeee].mp4'), { removed: true }),
        video(9, 'rrrrrrrrrrr', at('Chan B', 'r1 [rrrrrrrrrrr].mp4')),
      );

      const result = await run();

      expect(result.failures).toEqual([
        { name: 'Chan B', reason: '1 video already has files in __Kids under the same name and was left in place.' },
      ]);
      expect(videos[7].filePath).toBe(at('Chan B', 'gone [eeeeeeeeeee].mp4'));
      expect(videos[8].filePath).toBe(at('Chan B', 'r1 [rrrrrrrrrrr].mp4'));
    });

    it('fails a folder that is gone from disk when its turn comes', async () => {
      buildTree();
      const removeOldAfterFirst = jest.fn(async ({ done }) => {
        if (done === 1) fs.rmSync(at('Old'), { recursive: true, force: true });
      });

      const result = await run(removeOldAfterFirst);

      expect(result).toEqual(expect.objectContaining({
        total: 3,
        moved: 2,
        failed: 1,
        failures: [{ name: 'Old', reason: 'Youtarr could not move this folder. See Youtarr\'s log.' }],
      }));
      expect(videos[3].filePath).toBe(at('Old', `o1 [${ID.o}].mp4`));
    });

    it('refuses a top-level folder that is a link with a reason of its own', async () => {
      const realFolder = path.join(base, 'elsewhere', 'Linked');
      fs.mkdirSync(realFolder, { recursive: true });
      fs.writeFileSync(path.join(realFolder, `l1 [${ID.l}].mp4`), 'l1');
      fs.symlinkSync(realFolder, at('Linked'));
      videos = useVideosTable(Video, [video(1, ID.l, at('Linked', `l1 [${ID.l}].mp4`))]);

      const result = await run();

      expect(result.failures).toEqual([{
        name: 'Linked',
        reason: 'This folder is a link, and Youtarr does not move links. Replace the link with the real folder, then use Retry.',
      }]);
      expect(fs.readFileSync(path.join(realFolder, `l1 [${ID.l}].mp4`), 'utf8')).toBe('l1');
      expect(fs.lstatSync(at('Linked')).isSymbolicLink()).toBe(true);
    });

    it('sets the channels, playlists and default folder back and moves nothing when the default cannot be saved', async () => {
      buildTree();
      const error = new Error('config.json is read-only');
      // As configModule does: the new config is kept in memory, then the write fails.
      configModule.updateConfig.mockImplementation((next) => {
        config = next;
        throw error;
      });

      await expect(run()).rejects.toBe(error);

      expect(Channel.update).toHaveBeenCalled();
      expect(channels.map((channel) => channel.sub_folder)).toEqual([null, 'Kids', '##ROOT##', '##USE_GLOBAL_DEFAULT##']);
      expect(playlists.map((playlist) => playlist.default_sub_folder)).toEqual([null, '', '##USE_GLOBAL_DEFAULT##', 'Kids']);
      expect(configModule.getDefaultSubfolder()).toBeNull();
      for (const kept of ['Chan A', 'Chan B', 'Old']) {
        expect(exists(kept)).toBe(true);
      }
      expect(exists('__Videos/Chan A')).toBe(false);
      expect(Video.update).not.toHaveBeenCalled();
      expect(subfolderModule.create).not.toHaveBeenCalled();
    });

    // Another caller saves the config while the channels and playlists switch.
    const saveConfigDuringSwitch = (changes) => {
      Channel.sequelize.transaction.mockImplementationOnce(async (work) => {
        const switched = await work({ id: 'transaction' });
        config = { ...config, ...changes };
        return switched;
      });
    };

    it('keeps a config change saved while the settings switch', async () => {
      buildTree();
      saveConfigDuringSwitch({ other: 'saved meanwhile' });

      await run();

      expect(config).toEqual({ defaultSubfolder: 'Videos', other: 'saved meanwhile' });
    });

    it('keeps a config change saved while the settings switch when the default cannot be saved', async () => {
      buildTree();
      saveConfigDuringSwitch({ other: 'saved meanwhile' });
      configModule.updateConfig.mockImplementation((next) => {
        config = next;
        throw new Error('config.json is read-only');
      });

      await expect(run()).rejects.toThrow('read-only');

      expect(config).toEqual({ defaultSubfolder: '', other: 'saved meanwhile' });
    });

    it('keeps a default folder saved while the settings switch', async () => {
      buildTree();
      saveConfigDuringSwitch({ defaultSubfolder: 'Kids' });

      await run();

      expect(config).toEqual({ defaultSubfolder: 'Kids', other: 'kept' });
      expect(configModule.updateConfig).not.toHaveBeenCalled();
    });

    it('saves the default folder on a retry after the save failed', async () => {
      buildTree();
      configModule.updateConfig.mockImplementation((next) => {
        config = next;
        throw new Error('config.json is read-only');
      });
      await expect(run()).rejects.toThrow('read-only');
      configModule.updateConfig.mockReset();
      configModule.updateConfig.mockImplementation((next) => {
        config = next;
      });

      const result = await run();

      expect(configModule.updateConfig).toHaveBeenCalledWith({ defaultSubfolder: 'Videos', other: 'kept' });
      expect(result).toEqual(expect.objectContaining({ moved: 3, failed: 0, tvFolderCreated: true }));
    });

    it('first rebases the rows of a folder moved just before a stop', async () => {
      buildTree();
      // An earlier run switched the settings and moved Chan A, then stopped
      // before rewriting its rows.
      channels[0].sub_folder = 'Videos';
      channels[2].sub_folder = 'Videos';
      playlists[0].default_sub_folder = 'Videos';
      playlists[1].default_sub_folder = 'Videos';
      config.defaultSubfolder = 'Videos';
      fs.mkdirSync(at('__Videos'));
      fs.renameSync(at('Chan A'), at('__Videos', 'Chan A'));

      const result = await run();

      const moved = at('__Videos', 'Chan A', `Chan A - a1 - ${ID.a}`, `a1 [${ID.a}].mp4`);
      expect(videos[0].filePath).toBe(moved);
      expect(Video.update.mock.calls[0][0]).toEqual({ filePath: moved });
      const repaired = Video.update.mock.invocationCallOrder[0];
      expect(repaired).toBeLessThan(subfolderModule.register.mock.invocationCallOrder[0]);
      expect(repaired).toBeLessThan(Channel.sequelize.transaction.mock.invocationCallOrder[0]);
      expect(result).toEqual({ total: 2, moved: 2, failed: 0, failures: [], stays: ['Stray'], tvFolderCreated: true, tvFolderError: null });
    });

    it('leaves that repair to its caller when told the caller made it (repairFirst false)', async () => {
      buildTree();
      channels[0].sub_folder = 'Videos';
      config.defaultSubfolder = 'Videos';
      fs.mkdirSync(at('__Videos'));
      fs.renameSync(at('Chan A'), at('__Videos', 'Chan A'));

      await mainFolderMove.runMainFolderMove({ target: 'Videos', tvFolder: 'TV Shows', repairFirst: false });

      expect(videos[0].filePath).toBe(at('Chan A', `Chan A - a1 - ${ID.a}`, `a1 [${ID.a}].mp4`));
    });

    const failRenameOf = (source, code) => {
      const realRename = fs.promises.rename;
      jest.spyOn(fs.promises, 'rename').mockImplementation((src, dest) => {
        if (src === source) return Promise.reject(Object.assign(new Error(`refused: ${code}`), { code }));
        return realRename(src, dest);
      });
    };

    it('reports a folder that could not move and moves the others', async () => {
      buildTree();
      failRenameOf(at('Chan A'), 'EACCES');

      const result = await run();

      expect(result).toEqual({
        total: 3,
        moved: 2,
        failed: 1,
        failures: [{ name: 'Chan A', reason: FOLDER_REASONS.EACCES }],
        stays: ['Stray'],
        tvFolderCreated: false,
        tvFolderError: null,
      });
      expect(read(`Chan A/Chan A - a1 - ${ID.a}/a1 [${ID.a}].mp4`)).toBe('a1');
      expect(videos[0].filePath).toBe(at('Chan A', `Chan A - a1 - ${ID.a}`, `a1 [${ID.a}].mp4`));
    });

    it.each(['EPERM', 'EBUSY', 'ENOSPC'])('gives a folder that fails with %s the folder reason', async (code) => {
      buildTree();
      failRenameOf(at('Chan A'), code);

      const result = await run();

      expect(result.failures).toEqual([{ name: 'Chan A', reason: FOLDER_REASONS[code] }]);
    });

    it('gives a folder that fails otherwise the general folder reason and logs the error with its name', async () => {
      buildTree();
      failRenameOf(at('Chan A'), 'EIO');

      const result = await run();

      expect(result.failures).toEqual([{ name: 'Chan A', reason: 'Youtarr could not move this folder. See Youtarr\'s log.' }]);
      expect(logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ err: expect.objectContaining({ code: 'EIO' }), folder: 'Chan A' }), expect.any(String),
      );
    });

    it('rebases what moved before a folder failed part way', async () => {
      buildTree();
      const realRename = fs.promises.rename;
      let calls = 0;
      jest.spyOn(fs.promises, 'rename').mockImplementation((src, dest) => {
        if (src.startsWith(at('Chan B') + path.sep)) {
          calls += 1;
          if (calls === 2) return Promise.reject(Object.assign(new Error('permission denied'), { code: 'EACCES' }));
        }
        return realRename(src, dest);
      });

      const result = await run();

      expect(result.failures).toEqual([{ name: 'Chan B', reason: FOLDER_REASONS.EACCES }]);
      const chanB = [videos[1].filePath, videos[2].audioFilePath];
      expect(chanB.every((stored) => fs.existsSync(stored))).toBe(true);
      expect(chanB.filter((stored) => stored.startsWith(at('__Kids') + path.sep))).toHaveLength(1);
    });

    it('moves a video saved directly in the downloads folder into the target with its sidecars', async () => {
      write(`loose [${ID.l}].mp4`, 'loose');
      write(`loose [${ID.l}].nfo`, 'nfo');
      write('notes.txt', 'mine');
      videos = useVideosTable(Video, [video(1, ID.l, at(`loose [${ID.l}].mp4`))]);

      const result = await run();

      expect(result).toEqual({ total: 1, moved: 1, failed: 0, failures: [], stays: ['notes.txt'], tvFolderCreated: true, tvFolderError: null });
      expect(read(`__Videos/loose [${ID.l}].mp4`)).toBe('loose');
      expect(read(`__Videos/loose [${ID.l}].nfo`)).toBe('nfo');
      expect(read('notes.txt')).toBe('mine');
      expect(videos[0].filePath).toBe(at('__Videos', `loose [${ID.l}].mp4`));
      expect(videoInfoStore.rewriteActualPaths).toHaveBeenCalledWith(ID.l, new Map([
        [at(`loose [${ID.l}].mp4`), at('__Videos', `loose [${ID.l}].mp4`)],
        [at(`loose [${ID.l}].nfo`), at('__Videos', `loose [${ID.l}].nfo`)],
      ]));
    });

    it('reads a root video\'s row after the folders moved, so its audio file moved with a folder is kept', async () => {
      buildTree();
      write(`r1 [${ID.d}].mp4`, 'r1');
      write(`Chan A/r1 [${ID.d}].mp3`, 'r1 audio');
      videos.push(video(8, ID.d, at(`r1 [${ID.d}].mp4`), { audioFilePath: at('Chan A', `r1 [${ID.d}].mp3`), audioFileSize: 1 }));

      const result = await run();

      expect(result).toEqual(expect.objectContaining({ total: 4, moved: 4, failed: 0, tvFolderCreated: true }));
      expect(videos[7].filePath).toBe(at('__Videos', `r1 [${ID.d}].mp4`));
      expect(videos[7].audioFilePath).toBe(at('__Videos', 'Chan A', `r1 [${ID.d}].mp3`));
      expect(read(`__Videos/r1 [${ID.d}].mp4`)).toBe('r1');
    });

    it('fails a root video whose row changed while its files moved', async () => {
      write(`loose [${ID.l}].mp4`, 'loose');
      videos = useVideosTable(Video, [video(1, ID.l, at(`loose [${ID.l}].mp4`))]);
      const tableUpdate = Video.update.getMockImplementation();
      Video.update.mockImplementation(async (changes, options) => {
        // Another writer touches the row just before the move writes it.
        if (changes.filePath === at('__Videos', `loose [${ID.l}].mp4`)) videos[0].fileSize = 2;
        return tableUpdate(changes, options);
      });

      const result = await run();

      expect(result).toEqual(expect.objectContaining({
        total: 1,
        moved: 0,
        failed: 1,
        failures: [{
          name: `loose [${ID.l}].mp4`,
          reason: 'The video changed while its files were moving; the next rescan corrects its path.',
        }],
        tvFolderCreated: true,
      }));
      expect(read(`__Videos/loose [${ID.l}].mp4`)).toBe('loose');
    });

    it('guards a root video\'s row write with a read made before its files moved', async () => {
      write(`loose [${ID.l}].mp4`, 'loose');
      videos = useVideosTable(Video, [video(1, ID.l, at(`loose [${ID.l}].mp4`))]);
      const realRename = fs.promises.rename;
      jest.spyOn(fs.promises, 'rename').mockImplementation(async (src, dest) => {
        // Another writer changes the row while its file is moving.
        if (src === at(`loose [${ID.l}].mp4`)) videos[0].fileSize = 2;
        return realRename(src, dest);
      });

      const result = await run();

      expect(result.failures).toEqual([{
        name: `loose [${ID.l}].mp4`,
        reason: 'The video changed while its files were moving; the next rescan corrects its path.',
      }]);
      expect(videos[0]).toEqual(expect.objectContaining({ filePath: at(`loose [${ID.l}].mp4`), fileSize: 2 }));
    });

    it('moves the sidecars a stop left beside a root video whose media already moved', async () => {
      // An earlier run moved the media file, then stopped before the row and the sidecar.
      write(`__Videos/loose [${ID.l}].mp4`, 'loose');
      write(`loose [${ID.l}].nfo`, 'nfo');
      write(`loose [${ID.l}].jpg`, 'thumb');
      config.defaultSubfolder = 'Videos';
      videos = useVideosTable(Video, [video(1, ID.l, at(`loose [${ID.l}].mp4`))]);

      const result = await run();

      expect(result).toEqual({ total: 1, moved: 1, failed: 0, failures: [], stays: [], tvFolderCreated: true, tvFolderError: null });
      expect(videos[0].filePath).toBe(at('__Videos', `loose [${ID.l}].mp4`));
      expect(read(`__Videos/loose [${ID.l}].nfo`)).toBe('nfo');
      expect(read(`__Videos/loose [${ID.l}].jpg`)).toBe('thumb');
      expect(exists(`loose [${ID.l}].nfo`)).toBe(false);
    });

    it('leaves the sidecars a stop left in the root whole when the target already has one of their names', async () => {
      write(`__Videos/loose [${ID.l}].mp4`, 'loose');
      write(`__Videos/loose [${ID.l}].nfo`, 'another nfo');
      write(`loose [${ID.l}].nfo`, 'nfo');
      write(`loose [${ID.l}].jpg`, 'thumb');
      config.defaultSubfolder = 'Videos';
      videos = useVideosTable(Video, [video(1, ID.l, at('__Videos', `loose [${ID.l}].mp4`))]);

      const first = await run();
      const second = await run();

      const left = [`loose [${ID.l}].jpg`, `loose [${ID.l}].nfo`];
      for (const result of [first, second]) {
        expect(result).toEqual({ total: 0, moved: 0, failed: 0, failures: [], stays: left, tvFolderCreated: true, tvFolderError: null });
      }
      expect(read(`loose [${ID.l}].nfo`)).toBe('nfo');
      expect(read(`loose [${ID.l}].jpg`)).toBe('thumb');
      expect(read(`__Videos/loose [${ID.l}].nfo`)).toBe('another nfo');
      expect(exists(`__Videos/loose [${ID.l}].jpg`)).toBe(false);
      expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ files: left }), expect.any(String));
    });

    it('reports an entry rows point into that the move cannot handle', async () => {
      fs.symlinkSync(path.join(base, 'nowhere'), at('Broken'));
      videos = useVideosTable(Video, [video(1, ID.l, at('Broken', `v [${ID.l}].mp4`))]);

      const result = await run();

      expect(result).toEqual({
        total: 1,
        moved: 0,
        failed: 1,
        failures: [{ name: 'Broken', reason: 'Youtarr has videos on record in this folder but could not move it. See Youtarr\'s log.' }],
        stays: [],
        tvFolderCreated: false,
        tvFolderError: null,
      });
      expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ entry: 'Broken', kind: 'broken symlink' }), expect.any(String));
    });

    it('changes nothing on a run after a complete one', async () => {
      buildTree();
      await run();
      jest.clearAllMocks();

      const result = await run();

      expect(result).toEqual({ total: 0, moved: 0, failed: 0, failures: [], stays: ['Stray'], tvFolderCreated: true, tvFolderError: null });
      expect(configModule.updateConfig).not.toHaveBeenCalled();
      expect(Video.update).not.toHaveBeenCalled();
      expect(Channel.update).not.toHaveBeenCalled();
      expect(read(`__Videos/Chan A/Chan A - a1 - ${ID.a}/a1 [${ID.a}].mp4`)).toBe('a1');
    });

    it('moves a video saved directly in the downloads folder whose file name carries no id', async () => {
      write('old name.mp4', 'old');
      videos = useVideosTable(Video, [video(1, ID.l, at('old name.mp4'))]);

      const result = await run();

      expect(result).toEqual({ total: 1, moved: 1, failed: 0, failures: [], stays: [], tvFolderCreated: true, tvFolderError: null });
      expect(read('__Videos/old name.mp4')).toBe('old');
      expect(videos[0].filePath).toBe(at('__Videos', 'old name.mp4'));
    });

    it('keeps a video saved directly in the downloads folder whole when one of its files collides', async () => {
      write(`loose [${ID.l}].mp4`, 'loose');
      write(`loose [${ID.l}].nfo`, 'nfo');
      write(`__Videos/loose [${ID.l}].nfo`, 'another nfo');
      videos = useVideosTable(Video, [video(1, ID.l, at(`loose [${ID.l}].mp4`))]);

      const result = await run();

      expect(result).toEqual({
        total: 1,
        moved: 0,
        failed: 1,
        failures: [{ name: `loose [${ID.l}].mp4`, reason: 'Another file is already at its new place.' }],
        stays: [],
        tvFolderCreated: false,
        tvFolderError: null,
      });
      expect(read(`loose [${ID.l}].mp4`)).toBe('loose');
      expect(read(`loose [${ID.l}].nfo`)).toBe('nfo');
      expect(exists(`__Videos/loose [${ID.l}].mp4`)).toBe(false);
      expect(read(`__Videos/loose [${ID.l}].nfo`)).toBe('another nfo');
      expect(videos[0].filePath).toBe(at(`loose [${ID.l}].mp4`));
    });

    it('reports a refusal to create the TV shows folder after a complete move instead of throwing', async () => {
      buildTree();
      const refusal = Object.assign(
        new Error('__TV Shows already has files in it. A TV shows folder has to start empty.'),
        { status: 409, code: 'FOLDER_NOT_EMPTY' },
      );
      subfolderModule.create.mockRejectedValue(refusal);

      const result = await run();

      expect(result).toEqual({
        total: 3,
        moved: 3,
        failed: 0,
        failures: [],
        stays: ['Stray'],
        tvFolderCreated: false,
        tvFolderError: refusal.message,
      });
      expect(read(`__Videos/Old/o1 [${ID.o}].mp4`)).toBe('o1');
      expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ err: refusal, tvFolder: 'TV Shows' }), expect.any(String));
    });

    it('reports an unexpected error from creating the TV shows folder with a fixed reason and logs it', async () => {
      buildTree();
      const error = new Error('Connection lost to db-host:3306');
      subfolderModule.create.mockRejectedValue(error);

      const result = await run();

      expect(result).toEqual({
        total: 3,
        moved: 3,
        failed: 0,
        failures: [],
        stays: ['Stray'],
        tvFolderCreated: false,
        tvFolderError: 'Youtarr could not create the TV shows folder. See Youtarr\'s log.',
      });
      expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ err: error, tvFolder: 'TV Shows' }), expect.any(String));
    });

    it('refuses a target that is a TV shows folder before changing anything', async () => {
      buildTree();
      libraryLayouts.noteFolder('Videos', 'tv');

      await expect(run()).rejects.toThrow(/TV shows folder/);

      expect(exists('Chan A')).toBe(true);
      expect(subfolderModule.register).not.toHaveBeenCalled();
      expect(Channel.update).not.toHaveBeenCalled();
    });

    it('moves into a Videos folder the user named', async () => {
      buildTree();

      const result = await mainFolderMove.runMainFolderMove({ target: 'Media', tvFolder: 'TV Shows' });

      expect(result).toEqual(expect.objectContaining({ total: 3, moved: 3, failed: 0, tvFolderCreated: true }));
      expect(read(`__Media/Chan A/Chan A - a1 - ${ID.a}/a1 [${ID.a}].mp4`)).toBe('a1');
      expect(read(`__Media/Old/o1 [${ID.o}].mp4`)).toBe('o1');
      expect(configModule.updateConfig).toHaveBeenCalledWith({ defaultSubfolder: 'Media', other: 'kept' });
      expect(subfolderModule.register).toHaveBeenCalledWith('Media');
    });

    describe('without a TV shows folder', () => {
      it('empties the main folder, switches the settings and creates no TV shows folder', async () => {
        buildTree();

        const result = await mainFolderMove.runMainFolderMove({ target: 'Videos', tvFolder: null });

        expect(result).toEqual({
          total: 3, moved: 3, failed: 0, failures: [], stays: ['Stray'], tvFolderCreated: false, tvFolderError: null,
        });
        expect(read(`__Videos/Old/o1 [${ID.o}].mp4`)).toBe('o1');
        expect(channels.map((channel) => channel.sub_folder)).toEqual(['Videos', 'Kids', 'Videos', '##USE_GLOBAL_DEFAULT##']);
        expect(configModule.updateConfig).toHaveBeenCalledWith({ defaultSubfolder: 'Videos', other: 'kept' });
        expect(subfolderModule.create).not.toHaveBeenCalled();
      });
    });
  });
});
