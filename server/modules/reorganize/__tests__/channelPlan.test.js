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
jest.mock('../../../models/channel', () => ({ findAll: jest.fn(), findOne: jest.fn(), count: jest.fn() }));
jest.mock('../../../models/channelvideo', () => ({ findAll: jest.fn() }));
jest.mock('../../../models/subfolder', () => ({ findAll: jest.fn() }));
jest.mock('../movieNameRenderer', () => ({ renderMovieNames: jest.fn() }));

const fs = require('fs');
const os = require('os');
const path = require('path');
const { Op } = require('sequelize');

const ID = 'abcdefghijk';
const SECOND = 'bcdefghijkl';
// 2024-03-15 12:00:00 UTC
const TIMESTAMP = 1710504000;
const STEM = `S2024E03151200 - Big Build [${ID}]`;

// A LIKE pattern as a regex: `\` escapes the next character; the database folds case.
function likeRegex(pattern) {
  let source = '';
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    if (char === '\\') {
      index += 1;
      source += pattern[index].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    } else if (char === '%') source += '.*';
    else if (char === '_') source += '.';
    else source += char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${source}$`, 'i');
}

// The plain where clauses the planner and showStore send, evaluated like the database would.
function matchesWhere(row, where) {
  const fieldsMatch = Object.entries(where).every(([key, value]) => {
    if (value === null) return row[key] === null || row[key] === undefined;
    if (Array.isArray(value)) return value.includes(row[key]);
    if (typeof value === 'object' && Op.ne in value) {
      return row[key] !== null && row[key] !== undefined && row[key] !== value[Op.ne];
    }
    if (typeof value === 'object' && Op.like in value) return typeof row[key] === 'string' && likeRegex(value[Op.like]).test(row[key]);
    return row[key] === value;
  });
  return fieldsMatch && (!where[Op.or] || where[Op.or].some((part) => matchesWhere(row, part)));
}

describe('reorganize channelPlan', () => {
  let planner;
  let configModule;
  let movieNameRenderer;
  let root;
  let downloads;
  let videoRows;
  let classificationRows;
  let showRows;
  let channelRows;
  let listingRows;

  const touch = (relativePath, content = 'x') => {
    const full = path.join(downloads, relativePath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
    return full;
  };
  const inDownloads = (...segments) => path.join(downloads, ...segments);
  const writeInfo = (youtubeId, info) => {
    fs.writeFileSync(path.join(root, 'jobs', 'info', `${youtubeId}.info.json`), JSON.stringify(info));
  };
  const removeInfo = (youtubeId) => fs.rmSync(path.join(root, 'jobs', 'info', `${youtubeId}.info.json`), { force: true });

  const channel = {
    channel_id: 'UC1', title: 'Chan', uploader: 'Chan', folder_name: 'Chan', sub_folder: 'Kids', skip_video_folder: null,
  };
  const videoRow = (filePath, overrides = {}) => ({
    id: 1, youtubeId: ID, channel_id: 'UC1', youTubeVideoName: 'Big Build', youTubeChannelName: 'Chan', originalDate: null,
    removed: false, filePath, fileSize: 1, audioFilePath: null, audioFileSize: null, video_resolution: null,
    last_downloaded_at: null, ...overrides,
  });
  const activeShow = (overrides = {}) => ({
    id: 5, channel_id: 'UC1', kind: 'channel', name: 'Chan', folder_name: 'Chan', library_folder: 'TV', retired_at: null, ...overrides,
  });
  const storedEpisode = (overrides = {}) => ({
    youtube_id: ID, channel_id: 'UC1', show_id: 5, status: 'assigned', season: 2024, episode: 3151200, source: 'date',
    timestamp_source: 'timestamp', episode_title: 'Big Build', file_stem: STEM, ...overrides,
  });

  const planTo = (subFolder, forChannel = channel) => planner.planChannel({ channel: forChannel, subFolder });

  beforeEach(() => {
    jest.clearAllMocks();
    jest.resetModules();
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'channel-plan-'));
    downloads = path.join(root, 'downloads');
    fs.mkdirSync(downloads);
    fs.mkdirSync(path.join(root, 'jobs', 'info'), { recursive: true });

    configModule = require('../../configModule');
    configModule.directoryPath = downloads;
    configModule.getJobsPath.mockReturnValue(path.join(root, 'jobs'));

    videoRows = [];
    classificationRows = [];
    showRows = [];
    channelRows = [channel];
    listingRows = [];
    const Video = require('../../../models/video');
    const VideoClassification = require('../../../models/videoclassification');
    const TvShow = require('../../../models/tvshow');
    const Channel = require('../../../models/channel');
    const ChannelVideo = require('../../../models/channelvideo');
    Channel.findOne.mockImplementation(async ({ where }) => channelRows.find((row) => matchesWhere(row, where)) || null);
    Channel.findAll.mockImplementation(async ({ where }) => channelRows.filter((row) => matchesWhere(row, where)));
    Channel.count.mockResolvedValue(0);
    ChannelVideo.findAll.mockImplementation(async ({ where }) => listingRows.filter((row) => matchesWhere(row, where)));
    Video.findAll.mockImplementation(async ({ where }) => videoRows.filter((row) => matchesWhere(row, where)));
    VideoClassification.findAll.mockImplementation(async ({ where }) => classificationRows.filter((row) => matchesWhere(row, where)));
    TvShow.findOne.mockImplementation(async ({ where }) => showRows.find((row) => matchesWhere(row, where)) || null);
    TvShow.findAll.mockImplementation(async ({ where }) => showRows.filter((row) => matchesWhere(row, where)));

    const libraryLayouts = require('../../tvShows/libraryLayouts');
    libraryLayouts.noteFolder('TV', 'tv');
    libraryLayouts.noteFolder('TV2', 'tv');
    libraryLayouts.noteFolder('Kids', 'videos');
    libraryLayouts.noteFolder('Other', 'videos');

    movieNameRenderer = require('../movieNameRenderer');
    movieNameRenderer.renderMovieNames.mockResolvedValue(new Map());
    writeInfo(ID, { id: ID, title: 'Big Build', timestamp: TIMESTAMP });
    planner = require('../channelPlan');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  describe('scopeOf', () => {
    it('takes the channel\'s present rows and the rows classified to it', async () => {
      videoRows = [
        videoRow(touch(`__Kids/Chan/Own [${ID}].mp4`)),
        videoRow(touch(`__Kids/Chan/Vevo [${SECOND}].mp4`), { id: 2, youtubeId: SECOND, channel_id: 'UCvevo' }),
        videoRow(touch('__Kids/Other/Theirs [ccccccccccc].mp4'), { id: 3, youtubeId: 'ccccccccccc', channel_id: 'UC2' }),
      ];
      classificationRows = [storedEpisode({ youtube_id: SECOND })];

      const rows = await planner.scopeOf('UC1');

      expect(rows.map((row) => row.youtubeId)).toEqual([ID, SECOND]);
    });

    it('gives a row classified to another channel to that channel only', async () => {
      videoRows = [videoRow(touch(`__Kids/Chan/Theirs [${ID}].mp4`))];
      classificationRows = [storedEpisode({ channel_id: 'UC2', show_id: 8 })];

      const [ownScope, ownerScope] = [await planner.scopeOf('UC1'), await planner.scopeOf('UC2')];

      expect([ownScope, ownerScope.map((row) => row.youtubeId)]).toEqual([[], [ID]]);
    });

    it('leaves out a removed row', async () => {
      videoRows = [videoRow(inDownloads('__Kids', 'Chan', `Gone [${ID}].mp4`), { removed: true })];

      await expect(planner.scopeOf('UC1')).resolves.toEqual([]);
    });

    it('leaves out a row whose files are outside the downloads folder', async () => {
      videoRows = [videoRow(path.join(root, 'elsewhere', `Away [${ID}].mp4`))];

      await expect(planner.scopeOf('UC1')).resolves.toEqual([]);
    });

    describe('the owner a download stores', () => {
      const VEVO = 'UCvevo';

      it('gives a row its stored owner, not its uploader', async () => {
        videoRows = [videoRow(touch(`__Kids/Chan/Song [${ID}].mp4`), { channel_id: VEVO, owner_channel_id: 'UC1' })];
        channelRows = [channel, { channel_id: VEVO, folder_name: 'Vevo' }];

        const [ownerScope, uploaderScope] = [await planner.scopeOf('UC1'), await planner.scopeOf(VEVO)];

        expect([ownerScope.map((row) => row.youtubeId), uploaderScope]).toEqual([[ID], []]);
      });

      it('leaves out a row of this uploader stored for another channel', async () => {
        videoRows = [videoRow(touch(`__Kids/Chan/Song [${ID}].mp4`), { owner_channel_id: 'UC2' })];

        const [uploaderScope, ownerScope] = [await planner.scopeOf('UC1'), await planner.scopeOf('UC2')];

        expect([uploaderScope, ownerScope.map((row) => row.youtubeId)]).toEqual([[], [ID]]);
      });

      it('judges a classified row by its classification whatever its owner says', async () => {
        videoRows = [videoRow(touch(`__Kids/Chan/Song [${ID}].mp4`), { channel_id: VEVO, owner_channel_id: 'UC1' })];
        classificationRows = [storedEpisode({ channel_id: 'UC2', show_id: 8 })];
        channelRows = [channel, { channel_id: 'UC2', folder_name: 'Two' }];

        const [storedOwnerScope, classifiedScope] = [await planner.scopeOf('UC1'), await planner.scopeOf('UC2')];

        expect([storedOwnerScope, classifiedScope.map((row) => row.youtubeId)]).toEqual([[], [ID]]);
      });
    });

    describe('downloads made before owners were stored', () => {
      const VEVO = 'UCvevo';

      it('takes a listed download of an untracked uploader', async () => {
        videoRows = [videoRow(touch(`__Other/Vevo/Song [${ID}].mp4`), { channel_id: VEVO })];
        listingRows = [{ youtube_id: ID, channel_id: 'UC1' }];

        const rows = await planner.scopeOf('UC1');

        expect(rows.map((row) => row.youtubeId)).toEqual([ID]);
      });

      it('takes an unlisted download in a Videos folder under the channel\'s folder name', async () => {
        videoRows = [videoRow(touch(`__Other/Chan/Song [${ID}].mp4`), { channel_id: VEVO })];

        const rows = await planner.scopeOf('UC1');

        expect(rows.map((row) => row.youtubeId)).toEqual([ID]);
      });

      it('never takes a download whose uploader has a channels row', async () => {
        videoRows = [videoRow(touch(`__Other/Chan/Song [${ID}].mp4`), { channel_id: VEVO })];
        listingRows = [{ youtube_id: ID, channel_id: 'UC1' }];
        channelRows = [channel, { channel_id: VEVO, folder_name: 'Vevo', enabled: false }];

        await expect(planner.scopeOf('UC1')).resolves.toEqual([]);
      });

      it('never puts a download two channels list in either scope', async () => {
        videoRows = [videoRow(touch(`__Other/Vevo/Song [${ID}].mp4`), { channel_id: VEVO })];
        listingRows = [{ youtube_id: ID, channel_id: 'UC1' }, { youtube_id: ID, channel_id: 'UC2' }];
        channelRows = [channel, { channel_id: 'UC2', folder_name: 'Two' }];

        await expect(Promise.all([planner.scopeOf('UC1'), planner.scopeOf('UC2')])).resolves.toEqual([[], []]);
      });

      it('leaves out a taken download whose files are outside the downloads folder', async () => {
        videoRows = [videoRow(path.join(root, 'elsewhere', `Away [${ID}].mp4`), { channel_id: VEVO })];
        listingRows = [{ youtube_id: ID, channel_id: 'UC1' }];

        await expect(planner.scopeOf('UC1')).resolves.toEqual([]);
      });

      it('costs the same queries for a listing of 5,000 videos', async () => {
        const Video = require('../../../models/video');
        const Channel = require('../../../models/channel');
        const ChannelVideo = require('../../../models/channelvideo');
        const VideoClassification = require('../../../models/videoclassification');
        listingRows = Array.from({ length: 5000 }, (_, index) => ({ youtube_id: `v${String(index).padStart(10, '0')}`, channel_id: 'UC1' }));
        videoRows = listingRows.slice(0, 20).map((row, index) => videoRow(
          touch(`__Other/Vevo/Song [${row.youtube_id}].mp4`), { id: index + 1, youtubeId: row.youtube_id, channel_id: VEVO }
        ));

        const rows = await planner.scopeOf('UC1');

        expect(rows).toHaveLength(20);
        expect({
          videos: Video.findAll.mock.calls.length,
          listings: ChannelVideo.findAll.mock.calls.length,
          channelsFindOne: Channel.findOne.mock.calls.length,
          channelsCount: Channel.count.mock.calls.length,
          channelsFindAll: Channel.findAll.mock.calls.length,
          classifications: VideoClassification.findAll.mock.calls.length,
        }).toEqual({ videos: 3, listings: 2, channelsFindOne: 1, channelsCount: 1, channelsFindAll: 1, classifications: 2 });
      });

      it('runs no query for them without a TV shows folder', async () => {
        const Channel = require('../../../models/channel');
        const ChannelVideo = require('../../../models/channelvideo');
        const libraryLayouts = require('../../tvShows/libraryLayouts');
        libraryLayouts.reset();
        videoRows = [videoRow(touch(`__Other/Chan/Song [${ID}].mp4`), { channel_id: VEVO })];
        listingRows = [{ youtube_id: ID, channel_id: 'UC1' }];

        await expect(planner.scopeOf('UC1')).resolves.toEqual([]);
        expect(Channel.findOne).not.toHaveBeenCalled();
        expect(ChannelVideo.findAll).not.toHaveBeenCalled();
      });
    });
  });

  describe('to TV', () => {
    it('renames the video\'s files to the episode stem in its season folder', async () => {
      const videoPath = touch(`__Kids/Chan/Chan - Big Build - ${ID}/Chan - Big Build [${ID}].mp4`);
      touch(`__Kids/Chan/Chan - Big Build - ${ID}/Chan - Big Build [${ID}].jpg`);
      touch(`__Kids/Chan/Chan - Big Build - ${ID}/Chan - Big Build [${ID}].en.srt`);
      touch(`__Kids/Chan/Chan - Big Build - ${ID}/Chan - Big Build [${ID}].nfo`);
      videoRows = [videoRow(videoPath)];

      const plan = await planTo('TV');

      expect(plan.problems).toEqual([]);
      const seasonDir = inDownloads('__TV', 'Chan', 'Season 2024');
      expect(plan.items[0].files.map((file) => file.to).sort()).toEqual([
        path.join(seasonDir, `${STEM}.en.srt`), path.join(seasonDir, `${STEM}.jpg`), path.join(seasonDir, `${STEM}.mp4`),
      ]);
      expect(plan.items[0].nfoSources).toEqual([videoPath.replace(/\.mp4$/, '.nfo')]);
      expect(plan.items[0].newVideoPath).toBe(path.join(seasonDir, `${STEM}.mp4`));
      expect(plan.items[0].episode).toMatchObject({
        season: 2024, episode: 3151200, code: 'S2024E03151200', source: 'date', fileStem: STEM, stored: false, preferred: null,
      });
      expect([plan.items[0].layout, plan.items[0].fromLayout, plan.items[0].flags]).toEqual(['tv', 'videos', []]);
    });

    it('plans the channel\'s new show', async () => {
      videoRows = [videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`))];

      const plan = await planTo('TV');

      expect(plan.show).toEqual({ action: 'create', id: null, name: 'Chan', libraryFolder: 'TV', folderName: 'Chan', from: null });
      expect(plan.showFolderMove).toBeNull();
    });

    it('keeps a number the video already holds in the show, with its stem', async () => {
      showRows = [activeShow()];
      classificationRows = [storedEpisode({ episode: 3151201, episode_title: 'Old title', file_stem: `S2024E03151201 - Old title [${ID}]` })];
      videoRows = [videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`))];

      const plan = await planTo('TV');

      expect(plan.items[0].episode).toMatchObject({
        season: 2024, episode: 3151201, fileStem: `S2024E03151201 - Old title [${ID}]`, stored: true, preferred: null,
      });
      expect(plan.items[0].newVideoPath).toBe(inDownloads('__TV', 'Chan', 'Season 2024', `S2024E03151201 - Old title [${ID}].mp4`));
    });

    it('keeps the code of a file named by the Plex TV Series preset', async () => {
      videoRows = [videoRow(touch(`Chan/S2024E03151230 Big Build [${ID}].mp4`))];

      const plan = await planTo('TV');

      expect(plan.items[0].episode).toMatchObject({ episode: 3151230, source: 'adopted' });
      expect(plan.items[0].flags).toContain('adopted');
    });

    it('proposes the code of a preset file name as the preferred number', async () => {
      videoRows = [videoRow(touch(`__Kids/Chan/S2024E03151200 - T [${ID}].mp4`))];

      const plan = await planTo('TV');

      expect(plan.items[0].episode).toMatchObject({
        season: 2024, episode: 3151200, source: 'adopted', stored: false, preferred: { season: 2024, episode: 3151200 },
      });
      expect([plan.items[0].flags, plan.totals.adopted]).toEqual([['adopted'], 1]);
    });

    it('numbers two videos uploaded in the same minute one after the other', async () => {
      writeInfo(SECOND, { id: SECOND, title: 'Other', timestamp: TIMESTAMP + 30 });
      videoRows = [
        videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`)),
        videoRow(touch(`__Kids/Chan/Chan - Other [${SECOND}].mp4`), { id: 2, youtubeId: SECOND, youTubeVideoName: 'Other' }),
      ];

      const plan = await planTo('TV');

      expect(plan.items.map((item) => [item.youtubeId, item.episode.episode])).toEqual([[ID, 3151200], [SECOND, 3151201]]);
    });

    it('keeps clear of numbers other videos hold in the show', async () => {
      showRows = [activeShow()];
      classificationRows = [storedEpisode({ youtube_id: 'zzzzzzzzzzz', file_stem: 'S2024E03151200 - Z [zzzzzzzzzzz]' })];
      videoRows = [videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`))];

      const plan = await planTo('TV');

      expect(plan.items[0].episode.episode).toBe(3151201);
    });

    it('numbers by the download time when there is no upload date', async () => {
      writeInfo(ID, { id: ID, title: 'Big Build' });
      videoRows = [videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`), { last_downloaded_at: '2025-01-02T03:04:00Z' })];

      const plan = await planTo('TV');

      expect(plan.items[0].episode).toMatchObject({ season: 2025, episode: 1020304, timestampSource: null });
      expect(plan.items[0].episode.info.timestamp).toBe(Date.UTC(2025, 0, 2, 3, 4) / 1000);
      expect([plan.items[0].flags, plan.totals.downloadTime]).toEqual([['download-time'], 1]);
    });

    it('plans a video without an info.json from its title and upload date on record', async () => {
      removeInfo(ID);
      videoRows = [videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`), { youTubeVideoName: 'Row Title', originalDate: '20240315' })];

      const plan = await planTo('TV');

      expect(plan.problems).toEqual([]);
      expect(plan.items[0].episode).toMatchObject({
        season: 2024, episode: 3150000, fileStem: `S2024E03150000 - Row Title [${ID}]`, timestampSource: 'upload_date',
      });
    });

    it('reports a video with no date at all', async () => {
      removeInfo(ID);
      videoRows = [videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`))];

      const plan = await planTo('TV');

      expect(plan.items).toEqual([]);
      expect(plan.problems).toEqual([{ videoId: 1, youtubeId: ID, title: 'Big Build', problem: 'no-date', detail: null }]);
    });

    it('flags a video whose MP3 file moves into a TV folder', async () => {
      const audioPath = touch(`__Kids/Chan/Chan - Big Build - ${ID}/Chan - Big Build [${ID}].mp3`);
      videoRows = [videoRow(null, { audioFilePath: audioPath })];

      const plan = await planTo('TV');

      expect(plan.items[0].flags).toContain('audio-to-tv');
      expect(plan.items[0].newAudioPath).toBe(inDownloads('__TV', 'Chan', 'Season 2024', `${STEM}.mp3`));
      expect(plan.totals.audioToTv).toBe(1);
    });

    it('does not flag a video without an MP3 file', async () => {
      videoRows = [videoRow(touch(`__Kids/Chan/Chan - Big Build - ${ID}/Chan - Big Build [${ID}].mp4`))];

      const plan = await planTo('TV');

      expect(plan.items[0].flags).not.toContain('audio-to-tv');
    });

    it('does not flag an MP3 that is already in a TV folder', async () => {
      showRows = [activeShow()];
      const audioPath = touch(`__TV/Chan/Season 2024/${STEM}.mp3`);
      videoRows = [videoRow(null, { audioFilePath: audioPath })];

      const plan = await planTo('TV', { ...channel, sub_folder: 'TV' });

      expect(plan.items[0].flags).not.toContain('audio-to-tv');
    });

    it('counts a video already where it belongs as unchanged', async () => {
      showRows = [activeShow()];
      classificationRows = [storedEpisode()];
      videoRows = [videoRow(touch(`__TV/Chan/Season 2024/${STEM}.mp4`))];

      const plan = await planTo('TV', { ...channel, sub_folder: 'TV' });

      expect([plan.items, plan.unchanged]).toEqual([[], 1]);
    });

    it('numbers a file in the season folder that has no stored number', async () => {
      showRows = [activeShow()];
      const videoPath = touch(`__TV/Chan/Season 2024/${STEM}.mp4`);
      videoRows = [videoRow(videoPath)];

      const plan = await planTo('TV', { ...channel, sub_folder: 'TV' });

      expect([plan.unchanged, plan.items.length, plan.items[0].episode.stored]).toEqual([0, 1, false]);
      expect(plan.items[0].files).toEqual([{ from: videoPath, to: videoPath }]);
    });
  });

  describe('to Videos', () => {
    const tvChannel = { ...channel, sub_folder: 'TV' };
    const episodePath = () => touch(`__TV/Chan/Season 2024/${STEM}.mp4`);

    beforeEach(() => {
      showRows = [activeShow()];
      classificationRows = [storedEpisode()];
      movieNameRenderer.renderMovieNames.mockResolvedValue(new Map([[ID, {
        channelFolder: 'Uploader', videoFolder: `Chan - Big Build - ${ID}`, stem: `Chan - Big Build [${ID}]`,
      }]]));
    });

    it('moves the episode to a per-video folder in the channel\'s folder', async () => {
      videoRows = [videoRow(episodePath())];

      const plan = await planTo('Kids', tvChannel);

      expect(plan.items[0].newVideoPath).toBe(inDownloads('__Kids', 'Chan', `Chan - Big Build - ${ID}`, `Chan - Big Build [${ID}].mp4`));
      expect([plan.items[0].layout, plan.items[0].fromLayout, plan.items[0].episode]).toEqual(['videos', 'tv', null]);
      expect([plan.show, plan.showFolderMove, plan.totals.toVideos]).toEqual([null, null, 1]);
    });

    it('moves the episode flat into the channel folder when the channel saves flat', async () => {
      videoRows = [videoRow(episodePath())];

      const plan = await planTo('Kids', { ...tvChannel, skip_video_folder: true });

      expect(plan.items[0].newVideoPath).toBe(inDownloads('__Kids', 'Chan', `Chan - Big Build [${ID}].mp4`));
    });

    it('counts a file already under the channel folder as unchanged, whatever its name', async () => {
      videoRows = [videoRow(touch(`__Kids/Chan/Some Folder/odd name [${ID}].mkv`))];

      const plan = await planTo('Kids');

      expect([plan.items, plan.unchanged]).toEqual([[], 1]);
      expect(movieNameRenderer.renderMovieNames).not.toHaveBeenCalled();
    });

    it('reports a video yt-dlp could not name', async () => {
      movieNameRenderer.renderMovieNames.mockResolvedValue(new Map());
      videoRows = [videoRow(episodePath())];

      const plan = await planTo('Kids', tvChannel);

      expect(plan.problems).toEqual([expect.objectContaining({ problem: 'no-name' })]);
    });

    it('uses the rendered channel folder, never the raw uploader name, when the channel has no folder name', async () => {
      videoRows = [videoRow(episodePath())];

      const plan = await planTo('Kids', { ...tvChannel, folder_name: null, uploader: '24/7 News' });

      expect(plan.items[0].newVideoPath.startsWith(inDownloads('__Kids', 'Uploader'))).toBe(true);
    });

    it('reports a destination that would leave the downloads folder', async () => {
      movieNameRenderer.renderMovieNames.mockResolvedValue(new Map([[ID, {
        channelFolder: '..', videoFolder: `Chan - Big Build - ${ID}`, stem: `Chan - Big Build [${ID}]`,
      }]]));
      videoRows = [videoRow(episodePath())];

      const plan = await planTo('', { ...tvChannel, folder_name: null });

      expect(plan.items).toEqual([]);
      expect(plan.problems).toEqual([expect.objectContaining({ problem: 'unsafe-name' })]);
    });

    it('reports a channel folder name that leaves its folder without listing any file', async () => {
      videoRows = [videoRow(episodePath())];
      const readdir = jest.spyOn(fs.promises, 'readdir');

      const plan = await planTo('Kids', { ...tvChannel, folder_name: '..' });

      expect(plan.items).toEqual([]);
      expect(plan.problems).toEqual([expect.objectContaining({ youtubeId: ID, problem: 'unsafe-name' })]);
      expect(readdir).not.toHaveBeenCalled();
    });
  });

  describe('videos in other folders', () => {
    it('flags a video an old override saved in another folder', async () => {
      videoRows = [
        videoRow(touch(`__Other/Chan/Chan - Big Build [${ID}].mp4`)),
        videoRow(touch(`__Kids/Chan/Chan - Other [${SECOND}].mp4`), { id: 2, youtubeId: SECOND, youTubeVideoName: 'Other' }),
      ];
      writeInfo(SECOND, { id: SECOND, title: 'Other', timestamp: TIMESTAMP + 3600 });

      const plan = await planTo('TV');

      expect(plan.items.map((item) => [item.youtubeId, item.flags])).toEqual([[ID, ['other-folder']], [SECOND, []]]);
      expect(plan.totals.otherFolders).toBe(1);
    });

    it('gathers such a video into the channel folder when the channel stays in Videos', async () => {
      movieNameRenderer.renderMovieNames.mockResolvedValue(new Map([[ID, {
        channelFolder: 'Chan', videoFolder: `Chan - Big Build - ${ID}`, stem: `Chan - Big Build [${ID}]`,
      }]]));
      videoRows = [videoRow(touch(`__Other/Chan/Chan - Big Build [${ID}].mp4`))];

      const plan = await planTo('Kids');

      expect(plan.items[0].newVideoPath).toBe(inDownloads('__Kids', 'Chan', `Chan - Big Build - ${ID}`, `Chan - Big Build [${ID}].mp4`));
      expect(plan.items[0].flags).toEqual(['other-folder']);
    });

    it('plans a VEVO upload classified to the channel', async () => {
      classificationRows = [storedEpisode({ show_id: 77 })];
      videoRows = [videoRow(touch(`__Kids/ChanVEVO/ChanVEVO - Big Build [${ID}].mp4`), { channel_id: 'UCvevo' })];

      const plan = await planTo('TV');

      expect(plan.items.map((item) => item.youtubeId)).toEqual([ID]);
    });
  });

  describe('TV to another TV shows folder', () => {
    const tvChannel = { ...channel, sub_folder: 'TV' };

    beforeEach(() => {
      showRows = [activeShow()];
      classificationRows = [storedEpisode()];
    });

    it('moves the show folder as it is and plans only the videos outside it', async () => {
      videoRows = [
        videoRow(touch(`__TV/Chan/Season 2024/${STEM}.mp4`)),
        videoRow(touch(`__Kids/Chan/Chan - Other [${SECOND}].mp4`), { id: 2, youtubeId: SECOND, youTubeVideoName: 'Other' }),
      ];
      writeInfo(SECOND, { id: SECOND, title: 'Other', timestamp: TIMESTAMP + 3600 });

      const plan = await planTo('TV2', tvChannel);

      expect(plan.show).toMatchObject({ action: 'move', id: 5, libraryFolder: 'TV2', from: { libraryFolder: 'TV', folderName: 'Chan' } });
      expect(plan.showFolderMove).toEqual({ from: inDownloads('__TV', 'Chan'), to: inDownloads('__TV2', 'Chan'), videos: 1 });
      expect(plan.items.map((item) => [item.youtubeId, item.flags])).toEqual([[SECOND, ['other-folder']]]);
      expect(plan.items[0].newVideoPath).toBe(inDownloads('__TV2', 'Chan', 'Season 2024', `S2024E03151300 - Other [${SECOND}].mp4`));
      expect(plan.unchanged).toBe(0);
    });

    it('moves no show folder for a Videos channel whose show row outlived its folder', async () => {
      classificationRows = [];
      videoRows = [videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`))];

      const plan = await planTo('TV2');

      expect([plan.show.action, plan.showFolderMove]).toEqual(['move', null]);
      expect(plan.items.map((item) => [item.youtubeId, item.flags, item.files[0].from])).toEqual([
        [ID, [], inDownloads('__Kids', 'Chan', `Chan - Big Build [${ID}].mp4`)],
      ]);
      expect(plan.items[0].newVideoPath).toBe(inDownloads('__TV2', 'Chan', 'Season 2024', `${STEM}.mp4`));
    });

    it('plans a misplaced file in the show folder as if the folder had moved', async () => {
      classificationRows = [];
      touch(`__TV/Chan/Chan - Big Build [${ID}].mp4`);
      videoRows = [videoRow(inDownloads('__TV', 'Chan', `Chan - Big Build [${ID}].mp4`))];

      const plan = await planTo('TV2', tvChannel);

      expect(plan.showFolderMove.videos).toBe(1);
      expect(plan.items[0].files).toEqual([{
        from: inDownloads('__TV2', 'Chan', `Chan - Big Build [${ID}].mp4`),
        to: inDownloads('__TV2', 'Chan', 'Season 2024', `${STEM}.mp4`),
      }]);
      expect(plan.items[0].oldVideoPath).toBe(inDownloads('__TV2', 'Chan', `Chan - Big Build [${ID}].mp4`));
    });
  });

  describe('files', () => {
    it('reads a folder once however many videos it holds', async () => {
      const first = touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`);
      touch(`__Kids/Chan/Chan - Big Build [${ID}].jpg`);
      const other = touch(`__Kids/Chan/Chan - Other [${SECOND}].mp4`);
      writeInfo(SECOND, { id: SECOND, title: 'Other', timestamp: TIMESTAMP });
      videoRows = [videoRow(first), videoRow(other, { id: 2, youtubeId: SECOND, youTubeVideoName: 'Other' })];
      const readdir = jest.spyOn(fs.promises, 'readdir');

      const plan = await planTo('TV');

      expect(readdir).toHaveBeenCalledTimes(1);
      expect(plan.items.map((item) => item.files.map((file) => path.basename(file.from)).sort())).toEqual([
        [`Chan - Big Build [${ID}].jpg`, `Chan - Big Build [${ID}].mp4`],
        [`Chan - Other [${SECOND}].mp4`],
      ]);
    });

    it('reports a video whose file is missing', async () => {
      videoRows = [videoRow(inDownloads('__Kids', 'Chan', `Gone [${ID}].mp4`))];

      const plan = await planTo('TV');

      expect(plan.items).toEqual([]);
      expect(plan.problems).toEqual([expect.objectContaining({ problem: 'missing' })]);
    });

    it('reports the videos of a folder it cannot list as unreadable, logs once and plans the rest', async () => {
      const unreadable = inDownloads('__Kids', 'Chan', 'Locked');
      const lockedA = touch(`__Kids/Chan/Locked/Chan - Big Build [${ID}].mp4`);
      const lockedB = touch('__Kids/Chan/Locked/Chan - Third [ccccccccccc].mp4');
      const readable = touch(`__Kids/Chan/Chan - Other [${SECOND}].mp4`);
      writeInfo(SECOND, { id: SECOND, title: 'Other', timestamp: TIMESTAMP });
      writeInfo('ccccccccccc', { id: 'ccccccccccc', title: 'Third', timestamp: TIMESTAMP });
      videoRows = [
        videoRow(lockedA),
        videoRow(lockedB, { id: 3, youtubeId: 'ccccccccccc', youTubeVideoName: 'Third' }),
        videoRow(readable, { id: 2, youtubeId: SECOND, youTubeVideoName: 'Other' }),
      ];
      const realReaddir = fs.promises.readdir;
      jest.spyOn(fs.promises, 'readdir').mockImplementation((dir, ...rest) => (dir === unreadable
        ? Promise.reject(Object.assign(new Error('permission denied'), { code: 'EACCES' }))
        : realReaddir(dir, ...rest)));
      const logger = require('../../../logger');

      const plan = await planTo('TV');

      expect(plan.items.map((item) => item.youtubeId)).toEqual([SECOND]);
      expect(plan.problems.map((problem) => [problem.youtubeId, problem.problem]))
        .toEqual([[ID, 'unreadable'], ['ccccccccccc', 'unreadable']]);
      expect(logger.warn.mock.calls.filter(([context]) => context && context.dir === unreadable)).toHaveLength(1);
    });

    it('reports a destination held by another file but still plans the move', async () => {
      videoRows = [videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`))];
      const destination = touch(`__TV/Chan/Season 2024/${STEM}.mp4`, 'other');

      const plan = await planTo('TV');

      expect(plan.items).toHaveLength(1);
      expect(plan.problems).toEqual([{ videoId: 1, youtubeId: ID, title: 'Big Build', problem: 'collision', detail: destination }]);
    });

    // A case-only rename on a case-insensitive filesystem: the destination
    // spelling opens the source itself (a hard link stands in for it here).
    it('does not report a destination that is the source file under another spelling', async () => {
      const videoPath = touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`);
      const destination = inDownloads('__TV', 'Chan', 'Season 2024', `${STEM}.mp4`);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.linkSync(videoPath, destination);
      videoRows = [videoRow(videoPath)];

      const plan = await planTo('TV');

      expect([plan.items.length, plan.problems]).toEqual([1, []]);
    });

    it('checks a destination against the source as first read, not a second look', async () => {
      const videoPath = touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`);
      touch(`__TV/Chan/Season 2024/${STEM}.mp4`, 'other');
      videoRows = [videoRow(videoPath)];
      const realStat = fs.promises.stat;
      let sourceStats = 0;
      // The source vanishes right after planning read it.
      jest.spyOn(fs.promises, 'stat').mockImplementation(async (target, ...rest) => {
        if (target === videoPath && ++sourceStats > 1) throw Object.assign(new Error('gone'), { code: 'ENOENT' });
        return realStat(target, ...rest);
      });

      const plan = await planTo('TV');

      expect(plan.problems).toEqual([expect.objectContaining({ problem: 'collision' })]);
    });

    it('reports a file where the destination folder belongs as a collision', async () => {
      videoRows = [videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`))];
      touch('__TV/Chan/Season 2024', 'not a folder');

      const plan = await planTo('TV');

      expect(plan.items).toHaveLength(1);
      expect(plan.problems).toEqual([expect.objectContaining({ problem: 'collision' })]);
    });

    it('reports two files of one video that would land at the same place, and does not move it', async () => {
      const videoPath = touch(`__Kids/Chan/A [${ID}].mp4`);
      touch(`__Kids/Chan/B [${ID}].mp4`);
      videoRows = [videoRow(videoPath)];

      const plan = await planTo('TV');

      expect(plan.items).toEqual([]);
      expect(plan.problems).toEqual([{
        videoId: 1, youtubeId: ID, title: 'Big Build', problem: 'collision',
        detail: inDownloads('__TV', 'Chan', 'Season 2024', `${STEM}.mp4`),
      }]);
    });

    it('leaves out leftovers of interrupted downloads and moves', async () => {
      videoRows = [videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`))];
      touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4.part`);
      touch(`__Kids/Chan/Chan - Big Build [${ID}].jpg.reorganize.part`);

      const plan = await planTo('TV');

      expect(plan.items[0].files).toHaveLength(1);
    });
  });

  describe('finishing an interrupted move', () => {
    const tvChannel = { ...channel, sub_folder: 'TV' };
    const seasonDir = () => inDownloads('__TV', 'Chan', 'Season 2024');
    const oldPath = () => inDownloads('__Kids', 'Chan', `Chan - Big Build - ${ID}`, `Chan - Big Build [${ID}].mp4`);

    beforeEach(() => {
      showRows = [activeShow()];
      classificationRows = [storedEpisode()];
    });

    it('plans a video whose files all reached their episode place, from its stored path', async () => {
      touch(`__TV/Chan/Season 2024/${STEM}.mp4`);
      touch(`__TV/Chan/Season 2024/${STEM}.jpg`);
      videoRows = [videoRow(oldPath())];

      const plan = await planTo('TV', tvChannel);

      expect(plan.problems).toEqual([]);
      expect(plan.items).toHaveLength(1);
      expect(plan.items[0]).toMatchObject({
        files: [{ from: oldPath(), to: path.join(seasonDir(), `${STEM}.mp4`) }],
        sourceDirs: [],
        oldVideoPath: oldPath(),
        newVideoPath: path.join(seasonDir(), `${STEM}.mp4`),
        flags: ['resumed'],
      });
      expect(plan.totals.otherFolders).toBe(0);
    });

    it('plans the files still at the source beside the media file that already moved', async () => {
      touch(`__TV/Chan/Season 2024/${STEM}.mp4`);
      const thumb = touch(`__Kids/Chan/Chan - Big Build - ${ID}/Chan - Big Build [${ID}].jpg`);
      videoRows = [videoRow(oldPath())];

      const plan = await planTo('TV', tvChannel);

      expect([...plan.items[0].files].sort((a, b) => a.to.localeCompare(b.to))).toEqual([
        { from: thumb, to: path.join(seasonDir(), `${STEM}.jpg`) },
        { from: oldPath(), to: path.join(seasonDir(), `${STEM}.mp4`) },
      ]);
      expect([plan.items[0].flags, plan.problems]).toEqual([['resumed'], []]);
    });

    it('plans an episode that already reached its place in the channel folder', async () => {
      movieNameRenderer.renderMovieNames.mockResolvedValue(new Map([[ID, {
        channelFolder: 'Chan', videoFolder: `Chan - Big Build - ${ID}`, stem: `Chan - Big Build [${ID}]`,
      }]]));
      const moved = touch(`__Kids/Chan/Chan - Big Build - ${ID}/Chan - Big Build [${ID}].mp4`);
      const episodePath = path.join(seasonDir(), `${STEM}.mp4`);
      videoRows = [videoRow(episodePath)];

      const plan = await planTo('Kids');

      expect(plan.items[0]).toMatchObject({
        files: [{ from: episodePath, to: moved }], oldVideoPath: episodePath, newVideoPath: moved, flags: ['resumed'],
      });
    });

    it('finishes a rename inside the season folder', async () => {
      const oldName = path.join(seasonDir(), `S2024E03151200 - Old title [${ID}].mp4`);
      touch(`__TV/Chan/Season 2024/${STEM}.mp4`);
      videoRows = [videoRow(oldName)];

      const plan = await planTo('TV', tvChannel);

      expect(plan.problems).toEqual([]);
      expect(plan.items).toHaveLength(1);
      expect(plan.items[0]).toMatchObject({
        files: [{ from: oldName, to: path.join(seasonDir(), `${STEM}.mp4`) }],
        newVideoPath: path.join(seasonDir(), `${STEM}.mp4`),
        flags: ['resumed'],
      });
    });

    it('still reports two files of the video in the season folder that share a destination', async () => {
      const oldName = touch(`__TV/Chan/Season 2024/S2024E03151200 - Old title [${ID}].mp4`);
      touch(`__TV/Chan/Season 2024/${STEM}.mp4`);
      videoRows = [videoRow(oldName)];

      const plan = await planTo('TV', tvChannel);

      expect(plan.items).toEqual([]);
      expect(plan.problems).toEqual([expect.objectContaining({ problem: 'collision', detail: path.join(seasonDir(), `${STEM}.mp4`) })]);
    });

    const problemKinds = (plan) => [plan.items, plan.problems.map((problem) => problem.problem)];

    it('reports a video whose MP3 folder is gone as incomplete, not as missing or as a video without its MP3', async () => {
      const videoPath = touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`);
      videoRows = [videoRow(videoPath, { audioFilePath: inDownloads('__Other', 'Chan', `Chan - Big Build [${ID}].mp3`) })];

      expect(problemKinds(await planTo('TV', tvChannel))).toEqual([[], ['incomplete']]);
    });

    it('reports a video without a stored number whose MP3 folder is gone as incomplete', async () => {
      classificationRows = [];
      const videoPath = touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`);
      videoRows = [videoRow(videoPath, { audioFilePath: inDownloads('__Other', 'Chan', `Chan - Big Build [${ID}].mp3`) })];

      expect(problemKinds(await planTo('TV', tvChannel))).toEqual([[], ['incomplete']]);
    });

    it('reports a video whose MP4 is gone beside its MP3 as incomplete', async () => {
      const audioFilePath = touch(`__Kids/Chan/Chan - Big Build [${ID}].mp3`);
      videoRows = [videoRow(inDownloads('__Kids', 'Chan', `Chan - Big Build [${ID}].mp4`), { audioFilePath })];

      expect(problemKinds(await planTo('TV', tvChannel))).toEqual([[], ['incomplete']]);
    });

    it('reports a video whose MP4 already moved and whose MP3 folder is gone as incomplete', async () => {
      touch(`__TV/Chan/Season 2024/${STEM}.mp4`);
      videoRows = [videoRow(oldPath(), { audioFilePath: inDownloads('__Other', 'Chan', `Chan - Big Build [${ID}].mp3`) })];

      expect(problemKinds(await planTo('TV', tvChannel))).toEqual([[], ['incomplete']]);
    });

    it('reports a video with neither its MP4 nor its MP3 as missing', async () => {
      videoRows = [videoRow(oldPath(), { audioFilePath: inDownloads('__Other', 'Chan', `Chan - Big Build [${ID}].mp3`) })];

      expect(problemKinds(await planTo('TV', tvChannel))).toEqual([[], ['missing']]);
    });

    it('reports a video whose MP4 is gone and whose MP3 cannot be checked as unreadable', async () => {
      const audioFilePath = inDownloads('__Other', 'Chan', `Chan - Big Build [${ID}].mp3`);
      videoRows = [videoRow(oldPath(), { audioFilePath })];
      classificationRows = [];
      const realStat = fs.promises.stat;
      jest.spyOn(fs.promises, 'stat').mockImplementation((target, ...rest) => (target === audioFilePath
        ? Promise.reject(Object.assign(new Error('permission denied'), { code: 'EACCES' }))
        : realStat(target, ...rest)));

      expect(problemKinds(await planTo('TV', tvChannel))).toEqual([[], ['unreadable']]);
    });

    it('still reports a video whose file is in neither place', async () => {
      videoRows = [videoRow(oldPath())];

      const plan = await planTo('TV', tvChannel);

      expect([plan.items, plan.problems.map((problem) => problem.problem)]).toEqual([[], ['missing']]);
    });

    it('still reports a video without a stored number as missing', async () => {
      classificationRows = [];
      touch(`__TV/Chan/Season 2024/${STEM}.mp4`);
      videoRows = [videoRow(oldPath())];

      const plan = await planTo('TV', tvChannel);

      expect([plan.items, plan.problems.map((problem) => problem.problem)]).toEqual([[], ['missing']]);
    });

    it('does not take a file under another name at the destination for the moved video', async () => {
      touch(`__TV/Chan/Season 2024/S2024E03151200 - Other name [${ID}].mp4`);
      videoRows = [videoRow(oldPath())];

      const plan = await planTo('TV', tvChannel);

      expect([plan.items, plan.problems.map((problem) => problem.problem)]).toEqual([[], ['missing']]);
    });
  });

  describe('the plan', () => {
    it('says where the channel saves before and after, with its totals', async () => {
      showRows = [activeShow()];
      classificationRows = [storedEpisode({ youtube_id: SECOND, file_stem: `S2024E03151200 - Other [${SECOND}]` })];
      videoRows = [
        videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`)),
        videoRow(touch(`__TV/Chan/Season 2024/S2024E03151200 - Other [${SECOND}].mp4`), { id: 2, youtubeId: SECOND }),
        videoRow(inDownloads('__Kids', 'Chan', 'Gone [ccccccccccc].mp4'), { id: 3, youtubeId: 'ccccccccccc' }),
      ];
      writeInfo('ccccccccccc', { id: 'ccccccccccc', title: 'Gone', timestamp: TIMESTAMP });

      const plan = await planTo('TV');

      expect(plan).toMatchObject({
        channelId: 'UC1',
        channelName: 'Chan',
        from: { layout: 'videos', libraryFolder: 'Kids' },
        to: { layout: 'tv', libraryFolder: 'TV' },
        unchanged: 1,
        totals: { videos: 3, toTv: 1, toVideos: 0, otherFolders: 0, adopted: 0, downloadTime: 0, audioToTv: 0 },
      });
      expect(plan.problems.map((problem) => problem.problem)).toEqual(['missing']);
    });

    it('resolves a channel that follows the default folder to that folder', async () => {
      configModule.getDefaultSubfolder.mockReturnValue('Kids');

      const plan = await planTo('TV', { ...channel, sub_folder: '##USE_GLOBAL_DEFAULT##' });

      expect(plan.from).toEqual({ layout: 'videos', libraryFolder: 'Kids' });
    });

    describe('a main folder setting', () => {
      beforeEach(() => {
        movieNameRenderer.renderMovieNames.mockResolvedValue(new Map([[ID, {
          channelFolder: 'Chan', videoFolder: `Chan - Big Build - ${ID}`, stem: `Chan - Big Build [${ID}]`,
        }]]));
      });

      it('plans into the default folder while a TV shows folder exists, like a new download', async () => {
        configModule.getDefaultSubfolder.mockReturnValue('Kids');
        showRows = [activeShow()];
        classificationRows = [storedEpisode()];
        videoRows = [videoRow(touch(`__TV/Chan/Season 2024/${STEM}.mp4`))];

        const plan = await planTo('##ROOT##', { ...channel, sub_folder: 'TV' });

        expect(plan.to).toEqual({ layout: 'videos', libraryFolder: 'Kids' });
        expect(plan.items[0].newVideoPath).toBe(inDownloads('__Kids', 'Chan', `Chan - Big Build - ${ID}`, `Chan - Big Build [${ID}].mp4`));
      });

      it('plans into the main folder when no TV shows folder exists', async () => {
        const libraryLayouts = require('../../tvShows/libraryLayouts');
        libraryLayouts.forgetFolder('TV');
        libraryLayouts.forgetFolder('TV2');
        configModule.getDefaultSubfolder.mockReturnValue('Kids');
        videoRows = [videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`))];

        const plan = await planTo('##ROOT##');

        expect(plan.to).toEqual({ layout: 'videos', libraryFolder: '' });
        expect(plan.items[0].newVideoPath).toBe(inDownloads('Chan', `Chan - Big Build - ${ID}`, `Chan - Big Build [${ID}].mp4`));
      });
    });
  });

  describe('title shows', () => {
    const tvChannel = { ...channel, sub_folder: 'TV' };
    const HOLDER = 'zzzzzzzzzzz';
    const seriesShow = { key: 'title:9', id: 9, name: 'Series', folderName: 'Series', libraryFolder: 'TV', active: true };
    const titleRow = (overrides = {}) => ({
      showKey: 'title:9', status: 'assigned', season: 1, episode: 5, source: 'title', patternKey: 'title:9#0',
      episodeTitle: 'T', titleOptOut: false, keep: false, ...overrides,
    });
    const titlesWith = (rows, extra = {}) => ({
      shows: [seriesShow],
      rows: new Map(rows),
      patterns: new Map([
        ['title:9#0', { id: 21, seasonSource: 'fixed', episodeSource: 'title' }],
        ['title:9#1', { id: 22, seasonSource: 'year', episodeSource: 'date' }],
        ['title:9#2', { id: 23, seasonSource: 'year', episodeSource: 'title' }],
      ]),
      highWater: new Map(),
      ...extra,
    });
    const planWith = (titles, subFolder = 'TV', forChannel = tvChannel) => planner.planChannel({ channel: forChannel, subFolder, titles });
    const seriesPath = (...segments) => inDownloads('__TV', 'Series', ...segments);

    beforeEach(() => {
      showRows = [activeShow()];
    });

    it('sends a video with an assigned title row to its show\'s season folder as a title episode', async () => {
      videoRows = [videoRow(touch(`__TV/Chan/Season 2024/${STEM}.mp4`))];

      const plan = await planWith(titlesWith([[ID, titleRow()]]));

      expect(plan.problems).toEqual([]);
      expect(plan.items).toHaveLength(1);
      expect(plan.items[0].newVideoPath).toBe(seriesPath('Season 01', `S01E05 - T [${ID}].mp4`));
      expect(plan.items[0].episode).toMatchObject({
        season: 1, episode: 5, code: 'S01E05', fileStem: `S01E05 - T [${ID}]`, source: 'title', stored: false,
        titleNumbered: true, patternId: 21,
        show: { id: 9, key: 'title:9', kind: 'title', name: 'Series', dir: seriesPath(), channelId: 'UC1' },
        channelShow: { id: 5, key: 'channel:UC1', kind: 'channel', name: 'Chan', dir: inDownloads('__TV', 'Chan'), channelId: 'UC1' },
      });
      expect(plan.items[0].flags).toEqual(['to-show']);
      expect(plan.totals).toMatchObject({ toTv: 1, toShows: 1, duplicates: 0 });
      expect(plan.titleShows).toEqual([{ key: 'title:9', id: 9, name: 'Series', folderName: 'Series', items: 1 }]);
    });

    it('marks a title episode whose number is stored as stored, so a stop half way is finished', async () => {
      classificationRows = [storedEpisode({
        show_id: 9, season: 1, episode: 5, source: 'title', timestamp_source: null, file_stem: `S01E05 - Old [${ID}]`,
      })];
      videoRows = [videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`))];

      const plan = await planWith(titlesWith([[ID, titleRow()]]));

      expect(plan.items[0].episode).toMatchObject({ fileStem: `S01E05 - Old [${ID}]`, stored: true });
      expect(plan.items[0].newVideoPath).toBe(seriesPath('Season 01', `S01E05 - Old [${ID}].mp4`));
    });

    it('counts a title episode already in its place as unchanged', async () => {
      classificationRows = [storedEpisode({ show_id: 9, season: 1, episode: 5, source: 'title', file_stem: `S01E05 - T [${ID}]` })];
      videoRows = [videoRow(touch(`__TV/Series/Season 01/S01E05 - T [${ID}].mp4`))];

      const plan = await planWith(titlesWith([[ID, titleRow()]]));

      expect([plan.items, plan.unchanged, plan.problems]).toEqual([[], 1, []]);
    });

    it('moves a title episode whose stored stem names it but that sits in another show\'s folder', async () => {
      classificationRows = [storedEpisode({ show_id: 9, season: 1, episode: 5, source: 'title', file_stem: `S01E05 - T [${ID}]` })];
      videoRows = [videoRow(touch(`__TV/Chan/Season 01/S01E05 - T [${ID}].mp4`))];

      const plan = await planWith(titlesWith([[ID, titleRow()]]));

      expect(plan.items.map((item) => item.newVideoPath)).toEqual([seriesPath('Season 01', `S01E05 - T [${ID}].mp4`)]);
    });

    it('sends a video with no title row to the channel\'s own show by date', async () => {
      videoRows = [videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`))];

      const plan = await planWith(titlesWith([[HOLDER, titleRow()]]));

      expect(plan.items[0].newVideoPath).toBe(inDownloads('__TV', 'Chan', 'Season 2024', `${STEM}.mp4`));
      expect(plan.items[0].episode).toMatchObject({ code: 'S2024E03151200', show: { id: 5, kind: 'channel' } });
      expect(plan.items[0].episode.titleNumbered).toBeUndefined();
      expect(plan.totals).toMatchObject({ toShows: 0 });
    });

    // A duplicate the title plan settled is flagged so the review counts it
    // once, as a duplicate (its conflict is written with the save).
    it.each([
      ['a duplicate', { status: 'duplicate', season: null, episode: null }, ['duplicate']],
      ['an unsupported match', { status: 'unsupported', season: null, episode: null, source: null }, []],
      ['an opted-out video', { status: 'opted_out', season: null, episode: null, source: null, titleOptOut: true }, []],
      ['a classification error', { status: 'error', season: null, episode: null, source: null }, []],
      ['a row released from its title show (M1)', { status: 'released', season: null, episode: null, source: null }, []],
      ['a row of a removed show', { showKey: 'title:8' }, []],
    ])('numbers a downloaded video whose title row is %s into the channel\'s own show (amendment A)', async (label, row, flags) => {
      classificationRows = [storedEpisode({ show_id: 9, status: row.status || 'assigned', season: null, episode: null, file_stem: null })];
      videoRows = [videoRow(touch(`__TV/Series/Big Build [${ID}].mp4`))];

      const plan = await planWith(titlesWith([[ID, titleRow(row)]]));

      expect(plan.items.map((item) => [item.newVideoPath, item.episode.show.kind, item.flags])).toEqual([
        [inDownloads('__TV', 'Chan', 'Season 2024', `${STEM}.mp4`), 'channel', flags],
      ]);
      expect(plan.totals.duplicates).toBe(flags.length);
    });

    it('leaves a downloaded duplicate that is already an episode of the channel\'s own show where it is (call 9)', async () => {
      classificationRows = [storedEpisode()];
      videoRows = [videoRow(touch(`__TV/Chan/Season 2024/${STEM}.mp4`))];
      // A channel-show episode that loses a title claim keeps its channel-show row.
      const kept = { showKey: 'channel:UC1', status: 'assigned', season: 2024, episode: 3151200, source: 'date', keep: true };

      const plan = await planWith(titlesWith([[ID, kept]]));

      expect([plan.items, plan.unchanged]).toEqual([[], 1]);
    });

    it('numbers a waiting date episode from its info.json and stores nothing yet', async () => {
      classificationRows = [storedEpisode({ show_id: 9, status: 'pending_number', season: null, episode: null, source: null, file_stem: null })];
      videoRows = [videoRow(touch(`__TV/Chan/Season 2024/${STEM}.mp4`))];

      const plan = await planWith(titlesWith([[ID, titleRow({
        status: 'pending_number', season: null, episode: null, source: null, patternKey: 'title:9#1', episodeTitle: 'Ep',
      })]]));

      expect(plan.items[0].episode).toMatchObject({
        season: 2024, episode: 3151200, code: 'S2024E03151200', source: 'date', timestampSource: 'timestamp',
        fileStem: `S2024E03151200 - Ep [${ID}]`, stored: false, patternId: 22,
      });
      expect(plan.items[0].newVideoPath).toBe(seriesPath('Season 2024', `S2024E03151200 - Ep [${ID}].mp4`));
    });

    it('flags a waiting date episode numbered from its upload day only', async () => {
      writeInfo(ID, { id: ID, title: 'Big Build', upload_date: '20240315' });
      videoRows = [videoRow(touch(`__TV/Chan/Chan - Big Build [${ID}].mp4`))];

      const plan = await planWith(titlesWith([[ID, titleRow({
        status: 'pending_number', season: null, episode: null, source: null, patternKey: 'title:9#1',
      })]]));

      expect(plan.items[0].flags).toEqual(['to-show', 'upload-date-only']);
      expect(plan.totals.uploadDateOnly).toBe(1);
    });

    it('reports a waiting episode with no date at all', async () => {
      removeInfo(ID);
      videoRows = [videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`))];

      const plan = await planWith(titlesWith([[ID, titleRow({
        status: 'pending_number', season: null, episode: null, source: null, patternKey: 'title:9#1',
      })]]));

      expect(plan.items).toEqual([]);
      expect(plan.problems).toEqual([expect.objectContaining({ youtubeId: ID, problem: 'no-date' })]);
    });

    it('keeps a waiting video whose title episode another video holds in the channel\'s own show, as a duplicate (amendment C)', async () => {
      videoRows = [videoRow(touch(`__TV/Chan/Chan - Big Build [${ID}].mp4`))];

      const plan = await planWith(titlesWith([
        [HOLDER, titleRow({ season: 2024, episode: 5, patternKey: 'title:9#2' })],
        [ID, titleRow({ status: 'pending_number', season: null, episode: null, source: null, patternKey: 'title:9#2', titleEpisode: 5 })],
      ]));

      expect(plan.problems).toEqual([]);
      expect(plan.items[0].newVideoPath).toBe(inDownloads('__TV', 'Chan', 'Season 2024', `${STEM}.mp4`));
      expect(plan.items[0].flags).toEqual(['duplicate']);
      expect(plan.items[0].episode).toMatchObject({
        show: { kind: 'channel', id: 5 }, duplicate: { showId: 9, season: 2024, episode: 5, duplicateOf: HOLDER },
      });
      expect(plan.totals).toMatchObject({ duplicates: 1, toShows: 0 });
    });

    it('numbers each title show apart and counts what each receives', async () => {
      const otherShow = { key: 'title:10', id: 10, name: 'Other', folderName: 'Other', libraryFolder: 'TV', active: true };
      writeInfo(SECOND, { id: SECOND, title: 'Second', timestamp: TIMESTAMP });
      videoRows = [
        videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`)),
        videoRow(touch(`__Kids/Chan/Chan - Second [${SECOND}].mp4`), { id: 2, youtubeId: SECOND, youTubeVideoName: 'Second' }),
      ];

      const plan = await planWith(titlesWith([
        [ID, titleRow()],
        [SECOND, titleRow({ showKey: 'title:10', patternKey: 'title:10#0', episodeTitle: 'S' })],
      ], {
        shows: [seriesShow, otherShow, { ...seriesShow, key: 'title:8', id: 8, name: 'Gone', folderName: 'Gone', active: false }],
        patterns: new Map([['title:9#0', { id: 21, seasonSource: 'fixed', episodeSource: 'title' }],
          ['title:10#0', { id: 31, seasonSource: 'fixed', episodeSource: 'title' }]]),
      }));

      expect(plan.items.map((item) => item.newVideoPath)).toEqual([
        seriesPath('Season 01', `S01E05 - T [${ID}].mp4`),
        inDownloads('__TV', 'Other', 'Season 01', `S01E05 - S [${SECOND}].mp4`),
      ]);
      expect(plan.titleShows).toEqual([
        { key: 'title:9', id: 9, name: 'Series', folderName: 'Series', items: 1 },
        { key: 'title:10', id: 10, name: 'Other', folderName: 'Other', items: 1 },
      ]);
    });

    it('allocates a waiting order episode past the plan\'s high-water mark', async () => {
      videoRows = [videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`))];

      const plan = await planWith(titlesWith([[ID, titleRow({
        status: 'pending_number', season: null, episode: null, source: null, patternKey: 'title:9#3',
      })]], {
        patterns: new Map([['title:9#3', { id: 24, seasonSource: 'year', episodeSource: 'order' }]]),
        highWater: new Map([['title:9|2024', 4], ['title:10|2024', 9]]),
      }));

      expect(plan.items[0].episode).toMatchObject({ season: 2024, episode: 5, code: 'S2024E05', source: 'order' });
    });

    it('plans every video movie-style into a Videos folder and leaves the title rows alone (P2)', async () => {
      movieNameRenderer.renderMovieNames.mockResolvedValue(new Map([[ID, {
        channelFolder: 'Chan', videoFolder: `Chan - Big Build - ${ID}`, stem: `Chan - Big Build [${ID}]`,
      }]]));
      classificationRows = [storedEpisode({ show_id: 9, season: 1, episode: 5, source: 'title', file_stem: `S01E05 - T [${ID}]` })];
      videoRows = [videoRow(touch(`__TV/Series/Season 01/S01E05 - T [${ID}].mp4`))];
      const VideoClassification = require('../../../models/videoclassification');

      const plan = await planWith(titlesWith([[ID, titleRow()]]), 'Kids');

      expect(plan.items.map((item) => [item.newVideoPath, item.episode])).toEqual([
        [inDownloads('__Kids', 'Chan', `Chan - Big Build - ${ID}`, `Chan - Big Build [${ID}].mp4`), null],
      ]);
      expect(plan.totals).toMatchObject({ toVideos: 1, toShows: 0 });
      // Only scopeOf's owner check reads classification rows, as before.
      expect(VideoClassification.findAll).toHaveBeenCalledTimes(1);
    });

    it('runs the same queries with title rows given as without them', async () => {
      videoRows = [videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`))];
      const Video = require('../../../models/video');
      const VideoClassification = require('../../../models/videoclassification');
      const TvShow = require('../../../models/tvshow');
      const counts = () => [Video.findAll, VideoClassification.findAll, TvShow.findOne, TvShow.findAll].map((mock) => mock.mock.calls.length);

      await planner.planChannel({ channel: tvChannel, subFolder: 'TV' });
      const without = counts();
      jest.clearAllMocks();
      await planWith(titlesWith([[ID, titleRow()]]));

      expect(counts()).toEqual(without);
    });

    it('tells the title episodes in place, which a run neither moves nor holds, from the title episodes that move', async () => {
      const DDD = 'ddddddddddd';
      classificationRows = [
        storedEpisode({ show_id: 9, season: 1, episode: 5, source: 'title', file_stem: `S01E05 - T [${ID}]` }),
        storedEpisode({ youtube_id: SECOND, show_id: 9, season: 1, episode: 6, source: 'title', file_stem: `S01E06 - U [${SECOND}]` }),
        storedEpisode({ youtube_id: DDD, show_id: 9, season: 1, episode: 7, source: 'title', file_stem: `S01E07 - V [${DDD}]` }),
      ];
      videoRows = [
        videoRow(touch(`__TV/Series/Season 01/S01E05 - T [${ID}].mp4`)),
        videoRow(touch(`__Kids/Chan/Chan - Second [${SECOND}].mp4`), { id: 2, youtubeId: SECOND }),
        videoRow(touch('__TV/Chan/Season 2024/S2024E03151200 - C [ccccccccccc].mp4'), { id: 3, youtubeId: 'ccccccccccc' }),
        // In the channel show's folder, but its row sends it to Series.
        videoRow(touch(`__TV/Chan/Season 01/S01E07 - V [${DDD}].mp4`), { id: 4, youtubeId: DDD }),
      ];
      const titles = titlesWith([
        [ID, titleRow()],
        [SECOND, titleRow({ episode: 6, episodeTitle: 'U' })],
        [DDD, titleRow({ episode: 7, episodeTitle: 'V' })],
      ]);

      const places = await planner.titleEpisodesInPlace('UC1', videoRows, titles);

      expect(places).toEqual({ inPlace: new Set([1]), moving: new Set([2, 4]) });
    });

    it('reads nothing to tell title episodes apart for a channel without title shows', async () => {
      const VideoClassification = require('../../../models/videoclassification');

      await expect(planner.titleEpisodesInPlace('UC1', [videoRow(touch(`__TV/Chan/Season 2024/${STEM}.mp4`))], null))
        .resolves.toEqual({ inPlace: new Set(), moving: new Set() });
      expect(VideoClassification.findAll).not.toHaveBeenCalled();
    });

    it('retargets a title episode with a code that is not date-numbered', async () => {
      videoRows = [videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`))];
      const plan = await planWith(titlesWith([[ID, titleRow()]]));

      const item = planner.retarget(plan.items[0], {
        season: 1, episode: 6, dateNumbered: false, episodeTitle: 'T', fileStem: `S01E06 - T [${ID}]`,
      }, seriesPath());

      expect(item.newVideoPath).toBe(seriesPath('Season 01', `S01E06 - T [${ID}].mp4`));
      expect(item.episode).toMatchObject({ code: 'S01E06', stored: true, titleNumbered: true, show: { id: 9 } });
    });
  });

  describe('a channel without title shows (Review Focus 1)', () => {
    // The queries a plan ran before title shows existed: they must not change.
    // The second videos read looks for older downloads the channel takes by
    // its folder name (videoOwner.adoptableRows); it has nothing to do with
    // title shows.
    const callCounts = () => {
      const Video = require('../../../models/video');
      const VideoClassification = require('../../../models/videoclassification');
      const TvShow = require('../../../models/tvshow');
      return {
        videos: Video.findAll.mock.calls.length,
        classifications: VideoClassification.findAll.mock.calls.length,
        showFindOne: TvShow.findOne.mock.calls.length,
        showFindAll: TvShow.findAll.mock.calls.length,
      };
    };

    beforeEach(() => {
      showRows = [activeShow()];
      classificationRows = [storedEpisode({ youtube_id: SECOND, file_stem: `S2024E03151200 - Other [${SECOND}]` })];
      videoRows = [
        videoRow(touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`)),
        videoRow(touch(`__TV/Chan/Season 2024/S2024E03151200 - Other [${SECOND}].mp4`), { id: 2, youtubeId: SECOND }),
      ];
    });

    it('plans to a TV shows folder with the same queries as before', async () => {
      await planTo('TV');

      expect(callCounts()).toEqual({ videos: 2, classifications: 4, showFindOne: 1, showFindAll: 0 });
    });

    it('counts no upload-day episode, with no new query', async () => {
      writeInfo(ID, { id: ID, title: 'Big Build', upload_date: '20240315' });

      const plan = await planTo('TV');

      expect(plan.totals.uploadDateOnly).toBe(0);
      expect(callCounts()).toEqual({ videos: 2, classifications: 4, showFindOne: 1, showFindAll: 0 });
    });

    it('plans to a Videos folder with the same queries as before', async () => {
      movieNameRenderer.renderMovieNames.mockResolvedValue(new Map([[ID, {
        channelFolder: 'Chan', videoFolder: `Chan - Big Build - ${ID}`, stem: `Chan - Big Build [${ID}]`,
      }]]));

      await planTo('Kids', { ...channel, sub_folder: 'TV' });

      expect(callCounts()).toEqual({ videos: 2, classifications: 2, showFindOne: 0, showFindAll: 0 });
    });
  });

  describe('retarget', () => {
    it('recomputes the files for the number the allocator stored', async () => {
      const videoPath = touch(`__Kids/Chan/Chan - Big Build [${ID}].mp4`);
      touch(`__Kids/Chan/Chan - Big Build [${ID}].jpg`);
      videoRows = [videoRow(videoPath)];
      const plan = await planTo('TV');
      const showDir = inDownloads('__TV', 'Chan');
      const stem = `S2024E03151205 - Big Build [${ID}]`;

      const item = planner.retarget(plan.items[0], {
        season: 2024, episode: 3151205, dateNumbered: true, episodeTitle: 'Big Build', fileStem: stem,
      }, showDir);

      const seasonDir = path.join(showDir, 'Season 2024');
      expect(item.files.map((file) => file.to).sort()).toEqual([path.join(seasonDir, `${stem}.jpg`), path.join(seasonDir, `${stem}.mp4`)]);
      expect([item.newVideoPath, item.newAudioPath]).toEqual([path.join(seasonDir, `${stem}.mp4`), null]);
      expect(item.episode).toMatchObject({ season: 2024, episode: 3151205, code: 'S2024E03151205', fileStem: stem, stored: true });
      expect(plan.items[0].episode.episode).toBe(3151200);
    });
  });
});
