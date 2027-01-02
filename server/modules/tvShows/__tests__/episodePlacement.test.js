jest.mock('../showStore', () => ({
  findChannelShow: jest.fn(),
  createChannelShow: jest.fn(),
  relocateChannelShow: jest.fn(),
}));
jest.mock('../episodeAllocator', () => ({ assignDateEpisode: jest.fn(), STATUS_ASSIGNED: 'assigned' }));
jest.mock('../libraryLayouts', () => ({ tvFolderName: jest.fn(), layoutOf: jest.fn(), tvFolderNames: jest.fn() }));
jest.mock('../../configModule', () => ({ directoryPath: '/data' }));
jest.mock('../../../models/channel', () => ({ findAll: jest.fn() }));
jest.mock('../../../models/video', () => ({ count: jest.fn() }));
jest.mock('../../../models/videoclassification', () => ({ findOne: jest.fn(), findAll: jest.fn() }));
jest.mock('../../../models/tvshow', () => ({ findByPk: jest.fn() }));
jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
// Answers undefined (no title show) unless a test says otherwise.
jest.mock('../titleEpisodeAssigner', () => ({ resolveTitlePlacement: jest.fn() }));
jest.mock('../titleShowStore', () => ({ listTitleShows: jest.fn(), highWaterMarks: jest.fn(), raiseHighWater: jest.fn() }));
jest.mock('../../titleFilterRegex', () => ({ classifyTitles: jest.fn() }));
jest.mock('../episodeConflicts', () => ({ recordDuplicate: jest.fn(), recordError: jest.fn() }));
// Retries of a failing move are instant.
jest.mock('../../filesystem/sleep', () => ({ sleep: () => Promise.resolve() }));

const fs = require('fs');
const os = require('os');
const path = require('path');

const ID = 'abcdefghijk';
const STEM = `S2024E03151200 - Big Build [${ID}]`;
const ASSIGNMENT = { season: 2024, episode: 3151200, dateNumbered: true, episodeTitle: 'Big Build', fileStem: STEM };

