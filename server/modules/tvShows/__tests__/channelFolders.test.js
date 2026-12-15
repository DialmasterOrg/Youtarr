/* eslint-env jest */

const path = require('path');
const { Op } = require('sequelize');

const ROOT = path.resolve('/downloads');

jest.mock('../libraryLayouts', () => ({
  tvFolderName: jest.fn(),
  tvFolderNames: jest.fn(),
  hasTvFolders: jest.fn(),
  layoutOf: jest.fn(),
}));
jest.mock('../../configModule', () => ({ directoryPath: '/downloads' }));
jest.mock('../../../models/channel', () => ({ findAll: jest.fn(), count: jest.fn() }));
jest.mock('../../../models/video', () => ({ count: jest.fn(), findAll: jest.fn() }));
jest.mock('../../../models/videoclassification', () => ({ findAll: jest.fn() }));
jest.mock('../../../models/channelvideo', () => ({ findAll: jest.fn() }));
jest.mock('../../../logger');

describe('channelFolders', () => {
  let folders;
  let layouts;
  let Channel;
  let Video;
  let VideoClassification;

  beforeEach(() => {
    jest.clearAllMocks();
    layouts = require('../libraryLayouts');
    Channel = require('../../../models/channel');
    Video = require('../../../models/video');
    VideoClassification = require('../../../models/videoclassification');
    folders = require('../channelFolders');
    layouts.tvFolderName.mockImplementation((name) => (name.toLowerCase() === 'tv shows' ? 'TV Shows' : null));
    layouts.tvFolderNames.mockReturnValue(['TV Shows']);
    layouts.hasTvFolders.mockReturnValue(true);
    layouts.layoutOf.mockImplementation((name) => (name === 'TV Shows' ? 'tv' : 'videos'));
  });

  describe('channelTvFolder', () => {
    test('returns the registry spelling of the channel folder', () => {
      expect(folders.channelTvFolder({ sub_folder: 'tv shows' })).toBe('TV Shows');
    });

    test.each([
      ['a null channel', null],
      ['a null folder', { sub_folder: null }],
      ['an empty folder', { sub_folder: '' }],
      ['the root sentinel', { sub_folder: '##ROOT##' }],
      ['the default sentinel', { sub_folder: '##USE_GLOBAL_DEFAULT##' }],
      ['a Videos folder', { sub_folder: 'Kids' }],
    ])('gives null for %s', (_label, channel) => {
      expect(folders.channelTvFolder(channel)).toBeNull();
    });

    test('does not ask the registry about sentinels', () => {
      folders.channelTvFolder({ sub_folder: '##ROOT##' });
      folders.channelTvFolder({ sub_folder: '##USE_GLOBAL_DEFAULT##' });
      expect(layouts.tvFolderName).not.toHaveBeenCalled();
    });
  });

  describe('showDirectory', () => {
    test('is <root>/__<library folder>/<folder name>', () => {
      expect(folders.showDirectory({ library_folder: 'TV Shows', folder_name: 'Chan' }))
        .toBe(path.join(ROOT, '__TV Shows', 'Chan'));
    });
  });

  describe('tvFolderDirectory', () => {
    test('is <root>/__<name>', () => {
      expect(folders.tvFolderDirectory('TV Shows')).toBe(path.join(ROOT, '__TV Shows'));
    });
  });

  describe('isTvFolderDirectory', () => {
    test('is true for a registered TV folder under the root', () => {
      expect(folders.isTvFolderDirectory(path.join(ROOT, '__TV Shows'))).toBe(true);
    });

    test.each([
      ['a Videos folder', path.join(ROOT, '__Kids')],
      ['a show directory', path.join(ROOT, '__TV Shows', 'Chan')],
      ['the root', ROOT],
      ['a path outside the root', path.resolve('/elsewhere/__TV Shows')],
    ])('is false for %s', (_label, dir) => {
      expect(folders.isTvFolderDirectory(dir)).toBe(false);
    });
  });

  describe('layoutWhere', () => {
    test('with no TV folder, tv matches nothing and videos has no condition', () => {
      layouts.tvFolderNames.mockReturnValue([]);
      expect(folders.layoutWhere('tv')).toEqual({ id: null });
      expect(folders.layoutWhere('videos')).toBeNull();
    });

    test('with a TV folder, tv is IN the names', () => {
      expect(folders.layoutWhere('tv')).toEqual({ sub_folder: { [Op.in]: ['TV Shows'] } });
    });

    test('with a TV folder, videos is NULL or NOT IN the names', () => {
      expect(folders.layoutWhere('videos')).toEqual({
        [Op.or]: [{ sub_folder: null }, { sub_folder: { [Op.notIn]: ['TV Shows'] } }],
      });
    });
  });

  describe('tvChannelIdsAmong', () => {
    test('resolves empty without a query when there is no TV folder', async () => {
      layouts.hasTvFolders.mockReturnValue(false);
      const ids = await folders.tvChannelIdsAmong(['a', 'b']);
      expect(ids).toEqual(new Set());
      expect(Channel.findAll).not.toHaveBeenCalled();
    });

    test('resolves empty without a query for an empty list', async () => {
      expect(await folders.tvChannelIdsAmong([])).toEqual(new Set());
      expect(Channel.findAll).not.toHaveBeenCalled();
    });

    test('queries channels in TV folders, enabled or not', async () => {
      Channel.findAll.mockResolvedValue([{ channel_id: 'b' }]);
      const ids = await folders.tvChannelIdsAmong(['a', 'b']);
      expect(Channel.findAll).toHaveBeenCalledWith(expect.objectContaining({
        where: { channel_id: ['a', 'b'], sub_folder: ['TV Shows'] },
      }));
      expect(ids).toEqual(new Set(['b']));
    });
  });

  describe('channelHasDownloads', () => {
    const channel = { channel_id: 'UC1', folder_name: 'Chan', uploader: 'Chan' };
    let ChannelVideo;

    beforeEach(() => {
      ChannelVideo = require('../../../models/channelvideo');
      ChannelVideo.findAll.mockResolvedValue([]);
      Video.findAll.mockResolvedValue([]);
      Channel.findAll.mockResolvedValue([]);
      Channel.count.mockResolvedValue(0);
    });

    test('is true for a present row the channel owns', async () => {
      Video.count.mockResolvedValue(1);
      expect(await folders.channelHasDownloads(channel)).toBe(true);
      expect(Video.count).toHaveBeenCalledWith({
        where: {
          [Op.or]: [{ owner_channel_id: 'UC1' }, { channel_id: 'UC1', owner_channel_id: null }],
          removed: false,
        },
      });
      expect(VideoClassification.findAll).not.toHaveBeenCalled();
    });

    test('is true when only a classified video row is present', async () => {
      Video.count.mockImplementation(async ({ where }) => (where.youtubeId ? 1 : 0));
      VideoClassification.findAll.mockResolvedValue([{ youtube_id: 'v1' }]);
      expect(await folders.channelHasDownloads(channel)).toBe(true);
      expect(Video.count).toHaveBeenLastCalledWith({ where: { youtubeId: ['v1'], removed: false } });
    });

    test('is false when every row is removed', async () => {
      Video.count.mockResolvedValue(0);
      VideoClassification.findAll.mockResolvedValue([{ youtube_id: 'v1' }]);
      expect(await folders.channelHasDownloads(channel)).toBe(false);
    });

    test('is false with no classified videos', async () => {
      Video.count.mockResolvedValue(0);
      VideoClassification.findAll.mockResolvedValue([]);
      expect(await folders.channelHasDownloads(channel)).toBe(false);
    });

    test('is true when its only download is an older VEVO upload it lists', async () => {
      Video.count.mockResolvedValue(0);
      VideoClassification.findAll.mockResolvedValue([]);
      ChannelVideo.findAll.mockImplementation(async ({ where }) => (where.channel_id
        ? [{ youtube_id: 'vevo1' }]
        : [{ youtube_id: 'vevo1', channel_id: 'UC1' }]));
      Video.findAll.mockImplementation(async ({ where }) => (where.youtubeId
        ? [{ id: 1, youtubeId: 'vevo1', channel_id: 'UCvevo', filePath: '/downloads/__Kids/Chan/a [vevo1].mp4', audioFilePath: null }]
        : []));

      expect(await folders.channelHasDownloads(channel)).toBe(true);
    });

    test('reads no listing for older downloads without a TV shows folder', async () => {
      layouts.hasTvFolders.mockReturnValue(false);
      Video.count.mockResolvedValue(0);
      VideoClassification.findAll.mockResolvedValue([]);

      expect(await folders.channelHasDownloads(channel)).toBe(false);
      expect(ChannelVideo.findAll).not.toHaveBeenCalled();
      expect(Video.findAll).not.toHaveBeenCalled();
      expect(Channel.count).not.toHaveBeenCalled();
    });
  });
});
