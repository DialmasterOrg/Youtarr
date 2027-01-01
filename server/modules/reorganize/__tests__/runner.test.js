const fs = require('fs');
const os = require('os');
const path = require('path');

jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock('../../configModule', () => ({ directoryPath: null, getConfig: jest.fn(() => ({})), getDefaultSubfolder: jest.fn(() => '') }));
jest.mock('../../messageEmitter', () => ({ emitMessage: jest.fn() }));
jest.mock('../../../models/reorganizerun', () => require('./fixtures/reorganizeRunModel').createReorganizeRunModel());
jest.mock('../../../models/channel', () => ({ findOne: jest.fn() }));
jest.mock('../../../models/video', () => ({ findAll: jest.fn() }));
jest.mock('../../../models/videowatchstatus', () => ({ findAll: jest.fn() }));
// No other channel's show sits where a moving show was.
jest.mock('../../../models/tvshow', () => ({ findAll: jest.fn().mockResolvedValue([]) }));
jest.mock('../../libraryRootCheck', () => ({
  checkLibraryAvailable: jest.fn(),
  libraryCheckCoversRows: jest.fn(),
  isRowUnderLibraryCheck: jest.fn(() => false),
  forgetStoredFilesProbe: jest.fn(),
  LIBRARY_CHECK_REASONS: { NOT_FOUND: 'not-found' },
  escapeLike: (text) => text.replace(/[\\%_]/g, '\\$&'),
}));
// The file check's model; the test only reads what the check would write.
jest.mock('../../../models', () => ({ Video: {} }));
jest.mock('../../mediaServers/watchStatusHolds', () => ({
  isHoldable: jest.fn((row) => row.server_type !== 'plex' || String(row.server_user_id) === '1'),
  createHolds: jest.fn(),
  releaseUnmovedHolds: jest.fn(),
  takeOverHolds: jest.fn(),
  restoreProgress: jest.fn(),
}));
jest.mock('../../mediaServers/watchStatusPushBack', () => ({ recordServerPaths: jest.fn(), scheduleFollowUps: jest.fn() }));
jest.mock('../../mediaServers/libraryCheck', () => ({ check: jest.fn() }));
jest.mock('../../mediaServers/serverRegistry', () => ({ getEnabledAdapters: jest.fn(() => []) }));
jest.mock('../../subfolderModule', () => ({ getAll: jest.fn() }));
jest.mock('../../tvShows/libraryLayouts', () => ({ isTvFolder: jest.fn((name) => ['TV', 'TV2', 'TV Shows'].includes(name)) }));
jest.mock('../../tvShows/showStore', () => ({ findChannelShow: jest.fn() }));
jest.mock('../../tvShows/channelLayout', () => ({ resolveLayoutTarget: jest.fn(), MESSAGES: { mp3: 'TV shows are video-only.' } }));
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
jest.mock('../channelPlan', () => ({ planChannel: jest.fn(), scopeOf: jest.fn() }));
jest.mock('../videoMover', () => ({ moveVideo: jest.fn() }));
jest.mock('../relocate', () => ({ relocateDirectory: jest.fn(), rebaseRows: jest.fn() }));
jest.mock('../followUp', () => ({ finishFiles: jest.fn(), finishServers: jest.fn() }));
jest.mock('../mainFolderMove', () => ({
  chooseTarget: jest.fn(), planMainFolderMove: jest.fn(), runMainFolderMove: jest.fn(), repairInterruptedMove: jest.fn(),
  rowsAlreadyMoved: jest.fn(),
}));
jest.mock('../../../models/videoclassification', () => ({ findAll: jest.fn().mockResolvedValue([]) }));
jest.mock('../../tvShows/titleShowStore', () => ({ listTitleShows: jest.fn().mockResolvedValue([]) }));
jest.mock('../../tvShows/titlePlanner', () => ({ planChannel: jest.fn() }));
jest.mock('../../tvShows/titleShowSaver', () => ({ prepare: jest.fn(), saveForMove: jest.fn(), reclassify: jest.fn() }));

const INTERRUPTED = 'A restart interrupted this move and Youtarr was still busy when the server came up. Retry to finish it.';
const STOPPED = 'The move stopped before it finished. See Youtarr\'s log for the cause, then use Retry.';
const SAVE_FAILED = 'Youtarr could not save the channel\'s folder. See Youtarr\'s log.';
const SHOWS_SAVE_FAILED = 'Youtarr could not save the shows. See Youtarr\'s log.';

