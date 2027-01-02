jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock('../../configModule', () => ({ directoryPath: '' }));
jest.mock('../../../models/video', () => ({ findAll: jest.fn(), update: jest.fn() }));
jest.mock('../../videoInfoStore', () => ({ rebaseActualPaths: jest.fn(), rewriteActualPaths: jest.fn() }));
jest.mock('../../tvShows/mainFolder', () => ({ listMainFolderEntries: jest.fn() }));
jest.mock('../videoMover', () => ({
  MOVE_ERROR_MESSAGES: { EEXIST: 'Another file is already at its new place.' },
  ROW_CHANGED_MESSAGE: 'The video changed while its files were moving; the next rescan corrects its path.',
  COULD_NOT_MOVE_MESSAGE: 'Youtarr could not move this video\'s files. See Youtarr\'s log.',
}));

const fs = require('fs');
const os = require('os');
const path = require('path');

const ID = 'lllllllllll';
const MEDIA = `loose [${ID}].mp4`;
const NFO = `loose [${ID}].nfo`;

describe('reorganize/mainFolderRootVideos moveRootVideo', () => {
  let base;
  let root;
  let target;
  let rootVideos;
  let Video;
  let logger;
  let row;

  beforeEach(async () => {
    jest.resetModules();
    jest.clearAllMocks();
    base = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'main-folder-root-videos-'));
    root = path.join(base, 'downloads');
    target = path.join(root, '__Videos');
    await fs.promises.mkdir(target, { recursive: true });
    require('../../configModule').directoryPath = root;
    Video = require('../../../models/video');
    row = {
      id: 1, youtubeId: ID, removed: false, filePath: path.join(root, MEDIA), audioFilePath: null,
      fileSize: 5, audioFileSize: null, video_resolution: null, last_downloaded_at: null,
    };
    Video.findAll.mockResolvedValue([row]);
    Video.update.mockResolvedValue([1]);
    require('../../videoInfoStore').rewriteActualPaths.mockResolvedValue(true);
    logger = require('../../../logger');
    rootVideos = require('../mainFolderRootVideos');
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await fs.promises.rm(base, { recursive: true, force: true });
  });

  const write = (dir, name, content) => fs.writeFileSync(path.join(dir, name), content);
  // Every file directly in the folder, with its content.
  const filesIn = (dir) => Object.fromEntries(fs.readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => [entry.name, fs.readFileSync(path.join(dir, entry.name), 'utf8')]));
  const move = () => rootVideos.moveRootVideo(root, target, { row, names: [MEDIA, NFO] });

  it('leaves both folders as they were when the target has its identical media file and a different sidecar', async () => {
    write(root, MEDIA, 'video');
    write(target, MEDIA, 'video');
    write(root, NFO, 'nfo');
    write(target, NFO, 'another nfo');
    const before = { root: filesIn(root), target: filesIn(target) };

    await expect(move()).resolves.toBe('Another file is already at its new place.');

    expect({ root: filesIn(root), target: filesIn(target) }).toEqual(before);
    expect(Video.update).not.toHaveBeenCalled();
  });

  it('removes the root files of a video whose every file is identical in the target, and records the move', async () => {
    write(root, MEDIA, 'video');
    write(target, MEDIA, 'video');
    write(root, NFO, 'nfo');
    write(target, NFO, 'nfo');

    await expect(move()).resolves.toBeNull();

    expect(filesIn(root)).toEqual({});
    expect(filesIn(target)).toEqual({ [MEDIA]: 'video', [NFO]: 'nfo' });
    expect(Video.update).toHaveBeenCalledWith({ filePath: path.join(target, MEDIA) }, expect.anything());
  });

  it('records the move and logs when the root copy of an identical file cannot be removed afterwards', async () => {
    write(root, MEDIA, 'video');
    write(target, MEDIA, 'video');
    write(root, NFO, 'nfo');
    const realUnlink = fs.promises.unlink;
    jest.spyOn(fs.promises, 'unlink').mockImplementation((file) => {
      if (file === path.join(root, MEDIA)) {
        return Promise.reject(Object.assign(new Error('permission denied'), { code: 'EACCES' }));
      }
      return realUnlink(file);
    });

    await expect(move()).resolves.toBeNull();

    expect(filesIn(target)).toEqual({ [MEDIA]: 'video', [NFO]: 'nfo' });
    expect(filesIn(root)).toEqual({ [MEDIA]: 'video' });
    expect(Video.update).toHaveBeenCalledWith({ filePath: path.join(target, MEDIA) }, expect.anything());
    expect(logger.error).toHaveBeenCalled();
  });
});
