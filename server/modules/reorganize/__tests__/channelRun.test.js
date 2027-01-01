const fs = require('fs');
const os = require('os');
const path = require('path');

jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock('../../configModule', () => ({ directoryPath: null, getConfig: jest.fn(() => ({})), getDefaultSubfolder: jest.fn(() => '') }));
jest.mock('../../../models/reorganizerun', () => require('./fixtures/reorganizeRunModel').createReorganizeRunModel());
jest.mock('../../../models/channel', () => ({ findOne: jest.fn() }));
jest.mock('../../../models/videowatchstatus', () => ({ findAll: jest.fn() }));
jest.mock('../../../models/video', () => ({ findAll: jest.fn().mockResolvedValue([]) }));
jest.mock('../../../models/videoclassification', () => ({ findAll: jest.fn().mockResolvedValue([]) }));
jest.mock('../../tvShows/titleShowStore', () => ({ listTitleShows: jest.fn().mockResolvedValue([]) }));
jest.mock('../../sidecarWriter', () => ({ POSTER_FILE: 'poster.jpg', BACKDROP_FILE: 'backdrop.jpg' }));
jest.mock('../../mediaServers/serverRegistry', () => ({ getEnabledAdapters: jest.fn(() => []) }));
jest.mock('../../mediaServers/watchStatusHolds', () => ({
  isHoldable: jest.fn((row) => row.server_type !== 'plex' || String(row.server_user_id) === '1'),
  releaseUnmovedHolds: jest.fn(),
}));
jest.mock('../../tvShows/showStore', () => ({ findChannelShow: jest.fn() }));
jest.mock('../../tvShows/channelLayout', () => ({
  resolveLayoutTarget: jest.fn(),
  MESSAGES: { mp3: 'TV shows are video-only. Change this channel\'s download type to Video Only first.' },
}));
jest.mock('../../tvShows/folderChoice', () => ({ channelFolderProblem: jest.fn(() => null) }));
jest.mock('../../tvShows/channelFolders', () => ({
  showDirectory: jest.fn((show) => require('path').join(
    require('../../configModule').directoryPath, `__${show.library_folder}`, show.folder_name
  )),
}));
jest.mock('../../tvShows/routing', () => ({
  resolveDestination: jest.fn(({ channelRecord }) => (['TV', 'TV2'].includes(channelRecord.sub_folder)
    ? { layout: 'tv', libraryFolder: channelRecord.sub_folder }
    : { layout: 'videos', subfolder: channelRecord.sub_folder || null, redirectedFrom: null })),
}));
jest.mock('../channelPlan', () => ({ planChannel: jest.fn(), scopeOf: jest.fn(), titleEpisodesInPlace: jest.fn() }));
jest.mock('../videoMover', () => ({ moveVideo: jest.fn() }));
jest.mock('../relocate', () => ({ relocateDirectory: jest.fn(), rebaseRows: jest.fn() }));
jest.mock('../followUp', () => ({ finishFiles: jest.fn() }));
jest.mock('../../../models/tvshow', () => ({ findAll: jest.fn() }));

