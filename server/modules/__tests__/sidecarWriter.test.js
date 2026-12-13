jest.mock('../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock('../configModule', () => ({ getConfig: jest.fn(), getImagePath: jest.fn() }));
jest.mock('../tvShows/episodePlacement', () => ({ earliestEpisodeDate: jest.fn() }));
jest.mock('../../models/tvshowseason', () => ({ findAll: jest.fn() }));
jest.mock('../../models/video', () => ({ findAll: jest.fn(async () => []), findOne: jest.fn(async () => null) }));
jest.mock('../../models/videoclassification', () => ({ findAll: jest.fn(async () => []), findOne: jest.fn(async () => null) }));
jest.mock('child_process', () => ({ execFile: jest.fn(), execFileSync: jest.fn() }));
jest.mock('axios', () => ({ get: jest.fn(async () => { throw new Error('no requests in tests'); }) }));

const fs = require('fs');
const os = require('os');
const path = require('path');
const { TINY_JPEG } = require('../tvShows/__tests__/fixtures/tinyJpeg');
const { readMarker } = require('../tvShows/posterMarker');

const ID = 'abcdefghijk';
const INFO = { id: ID, title: 'Big Build', upload_date: '20240315', uploader: 'Builder', duration: 600, description: 'Plot' };

describe('sidecarWriter', () => {
  let sidecarWriter;
  let configModule;
  let episodePlacement;
  let root;
  let videoDir;
  let videoPath;
  let imageDir;

  beforeEach(() => {
    jest.resetModules();
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'sidecar-writer-'));
    videoDir = path.join(root, 'Show', 'Season 2024');
    imageDir = path.join(root, 'images');
    fs.mkdirSync(videoDir, { recursive: true });
    fs.mkdirSync(imageDir);
    videoPath = path.join(videoDir, `S2024E03151200 - Big Build [${ID}].mp4`);
    fs.writeFileSync(videoPath, 'video');
    configModule = require('../configModule');
    configModule.getConfig.mockReturnValue({});
    configModule.getImagePath.mockReturnValue(imageDir);
    configModule.directoryPath = root;
    configModule.ffmpegPath = 'ffmpeg';
    episodePlacement = require('../tvShows/episodePlacement');
    episodePlacement.earliestEpisodeDate.mockResolvedValue('2024-03-15');
    sidecarWriter = require('../sidecarWriter');
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  const sibling = (suffix) => path.join(videoDir, `S2024E03151200 - Big Build [${ID}]${suffix}`);
  const episode = { showTitle: 'Builder', season: 2024, episode: 3151200, episodeTitle: 'Big Build' };

  describe('writeVideoSidecars', () => {
    it('writes an episode NFO for an episode', async () => {
      await sidecarWriter.writeVideoSidecars({ videoPath, info: INFO, episode });

      const nfo = fs.readFileSync(sibling('.nfo'), 'utf8');
      expect(nfo).toContain('<episodedetails>');
      expect(nfo).toContain('<episode>3151200</episode>');
    });

    it('writes the episode NFO even when video NFO files are turned off', async () => {
      configModule.getConfig.mockReturnValue({ writeVideoNfoFiles: false });

      await sidecarWriter.writeVideoSidecars({ videoPath, info: INFO, episode });

      expect(fs.existsSync(sibling('.nfo'))).toBe(true);
    });

    it('writes a movie NFO for a movie-style video', async () => {
      await sidecarWriter.writeVideoSidecars({ videoPath, info: INFO });

      expect(fs.readFileSync(sibling('.nfo'), 'utf8')).toContain('<movie>');
    });

    it('keeps the date added of an NFO the video had before it moved', async () => {
      const oldNfo = path.join(root, 'Old place', `Big Build [${ID}].nfo`);
      fs.mkdirSync(path.dirname(oldNfo));
      fs.writeFileSync(oldNfo, '<movie>\n  <dateadded>2023-01-02 03:04:05</dateadded>\n</movie>\n');

      await sidecarWriter.writeVideoSidecars({
        videoPath, info: INFO, previousNfos: [oldNfo], downloadedAt: new Date(Date.UTC(2024, 5, 6, 7, 8, 9)),
      });

      expect(fs.readFileSync(sibling('.nfo'), 'utf8')).toContain('<dateadded>2023-01-02 03:04:05</dateadded>');
    });

    it('dates the NFO by the download time when no earlier NFO holds a date added', async () => {
      const episodeNfo = path.join(root, 'Old place', `S2024E03151200 - Big Build [${ID}].nfo`);
      fs.mkdirSync(path.dirname(episodeNfo));
      fs.writeFileSync(episodeNfo, '<episodedetails>\n  <title>Big Build</title>\n</episodedetails>\n');

      await sidecarWriter.writeVideoSidecars({
        videoPath, info: INFO, previousNfos: [episodeNfo], downloadedAt: new Date(Date.UTC(2024, 5, 6, 7, 8, 9)),
      });

      expect(fs.readFileSync(sibling('.nfo'), 'utf8')).toContain('<dateadded>2024-06-06 07:08:09</dateadded>');
    });

    it('writes no movie NFO when video NFO files are turned off', async () => {
      configModule.getConfig.mockReturnValue({ writeVideoNfoFiles: false });

      const written = await sidecarWriter.writeVideoSidecars({ videoPath, info: INFO });

      expect(written).toEqual([]);
      expect(fs.existsSync(sibling('.nfo'))).toBe(false);
    });

    it('copies the thumbnail as fanart and backdrop when those are turned on', async () => {
      configModule.getConfig.mockReturnValue({ writeVideoNfoFiles: false, writeVideoFanart: true, writeBackdropImages: true });
      fs.writeFileSync(sibling('.jpg'), 'thumb');

      await sidecarWriter.writeVideoSidecars({ videoPath, info: INFO });

      expect(fs.readFileSync(sibling('-fanart.jpg'), 'utf8')).toBe('thumb');
      expect(fs.readFileSync(sibling('-backdrop.jpg'), 'utf8')).toBe('thumb');
    });

    it('keeps an existing fanart file', async () => {
      configModule.getConfig.mockReturnValue({ writeVideoNfoFiles: false, writeVideoFanart: true });
      fs.writeFileSync(sibling('.jpg'), 'thumb');
      fs.writeFileSync(sibling('-fanart.jpg'), 'custom');

      await sidecarWriter.writeVideoSidecars({ videoPath, info: INFO });

      expect(fs.readFileSync(sibling('-fanart.jpg'), 'utf8')).toBe('custom');
    });
  });

  describe('writeFolderArt', () => {
    it('copies the cached channel avatar as poster.jpg', () => {
      fs.writeFileSync(path.join(imageDir, 'channelthumb-UC1.jpg'), 'avatar');

      const written = sidecarWriter.writeFolderArt({ channelId: 'UC1', folderPath: videoDir });

      expect(written).toEqual([path.join(videoDir, 'poster.jpg')]);
      expect(fs.readFileSync(path.join(videoDir, 'poster.jpg'), 'utf8')).toBe('avatar');
    });

    it('copies the banner only when backdrops are turned on', () => {
      fs.writeFileSync(path.join(imageDir, 'channelbanner-UC1.jpg'), 'banner');

      sidecarWriter.writeFolderArt({ channelId: 'UC1', folderPath: videoDir });
      expect(fs.existsSync(path.join(videoDir, 'backdrop.jpg'))).toBe(false);

      configModule.getConfig.mockReturnValue({ writeBackdropImages: true });
      sidecarWriter.writeFolderArt({ channelId: 'UC1', folderPath: videoDir });
      expect(fs.readFileSync(path.join(videoDir, 'backdrop.jpg'), 'utf8')).toBe('banner');
    });

    it('writes nothing into a folder that does not exist', () => {
      fs.writeFileSync(path.join(imageDir, 'channelthumb-UC1.jpg'), 'avatar');

      expect(sidecarWriter.writeFolderArt({ channelId: 'UC1', folderPath: path.join(root, 'missing') })).toEqual([]);
    });
  });

  describe('writeShowMetadata', () => {
    it('writes tvshow.nfo with the earliest episode date and the show art', async () => {
      const showDir = path.join(root, 'Show');
      fs.writeFileSync(path.join(imageDir, 'channelthumb-UC1.jpg'), 'avatar');

      await sidecarWriter.writeShowMetadata({
        show: { id: 3, name: 'Builder', channel_id: 'UC1', external_key: 'UC1' },
        showDir,
        plot: 'About',
      });

      const nfo = fs.readFileSync(path.join(showDir, 'tvshow.nfo'), 'utf8');
      expect(nfo).toContain('<premiered>2024-03-15</premiered>');
      expect(nfo).toContain('<uniqueid type="custom">UC1</uniqueid>');
      expect(fs.existsSync(path.join(showDir, 'poster.jpg'))).toBe(true);
    });

    describe('a title show', () => {
      const titleShow = { id: 9, kind: 'title', name: 'Beyblade', channel_id: 'UC1', external_key: 'key-9' };
      let TvShowSeason;
      let showDir;

      beforeEach(() => {
        TvShowSeason = require('../../models/tvshowseason');
        TvShowSeason.findAll.mockResolvedValue([
          { season: 2, name: 'V-Force' }, { season: 3, name: null }, { season: 4, name: 'Metal' },
        ]);
        require('../../models/videoclassification').findAll.mockResolvedValue([]);
        showDir = path.join(root, 'Beyblade');
        fs.mkdirSync(path.join(showDir, 'Season 02'), { recursive: true });
        fs.mkdirSync(path.join(showDir, 'Season 03'), { recursive: true });
      });

      it('writes tvshow.nfo with its own key and its named seasons', async () => {
        await sidecarWriter.writeShowMetadata({ show: titleShow, showDir, plot: 'About the channel' });

        const nfo = fs.readFileSync(path.join(showDir, 'tvshow.nfo'), 'utf8');
        expect(nfo).toContain('<uniqueid type="youtarr" default="true">key-9</uniqueid>');
        expect(nfo).toContain('<namedseason number="2">V-Force</namedseason>');
        expect(nfo).toContain('<namedseason number="4">Metal</namedseason>');
        expect(nfo).not.toContain('<namedseason number="3">');
        expect(nfo).not.toContain('About the channel');
        expect(episodePlacement.earliestEpisodeDate).not.toHaveBeenCalled();
        expect(TvShowSeason.findAll).toHaveBeenCalledWith(expect.objectContaining({ where: { show_id: 9 } }));
      });

      it('writes a season.nfo in each existing season folder that has a name, and no folder for the others', async () => {
        await sidecarWriter.writeShowMetadata({ show: titleShow, showDir });

        expect(fs.readFileSync(path.join(showDir, 'Season 02', 'season.nfo'), 'utf8')).toContain('<title>V-Force</title>');
        expect(fs.existsSync(path.join(showDir, 'Season 03', 'season.nfo'))).toBe(false);
        expect(fs.existsSync(path.join(showDir, 'Season 04'))).toBe(false);
      });

      it('removes the season.nfo Youtarr wrote for a season whose name was removed', async () => {
        TvShowSeason.findAll.mockResolvedValueOnce([{ season: 3, name: 'Old name' }]);
        await sidecarWriter.writeShowMetadata({ show: titleShow, showDir });
        expect(fs.existsSync(path.join(showDir, 'Season 03', 'season.nfo'))).toBe(true);

        await sidecarWriter.writeShowMetadata({ show: titleShow, showDir });

        expect(fs.existsSync(path.join(showDir, 'Season 03', 'season.nfo'))).toBe(false);
      });

      it('copies the channel art into the show folder, marked as Youtarr\'s poster', async () => {
        fs.writeFileSync(path.join(imageDir, 'channelthumb-UC1.jpg'), TINY_JPEG);

        await sidecarWriter.writeShowMetadata({ show: titleShow, showDir });

        expect(readMarker(fs.readFileSync(path.join(showDir, 'poster.jpg')))).toMatchObject({ source: 'channel', intact: true });
      });

      it('builds the poster from the first downloaded episode\'s thumbnail', async () => {
        const episodeFile = path.join(showDir, 'Season 02', `Beyblade - s02e01 [${ID}].mp4`);
        const thumbnail = path.join(showDir, 'Season 02', `Beyblade - s02e01 [${ID}].jpg`);
        fs.writeFileSync(thumbnail, 'thumb');
        fs.writeFileSync(path.join(imageDir, 'channelthumb-UC1.jpg'), TINY_JPEG);
        require('../../models/videoclassification').findOne.mockResolvedValueOnce({ youtube_id: ID, season: 2, episode: 1 });
        require('../../models/video').findOne.mockResolvedValueOnce({ filePath: episodeFile, audioFilePath: null });
        const childProcess = require('child_process');
        const fedToFfmpeg = [];
        childProcess.execFile.mockImplementation((file, args, options, callback) => {
          fs.writeFileSync(args[args.length - 1], TINY_JPEG);
          setImmediate(() => callback(null, '', ''));
          return { stdin: { on: jest.fn(), end: (bytes) => fedToFfmpeg.push(Buffer.from(bytes).toString()) } };
        });

        await sidecarWriter.writeShowMetadata({ show: titleShow, showDir });

        expect(fedToFfmpeg).toEqual(['thumb']);
        expect(childProcess.execFile.mock.calls[0][1]).not.toContain(thumbnail);
        expect(readMarker(fs.readFileSync(path.join(showDir, 'poster.jpg')))).toMatchObject({ source: ID, intact: true });
      });

      it('keeps a poster.jpg the user put in the show folder', async () => {
        fs.writeFileSync(path.join(imageDir, 'channelthumb-UC1.jpg'), TINY_JPEG);
        fs.writeFileSync(path.join(showDir, 'poster.jpg'), 'mine');

        await sidecarWriter.writeShowMetadata({ show: titleShow, showDir });

        expect(fs.readFileSync(path.join(showDir, 'poster.jpg'), 'utf8')).toBe('mine');
      });

      it('still copies the banner as backdrop.jpg when backdrops are on', async () => {
        configModule.getConfig.mockReturnValue({ writeBackdropImages: true });
        fs.writeFileSync(path.join(imageDir, 'channelbanner-UC1.jpg'), 'banner');

        await sidecarWriter.writeShowMetadata({ show: { ...titleShow }, showDir });

        expect(fs.readFileSync(path.join(showDir, 'backdrop.jpg'), 'utf8')).toBe('banner');
      });

      it('writes nothing into a show folder that does not exist', async () => {
        await sidecarWriter.writeShowMetadata({ show: titleShow, showDir: path.join(root, 'Missing') });

        expect(fs.existsSync(path.join(root, 'Missing'))).toBe(false);
        expect(TvShowSeason.findAll).not.toHaveBeenCalled();
      });
    });
  });

  describe('seasonNamesOf', () => {
    it('reads a show\'s season names by season number, leaving out unnamed seasons', async () => {
      require('../../models/tvshowseason').findAll.mockResolvedValue([{ season: 1, name: 'Start' }, { season: 2, name: null }]);

      expect(await sidecarWriter.seasonNamesOf({ id: 9 })).toEqual({ 1: 'Start' });
    });
  });
});