describe('episodePlacement', () => {
  let episodePlacement;
  let showStore;
  let episodeAllocator;
  let VideoClassification;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    showStore = require('../showStore');
    episodeAllocator = require('../episodeAllocator');
    VideoClassification = require('../../../models/videoclassification');
    episodePlacement = require('../episodePlacement');
    showStore.findChannelShow.mockResolvedValue(null);
    showStore.createChannelShow.mockImplementation(async (p) => ({
      id: 5, channel_id: p.channelId, name: p.name, folder_name: p.folderName, library_folder: p.libraryFolder, external_key: p.channelId,
    }));
    episodeAllocator.assignDateEpisode.mockResolvedValue(ASSIGNMENT);
  });

  describe('planEpisode', () => {
    const ownerRecord = { channel_id: 'UCowner', title: 'Owner Title', uploader: 'Owner Uploader', folder_name: 'Owner Folder' };
    const plan = (overrides = {}) => episodePlacement.planEpisode({
      youtubeId: ID,
      info: { channel: 'Uploader', uploader: 'Uploader', title: 'Big Build', timestamp: 1710504000 },
      channelId: 'UCowner',
      channelRecord: ownerRecord,
      libraryFolder: 'TV Shows',
      uploaderFolderName: 'Uploader Folder',
      ...overrides,
    });

    it('creates the channel show in the TV folder and places the episode in its season folder', async () => {
      const placement = await plan();

      expect(showStore.createChannelShow).toHaveBeenCalledWith({
        channelId: 'UCowner', name: 'Owner Title', folderName: 'Owner Folder', libraryFolder: 'TV Shows',
      });
      expect(placement.seasonDir).toBe(path.join('/data', '__TV Shows', 'Owner Folder', 'Season 2024'));
      expect(placement.showDir).toBe(path.join('/data', '__TV Shows', 'Owner Folder'));
      expect(placement.stem).toBe(ASSIGNMENT.fileStem);
      expect(placement.assignment).toBe(ASSIGNMENT);
    });

    it('reuses an existing show in the same folder', async () => {
      const show = { id: 2, channel_id: 'UCowner', name: 'Owner', folder_name: 'Pinned', library_folder: 'TV Shows' };
      showStore.findChannelShow.mockResolvedValue(show);

      const placement = await plan();

      expect(showStore.createChannelShow).not.toHaveBeenCalled();
      expect(showStore.relocateChannelShow).not.toHaveBeenCalled();
      expect(placement.show).toBe(show);
      expect(placement.showDir).toBe(path.join('/data', '__TV Shows', 'Pinned'));
    });

    it('relocates an existing show stored in another folder and places the episode there', async () => {
      const show = { id: 2, channel_id: 'UCowner', name: 'Owner', folder_name: 'Pinned', library_folder: 'Anime' };
      const relocated = { ...show, library_folder: 'TV Shows', folder_name: 'Pinned (UCowner)' };
      showStore.findChannelShow.mockResolvedValue(show);
      showStore.relocateChannelShow.mockResolvedValue(relocated);

      const placement = await plan();

      expect(showStore.relocateChannelShow).toHaveBeenCalledWith(show, 'TV Shows');
      expect(showStore.createChannelShow).not.toHaveBeenCalled();
      expect(placement.show).toBe(relocated);
      expect(placement.showDir).toBe(path.join('/data', '__TV Shows', 'Pinned (UCowner)'));
      expect(episodeAllocator.assignDateEpisode).toHaveBeenCalledWith(expect.objectContaining({ show: relocated }));
    });

    // The temp folder is the uploader's, which for a VEVO or Topic upload is not the owner.
    it('names the show folder after the channel title when the channel has no folder name', async () => {
      await plan({ channelRecord: { ...ownerRecord, folder_name: null } });

      expect(showStore.createChannelShow).toHaveBeenCalledWith(expect.objectContaining({ folderName: 'Owner Title' }));
    });

    it('names the show folder after the channel uploader name when it has neither folder name nor title', async () => {
      await plan({ channelRecord: { ...ownerRecord, folder_name: null, title: null } });

      expect(showStore.createChannelShow).toHaveBeenCalledWith(expect.objectContaining({ folderName: 'Owner Uploader' }));
    });

    it('names the show folder after the uploader folder when the channel has no folder name, title or uploader', async () => {
      await plan({ channelRecord: { ...ownerRecord, folder_name: null, title: null, uploader: null } });

      expect(showStore.createChannelShow).toHaveBeenCalledWith(expect.objectContaining({
        folderName: 'Uploader Folder', name: 'Uploader Folder',
      }));
    });

    it('names the show after the channel\'s uploader name when it has no title', async () => {
      await plan({ channelRecord: { ...ownerRecord, title: null } });

      expect(showStore.createChannelShow).toHaveBeenCalledWith(expect.objectContaining({ name: 'Owner Uploader' }));
    });

    it('numbers the episode in the show for the owner channel', async () => {
      await plan();

      expect(episodeAllocator.assignDateEpisode).toHaveBeenCalledWith(expect.objectContaining({
        show: expect.objectContaining({ id: 5 }), youtubeId: ID, channelId: 'UCowner',
      }));
    });

    it('rejects when the episode cannot be numbered', async () => {
      episodeAllocator.assignDateEpisode.mockRejectedValue(new Error('db down'));

      await expect(plan()).rejects.toThrow('db down');
    });

    describe('title shows', () => {
      const titleShowRow = {
        id: 3, kind: 'title', channel_id: 'UCowner', name: 'Beyblade', folder_name: 'Beyblade', library_folder: 'TV Shows', external_key: 'uuid-3',
      };
      const titleAssignment = { season: 1, episode: 20, dateNumbered: false, episodeTitle: 'Relative', fileStem: `S01E20 - Relative [${ID}]` };
      let titleAssigner;
      let logger;

      beforeEach(() => {
        titleAssigner = require('../titleEpisodeAssigner');
        logger = require('../../../logger');
      });

      it('asks the owner channel\'s title shows first', async () => {
        await plan();

        expect(titleAssigner.resolveTitlePlacement).toHaveBeenCalledWith({
          youtubeId: ID, info: expect.objectContaining({ title: 'Big Build' }), ownerChannelId: 'UCowner',
        });
      });

      it('places a title show episode in the title show\'s season folder under its stem', async () => {
        titleAssigner.resolveTitlePlacement.mockResolvedValue({ show: titleShowRow, assignment: titleAssignment, seasonNames: { 1: 'Metal Fusion' } });

        await expect(plan()).resolves.toEqual({
          show: titleShowRow,
          assignment: titleAssignment,
          showDir: path.join('/data', '__TV Shows', 'Beyblade'),
          seasonDir: path.join('/data', '__TV Shows', 'Beyblade', 'Season 01'),
          stem: titleAssignment.fileStem,
          namedSeasons: { 1: 'Metal Fusion' },
        });
        expect(showStore.findChannelShow).not.toHaveBeenCalled();
        expect(episodeAllocator.assignDateEpisode).not.toHaveBeenCalled();
      });

      it('treats a title show folder spelled in another case as the channel\'s TV shows folder', async () => {
        titleAssigner.resolveTitlePlacement.mockResolvedValue({
          show: { ...titleShowRow, library_folder: 'tv shows' }, assignment: titleAssignment, seasonNames: {},
        });

        const placement = await plan();

        expect(placement.show.id).toBe(3);
        expect(episodeAllocator.assignDateEpisode).not.toHaveBeenCalled();
      });

      it('skips a title show outside the channel\'s TV shows folder with a warning and numbers the video in the channel\'s own show', async () => {
        titleAssigner.resolveTitlePlacement.mockResolvedValue({
          show: { ...titleShowRow, library_folder: 'Anime' }, assignment: titleAssignment, seasonNames: {},
        });

        const placement = await plan();

        expect(logger.warn).toHaveBeenCalledWith(
          expect.objectContaining({ youtubeId: ID, showId: 3, libraryFolder: 'TV Shows' }),
          expect.any(String)
        );
        expect(placement.show.id).toBe(5);
        expect(episodeAllocator.assignDateEpisode).toHaveBeenCalledWith(expect.objectContaining({ show: expect.objectContaining({ id: 5 }) }));
      });

      it('numbers the video in the channel\'s own show with a warning when the title show row is gone', async () => {
        titleAssigner.resolveTitlePlacement.mockResolvedValue({ show: null, assignment: titleAssignment, seasonNames: {} });

        const placement = await plan();

        expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ youtubeId: ID }), expect.any(String));
        expect(placement.show.id).toBe(5);
        expect(episodeAllocator.assignDateEpisode).toHaveBeenCalledWith(expect.objectContaining({ show: expect.objectContaining({ id: 5 }) }));
      });

      it('numbers the video in the channel\'s own show and logs the error when the title show lookup fails', async () => {
        const failure = new Error('db down');
        titleAssigner.resolveTitlePlacement.mockRejectedValue(failure);

        const placement = await plan();

        expect(logger.error).toHaveBeenCalledWith({ err: failure, youtubeId: ID, channelId: 'UCowner' }, expect.any(String));
        expect(placement.show.id).toBe(5);
        expect(placement.assignment).toBe(ASSIGNMENT);
      });

      describe('through the real title show lookup', () => {
        const titleShow = {
          id: 3,
          key: 'title:3',
          name: 'Beyblade',
          excludeTerms: [],
          seasonNames: {},
          patterns: [{ id: 30, key: 'title:3#0', compiledRegex: 'x', seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title' }],
        };
        let store;
        let titleFilterRegex;
        let conflicts;
        let TvShow;

        beforeEach(() => {
          titleAssigner.resolveTitlePlacement.mockImplementation(jest.requireActual('../titleEpisodeAssigner').resolveTitlePlacement);
          store = require('../titleShowStore');
          titleFilterRegex = require('../../titleFilterRegex');
          conflicts = require('../episodeConflicts');
          TvShow = require('../../../models/tvshow');
          // The lookup reads and writes the video's row; the module-wide mock lacks these.
          VideoClassification.findByPk = jest.fn().mockResolvedValue(null);
          VideoClassification.create = jest.fn(async (values) => values);
          VideoClassification.findAll.mockResolvedValue([]);
          store.listTitleShows.mockResolvedValue([titleShow]);
          store.highWaterMarks.mockResolvedValue(new Map());
          TvShow.findByPk.mockResolvedValue(titleShowRow);
        });

        it('makes one lookup and no Python call for a TV channel without title shows, and places the episode as before', async () => {
          store.listTitleShows.mockResolvedValue([]);

          const placement = await plan();

          expect(store.listTitleShows).toHaveBeenCalledTimes(1);
          expect(store.listTitleShows).toHaveBeenCalledWith('UCowner');
          expect(titleFilterRegex.classifyTitles).not.toHaveBeenCalled();
          expect(VideoClassification.findByPk).not.toHaveBeenCalled();
          expect(placement).toEqual({
            show: {
              id: 5, channel_id: 'UCowner', name: 'Owner Title', folder_name: 'Owner Folder', library_folder: 'TV Shows', external_key: 'UCowner',
            },
            assignment: ASSIGNMENT,
            showDir: path.join('/data', '__TV Shows', 'Owner Folder'),
            seasonDir: path.join('/data', '__TV Shows', 'Owner Folder', 'Season 2024'),
            stem: STEM,
          });
        });

        it('places a re-downloaded title episode at its stored stem and never numbers it by date', async () => {
          VideoClassification.findByPk.mockResolvedValue({
            youtube_id: ID, channel_id: 'UCowner', show_id: 3, status: 'assigned', season: 1, episode: 20, source: 'title',
            episode_title: 'Relative', file_stem: titleAssignment.fileStem, title_opt_out: false,
          });

          const placement = await plan();

          expect(placement.seasonDir).toBe(path.join('/data', '__TV Shows', 'Beyblade', 'Season 01'));
          expect(placement.stem).toBe(titleAssignment.fileStem);
          expect(episodeAllocator.assignDateEpisode).not.toHaveBeenCalled();
          expect(titleFilterRegex.classifyTitles).not.toHaveBeenCalled();
        });

        it('records a new upload whose title number is held as a downloaded duplicate and numbers it by date in the channel\'s own show', async () => {
          titleFilterRegex.classifyTitles.mockResolvedValue([{ index: 0, groups: { episode: '20', title: 'Relative' } }]);
          VideoClassification.findAll.mockResolvedValue([{ youtube_id: 'heldBy00001', season: 1, episode: 20 }]);

          const placement = await plan();

          expect(conflicts.recordDuplicate).toHaveBeenCalledWith(expect.objectContaining({
            youtubeId: ID, channelId: 'UCowner', showId: 3, season: 1, episode: 20, duplicateOf: 'heldBy00001', downloaded: true,
          }));
          expect(episodeAllocator.assignDateEpisode).toHaveBeenCalledWith(expect.objectContaining({ show: expect.objectContaining({ id: 5 }) }));
          expect(placement.show.id).toBe(5);
        });

        it('numbers the video in the channel\'s own show and records an error without its text when the title check fails', async () => {
          const failure = new Error('Traceback (most recent call last): File "/app/server/utils/title-filter-regex.py"');
          titleFilterRegex.classifyTitles.mockRejectedValue(failure);

          const placement = await plan();

          expect(conflicts.recordError).toHaveBeenCalledWith({ youtubeId: ID, channelId: 'UCowner' });
          expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ err: failure }), expect.any(String));
          expect(episodeAllocator.assignDateEpisode).toHaveBeenCalled();
          expect(placement.show.id).toBe(5);
        });
      });
    });
  });

  describe('earliestEpisodeDate', () => {
    it('reads the date of the lowest assigned episode', async () => {
      VideoClassification.findOne.mockResolvedValue({ season: 2019, episode: 4050000 });
      await expect(episodePlacement.earliestEpisodeDate(5)).resolves.toBe('2019-04-05');
    });

    it('returns null for a show without episodes', async () => {
      VideoClassification.findOne.mockResolvedValue(null);
      await expect(episodePlacement.earliestEpisodeDate(5)).resolves.toBeNull();
    });
  });

  describe('writeEpisodeMetadata', () => {
    let showDir;
    beforeEach(() => { showDir = fs.mkdtempSync(path.join(os.tmpdir(), 'episode-meta-')); });
    afterEach(() => fs.rmSync(showDir, { recursive: true, force: true }));

    const write = () => {
      const seasonDir = path.join(showDir, 'Season 2024');
      fs.mkdirSync(seasonDir);
      return episodePlacement.writeEpisodeMetadata({
        placement: {
          show: { id: 5, name: 'Mark Rober', external_key: 'UC1' }, assignment: ASSIGNMENT, showDir, seasonDir, stem: STEM,
        },
        info: { id: ID, title: 'Big Build', upload_date: '20240315' },
        showPlot: 'Engineering',
      });
    };

    it('writes the episode NFO next to the episode', async () => {
      await write();
      const xml = fs.readFileSync(path.join(showDir, 'Season 2024', `${STEM}.nfo`), 'utf8');
      expect(xml).toContain('<episode>3151200</episode>');
    });

    it('writes tvshow.nfo with the earliest episode as premiered', async () => {
      VideoClassification.findOne.mockResolvedValue({ season: 2019, episode: 4050000 });
      await write();
      const xml = fs.readFileSync(path.join(showDir, 'tvshow.nfo'), 'utf8');
      expect(xml).toContain('<premiered>2019-04-05</premiered>');
    });

    it('identifies the show in tvshow.nfo by its YouTube channel id', async () => {
      await write();
      const xml = fs.readFileSync(path.join(showDir, 'tvshow.nfo'), 'utf8');
      expect(xml).toContain('<uniqueid type="youtube" default="true">UC1</uniqueid>');
    });

    describe('for a title show', () => {
      const TITLE_STEM = `S01E20 - Relative [${ID}]`;
      const writeTitle = (namedSeasons) => {
        const seasonDir = path.join(showDir, 'Season 01');
        fs.mkdirSync(seasonDir, { recursive: true });
        return episodePlacement.writeEpisodeMetadata({
          placement: {
            show: { id: 3, kind: 'title', name: 'Beyblade', external_key: 'uuid-3' },
            assignment: { season: 1, episode: 20, dateNumbered: false, episodeTitle: 'Relative', fileStem: TITLE_STEM },
            showDir,
            seasonDir,
            stem: TITLE_STEM,
            namedSeasons,
          },
          info: { id: ID, title: 'Beyblade Episode 20: Relative', upload_date: '20200809' },
          showPlot: 'Channel description',
        });
      };

      it('writes the episode NFO next to the episode', async () => {
        await writeTitle({});
        const xml = fs.readFileSync(path.join(showDir, 'Season 01', `${TITLE_STEM}.nfo`), 'utf8');
        expect(xml).toContain('<episode>20</episode>');
        expect(xml).toContain('<showtitle>Beyblade</showtitle>');
      });

      it('writes tvshow.nfo with its Youtarr id and named seasons, and no plot or premiered', async () => {
        await writeTitle({ 1: 'Metal Fusion', 2: 'Metal Masters' });

        const xml = fs.readFileSync(path.join(showDir, 'tvshow.nfo'), 'utf8');
        expect(xml).toContain('<uniqueid type="youtarr" default="true">uuid-3</uniqueid>');
        expect(xml).toContain('<namedseason number="1">Metal Fusion</namedseason>');
        expect(xml).toContain('<namedseason number="2">Metal Masters</namedseason>');
        expect(xml).not.toContain('Channel description');
        expect(xml).not.toContain('<premiered>');
        expect(VideoClassification.findOne).not.toHaveBeenCalled();
      });

      it('writes the season\'s season.nfo with its name', async () => {
        await writeTitle({ 1: 'Metal Fusion' });

        expect(fs.readFileSync(path.join(showDir, 'Season 01', 'season.nfo'), 'utf8')).toContain('<title>Metal Fusion</title>');
      });

      it('removes the season.nfo Youtarr wrote when the season has no name', async () => {
        const { buildSeasonNfo } = require('../tvNfo');
        fs.mkdirSync(path.join(showDir, 'Season 01'));
        fs.writeFileSync(path.join(showDir, 'Season 01', 'season.nfo'), buildSeasonNfo({ season: 1, name: 'Old name' }));

        await writeTitle({ 2: 'Metal Masters' });

        expect(fs.existsSync(path.join(showDir, 'Season 01', 'season.nfo'))).toBe(false);
      });
    });
  });

  describe('rewriteEpisodeNfo', () => {
    let seasonDir;
    let TvShow;
    const mediaPath = () => path.join(seasonDir, `${STEM}.mp4`);
    const info = { id: ID, title: 'Big Build', upload_date: '20240315', normalized_rating: 'PG-13' };
    const classification = {
      youtube_id: ID, show_id: 5, status: 'assigned', season: 2024, episode: 3151200, episode_title: 'Big Build', file_stem: STEM,
    };

    beforeEach(() => {
      seasonDir = fs.mkdtempSync(path.join(os.tmpdir(), 'episode-rewrite-'));
      TvShow = require('../../../models/tvshow');
      TvShow.findByPk.mockResolvedValue({ id: 5, name: 'Mark Rober' });
    });
    afterEach(() => fs.rmSync(seasonDir, { recursive: true, force: true }));

    it('writes the episode NFO beside the file with the new rating and resolves true', async () => {
      VideoClassification.findOne.mockResolvedValue(classification);

      await expect(episodePlacement.rewriteEpisodeNfo({ youtubeId: ID, mediaPath: mediaPath(), info })).resolves.toBe(true);

      const xml = fs.readFileSync(path.join(seasonDir, `${STEM}.nfo`), 'utf8');
      expect(xml).toContain('<showtitle>Mark Rober</showtitle>');
      expect(xml).toContain('<season>2024</season>');
      expect(xml).toContain('<episode>3151200</episode>');
      expect(xml).toContain('<mpaa>PG-13</mpaa>');
    });

    it('writes nothing and resolves false without a classification', async () => {
      VideoClassification.findOne.mockResolvedValue(null);

      await expect(episodePlacement.rewriteEpisodeNfo({ youtubeId: ID, mediaPath: mediaPath(), info })).resolves.toBe(false);

      expect(fs.readdirSync(seasonDir)).toEqual([]);
    });

    it('writes nothing when the file is not named as the stored episode', async () => {
      VideoClassification.findOne.mockResolvedValue(classification);
      const movieStyle = path.join(seasonDir, `Big Build [${ID}].mp4`);

      await expect(episodePlacement.rewriteEpisodeNfo({ youtubeId: ID, mediaPath: movieStyle, info })).resolves.toBe(false);

      expect(fs.readdirSync(seasonDir)).toEqual([]);
    });
  });

  describe('moveEpisodeFiles', () => {
    let root;
    let source;
    let seasonDir;

    beforeEach(() => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), 'episode-move-'));
      source = path.join(root, 'temp', 'Mark Rober');
      seasonDir = path.join(root, 'TV', 'Mark Rober', 'Season 2024');
      fs.mkdirSync(source, { recursive: true });
      for (const name of [`MR - Big Build [${ID}].mp4`, `MR - Big Build [${ID}].jpg`, 'MR - Other [zzzzzzzzzzz].mp4']) {
        fs.writeFileSync(path.join(source, name), name);
      }
    });
    afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

    const moveParams = (overrides = {}) => ({
      sourceDir: source, youtubeId: ID, seasonDir, stem: STEM,
      mediaFile: `MR - Big Build [${ID}].mp4`, videoFile: `MR - Big Build [${ID}].mp4`, ...overrides,
    });

    it('moves the video and its sidecars into the season folder under the stem', async () => {
      await episodePlacement.moveEpisodeFiles(moveParams());
      expect(fs.readdirSync(seasonDir).sort()).toEqual([`${STEM}.jpg`, `${STEM}.mp4`]);
    });

    it('leaves other videos in the source folder', async () => {
      await episodePlacement.moveEpisodeFiles(moveParams());
      expect(fs.readdirSync(source)).toEqual(['MR - Other [zzzzzzzzzzz].mp4']);
    });

    // Mirrors fs-extra's move across filesystems: with overwrite it removes the
    // destination first, then the copy fails. The earlier episode must not be
    // the destination of that move.
    it('keeps the earlier episode file when the transfer of its replacement fails', async () => {
      fs.mkdirSync(seasonDir, { recursive: true });
      fs.writeFileSync(path.join(seasonDir, `${STEM}.mp4`), 'old');
      const fsExtra = require('fs-extra');
      const realMove = fsExtra.move;
      const move = jest.spyOn(fsExtra, 'move').mockImplementation(async (from, to, opts) => {
        if (!from.endsWith('.mp4')) return realMove(from, to, opts);
        if (opts && opts.overwrite) await fsExtra.remove(to);
        throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });
      });
      try {
        await expect(episodePlacement.moveEpisodeFiles(moveParams()))
          .rejects.toThrow('no space left on device');
        expect(fs.readFileSync(path.join(seasonDir, `${STEM}.mp4`), 'utf8')).toBe('old');
        expect(fs.readdirSync(seasonDir).filter((name) => name.endsWith('.part'))).toEqual([]);
      } finally {
        move.mockRestore();
      }
    });

    describe('when a later file fails', () => {
      const failThird = () => {
        const filesystem = require('../../filesystem');
        const real = filesystem.replaceFileWithRetries;
        let calls = 0;
        return jest.spyOn(filesystem, 'replaceFileWithRetries').mockImplementation(async (...args) => {
          calls += 1;
          if (calls === 3) throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
          return real(...args);
        });
      };

      beforeEach(() => {
        fs.writeFileSync(path.join(source, `MR - Big Build [${ID}].srt`), 'subs');
        jest.resetModules();
      });

      it('moves the files already placed back to the source folder and rethrows', async () => {
        const spy = failThird();
        episodePlacement = require('../episodePlacement');
        try {
          await expect(episodePlacement.moveEpisodeFiles(moveParams()))
            .rejects.toMatchObject({ code: 'EACCES' });
          expect(fs.readdirSync(source).sort()).toEqual([
            `MR - Big Build [${ID}].jpg`, `MR - Big Build [${ID}].mp4`, `MR - Big Build [${ID}].srt`, 'MR - Other [zzzzzzzzzzz].mp4',
          ]);
          expect(fs.readdirSync(seasonDir)).toEqual([]);
        } finally {
          spy.mockRestore();
        }
      });

      it('leaves a file that replaced an earlier copy in the season folder', async () => {
        fs.mkdirSync(seasonDir, { recursive: true });
        fs.writeFileSync(path.join(seasonDir, `${STEM}.jpg`), 'old');
        const spy = failThird();
        episodePlacement = require('../episodePlacement');
        try {
          await expect(episodePlacement.moveEpisodeFiles(moveParams()))
            .rejects.toMatchObject({ code: 'EACCES' });
          expect(fs.readFileSync(path.join(seasonDir, `${STEM}.jpg`), 'utf8')).toBe(`MR - Big Build [${ID}].jpg`);
          expect(fs.readdirSync(seasonDir)).toEqual([`${STEM}.jpg`]);
          expect(fs.existsSync(path.join(source, `MR - Big Build [${ID}].mp4`))).toBe(true);
        } finally {
          spy.mockRestore();
        }
      });
    });

    it('replaces older files of the same video in the season folder', async () => {
      fs.mkdirSync(seasonDir, { recursive: true });
      fs.writeFileSync(path.join(seasonDir, `${STEM}.webm`), 'old');
      fs.writeFileSync(path.join(seasonDir, `${STEM}.mp4`), 'old');
      await episodePlacement.moveEpisodeFiles(moveParams());
      expect(fs.readdirSync(seasonDir).sort()).toEqual([`${STEM}.jpg`, `${STEM}.mp4`]);
      expect(fs.readFileSync(path.join(seasonDir, `${STEM}.mp4`), 'utf8')).toBe(`MR - Big Build [${ID}].mp4`);
    });

    it('rejects and keeps the earlier episode files when the source folder holds no file of the video', async () => {
      fs.mkdirSync(seasonDir, { recursive: true });
      fs.writeFileSync(path.join(seasonDir, `${STEM}.mp4`), 'old');
      fs.rmSync(path.join(source, `MR - Big Build [${ID}].mp4`));
      fs.rmSync(path.join(source, `MR - Big Build [${ID}].jpg`));

      await expect(episodePlacement.moveEpisodeFiles(moveParams()))
        .rejects.toThrow(`No files of video ${ID} were found in ${source}`);
      expect(fs.readFileSync(path.join(seasonDir, `${STEM}.mp4`), 'utf8')).toBe('old');
    });

    it('rejects and keeps the earlier episode files when only sidecars of the video were downloaded', async () => {
      fs.mkdirSync(seasonDir, { recursive: true });
      fs.writeFileSync(path.join(seasonDir, `${STEM}.mp4`), 'old');
      fs.rmSync(path.join(source, `MR - Big Build [${ID}].mp4`));

      await expect(episodePlacement.moveEpisodeFiles(moveParams())).rejects.toMatchObject({ code: 'ENOENT' });
      expect(fs.readdirSync(seasonDir)).toEqual([`${STEM}.mp4`]);
      expect(fs.readFileSync(path.join(seasonDir, `${STEM}.mp4`), 'utf8')).toBe('old');
    });

    it('rejects and keeps the earlier episode files when the downloaded video is empty', async () => {
      fs.mkdirSync(seasonDir, { recursive: true });
      fs.writeFileSync(path.join(seasonDir, `${STEM}.mp4`), 'old');
      fs.writeFileSync(path.join(source, `MR - Big Build [${ID}].mp4`), '');

      await expect(episodePlacement.moveEpisodeFiles(moveParams()))
        .rejects.toThrow(`MR - Big Build [${ID}].mp4 is empty or not a file`);
      expect(fs.readdirSync(seasonDir)).toEqual([`${STEM}.mp4`]);
      expect(fs.readFileSync(path.join(seasonDir, `${STEM}.mp4`), 'utf8')).toBe('old');
    });

    describe('when an MP3 is downloaded over an earlier video', () => {
      const mp3 = `MR - Big Build [${ID}].mp3`;
      const mp4 = `MR - Big Build [${ID}].mp4`;

      beforeEach(() => {
        fs.mkdirSync(seasonDir, { recursive: true });
        fs.writeFileSync(path.join(seasonDir, `${STEM}.mp4`), 'old');
        fs.writeFileSync(path.join(seasonDir, `${STEM}.en.srt`), 'old subs');
        fs.writeFileSync(path.join(source, mp3), 'audio');
      });

      it('keeps the earlier video and its subtitles when the download has no video', async () => {
        fs.rmSync(path.join(source, mp4));

        await episodePlacement.moveEpisodeFiles(moveParams({ mediaFile: mp3, videoFile: null }));
        expect(fs.readdirSync(seasonDir).sort()).toEqual([`${STEM}.en.srt`, `${STEM}.jpg`, `${STEM}.mp3`, `${STEM}.mp4`]);
        expect(fs.readFileSync(path.join(seasonDir, `${STEM}.mp4`), 'utf8')).toBe('old');
      });

      it.each([
        ['macOS metadata file', `._MR - Big Build [${ID}].mp4`],
        ['yt-dlp temp file', `MR - Big Build [${ID}].temp.mp4`],
      ])('keeps the earlier video when a %s is the only other .mp4', async (_label, strayFile) => {
        fs.rmSync(path.join(source, mp4));
        fs.writeFileSync(path.join(source, strayFile), 'stray');

        await episodePlacement.moveEpisodeFiles(moveParams({ mediaFile: mp3, videoFile: null }));
        expect(fs.readFileSync(path.join(seasonDir, `${STEM}.mp4`), 'utf8')).toBe('old');
      });

      it('rejects and keeps the earlier episode files when the video beside the MP3 is empty', async () => {
        fs.writeFileSync(path.join(source, mp4), '');

        await expect(episodePlacement.moveEpisodeFiles(moveParams({ mediaFile: mp3 })))
          .rejects.toThrow(`${mp4} is empty or not a file`);
        expect(fs.readdirSync(seasonDir).sort()).toEqual([`${STEM}.en.srt`, `${STEM}.mp4`]);
        expect(fs.readFileSync(path.join(seasonDir, `${STEM}.mp4`), 'utf8')).toBe('old');
      });

      it('replaces the earlier files when a new video is beside the MP3', async () => {
        await episodePlacement.moveEpisodeFiles(moveParams({ mediaFile: mp3 }));
        expect(fs.readdirSync(seasonDir).sort()).toEqual([`${STEM}.jpg`, `${STEM}.mp3`, `${STEM}.mp4`]);
        expect(fs.readFileSync(path.join(seasonDir, `${STEM}.mp4`), 'utf8')).toBe(mp4);
      });
    });
  });
});
