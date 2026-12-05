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

    it('moves the video and its sidecars into the season folder under the stem', async () => {
      await episodePlacement.moveEpisodeFiles({ sourceDir: source, youtubeId: ID, seasonDir, stem: STEM });
      expect(fs.readdirSync(seasonDir).sort()).toEqual([`${STEM}.jpg`, `${STEM}.mp4`]);
    });

    it('leaves other videos in the source folder', async () => {
      await episodePlacement.moveEpisodeFiles({ sourceDir: source, youtubeId: ID, seasonDir, stem: STEM });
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
        await expect(episodePlacement.moveEpisodeFiles({ sourceDir: source, youtubeId: ID, seasonDir, stem: STEM }))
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
          await expect(episodePlacement.moveEpisodeFiles({ sourceDir: source, youtubeId: ID, seasonDir, stem: STEM }))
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
          await expect(episodePlacement.moveEpisodeFiles({ sourceDir: source, youtubeId: ID, seasonDir, stem: STEM }))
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
      await episodePlacement.moveEpisodeFiles({ sourceDir: source, youtubeId: ID, seasonDir, stem: STEM });
      expect(fs.readdirSync(seasonDir).sort()).toEqual([`${STEM}.jpg`, `${STEM}.mp4`]);
      expect(fs.readFileSync(path.join(seasonDir, `${STEM}.mp4`), 'utf8')).toBe(`MR - Big Build [${ID}].mp4`);
    });

    it('rejects and keeps the earlier episode files when the source folder holds no file of the video', async () => {
      fs.mkdirSync(seasonDir, { recursive: true });
      fs.writeFileSync(path.join(seasonDir, `${STEM}.mp4`), 'old');
      fs.rmSync(path.join(source, `MR - Big Build [${ID}].mp4`));
      fs.rmSync(path.join(source, `MR - Big Build [${ID}].jpg`));

      await expect(episodePlacement.moveEpisodeFiles({ sourceDir: source, youtubeId: ID, seasonDir, stem: STEM }))
        .rejects.toThrow(`No files of video ${ID} were found in ${source}`);
      expect(fs.readFileSync(path.join(seasonDir, `${STEM}.mp4`), 'utf8')).toBe('old');
    });
  });
});
