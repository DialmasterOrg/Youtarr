jest.mock('../../../models/video', () => ({ findAll: jest.fn() }));
jest.mock('../../../models/videoclassification', () => ({ findAll: jest.fn() }));
jest.mock('../../../models/tvshow', () => ({ findAll: jest.fn() }));
jest.mock('../../../models/channelvideo', () => ({ findAll: jest.fn() }));
jest.mock('../../../models/channel', () => ({ findAll: jest.fn() }));
jest.mock('../../configModule', () => ({ directoryPath: '/d' }));
jest.mock('../libraryLayouts', () => ({ hasTvFolders: jest.fn(() => false), isTvFolder: jest.fn(() => false) }));
jest.mock('../titleShowStore', () => ({ listTitleShows: jest.fn(), highWaterMarks: jest.fn() }));
jest.mock('../titleMatcher', () => ({
  ...jest.requireActual('../titleMatcher'),
  matchVideos: jest.fn(),
}));

const { Op } = require('sequelize');
const { MATCH_KIND, UNSUPPORTED_REASON } = jest.requireActual('../titleMatcher');

const CHANNEL_ID = 'UCDrqiuwNRbEahL1UEB0hkKQ';

function draftShow(key, extra = {}) {
  return {
    id: key.startsWith('title:') ? Number(key.slice(6)) : null,
    key, position: 0, name: 'Beyblade', folderName: 'Beyblade', libraryFolder: 'TV Shows',
    excludeTerms: [], seasonNames: {},
    patterns: [{ key: `${key}#0`, compiledRegex: 'x', seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title' }],
    ...extra,
  };
}

function video(youtubeId, extra = {}) {
  return { youtubeId, title: youtubeId, publishedAtMs: 0, available: true, downloaded: false, filePath: null, videoId: null, ...extra };
}

function numbered(showKey, episode) {
  return { showKey, patternKey: `${showKey}#0`, kind: MATCH_KIND.NUMBERED, season: 1, episode, episodeTitle: `E${episode}`, reason: null };
}

const storedTitleShow = { key: 'title:3', kind: 'title', active: true, name: 'Beyblade', folderName: 'Beyblade', libraryFolder: 'TV Shows' };

function storedRow(extra) {
  return {
    showKey: 'title:3', showKind: 'title', showActive: true, status: 'assigned', season: 1, episode: 20, source: 'title',
    titleOptOut: false, patternKey: 'title:3#0', episodeTitle: 'E20', fileStem: 'S01E20 - E20 [a]', ...extra,
  };
}

describe('titlePlanner', () => {
  let planner;
  let Video;
  let VideoClassification;
  let TvShow;
  let ChannelVideo;
  let titleShowStore;
  let titleMatcher;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    Video = require('../../../models/video');
    VideoClassification = require('../../../models/videoclassification');
    TvShow = require('../../../models/tvshow');
    ChannelVideo = require('../../../models/channelvideo');
    titleShowStore = require('../titleShowStore');
    titleMatcher = require('../titleMatcher');
    planner = require('../titlePlanner');
  });

  describe('buildChannelPlan', () => {
    const build = (params) => planner.buildChannelPlan({
      drafts: [draftShow('title:3')],
      storedShows: new Map([['title:3', storedTitleShow]]),
      stored: new Map(),
      matches: new Map(),
      highWater: new Map(),
      overrides: new Map(),
      ...params,
    });

    it('needs no file move for a video that is not downloaded', () => {
      const plan = build({ videos: [video('a')], matches: new Map([['a', numbered('title:3', 20)]]) });
      expect(plan.entries[0]).toMatchObject({ youtubeId: 'a', moves: false, after: expect.objectContaining({ episode: 20 }) });
      expect(plan.requiresReorganize).toBe(false);
    });

    it('moves a downloaded video that joins a title show', () => {
      const plan = build({ videos: [video('a', { downloaded: true, filePath: '/d/__Kids/Ch/a.mp4' })], matches: new Map([['a', numbered('title:3', 20)]]) });
      expect(plan.entries[0].moves).toBe(true);
      expect(plan.requiresReorganize).toBe(true);
    });

    it('keeps a downloaded episode in place when nothing about it changes', () => {
      const plan = build({
        videos: [video('a', { downloaded: true, filePath: '/d/__TV Shows/Beyblade/Season 01/S01E20 - E20 [a].mp4' })],
        stored: new Map([['a', storedRow()]]),
        matches: new Map([['a', numbered('title:3', 20)]]),
      });
      expect(plan.entries[0].moves).toBe(false);
    });

    it('leaves a downloaded file outside the downloads folder where it is', () => {
      const plan = build({
        videos: [video('a', { downloaded: true, filePath: '/elsewhere/a.mp4', outsideDownloads: true })],
        matches: new Map([['a', numbered('title:3', 20)]]),
      });
      expect([plan.entries[0].moves, plan.entries[0].staysOutside, plan.requiresReorganize]).toEqual([false, true, false]);
    });

    // M1: the next plan after a save that released a downloaded video's row
    // releases nothing new: no write, no move, no review.
    it.each([
      ['its show is still a draft', [draftShow('title:3')]],
      ['its show was removed', []],
    ])('keeps a downloaded video\'s released row as stored, moving nothing, when %s', (label, drafts) => {
      const released = storedRow({ status: 'released', season: null, episode: null, source: null, patternKey: null, fileStem: null });
      const plan = build({
        drafts,
        videos: [video('a', { downloaded: true, filePath: '/d/__TV Shows/Ch/Season 2024/S2024E03151200 - a [a].mp4' })],
        stored: new Map([['a', released]]),
      });
      expect([plan.entries[0].after, plan.entries[0].moves, plan.requiresReorganize])
        .toEqual([expect.objectContaining({ showKey: 'title:3', status: 'released', keep: true }), false, false]);
    });

    it('moves a downloaded episode whose number changes', () => {
      const plan = build({
        videos: [video('a', { downloaded: true, filePath: '/d/__TV Shows/Beyblade/Season 01/S01E20 - E20 [a].mp4' })],
        stored: new Map([['a', storedRow()]]),
        matches: new Map([['a', numbered('title:3', 21)]]),
      });
      expect(plan.entries[0].moves).toBe(true);
    });

    it('moves the downloaded episodes of a show whose folder changes', () => {
      const plan = build({
        drafts: [draftShow('title:3', { folderName: 'Beyblade (2001)' })],
        videos: [video('a', { downloaded: true, filePath: '/d/__TV Shows/Beyblade/Season 01/S01E20 - E20 [a].mp4' })],
        stored: new Map([['a', storedRow()]]),
        matches: new Map([['a', numbered('title:3', 20)]]),
      });
      expect([plan.entries[0].moves, plan.relocated]).toEqual([true, ['title:3']]);
    });

    // The database compares folder names ignoring case and accents; most
    // filesystems don't, so a new download would land in a second folder.
    it.each([
      ['case', 'beyblade'],
      ['accents', 'Beyblad\u{e9}'],
    ])('moves the downloaded episodes of a show whose folder name changes only in %s', (_label, folderName) => {
      const plan = build({
        drafts: [draftShow('title:3', { folderName })],
        videos: [video('a', { downloaded: true, filePath: '/d/__TV Shows/Beyblade/Season 01/S01E20 - E20 [a].mp4' })],
        stored: new Map([['a', storedRow()]]),
        matches: new Map([['a', numbered('title:3', 20)]]),
      });
      expect([plan.entries[0].moves, plan.relocated]).toEqual([true, ['title:3']]);
    });

    it('moves a downloaded episode out of a show it leaves', () => {
      const plan = build({
        drafts: [],
        videos: [video('a', { downloaded: true, filePath: '/d/__TV Shows/Beyblade/Season 01/S01E20 - E20 [a].mp4' })],
        stored: new Map([['a', storedRow()]]),
      });
      expect([plan.entries[0].moves, plan.entries[0].after, plan.retired]).toEqual([true, null, ['title:3']]);
    });

    it('does not move a downloaded video whose stored row never placed its file', () => {
      const plan = build({
        drafts: [],
        videos: [video('a', { downloaded: true, filePath: '/d/__Kids/Ch/Ch - a [a].mp4' })],
        stored: new Map([['a', storedRow()]]),
      });
      expect(plan.entries[0].moves).toBe(false);
    });

    it('moves a downloaded duplicate nowhere', () => {
      const plan = build({
        videos: [video('old', { publishedAtMs: 1 }), video('new', { downloaded: true, publishedAtMs: 5, filePath: '/d/__Kids/Ch/new.mp4' })],
        matches: new Map([['old', numbered('title:3', 20)], ['new', numbered('title:3', 20)]]),
      });
      expect(plan.entries.find((entry) => entry.youtubeId === 'new')).toMatchObject({ moves: false, after: expect.objectContaining({ status: 'duplicate' }) });
    });

    // A downloaded copy took the number at its download from a holder that was
    // not downloaded (titleEpisodeAssigner): the next plan changes nothing.
    it('keeps the number with a downloaded copy that took it and the old holder its duplicate', () => {
      const stem = 'S01E20 - E20 [dlCopy00001]';
      const plan = build({
        videos: [
          video('holder00001', { publishedAtMs: 1 }),
          video('dlCopy00001', { publishedAtMs: 5, downloaded: true, filePath: `/d/__TV Shows/Beyblade/Season 01/${stem}.mp4` }),
        ],
        stored: new Map([
          ['dlCopy00001', storedRow({ fileStem: stem })],
          ['holder00001', storedRow({ status: 'duplicate', season: null, episode: null, fileStem: null })],
        ]),
        matches: new Map([['holder00001', numbered('title:3', 20)], ['dlCopy00001', numbered('title:3', 20)]]),
      });
      const after = (youtubeId) => plan.entries.find((entry) => entry.youtubeId === youtubeId).after;
      expect(after('dlCopy00001')).toMatchObject({ status: 'assigned', season: 1, episode: 20, keep: true });
      expect(after('holder00001')).toMatchObject({ status: 'duplicate', season: null, episode: null, source: 'title', patternKey: 'title:3#0', episodeTitle: 'E20' });
      expect(plan.duplicates).toEqual([{ youtubeId: 'holder00001', showKey: 'title:3', season: 1, episode: 20, duplicateOf: 'dlCopy00001' }]);
      expect(plan.requiresReorganize).toBe(false);
    });

    it('needs no move for a downloaded year-show duplicate decided at its download', () => {
      const pending = { showKey: 'title:3', patternKey: 'title:3#0', kind: MATCH_KIND.PENDING, season: null, episode: 5, episodeTitle: null, reason: null };
      const plan = build({
        videos: [video('a', { downloaded: true, filePath: '/d/__Kids/Ch/a.mp4' })],
        matches: new Map([['a', pending]]),
        stored: new Map([['a', storedRow({ status: 'duplicate', season: null, episode: null, fileStem: null })]]),
      });
      expect(plan.entries[0]).toMatchObject({ moves: false, after: expect.objectContaining({ status: 'duplicate' }) });
      expect(plan.requiresReorganize).toBe(false);
    });

    it('marks a downloaded video waiting for an upload-time number as moving', () => {
      const pending = { showKey: 'title:3', patternKey: 'title:3#0', kind: MATCH_KIND.PENDING, season: null, episode: null, episodeTitle: null, reason: null };
      const plan = build({ videos: [video('a', { downloaded: true, filePath: '/d/__Kids/Ch/a.mp4' })], matches: new Map([['a', pending]]) });
      expect(plan.entries[0]).toMatchObject({ moves: true, after: expect.objectContaining({ status: 'pending_number' }) });
    });

    // Task 3 ruling: the channel-show row stays, and only the plan's
    // unsupported list records the match.
    it('keeps a downloaded channel-show episode whose title matches as unsupported where it is', () => {
      const channelRow = {
        showKey: `channel:${CHANNEL_ID}`, showKind: 'channel', showActive: true, status: 'assigned', season: 2024, episode: 3151200,
        source: 'date', titleOptOut: false, patternKey: null, episodeTitle: 'x', fileStem: 'S2024E03151200 - x [a]',
      };
      const compilation = {
        showKey: 'title:3', patternKey: 'title:3#0', kind: MATCH_KIND.UNSUPPORTED, reason: UNSUPPORTED_REASON.COMPILATION,
        season: 1, episode: 1, episodeEnd: 3, episodeTitle: null,
      };
      const plan = build({
        videos: [video('a', { downloaded: true, filePath: '/d/__TV Shows/Channel/Season 2024/S2024E03151200 - x [a].mp4' })],
        stored: new Map([['a', channelRow]]),
        matches: new Map([['a', compilation]]),
      });
      expect(plan.entries[0]).toMatchObject({ moves: false, after: expect.objectContaining({ showKey: `channel:${CHANNEL_ID}`, keep: true }) });
      expect(plan.unsupported).toEqual([expect.objectContaining({ youtubeId: 'a', showKey: 'title:3', reason: 'compilation' })]);
      expect(plan.requiresReorganize).toBe(false);
    });

    it('leaves out videos with neither a match nor a row', () => {
      expect(build({ videos: [video('loose')] }).entries).toEqual([]);
    });

    it('leaves every video but the ones asked for exactly as stored', () => {
      const plan = build({
        videos: [video('old'), video('new')],
        stored: new Map([['old', storedRow({ episode: 4 })]]),
        matches: new Map([['old', numbered('title:3', 9)], ['new', numbered('title:3', 5)]]),
        onlyIds: new Set(['new']),
      });
      expect(plan.entries.map((entry) => [entry.youtubeId, entry.after.episode])).toEqual([['old', 4], ['new', 5]]);
    });

    it('counts the videos it looked at', () => {
      expect(build({ videos: [video('loose'), video('x')] }).knownVideos).toBe(2);
    });
  });

  describe('planChannel', () => {
    const channel = { channel_id: CHANNEL_ID, title: 'BEYBLADE Official' };

    beforeEach(() => {
      ChannelVideo.findAll.mockResolvedValue([
        { youtube_id: 'a', title: 'BEYBLADE EN Episode 20: x', publishedAt: '2020-08-09T00:00:00.000Z', youtube_removed: false, availability: null },
      ]);
      Video.findAll.mockResolvedValue([
        { id: 11, youtubeId: 'b', youTubeVideoName: 'BEYBLADE EN Episode 2: y', originalDate: '20200628', channel_id: CHANNEL_ID, filePath: '/d/b.mp4', audioFilePath: null, removed: false },
      ]);
      VideoClassification.findAll.mockResolvedValue([]);
      TvShow.findAll.mockResolvedValue([]);
      titleShowStore.listTitleShows.mockResolvedValue([]);
      titleShowStore.highWaterMarks.mockResolvedValue(new Map());
      titleMatcher.matchVideos.mockResolvedValue(new Map());
    });

    it('matches listed and downloaded videos of the channel', async () => {
      await planner.planChannel({ channel, drafts: [draftShow('new:0')] });
      expect(titleMatcher.matchVideos.mock.calls[0][1]).toEqual([
        expect.objectContaining({ youtubeId: 'a', title: 'BEYBLADE EN Episode 20: x', downloaded: false }),
        expect.objectContaining({ youtubeId: 'b', title: 'BEYBLADE EN Episode 2: y', downloaded: true, videoId: 11 }),
      ]);
    });

    it('dates a listed video by its listing date and a downloaded one by its upload date', async () => {
      await planner.planChannel({ channel, drafts: [draftShow('new:0')] });
      const [a, b] = titleMatcher.matchVideos.mock.calls[0][1];
      expect([a.publishedAtMs, b.publishedAtMs]).toEqual([Date.UTC(2020, 7, 9), Date.UTC(2020, 5, 28)]);
    });

    it('gives a downloaded video its upload year and a listed one none', async () => {
      await planner.planChannel({ channel, drafts: [draftShow('new:0')] });
      const [a, b] = titleMatcher.matchVideos.mock.calls[0][1];
      expect([a.uploadYear, b.uploadYear]).toEqual([null, 2020]);
    });

    // titleMatcher numbers a year season only for a whole number.
    it('hands the matcher the upload year as a whole number, not text', async () => {
      await planner.planChannel({ channel, drafts: [draftShow('new:0')] });
      expect(Number.isInteger(titleMatcher.matchVideos.mock.calls[0][1][1].uploadYear)).toBe(true);
    });

    it('gives a downloaded video without an upload date no upload year', async () => {
      Video.findAll.mockResolvedValue([
        { id: 11, youtubeId: 'b', youTubeVideoName: 'x', originalDate: null, channel_id: CHANNEL_ID, filePath: '/d/b.mp4', audioFilePath: null, removed: false },
      ]);
      await planner.planChannel({ channel, drafts: [draftShow('new:0')] });
      expect(titleMatcher.matchVideos.mock.calls[0][1][1].uploadYear).toBeNull();
    });

    it('matches only the videos asked for', async () => {
      await planner.planChannel({ channel, drafts: [draftShow('new:0')], onlyIds: new Set(['a']) });
      expect(titleMatcher.matchVideos.mock.calls[0][1].map((entry) => entry.youtubeId)).toEqual(['a']);
    });

    it('returns every known video with the plan', async () => {
      const plan = await planner.planChannel({ channel, drafts: [draftShow('new:0')] });
      expect(plan.videos.map((entry) => entry.youtubeId)).toEqual(['a', 'b']);
    });

    it('treats a members-only or removed listing as unavailable', async () => {
      ChannelVideo.findAll.mockResolvedValue([
        { youtube_id: 'm', title: 'm', publishedAt: null, youtube_removed: false, availability: 'subscriber_only' },
        { youtube_id: 'r', title: 'r', publishedAt: null, youtube_removed: true, availability: null },
      ]);
      Video.findAll.mockResolvedValue([]);
      await planner.planChannel({ channel, drafts: [draftShow('new:0')] });
      expect(titleMatcher.matchVideos.mock.calls[0][1].map((entry) => entry.available)).toEqual([false, false]);
    });

    it('leaves out videos classified into another channel\'s show', async () => {
      VideoClassification.findAll.mockResolvedValue([{ youtube_id: 'a', channel_id: 'UCother', show_id: 5, status: 'assigned' }]);
      await planner.planChannel({ channel, drafts: [draftShow('new:0')] });
      expect(titleMatcher.matchVideos.mock.calls[0][1].map((entry) => entry.youtubeId)).toEqual(['b']);
    });

    it('marks a download whose file is outside the downloads folder', async () => {
      Video.findAll.mockResolvedValue([
        { id: 11, youtubeId: 'b', youTubeVideoName: 'x', originalDate: null, channel_id: CHANNEL_ID, filePath: '/elsewhere/b.mp4', audioFilePath: null, removed: false },
        { id: 12, youtubeId: 'c', youTubeVideoName: 'y', originalDate: null, channel_id: CHANNEL_ID, filePath: '/d/__Kids/c.mp4', audioFilePath: null, removed: false },
      ]);
      const plan = await planner.planChannel({ channel, drafts: [draftShow('new:0')], downloadsDir: '/d' });
      expect(plan.videos.filter((entry) => entry.outsideDownloads).map((entry) => entry.youtubeId)).toEqual(['b']);
    });

    describe('a listed video another channel owns (one owner: its classification, else its Videos row)', () => {
      // 'a' is listed here (a collaboration video, say) but downloaded under UCother.
      const otherDownload = (extra = {}) => ({
        id: 13, youtubeId: 'a', youTubeVideoName: 'BEYBLADE EN Episode 20: x', originalDate: '20200809', channel_id: 'UCother',
        filePath: '/d/__Other/Other/a.mp4', audioFilePath: null, removed: false, ...extra,
      });

      beforeEach(() => {
        titleMatcher.matchVideos.mockImplementation(async (drafts, videos) => new Map(videos
          .filter((entry) => entry.youtubeId === 'a')
          .map((entry) => [entry.youtubeId, numbered('new:0', 20)])));
      });

      it('leaves out a video downloaded under another channel with no classification row', async () => {
        Video.findAll.mockResolvedValue([otherDownload()]);

        const plan = await planner.planChannel({ channel, drafts: [draftShow('new:0')] });

        expect(titleMatcher.matchVideos.mock.calls[0][1].map((entry) => entry.youtubeId)).not.toContain('a');
        expect(plan.entries.map((entry) => entry.youtubeId)).not.toContain('a');
        expect(plan.videos.map((entry) => entry.youtubeId)).not.toContain('a');
        expect(plan.knownVideos).toBe(0);
      });

      it('leaves it out also when a listing refresh asks for it (classifyNew passes onlyIds)', async () => {
        Video.findAll.mockResolvedValue([otherDownload()]);

        const plan = await planner.planChannel({ channel, drafts: [draftShow('new:0')], onlyIds: new Set(['a']) });

        expect(titleMatcher.matchVideos.mock.calls[0][1]).toEqual([]);
        expect(plan.entries).toEqual([]);
      });

      it('leaves out such a video also when its file is missing or deleted', async () => {
        Video.findAll.mockResolvedValue([otherDownload({ removed: true })]);

        const plan = await planner.planChannel({ channel, drafts: [draftShow('new:0')] });

        expect(plan.entries.map((entry) => entry.youtubeId)).not.toContain('a');
        expect(plan.videos.map((entry) => entry.youtubeId)).not.toContain('a');
      });

      it('leaves out a downloaded video whose classification names another channel', async () => {
        Video.findAll.mockResolvedValue([otherDownload({ channel_id: CHANNEL_ID })]);
        VideoClassification.findAll.mockImplementation(async ({ where }) => (where.channel_id
          ? []
          : [{ youtube_id: 'a', channel_id: 'UCother', show_id: 5, status: 'assigned', season: 1, episode: 20 }]));

        const plan = await planner.planChannel({ channel, drafts: [draftShow('new:0')] });

        expect(plan.entries.map((entry) => entry.youtubeId)).not.toContain('a');
        expect(plan.videos.map((entry) => entry.youtubeId)).not.toContain('a');
      });

      it('still plans a listed video that is not downloaded at all', async () => {
        Video.findAll.mockResolvedValue([]);

        const plan = await planner.planChannel({ channel, drafts: [draftShow('new:0')] });

        expect(plan.entries).toEqual([expect.objectContaining({ youtubeId: 'a', downloaded: false, after: expect.objectContaining({ episode: 20 }) })]);
      });

      it('still plans this channel\'s own download whose file is missing', async () => {
        Video.findAll.mockResolvedValue([otherDownload({ channel_id: CHANNEL_ID, removed: true })]);

        const plan = await planner.planChannel({ channel, drafts: [draftShow('new:0')] });

        expect(plan.entries).toEqual([expect.objectContaining({ youtubeId: 'a', downloaded: false })]);
      });

      it('keeps a video whose Videos row has no channel id, as before', async () => {
        Video.findAll.mockResolvedValue([otherDownload({ channel_id: null })]);

        const plan = await planner.planChannel({ channel, drafts: [draftShow('new:0')] });

        expect(plan.entries.map((entry) => entry.youtubeId)).toEqual(['a']);
      });

      describe('with a TV shows folder', () => {
        let Channel;

        beforeEach(() => {
          require('../libraryLayouts').hasTvFolders.mockReturnValue(true);
          Channel = require('../../../models/channel');
          Channel.findAll.mockResolvedValue([]);
        });

        it('takes a listed older download whose uploader has no channels row', async () => {
          Video.findAll.mockResolvedValue([otherDownload({ channel_id: 'UCvevo' })]);

          const plan = await planner.planChannel({ channel, drafts: [draftShow('new:0')] });

          expect(plan.entries).toEqual([expect.objectContaining({ youtubeId: 'a', downloaded: true })]);
          expect(Channel.findAll).toHaveBeenCalledTimes(1);
          expect(Channel.findAll).toHaveBeenCalledWith(expect.objectContaining({ where: { channel_id: ['UCvevo'] } }));
        });

        it('another channels row lists it too: left out of the plan (not this channel\'s, not classified)', async () => {
          const listing = [{ youtube_id: 'a', title: 'BEYBLADE EN Episode 20: x', publishedAt: null, youtube_removed: false, availability: null }];
          ChannelVideo.findAll.mockImplementation(async ({ where }) => (where.channel_id
            ? listing
            : [{ youtube_id: 'a', channel_id: CHANNEL_ID }, { youtube_id: 'a', channel_id: 'UCartist2' }]));
          Channel.findAll.mockResolvedValue([{ channel_id: 'UCartist2' }]);
          Video.findAll.mockResolvedValue([otherDownload({ channel_id: 'UCvevo' })]);

          const plan = await planner.planChannel({ channel, drafts: [draftShow('new:0')] });

          expect(titleMatcher.matchVideos.mock.calls[0][1].map((entry) => entry.youtubeId)).not.toContain('a');
          expect(plan.entries.map((entry) => entry.youtubeId)).not.toContain('a');
          expect(plan.videos.map((entry) => entry.youtubeId)).not.toContain('a');
          expect(Channel.findAll).toHaveBeenCalledTimes(1);
        });

        it('still leaves out a listed download whose uploader has a channels row', async () => {
          Channel.findAll.mockResolvedValue([{ channel_id: 'UCother' }]);
          Video.findAll.mockResolvedValue([otherDownload()]);

          const plan = await planner.planChannel({ channel, drafts: [draftShow('new:0')] });

          expect(plan.entries.map((entry) => entry.youtubeId)).not.toContain('a');
          expect(plan.videos.map((entry) => entry.youtubeId)).not.toContain('a');
        });

        it('leaves out a listed download stored for another channel, with no channels query', async () => {
          Video.findAll.mockResolvedValue([otherDownload({ channel_id: 'UCvevo', owner_channel_id: 'UCartist' })]);

          const plan = await planner.planChannel({ channel, drafts: [draftShow('new:0')] });

          expect(plan.videos.map((entry) => entry.youtubeId)).not.toContain('a');
          expect(Channel.findAll).not.toHaveBeenCalled();
        });

        it('takes an unlisted download stored for this channel', async () => {
          ChannelVideo.findAll.mockResolvedValue([]);
          Video.findAll.mockResolvedValue([otherDownload({ youtubeId: 'n', channel_id: 'UCvevo', owner_channel_id: CHANNEL_ID })]);
          titleMatcher.matchVideos.mockImplementation(async (drafts, videos) => new Map(videos.map((entry) => [entry.youtubeId, numbered('new:0', 3)])));

          const plan = await planner.planChannel({ channel, drafts: [draftShow('new:0')] });

          expect(Video.findAll.mock.calls[0][0].where).toEqual({
            [Op.or]: [{ [Op.or]: [{ owner_channel_id: CHANNEL_ID }, { channel_id: CHANNEL_ID, owner_channel_id: null }] }],
          });
          expect(plan.entries).toEqual([expect.objectContaining({ youtubeId: 'n', downloaded: true })]);
          expect(Channel.findAll).not.toHaveBeenCalled();
        });

        it('leaves out an unlisted download of this uploader stored for another channel', async () => {
          ChannelVideo.findAll.mockResolvedValue([]);
          Video.findAll.mockResolvedValue([otherDownload({ youtubeId: 'n', channel_id: CHANNEL_ID, owner_channel_id: 'UCartist' })]);

          const plan = await planner.planChannel({ channel, drafts: [draftShow('new:0')] });

          expect(plan.videos).toEqual([]);
        });

        it('asks about uploaders once for a listing of 5,000 videos', async () => {
          const listing = Array.from({ length: 5000 }, (_, index) => ({
            youtube_id: `v${index}`, title: `t${index}`, publishedAt: null, youtube_removed: false, availability: null,
          }));
          ChannelVideo.findAll.mockResolvedValue(listing);
          Video.findAll.mockResolvedValue(listing.slice(0, 30).map((row, index) => otherDownload({
            id: index + 1, youtubeId: row.youtube_id, channel_id: index % 2 ? 'UCvevo' : 'UCtopic',
          })));
          titleMatcher.matchVideos.mockResolvedValue(new Map());

          const plan = await planner.planChannel({ channel, drafts: [draftShow('new:0')] });

          expect(plan.knownVideos).toBe(5000);
          expect(ChannelVideo.findAll).toHaveBeenCalledTimes(2);
          expect(Channel.findAll).toHaveBeenCalledTimes(1);
          expect(Video.findAll).toHaveBeenCalledTimes(1);
        });
      });

      it('asks nothing about uploaders without a TV shows folder', async () => {
        const Channel = require('../../../models/channel');
        Video.findAll.mockResolvedValue([otherDownload({ channel_id: 'UCvevo' })]);

        const plan = await planner.planChannel({ channel, drafts: [draftShow('new:0')] });

        expect(plan.entries.map((entry) => entry.youtubeId)).not.toContain('a');
        expect(Channel.findAll).not.toHaveBeenCalled();
      });
    });

    it('plans a video classified for the channel but downloaded under another channel id', async () => {
      const vevo = {
        youtube_id: 'v', channel_id: CHANNEL_ID, show_id: 3, status: 'assigned', season: 1, episode: 7, source: 'title',
        pattern_id: 31, title_opt_out: false, episode_title: 'z', file_stem: 'S01E07 - z [v]',
      };
      VideoClassification.findAll.mockImplementation(async ({ where }) => (where.channel_id ? [{ youtube_id: 'v' }] : [vevo]));
      Video.findAll.mockImplementation(async ({ where }) => (where.youtubeId
        ? [{ id: 12, youtubeId: 'v', youTubeVideoName: 'BEYBLADE EN Episode 7: z', originalDate: '20200701', channel_id: 'UCvevo', filePath: '/d/v.mp4', audioFilePath: null, removed: false }]
        : []));
      await planner.planChannel({ channel, drafts: [draftShow('new:0')] });
      expect(titleMatcher.matchVideos.mock.calls[0][1]).toContainEqual(
        expect.objectContaining({ youtubeId: 'v', title: 'BEYBLADE EN Episode 7: z', downloaded: true, videoId: 12 })
      );
    });

    it('keeps the row of a classified video Youtarr has no other record of as stored', async () => {
      const orphan = {
        youtube_id: 'o', channel_id: CHANNEL_ID, show_id: 3, status: 'assigned', season: 1, episode: 9, source: 'title',
        pattern_id: 31, title_opt_out: false, episode_title: 'gone', file_stem: 'S01E09 - gone [o]',
      };
      VideoClassification.findAll.mockImplementation(async ({ where }) => (where.channel_id ? [{ youtube_id: 'o', episode_title: 'gone' }] : [orphan]));
      Video.findAll.mockResolvedValue([]);
      TvShow.findAll.mockResolvedValue([{ id: 3, kind: 'title', retired_at: null, name: 'Beyblade', folder_name: 'Beyblade', library_folder: 'TV Shows', channel_id: CHANNEL_ID }]);
      titleShowStore.listTitleShows.mockResolvedValue([{ id: 3, key: 'title:3', patterns: [{ id: 31, key: 'title:3#0' }] }]);
      const plan = await planner.planChannel({ channel, drafts: [draftShow('title:3')] });
      expect(plan.entries.find((entry) => entry.youtubeId === 'o').after).toMatchObject({ status: 'assigned', season: 1, episode: 9, keep: true });
    });

    it('reads a stored row with its show and pattern keys', async () => {
      VideoClassification.findAll.mockResolvedValue([{
        youtube_id: 'a', channel_id: CHANNEL_ID, show_id: 3, status: 'assigned', season: 1, episode: 20, source: 'title',
        pattern_id: 31, title_opt_out: false, episode_title: 'x', file_stem: 'S01E20 - x [a]', timestamp_source: 'timestamp',
      }]);
      TvShow.findAll.mockResolvedValue([{ id: 3, kind: 'title', retired_at: null, name: 'Beyblade', folder_name: 'Beyblade', library_folder: 'TV Shows', channel_id: CHANNEL_ID }]);
      titleShowStore.listTitleShows.mockResolvedValue([{ id: 3, key: 'title:3', patterns: [{ id: 31, key: 'title:3#0' }] }]);
      const plan = await planner.planChannel({ channel, drafts: [draftShow('title:3')] });
      expect(plan.entries.find((entry) => entry.youtubeId === 'a').before).toMatchObject({
        showKey: 'title:3', showKind: 'title', showActive: true, patternKey: 'title:3#0', patternId: 31, fileStem: 'S01E20 - x [a]',
        timestampSource: 'timestamp',
      });
    });
  });
});
