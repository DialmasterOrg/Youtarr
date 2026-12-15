jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock('../../configModule', () => ({
  getConfig: jest.fn(() => ({})),
  getDefaultSubfolder: jest.fn(() => ''),
  getJobsPath: jest.fn(),
  directoryPath: null,
  config: {},
}));
jest.mock('../../../models/video', () => ({ findAll: jest.fn() }));
jest.mock('../../../models/videoclassification', () => ({ findAll: jest.fn() }));
jest.mock('../../../models/tvshow', () => ({ findOne: jest.fn(), findAll: jest.fn() }));
jest.mock('../../../models/channel', () => ({ findOne: jest.fn(), findAll: jest.fn(), count: jest.fn() }));
jest.mock('../../../models/subfolder', () => ({ findAll: jest.fn() }));
jest.mock('../../../models/videowatchstatus', () => ({ findAll: jest.fn() }));
jest.mock('../../../models/channelvideo', () => ({ findAll: jest.fn().mockResolvedValue([]) }));
jest.mock('../movieNameRenderer', () => ({ renderMovieNames: jest.fn() }));
jest.mock('../followUp', () => ({ finishFiles: jest.fn() }));
jest.mock('../../mediaServers/serverRegistry', () => ({ getEnabledAdapters: jest.fn(() => []) }));
jest.mock('../../mediaServers/watchStatusHolds', () => ({ isHoldable: jest.fn(() => true), releaseUnmovedHolds: jest.fn() }));
jest.mock('../../titleFilterRegex', () => ({ classifyTitles: jest.fn(), checkPatterns: jest.fn() }));
jest.mock('../../tvShows/titleShowStore', () => ({ listTitleShows: jest.fn(), highWaterMarks: jest.fn() }));
jest.mock('../../tvShows/titlePlanner', () => ({ planChannel: jest.fn() }));
jest.mock('../../tvShows/titleShowSaver', () => ({ prepare: jest.fn(), saveForMove: jest.fn(), reclassify: jest.fn() }));

const fs = require('fs');
const os = require('os');
const path = require('path');
const { Op } = require('sequelize');

const ID = 'abcdefghijk';
const SECOND = 'bcdefghijkl';
// 2024-03-15 12:00:00 UTC
const TIMESTAMP = 1710504000;
const CHANNEL_STEM = `S2024E03151200 - Big Build [${ID}]`;

function matchesWhere(row, where) {
  const fieldsMatch = Object.entries(where).every(([key, value]) => {
    if (value === null) return row[key] === null || row[key] === undefined;
    if (Array.isArray(value)) return value.includes(row[key]);
    if (typeof value === 'object' && Op.ne in value) {
      return row[key] !== null && row[key] !== undefined && row[key] !== value[Op.ne];
    }
    return row[key] === value;
  });
  return fieldsMatch && (!where[Op.or] || where[Op.or].some((part) => matchesWhere(row, part)));
}

