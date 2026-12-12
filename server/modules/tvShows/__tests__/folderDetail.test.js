jest.mock('../../../models/channel', () => ({ findAll: jest.fn() }));
jest.mock('../../../models/playlist', () => ({ findAll: jest.fn() }));
jest.mock('../../../models/playlistvideo', () => ({ findAll: jest.fn() }));
jest.mock('../../configModule', () => ({ getDefaultSubfolder: jest.fn(), directoryPath: '/data' }));
jest.mock('../../subfolderModule', () => ({ getAll: jest.fn(), describeDeletion: jest.fn() }));
jest.mock('../folderVideos', () => ({ videosInFolder: jest.fn() }));
jest.mock('../episodeInfo', () => ({ getEpisodeInfoMap: jest.fn() }));
jest.mock('../libraryLayouts', () => ({ layoutOf: jest.fn() }));
jest.mock('../titleShowQueries', () => ({ countActiveByChannel: jest.fn() }));
jest.mock('../titleShowStore', () => ({ hasActiveShows: jest.fn(() => false) }));
jest.mock('../../../logger', () => ({ warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }));

const Channel = require('../../../models/channel');
const Playlist = require('../../../models/playlist');
const PlaylistVideo = require('../../../models/playlistvideo');
const configModule = require('../../configModule');
const subfolderModule = require('../../subfolderModule');
const folderVideos = require('../folderVideos');
const episodeInfo = require('../episodeInfo');
const libraryLayouts = require('../libraryLayouts');
const titleShowQueries = require('../titleShowQueries');
const logger = require('../../../logger');
const { getFolderDetail } = require('../folderDetail');

const video = (id, filePath, extra = {}) => ({
  id, youtubeId: `yt${id}`, channel_id: 'UC1', youTubeChannelName: 'Blippi', youTubeVideoName: `Title ${id}`,
  filePath, audioFilePath: null, last_downloaded_at: null, libraryRoot: '/data/__Kids', ...extra,
});

