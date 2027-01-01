/* eslint-env jest */

jest.mock('fs-extra', () => {
  const mock = {
    existsSync: jest.fn(),
    readFileSync: jest.fn(),
    writeFileSync: jest.fn(),
    ensureDirSync: jest.fn(),
    moveSync: jest.fn(),
    copySync: jest.fn(),
    renameSync: jest.fn(),
    utimesSync: jest.fn(),
    pathExists: jest.fn(),
    stat: jest.fn(),
    move: jest.fn(),
    remove: jest.fn(),
    ensureDir: jest.fn(),
    readdir: jest.fn(),
  };

  mock.promises = {};
  return mock;
});

jest.mock('child_process', () => ({
  execSync: jest.fn(),
  spawnSync: jest.fn(() => ({ status: 0, error: null })),
  execFile: jest.fn((cmd, args, callback) => callback(null, '', '')),
  execFileSync: jest.fn(),
}));

const mockConfig = {};

jest.mock('../configModule', () => ({
  getConfig: jest.fn(() => mockConfig),
  getJobsPath: jest.fn(() => '/mock/jobs'),
  getImagePath: jest.fn(() => '/mock/images'),
  stopWatchingConfig: jest.fn(),
  getCookiesPath: jest.fn(() => null),
  getDefaultSubfolder: jest.fn(() => null),
  getYtdlpCacheDir: jest.fn(() => '/mock/ytdlp-cache'),
  ffmpegPath: '/usr/bin/ffmpeg',
  atomicParsleyPath: '/usr/bin/AtomicParsley',
  directoryPath: '/library',
  __setConfig: (cfg) => {
    Object.keys(mockConfig).forEach((key) => delete mockConfig[key]);
    Object.assign(mockConfig, cfg);
  }
}));

jest.mock('../nfoGenerator', () => ({
  writeVideoNfoFile: jest.fn(),
}));

const mockTempPathManager = {
  isEnabled: jest.fn(() => true),
  isTempPath: jest.fn(() => true),
  convertTempToFinal: jest.fn((path) => path),
  getTempBasePath: jest.fn(() => '/tmp/youtarr-downloads')
};

jest.mock('../download/tempPathManager', () => mockTempPathManager);

const mockJobVideoDownload = {
  update: jest.fn(() => Promise.resolve([0]))
};

const mockChannel = {
  findOne: jest.fn(() => Promise.resolve(null)),
  findAll: jest.fn(() => Promise.resolve([])),
  update: jest.fn(() => Promise.resolve([1]))
};

const mockChannelVideo = {
  findAll: jest.fn(() => Promise.resolve([]))
};

jest.mock('../../models/channel', () => mockChannel);
jest.mock('../../models/channelvideo', () => mockChannelVideo);

const mockVideo = {};

jest.mock('../../models', () => ({
  JobVideoDownload: mockJobVideoDownload,
  Channel: mockChannel,
  Video: mockVideo
}));

const mockLibraryRootCheck = {
  channelFolderCreationBlock: jest.fn(() => Promise.resolve(null))
};

jest.mock('../libraryRootCheck', () => mockLibraryRootCheck);

const mockVideoPersistence = {
  persistDownloadedVideoForJob: jest.fn(() => Promise.resolve(null))
};

jest.mock('../videoPersistence', () => mockVideoPersistence);

// An empty layout cache: no TV folder. Routing runs for real over it by default
// (set in beforeEach), so the tests below exercise the real folder precedence;
// a test that needs another answer sets one on mockRouting.
const mockLibraryLayouts = {
  load: jest.fn(() => Promise.resolve(true)),
  layoutOf: jest.fn(() => 'videos'),
  isTvFolder: jest.fn(() => false),
  tvFolderName: jest.fn(() => null),
  tvFolderNames: jest.fn(() => []),
  hasTvFolders: jest.fn(() => false),
};

jest.mock('../tvShows/libraryLayouts', () => mockLibraryLayouts);

const mockRouting = {
  resolveDestination: jest.fn(),
};

jest.mock('../tvShows/routing', () => mockRouting);

// The episode's show, number and file moves are tested on their own.
const mockEpisodePlacement = {
  planEpisode: jest.fn(),
  moveEpisodeFiles: jest.fn(),
  writeEpisodeMetadata: jest.fn(),
};

jest.mock('../tvShows/episodePlacement', () => mockEpisodePlacement);

const mockEpisodeConflicts = {
  noteDownloaded: jest.fn(() => Promise.resolve()),
};

jest.mock('../tvShows/episodeConflicts', () => mockEpisodeConflicts);

// A title show's own poster is tested on its own.
const mockShowPoster = {
  ensureShowPoster: jest.fn(() => Promise.resolve()),
};

jest.mock('../tvShows/showPoster', () => mockShowPoster);

// Loaded by the real routing (through channelFolders), never queried by it;
// the owner lookup reads a re-downloaded video's stored owner from them.
const mockVideoModel = { findAll: jest.fn(() => Promise.resolve([])) };
const mockVideoClassification = { findAll: jest.fn(() => Promise.resolve([])) };
jest.mock('../../models/video', () => mockVideoModel);
jest.mock('../../models/videoclassification', () => mockVideoClassification);

jest.mock('../../logger');

// downloadSettingsResolver is intentionally not mocked: it is a pure function, so these
// tests exercise the real subfolder precedence (override > channel > fallback > global).
jest.mock('../filesystem', () => ({
  ...jest.requireActual('../filesystem'),
  cleanupEmptyParents: jest.fn(() => Promise.resolve()),
  // Mock retry wrappers to delegate directly to fs mocks (avoids retry delays in tests)
  moveWithRetries: jest.fn(async (src, dest) => {
    const fs = require('fs-extra');
    await fs.move(src, dest);
  }),
  ensureDirWithRetries: jest.fn(async (dirPath) => {
    const fs = require('fs-extra');
    await fs.ensureDir(dirPath);
  }),
}));

const fs = require('fs-extra');
const logger = require('../../logger');
const childProcess = require('child_process');
const configModule = require('../configModule');
const nfoGenerator = require('../nfoGenerator');
const tempPathManager = require('../download/tempPathManager');
const { JobVideoDownload } = require('../../models');
const Channel = require('../../models/channel');
const ChannelVideo = require('../../models/channelvideo');
const actualRouting = jest.requireActual('../tvShows/routing');

const flushPromises = () => new Promise((resolve) => queueMicrotask(resolve));

async function settleAsync(iterations = 10) {
  for (let i = 0; i < iterations; i += 1) {
    await flushPromises();
  }
}

const ORIGINAL_ARGV = [...process.argv];
const ORIGINAL_EXIT = process.exit;

// Mirrors MAX_UPLOAD_TIMESTAMP_SKEW_MS in videoDownloadPostProcessFiles.js
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

