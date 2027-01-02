jest.mock('../../../models/channel', () => ({ findOne: jest.fn(), findAll: jest.fn(async () => []) }));
jest.mock('../../../models/video', () => ({ findOne: jest.fn() }));
jest.mock('../../../models/videoclassification', () => ({ findByPk: jest.fn() }));
jest.mock('../../../models/episodeconflict', () => ({ findByPk: jest.fn() }));
jest.mock('../../../models/tvshow', () => ({ findByPk: jest.fn(), findAll: jest.fn(async () => []) }));
jest.mock('../../../models/tvshowpattern', () => ({}));
jest.mock('../../../models/tvshowseason', () => ({}));
jest.mock('../../../models/channelvideo', () => ({ findAll: jest.fn(async () => []) }));
jest.mock('../libraryLayouts', () => ({ hasTvFolders: jest.fn(() => true) }));
jest.mock('../channelFolders', () => ({
  channelTvFolder: jest.fn(() => 'TV Shows'),
  showDirectory: (show) => `/data/__TV Shows/${show.folder_name}`,
}));
jest.mock('../../sidecarWriter', () => ({ writeShowMetadata: jest.fn() }));
jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock('../titleShowStore', () => ({
  ...jest.requireActual('../titleShowStore'),
  listTitleShows: jest.fn(),
}));
// The saver's own P1 refusal: save refuses a channel that is not a TV channel
// before anything else, as titleShowSaver.prepare does.
jest.mock('../titleShowSaver', () => {
  const { channelTvFolder } = require('../channelFolders');
  const assertTvChannel = jest.fn((channel) => {
    const folder = channelTvFolder(channel);
    if (!folder) {
      throw Object.assign(new Error('Shows need this channel to be a TV show. Switch it in Channel Settings > TV Show first.'), {
        status: 409, code: 'NOT_A_TV_CHANNEL',
      });
    }
    return folder;
  });
  return {
    assertTvChannel,
    save: jest.fn(async ({ channel }) => {
      assertTvChannel(channel);
      return {};
    }),
    prepare: jest.fn(),
  };
});
jest.mock('../titleShowQueries', () => ({
  countsByShow: jest.fn(async () => new Map()),
  describeVideos: jest.fn(async () => new Map()),
  missingEpisodes: jest.fn(),
}));
jest.mock('../episodeConflicts', () => ({ listForChannel: jest.fn(async () => []) }));
jest.mock('../titlePreview', () => ({ summarizePlan: jest.fn(() => ({ shows: [], filesToMove: 2 })) }));
jest.mock('../../download/videoActivity', () => ({ isActive: jest.fn(() => false) }));

const CHANNEL_ID = 'UCDrqiuwNRbEahL1UEB0hkKQ';
const VIDEO_ID = 'abcdefghijk';

