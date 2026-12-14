jest.mock('axios');
jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock('../../configModule', () => ({ directoryPath: '/data', getConfig: jest.fn(() => ({})) }));
jest.mock('../../plexModule', () => ({
  refreshLibrariesForSubfolders: jest.fn(),
  REFRESH_SKIPPED_CODE: jest.requireActual('../../plexModule').REFRESH_SKIPPED_CODE,
}));
jest.mock('../../m3uGenerator', () => ({ generateChannelM3U: jest.fn(), deleteChannelM3U: jest.fn() }));
jest.mock('../../playlistOutputRefresh', () => ({ refreshForVideos: jest.fn() }));
jest.mock('../../sidecarWriter', () => ({ writeShowMetadata: jest.fn(), writeFolderArt: jest.fn() }));
jest.mock('../../mediaServers/serverRegistry', () => ({ getEnabledAdapters: jest.fn(() => []) }));
jest.mock('../../filesystem/directoryManager', () => ({ cleanupEmptyChannelDirectory: jest.fn() }));
jest.mock('../../filesystem/showFolderCleanup', () => {
  const actual = jest.requireActual('../../filesystem/showFolderCleanup');
  return { ...actual, cleanupOrphanShowFolder: jest.fn() };
});
jest.mock('../../../models/tvshow', () => ({ findAll: jest.fn() }));

const show = { id: 5, channel_id: 'UC1', name: 'Chan', folder_name: 'Chan', library_folder: 'TV' };
const tvChannel = { channel_id: 'UC1', description: 'About', m3u_enabled: true };
const videosChannel = { channel_id: 'UC2', description: null, m3u_enabled: true };

// Items as channelPlan.planChannel builds them (only the fields finishFiles reads).
const toTv = {
  youtubeId: 'abcdefghijk',
  layout: 'tv',
  fromLayout: 'videos',
  oldVideoPath: '/data/__Kids/Chan/Chan - T - abcdefghijk/Chan - T [abcdefghijk].mp4',
  newVideoPath: '/data/__TV/Chan/Season 2024/S2024E01 - T [abcdefghijk].mp4',
  oldAudioPath: null,
  newAudioPath: null,
};
const toVideos = {
  youtubeId: 'bbbbbbbbbbb',
  layout: 'videos',
  fromLayout: 'tv',
  oldVideoPath: '/data/__TV/Other/Season 2024/S2024E02 - U [bbbbbbbbbbb].mp4',
  newVideoPath: '/data/Other/Other - U [bbbbbbbbbbb].mp4',
  oldAudioPath: null,
  newAudioPath: null,
};

