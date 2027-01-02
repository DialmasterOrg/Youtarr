jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock('../../configModule', () => ({
  directoryPath: null,
  getJobsPath: jest.fn(),
  getConfig: jest.fn(() => ({})),
  getDefaultSubfolder: jest.fn(() => ''),
}));
jest.mock('../../../models/video', () => ({ findByPk: jest.fn(), update: jest.fn(), findAll: jest.fn() }));
jest.mock('../../../models/videoclassification', () => ({ findAll: jest.fn(), findByPk: jest.fn(), create: jest.fn() }));
jest.mock('../../../models/tvshow', () => ({ findOne: jest.fn(), findAll: jest.fn() }));
// No channels row: these plans take no older downloads (videoOwner.adoptableRows).
jest.mock('../../../models/channel', () => ({ findAll: jest.fn(), findOne: jest.fn(async () => null) }));
jest.mock('../../../models/subfolder', () => ({ findAll: jest.fn() }));
jest.mock('../movieNameRenderer', () => ({ renderMovieNames: jest.fn() }));
jest.mock('../../sidecarWriter', () => ({ writeVideoSidecars: jest.fn().mockResolvedValue([]) }));
jest.mock('../../tvShows/episodeAllocator', () => ({
  ...jest.requireActual('../../tvShows/episodeAllocator'),
  assignDateEpisode: jest.fn(),
}));
jest.mock('../titlePending', () => ({ ...jest.requireActual('../titlePending'), storeNumber: jest.fn() }));
jest.mock('../../tvShows/episodeConflicts', () => ({ recordDuplicate: jest.fn() }));
jest.mock('../../videoInfoStore', () => {
  const actual = jest.requireActual('../../videoInfoStore');
  return {
    ...actual,
    readInfoOrFallback: jest.fn(actual.readInfoOrFallback),
    rewriteActualPaths: jest.fn(actual.rewriteActualPaths),
  };
});
jest.mock('../../filesystem/fileOperations', () => {
  const actual = jest.requireActual('../../filesystem/fileOperations');
  return { ...actual, moveFileNoClobber: jest.fn(actual.moveFileNoClobber) };
});

const fs = require('fs');
const os = require('os');
const path = require('path');

const ID = 'abcdefghijk';
const STEM = `S2024E03151200 - Big Build [${ID}]`;
const OTHER_STEM = `S2024E03151201 - Big Build [${ID}]`;
// 2024-03-15 12:00:00 UTC
const TIMESTAMP = 1710504000;

const FINISH_FAILED = 'The video\'s files were moved, but finishing failed. Retry to finish.';
const COULD_NOT_MOVE = 'Youtarr could not move this video\'s files. See Youtarr\'s log.';
const MISSING = 'Its file is not where Youtarr recorded it.';
const ROW_CHANGED = 'The video changed while its files were moving; the next rescan corrects its path.';
const NOT_IN_LIBRARY = 'The video is no longer in the library.';
const UNSAFE_NAME = 'Its name would leave the downloads folder.';