describe('reorganize channelRun', () => {
  let root;
  let channelRun;
  let runStore;
  let Channel;
  let VideoWatchStatus;
  let serverRegistry;
  let watchStatusHolds;
  let showStore;
  let channelLayout;
  let folderChoice;
  let channelPlan;
  let videoMover;
  let relocate;
  let followUp;
  let TvShow;
  let showRows;
  let channelRow;

  const id = (n) => `video${String(n).padStart(6, '0')}`;
  const show = { id: 5, channel_id: 'UC1', name: 'Chan', folder_name: 'Chan', library_folder: 'TV' };

  function item(n, overrides = {}) {
    return {
      videoId: n,
      youtubeId: id(n),
      title: `Video ${n}`,
      layout: 'tv',
      fromLayout: 'videos',
      oldVideoPath: path.join(root, 'Chan', `Chan - Video ${n} - ${id(n)}`, `Video ${n} [${id(n)}].mp4`),
      newVideoPath: path.join(root, '__TV', 'Chan', 'Season 2024', `S2024E0${n} - Video ${n} [${id(n)}].mp4`),
      oldAudioPath: null,
      newAudioPath: null,
      episode: { code: `S2024E0${n}`, season: 2024, episode: n },
      flags: [],
      ...overrides,
    };
  }

  function plan(items = [], overrides = {}) {
    return {
      channelId: 'UC1',
      channelName: 'Chan',
      from: { layout: 'videos', libraryFolder: '' },
      to: { layout: 'tv', libraryFolder: 'TV' },
      show: { action: 'create', id: null, name: 'Chan', libraryFolder: 'TV', folderName: 'Chan', from: null },
      showFolderMove: null,
      items,
      problems: [],
      unchanged: 0,
      totals: { videos: items.length, toTv: items.length, toVideos: 0, otherFolders: 0, adopted: 0, downloadTime: 0, audioToTv: 0 },
      ...overrides,
    };
  }

  function problem(n, kind, overrides = {}) {
    return { videoId: n, youtubeId: id(n), title: `Video ${n}`, problem: kind, detail: null, ...overrides };
  }

  function rowOf(n, dir) {
    return { id: n, youtubeId: id(n), filePath: path.join(dir, `Video ${n} [${id(n)}].mp4`), audioFilePath: null };
  }

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'channel-run-'));
    require('../../configModule').directoryPath = root;
    Channel = require('../../../models/channel');
    VideoWatchStatus = require('../../../models/videowatchstatus');
    serverRegistry = require('../../mediaServers/serverRegistry');
    watchStatusHolds = require('../../mediaServers/watchStatusHolds');
    showStore = require('../../tvShows/showStore');
    channelLayout = require('../../tvShows/channelLayout');
    folderChoice = require('../../tvShows/folderChoice');
    channelPlan = require('../channelPlan');
    videoMover = require('../videoMover');
    relocate = require('../relocate');
    followUp = require('../followUp');
    TvShow = require('../../../models/tvshow');
    runStore = require('../runStore');
    channelRun = require('../channelRun');
    // tv_shows rows, read like the table: a channel id excluded by Op.ne,
    // library folders compared ignoring case.
    showRows = [];
    TvShow.findAll.mockImplementation(async ({ where }) => {
      const { Op } = require('sequelize');
      const notChannel = where.channel_id && where.channel_id[Op.ne];
      return showRows.filter((row) => row.channel_id !== notChannel
        && row.library_folder.toLowerCase() === String(where.library_folder).toLowerCase());
    });

    channelRow = { channel_id: 'UC1', title: 'Chan', folder_name: 'Chan', sub_folder: null, audio_format: null };
    Channel.findOne.mockImplementation(async () => channelRow);
    VideoWatchStatus.findAll.mockResolvedValue([]);
    showStore.findChannelShow.mockResolvedValue(show);
    channelLayout.resolveLayoutTarget.mockResolvedValue('TV');
    channelPlan.scopeOf.mockResolvedValue([]);
    videoMover.moveVideo.mockResolvedValue(undefined);
    relocate.relocateDirectory.mockImplementation(async ({ from, to }) => ({ moves: [{ from, to }], collisions: [], sourceRemoved: true }));
    relocate.rebaseRows.mockResolvedValue({ rows: 1 });
    watchStatusHolds.releaseUnmovedHolds.mockResolvedValue(0);
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  describe('resolveChannelChange', () => {
    test('a layout change resolves through resolveLayoutTarget', async () => {
      const resolved = await channelRun.resolveChannelChange({ kind: 'channel', channelId: 'UC1', layout: 'tv', folder: 'TV' });

      expect(channelLayout.resolveLayoutTarget).toHaveBeenCalledWith({ channel: channelRow, layout: 'tv', folder: 'TV' });
      expect(resolved).toEqual({ channel: channelRow, subFolder: 'TV' });
    });

    test('a subFolder change is validated and trimmed', async () => {
      expect((await channelRun.resolveChannelChange({ kind: 'channel', channelId: 'UC1', subFolder: ' Kids ' })).subFolder).toBe('Kids');
      expect((await channelRun.resolveChannelChange({ kind: 'channel', channelId: 'UC1', subFolder: null })).subFolder).toBeNull();
      expect(channelLayout.resolveLayoutTarget).not.toHaveBeenCalled();
    });

    test.each([
      ['no channelId', { kind: 'channel' }, 400],
      ['a numeric subFolder', { kind: 'channel', channelId: 'UC1', subFolder: 7 }, 400],
      ['a subFolder with a slash', { kind: 'channel', channelId: 'UC1', subFolder: 'a/b' }, 400],
    ])('refuses %s with %i', async (label, change, status) => {
      await expect(channelRun.resolveChannelChange(change)).rejects.toMatchObject({ status });
    });

    test('refuses a folder the folder rules do not allow', async () => {
      folderChoice.channelFolderProblem.mockReturnValueOnce('Not here.');
      await expect(channelRun.resolveChannelChange({ kind: 'channel', channelId: 'UC1', subFolder: 'Kids' }))
        .rejects.toMatchObject({ status: 400, message: 'Not here.' });
    });

    test('an unknown channel is a 404', async () => {
      Channel.findOne.mockResolvedValueOnce(null);
      await expect(channelRun.resolveChannelChange({ kind: 'channel', channelId: 'UCnone', layout: 'tv' }))
        .rejects.toMatchObject({ status: 404 });
    });

    test('an MP3 channel cannot become a TV show', async () => {
      channelRow.audio_format = 'mp3_only';
      await expect(channelRun.resolveChannelChange({ kind: 'channel', channelId: 'UC1', layout: 'tv' }))
        .rejects.toMatchObject({ status: 400, message: channelLayout.MESSAGES.mp3 });
    });
  });

  describe('previewChannel', () => {
    test('plans from the row before the save and gives paths inside the downloads folder', async () => {
      channelPlan.planChannel.mockResolvedValue(plan([item(1, { flags: ['adopted'] })], { unchanged: 2 }));

      const preview = await channelRun.previewChannel({ kind: 'channel', channelId: 'UC1', layout: 'tv' });

      expect(channelPlan.planChannel).toHaveBeenCalledWith({ channel: channelRow, subFolder: 'TV' });
      expect(preview).toEqual(expect.objectContaining({
        kind: 'channel',
        label: 'Chan',
        needed: true,
        change: { kind: 'channel', channelId: 'UC1', subFolder: 'TV' },
        itemsMore: 0,
        problems: [],
        problemsMore: 0,
        watchState: [],
        blocked: null,
      }));
      expect(preview.items).toEqual([{
        youtubeId: id(1),
        title: 'Video 1',
        from: path.join('Chan', `Chan - Video 1 - ${id(1)}`, `Video 1 [${id(1)}].mp4`),
        to: path.join('__TV', 'Chan', 'Season 2024', `S2024E01 - Video 1 [${id(1)}].mp4`),
        episode: 'S2024E01',
        flags: ['adopted'],
      }]);
      expect(preview.channel).toEqual(expect.objectContaining({ channelId: 'UC1', name: 'Chan', showFolderMove: null }));
      expect(preview.totals).toEqual(expect.objectContaining({ moving: 1, unchanged: 2, problems: 0 }));
    });

    test('needs nothing when every video is already in place', async () => {
      channelPlan.planChannel.mockResolvedValue(plan([], { unchanged: 3 }));

      const preview = await channelRun.previewChannel({ kind: 'channel', channelId: 'UC1', layout: 'tv' });

      expect(preview.needed).toBe(false);
      expect(preview.items).toEqual([]);
    });

    test('cuts items and problems to 200 and says how many more there are', async () => {
      const items = Array.from({ length: 205 }, (_, i) => item(i + 1));
      const problems = Array.from({ length: 203 }, (_, i) => ({
        videoId: 1000 + i, youtubeId: id(1000 + i), title: 'Gone', problem: 'missing', detail: null,
      }));
      channelPlan.planChannel.mockResolvedValue(plan(items, { problems }));

      const preview = await channelRun.previewChannel({ kind: 'channel', channelId: 'UC1', layout: 'tv' });

      expect(preview.items).toHaveLength(200);
      expect(preview.itemsMore).toBe(5);
      expect(preview.problems).toHaveLength(200);
      expect(preview.problemsMore).toBe(3);
      expect(preview.totals.problems).toBe(203);
    });

    test('a collision names the path inside the downloads folder', async () => {
      const target = path.join(root, '__TV', 'Chan', 'Season 2024', 'taken.mp4');
      channelPlan.planChannel.mockResolvedValue(plan([item(1)], {
        problems: [{ videoId: 1, youtubeId: id(1), title: 'Video 1', problem: 'collision', detail: target }],
      }));

      const preview = await channelRun.previewChannel({ kind: 'channel', channelId: 'UC1', layout: 'tv' });

      expect(preview.problems).toEqual([{
        youtubeId: id(1), title: 'Video 1', problem: 'collision', detail: path.join('__TV', 'Chan', 'Season 2024', 'taken.mp4'),
      }]);
    });

    test('a show folder that moves as it is is needed, and its videos count for watch state', async () => {
      const fromDir = path.join(root, '__TV', 'Chan');
      const toDir = path.join(root, '__TV2', 'Chan');
      channelPlan.planChannel.mockResolvedValue(plan([], { showFolderMove: { from: fromDir, to: toDir, videos: 2 } }));
      channelPlan.scopeOf.mockResolvedValue([rowOf(1, path.join(fromDir, 'Season 2024')), rowOf(2, path.join(root, 'Other'))]);
      serverRegistry.getEnabledAdapters.mockReturnValue([{ serverType: 'jellyfin' }]);
      VideoWatchStatus.findAll.mockResolvedValue([
        { video_id: 1, server_type: 'jellyfin', server_user_id: 'u1', played: true, position_ms: null },
      ]);

      const preview = await channelRun.previewChannel({ kind: 'channel', channelId: 'UC1', layout: 'tv', folder: 'TV2' });

      expect(preview.needed).toBe(true);
      expect(preview.channel.showFolderMove).toEqual({ from: path.join('__TV', 'Chan'), to: path.join('__TV2', 'Chan'), videos: 2 });
      expect(VideoWatchStatus.findAll.mock.calls[0][0].where.video_id).toEqual([1]);
      expect(preview.watchState).toEqual([{ serverType: 'jellyfin', videos: 1, users: 1, restores: 'push' }]);
    });
  });

  describe('a channel with title shows', () => {
    const titles = { shows: [], rows: new Map(), patterns: new Map(), highWater: new Map() };
    let titlesOf;
    let run;

    beforeEach(async () => {
      titlesOf = jest.fn().mockResolvedValue(titles);
      channelPlan.planChannel.mockResolvedValue(plan([item(1)]));
      run = await runStore.createRun({ kind: 'titleShows', scope: 'UC1', detail: { label: 'Chan' } });
    });

    test('the review of a switch to a TV shows folder plans the title shows as they will be after the save', async () => {
      channelRow.sub_folder = 'Kids';

      await channelRun.previewChannel({ kind: 'channel', channelId: 'UC1', layout: 'tv' }, { titlesOf });

      expect(titlesOf).toHaveBeenCalledWith({ ...channelRow, sub_folder: 'TV' });
      expect(channelRow.sub_folder).toBe('Kids');
      expect(channelPlan.planChannel).toHaveBeenCalledWith({ channel: channelRow, subFolder: 'TV', titles });
    });

    test('the review of a switch to a Videos folder asks for no title rows', async () => {
      channelRow.sub_folder = 'TV';

      await channelRun.previewChannel({ kind: 'channel', channelId: 'UC1', subFolder: 'Kids' }, { titlesOf });

      expect(titlesOf).not.toHaveBeenCalled();
      expect(channelPlan.planChannel).toHaveBeenCalledWith({ channel: channelRow, subFolder: 'Kids' });
    });

    describe('the shows the review names (titleShows)', () => {
      let titleShowStore;
      let VideoClassification;
      const titleShow = (id, name, position) => ({ id, key: `title:${id}`, name, position, retired: false, patterns: [] });

      beforeEach(() => {
        titleShowStore = require('../../tvShows/titleShowStore');
        VideoClassification = require('../../../models/videoclassification');
      });

      test('a switch to a TV shows folder lists each show that receives videos, in the shows\' order', async () => {
        channelRow.sub_folder = 'Kids';
        const shows = [
          { key: 'title:9', id: 9, name: 'Series', folderName: 'Series', libraryFolder: 'TV', active: true },
          { key: 'title:11', id: 11, name: 'Quiet', folderName: 'Quiet', libraryFolder: 'TV', active: true },
          { key: 'title:10', id: 10, name: 'Other', folderName: 'Other', libraryFolder: 'TV', active: true },
          { key: 'title:8', id: 8, name: 'Removed', folderName: 'Removed', libraryFolder: 'TV', active: false },
        ];
        titlesOf.mockResolvedValue({ ...titles, shows });
        const intoShow = (n, key) => item(n, { episode: { code: 'S01E01', titleNumbered: true, show: { key } } });
        channelPlan.planChannel.mockResolvedValue(plan([
          intoShow(1, 'title:10'), intoShow(2, 'title:9'), intoShow(3, 'title:9'), item(4, { episode: { code: 'S2024E04', show: { key: 'channel:UC1' } } }),
        ], { titleShows: [], totals: { videos: 4, toTv: 4, toShows: 3 } }));

        const preview = await channelRun.previewChannel({ kind: 'channel', channelId: 'UC1', layout: 'tv' }, { titlesOf });

        expect(preview.titleShows).toEqual([{ name: 'Series', items: 2 }, { name: 'Other', items: 1 }]);
        expect(preview.titleShows.reduce((sum, show) => sum + show.items, 0)).toBe(preview.totals.toShows);
        expect(titleShowStore.listTitleShows).not.toHaveBeenCalled();
        expect(VideoClassification.findAll).not.toHaveBeenCalled();
      });

      test('a switch to a Videos folder lists the shows whose episodes are among the moving videos', async () => {
        channelRow.sub_folder = 'TV';
        titleShowStore.listTitleShows.mockResolvedValue([titleShow(9, 'Series', 0), titleShow(10, 'Quiet', 1)]);
        const toVideos = (n) => item(n, { layout: 'videos', episode: null });
        channelPlan.planChannel.mockResolvedValue(plan([toVideos(1), toVideos(2), toVideos(3), toVideos(4)], {
          to: { layout: 'videos', libraryFolder: 'Kids' },
        }));
        VideoClassification.findAll.mockResolvedValue([
          { youtube_id: id(1), show_id: 9, status: 'assigned' },
          { youtube_id: id(2), show_id: 9, status: 'assigned' },
          { youtube_id: id(3), show_id: 9, status: 'pending_number' },
          // An episode of the channel's own show.
          { youtube_id: id(4), show_id: 5, status: 'assigned' },
        ]);

        const preview = await channelRun.previewChannel({ kind: 'channel', channelId: 'UC1', subFolder: 'Kids' }, { titlesOf });

        expect(preview.titleShows).toEqual([{ name: 'Series', items: 3 }]);
        expect(titleShowStore.listTitleShows).toHaveBeenCalledWith('UC1');
        expect(VideoClassification.findAll).toHaveBeenCalledTimes(1);
        expect(VideoClassification.findAll.mock.calls[0][0].where).toEqual({ youtube_id: [id(1), id(2), id(3), id(4)] });
      });

      test('a duplicate or opted-out row in a show is not one of its episodes', async () => {
        channelRow.sub_folder = 'TV';
        titleShowStore.listTitleShows.mockResolvedValue([titleShow(9, 'Series', 0)]);
        channelPlan.planChannel.mockResolvedValue(plan([item(1, { layout: 'videos' }), item(2, { layout: 'videos' })], {
          to: { layout: 'videos', libraryFolder: 'Kids' },
        }));
        VideoClassification.findAll.mockResolvedValue([
          { youtube_id: id(1), show_id: 9, status: 'duplicate' },
          { youtube_id: id(2), show_id: 9, status: 'opted_out' },
        ]);

        const preview = await channelRun.previewChannel({ kind: 'channel', channelId: 'UC1', subFolder: 'Kids' }, { titlesOf });

        expect(preview.titleShows).toEqual([]);
      });

      test('a channel without title shows gets none, both ways, with one show read to Videos and no row read', async () => {
        channelRow.sub_folder = 'Kids';
        const noShows = jest.fn().mockResolvedValue(null);

        const toTv = await channelRun.previewChannel({ kind: 'channel', channelId: 'UC1', layout: 'tv' }, { titlesOf: noShows });
        channelRow.sub_folder = 'TV';
        channelPlan.planChannel.mockResolvedValue(plan([item(1, { layout: 'videos' })], { to: { layout: 'videos', libraryFolder: 'Kids' } }));
        const toVideos = await channelRun.previewChannel({ kind: 'channel', channelId: 'UC1', subFolder: 'Kids' }, { titlesOf: noShows });

        expect([toTv.titleShows, toVideos.titleShows]).toEqual([[], []]);
        expect(titleShowStore.listTitleShows).toHaveBeenCalledTimes(1);
        expect(VideoClassification.findAll).not.toHaveBeenCalled();
      });

      test('a review to Videos with nothing moving reads no classification row', async () => {
        channelRow.sub_folder = 'TV';
        titleShowStore.listTitleShows.mockResolvedValue([titleShow(9, 'Series', 0)]);
        channelPlan.planChannel.mockResolvedValue(plan([], { to: { layout: 'videos', libraryFolder: 'Kids' } }));

        const preview = await channelRun.previewChannel({ kind: 'channel', channelId: 'UC1', subFolder: 'Kids' }, { titlesOf });

        expect(preview.titleShows).toEqual([]);
        expect(VideoClassification.findAll).not.toHaveBeenCalled();
      });

      test('a run to a Videos folder reads no title show and no classification row', async () => {
        channelRow.sub_folder = 'Kids';
        channelPlan.planChannel.mockResolvedValue(plan([item(1, { layout: 'videos' })], { to: { layout: 'videos', libraryFolder: 'Kids' } }));

        await channelRun.runChannel({ run, channel: channelRow, titlesOf });
        await channelRun.videosLeftToMove('UC1', { titlesOf });

        expect(titleShowStore.listTitleShows).not.toHaveBeenCalled();
        expect(VideoClassification.findAll).not.toHaveBeenCalled();
      });
    });

    test('a run plans with the title rows of the channel as saved', async () => {
      channelRow.sub_folder = 'TV';

      await channelRun.runChannel({ run, channel: { ...channelRow, sub_folder: 'Stale' }, titlesOf });

      expect(titlesOf).toHaveBeenCalledWith(channelRow);
      expect(channelPlan.planChannel).toHaveBeenCalledWith({ channel: channelRow, subFolder: 'TV', titles });
    });

    test('a title show run writes every active title show; a channel run does not ask for that', async () => {
      channelRow.sub_folder = 'TV';
      const channelRunRow = await runStore.createRun({ kind: 'channel', scope: 'UC1', detail: { label: 'Chan' } });

      await channelRun.runChannel({ run, channel: channelRow, titlesOf });
      await channelRun.runChannel({ run: channelRunRow, channel: channelRow, titlesOf });

      expect(followUp.finishFiles.mock.calls[0][0]).toEqual(expect.objectContaining({ allTitleShows: true }));
      expect(followUp.finishFiles.mock.calls[1][0]).not.toHaveProperty('allTitleShows');
    });

    describe('a title show run that leaves a video behind without moving any', () => {
      const unreadable = { videoId: 2, youtubeId: id(2), title: 'Video 2', problem: 'unreadable', detail: null };

      test.each([
        ['one the plan cannot move', () => channelPlan.planChannel.mockResolvedValue(plan([], { problems: [unreadable] }))],
        ['one that fails to move', () => {
          channelPlan.planChannel.mockResolvedValue(plan([item(2)]));
          videoMover.moveVideo.mockRejectedValue(Object.assign(new Error('Retry in a minute.'), { filesMoved: false }));
        }],
      ])('still writes the saved show and season names, and cleans no folder: %s', async (label, arrange) => {
        channelRow.sub_folder = 'TV';
        arrange();

        const result = await channelRun.runChannel({ run, channel: channelRow, titlesOf });

        expect(result).toEqual(expect.objectContaining({ moved: 0, failed: 1 }));
        expect(followUp.finishFiles).toHaveBeenCalledWith(expect.objectContaining({
          items: [], allTitleShows: true, wholeMove: null,
        }));
      });
    });

    test('a channel run that leaves every video behind finishes no files', async () => {
      channelRow.sub_folder = 'TV';
      const channelRunRow = await runStore.createRun({ kind: 'channel', scope: 'UC1', detail: { label: 'Chan' } });
      channelPlan.planChannel.mockResolvedValue(plan([], {
        problems: [{ videoId: 2, youtubeId: id(2), title: 'Video 2', problem: 'unreadable', detail: null }],
      }));

      await channelRun.runChannel({ run: channelRunRow, channel: channelRow, titlesOf });

      expect(followUp.finishFiles).not.toHaveBeenCalled();
    });

    test('title rows that cannot be planned stop the run before anything moves', async () => {
      channelRow.sub_folder = 'TV';
      titlesOf.mockRejectedValue(new Error('python: /usr/src/app/server/utils/title-filter-regex.py crashed'));

      await expect(channelRun.runChannel({ run, channel: channelRow, titlesOf })).rejects.toThrow(/crashed/);

      expect(channelPlan.planChannel).not.toHaveBeenCalled();
      expect(videoMover.moveVideo).not.toHaveBeenCalled();
    });

    test('a channel saved to a Videos folder asks for no title rows', async () => {
      channelRow.sub_folder = 'Kids';
      channelPlan.planChannel.mockResolvedValue(plan([], { to: { layout: 'videos', libraryFolder: 'Kids' } }));

      await channelRun.runChannel({ run, channel: channelRow, titlesOf });

      expect(titlesOf).not.toHaveBeenCalled();
      expect(channelPlan.planChannel).toHaveBeenCalledWith({ channel: channelRow, subFolder: 'Kids' });
    });

    test('the videos left to move are counted with the title rows', async () => {
      channelRow.sub_folder = 'TV';

      expect(await channelRun.videosLeftToMove('UC1', { titlesOf })).toEqual({ videoIds: [1], unmovableIds: [], fromPlan: true });
      expect(channelPlan.planChannel).toHaveBeenCalledWith({ channel: channelRow, subFolder: 'TV', titles });
    });

    test('a retry to another TV shows folder holds only what moves, never title episodes in place', async () => {
      const fromDir = path.join(root, '__TV', 'Chan');
      fs.mkdirSync(fromDir, { recursive: true });
      channelRow.sub_folder = 'TV2';
      const channelRunRow = await runStore.createRun({
        kind: 'channel', scope: 'UC1', detail: { label: 'Chan', showFrom: { libraryFolder: 'TV', folderName: 'Chan' } },
      });
      showStore.findChannelShow.mockResolvedValue({ ...show, library_folder: 'TV2' });
      const scope = [
        rowOf(1, path.join(fromDir, 'Season 2024')),
        rowOf(2, path.join(root, '__TV2', 'Series', 'Season 01')),
        rowOf(3, path.join(root, '__TV2', 'Series', 'Season 01')),
        rowOf(4, path.join(root, 'Chan', 'Old')),
        // A title show's episode whose file sits in the channel show's new folder: it moves.
        rowOf(5, path.join(root, '__TV2', 'Chan', 'Season 01')),
      ];
      channelPlan.scopeOf.mockResolvedValue(scope);
      channelPlan.titleEpisodesInPlace.mockResolvedValue({ inPlace: new Set([2, 3]), moving: new Set([5]) });
      const intoSeries = item(5, { newVideoPath: path.join(root, '__TV2', 'Series', 'Season 01', `S01E05 - T [${id(5)}].mp4`) });
      channelPlan.planChannel.mockResolvedValue(plan([item(4), intoSeries], { to: { layout: 'tv', libraryFolder: 'TV2' } }));
      const hooks = { holdWatchState: jest.fn().mockResolvedValue(undefined), coverVideos: jest.fn(), onProgress: jest.fn() };

      const result = await channelRun.runChannel({ run: channelRunRow, channel: channelRow, titlesOf, ...hooks });

      expect(hooks.holdWatchState).toHaveBeenCalledWith([1, 4, 5]);
      expect(hooks.coverVideos.mock.calls[0][0]).toEqual([
        { id: 1, youtubeId: id(1) }, { id: 4, youtubeId: id(4) }, { id: 5, youtubeId: id(5) },
      ]);
      expect(videoMover.moveVideo).toHaveBeenCalledWith(intoSeries, expect.anything());
      expect(watchStatusHolds.releaseUnmovedHolds).not.toHaveBeenCalled();
      expect(result).toEqual(expect.objectContaining({ total: 3, moved: 3, failed: 0 }));
      expect(channelPlan.titleEpisodesInPlace).toHaveBeenCalledWith('UC1', scope, titles);
    });

    test('a move to another TV shows folder of a channel without title shows asks nothing about title episodes', async () => {
      const fromDir = path.join(root, '__TV', 'Chan');
      fs.mkdirSync(fromDir, { recursive: true });
      channelRow.sub_folder = 'TV2';
      const channelRunRow = await runStore.createRun({
        kind: 'channel', scope: 'UC1', detail: { label: 'Chan', showFrom: { libraryFolder: 'TV', folderName: 'Chan' } },
      });
      showStore.findChannelShow.mockResolvedValue({ ...show, library_folder: 'TV2' });
      channelPlan.scopeOf.mockResolvedValue([rowOf(1, path.join(fromDir, 'Season 2024'))]);
      channelPlan.planChannel.mockResolvedValue(plan([], { to: { layout: 'tv', libraryFolder: 'TV2' } }));

      await channelRun.runChannel({ run: channelRunRow, channel: channelRow });

      expect(channelPlan.titleEpisodesInPlace).not.toHaveBeenCalled();
    });

    test('title rows that cannot be planned count every downloaded video as left', async () => {
      channelRow.sub_folder = 'TV';
      titlesOf.mockRejectedValue(new Error('python failed'));
      channelPlan.scopeOf.mockResolvedValue([rowOf(4, root)]);

      expect(await channelRun.videosLeftToMove('UC1', { titlesOf })).toEqual({ videoIds: [4], unmovableIds: [], fromPlan: false });
    });
  });

  describe('previewWatchState', () => {
    test('counts held videos and distinct users per connected server', async () => {
      serverRegistry.getEnabledAdapters.mockReturnValue([{ serverType: 'jellyfin' }, { serverType: 'plex' }]);
      VideoWatchStatus.findAll.mockResolvedValue([
        { video_id: 1, server_type: 'jellyfin', server_user_id: 'a', played: true, position_ms: null },
        { video_id: 1, server_type: 'jellyfin', server_user_id: 'b', played: false, position_ms: 5000 },
        { video_id: 2, server_type: 'jellyfin', server_user_id: 'a', played: true, position_ms: null },
        { video_id: 2, server_type: 'plex', server_user_id: '1', played: true, position_ms: null },
        // Plex accounts other than the owner are not held.
        { video_id: 3, server_type: 'plex', server_user_id: '42', played: true, position_ms: null },
        // A server no longer connected.
        { video_id: 3, server_type: 'emby', server_user_id: 'e', played: true, position_ms: null },
      ]);

      expect(await channelRun.previewWatchState([1, 2, 3])).toEqual([
        { serverType: 'jellyfin', videos: 2, users: 2, restores: 'push' },
        { serverType: 'plex', videos: 1, users: 1, restores: 'push' },
      ]);
    });

    test('marks Plex as keeping watch state only in a main folder move', async () => {
      serverRegistry.getEnabledAdapters.mockReturnValue([{ serverType: 'plex' }, { serverType: 'emby' }]);
      VideoWatchStatus.findAll.mockResolvedValue([
        { video_id: 1, server_type: 'plex', server_user_id: '1', played: true, position_ms: null },
        { video_id: 1, server_type: 'emby', server_user_id: 'e', played: true, position_ms: null },
      ]);

      expect(await channelRun.previewWatchState([1], { mainFolder: true })).toEqual([
        { serverType: 'emby', videos: 1, users: 1, restores: 'push' },
        { serverType: 'plex', videos: 1, users: 1, restores: 'kept' },
      ]);
    });

    test('reads nothing with no video or no connected server', async () => {
      expect(await channelRun.previewWatchState([])).toEqual([]);
      expect(await channelRun.previewWatchState([1])).toEqual([]);
      expect(VideoWatchStatus.findAll).not.toHaveBeenCalled();
    });
  });

  describe('saveChannelFolder', () => {
    let run;

    beforeEach(async () => {
      run = await runStore.createRun({ kind: 'channel', scope: 'UC1', detail: { label: 'Chan' } });
    });

    test('stores where the show is before it saves the folder', async () => {
      showStore.findChannelShow.mockResolvedValue({ ...show, library_folder: 'Old' });
      const saveSettings = jest.fn(async () => {
        expect(runStore.detailOf(run).showFrom).toEqual({ libraryFolder: 'Old', folderName: 'Chan' });
      });

      await channelRun.saveChannelFolder({ run, channel: channelRow, subFolder: 'TV', saveSettings });

      expect(saveSettings).toHaveBeenCalledWith('TV');
      expect(runStore.detailOf(run)).toEqual({ label: 'Chan', showFrom: { libraryFolder: 'Old', folderName: 'Chan' } });
    });

    test('a channel with no show stores no show location', async () => {
      showStore.findChannelShow.mockResolvedValue(null);

      await channelRun.saveChannelFolder({ run, channel: channelRow, subFolder: 'TV', saveSettings: jest.fn() });

      expect(runStore.detailOf(run).showFrom).toBeNull();
    });

    test('a refused save rejects with its error', async () => {
      const refused = Object.assign(new Error('Refused.'), { status: 409 });

      await expect(channelRun.saveChannelFolder({
        run, channel: channelRow, subFolder: 'TV', saveSettings: jest.fn().mockRejectedValue(refused),
      })).rejects.toBe(refused);
    });
  });

  describe('runChannel', () => {
    let run;
    let hooks;

    beforeEach(async () => {
      channelRow.sub_folder = 'TV';
      run = await runStore.createRun({ kind: 'channel', scope: 'UC1', detail: { label: 'Chan' } });
      hooks = {
        holdWatchState: jest.fn().mockResolvedValue(undefined),
        coverVideos: jest.fn(),
        onProgress: jest.fn(),
      };
    });

    const runIt = (overrides = {}) => channelRun.runChannel({ run, channel: channelRow, ...hooks, ...overrides });
    const firstCall = (mock) => mock.mock.invocationCallOrder[0];

    test('covers the planned videos with the lock before holding their watch state', async () => {
      channelPlan.planChannel.mockResolvedValue(plan([item(1), item(2)]));

      await runIt();

      expect(hooks.coverVideos).toHaveBeenCalledWith([{ id: 1, youtubeId: id(1) }, { id: 2, youtubeId: id(2) }]);
      expect(firstCall(hooks.coverVideos)).toBeLessThan(firstCall(hooks.holdWatchState));
    });

    test('an error part way carries the videos already moved and their folders', async () => {
      channelPlan.planChannel.mockResolvedValue(plan([item(1), item(2)]));
      hooks.onProgress.mockImplementation(async (counts) => {
        if (counts.moved === 1) throw new Error('database gone');
      });

      const error = await runIt().catch((err) => err);

      expect(error.runProgress).toEqual(expect.objectContaining({
        youtubeIds: [id(1)], libraryFolders: expect.arrayContaining(['', 'TV']),
      }));
    });

    test('holds the moving videos, moves them and finishes the files', async () => {
      channelPlan.planChannel.mockResolvedValue(plan([item(1), item(2)]));

      const result = await runIt();

      expect(channelPlan.planChannel).toHaveBeenCalledWith({ channel: expect.objectContaining({ sub_folder: 'TV' }), subFolder: 'TV' });
      expect(hooks.holdWatchState).toHaveBeenCalledWith([1, 2]);
      expect(hooks.coverVideos).toHaveBeenCalledWith([{ id: 1, youtubeId: id(1) }, { id: 2, youtubeId: id(2) }]);
      expect(videoMover.moveVideo).toHaveBeenCalledWith(expect.objectContaining({ videoId: 1 }), { show, showDir: path.join(root, '__TV', 'Chan') });
      expect(followUp.finishFiles).toHaveBeenCalledWith({
        items: [expect.objectContaining({ videoId: 1 }), expect.objectContaining({ videoId: 2 })],
        channel: expect.objectContaining({ sub_folder: 'TV' }),
        show,
        showDir: path.join(root, '__TV', 'Chan'),
        wholeMove: { layout: 'tv', channelFolders: [], leftFolders: [] },
      });
      expect(watchStatusHolds.releaseUnmovedHolds).not.toHaveBeenCalled();
      expect(result).toEqual({
        total: 2, moved: 2, failed: 0, failures: [], youtubeIds: [id(1), id(2)], libraryFolders: expect.arrayContaining(['', 'TV']),
      });
      expect(hooks.onProgress).toHaveBeenLastCalledWith({ total: 2, moved: 2, failed: 0 });
    });

    test('plans from the channel row as saved, not the one it was given', async () => {
      channelPlan.planChannel.mockResolvedValue(plan([item(1)]));

      await runIt({ channel: { ...channelRow, sub_folder: 'Stale' } });

      expect(channelPlan.planChannel).toHaveBeenCalledWith({ channel: channelRow, subFolder: 'TV' });
    });

    test('one failed video never stops the others; it is released and listed with its reason', async () => {
      channelPlan.planChannel.mockResolvedValue(plan([item(1), item(2), item(3)]));
      videoMover.moveVideo.mockImplementation(async (moving) => {
        if (moving.videoId === 2) throw Object.assign(new Error('Another file is already at its new place.'), { filesMoved: false });
      });

      const result = await runIt();

      expect(videoMover.moveVideo).toHaveBeenCalledTimes(3);
      expect(result).toEqual(expect.objectContaining({ total: 3, moved: 2, failed: 1, youtubeIds: [id(1), id(3)] }));
      expect(result.failures).toEqual([{ youtubeId: id(2), title: 'Video 2', reason: 'Another file is already at its new place.' }]);
      expect(watchStatusHolds.releaseUnmovedHolds).toHaveBeenCalledWith({ runId: run.id, videoIds: [2] });
    });

    test('a video whose files reached their place but did not finish keeps its hold and is finished with the others', async () => {
      channelPlan.planChannel.mockResolvedValue(plan([item(1), item(2)]));
      videoMover.moveVideo.mockImplementation(async (moving) => {
        if (moving.videoId === 2) throw Object.assign(new Error('Retry to finish.'), { filesMoved: true });
      });

      const result = await runIt();

      expect(result).toEqual(expect.objectContaining({ moved: 1, failed: 1, youtubeIds: [id(1), id(2)] }));
      expect(watchStatusHolds.releaseUnmovedHolds).not.toHaveBeenCalled();
      expect(followUp.finishFiles.mock.calls[0][0].items).toHaveLength(2);
    });

    test('finishes the folders of the whole move once nothing is left, also when this run moved nothing', async () => {
      await runStore.mergeDetail(run, { from: { layout: 'videos', libraryFolder: '' } });
      channelPlan.planChannel.mockResolvedValue(plan([]));

      await runIt();

      expect(followUp.finishFiles).toHaveBeenCalledWith({
        items: [],
        channel: expect.objectContaining({ sub_folder: 'TV' }),
        show,
        showDir: path.join(root, '__TV', 'Chan'),
        wholeMove: { layout: 'tv', channelFolders: [], leftFolders: [[path.join(root, 'Chan'), 'videos']] },
      });
    });

    test('finishes the channel folder a move back to Videos fills and the show folder it empties', async () => {
      channelRow.sub_folder = 'Kids';
      await runStore.mergeDetail(run, {
        from: { layout: 'tv', libraryFolder: 'TV' }, showFrom: { libraryFolder: 'TV', folderName: 'Chan' },
      });
      channelPlan.planChannel.mockResolvedValue(plan([], { to: { layout: 'videos', libraryFolder: 'Kids' } }));

      await runIt();

      expect(followUp.finishFiles).toHaveBeenCalledWith(expect.objectContaining({
        wholeMove: {
          layout: 'videos', channelFolders: [path.join(root, '__Kids', 'Chan')], leftFolders: [[path.join(root, '__TV', 'Chan'), 'tv']],
        },
      }));
    });

    test('leaves the folders of the whole move alone while a video is left to move', async () => {
      await runStore.mergeDetail(run, { from: { layout: 'videos', libraryFolder: '' } });
      channelPlan.planChannel.mockResolvedValue(plan([item(1), item(2)]));
      videoMover.moveVideo.mockImplementation(async (moving) => {
        if (moving.videoId === 2) throw Object.assign(new Error('Retry in a minute.'), { filesMoved: false });
      });

      await runIt();

      expect(followUp.finishFiles).toHaveBeenCalledWith(expect.objectContaining({ wholeMove: null }));
    });

    describe('videos the plan cannot move', () => {
      test.each([
        ['unreadable', 'Youtarr could not read its folder.'],
        ['incomplete', 'Youtarr could not find all of its files.'],
        ['collision', 'Another file is already at its new place.'],
        ['no-name', 'Youtarr could not work out its file name.'],
        ['no-date', 'It has no upload or download date to number it by.'],
        ['unsafe-name', 'Its name would leave the downloads folder.'],
      ])('counts a video with the problem %s as not moved, with its reason', async (kind, reason) => {
        channelPlan.planChannel.mockResolvedValue(plan([item(1)], { problems: [problem(2, kind)] }));

        const result = await runIt();

        expect(result).toEqual(expect.objectContaining({ total: 2, moved: 1, failed: 1, youtubeIds: [id(1)] }));
        expect(result.failures).toEqual([{ youtubeId: id(2), title: 'Video 2', reason }]);
      });

      test('leaves out a video whose file is gone', async () => {
        channelPlan.planChannel.mockResolvedValue(plan([item(1)], { problems: [problem(2, 'missing')] }));

        expect(await runIt()).toEqual(expect.objectContaining({ total: 1, moved: 1, failed: 0, failures: [] }));
      });

      test('counts a video with several problems once', async () => {
        channelPlan.planChannel.mockResolvedValue(plan([], { problems: [problem(2, 'collision'), problem(2, 'collision')] }));

        const result = await runIt();

        expect(result).toEqual(expect.objectContaining({ total: 1, moved: 0, failed: 1 }));
        expect(result.failures).toHaveLength(1);
      });

      test('leaves the outcome of a video it does try to move to the move', async () => {
        channelPlan.planChannel.mockResolvedValue(plan([item(1)], { problems: [problem(1, 'collision')] }));

        expect(await runIt()).toEqual(expect.objectContaining({ total: 1, moved: 1, failed: 0, failures: [] }));
      });

      test('leaves the folders of the whole move alone', async () => {
        await runStore.mergeDetail(run, { from: { layout: 'videos', libraryFolder: '' } });
        channelPlan.planChannel.mockResolvedValue(plan([item(1)], { problems: [problem(2, 'unreadable')] }));

        await runIt();

        expect(followUp.finishFiles).toHaveBeenCalledWith(expect.objectContaining({ wholeMove: null }));
      });
    });

    test('a Videos channel gets no show in finishFiles', async () => {
      channelRow.sub_folder = 'Kids';
      const toVideos = item(1, { layout: 'videos', episode: null, newVideoPath: path.join(root, '__Kids', 'Chan', 'x.mp4') });
      channelPlan.planChannel.mockResolvedValue(plan([toVideos], { to: { layout: 'videos', libraryFolder: 'Kids' } }));

      await runIt();

      expect(videoMover.moveVideo).toHaveBeenCalledWith(expect.objectContaining({ videoId: 1 }), { show: null, showDir: null });
      expect(followUp.finishFiles).toHaveBeenCalledWith(expect.objectContaining({ show: null, showDir: null }));
    });

    describe('a TV channel moving to another TV shows folder', () => {
      let fromDir;
      let toDir;

      beforeEach(async () => {
        fromDir = path.join(root, '__TV', 'Chan');
        toDir = path.join(root, '__TV2', 'Chan');
        fs.mkdirSync(fromDir, { recursive: true });
        channelRow.sub_folder = 'TV2';
        await runStore.mergeDetail(run, { showFrom: { libraryFolder: 'TV', folderName: 'Chan' } });
        showStore.findChannelShow.mockResolvedValue({ ...show, library_folder: 'TV2' });
        channelPlan.scopeOf.mockResolvedValue([
          rowOf(1, path.join(fromDir, 'Season 2024')),
          rowOf(2, path.join(fromDir, 'Season 2025')),
          rowOf(3, path.join(root, 'Chan', 'Old')),
        ]);
        channelPlan.planChannel.mockResolvedValue(plan([item(3)], { to: { layout: 'tv', libraryFolder: 'TV2' } }));
      });

      test('the show folder moves first, its rows follow, then the rest is planned and moved', async () => {
        const result = await runIt();

        expect(hooks.holdWatchState).toHaveBeenCalledWith([1, 2, 3]);
        expect(relocate.relocateDirectory).toHaveBeenCalledWith({
          from: fromDir, to: toDir, droppable: ['tvshow.nfo', 'poster.jpg', 'backdrop.jpg'],
        });
        expect(relocate.rebaseRows).toHaveBeenCalledWith({ fromPath: fromDir, toPath: toDir });
        const order = (mock) => mock.mock.invocationCallOrder[0];
        expect(order(hooks.holdWatchState)).toBeLessThan(order(relocate.relocateDirectory));
        expect(order(relocate.rebaseRows)).toBeLessThan(order(channelPlan.planChannel));
        expect(hooks.coverVideos).toHaveBeenCalledWith([
          { id: 1, youtubeId: id(1) }, { id: 2, youtubeId: id(2) }, { id: 3, youtubeId: id(3) },
        ]);
        expect(order(hooks.coverVideos)).toBeLessThan(order(hooks.holdWatchState));
        expect(result).toEqual(expect.objectContaining({
          total: 3, moved: 3, failed: 0, youtubeIds: [id(3), id(1), id(2)], libraryFolders: expect.arrayContaining(['TV', 'TV2']),
        }));
      });

      test('a video that moved with the show folder but cannot be read there keeps its hold, is scanned for and counts as not moved', async () => {
        channelPlan.planChannel.mockResolvedValue(plan([item(3)], {
          to: { layout: 'tv', libraryFolder: 'TV2' }, problems: [problem(2, 'unreadable')],
        }));

        const result = await runIt();

        expect(result).toEqual(expect.objectContaining({ total: 3, moved: 2, failed: 1 }));
        expect(result.youtubeIds).toEqual(expect.arrayContaining([id(1), id(2), id(3)]));
        expect(watchStatusHolds.releaseUnmovedHolds).not.toHaveBeenCalled();
      });

      test('a video gone from the moved show folder has its hold released', async () => {
        channelPlan.planChannel.mockResolvedValue(plan([item(3)], {
          to: { layout: 'tv', libraryFolder: 'TV2' }, problems: [problem(2, 'missing')],
        }));

        await runIt();

        expect(watchStatusHolds.releaseUnmovedHolds).toHaveBeenCalledWith({ runId: run.id, videoIds: [2] });
      });

      test('a retry whose old show folder is already gone does not move it again', async () => {
        fs.rmSync(fromDir, { recursive: true });

        await runIt();

        expect(relocate.relocateDirectory).not.toHaveBeenCalled();
        expect(relocate.rebaseRows).not.toHaveBeenCalled();
        expect(hooks.holdWatchState).toHaveBeenCalledWith([3]);
      });

      test('a show folder merged into one already there leaves no folder behind holding only the show files', async () => {
        relocate.relocateDirectory.mockImplementation(jest.requireActual('../relocate').relocateDirectory);
        fs.mkdirSync(toDir, { recursive: true });
        for (const [dir, text] of [[fromDir, 'old'], [toDir, 'new']]) {
          for (const name of ['tvshow.nfo', 'poster.jpg', 'backdrop.jpg']) fs.writeFileSync(path.join(dir, name), text);
        }

        await runIt();

        expect(fs.existsSync(fromDir)).toBe(false);
        for (const name of ['tvshow.nfo', 'poster.jpg', 'backdrop.jpg']) {
          expect(fs.readFileSync(path.join(toDir, name), 'utf8')).toBe('new');
        }
      });

      test('a plan that fails after the show folder moved keeps the holds of the videos that moved with it', async () => {
        channelPlan.planChannel.mockRejectedValue(new Error('plan failed'));

        const error = await runIt().catch((err) => err);

        expect(error.message).toBe('plan failed');
        expect(watchStatusHolds.releaseUnmovedHolds).toHaveBeenCalledWith({ runId: run.id, videoIds: [3] });
        expect(error.runProgress).toEqual(expect.objectContaining({
          total: 3, moved: 2, youtubeIds: [id(1), id(2)], libraryFolders: expect.arrayContaining(['TV', 'TV2']),
        }));
      });

      test.each([
        ['refused at once', () => relocate.relocateDirectory.mockRejectedValue(Object.assign(new Error('EACCES'), {
          code: 'EACCES', relocated: { moves: [], collisions: [] },
        }))],
        ['answered without moving anything', () => relocate.relocateDirectory.mockResolvedValue({
          moves: [], collisions: [fromDir], sourceRemoved: false,
        })],
      ])('a show folder move %s, then a plan that fails: nothing counts as moved and every hold is released', async (label, arrange) => {
        arrange();
        channelPlan.planChannel.mockRejectedValue(new Error('EACCES'));

        const error = await runIt().catch((err) => err);

        expect(error.runProgress).toEqual(expect.objectContaining({ total: 3, moved: 0, failed: 0, youtubeIds: [] }));
        expect(relocate.rebaseRows).not.toHaveBeenCalled();
        expect(watchStatusHolds.releaseUnmovedHolds).toHaveBeenCalledWith({ runId: run.id, videoIds: [1, 2, 3] });
      });

      test('a show folder move that stops part way, then a plan that fails: only what moved counts and keeps its hold', async () => {
        const season = { from: path.join(fromDir, 'Season 2024'), to: path.join(toDir, 'Season 2024') };
        relocate.relocateDirectory.mockRejectedValue(Object.assign(new Error('EACCES'), {
          code: 'EACCES', relocated: { moves: [season], collisions: [] },
        }));
        channelPlan.planChannel.mockRejectedValue(new Error('EACCES'));

        const error = await runIt().catch((err) => err);

        expect(error.runProgress).toEqual(expect.objectContaining({ total: 3, moved: 1, youtubeIds: [id(1)] }));
        expect(relocate.rebaseRows).toHaveBeenCalledWith({ fromPath: season.from, toPath: season.to });
        expect(watchStatusHolds.releaseUnmovedHolds).toHaveBeenCalledWith({ runId: run.id, videoIds: [2, 3] });
      });

      test('a show folder that moved, then rows that cannot be rebased: the moved videos keep their holds', async () => {
        relocate.rebaseRows.mockRejectedValue(new Error('database gone'));

        const error = await runIt().catch((err) => err);

        expect(error.message).toBe('database gone');
        expect(channelPlan.planChannel).not.toHaveBeenCalled();
        // Their files moved but their rows did not: failed, held, scanned; Retry finishes them.
        expect(error.runProgress).toEqual(expect.objectContaining({
          total: 3, moved: 0, failed: 2, counted: [1, 2], planned: false, youtubeIds: [id(1), id(2)],
        }));
        expect(watchStatusHolds.releaseUnmovedHolds).toHaveBeenCalledWith({ runId: run.id, videoIds: [3] });
      });

      test('a show folder move that stops part way rebases what moved, and the rest move one by one', async () => {
        const moved = { from: path.join(fromDir, 'Season 2024'), to: path.join(toDir, 'Season 2024') };
        relocate.relocateDirectory.mockRejectedValue(Object.assign(new Error('EACCES'), {
          code: 'EACCES', relocated: { moves: [moved], collisions: [] },
        }));
        channelPlan.planChannel.mockResolvedValue(plan([item(2), item(3)], { to: { layout: 'tv', libraryFolder: 'TV2' } }));

        const result = await runIt();

        expect(relocate.rebaseRows).toHaveBeenCalledTimes(1);
        expect(relocate.rebaseRows).toHaveBeenCalledWith({ fromPath: moved.from, toPath: moved.to });
        expect(videoMover.moveVideo).toHaveBeenCalledTimes(2);
        expect(result).toEqual(expect.objectContaining({ total: 3, moved: 3, failed: 0 }));
      });

      // A retry keeps the first run's showFrom; once the show row left it,
      // another channel's show can be given that place and download into it (B6).
      describe('when another show now sits at the old place', () => {
        const otherShow = (overrides = {}) => ({
          id: 9, channel_id: 'UC2', kind: 'channel', library_folder: 'TV', folder_name: 'Chan', retired_at: null, ...overrides,
        });

        beforeEach(() => {
          channelPlan.planChannel.mockResolvedValue(plan([item(1), item(2), item(3)], { to: { layout: 'tv', libraryFolder: 'TV2' } }));
        });

        test.each([
          ['another channel\'s show', otherShow()],
          ['another channel\'s retired show', otherShow({ retired_at: new Date() })],
          ['another channel\'s title show', otherShow({ kind: 'title' })],
          ['another channel\'s show named in another case and with accents', otherShow({ library_folder: 'tv', folder_name: 'CH\u00c1N' })],
        ])('%s: the folder does not move whole; the channel\'s own videos are planned one by one', async (label, row) => {
          showRows = [row];

          const result = await runIt();

          expect(relocate.relocateDirectory).not.toHaveBeenCalled();
          expect(relocate.rebaseRows).not.toHaveBeenCalled();
          expect(channelPlan.planChannel).toHaveBeenCalledTimes(1);
          expect(hooks.holdWatchState).toHaveBeenCalledWith([1, 2, 3]);
          expect(videoMover.moveVideo).toHaveBeenCalledTimes(3);
          expect(result).toEqual(expect.objectContaining({ total: 3, moved: 3, failed: 0 }));
        });

        test.each([
          ['its own retired show', otherShow({ id: 4, channel_id: 'UC1', retired_at: new Date() })],
          ['its own title show', otherShow({ id: 6, channel_id: 'UC1', kind: 'title' })],
          ['another channel\'s show in another folder', otherShow({ folder_name: 'Other' })],
        ])('%s there does not keep the folder from moving whole', async (label, row) => {
          showRows = [row];

          await runIt();

          expect(relocate.relocateDirectory).toHaveBeenCalledWith(expect.objectContaining({ from: fromDir, to: toDir }));
          expect(relocate.rebaseRows).toHaveBeenCalledWith({ fromPath: fromDir, toPath: toDir });
        });

        test('every video moving out of the old place is told to keep that folder', async () => {
          showRows = [otherShow()];

          await runIt();

          expect(videoMover.moveVideo).toHaveBeenCalledTimes(3);
          for (const [, target] of videoMover.moveVideo.mock.calls) {
            expect(target).toEqual({ show: { ...show, library_folder: 'TV2' }, showDir: toDir, keepFolders: [fromDir] });
          }
        });

        test('with no other show there, no video is told to keep a folder', async () => {
          relocate.relocateDirectory.mockResolvedValue({ moves: [], collisions: [fromDir], sourceRemoved: false });

          await runIt();

          expect(videoMover.moveVideo).toHaveBeenCalledTimes(3);
          for (const [, target] of videoMover.moveVideo.mock.calls) {
            expect(target).toEqual({ show: { ...show, library_folder: 'TV2' }, showDir: toDir });
          }
        });

        test('a retry with nothing left names the old place neither as a folder it emptied nor as one to clean', async () => {
          await runStore.mergeDetail(run, { from: { layout: 'tv', libraryFolder: 'TV' } });
          showRows = [otherShow()];

          await runIt();

          expect(followUp.finishFiles).toHaveBeenCalledWith(expect.objectContaining({
            wholeMove: { layout: 'tv', channelFolders: [], leftFolders: [] },
            keepFolders: [fromDir],
          }));
        });

        test('a retry with nothing left and no other show there finishes the old place as before', async () => {
          await runStore.mergeDetail(run, { from: { layout: 'tv', libraryFolder: 'TV' } });
          channelPlan.planChannel.mockResolvedValue(plan([], { to: { layout: 'tv', libraryFolder: 'TV2' } }));

          await runIt();

          const [args] = followUp.finishFiles.mock.calls[0];
          expect(args.wholeMove).toEqual({ layout: 'tv', channelFolders: [], leftFolders: [[fromDir, 'tv']] });
          expect(args).not.toHaveProperty('keepFolders');
        });

        test('asks once, leaving the channel\'s own rows out', async () => {
          await runIt();

          expect(TvShow.findAll).toHaveBeenCalledTimes(1);
          expect(TvShow.findAll).toHaveBeenCalledWith(expect.objectContaining({
            where: { library_folder: 'TV', channel_id: { [require('sequelize').Op.ne]: 'UC1' } },
          }));
        });
      });

      test('a run whose show has not moved asks nothing about the old place', async () => {
        await runStore.mergeDetail(run, { showFrom: { libraryFolder: 'TV2', folderName: 'Chan' } });

        await runIt();

        expect(TvShow.findAll).not.toHaveBeenCalled();
      });
    });

    test('an error part way releases the holds of unmoved videos and carries the progress so far', async () => {
      channelPlan.planChannel.mockResolvedValue(plan([item(1), item(2)]));
      followUp.finishFiles.mockRejectedValue(new Error('disk gone'));
      hooks.onProgress.mockImplementation(async (counts) => {
        if (counts.moved === 1) throw new Error('database gone');
      });

      const error = await runIt().catch((err) => err);

      expect(error.message).toBe('database gone');
      expect(error.runProgress).toEqual(expect.objectContaining({ total: 2, moved: 1, failed: 0, failures: [] }));
      expect(watchStatusHolds.releaseUnmovedHolds).toHaveBeenCalledWith({ runId: run.id, videoIds: [2] });
    });

    test('a channel deleted since the save stops the run', async () => {
      Channel.findOne.mockResolvedValue(null);
      await expect(runIt()).rejects.toThrow('The channel is no longer in Youtarr.');
    });

    test('that refusal carries a status, so its text is shown as it is', async () => {
      Channel.findOne.mockResolvedValue(null);
      await expect(runIt()).rejects.toMatchObject({ status: 404 });
    });
  });

  describe('videosLeftToMove', () => {
    test('the videos the plan from the saved settings still moves', async () => {
      channelRow.sub_folder = 'TV';
      channelPlan.planChannel.mockResolvedValue(plan([item(1), item(2)]));

      expect(await channelRun.videosLeftToMove('UC1')).toEqual({ videoIds: [1, 2], unmovableIds: [], fromPlan: true });
      expect(channelPlan.planChannel).toHaveBeenCalledWith({ channel: channelRow, subFolder: 'TV' });
    });

    test('names the videos the plan cannot move apart, without those whose file is gone', async () => {
      channelPlan.planChannel.mockResolvedValue(plan([item(1)], {
        problems: [problem(1, 'collision'), problem(2, 'unreadable'), problem(3, 'missing')],
      }));

      expect(await channelRun.videosLeftToMove('UC1')).toEqual({ videoIds: [1], unmovableIds: [2], fromPlan: true });
    });

    test('the channel\'s downloaded videos when the plan cannot be made', async () => {
      channelPlan.planChannel.mockRejectedValue(new Error('unreadable'));
      channelPlan.scopeOf.mockResolvedValue([rowOf(4, root), rowOf(5, root)]);

      expect(await channelRun.videosLeftToMove('UC1')).toEqual({ videoIds: [4, 5], unmovableIds: [], fromPlan: false });
    });

    test('the channel\'s downloaded videos when its row is gone', async () => {
      Channel.findOne.mockResolvedValue(null);
      channelPlan.scopeOf.mockResolvedValue([rowOf(4, root)]);

      expect(await channelRun.videosLeftToMove('UC1')).toEqual({ videoIds: [4], unmovableIds: [], fromPlan: false });
      expect(channelPlan.planChannel).not.toHaveBeenCalled();
    });
  });
});
