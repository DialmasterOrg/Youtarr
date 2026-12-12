jest.mock('../../../models/channel', () => ({ findAll: jest.fn(), count: jest.fn() }));
jest.mock('../../../models/video', () => ({ count: jest.fn(), findAll: jest.fn() }));
jest.mock('../../../models/channelvideo', () => ({ findAll: jest.fn() }));
jest.mock('../../../models/videoclassification', () => ({ findAll: jest.fn() }));
jest.mock('../../../models/tvshow', () => ({ findAll: jest.fn() }));
jest.mock('../../../models/tvshowpattern', () => ({}));
jest.mock('../../../models/tvshowseason', () => ({}));
jest.mock('../../configModule', () => ({ getDefaultSubfolder: jest.fn(), directoryPath: '/data' }));
jest.mock('../libraryLayouts', () => ({
  tvFolderName: jest.fn(),
  tvFolderNames: jest.fn(),
  isTvFolder: jest.fn(),
  hasTvFolders: jest.fn(),
  layoutOf: jest.fn(),
}));
jest.mock('../showStore', () => ({
  findChannelShow: jest.fn(),
  createChannelShow: jest.fn(),
  relocateChannelShow: jest.fn(),
}));
jest.mock('../../filesystem/showFolderCleanup', () => ({ cleanupOrphanShowFolder: jest.fn().mockResolvedValue([]) }));
jest.mock('../mainFolder', () => ({ describeMainFolderUse: jest.fn() }));
jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

const path = require('path');

const MAIN_FOLDER_UNAVAILABLE_MESSAGE = 'The main folder is not available while TV shows folders exist.';
const TV_FOLDER_PER_CHANNEL_MESSAGE = 'TV shows folders are set per channel, in Channel Settings.';