describe('folderDetail', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    configModule.getDefaultSubfolder.mockReturnValue('Kids');
    subfolderModule.getAll.mockResolvedValue(['__Kids', '__check', '__TV']);
    subfolderModule.describeDeletion.mockResolvedValue({ deletable: true, blockers: [] });
    libraryLayouts.layoutOf.mockImplementation((folder) => (folder === 'TV' ? 'tv' : 'videos'));
    Channel.findAll.mockResolvedValue([
      { channel_id: 'UC1', uploader: 'Blippi', title: 'Blippi', sub_folder: 'Kids' },
      { channel_id: 'UC2', uploader: 'Zed', title: 'Zed', sub_folder: '##USE_GLOBAL_DEFAULT##' },
      { channel_id: 'UC3', uploader: 'Abe', title: 'Abe', sub_folder: '##USE_GLOBAL_DEFAULT##' },
    ]);
    Playlist.findAll.mockResolvedValue([{ playlist_id: 'PL1', title: 'Songs', default_sub_folder: '##USE_GLOBAL_DEFAULT##' }]);
    PlaylistVideo.findAll.mockResolvedValue([{ playlist_id: 'PL1', youtube_id: 'yt1' }, { playlist_id: 'PL1', youtube_id: 'other' }]);
    folderVideos.videosInFolder.mockResolvedValue([
      video(1, '/data/__Kids/Blippi/Blippi - Title 1 [yt1].mp4', { last_downloaded_at: new Date('2026-09-01') }),
      video(2, '/data/__Kids/Blippi/Blippi - Title 2 [yt2].mp4', { last_downloaded_at: new Date('2026-09-30') }),
    ]);
    episodeInfo.getEpisodeInfoMap.mockResolvedValue(new Map());
    titleShowQueries.countActiveByChannel.mockResolvedValue(new Map());
  });

  test('404s an unknown folder', async () => {
    await expect(getFolderDetail('Nope')).rejects.toMatchObject({ status: 404, message: 'Library folder not found' });
  });

  test('resolves a folder named check and the main folder key', async () => {
    await expect(getFolderDetail('check')).resolves.toMatchObject({ name: 'check' });
    await expect(getFolderDetail('~main')).resolves.toMatchObject({ name: '' });
  });

  test('lists the channels that chose the folder with their videos here', async () => {
    const detail = await getFolderDetail('kids');

    expect(detail.name).toBe('Kids');
    expect(detail.channels).toEqual([{ channelId: 'UC1', name: 'Blippi', videoCount: 2 }]);
  });

  test('samples the followers of the default folder by name', async () => {
    const detail = await getFolderDetail('Kids');

    expect(detail.followers).toEqual({ count: 2, sample: ['Abe', 'Zed'] });
  });

  test('counts a playlist\'s videos in this folder only', async () => {
    const detail = await getFolderDetail('Kids');

    expect(detail.playlists).toEqual([{ playlistId: 'PL1', name: 'Songs', videoCount: 1 }]);
  });

  test('takes the most recent download as the example, with its path and no episode in a Videos folder', async () => {
    const detail = await getFolderDetail('Kids');

    expect(detail.example).toEqual({
      channelName: 'Blippi',
      title: 'Title 2',
      youtubeId: 'yt2',
      relativePath: 'Blippi/Blippi - Title 2 [yt2].mp4',
      episode: null,
    });
  });

  test('the example carries the stored show, season, episode and code of an episode', async () => {
    const stored = { showName: 'Blippi', season: 2026, episode: 3, code: 'S2026E03' };
    episodeInfo.getEpisodeInfoMap.mockResolvedValue(new Map([['yt2', stored]]));

    const detail = await getFolderDetail('Kids');

    expect(episodeInfo.getEpisodeInfoMap).toHaveBeenCalledWith([
      { youtubeId: 'yt2', filePath: '/data/__Kids/Blippi/Blippi - Title 2 [yt2].mp4' },
    ]);
    expect(detail.example.episode).toEqual(stored);
  });

  test('a failed episode lookup logs a warning and still answers', async () => {
    episodeInfo.getEpisodeInfoMap.mockRejectedValue(new Error('db down'));

    const detail = await getFolderDetail('Kids');

    expect(detail.example).toMatchObject({ youtubeId: 'yt2', episode: null });
    expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ youtubeId: 'yt2' }), expect.any(String));
  });

  test('takes the example path from the folder as it is spelled on disk', async () => {
    folderVideos.videosInFolder.mockResolvedValue([
      video(9, '/data/__kids/Blippi/Blippi - Title 9 [yt9].mp4', { libraryRoot: '/data/__kids' }),
    ]);

    const detail = await getFolderDetail('Kids');

    expect(detail.example.relativePath).toBe('Blippi/Blippi - Title 9 [yt9].mp4');
  });

  test('has no example without downloads', async () => {
    folderVideos.videosInFolder.mockResolvedValue([]);

    await expect(getFolderDetail('Kids')).resolves.toMatchObject({ example: null });
  });

  test('passes the deletion description through for a subfolder and null for the main folder', async () => {
    const description = { deletable: false, blockers: [{ code: 'default' }] };
    subfolderModule.describeDeletion.mockResolvedValue(description);

    await expect(getFolderDetail('Kids')).resolves.toMatchObject({ deletion: description });
    expect(subfolderModule.describeDeletion).toHaveBeenCalledWith('Kids');
    await expect(getFolderDetail('~main')).resolves.toMatchObject({ deletion: null });
    expect(subfolderModule.describeDeletion).toHaveBeenCalledTimes(1);
  });

  test('reads the layout of the folder', async () => {
    await expect(getFolderDetail('TV')).resolves.toMatchObject({ layout: 'tv' });
  });

  describe('title shows', () => {
    let titleShowStore;

    beforeEach(() => {
      titleShowStore = require('../titleShowStore');
      titleShowStore.hasActiveShows.mockReturnValue(false);
      Channel.findAll.mockResolvedValue([
        { channel_id: 'UC4', uploader: 'Beyblade', title: 'Beyblade', sub_folder: 'TV' },
        { channel_id: 'UC5', uploader: 'Maker', title: 'Maker', sub_folder: 'TV' },
      ]);
      folderVideos.videosInFolder.mockResolvedValue([]);
    });

    test('a TV shows folder counts only the channels that have an active show, in one query', async () => {
      titleShowStore.hasActiveShows.mockImplementation((channelId) => channelId === 'UC4');
      titleShowQueries.countActiveByChannel.mockResolvedValue(new Map([['UC4', 2], ['UC5', 3]]));

      const detail = await getFolderDetail('TV');

      expect(titleShowQueries.countActiveByChannel).toHaveBeenCalledTimes(1);
      expect(titleShowQueries.countActiveByChannel).toHaveBeenCalledWith(['UC4']);
      expect(detail.channels).toEqual([
        { channelId: 'UC4', name: 'Beyblade', videoCount: 0, titleShows: 2 },
        { channelId: 'UC5', name: 'Maker', videoCount: 0, titleShows: 0 },
      ]);
    });

    test('a TV shows folder whose channels have no active show makes no count query', async () => {
      const detail = await getFolderDetail('TV');

      expect(titleShowStore.hasActiveShows).toHaveBeenCalledWith('UC4');
      expect(titleShowQueries.countActiveByChannel).not.toHaveBeenCalled();
      expect(detail.channels.map((channel) => channel.titleShows)).toEqual([0, 0]);
    });

    test('a Videos folder runs no show query and adds no count', async () => {
      titleShowStore.hasActiveShows.mockReturnValue(true);

      const detail = await getFolderDetail('Kids');

      expect(titleShowQueries.countActiveByChannel).not.toHaveBeenCalled();
      expect(detail.channels.some((channel) => 'titleShows' in channel)).toBe(false);
    });

    test('a failed count logs a warning and still answers, without counts', async () => {
      const error = new Error('db down');
      titleShowStore.hasActiveShows.mockReturnValue(true);
      titleShowQueries.countActiveByChannel.mockRejectedValue(error);

      const detail = await getFolderDetail('TV');

      expect(detail.channels.map((channel) => channel.channelId)).toEqual(['UC4', 'UC5']);
      expect(detail.channels.some((channel) => 'titleShows' in channel)).toBe(false);
      expect(logger.warn).toHaveBeenCalledWith({ err: error, folder: 'TV' }, expect.any(String));
    });
  });
});