describe('reorganize videoMover', () => {
  let mover;
  let logger;
  let thrownMessages;
  let configModule;
  let Video;
  let videoInfoStore;
  let sidecarWriter;
  let fileOperations;
  let assignDateEpisode;
  let base;
  let root;
  let jobsDir;
  let sourceDir;
  let showDir;
  let seasonDir;

  const show = { id: 5, channel_id: 'UC1', name: 'Chan' };
  const at = (...segments) => path.join(root, ...segments);
  const touch = (filePath, content = 'x') => {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content);
    return filePath;
  };
  const infoPath = () => path.join(jobsDir, 'info', `${ID}.info.json`);
  const assignment = (fileStem = STEM, episode = 3151200) => ({
    season: 2024, episode, dateNumbered: true, episodeTitle: 'Big Build', fileStem,
  });

  // An episode item as channelPlan.planChannel builds it, for a movie-style video going to TV.
  function toTvItem({ stored = false } = {}) {
    const oldVideo = path.join(sourceDir, `Chan - Big Build [${ID}].mp4`);
    const oldThumb = path.join(sourceDir, `Chan - Big Build [${ID}].jpg`);
    return {
      videoId: 1,
      youtubeId: ID,
      title: 'Big Build',
      layout: 'tv',
      files: [
        { from: oldVideo, to: path.join(seasonDir, `${STEM}.mp4`) },
        { from: oldThumb, to: path.join(seasonDir, `${STEM}.jpg`) },
      ],
      nfoSources: [path.join(sourceDir, `Chan - Big Build [${ID}].nfo`)],
      sourceDirs: [sourceDir],
      oldVideoPath: oldVideo,
      newVideoPath: path.join(seasonDir, `${STEM}.mp4`),
      oldAudioPath: null,
      newAudioPath: null,
      fromLayout: 'videos',
      episode: {
        season: 2024,
        episode: 3151200,
        code: 'S2024E03151200',
        episodeTitle: 'Big Build',
        fileStem: STEM,
        source: 'date',
        timestampSource: 'timestamp',
        stored,
        preferred: null,
        info: { id: ID, title: 'Big Build', timestamp: TIMESTAMP },
      },
      flags: [],
    };
  }

  const videoRow = (filePath, extra = {}) => ({
    id: 1, youtubeId: ID, youTubeVideoName: 'Big Build', youTubeChannelName: 'Chan', originalDate: '20240315',
    filePath, audioFilePath: null, fileSize: 1, audioFileSize: null,
    video_resolution: null, last_downloaded_at: null, removed: false, ...extra,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    jest.resetModules();
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'reorganize-mover-'));
    root = path.join(base, 'downloads');
    jobsDir = path.join(base, 'jobs');
    fs.mkdirSync(path.join(jobsDir, 'info'), { recursive: true });
    sourceDir = at('__Kids', 'Chan', `Chan - Big Build - ${ID}`);
    showDir = at('__TV', 'Chan');
    seasonDir = path.join(showDir, 'Season 2024');
    configModule = require('../../configModule');
    configModule.directoryPath = root;
    configModule.getJobsPath.mockReturnValue(jobsDir);
    Video = require('../../../models/video');
    Video.update.mockResolvedValue([1]);
    videoInfoStore = require('../../videoInfoStore');
    sidecarWriter = require('../../sidecarWriter');
    fileOperations = require('../../filesystem/fileOperations');
    assignDateEpisode = require('../../tvShows/episodeAllocator').assignDateEpisode;
    assignDateEpisode.mockResolvedValue(assignment());
    logger = require('../../../logger');
    const actualMover = require('../videoMover');
    // Every failure message is shown to the user: collect them all, so no
    // test can let a container path through.
    thrownMessages = [];
    mover = {
      ...actualMover,
      moveVideo: (...args) => actualMover.moveVideo(...args).catch((err) => {
        thrownMessages.push(err.message);
        throw err;
      }),
    };
  });

  afterEach(() => {
    fs.rmSync(base, { recursive: true, force: true });
    expect(thrownMessages.filter((message) => message.includes(base))).toEqual([]);
  });

  it('moves a movie-style video into its season folder as an episode', async () => {
    const item = toTvItem();
    touch(item.oldVideoPath, 'video');
    touch(item.files[1].from, 'thumb');
    touch(item.nfoSources[0], '<movie/>');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

    await mover.moveVideo(item, { show, showDir });

    expect(fs.readFileSync(item.newVideoPath, 'utf8')).toBe('video');
    expect(fs.existsSync(path.join(seasonDir, `${STEM}.jpg`))).toBe(true);
    expect(fs.existsSync(item.nfoSources[0])).toBe(false);
    expect(fs.existsSync(sourceDir)).toBe(false);
    expect(assignDateEpisode).toHaveBeenCalledWith({
      show, youtubeId: ID, channelId: 'UC1', info: item.episode.info, preferred: null, planned: { season: 2024, episode: 3151200 },
    });
    expect(sidecarWriter.writeVideoSidecars).toHaveBeenCalledWith(expect.objectContaining({
      videoPath: item.newVideoPath,
      episode: { showTitle: 'Chan', season: 2024, episode: 3151200, episodeTitle: 'Big Build' },
    }));
    expect(Video.update).toHaveBeenCalledWith({ filePath: item.newVideoPath, audioFilePath: null }, expect.anything());
    expect(videoInfoStore.rewriteActualPaths).toHaveBeenCalledWith(ID, expect.any(Map));
  });

  it('passes the preferred number of a file named by the Plex TV Series preset to the allocator', async () => {
    const item = toTvItem();
    item.episode.preferred = { season: 2024, episode: 3151200 };
    touch(item.oldVideoPath, 'video');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

    await mover.moveVideo(item, { show, showDir });

    expect(assignDateEpisode).toHaveBeenCalledWith(expect.objectContaining({ preferred: { season: 2024, episode: 3151200 } }));
  });

  // Uploads sharing a minute: the review numbered them by upload second, the
  // run moves them in id order, and must store what the review listed.
  it('asks the allocator for the number the plan gave a date-numbered episode', async () => {
    const item = toTvItem();
    item.episode = { ...item.episode, season: 2024, episode: 3151202 };
    touch(item.oldVideoPath, 'video');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

    await mover.moveVideo(item, { show, showDir });

    expect(assignDateEpisode).toHaveBeenCalledWith(expect.objectContaining({ planned: { season: 2024, episode: 3151202 } }));
  });

  it('asks for no planned number for an episode adopting its file\'s code', async () => {
    const item = toTvItem();
    item.episode = { ...item.episode, source: 'adopted', preferred: { season: 2024, episode: 3151200 } };
    touch(item.oldVideoPath, 'video');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

    await mover.moveVideo(item, { show, showDir });

    expect(assignDateEpisode).toHaveBeenCalledWith(expect.objectContaining({ preferred: { season: 2024, episode: 3151200 }, planned: null }));
  });

  it('asks the allocator nothing for an episode whose number is already stored', async () => {
    const item = toTvItem({ stored: true });
    touch(item.oldVideoPath, 'video');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

    await mover.moveVideo(item, { show, showDir });

    expect([assignDateEpisode.mock.calls.length, fs.existsSync(item.newVideoPath)]).toEqual([0, true]);
  });

  it('moves the files under the stem the allocator stored when it differs from the plan', async () => {
    const item = toTvItem();
    touch(item.oldVideoPath, 'video');
    touch(item.files[1].from, 'thumb');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));
    assignDateEpisode.mockResolvedValue(assignment(OTHER_STEM, 3151201));

    await mover.moveVideo(item, { show, showDir });

    const stored = path.join(seasonDir, `${OTHER_STEM}.mp4`);
    expect([
      fs.readFileSync(stored, 'utf8'),
      fs.existsSync(path.join(seasonDir, `${OTHER_STEM}.jpg`)),
      fs.existsSync(item.newVideoPath),
    ]).toEqual(['video', true, false]);
    expect(Video.update).toHaveBeenCalledWith({ filePath: stored, audioFilePath: null }, expect.anything());
    expect(sidecarWriter.writeVideoSidecars).toHaveBeenCalledWith(expect.objectContaining({
      videoPath: stored,
      episode: expect.objectContaining({ episode: 3151201 }),
    }));
  });

  it('stores the new path in the row and in the slimmed info.json', async () => {
    const item = toTvItem();
    touch(item.oldVideoPath, 'video');
    fs.writeFileSync(infoPath(), JSON.stringify({
      id: ID, title: 'Big Build', _actual_filepath: item.oldVideoPath, automatic_captions: { en: [{ url: 'x' }] },
    }));
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

    await mover.moveVideo(item, { show, showDir });

    const written = JSON.parse(fs.readFileSync(infoPath(), 'utf8'));
    expect(Video.update).toHaveBeenCalledWith({ filePath: item.newVideoPath, audioFilePath: null }, expect.anything());
    expect([written._actual_filepath, 'automatic_captions' in written]).toEqual([item.newVideoPath, false]);
  });

  it('writes the stored info.json before the row, as a folder move does', async () => {
    const item = toTvItem();
    touch(item.oldVideoPath, 'video');
    fs.writeFileSync(infoPath(), JSON.stringify({ id: ID, title: 'Big Build', _actual_filepath: item.oldVideoPath }));
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

    await mover.moveVideo(item, { show, showDir });

    expect(videoInfoStore.rewriteActualPaths.mock.invocationCallOrder[0])
      .toBeLessThan(Video.update.mock.invocationCallOrder[0]);
  });

  it('hands the sidecar writer the old NFO files and the download time, so the NFO keeps its date added', async () => {
    const item = toTvItem();
    const downloadedAt = new Date('2023-04-05T06:07:08Z');
    touch(item.oldVideoPath, 'video');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath, { last_downloaded_at: downloadedAt }));

    await mover.moveVideo(item, { show, showDir });

    expect(sidecarWriter.writeVideoSidecars).toHaveBeenCalledWith(expect.objectContaining({
      previousNfos: item.nfoSources, downloadedAt,
    }));
  });

  it('finishes a move a restart interrupted after the files moved', async () => {
    const item = toTvItem();
    touch(item.newVideoPath, 'video');
    touch(path.join(seasonDir, `${STEM}.jpg`), 'thumb');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

    await mover.moveVideo(item, { show, showDir });

    expect(Video.update).toHaveBeenCalledWith({ filePath: item.newVideoPath, audioFilePath: null }, expect.anything());
  });

  it('finishes a resumed item of the plan without moving anything', async () => {
    const planned = toTvItem({ stored: true });
    const item = { ...planned, files: [planned.files[0]], nfoSources: [], sourceDirs: [], flags: ['resumed'] };
    touch(item.newVideoPath, 'video');
    fs.writeFileSync(infoPath(), JSON.stringify({ id: ID, title: 'Big Build', _actual_filepath: item.oldVideoPath }));
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

    await mover.moveVideo(item, { show, showDir });

    await expect(fileOperations.moveFileNoClobber.mock.results[0].value).resolves.toBe('already-moved');
    expect(fs.readFileSync(item.newVideoPath, 'utf8')).toBe('video');
    expect(Video.update).toHaveBeenCalledWith({ filePath: item.newVideoPath, audioFilePath: null }, expect.anything());
    expect(JSON.parse(fs.readFileSync(infoPath(), 'utf8'))._actual_filepath).toBe(item.newVideoPath);
    expect(assignDateEpisode).not.toHaveBeenCalled();
  });

  it('skips the row update when a restart came after it', async () => {
    const item = toTvItem();
    touch(item.newVideoPath, 'video');
    touch(path.join(seasonDir, `${STEM}.jpg`), 'thumb');
    Video.findByPk.mockResolvedValue(videoRow(item.newVideoPath));

    await mover.moveVideo(item, { show, showDir });

    expect(Video.update).not.toHaveBeenCalled();
  });

  it('brings every file home when the third of three fails with EACCES', async () => {
    const item = toTvItem();
    const subtitle = path.join(sourceDir, `Chan - Big Build [${ID}].en.vtt`);
    item.files.push({ from: subtitle, to: path.join(seasonDir, `${STEM}.en.vtt`) });
    touch(item.oldVideoPath, 'video');
    touch(item.files[1].from, 'thumb');
    touch(subtitle, 'subs');
    const info = JSON.stringify({ id: ID, title: 'Big Build', _actual_filepath: item.oldVideoPath });
    fs.writeFileSync(infoPath(), info);
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));
    const actualMove = jest.requireActual('../../filesystem/fileOperations').moveFileNoClobber;
    fileOperations.moveFileNoClobber
      .mockImplementationOnce(actualMove)
      .mockImplementationOnce(actualMove)
      .mockRejectedValueOnce(Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' }));

    await expect(mover.moveVideo(item, { show, showDir })).rejects.toMatchObject({
      message: mover.MOVE_ERROR_MESSAGES.EACCES,
      code: 'EACCES',
      filesMoved: false,
    });

    expect([
      fs.readFileSync(item.oldVideoPath, 'utf8'),
      fs.readFileSync(item.files[1].from, 'utf8'),
      fs.readFileSync(subtitle, 'utf8'),
    ]).toEqual(['video', 'thumb', 'subs']);
    expect(fs.existsSync(item.newVideoPath)).toBe(false);
    expect(fs.existsSync(path.join(seasonDir, `${STEM}.jpg`))).toBe(false);
    expect(Video.update).not.toHaveBeenCalled();
    expect(fs.readFileSync(infoPath(), 'utf8')).toBe(info);
    expect(sidecarWriter.writeVideoSidecars).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(seasonDir, `${STEM}.nfo`))).toBe(false);
  });

  it('keeps both files when another file with the same name, size and time is at the destination', async () => {
    const item = toTvItem();
    touch(item.oldVideoPath, 'video-data');
    touch(item.newVideoPath, 'other-data');
    const when = new Date('2024-01-01T00:00:00Z');
    fs.utimesSync(item.oldVideoPath, when, when);
    fs.utimesSync(item.newVideoPath, when, when);
    expect(fs.statSync(item.oldVideoPath).size).toBe(fs.statSync(item.newVideoPath).size);
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

    await expect(mover.moveVideo(item, { show, showDir })).rejects.toMatchObject({
      code: 'EEXIST',
      message: 'Another file is already at its new place.',
      filesMoved: false,
    });

    expect([fs.readFileSync(item.oldVideoPath, 'utf8'), fs.readFileSync(item.newVideoPath, 'utf8')])
      .toEqual(['video-data', 'other-data']);
  });

  it('leaves both places as they were when its identical media file and a different sidecar are at the destination', async () => {
    const item = toTvItem();
    const destThumb = item.files[1].to;
    touch(item.oldVideoPath, 'video');
    touch(item.newVideoPath, 'video');
    touch(item.files[1].from, 'thumb');
    touch(destThumb, 'someone else');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

    await expect(mover.moveVideo(item, { show, showDir })).rejects.toMatchObject({ code: 'EEXIST', filesMoved: false });

    expect([item.oldVideoPath, item.newVideoPath, item.files[1].from, destThumb].map((file) => fs.readFileSync(file, 'utf8')))
      .toEqual(['video', 'video', 'thumb', 'someone else']);
    expect(Video.update).not.toHaveBeenCalled();
  });

  it('removes the sources of a video whose every file is already identical at the destination', async () => {
    const item = toTvItem();
    touch(item.oldVideoPath, 'video');
    touch(item.newVideoPath, 'video');
    touch(item.files[1].from, 'thumb');
    touch(item.files[1].to, 'thumb');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

    await mover.moveVideo(item, { show, showDir });

    expect([fs.existsSync(item.oldVideoPath), fs.existsSync(item.files[1].from)]).toEqual([false, false]);
    expect([fs.readFileSync(item.newVideoPath, 'utf8'), fs.readFileSync(item.files[1].to, 'utf8')]).toEqual(['video', 'thumb']);
    expect(Video.update).toHaveBeenCalledWith({ filePath: item.newVideoPath, audioFilePath: null }, expect.anything());
  });

  it('finishes the move and logs when the source of an identical file cannot be removed afterwards', async () => {
    const item = toTvItem();
    touch(item.oldVideoPath, 'video');
    touch(item.newVideoPath, 'video');
    touch(item.files[1].from, 'thumb');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));
    const realUnlink = fs.promises.unlink;
    const unlink = jest.spyOn(fs.promises, 'unlink').mockImplementation((file) => {
      if (file === item.oldVideoPath) return Promise.reject(Object.assign(new Error('permission denied'), { code: 'EACCES' }));
      return realUnlink(file);
    });

    try {
      await mover.moveVideo(item, { show, showDir });
    } finally {
      unlink.mockRestore();
    }

    expect([fs.readFileSync(item.newVideoPath, 'utf8'), fs.readFileSync(item.files[1].to, 'utf8')]).toEqual(['video', 'thumb']);
    expect(fs.existsSync(item.oldVideoPath)).toBe(true);
    expect(Video.update).toHaveBeenCalledWith({ filePath: item.newVideoPath, audioFilePath: null }, expect.anything());
    expect(logger.error).toHaveBeenCalled();
  });

  it('moves the earlier files back when a later one can\'t move', async () => {
    const item = toTvItem();
    touch(item.oldVideoPath, 'video');
    touch(item.files[1].from, 'thumb');
    touch(path.join(seasonDir, `${STEM}.jpg`), 'someone else');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

    await expect(mover.moveVideo(item, { show, showDir })).rejects.toMatchObject({
      code: 'EEXIST',
      message: 'Another file is already at its new place.',
      filesMoved: false,
    });

    expect(fs.readFileSync(item.oldVideoPath, 'utf8')).toBe('video');
    expect(fs.existsSync(item.newVideoPath)).toBe(false);
    expect(fs.readFileSync(path.join(seasonDir, `${STEM}.jpg`), 'utf8')).toBe('someone else');
    expect(Video.update).not.toHaveBeenCalled();
  });

  it('refuses a video whose row changed since the plan', async () => {
    const item = toTvItem();
    Video.findByPk.mockResolvedValue(videoRow(at('elsewhere.mp4')));

    await expect(mover.moveVideo(item, { show, showDir })).rejects.toMatchObject({ message: ROW_CHANGED });
    await expect(mover.moveVideo(item, { show, showDir })).rejects.not.toHaveProperty('filesMoved');
  });

  it('refuses a video that is marked missing or deleted', async () => {
    const item = toTvItem();
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath, { removed: true }));

    await expect(mover.moveVideo(item, { show, showDir })).rejects.toMatchObject({ message: NOT_IN_LIBRARY });
    expect(assignDateEpisode).not.toHaveBeenCalled();
  });

  it('refuses a video that is no longer in the library', async () => {
    Video.findByPk.mockResolvedValue(null);

    await expect(mover.moveVideo(toTvItem(), { show, showDir })).rejects.toMatchObject({ message: NOT_IN_LIBRARY });
  });

  it('reports a row another writer changed while the files moved, with the files at their destination', async () => {
    const item = toTvItem();
    touch(item.oldVideoPath, 'video');
    touch(item.files[1].from, 'thumb');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));
    Video.update.mockResolvedValue([0]);

    await expect(mover.moveVideo(item, { show, showDir })).rejects.toMatchObject({
      message: 'The video changed while its files were moving; the next rescan corrects its path.',
      filesMoved: true,
    });
    expect(fs.existsSync(item.newVideoPath)).toBe(true);
  });

  it('finishes on a second call, moving nothing, after the row update failed', async () => {
    const item = toTvItem();
    touch(item.oldVideoPath, 'video');
    touch(item.files[1].from, 'thumb');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));
    Video.update.mockRejectedValueOnce(new Error('Lock wait timeout exceeded'));

    await expect(mover.moveVideo(item, { show, showDir })).rejects.toMatchObject({
      filesMoved: true,
      message: FINISH_FAILED,
      cause: expect.objectContaining({ message: 'Lock wait timeout exceeded' }),
    });
    fileOperations.moveFileNoClobber.mockClear();

    await mover.moveVideo(item, { show, showDir });

    const results = await Promise.all(fileOperations.moveFileNoClobber.mock.results.map((result) => result.value));
    expect(results).toEqual(['already-moved', 'already-moved']);
    expect(Video.update).toHaveBeenLastCalledWith({ filePath: item.newVideoPath, audioFilePath: null }, expect.anything());
    expect(fs.readFileSync(item.newVideoPath, 'utf8')).toBe('video');
  });

  it('marks a failure after the files moved as such, leaving the files at their destination', async () => {
    const item = toTvItem();
    touch(item.oldVideoPath, 'video');
    touch(item.files[1].from, 'thumb');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));
    const cause = new Error(`EACCES: permission denied, open '${path.join(seasonDir, `${STEM}.nfo`)}'`);
    sidecarWriter.writeVideoSidecars.mockRejectedValueOnce(cause);

    await expect(mover.moveVideo(item, { show, showDir }))
      .rejects.toMatchObject({ filesMoved: true, message: FINISH_FAILED, cause });

    expect(logger.error).toHaveBeenCalledWith({ err: cause, youtubeId: ID }, expect.any(String));
    expect(fs.readFileSync(item.newVideoPath, 'utf8')).toBe('video');
    expect(fs.existsSync(item.oldVideoPath)).toBe(false);
  });

  it('gives a fixed reason, and logs the error, for a move failure that has no plain-words text', async () => {
    const item = toTvItem();
    touch(item.oldVideoPath, 'video');
    touch(item.files[1].from, 'thumb');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));
    const actualMove = jest.requireActual('../../filesystem/fileOperations').moveFileNoClobber;
    const cause = Object.assign(new Error(`EIO: i/o error, rename '${item.files[1].from}'`), { code: 'EIO' });
    fileOperations.moveFileNoClobber
      .mockImplementationOnce(actualMove)
      .mockRejectedValueOnce(cause);

    await expect(mover.moveVideo(item, { show, showDir })).rejects.toMatchObject({
      message: COULD_NOT_MOVE, code: 'EIO', filesMoved: false, cause,
    });

    expect(logger.warn.mock.calls).toEqual([
      [{ err: cause, youtubeId: ID, from: item.files[1].from, to: item.files[1].to }, expect.any(String)],
    ]);
    expect(logger.error).not.toHaveBeenCalled();
    expect(fs.readFileSync(item.oldVideoPath, 'utf8')).toBe('video');
  });

  it('logs a move failure with a plain-words reason once, with the file that failed', async () => {
    const item = toTvItem();
    touch(item.oldVideoPath, 'video');
    touch(item.files[1].from, 'thumb');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));
    const actualMove = jest.requireActual('../../filesystem/fileOperations').moveFileNoClobber;
    const busy = Object.assign(new Error(`EBUSY: resource busy or locked, rename '${item.files[1].from}'`), { code: 'EBUSY' });
    fileOperations.moveFileNoClobber
      .mockImplementationOnce(actualMove)
      .mockRejectedValueOnce(busy);

    await expect(mover.moveVideo(item, { show, showDir })).rejects.toMatchObject({
      message: mover.MOVE_ERROR_MESSAGES.EBUSY, cause: busy,
    });

    expect(logger.warn.mock.calls).toEqual([
      [{ err: busy, youtubeId: ID, from: item.files[1].from, to: item.files[1].to }, expect.any(String)],
    ]);
  });

  it('logs a missing source file once, with its path', async () => {
    const item = toTvItem();
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

    await expect(mover.moveVideo(item, { show, showDir })).rejects.toMatchObject({ message: MISSING });

    expect(logger.warn.mock.calls).toEqual([
      [{ err: expect.objectContaining({ code: 'ENOENT' }), youtubeId: ID, from: item.oldVideoPath, to: item.newVideoPath }, expect.any(String)],
    ]);
  });

  it('gives the fixed reason for a failure before any file was reached', async () => {
    const cause = new Error(`ER_LOCK_DEADLOCK near '${root}'`);
    Video.findByPk.mockRejectedValue(cause);

    const failure = mover.moveVideo(toTvItem(), { show, showDir });

    await expect(failure).rejects.toMatchObject({ message: COULD_NOT_MOVE, cause });
    await expect(failure).rejects.not.toHaveProperty('filesMoved');
  });

  it('refuses a destination outside the downloads folder before moving anything', async () => {
    const item = toTvItem({ stored: true });
    touch(item.oldVideoPath, 'video');
    const outside = path.join(base, 'escaped.mp4');
    item.files[0].to = outside;
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

    await expect(mover.moveVideo(item, { show, showDir })).rejects.toMatchObject({ message: UNSAFE_NAME });

    expect(fs.existsSync(outside)).toBe(false);
    expect(fs.existsSync(item.oldVideoPath)).toBe(true);
  });

  it('returns the media home when a retry\'s later move fails after an earlier attempt moved it', async () => {
    const item = toTvItem();
    // The first attempt moved the video and stopped; the thumbnail's destination is now taken.
    touch(item.newVideoPath, 'video');
    touch(item.files[1].from, 'thumb');
    touch(path.join(seasonDir, `${STEM}.jpg`), 'someone else');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

    await expect(mover.moveVideo(item, { show, showDir })).rejects.toMatchObject({ code: 'EEXIST', filesMoved: false });

    expect(fs.readFileSync(item.oldVideoPath, 'utf8')).toBe('video');
    expect(fs.existsSync(item.newVideoPath)).toBe(false);
    expect(fs.existsSync(item.files[1].from)).toBe(true);
  });

  it('reports files it could not bring home as moved', async () => {
    const item = toTvItem({ stored: true });
    touch(item.newVideoPath, 'video');
    const thumbFrom = at('__Kids', 'Chan', 'elsewhere', `Chan - Big Build [${ID}].jpg`);
    item.files[1].from = touch(thumbFrom, 'thumb');
    item.sourceDirs = [sourceDir, path.dirname(thumbFrom)];
    touch(path.join(seasonDir, `${STEM}.jpg`), 'someone else');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));
    // The video's source folder is now a file, so nothing can be moved back into it.
    fs.rmSync(sourceDir, { recursive: true, force: true });
    touch(sourceDir, 'not a folder');

    await expect(mover.moveVideo(item, { show, showDir })).rejects.toMatchObject({ code: 'EEXIST', filesMoved: true });

    expect(fs.existsSync(item.newVideoPath)).toBe(true);
  });

  it('reports the files as moved when where they are cannot be verified', async () => {
    const item = toTvItem();
    touch(item.oldVideoPath, 'video');
    touch(item.files[1].from, 'thumb');
    touch(path.join(seasonDir, `${STEM}.jpg`), 'someone else');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));
    const actualMove = jest.requireActual('../../filesystem/fileOperations').moveFileNoClobber;
    const stat = jest.spyOn(fs.promises, 'stat');
    // The video moves, the thumbnail is refused, the video moves back; then
    // the disk stops answering.
    fileOperations.moveFileNoClobber
      .mockImplementationOnce(actualMove)
      .mockImplementationOnce(actualMove)
      .mockImplementationOnce(async (...args) => {
        const result = await actualMove(...args);
        stat.mockRejectedValue(Object.assign(new Error('EIO: i/o error'), { code: 'EIO' }));
        return result;
      });

    try {
      await expect(mover.moveVideo(item, { show, showDir })).rejects.toMatchObject({ code: 'EEXIST', filesMoved: true });
    } finally {
      stat.mockRestore();
    }
  });

  it('skips a thumbnail that vanished since the plan', async () => {
    const item = toTvItem();
    touch(item.oldVideoPath, 'video');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

    await mover.moveVideo(item, { show, showDir });

    expect(fs.readFileSync(item.newVideoPath, 'utf8')).toBe('video');
    expect(Video.update).toHaveBeenCalled();
  });

  it('still fails when the media file itself vanished', async () => {
    const item = toTvItem();
    touch(item.files[1].from, 'thumb');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

    await expect(mover.moveVideo(item, { show, showDir })).rejects.toMatchObject({
      code: 'ENOENT', filesMoved: false, message: MISSING,
    });
    expect(fs.existsSync(item.files[1].from)).toBe(true);
  });

  it('leaves the files question open when the episode cannot be numbered', async () => {
    const item = toTvItem();
    touch(item.oldVideoPath, 'video');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));
    assignDateEpisode.mockRejectedValue(new Error('Deadlock found'));

    await expect(mover.moveVideo(item, { show, showDir })).rejects.not.toHaveProperty('filesMoved');
    expect(fs.existsSync(item.oldVideoPath)).toBe(true);
  });

  it('leaves the files question open for an episode with no show', async () => {
    const item = toTvItem();
    touch(item.oldVideoPath, 'video');
    Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

    const failure = mover.moveVideo(item, { show: null, showDir: null });

    await expect(failure).rejects.toThrow(/show could not be found/);
    await expect(failure).rejects.not.toHaveProperty('filesMoved');
  });

  it('moves an episode back to a movie-style folder and removes the emptied season and show folders', async () => {
    const oldVideo = touch(path.join(seasonDir, `${STEM}.mp4`), 'video');
    touch(path.join(seasonDir, `${STEM}.nfo`), '<episodedetails/>');
    touch(path.join(showDir, 'tvshow.nfo'), '<tvshow/>');
    const newDir = at('__Kids', 'Chan', `Chan - Big Build - ${ID}`);
    const item = {
      videoId: 1,
      youtubeId: ID,
      title: 'Big Build',
      layout: 'videos',
      files: [{ from: oldVideo, to: path.join(newDir, `Chan - Big Build [${ID}].mp4`) }],
      nfoSources: [path.join(seasonDir, `${STEM}.nfo`)],
      sourceDirs: [seasonDir],
      oldVideoPath: oldVideo,
      newVideoPath: path.join(newDir, `Chan - Big Build [${ID}].mp4`),
      oldAudioPath: null,
      newAudioPath: null,
      fromLayout: 'tv',
      episode: null,
      flags: [],
    };
    Video.findByPk.mockResolvedValue(videoRow(oldVideo));

    await mover.moveVideo(item, { show: null, showDir: null });

    expect(fs.existsSync(item.newVideoPath)).toBe(true);
    expect(fs.existsSync(seasonDir)).toBe(false);
    expect(fs.existsSync(showDir)).toBe(false);
    expect(assignDateEpisode).not.toHaveBeenCalled();
    expect(sidecarWriter.writeVideoSidecars).toHaveBeenCalledWith(expect.objectContaining({ episode: null }));
  });

  // A show folder another channel's show now has (a retry of a move between
  // TV shows folders): its last leftover episode moving out empties it of
  // episodes, but its show files are the other show's.
  describe('the last episode leaving a show folder', () => {
    function lastEpisodeItem() {
      const oldVideo = touch(path.join(seasonDir, `${STEM}.mp4`), 'video');
      touch(path.join(showDir, 'tvshow.nfo'), '<tvshow/>');
      touch(path.join(showDir, 'poster.jpg'), 'poster');
      const newDir = at('__Kids', 'Chan', `Chan - Big Build - ${ID}`);
      Video.findByPk.mockResolvedValue(videoRow(oldVideo));
      return {
        videoId: 1,
        youtubeId: ID,
        title: 'Big Build',
        layout: 'videos',
        files: [{ from: oldVideo, to: path.join(newDir, `Chan - Big Build [${ID}].mp4`) }],
        nfoSources: [],
        sourceDirs: [seasonDir],
        oldVideoPath: oldVideo,
        newVideoPath: path.join(newDir, `Chan - Big Build [${ID}].mp4`),
        oldAudioPath: null,
        newAudioPath: null,
        fromLayout: 'tv',
        episode: null,
        flags: [],
      };
    }

    it('keeps a kept show folder with its show files, and removes the emptied season folder', async () => {
      const item = lastEpisodeItem();

      await mover.moveVideo(item, { show: null, showDir: null, keepFolders: [showDir] });

      expect(fs.existsSync(item.newVideoPath)).toBe(true);
      expect(fs.existsSync(seasonDir)).toBe(false);
      expect(fs.readFileSync(path.join(showDir, 'tvshow.nfo'), 'utf8')).toBe('<tvshow/>');
      expect(fs.readFileSync(path.join(showDir, 'poster.jpg'), 'utf8')).toBe('poster');
    });

    it('removes the show folder with its show files when no folder is kept', async () => {
      const item = lastEpisodeItem();

      await mover.moveVideo(item, { show: null, showDir: null, keepFolders: [at('__TV', 'Other')] });

      expect(fs.existsSync(seasonDir)).toBe(false);
      expect(fs.existsSync(showDir)).toBe(false);
    });
  });

  describe('an item that names its show', () => {
    const TITLE_STEM = `S01E05 - T [${ID}]`;
    let titlePending;
    let episodeConflicts;
    let titleDir;
    let titleSeason;
    let channelShow;
    let titleShow;

    // A title episode item as channelPlan builds it for a channel with title shows.
    function toTitleItem({ stored = false } = {}) {
      const planned = toTvItem({ stored });
      return {
        ...planned,
        files: planned.files.map((file) => ({ ...file, to: path.join(titleSeason, `${TITLE_STEM}${path.extname(file.to)}`) })),
        newVideoPath: path.join(titleSeason, `${TITLE_STEM}.mp4`),
        episode: {
          season: 1, episode: 5, code: 'S01E05', episodeTitle: 'T', fileStem: TITLE_STEM, source: 'title',
          timestampSource: null, stored, preferred: null, info: planned.episode.info,
          show: titleShow, titleNumbered: true, patternId: 21, channelShow,
        },
        flags: ['to-show'],
      };
    }

    beforeEach(() => {
      titlePending = require('../titlePending');
      episodeConflicts = require('../../tvShows/episodeConflicts');
      titleDir = at('__TV', 'Series');
      titleSeason = path.join(titleDir, 'Season 01');
      channelShow = { id: 5, key: 'channel:UC1', kind: 'channel', name: 'Chan', dir: showDir, channelId: 'UC1' };
      titleShow = { id: 9, key: 'title:9', kind: 'title', name: 'Series', dir: titleDir, channelId: 'UC1' };
      titlePending.storeNumber.mockResolvedValue({
        season: 1, episode: 5, dateNumbered: false, episodeTitle: 'T', fileStem: TITLE_STEM,
      });
    });

    it('stores a waiting title episode\'s number before the first file moves, then moves it into its show', async () => {
      const item = toTitleItem();
      touch(item.oldVideoPath, 'video');
      Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

      await mover.moveVideo(item, { show, showDir });

      expect(titlePending.storeNumber).toHaveBeenCalledWith({
        show: titleShow, youtubeId: ID, channelId: 'UC1', assignment: item.episode, patternId: 21,
      });
      expect(titlePending.storeNumber.mock.invocationCallOrder[0])
        .toBeLessThan(fileOperations.moveFileNoClobber.mock.invocationCallOrder[0]);
      expect(assignDateEpisode).not.toHaveBeenCalled();
      expect(fs.readFileSync(path.join(titleSeason, `${TITLE_STEM}.mp4`), 'utf8')).toBe('video');
      expect(Video.update).toHaveBeenCalledWith({ filePath: path.join(titleSeason, `${TITLE_STEM}.mp4`), audioFilePath: null }, expect.anything());
    });

    it('writes the episode NFO with the title show\'s name, whatever show the run passes', async () => {
      const item = toTitleItem({ stored: true });
      touch(item.oldVideoPath, 'video');
      Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

      await mover.moveVideo(item, { show, showDir });

      expect(titlePending.storeNumber).not.toHaveBeenCalled();
      expect(sidecarWriter.writeVideoSidecars).toHaveBeenCalledWith(expect.objectContaining({
        episode: { showTitle: 'Series', season: 1, episode: 5, episodeTitle: 'T' },
      }));
    });

    it('moves nothing, and leaves the files question open, when the waiting row changed meanwhile', async () => {
      const item = toTitleItem();
      touch(item.oldVideoPath, 'video');
      Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));
      titlePending.storeNumber.mockRejectedValue(new Error(ROW_CHANGED));

      const failure = mover.moveVideo(item, { show, showDir });

      await expect(failure).rejects.toMatchObject({ message: ROW_CHANGED });
      await expect(failure).rejects.not.toHaveProperty('filesMoved');
      expect(fileOperations.moveFileNoClobber).not.toHaveBeenCalled();
      expect(fs.readFileSync(item.oldVideoPath, 'utf8')).toBe('video');
    });

    it('keeps a video whose title episode another video took meanwhile in the channel\'s own show, as a duplicate', async () => {
      const item = toTitleItem();
      touch(item.oldVideoPath, 'video');
      Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));
      titlePending.storeNumber.mockRejectedValue(Object.assign(new Error('taken'), {
        code: 'EPISODE_TAKEN', holder: 'zzzzzzzzzzz', season: 1, episode: 5,
      }));

      await mover.moveVideo(item, { show, showDir });

      expect(episodeConflicts.recordDuplicate).toHaveBeenCalledWith({
        youtubeId: ID, channelId: 'UC1', showId: 9, season: 1, episode: 5, duplicateOf: 'zzzzzzzzzzz', downloaded: true,
      });
      // The run's channel show, not the one the plan named.
      expect(assignDateEpisode).toHaveBeenCalledWith(expect.objectContaining({ show, youtubeId: ID, channelId: 'UC1' }));
      expect(episodeConflicts.recordDuplicate.mock.invocationCallOrder[0]).toBeLessThan(assignDateEpisode.mock.invocationCallOrder[0]);
      // The channel show's number is stored and the files retargeted before any file moves.
      expect(assignDateEpisode.mock.invocationCallOrder[0]).toBeLessThan(fileOperations.moveFileNoClobber.mock.invocationCallOrder[0]);
      expect(new Set(fileOperations.moveFileNoClobber.mock.calls.map(([, to]) => path.dirname(to)))).toEqual(new Set([seasonDir]));
      expect(fs.existsSync(titleDir)).toBe(false);
      expect(fs.readFileSync(path.join(seasonDir, `${STEM}.mp4`), 'utf8')).toBe('video');
      expect(Video.update).toHaveBeenCalledWith({ filePath: path.join(seasonDir, `${STEM}.mp4`), audioFilePath: null }, expect.anything());
      expect(sidecarWriter.writeVideoSidecars).toHaveBeenCalledWith(expect.objectContaining({
        episode: { showTitle: 'Chan', season: 2024, episode: 3151200, episodeTitle: 'Big Build' },
      }));
    });

    // Its plan was a title-show number, which says nothing about the channel's own show.
    it('numbers a date-numbered title episode another video took meanwhile from its upload time in the channel\'s own show', async () => {
      const item = toTitleItem();
      item.episode = { ...item.episode, season: 2024, episode: 3151230, source: 'date' };
      touch(item.oldVideoPath, 'video');
      Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));
      titlePending.storeNumber.mockRejectedValue(Object.assign(new Error('taken'), {
        code: 'EPISODE_TAKEN', holder: 'zzzzzzzzzzz', season: 2024, episode: 3151230,
      }));

      await mover.moveVideo(item, { show, showDir });

      expect(assignDateEpisode).toHaveBeenCalledWith(expect.objectContaining({ show, youtubeId: ID, planned: null }));
    });

    it('moves nothing when another video took the title episode and the run has no channel show', async () => {
      const item = toTitleItem();
      touch(item.oldVideoPath, 'video');
      Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));
      titlePending.storeNumber.mockRejectedValue(Object.assign(new Error('taken'), {
        code: 'EPISODE_TAKEN', holder: 'zzzzzzzzzzz', season: 1, episode: 5,
      }));

      const failure = mover.moveVideo(item, { show: null, showDir: null });

      await expect(failure).rejects.toMatchObject({ message: COULD_NOT_MOVE });
      await expect(failure).rejects.not.toHaveProperty('filesMoved');
      expect([episodeConflicts.recordDuplicate.mock.calls.length, assignDateEpisode.mock.calls.length]).toEqual([0, 0]);
      expect(fileOperations.moveFileNoClobber).not.toHaveBeenCalled();
    });

    it('records a planned duplicate before numbering it into the channel\'s own show', async () => {
      const planned = toTvItem();
      const item = {
        ...planned,
        episode: { ...planned.episode, show: channelShow, duplicate: { showId: 9, season: 1, episode: 5, duplicateOf: 'zzzzzzzzzzz' } },
        flags: ['duplicate'],
      };
      touch(item.oldVideoPath, 'video');
      Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

      await mover.moveVideo(item, { show, showDir });

      expect(episodeConflicts.recordDuplicate).toHaveBeenCalledWith({
        youtubeId: ID, channelId: 'UC1', showId: 9, season: 1, episode: 5, duplicateOf: 'zzzzzzzzzzz', downloaded: true,
      });
      expect(episodeConflicts.recordDuplicate.mock.invocationCallOrder[0]).toBeLessThan(assignDateEpisode.mock.invocationCallOrder[0]);
      expect(fs.readFileSync(item.newVideoPath, 'utf8')).toBe('video');
    });

    it('numbers a channel show item into the run\'s show, whatever show the plan named', async () => {
      const planned = toTvItem();
      const named = { ...channelShow, id: 7, name: 'Named' };
      const item = { ...planned, episode: { ...planned.episode, show: named } };
      touch(item.oldVideoPath, 'video');
      Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

      await mover.moveVideo(item, { show, showDir });

      expect(assignDateEpisode).toHaveBeenCalledWith(expect.objectContaining({ show, channelId: 'UC1' }));
      expect(sidecarWriter.writeVideoSidecars).toHaveBeenCalledWith(expect.objectContaining({
        episode: expect.objectContaining({ showTitle: 'Chan' }),
      }));
    });

    it('numbers a channel show item into the show it names when the caller passes none', async () => {
      const planned = toTvItem();
      const named = { ...channelShow, id: 7, name: 'Named' };
      const item = { ...planned, episode: { ...planned.episode, show: named } };
      touch(item.oldVideoPath, 'video');
      Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

      await mover.moveVideo(item);

      expect(assignDateEpisode).toHaveBeenCalledWith(expect.objectContaining({ show: named, channelId: 'UC1' }));
      expect(sidecarWriter.writeVideoSidecars).toHaveBeenCalledWith(expect.objectContaining({
        episode: expect.objectContaining({ showTitle: 'Named' }),
      }));
    });

    it('refuses a channel show item when the run has no show, whatever show the plan named', async () => {
      const planned = toTvItem();
      const item = { ...planned, episode: { ...planned.episode, show: { ...channelShow, id: 8 } } };
      touch(item.oldVideoPath, 'video');
      Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

      const failure = mover.moveVideo(item, { show: null, showDir: null });

      await expect(failure).rejects.toThrow(/show could not be found/);
      await expect(failure).rejects.not.toHaveProperty('filesMoved');
      expect(assignDateEpisode).not.toHaveBeenCalled();
      expect(fs.readFileSync(item.oldVideoPath, 'utf8')).toBe('video');
    });

    it('refuses an item whose show is not stored yet, before touching anything', async () => {
      const item = toTitleItem();
      item.episode.show = { ...titleShow, id: null };
      touch(item.oldVideoPath, 'video');
      Video.findByPk.mockResolvedValue(videoRow(item.oldVideoPath));

      const failure = mover.moveVideo(item, { show, showDir });

      await expect(failure).rejects.toThrow(/show could not be found/);
      await expect(failure).rejects.not.toHaveProperty('filesMoved');
      expect(titlePending.storeNumber).not.toHaveBeenCalled();
    });
  });

  // A channel without title shows whose channel show row is retired: the plan
  // would revive it, the run finds no active show. Nothing moves, as before.
  it('refuses the videos of a channel whose show is retired, as before title shows', async () => {
    const TvShow = require('../../../models/tvshow');
    const VideoClassification = require('../../../models/videoclassification');
    const retired = { id: 8, channel_id: 'UC1', kind: 'channel', name: 'Chan', folder_name: 'Chan', library_folder: 'TV', retired_at: new Date() };
    TvShow.findOne.mockImplementation(async ({ where }) => (where.retired_at === null ? null : retired));
    TvShow.findAll.mockResolvedValue([]);
    VideoClassification.findAll.mockResolvedValue([]);
    require('../../tvShows/libraryLayouts').noteFolder('TV', 'tv');
    const videoPath = touch(path.join(sourceDir, `Chan - Big Build [${ID}].mp4`), 'video');
    fs.writeFileSync(infoPath(), JSON.stringify({ id: ID, title: 'Big Build', timestamp: TIMESTAMP }));
    Video.findAll.mockResolvedValue([videoRow(videoPath)]);
    Video.findByPk.mockResolvedValue(videoRow(videoPath));
    const plan = await require('../channelPlan').planChannel({
      channel: { channel_id: 'UC1', title: 'Chan', folder_name: 'Chan', sub_folder: 'TV' }, subFolder: 'TV',
    });
    expect(plan.show).toMatchObject({ action: 'revive', id: 8 });

    const failure = mover.moveVideo(plan.items[0], { show: null, showDir: null });

    await expect(failure).rejects.toThrow('The video\'s show could not be found.');
    await expect(failure).rejects.not.toHaveProperty('filesMoved');
    expect(assignDateEpisode).not.toHaveBeenCalled();
    expect(fileOperations.moveFileNoClobber).not.toHaveBeenCalled();
    expect(fs.readFileSync(videoPath, 'utf8')).toBe('video');
  });

  // A show folder renamed only in case on a case-insensitive filesystem: both
  // spellings reach the same files (a folder symlink stands in for that here).
  it('keeps the episode NFO it wrote when the old NFO path spells the same file', async () => {
    const newShowDir = at('__TV', 'chan');
    const newSeasonDir = path.join(newShowDir, 'Season 2024');
    fs.mkdirSync(newSeasonDir, { recursive: true });
    fs.symlinkSync(newShowDir, showDir);
    const oldVideo = touch(path.join(seasonDir, `${STEM}.mp4`), 'video');
    touch(path.join(seasonDir, `${STEM}.nfo`), '<episodedetails/>');
    const newVideo = path.join(newSeasonDir, `${STEM}.mp4`);
    const item = {
      ...toTvItem({ stored: true }),
      files: [{ from: oldVideo, to: newVideo }],
      nfoSources: [path.join(seasonDir, `${STEM}.nfo`)],
      sourceDirs: [seasonDir],
      oldVideoPath: oldVideo,
      newVideoPath: newVideo,
      fromLayout: 'tv',
    };
    Video.findByPk.mockResolvedValue(videoRow(oldVideo));
    sidecarWriter.writeVideoSidecars.mockImplementationOnce(async ({ videoPath }) => {
      fs.writeFileSync(videoPath.replace(/\.mp4$/, '.nfo'), '<episodedetails>new</episodedetails>');
      return [];
    });

    await mover.moveVideo(item, { show, showDir: newShowDir });

    expect(fs.readFileSync(path.join(newSeasonDir, `${STEM}.nfo`), 'utf8')).toBe('<episodedetails>new</episodedetails>');
  });
});