describe('reorganize followUp', () => {
  let followUp;
  let sidecarWriter;
  let m3uGenerator;
  let directoryManager;
  let showFolderCleanup;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.resetModules();
    sidecarWriter = require('../../sidecarWriter');
    m3uGenerator = require('../../m3uGenerator');
    directoryManager = require('../../filesystem/directoryManager');
    showFolderCleanup = require('../../filesystem/showFolderCleanup');
    followUp = require('../followUp');
  });

  it('finds the channel or show folder a path sits in', () => {
    expect(followUp.rootFolderOf('/data/__TV/Chan/Season 2024/a.mp4')).toBe('/data/__TV/Chan');
    expect(followUp.rootFolderOf('/data/Chan/a.mp4')).toBe('/data/Chan');
    expect(followUp.rootFolderOf('/elsewhere/a.mp4')).toBeNull();
  });

  describe('finishFiles', () => {
    it('writes the metadata of the show that received episodes, with the channel description', async () => {
      await followUp.finishFiles({ items: [toTv], channel: tvChannel, show, showDir: '/data/__TV/Chan' });

      expect(sidecarWriter.writeShowMetadata).toHaveBeenCalledWith({ show, showDir: '/data/__TV/Chan', plot: 'About' });
    });

    it('writes no show metadata when no episode arrived', async () => {
      await followUp.finishFiles({ items: [], channel: tvChannel, show, showDir: '/data/__TV/Chan' });

      expect(sidecarWriter.writeShowMetadata).not.toHaveBeenCalled();
    });

    it('removes the channel folder the episodes left', async () => {
      await followUp.finishFiles({ items: [toTv], channel: tvChannel, show, showDir: '/data/__TV/Chan' });

      expect(directoryManager.cleanupEmptyChannelDirectory)
        .toHaveBeenCalledWith('/data/__Kids/Chan', '/data', { includeIgnorableFiles: true });
      expect(sidecarWriter.writeFolderArt).not.toHaveBeenCalled();
    });

    it('writes channel art where videos arrived and removes the show folder they left', async () => {
      await followUp.finishFiles({ items: [toVideos], channel: videosChannel, show: null, showDir: null });

      expect(sidecarWriter.writeFolderArt).toHaveBeenCalledWith({ channelId: 'UC2', folderPath: '/data/Other' });
      expect(showFolderCleanup.cleanupOrphanShowFolder).toHaveBeenCalledWith('/data/__TV/Other');
    });

    it('finishes a whole move to TV from its folders when this run brought no item', async () => {
      await followUp.finishFiles({
        items: [], channel: tvChannel, show, showDir: '/data/__TV/Chan',
        wholeMove: { layout: 'tv', channelFolders: [], leftFolders: [['/data/Chan', 'videos']] },
      });

      expect(sidecarWriter.writeShowMetadata).toHaveBeenCalledWith({ show, showDir: '/data/__TV/Chan', plot: 'About' });
      expect(directoryManager.cleanupEmptyChannelDirectory).toHaveBeenCalledWith('/data/Chan', '/data', { includeIgnorableFiles: true });
      expect(m3uGenerator.deleteChannelM3U).toHaveBeenCalledWith('UC1');
    });

    it('finishes a whole move back to Videos from its folders when this run brought no item', async () => {
      await followUp.finishFiles({
        items: [], channel: videosChannel, show: null, showDir: null,
        wholeMove: { layout: 'videos', channelFolders: ['/data/Other'], leftFolders: [['/data/__TV/Other', 'tv']] },
      });

      expect(sidecarWriter.writeFolderArt).toHaveBeenCalledWith({ channelId: 'UC2', folderPath: '/data/Other' });
      expect(showFolderCleanup.cleanupOrphanShowFolder).toHaveBeenCalledWith('/data/__TV/Other');
      expect(m3uGenerator.generateChannelM3U).toHaveBeenCalledWith('UC2');
    });

    it('never treats the folder a whole move fills as one it emptied', async () => {
      await followUp.finishFiles({
        items: [], channel: tvChannel, show, showDir: '/data/__TV/Chan',
        wholeMove: { layout: 'tv', channelFolders: [], leftFolders: [['/data/__TV/Chan', 'tv']] },
      });

      expect(showFolderCleanup.cleanupOrphanShowFolder).not.toHaveBeenCalled();
    });

    it('never cleans a kept folder, whether the items left it or the whole move names it', async () => {
      const fromOthers = { ...toVideos, oldVideoPath: '/data/__TV/Shared/Season 2024/S2024E02 - U [bbbbbbbbbbb].mp4' };

      await followUp.finishFiles({
        items: [fromOthers], channel: videosChannel, show: null, showDir: null,
        wholeMove: { layout: 'videos', channelFolders: [], leftFolders: [['/data/__TV/Shared', 'tv']] },
        keepFolders: ['/data/__TV/Shared'],
      });

      expect(showFolderCleanup.cleanupOrphanShowFolder).not.toHaveBeenCalled();
    });

    it('regenerates the .m3u of a channel now saving to a Videos folder', async () => {
      await followUp.finishFiles({ items: [toVideos], channel: videosChannel, show: null, showDir: null });

      expect(m3uGenerator.generateChannelM3U).toHaveBeenCalledWith('UC2');
      expect(m3uGenerator.deleteChannelM3U).not.toHaveBeenCalled();
    });

    it('writes no .m3u for a channel that has it off', async () => {
      await followUp.finishFiles({
        items: [toVideos], channel: { ...videosChannel, m3u_enabled: false }, show: null, showDir: null,
      });

      expect(m3uGenerator.generateChannelM3U).not.toHaveBeenCalled();
    });

    it('removes the .m3u of a channel now saving to a TV shows folder', async () => {
      await followUp.finishFiles({ items: [toTv], channel: tvChannel, show, showDir: '/data/__TV/Chan' });

      expect(m3uGenerator.deleteChannelM3U).toHaveBeenCalledWith('UC1');
      expect(m3uGenerator.generateChannelM3U).not.toHaveBeenCalled();
    });

    it('keeps going when one step fails', async () => {
      sidecarWriter.writeShowMetadata.mockRejectedValue(new Error('EACCES'));
      directoryManager.cleanupEmptyChannelDirectory.mockRejectedValue(new Error('busy'));

      await expect(followUp.finishFiles({ items: [toTv], channel: tvChannel, show, showDir: '/data/__TV/Chan' }))
        .resolves.toBeUndefined();
      expect(m3uGenerator.deleteChannelM3U).toHaveBeenCalled();
    });

    describe('title shows', () => {
      let TvShow;
      const series = { id: 9, kind: 'title', channel_id: 'UC1', name: 'Series', folder_name: 'Series', library_folder: 'TV' };
      const other = { id: 10, kind: 'title', channel_id: 'UC1', name: 'Other', folder_name: 'Other', library_folder: 'TV' };
      const intoSeries = {
        ...toTv,
        youtubeId: 'ccccccccccc',
        oldVideoPath: '/data/__TV/Chan/Season 2024/S2024E03151200 - V [ccccccccccc].mp4',
        newVideoPath: '/data/__TV/Series/Season 01/S01E05 - V [ccccccccccc].mp4',
        fromLayout: 'tv',
        episode: { titleNumbered: true, show: { id: 9, key: 'title:9', kind: 'title', name: 'Series', dir: '/data/__TV/Series' } },
      };
      const outOfSeries = {
        ...toTv,
        youtubeId: 'ddddddddddd',
        oldVideoPath: '/data/__TV/Series/Season 01/S01E06 - W [ddddddddddd].mp4',
        newVideoPath: '/data/__TV/Chan/Season 2024/S2024E03151300 - W [ddddddddddd].mp4',
        fromLayout: 'tv',
        episode: { show: { id: 5, key: 'channel:UC1', kind: 'channel', name: 'Chan', dir: '/data/__TV/Chan' } },
      };

      beforeEach(() => {
        TvShow = require('../../../models/tvshow');
        TvShow.findAll.mockResolvedValue([series]);
      });

      it('writes the metadata of each show that received episodes', async () => {
        await followUp.finishFiles({ items: [intoSeries, toTv], channel: tvChannel, show, showDir: '/data/__TV/Chan' });

        expect(TvShow.findAll).toHaveBeenCalledWith({ where: { id: [9] } });
        expect(sidecarWriter.writeShowMetadata).toHaveBeenCalledWith({ show, showDir: '/data/__TV/Chan', plot: 'About' });
        expect(sidecarWriter.writeShowMetadata).toHaveBeenCalledWith({ show: series, showDir: '/data/__TV/Series' });
      });

      it('writes every active title show of the channel after a title show move, also with nothing moved', async () => {
        TvShow.findAll.mockResolvedValue([series, other]);

        await followUp.finishFiles({ items: [], channel: tvChannel, show, showDir: '/data/__TV/Chan', allTitleShows: true });

        expect(TvShow.findAll).toHaveBeenCalledWith({ where: { channel_id: 'UC1', kind: 'title', retired_at: null } });
        expect(sidecarWriter.writeShowMetadata).toHaveBeenCalledWith({ show: series, showDir: '/data/__TV/Series' });
        expect(sidecarWriter.writeShowMetadata).toHaveBeenCalledWith({ show: other, showDir: '/data/__TV/Other' });
      });

      it('reads no title show for a channel move whose items all went to the channel\'s own show', async () => {
        await followUp.finishFiles({ items: [toTv], channel: tvChannel, show, showDir: '/data/__TV/Chan' });

        expect(TvShow.findAll).not.toHaveBeenCalled();
      });

      it('removes a title show folder its episodes left, and never one that received episodes', async () => {
        await followUp.finishFiles({ items: [outOfSeries], channel: tvChannel, show, showDir: '/data/__TV/Chan' });
        expect(showFolderCleanup.cleanupOrphanShowFolder).toHaveBeenCalledWith('/data/__TV/Series');
        showFolderCleanup.cleanupOrphanShowFolder.mockClear();

        await followUp.finishFiles({ items: [outOfSeries, intoSeries], channel: tvChannel, show, showDir: '/data/__TV/Chan' });

        expect(showFolderCleanup.cleanupOrphanShowFolder).not.toHaveBeenCalled();
      });

      it('keeps going when the title shows cannot be read', async () => {
        TvShow.findAll.mockRejectedValue(new Error('database gone'));

        await expect(followUp.finishFiles({
          items: [intoSeries], channel: tvChannel, show, showDir: '/data/__TV/Chan', allTitleShows: true,
        })).resolves.toBeUndefined();
        expect(m3uGenerator.deleteChannelM3U).toHaveBeenCalled();
      });
    });
  });

  describe('finishServers', () => {
    let playlistOutputRefresh;
    let plexModule;
    let serverRegistry;

    // Lets pending promise callbacks run until the predicate holds (at most 1000 turns).
    const settle = async (predicate) => {
      for (let turn = 0; turn < 1000 && !predicate(); turn += 1) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    };

    // finishServers, answering with the scans it handed over.
    const finish = async (params) => {
      let scans;
      await followUp.finishServers({
        onScans: (handed) => {
          scans = handed;
        },
        ...params,
      });
      return scans;
    };

    beforeEach(() => {
      playlistOutputRefresh = require('../../playlistOutputRefresh');
      plexModule = require('../../plexModule');
      serverRegistry = require('../../mediaServers/serverRegistry');
    });

    it('asks the servers to scan, hands over the scans and schedules the restores before the playlist refresh starts', async () => {
      const jellyfin = { serverType: 'jellyfin', triggerLibraryScan: jest.fn().mockResolvedValue(undefined) };
      serverRegistry.getEnabledAdapters.mockReturnValue([jellyfin]);
      let finishPlaylists;
      playlistOutputRefresh.refreshForVideos.mockImplementation(() => new Promise((resolve) => {
        finishPlaylists = resolve;
      }));
      const onScans = jest.fn();
      const scheduleRestores = jest.fn();

      const finishing = followUp.finishServers({
        youtubeIds: ['abcdefghijk'], libraryFolders: ['TV'], onScans, scheduleRestores,
      });
      await settle(() => playlistOutputRefresh.refreshForVideos.mock.calls.length === 1);

      expect(jellyfin.triggerLibraryScan).toHaveBeenCalledTimes(1);
      expect(jellyfin.triggerLibraryScan.mock.invocationCallOrder[0])
        .toBeLessThan(playlistOutputRefresh.refreshForVideos.mock.invocationCallOrder[0]);
      expect(onScans).toHaveBeenCalledWith([{ serverType: 'jellyfin', ok: true, error: null }]);
      expect(scheduleRestores).toHaveBeenCalledTimes(1);
      finishPlaylists();
      await finishing;
    });

    it('refreshes both libraries, scans, schedules the restores, then re-syncs playlists with moved videos', async () => {
      const jellyfin = { serverType: 'jellyfin', triggerLibraryScan: jest.fn().mockResolvedValue(undefined) };
      serverRegistry.getEnabledAdapters.mockReturnValue([{ serverType: 'plex' }, jellyfin]);
      const scheduleRestores = jest.fn();

      const scans = await finish({
        youtubeIds: ['abcdefghijk'], libraryFolders: ['Kids', 'TV'], scheduleRestores,
      });

      expect(playlistOutputRefresh.refreshForVideos).toHaveBeenCalledWith(['abcdefghijk']);
      expect(plexModule.refreshLibrariesForSubfolders).toHaveBeenCalledWith(['Kids', 'TV'], { strict: true });
      expect(jellyfin.triggerLibraryScan).toHaveBeenCalledWith(null, { strict: true });
      expect(scans).toEqual([
        { serverType: 'plex', ok: true, error: null },
        { serverType: 'jellyfin', ok: true, error: null },
      ]);
      expect(scheduleRestores).toHaveBeenCalledTimes(1);
      expect(scheduleRestores.mock.invocationCallOrder[0])
        .toBeGreaterThan(jellyfin.triggerLibraryScan.mock.invocationCallOrder[0]);
    });

    it('refreshes the Plex library of the main folder', async () => {
      serverRegistry.getEnabledAdapters.mockReturnValue([{ serverType: 'plex' }]);

      await finish({ youtubeIds: ['abcdefghijk'], libraryFolders: ['', 'Videos'], scheduleRestores: jest.fn() });

      expect(plexModule.refreshLibrariesForSubfolders).toHaveBeenCalledWith([null, 'Videos'], { strict: true });
    });

    it('reports a 401 from Jellyfin as a failed scan request and still schedules the restores', async () => {
      const axios = require('axios');
      const logger = require('../../../logger');
      const JellyfinAdapter = jest.requireActual('../../mediaServers/adapters/jellyfinAdapter');
      const jellyfin = new JellyfinAdapter({ jellyfinUrl: 'http://jf:8096', jellyfinApiKey: 'SECRETKEY', jellyfinUserId: 'USR' });
      const emby = { serverType: 'emby', triggerLibraryScan: jest.fn().mockResolvedValue(undefined) };
      axios.post.mockRejectedValue({
        isAxiosError: true,
        response: { status: 401 },
        message: 'Request failed with status code 401',
        config: { url: 'http://jf:8096/Library/Refresh', headers: { Authorization: 'MediaBrowser Token="SECRETKEY"' } },
      });
      serverRegistry.getEnabledAdapters.mockReturnValue([jellyfin, emby]);
      const scheduleRestores = jest.fn();

      const scans = await finish({ youtubeIds: ['abcdefghijk'], libraryFolders: ['TV'], scheduleRestores });

      expect(scans).toEqual([
        { serverType: 'jellyfin', ok: false, error: 'HTTP 401' },
        { serverType: 'emby', ok: true, error: null },
      ]);
      expect(scheduleRestores).toHaveBeenCalledTimes(1);
      const logged = JSON.stringify([...logger.warn.mock.calls, ...logger.error.mock.calls]);
      expect(logged).not.toContain('SECRETKEY');
    });

    it('reports Plex unreachable with its reason and still schedules the restores', async () => {
      serverRegistry.getEnabledAdapters.mockReturnValue([{ serverType: 'plex' }]);
      plexModule.refreshLibrariesForSubfolders.mockRejectedValue(
        Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:32400'), { code: 'ECONNREFUSED' })
      );
      const scheduleRestores = jest.fn();

      const scans = await finish({ youtubeIds: ['abcdefghijk'], libraryFolders: ['TV'], scheduleRestores });

      expect(scans).toEqual([{ serverType: 'plex', ok: false, error: 'not reachable' }]);
      expect(scheduleRestores).toHaveBeenCalledTimes(1);
    });

    it('schedules the restores even when the playlist refresh and the server listing fail', async () => {
      playlistOutputRefresh.refreshForVideos.mockRejectedValue(new Error('db down'));
      serverRegistry.getEnabledAdapters.mockImplementation(() => {
        throw new Error('bad config');
      });
      const scheduleRestores = jest.fn();

      await expect(finish({ youtubeIds: ['abcdefghijk'], libraryFolders: ['TV'], scheduleRestores }))
        .resolves.toEqual([]);
      expect(scheduleRestores).toHaveBeenCalledTimes(1);
    });

    it('still refreshes the playlists when the servers cannot be listed', async () => {
      serverRegistry.getEnabledAdapters.mockImplementation(() => {
        throw new Error('bad config');
      });

      await finish({ youtubeIds: ['abcdefghijk'], libraryFolders: ['TV'], scheduleRestores: jest.fn() });

      expect(playlistOutputRefresh.refreshForVideos).toHaveBeenCalledWith(['abcdefghijk']);
    });

    it('keeps the scans when the playlist refresh fails', async () => {
      serverRegistry.getEnabledAdapters.mockReturnValue([{ serverType: 'plex' }]);
      playlistOutputRefresh.refreshForVideos.mockRejectedValue(new Error('db down'));

      await expect(finish({ youtubeIds: ['abcdefghijk'], libraryFolders: ['TV'], scheduleRestores: jest.fn() }))
        .resolves.toEqual([{ serverType: 'plex', ok: true, error: null }]);
    });

    it('still schedules the restores and refreshes the playlists when the scans cannot be handed over', async () => {
      const scheduleRestores = jest.fn();

      await followUp.finishServers({
        youtubeIds: ['abcdefghijk'],
        libraryFolders: ['TV'],
        onScans: jest.fn().mockRejectedValue(new Error('database gone')),
        scheduleRestores,
      });

      expect(scheduleRestores).toHaveBeenCalledTimes(1);
      expect(playlistOutputRefresh.refreshForVideos).toHaveBeenCalledWith(['abcdefghijk']);
    });

    it('asks no server to scan when nothing moved, but still schedules the restores', async () => {
      const jellyfin = { serverType: 'jellyfin', triggerLibraryScan: jest.fn() };
      serverRegistry.getEnabledAdapters.mockReturnValue([jellyfin]);
      const scheduleRestores = jest.fn();

      const scans = await finish({ youtubeIds: [], libraryFolders: [], scheduleRestores });

      expect([scans, jellyfin.triggerLibraryScan.mock.calls.length, scheduleRestores.mock.calls.length]).toEqual([[], 0, 1]);
    });

    it('syncs the playlists again once the servers have had time to index the moved files', async () => {
      const scheduled = [];
      const schedule = jest.fn((fn, ms) => {
        scheduled.push({ fn, ms });
        return { unref: jest.fn() };
      });

      await finish({
        youtubeIds: ['abcdefghijk'], libraryFolders: ['TV'], scheduleRestores: jest.fn(), resync: { schedule },
      });
      expect(scheduled.map((entry) => entry.ms)).toEqual(followUp.PLAYLIST_RESYNC_DELAYS_MS);
      expect(followUp.PLAYLIST_RESYNC_DELAYS_MS).toEqual([5 * 60 * 1000, 15 * 60 * 1000]);
      playlistOutputRefresh.refreshForVideos.mockClear();
      scheduled[0].fn();

      await new Promise((resolve) => setImmediate(resolve));
      expect(playlistOutputRefresh.refreshForVideos).toHaveBeenCalledWith(['abcdefghijk']);
    });
  });
});