describe('reorganize titleRun', () => {
  let titleRun;
  let configModule;
  let Channel;
  let TvShow;
  let VideoClassification;
  let titleShowStore;
  let titlePlanner;
  let titleShowSaver;
  let titleFilterRegex;
  let root;
  let downloads;
  let videoRows;
  let classificationRows;
  let showRows;
  let channelRow;

  const touch = (relativePath) => {
    const full = path.join(downloads, relativePath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, 'x');
    return full;
  };
  const writeInfo = (youtubeId, info) => {
    fs.writeFileSync(path.join(root, 'jobs', 'info', `${youtubeId}.info.json`), JSON.stringify(info));
  };
  const videoRow = (filePath, overrides = {}) => ({
    id: 1, youtubeId: ID, channel_id: 'UC1', youTubeVideoName: 'Big Build', youTubeChannelName: 'Chan', originalDate: null,
    removed: false, filePath, fileSize: 1, audioFilePath: null, audioFileSize: null, video_resolution: null,
    last_downloaded_at: null, ...overrides,
  });
  const channelShowRow = { id: 5, channel_id: 'UC1', kind: 'channel', name: 'Chan', folder_name: 'Chan', library_folder: 'TV', retired_at: null };
  // A stored title show as titleShowStore.listTitleShows serializes it.
  const storedShow = (overrides = {}) => ({
    id: 9, key: 'title:9', channelId: 'UC1', name: 'Series', folderName: 'Series', libraryFolder: 'TV', position: 0,
    externalKey: 'k9', excludeTerms: [], seasonNames: {}, retired: false, retiredAt: null,
    patterns: [{ id: 21, key: 'title:9#0', position: 0, text: 'Ep {episode}', kind: 'simple', compiledRegex: 'x', filterRegex: 'x',
      seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title' }],
    ...overrides,
  });
  // The parts of a titlePlanner plan titlesOf reads.
  const titlePlan = (entries, storedShows = []) => ({
    entries,
    storedShows: new Map(storedShows.map((show) => [show.key, show])),
    highWater: new Map([['title:9|1', 3]]),
  });
  const assigned = (overrides = {}) => ({
    showKey: 'title:9', status: 'assigned', season: 1, episode: 5, source: 'title', patternKey: 'title:9#0',
    episodeTitle: 'T', titleOptOut: false, keep: false, ...overrides,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    jest.resetModules();
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'title-run-'));
    downloads = path.join(root, 'downloads');
    fs.mkdirSync(downloads);
    fs.mkdirSync(path.join(root, 'jobs', 'info'), { recursive: true });
    configModule = require('../../configModule');
    configModule.directoryPath = downloads;
    configModule.getJobsPath.mockReturnValue(path.join(root, 'jobs'));

    videoRows = [];
    classificationRows = [];
    showRows = [channelShowRow];
    channelRow = { channel_id: 'UC1', title: 'Chan', uploader: 'Chan', folder_name: 'Chan', sub_folder: 'TV', audio_format: null };
    require('../../../models/video').findAll.mockImplementation(async ({ where }) => videoRows.filter((row) => matchesWhere(row, where)));
    VideoClassification = require('../../../models/videoclassification');
    VideoClassification.findAll.mockImplementation(async ({ where }) => classificationRows.filter((row) => matchesWhere(row, where)));
    TvShow = require('../../../models/tvshow');
    TvShow.findOne.mockImplementation(async ({ where }) => showRows.find((row) => matchesWhere(row, where)) || null);
    TvShow.findAll.mockImplementation(async ({ where }) => showRows.filter((row) => matchesWhere(row, where)));
    Channel = require('../../../models/channel');
    Channel.findOne.mockImplementation(async ({ where }) => (where.channel_id === 'UC1' ? channelRow : null));
    // UCother uploads the collaboration videos below: a channel Youtarr knows.
    Channel.findAll.mockImplementation(async ({ where }) => [channelRow, { channel_id: 'UCother', folder_name: 'Other' }]
      .filter((row) => matchesWhere(row, where)));
    Channel.count.mockResolvedValue(0);
    require('../../../models/videowatchstatus').findAll.mockResolvedValue([]);

    const libraryLayouts = require('../../tvShows/libraryLayouts');
    libraryLayouts.noteFolder('TV', 'tv');
    libraryLayouts.noteFolder('TV2', 'tv');
    libraryLayouts.noteFolder('Kids', 'videos');

    titleShowStore = require('../../tvShows/titleShowStore');
    titleShowStore.listTitleShows.mockResolvedValue([]);
    titlePlanner = require('../../tvShows/titlePlanner');
    titleShowSaver = require('../../tvShows/titleShowSaver');
    titleFilterRegex = require('../../titleFilterRegex');
    writeInfo(ID, { id: ID, title: 'Big Build', timestamp: TIMESTAMP });
    writeInfo(SECOND, { id: SECOND, title: 'Second', timestamp: TIMESTAMP + 3600 });
    titleRun = require('../titleRun');
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  describe('resolveTitleChange', () => {
    test('answers the channel and the change\'s shows and overrides', async () => {
      const shows = [{ name: 'Series', patterns: [] }];

      await expect(titleRun.resolveTitleChange({ kind: 'titleShows', channelId: 'UC1', shows }))
        .resolves.toEqual({ channel: channelRow, rawShows: shows, rawOverrides: [] });
    });

    test.each([
      ['no channelId', { shows: [] }, 'channelId is required'],
      ['shows that are not a list', { channelId: 'UC1', shows: {} }, 'shows must be a list.'],
      ['51 shows', { channelId: 'UC1', shows: Array.from({ length: 51 }, () => ({})) }, 'A channel can have at most 50 shows.'],
      ['a show that is not an object', { channelId: 'UC1', shows: ['Series'] }, 'Each show must be an object.'],
      ['a show that is a list', { channelId: 'UC1', shows: [[]] }, 'Each show must be an object.'],
      ['overrides that are not a list', { channelId: 'UC1', shows: [], overrides: 'x' }, 'overrides must be a list.'],
      ['101 overrides', { channelId: 'UC1', shows: [], overrides: Array.from({ length: 101 }, () => ({})) },
        'At most 100 episode assignments at a time.'],
    ])('refuses %s with 400 before reading the channel', async (label, change, message) => {
      await expect(titleRun.resolveTitleChange({ kind: 'titleShows', ...change })).rejects.toMatchObject({ status: 400, message });
      expect(Channel.findOne).not.toHaveBeenCalled();
    });

    test('an unknown channel is a 404', async () => {
      await expect(titleRun.resolveTitleChange({ kind: 'titleShows', channelId: 'UCnone', shows: [] }))
        .rejects.toMatchObject({ status: 404, message: 'Channel not found' });
    });
  });

  describe('titlesOf', () => {
    test('a channel saved to a Videos folder has none, and nothing is read', async () => {
      await expect(titleRun.titlesOf({ ...channelRow, sub_folder: 'Kids' })).resolves.toBeNull();
      expect(titleShowStore.listTitleShows).not.toHaveBeenCalled();
    });

    test('a TV channel with no title show costs one cheap read: no Python, no planning (Review Focus 1)', async () => {
      await expect(titleRun.titlesOf(channelRow)).resolves.toBeNull();

      expect(titleShowStore.listTitleShows).toHaveBeenCalledTimes(1);
      expect(titleShowStore.listTitleShows).toHaveBeenCalledWith('UC1');
      expect(titlePlanner.planChannel).not.toHaveBeenCalled();
      expect(titleFilterRegex.classifyTitles).not.toHaveBeenCalled();
      expect(VideoClassification.findAll).not.toHaveBeenCalled();
      expect(TvShow.findAll).not.toHaveBeenCalled();
    });

    test('plans with the stored definitions and answers the shows, rows, patterns and marks', async () => {
      const show = storedShow();
      titleShowStore.listTitleShows.mockResolvedValue([show]);
      const gone = { key: 'title:8', id: 8, kind: 'title', active: false, name: 'Gone', folderName: 'Gone', libraryFolder: 'TV' };
      titlePlanner.planChannel.mockResolvedValue(titlePlan([
        { youtubeId: ID, after: assigned() },
        { youtubeId: SECOND, after: null },
      ], [{ key: 'channel:UC1', id: 5, kind: 'channel', active: true }, gone]));

      const titles = await titleRun.titlesOf(channelRow);

      expect(titlePlanner.planChannel).toHaveBeenCalledWith({
        channel: channelRow, drafts: [show], overrides: new Map(), onlyIds: null, downloadsDir: downloads,
      });
      expect(titles.shows).toEqual([
        { key: 'title:9', id: 9, name: 'Series', folderName: 'Series', libraryFolder: 'TV', active: true },
        { key: 'title:8', id: 8, name: 'Gone', folderName: 'Gone', libraryFolder: 'TV', active: false },
      ]);
      expect(titles.rows).toEqual(new Map([[ID, assigned()], [SECOND, null]]));
      expect(titles.patterns).toEqual(new Map([['title:9#0', { id: 21, seasonSource: 'fixed', episodeSource: 'title' }]]));
      expect(titles.highWater).toEqual(new Map([['title:9|1', 3]]));
    });

    test('for a run, classifies only the downloaded videos still waiting for their number; every other row stays as stored', async () => {
      titleShowStore.listTitleShows.mockResolvedValue([storedShow()]);
      titlePlanner.planChannel.mockResolvedValue(titlePlan([]));
      classificationRows = [
        { youtube_id: ID, channel_id: 'UC1', status: 'pending_number' },
        // Listed, waiting for its download: nothing to classify for a move.
        { youtube_id: SECOND, channel_id: 'UC1', status: 'pending_number' },
        { youtube_id: 'ccccccccccc', channel_id: 'UC1', status: 'assigned' },
      ];
      videoRows = [videoRow(touch(`__TV/Chan/Big Build [${ID}].mp4`))];

      await titleRun.titlesOf(channelRow, { asStored: true });

      // (objectContaining compares two Sets as equal whatever they hold.)
      expect(titlePlanner.planChannel.mock.calls[0][0].onlyIds).toEqual(new Set([ID]));
    });

    test('plans title shows still in another TV shows folder where the channel takes them, under a free folder name', async () => {
      titleShowStore.listTitleShows.mockResolvedValue([
        storedShow({ libraryFolder: 'TV' }),
        storedShow({ id: 10, key: 'title:10', name: 'Free', folderName: 'Free', libraryFolder: 'TV', patterns: [] }),
      ]);
      titlePlanner.planChannel.mockResolvedValue(titlePlan([]));
      showRows = [channelShowRow, { id: 40, channel_id: 'UC2', kind: 'channel', name: 'Series', folder_name: 'Series', library_folder: 'TV2' }];

      const titles = await titleRun.titlesOf({ ...channelRow, sub_folder: 'TV2' });

      expect(titlePlanner.planChannel.mock.calls[0][0].drafts.map((draft) => [draft.libraryFolder, draft.folderName])).toEqual([
        ['TV2', 'Series (UC1)'], ['TV2', 'Free'],
      ]);
      expect(titles.shows.map((show) => [show.libraryFolder, show.folderName])).toEqual([['TV2', 'Series (UC1)'], ['TV2', 'Free']]);
    });

    test('uses a given plan and drafts as they are, reading nothing', async () => {
      const draft = { ...storedShow(), id: null, key: 'new:0' };
      const plan = titlePlan([{ youtubeId: ID, after: assigned({ showKey: 'new:0', patternKey: 'new:0#0' }) }]);

      const titles = await titleRun.titlesOf(channelRow, { drafts: [draft], plan });

      expect(titleShowStore.listTitleShows).not.toHaveBeenCalled();
      expect(titlePlanner.planChannel).not.toHaveBeenCalled();
      expect(titles.shows).toEqual([{ key: 'new:0', id: null, name: 'Series', folderName: 'Series', libraryFolder: 'TV', active: true }]);
    });

    describe('with the real title planner', () => {
      // Downloaded as S01E05 of Series; the creator has since retitled it to "Ep 7".
      beforeEach(() => {
        titlePlanner.planChannel.mockImplementation(jest.requireActual('../../tvShows/titlePlanner').planChannel);
        titleShowStore.listTitleShows.mockResolvedValue([storedShow()]);
        titleShowStore.highWaterMarks.mockResolvedValue(new Map());
        showRows = [channelShowRow, { id: 9, channel_id: 'UC1', kind: 'title', name: 'Series', folder_name: 'Series', library_folder: 'TV' }];
        videoRows = [videoRow(touch(`__TV/Series/Season 01/S01E05 - T [${ID}].mp4`), { originalDate: '20240315' })];
        classificationRows = [{
          youtube_id: ID, channel_id: 'UC1', show_id: 9, status: 'assigned', season: 1, episode: 5, source: 'title',
          title_opt_out: false, pattern_id: 21, episode_title: 'T', file_stem: `S01E05 - T [${ID}]`, timestamp_source: null,
        }];
        require('../../../models/channelvideo').findAll.mockResolvedValue([
          { youtube_id: ID, title: 'Ep 7', publishedAt: '2024-03-15T12:00:00Z', youtube_removed: false, availability: null },
        ]);
        titleFilterRegex.classifyTitles.mockResolvedValue([{ index: 0, groups: { episode: '7' } }]);
      });

      test('a run (Retry, recover) keeps a stored number whose title changed since the save', async () => {
        const titles = await titleRun.titlesOf(channelRow, { asStored: true });

        expect(titleFilterRegex.classifyTitles).not.toHaveBeenCalled();
        expect(titles.rows.get(ID)).toEqual(expect.objectContaining({ showKey: 'title:9', status: 'assigned', season: 1, episode: 5 }));
      });

      test('the review classifies again and would renumber it', async () => {
        const titles = await titleRun.titlesOf(channelRow);

        expect(titleFilterRegex.classifyTitles).toHaveBeenCalledTimes(1);
        expect(titles.rows.get(ID)).toEqual(expect.objectContaining({ showKey: 'title:9', status: 'assigned', season: 1, episode: 7 }));
      });

      test('a run with no downloaded video waiting for its number starts no Python, even when the matcher would fail', async () => {
        // A year-season show: listed videos wait for their download as pending rows.
        const listed = ['ccccccccccc', 'ddddddddddd'];
        classificationRows = listed.map((youtubeId) => ({
          youtube_id: youtubeId, channel_id: 'UC1', show_id: 9, status: 'pending_number', season: null, episode: null,
          source: null, title_opt_out: false, pattern_id: 21, episode_title: null, file_stem: null, timestamp_source: null,
        }));
        videoRows = [];
        require('../../../models/channelvideo').findAll.mockResolvedValue(listed.map((youtubeId) => ({
          youtube_id: youtubeId, title: 'Ep 3', publishedAt: '2024-03-15T12:00:00Z', youtube_removed: false, availability: null,
        })));
        titleFilterRegex.classifyTitles.mockRejectedValue(new Error('Traceback: /usr/src/app/server/utils/title-filter-regex.py'));

        const titles = await titleRun.titlesOf(channelRow, { asStored: true });

        expect(titleFilterRegex.classifyTitles).not.toHaveBeenCalled();
        expect(titles.rows.get('ccccccccccc')).toEqual(expect.objectContaining({ status: 'pending_number' }));
      });

      test('another channel\'s download listed here gets no title row, and no plan of this channel moves its file', async () => {
        const COLLAB = 'eeeeeeeeeee';
        const collabPath = touch(`__Other/Other/Ep 7 [${COLLAB}].mp4`);
        videoRows = [...videoRows, videoRow(collabPath, { id: 9, youtubeId: COLLAB, channel_id: 'UCother', originalDate: '20240315' })];
        require('../../../models/channelvideo').findAll.mockResolvedValue([
          { youtube_id: ID, title: 'Ep 5', publishedAt: '2024-03-15T12:00:00Z', youtube_removed: false, availability: null },
          { youtube_id: COLLAB, title: 'Ep 7', publishedAt: '2024-03-16T12:00:00Z', youtube_removed: false, availability: null },
        ]);
        titleFilterRegex.classifyTitles.mockImplementation(async (entries, titles) => titles.map((title) => ({
          index: 0, groups: { episode: title.replace('Ep ', '') },
        })));

        const review = await titleRun.titlesOf(channelRow);
        const run = await titleRun.titlesOf(channelRow, { asStored: true });
        const plan = await require('../channelPlan').planChannel({ channel: channelRow, subFolder: 'TV', titles: review });

        expect([review.rows.has(COLLAB), run.rows.has(COLLAB)]).toEqual([false, false]);
        expect(titleFilterRegex.classifyTitles.mock.calls[0][1]).toEqual(['Ep 5']);
        expect([...plan.items, ...plan.problems].map((entry) => entry.youtubeId)).not.toContain(COLLAB);
        expect(fs.existsSync(collabPath)).toBe(true);
      });

      test('a run leaves that video in place', async () => {
        const titles = await titleRun.titlesOf(channelRow, { asStored: true });
        const plan = await require('../channelPlan').planChannel({ channel: channelRow, subFolder: 'TV', titles });

        expect([plan.items, plan.unchanged]).toEqual([[], 1]);
      });
    });

    test('a Python failure is passed on for the run to stop', async () => {
      titleShowStore.listTitleShows.mockResolvedValue([storedShow()]);
      const failure = new Error('Traceback /usr/src/app/server/utils/title-filter-regex.py');
      titlePlanner.planChannel.mockRejectedValue(failure);

      await expect(titleRun.titlesOf(channelRow)).rejects.toBe(failure);
    });
  });

  describe('previewTitleShows', () => {
    const change = (shows = [{ name: 'New' }], overrides = []) => ({ kind: 'titleShows', channelId: 'UC1', shows, overrides });
    const newDraft = {
      id: null, key: 'new:0', position: 0, name: 'New', folderName: 'New', libraryFolder: 'TV', excludeTerms: [], seasonNames: {},
      patterns: [{ key: 'new:0#0', seasonSource: 'fixed', episodeSource: 'title' }],
    };
    const THIRD = 'ccccccccccc';
    // The stored row of an episode of Series (show 9), as the title planner reads it (`before`) and as the table holds it.
    const before = (episode) => ({
      showKey: 'title:9', showId: 9, showKind: 'title', showActive: true, status: 'assigned', season: 1, episode, source: 'title',
    });
    const storedEpisode = (youtubeId, episode) => ({
      youtube_id: youtubeId, channel_id: 'UC1', show_id: 9, status: 'assigned', season: 1, episode, source: 'title',
      timestamp_source: null, episode_title: 'T', file_stem: `S01E0${episode} - T [${youtubeId}]`,
    });
    const inSeries = (youtubeId, episode, n) => videoRow(
      touch(`__TV/Series/Season 01/S01E0${episode} - T [${youtubeId}].mp4`), { id: n, youtubeId },
    );
    const series = { key: 'title:9', id: 9, kind: 'title', active: true, name: 'Series', folderName: 'Series', libraryFolder: 'TV' };
    const seriesDraft = (overrides = {}) => ({
      ...newDraft, id: 9, key: 'title:9', name: 'Series', folderName: 'Series',
      patterns: [{ id: 21, key: 'title:9#0', seasonSource: 'fixed', episodeSource: 'title' }], ...overrides,
    });
    const showOf = (preview) => preview.shows[0];

    test('a kept show whose episode changes number and one that stops matching: one renumbered, one leaving', async () => {
      classificationRows = [storedEpisode(ID, 5), storedEpisode(SECOND, 7)];
      videoRows = [inSeries(ID, 5, 1), inSeries(SECOND, 7, 2)];
      titleShowSaver.prepare.mockResolvedValue({
        drafts: [seriesDraft()],
        overrides: new Map(),
        plan: titlePlan([
          { youtubeId: ID, before: before(5), after: assigned({ episode: 6 }) },
          { youtubeId: SECOND, before: before(7), after: null },
        ], [series]),
      });

      const preview = await titleRun.previewTitleShows(change());

      expect(preview.shows).toEqual([{
        key: 'title:9', name: 'Series', folderName: 'Series', action: 'keep', items: 1,
        arriving: 0, renumbered: 1, leaving: 1, folderChanged: false,
      }]);
      expect(preview.items.map((item) => item.to)).toEqual([
        path.join('__TV', 'Series', 'Season 01', `S01E06 - T [${ID}].mp4`),
        path.join('__TV', 'Chan', 'Season 2024', `S2024E03151300 - Second [${SECOND}].mp4`),
      ]);
    });

    test('a waiting episode settled as a duplicate is counted once, as a duplicate, never as leaving its show', async () => {
      // THIRD holds S2024E05 in place; SECOND waits for its number, claims E05 too and becomes a duplicate.
      classificationRows = [
        storedEpisode(ID, 7),
        { ...storedEpisode(SECOND, 0), status: 'pending_number', season: null, episode: null, source: null, file_stem: null },
        { ...storedEpisode(THIRD, 5), season: 2024, file_stem: `S2024E05 - T [${THIRD}]` },
      ];
      videoRows = [
        inSeries(ID, 7, 1),
        videoRow(touch(`__TV/Chan/Second [${SECOND}].mp4`), { id: 2, youtubeId: SECOND }),
        videoRow(touch(`__TV/Series/Season 2024/S2024E05 - T [${THIRD}].mp4`), { id: 3, youtubeId: THIRD }),
      ];
      const yearPattern = { id: 22, key: 'title:9#2', seasonSource: 'year', episodeSource: 'title' };
      titleShowSaver.prepare.mockResolvedValue({
        drafts: [seriesDraft({ patterns: [...seriesDraft().patterns, yearPattern] })],
        overrides: new Map(),
        plan: titlePlan([
          { youtubeId: ID, before: before(7), after: null },
          {
            youtubeId: SECOND,
            before: { ...before(null), status: 'pending_number', season: null },
            after: { showKey: 'title:9', status: 'pending_number', season: null, episode: null, source: null, patternKey: 'title:9#2', titleEpisode: 5 },
          },
          {
            youtubeId: THIRD,
            before: { ...before(5), season: 2024 },
            after: assigned({ season: 2024, episode: 5, patternKey: 'title:9#2', keep: true }),
          },
        ], [series]),
      });

      const preview = await titleRun.previewTitleShows(change());

      expect(preview.items.map((item) => [item.youtubeId, item.flags])).toEqual([[ID, []], [SECOND, ['duplicate']]]);
      expect(showOf(preview)).toEqual(expect.objectContaining({ arriving: 0, renumbered: 0, leaving: 1 }));
      expect(preview.totals).toEqual(expect.objectContaining({ moving: 2, duplicates: 1, unchanged: 1 }));
      // No other item goes to the channel's own show in this fixture.
      const byShows = preview.shows.reduce((sum, show) => sum + show.arriving + show.renumbered + show.leaving, 0);
      expect(preview.totals.moving).toBe(byShows + preview.totals.duplicates);
    });

    test('a show whose folder name changes moves its episodes as renumbered, folder changed', async () => {
      classificationRows = [storedEpisode(ID, 1), storedEpisode(SECOND, 2), storedEpisode(THIRD, 3)];
      videoRows = [inSeries(ID, 1, 1), inSeries(SECOND, 2, 2), inSeries(THIRD, 3, 3)];
      titleShowSaver.prepare.mockResolvedValue({
        drafts: [seriesDraft({ folderName: 'Series 2' })],
        overrides: new Map(),
        plan: titlePlan([1, 2, 3].map((episode) => ({
          youtubeId: [ID, SECOND, THIRD][episode - 1], before: before(episode), after: assigned({ episode, keep: true }),
        })), [series]),
      });

      const preview = await titleRun.previewTitleShows(change());

      expect(showOf(preview)).toEqual(expect.objectContaining({
        action: 'rename', folderChanged: true, items: 3, arriving: 0, renumbered: 3, leaving: 0,
      }));
    });

    test('a name-only rename changes no folder and moves nothing', async () => {
      classificationRows = [storedEpisode(ID, 5)];
      videoRows = [inSeries(ID, 5, 1)];
      titleShowSaver.prepare.mockResolvedValue({
        drafts: [seriesDraft({ name: 'Renamed' })],
        overrides: new Map(),
        plan: titlePlan([{ youtubeId: ID, before: before(5), after: assigned({ keep: true }) }], [series]),
      });

      const preview = await titleRun.previewTitleShows(change());

      expect(showOf(preview)).toEqual(expect.objectContaining({
        action: 'rename', folderChanged: false, items: 0, arriving: 0, renumbered: 0, leaving: 0,
      }));
    });

    test('a removed show with two downloaded episodes says both go back', async () => {
      classificationRows = [storedEpisode(ID, 5), storedEpisode(SECOND, 6)];
      videoRows = [inSeries(ID, 5, 1), inSeries(SECOND, 6, 2)];
      titleShowSaver.prepare.mockResolvedValue({
        drafts: [],
        overrides: new Map(),
        plan: titlePlan([
          { youtubeId: ID, before: before(5), after: null },
          { youtubeId: SECOND, before: before(6), after: null },
        ], [series]),
      });

      const preview = await titleRun.previewTitleShows(change([]));

      expect(preview.shows).toEqual([{
        key: 'title:9', name: 'Series', folderName: 'Series', action: 'remove', items: 0,
        arriving: 0, renumbered: 0, leaving: 2, folderChanged: false,
      }]);
    });

    test('counts the date episodes numbered from their upload day', async () => {
      writeInfo(ID, { id: ID, title: 'Big Build', upload_date: '20240315' });
      videoRows = [videoRow(touch(`__TV/Chan/Big Build [${ID}].mp4`))];
      titleShowSaver.prepare.mockResolvedValue({
        drafts: [{ ...newDraft, patterns: [{ key: 'new:0#0', seasonSource: 'year', episodeSource: 'date' }] }],
        overrides: new Map(),
        plan: titlePlan([{
          youtubeId: ID, before: null,
          after: { showKey: 'new:0', status: 'pending_number', season: null, episode: null, source: null, patternKey: 'new:0#0' },
        }]),
      });

      const preview = await titleRun.previewTitleShows(change());

      expect(preview.totals).toEqual(expect.objectContaining({ uploadDateOnly: 1, toShows: 1 }));
      expect(showOf(preview)).toEqual(expect.objectContaining({ arriving: 1, renumbered: 0 }));
    });

    test('a new show matching two downloaded videos takes both into its folder', async () => {
      videoRows = [
        videoRow(touch(`__TV/Chan/Season 2024/${CHANNEL_STEM}.mp4`)),
        videoRow(touch(`__TV/Chan/Season 2024/S2024E03151300 - Second [${SECOND}].mp4`), { id: 2, youtubeId: SECOND, youTubeVideoName: 'Second' }),
      ];
      titleShowSaver.prepare.mockResolvedValue({
        drafts: [newDraft],
        overrides: new Map(),
        plan: titlePlan([
          { youtubeId: ID, after: assigned({ showKey: 'new:0', patternKey: 'new:0#0', episode: 1, episodeTitle: 'One' }) },
          { youtubeId: SECOND, after: assigned({ showKey: 'new:0', patternKey: 'new:0#0', episode: 2, episodeTitle: 'Two' }) },
        ], [{ key: 'channel:UC1', id: 5, kind: 'channel', active: true, name: 'Chan', folderName: 'Chan', libraryFolder: 'TV' }]),
      });

      const preview = await titleRun.previewTitleShows(change());

      expect(titleShowSaver.prepare).toHaveBeenCalledWith({ channel: channelRow, rawShows: [{ name: 'New' }], rawOverrides: [] });
      expect(preview).toEqual(expect.objectContaining({
        kind: 'titleShows',
        label: 'Chan',
        needed: true,
        change: { kind: 'titleShows', channelId: 'UC1', shows: [{ name: 'New' }], overrides: [] },
        shows: [{
          key: 'new:0', name: 'New', folderName: 'New', action: 'create', items: 2,
          arriving: 2, renumbered: 0, leaving: 0, folderChanged: false,
        }],
        blocked: null,
      }));
      expect(preview.channel).toEqual({
        channelId: 'UC1', name: 'Chan', from: { layout: 'tv', libraryFolder: 'TV' }, to: { layout: 'tv', libraryFolder: 'TV' },
      });
      expect(preview.items.map((item) => [item.to, item.episode, item.flags])).toEqual([
        [path.join('__TV', 'New', 'Season 01', `S01E01 - One [${ID}].mp4`), 'S01E01', ['to-show']],
        [path.join('__TV', 'New', 'Season 01', `S01E02 - Two [${SECOND}].mp4`), 'S01E02', ['to-show']],
      ]);
      expect(preview.totals).toEqual(expect.objectContaining({ moving: 2, toShows: 2, unchanged: 0, problems: 0 }));
      expect(preview.watchState).toEqual([]);
    });

    test('a removed show gives its episodes back to the channel\'s own show', async () => {
      const series = { key: 'title:9', id: 9, kind: 'title', active: true, name: 'Series', folderName: 'Series', libraryFolder: 'TV' };
      classificationRows = [{
        youtube_id: ID, channel_id: 'UC1', show_id: 9, status: 'assigned', season: 1, episode: 5, source: 'title',
        timestamp_source: null, episode_title: 'T', file_stem: `S01E05 - T [${ID}]`,
      }];
      videoRows = [videoRow(touch(`__TV/Series/Season 01/S01E05 - T [${ID}].mp4`))];
      titleShowSaver.prepare.mockResolvedValue({
        drafts: [], overrides: new Map(), plan: titlePlan([{ youtubeId: ID, before: before(5), after: null }], [series]),
      });

      const preview = await titleRun.previewTitleShows(change([]));

      expect(preview.shows).toEqual([{
        key: 'title:9', name: 'Series', folderName: 'Series', action: 'remove', items: 0,
        arriving: 0, renumbered: 0, leaving: 1, folderChanged: false,
      }]);
      expect(preview.items.map((item) => [item.to, item.flags])).toEqual([
        [path.join('__TV', 'Chan', 'Season 2024', `${CHANNEL_STEM}.mp4`), []],
      ]);
    });

    // Released from Series and not moved yet (its move failed, or a direct save
    // left its file elsewhere): it is in no show, so the restored show gains it.
    test('a video released from a show that the show takes back arrives, it is not renumbered', async () => {
      classificationRows = [{
        youtube_id: ID, channel_id: 'UC1', show_id: 9, status: 'released', season: null, episode: null, source: null,
        timestamp_source: null, episode_title: 'T', file_stem: null,
      }];
      videoRows = [videoRow(touch(`__TV/Series/Season 01/S01E05 - T [${ID}].mp4`))];
      const released = { ...before(null), status: 'released', season: null, source: null };
      titleShowSaver.prepare.mockResolvedValue({
        drafts: [seriesDraft()],
        overrides: new Map(),
        plan: titlePlan([{ youtubeId: ID, before: released, after: assigned() }], [{ ...series, active: false }]),
      });

      const preview = await titleRun.previewTitleShows(change());

      expect(showOf(preview)).toEqual(expect.objectContaining({ action: 'create', items: 1, arriving: 1, renumbered: 0, leaving: 0 }));
    });

    // Seen live: SECOND lost S01E02 to ID, was given S01E03 by hand, and goes
    // back to automatic; its title claims S01E02 again, which ID holds. The
    // real title planner and channelPlan.
    test('back to automatic on a hand-numbered episode whose title episode another video holds counts it once, as a duplicate', async () => {
      const realPlanner = jest.requireActual('../../tvShows/titlePlanner');
      titleShowStore.listTitleShows.mockResolvedValue([storedShow()]);
      titleShowStore.highWaterMarks.mockResolvedValue(new Map());
      showRows = [channelShowRow, { id: 9, channel_id: 'UC1', kind: 'title', name: 'Series', folder_name: 'Series', library_folder: 'TV' }];
      classificationRows = [
        { ...storedEpisode(ID, 2), pattern_id: 21, title_opt_out: false },
        { ...storedEpisode(SECOND, 3), source: 'manual', pattern_id: null, title_opt_out: false },
      ];
      videoRows = [inSeries(ID, 2, 1), inSeries(SECOND, 3, 2)];
      require('../../../models/channelvideo').findAll.mockResolvedValue([
        { youtube_id: ID, title: 'Ep 2', publishedAt: '2024-03-14T12:00:00Z', youtube_removed: false, availability: null },
        { youtube_id: SECOND, title: 'Ep 2 again', publishedAt: '2024-03-15T12:00:00Z', youtube_removed: false, availability: null },
      ]);
      titleFilterRegex.classifyTitles.mockImplementation(async (entries, titles) => titles.map(() => ({ index: 0, groups: { episode: '2' } })));
      titleShowSaver.prepare.mockImplementation(async ({ channel }) => {
        const drafts = [storedShow()];
        const overrides = new Map([[SECOND, { reset: true }]]);
        return { drafts, overrides, plan: await realPlanner.planChannel({ channel, drafts, overrides, downloadsDir: downloads }) };
      });

      const preview = await titleRun.previewTitleShows(change([storedShow()], [{ youtubeId: SECOND, automatic: true }]));

      expect(preview.items.map((item) => [item.youtubeId, item.flags])).toEqual([[SECOND, ['duplicate']]]);
      expect(preview.totals).toEqual(expect.objectContaining({ moving: 1, duplicates: 1, unchanged: 1 }));
      expect(showOf(preview)).toEqual(expect.objectContaining({ key: 'title:9', arriving: 0, renumbered: 0, leaving: 0 }));
    });

    test('names a kept show keep, a changed one rename and a restored one create', async () => {
      const stored = (id, name, active = true) => ({
        key: `title:${id}`, id, kind: 'title', active, name, folderName: name, libraryFolder: 'TV',
      });
      const draft = (id, name, folderName = name) => ({ ...newDraft, id, key: `title:${id}`, name, folderName });
      titleShowSaver.prepare.mockResolvedValue({
        drafts: [draft(1, 'Same'), draft(2, 'Renamed'), draft(3, 'Moved', 'Other folder'), draft(4, 'Back')],
        overrides: new Map(),
        plan: titlePlan([], [stored(1, 'Same'), stored(2, 'Old name'), stored(3, 'Moved'), stored(4, 'Back', false)]),
      });

      const preview = await titleRun.previewTitleShows(change());

      expect(preview.shows.map((show) => [show.key, show.action])).toEqual([
        ['title:1', 'keep'], ['title:2', 'rename'], ['title:3', 'rename'], ['title:4', 'create'],
      ]);
    });

    test('a change whose only mover cannot move (its file is missing) still needs the move, so it can be saved', async () => {
      videoRows = [videoRow(path.join(downloads, '__TV', 'Chan', 'Season 2024', `${CHANNEL_STEM}.mp4`))];
      titleShowSaver.prepare.mockResolvedValue({
        drafts: [newDraft],
        overrides: new Map(),
        plan: {
          ...titlePlan([{ youtubeId: ID, after: assigned({ showKey: 'new:0', patternKey: 'new:0#0', episode: 1, episodeTitle: 'One' }) }]),
          requiresReorganize: true,
        },
      });

      const preview = await titleRun.previewTitleShows(change());

      expect([preview.needed, preview.items]).toEqual([true, []]);
      expect(preview.problems).toEqual([expect.objectContaining({ youtubeId: ID, problem: 'missing' })]);
    });

    test('nothing downloaded needs no move', async () => {
      titleShowSaver.prepare.mockResolvedValue({
        drafts: [newDraft], overrides: new Map(), plan: { ...titlePlan([]), requiresReorganize: false },
      });

      const preview = await titleRun.previewTitleShows(change());

      expect([preview.needed, preview.items, preview.shows[0].items]).toEqual([false, [], 0]);
    });

    test('passes the saver\'s refusal of a channel that is not a TV show on', async () => {
      channelRow.sub_folder = 'Kids';
      const refusal = Object.assign(new Error('Shows need this channel to be a TV show. Switch it in Channel Settings > TV Show first.'), {
        status: 409, code: 'NOT_A_TV_CHANNEL',
      });
      titleShowSaver.prepare.mockRejectedValue(refusal);

      await expect(titleRun.previewTitleShows(change())).rejects.toBe(refusal);
    });

    test('refuses a malformed change before preparing anything', async () => {
      await expect(titleRun.previewTitleShows({ kind: 'titleShows', channelId: 'UC1', shows: 'x' })).rejects.toMatchObject({ status: 400 });
      expect(titleShowSaver.prepare).not.toHaveBeenCalled();
    });
  });

  describe('titleJob', () => {
    test('is a channel-scoped job whose save writes the definitions for the move', async () => {
      const rawShows = [{ name: 'Series' }];
      const rawOverrides = [{ youtubeId: ID, notAnEpisode: true }];
      titleShowSaver.saveForMove.mockResolvedValue(undefined);

      const job = titleRun.titleJob(channelRow, { rawShows, rawOverrides });
      await job.save(job);

      expect(job).toEqual(expect.objectContaining({
        kind: 'titleShows', scope: 'UC1', channelId: 'UC1', label: 'Chan', channel: channelRow, subFolder: 'TV', folder: 'TV',
      }));
      expect(titleShowSaver.saveForMove).toHaveBeenCalledWith({ channel: channelRow, rawShows, rawOverrides });
    });

    test('a job for a retry or a resumed run saves nothing', () => {
      expect(titleRun.titleJob(channelRow).save).toBeNull();
    });
  });

  describe('reclassifyAfterSave', () => {
    test('classifies again with the channel row as saved', async () => {
      channelRow = { ...channelRow, sub_folder: 'TV2' };

      await titleRun.reclassifyAfterSave('UC1');

      expect(titleShowSaver.reclassify).toHaveBeenCalledWith({ channel: channelRow });
    });

    test('logs a failure and goes on', async () => {
      const failure = new Error('python: /usr/src/app crashed');
      titleShowSaver.reclassify.mockRejectedValue(failure);

      await expect(titleRun.reclassifyAfterSave('UC1')).resolves.toBeUndefined();
      expect(require('../../../logger').warn).toHaveBeenCalledWith(expect.objectContaining({ err: failure, channelId: 'UC1' }), expect.any(String));
    });

    test('does nothing for a channel that is gone', async () => {
      await titleRun.reclassifyAfterSave('UCnone');

      expect(titleShowSaver.reclassify).not.toHaveBeenCalled();
    });
  });

  // A downloaded episode whose Videos row names another channel (a VEVO or
  // Topic upload, a collaboration) is this channel's only through its row.
  // The real title planner, row writer, date allocator and channelPlan over
  // an in-memory table.
  describe('a downloaded episode released from its title show (M1)', () => {
    const VEVO = 'UCvevo';
    const SHOW_PATH = `__TV/Series/Season 01/S01E05 - T [${ID}].mp4`;
    const CHANNEL_SHOW_PATH = `__TV/Chan/Season 2024/${CHANNEL_STEM}.mp4`;
    let realPlanner;
    let channelPlan;
    let writer;

    const destinations = (plan) => plan.items.map((item) => [item.youtubeId, path.relative(downloads, item.newVideoPath)]);
    // What saveForMove and a direct save write for a plan.
    const save = (plan) => writer.applyPlan({
      channel: channelRow,
      drafts: plan.drafts,
      plan,
      highWaterBefore: new Map(),
      transaction: 't',
      definitions: {
        showIds: new Map(plan.drafts.map((draft) => [draft.key, draft.id])),
        patternIds: new Map(plan.drafts.flatMap((draft) => draft.patterns.map((pattern) => [pattern.key, pattern.id]))),
      },
    });
    const removedShow = () => {
      titleShowStore.listTitleShows.mockImplementation(async (channelId, options = {}) => (
        options.includeRetired ? [storedShow({ retired: true })] : []
      ));
    };

    beforeEach(() => {
      jest.doMock('../../tvShows/episodeConflicts', () => ({
        recordDuplicate: jest.fn(),
        release: jest.fn(),
        clearErrorsForChannel: jest.fn(),
        duplicateIdsForChannel: jest.fn(async () => new Set()),
      }));
      VideoClassification.update = jest.fn(async (values, { where }) => {
        const hits = classificationRows.filter((row) => matchesWhere(row, where));
        for (const row of hits) Object.assign(row, values);
        return [hits.length];
      });
      VideoClassification.destroy = jest.fn(async ({ where }) => {
        const count = classificationRows.length;
        classificationRows = classificationRows.filter((row) => !matchesWhere(row, where));
        return count - classificationRows.length;
      });
      VideoClassification.create = jest.fn(async (values) => classificationRows.push({ ...values }));
      VideoClassification.findByPk = jest.fn(async (youtubeId) => {
        const row = classificationRows.find((entry) => entry.youtube_id === youtubeId);
        return row ? { ...row, update: async (values) => Object.assign(row, values) } : null;
      });
      realPlanner = jest.requireActual('../../tvShows/titlePlanner');
      titlePlanner.planChannel.mockImplementation(realPlanner.planChannel);
      channelPlan = require('../channelPlan');
      writer = require('../../tvShows/titleRowWriter');
      titleShowStore.listTitleShows.mockImplementation(async () => [storedShow()]);
      titleShowStore.highWaterMarks.mockResolvedValue(new Map());
      showRows = [channelShowRow, { id: 9, channel_id: 'UC1', kind: 'title', name: 'Series', folder_name: 'Series', library_folder: 'TV' }];
      videoRows = [videoRow(touch(SHOW_PATH), { channel_id: VEVO, originalDate: '20240315' })];
      classificationRows = [{
        youtube_id: ID, channel_id: 'UC1', show_id: 9, status: 'assigned', season: 1, episode: 5, source: 'title',
        title_opt_out: false, pattern_id: 21, episode_title: 'T', file_stem: `S01E05 - T [${ID}]`, timestamp_source: null,
      }];
      require('../../../models/channelvideo').findAll.mockResolvedValue([
        { youtube_id: ID, title: 'Ep 5', publishedAt: '2024-03-15T12:00:00Z', youtube_removed: false, availability: null },
      ]);
      // No pattern matches the title any more.
      titleFilterRegex.classifyTitles.mockResolvedValue([null]);
    });

    // Uniform: a downloaded video of the channel's own id keeps its row the same way.
    test.each([
      ['another channel (a VEVO upload)', VEVO],
      ['this channel', 'UC1'],
    ])('removing its show: the save keeps the row of a video uploaded by %s, and the run still moves and counts it', async (label, uploader) => {
      videoRows[0].channel_id = uploader;
      const review = await realPlanner.planChannel({ channel: channelRow, drafts: [], downloadsDir: downloads });
      const reviewPlan = await channelPlan.planChannel({
        channel: channelRow, subFolder: 'TV', titles: await titleRun.titlesOf(channelRow, { drafts: [], plan: review }),
      });

      await save(review);
      removedShow();
      const runTitles = await titleRun.titlesOf(channelRow, { asStored: true });
      const runPlan = await channelPlan.planChannel({ channel: channelRow, subFolder: 'TV', titles: runTitles });

      expect(review.entries.find((entry) => entry.youtubeId === ID)).toMatchObject({ moves: true, after: null });
      expect(destinations(reviewPlan)).toEqual([[ID, CHANNEL_SHOW_PATH]]);
      expect(classificationRows).toEqual([expect.objectContaining({
        youtube_id: ID, channel_id: 'UC1', show_id: 9, status: 'released', season: null, episode: null, source: null,
        pattern_id: null, file_stem: null, title_opt_out: false,
      })]);
      expect([destinations(runPlan), runPlan.totals.videos, runPlan.items[0].episode.show.key])
        .toEqual([[[ID, CHANNEL_SHOW_PATH]], 1, 'channel:UC1']);
    });

    test('the run numbers it into the channel\'s own show in place, and a restore plans it back into the show', async () => {
      await save(await realPlanner.planChannel({ channel: channelRow, drafts: [], downloadsDir: downloads }));
      removedShow();
      const runPlan = await channelPlan.planChannel({
        channel: channelRow, subFolder: 'TV', titles: await titleRun.titlesOf(channelRow, { asStored: true }),
      });
      // What the mover does for the item: its number first (over the kept row), then its files.
      const { assignDateEpisode } = require('../../tvShows/episodeAllocator');
      await assignDateEpisode({ show: { id: 5 }, youtubeId: ID, channelId: 'UC1', info: runPlan.items[0].episode.info });
      fs.rmSync(path.join(downloads, SHOW_PATH));
      videoRows[0].filePath = touch(CHANNEL_SHOW_PATH);

      titleShowStore.listTitleShows.mockImplementation(async () => [storedShow()]);
      titleFilterRegex.classifyTitles.mockResolvedValue([{ index: 0, groups: { episode: '5' } }]);
      const restore = await realPlanner.planChannel({ channel: channelRow, drafts: [storedShow()], downloadsDir: downloads });
      const restorePlan = await channelPlan.planChannel({
        channel: channelRow, subFolder: 'TV', titles: await titleRun.titlesOf(channelRow, { drafts: [storedShow()], plan: restore }),
      });

      expect(classificationRows).toEqual([expect.objectContaining({
        youtube_id: ID, channel_id: 'UC1', show_id: 5, status: 'assigned', season: 2024, episode: 3151200, file_stem: CHANNEL_STEM,
      })]);
      expect(restore.entries.find((entry) => entry.youtubeId === ID)).toMatchObject({
        moves: true, after: expect.objectContaining({ showKey: 'title:9', status: 'assigned', season: 1, episode: 5 }),
      });
      expect(restorePlan.items.map((item) => [
        item.youtubeId, path.dirname(path.relative(downloads, item.newVideoPath)), item.episode.show.key, item.episode.code,
      ])).toEqual([[ID, '__TV/Series/Season 01', 'title:9', 'S01E05']]);
    });

    test('a pattern edit it no longer matches is a direct save when its file is not at its episode name, and the next plan still has it', async () => {
      // Its number was stored but its files never moved (a run stopped before them).
      fs.rmSync(path.join(downloads, SHOW_PATH));
      videoRows[0].filePath = touch(CHANNEL_SHOW_PATH);
      const edited = storedShow({ patterns: [{ ...storedShow().patterns[0], text: 'Episode {episode}' }] });

      const plan = await realPlanner.planChannel({ channel: channelRow, drafts: [edited], downloadsDir: downloads });
      await save(plan);
      const next = await channelPlan.planChannel({
        channel: channelRow, subFolder: 'TV', titles: await titleRun.titlesOf(channelRow, { asStored: true }),
      });

      expect([plan.requiresReorganize, plan.entries.find((entry) => entry.youtubeId === ID).after]).toEqual([false, null]);
      expect(classificationRows).toEqual([expect.objectContaining({ youtube_id: ID, channel_id: 'UC1', status: 'released' })]);
      expect([next.totals.videos, destinations(next)]).toEqual([1, [[ID, CHANNEL_SHOW_PATH]]]);
    });

    test('a video with no Videos row (listed only) still loses its released row', async () => {
      videoRows = [];
      const plan = await realPlanner.planChannel({ channel: channelRow, drafts: [], downloadsDir: downloads });

      await save(plan);

      expect(classificationRows).toEqual([]);
    });

    // Flagged missing (an unmounted share), released in that state, found again by a rescan.
    test('a video whose Videos row is flagged missing keeps its released row, so a rescan finding it gives it back', async () => {
      videoRows[0].removed = true;
      const plan = await realPlanner.planChannel({ channel: channelRow, drafts: [], downloadsDir: downloads });

      await save(plan);
      videoRows[0].removed = false;
      removedShow();
      const next = await channelPlan.planChannel({
        channel: channelRow, subFolder: 'TV', titles: await titleRun.titlesOf(channelRow, { asStored: true }),
      });

      expect([plan.requiresReorganize, plan.entries.find((entry) => entry.youtubeId === ID).after]).toEqual([false, null]);
      expect(classificationRows).toEqual([expect.objectContaining({ youtube_id: ID, channel_id: 'UC1', status: 'released' })]);
      expect([next.totals.videos, destinations(next)]).toEqual([1, [[ID, CHANNEL_SHOW_PATH]]]);
    });

    // Four uploads in one minute (2025-05-28 20:13), their ids in the reverse
    // order of their upload seconds. The review numbers them by upload time;
    // the run, moving items in id order through the real mover, must store
    // exactly the numbers the review listed.
    describe('four uploads in one minute', () => {
      const MINUTE = Date.UTC(2025, 4, 28, 20, 13) / 1000;
      const IDS = ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc', 'ddddddddddd'];
      const channelShowDir = () => path.join(downloads, '__TV', 'Chan');
      const reviewCodes = (plan) => new Map(plan.items.map((item) => [item.youtubeId, item.episode.code]));
      const storedCodes = () => new Map(classificationRows.map((row) => [row.youtube_id, `S${row.season}E${String(row.episode).padStart(8, '0')}`]));
      const runItems = async (plan) => {
        const { moveVideo } = require('../videoMover');
        for (const item of plan.items) await moveVideo(item, { show: channelShowRow, showDir: channelShowDir() });
      };
      const downloadedAs = (relativePath) => IDS.map((youtubeId, index) => videoRow(touch(relativePath(youtubeId, index)), {
        id: index + 1, youtubeId, youTubeVideoName: `Video ${index + 1}`, originalDate: '20250528',
      }));

      beforeEach(() => {
        // Uploaded at :40, :30, :20 and :10.
        IDS.forEach((youtubeId, index) => writeInfo(youtubeId, { id: youtubeId, title: `Video ${index + 1}`, timestamp: MINUTE + 40 - index * 10 }));
        require('../../../models/channelvideo').findAll.mockResolvedValue(IDS.map((youtubeId) => ({
          youtube_id: youtubeId, title: 'Ep', publishedAt: '2025-05-28T20:13:00Z', youtube_removed: false, availability: null,
        })));
        const Video = require('../../../models/video');
        Video.findByPk = jest.fn(async (id) => {
          const row = videoRows.find((entry) => entry.id === id);
          return row ? { ...row } : null;
        });
        Video.update = jest.fn(async (values, { where }) => {
          const hits = videoRows.filter((row) => row.id === where.id);
          for (const row of hits) Object.assign(row, values);
          return [hits.length];
        });
      });

      // The four as episodes of Series; answers the review of removing it, after saving that change.
      const reviewAndSaveRemoval = async () => {
        videoRows = downloadedAs((youtubeId, index) => `__TV/Series/Season 01/S01E0${index + 1} - T [${youtubeId}].mp4`);
        classificationRows = IDS.map((youtubeId, index) => ({
          youtube_id: youtubeId, channel_id: 'UC1', show_id: 9, status: 'assigned', season: 1, episode: index + 1, source: 'title',
          title_opt_out: false, pattern_id: 21, episode_title: 'T', file_stem: `S01E0${index + 1} - T [${youtubeId}]`, timestamp_source: null,
        }));
        const review = await realPlanner.planChannel({ channel: channelRow, drafts: [], downloadsDir: downloads });
        const reviewPlan = await channelPlan.planChannel({
          channel: channelRow, subFolder: 'TV', titles: await titleRun.titlesOf(channelRow, { drafts: [], plan: review }),
        });
        await save(review);
        removedShow();
        return reviewPlan;
      };
      const runPlanNow = async () => channelPlan.planChannel({
        channel: channelRow, subFolder: 'TV', titles: await titleRun.titlesOf(channelRow, { asStored: true }),
      });

      test('removing their title show: the run stores the numbers the review listed', async () => {
        const reviewPlan = await reviewAndSaveRemoval();

        await runItems(await runPlanNow());

        expect(reviewCodes(reviewPlan)).toEqual(new Map([
          ['ddddddddddd', 'S2025E05282013'], ['ccccccccccc', 'S2025E05282014'],
          ['bbbbbbbbbbb', 'S2025E05282015'], ['aaaaaaaaaaa', 'S2025E05282016'],
        ]));
        expect(storedCodes()).toEqual(reviewCodes(reviewPlan));
        expect(videoRows.map((row) => row.filePath)).toEqual(reviewPlan.items.map((item) => item.newVideoPath));
      });

      test('a run stopped after two items and planned again (Retry, a restart) stores the same numbers', async () => {
        const reviewPlan = await reviewAndSaveRemoval();

        await runItems({ items: (await runPlanNow()).items.slice(0, 2) });
        const resumed = await runPlanNow();
        await runItems(resumed);

        expect([resumed.items.length, resumed.unchanged]).toEqual([2, 2]);
        expect(storedCodes()).toEqual(reviewCodes(reviewPlan));
      });

      test('a channel switching from a Videos folder to TV show: the run stores the numbers the review listed', async () => {
        videoRows = downloadedAs((youtubeId, index) => `__Kids/Chan/Video ${index + 1} [${youtubeId}].mp4`);
        classificationRows = [];
        const reviewPlan = await channelPlan.planChannel({ channel: { ...channelRow, sub_folder: 'Kids' }, subFolder: 'TV' });

        // The folder is saved first; the run plans from the saved channel.
        await runItems(await channelPlan.planChannel({ channel: channelRow, subFolder: 'TV' }));

        expect(reviewCodes(reviewPlan).get('ddddddddddd')).toBe('S2025E05282013');
        expect(storedCodes()).toEqual(reviewCodes(reviewPlan));
        expect(videoRows.map((row) => row.filePath)).toEqual(reviewPlan.items.map((item) => item.newVideoPath));
      });
    });
  });
});