describe('channelLayout', () => {
  let channelLayout;
  let Video;
  let VideoClassification;
  let configModule;
  let libraryLayouts;
  let showStore;
  let showFolderCleanup;
  let TvShow;
  let titleShowStore;
  const channel = { channel_id: 'UC1', title: 'Mark Rober', folder_name: 'Mark Rober', sub_folder: 'Kids', audio_format: null };

  const setTvFolders = (names) => {
    const byKey = new Map(names.map((name) => [name.toLowerCase(), name]));
    const lookup = (name) => byKey.get(String(name || '').trim().toLowerCase()) || null;
    libraryLayouts.tvFolderNames.mockReturnValue([...names].sort());
    libraryLayouts.hasTvFolders.mockReturnValue(names.length > 0);
    libraryLayouts.tvFolderName.mockImplementation(lookup);
    libraryLayouts.isTvFolder.mockImplementation((name) => lookup(name) !== null);
    libraryLayouts.layoutOf.mockImplementation((name) => (lookup(name) ? 'tv' : 'videos'));
  };

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    Video = require('../../../models/video');
    VideoClassification = require('../../../models/videoclassification');
    configModule = require('../../configModule');
    libraryLayouts = require('../libraryLayouts');
    showStore = require('../showStore');
    showFolderCleanup = require('../../filesystem/showFolderCleanup');
    TvShow = require('../../../models/tvshow');
    titleShowStore = require('../titleShowStore');
    channelLayout = require('../channelLayout');
    TvShow.findAll.mockResolvedValue([]);
    Video.count.mockResolvedValue(0);
    Video.findAll.mockResolvedValue([]);
    require('../../../models/channel').findAll.mockResolvedValue([]);
    require('../../../models/channel').count.mockResolvedValue(0);
    require('../../../models/channelvideo').findAll.mockResolvedValue([]);
    VideoClassification.findAll.mockResolvedValue([]);
    configModule.getDefaultSubfolder.mockReturnValue('Videos');
    setTvFolders(['TV Shows', 'Kids TV']);
    showStore.findChannelShow.mockResolvedValue(null);
  });

  test('exports the exact messages', () => {
    expect(channelLayout.MESSAGES).toEqual({
      mp3: 'TV shows are video-only. Change this channel\'s download type to Video Only first.',
      running: 'Wait for the current download to finish before switching this channel between Videos and TV show.',
      moveRequired: 'This channel has downloaded videos. Review the move to switch it.',
      moveRequiredWhenSubscribing: 'This channel has downloaded videos. Subscribe to it first, then switch it in Channel Settings > TV Show.',
    });
  });

  describe('checkChannelSettingsChange', () => {
    const check = (overrides) => channelLayout.checkChannelSettingsChange({ channel, ...overrides });
    const tvChannel = { ...channel, sub_folder: 'TV Shows' };
    const moveRequired = (subFolder, message = channelLayout.MESSAGES.moveRequired) => ({
      status: 409,
      code: 'REORGANIZE_REQUIRED',
      message,
      change: { kind: 'channel', channelId: 'UC1', subFolder },
    });

    test('allows a channel without downloads to move from Videos to a TV folder', async () => {
      await expect(check({ newSubFolder: 'TV Shows', isDownloadRunning: () => false })).resolves.toEqual({
        oldTvFolder: null, newTvFolder: 'TV Shows', involvesTv: true, folderChanged: true,
      });
    });

    test('asks for a move when a Videos channel with downloads switches to a TV folder', async () => {
      Video.count.mockResolvedValue(3);
      await expect(check({ newSubFolder: 'TV Shows' })).rejects.toMatchObject(moveRequired('TV Shows'));
    });

    test('asks for a move when a TV channel with downloads switches to a Videos folder', async () => {
      Video.count.mockResolvedValue(3);
      await expect(check({ channel: tvChannel, newSubFolder: 'Kids' })).rejects.toMatchObject(moveRequired('Kids'));
    });

    test('asks for a move when a TV channel with downloads switches to another TV folder', async () => {
      Video.count.mockResolvedValue(3);
      await expect(check({ channel: tvChannel, newSubFolder: 'Kids TV' })).rejects.toMatchObject(moveRequired('Kids TV'));
    });

    test('counts an owned episode classified to the channel as a download', async () => {
      Video.count.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
      VideoClassification.findAll.mockResolvedValue([{ youtube_id: 'abc' }]);
      await expect(check({ newSubFolder: 'TV Shows' })).rejects.toMatchObject(moveRequired('TV Shows'));
    });

    test('asks for a move when the channel\'s only downloads are older VEVO uploads it lists', async () => {
      const ChannelVideo = require('../../../models/channelvideo');
      ChannelVideo.findAll.mockImplementation(async ({ where }) => (where.channel_id
        ? [{ youtube_id: 'vevo1' }]
        : [{ youtube_id: 'vevo1', channel_id: 'UC1' }]));
      Video.findAll.mockImplementation(async ({ where }) => (where.youtubeId
        ? [{ id: 1, youtubeId: 'vevo1', channel_id: 'UCvevo', filePath: '/data/__Kids/Mark Rober/a [vevo1].mp4', audioFilePath: null }]
        : []));

      await expect(check({ newSubFolder: 'TV Shows' })).rejects.toMatchObject(moveRequired('TV Shows'));
    });

    test('tells the subscribe path to subscribe first', async () => {
      Video.count.mockResolvedValue(3);
      await expect(check({ newSubFolder: 'TV Shows', subscribing: true }))
        .rejects.toMatchObject(moveRequired('TV Shows', channelLayout.MESSAGES.moveRequiredWhenSubscribing));
    });

    test('lets the move itself save the folder of a channel with downloads', async () => {
      Video.count.mockResolvedValue(3);
      await expect(check({ newSubFolder: 'TV Shows', reorganizing: true })).resolves.toEqual({
        oldTvFolder: null, newTvFolder: 'TV Shows', involvesTv: true, folderChanged: true,
      });
      expect(Video.count).not.toHaveBeenCalled();
    });

    test('refuses a switch while a download runs', async () => {
      await expect(check({ newSubFolder: 'TV Shows', isDownloadRunning: () => true }))
        .rejects.toMatchObject({ status: 409, message: channelLayout.MESSAGES.running });
    });

    test('asks for a move before reporting a running download', async () => {
      Video.count.mockResolvedValue(3);
      await expect(check({ newSubFolder: 'TV Shows', isDownloadRunning: () => true }))
        .rejects.toMatchObject(moveRequired('TV Shows'));
    });

    test('leaves a move between Videos folders to the existing checks', async () => {
      Video.count.mockResolvedValue(3);
      await expect(check({ newSubFolder: 'Music', isDownloadRunning: () => true })).resolves.toEqual({
        oldTvFolder: null, newTvFolder: null, involvesTv: false, folderChanged: true,
      });
      expect(Video.count).not.toHaveBeenCalled();
    });

    test('guards nothing when a TV channel keeps its folder', async () => {
      Video.count.mockResolvedValue(3);
      await expect(check({ channel: tvChannel, isDownloadRunning: () => true })).resolves.toEqual({
        oldTvFolder: 'TV Shows', newTvFolder: 'TV Shows', involvesTv: true, folderChanged: false,
      });
    });

    test('treats a TV folder spelled in another case as the same folder', async () => {
      Video.count.mockResolvedValue(3);
      await expect(check({ channel: tvChannel, newSubFolder: 'tv shows' })).resolves.toMatchObject({
        newTvFolder: 'TV Shows', folderChanged: false,
      });
    });

    test('refuses an MP3 download type for a TV channel', async () => {
      await expect(check({ channel: tvChannel, newAudioFormat: 'mp3_only' }))
        .rejects.toMatchObject({ status: 400, message: channelLayout.MESSAGES.mp3 });
    });

    test('refuses moving an MP3 channel to a TV folder', async () => {
      await expect(check({ channel: { ...channel, audio_format: 'video_mp3' }, newSubFolder: 'TV Shows' }))
        .rejects.toMatchObject({ status: 400, message: channelLayout.MESSAGES.mp3 });
    });

    test('allows an MP3 download type together with leaving TV', async () => {
      await expect(check({ channel: tvChannel, newSubFolder: 'Kids', newAudioFormat: 'mp3_only' }))
        .resolves.toMatchObject({ newTvFolder: null, involvesTv: true });
    });

    test('never treats a sentinel as a TV folder', async () => {
      await expect(check({ newSubFolder: '##USE_GLOBAL_DEFAULT##', newAudioFormat: 'mp3_only' }))
        .resolves.toMatchObject({ newTvFolder: null, involvesTv: false });
    });

    test('changes nothing with no TV folders', async () => {
      setTvFolders([]);
      Video.count.mockResolvedValue(3);
      await expect(check({ newSubFolder: 'TV Shows', newAudioFormat: 'mp3_only', isDownloadRunning: () => true }))
        .resolves.toEqual({ oldTvFolder: null, newTvFolder: null, involvesTv: false, folderChanged: true });
      expect(Video.count).not.toHaveBeenCalled();
    });
  });

  describe('applyChannelFolderChange', () => {
    const toTv = { oldTvFolder: null, newTvFolder: 'TV Shows', involvesTv: true, folderChanged: true };
    const apply = (previousSubFolder, change) => channelLayout.applyChannelFolderChange({
      channel: { ...channel, sub_folder: 'TV Shows' }, previousSubFolder, change,
    });

    test('creates the show in the new TV folder and remembers the Videos folder it left', async () => {
      const created = { id: 7 };
      showStore.createChannelShow.mockResolvedValue(created);
      await expect(apply('Kids', toTv)).resolves.toBe(created);
      expect(showStore.createChannelShow).toHaveBeenCalledWith({
        channelId: 'UC1',
        name: 'Mark Rober',
        folderName: 'Mark Rober',
        libraryFolder: 'TV Shows',
        previousVideosFolder: 'Kids',
      });
    });

    test.each([null, ''])('remembers a main folder channel (sub_folder %p) as the main folder', async (previousSubFolder) => {
      await apply(previousSubFolder, toTv);
      expect(showStore.createChannelShow).toHaveBeenCalledWith(expect.objectContaining({ previousVideosFolder: '##ROOT##' }));
    });

    test('moves an existing show to the new TV folder', async () => {
      const show = { library_folder: 'Kids TV', folder_name: 'MR', update: jest.fn() };
      showStore.findChannelShow.mockResolvedValue(show);
      showStore.relocateChannelShow.mockResolvedValue(show);
      await expect(apply('Kids', toTv)).resolves.toBe(show);
      expect(showStore.relocateChannelShow).toHaveBeenCalledWith(show, 'TV Shows');
      expect(show.update).toHaveBeenCalledWith({ previous_videos_folder: 'Kids' });
      expect(showStore.createChannelShow).not.toHaveBeenCalled();
    });

    test('keeps an existing show that is already in the TV folder in place', async () => {
      const show = { library_folder: 'tv shows', folder_name: 'MR', update: jest.fn() };
      showStore.findChannelShow.mockResolvedValue(show);
      await apply('Kids', toTv);
      expect(showStore.relocateChannelShow).not.toHaveBeenCalled();
      expect(show.update).toHaveBeenCalledWith({ previous_videos_folder: 'Kids' });
    });

    test('keeps the remembered Videos folder when moving between TV folders', async () => {
      const show = { library_folder: 'Kids TV', folder_name: 'MR', update: jest.fn() };
      showStore.findChannelShow.mockResolvedValue(show);
      showStore.relocateChannelShow.mockResolvedValue(show);
      await apply('Kids TV', { oldTvFolder: 'Kids TV', newTvFolder: 'TV Shows', involvesTv: true, folderChanged: true });
      expect(showStore.relocateChannelShow).toHaveBeenCalledWith(show, 'TV Shows');
      expect(show.update).not.toHaveBeenCalled();
    });

    describe('leaving TV for a Videos folder', () => {
      const toVideos = { oldTvFolder: 'TV Shows', newTvFolder: null, involvesTv: true, folderChanged: true };

      test('keeps the show row and removes the show folder it leaves behind', async () => {
        showStore.findChannelShow.mockResolvedValue({ library_folder: 'TV Shows', folder_name: 'MR', update: jest.fn() });
        await expect(apply('TV Shows', toVideos)).resolves.toBeNull();
        expect(showFolderCleanup.cleanupOrphanShowFolder).toHaveBeenCalledWith(path.join('/data', '__TV Shows', 'MR'));
        expect(showStore.createChannelShow).not.toHaveBeenCalled();
        expect(showStore.relocateChannelShow).not.toHaveBeenCalled();
      });

      test('cleans nothing for a channel without a show', async () => {
        await apply('TV Shows', toVideos);
        expect(showFolderCleanup.cleanupOrphanShowFolder).not.toHaveBeenCalled();
      });
    });

    test('touches no show when the channel moves between Videos folders', async () => {
      const change = { oldTvFolder: null, newTvFolder: null, involvesTv: false, folderChanged: true };
      await expect(apply('Kids', change)).resolves.toBeNull();
      expect(showStore.findChannelShow).not.toHaveBeenCalled();
    });

    describe('the channel\'s title shows', () => {
      const tvToTv = { oldTvFolder: 'Kids TV', newTvFolder: 'TV Shows', involvesTv: true, folderChanged: true };
      const titleShowQuery = { where: { channel_id: 'UC1', kind: 'title' } };
      const showIn = (libraryFolder) => ({ library_folder: libraryFolder, folder_name: 'MR', update: jest.fn() });

      test('follow the channel to another TV shows folder, after its own show moved', async () => {
        const show = showIn('Kids TV');
        showStore.findChannelShow.mockResolvedValue(show);
        showStore.relocateChannelShow.mockResolvedValue(show);
        const follow = jest.spyOn(titleShowStore, 'followChannel').mockResolvedValue([]);
        await expect(apply('Kids TV', tvToTv)).resolves.toBe(show);
        expect(follow).toHaveBeenCalledWith({ channelId: 'UC1', libraryFolder: 'TV Shows' });
        expect(follow.mock.invocationCallOrder[0]).toBeGreaterThan(showStore.relocateChannelShow.mock.invocationCallOrder[0]);
      });

      test('follow a channel show brought back in the new folder when the channel has active shows', async () => {
        TvShow.findAll.mockResolvedValueOnce([{ channel_id: 'UC1' }]);
        await titleShowStore.loadChannelsWithShows();
        const created = { id: 7 };
        showStore.createChannelShow.mockResolvedValue(created);
        const follow = jest.spyOn(titleShowStore, 'followChannel').mockResolvedValue([]);
        await expect(apply('Kids', toTv)).resolves.toBe(created);
        expect(follow).toHaveBeenCalledWith({ channelId: 'UC1', libraryFolder: 'TV Shows' });
      });

      test('cost no query for a new TV channel without shows', async () => {
        showStore.createChannelShow.mockResolvedValue({ id: 7 });
        await apply('Kids', toTv);
        expect(TvShow.findAll).not.toHaveBeenCalled();
      });

      test('cost one query, and write nothing, when a channel without shows changes TV shows folder', async () => {
        const show = showIn('Kids TV');
        showStore.findChannelShow.mockResolvedValue(show);
        showStore.relocateChannelShow.mockResolvedValue(show);
        await apply('Kids TV', tvToTv);
        expect(TvShow.findAll).toHaveBeenCalledTimes(1);
        expect(TvShow.findAll).toHaveBeenCalledWith(expect.objectContaining(titleShowQuery));
      });

      test('are checked when the channel returns to the TV shows folder its show rests in', async () => {
        showStore.findChannelShow.mockResolvedValue(showIn('TV Shows'));
        const follow = jest.spyOn(titleShowStore, 'followChannel').mockResolvedValue([]);
        await apply('Kids', toTv);
        expect(follow).toHaveBeenCalledWith({ channelId: 'UC1', libraryFolder: 'TV Shows' });
      });

      test('stay where they are when the channel leaves TV', async () => {
        showStore.findChannelShow.mockResolvedValue(showIn('TV Shows'));
        await apply('TV Shows', { oldTvFolder: 'TV Shows', newTvFolder: null, involvesTv: true, folderChanged: true });
        expect(TvShow.findAll).not.toHaveBeenCalled();
      });

      test('that cannot follow fail the change, so the save rolls the folder back', async () => {
        const show = showIn('Kids TV');
        showStore.findChannelShow.mockResolvedValue(show);
        showStore.relocateChannelShow.mockResolvedValue(show);
        jest.spyOn(titleShowStore, 'followChannel').mockRejectedValue(new Error('locked'));
        await expect(apply('Kids TV', tvToTv)).rejects.toThrow('locked');
      });
    });
  });

  describe('resolveLayoutTarget', () => {
    const tvChannel = { ...channel, sub_folder: 'TV Shows' };
    const target = (layout, folder) => channelLayout.resolveLayoutTarget({ channel, layout, folder });
    const leaveTv = (folder) => channelLayout.resolveLayoutTarget({ channel: tvChannel, layout: 'videos', folder });

    describe('asking for the layout the channel already has, with no folder', () => {
      test('keeps a Videos channel in its own folder', async () => {
        showStore.findChannelShow.mockResolvedValue({ previous_videos_folder: 'Music' });

        await expect(target('videos')).resolves.toBe('Kids');
        expect(showStore.findChannelShow).not.toHaveBeenCalled();
        expect(configModule.getDefaultSubfolder).not.toHaveBeenCalled();
      });

      test('keeps a Videos channel in the main folder as null', async () => {
        await expect(channelLayout.resolveLayoutTarget({ channel: { ...channel, sub_folder: null }, layout: 'videos' }))
          .resolves.toBeNull();
        expect(showStore.findChannelShow).not.toHaveBeenCalled();
      });

      test('keeps a Videos channel in its own folder on an install with no TV folders', async () => {
        setTvFolders([]);
        await expect(target('videos', null)).resolves.toBe('Kids');
      });

      test('keeps a TV channel in its own TV folder while several exist', async () => {
        await expect(channelLayout.resolveLayoutTarget({ channel: tvChannel, layout: 'tv' })).resolves.toBe('TV Shows');
      });
    });

    test('uses a chosen TV folder, in its registered spelling', async () => {
      await expect(target('tv', 'Kids TV')).resolves.toBe('Kids TV');
      await expect(target('tv', ' kids tv ')).resolves.toBe('Kids TV');
    });

    test('refuses a chosen folder that is not a TV folder', async () => {
      await expect(target('tv', 'Kids')).rejects.toMatchObject({ status: 400, message: '__Kids is not a TV shows folder.' });
    });

    test('uses the only TV folder when none is chosen', async () => {
      setTvFolders(['TV Shows']);
      await expect(target('tv')).resolves.toBe('TV Shows');
    });

    test('asks for a choice when there are several TV folders', async () => {
      await expect(target('tv')).rejects.toMatchObject({ status: 400, message: 'Choose a TV shows folder.' });
    });

    test('asks for a TV folder to be created when there is none', async () => {
      setTvFolders([]);
      await expect(target('tv')).rejects.toMatchObject({ status: 400, message: 'Create a TV shows folder first.' });
    });

    test('uses a chosen Videos folder', async () => {
      await expect(target('videos', 'Music')).resolves.toBe('Music');
    });

    test('refuses a chosen TV folder for Videos', async () => {
      await expect(target('videos', 'TV Shows'))
        .rejects.toMatchObject({ status: 400, message: TV_FOLDER_PER_CHANNEL_MESSAGE });
    });

    test('refuses the main folder for Videos while TV folders exist', async () => {
      await expect(target('videos', '')).rejects.toMatchObject({ status: 400, message: MAIN_FOLDER_UNAVAILABLE_MESSAGE });
    });

    test.each(['../x', 'a/b', 'playlists'])('refuses an invalid Videos folder name %p', async (folder) => {
      await expect(target('videos', folder)).rejects.toMatchObject({ status: 400 });
    });

    test('refuses an invalid Videos folder name with the folder validator message', async () => {
      await expect(target('videos', '../x')).rejects.toMatchObject({
        status: 400,
        message: 'Subfolder name can only contain letters, numbers, spaces, hyphens, and underscores',
      });
    });

    test('returns to the Videos folder the channel left for TV', async () => {
      showStore.findChannelShow.mockResolvedValue({ previous_videos_folder: 'Music' });
      await expect(leaveTv()).resolves.toBe('Music');
    });

    test('uses the default folder when the channel left the main folder for TV', async () => {
      showStore.findChannelShow.mockResolvedValue({ previous_videos_folder: '##ROOT##' });
      await expect(leaveTv()).resolves.toBe('##USE_GLOBAL_DEFAULT##');
    });

    test('uses the default folder when the folder the channel left is now a TV folder', async () => {
      showStore.findChannelShow.mockResolvedValue({ previous_videos_folder: 'Kids TV' });
      await expect(leaveTv()).resolves.toBe('##USE_GLOBAL_DEFAULT##');
    });

    test('uses the default folder for a channel without a show', async () => {
      await expect(leaveTv()).resolves.toBe('##USE_GLOBAL_DEFAULT##');
    });

    test('asks for a Videos folder when the default folder is the main folder', async () => {
      configModule.getDefaultSubfolder.mockReturnValue(null);
      showStore.findChannelShow.mockResolvedValue({ previous_videos_folder: '##ROOT##' });
      await expect(leaveTv()).rejects.toMatchObject({ status: 400, message: 'Choose a Videos folder.' });
    });

    test('rejects an unknown layout', async () => {
      await expect(target('shows')).rejects.toMatchObject({ status: 400, message: 'layout must be "videos" or "tv"' });
    });
  });

  describe('getChannelTvState', () => {
    test('describes a TV channel with its show folder', async () => {
      showStore.findChannelShow.mockResolvedValue({ name: 'Mark Rober', folder_name: 'MR', library_folder: 'TV Shows' });
      const state = await channelLayout.getChannelTvState({ ...channel, sub_folder: 'TV Shows' });
      expect(state).toEqual({
        layout: 'tv',
        libraryFolder: 'TV Shows',
        folderPath: path.join('/data', '__TV Shows'),
        show: {
          name: 'Mark Rober',
          folderName: 'MR',
          libraryFolder: 'TV Shows',
          path: path.join('/data', '__TV Shows', 'MR'),
        },
        tvFolders: ['Kids TV', 'TV Shows'],
        defaultFolder: 'Videos',
        hasDownloads: false,
        canSwitch: true,
        mainFolderInUse: false,
      });
    });

    describe('mainFolderInUse', () => {
      let mainFolder;
      let logger;

      beforeEach(() => {
        mainFolder = require('../mainFolder');
        logger = require('../../../logger');
      });

      test('is true while no TV shows folder exists and videos are saved in the main folder', async () => {
        setTvFolders([]);
        mainFolder.describeMainFolderUse.mockResolvedValue({ inUse: true, folders: ['Chan'] });

        const state = await channelLayout.getChannelTvState(channel);

        expect(state.mainFolderInUse).toBe(true);
      });

      test('is false while no TV shows folder exists and the main folder is not in use', async () => {
        setTvFolders([]);
        mainFolder.describeMainFolderUse.mockResolvedValue({ inUse: false, folders: [] });

        const state = await channelLayout.getChannelTvState(channel);

        expect(state.mainFolderInUse).toBe(false);
      });

      test('is false with no lookup once a TV shows folder exists', async () => {
        const state = await channelLayout.getChannelTvState(channel);

        expect(state.mainFolderInUse).toBe(false);
        expect(mainFolder.describeMainFolderUse).not.toHaveBeenCalled();
      });

      test('is false, logged as a warning, when the lookup fails', async () => {
        setTvFolders([]);
        const err = new Error('EACCES');
        mainFolder.describeMainFolderUse.mockRejectedValue(err);

        const state = await channelLayout.getChannelTvState(channel);

        expect(state.mainFolderInUse).toBe(false);
        expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ err }), expect.any(String));
      });
    });

    test('lets a TV channel with downloads switch (through a move)', async () => {
      Video.count.mockResolvedValue(2);
      const state = await channelLayout.getChannelTvState({ ...channel, sub_folder: 'TV Shows' });
      expect(state).toMatchObject({ layout: 'tv', show: null, hasDownloads: true, canSwitch: true });
      expect(state).not.toHaveProperty('reorganize');
    });

    test('has downloads for a channel whose only downloads are older second-channel uploads it lists', async () => {
      const ChannelVideo = require('../../../models/channelvideo');
      ChannelVideo.findAll.mockImplementation(async ({ where }) => (where.channel_id
        ? [{ youtube_id: 'vevo1' }]
        : [{ youtube_id: 'vevo1', channel_id: 'UC1' }]));
      Video.findAll.mockImplementation(async ({ where }) => (where.youtubeId
        ? [{ id: 1, youtubeId: 'vevo1', channel_id: 'UCvevo', filePath: '/data/__Kids/Mark Rober/a [vevo1].mp4', audioFilePath: null }]
        : []));

      const state = await channelLayout.getChannelTvState(channel);

      expect(state).toMatchObject({ layout: 'videos', hasDownloads: true });
    });

    test('carries the channel\'s move state and cannot switch while a move covers it', async () => {
      const reorganize = { running: true, runId: 4, unmoved: null };
      const state = await channelLayout.getChannelTvState({ ...channel, sub_folder: 'TV Shows' }, { reorganize });
      expect(state).toMatchObject({ reorganize, canSwitch: false });
    });

    test('can switch when its last move left nothing running', async () => {
      const reorganize = { running: false, runId: null, unmoved: { runId: 3, moved: 5, failed: 2, status: 'partial' } };
      const state = await channelLayout.getChannelTvState({ ...channel, sub_folder: 'TV Shows' }, { reorganize });
      expect(state).toMatchObject({ reorganize, canSwitch: true });
    });

    test('describes a Videos channel on the default folder', async () => {
      showStore.findChannelShow.mockResolvedValue({ name: 'Mark Rober', folder_name: 'MR', library_folder: 'TV Shows' });
      const state = await channelLayout.getChannelTvState({ ...channel, sub_folder: '##USE_GLOBAL_DEFAULT##' });
      expect(state).toMatchObject({
        layout: 'videos', libraryFolder: 'Videos', folderPath: null, show: null, canSwitch: true,
      });
    });

    test('reports the main folder as an empty library folder', async () => {
      const state = await channelLayout.getChannelTvState({ ...channel, sub_folder: null });
      expect(state).toMatchObject({ layout: 'videos', libraryFolder: '' });
    });
  });
});