describe('videoDownloadPostProcessFiles', () => {
  const videoPath = '/library/Channel/Video Title [abc123].mp4';
  const jsonPath = '/library/Channel/Video Title [abc123].info.json';
  let setTimeoutSpy;
  let dateNowSpy;

  beforeEach(() => {
    jest.clearAllMocks();
    logger.info.mockClear();
    logger.warn.mockClear();
    logger.error.mockClear();
    JobVideoDownload.update.mockResolvedValue([0]);
    mockVideoPersistence.persistDownloadedVideoForJob.mockResolvedValue(null);
    mockLibraryRootCheck.channelFolderCreationBlock.mockResolvedValue(null);
    mockLibraryLayouts.load.mockResolvedValue(true);
    mockLibraryLayouts.tvFolderName.mockReturnValue(null);
    mockRouting.resolveDestination.mockImplementation((inputs) => actualRouting.resolveDestination(inputs));
    mockEpisodePlacement.planEpisode.mockReset();
    mockEpisodePlacement.moveEpisodeFiles.mockResolvedValue([]);
    mockEpisodePlacement.writeEpisodeMetadata.mockResolvedValue();
    Channel.findOne.mockResolvedValue(null);
    Channel.findAll.mockResolvedValue([]);
    ChannelVideo.findAll.mockResolvedValue([]);
    mockVideoModel.findAll.mockResolvedValue([]);
    mockVideoClassification.findAll.mockResolvedValue([]);
    process.env.YOUTARR_JOB_ID = 'test-job-id';
    configModule.__setConfig({
      writeChannelPosters: false,
      writeVideoNfoFiles: true,
      ffmpegPath: '/usr/bin/ffmpeg'
    });

    // Reset tempPathManager mocks to default behavior
    tempPathManager.isEnabled.mockReturnValue(false);
    tempPathManager.isTempPath.mockReturnValue(false);
    tempPathManager.convertTempToFinal.mockImplementation((path) => path);

    setTimeoutSpy = jest.spyOn(global, 'setTimeout').mockImplementation((cb) => {
      cb();
      return 0;
    });

    fs.existsSync.mockImplementation((path) => path === jsonPath);
    fs.readFileSync.mockReturnValue(JSON.stringify({
      id: 'abc123',
      upload_date: '20240131',
      title: 'Video Title',
      uploader: 'Channel',
      channel_id: 'channel123',
      categories: ['Education'],
      tags: ['tag1', 'tag2']
    }));
    fs.writeFileSync.mockImplementation(() => {});
    fs.ensureDirSync.mockImplementation(() => {});
    fs.moveSync.mockImplementation(() => {});
    fs.pathExists.mockResolvedValue(false);
    fs.stat.mockImplementation(async (path) => {
      if (path === videoPath) {
        return { size: 900 };
      }
      return { size: 0 };
    });
    fs.move.mockResolvedValue();
    fs.remove.mockResolvedValue();
    fs.ensureDir.mockResolvedValue();
    fs.readdir.mockResolvedValue([]);
    fs.copySync.mockImplementation(() => {});
    fs.renameSync.mockImplementation(() => {});
    fs.utimesSync.mockImplementation(() => {});

    childProcess.execSync.mockImplementation(() => {});
    process.exit = jest.fn();
    process.argv = ['node', 'script', videoPath];
  });

  afterEach(() => {
    process.argv = [...ORIGINAL_ARGV];
    process.exit = ORIGINAL_EXIT;
    setTimeoutSpy?.mockRestore();
    dateNowSpy?.mockRestore();
    dateNowSpy = null;
    delete process.env.YOUTARR_JOB_ID;
  });

  async function loadModule() {
    jest.isolateModules(() => {
      require('../videoDownloadPostProcessFiles');
    });
    await flushPromises();
    await flushPromises();
  }

  // Quietly: the post-processor starts at LOG_LEVEL on every video, so an
  // announced change would add a "Log level changed" line per download.
  it('quietly matches the log level saved in Settings', async () => {
    configModule.__setConfig({ writeChannelPosters: false, writeVideoNfoFiles: true, logLevel: 'debug' });

    await loadModule();

    expect(logger.applyLevelSetting).toHaveBeenCalledWith('debug', { announce: false });
  });

  it('embeds metadata via AtomicParsley with correct arguments', async () => {
    await loadModule();
    await settleAsync();

    expect(fs.moveSync).toHaveBeenCalledWith(jsonPath, '/mock/jobs/info/abc123.info.json', { overwrite: true });
    expect(childProcess.spawnSync).toHaveBeenCalledWith(
      '/usr/bin/AtomicParsley',
      expect.arrayContaining([
        videoPath,
        '--title', 'Channel - Video Title',
        '--genre', 'Education',
        '--TVNetwork', 'Channel',
        '--artist', 'Channel',
        '--album', 'Channel',
        '--stik', 'Movie',
        '--overWrite'
      ]),
      expect.any(Object)
    );
    expect(JobVideoDownload.update).toHaveBeenCalledWith(
      { status: 'completed', file_path: videoPath },
      {
        where: {
          job_id: 'test-job-id',
          youtube_id: 'abc123'
        }
      }
    );
    expect(nfoGenerator.writeVideoNfoFile).toHaveBeenCalledWith(videoPath, expect.any(Object));
    expect(configModule.stopWatchingConfig).toHaveBeenCalled();
    expect(process.exit).not.toHaveBeenCalled();
  });

  function getAtomicParsleyArgs(targetPath) {
    const call = childProcess.spawnSync.mock.calls.find(
      ([cmd, args]) => cmd === '/usr/bin/AtomicParsley' && args[0] === targetPath
    );
    return call ? call[1] : null;
  }

  function getEmbeddedTitle(targetPath) {
    const args = getAtomicParsleyArgs(targetPath);
    return args ? args[args.indexOf('--title') + 1] : null;
  }

  it('omits the channel prefix from the embedded title when prefixChannelNameInTitle is false', async () => {
    configModule.__setConfig({
      writeChannelPosters: false,
      writeVideoNfoFiles: true,
      prefixChannelNameInTitle: false,
      ffmpegPath: '/usr/bin/ffmpeg'
    });

    await loadModule();
    await settleAsync();

    expect(getEmbeddedTitle(videoPath)).toBe('Video Title');
  });

  describe('video_mp3 dual-format downloads', () => {
    const audioPath = '/library/Channel/Video Title [abc123].mp3';
    const companionVideoPath = '/library/Channel/Video Title [abc123].mp4';

    beforeEach(() => {
      process.argv = ['node', 'script', audioPath];
      fs.existsSync.mockImplementation((path) => path === jsonPath || path === companionVideoPath);
    });

    it('embeds metadata into the companion MP4', async () => {
      await loadModule();
      await settleAsync();

      expect(getEmbeddedTitle(companionVideoPath)).toBe('Channel - Video Title');
      expect(getAtomicParsleyArgs(companionVideoPath)).toEqual(
        expect.arrayContaining(['--album', 'Channel', '--stik', 'Movie', '--overWrite'])
      );
    });

    it('does not run AtomicParsley against the MP3 file', async () => {
      await loadModule();
      await settleAsync();

      expect(getAtomicParsleyArgs(audioPath)).toBeNull();
    });
  });

  it('backfills title and uploader for a nameless seeded channel from the info json', async () => {
    Channel.findOne.mockResolvedValue({
      id: 7,
      sub_folder: '##USE_GLOBAL_DEFAULT##',
      title: null,
      uploader: null,
      folder_name: null,
      default_rating: null
    });
    fs.readFileSync.mockReturnValue(JSON.stringify({
      id: 'abc123',
      upload_date: '20240131',
      title: 'Video Title',
      uploader: 'Little Mix',
      channel_id: 'channel123',
      categories: ['Education'],
      tags: ['tag1']
    }));

    await loadModule();
    await settleAsync();

    expect(Channel.update).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Little Mix', uploader: 'Little Mix' }),
      { where: { id: 7 } }
    );
  });

  it('does not overwrite an existing channel title/uploader during post-process', async () => {
    Channel.findOne.mockResolvedValue({
      id: 7,
      sub_folder: null,
      title: 'Existing Name',
      uploader: 'Existing Name',
      folder_name: 'Existing Name',
      default_rating: null
    });
    fs.readFileSync.mockReturnValue(JSON.stringify({
      id: 'abc123',
      upload_date: '20240131',
      title: 'Video Title',
      uploader: 'Different Name',
      channel_id: 'channel123',
      categories: ['Education'],
      tags: ['tag1']
    }));

    await loadModule();
    await settleAsync();

    const titleClobbered = Channel.update.mock.calls.some(
      ([patch]) => patch && (patch.title !== undefined || patch.uploader !== undefined)
    );
    expect(titleClobbered).toBe(false);
  });

  it('gracefully skips processing when info json is missing', async () => {
    fs.existsSync.mockReturnValue(false);

    await loadModule();
    await settleAsync();

    expect(fs.moveSync).not.toHaveBeenCalled();
    expect(fs.move).not.toHaveBeenCalled();
    expect(nfoGenerator.writeVideoNfoFile).not.toHaveBeenCalled();
    expect(configModule.stopWatchingConfig).toHaveBeenCalled();
  });

  it('includes iTunEXTC atom when normalized_rating is set', async () => {
    Channel.findOne.mockResolvedValue({
      id: 1,
      sub_folder: null,
      uploader: 'Channel',
      folder_name: 'Channel',
      default_rating: 'PG-13',
      enabled: true
    });

    await loadModule();
    await settleAsync();

    expect(childProcess.spawnSync).toHaveBeenCalledWith(
      '/usr/bin/AtomicParsley',
      expect.arrayContaining([
        '--rDNSatom', 'mpaa|PG-13|', 'name=iTunEXTC', 'domain=com.apple.iTunes'
      ]),
      expect.any(Object)
    );
  });

  it('skips iTunEXTC atom when no rating is set', async () => {
    await loadModule();
    await settleAsync();

    const spawnCalls = childProcess.spawnSync.mock.calls;
    const apCall = spawnCalls.find(c => c[0] === '/usr/bin/AtomicParsley');
    expect(apCall).toBeTruthy();
    const args = apCall[1];
    expect(args).not.toContain('--rDNSatom');
  });

  it('writes actual filepath to JSON before moving', async () => {
    await loadModule();
    await settleAsync();

    expect(fs.writeFileSync).toHaveBeenCalledWith(
      jsonPath,
      expect.stringContaining('"_actual_filepath": "/library/Channel/Video Title [abc123].mp4"')
    );
    expect(fs.moveSync).toHaveBeenCalledWith(jsonPath, '/mock/jobs/info/abc123.info.json', { overwrite: true });
  });

  it('leaves automatic_captions out of the saved info.json', async () => {
    fs.readFileSync.mockReturnValue(JSON.stringify({
      id: 'abc123',
      upload_date: '20240131',
      title: 'Video Title',
      uploader: 'Channel',
      channel_id: 'channel123',
      automatic_captions: { 'en-de': [{ ext: 'vtt' }] },
    }));

    await loadModule();
    await settleAsync();

    const infoWrites = fs.writeFileSync.mock.calls
      .filter(([target]) => target === jsonPath || target === '/mock/jobs/info/abc123.info.json')
      .map(([, content]) => content);
    expect(infoWrites.length).toBeGreaterThan(0);
    expect(infoWrites.every((content) => content.includes('"title": "Video Title"'))).toBe(true);
    expect(infoWrites.some((content) => content.includes('automatic_captions'))).toBe(false);
  });

  it('logs warning when AtomicParsley fails', async () => {
    childProcess.spawnSync.mockReturnValueOnce({ status: 1, stderr: Buffer.from('error') });

    await loadModule();
    await settleAsync();

    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      'Could not embed metadata via AtomicParsley'
    );
    // Should not fail the entire post-processing
    expect(process.exit).not.toHaveBeenCalled();
  });

  it.each([
    '2026-08-03T17:11:00Z',
    '2026-08-03T00:01:00Z',
    '2026-08-03T23:59:00Z',
  ])('embeds %s as the upload instant without shifting the day', async (isoTimestamp) => {
    fs.readFileSync.mockReturnValue(JSON.stringify({
      id: 'abc123',
      title: 'Video Title',
      uploader: 'Channel',
      upload_date: '20260803',
      timestamp: Date.parse(isoTimestamp) / 1000,
    }));

    await loadModule();
    await settleAsync();

    expect(childProcess.spawnSync).toHaveBeenCalledWith(
      '/usr/bin/AtomicParsley',
      expect.arrayContaining(['--year', isoTimestamp]),
      expect.any(Object)
    );
  });

  it('emits the upload instant as seconds-precision UTC', async () => {
    fs.readFileSync.mockReturnValue(JSON.stringify({
      id: 'abc123',
      title: 'Video Title',
      uploader: 'Channel',
      upload_date: '20260803',
      timestamp: Date.parse('2026-08-03T17:11:00.250Z') / 1000,
    }));

    await loadModule();
    await settleAsync();

    const spawnCalls = childProcess.spawnSync.mock.calls;
    const apCall = spawnCalls.find(c => c[0] === '/usr/bin/AtomicParsley');
    const args = apCall[1];
    expect(args[args.indexOf('--year') + 1]).toBe('2026-08-03T17:11:00Z');
  });

  it('treats a timestamp of 0 as a real upload instant, not a missing one', async () => {
    fs.readFileSync.mockReturnValue(JSON.stringify({
      id: 'abc123',
      title: 'Video Title',
      uploader: 'Channel',
      upload_date: '19700101',
      timestamp: 0,
    }));

    await loadModule();
    await settleAsync();

    expect(childProcess.spawnSync).toHaveBeenCalledWith(
      '/usr/bin/AtomicParsley',
      expect.arrayContaining(['--year', '1970-01-01T00:00:00Z']),
      expect.any(Object)
    );
  });

  it('embeds the upload instant when upload_date is absent', async () => {
    fs.readFileSync.mockReturnValue(JSON.stringify({
      id: 'abc123',
      title: 'Video Title',
      uploader: 'Channel',
      timestamp: Date.parse('2026-08-03T17:11:00Z') / 1000,
    }));

    await loadModule();
    await settleAsync();

    expect(childProcess.spawnSync).toHaveBeenCalledWith(
      '/usr/bin/AtomicParsley',
      expect.arrayContaining(['--year', '2026-08-03T17:11:00Z']),
      expect.any(Object)
    );
  });

  it('embeds a timestamp one second inside the future allowance', async () => {
    const now = Date.parse('2026-09-18T12:00:00Z');
    dateNowSpy = jest.spyOn(Date, 'now').mockReturnValue(now);
    fs.readFileSync.mockReturnValue(JSON.stringify({
      id: 'abc123',
      title: 'Video Title',
      uploader: 'Channel',
      upload_date: '20240131',
      timestamp: (now + TWENTY_FOUR_HOURS_MS - 1000) / 1000,
    }));

    await loadModule();
    await settleAsync();

    expect(childProcess.spawnSync).toHaveBeenCalledWith(
      '/usr/bin/AtomicParsley',
      expect.arrayContaining(['--year', '2026-09-19T11:59:59Z']),
      expect.any(Object)
    );
  });

  it('falls back to upload_date one second outside the future allowance', async () => {
    const now = Date.parse('2026-09-18T12:00:00Z');
    dateNowSpy = jest.spyOn(Date, 'now').mockReturnValue(now);
    fs.readFileSync.mockReturnValue(JSON.stringify({
      id: 'abc123',
      title: 'Video Title',
      uploader: 'Channel',
      upload_date: '20240131',
      timestamp: (now + TWENTY_FOUR_HOURS_MS + 1000) / 1000,
    }));

    await loadModule();
    await settleAsync();

    expect(childProcess.spawnSync).toHaveBeenCalledWith(
      '/usr/bin/AtomicParsley',
      expect.arrayContaining(['--year', '2024-01-31']),
      expect.any(Object)
    );
  });

  it('passes the date-only upload_date to the NFO generator', async () => {
    fs.readFileSync.mockReturnValue(JSON.stringify({
      id: 'abc123',
      title: 'Video Title',
      uploader: 'Channel',
      upload_date: '20260803',
      timestamp: Date.parse('2026-08-03T17:11:00Z') / 1000,
    }));

    await loadModule();
    await settleAsync();

    expect(nfoGenerator.writeVideoNfoFile).toHaveBeenCalledWith(
      videoPath,
      expect.objectContaining({ upload_date: '20260803' })
    );
  });

  // jest-each spreads rows only when every row is an array, so a bare [] row in a
  // mixed table already arrives as a single argument. Wrapping every row makes
  // that explicit and keeps it true if the table ever becomes all-arrays.
  it.each([
    [null],
    ['invalid'],
    ['1785777060'],
    [true],
    [{}],
    [[]],
    [1e20],
    [-1],
    [Date.parse('2100-01-01T00:00:00Z') / 1000],
  ])('falls back to upload_date for implausible timestamp %j', async (timestamp) => {
    fs.readFileSync.mockReturnValue(JSON.stringify({
      id: 'abc123',
      title: 'Video Title',
      uploader: 'Channel',
      upload_date: '20240131',
      timestamp,
    }));

    await loadModule();
    await settleAsync();

    expect(childProcess.spawnSync).toHaveBeenCalledWith(
      '/usr/bin/AtomicParsley',
      expect.arrayContaining(['--year', '2024-01-31']),
      expect.any(Object)
    );
  });

  it('falls back to upload_date when timestamp is missing', async () => {
    await loadModule();
    await settleAsync();

    expect(childProcess.spawnSync).toHaveBeenCalledWith(
      '/usr/bin/AtomicParsley',
      expect.arrayContaining([
        '--year', '2024-01-31'
      ]),
      expect.any(Object)
    );
  });

  it.each([[undefined], ['invalid'], [1e20]])('skips --year without a valid timestamp (%j) or upload_date', async (timestamp) => {
    fs.readFileSync.mockReturnValue(JSON.stringify({
      id: 'abc123',
      title: 'Video Title',
      uploader: 'Channel',
      channel_id: 'channel123',
      timestamp,
    }));

    await loadModule();
    await settleAsync();

    const spawnCalls = childProcess.spawnSync.mock.calls;
    const apCall = spawnCalls.find(c => c[0] === '/usr/bin/AtomicParsley');
    expect(apCall).toBeTruthy();
    const args = apCall[1];
    expect(args).not.toContain('--year');
  });

  it('marks video as completed in JobVideoDownload when job ID is available', async () => {
    JobVideoDownload.update.mockResolvedValueOnce([1]);

    await loadModule();
    await settleAsync();

    expect(JobVideoDownload.update).toHaveBeenCalledWith(
      { status: 'completed', file_path: videoPath },
      {
        where: {
          job_id: 'test-job-id',
          youtube_id: 'abc123'
        }
      }
    );
    expect(logger.info).toHaveBeenCalledWith(
      { id: 'abc123', activeJobId: 'test-job-id', finalVideoPath: videoPath },
      'Marked video as completed in tracking'
    );
  });

  it('logs warning when job ID is not available', async () => {
    delete process.env.YOUTARR_JOB_ID;

    await loadModule();
    await settleAsync();

    expect(JobVideoDownload.update).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      { id: 'abc123' },
      'Job ID not available while marking video as completed; skipping tracking update'
    );
  });

  it('handles JobVideoDownload update errors gracefully', async () => {
    const updateError = new Error('Database connection failed');
    JobVideoDownload.update.mockRejectedValueOnce(updateError);

    await loadModule();
    await settleAsync();

    expect(JobVideoDownload.update).toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'abc123' }),
      'Error updating JobVideoDownload status'
    );
    expect(process.exit).not.toHaveBeenCalled(); // Should not fail entire post-processing
  });

  it('persists the downloaded video for mid-batch listing updates', async () => {
    await loadModule();
    await settleAsync();

    expect(mockVideoPersistence.persistDownloadedVideoForJob).toHaveBeenCalledWith({
      jobId: 'test-job-id',
      youtubeId: 'abc123',
      protect: false
    });
  });

  it('persists the video as protected when the download was started with protection', async () => {
    process.env.YOUTARR_PROTECT_VIDEOS = 'true';

    try {
      await loadModule();
      await settleAsync();

      expect(mockVideoPersistence.persistDownloadedVideoForJob).toHaveBeenCalledWith({
        jobId: 'test-job-id',
        youtubeId: 'abc123',
        protect: true
      });
    } finally {
      delete process.env.YOUTARR_PROTECT_VIDEOS;
    }
  });

  it('emits the persisted control marker on stdout after a successful persist', async () => {
    mockVideoPersistence.persistDownloadedVideoForJob.mockResolvedValue({ id: 7 });
    const stdoutSpy = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);

    try {
      await loadModule();
      await settleAsync();

      expect(stdoutSpy).toHaveBeenCalledWith('[Youtarr:videoPersisted] abc123\n');
    } finally {
      stdoutSpy.mockRestore();
    }
  });

  it('does not emit the control marker when the persist was skipped', async () => {
    mockVideoPersistence.persistDownloadedVideoForJob.mockResolvedValue(null);
    const stdoutSpy = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);

    try {
      await loadModule();
      await settleAsync();

      expect(stdoutSpy).not.toHaveBeenCalledWith(
        expect.stringContaining('[Youtarr:videoPersisted]')
      );
    } finally {
      stdoutSpy.mockRestore();
    }
  });

  it('skips mid-batch persistence when job ID is not available', async () => {
    delete process.env.YOUTARR_JOB_ID;

    await loadModule();
    await settleAsync();

    expect(mockVideoPersistence.persistDownloadedVideoForJob).not.toHaveBeenCalled();
  });

  it('does not fail post-processing when mid-batch persistence throws', async () => {
    mockVideoPersistence.persistDownloadedVideoForJob.mockRejectedValueOnce(
      new Error('db down')
    );
    JobVideoDownload.update.mockResolvedValueOnce([1]);

    await loadModule();
    await settleAsync();

    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'abc123' }),
      'Error persisting downloaded video during post-processing'
    );
    expect(JobVideoDownload.update).toHaveBeenCalledWith(
      { status: 'completed', file_path: videoPath },
      {
        where: {
          job_id: 'test-job-id',
          youtube_id: 'abc123'
        }
      }
    );
    expect(process.exit).not.toHaveBeenCalled();
  });

  // Issue #1021: the byte cap on the title can cut inside a bracketed phrase
  // ("... [ Original Song ]" becomes "... [ O"), leaving an unclosed "[" before the ID.
  describe('title that leaves a bracket unclosed', () => {
    const { moveWithRetries } = require('../filesystem');
    const bracketName = 'Channel - Song [ O [abc123]';
    const bracketJsonPath = `/library/Channel/${bracketName}.info.json`;

    beforeEach(() => {
      process.argv = ['node', 'script', `/library/Channel/${bracketName}.mp4`];
      fs.existsSync.mockImplementation((p) => p === bracketJsonPath);
    });

    afterEach(() => {
      delete process.env.YOUTARR_SKIP_VIDEO_FOLDER;
    });

    it('saves the info.json under the video ID alone', async () => {
      await loadModule();
      await settleAsync();

      expect(fs.moveSync).toHaveBeenCalledWith(
        bracketJsonPath,
        '/mock/jobs/info/abc123.info.json',
        { overwrite: true }
      );
    });

    it('registers the download under the video ID alone', async () => {
      await loadModule();
      await settleAsync();

      expect(mockVideoPersistence.persistDownloadedVideoForJob).toHaveBeenCalledWith({
        jobId: 'test-job-id',
        youtubeId: 'abc123',
        protect: false
      });
    });

    it('moves the files of a flat-layout download out of temp', async () => {
      const tempDir = '/tmp/youtarr-downloads/Channel';
      process.env.YOUTARR_SKIP_VIDEO_FOLDER = 'true';
      process.argv = ['node', 'script', `${tempDir}/${bracketName}.mp4`];
      tempPathManager.isTempPath.mockReturnValue(true);
      tempPathManager.convertTempToFinal.mockImplementation((p) =>
        p.replace('/tmp/youtarr-downloads', '/library')
      );
      fs.existsSync.mockImplementation((p) =>
        p === `${tempDir}/${bracketName}.info.json` || p.startsWith('/library/')
      );
      fs.readdir.mockResolvedValue([`${bracketName}.mp4`, `${bracketName}.jpg`]);

      await loadModule();
      await settleAsync();

      const movedFiles = moveWithRetries.mock.calls.map(([src]) => src.split('/').pop());
      expect(movedFiles).toEqual([`${bracketName}.mp4`, `${bracketName}.jpg`]);
    });
  });

  describe('tempPathManager integration', () => {
    const tempVideoPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123].mp4';
    const tempVideoDir = '/tmp/youtarr-downloads/Channel';
    const finalVideoPath = '/library/Channel/Video Title [abc123].mp4';

    it('writes final path to _actual_filepath when temp downloads enabled', async () => {
      process.argv = ['node', 'script', tempVideoPath];

      tempPathManager.isEnabled.mockReturnValue(true);
      tempPathManager.isTempPath.mockReturnValue(true);
      tempPathManager.convertTempToFinal.mockImplementation((path) => path.replace('/tmp/youtarr-downloads', '/library'));

      const tempJsonPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123].info.json';
      fs.existsSync.mockImplementation((path) => path === tempJsonPath || path === finalVideoPath);

      await loadModule();
      await settleAsync();

      // Verify that _actual_filepath is set to FINAL path, not temp path
      expect(fs.writeFileSync).toHaveBeenCalledWith(
        tempJsonPath,
        expect.stringContaining('"_actual_filepath": "/library/Channel/Video Title [abc123].mp4"')
      );
    });

    describe('subtitle pruning before the move', () => {
      const tempJsonPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123].info.json';
      const uploadedSrt = 'Video Title [abc123].en-GB.srt';
      const autoSrt = 'Video Title [abc123].en.srt';

      function setupTempDownloadWithSubtitles({ subtitlesEnabled, ytdlpCustomArgs = '' }) {
        process.argv = ['node', 'script', tempVideoPath];
        tempPathManager.isEnabled.mockReturnValue(true);
        tempPathManager.isTempPath.mockReturnValue(true);
        tempPathManager.convertTempToFinal.mockImplementation((path) => path.replace('/tmp/youtarr-downloads', '/library'));
        fs.existsSync.mockImplementation((path) => path === tempJsonPath || path === finalVideoPath);
        fs.readFileSync.mockReturnValue(JSON.stringify({
          id: 'abc123',
          upload_date: '20240131',
          title: 'Video Title',
          uploader: 'Channel',
          channel_id: 'channel123',
          subtitles: { 'en-GB': [{ ext: 'vtt' }] }
        }));
        fs.readdir.mockResolvedValue(['Video Title [abc123].mp4', uploadedSrt, autoSrt]);
        configModule.__setConfig({
          writeChannelPosters: false,
          writeVideoNfoFiles: true,
          ffmpegPath: '/usr/bin/ffmpeg',
          subtitlesEnabled,
          subtitleLanguage: 'en',
          ytdlpCustomArgs
        });
      }

      it('removes the auto-generated track when an uploaded track of the same language was written', async () => {
        setupTempDownloadWithSubtitles({ subtitlesEnabled: true });

        await loadModule();
        await settleAsync();

        expect(fs.remove).toHaveBeenCalledWith(`${tempVideoDir}/${autoSrt}`);
        expect(fs.remove).not.toHaveBeenCalledWith(`${tempVideoDir}/${uploadedSrt}`);
      });

      it('leaves every subtitle file alone when custom yt-dlp args choose the subtitle languages', async () => {
        setupTempDownloadWithSubtitles({ subtitlesEnabled: true, ytdlpCustomArgs: '--sub-langs en,en-orig' });

        await loadModule();
        await settleAsync();

        expect(fs.remove).not.toHaveBeenCalledWith(expect.stringMatching(/\.srt$/));
      });

      it('leaves every subtitle file alone when subtitles are disabled', async () => {
        setupTempDownloadWithSubtitles({ subtitlesEnabled: false });

        await loadModule();
        await settleAsync();

        expect(fs.remove).not.toHaveBeenCalledWith(expect.stringMatching(/\.srt$/));
      });
    });

    it('successfully moves files from temp to final location', async () => {
      process.argv = ['node', 'script', tempVideoPath];

      tempPathManager.isEnabled.mockReturnValue(true);
      tempPathManager.isTempPath.mockReturnValue(true);
      tempPathManager.convertTempToFinal.mockImplementation((path) => path.replace('/tmp/youtarr-downloads', '/library'));

      const tempJsonPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123].info.json';
      fs.existsSync.mockImplementation((path) => path === tempJsonPath || path === finalVideoPath);
      fs.pathExists.mockResolvedValue(false);

      await loadModule();
      await settleAsync();

      // Verify fs.move was called to move directory
      expect(fs.move).toHaveBeenCalledWith(tempVideoDir, expect.stringContaining('/library/Channel'));

      // Verify success log
      expect(logger.info).toHaveBeenCalledWith(
        { targetVideoDirectory: expect.stringContaining('/library/Channel') },
        '[Post-Process] Successfully moved to final location'
      );

      // Verify JobVideoDownload was updated with FINAL path
      expect(JobVideoDownload.update).toHaveBeenCalledWith(
        { status: 'completed', file_path: expect.stringContaining('/library/Channel') },
        expect.objectContaining({
          where: {
            job_id: 'test-job-id',
            youtube_id: 'abc123'
          }
        })
      );
    });

    it('exits with error when temp to final move fails', async () => {
      process.argv = ['node', 'script', tempVideoPath];

      tempPathManager.isEnabled.mockReturnValue(true);
      tempPathManager.isTempPath.mockReturnValue(true);
      tempPathManager.convertTempToFinal.mockImplementation((path) => path.replace('/tmp/youtarr-downloads', '/library'));
      fs.move.mockRejectedValueOnce(new Error('Disk full'));

      const tempJsonPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123].info.json';
      fs.existsSync.mockImplementation((path) => path === tempJsonPath);

      await loadModule();
      await settleAsync();

      // Verify error was logged with diagnostic info
      expect(logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ src: tempVideoDir }),
        '[Post-Process] ERROR during move operation (all retries exhausted)'
      );

      // Verify process.exit was called with error code
      expect(process.exit).toHaveBeenCalledWith(1);
    });

    describe('downloads folder check before the move', () => {
      const tempJsonPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123].info.json';

      beforeEach(() => {
        process.argv = ['node', 'script', tempVideoPath];
        tempPathManager.isEnabled.mockReturnValue(true);
        tempPathManager.isTempPath.mockReturnValue(true);
        tempPathManager.convertTempToFinal.mockImplementation((path) => path.replace('/tmp/youtarr-downloads', '/library'));
        fs.existsSync.mockImplementation((path) => path === tempJsonPath || path === finalVideoPath);
      });

      it('asks about the channel folder it is about to create, before creating it', async () => {
        await loadModule();
        await settleAsync();

        expect(mockLibraryRootCheck.channelFolderCreationBlock).toHaveBeenCalledWith('/library', '/library', mockVideo);
        expect(fs.ensureDir).toHaveBeenCalledWith('/library');
        expect(process.exit).not.toHaveBeenCalled();
      });

      it('asks about the channel folder inside the subfolder a video is routed to', async () => {
        const nestedTempPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123]/Video Title [abc123].mp4';
        const nestedTempJsonPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123]/Video Title [abc123].info.json';
        process.argv = ['node', 'script', nestedTempPath];
        Channel.findOne.mockResolvedValue({ sub_folder: 'Entertainment', uploader: 'Channel', enabled: true });
        fs.existsSync.mockImplementation((path) => path === nestedTempJsonPath || path.includes('/library/__Entertainment/Channel'));

        await loadModule();
        await settleAsync();

        expect(mockLibraryRootCheck.channelFolderCreationBlock).toHaveBeenCalledWith(
          '/library', '/library/__Entertainment/Channel', mockVideo
        );
      });

      // A stdout whose writes finish at once; the real one finishes after the test's wait.
      const stdoutThatFlushes = () => jest.spyOn(process.stdout, 'write').mockImplementation((chunk, done) => {
        if (typeof done === 'function') done();
        return true;
      });

      it('leaves the video in temp and exits when the downloads folder looks unmounted', async () => {
        mockLibraryRootCheck.channelFolderCreationBlock.mockResolvedValue({
          ok: false, reason: 'empty', path: '/library', message: 'The downloads folder is empty.'
        });
        const stdoutSpy = stdoutThatFlushes();

        try {
          await loadModule();
          await settleAsync();
        } finally {
          stdoutSpy.mockRestore();
        }

        expect(fs.ensureDir).not.toHaveBeenCalled();
        expect(fs.move).not.toHaveBeenCalled();
        expect(mockVideoPersistence.persistDownloadedVideoForJob).not.toHaveBeenCalled();
        expect(logger.error).toHaveBeenCalledWith(
          expect.objectContaining({
            reason: 'empty', storageFolder: '/library', detail: 'The downloads folder is empty.', src: tempVideoDir,
          }),
          '[Post-Process] The destination folder looks unmounted; not moving this video into it'
        );
        expect(process.exit).toHaveBeenCalledWith(1);
      });

      it('does not claim the refused video stays in temp, where the job\'s cleanup removes it', async () => {
        mockLibraryRootCheck.channelFolderCreationBlock.mockResolvedValue({
          ok: false, reason: 'empty', path: '/library', message: 'The downloads folder is empty.'
        });
        const stdoutSpy = stdoutThatFlushes();

        try {
          await loadModule();
          await settleAsync();
        } finally {
          stdoutSpy.mockRestore();
        }

        expect(logger.error).not.toHaveBeenCalledWith(expect.anything(), '[Post-Process] Files remain in temp location');
        expect(logger.error).toHaveBeenCalledWith(
          { videoDirectory: tempVideoDir },
          '[Post-Process] The video was not saved; the job\'s cleanup removes its temp files'
        );
      });

      it('reports the refused move on stdout and exits only once that write has finished', async () => {
        mockLibraryRootCheck.channelFolderCreationBlock.mockResolvedValue({
          ok: false, reason: 'empty', path: '/library', message: 'The downloads folder is empty.'
        });
        // A stdout whose write of the report stays pending until the test finishes it.
        let finishWrite;
        const stdoutSpy = jest.spyOn(process.stdout, 'write').mockImplementation((chunk, done) => {
          if (String(chunk).startsWith('[Youtarr:destinationUnavailable]')) finishWrite = done;
          return true;
        });

        try {
          await loadModule();
          await settleAsync();

          expect(stdoutSpy).toHaveBeenCalledWith('[Youtarr:destinationUnavailable] abc123\n', expect.any(Function));
          expect(process.exit).not.toHaveBeenCalled();

          finishWrite();
          await settleAsync();

          expect(process.exit).toHaveBeenCalledWith(1);
        } finally {
          stdoutSpy.mockRestore();
        }
      });

      it('moves the video anyway when the check itself fails', async () => {
        mockLibraryRootCheck.channelFolderCreationBlock.mockRejectedValue(new Error('db down'));

        await loadModule();
        await settleAsync();

        expect(fs.ensureDir).toHaveBeenCalledWith('/library');
        expect(fs.move).toHaveBeenCalled();
        expect(process.exit).not.toHaveBeenCalled();
      });
    });

    it('exits with error when final file does not exist after move', async () => {
      process.argv = ['node', 'script', tempVideoPath];

      tempPathManager.isEnabled.mockReturnValue(true);
      tempPathManager.isTempPath.mockReturnValue(true);
      tempPathManager.convertTempToFinal.mockImplementation((path) => path.replace('/tmp/youtarr-downloads', '/library'));

      const tempJsonPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123].info.json';
      // Simulate final file NOT existing after move
      fs.existsSync.mockImplementation((path) => path === tempJsonPath);

      await loadModule();
      await settleAsync();

      // Verify error was logged
      expect(logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ finalVideoPath: expect.stringContaining('/library/Channel') }),
        '[Post-Process] Final video file doesn\'t exist after move'
      );

      // Verify process.exit was called with error code
      expect(process.exit).toHaveBeenCalledWith(1);
    });

    it('exits with error when fs.move throws exception', async () => {
      process.argv = ['node', 'script', tempVideoPath];

      tempPathManager.isEnabled.mockReturnValue(true);
      tempPathManager.isTempPath.mockReturnValue(true);
      tempPathManager.convertTempToFinal.mockImplementation((path) => path.replace('/tmp/youtarr-downloads', '/library'));
      fs.move.mockRejectedValueOnce(new Error('Permission denied'));

      const tempJsonPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123].info.json';
      fs.existsSync.mockImplementation((path) => path === tempJsonPath);

      await loadModule();
      await settleAsync();

      // Verify error was logged with diagnostic info
      expect(logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ src: tempVideoDir }),
        '[Post-Process] ERROR during move operation (all retries exhausted)'
      );

      // Verify process.exit was called with error code
      expect(process.exit).toHaveBeenCalledWith(1);
    });

    it('stores final path in JobVideoDownload when temp downloads enabled', async () => {
      process.argv = ['node', 'script', tempVideoPath];
      JobVideoDownload.update.mockResolvedValueOnce([1]);

      tempPathManager.isEnabled.mockReturnValue(true);
      tempPathManager.isTempPath.mockReturnValue(true);
      tempPathManager.convertTempToFinal.mockImplementation((path) => path.replace('/tmp/youtarr-downloads', '/library'));

      const tempJsonPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123].info.json';
      fs.existsSync.mockImplementation((path) => path === tempJsonPath || path.includes('/library/Channel'));

      await loadModule();
      await settleAsync();

      // Verify final path is stored, not temp path
      expect(JobVideoDownload.update).toHaveBeenCalledWith(
        { status: 'completed', file_path: expect.stringContaining('/library/Channel') },
        expect.objectContaining({
          where: {
            job_id: 'test-job-id',
            youtube_id: 'abc123'
          }
        })
      );

      // Verify log message shows final path
      expect(logger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'abc123',
          activeJobId: 'test-job-id',
          finalVideoPath: expect.stringContaining('/library/Channel')
        }),
        'Marked video as completed in tracking'
      );
    });
  });

  describe('playlist soft fallback routing', () => {
    afterEach(() => {
      delete process.env.YOUTARR_SUBFOLDER_FALLBACK;
      delete process.env.YOUTARR_RATING_FALLBACK;
      delete process.env.YOUTARR_SUBFOLDER_OVERRIDE;
      delete process.env.YOUTARR_OVERRIDE_RATING;
    });

    it('routes untracked channel video into playlist soft fallback subfolder', async () => {
      // Channel not tracked in DB (findOne returns null); soft fallback env set; no hard override
      Channel.findOne.mockResolvedValue(null);
      process.env.YOUTARR_SUBFOLDER_FALLBACK = 'PLFolder';
      delete process.env.YOUTARR_SUBFOLDER_OVERRIDE;

      const tempVideoPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123]/Video Title [abc123].mp4';
      const tempVideoDir = '/tmp/youtarr-downloads/Channel/Video Title [abc123]';
      process.argv = ['node', 'script', tempVideoPath];

      tempPathManager.isEnabled.mockReturnValue(true);
      tempPathManager.isTempPath.mockReturnValue(true);
      tempPathManager.convertTempToFinal.mockImplementation((p) => p.replace('/tmp/youtarr-downloads', '/library'));

      const tempJsonPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123]/Video Title [abc123].info.json';
      fs.existsSync.mockImplementation((p) => {
        return p === tempJsonPath || p.includes('/library/__PLFolder/Channel');
      });
      fs.pathExists.mockResolvedValue(false);

      await loadModule();
      await settleAsync();

      // Should move into __PLFolder subfolder (buildChannelPath adds __ prefix)
      expect(fs.move).toHaveBeenCalledWith(
        tempVideoDir,
        expect.stringContaining('/library/__PLFolder/Channel/Video Title [abc123]')
      );
    });

    it('tracked channel with its own sub_folder beats the soft fallback subfolder', async () => {
      Channel.findOne.mockResolvedValue({
        id: 1,
        sub_folder: 'Kids',
        uploader: 'Channel',
        folder_name: 'Channel',
        default_rating: null,
        enabled: true
      });
      process.env.YOUTARR_SUBFOLDER_FALLBACK = 'PLFolder';
      delete process.env.YOUTARR_SUBFOLDER_OVERRIDE;

      const tempVideoPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123]/Video Title [abc123].mp4';
      const tempVideoDir = '/tmp/youtarr-downloads/Channel/Video Title [abc123]';
      process.argv = ['node', 'script', tempVideoPath];

      tempPathManager.isEnabled.mockReturnValue(true);
      tempPathManager.isTempPath.mockReturnValue(true);
      tempPathManager.convertTempToFinal.mockImplementation((p) => p.replace('/tmp/youtarr-downloads', '/library'));

      const tempJsonPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123]/Video Title [abc123].info.json';
      fs.existsSync.mockImplementation((p) => {
        return p === tempJsonPath || p.includes('/library/__Kids/Channel');
      });
      fs.pathExists.mockResolvedValue(false);

      await loadModule();
      await settleAsync();

      // Should route to Kids, not PLFolder
      expect(fs.move).toHaveBeenCalledWith(
        tempVideoDir,
        expect.stringContaining('/library/__Kids/Channel/Video Title [abc123]')
      );
      expect(fs.move).not.toHaveBeenCalledWith(
        tempVideoDir,
        expect.stringContaining('PLFolder')
      );
    });

    it('applies rating soft fallback when channel has no default rating', async () => {
      // Untracked channel; rating fallback env set; no hard rating override
      Channel.findOne.mockResolvedValue(null);
      process.env.YOUTARR_RATING_FALLBACK = 'PG';
      delete process.env.YOUTARR_OVERRIDE_RATING;

      await loadModule();
      await settleAsync();

      // The soft fallback rating PG should be embedded via iTunEXTC
      expect(childProcess.spawnSync).toHaveBeenCalledWith(
        '/usr/bin/AtomicParsley',
        expect.arrayContaining([
          '--rDNSatom', 'mpaa|PG|', 'name=iTunEXTC', 'domain=com.apple.iTunes'
        ]),
        expect.any(Object)
      );
    });

    it('disabled channel sub_folder falls through to the playlist soft fallback', async () => {
      // Disabled channel settings shouldn't override the playlist.
      Channel.findOne.mockResolvedValue({
        id: 1,
        sub_folder: 'Kids',
        uploader: 'Channel',
        folder_name: 'Channel',
        default_rating: null,
        enabled: false
      });
      process.env.YOUTARR_SUBFOLDER_FALLBACK = 'PLFolder';
      delete process.env.YOUTARR_SUBFOLDER_OVERRIDE;

      const tempVideoPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123]/Video Title [abc123].mp4';
      const tempVideoDir = '/tmp/youtarr-downloads/Channel/Video Title [abc123]';
      process.argv = ['node', 'script', tempVideoPath];

      tempPathManager.isEnabled.mockReturnValue(true);
      tempPathManager.isTempPath.mockReturnValue(true);
      tempPathManager.convertTempToFinal.mockImplementation((p) => p.replace('/tmp/youtarr-downloads', '/library'));

      const tempJsonPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123]/Video Title [abc123].info.json';
      fs.existsSync.mockImplementation((p) => {
        return p === tempJsonPath || p.includes('/library/__PLFolder/Channel');
      });
      fs.pathExists.mockResolvedValue(false);

      await loadModule();
      await settleAsync();

      // Routes to PLFolder (playlist fallback), not Kids (disabled channel setting)
      expect(fs.move).toHaveBeenCalledWith(
        tempVideoDir,
        expect.stringContaining('/library/__PLFolder/Channel/Video Title [abc123]')
      );
      expect(fs.move).not.toHaveBeenCalledWith(
        tempVideoDir,
        expect.stringContaining('Kids')
      );
    });

    it('disabled channel default_rating falls through to the rating soft fallback', async () => {
      Channel.findOne.mockResolvedValue({
        id: 1,
        sub_folder: null,
        uploader: 'Channel',
        folder_name: 'Channel',
        default_rating: 'R',
        enabled: false
      });
      process.env.YOUTARR_RATING_FALLBACK = 'PG';
      delete process.env.YOUTARR_OVERRIDE_RATING;

      await loadModule();
      await settleAsync();

      // The playlist fallback PG is used, not the disabled channel's R rating
      expect(childProcess.spawnSync).toHaveBeenCalledWith(
        '/usr/bin/AtomicParsley',
        expect.arrayContaining([
          '--rDNSatom', 'mpaa|PG|', 'name=iTunEXTC', 'domain=com.apple.iTunes'
        ]),
        expect.any(Object)
      );
      const ratingArgs = childProcess.spawnSync.mock.calls
        .filter((c) => c[0] === '/usr/bin/AtomicParsley')
        .flatMap((c) => c[1]);
      expect(ratingArgs).not.toContain('mpaa|R|');
    });
  });

  describe('owner channel id resolution (VEVO/Topic channel fix)', () => {
    afterEach(() => {
      delete process.env.YOUTARR_OWNER_CHANNEL_ID;
      delete process.env.YOUTARR_OWNER_CHANNEL_MAP;
      delete process.env.YOUTARR_SUBFOLDER_FALLBACK;
      delete process.env.YOUTARR_SUBFOLDER_OVERRIDE;
    });

    it('looks up the channel by the owner id, not the video info.json channel_id', async () => {
      // info.json channel_id is 'channel123' (set in beforeEach); the owner id is
      // the subscription the user actually downloaded from.
      process.env.YOUTARR_OWNER_CHANNEL_ID = 'UC-subscription';
      Channel.findOne.mockResolvedValue({
        id: 1, sub_folder: 'Library2', uploader: 'Channel', folder_name: 'Channel', default_rating: null, enabled: true
      });

      await loadModule();
      await settleAsync();

      expect(Channel.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { channel_id: 'UC-subscription' } })
      );
    });

    it('routes the video into the owner channel subfolder even when info.json channel_id differs', async () => {
      process.env.YOUTARR_OWNER_CHANNEL_ID = 'UC-subscription';
      Channel.findOne.mockResolvedValue({
        id: 1, sub_folder: 'Library2', uploader: 'Channel', folder_name: 'Channel', default_rating: null, enabled: true
      });

      const tempVideoPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123]/Video Title [abc123].mp4';
      const tempVideoDir = '/tmp/youtarr-downloads/Channel/Video Title [abc123]';
      process.argv = ['node', 'script', tempVideoPath];

      tempPathManager.isEnabled.mockReturnValue(true);
      tempPathManager.isTempPath.mockReturnValue(true);
      tempPathManager.convertTempToFinal.mockImplementation((p) => p.replace('/tmp/youtarr-downloads', '/library'));

      const tempJsonPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123]/Video Title [abc123].info.json';
      fs.existsSync.mockImplementation((p) => p === tempJsonPath || p.includes('/library/__Library2/Channel'));
      fs.pathExists.mockResolvedValue(false);

      await loadModule();
      await settleAsync();

      expect(fs.move).toHaveBeenCalledWith(
        tempVideoDir,
        expect.stringContaining('/library/__Library2/Channel/Video Title [abc123]')
      );
    });

    it('falls back to the video info.json channel_id when no owner id is provided', async () => {
      delete process.env.YOUTARR_OWNER_CHANNEL_ID;
      Channel.findOne.mockResolvedValue(null);

      await loadModule();
      await settleAsync();

      expect(Channel.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { channel_id: 'channel123' } })
      );
    });

    it('uses the owner-channel map (by youtube id) over the info.json channel_id (playlist download)', async () => {
      // VEVO video: info.json reports channel123, but the playlist passed the
      // artist channel for this youtube id.
      delete process.env.YOUTARR_OWNER_CHANNEL_ID;
      process.env.YOUTARR_OWNER_CHANNEL_MAP = JSON.stringify({ abc123: 'UC-artist' });
      Channel.findOne.mockResolvedValue({
        id: 1, sub_folder: 'Library2', uploader: 'Channel', folder_name: 'Channel', default_rating: null, enabled: true
      });

      await loadModule();
      await settleAsync();

      expect(Channel.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { channel_id: 'UC-artist' } })
      );
    });

    it('falls back to info.json channel_id when the map has no entry for this video', async () => {
      delete process.env.YOUTARR_OWNER_CHANNEL_ID;
      process.env.YOUTARR_OWNER_CHANNEL_MAP = JSON.stringify({ otherVideo: 'UC-artist' });
      Channel.findOne.mockResolvedValue(null);

      await loadModule();
      await settleAsync();

      expect(Channel.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { channel_id: 'channel123' } })
      );
    });

    it('prefers the explicit owner env over the owner-channel map', async () => {
      process.env.YOUTARR_OWNER_CHANNEL_ID = 'UC-explicit';
      process.env.YOUTARR_OWNER_CHANNEL_MAP = JSON.stringify({ abc123: 'UC-mapped' });
      Channel.findOne.mockResolvedValue({
        id: 1, sub_folder: 'Library2', uploader: 'Channel', folder_name: 'Channel', default_rating: null, enabled: true
      });

      await loadModule();
      await settleAsync();

      expect(Channel.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { channel_id: 'UC-explicit' } })
      );
    });

    it('ignores a malformed owner-channel map and falls back to info.json channel_id', async () => {
      delete process.env.YOUTARR_OWNER_CHANNEL_ID;
      process.env.YOUTARR_OWNER_CHANNEL_MAP = 'not-json{';
      Channel.findOne.mockResolvedValue(null);

      await loadModule();
      await settleAsync();

      expect(Channel.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { channel_id: 'channel123' } })
      );
    });

    it('resolves the tracked channel that listed the video when info.json id is an untracked VEVO channel (manual paste)', async () => {
      // No explicit owner (pasted URL). info.json channel_id is the VEVO auto-channel
      // (channel123 here, untracked). channelvideos links the video to both the VEVO
      // id and the tracked artist channel UC-artist.
      delete process.env.YOUTARR_OWNER_CHANNEL_ID;
      delete process.env.YOUTARR_OWNER_CHANNEL_MAP;
      ChannelVideo.findAll.mockResolvedValue([
        { channel_id: 'channel123' },
        { channel_id: 'UC-artist' },
      ]);
      // Of the candidates, only UC-artist is a tracked channel.
      Channel.findAll.mockResolvedValue([{ channel_id: 'UC-artist' }]);
      Channel.findOne.mockResolvedValue({
        id: 1, sub_folder: 'Library2', uploader: 'Channel', folder_name: 'Channel', default_rating: null, enabled: true
      });

      await loadModule();
      await settleAsync();

      expect(Channel.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { channel_id: 'UC-artist' } })
      );
    });

    it('never routes via an untracked channelvideos id (e.g. the VEVO auto-channel)', async () => {
      // channelvideos only has the untracked VEVO id; none of the candidates are tracked,
      // so we must fall back to the info.json id rather than use the untracked id.
      delete process.env.YOUTARR_OWNER_CHANNEL_ID;
      delete process.env.YOUTARR_OWNER_CHANNEL_MAP;
      ChannelVideo.findAll.mockResolvedValue([{ channel_id: 'UC-vevo' }]);
      Channel.findAll.mockResolvedValue([]); // nothing tracked
      Channel.findOne.mockResolvedValue(null);

      await loadModule();
      await settleAsync();

      expect(Channel.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { channel_id: 'channel123' } })
      );
    });

    it('prefers the explicit owner map over the channelvideos tracked lookup', async () => {
      delete process.env.YOUTARR_OWNER_CHANNEL_ID;
      process.env.YOUTARR_OWNER_CHANNEL_MAP = JSON.stringify({ abc123: 'UC-mapped' });
      // channelvideos would resolve to a different tracked channel, but the explicit
      // map must win and the tracked lookup must be skipped.
      ChannelVideo.findAll.mockResolvedValue([{ channel_id: 'UC-other' }]);
      Channel.findAll.mockResolvedValue([{ channel_id: 'UC-other' }]);
      Channel.findOne.mockResolvedValue({
        id: 1, sub_folder: 'Library2', uploader: 'Channel', folder_name: 'Channel', default_rating: null, enabled: true
      });

      await loadModule();
      await settleAsync();

      expect(Channel.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { channel_id: 'UC-mapped' } })
      );
      expect(ChannelVideo.findAll).not.toHaveBeenCalled();
    });

    it('does not backfill folder_name/title onto an owner-resolved channel', async () => {
      // The on-disk folder is named after the video's uploader (the VEVO
      // auto-channel), so an owner-resolved record must never receive it.
      process.env.YOUTARR_OWNER_CHANNEL_ID = 'UC-subscription';
      Channel.findOne.mockResolvedValue({
        id: 1, sub_folder: null, title: null, uploader: 'Artist', folder_name: 'Artist', default_rating: null
      });

      await loadModule();
      await settleAsync();

      expect(Channel.update).not.toHaveBeenCalled();
    });

    it('does not backfill channel metadata when resolved via the owner-channel map', async () => {
      delete process.env.YOUTARR_OWNER_CHANNEL_ID;
      process.env.YOUTARR_OWNER_CHANNEL_MAP = JSON.stringify({ abc123: 'UC-artist' });
      Channel.findOne.mockResolvedValue({
        id: 1, sub_folder: null, title: null, uploader: 'Artist', folder_name: 'Artist', default_rating: null
      });

      await loadModule();
      await settleAsync();

      expect(Channel.update).not.toHaveBeenCalled();
    });

    it('prefers an enabled lister channel over a disabled uploader channel', async () => {
      // The video's own channel ('channel123', from the mocked .info.json) is
      // tracked but DISABLED; a tracked ENABLED channel also listed the video.
      ChannelVideo.findAll.mockResolvedValue([{ channel_id: 'UCenabledchannel' }]);
      Channel.findAll.mockResolvedValue([
        { channel_id: 'channel123', enabled: false },
        { channel_id: 'UCenabledchannel', enabled: true },
      ]);

      await loadModule();

      expect(Channel.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { channel_id: 'UCenabledchannel' } })
      );
    });

    describe('the channel whose tab the job walked', () => {
      const ARTIST = 'UCartistartistartistart1';
      const tempVideoDir = '/tmp/youtarr-downloads/Channel/Video Title [abc123]';
      const tempVideoPath = `${tempVideoDir}/Video Title [abc123].mp4`;
      const tempJsonPath = `${tempVideoDir}/Video Title [abc123].info.json`;
      const artistRecord = {
        id: 7, channel_id: ARTIST, sub_folder: 'Music', title: 'Artist', uploader: 'Artist', folder_name: 'Artist', default_rating: null, enabled: true
      };
      const uploaderRecord = {
        id: 8, channel_id: 'channel123', sub_folder: 'Uploads', title: 'Channel', uploader: 'Channel', folder_name: 'Channel', default_rating: null, enabled: true
      };
      const savedInfo = () => fs.writeFileSync.mock.calls
        .filter(([target]) => target === '/mock/jobs/info/abc123.info.json')
        .map(([, content]) => JSON.parse(content))
        .pop();

      // The info.json of a scheduled channel download: channel123 uploaded
      // it; the job walked the artist's tab.
      function infoWith(fields) {
        fs.readFileSync.mockReturnValue(JSON.stringify({
          id: 'abc123', upload_date: '20240131', title: 'Video Title', uploader: 'Channel', channel_id: 'channel123', ...fields
        }));
      }

      function channelsRows(rows) {
        Channel.findAll.mockImplementation(async ({ where }) => rows.filter((row) => where.channel_id.includes(row.channel_id)));
        Channel.findOne.mockImplementation(async ({ where }) => {
          const row = rows.find((candidate) => candidate.channel_id === where.channel_id);
          return row ? { ...row } : null;
        });
      }

      beforeEach(() => {
        process.argv = ['node', 'script', tempVideoPath];
        tempPathManager.isTempPath.mockReturnValue(true);
        tempPathManager.convertTempToFinal.mockImplementation((p) => p.replace('/tmp/youtarr-downloads', '/library'));
        fs.existsSync.mockImplementation((p) => p === tempJsonPath || p.includes('/library/__'));
        infoWith({ playlist_id: ARTIST, playlist_channel_id: ARTIST });
      });

      it('saves an unlisted upload into the walked channel\'s folder and stamps that owner', async () => {
        channelsRows([artistRecord]);

        await loadModule();
        await settleAsync();

        expect(Channel.findAll).toHaveBeenCalledWith(expect.objectContaining({ where: { channel_id: ['channel123', ARTIST] } }));
        expect(Channel.findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { channel_id: ARTIST } }));
        expect(fs.move).toHaveBeenCalledWith(tempVideoDir, '/library/__Music/Channel/Video Title [abc123]');
        expect(savedInfo()._owner_channel_id).toBe(ARTIST);
        const firstWrite = fs.writeFileSync.mock.calls.find(([target]) => target === tempJsonPath);
        expect(JSON.parse(firstWrite[1])._owner_channel_id).toBe(ARTIST);
      });

      it('plans an unlisted upload as an episode of the walked TV channel', async () => {
        const stem = 'S2024E01310000 - Video Title [abc123]';
        const seasonDir = '/library/__TV Shows/Artist/Season 2024';
        channelsRows([{ ...artistRecord, sub_folder: 'TV Shows' }]);
        mockLibraryLayouts.tvFolderName.mockImplementation((name) => (name === 'TV Shows' ? 'TV Shows' : null));
        mockEpisodePlacement.planEpisode.mockResolvedValue({
          show: { id: 5, channel_id: ARTIST, name: 'Artist', folder_name: 'Artist', library_folder: 'TV Shows', external_key: ARTIST },
          assignment: { season: 2024, episode: 1310000, dateNumbered: true, episodeTitle: 'Video Title', fileStem: stem },
          showDir: '/library/__TV Shows/Artist',
          seasonDir,
          stem,
        });
        fs.existsSync.mockImplementation((p) => p === tempJsonPath || p === `${seasonDir}/${stem}.mp4`);

        await loadModule();
        await settleAsync();

        expect(mockEpisodePlacement.planEpisode).toHaveBeenCalledWith(expect.objectContaining({
          youtubeId: 'abc123',
          channelId: ARTIST,
          libraryFolder: 'TV Shows',
        }));
        expect(savedInfo()._owner_channel_id).toBe(ARTIST);
      });

      it('keeps the video with its uploader when both channels are subscribed', async () => {
        channelsRows([uploaderRecord, artistRecord]);

        await loadModule();
        await settleAsync();

        expect(Channel.findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { channel_id: 'channel123' } }));
        expect(fs.move).toHaveBeenCalledWith(tempVideoDir, '/library/__Uploads/Channel/Video Title [abc123]');
        expect(savedInfo()).not.toHaveProperty('_owner_channel_id');
      });

      it('takes the enabled walked channel over the disabled uploader channel', async () => {
        channelsRows([{ ...uploaderRecord, enabled: false }, artistRecord]);

        await loadModule();
        await settleAsync();

        expect(Channel.findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { channel_id: ARTIST } }));
        expect(savedInfo()._owner_channel_id).toBe(ARTIST);
      });

      it('tries the walked channel before the channels that list the video', async () => {
        const LISTER = 'UClisterlisterlisterlis1';
        ChannelVideo.findAll.mockResolvedValue([{ channel_id: LISTER }]);
        channelsRows([artistRecord, { ...artistRecord, id: 9, channel_id: LISTER }]);

        await loadModule();
        await settleAsync();

        expect(Channel.findAll).toHaveBeenCalledWith(expect.objectContaining({ where: { channel_id: ['channel123', ARTIST, LISTER] } }));
        expect(Channel.findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { channel_id: ARTIST } }));
      });

      it('never counts a playlist walk', async () => {
        infoWith({ playlist_id: 'PLabcdefabcdefabcdefabcdefabcdefab', playlist_channel_id: ARTIST });
        channelsRows([artistRecord]);

        await loadModule();
        await settleAsync();

        expect(Channel.findAll).toHaveBeenCalledWith(expect.objectContaining({ where: { channel_id: ['channel123'] } }));
        expect(Channel.findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { channel_id: 'channel123' } }));
        expect(savedInfo()).not.toHaveProperty('_owner_channel_id');
      });

      it('runs the same two queries as before when the info.json has no playlist fields', async () => {
        infoWith({});
        channelsRows([uploaderRecord]);

        await loadModule();
        await settleAsync();

        expect(ChannelVideo.findAll).toHaveBeenCalledTimes(1);
        expect(Channel.findAll).toHaveBeenCalledTimes(1);
        expect(Channel.findAll).toHaveBeenCalledWith(expect.objectContaining({ where: { channel_id: ['channel123'] } }));
        expect(Channel.findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { channel_id: 'channel123' } }));
        expect(savedInfo()).not.toHaveProperty('_owner_channel_id');
      });

      it('stamps an explicit owner that is not the uploader', async () => {
        infoWith({});
        process.env.YOUTARR_OWNER_CHANNEL_ID = ARTIST;
        channelsRows([artistRecord]);

        await loadModule();
        await settleAsync();

        expect(savedInfo()._owner_channel_id).toBe(ARTIST);
      });

      it('stamps nothing when no channel row was found', async () => {
        infoWith({});
        channelsRows([]);

        await loadModule();
        await settleAsync();

        expect(savedInfo()).not.toHaveProperty('_owner_channel_id');
      });

      // The Videos page passes the uploader's id as the explicit owner.
      describe('a re-download whose explicit owner has no channels row', () => {
        beforeEach(() => {
          infoWith({});
          process.env.YOUTARR_OWNER_CHANNEL_ID = 'channel123';
        });

        it('plans a VEVO episode as an episode of its classification\'s show again', async () => {
          const stem = 'S2024E01310000 - Video Title [abc123]';
          const seasonDir = '/library/__TV Shows/Artist/Season 2024';
          channelsRows([{ ...artistRecord, sub_folder: 'TV Shows' }]);
          mockVideoClassification.findAll.mockResolvedValue([{ youtube_id: 'abc123', channel_id: ARTIST }]);
          mockLibraryLayouts.tvFolderName.mockImplementation((name) => (name === 'TV Shows' ? 'TV Shows' : null));
          mockEpisodePlacement.planEpisode.mockResolvedValue({
            show: { id: 5, channel_id: ARTIST, name: 'Artist', folder_name: 'Artist', library_folder: 'TV Shows', external_key: ARTIST },
            assignment: { season: 2024, episode: 1310000, dateNumbered: true, episodeTitle: 'Video Title', fileStem: stem },
            showDir: '/library/__TV Shows/Artist',
            seasonDir,
            stem,
          });
          fs.existsSync.mockImplementation((p) => p === tempJsonPath || p === `${seasonDir}/${stem}.mp4`);

          await loadModule();
          await settleAsync();

          expect(mockEpisodePlacement.planEpisode).toHaveBeenCalledWith(expect.objectContaining({ channelId: ARTIST, libraryFolder: 'TV Shows' }));
          expect(savedInfo()._owner_channel_id).toBe(ARTIST);
        });

        it('saves a video into the folder of the owner stored on its row', async () => {
          channelsRows([artistRecord]);
          mockVideoModel.findAll.mockResolvedValue([{ youtubeId: 'abc123', owner_channel_id: ARTIST }]);

          await loadModule();
          await settleAsync();

          expect(fs.move).toHaveBeenCalledWith(tempVideoDir, '/library/__Music/Channel/Video Title [abc123]');
          expect(savedInfo()._owner_channel_id).toBe(ARTIST);
        });

        it('takes an enabled channel that lists the video before the stored owner', async () => {
          const LISTER = 'UClisterlisterlisterlis1';
          ChannelVideo.findAll.mockResolvedValue([{ channel_id: LISTER }]);
          channelsRows([{ ...artistRecord, id: 9, channel_id: LISTER }, artistRecord]);
          mockVideoClassification.findAll.mockResolvedValue([{ youtube_id: 'abc123', channel_id: ARTIST }]);

          await loadModule();
          await settleAsync();

          expect(Channel.findOne).toHaveBeenLastCalledWith(expect.objectContaining({ where: { channel_id: LISTER } }));
          expect(mockVideoClassification.findAll).not.toHaveBeenCalled();
        });

        it('keeps the disabled channel that lists the video when the stored owner cannot be read', async () => {
          const LISTER = 'UClisterlisterlisterlis1';
          const failure = new Error('db down');
          ChannelVideo.findAll.mockResolvedValue([{ channel_id: LISTER }]);
          channelsRows([{ ...artistRecord, id: 9, channel_id: LISTER, enabled: false }]);
          mockVideoClassification.findAll.mockRejectedValue(failure);

          await loadModule();
          await settleAsync();

          expect(Channel.findOne).toHaveBeenLastCalledWith(expect.objectContaining({ where: { channel_id: LISTER } }));
          expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ err: failure, youtubeId: 'abc123' }), expect.any(String));
        });

        it('files a video the owner map names by an id with no channels row under the enabled channel that lists it', async () => {
          delete process.env.YOUTARR_OWNER_CHANNEL_ID;
          process.env.YOUTARR_OWNER_CHANNEL_MAP = JSON.stringify({ abc123: 'channel123' });
          ChannelVideo.findAll.mockResolvedValue([{ channel_id: ARTIST }]);
          channelsRows([artistRecord]);

          await loadModule();
          await settleAsync();

          expect(fs.move).toHaveBeenCalledWith(tempVideoDir, '/library/__Music/Channel/Video Title [abc123]');
          expect(savedInfo()._owner_channel_id).toBe(ARTIST);
        });

        it('saves a video with no stored owner as before', async () => {
          channelsRows([]);

          await loadModule();
          await settleAsync();

          expect(fs.move).toHaveBeenCalledWith(tempVideoDir, '/library/Channel/Video Title [abc123]');
          expect(savedInfo()).not.toHaveProperty('_owner_channel_id');
        });
      });

      it('keeps an explicit owner that has a channels row, with no other query', async () => {
        infoWith({});
        process.env.YOUTARR_OWNER_CHANNEL_ID = ARTIST;
        channelsRows([artistRecord]);
        mockVideoClassification.findAll.mockResolvedValue([{ youtube_id: 'abc123', channel_id: 'UCelsewhere' }]);

        await loadModule();
        await settleAsync();

        expect(Channel.findOne).toHaveBeenCalledTimes(1);
        expect(Channel.findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { channel_id: ARTIST } }));
        expect(ChannelVideo.findAll).not.toHaveBeenCalled();
        expect(Channel.findAll).not.toHaveBeenCalled();
        expect(mockVideoClassification.findAll).not.toHaveBeenCalled();
        expect(mockVideoModel.findAll).not.toHaveBeenCalled();
      });

      it('reads no stored owner when the video\'s own channel is enabled', async () => {
        infoWith({});
        channelsRows([uploaderRecord]);

        await loadModule();
        await settleAsync();

        expect(ChannelVideo.findAll).toHaveBeenCalledTimes(1);
        expect(Channel.findAll).toHaveBeenCalledTimes(1);
        expect(mockVideoClassification.findAll).not.toHaveBeenCalled();
        expect(mockVideoModel.findAll).not.toHaveBeenCalled();
      });
    });
  });

  describe('subfolder support', () => {
    it('moves video directory directly to subfolder when using temp downloads', async () => {
      const tempVideoPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123]/Video Title [abc123].mp4';
      const tempVideoDir = '/tmp/youtarr-downloads/Channel/Video Title [abc123]';
      process.argv = ['node', 'script', tempVideoPath];

      Channel.findOne.mockResolvedValue({
        sub_folder: 'Entertainment',
        uploader: 'Channel',
        enabled: true
      });

      tempPathManager.isEnabled.mockReturnValue(true);
      tempPathManager.isTempPath.mockReturnValue(true);
      tempPathManager.convertTempToFinal.mockImplementation((path) => path.replace('/tmp/youtarr-downloads', '/library'));

      const tempJsonPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123]/Video Title [abc123].info.json';
      fs.existsSync.mockImplementation((path) => {
        return path === tempJsonPath || path.includes('/library/__Entertainment/Channel');
      });
      fs.pathExists.mockResolvedValue(false);

      await loadModule();
      await settleAsync();

      // Verify fs.move was called to move video directory directly to subfolder location with __ prefix (atomic move)
      expect(fs.move).toHaveBeenCalledWith(
        tempVideoDir,
        expect.stringContaining('/library/__Entertainment/Channel/Video Title [abc123]')
      );

      // Verify log message shows subfolder
      expect(logger.info).toHaveBeenCalledWith(
        expect.objectContaining({ from: tempVideoDir }),
        '[Post-Process] Moving video directory'
      );

      // Verify the final path includes the subfolder with __ prefix
      expect(JobVideoDownload.update).toHaveBeenCalledWith(
        { status: 'completed', file_path: expect.stringContaining('/library/__Entertainment/Channel/Video Title [abc123]') },
        expect.any(Object)
      );
    });

    it('writes correct final path in JSON when channel has subfolder and temp downloads enabled', async () => {
      const tempVideoPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123]/Video Title [abc123].mp4';
      process.argv = ['node', 'script', tempVideoPath];

      Channel.findOne.mockResolvedValue({
        sub_folder: 'Entertainment',
        uploader: 'Channel',
        enabled: true
      });

      tempPathManager.isEnabled.mockReturnValue(true);
      tempPathManager.isTempPath.mockReturnValue(true);
      tempPathManager.convertTempToFinal.mockImplementation((path) => path.replace('/tmp/youtarr-downloads', '/library'));

      const tempJsonPath = '/tmp/youtarr-downloads/Channel/Video Title [abc123]/Video Title [abc123].info.json';
      fs.existsSync.mockImplementation((path) => {
        return path === tempJsonPath || path.includes('/library/__Entertainment/Channel');
      });

      await loadModule();
      await settleAsync();

      // Verify that _actual_filepath includes the subfolder path with __ prefix
      expect(fs.writeFileSync).toHaveBeenCalledWith(
        tempJsonPath,
        expect.stringContaining('"_actual_filepath": "/library/__Entertainment/Channel/Video Title [abc123]/Video Title [abc123].mp4"')
      );
    });

  });

  describe('special character handling in channel names', () => {
    it('uses filesystem path for channel with # character (temp downloads + subfolder)', async () => {
      // Scenario: Channel name in metadata is "Fred again . #" but yt-dlp sanitizes to "Fred again . ."
      const sanitizedChannelName = 'Fred again . .';
      const rawChannelName = 'Fred again . #';
      const tempVideoPath = `/tmp/youtarr-downloads/${sanitizedChannelName}/Fred again . . - Video Title [abc123]/Video Title [abc123].mp4`;
      const tempVideoDir = `/tmp/youtarr-downloads/${sanitizedChannelName}/Fred again . . - Video Title [abc123]`;
      process.argv = ['node', 'script', tempVideoPath];

      Channel.findOne.mockResolvedValue({
        sub_folder: 'Music',
        uploader: rawChannelName,
        enabled: true
      });

      tempPathManager.isEnabled.mockReturnValue(true);
      tempPathManager.isTempPath.mockReturnValue(true);

      fs.readFileSync.mockReturnValue(JSON.stringify({
        id: 'abc123',
        title: 'Video Title',
        uploader: rawChannelName, // Raw name with #
        channel_id: 'channel123'
      }));

      const tempJsonPath = `${tempVideoDir}/Video Title [abc123].info.json`;
      fs.existsSync.mockImplementation((path) => {
        return path === tempJsonPath || path.includes('/library/__Music/Fred again');
      });
      fs.pathExists.mockResolvedValue(false);

      await loadModule();
      await settleAsync();

      // Verify fs.move uses the SANITIZED channel name from filesystem, not raw metadata
      expect(fs.move).toHaveBeenCalledWith(
        tempVideoDir,
        expect.stringContaining(`/library/__Music/${sanitizedChannelName}/Fred again`)
      );

      // Verify ensureDir was called with sanitized name
      expect(fs.ensureDir).toHaveBeenCalledWith(
        expect.stringContaining(`/library/__Music/${sanitizedChannelName}`)
      );

      // Verify _actual_filepath uses sanitized name
      expect(fs.writeFileSync).toHaveBeenCalledWith(
        tempJsonPath,
        expect.stringContaining(`"_actual_filepath": "/library/__Music/${sanitizedChannelName}/Fred again`)
      );
    });

    it('uses filesystem path for channel with colon character', async () => {
      // Scenario: Channel name with : which gets sanitized by yt-dlp
      const sanitizedChannelName = 'Test Channel';
      const rawChannelName = 'Test: Channel';
      const tempVideoPath = `/tmp/youtarr-downloads/${sanitizedChannelName}/Video Title [abc123]/Video Title [abc123].mp4`;
      const tempVideoDir = `/tmp/youtarr-downloads/${sanitizedChannelName}/Video Title [abc123]`;
      process.argv = ['node', 'script', tempVideoPath];

      Channel.findOne.mockResolvedValue({
        sub_folder: 'Education',
        uploader: rawChannelName,
        enabled: true
      });

      tempPathManager.isEnabled.mockReturnValue(true);
      tempPathManager.isTempPath.mockReturnValue(true);

      fs.readFileSync.mockReturnValue(JSON.stringify({
        id: 'abc123',
        title: 'Video Title',
        uploader: rawChannelName, // Raw name with :
        channel_id: 'channel123'
      }));

      const tempJsonPath = `${tempVideoDir}/Video Title [abc123].info.json`;
      fs.existsSync.mockImplementation((path) => {
        return path === tempJsonPath || path.includes('/library/__Education/Test Channel');
      });
      fs.pathExists.mockResolvedValue(false);

      await loadModule();
      await settleAsync();

      // Verify fs.move uses the SANITIZED channel name from filesystem
      expect(fs.move).toHaveBeenCalledWith(
        tempVideoDir,
        expect.stringContaining(`/library/__Education/${sanitizedChannelName}/Video Title`)
      );

      // Verify no errors logged (ensureDir should succeed)
      expect(logger.error).not.toHaveBeenCalledWith(
        expect.objectContaining({ src: expect.anything() }),
        '[Post-Process] ERROR during move operation (all retries exhausted)'
      );
    });

    it('handles channel name with multiple special characters', async () => {
      // Scenario: Channel name with multiple special chars: #<>:|?*
      const sanitizedChannelName = 'Channel Name';
      const rawChannelName = 'Channel #<>:|?* Name';
      const videoPath = `/library/${sanitizedChannelName}/Video Title [abc123]/Video Title [abc123].mp4`;
      process.argv = ['node', 'script', videoPath];

      fs.readFileSync.mockReturnValue(JSON.stringify({
        id: 'abc123',
        title: 'Video Title',
        uploader: rawChannelName, // Raw name with special chars
        channel_id: 'channel123'
      }));

      fs.existsSync.mockImplementation((path) => {
        return path === `/library/${sanitizedChannelName}/Video Title [abc123]/Video Title [abc123].info.json` ||
               path === videoPath;
      });

      await loadModule();
      await settleAsync();

      // Verify basic post-processing succeeds without errors
      expect(fs.moveSync).toHaveBeenCalledWith(
        expect.stringContaining('/library/Channel Name/Video Title [abc123]/Video Title [abc123].info.json'),
        '/mock/jobs/info/abc123.info.json',
        { overwrite: true }
      );

      // Verify no critical errors
      expect(process.exit).not.toHaveBeenCalledWith(1);
    });

    it('writes _actual_filepath with __ prefix when channel has subfolder (non-temp)', async () => {
      // This test verifies the fix for line 240 (missing __ prefix)
      const channelName = 'Test Channel';
      const videoPath = `/library/${channelName}/Video Title [abc123]/Video Title [abc123].mp4`;
      process.argv = ['node', 'script', videoPath];

      Channel.findOne.mockResolvedValue({
        sub_folder: 'Music',
        uploader: channelName,
        enabled: true
      });

      fs.readFileSync.mockReturnValue(JSON.stringify({
        id: 'abc123',
        title: 'Video Title',
        uploader: channelName,
        channel_id: 'channel123'
      }));

      fs.existsSync.mockImplementation((path) => {
        return path === `/library/${channelName}/Video Title [abc123]/Video Title [abc123].info.json` ||
               path === videoPath;
      });

      await loadModule();
      await settleAsync();

      // Verify that _actual_filepath includes the __ prefix for subfolder
      expect(fs.writeFileSync).toHaveBeenCalledWith(
        expect.stringContaining('/library/Test Channel/Video Title [abc123]/Video Title [abc123].info.json'),
        expect.stringContaining('"_actual_filepath": "/library/__Music/Test Channel/Video Title [abc123]/Video Title [abc123].mp4"')
      );
    });
  });

  describe('thumbnail resizing', () => {
    it('resizes the cached video thumbnail by passing ffmpeg an argument list', async () => {
      const imagePath = '/library/Channel/Video Title [abc123].jpg';
      fs.existsSync.mockImplementation((p) => p === jsonPath || p === imagePath);

      await loadModule();
      await settleAsync();

      expect(childProcess.execFileSync).toHaveBeenCalledWith(
        '/usr/bin/ffmpeg',
        [
          '-loglevel', 'error', '-y',
          '-i', '/mock/images/videothumb-abc123.jpg',
          '-vf', 'scale=iw*0.5:ih*0.5',
          '-q:v', '2',
          '/mock/images/videothumb-abc123-small.jpg',
        ],
        { stdio: 'inherit' }
      );
      expect(childProcess.execSync).not.toHaveBeenCalled();
    });

    it('never hands a bracketed filename token to a shell', async () => {
      const stem = '/library/Channel/Channel - [$(id)] Video';
      process.argv = ['node', 'script', `${stem}.mp4`];
      fs.existsSync.mockImplementation((p) => p === `${stem}.info.json` || p === `${stem}.jpg`);

      await loadModule();
      await settleAsync();

      expect(childProcess.execFileSync).toHaveBeenCalledWith(
        '/usr/bin/ffmpeg',
        expect.arrayContaining(['/mock/images/videothumb-$(id).jpg']),
        expect.any(Object)
      );
      expect(childProcess.execSync).not.toHaveBeenCalled();
    });

    it('caps a newly downloaded channel thumbnail at 512 px by passing ffmpeg an argument list', async () => {
      const channelThumbPath = '/mock/images/channelthumb-channel123.jpg';
      const resizedThumbPath = '/mock/images/channelthumb-channel123-small.jpg';
      configModule.__setConfig({ writeChannelPosters: true, writeVideoNfoFiles: true });
      let thumbChecks = 0;
      fs.existsSync.mockImplementation((p) => {
        if (p !== channelThumbPath) return p === jsonPath;
        thumbChecks += 1;
        return thumbChecks > 1;
      });

      await loadModule();
      await settleAsync();

      expect(childProcess.execFileSync).toHaveBeenCalledWith(
        '/usr/bin/ffmpeg',
        [
          '-loglevel', 'error', '-y',
          '-i', channelThumbPath,
          '-vf', 'scale=\'min(512,iw)\':\'min(512,ih)\':force_original_aspect_ratio=decrease',
          '-q:v', '2',
          resizedThumbPath,
        ],
        { stdio: 'pipe' }
      );
      expect(fs.renameSync).toHaveBeenCalledWith(resizedThumbPath, channelThumbPath);
      expect(childProcess.execSync).not.toHaveBeenCalled();
    });
  });

  describe('writeVideoFanart', () => {
    const imagePath = '/library/Channel/Video Title [abc123].jpg';
    const fanartPath = '/library/Channel/Video Title [abc123]-fanart.jpg';

    it('creates fanart file when writeVideoFanart is true and image exists', async () => {
      configModule.__setConfig({
        writeChannelPosters: false,
        writeVideoNfoFiles: true,
        writeVideoFanart: true,
      });
      fs.existsSync.mockImplementation((p) => p === jsonPath || p === imagePath);

      await loadModule();
      await settleAsync();

      expect(fs.copySync).toHaveBeenCalledWith(imagePath, fanartPath, { overwrite: true });
      expect(logger.info).toHaveBeenCalledWith(
        { fanartPath },
        '[Post-Process] Created video fanart file'
      );
    });

    it('does not create fanart file when writeVideoFanart is false', async () => {
      configModule.__setConfig({
        writeChannelPosters: false,
        writeVideoNfoFiles: true,
        writeVideoFanart: false,
      });
      fs.existsSync.mockImplementation((p) => p === jsonPath || p === imagePath);

      await loadModule();
      await settleAsync();

      const fanartCopied = fs.copySync.mock.calls.some(([, dest]) => dest === fanartPath);
      expect(fanartCopied).toBe(false);
    });

    it('does not create fanart file when writeVideoFanart is absent from config', async () => {
      configModule.__setConfig({
        writeChannelPosters: false,
        writeVideoNfoFiles: true,
      });
      fs.existsSync.mockImplementation((p) => p === jsonPath || p === imagePath);

      await loadModule();
      await settleAsync();

      const fanartCopied = fs.copySync.mock.calls.some(([, dest]) => dest === fanartPath);
      expect(fanartCopied).toBe(false);
    });

    it('skips fanart copy when image file does not exist', async () => {
      configModule.__setConfig({
        writeChannelPosters: false,
        writeVideoNfoFiles: true,
        writeVideoFanart: true,
      });
      // Only json exists, not the image
      fs.existsSync.mockImplementation((p) => p === jsonPath);

      await loadModule();
      await settleAsync();

      const fanartCopied = fs.copySync.mock.calls.some(([, dest]) => dest === fanartPath);
      expect(fanartCopied).toBe(false);
    });

    it('logs warning and does not exit when fanart copy throws', async () => {
      configModule.__setConfig({
        writeChannelPosters: false,
        writeVideoNfoFiles: true,
        writeVideoFanart: true,
      });
      fs.existsSync.mockImplementation((p) => p === jsonPath || p === imagePath);
      fs.copySync.mockImplementation((src, dest) => {
        if (dest === fanartPath) throw new Error('disk full');
      });

      await loadModule();
      await settleAsync();

      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ err: expect.any(Error) }),
        '[Post-Process] Error creating video fanart'
      );
      expect(process.exit).not.toHaveBeenCalled();
    });
  });

  describe('writeBackdropImages', () => {
    const imagePath = '/library/Channel/Video Title [abc123].jpg';
    const backdropPath = '/library/Channel/Video Title [abc123]-backdrop.jpg';
    const channelBannerCachePath = '/mock/images/channelbanner-channel123.jpg';
    const channelBackdropPath = '/library/Channel/backdrop.jpg';

    afterEach(() => {
      delete process.env.YOUTARR_SKIP_VIDEO_FOLDER;
    });

    it('creates video backdrop when writeBackdropImages is true and image exists', async () => {
      configModule.__setConfig({
        writeChannelPosters: false,
        writeVideoNfoFiles: true,
        writeBackdropImages: true,
      });
      fs.existsSync.mockImplementation((p) => p === jsonPath || p === imagePath);

      await loadModule();
      await settleAsync();

      expect(fs.copySync).toHaveBeenCalledWith(imagePath, backdropPath, { overwrite: true });
      expect(logger.info).toHaveBeenCalledWith(
        { backdropPath },
        '[Post-Process] Created video backdrop file'
      );
    });

    it('does not create video backdrop when writeBackdropImages is false', async () => {
      configModule.__setConfig({
        writeChannelPosters: false,
        writeVideoNfoFiles: true,
        writeBackdropImages: false,
      });
      fs.existsSync.mockImplementation((p) => p === jsonPath || p === imagePath);

      await loadModule();
      await settleAsync();

      const backdropCopied = fs.copySync.mock.calls.some(([, dest]) => dest === backdropPath);
      expect(backdropCopied).toBe(false);
    });

    it('does not create video backdrop when writeBackdropImages is absent from config', async () => {
      configModule.__setConfig({
        writeChannelPosters: false,
        writeVideoNfoFiles: true,
      });
      fs.existsSync.mockImplementation((p) => p === jsonPath || p === imagePath);

      await loadModule();
      await settleAsync();

      const backdropCopied = fs.copySync.mock.calls.some(([, dest]) => dest === backdropPath);
      expect(backdropCopied).toBe(false);
    });

    it('copies the cached channel banner to channel backdrop.jpg', async () => {
      // Flat layout: the video sits directly in the channel folder
      process.env.YOUTARR_SKIP_VIDEO_FOLDER = 'true';
      configModule.__setConfig({
        writeChannelPosters: false,
        writeVideoNfoFiles: true,
        writeBackdropImages: true,
      });
      fs.existsSync.mockImplementation((p) => p === jsonPath || p === channelBannerCachePath);

      await loadModule();
      await settleAsync();

      expect(fs.copySync).toHaveBeenCalledWith(channelBannerCachePath, channelBackdropPath, { overwrite: true });
    });

    it('skips channel backdrop when the banner cache is missing', async () => {
      process.env.YOUTARR_SKIP_VIDEO_FOLDER = 'true';
      configModule.__setConfig({
        writeChannelPosters: false,
        writeVideoNfoFiles: true,
        writeBackdropImages: true,
      });
      fs.existsSync.mockImplementation((p) => p === jsonPath);

      await loadModule();
      await settleAsync();

      const channelBackdropCopied = fs.copySync.mock.calls.some(([, dest]) => dest === channelBackdropPath);
      expect(channelBackdropCopied).toBe(false);
    });

    it('skips channel backdrop when backdrop.jpg already exists', async () => {
      process.env.YOUTARR_SKIP_VIDEO_FOLDER = 'true';
      configModule.__setConfig({
        writeChannelPosters: false,
        writeVideoNfoFiles: true,
        writeBackdropImages: true,
      });
      fs.existsSync.mockImplementation((p) =>
        p === jsonPath || p === channelBannerCachePath || p === channelBackdropPath
      );

      await loadModule();
      await settleAsync();

      const channelBackdropCopied = fs.copySync.mock.calls.some(([, dest]) => dest === channelBackdropPath);
      expect(channelBackdropCopied).toBe(false);
    });
  });

  describe('per-video structure mode (YOUTARR_STRUCTURE_PER_VIDEO)', () => {
    const { moveWithRetries } = require('../filesystem');
    const tempVideoPath = '/tmp/youtarr-downloads/Channel/Video Title - abc123/Video Title [abc123].mp4';
    const tempJsonPath = '/tmp/youtarr-downloads/Channel/Video Title - abc123/Video Title [abc123].info.json';
    const trackedChannel = {
      id: 1,
      enabled: true,
      sub_folder: null,
      default_rating: null,
      title: 'Channel',
      uploader: 'Channel',
      folder_name: 'Channel',
    };

    beforeEach(() => {
      process.env.YOUTARR_STRUCTURE_PER_VIDEO = 'true';
      delete process.env.YOUTARR_SKIP_VIDEO_FOLDER; // incoming temp layout: nested
      process.argv = ['node', 'script', tempVideoPath];
      tempPathManager.isTempPath.mockReturnValue(true);
      tempPathManager.convertTempToFinal.mockImplementation((p) =>
        p.replace('/tmp/youtarr-downloads', '/library')
      );
      // The script needs the .info.json to exist in the temp video dir, and the
      // post-move existence check probes the final path.
      fs.existsSync.mockImplementation((p) => p === tempJsonPath || p.startsWith('/library/'));
      fs.readdir.mockResolvedValue(['Video Title [abc123].mp4', 'Video Title [abc123].jpg']);
    });

    afterEach(() => {
      delete process.env.YOUTARR_STRUCTURE_PER_VIDEO;
      delete process.env.YOUTARR_SKIP_VIDEO_FOLDER_OVERRIDE;
    });

    it('keeps the video subfolder when the channel chose skip_video_folder=false', async () => {
      Channel.findOne.mockResolvedValue({ ...trackedChannel, skip_video_folder: false });

      await loadModule();
      await settleAsync();

      expect(moveWithRetries).toHaveBeenCalledWith(
        '/tmp/youtarr-downloads/Channel/Video Title - abc123',
        '/library/Channel/Video Title - abc123',
        expect.any(Object)
      );
    });

    it('hoists files flat into the channel folder when the channel chose skip_video_folder=true', async () => {
      Channel.findOne.mockResolvedValue({ ...trackedChannel, skip_video_folder: true });

      await loadModule();
      await settleAsync();

      expect(moveWithRetries).toHaveBeenCalledWith(
        tempVideoPath,
        '/library/Channel/Video Title [abc123].mp4',
        expect.any(Object)
      );
      expect(moveWithRetries).toHaveBeenCalledWith(
        '/tmp/youtarr-downloads/Channel/Video Title - abc123/Video Title [abc123].jpg',
        '/library/Channel/Video Title [abc123].jpg',
        expect.any(Object)
      );
    });

    it('flat move leaves files of a video whose title mentions this video\'s ID', async () => {
      Channel.findOne.mockResolvedValue({ ...trackedChannel, skip_video_folder: true });
      fs.readdir.mockResolvedValue([
        'Video Title [abc123].mp4',
        'Reference [abc123] [zzz999].mp4',
        'talk - abc123 rant [yyy888].mp4',
      ]);

      await loadModule();
      await settleAsync();

      const movedFiles = moveWithRetries.mock.calls.map(([src]) => src.split('/').pop());
      expect(movedFiles).toEqual(['Video Title [abc123].mp4']);
    });

    it('explicit structure override beats the channel setting', async () => {
      process.env.YOUTARR_SKIP_VIDEO_FOLDER_OVERRIDE = 'true';
      Channel.findOne.mockResolvedValue({ ...trackedChannel, skip_video_folder: false });

      await loadModule();
      await settleAsync();

      expect(moveWithRetries).toHaveBeenCalledWith(
        tempVideoPath,
        '/library/Channel/Video Title [abc123].mp4',
        expect.any(Object)
      );
    });

    it('untracked channel falls through to the global default', async () => {
      configModule.__setConfig({
        writeChannelPosters: false,
        writeVideoNfoFiles: true,
        ffmpegPath: '/usr/bin/ffmpeg',
        defaultSkipVideoFolder: true,
      });
      Channel.findOne.mockResolvedValue(null);

      await loadModule();
      await settleAsync();

      expect(moveWithRetries).toHaveBeenCalledWith(
        tempVideoPath,
        '/library/Channel/Video Title [abc123].mp4',
        expect.any(Object)
      );
    });

    it('fixed mode ignores the channel setting (regression guard)', async () => {
      delete process.env.YOUTARR_STRUCTURE_PER_VIDEO;
      Channel.findOne.mockResolvedValue({ ...trackedChannel, skip_video_folder: true });

      await loadModule();
      await settleAsync();

      // Incoming nested + fixed mode: whole-directory move, channel setting not consulted.
      expect(moveWithRetries).toHaveBeenCalledWith(
        '/tmp/youtarr-downloads/Channel/Video Title - abc123',
        '/library/Channel/Video Title - abc123',
        expect.any(Object)
      );
    });
  });

  describe('per-channel additional_tags merge', () => {
    const customChannel = {
      id: 1,
      sub_folder: null,
      uploader: 'Channel',
      folder_name: 'Channel',
      default_rating: null,
      enabled: true,
    };

    beforeEach(() => {
      // Channel lookup must resolve via the info.json channel_id, not an owner env
      delete process.env.YOUTARR_OWNER_CHANNEL_ID;
      delete process.env.YOUTARR_OWNER_CHANNEL_MAP;
    });

    it('prepends enabled channel custom tags before YouTube tags in AtomicParsley keywords', async () => {
      Channel.findOne.mockResolvedValue({ ...customChannel, additional_tags: 'Custom One|Custom Two' });

      await loadModule();
      await settleAsync();

      expect(childProcess.spawnSync).toHaveBeenCalledWith(
        '/usr/bin/AtomicParsley',
        expect.arrayContaining(['--keyword', 'Custom One;Custom Two;tag1;tag2']),
        expect.any(Object)
      );
    });

    it('drops YouTube tags that duplicate a custom tag, case-insensitively', async () => {
      Channel.findOne.mockResolvedValue({ ...customChannel, additional_tags: 'Minecraft' });
      fs.readFileSync.mockReturnValue(JSON.stringify({
        id: 'abc123',
        upload_date: '20240131',
        title: 'Video Title',
        uploader: 'Channel',
        channel_id: 'channel123',
        tags: ['minecraft', 'tag2']
      }));

      await loadModule();
      await settleAsync();

      expect(childProcess.spawnSync).toHaveBeenCalledWith(
        '/usr/bin/AtomicParsley',
        expect.arrayContaining(['--keyword', 'Minecraft;tag2']),
        expect.any(Object)
      );
    });

    it('trims whitespace and drops empty segments from additional_tags', async () => {
      Channel.findOne.mockResolvedValue({ ...customChannel, additional_tags: '  Foo | | Bar  ' });

      await loadModule();
      await settleAsync();

      expect(childProcess.spawnSync).toHaveBeenCalledWith(
        '/usr/bin/AtomicParsley',
        expect.arrayContaining(['--keyword', 'Foo;Bar;tag1;tag2']),
        expect.any(Object)
      );
    });

    it('leaves tags unchanged when additional_tags has no usable segments', async () => {
      Channel.findOne.mockResolvedValue({ ...customChannel, additional_tags: ' | ' });

      await loadModule();
      await settleAsync();

      expect(childProcess.spawnSync).toHaveBeenCalledWith(
        '/usr/bin/AtomicParsley',
        expect.arrayContaining(['--keyword', 'tag1;tag2']),
        expect.any(Object)
      );
    });

    it('does not merge custom tags for a disabled channel', async () => {
      Channel.findOne.mockResolvedValue({ ...customChannel, enabled: false, additional_tags: 'Custom One' });

      await loadModule();
      await settleAsync();

      expect(childProcess.spawnSync).toHaveBeenCalledWith(
        '/usr/bin/AtomicParsley',
        expect.arrayContaining(['--keyword', 'tag1;tag2']),
        expect.any(Object)
      );
    });

    it('does not merge custom tags when the channel is not tracked', async () => {
      Channel.findOne.mockResolvedValue(null);

      await loadModule();
      await settleAsync();

      expect(childProcess.spawnSync).toHaveBeenCalledWith(
        '/usr/bin/AtomicParsley',
        expect.arrayContaining(['--keyword', 'tag1;tag2']),
        expect.any(Object)
      );
    });

    it('uses custom tags as the full tag list when the video has no YouTube tags', async () => {
      Channel.findOne.mockResolvedValue({ ...customChannel, additional_tags: 'Custom One|Custom Two' });
      fs.readFileSync.mockReturnValue(JSON.stringify({
        id: 'abc123',
        upload_date: '20240131',
        title: 'Video Title',
        uploader: 'Channel',
        channel_id: 'channel123'
      }));

      await loadModule();
      await settleAsync();

      expect(childProcess.spawnSync).toHaveBeenCalledWith(
        '/usr/bin/AtomicParsley',
        expect.arrayContaining(['--keyword', 'Custom One;Custom Two']),
        expect.any(Object)
      );
    });

    it('passes the merged tags (custom tags first) to the NFO writer', async () => {
      Channel.findOne.mockResolvedValue({ ...customChannel, additional_tags: 'Custom One|Custom Two' });

      await loadModule();
      await settleAsync();

      expect(nfoGenerator.writeVideoNfoFile).toHaveBeenCalledWith(
        videoPath,
        expect.objectContaining({ tags: ['Custom One', 'Custom Two', 'tag1', 'tag2'] })
      );
    });
  });

  describe('folder layouts and TV episodes', () => {
    const tempVideoDir = '/tmp/youtarr-downloads/Channel/Video Title [abc123]';
    const tempVideoPath = `${tempVideoDir}/Video Title [abc123].mp4`;
    const tempJsonPath = `${tempVideoDir}/Video Title [abc123].info.json`;
    const savedInfo = () => fs.writeFileSync.mock.calls
      .filter(([target]) => target === '/mock/jobs/info/abc123.info.json')
      .map(([, content]) => JSON.parse(content))
      .pop();

    beforeEach(() => {
      process.argv = ['node', 'script', tempVideoPath];
      tempPathManager.isTempPath.mockReturnValue(true);
      tempPathManager.convertTempToFinal.mockImplementation((p) => p.replace('/tmp/youtarr-downloads', '/library'));
    });

    afterEach(() => {
      delete process.env.YOUTARR_OWNER_CHANNEL_ID;
    });

    describe('loading the folder layouts', () => {
      beforeEach(() => {
        Channel.findOne.mockResolvedValue({
          id: 1, channel_id: 'channel123', sub_folder: 'Entertainment', title: 'Channel', uploader: 'Channel', folder_name: 'Channel', enabled: true
        });
        fs.existsSync.mockImplementation((p) => p === tempJsonPath || p.includes('/library/__Entertainment/Channel'));
      });

      it('waits for the folder layouts before routing the video', async () => {
        let finishLoad;
        mockLibraryLayouts.load.mockReturnValue(new Promise((resolve) => { finishLoad = resolve; }));

        await loadModule();
        await settleAsync();

        expect(mockLibraryLayouts.load).toHaveBeenCalled();
        expect(mockRouting.resolveDestination).not.toHaveBeenCalled();

        finishLoad(true);
        await settleAsync();

        expect(mockRouting.resolveDestination).toHaveBeenCalled();
        expect(mockLibraryLayouts.load.mock.invocationCallOrder[0])
          .toBeLessThan(mockRouting.resolveDestination.mock.invocationCallOrder[0]);
      });

      it('loads the folder layouts once when the first load succeeds', async () => {
        await loadModule();
        await settleAsync();

        expect(mockLibraryLayouts.load).toHaveBeenCalledTimes(1);
        expect(mockRouting.resolveDestination).toHaveBeenCalled();
      });

      it('tries the load twice, then logs an error once and saves the video by its folder settings', async () => {
        mockLibraryLayouts.load.mockResolvedValue(false);

        await loadModule();
        await settleAsync();

        expect(mockLibraryLayouts.load).toHaveBeenCalledTimes(2);
        const layoutErrors = logger.error.mock.calls.filter(
          ([message]) => message === '[Post-Process] Could not load folder layouts; saving this video by its folder settings'
        );
        expect(layoutErrors).toHaveLength(1);
        expect(mockRouting.resolveDestination).toHaveBeenCalled();
        expect(fs.move).toHaveBeenCalledWith(
          tempVideoDir,
          expect.stringContaining('/library/__Entertainment/Channel/Video Title [abc123]')
        );
        expect(JobVideoDownload.update).toHaveBeenCalledWith(
          { status: 'completed', file_path: expect.stringContaining('/library/__Entertainment/Channel/Video Title [abc123]') },
          expect.any(Object)
        );
      });
    });

    describe('the duplicate record of a downloaded video', () => {
      beforeEach(() => {
        fs.existsSync.mockImplementation((p) => p === tempJsonPath || p.startsWith('/library/Channel'));
        mockEpisodeConflicts.noteDownloaded.mockResolvedValue();
      });

      afterEach(() => {
        mockLibraryLayouts.hasTvFolders.mockReturnValue(false);
      });

      it('notes the download before routing when a TV shows folder exists', async () => {
        mockLibraryLayouts.hasTvFolders.mockReturnValue(true);

        await loadModule();
        await settleAsync();

        expect(mockEpisodeConflicts.noteDownloaded).toHaveBeenCalledTimes(1);
        expect(mockEpisodeConflicts.noteDownloaded).toHaveBeenCalledWith('abc123');
        expect(mockEpisodeConflicts.noteDownloaded.mock.invocationCallOrder[0])
          .toBeLessThan(mockRouting.resolveDestination.mock.invocationCallOrder[0]);
      });

      it('makes no call about it without a TV shows folder', async () => {
        mockLibraryLayouts.hasTvFolders.mockReturnValue(false);

        await loadModule();
        await settleAsync();

        expect(mockRouting.resolveDestination).toHaveBeenCalled();
        expect(mockEpisodeConflicts.noteDownloaded).not.toHaveBeenCalled();
      });

      it('still saves the video, and logs the error, when the record cannot be updated', async () => {
        const failure = new Error('db down');
        mockLibraryLayouts.hasTvFolders.mockReturnValue(true);
        mockEpisodeConflicts.noteDownloaded.mockRejectedValue(failure);

        await loadModule();
        await settleAsync();

        expect(logger.warn).toHaveBeenCalledWith({ err: failure, id: 'abc123' }, expect.any(String));
        expect(JobVideoDownload.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'completed' }), expect.any(Object));
        expect(process.exit).not.toHaveBeenCalled();
      });

      it('still saves a TV channel\'s video as a regular video in the folder chosen in the download dialog', async () => {
        process.env.YOUTARR_SUBFOLDER_OVERRIDE = 'Kids';
        mockLibraryLayouts.hasTvFolders.mockReturnValue(true);
        mockLibraryLayouts.tvFolderName.mockImplementation((name) => (name === 'TV Shows' ? 'TV Shows' : null));
        Channel.findOne.mockResolvedValue({
          id: 1, channel_id: 'channel123', sub_folder: 'TV Shows', title: 'Channel', uploader: 'Channel', folder_name: 'Channel', enabled: true
        });
        fs.existsSync.mockImplementation((p) => p === tempJsonPath || p.includes('/library/__Kids/Channel'));

        try {
          await loadModule();
          await settleAsync();
        } finally {
          delete process.env.YOUTARR_SUBFOLDER_OVERRIDE;
        }

        expect(mockEpisodeConflicts.noteDownloaded).toHaveBeenCalledWith('abc123');
        expect(mockEpisodePlacement.planEpisode).not.toHaveBeenCalled();
        expect(fs.move).toHaveBeenCalledWith(tempVideoDir, '/library/__Kids/Channel/Video Title [abc123]');
      });
    });

    it('gives routing the channel row even when the channel is not enabled', async () => {
      const disabledChannel = {
        id: 1, channel_id: 'channel123', sub_folder: 'Kids', title: 'Channel', uploader: 'Channel', folder_name: 'Channel', enabled: false
      };
      Channel.findOne.mockResolvedValue(disabledChannel);
      fs.existsSync.mockImplementation((p) => p === tempJsonPath || p.startsWith('/library/Channel'));

      await loadModule();
      await settleAsync();

      expect(mockRouting.resolveDestination).toHaveBeenCalledWith({
        hardOverride: null,
        channelRecord: disabledChannel,
        softFallback: null,
        globalDefault: null,
      });
    });

    describe('a Videos answer that replaces an unavailable folder choice', () => {
      it('warns and saves the video to the default folder routing returned', async () => {
        mockRouting.resolveDestination.mockReturnValue({ layout: 'videos', subfolder: 'Videos', redirectedFrom: 'main-folder' });
        fs.existsSync.mockImplementation((p) => p === tempJsonPath || p.includes('/library/__Videos/Channel'));

        await loadModule();
        await settleAsync();

        expect(logger.warn).toHaveBeenCalledWith(
          expect.objectContaining({ id: 'abc123', redirectedFrom: 'main-folder', subfolder: 'Videos' }),
          '[Post-Process] This folder choice is not available; saving to the default folder instead'
        );
        expect(fs.move).toHaveBeenCalledWith(tempVideoDir, '/library/__Videos/Channel/Video Title [abc123]');
      });

      it('warns and saves the video to the main folder when routing returned no folder', async () => {
        mockRouting.resolveDestination.mockReturnValue({ layout: 'videos', subfolder: null, redirectedFrom: 'main-folder' });
        fs.existsSync.mockImplementation((p) => p === tempJsonPath || p.startsWith('/library/Channel'));

        await loadModule();
        await settleAsync();

        expect(logger.warn).toHaveBeenCalledWith(
          expect.objectContaining({ id: 'abc123', redirectedFrom: 'main-folder', subfolder: null }),
          '[Post-Process] This folder choice is not available; saving to the main folder instead'
        );
        expect(fs.move).toHaveBeenCalledWith(tempVideoDir, '/library/Channel/Video Title [abc123]');
      });

      it('does not warn when routing kept the folder choice', async () => {
        fs.existsSync.mockImplementation((p) => p === tempJsonPath || p.startsWith('/library/Channel'));

        await loadModule();
        await settleAsync();

        expect(mockRouting.resolveDestination).toHaveBeenCalled();
        expect(fs.move).toHaveBeenCalledWith(tempVideoDir, '/library/Channel/Video Title [abc123]');
        expect(logger.warn).not.toHaveBeenCalledWith(
          expect.anything(),
          expect.stringContaining('This folder choice is not available')
        );
      });
    });

    describe('a TV answer', () => {
      const stem = 'S2024E01310000 - Video Title [abc123]';
      const showDir = '/library/__TV Shows/Owner';
      const seasonDir = `${showDir}/Season 2024`;
      const episodePath = `${seasonDir}/${stem}.mp4`;
      const ownerRecord = {
        id: 1,
        channel_id: 'UCowner',
        sub_folder: 'TV Shows',
        title: 'Owner Title',
        uploader: 'Owner',
        folder_name: 'Owner',
        default_rating: null,
        enabled: true,
        description: 'About the owner',
      };
      const placement = {
        show: { id: 5, channel_id: 'UCowner', name: 'Owner Show', folder_name: 'Owner', library_folder: 'TV Shows', external_key: 'UCowner' },
        assignment: { season: 2024, episode: 1310000, dateNumbered: true, episodeTitle: 'Video Title', fileStem: stem },
        showDir,
        seasonDir,
        stem,
      };
      const argAfter = (args, flag) => args[args.indexOf(flag) + 1];
      const stdoutThatFlushes = () => jest.spyOn(process.stdout, 'write').mockImplementation((chunk, done) => {
        if (typeof done === 'function') done();
        return true;
      });

      beforeEach(() => {
        // The owner is not the uploader (channel123 in the info.json).
        process.env.YOUTARR_OWNER_CHANNEL_ID = 'UCowner';
        Channel.findOne.mockResolvedValue({ ...ownerRecord });
        mockRouting.resolveDestination.mockReturnValue({ layout: 'tv', libraryFolder: 'TV Shows' });
        mockEpisodePlacement.planEpisode.mockResolvedValue(placement);
        fs.existsSync.mockImplementation((p) => p === tempJsonPath || p === episodePath);
        fs.readdir.mockResolvedValue(['Video Title [abc123].mp4', 'Video Title [abc123].jpg']);
      });

      it('plans the episode for the owner channel in the TV folder routing returned', async () => {
        await loadModule();
        await settleAsync();

        expect(mockEpisodePlacement.planEpisode).toHaveBeenCalledWith({
          youtubeId: 'abc123',
          info: expect.objectContaining({ id: 'abc123' }),
          channelId: 'UCowner',
          channelRecord: expect.objectContaining({ channel_id: 'UCowner' }),
          libraryFolder: 'TV Shows',
          uploaderFolderName: 'Channel',
        });
      });

      it('places the video as an episode when the folder layouts load on the second try', async () => {
        // The real routing, over a cache the second load fills.
        mockRouting.resolveDestination.mockImplementation((inputs) => actualRouting.resolveDestination(inputs));
        mockLibraryLayouts.load
          .mockResolvedValueOnce(false)
          .mockImplementationOnce(async () => {
            mockLibraryLayouts.tvFolderName.mockImplementation((name) => (name === 'TV Shows' ? 'TV Shows' : null));
            return true;
          });

        await loadModule();
        await settleAsync();

        expect(mockLibraryLayouts.load).toHaveBeenCalledTimes(2);
        expect(mockLibraryLayouts.load.mock.invocationCallOrder[1])
          .toBeLessThan(mockRouting.resolveDestination.mock.invocationCallOrder[0]);
        expect(logger.error).not.toHaveBeenCalledWith(
          '[Post-Process] Could not load folder layouts; saving this video by its folder settings'
        );
        expect(mockEpisodePlacement.planEpisode).toHaveBeenCalledWith(expect.objectContaining({ libraryFolder: 'TV Shows' }));
        expect(mockEpisodePlacement.moveEpisodeFiles).toHaveBeenCalledWith({
          sourceDir: tempVideoDir, youtubeId: 'abc123', seasonDir, stem,
          mediaFile: 'Video Title [abc123].mp4', videoFile: 'Video Title [abc123].mp4',
        });
        expect(fs.move).not.toHaveBeenCalled();
      });

      it('writes no movie NFO', async () => {
        await loadModule();
        await settleAsync();

        expect(nfoGenerator.writeVideoNfoFile).not.toHaveBeenCalled();
      });

      it('tags the file as a TV episode without the channel prefix or season atoms', async () => {
        await loadModule();
        await settleAsync();

        const args = getAtomicParsleyArgs(tempVideoPath);
        expect(argAfter(args, '--title')).toBe('Video Title');
        expect(argAfter(args, '--TVShowName')).toBe('Owner Show');
        expect(argAfter(args, '--TVEpisode')).toBe('abc123');
        expect(argAfter(args, '--stik')).toBe('TV Show');
        expect(args).not.toContain('--TVSeasonNum');
        expect(args).not.toContain('--TVEpisodeNum');
      });

      it('asks about the show folder before creating anything in it', async () => {
        await loadModule();
        await settleAsync();

        expect(mockLibraryRootCheck.channelFolderCreationBlock).toHaveBeenCalledWith('/library', showDir, mockVideo);
        expect(mockLibraryRootCheck.channelFolderCreationBlock.mock.invocationCallOrder[0])
          .toBeLessThan(mockEpisodePlacement.moveEpisodeFiles.mock.invocationCallOrder[0]);
      });

      it('moves the files into the season folder under the episode stem', async () => {
        await loadModule();
        await settleAsync();

        expect(mockEpisodePlacement.moveEpisodeFiles).toHaveBeenCalledWith({
          sourceDir: tempVideoDir, youtubeId: 'abc123', seasonDir, stem,
          mediaFile: 'Video Title [abc123].mp4', videoFile: 'Video Title [abc123].mp4',
        });
        expect(fs.move).not.toHaveBeenCalled();
        expect(process.exit).not.toHaveBeenCalled();
      });

      it('records the episode path as the final file path', async () => {
        await loadModule();
        await settleAsync();

        expect(fs.writeFileSync).toHaveBeenCalledWith(
          tempJsonPath,
          expect.stringContaining(`"_actual_filepath": "${episodePath}"`)
        );
        expect(savedInfo()._actual_filepath).toBe(episodePath);
        expect(JobVideoDownload.update).toHaveBeenCalledWith(
          { status: 'completed', file_path: episodePath },
          expect.any(Object)
        );
      });

      it('writes the episode NFO files after the move, with the channel description as the show plot', async () => {
        await loadModule();
        await settleAsync();

        expect(mockEpisodePlacement.writeEpisodeMetadata).toHaveBeenCalledWith({
          placement,
          info: expect.objectContaining({ id: 'abc123' }),
          showPlot: 'About the owner',
        });
        expect(mockEpisodePlacement.moveEpisodeFiles.mock.invocationCallOrder[0])
          .toBeLessThan(mockEpisodePlacement.writeEpisodeMetadata.mock.invocationCallOrder[0]);
      });

      it('writes the episode NFO files even when video NFO files are off', async () => {
        configModule.__setConfig({ writeChannelPosters: false, writeVideoNfoFiles: false });

        await loadModule();
        await settleAsync();

        expect(mockEpisodePlacement.writeEpisodeMetadata).toHaveBeenCalled();
        expect(nfoGenerator.writeVideoNfoFile).not.toHaveBeenCalled();
      });

      it('copies the show owner\'s poster into the show folder, not the uploader\'s', async () => {
        configModule.__setConfig({ writeChannelPosters: true, writeVideoNfoFiles: true });
        const ownerThumb = '/mock/images/channelthumb-UCowner.jpg';
        const uploaderThumb = '/mock/images/channelthumb-channel123.jpg';
        fs.existsSync.mockImplementation((p) => [tempJsonPath, episodePath, ownerThumb, uploaderThumb].includes(p));

        await loadModule();
        await settleAsync();

        expect(fs.copySync).toHaveBeenCalledWith(ownerThumb, `${showDir}/poster.jpg`, { overwrite: true });
        expect(fs.copySync).not.toHaveBeenCalledWith(uploaderThumb, expect.anything(), expect.anything());
        expect(mockShowPoster.ensureShowPoster).not.toHaveBeenCalled();
      });

      describe('in a title show', () => {
        const titlePlacement = { ...placement, show: { ...placement.show, kind: 'title' } };
        const ownerThumb = '/mock/images/channelthumb-UCowner.jpg';

        beforeEach(() => {
          configModule.__setConfig({ writeChannelPosters: true, writeVideoNfoFiles: true });
          mockEpisodePlacement.planEpisode.mockResolvedValue(titlePlacement);
          fs.existsSync.mockImplementation((p) => [tempJsonPath, episodePath, ownerThumb].includes(p));
        });

        it('gives the show its own poster, counting this download, instead of the channel\'s picture', async () => {
          await loadModule();
          await settleAsync();

          expect(mockShowPoster.ensureShowPoster).toHaveBeenCalledWith(titlePlacement.show, {
            showFolderPath: showDir,
            download: { youtubeId: 'abc123', filePath: episodePath, uploadDate: '20240131' },
          });
          expect(fs.copySync).not.toHaveBeenCalledWith(ownerThumb, `${showDir}/poster.jpg`, expect.anything());
        });

        it('finishes the download when the show poster rejects', async () => {
          mockShowPoster.ensureShowPoster.mockRejectedValueOnce(new Error('unexpected'));

          await loadModule();
          await settleAsync();

          expect(process.exit).not.toHaveBeenCalled();
          expect(JobVideoDownload.update).toHaveBeenCalledWith(
            { status: 'completed', file_path: episodePath },
            expect.any(Object)
          );
          expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ id: 'abc123' }), expect.any(String));
        });

        it('asks for no poster while channel posters are turned off', async () => {
          configModule.__setConfig({ writeChannelPosters: false, writeVideoNfoFiles: true });

          await loadModule();
          await settleAsync();

          expect(mockShowPoster.ensureShowPoster).not.toHaveBeenCalled();
        });

        it('still copies the channel banner as the show backdrop', async () => {
          configModule.__setConfig({ writeChannelPosters: true, writeBackdropImages: true });
          const ownerBanner = '/mock/images/channelbanner-UCowner.jpg';
          fs.existsSync.mockImplementation((p) => [tempJsonPath, episodePath, ownerThumb, ownerBanner].includes(p));

          await loadModule();
          await settleAsync();

          expect(fs.copySync).toHaveBeenCalledWith(ownerBanner, `${showDir}/backdrop.jpg`, expect.anything());
        });
      });

      it('refuses the move and reports it when the show folder looks unmounted', async () => {
        mockLibraryRootCheck.channelFolderCreationBlock.mockResolvedValue({
          ok: false, reason: 'subfolder-missing', path: '/library/__TV Shows', message: 'The TV Shows folder is missing.'
        });
        const stdoutSpy = stdoutThatFlushes();

        try {
          await loadModule();
          await settleAsync();

          expect(stdoutSpy).toHaveBeenCalledWith('[Youtarr:destinationUnavailable] abc123\n', expect.any(Function));
        } finally {
          stdoutSpy.mockRestore();
        }

        expect(logger.error).toHaveBeenCalledWith(
          expect.objectContaining({ reason: 'subfolder-missing', storageFolder: '/library/__TV Shows', src: tempVideoDir, dest: seasonDir }),
          '[Post-Process] The destination folder looks unmounted; not moving this video into it'
        );
        expect(process.exit).toHaveBeenCalledWith(1);
        expect(mockEpisodePlacement.moveEpisodeFiles).not.toHaveBeenCalled();
        expect(mockVideoPersistence.persistDownloadedVideoForJob).not.toHaveBeenCalled();
      });

      it('fails the video rather than saving it as a regular video when it cannot be placed', async () => {
        mockEpisodePlacement.planEpisode.mockRejectedValue(new Error('db down'));

        await loadModule();
        await settleAsync();

        expect(logger.error).toHaveBeenCalledWith(
          expect.objectContaining({ id: 'abc123' }),
          '[Post-Process] Could not place the video as a TV episode'
        );
        expect(process.exit).toHaveBeenCalledWith(1);
        expect(mockEpisodePlacement.moveEpisodeFiles).not.toHaveBeenCalled();
        expect(fs.move).not.toHaveBeenCalled();
      });

      it('fails the video when its files cannot be moved, and never records it as saved', async () => {
        mockEpisodePlacement.moveEpisodeFiles.mockRejectedValue(new Error('EACCES'));
        mockVideoPersistence.persistDownloadedVideoForJob.mockResolvedValue({ id: 7 });
        const stdoutSpy = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);

        try {
          await loadModule();
          await settleAsync();

          expect(stdoutSpy).not.toHaveBeenCalledWith(expect.stringContaining('[Youtarr:videoPersisted]'));
        } finally {
          stdoutSpy.mockRestore();
        }

        expect(logger.error).toHaveBeenCalledWith(
          expect.objectContaining({ src: tempVideoDir, dest: seasonDir }),
          '[Post-Process] ERROR moving episode files'
        );
        expect(process.exit).toHaveBeenCalledWith(1);
        expect(mockVideoPersistence.persistDownloadedVideoForJob).not.toHaveBeenCalled();
        expect(JobVideoDownload.update).not.toHaveBeenCalled();
      });

      it('fails the video when the episode file is missing after the move, and never records it as saved', async () => {
        fs.existsSync.mockImplementation((p) => p === tempJsonPath);
        mockVideoPersistence.persistDownloadedVideoForJob.mockResolvedValue({ id: 7 });
        const stdoutSpy = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);

        try {
          await loadModule();
          await settleAsync();

          expect(stdoutSpy).not.toHaveBeenCalledWith(expect.stringContaining('[Youtarr:videoPersisted]'));
        } finally {
          stdoutSpy.mockRestore();
        }

        expect(logger.error).toHaveBeenCalledWith(
          { finalVideoPath: episodePath },
          '[Post-Process] Final episode file doesn\'t exist after move'
        );
        expect(process.exit).toHaveBeenCalledWith(1);
        expect(mockVideoPersistence.persistDownloadedVideoForJob).not.toHaveBeenCalled();
        expect(JobVideoDownload.update).not.toHaveBeenCalled();
      });

      describe('MP3 output that reaches a TV folder', () => {
        const audioPath = `${tempVideoDir}/Video Title [abc123].mp3`;
        const companionVideoPath = `${tempVideoDir}/Video Title [abc123].mp4`;
        const episodeAudioPath = `${seasonDir}/${stem}.mp3`;

        beforeEach(() => {
          process.argv = ['node', 'script', audioPath];
        });

        it('places an MP3-only download under the episode stem and warns that it has no video', async () => {
          fs.existsSync.mockImplementation((p) => p === tempJsonPath || p === episodeAudioPath);

          await loadModule();
          await settleAsync();

          expect(mockEpisodePlacement.moveEpisodeFiles).toHaveBeenCalledWith(
            expect.objectContaining({ mediaFile: 'Video Title [abc123].mp3', videoFile: null })
          );
          expect(savedInfo()._actual_audio_filepath).toBe(episodeAudioPath);
          expect(logger.warn).toHaveBeenCalledWith(
            expect.objectContaining({ id: 'abc123', seasonDir }),
            '[Post-Process] MP3-only download saved as a TV episode; media servers show no video for it'
          );
        });

        it('places the MP4 of a Video + MP3 download as the episode, tagged as one, without the MP3 warning', async () => {
          fs.existsSync.mockImplementation((p) => [tempJsonPath, companionVideoPath, episodeAudioPath].includes(p));

          await loadModule();
          await settleAsync();

          expect(mockEpisodePlacement.moveEpisodeFiles).toHaveBeenCalledWith(
            expect.objectContaining({ mediaFile: 'Video Title [abc123].mp3', videoFile: 'Video Title [abc123].mp4' })
          );
          expect(savedInfo()._actual_video_filepath).toBe(episodePath);
          expect(argAfter(getAtomicParsleyArgs(companionVideoPath), '--stik')).toBe('TV Show');
          expect(logger.warn).not.toHaveBeenCalledWith(expect.anything(), expect.stringContaining('MP3-only'));
        });
      });
    });
  });
});