function storedShow(id, extra = {}) {
  return {
    id, key: `title:${id}`, channelId: CHANNEL_ID, name: `Show ${id}`, folderName: `Show ${id}`, libraryFolder: 'TV Shows',
    position: 0, externalKey: 'u', excludeTerms: [], seasonNames: {}, retired: false, retiredAt: null,
    poster: { source: 'first', youtubeId: null },
    patterns: [{ id: id * 10, key: `title:${id}#0`, position: 0, text: 'Ep {episode}', kind: 'simple', compiledRegex: 'c', filterRegex: 'f', seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title' }],
    ...extra,
  };
}

const draftOf = (id) => expect.objectContaining({ id, name: `Show ${id}` });

describe('titleShowService', () => {
  let service;
  let store;
  let saver;
  let channelFolders;
  let sidecarWriter;
  let Channel;
  let Video;
  let VideoClassification;
  let EpisodeConflict;
  let TvShow;
  let ChannelVideo;
  let queries;
  let conflicts;
  let titlePreview;
  let channel;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    Channel = require('../../../models/channel');
    Video = require('../../../models/video');
    VideoClassification = require('../../../models/videoclassification');
    EpisodeConflict = require('../../../models/episodeconflict');
    TvShow = require('../../../models/tvshow');
    ChannelVideo = require('../../../models/channelvideo');
    channelFolders = require('../channelFolders');
    sidecarWriter = require('../../sidecarWriter');
    store = require('../titleShowStore');
    saver = require('../titleShowSaver');
    queries = require('../titleShowQueries');
    conflicts = require('../episodeConflicts');
    titlePreview = require('../titlePreview');
    service = require('../titleShowService');
    channel = {
      channel_id: CHANNEL_ID, title: 'BEYBLADE Official', enabled: true, sub_folder: 'TV Shows', tv_show_only_downloads: false,
      update: jest.fn(),
    };
    store.listTitleShows.mockImplementation(async (channelId, { includeRetired } = {}) => (
      includeRetired ? [storedShow(3), storedShow(4), storedShow(5, { retired: true })] : [storedShow(3), storedShow(4)]
    ));
    Channel.findOne.mockImplementation(async () => channel);
  });

  // A channel saved to a Videos folder: its shows rest (P2).
  const resting = () => {
    channel.sub_folder = 'Kids';
    channelFolders.channelTvFolder.mockReturnValue(null);
  };

  describe('getChannelShows', () => {
    it('lists the shows, retired ones included, with their counts', async () => {
      queries.countsByShow.mockResolvedValue(new Map([[3, { episodes: 51 }]]));
      const result = await service.getChannelShows(channel);
      expect(result.shows.map((show) => [show.id, show.retired, show.counts])).toEqual([
        [3, false, { episodes: 51 }], [4, false, null], [5, true, null],
      ]);
    });

    it('gives each pattern its compiled regex for regex mode', async () => {
      const result = await service.getChannelShows(channel);
      expect(result.shows[0].patterns[0]).toEqual({
        text: 'Ep {episode}', kind: 'simple', seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title', compiledRegex: 'c',
      });
    });

    it('answers each show\'s poster choice', async () => {
      store.listTitleShows.mockResolvedValue([
        storedShow(3),
        storedShow(4, { poster: { source: 'episode', youtubeId: VIDEO_ID } }),
      ]);
      const result = await service.getChannelShows(channel);
      expect(result.shows.map((show) => show.poster)).toEqual([
        { source: 'first', youtubeId: null },
        { source: 'episode', youtubeId: VIDEO_ID },
      ]);
    });

    it('describes the channel\'s conflicts', async () => {
      conflicts.listForChannel.mockResolvedValue([{ youtubeId: 'dup', duplicateOf: 'win', kind: 'duplicate', message: null }]);
      queries.describeVideos.mockResolvedValue(new Map([
        ['dup', { title: 'Re-upload', downloaded: true, videoId: 8 }],
        ['win', { title: 'Original', downloaded: false, videoId: null }],
      ]));
      const result = await service.getChannelShows(channel);
      expect(result.conflicts).toEqual([expect.objectContaining({
        youtubeId: 'dup', title: 'Re-upload', downloaded: true, videoId: 8, duplicateOfTitle: 'Original',
      })]);
    });

    it('never answers a conflict message', async () => {
      conflicts.listForChannel.mockResolvedValue([{ youtubeId: 'err', duplicateOf: null, kind: 'classification_error', message: '/app/x.py' }]);
      const result = await service.getChannelShows(channel);
      expect(result.conflicts[0].message).toBeNull();
    });

    it('answers the TV state, the channel\'s TV shows folder and the switch, and no folder choice', async () => {
      const result = await service.getChannelShows(channel);
      expect(Object.keys(result).sort()).toEqual(['conflicts', 'libraryFolder', 'showOnlyDownloads', 'shows', 'tvChannel']);
      expect([result.tvChannel, result.libraryFolder, result.showOnlyDownloads]).toEqual([true, 'TV Shows', false]);
    });

    it('lists the resting shows of a channel saved to a Videos folder', async () => {
      resting();
      const result = await service.getChannelShows(channel);
      expect([result.tvChannel, result.libraryFolder, result.shows.map((show) => show.id)]).toEqual([false, null, [3, 4, 5]]);
    });
  });

  describe('changes', () => {
    it('adds a show after the existing ones', async () => {
      await service.createShow(channel, { name: 'New' });
      expect(saver.save.mock.calls[0][0].rawShows).toEqual([draftOf(3), draftOf(4), { name: 'New' }]);
    });

    it('adds a new show even when the request names an id', async () => {
      await service.createShow(channel, { name: 'New', id: 4 });
      expect(saver.save.mock.calls[0][0].rawShows).toEqual([draftOf(3), draftOf(4), { name: 'New' }]);
    });

    it('replaces a show\'s definition, keeping its id', async () => {
      await service.updateShow(channel, 4, { name: 'Renamed', id: 99 });
      expect(saver.save.mock.calls[0][0].rawShows).toEqual([draftOf(3), { name: 'Renamed', id: 4 }]);
    });

    it('refuses to edit a show the channel doesn\'t have', async () => {
      await expect(service.updateShow(channel, 9, { name: 'x' })).rejects.toMatchObject({ status: 404, message: 'Show not found' });
    });

    it('retires a show by leaving it out', async () => {
      await service.retireShow(channel, 3);
      expect(saver.save.mock.calls[0][0].rawShows).toEqual([draftOf(4)]);
    });

    describe('restoring a show', () => {
      // listTitleShows with includeRetired: active shows by position, then the retired ones.
      const withShows = (shows) => store.listTitleShows.mockResolvedValue(shows);
      const restoredOrder = () => saver.save.mock.calls[0][0].rawShows.map((draft) => draft.id);

      it('puts a show removed from the front back at the front', async () => {
        withShows([storedShow(4, { position: 0 }), storedShow(5, { position: 1 }), storedShow(3, { position: 0, retired: true })]);
        await service.restoreShow(channel, 3);
        expect(restoredOrder()).toEqual([3, 4, 5]);
      });

      it('puts a show removed from the middle back in the middle', async () => {
        withShows([storedShow(3, { position: 0 }), storedShow(5, { position: 1 }), storedShow(4, { position: 1, retired: true })]);
        await service.restoreShow(channel, 4);
        expect(restoredOrder()).toEqual([3, 4, 5]);
      });

      it('keeps a show that was last at the end', async () => {
        withShows([storedShow(3, { position: 0 }), storedShow(4, { position: 1 }), storedShow(5, { position: 2, retired: true })]);
        await service.restoreShow(channel, 5);
        expect(saver.save.mock.calls[0][0].rawShows).toEqual([draftOf(3), draftOf(4), draftOf(5)]);
      });

      it('puts a show whose position is past the current list at the end', async () => {
        withShows([storedShow(3, { position: 0 }), storedShow(4, { position: 1 }), storedShow(5, { position: 7, retired: true })]);
        await service.restoreShow(channel, 5);
        expect(restoredOrder()).toEqual([3, 4, 5]);
      });

      it.each([
        ['missing', undefined],
        ['null', null],
        ['negative', -1],
        ['fractional', 0.5],
        ['text', '0'],
      ])('puts a show with a %s position at the end', async (label, position) => {
        withShows([storedShow(3, { position: 0 }), storedShow(4, { position: 1 }), storedShow(5, { position, retired: true })]);
        await service.restoreShow(channel, 5);
        expect(restoredOrder()).toEqual([3, 4, 5]);
      });
    });

    it('refuses to restore a show that isn\'t retired', async () => {
      await expect(service.restoreShow(channel, 3)).rejects.toMatchObject({ status: 400, message: 'That show isn\'t removed.' });
    });

    it('reorders the shows', async () => {
      await service.reorderShows(channel, [4, 3]);
      expect(saver.save.mock.calls[0][0].rawShows).toEqual([draftOf(4), draftOf(3)]);
    });

    it('refuses an order that leaves out a show', async () => {
      await expect(service.reorderShows(channel, [4])).rejects.toMatchObject({
        status: 400, message: 'showIds must list every show of the channel once.',
      });
    });

    it('re-checks the channel\'s titles with its current shows', async () => {
      await service.recheck(channel);
      expect(saver.save.mock.calls[0][0]).toEqual({ channel, rawShows: [draftOf(3), draftOf(4)] });
    });

    it('answers the channel\'s shows after a save, read again', async () => {
      const result = await service.createShow(channel, { name: 'New' });
      expect(Channel.findOne).toHaveBeenCalledWith({ where: { channel_id: CHANNEL_ID } });
      expect(result.tvChannel).toBe(true);
    });

    it('passes a save that moves files through with its change', async () => {
      const refusal = Object.assign(new Error('Review the move first.'), {
        status: 409, code: 'REORGANIZE_REQUIRED', change: { kind: 'titleShows', channelId: CHANNEL_ID, shows: [], overrides: [] },
      });
      saver.save.mockRejectedValueOnce(refusal);
      await expect(service.createShow(channel, { name: 'New' })).rejects.toBe(refusal);
      expect(sidecarWriter.writeShowMetadata).not.toHaveBeenCalled();
    });
  });

  describe('a channel that is not a TV channel (P1)', () => {
    beforeEach(() => {
      resting();
      EpisodeConflict.findByPk.mockResolvedValue({ youtube_id: VIDEO_ID, channel_id: CHANNEL_ID, kind: 'duplicate', show_id: 3, details: '{"season":1,"episode":2}' });
      VideoClassification.findByPk.mockResolvedValue({ youtube_id: VIDEO_ID, channel_id: CHANNEL_ID, show_id: 3, title_opt_out: false });
    });

    const changes = {
      createShow: () => service.createShow(channel, { name: 'New' }),
      updateShow: () => service.updateShow(channel, 4, { name: 'Renamed' }),
      retireShow: () => service.retireShow(channel, 3),
      restoreShow: () => service.restoreShow(channel, 5),
      reorderShows: () => service.reorderShows(channel, [4, 3]),
      recheck: () => service.recheck(channel),
      useDuplicateCopy: () => service.useDuplicateCopy(channel, VIDEO_ID),
      assignEpisode: () => service.assignEpisode(VIDEO_ID, { showId: 3, season: 1, episode: 2 }),
      setShowOnly: () => service.setShowOnly(channel, true),
    };

    it.each(Object.keys(changes))('%s is refused with the saver\'s 409 and writes nothing', async (name) => {
      await expect(changes[name]()).rejects.toMatchObject({ status: 409, code: 'NOT_A_TV_CHANNEL' });
      expect(channel.update).not.toHaveBeenCalled();
      expect(sidecarWriter.writeShowMetadata).not.toHaveBeenCalled();
    });
  });

  describe('show metadata', () => {
    it('rewrites the NFO files of the channel\'s title shows after a save', async () => {
      const row = { id: 4, kind: 'title', folder_name: 'Show 4' };
      TvShow.findAll.mockResolvedValue([row]);
      await service.updateShow(channel, 4, { name: 'Renamed' });
      expect(sidecarWriter.writeShowMetadata).toHaveBeenCalledWith({ show: row, showDir: '/data/__TV Shows/Show 4' });
    });

    it('asks only for the channel\'s active title shows', async () => {
      await service.updateShow(channel, 4, { name: 'Renamed' });
      expect(TvShow.findAll).toHaveBeenCalledWith({ where: { channel_id: CHANNEL_ID, kind: 'title', retired_at: null } });
    });

    it('keeps a save whose NFO files could not be written', async () => {
      TvShow.findAll.mockResolvedValue([{ id: 4, kind: 'title', folder_name: 'Show 4' }]);
      sidecarWriter.writeShowMetadata.mockRejectedValueOnce(new Error('EACCES'));
      await expect(service.updateShow(channel, 4, { name: 'Renamed' })).resolves.toBeDefined();
    });

    it('answers the saved state when the shows cannot be read for their NFO files, and logs it', async () => {
      const logger = require('../../../logger');
      const error = new Error('ECONNRESET');
      TvShow.findAll.mockRejectedValueOnce(error);

      const result = await service.updateShow(channel, 4, { name: 'Renamed' });

      expect(saver.save).toHaveBeenCalledTimes(1);
      expect([result.tvChannel, result.shows.map((show) => show.id)]).toEqual([true, [3, 4, 5]]);
      expect(sidecarWriter.writeShowMetadata).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalledWith({ err: error, channelId: CHANNEL_ID }, expect.any(String));
    });
  });

  describe('setShowOnly', () => {
    it('stores the switch', async () => {
      expect(await service.setShowOnly(channel, true)).toEqual({ showOnlyDownloads: true });
      expect(channel.update).toHaveBeenCalledWith({ tv_show_only_downloads: true });
    });
  });

  describe('preview', () => {
    it('summarizes the plan of the drafts with the compiled patterns', async () => {
      const plan = { videos: [{ youtubeId: VIDEO_ID }] };
      saver.prepare.mockResolvedValue({ drafts: [{ key: 'new:0', patterns: [{ compiledRegex: '(?i)x', filterRegex: 'f' }] }], plan });
      const result = await service.preview(channel, { shows: [{ name: 'x' }], overrides: [] });
      expect(saver.prepare).toHaveBeenCalledWith({ channel, rawShows: [{ name: 'x' }], rawOverrides: [] });
      expect(titlePreview.summarizePlan).toHaveBeenCalledWith(plan, { videos: plan.videos, isQueued: expect.any(Function) });
      expect(result).toEqual({ shows: [], filesToMove: 2, compiled: [{ key: 'new:0', patterns: ['(?i)x'] }] });
    });

    it('asks the summary for the suggestion titles when told', async () => {
      const plan = { videos: [{ youtubeId: VIDEO_ID }] };
      saver.prepare.mockResolvedValue({ drafts: [], plan });
      await service.preview(channel, { shows: [], overrides: [], suggestionTitles: true });
      expect(titlePreview.summarizePlan).toHaveBeenCalledWith(plan, { videos: plan.videos, isQueued: expect.any(Function), suggestionTitles: true });
    });
  });

  describe('useDuplicateCopy', () => {
    it('gives the duplicate the number its holder has', async () => {
      EpisodeConflict.findByPk.mockResolvedValue({ youtube_id: 'dup', channel_id: CHANNEL_ID, kind: 'duplicate', show_id: 3, details: JSON.stringify({ season: 1, episode: 20 }) });
      await service.useDuplicateCopy(channel, 'dup');
      expect(saver.save.mock.calls[0][0].rawOverrides).toEqual([{ youtubeId: 'dup', showId: 3, season: 1, episode: 20 }]);
    });

    it('refuses a video that is not a duplicate of the channel', async () => {
      EpisodeConflict.findByPk.mockResolvedValue(null);
      await expect(service.useDuplicateCopy(channel, 'dup')).rejects.toMatchObject({
        status: 404, message: 'No duplicate of this channel with that id',
      });
    });

    it('refuses a classification error', async () => {
      EpisodeConflict.findByPk.mockResolvedValue({ youtube_id: 'dup', channel_id: CHANNEL_ID, kind: 'classification_error', show_id: null });
      await expect(service.useDuplicateCopy(channel, 'dup')).rejects.toMatchObject({ status: 404 });
      expect(saver.save).not.toHaveBeenCalled();
    });
  });

  describe('missingEpisodes', () => {
    it('answers the show\'s missing episodes', async () => {
      queries.missingEpisodes.mockResolvedValue({ showId: 3, seasons: [] });
      expect(await service.missingEpisodes(channel, 3)).toEqual({ showId: 3, seasons: [] });
      expect(queries.missingEpisodes).toHaveBeenCalledWith(CHANNEL_ID, 3);
    });

    it('refuses a show the channel doesn\'t have', async () => {
      queries.missingEpisodes.mockResolvedValue(null);
      await expect(service.missingEpisodes(channel, 9)).rejects.toMatchObject({ status: 404, message: 'Show not found' });
    });
  });

  describe('getVideoEpisode', () => {
    it('describes a video\'s classification and the shows it can join', async () => {
      VideoClassification.findByPk.mockResolvedValue({
        youtube_id: 'abc', channel_id: CHANNEL_ID, show_id: 3, status: 'assigned', season: 1, episode: 20, source: 'title', title_opt_out: false,
      });
      TvShow.findByPk.mockResolvedValue({ id: 3, name: 'Show 3', kind: 'title' });
      const result = await service.getVideoEpisode('abc');
      expect(result).toEqual({
        channelId: CHANNEL_ID,
        assignable: true,
        classification: { showId: 3, showName: 'Show 3', kind: 'title', status: 'assigned', season: 1, episode: 20, code: 'S01E20', source: 'title', notAnEpisode: false },
        shows: [{ id: 3, name: 'Show 3', seasonNames: {} }, { id: 4, name: 'Show 4', seasonNames: {} }],
      });
    });

    // M1: a VEVO upload released from its show stays its channel's through the
    // kept row, and is in no show until its next move numbers it.
    it('describes a video released from its show as in no show, owned by the channel its row names', async () => {
      VideoClassification.findByPk.mockResolvedValue({
        youtube_id: 'abc', channel_id: CHANNEL_ID, show_id: 5, status: 'released', season: null, episode: null, source: null, title_opt_out: false,
      });
      Video.findOne.mockResolvedValue({ channel_id: 'UCvevo' });
      Channel.findOne.mockImplementation(async ({ where }) => (where.channel_id === CHANNEL_ID ? channel : null));
      TvShow.findByPk.mockResolvedValue({ id: 5, name: 'Show 5', kind: 'title' });
      expect(await service.getVideoEpisode('abc')).toMatchObject({ channelId: CHANNEL_ID, assignable: true, classification: null });
    });

    it('finds the owner of an unclassified video through its download or listing', async () => {
      VideoClassification.findByPk.mockResolvedValue(null);
      Video.findOne.mockResolvedValue(null);
      ChannelVideo.findAll.mockResolvedValue([{ channel_id: CHANNEL_ID }]);
      Channel.findAll.mockResolvedValue([channel]);
      expect((await service.getVideoEpisode('abc')).channelId).toBe(CHANNEL_ID);
    });

    it('is not assignable without a tracked channel', async () => {
      VideoClassification.findByPk.mockResolvedValue(null);
      Video.findOne.mockResolvedValue(null);
      ChannelVideo.findAll.mockResolvedValue([]);
      expect(await service.getVideoEpisode('abc')).toEqual({ channelId: null, assignable: false, classification: null, shows: [] });
    });

    describe('a download another channel uploaded (VEVO, Topic)', () => {
      const trackedOnly = () => Channel.findOne.mockImplementation(async ({ where }) => (
        [].concat(where.channel_id).includes(CHANNEL_ID) ? channel : null
      ));

      it('answers the owner stored on its row', async () => {
        trackedOnly();
        VideoClassification.findByPk.mockResolvedValue(null);
        Video.findOne.mockResolvedValue({ channel_id: 'UCvevo', owner_channel_id: CHANNEL_ID });

        expect((await service.getVideoEpisode('abc')).channelId).toBe(CHANNEL_ID);
        expect(Channel.findOne).toHaveBeenCalledWith({ where: { channel_id: CHANNEL_ID } });
        expect(ChannelVideo.findAll).not.toHaveBeenCalled();
      });

      it('answers its classification\'s channel over the owner stored on its row', async () => {
        Channel.findOne.mockImplementation(async ({ where }) => (where.channel_id === 'UCother' ? { ...channel, channel_id: 'UCother' } : null));
        VideoClassification.findByPk.mockResolvedValue({ youtube_id: 'abc', channel_id: 'UCother', show_id: 3, status: 'assigned', season: 1, episode: 2, source: 'title', title_opt_out: false });
        Video.findOne.mockResolvedValue({ channel_id: 'UCvevo', owner_channel_id: CHANNEL_ID });

        expect((await service.getVideoEpisode('abc')).channelId).toBe('UCother');
      });

      it('answers the one channels row that lists an older download', async () => {
        trackedOnly();
        VideoClassification.findByPk.mockResolvedValue(null);
        Video.findOne.mockResolvedValue({ channel_id: 'UCvevo', owner_channel_id: null });
        ChannelVideo.findAll.mockResolvedValue([{ channel_id: 'UCvevo' }, { channel_id: CHANNEL_ID }]);
        Channel.findAll.mockResolvedValue([channel]);

        expect((await service.getVideoEpisode('abc')).channelId).toBe(CHANNEL_ID);
        expect(Channel.findAll).toHaveBeenCalledWith({
          where: { channel_id: ['UCvevo', CHANNEL_ID] },
          order: [['enabled', 'DESC'], ['id', 'ASC']],
        });
      });

      it('answers the channel when two channels rows of that one channel id list it, the enabled row first', async () => {
        VideoClassification.findByPk.mockResolvedValue(null);
        Video.findOne.mockResolvedValue(null);
        ChannelVideo.findAll.mockResolvedValue([{ channel_id: CHANNEL_ID }]);
        const disabledCopy = { ...channel, id: 2, enabled: false };
        Channel.findAll.mockResolvedValue([channel, disabledCopy]);

        expect((await service.getVideoEpisode('abc')).channelId).toBe(CHANNEL_ID);
        expect(store.listTitleShows).toHaveBeenCalledWith(CHANNEL_ID);
      });

      it('two different channels list it: no owner', async () => {
        trackedOnly();
        VideoClassification.findByPk.mockResolvedValue(null);
        Video.findOne.mockResolvedValue({ channel_id: 'UCvevo', owner_channel_id: null });
        ChannelVideo.findAll.mockResolvedValue([{ channel_id: CHANNEL_ID }, { channel_id: 'UCartist2' }]);
        Channel.findAll.mockResolvedValue([channel, { ...channel, channel_id: 'UCartist2' }]);

        expect(await service.getVideoEpisode('abc')).toEqual({ channelId: null, assignable: false, classification: null, shows: [] });
        expect(ChannelVideo.findAll).toHaveBeenCalledTimes(1);
        expect(Channel.findAll).toHaveBeenCalledTimes(1);
      });

      it('answers its uploader when the uploader has a channels row', async () => {
        Channel.findOne.mockImplementation(async ({ where }) => (where.channel_id === 'UCvevo' ? { ...channel, channel_id: 'UCvevo' } : null));
        VideoClassification.findByPk.mockResolvedValue(null);
        Video.findOne.mockResolvedValue({ channel_id: 'UCvevo', owner_channel_id: null });
        ChannelVideo.findAll.mockResolvedValue([{ channel_id: CHANNEL_ID }]);

        expect((await service.getVideoEpisode('abc')).channelId).toBe('UCvevo');
        expect(ChannelVideo.findAll).not.toHaveBeenCalled();
      });

      it('answers no channel for an older download, with no listing query, without a TV shows folder', async () => {
        require('../libraryLayouts').hasTvFolders.mockReturnValue(false);
        trackedOnly();
        VideoClassification.findByPk.mockResolvedValue(null);
        Video.findOne.mockResolvedValue({ channel_id: 'UCvevo', owner_channel_id: null });

        expect((await service.getVideoEpisode('abc')).channelId).toBeNull();
        expect(ChannelVideo.findAll).not.toHaveBeenCalled();
      });
    });

    it('is not assignable for a video of a resting channel', async () => {
      resting();
      VideoClassification.findByPk.mockResolvedValue(null);
      Video.findOne.mockResolvedValue({ channel_id: CHANNEL_ID });
      expect((await service.getVideoEpisode('abc')).assignable).toBe(false);
    });

    it('is not assignable for a TV channel without an active show', async () => {
      store.listTitleShows.mockResolvedValue([]);
      VideoClassification.findByPk.mockResolvedValue(null);
      Video.findOne.mockResolvedValue({ channel_id: CHANNEL_ID });
      expect((await service.getVideoEpisode('abc')).assignable).toBe(false);
    });

    it('is assignable for an unsubscribed TV channel, which keeps its shows', async () => {
      channel.enabled = false;
      VideoClassification.findByPk.mockResolvedValue(null);
      Video.findOne.mockResolvedValue({ channel_id: CHANNEL_ID });
      expect((await service.getVideoEpisode('abc')).assignable).toBe(true);
    });
  });

  describe('assignEpisode', () => {
    it('saves the assignment as an override with the current shows', async () => {
      VideoClassification.findByPk.mockResolvedValue(null);
      Video.findOne.mockResolvedValue({ channel_id: CHANNEL_ID });
      await service.assignEpisode(VIDEO_ID, { showId: 3, season: 1, episode: 51 });
      expect(saver.save.mock.calls[0][0]).toEqual({
        channel,
        rawShows: [draftOf(3), draftOf(4)],
        rawOverrides: [{ youtubeId: VIDEO_ID, showId: 3, season: 1, episode: 51 }],
      });
    });

    it('leaves "Not an episode" to the saver, which refuses a video outside the shows', async () => {
      VideoClassification.findByPk.mockResolvedValue({ youtube_id: VIDEO_ID, channel_id: CHANNEL_ID, show_id: 9, status: 'assigned', season: 2024, episode: 3151200, source: 'date', title_opt_out: false });
      await service.assignEpisode(VIDEO_ID, { notAnEpisode: true });
      expect(saver.save.mock.calls[0][0].rawOverrides).toEqual([{ youtubeId: VIDEO_ID, notAnEpisode: true }]);
    });

    it('assigns a VEVO upload released from its show within the channel its row names', async () => {
      VideoClassification.findByPk.mockResolvedValue({
        youtube_id: VIDEO_ID, channel_id: CHANNEL_ID, show_id: 5, status: 'released', season: null, episode: null, source: null, title_opt_out: false,
      });
      Video.findOne.mockResolvedValue({ channel_id: 'UCvevo' });
      Channel.findOne.mockImplementation(async ({ where }) => (where.channel_id === CHANNEL_ID ? channel : null));
      await service.assignEpisode(VIDEO_ID, { showId: 3, season: 1, episode: 5 });
      expect(saver.save.mock.calls[0][0]).toEqual(expect.objectContaining({
        channel, rawOverrides: [{ youtubeId: VIDEO_ID, showId: 3, season: 1, episode: 5 }],
      }));
    });

    it('copies only the assignment fields', async () => {
      VideoClassification.findByPk.mockResolvedValue(null);
      Video.findOne.mockResolvedValue({ channel_id: CHANNEL_ID });
      await service.assignEpisode(VIDEO_ID, { automatic: true, youtubeId: 'zzzzzzzzzzz', extra: 1 });
      expect(saver.save.mock.calls[0][0].rawOverrides).toEqual([{ youtubeId: VIDEO_ID, automatic: true }]);
    });

    it('saves for an unsubscribed TV channel, which keeps its shows', async () => {
      channel.enabled = false;
      VideoClassification.findByPk.mockResolvedValue(null);
      Video.findOne.mockResolvedValue({ channel_id: CHANNEL_ID });
      await service.assignEpisode(VIDEO_ID, { showId: 3, season: 1, episode: 51 });
      expect(saver.save).toHaveBeenCalledTimes(1);
    });

    it('refuses a video whose channel has no shows', async () => {
      VideoClassification.findByPk.mockResolvedValue(null);
      Video.findOne.mockResolvedValue({ channel_id: CHANNEL_ID });
      store.listTitleShows.mockResolvedValue([]);
      await expect(service.assignEpisode(VIDEO_ID, { notAnEpisode: true })).rejects.toMatchObject({
        status: 400, message: 'This video\'s channel has no shows.',
      });
    });

    it('refuses a video with no known channel as one whose channel has no shows', async () => {
      VideoClassification.findByPk.mockResolvedValue(null);
      Video.findOne.mockResolvedValue(null);
      ChannelVideo.findAll.mockResolvedValue([]);
      await expect(service.assignEpisode(VIDEO_ID, { showId: 3, season: 1, episode: 1 })).rejects.toMatchObject({
        status: 400, message: 'This video\'s channel has no shows.',
      });
      expect(saver.save).not.toHaveBeenCalled();
    });

    it('answers the video\'s episode after the save', async () => {
      VideoClassification.findByPk.mockResolvedValue(null);
      Video.findOne.mockResolvedValue({ channel_id: CHANNEL_ID });
      const result = await service.assignEpisode(VIDEO_ID, { showId: 3, season: 1, episode: 51 });
      expect(result).toMatchObject({ channelId: CHANNEL_ID, assignable: true });
    });
  });
});