describe('reorganize runner', () => {
  let root;
  let runner;
  let lock;
  let runStore;
  let ReorganizeRun;
  let Channel;
  let Video;
  let configModule;
  let messageEmitter;
  let libraryRootCheck;
  let watchStatusHolds;
  let watchStatusPushBack;
  let libraryCheck;
  let serverRegistry;
  let subfolderModule;
  let showStore;
  let channelPlan;
  let videoMover;
  let relocate;
  let followUp;
  let mainFolderMove;
  let deps;
  let channelRow;

  const id = (n) => `video${String(n).padStart(6, '0')}`;
  const show = { id: 5, channel_id: 'UC1', name: 'Chan', folder_name: 'Chan', library_folder: 'TV' };

  function item(n) {
    return {
      videoId: n,
      youtubeId: id(n),
      title: `Video ${n}`,
      layout: 'tv',
      fromLayout: 'videos',
      oldVideoPath: path.join(root, 'Chan', `Video ${n} [${id(n)}].mp4`),
      newVideoPath: path.join(root, '__TV', 'Chan', 'Season 2024', `S2024E0${n} - Video ${n} [${id(n)}].mp4`),
      oldAudioPath: null,
      newAudioPath: null,
      episode: { code: `S2024E0${n}` },
      flags: [],
    };
  }

  function plan(items = []) {
    return {
      channelId: 'UC1', channelName: 'Chan',
      from: { layout: 'videos', libraryFolder: '' }, to: { layout: 'tv', libraryFolder: 'TV' },
      show: { action: 'keep', id: 5, name: 'Chan', libraryFolder: 'TV', folderName: 'Chan', from: null },
      showFolderMove: null, items, problems: [], unchanged: 0,
      totals: { videos: items.length, toTv: items.length, toVideos: 0, otherFolders: 0, adopted: 0, downloadTime: 0, audioToTv: 0 },
    };
  }

  const tvChange = { kind: 'channel', channelId: 'UC1', layout: 'tv' };
  const rowOf = (runId) => ReorganizeRun.rows.find((row) => row.id === runId);
  const order = (mock) => mock.mock.invocationCallOrder[0];

  async function waitFor(predicate, limitMs = 3000) {
    const deadline = Date.now() + limitMs;
    while (!(await predicate())) {
      if (Date.now() > deadline) throw new Error('waitFor timed out');
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
  }

  const finished = (runId) => waitFor(() => rowOf(runId) && rowOf(runId).status !== 'running' && !lock.isActive());

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'runner-'));
    configModule = require('../../configModule');
    configModule.directoryPath = root;
    configModule.getConfig.mockReturnValue({});
    ReorganizeRun = require('../../../models/reorganizerun');
    Channel = require('../../../models/channel');
    Video = require('../../../models/video');
    messageEmitter = require('../../messageEmitter');
    libraryRootCheck = require('../../libraryRootCheck');
    watchStatusHolds = require('../../mediaServers/watchStatusHolds');
    watchStatusPushBack = require('../../mediaServers/watchStatusPushBack');
    libraryCheck = require('../../mediaServers/libraryCheck');
    serverRegistry = require('../../mediaServers/serverRegistry');
    subfolderModule = require('../../subfolderModule');
    showStore = require('../../tvShows/showStore');
    channelPlan = require('../channelPlan');
    videoMover = require('../videoMover');
    relocate = require('../relocate');
    followUp = require('../followUp');
    mainFolderMove = require('../mainFolderMove');
    lock = require('../reorganizeLock');
    runStore = require('../runStore');
    runner = require('../runner');

    channelRow = { channel_id: 'UC1', title: 'Chan', folder_name: 'Chan', sub_folder: null, audio_format: null };
    Channel.findOne.mockImplementation(async () => channelRow);
    Video.findAll.mockResolvedValue([]);
    libraryRootCheck.checkLibraryAvailable.mockResolvedValue({ ok: true });
    libraryRootCheck.libraryCheckCoversRows.mockResolvedValue(true);
    watchStatusHolds.createHolds.mockResolvedValue(0);
    watchStatusHolds.releaseUnmovedHolds.mockResolvedValue(0);
    watchStatusHolds.restoreProgress.mockResolvedValue([]);
    watchStatusPushBack.recordServerPaths.mockResolvedValue(undefined);
    libraryCheck.check.mockResolvedValue({ servers: [], folders: [] });
    subfolderModule.getAll.mockResolvedValue([]);
    showStore.findChannelShow.mockResolvedValue(show);
    require('../../tvShows/channelLayout').resolveLayoutTarget.mockResolvedValue('TV');
    channelPlan.scopeOf.mockResolvedValue([]);
    channelPlan.planChannel.mockResolvedValue(plan([item(1), item(2), item(3)]));
    videoMover.moveVideo.mockResolvedValue(undefined);
    relocate.rebaseRows.mockResolvedValue({ rows: 1 });
    followUp.finishFiles.mockResolvedValue(undefined);
    followUp.finishServers.mockImplementation(({ onScans }) => onScans([{ serverType: 'jellyfin', ok: true, error: null }]));
    mainFolderMove.chooseTarget.mockResolvedValue({ name: 'Videos', exists: false });
    mainFolderMove.repairInterruptedMove.mockImplementation(async (target, into = []) => into);
    mainFolderMove.rowsAlreadyMoved.mockResolvedValue(new Set());

    deps = {
      jobModule: { getInProgressJobId: jest.fn(() => null), getJob: jest.fn(), hasPendingDownloadJobs: jest.fn(() => false) },
      scheduledTaskManager: { isTaskRunningById: jest.fn(() => false) },
      videosModule: { isBackfillRunning: jest.fn(() => false) },
      mediaServerSync: { isAnySyncInFlight: jest.fn(() => false) },
      watchStatusSync: {
        getStatus: jest.fn(() => ({ running: false, lastRun: { completedAt: new Date().toISOString() } })),
        syncAll: jest.fn().mockResolvedValue({}),
      },
      channelSettingsModule: {
        updateChannelSettings: jest.fn(async (channelId, settings) => {
          channelRow = { ...channelRow, sub_folder: settings.sub_folder };
        }),
      },
    };
    runner.initialize(deps);
  });

  afterEach(() => {
    jest.useRealTimers();
    fs.rmSync(root, { recursive: true, force: true });
  });

  describe('blocker', () => {
    test('is null with nothing running and the lock inactive', async () => {
      expect(await runner.blocker()).toBeNull();
    });

    test('answers starting before the runner is wired', async () => {
      jest.resetModules();
      const fresh = require('../runner');
      expect(await fresh.blocker()).toEqual(expect.objectContaining({ reason: 'starting' }));
    });

    test('gives each reason in order', async () => {
      const token = lock.acquire({ label: 'Other' });
      deps.jobModule.getInProgressJobId.mockReturnValue('7');
      deps.jobModule.getJob.mockReturnValue({ jobType: 'Channel Downloads' });
      deps.scheduledTaskManager.isTaskRunningById.mockImplementation((taskId) => taskId === 'videoRescanFrequency');
      libraryRootCheck.checkLibraryAvailable.mockResolvedValue({ ok: false, reason: 'empty', path: root });

      expect(await runner.blocker()).toEqual({ reason: 'moving-downloads', message: 'Downloads are being moved. Try again when that finishes.' });
      expect((await runner.blocker({ ignoreLock: true })).reason).toBe('download-running');
      lock.release(token);
      expect(await runner.blocker()).toEqual({
        reason: 'download-running', message: 'Wait for running and queued downloads to finish, then try again.',
      });
      deps.jobModule.getInProgressJobId.mockReturnValue(null);
      expect(await runner.blocker()).toEqual({
        reason: 'task-running', message: 'Rescan files on disk is running. Try again when it finishes.',
      });
      deps.scheduledTaskManager.isTaskRunningById.mockReturnValue(false);
      expect(await runner.blocker()).toEqual({
        reason: 'library-unavailable',
        message: 'The downloads folder looks unavailable right now. Nothing can be moved until it is back.',
      });
    });

    test('a queued download job blocks, a running non-download job does not', async () => {
      deps.jobModule.getInProgressJobId.mockReturnValue('8');
      deps.jobModule.getJob.mockReturnValue({ jobType: 'Import Subscriptions' });
      expect(await runner.blocker()).toBeNull();
      deps.jobModule.hasPendingDownloadJobs.mockReturnValue(true);
      expect((await runner.blocker()).reason).toBe('download-running');
    });

    test.each([
      ['the startup rescan', (d) => d.videosModule.isBackfillRunning.mockReturnValue(true), 'Rescan files on disk is running. Try again when it finishes.'],
      ['a watch status sync', (d) => d.watchStatusSync.getStatus.mockReturnValue({ running: true, lastRun: null }), 'Watch status sync is running. Try again when it finishes.'],
      ['a playlist sync', (d) => d.mediaServerSync.isAnySyncInFlight.mockReturnValue(true), 'A media server playlist sync is running. Try again in a moment.'],
    ])('%s is a running task', async (label, arrange, message) => {
      arrange(deps);
      expect(await runner.blocker()).toEqual({ reason: 'task-running', message });
    });

    test('asks the scheduler about each task that touches downloaded files', async () => {
      await runner.blocker();
      expect(deps.scheduledTaskManager.isTaskRunningById.mock.calls.map(([taskId]) => taskId)).toEqual([
        'videoRescanFrequency', 'archiveBackfillFrequency', 'autoRemovalFrequency', 'watchStatusSyncFrequency', 'ytdlpUpdateFrequency',
      ]);
    });

    test('a failing check that covers no downloaded video does not block (an empty new TV shows folder)', async () => {
      libraryRootCheck.checkLibraryAvailable.mockResolvedValue({ ok: false, reason: 'subfolder-empty', path: path.join(root, '__TV') });
      libraryRootCheck.libraryCheckCoversRows.mockResolvedValue(false);

      expect(await runner.blocker()).toBeNull();
      expect(libraryRootCheck.libraryCheckCoversRows).toHaveBeenCalledWith(expect.objectContaining({ ok: false }), Video, { removed: false });
    });

    test('a library check that fails to answer blocks', async () => {
      libraryRootCheck.checkLibraryAvailable.mockRejectedValue(new Error('database gone'));
      expect((await runner.blocker()).reason).toBe('library-unavailable');
    });
  });

  describe('preview', () => {
    test('a channel whose videos are all in place needs nothing and is not blocked', async () => {
      channelPlan.planChannel.mockResolvedValue(plan([]));

      const preview = await runner.preview(tvChange);

      expect(preview).toEqual(expect.objectContaining({ kind: 'channel', needed: false, blocked: null }));
    });

    test('an unavailable downloads folder blocks the preview', async () => {
      libraryRootCheck.checkLibraryAvailable.mockResolvedValue({ ok: false, reason: 'empty', path: root });

      const preview = await runner.preview(tvChange);

      expect(preview.blocked.reason).toBe('library-unavailable');
    });

    test.each([
      ['an array', []],
      ['no change', null],
      ['an unknown kind', { kind: 'folderLayout', channelId: 'UC1' }],
    ])('refuses %s with 400', async (label, change) => {
      await expect(runner.preview(change)).rejects.toMatchObject({ status: 400 });
    });

    test('names the three kinds when the kind is unknown', async () => {
      await expect(runner.preview({ kind: 'folderLayout' })).rejects.toMatchObject({
        status: 400, message: 'change.kind must be "channel", "mainFolder" or "titleShows"',
      });
    });

    describe('main folder', () => {
      const mainPlan = {
        target: 'Videos', targetExists: false, tvFolder: 'TV Shows',
        settings: { channels: 1, playlists: 0, isDefault: true },
        directories: [{ name: 'Chan', destination: 'Videos', channelId: 'UC1', channelName: 'Chan', videos: 2, merge: false }],
        rootFiles: 0, joins: [], stays: ['Stray'], staysMore: 0, totals: { directories: 1, videos: 2 },
      };

      beforeEach(() => {
        mainFolderMove.planMainFolderMove.mockResolvedValue(mainPlan);
        Video.findAll.mockResolvedValue([{ id: 1, youtubeId: id(1) }, { id: 2, youtubeId: id(2) }]);
        serverRegistry.getEnabledAdapters.mockReturnValue([{ serverType: 'plex' }, { serverType: 'jellyfin' }]);
        require('../../../models/videowatchstatus').findAll.mockResolvedValue([
          { video_id: 1, server_type: 'plex', server_user_id: '1', played: true, position_ms: null },
          { video_id: 2, server_type: 'jellyfin', server_user_id: 'u', played: true, position_ms: null },
        ]);
      });

      test('describes the move and marks Plex as keeping watch state', async () => {
        const preview = await runner.preview({ kind: 'mainFolder', tvFolder: 'TV Shows' });

        expect(mainFolderMove.planMainFolderMove).toHaveBeenCalledWith({ tvFolder: 'TV Shows' });
        expect(preview).toEqual(expect.objectContaining({
          kind: 'mainFolder', label: 'the main folder', needed: true, mainFolder: mainPlan, items: [], problems: [], blocked: null,
        }));
        expect(preview.watchState).toEqual([
          { serverType: 'jellyfin', videos: 1, users: 1, restores: 'push' },
          { serverType: 'plex', videos: 1, users: 1, restores: 'kept' },
        ]);
      });

      test('lists the Videos folders a library over the downloads folder must show afterwards, the target first', async () => {
        subfolderModule.getAll.mockResolvedValue(['__Old', '__TV', '__Kids', '__videos']);

        const preview = await runner.preview({ kind: 'mainFolder', tvFolder: 'TV Shows' });

        expect(preview.videosFolders).toEqual(['Videos', 'Kids', 'Old']);
      });

      test.each([
        ['a name the Videos folder takes', 'videos'],
        ['an existing folder', 'Kids'],
        ['an invalid name', 'a/b'],
        ['no name', '  '],
      ])('refuses %s with 400', async (label, tvFolder) => {
        subfolderModule.getAll.mockResolvedValue(['__Kids']);
        await expect(runner.preview({ kind: 'mainFolder', tvFolder })).rejects.toMatchObject({ status: 400 });
      });

      describe('a Videos folder the user names', () => {
        test('plans into it and hands it back in the change to start', async () => {
          mainFolderMove.planMainFolderMove.mockResolvedValue({ ...mainPlan, target: 'Media' });

          const preview = await runner.preview({ kind: 'mainFolder', tvFolder: 'TV Shows', target: 'Media' });

          expect(mainFolderMove.planMainFolderMove).toHaveBeenCalledWith({ tvFolder: 'TV Shows', target: 'Media' });
          expect(preview.change).toEqual({ kind: 'mainFolder', tvFolder: 'TV Shows', target: 'Media' });
          expect(preview.videosFolders[0]).toBe('Media');
        });

        test('an existing Videos folder spelled otherwise is that folder', async () => {
          subfolderModule.getAll.mockResolvedValue(['__Kids']);
          mainFolderMove.planMainFolderMove.mockResolvedValue({ ...mainPlan, target: 'Kids', targetExists: true });

          const preview = await runner.preview({ kind: 'mainFolder', tvFolder: 'TV Shows', target: 'kids' });

          expect(mainFolderMove.planMainFolderMove).toHaveBeenCalledWith({ tvFolder: 'TV Shows', target: 'Kids' });
          expect(preview.change.target).toBe('Kids');
        });

        test('an invalid name is a 400 with the folder name rule', async () => {
          await expect(runner.preview({ kind: 'mainFolder', tvFolder: 'TV Shows', target: 'a/b' })).rejects.toMatchObject({
            status: 400, message: 'Subfolder name can only contain letters, numbers, spaces, hyphens, and underscores',
          });
          expect(mainFolderMove.planMainFolderMove).not.toHaveBeenCalled();
        });

        test.each([
          ['the main folder value', '##ROOT##'],
          ['the default folder value', '##USE_GLOBAL_DEFAULT##'],
        ])('%s is a 400 in the preview and at the start', async (label, target) => {
          await expect(runner.preview({ kind: 'mainFolder', tvFolder: 'TV Shows', target })).rejects.toMatchObject({
            status: 400, message: 'Invalid subfolder name',
          });
          await expect(runner.start({ kind: 'mainFolder', tvFolder: 'TV Shows', target })).rejects.toMatchObject({
            status: 400, message: 'Invalid subfolder name',
          });
          expect(mainFolderMove.planMainFolderMove).not.toHaveBeenCalled();
          expect(lock.isActive()).toBe(false);
        });

        test('a TV shows folder\'s name is a 400', async () => {
          subfolderModule.getAll.mockResolvedValue(['__TV']);

          await expect(runner.preview({ kind: 'mainFolder', tvFolder: 'TV Shows', target: 'tv' })).rejects.toMatchObject({
            status: 400, message: '__TV already exists as a TV shows folder. A folder\'s type cannot be changed.',
          });
          expect(mainFolderMove.planMainFolderMove).not.toHaveBeenCalled();
        });

        test('the TV shows folder\'s own name is a 400', async () => {
          await expect(runner.preview({ kind: 'mainFolder', tvFolder: 'Media', target: 'media' })).rejects.toMatchObject({
            status: 400,
            message: '__media is the Videos folder the main folder moves into. Choose another name for the TV shows folder.',
          });
        });
      });

      test.each([
        ['absent', undefined],
        ['null', null],
        ['empty', ''],
      ])('without a TV shows folder (%s) plans the move and answers the TV shows folder as null', async (label, tvFolder) => {
        mainFolderMove.planMainFolderMove.mockResolvedValue({ ...mainPlan, tvFolder: null });

        const preview = await runner.preview({ kind: 'mainFolder', tvFolder });

        expect(mainFolderMove.planMainFolderMove).toHaveBeenCalledWith({ tvFolder: null });
        expect(preview.change).toEqual({ kind: 'mainFolder', tvFolder: null });
        expect(preview.mainFolder.tvFolder).toBeNull();
      });
    });
  });

  describe('start, channel', () => {
    test('answers with the run id before the videos finish, then works in order', async () => {
      const acquire = jest.spyOn(lock, 'acquire');
      const release = jest.spyOn(lock, 'release');
      const finishRun = jest.spyOn(runStore, 'finishRun');
      let letMoveFinish;
      videoMover.moveVideo.mockImplementationOnce(() => new Promise((resolve) => { letMoveFinish = resolve; }));

      const { runId } = await runner.start(tvChange);

      expect(runId).toEqual(expect.any(Number));
      await waitFor(() => videoMover.moveVideo.mock.calls.length === 1);
      expect(rowOf(runId).status).toBe('running');
      letMoveFinish();
      await waitFor(() => followUp.finishServers.mock.calls.length === 1);

      const calls = [
        acquire, deps.channelSettingsModule.updateChannelSettings, watchStatusHolds.createHolds,
        videoMover.moveVideo, finishRun, release, followUp.finishServers,
      ].map(order);
      expect(calls).toEqual([...calls].sort((a, b) => a - b));
      expect(deps.channelSettingsModule.updateChannelSettings).toHaveBeenCalledWith('UC1', { sub_folder: 'TV' }, { reorganizing: true });
      expect(acquire).toHaveBeenCalledWith({ label: 'Chan', kind: 'channel' });
      expect(rowOf(runId)).toEqual(expect.objectContaining({ status: 'completed', total: 3, moved: 3, failed: 0 }));
      expect(followUp.finishServers).toHaveBeenCalledWith(expect.objectContaining({ youtubeIds: [id(1), id(2), id(3)] }));
    });

    test('stores where the channel saves today and where it will, before the save', async () => {
      let atSave = null;
      deps.channelSettingsModule.updateChannelSettings.mockImplementationOnce(async (channelId, settings) => {
        atSave = runStore.detailOf(ReorganizeRun.rows[0]);
        channelRow = { ...channelRow, sub_folder: settings.sub_folder };
      });

      const { runId } = await runner.start(tvChange);
      await finished(runId);

      expect(atSave).toEqual(expect.objectContaining({
        from: { layout: 'videos', libraryFolder: '' }, to: { layout: 'tv', libraryFolder: 'TV' },
      }));
    });

    test('a retry carries where the channel moved from and to; one with none stored stores none', async () => {
      videoMover.moveVideo.mockRejectedValueOnce(Object.assign(new Error('Retry in a minute.'), { filesMoved: false }));
      const first = await runner.start(tvChange);
      await finished(first.runId);
      const bare = await runStore.createRun({ kind: 'channel', scope: 'UC1', detail: { label: 'Chan' } });
      await runStore.finishRun(bare, { status: 'partial' });

      const second = await runner.retry(first.runId);
      await finished(second.runId);
      const third = await runner.retry(bare.id);
      await finished(third.runId);

      expect(runStore.detailOf(rowOf(second.runId))).toEqual(expect.objectContaining({
        from: { layout: 'videos', libraryFolder: '' }, to: { layout: 'tv', libraryFolder: 'TV' },
      }));
      expect(runStore.detailOf(rowOf(third.runId))).not.toHaveProperty('from');
      expect(runStore.detailOf(rowOf(third.runId))).not.toHaveProperty('to');
    });

    test('a retry carries how many videos the earlier runs of the move moved', async () => {
      const failThird = async (moving) => {
        if (moving.videoId === 3) throw Object.assign(new Error('Retry in a minute.'), { filesMoved: false });
      };
      videoMover.moveVideo.mockImplementation(failThird);
      const first = await runner.start(tvChange);
      await finished(first.runId);
      channelPlan.planChannel.mockResolvedValue(plan([item(3)]));

      const second = await runner.retry(first.runId);
      await finished(second.runId);
      videoMover.moveVideo.mockReset().mockResolvedValue(undefined);
      const third = await runner.retry(second.runId);
      await finished(third.runId);

      expect(rowOf(first.runId)).toEqual(expect.objectContaining({ moved: 2, failed: 1 }));
      expect(rowOf(second.runId)).toEqual(expect.objectContaining({ moved: 0, failed: 1 }));
      expect(runStore.detailOf(rowOf(first.runId))).not.toHaveProperty('movedBefore');
      expect(runStore.detailOf(rowOf(second.runId)).movedBefore).toBe(2);
      expect(runStore.detailOf(rowOf(third.runId)).movedBefore).toBe(2);
    });

    test('answers only once the channel folder is saved', async () => {
      let finishSave;
      deps.channelSettingsModule.updateChannelSettings.mockImplementationOnce((channelId, settings) => new Promise((resolve) => {
        finishSave = () => {
          channelRow = { ...channelRow, sub_folder: settings.sub_folder };
          resolve();
        };
      }));
      let answered = false;

      const starting = runner.start(tvChange).then((result) => {
        answered = true;
        return result;
      });
      await waitFor(() => deps.channelSettingsModule.updateChannelSettings.mock.calls.length === 1);
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(answered).toBe(false);
      expect(watchStatusHolds.createHolds).not.toHaveBeenCalled();
      finishSave();
      const { runId } = await starting;
      await finished(runId);
      expect(rowOf(runId).status).toBe('completed');
    });

    test('a refused save rejects the start with its status, ends the run failed and moves nothing', async () => {
      deps.channelSettingsModule.updateChannelSettings.mockRejectedValue(Object.assign(
        new Error('Cannot change subfolder while downloads are in progress for this channel'), { status: 409, code: 'DOWNLOAD_ACTIVE' }
      ));

      await expect(runner.start(tvChange)).rejects.toMatchObject({
        status: 409, code: 'DOWNLOAD_ACTIVE', message: 'Cannot change subfolder while downloads are in progress for this channel',
      });

      expect(ReorganizeRun.rows).toHaveLength(1);
      expect(ReorganizeRun.rows[0]).toEqual(expect.objectContaining({
        status: 'failed', error: 'Cannot change subfolder while downloads are in progress for this channel',
      }));
      expect(runStore.detailOf(ReorganizeRun.rows[0]).showFrom).toEqual({ libraryFolder: 'TV', folderName: 'Chan' });
      expect(lock.isActive()).toBe(false);
      expect(watchStatusHolds.createHolds).not.toHaveBeenCalled();
      expect(videoMover.moveVideo).not.toHaveBeenCalled();
    });

    test('a save that fails without a status rejects the start with 500 and stores a plain text', async () => {
      deps.channelSettingsModule.updateChannelSettings.mockRejectedValue(new Error('connect ECONNREFUSED /run/mysqld/mysqld.sock'));

      await expect(runner.start(tvChange)).rejects.toMatchObject({ status: 500, message: SAVE_FAILED });
      expect(lock.isActive()).toBe(false);
      expect(ReorganizeRun.rows[0]).toEqual(expect.objectContaining({ status: 'failed', failed: 0, error: SAVE_FAILED }));
      expect(require('../../../logger').warn).toHaveBeenCalledWith(
        expect.objectContaining({ channelId: 'UC1' }), 'Could not save the channel folder of a move'
      );
    });

    test('a refused save does not hide the videos an earlier move left behind', async () => {
      videoMover.moveVideo.mockImplementation(async (moving) => {
        if (moving.videoId === 2) throw Object.assign(new Error('Retry in a minute.'), { filesMoved: false });
      });
      const first = await runner.start(tvChange);
      await finished(first.runId);
      deps.channelSettingsModule.updateChannelSettings.mockRejectedValue(Object.assign(new Error('Refused.'), { status: 409 }));

      await expect(runner.start(tvChange)).rejects.toMatchObject({ status: 409 });

      expect(runStore.detailOf(ReorganizeRun.rows[1]).saveRefused).toBe(true);
      expect((await runner.channelState('UC1')).unmoved).toEqual({ runId: first.runId, moved: 2, failed: 1, status: 'partial' });
    });

    test('records where the servers list the videos after the holds and before any file moves', async () => {
      const { runId } = await runner.start(tvChange);
      await finished(runId);

      expect(order(watchStatusHolds.createHolds)).toBeLessThan(order(watchStatusPushBack.recordServerPaths));
      expect(order(watchStatusPushBack.recordServerPaths)).toBeLessThan(order(videoMover.moveVideo));
      expect(watchStatusHolds.createHolds).toHaveBeenCalledWith({ runId, videoIds: [1, 2, 3] });
      expect(watchStatusPushBack.recordServerPaths).toHaveBeenCalledWith({ runId, videoIds: [1, 2, 3] });
    });

    test('asks for the scan when every video reached its place but did not finish', async () => {
      videoMover.moveVideo.mockRejectedValue(Object.assign(new Error('Retry to finish.'), { filesMoved: true }));

      const { runId } = await runner.start(tvChange);
      await waitFor(() => followUp.finishServers.mock.calls.length === 1);

      expect(rowOf(runId)).toEqual(expect.objectContaining({ status: 'failed', moved: 0, failed: 3 }));
      expect(followUp.finishServers).toHaveBeenCalledWith(expect.objectContaining({ youtubeIds: [id(1), id(2), id(3)] }));
    });

    test('the lock covers the channel, then the videos it moves', async () => {
      let covered = null;
      videoMover.moveVideo.mockImplementation(async () => {
        covered = { channel: lock.coversChannel('UC1'), video: lock.coversAnyVideo({ ids: [2] }), other: lock.coversChannel('UC9') };
      });

      const { runId } = await runner.start(tvChange);
      await finished(runId);

      expect(covered).toEqual({ channel: true, video: true, other: false });
    });

    test('covers every video of the channel from the moment it holds the lock, so a delete before the plan is refused', async () => {
      // Video 4 is in place: the plan never names it.
      channelPlan.scopeOf.mockResolvedValue([4, 5].map((n) => ({ id: n, youtubeId: id(n) })));
      const atLibraryCheck = [];
      libraryRootCheck.checkLibraryAvailable.mockImplementation(async () => {
        atLibraryCheck.push({ held: lock.isActive(), covered: lock.coversAnyVideo({ ids: [4] }) });
        return { ok: true };
      });
      let letPlanFinish;
      channelPlan.planChannel.mockImplementationOnce(() => new Promise((resolve) => {
        letPlanFinish = () => resolve(plan([item(1)]));
      }));

      const { runId } = await runner.start(tvChange);
      await waitFor(() => channelPlan.planChannel.mock.calls.length === 1);

      // The check before the lock, then the one right after taking it.
      expect(atLibraryCheck).toEqual([{ held: false, covered: false }, { held: true, covered: true }]);
      // What deleteVideoById asks before it reads the row.
      expect(lock.coversAnyVideo({ ids: [4] })).toBe(true);
      expect(lock.coversAnyVideo({ youtubeIds: [id(5)] })).toBe(true);
      expect(lock.coversAnyVideo({ ids: [9] })).toBe(false);
      letPlanFinish();
      await finished(runId);
    });

    test('stores the scan results once the lock is released', async () => {
      const { runId } = await runner.start(tvChange);
      await waitFor(() => runStore.detailOf(rowOf(runId)).scans);

      expect(runStore.detailOf(rowOf(runId)).scans).toEqual([{ serverType: 'jellyfin', ok: true, error: null }]);
      expect(followUp.finishServers).toHaveBeenCalledWith(expect.objectContaining({ libraryFolders: expect.arrayContaining(['', 'TV']) }));
      followUp.finishServers.mock.calls[0][0].scheduleRestores();
      expect(watchStatusPushBack.scheduleFollowUps).toHaveBeenCalled();
    });

    test('a video whose folder cannot be read at the move ends it partial, and Retry finishes it', async () => {
      const unreadable = { videoId: 2, youtubeId: id(2), title: 'Video 2', problem: 'unreadable', detail: null };
      channelPlan.planChannel.mockResolvedValue({ ...plan([item(1)]), problems: [unreadable] });

      const { runId } = await runner.start(tvChange);
      await finished(runId);

      expect(rowOf(runId)).toEqual(expect.objectContaining({ status: 'partial', total: 2, moved: 1, failed: 1 }));
      expect((await runner.channelState('UC1')).unmoved).toEqual({ runId, moved: 1, failed: 1, status: 'partial' });

      channelPlan.planChannel.mockResolvedValue(plan([item(2)]));
      const retry = await runner.retry(runId);
      await finished(retry.runId);

      expect(rowOf(retry.runId)).toEqual(expect.objectContaining({ status: 'completed', total: 1, moved: 1, failed: 0 }));
      expect((await runner.channelState('UC1')).unmoved).toBeNull();
    });

    test('one failed video among three ends partial and keeps the settings (Review Focus 2)', async () => {
      videoMover.moveVideo.mockImplementation(async (moving) => {
        if (moving.videoId === 2) {
          throw Object.assign(new Error('Another program has one of this video\'s files open, often the media server scanning or playing it. Retry in a minute.'), { filesMoved: false });
        }
      });

      const { runId } = await runner.start(tvChange);
      await finished(runId);

      const run = runStore.describeRun(rowOf(runId));
      expect(run).toEqual(expect.objectContaining({ status: 'partial', total: 3, moved: 2, failed: 1 }));
      expect(run.failures).toEqual([{
        youtubeId: id(2), title: 'Video 2',
        reason: 'Another program has one of this video\'s files open, often the media server scanning or playing it. Retry in a minute.',
      }]);
      expect(watchStatusHolds.releaseUnmovedHolds).toHaveBeenCalledWith({ runId, videoIds: [2] });
      expect(deps.channelSettingsModule.updateChannelSettings).toHaveBeenCalledTimes(1);
      expect(channelRow.sub_folder).toBe('TV');
    });

    test('every video failing ends failed with the settings saved, and the channel shows them as not moved', async () => {
      videoMover.moveVideo.mockRejectedValue(Object.assign(new Error('Retry in a minute.'), { filesMoved: false }));

      const { runId } = await runner.start(tvChange);
      await finished(runId);

      expect(rowOf(runId)).toEqual(expect.objectContaining({ status: 'failed', moved: 0, failed: 3 }));
      expect(channelRow.sub_folder).toBe('TV');
      expect(await runStore.unmovedFor('channel', 'UC1')).toEqual({ runId, moved: 0, failed: 3, status: 'failed' });
      expect(await runner.channelState('UC1')).toEqual({ running: false, runId: null, unmoved: { runId, moved: 0, failed: 3, status: 'failed' } });
    });

    test('retry plans from the saved folder without saving, as a new run; a completed retry clears the unmoved count', async () => {
      videoMover.moveVideo.mockRejectedValue(Object.assign(new Error('Retry in a minute.'), { filesMoved: false }));
      const first = await runner.start(tvChange);
      await finished(first.runId);
      deps.channelSettingsModule.updateChannelSettings.mockClear();
      channelPlan.planChannel.mockClear();
      videoMover.moveVideo.mockReset().mockResolvedValue(undefined);

      const second = await runner.retry(first.runId);
      await finished(second.runId);

      expect(second.runId).not.toBe(first.runId);
      expect(deps.channelSettingsModule.updateChannelSettings).not.toHaveBeenCalled();
      expect(channelPlan.planChannel).toHaveBeenCalledWith({ channel: expect.objectContaining({ sub_folder: 'TV' }), subFolder: 'TV' });
      expect(rowOf(second.runId).status).toBe('completed');
      expect(await runStore.unmovedFor('channel', 'UC1')).toBeNull();
    });

    test('a retry of a move to another TV shows folder starts where the show was, and skips a folder already moved', async () => {
      const fromDir = path.join(root, '__TV', 'Chan');
      const toDir = path.join(root, '__TV2', 'Chan');
      fs.mkdirSync(fromDir, { recursive: true });
      channelRow.sub_folder = 'TV';
      showStore.findChannelShow.mockResolvedValueOnce(show).mockResolvedValue({ ...show, library_folder: 'TV2' });
      require('../../tvShows/channelLayout').resolveLayoutTarget.mockResolvedValue('TV2');
      relocate.relocateDirectory.mockImplementation(async ({ from, to }) => {
        fs.rmSync(from, { recursive: true });
        return { moves: [{ from, to }], collisions: [], sourceRemoved: true };
      });
      // One video that does not move, so there is something to retry.
      videoMover.moveVideo.mockImplementationOnce(async () => {
        throw Object.assign(new Error('Retry in a minute.'), { filesMoved: false });
      });

      const first = await runner.start({ kind: 'channel', channelId: 'UC1', layout: 'tv', folder: 'TV2' });
      await finished(first.runId);
      const second = await runner.retry(first.runId);
      await finished(second.runId);

      expect(relocate.relocateDirectory).toHaveBeenCalledTimes(1);
      expect(relocate.relocateDirectory).toHaveBeenCalledWith({
        from: fromDir, to: toDir, droppable: ['tvshow.nfo', 'poster.jpg', 'backdrop.jpg'],
      });
      expect(relocate.rebaseRows).toHaveBeenCalledWith({ fromPath: fromDir, toPath: toDir });
      expect(runStore.detailOf(rowOf(second.runId)).showFrom).toEqual({ libraryFolder: 'TV', folderName: 'Chan' });
    });

    describe('a move to another TV shows folder that stops', () => {
      let fromDir;
      let toDir;

      beforeEach(() => {
        fromDir = path.join(root, '__TV', 'Chan');
        toDir = path.join(root, '__TV2', 'Chan');
        fs.mkdirSync(fromDir, { recursive: true });
        channelRow.sub_folder = 'TV';
        showStore.findChannelShow.mockResolvedValueOnce(show).mockResolvedValue({ ...show, library_folder: 'TV2' });
        require('../../tvShows/channelLayout').resolveLayoutTarget.mockResolvedValue('TV2');
        // The whole channel sits in the show folder.
        channelPlan.scopeOf.mockResolvedValue([1, 2].map((n) => ({
          id: n, youtubeId: id(n), filePath: path.join(fromDir, `v${n}.mp4`), audioFilePath: null,
        })));
        relocate.relocateDirectory.mockResolvedValue({ moves: [{ from: fromDir, to: toDir }], collisions: [], sourceRemoved: true });
      });

      const startIt = async () => {
        const { runId } = await runner.start({ kind: 'channel', channelId: 'UC1', layout: 'tv', folder: 'TV2' });
        await finished(runId);
        return runId;
      };

      test('after the whole folder moved, a plan that fails twice counts nothing twice', async () => {
        channelPlan.planChannel.mockRejectedValue(new Error('EACCES'));

        const runId = await startIt();

        expect(rowOf(runId)).toEqual(expect.objectContaining({ status: 'failed', total: 3, moved: 2, failed: 1 }));
      });

      test('after the whole folder moved, rows that cannot be rebased count as failed and keep their holds', async () => {
        relocate.rebaseRows.mockRejectedValue(new Error('database gone'));
        // The planner's finish path lists them: their files are at the new place, their rows are not.
        channelPlan.planChannel.mockResolvedValue(plan([item(1), item(2)]));

        const runId = await startIt();

        expect(rowOf(runId)).toEqual(expect.objectContaining({ status: 'failed', total: 2, moved: 0, failed: 2 }));
        expect(watchStatusHolds.releaseUnmovedHolds).not.toHaveBeenCalled();
      });
    });

    test('a show folder that did not move and a plan that fails leave counts that add up', async () => {
      const fromDir = path.join(root, '__TV', 'Chan');
      fs.mkdirSync(fromDir, { recursive: true });
      channelRow.sub_folder = 'TV';
      showStore.findChannelShow.mockResolvedValueOnce(show).mockResolvedValue({ ...show, library_folder: 'TV2' });
      require('../../tvShows/channelLayout').resolveLayoutTarget.mockResolvedValue('TV2');
      channelPlan.scopeOf.mockResolvedValue([1, 2, 3].map((n) => ({
        id: n, youtubeId: id(n), filePath: path.join(n < 3 ? fromDir : path.join(root, 'Chan'), `v${n}.mp4`), audioFilePath: null,
      })));
      relocate.relocateDirectory.mockRejectedValue(Object.assign(new Error('EACCES'), {
        code: 'EACCES', relocated: { moves: [], collisions: [] },
      }));
      channelPlan.planChannel.mockRejectedValue(new Error('EACCES'));

      const { runId } = await runner.start({ kind: 'channel', channelId: 'UC1', layout: 'tv', folder: 'TV2' });
      await finished(runId);

      expect(rowOf(runId)).toEqual(expect.objectContaining({ status: 'failed', total: 3, moved: 0, failed: 3 }));
      expect(followUp.finishServers).not.toHaveBeenCalled();
    });

    test('a thrown error releases the lock, ends the run failed with a plain text, and counts what is left', async () => {
      channelPlan.planChannel.mockRejectedValue(new Error('EACCES: permission denied, scandir \'/usr/src/app/data/__TV/Chan\''));
      channelPlan.scopeOf.mockResolvedValue([
        { id: 1, youtubeId: id(1), filePath: path.join(root, 'Chan', 'a.mp4'), audioFilePath: null },
        { id: 2, youtubeId: id(2), filePath: path.join(root, 'Chan', 'b.mp4'), audioFilePath: null },
      ]);

      const { runId } = await runner.start(tvChange);
      await finished(runId);

      expect(rowOf(runId)).toEqual(expect.objectContaining({ status: 'failed', failed: 2, error: STOPPED }));
      expect(lock.isActive()).toBe(false);
      expect(followUp.finishServers).not.toHaveBeenCalled();
      expect((await runner.channelState('UC1')).unmoved).toEqual({ runId, moved: 0, failed: 2, status: 'failed' });
    });

    test('a refusal written for the user is stored as it is', async () => {
      Channel.findOne.mockResolvedValueOnce(channelRow).mockResolvedValue(null);

      const { runId } = await runner.start(tvChange);
      await finished(runId);

      expect(rowOf(runId)).toEqual(expect.objectContaining({ status: 'failed', error: 'The channel is no longer in Youtarr.' }));
    });

    test('retry refuses a move that is still running, and one already complete', async () => {
      const running = await runStore.createRun({ kind: 'channel', scope: 'UC1', detail: { label: 'Chan' } });
      const complete = await runStore.createRun({ kind: 'channel', scope: 'UC1', detail: { label: 'Chan' } });
      await runStore.finishRun(complete, { status: 'completed' });
      const token = lock.acquire({ label: 'Chan', kind: 'channel' });
      lock.setScope(token, { runId: running.id });

      try {
        await expect(runner.retry(running.id)).rejects.toMatchObject({
          status: 409, code: 'moving-downloads', message: 'Downloads are being moved. Try again when that finishes.',
        });
      } finally {
        lock.release(token);
      }
      await expect(runner.retry(complete.id)).rejects.toMatchObject({ status: 400, message: 'This move is already complete.' });
      expect(ReorganizeRun.rows).toHaveLength(2);
    });

    test('retry runs a row left running with no move behind it like a partial one', async () => {
      channelRow.sub_folder = 'TV';
      const stuck = await runStore.createRun({ kind: 'channel', scope: 'UC1', detail: { label: 'Chan' } });

      const { runId } = await runner.retry(stuck.id);
      await finished(runId);

      expect(runId).not.toBe(stuck.id);
      expect(rowOf(runId)).toEqual(expect.objectContaining({ status: 'completed', moved: 3 }));
    });

    test('a failing progress broadcast never fails the run', async () => {
      messageEmitter.emitMessage.mockImplementation(() => { throw new Error('no socket'); });

      const { runId } = await runner.start(tvChange);
      await finished(runId);

      expect(rowOf(runId).status).toBe('completed');
    });

    test('broadcasts its progress and its end', async () => {
      const { runId } = await runner.start(tvChange);
      await finished(runId);
      await waitFor(() => messageEmitter.emitMessage.mock.calls.some(([, , , , payload]) => payload.status === 'completed'));

      const [first] = messageEmitter.emitMessage.mock.calls;
      expect(first).toEqual(['broadcast', null, 'reorganize', 'reorganizeProgress', {
        runId, kind: 'channel', scope: 'UC1', label: 'Chan', status: 'running', total: 0, moved: 0, failed: 0,
      }]);
      expect(messageEmitter.emitMessage).toHaveBeenLastCalledWith('broadcast', null, 'reorganize', 'reorganizeProgress', {
        runId, kind: 'channel', scope: 'UC1', label: 'Chan', status: 'completed', total: 3, moved: 3, failed: 0,
      });
    });

    describe('the final message once the scan results are stored', () => {
      const finals = () => messageEmitter.emitMessage.mock.calls.filter((call) => call[4].status !== 'running');

      test('is sent again, the same, after the scans are stored', async () => {
        const scansStored = [];
        messageEmitter.emitMessage.mockImplementation((...args) => {
          if (args[4].status !== 'running') scansStored.push(Boolean(runStore.detailOf(ReorganizeRun.rows[0]).scans));
        });

        const { runId } = await runner.start(tvChange);
        await waitFor(() => finals().length === 2);

        expect(scansStored).toEqual([false, true]);
        expect(finals()[1]).toEqual(finals()[0]);
        expect(finals()[0][4]).toEqual(expect.objectContaining({ runId, status: 'completed' }));
      });

      test('is sent with the scans stored while the playlist refresh is still pending', async () => {
        const scans = [{ serverType: 'emby', ok: false, error: 'timed out' }];
        let finishPlaylists;
        followUp.finishServers.mockImplementation(() => new Promise((resolve) => { finishPlaylists = resolve; }));

        const { runId } = await runner.start(tvChange);
        await waitFor(() => followUp.finishServers.mock.calls.length === 1);
        // As finishServers does once the scans were requested, before it refreshes the playlists.
        await followUp.finishServers.mock.calls[0][0].onScans(scans);

        expect(runStore.detailOf(rowOf(runId)).scans).toEqual(scans);
        expect(finals()).toHaveLength(2);
        finishPlaylists();
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(finals()).toHaveLength(2);
      });

      test('is not sent again when nothing moved', async () => {
        channelPlan.planChannel.mockResolvedValue(plan([]));

        const { runId } = await runner.start(tvChange);
        await finished(runId);
        await new Promise((resolve) => setTimeout(resolve, 20));

        expect(followUp.finishServers).not.toHaveBeenCalled();
        expect(finals()).toHaveLength(1);
      });

      test.each([
        ['the scan step throws', () => followUp.finishServers.mockRejectedValue(new Error('down'))],
        ['the scans cannot be stored', () => jest.spyOn(runStore, 'mergeDetail').mockImplementation(async (run, patch) => {
          if (patch.scans) throw new Error('database gone');
          return {};
        })],
      ])('is still sent once when %s', async (label, arrange) => {
        arrange();

        await runner.start(tvChange);
        await waitFor(() => finals().length === 2);
        await new Promise((resolve) => setTimeout(resolve, 20));

        expect(finals()).toHaveLength(2);
      });
    });

    test('broadcasts at least every 5 seconds while a video takes long', async () => {
      jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
      const settle = async (predicate) => {
        for (let i = 0; i < 10000 && !predicate(); i += 1) await new Promise((resolve) => setImmediate(resolve));
      };
      let letMoveFinish;
      videoMover.moveVideo.mockImplementationOnce(() => new Promise((resolve) => { letMoveFinish = resolve; }));

      await runner.start(tvChange);
      await settle(() => videoMover.moveVideo.mock.calls.length === 1);
      const before = messageEmitter.emitMessage.mock.calls.length;
      jest.advanceTimersByTime(5000);

      expect(messageEmitter.emitMessage).toHaveBeenCalledTimes(before + 1);
      letMoveFinish();
      await settle(() => !lock.isActive());
    });

    test('syncs watch state first when the last sync is old', async () => {
      deps.watchStatusSync.getStatus.mockReturnValue({ running: false, lastRun: { completedAt: '2026-01-01T00:00:00Z' } });

      const { runId } = await runner.start(tvChange);
      await finished(runId);

      expect(deps.watchStatusSync.syncAll).toHaveBeenCalledWith('reorganize');
      expect(order(deps.watchStatusSync.syncAll)).toBeLessThan(order(watchStatusHolds.createHolds));
    });

    test('skips the sync when the last one is recent', async () => {
      const { runId } = await runner.start(tvChange);
      await finished(runId);
      expect(deps.watchStatusSync.syncAll).not.toHaveBeenCalled();
    });

    test('is refused 409 with the blocker\'s reason, before the lock is taken', async () => {
      libraryRootCheck.checkLibraryAvailable.mockResolvedValue({ ok: false, reason: 'not-found', path: root });
      const acquire = jest.spyOn(lock, 'acquire');

      await expect(runner.start(tvChange)).rejects.toMatchObject({ status: 409, code: 'library-unavailable' });
      expect(acquire).not.toHaveBeenCalled();
      expect(ReorganizeRun.rows).toHaveLength(0);
    });

    test('a second move while one runs is refused', async () => {
      let letMoveFinish;
      videoMover.moveVideo.mockImplementationOnce(() => new Promise((resolve) => { letMoveFinish = resolve; }));
      const { runId } = await runner.start(tvChange);
      await waitFor(() => videoMover.moveVideo.mock.calls.length === 1);

      await expect(runner.start(tvChange)).rejects.toMatchObject({ status: 409, code: 'moving-downloads' });
      letMoveFinish();
      await finished(runId);
    });

    test('a job that started while the lock was being taken is caught by the second check', async () => {
      deps.jobModule.hasPendingDownloadJobs.mockReturnValueOnce(false).mockReturnValue(true);

      await expect(runner.start(tvChange)).rejects.toMatchObject({ status: 409, code: 'download-running' });
      expect(lock.isActive()).toBe(false);
    });

    test('a destination Youtarr cannot write to is refused before anything is saved', async () => {
      fs.writeFileSync(path.join(root, '__TV'), 'not a folder');

      await expect(runner.start(tvChange)).rejects.toMatchObject({
        status: 409,
        code: 'destination-unwritable',
        message: 'Youtarr cannot write to __TV. Make sure it belongs to the user and group set by YOUTARR_UID and YOUTARR_GID, then try again.',
      });
      expect(lock.isActive()).toBe(false);
      expect(deps.channelSettingsModule.updateChannelSettings).not.toHaveBeenCalled();
      expect(ReorganizeRun.rows).toHaveLength(0);
    });

    test('a destination outside the downloads folder is refused before anything is written', async () => {
      require('../../tvShows/channelLayout').resolveLayoutTarget.mockResolvedValue('a/../../../tmp/zz');
      const written = ['mkdir', 'writeFile', 'unlink', 'rmdir'].map((method) => jest.spyOn(fs.promises, method));

      try {
        await expect(runner.start(tvChange)).rejects.toMatchObject({
          status: 409,
          code: 'destination-unwritable',
          message: 'Youtarr cannot write to __a/../../../tmp/zz. Make sure it belongs to the user and group set by YOUTARR_UID and YOUTARR_GID, then try again.',
        });
        written.forEach((spy) => expect(spy).not.toHaveBeenCalled());
      } finally {
        written.forEach((spy) => spy.mockRestore());
      }
      expect(lock.isActive()).toBe(false);
      expect(deps.channelSettingsModule.updateChannelSettings).not.toHaveBeenCalled();
      expect(ReorganizeRun.rows).toHaveLength(0);
    });

    test('the write check leaves no trace', async () => {
      const { runId } = await runner.start(tvChange);
      await finished(runId);
      expect(fs.readdirSync(root)).toEqual([]);
    });

    test.each([
      ['a malformed change', { kind: 'channel' }, 400],
      ['an unknown channel', { kind: 'channel', channelId: 'UCnone', layout: 'tv' }, 404],
    ])('refuses %s', async (label, change, status) => {
      Channel.findOne.mockImplementation(async ({ where }) => (where.channel_id === 'UC1' ? channelRow : null));
      await expect(runner.start(change)).rejects.toMatchObject({ status });
      expect(lock.isActive()).toBe(false);
    });

    test('retry of an unknown run is a 404', async () => {
      await expect(runner.retry(99)).rejects.toMatchObject({ status: 404 });
    });
  });

  describe('title shows', () => {
    const shows = [{ id: 9, name: 'Series', patterns: [{ text: 'Ep {episode}', kind: 'simple' }] }];
    const titleChange = { kind: 'titleShows', channelId: 'UC1', shows };
    let titleShowSaver;
    let titleShowStore;
    let titlePlanner;

    const storedShow = {
      id: 9, key: 'title:9', name: 'Series', folderName: 'Series', libraryFolder: 'TV', retired: false,
      patterns: [{ id: 21, key: 'title:9#0', seasonSource: 'fixed', episodeSource: 'title' }],
    };

    beforeEach(() => {
      channelRow.sub_folder = 'TV';
      titleShowSaver = require('../../tvShows/titleShowSaver');
      titleShowStore = require('../../tvShows/titleShowStore');
      titlePlanner = require('../../tvShows/titlePlanner');
      titleShowSaver.saveForMove.mockResolvedValue(undefined);
      titleShowSaver.reclassify.mockResolvedValue(undefined);
      titlePlanner.planChannel.mockResolvedValue({ entries: [], storedShows: new Map(), highWater: new Map() });
    });

    describe('start (Review Focus 4)', () => {
      test('takes the lock, saves the shows, holds, moves, records the end and releases, in that order', async () => {
        const acquire = jest.spyOn(lock, 'acquire');
        const release = jest.spyOn(lock, 'release');
        const finishRun = jest.spyOn(runStore, 'finishRun');

        const { runId } = await runner.start(titleChange);
        await finished(runId);

        const calls = [acquire, titleShowSaver.saveForMove, watchStatusHolds.createHolds, videoMover.moveVideo, finishRun, release].map(order);
        expect(calls).toEqual([...calls].sort((a, b) => a - b));
        expect(acquire).toHaveBeenCalledWith({ label: 'Chan', kind: 'titleShows' });
        expect(titleShowSaver.saveForMove).toHaveBeenCalledWith({ channel: channelRow, rawShows: shows, rawOverrides: [] });
        expect(deps.channelSettingsModule.updateChannelSettings).not.toHaveBeenCalled();
        expect(titleShowSaver.reclassify).not.toHaveBeenCalled();
        expect(rowOf(runId)).toEqual(expect.objectContaining({ kind: 'titleShows', scope: 'UC1', status: 'completed', moved: 3 }));
        expect(runStore.detailOf(rowOf(runId))).toEqual(expect.objectContaining({
          label: 'Chan', from: { layout: 'tv', libraryFolder: 'TV' }, to: { layout: 'tv', libraryFolder: 'TV' },
        }));
      });

      test('the lock covers the channel and its videos, not everything', async () => {
        channelPlan.scopeOf.mockResolvedValue([4].map((n) => ({ id: n, youtubeId: id(n) })));
        let covered = null;
        titleShowSaver.saveForMove.mockImplementation(async () => {
          covered = { channel: lock.coversChannel('UC1'), video: lock.coversAnyVideo({ ids: [4] }), everything: lock.coversEverything() };
        });

        const { runId } = await runner.start(titleChange);
        await finished(runId);

        expect(covered).toEqual({ channel: true, video: true, everything: false });
      });

      test('a refused save ends the run failed, frees the lock and rejects the start with its status, code and message', async () => {
        titleShowSaver.saveForMove.mockRejectedValue(Object.assign(
          new Error('Shows need this channel to be a TV show. Switch it in Channel Settings > TV Show first.'),
          { status: 409, code: 'NOT_A_TV_CHANNEL' },
        ));

        await expect(runner.start(titleChange)).rejects.toMatchObject({
          status: 409, code: 'NOT_A_TV_CHANNEL', message: 'Shows need this channel to be a TV show. Switch it in Channel Settings > TV Show first.',
        });

        expect(ReorganizeRun.rows[0]).toEqual(expect.objectContaining({ kind: 'titleShows', status: 'failed' }));
        expect(runStore.detailOf(ReorganizeRun.rows[0]).saveRefused).toBe(true);
        expect(lock.isActive()).toBe(false);
        expect(videoMover.moveVideo).not.toHaveBeenCalled();
      });

      test('a save that fails without a status stores the fixed sentence, never the error\'s own text', async () => {
        titleShowSaver.saveForMove.mockRejectedValue(new Error('Traceback (most recent call last): /usr/src/app/server/utils/x.py'));

        await expect(runner.start(titleChange)).rejects.toMatchObject({ status: 500, message: SHOWS_SAVE_FAILED });
        expect(ReorganizeRun.rows[0]).toEqual(expect.objectContaining({ status: 'failed', error: SHOWS_SAVE_FAILED }));
        expect(JSON.stringify(ReorganizeRun.rows[0])).not.toMatch(/Traceback|usr\/src\/app/);
        expect(lock.isActive()).toBe(false);
      });

      test('a failed save logs that the shows could not be saved', async () => {
        titleShowSaver.saveForMove.mockRejectedValue(new Error('deadlock'));

        await expect(runner.start(titleChange)).rejects.toMatchObject({ status: 500 });

        expect(require('../../../logger').warn).toHaveBeenCalledWith(
          expect.objectContaining({ channelId: 'UC1' }), 'Could not save the shows of a move'
        );
      });

      test('one failed video among three ends partial with the shows saved once', async () => {
        videoMover.moveVideo.mockImplementation(async (moving) => {
          if (moving.videoId === 2) throw Object.assign(new Error('Retry in a minute.'), { filesMoved: false });
        });

        const { runId } = await runner.start(titleChange);
        await finished(runId);

        expect(rowOf(runId)).toEqual(expect.objectContaining({ status: 'partial', total: 3, moved: 2, failed: 1 }));
        expect(titleShowSaver.saveForMove).toHaveBeenCalledTimes(1);
        expect(await runner.channelState('UC1')).toEqual({ running: false, runId: null, unmoved: { runId, moved: 2, failed: 1, status: 'partial' } });
      });

      test('a retry saves nothing and plans from the stored rows', async () => {
        videoMover.moveVideo.mockRejectedValueOnce(Object.assign(new Error('Retry in a minute.'), { filesMoved: false }));
        const first = await runner.start(titleChange);
        await finished(first.runId);
        titleShowStore.listTitleShows.mockResolvedValue([storedShow]);
        channelPlan.planChannel.mockClear();

        const second = await runner.retry(first.runId);
        await finished(second.runId);

        expect(titleShowSaver.saveForMove).toHaveBeenCalledTimes(1);
        expect(rowOf(second.runId)).toEqual(expect.objectContaining({ kind: 'titleShows', status: 'completed' }));
        expect(titlePlanner.planChannel).toHaveBeenCalledWith(expect.objectContaining({ drafts: [storedShow] }));
        expect(titlePlanner.planChannel.mock.calls[0][0].onlyIds).toEqual(new Set());
        expect(channelPlan.planChannel).toHaveBeenCalledWith(expect.objectContaining({ subFolder: 'TV', titles: expect.any(Object) }));
        expect(runStore.detailOf(rowOf(second.runId))).toEqual(expect.objectContaining({
          movedBefore: 2, from: { layout: 'tv', libraryFolder: 'TV' }, to: { layout: 'tv', libraryFolder: 'TV' },
        }));
      });

      test('title rows that cannot be planned end the run failed with the fixed sentence', async () => {
        titleShowStore.listTitleShows.mockResolvedValue([storedShow]);
        titlePlanner.planChannel.mockRejectedValue(new Error('Traceback: /usr/src/app/server/utils/title-filter-regex.py'));

        const { runId } = await runner.start(titleChange);
        await finished(runId);

        expect(rowOf(runId)).toEqual(expect.objectContaining({ status: 'failed', error: STOPPED }));
        expect(videoMover.moveVideo).not.toHaveBeenCalled();
      });

      test('a later completed channel move of the same channel clears the unmoved count', async () => {
        videoMover.moveVideo.mockRejectedValueOnce(Object.assign(new Error('Retry in a minute.'), { filesMoved: false }));
        const first = await runner.start(titleChange);
        await finished(first.runId);
        expect((await runner.channelState('UC1')).unmoved).toEqual(expect.objectContaining({ runId: first.runId }));

        const second = await runner.start(tvChange);
        await finished(second.runId);

        expect((await runner.channelState('UC1')).unmoved).toBeNull();
      });

      test('a malformed change is a 400 before the lock is taken', async () => {
        await expect(runner.start({ kind: 'titleShows', channelId: 'UC1', shows: 'x' })).rejects.toMatchObject({ status: 400 });
        expect(lock.isActive()).toBe(false);
        expect(ReorganizeRun.rows).toHaveLength(0);
      });
    });

    test('a running title show move is resumed by recovery without a save', async () => {
      const row = await runStore.createRun({
        kind: 'titleShows', scope: 'UC1', detail: { label: 'Chan', from: { layout: 'tv', libraryFolder: 'TV' } },
      });

      await runner.recover();

      expect(titleShowSaver.saveForMove).not.toHaveBeenCalled();
      expect(videoMover.moveVideo).toHaveBeenCalledTimes(3);
      expect(rowOf(row.id).status).toBe('completed');
      expect(lock.isActive()).toBe(false);
    });

    test('a main folder move reads no title show', async () => {
      mainFolderMove.runMainFolderMove.mockResolvedValue({
        total: 0, moved: 0, failed: 0, failures: [], stays: [], tvFolderCreated: true, tvFolderError: null,
      });
      mainFolderMove.planMainFolderMove.mockResolvedValue({ target: 'Videos', directories: [], joins: [] });

      await runner.preview({ kind: 'mainFolder', tvFolder: 'TV Shows' }).catch(() => {});
      const { runId } = await runner.start({ kind: 'mainFolder', tvFolder: 'TV Shows' });
      await finished(runId);

      expect(titleShowStore.listTitleShows).not.toHaveBeenCalled();
      expect(titlePlanner.planChannel).not.toHaveBeenCalled();
      expect(titleShowSaver.reclassify).not.toHaveBeenCalled();
    });

    test('a channel switch to a Videos folder reads no title show', async () => {
      const { runId } = await runner.start({ kind: 'channel', channelId: 'UC1', subFolder: 'Kids' });
      await finished(runId);

      expect(titleShowStore.listTitleShows).not.toHaveBeenCalled();
    });

    test('preview answers the title show review with the blocker', async () => {
      titleShowSaver.prepare.mockResolvedValue({
        drafts: [], overrides: new Map(), plan: { entries: [], storedShows: new Map(), highWater: new Map() },
      });
      channelPlan.planChannel.mockResolvedValue({ ...plan([]), titleShows: [] });

      const preview = await runner.preview(titleChange);

      expect(titleShowSaver.prepare).toHaveBeenCalledWith({ channel: channelRow, rawShows: shows, rawOverrides: [] });
      expect(preview).toEqual(expect.objectContaining({ kind: 'titleShows', needed: false, blocked: null }));
    });

    test('the channel review plans the channel\'s title shows in the folder it switches to', async () => {
      channelRow.sub_folder = 'Kids';
      titleShowStore.listTitleShows.mockResolvedValue([storedShow]);

      await runner.preview(tvChange);

      expect(titlePlanner.planChannel).toHaveBeenCalledWith(expect.objectContaining({
        channel: expect.objectContaining({ sub_folder: 'TV' }), onlyIds: null,
      }));
      expect(channelPlan.planChannel).toHaveBeenCalledWith(expect.objectContaining({ subFolder: 'TV', titles: expect.any(Object) }));
    });

    describe('a channel switch (Review Focus 5)', () => {
      test('to a TV shows folder classifies again after the folder save and before the plan', async () => {
        channelRow.sub_folder = 'Kids';

        const { runId } = await runner.start(tvChange);
        await finished(runId);

        expect(titleShowSaver.reclassify).toHaveBeenCalledWith({ channel: expect.objectContaining({ sub_folder: 'TV' }) });
        expect(order(deps.channelSettingsModule.updateChannelSettings)).toBeLessThan(order(titleShowSaver.reclassify));
        expect(order(titleShowSaver.reclassify)).toBeLessThan(order(channelPlan.planChannel));
      });

      test('to a Videos folder classifies nothing', async () => {
        const { runId } = await runner.start({ kind: 'channel', channelId: 'UC1', subFolder: 'Kids' });
        await finished(runId);

        expect(titleShowSaver.reclassify).not.toHaveBeenCalled();
      });

      test('a classification that fails is logged and the move goes on from the stored rows', async () => {
        channelRow.sub_folder = 'Kids';
        titleShowSaver.reclassify.mockRejectedValue(new Error('python crashed'));

        const { runId } = await runner.start(tvChange);
        await finished(runId);

        expect(rowOf(runId)).toEqual(expect.objectContaining({ status: 'completed', moved: 3 }));
        expect(require('../../../logger').warn).toHaveBeenCalledWith(
          expect.objectContaining({ channelId: 'UC1' }), expect.stringContaining('title shows'),
        );
      });

      test('a retry classifies nothing', async () => {
        videoMover.moveVideo.mockRejectedValueOnce(Object.assign(new Error('Retry in a minute.'), { filesMoved: false }));
        channelRow.sub_folder = 'Kids';
        const first = await runner.start(tvChange);
        await finished(first.runId);
        titleShowSaver.reclassify.mockClear();

        const second = await runner.retry(first.runId);
        await finished(second.runId);

        expect(titleShowSaver.reclassify).not.toHaveBeenCalled();
      });
    });
  });

  describe('start, main folder', () => {
    const mainChange = { kind: 'mainFolder', tvFolder: 'TV Shows' };
    const moved = { total: 2, moved: 2, failed: 0, failures: [], stays: ['Stray'], tvFolderCreated: true, tvFolderError: null };

    beforeEach(() => {
      mainFolderMove.runMainFolderMove.mockResolvedValue(moved);
      mainFolderMove.planMainFolderMove.mockResolvedValue({ target: 'Videos', directories: [], joins: [] });
      Video.findAll
        .mockResolvedValueOnce([{ id: 1, youtubeId: id(1) }, { id: 2, youtubeId: id(2) }, { id: 3, youtubeId: id(3) }])
        .mockResolvedValue([{ id: 3, youtubeId: id(3) }]);
    });

    test('covers everything, stores target and TV shows folder, and completes', async () => {
      let coversEverything = null;
      mainFolderMove.runMainFolderMove.mockImplementation(async () => {
        coversEverything = lock.coversEverything();
        return moved;
      });

      const { runId } = await runner.start(mainChange);
      await finished(runId);

      expect(coversEverything).toBe(true);
      expect(mainFolderMove.runMainFolderMove).toHaveBeenCalledWith(expect.objectContaining({ target: 'Videos', tvFolder: 'TV Shows' }));
      const run = runStore.describeRun(rowOf(runId));
      expect(run).toEqual(expect.objectContaining({ kind: 'mainFolder', scope: '', label: 'the main folder', status: 'completed', moved: 2 }));
      expect(run.detail).toEqual(expect.objectContaining({ target: 'Videos', tvFolder: 'TV Shows', tvFolderCreated: true, stays: ['Stray'] }));
    });

    test('holds every row in the main folder and releases the ones still there afterwards', async () => {
      const { runId } = await runner.start(mainChange);
      await waitFor(() => followUp.finishServers.mock.calls.length === 1);

      expect(watchStatusHolds.createHolds).toHaveBeenCalledWith({ runId, videoIds: [1, 2, 3] });
      expect(order(watchStatusPushBack.recordServerPaths)).toBeLessThan(order(mainFolderMove.runMainFolderMove));
      expect(watchStatusHolds.releaseUnmovedHolds).toHaveBeenCalledWith({ runId, videoIds: [3] });
      expect(followUp.finishServers).toHaveBeenCalledWith(expect.objectContaining({
        youtubeIds: [id(1), id(2)], libraryFolders: ['', 'Videos'],
      }));
    });

    test('asks for a scan of every folder the move put files in, each once', async () => {
      mainFolderMove.planMainFolderMove.mockResolvedValue({
        target: 'Videos',
        directories: [
          { name: 'A', destination: 'Videos' }, { name: 'B', destination: 'Kids' }, { name: 'C', destination: 'kids' },
        ],
        joins: [
          { channelName: 'B', destination: 'Kids', videos: 2 }, { channelName: 'C', destination: 'kids', videos: 1 },
        ],
      });

      const { runId } = await runner.start(mainChange);
      await waitFor(() => followUp.finishServers.mock.calls.length === 1);

      expect(mainFolderMove.planMainFolderMove).toHaveBeenCalledWith({ tvFolder: 'TV Shows', target: 'Videos' });
      expect(order(mainFolderMove.planMainFolderMove)).toBeLessThan(order(mainFolderMove.runMainFolderMove));
      expect(followUp.finishServers).toHaveBeenCalledWith(expect.objectContaining({ libraryFolders: ['', 'Videos', 'Kids'] }));
      await finished(runId);
    });

    test('a plan that cannot be read still scans the main folder and the target', async () => {
      mainFolderMove.planMainFolderMove.mockRejectedValue(new Error('unreadable'));

      const { runId } = await runner.start(mainChange);
      await waitFor(() => followUp.finishServers.mock.calls.length === 1);

      expect(followUp.finishServers).toHaveBeenCalledWith(expect.objectContaining({ libraryFolders: ['', 'Videos'] }));
      expect(rowOf(runId).status).toBe('completed');
    });

    test('a stored main folder move without its folders cannot be retried', async () => {
      const row = await runStore.createRun({ kind: 'mainFolder', detail: {} });
      await runStore.finishRun(row, { status: 'failed', error: 'Stopped' });

      await expect(runner.retry(row.id)).rejects.toMatchObject({ status: 400, message: 'This move cannot be retried.' });
    });

    test('a stored main folder move with its target but no TV shows folder key cannot be retried', async () => {
      const row = await runStore.createRun({ kind: 'mainFolder', detail: { target: 'Videos' } });
      await runStore.finishRun(row, { status: 'failed', error: 'Stopped' });

      await expect(runner.retry(row.id)).rejects.toMatchObject({ status: 400, message: 'This move cannot be retried.' });
      expect(mainFolderMove.runMainFolderMove).not.toHaveBeenCalled();
    });

    test('ends partial when the TV shows folder was not created, and keeps why', async () => {
      mainFolderMove.runMainFolderMove.mockResolvedValue({ ...moved, tvFolderCreated: false, tvFolderError: 'Refused.' });

      const { runId } = await runner.start(mainChange);
      await finished(runId);

      const run = runStore.describeRun(rowOf(runId));
      expect(run.status).toBe('partial');
      expect(run.detail).toEqual(expect.objectContaining({ tvFolderCreated: false, tvFolderError: 'Refused.' }));
    });

    test('ends partial with a failure even when the TV shows folder was created', async () => {
      mainFolderMove.runMainFolderMove.mockResolvedValue({
        ...moved, moved: 1, failed: 1, failures: [{ name: 'Chan', reason: 'Retry in a minute.' }],
      });

      const { runId } = await runner.start(mainChange);
      await finished(runId);

      expect(runStore.describeRun(rowOf(runId))).toEqual(expect.objectContaining({
        status: 'partial', failures: [{ name: 'Chan', title: null, reason: 'Retry in a minute.' }],
      }));
    });

    test('a failed folder is never counted as moved while the move runs', async () => {
      const seen = [];
      mainFolderMove.runMainFolderMove.mockImplementation(async ({ onProgress }) => {
        await onProgress({ done: 1, total: 3, failures: [{ name: 'A', reason: 'Retry in a minute.' }] });
        seen.push({ moved: rowOf(1).moved, failed: rowOf(1).failed });
        await onProgress({ done: 2, total: 3, failures: [{ name: 'A', reason: 'Retry in a minute.' }] });
        seen.push({ moved: rowOf(1).moved, failed: rowOf(1).failed });
        return { ...moved, total: 3, moved: 2, failed: 1, failures: [{ name: 'A', reason: 'Retry in a minute.' }] };
      });

      const { runId } = await runner.start(mainChange);
      await finished(runId);

      expect(seen).toEqual([{ moved: 0, failed: 1 }, { moved: 1, failed: 1 }]);
      expect(rowOf(runId)).toEqual(expect.objectContaining({ status: 'partial', total: 3, moved: 2, failed: 1 }));
    });

    test('a main folder move that stops keeps its failures, its counts and the scan of what moved', async () => {
      mainFolderMove.runMainFolderMove.mockImplementation(async ({ onProgress }) => {
        await onProgress({ done: 2, total: 4, failures: [{ name: 'A', reason: 'Retry in a minute.' }] });
        throw new Error('ENOSPC: no space left on device, mkdir \'/usr/src/app/data/__Videos/B\'');
      });

      const { runId } = await runner.start(mainChange);
      await waitFor(() => followUp.finishServers.mock.calls.length === 1);

      const run = runStore.describeRun(rowOf(runId));
      expect(run).toEqual(expect.objectContaining({ status: 'failed', total: 4, moved: 1, failed: 3, error: STOPPED }));
      expect(run.failures).toEqual([{ name: 'A', title: null, reason: 'Retry in a minute.' }]);
      expect(followUp.finishServers).toHaveBeenCalledWith(expect.objectContaining({ youtubeIds: [id(1), id(2)] }));
    });

    describe('what a stopped main folder move left, counted in the units the move counts', () => {
      // Present rows still in the main folder: two in Chan A, one in Chan B, one saved directly in the downloads folder.
      const leftRows = () => [
        { id: 1, filePath: path.join(root, 'Chan A', 'x', 'v1.mp4'), audioFilePath: null },
        { id: 2, filePath: path.join(root, 'Chan A', 'v2.mp4'), audioFilePath: null },
        { id: 3, filePath: path.join(root, 'Chan B', 'v3.mp4'), audioFilePath: path.join(root, 'Chan B', 'v3.mp3') },
        { id: 4, filePath: path.join(root, 'v4.mp4'), audioFilePath: path.join(root, 'v4.mp3') },
      ];

      beforeEach(() => {
        Video.findAll.mockReset().mockImplementation(async ({ attributes }) => (attributes.includes('filePath')
          ? leftRows()
          : leftRows().map((row) => ({ id: row.id, youtubeId: id(row.id) }))));
      });

      test('a move that stops before its first folder', async () => {
        mainFolderMove.runMainFolderMove.mockRejectedValue(new Error('EACCES'));

        const { runId } = await runner.start(mainChange);
        await finished(runId);

        expect(rowOf(runId)).toEqual(expect.objectContaining({ status: 'failed', total: 3, moved: 0, failed: 3 }));
        const unitQuery = Video.findAll.mock.calls.map(([query]) => query).find((query) => query.attributes.includes('filePath'));
        expect(unitQuery.where.removed).toBe(false);
      });

      test('a move closed after 30 busy minutes', async () => {
        jest.useFakeTimers();
        const row = await runStore.createRun({ kind: 'mainFolder', detail: { target: 'Videos', tvFolder: 'TV Shows' } });
        deps.videosModule.isBackfillRunning.mockReturnValue(true);

        const recovering = runner.recover();
        await jest.advanceTimersByTimeAsync(30 * 60 * 1000 + 5000);
        await recovering;

        expect(rowOf(row.id)).toEqual(expect.objectContaining({ status: 'partial', total: 3, failed: 3, error: INTERRUPTED }));
        expect(watchStatusHolds.releaseUnmovedHolds).toHaveBeenCalledWith({ runId: row.id, videoIds: [1, 2, 3, 4] });
      });
    });

    test('stores how many present videos left the main folder', async () => {
      Video.findAll.mockReset()
        .mockResolvedValueOnce([1, 2, 3, 4].map((n) => ({ id: n, youtubeId: id(n), removed: n === 3 })))
        .mockResolvedValue([{ id: 4, youtubeId: id(4), removed: false }]);

      const { runId } = await runner.start(mainChange);
      await finished(runId);

      expect(runStore.detailOf(rowOf(runId)).videos).toBe(2);
    });

    describe('where what left the main folder went', () => {
      // At the start: Chan A (one removed video) and Chan K, a video saved
      // directly in the downloads folder, Broken (stays) and Part (failed
      // after one video arrived).
      const atStart = [1, 2, 3, 4, 5, 6].map((n) => ({ id: n, youtubeId: id(n), removed: n === 2 }));
      const placeNow = () => ({
        1: path.join(root, '__Videos', 'Chan A', 'v1.mp4'),
        2: path.join(root, '__Videos', 'Chan A', 'v2.mp4'),
        3: path.join(root, '__Kids', 'Chan K', 'v3.mp4'),
        4: path.join(root, '__Videos', 'v4.mp4'),
        6: path.join(root, '__Videos', 'Part', 'v6.mp4'),
      });
      const failures = [{ name: 'Broken', reason: 'Retry in a minute.' }, { name: 'Part', reason: 'Retry in a minute.' }];

      beforeEach(() => {
        let mainFolderReads = 0;
        Video.findAll.mockReset().mockImplementation(async ({ where }) => {
          if (where.id) return where.id.map((videoId) => ({ id: videoId, filePath: placeNow()[videoId] || null, audioFilePath: null }));
          mainFolderReads += 1;
          return mainFolderReads === 1 ? atStart : [atStart[4]];
        });
      });

      test('stores per Videos folder the folders and present videos that arrived, and the loose videos apart', async () => {
        mainFolderMove.runMainFolderMove.mockResolvedValue({ ...moved, total: 5, moved: 3, failed: 2, failures });

        const { runId } = await runner.start(mainChange);
        await finished(runId);

        expect(runStore.detailOf(rowOf(runId))).toEqual(expect.objectContaining({
          videos: 4,
          destinations: [{ folder: 'Videos', folders: 1, videos: 2 }, { folder: 'Kids', folders: 1, videos: 1 }],
          looseVideos: 1,
        }));
      });

      test('stores what a move that stops reached', async () => {
        mainFolderMove.runMainFolderMove.mockImplementation(async ({ onProgress }) => {
          await onProgress({ done: 5, total: 6, failures });
          throw new Error('ENOSPC');
        });

        const { runId } = await runner.start(mainChange);
        await finished(runId);

        expect(rowOf(runId).status).toBe('failed');
        expect(runStore.detailOf(rowOf(runId))).toEqual(expect.objectContaining({
          destinations: [{ folder: 'Videos', folders: 1, videos: 2 }, { folder: 'Kids', folders: 1, videos: 1 }],
          looseVideos: 1,
        }));
      });

      test('counts a target folder spelled otherwise on disk as the target, in the target\'s spelling', async () => {
        const reads = Video.findAll.getMockImplementation();
        const spelled = {
          ...placeNow(),
          1: path.join(root, '__videos', 'Chan A', 'v1.mp4'),
          2: path.join(root, '__videos', 'Chan A', 'v2.mp4'),
          4: path.join(root, '__videos', 'v4.mp4'),
        };
        Video.findAll.mockImplementation(async (query) => (query.where.id
          ? query.where.id.map((videoId) => ({ id: videoId, filePath: spelled[videoId] || null, audioFilePath: null }))
          : reads(query)));
        mainFolderMove.runMainFolderMove.mockResolvedValue({ ...moved, total: 5, moved: 3, failed: 2, failures });

        const { runId } = await runner.start(mainChange);
        await finished(runId);

        expect(runStore.detailOf(rowOf(runId))).toEqual(expect.objectContaining({
          destinations: [{ folder: 'Videos', folders: 1, videos: 2 }, { folder: 'Kids', folders: 1, videos: 1 }],
          looseVideos: 1,
        }));
      });

      test('leaves the breakdown out when the rows cannot be read again', async () => {
        const reads = Video.findAll.getMockImplementation();
        Video.findAll.mockImplementation(async (query) => {
          if (query.where.id) throw new Error('database gone');
          return reads(query);
        });
        mainFolderMove.runMainFolderMove.mockResolvedValue({ ...moved, total: 5, moved: 3, failed: 2, failures });

        const { runId } = await runner.start(mainChange);
        await finished(runId);

        const detail = runStore.detailOf(rowOf(runId));
        expect(detail.videos).toBe(4);
        expect(detail).not.toHaveProperty('destinations');
        expect(detail).not.toHaveProperty('looseVideos');
      });
    });

    test('a retry starts its breakdown at 0', async () => {
      Video.findAll.mockReset().mockResolvedValue([]);
      mainFolderMove.runMainFolderMove.mockResolvedValueOnce({
        ...moved, moved: 0, failed: 1, failures: [{ name: 'Chan', reason: 'Retry in a minute.' }], tvFolderCreated: false,
      });
      const first = await runner.start(mainChange);
      await finished(first.runId);
      await runStore.mergeDetail(rowOf(first.runId), { destinations: [{ folder: 'Videos', folders: 3, videos: 9 }], looseVideos: 2 });
      mainFolderMove.runMainFolderMove.mockResolvedValue({ ...moved, total: 0, moved: 0 });

      const second = await runner.retry(first.runId);
      await finished(second.runId);

      expect(runStore.detailOf(rowOf(second.runId))).toEqual(expect.objectContaining({ destinations: [], looseVideos: 0 }));
    });

    test('a resumed main folder move counts the videos moved before the restart too', async () => {
      Video.findAll.mockReset().mockResolvedValue([]);
      const row = await runStore.createRun({
        kind: 'mainFolder', detail: { target: 'Videos', tvFolder: 'TV Shows', servers: [], videosAtStart: 5 },
      });

      await runner.recover();

      expect(runStore.detailOf(rowOf(row.id)).videos).toBe(5);
    });

    test('a resumed main folder move counts each folder once', async () => {
      Video.findAll.mockReset().mockResolvedValue([]);
      const row = await runStore.createRun({ kind: 'mainFolder', detail: { target: 'Videos', tvFolder: 'TV Shows' } });
      await runStore.updateProgress(row, { total: 10, moved: 2, failed: 1 });
      mainFolderMove.runMainFolderMove.mockResolvedValue({ ...moved, total: 8, moved: 8, failed: 0 });

      await runner.recover();

      expect(rowOf(row.id)).toEqual(expect.objectContaining({ status: 'completed', total: 10, moved: 10, failed: 0 }));
    });

    test.each([
      ['an existing folder', 'Kids'],
      ['the folder the videos move into', 'Videos'],
    ])('a TV shows folder named like %s is a 400', async (label, tvFolder) => {
      subfolderModule.getAll.mockResolvedValue(['__Kids']);
      await expect(runner.start({ kind: 'mainFolder', tvFolder })).rejects.toMatchObject({ status: 400 });
      expect(lock.isActive()).toBe(false);
    });

    test('a folder on disk counts as existing', async () => {
      fs.mkdirSync(path.join(root, '__Old'));
      await expect(runner.start({ kind: 'mainFolder', tvFolder: 'old' })).rejects.toMatchObject({ status: 400 });
    });

    test('records how each reachable server sees the downloads folder before anything moves', async () => {
      libraryCheck.check.mockResolvedValue({
        servers: [
          { serverType: 'jellyfin', name: 'Jellyfin', reachable: true, error: null, downloadsPath: 'Q:\\Youtube_test' },
          { serverType: 'emby', name: 'Emby', reachable: false, error: 'down', downloadsPath: null },
        ],
        folders: [{
          name: '',
          servers: [
            { serverType: 'jellyfin', libraries: [
              { id: 'lib1', name: 'Youtarr', type: 'videos', location: 'Q:\\Youtube_test', relation: 'exact' },
              { id: 'lib2', name: 'Everything', type: 'videos', location: 'Q:\\', relation: 'covers' },
            ] },
            { serverType: 'emby', libraries: [] },
          ],
        }],
      });

      const { runId } = await runner.start(mainChange);
      await finished(runId);

      expect(libraryCheck.check).toHaveBeenCalledWith({ folders: [''] });
      expect(order(libraryCheck.check)).toBeLessThan(order(mainFolderMove.runMainFolderMove));
      expect(runStore.detailOf(rowOf(runId)).servers).toEqual([{
        serverType: 'jellyfin', name: 'Jellyfin', downloadsPath: 'Q:\\Youtube_test',
        rootLibraries: [{ id: 'lib1', name: 'Youtarr', type: 'videos', location: 'Q:\\Youtube_test' }],
      }]);
    });

    test('a library check that fails stores no servers and the move goes on', async () => {
      libraryCheck.check.mockRejectedValue(new Error('down'));

      const { runId } = await runner.start(mainChange);
      await finished(runId);

      expect(runStore.detailOf(rowOf(runId)).servers).toEqual([]);
      expect(rowOf(runId).status).toBe('completed');
    });

    test('retry runs again from the stored target and TV shows folder', async () => {
      mainFolderMove.runMainFolderMove.mockResolvedValueOnce({ ...moved, tvFolderCreated: false, tvFolderError: 'Refused.' });
      const first = await runner.start(mainChange);
      await finished(first.runId);
      mainFolderMove.chooseTarget.mockResolvedValue({ name: 'Videos 2', exists: false });
      mainFolderMove.runMainFolderMove.mockClear();

      const second = await runner.retry(first.runId);
      await finished(second.runId);

      expect(mainFolderMove.runMainFolderMove).toHaveBeenCalledWith(expect.objectContaining({ target: 'Videos', tvFolder: 'TV Shows' }));
    });

    test('a retry keeps the servers recorded before files first moved, and what the earlier run moved', async () => {
      libraryCheck.check.mockResolvedValue({
        servers: [{ serverType: 'jellyfin', name: 'Jellyfin', reachable: true, error: null, downloadsPath: 'Q:\\Youtube_test' }],
        folders: [{
          name: '',
          servers: [{ serverType: 'jellyfin', libraries: [
            { id: 'lib1', name: 'Youtarr', type: 'videos', location: 'Q:\\Youtube_test', relation: 'exact' },
          ] }],
        }],
      });
      mainFolderMove.runMainFolderMove.mockResolvedValueOnce({
        ...moved, moved: 1, failed: 1, failures: [{ name: 'Chan', reason: 'Retry in a minute.' }], tvFolderCreated: false,
      });
      const first = await runner.start(mainChange);
      await finished(first.runId);
      libraryCheck.check.mockClear();

      const second = await runner.retry(first.runId);
      await finished(second.runId);

      expect(libraryCheck.check).not.toHaveBeenCalled();
      expect(runStore.detailOf(rowOf(second.runId)).servers).toEqual([{
        serverType: 'jellyfin', name: 'Jellyfin', downloadsPath: 'Q:\\Youtube_test',
        rootLibraries: [{ id: 'lib1', name: 'Youtarr', type: 'videos', location: 'Q:\\Youtube_test' }],
      }]);
      expect(runStore.detailOf(rowOf(second.runId)).movedBefore).toBe(1);
    });

    test('a resumed main folder move with nothing left still scans and refreshes the playlists of what moved before the restart', async () => {
      Video.findAll.mockReset().mockImplementation(async ({ attributes }) => (attributes.length === 1 ? [{ youtubeId: id(7) }] : []));
      mainFolderMove.planMainFolderMove.mockResolvedValue({ target: 'Videos', directories: [], joins: [] });
      const row = await runStore.createRun({ kind: 'mainFolder', detail: { target: 'Videos', tvFolder: 'TV Shows', servers: [] } });
      await runStore.updateProgress(row, { total: 4, moved: 4, failed: 0 });
      mainFolderMove.runMainFolderMove.mockResolvedValue({ ...moved, total: 0, moved: 0 });

      await runner.recover();

      expect(followUp.finishServers).toHaveBeenCalledWith(expect.objectContaining({
        youtubeIds: [id(7)], libraryFolders: ['', 'Videos'],
      }));
    });

    describe('into a Videos folder the user named', () => {
      test('moves into it, stores it, plans its joins with it and scans it', async () => {
        mainFolderMove.planMainFolderMove.mockResolvedValue({ target: 'Media', directories: [], joins: [] });

        const { runId } = await runner.start({ ...mainChange, target: 'Media' });
        await finished(runId);
        await waitFor(() => followUp.finishServers.mock.calls.length === 1);

        expect(mainFolderMove.runMainFolderMove).toHaveBeenCalledWith(expect.objectContaining({ target: 'Media', tvFolder: 'TV Shows' }));
        expect(mainFolderMove.planMainFolderMove).toHaveBeenCalledWith({ tvFolder: 'TV Shows', target: 'Media' });
        expect(runStore.detailOf(rowOf(runId))).toEqual(expect.objectContaining({ target: 'Media', tvFolder: 'TV Shows' }));
        expect(followUp.finishServers).toHaveBeenCalledWith(expect.objectContaining({ libraryFolders: ['', 'Media'] }));
      });

      test('a TV shows folder\'s name is a 400 and takes no lock', async () => {
        subfolderModule.getAll.mockResolvedValue(['__TV']);

        await expect(runner.start({ ...mainChange, target: 'TV' })).rejects.toMatchObject({ status: 400 });
        expect(lock.isActive()).toBe(false);
        expect(mainFolderMove.runMainFolderMove).not.toHaveBeenCalled();
      });

      test('retry moves into the stored folder, not the default choice', async () => {
        mainFolderMove.runMainFolderMove.mockResolvedValueOnce({
          ...moved, moved: 1, failed: 1, failures: [{ name: 'Chan', reason: 'Retry in a minute.' }],
        });
        const first = await runner.start({ ...mainChange, target: 'Media' });
        await finished(first.runId);
        mainFolderMove.runMainFolderMove.mockClear();

        const second = await runner.retry(first.runId);
        await finished(second.runId);

        expect(mainFolderMove.runMainFolderMove).toHaveBeenCalledWith(expect.objectContaining({ target: 'Media', tvFolder: 'TV Shows' }));
      });

      test('a restart resumes it into the stored folder', async () => {
        Video.findAll.mockReset().mockResolvedValue([]);
        const row = await runStore.createRun({ kind: 'mainFolder', detail: { target: 'Media', tvFolder: 'TV Shows', servers: [] } });

        await runner.recover();

        expect(mainFolderMove.runMainFolderMove).toHaveBeenCalledWith(expect.objectContaining({ target: 'Media', tvFolder: 'TV Shows' }));
        expect(rowOf(row.id).status).toBe('completed');
      });
    });

    describe('without a TV shows folder', () => {
      const alone = { ...moved, tvFolderCreated: false, tvFolderError: null };

      beforeEach(() => {
        mainFolderMove.runMainFolderMove.mockResolvedValue(alone);
      });

      test.each([
        ['absent', undefined],
        ['null', null],
        ['empty', ''],
      ])('(%s) moves, stores the TV shows folder as null and completes', async (label, tvFolder) => {
        const { runId } = await runner.start({ kind: 'mainFolder', tvFolder });
        await finished(runId);

        expect(mainFolderMove.runMainFolderMove).toHaveBeenCalledWith(expect.objectContaining({ target: 'Videos', tvFolder: null }));
        const run = runStore.describeRun(rowOf(runId));
        expect(run).toEqual(expect.objectContaining({ status: 'completed', moved: 2, error: null }));
        expect(run.detail).toEqual(expect.objectContaining({ target: 'Videos', tvFolder: null, tvFolderCreated: false, tvFolderError: null }));
      });

      test('still holds the watch state and asks for the scans', async () => {
        const { runId } = await runner.start({ kind: 'mainFolder' });
        await waitFor(() => followUp.finishServers.mock.calls.length === 1);

        expect(watchStatusHolds.createHolds).toHaveBeenCalledWith({ runId, videoIds: [1, 2, 3] });
        expect(followUp.finishServers).toHaveBeenCalledWith(expect.objectContaining({
          youtubeIds: [id(1), id(2)], libraryFolders: ['', 'Videos'], scheduleRestores: expect.any(Function),
        }));
      });

      test('makes no library check before the files move, and stores no servers', async () => {
        const { runId } = await runner.start({ kind: 'mainFolder' });
        await finished(runId);
        await waitFor(() => followUp.finishServers.mock.calls.length === 1);

        expect(libraryCheck.check).not.toHaveBeenCalled();
        expect(runStore.detailOf(rowOf(runId))).not.toHaveProperty('servers');
        expect(watchStatusHolds.createHolds).toHaveBeenCalledWith({ runId, videoIds: [1, 2, 3] });
        expect(followUp.finishServers).toHaveBeenCalledWith(expect.objectContaining({ libraryFolders: ['', 'Videos'] }));
      });

      test('a retry and a resumed run without stored servers make no library check either', async () => {
        mainFolderMove.runMainFolderMove.mockResolvedValueOnce({
          ...alone, moved: 1, failed: 1, failures: [{ name: 'Chan', reason: 'Retry in a minute.' }],
        });
        const first = await runner.start({ kind: 'mainFolder' });
        await finished(first.runId);
        const second = await runner.retry(first.runId);
        await finished(second.runId);
        Video.findAll.mockReset().mockResolvedValue([]);
        const row = await runStore.createRun({ kind: 'mainFolder', detail: { target: 'Videos', tvFolder: null } });
        await runner.recover();

        expect(libraryCheck.check).not.toHaveBeenCalled();
        expect(rowOf(second.runId).status).toBe('completed');
        expect(runStore.detailOf(rowOf(second.runId))).not.toHaveProperty('servers');
        expect(rowOf(row.id).status).toBe('completed');
      });

      test('ends partial with a failure', async () => {
        mainFolderMove.runMainFolderMove.mockResolvedValue({
          ...alone, moved: 1, failed: 1, failures: [{ name: 'Chan', reason: 'Retry in a minute.' }],
        });

        const { runId } = await runner.start({ kind: 'mainFolder' });
        await finished(runId);

        expect(rowOf(runId).status).toBe('partial');
      });

      test('retry runs again without a TV shows folder', async () => {
        mainFolderMove.runMainFolderMove.mockResolvedValueOnce({
          ...alone, moved: 1, failed: 1, failures: [{ name: 'Chan', reason: 'Retry in a minute.' }],
        });
        const first = await runner.start({ kind: 'mainFolder', target: 'Media' });
        await finished(first.runId);
        mainFolderMove.runMainFolderMove.mockClear();

        const second = await runner.retry(first.runId);
        await finished(second.runId);

        expect(mainFolderMove.runMainFolderMove).toHaveBeenCalledWith(expect.objectContaining({ target: 'Media', tvFolder: null }));
        expect(rowOf(second.runId).status).toBe('completed');
      });

      test('a restart resumes it without a TV shows folder', async () => {
        Video.findAll.mockReset().mockResolvedValue([]);
        const row = await runStore.createRun({ kind: 'mainFolder', detail: { target: 'Videos', tvFolder: null, servers: [] } });

        await runner.recover();

        expect(mainFolderMove.runMainFolderMove).toHaveBeenCalledWith(expect.objectContaining({ target: 'Videos', tvFolder: null }));
        expect(rowOf(row.id).status).toBe('completed');
      });

      test('the summary carries the last main folder move with its TV shows folder as null', async () => {
        const { runId } = await runner.start({ kind: 'mainFolder' });
        await finished(runId);

        const { lastMainFolderRun } = await runner.summary();

        expect(lastMainFolderRun).toEqual(expect.objectContaining({ id: runId, status: 'completed' }));
        expect(lastMainFolderRun.detail.tvFolder).toBeNull();
      });
    });
  });

  describe('libraryEdits', () => {
    let run;
    let adapter;

    beforeEach(async () => {
      const row = await runStore.createRun({
        kind: 'mainFolder',
        detail: {
          target: 'Videos', tvFolder: 'TV Shows',
          servers: [{
            serverType: 'jellyfin', name: 'Jellyfin', downloadsPath: 'Q:\\Youtube_test',
            rootLibraries: [{ id: 'lib1', name: 'Youtarr', type: 'videos', location: 'Q:\\Youtube_test' }],
          }],
        },
      });
      run = runStore.describeRun(row);
      adapter = { serverType: 'jellyfin', listLibraries: jest.fn() };
      serverRegistry.getEnabledAdapters.mockReturnValue([adapter]);
    });

    const edit = (state) => [{
      serverType: 'jellyfin', serverName: 'Jellyfin', downloadsPath: 'Q:\\Youtube_test',
      libraryId: 'lib1', libraryName: 'Youtarr', location: 'Q:\\Youtube_test', state,
      videosFolders: ['Videos', 'Kids'],
    }];

    beforeEach(() => {
      subfolderModule.getAll.mockResolvedValue(['__Kids', '__TV', '__Videos']);
    });

    test('to do while the library still has the downloads folder', async () => {
      adapter.listLibraries.mockResolvedValue([{ id: 'lib1', name: 'Youtarr', type: 'videos', locations: ['q:/youtube_test'] }]);
      expect(await runner.libraryEdits(run)).toEqual(edit('todo'));
    });

    test('done once that location is gone from the library', async () => {
      adapter.listLibraries.mockResolvedValue([{ id: 'lib1', name: 'Youtarr', type: 'videos', locations: ['Q:\\Youtube_test\\__Videos'] }]);
      expect(await runner.libraryEdits(run)).toEqual(edit('done'));
    });

    test('unknown when the server cannot be read or is no longer connected', async () => {
      adapter.listLibraries.mockRejectedValue(new Error('down'));
      expect(await runner.libraryEdits(run)).toEqual(edit('unknown'));
      serverRegistry.getEnabledAdapters.mockReturnValue([]);
      expect(await runner.libraryEdits(run)).toEqual(edit('unknown'));
    });

    test('nothing for a main folder move without a TV shows folder, and no server read', async () => {
      const row = await runStore.createRun({ kind: 'mainFolder', detail: { ...run.detail, tvFolder: null } });

      expect(await runner.libraryEdits(runStore.describeRun(row))).toEqual([]);
      expect(adapter.listLibraries).not.toHaveBeenCalled();
      expect(subfolderModule.getAll).not.toHaveBeenCalled();
    });

    test('nothing for a channel run, and no folder read', async () => {
      expect(await runner.libraryEdits({ kind: 'channel', detail: {} })).toEqual([]);
      expect(subfolderModule.getAll).not.toHaveBeenCalled();
    });
  });

  describe('the units a main folder move has left', () => {
    test('each top-level folder once, each video saved directly in the downloads folder, present rows only', async () => {
      const rows = [
        { id: 1, removed: false, filePath: path.join(root, 'Chan A', 'v1.mp4'), audioFilePath: null },
        { id: 2, removed: false, filePath: path.join(root, 'Chan B', 'x', 'v2.mp4'), audioFilePath: null },
        { id: 3, removed: false, filePath: path.join(root, 'Chan B', 'v3.mp4'), audioFilePath: null },
        { id: 4, removed: false, filePath: path.join(root, 'v4.mp4'), audioFilePath: path.join(root, 'v4.mp3') },
        // Its video file in the downloads folder, its audio in a folder: two units.
        { id: 5, removed: false, filePath: path.join(root, 'v5.mp4'), audioFilePath: path.join(root, 'Audio', 'v5.mp3') },
        { id: 6, removed: true, filePath: path.join(root, 'Gone', 'v6.mp4'), audioFilePath: null },
      ];
      Video.findAll.mockImplementation(async ({ where }) => rows.filter((row) => row.removed === where.removed));

      expect(await require('../mainFolderRun').unitsLeftInMainFolder()).toBe(5);
    });
  });

  describe('recover', () => {
    async function interruptedRun() {
      channelRow.sub_folder = 'TV';
      return runStore.createRun({ kind: 'channel', scope: 'UC1', detail: { label: 'Chan', showFrom: null } });
    }

    test('does nothing more than one read when no move was interrupted', async () => {
      await runner.recover();
      expect(ReorganizeRun.findAll).toHaveBeenCalledTimes(1);
      expect(lock.isActive()).toBe(false);
      expect(libraryRootCheck.checkLibraryAvailable).not.toHaveBeenCalled();
    });

    test('a file check between the restart and the resume leaves the interrupted video as recorded, and the resume finishes it', async () => {
      // The restart came after video 39's media file reached its new place, before its row followed.
      const row = await interruptedRun();
      const stored = {
        id: 39, youtubeId: id(39), removed: false, fileSize: '10', audioFilePath: null, audioFileSize: null,
        filePath: path.join(root, 'Chan', `Video 39 [${id(39)}]`, `Video 39 [${id(39)}].mp4`),
      };
      channelPlan.scopeOf.mockResolvedValue([stored]);
      channelPlan.planChannel.mockResolvedValue(plan([item(39)]));
      const fileCheckModule = require('../../fileCheckModule');

      // Startup, before the server listens.
      await runner.guardInterrupted();
      // The open channel page refetches as soon as the server is back, before recover() runs.
      const check = await fileCheckModule.checkVideoFiles([stored]);

      expect(check.updates).toEqual([]);
      await runner.recover();
      expect(videoMover.moveVideo).toHaveBeenCalledWith(expect.objectContaining({ videoId: 39 }), expect.anything());
      expect(rowOf(row.id)).toEqual(expect.objectContaining({ status: 'completed', moved: 1, failed: 0 }));
    });

    test('resumes a running row without saving once nothing blocks it', async () => {
      jest.useFakeTimers();
      const row = await interruptedRun();
      deps.videosModule.isBackfillRunning.mockReturnValue(true);

      const recovering = runner.recover();
      await jest.advanceTimersByTimeAsync(5000);
      expect(videoMover.moveVideo).not.toHaveBeenCalled();
      deps.videosModule.isBackfillRunning.mockReturnValue(false);
      await jest.advanceTimersByTimeAsync(5000);
      await recovering;

      expect(deps.channelSettingsModule.updateChannelSettings).not.toHaveBeenCalled();
      expect(videoMover.moveVideo).toHaveBeenCalledTimes(3);
      expect(rowOf(row.id).status).toBe('completed');
      expect(lock.isActive()).toBe(false);
    });

    test('closes the row partial when downloads stay busy for 30 minutes', async () => {
      jest.useFakeTimers();
      const row = await interruptedRun();
      deps.jobModule.getInProgressJobId.mockReturnValue('3');
      deps.jobModule.getJob.mockReturnValue({ jobType: 'Manually Added Urls' });

      const recovering = runner.recover();
      await jest.advanceTimersByTimeAsync(30 * 60 * 1000 + 5000);
      await recovering;

      expect(rowOf(row.id)).toEqual(expect.objectContaining({ status: 'partial', error: INTERRUPTED }));
      expect(videoMover.moveVideo).not.toHaveBeenCalled();
      expect(lock.isActive()).toBe(false);
      expect(watchStatusHolds.releaseUnmovedHolds).toHaveBeenCalledWith({ runId: row.id, videoIds: [1, 2, 3] });
      expect((await runner.channelState('UC1')).unmoved).toEqual({ runId: row.id, moved: 0, failed: 3, status: 'partial' });
    });

    test('a row closed partial counts the videos the plan cannot move, and leaves their holds alone', async () => {
      jest.useFakeTimers();
      const row = await interruptedRun();
      channelPlan.planChannel.mockResolvedValue({
        ...plan([item(1)]),
        problems: [{ videoId: 2, youtubeId: id(2), title: 'Video 2', problem: 'unreadable', detail: null }],
      });
      deps.jobModule.getInProgressJobId.mockReturnValue('3');
      deps.jobModule.getJob.mockReturnValue({ jobType: 'Manually Added Urls' });

      const recovering = runner.recover();
      await jest.advanceTimersByTimeAsync(30 * 60 * 1000 + 5000);
      await recovering;

      expect(rowOf(row.id)).toEqual(expect.objectContaining({ status: 'partial', failed: 2 }));
      expect(watchStatusHolds.releaseUnmovedHolds).toHaveBeenCalledWith({ runId: row.id, videoIds: [1] });
    });

    test('a resumed run keeps the count of what moved before the restart', async () => {
      const row = await interruptedRun();
      await runStore.updateProgress(row, { total: 5, moved: 2, failed: 0 });

      await runner.recover();

      expect(rowOf(row.id)).toEqual(expect.objectContaining({ status: 'completed', total: 5, moved: 5 }));
    });

    test('a resumed retry keeps what the earlier runs of the move moved', async () => {
      channelRow.sub_folder = 'TV';
      const row = await runStore.createRun({ kind: 'channel', scope: 'UC1', detail: { label: 'Chan', showFrom: null, movedBefore: 4 } });

      await runner.recover();

      expect(runStore.detailOf(rowOf(row.id)).movedBefore).toBe(4);
    });

    test('a download queued while it waits stays queued behind the lock and does not hold the resume back', async () => {
      jest.useFakeTimers();
      const row = await interruptedRun();
      deps.jobModule.hasPendingDownloadJobs.mockReturnValue(true);

      const recovering = runner.recover();
      await jest.advanceTimersByTimeAsync(30 * 60 * 1000 + 5000);
      await recovering;

      expect(videoMover.moveVideo).toHaveBeenCalledTimes(3);
      expect(rowOf(row.id).status).toBe('completed');
    });

    test('reads the runs once at startup, and recover() reads nothing more', async () => {
      await runner.guardInterrupted();
      await runner.recover();

      expect(ReorganizeRun.findAll).toHaveBeenCalledTimes(1);
      expect(lock.isActive()).toBe(false);
    });

    test('holds the lock over the run\'s channel and videos from startup until it resumes, also while it waits', async () => {
      jest.useFakeTimers();
      const row = await interruptedRun();
      channelPlan.scopeOf.mockResolvedValue([4, 5].map((n) => ({ id: n, youtubeId: id(n) })));
      libraryRootCheck.checkLibraryAvailable.mockResolvedValue({ ok: false, reason: 'empty', path: root });
      const coverage = () => ({
        active: lock.getActive() && lock.getActive().runId,
        video: lock.coversAnyVideo({ ids: [4] }),
        channel: lock.coversChannel('UC1'),
        tasks: lock.runBlocker(),
      });
      const covered = {
        active: row.id, video: true, channel: true,
        tasks: { reason: 'moving-downloads', message: 'Waiting for the move of Chan to finish.' },
      };

      await runner.guardInterrupted();
      const beforeRecover = coverage();
      const recovering = runner.recover();
      await jest.advanceTimersByTimeAsync(10000);
      const whileWaiting = coverage();
      libraryRootCheck.checkLibraryAvailable.mockResolvedValue({ ok: true });
      await jest.advanceTimersByTimeAsync(5000);
      await recovering;

      expect(beforeRecover).toEqual(covered);
      expect(whileWaiting).toEqual(covered);
      expect(videoMover.moveVideo).toHaveBeenCalledTimes(3);
      expect(rowOf(row.id).status).toBe('completed');
      expect(lock.isActive()).toBe(false);
    });

    test('keeps the lock from one interrupted run to the next', async () => {
      await interruptedRun();
      const second = await runStore.createRun({ kind: 'mainFolder', detail: { target: 'Videos', tvFolder: 'TV Shows' } });
      const released = jest.fn();
      lock.on('released', released);
      let atSecond = null;
      mainFolderMove.runMainFolderMove.mockImplementation(async () => {
        atSecond = { released: released.mock.calls.length, runId: lock.getActive() && lock.getActive().runId };
        return { total: 1, moved: 1, failed: 0, failures: [], stays: [], tvFolderCreated: true, tvFolderError: null };
      });

      await runner.recover();

      expect(atSecond).toEqual({ released: 0, runId: second.id });
      expect(released).toHaveBeenCalledTimes(1);
      expect(lock.isActive()).toBe(false);
    });

    test('lets go of the startup lock when no recover() will follow (the database is unhealthy at listen)', async () => {
      const row = await interruptedRun();
      await runner.guardInterrupted();
      expect(lock.isActive()).toBe(true);

      runner.releaseGuard();

      expect(lock.isActive()).toBe(false);
      expect(rowOf(row.id).status).toBe('running');
    });

    test('covers everything from startup, and says why in the log, when the videos of the runs cannot be read', async () => {
      const row = await interruptedRun();
      const err = new Error('connect ECONNREFUSED');
      channelPlan.scopeOf.mockRejectedValue(err);

      await runner.guardInterrupted();

      expect(lock.coversEverything()).toBe(true);
      expect(require('../../../logger').warn).toHaveBeenCalledWith(
        { err, runIds: [row.id] }, expect.stringContaining('covers everything'),
      );
    });

    test('a startup read that fails holds nothing, and recover() reads again', async () => {
      ReorganizeRun.findAll.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));
      await expect(runner.guardInterrupted()).resolves.toBeUndefined();
      expect(lock.isActive()).toBe(false);
      const row = await interruptedRun();

      await runner.recover();

      expect(rowOf(row.id).status).toBe('completed');
    });

    test('a resumed run with nothing left still finishes the servers for what moved before the restart', async () => {
      const row = await interruptedRun();
      await runStore.mergeDetail(row, { from: { layout: 'videos', libraryFolder: '' }, to: { layout: 'tv', libraryFolder: 'TV' } });
      await runStore.updateProgress(row, { total: 3, moved: 3, failed: 0 });
      channelPlan.planChannel.mockResolvedValue(plan([]));
      channelPlan.scopeOf.mockResolvedValue([1, 2, 3].map((n) => ({
        id: n, youtubeId: id(n), filePath: path.join(root, '__TV', 'Chan', `v${n}.mp4`), audioFilePath: null,
      })));

      await runner.recover();

      expect(followUp.finishServers).toHaveBeenCalledWith(expect.objectContaining({
        youtubeIds: [id(1), id(2), id(3)], libraryFolders: expect.arrayContaining(['', 'TV']),
      }));
      expect(runStore.detailOf(rowOf(row.id)).scans).toEqual([{ serverType: 'jellyfin', ok: true, error: null }]);
    });

    test('a run it closes without resuming sends one final progress message', async () => {
      jest.useFakeTimers();
      const row = await interruptedRun();
      deps.jobModule.getInProgressJobId.mockReturnValue('3');
      deps.jobModule.getJob.mockReturnValue({ jobType: 'Manually Added Urls' });

      const recovering = runner.recover();
      await jest.advanceTimersByTimeAsync(30 * 60 * 1000 + 5000);
      await recovering;

      const finals = messageEmitter.emitMessage.mock.calls.filter(([, , , , payload]) => payload.runId === row.id);
      expect(finals).toEqual([['broadcast', null, 'reorganize', 'reorganizeProgress', {
        runId: row.id, kind: 'channel', scope: 'UC1', label: 'Chan', status: 'partial', total: 3, moved: 0, failed: 3,
      }]]);
    });

    test('a resumed run records where the servers list only the videos still to move', async () => {
      const row = await interruptedRun();
      channelPlan.planChannel.mockResolvedValue(plan([item(3)]));

      await runner.recover();

      expect(watchStatusHolds.createHolds).toHaveBeenCalledWith({ runId: row.id, videoIds: [3] });
      expect(watchStatusPushBack.recordServerPaths).toHaveBeenCalledTimes(1);
      expect(watchStatusPushBack.recordServerPaths).toHaveBeenCalledWith({ runId: row.id, videoIds: [3] });
    });

    test('resumes two interrupted runs one after the other', async () => {
      const first = await interruptedRun();
      const second = await runStore.createRun({ kind: 'mainFolder', detail: { target: 'Videos', tvFolder: 'TV Shows' } });
      mainFolderMove.runMainFolderMove.mockResolvedValue({
        total: 1, moved: 1, failed: 0, failures: [], stays: [], tvFolderCreated: true, tvFolderError: null,
      });

      await runner.recover();

      expect(rowOf(first.id).status).toBe('completed');
      expect(rowOf(second.id).status).toBe('completed');
      expect(videoMover.moveVideo.mock.invocationCallOrder[2]).toBeLessThan(order(mainFolderMove.runMainFolderMove));
    });

    test('two interrupted runs share one 30 minute wait', async () => {
      jest.useFakeTimers();
      const first = await interruptedRun();
      const second = await interruptedRun();
      deps.videosModule.isBackfillRunning.mockReturnValue(true);

      const recovering = runner.recover();
      await jest.advanceTimersByTimeAsync(30 * 60 * 1000 + 5000);
      await recovering;

      expect(rowOf(first.id)).toEqual(expect.objectContaining({ status: 'partial', error: INTERRUPTED }));
      expect(rowOf(second.id)).toEqual(expect.objectContaining({ status: 'partial', error: INTERRUPTED }));
    });

    test('a run whose channel is gone is closed failed and its holds are released', async () => {
      const row = await interruptedRun();
      Channel.findOne.mockResolvedValue(null);
      channelPlan.scopeOf.mockResolvedValue([{ id: 4, youtubeId: id(4), filePath: path.join(root, 'Chan', 'a.mp4'), audioFilePath: null }]);

      await runner.recover();

      expect(rowOf(row.id)).toEqual(expect.objectContaining({ status: 'failed', error: 'Channel not found', failed: 1 }));
      expect(watchStatusHolds.releaseUnmovedHolds).toHaveBeenCalledWith({ runId: row.id, videoIds: [4] });
      expect(videoMover.moveVideo).not.toHaveBeenCalled();
      expect(lock.isActive()).toBe(false);
    });
  });

  // A stop between a folder's rename into the Videos folder and its rows'
  // rewrite: the rows name the old place, and the downloads folder check reads
  // most videos as gone (B5).
  describe('a main folder move stopped before its rows followed its folder', () => {
    const LIBRARY = 'The downloads folder looks unavailable right now. Nothing can be moved until it is back.';
    const oldPlace = () => path.join(root, 'Chan A');
    const newPlace = () => path.join(root, '__Videos', 'Chan A');
    const done = { total: 1, moved: 1, failed: 0, failures: [], stays: [], tvFolderCreated: true, tvFolderError: null };
    let rows;
    let repairedUnderLock;
    // An unmounted share: the downloads folder reads as empty.
    let shareDown;

    // The real check caches the probe's answer until forgetStoredFilesProbe.
    function staleRows(ids = [1, 2, 3]) {
      rows = ids.map((n) => ({
        id: n, youtubeId: id(n), removed: false, filePath: path.join(oldPlace(), `a${n} [${id(n)}].mp4`), audioFilePath: null,
      }));
      shareDown = false;
      let cached = null;
      libraryRootCheck.checkLibraryAvailable.mockImplementation(async () => {
        if (shareDown) return { ok: false, reason: 'empty', path: root };
        if (!cached) {
          const stale = rows.some((row) => row.filePath.startsWith(oldPlace() + path.sep));
          cached = stale ? { ok: false, reason: 'not-found', path: root } : { ok: true };
        }
        return cached;
      });
      libraryRootCheck.forgetStoredFilesProbe.mockImplementation(() => {
        cached = null;
      });
      Video.findAll.mockReset().mockImplementation(async ({ where, attributes }) => {
        const inMainFolder = (row) => !row.filePath.startsWith(path.join(root, '__'));
        if (where && Array.isArray(where.id)) {
          const byId = rows.filter((row) => where.id.includes(row.id));
          // The revival's question: which of these are still in the main folder.
          return where[require('sequelize').Op.or] ? byId.filter(inMainFolder) : byId;
        }
        // movedByMainFolderMove: the present videos in the target.
        if (attributes.length === 1) return rows.filter((row) => row.filePath.startsWith(path.join(root, '__Videos') + path.sep));
        return rows.filter((row) => !row.filePath.startsWith(path.join(root, '__')));
      });
    }

    const nothingToMove = { ...done, total: 0, moved: 0 };
    const followedUp = () => expect(followUp.finishServers).toHaveBeenCalledWith(expect.objectContaining({
      youtubeIds: expect.arrayContaining([id(1), id(2), id(3)]), libraryFolders: expect.arrayContaining(['', 'Videos']),
    }));

    // The files of these videos are at the folder's destination: the target,
    // or for `joinedIds` a folder that joined __Kids.
    function repairs(ids, joinedIds = []) {
      repairedUnderLock = null;
      mainFolderMove.repairInterruptedMove.mockImplementation(async (target, into = []) => {
        repairedUnderLock = lock.coversEverything();
        rows = rows.map((row) => {
          if (!ids.includes(row.id) || !row.filePath.startsWith(oldPlace() + path.sep)) return row;
          const joined = joinedIds.includes(row.id);
          into.push({ id: row.id, youtubeId: row.youtubeId, libraryFolder: joined ? 'Kids' : 'Videos' });
          const place = joined ? path.join(root, '__Kids', 'Chan A') : newPlace();
          return { ...row, filePath: row.filePath.replace(oldPlace(), place) };
        });
        return into;
      });
    }

    const mainFolderRun = () => runStore.createRun({
      kind: 'mainFolder', detail: { target: 'Videos', tvFolder: 'TV Shows', servers: [] },
    });

    async function failedMainFolderRun() {
      const row = await mainFolderRun();
      await runStore.finishRun(row, { status: 'failed', error: STOPPED });
      return row;
    }

    async function recoverFor(ms = 30 * 60 * 1000 + 5000) {
      jest.useFakeTimers();
      const recovering = runner.recover();
      await jest.advanceTimersByTimeAsync(ms);
      await recovering;
    }

    beforeEach(() => {
      mainFolderMove.runMainFolderMove.mockResolvedValue(done);
    });

    test('recovery repairs the rows under the lock first, so the check passes and the run resumes', async () => {
      staleRows();
      repairs([1, 2, 3]);
      const row = await mainFolderRun();

      await recoverFor();

      expect(mainFolderMove.repairInterruptedMove).toHaveBeenCalledWith('Videos', expect.any(Array));
      expect(repairedUnderLock).toBe(true);
      expect(order(mainFolderMove.repairInterruptedMove)).toBeLessThan(order(libraryRootCheck.forgetStoredFilesProbe));
      expect(mainFolderMove.runMainFolderMove).toHaveBeenCalledTimes(1);
      expect(rowOf(row.id).status).toBe('completed');
      expect(lock.isActive()).toBe(false);
    });

    test('a library that is really unavailable changes nothing, and recovery still waits and closes the run', async () => {
      staleRows();
      const row = await mainFolderRun();

      await recoverFor();

      expect(mainFolderMove.repairInterruptedMove).toHaveBeenCalledTimes(1);
      expect(mainFolderMove.runMainFolderMove).not.toHaveBeenCalled();
      expect(rowOf(row.id)).toEqual(expect.objectContaining({ status: 'partial', error: INTERRUPTED }));
      expect(watchStatusHolds.releaseUnmovedHolds).toHaveBeenCalledWith({ runId: row.id, videoIds: [1, 2, 3] });
      expect(lock.isActive()).toBe(false);
    });

    test('a run closed while another task blocks keeps the holds of the videos whose rows were repaired', async () => {
      staleRows();
      repairs([1, 2]);
      deps.videosModule.isBackfillRunning.mockReturnValue(true);
      const row = await mainFolderRun();

      await recoverFor();

      expect(rowOf(row.id)).toEqual(expect.objectContaining({ status: 'partial', error: INTERRUPTED }));
      expect(watchStatusHolds.releaseUnmovedHolds).toHaveBeenCalledWith({ runId: row.id, videoIds: [3] });
    });

    test('a repair that throws is logged with the run, and the check decides as before', async () => {
      staleRows();
      const err = new Error('connect ECONNREFUSED');
      mainFolderMove.repairInterruptedMove.mockRejectedValue(err);
      const row = await mainFolderRun();

      await recoverFor();

      expect(require('../../../logger').warn).toHaveBeenCalledWith(
        { err, runId: row.id }, expect.stringContaining('stored paths'),
      );
      expect(mainFolderMove.runMainFolderMove).not.toHaveBeenCalled();
      expect(rowOf(row.id)).toEqual(expect.objectContaining({ status: 'partial', error: INTERRUPTED }));
      expect(lock.isActive()).toBe(false);
    });

    test('a passing check repairs nothing before the resume', async () => {
      const row = await mainFolderRun();

      await runner.recover();

      // Only the run's own first step repairs, once; no repair before the check.
      expect(mainFolderMove.repairInterruptedMove).toHaveBeenCalledTimes(1);
      expect(libraryRootCheck.forgetStoredFilesProbe).not.toHaveBeenCalled();
      expect(rowOf(row.id).status).toBe('completed');
    });

    test('Retry of the failed run repairs the rows under the lock and is not refused', async () => {
      staleRows();
      repairs([1, 2, 3]);
      const prior = await failedMainFolderRun();

      const { runId } = await runner.retry(prior.id);
      await finished(runId);

      expect(repairedUnderLock).toBe(true);
      expect(mainFolderMove.runMainFolderMove).toHaveBeenCalledTimes(1);
      expect(rowOf(runId).status).toBe('completed');
    });

    test('Retry over a library that is really unavailable is still refused and frees the lock', async () => {
      staleRows();
      const prior = await failedMainFolderRun();

      await expect(runner.retry(prior.id)).rejects.toMatchObject({ status: 409, code: 'library-unavailable', message: LIBRARY });

      expect(mainFolderMove.repairInterruptedMove).toHaveBeenCalledTimes(1);
      expect(mainFolderMove.runMainFolderMove).not.toHaveBeenCalled();
      expect(lock.isActive()).toBe(false);
    });

    test('Retry refused for another reason repairs nothing', async () => {
      staleRows();
      repairs([1, 2, 3]);
      deps.videosModule.isBackfillRunning.mockReturnValue(true);
      const prior = await failedMainFolderRun();

      await expect(runner.retry(prior.id)).rejects.toMatchObject({ status: 409, code: 'task-running' });

      expect(mainFolderMove.repairInterruptedMove).not.toHaveBeenCalled();
      expect(lock.isActive()).toBe(false);
    });

    test('a channel run never repairs main folder rows, in recovery or on Retry', async () => {
      libraryRootCheck.checkLibraryAvailable.mockResolvedValue({ ok: false, reason: 'not-found', path: root });
      channelRow.sub_folder = 'TV';
      const row = await runStore.createRun({ kind: 'channel', scope: 'UC1', detail: { label: 'Chan', showFrom: null } });

      await recoverFor();
      await expect(runner.retry(row.id)).rejects.toMatchObject({ status: 409, code: 'library-unavailable' });

      expect(rowOf(row.id).status).toBe('partial');
      expect(mainFolderMove.repairInterruptedMove).not.toHaveBeenCalled();
    });

    test('a title show run never repairs main folder rows on Retry', async () => {
      libraryRootCheck.checkLibraryAvailable.mockResolvedValue({ ok: false, reason: 'not-found', path: root });
      const row = await runStore.createRun({ kind: 'titleShows', scope: 'UC1', detail: { label: 'Chan' } });
      await runStore.finishRun(row, { status: 'failed', error: STOPPED });

      await expect(runner.retry(row.id)).rejects.toMatchObject({ status: 409, code: 'library-unavailable' });

      expect(mainFolderMove.repairInterruptedMove).not.toHaveBeenCalled();
    });

    // The repair stats files with no time limit: only a check whose file reads
    // came back (not-found) lets it run, never an empty, unreadable or hung share.
    test.each([
      ['empty', () => libraryRootCheck.checkLibraryAvailable.mockResolvedValue({ ok: false, reason: 'empty', path: root })],
      ['subfolder-empty', () => libraryRootCheck.checkLibraryAvailable.mockResolvedValue({
        ok: false, reason: 'subfolder-empty', path: path.join(root, '__Videos'),
      })],
      ['a check that rejects', () => libraryRootCheck.checkLibraryAvailable.mockRejectedValue(new Error('EIO'))],
    ])('recovery with a check answering %s never repairs and closes the run as before', async (label, arrange) => {
      arrange();
      const row = await mainFolderRun();

      await recoverFor();

      expect(mainFolderMove.repairInterruptedMove).not.toHaveBeenCalled();
      expect(rowOf(row.id)).toEqual(expect.objectContaining({ status: 'partial', error: INTERRUPTED }));
      expect(lock.isActive()).toBe(false);
    });

    test('recovery that repaired every row before the check, with nothing left to move, still asks for the scans and restores', async () => {
      staleRows();
      repairs([1, 2, 3]);
      mainFolderMove.runMainFolderMove.mockResolvedValue(nothingToMove);
      const row = await mainFolderRun();

      await recoverFor();

      expect(rowOf(row.id).status).toBe('completed');
      followedUp();
    });

    test('Retry that repaired every row before the check, with nothing left to move, still asks for the scans and restores', async () => {
      staleRows();
      repairs([1, 2, 3]);
      mainFolderMove.runMainFolderMove.mockResolvedValue(nothingToMove);
      const prior = await failedMainFolderRun();

      const { runId } = await runner.retry(prior.id);
      await finished(runId);

      expect(rowOf(runId).status).toBe('completed');
      followedUp();
    });

    test('a resumed run that repaired nothing and moved nothing asks for no scan, as before', async () => {
      Video.findAll.mockReset().mockResolvedValue([]);
      mainFolderMove.runMainFolderMove.mockResolvedValue(nothingToMove);
      const row = await mainFolderRun();

      await runner.recover();

      expect(rowOf(row.id).status).toBe('completed');
      expect(followUp.finishServers).not.toHaveBeenCalled();
    });

    test('a repair that rewrote rows and then threw still makes the check read them again', async () => {
      staleRows();
      // The repair before the check throws; the run's own first step then finds nothing left.
      mainFolderMove.repairInterruptedMove.mockImplementationOnce(async (target, into) => {
        rows = rows.map((row) => ({ ...row, filePath: row.filePath.replace(oldPlace(), newPlace()) }));
        into.push(...rows.map((row) => ({ id: row.id, youtubeId: row.youtubeId, libraryFolder: 'Videos' })));
        throw new Error('connect ECONNREFUSED');
      });
      const row = await mainFolderRun();

      await recoverFor();

      expect(libraryRootCheck.forgetStoredFilesProbe).toHaveBeenCalledTimes(1);
      expect(rowOf(row.id).status).toBe('completed');
      followedUp();
    });

    test('a share that comes back during the wait is repaired then, once, and the run resumes', async () => {
      staleRows();
      repairs([1, 2, 3]);
      shareDown = true;
      const row = await mainFolderRun();

      jest.useFakeTimers();
      const recovering = runner.recover();
      await jest.advanceTimersByTimeAsync(10000);
      expect(mainFolderMove.repairInterruptedMove).not.toHaveBeenCalled();
      shareDown = false;
      await jest.advanceTimersByTimeAsync(30 * 60 * 1000);
      await recovering;

      // One repair before the check (the run's own first step finds nothing left).
      expect(libraryRootCheck.forgetStoredFilesProbe).toHaveBeenCalledTimes(1);
      expect(repairedUnderLock).toBe(true);
      expect(rowOf(row.id).status).toBe('completed');
    });

    test('a share that comes back with its files still missing is tried once during the wait, never in a loop', async () => {
      staleRows();
      shareDown = true;
      const row = await mainFolderRun();

      jest.useFakeTimers();
      const recovering = runner.recover();
      await jest.advanceTimersByTimeAsync(10000);
      shareDown = false;
      await jest.advanceTimersByTimeAsync(30 * 60 * 1000);
      await recovering;

      expect(mainFolderMove.repairInterruptedMove).toHaveBeenCalledTimes(1);
      expect(rowOf(row.id)).toEqual(expect.objectContaining({ status: 'partial', error: INTERRUPTED }));
    });

    // Round 3: what the repair repaired reaches the holds, the follow-up and
    // the next Retry.
    describe('what the repair repaired', () => {
      const allFollowedUp = () => expect(followUp.finishServers).toHaveBeenCalledWith(expect.objectContaining({
        youtubeIds: expect.arrayContaining([id(1), id(2), id(3)]), libraryFolders: expect.arrayContaining(['Videos', 'Kids']),
      }));

      // takeOverHolds asks its chooser about every video the prior run has a
      // pending hold of; `revived` records whom it chose, per call.
      let revived;
      beforeEach(() => {
        revived = [];
        watchStatusHolds.takeOverHolds.mockImplementation(async ({ fromRunId, runId, chooseVideos }) => {
          const chosen = await chooseVideos(rows.map((row) => row.id));
          revived.push({ fromRunId, runId, chosen });
          return chosen.length;
        });
      });
      const heldIds = (mock) => mock.mock.calls.flatMap(([{ videoIds }]) => videoIds);

      test('Retry takes over the failed run\'s pending holds of the repaired videos', async () => {
        staleRows();
        repairs([1, 2, 3]);
        const prior = await failedMainFolderRun();

        const { runId } = await runner.retry(prior.id);
        await finished(runId);

        expect(revived).toEqual([{ fromRunId: prior.id, runId, chosen: [1, 2, 3] }]);
      });

      // One stale folder among many: the check passes, so no repair before
      // it; the run's own first step repairs the rows before its holds are read.
      test('a Retry whose check passes: repaired rows are not re-held or re-recorded, and their pending holds are taken over', async () => {
        staleRows([1, 2, 3, 4]);
        libraryRootCheck.checkLibraryAvailable.mockResolvedValue({ ok: true });
        repairs([1, 2, 3]);
        const prior = await failedMainFolderRun();

        const { runId } = await runner.retry(prior.id);
        await finished(runId);

        expect(heldIds(watchStatusHolds.createHolds)).toEqual([4]);
        expect(heldIds(watchStatusPushBack.recordServerPaths)).toEqual([4]);
        // Video 4 is still in the main folder: its hold stays as it is.
        expect(revived).toEqual([{ fromRunId: prior.id, runId, chosen: [1, 2, 3] }]);
      });

      test('rows a rescan repointed before the Retry have their pending holds taken over all the same', async () => {
        staleRows();
        rows = rows.map((row) => ({ ...row, filePath: row.filePath.replace(oldPlace(), newPlace()) }));
        libraryRootCheck.checkLibraryAvailable.mockResolvedValue({ ok: true });
        const prior = await failedMainFolderRun();

        const { runId } = await runner.retry(prior.id);
        await finished(runId);

        expect(revived).toEqual([{ fromRunId: prior.id, runId, chosen: [1, 2, 3] }]);
      });

      test('a resumed run with stale rows does not re-hold or re-record them', async () => {
        staleRows([1, 2, 3, 4]);
        libraryRootCheck.checkLibraryAvailable.mockResolvedValue({ ok: true });
        repairs([1, 2, 3]);
        const row = await mainFolderRun();

        await runner.recover();

        expect(rowOf(row.id).status).toBe('completed');
        expect(heldIds(watchStatusHolds.createHolds)).toEqual([4]);
        expect(heldIds(watchStatusPushBack.recordServerPaths)).toEqual([4]);
        expect(watchStatusHolds.takeOverHolds).not.toHaveBeenCalled();
      });

      test('a first start and a channel run take over nothing', async () => {
        staleRows();
        libraryRootCheck.checkLibraryAvailable.mockResolvedValue({ ok: true });
        mainFolderMove.planMainFolderMove.mockResolvedValue({ target: 'Videos', directories: [], joins: [] });
        const first = await runner.start({ kind: 'mainFolder', tvFolder: 'TV Shows' });
        await finished(first.runId);
        const channel = await runner.start(tvChange);
        await finished(channel.runId);

        expect(watchStatusHolds.takeOverHolds).not.toHaveBeenCalled();
      });

      test('a recovery closed after its repair keeps what it repaired for the next Retry', async () => {
        staleRows();
        repairs([1, 2]);
        deps.videosModule.isBackfillRunning.mockReturnValue(true);
        const row = await mainFolderRun();

        await recoverFor();

        expect(rowOf(row.id).status).toBe('partial');
        expect(runStore.detailOf(rowOf(row.id)).repairedBefore).toEqual({
          videoIds: [1, 2], youtubeIds: [id(1), id(2)], libraryFolders: ['Videos'],
        });
      });

      test('a repair into the target and into a joined folder: recovery scans both and lists every repaired video', async () => {
        staleRows();
        repairs([1, 2, 3], [3]);
        mainFolderMove.runMainFolderMove.mockResolvedValue(nothingToMove);
        await mainFolderRun();

        await recoverFor();

        allFollowedUp();
      });

      test('a repair into the target and into a joined folder: Retry scans both and lists every repaired video', async () => {
        staleRows();
        repairs([1, 2, 3], [3]);
        mainFolderMove.runMainFolderMove.mockResolvedValue(nothingToMove);
        const prior = await failedMainFolderRun();

        const { runId } = await runner.retry(prior.id);
        await finished(runId);

        allFollowedUp();
      });

      test('a download starting while Retry takes the lock refuses it before any row changes', async () => {
        staleRows();
        repairs([1, 2, 3]);
        const check = libraryRootCheck.checkLibraryAvailable.getMockImplementation();
        libraryRootCheck.checkLibraryAvailable.mockImplementation(async (...args) => {
          deps.jobModule.getInProgressJobId.mockReturnValue('8');
          deps.jobModule.getJob.mockReturnValue({ jobType: 'Channel Downloads' });
          return check(...args);
        });
        const prior = await failedMainFolderRun();

        await expect(runner.retry(prior.id)).rejects.toMatchObject({ status: 409, code: 'download-running' });

        expect(mainFolderMove.repairInterruptedMove).not.toHaveBeenCalled();
        expect(rows.every((row) => row.filePath.startsWith(oldPlace()))).toBe(true);
        expect(lock.isActive()).toBe(false);
      });

      test('a Retry refused after its repair hands what it repaired to the next Retry, which takes the holds over', async () => {
        staleRows();
        repairs([1, 2, 3], [3]);
        mainFolderMove.runMainFolderMove.mockResolvedValue(nothingToMove);
        const prior = await failedMainFolderRun();
        // The Videos folder cannot be written: the write test refuses after the repair.
        fs.writeFileSync(path.join(root, '__Videos'), 'not a folder');

        await expect(runner.retry(prior.id)).rejects.toMatchObject({ status: 409, code: 'destination-unwritable' });
        // Refused: the failed run keeps its holds; nothing is taken over yet.
        expect(revived).toEqual([]);
        fs.rmSync(path.join(root, '__Videos'));

        const { runId } = await runner.retry(prior.id);
        await finished(runId);

        expect(libraryRootCheck.forgetStoredFilesProbe).toHaveBeenCalledTimes(1);
        allFollowedUp();
        expect(revived).toEqual([{ fromRunId: prior.id, runId, chosen: [1, 2, 3] }]);
        // Accepted: the old run no longer hands its repairs to another Retry.
        expect(runStore.detailOf(rowOf(prior.id)).repairedBefore).toBeNull();
      });

      test('a refused Retry of a large repair keeps 500 of each id and every folder, and the next Retry still scans them', async () => {
        const ids = Array.from({ length: 600 }, (unused, index) => index + 1);
        staleRows(ids);
        repairs(ids, [600]);
        mainFolderMove.runMainFolderMove.mockResolvedValue(nothingToMove);
        const prior = await failedMainFolderRun();
        fs.writeFileSync(path.join(root, '__Videos'), 'not a folder');

        await expect(runner.retry(prior.id)).rejects.toMatchObject({ status: 409, code: 'destination-unwritable' });
        const kept = runStore.detailOf(rowOf(prior.id)).repairedBefore;
        fs.rmSync(path.join(root, '__Videos'));
        const { runId } = await runner.retry(prior.id);
        await finished(runId);

        expect(kept.videoIds).toHaveLength(500);
        expect(kept.youtubeIds).toHaveLength(500);
        expect(kept.libraryFolders).toEqual(['Videos', 'Kids']);
        expect(followUp.finishServers).toHaveBeenCalledWith(expect.objectContaining({
          libraryFolders: expect.arrayContaining(['Videos', 'Kids']),
        }));
      });
    });

    // Round 3, wave 3: a run that stops, or a recovery that is closed, ends
    // the holds of rows still in the main folder except those whose files
    // verifiably moved (rowsAlreadyMoved): those holds stay pending.
    describe('the holds a stop or a close ends', () => {
      const released = () => watchStatusHolds.releaseUnmovedHolds.mock.calls.map(([call]) => call);

      beforeEach(() => {
        staleRows();
        libraryRootCheck.checkLibraryAvailable.mockResolvedValue({ ok: true });
        mainFolderMove.planMainFolderMove.mockResolvedValue({ target: 'Videos', directories: [], joins: [] });
      });

      test('a run that stops after a folder\'s rename keeps the holds of that folder\'s videos pending', async () => {
        mainFolderMove.runMainFolderMove.mockRejectedValue(new Error('EIO'));
        mainFolderMove.rowsAlreadyMoved.mockResolvedValue(new Set([1, 2]));

        const { runId } = await runner.start({ kind: 'mainFolder', tvFolder: 'TV Shows' });
        await finished(runId);

        expect(rowOf(runId).status).toBe('failed');
        expect(mainFolderMove.rowsAlreadyMoved).toHaveBeenCalledWith('Videos');
        expect(released()).toEqual([{ runId, videoIds: [3] }]);
      });

      test('a run that stops while the moved place cannot be read ends every left hold, as before', async () => {
        mainFolderMove.runMainFolderMove.mockRejectedValue(new Error('EIO'));
        mainFolderMove.rowsAlreadyMoved.mockRejectedValue(new Error('EIO'));

        const { runId } = await runner.start({ kind: 'mainFolder', tvFolder: 'TV Shows' });
        await finished(runId);

        expect(released()).toEqual([{ runId, videoIds: [1, 2, 3] }]);
      });

      test('a run that completes asks nothing more, and leaves the repair to its own first step', async () => {
        mainFolderMove.runMainFolderMove.mockResolvedValue(done);

        const { runId } = await runner.start({ kind: 'mainFolder', tvFolder: 'TV Shows' });
        await finished(runId);

        expect(mainFolderMove.rowsAlreadyMoved).not.toHaveBeenCalled();
        expect(mainFolderMove.runMainFolderMove).toHaveBeenCalledWith(expect.objectContaining({ repairFirst: false }));
      });

      test('a recovery closed while busy keeps the holds of videos whose folder moved pending', async () => {
        deps.videosModule.isBackfillRunning.mockReturnValue(true);
        mainFolderMove.rowsAlreadyMoved.mockResolvedValue(new Set([1, 2]));
        const row = await mainFolderRun();

        await recoverFor();

        expect(rowOf(row.id).status).toBe('partial');
        expect(released()).toEqual([{ runId: row.id, videoIds: [3] }]);
      });

      test('a recovery closed while the moved place cannot be read ends every left hold, as before', async () => {
        deps.videosModule.isBackfillRunning.mockReturnValue(true);
        mainFolderMove.rowsAlreadyMoved.mockRejectedValue(new Error('EIO'));
        const row = await mainFolderRun();

        await recoverFor();

        expect(released()).toEqual([{ runId: row.id, videoIds: [1, 2, 3] }]);
      });

      // A share that hangs: the read-only pass gets 5 minutes, then counts as doubt.
      const never = () => new Promise(() => {});
      const ROWS_MOVED_LIMIT_MS = 5 * 60 * 1000;

      test('a recovery closed while the moved place never answers is still closed and ends every left hold', async () => {
        jest.useFakeTimers();
        deps.videosModule.isBackfillRunning.mockReturnValue(true);
        mainFolderMove.rowsAlreadyMoved.mockImplementation(never);
        const row = await mainFolderRun();

        const recovering = runner.recover();
        await jest.advanceTimersByTimeAsync(30 * 60 * 1000 + ROWS_MOVED_LIMIT_MS + 10000);
        await recovering;

        expect(rowOf(row.id)).toEqual(expect.objectContaining({ status: 'partial', error: INTERRUPTED }));
        expect(lock.isActive()).toBe(false);
        expect(released()).toEqual([{ runId: row.id, videoIds: [1, 2, 3] }]);
      });

      test('a run that stops while the moved place never answers still ends, with its own error, and ends every left hold', async () => {
        jest.useFakeTimers();
        mainFolderMove.runMainFolderMove.mockRejectedValue(new Error('EIO'));
        mainFolderMove.rowsAlreadyMoved.mockImplementation(never);

        const { runId } = await runner.start({ kind: 'mainFolder', tvFolder: 'TV Shows' });
        await jest.advanceTimersByTimeAsync(ROWS_MOVED_LIMIT_MS + 10000);

        expect(rowOf(runId)).toEqual(expect.objectContaining({ status: 'failed', error: STOPPED }));
        expect(lock.isActive()).toBe(false);
        expect(released()).toEqual([{ runId, videoIds: [1, 2, 3] }]);
      });

      test('a moved place that answers within the limit keeps the moved videos\' holds', async () => {
        jest.useFakeTimers();
        mainFolderMove.runMainFolderMove.mockRejectedValue(new Error('EIO'));
        mainFolderMove.rowsAlreadyMoved.mockImplementation(() => new Promise((resolve) => {
          setTimeout(() => resolve(new Set([1, 2])), ROWS_MOVED_LIMIT_MS - 60000);
        }));

        const { runId } = await runner.start({ kind: 'mainFolder', tvFolder: 'TV Shows' });
        await jest.advanceTimersByTimeAsync(ROWS_MOVED_LIMIT_MS + 10000);

        expect(rowOf(runId).status).toBe('failed');
        expect(released()).toEqual([{ runId, videoIds: [3] }]);
      });

      // W1: run 1 stops after the rename, Retry run 2 stops in its own repair,
      // Retry run 3 (of run 2) completes: no step ends the moved videos' holds.
      test('holds of moved videos stay pending through a Retry that fails in its repair and one that completes', async () => {
        mainFolderMove.rowsAlreadyMoved.mockResolvedValue(new Set([1, 2, 3]));
        mainFolderMove.runMainFolderMove.mockRejectedValueOnce(new Error('EIO'));
        const first = await runner.start({ kind: 'mainFolder', tvFolder: 'TV Shows' });
        await finished(first.runId);
        mainFolderMove.repairInterruptedMove.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));
        const second = await runner.retry(first.runId);
        await finished(second.runId);
        repairs([1, 2, 3]);
        const third = await runner.retry(second.runId);
        await finished(third.runId);

        expect(rowOf(second.runId).status).toBe('failed');
        expect(rowOf(third.runId).status).toBe('completed');
        expect(released().flatMap(({ videoIds }) => videoIds)).toEqual([]);
        expect(watchStatusHolds.takeOverHolds).toHaveBeenCalledWith(expect.objectContaining({
          fromRunId: second.runId, runId: third.runId,
        }));
      });
    });
  });

  describe('reads', () => {
    test('getRun describes a run, or answers null', async () => {
      const row = await runStore.createRun({ kind: 'channel', scope: 'UC1', detail: { label: 'Chan' } });
      expect(await runner.getRun(row.id)).toEqual(expect.objectContaining({ id: row.id, label: 'Chan', status: 'running' }));
      expect(await runner.getRun(99)).toBeNull();
    });

    test('channelState and summary show the running move', async () => {
      let letMoveFinish;
      videoMover.moveVideo.mockImplementationOnce(() => new Promise((resolve) => { letMoveFinish = resolve; }));
      watchStatusHolds.restoreProgress.mockResolvedValue([{ serverType: 'jellyfin', held: 2, restored: 1, pending: 1, unchanged: 0 }]);
      const { runId } = await runner.start(tvChange);
      await waitFor(() => videoMover.moveVideo.mock.calls.length === 1);

      expect(await runner.channelState('UC1')).toEqual({ running: true, runId, unmoved: null });
      expect(await runner.channelState('UC9')).toEqual({ running: false, runId: null, unmoved: null });
      const summary = await runner.summary();
      expect(summary.activeRun).toEqual(expect.objectContaining({ id: runId, status: 'running' }));
      expect(summary.lastMainFolderRun).toBeNull();
      expect(summary.watchState).toEqual([{ serverType: 'jellyfin', held: 2, restored: 1, pending: 1, unchanged: 0 }]);
      expect(watchStatusHolds.restoreProgress).toHaveBeenCalledWith();

      letMoveFinish();
      await finished(runId);
      expect((await runner.summary()).activeRun).toBeNull();
    });

    test('summary names the last main folder move', async () => {
      const row = await runStore.createRun({ kind: 'mainFolder', detail: { target: 'Videos', tvFolder: 'TV Shows' } });
      await runStore.finishRun(row, { status: 'completed' });

      expect((await runner.summary()).lastMainFolderRun).toEqual(expect.objectContaining({ id: row.id, status: 'completed' }));
    });
  });
});
