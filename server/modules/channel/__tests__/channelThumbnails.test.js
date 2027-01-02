/* eslint-env jest */

const realHttps = require('https');
const mockFactories = require('./mockFactories');

jest.mock('fs');
jest.mock('child_process');
jest.mock('../../../logger');
jest.mock('../../configModule', () => mockFactories.mockConfigModule());
jest.mock('../../filesystem', () => mockFactories.mockFilesystem());
jest.mock('../../tvShows/channelFolders', () => ({
  channelTvFolder: jest.fn().mockReturnValue(null),
  showDirectory: jest.fn(),
}));
jest.mock('../../tvShows/showStore', () => ({ findChannelShow: jest.fn() }));

describe('channelThumbnails', () => {
  let channelThumbnails;
  let fs;
  let logger;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.resetModules();

    fs = require('fs');
    fs.readFileSync = jest.fn().mockReturnValue('');
    fs.writeFileSync = jest.fn();
    fs.existsSync = jest.fn().mockReturnValue(false);
    fs.copySync = jest.fn();
    fs.createWriteStream = jest.fn().mockReturnValue({
      on: jest.fn(),
      write: jest.fn(),
      end: jest.fn()
    });
    fs.promises = {
      readFile: jest.fn(),
      writeFile: jest.fn(),
      unlink: jest.fn(),
      rename: jest.fn()
    };

    logger = require('../../../logger');

    channelThumbnails = require('../channelThumbnails');
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('resizeChannelThumbnail', () => {
    let childProcess;

    beforeEach(() => {
      childProcess = require('child_process');
      childProcess.execFile.mockImplementation((file, args, callback) => callback(null, '', ''));
      fs.promises.rename.mockResolvedValue();
    });

    test('passes image paths to ffmpeg as separate arguments without a shell', async () => {
      await channelThumbnails.resizeChannelThumbnail('UC$(id)"x');

      expect(childProcess.execFile).toHaveBeenCalledWith(
        '/usr/bin/ffmpeg',
        [
          '-loglevel', 'error', '-y',
          '-i', '/path/to/images/channelthumb-UC$(id)"x.jpg',
          '-vf', expect.any(String),
          '-q:v', '2',
          '/path/to/images/channelthumb-UC$(id)"x-small.jpg',
        ],
        expect.any(Function)
      );
    });

    test('caps the longest side at 512 px without upscaling or changing the aspect ratio', async () => {
      await channelThumbnails.resizeChannelThumbnail('UC123');

      const ffmpegArgs = childProcess.execFile.mock.calls[0][1];
      expect(ffmpegArgs[ffmpegArgs.indexOf('-vf') + 1]).toBe(
        'scale=\'min(512,iw)\':\'min(512,ih)\':force_original_aspect_ratio=decrease'
      );
    });

    test('replaces the original thumbnail with the resized one', async () => {
      await channelThumbnails.resizeChannelThumbnail('UC123');

      expect(fs.promises.rename).toHaveBeenCalledWith(
        '/path/to/images/channelthumb-UC123-small.jpg',
        '/path/to/images/channelthumb-UC123.jpg'
      );
    });

    test('logs and does not throw when ffmpeg fails', async () => {
      childProcess.execFile.mockImplementation((file, args, callback) => callback(new Error('ffmpeg failed')));

      await expect(channelThumbnails.resizeChannelThumbnail('UC123')).resolves.toBeUndefined();
      expect(logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ channelId: 'UC123' }),
        'Error resizing channel thumbnail'
      );
    });

    test('keeps the original thumbnail when ffmpeg fails', async () => {
      childProcess.execFile.mockImplementation((file, args, callback) => callback(new Error('ffmpeg failed')));

      await channelThumbnails.resizeChannelThumbnail('UC123');

      expect(fs.promises.rename).not.toHaveBeenCalled();
    });
  });

  describe('extractAvatarThumbnailUrl', () => {
    test('should return null when thumbnails is not an array', () => {
      const channelData = { channel_id: 'UC123', thumbnails: null };
      const result = channelThumbnails.extractAvatarThumbnailUrl(channelData);
      expect(result).toBeNull();
    });

    test('should return null when thumbnails is undefined', () => {
      const channelData = { channel_id: 'UC123' };
      const result = channelThumbnails.extractAvatarThumbnailUrl(channelData);
      expect(result).toBeNull();
    });

    test('should prefer 900x900 thumbnail', () => {
      const channelData = {
        channel_id: 'UC123',
        thumbnails: [
          { url: 'https://example.com/small.jpg', width: 100, height: 100 },
          { url: 'https://example.com/large.jpg', width: 900, height: 900 },
          { url: 'https://example.com/avatar.jpg', id: 'avatar_uncropped' }
        ]
      };
      const result = channelThumbnails.extractAvatarThumbnailUrl(channelData);
      expect(result).toBe('https://example.com/large.jpg');
    });

    test('should fallback to any square thumbnail', () => {
      const channelData = {
        channel_id: 'UC123',
        thumbnails: [
          { url: 'https://example.com/square.jpg', width: 200, height: 200 },
          { url: 'https://example.com/avatar.jpg', id: 'avatar_uncropped' }
        ]
      };
      const result = channelThumbnails.extractAvatarThumbnailUrl(channelData);
      expect(result).toBe('https://example.com/square.jpg');
    });

    test('should fallback to avatar_uncropped as last resort', () => {
      const channelData = {
        channel_id: 'UC123',
        thumbnails: [
          { url: 'https://example.com/non-square.jpg', width: 100, height: 200 },
          { url: 'https://example.com/avatar.jpg', id: 'avatar_uncropped' }
        ]
      };
      const result = channelThumbnails.extractAvatarThumbnailUrl(channelData);
      expect(result).toBe('https://example.com/avatar.jpg');
    });

    test('should return null when no suitable thumbnail found', () => {
      const channelData = {
        channel_id: 'UC123',
        thumbnails: [
          { url: 'https://example.com/non-square.jpg', width: 100, height: 200 }
        ]
      };
      const result = channelThumbnails.extractAvatarThumbnailUrl(channelData);
      expect(result).toBeNull();
    });

    test('should return null when thumbnails array is empty', () => {
      const channelData = { channel_id: 'UC123', thumbnails: [] };
      const result = channelThumbnails.extractAvatarThumbnailUrl(channelData);
      expect(result).toBeNull();
    });
  });

  describe('extractBannerThumbnailUrl', () => {
    test('returns the banner_uncropped url', () => {
      const channelData = {
        channel_id: 'UC123',
        thumbnails: [
          { url: 'https://example.com/avatar.jpg', id: 'avatar_uncropped' },
          { url: 'https://example.com/banner.jpg', id: 'banner_uncropped' }
        ]
      };
      expect(channelThumbnails.extractBannerThumbnailUrl(channelData)).toBe('https://example.com/banner.jpg');
    });

    test('returns null when thumbnails is not an array', () => {
      expect(channelThumbnails.extractBannerThumbnailUrl({ channel_id: 'UC123', thumbnails: null })).toBeNull();
    });

    test('returns null when no banner_uncropped entry exists', () => {
      const channelData = {
        channel_id: 'UC123',
        thumbnails: [{ url: 'https://example.com/avatar.jpg', id: 'avatar_uncropped' }]
      };
      expect(channelThumbnails.extractBannerThumbnailUrl(channelData)).toBeNull();
    });
  });

  describe('processChannelBanner', () => {
    let originalDownloadImageToFile;

    beforeEach(() => {
      originalDownloadImageToFile = channelThumbnails.downloadImageToFile;
    });

    afterEach(() => {
      channelThumbnails.downloadImageToFile = originalDownloadImageToFile;
    });

    test('downloads the banner to the channelbanner cache filename', async () => {
      channelThumbnails.downloadImageToFile = jest.fn().mockResolvedValue();
      await channelThumbnails.processChannelBanner({
        channel_id: 'UC123',
        thumbnails: [{ id: 'banner_uncropped', url: 'https://example.com/banner.jpg' }]
      }, 'UC123');
      expect(channelThumbnails.downloadImageToFile).toHaveBeenCalledWith(
        'https://example.com/banner.jpg',
        'channelbanner-UC123.jpg'
      );
    });

    test('skips download when metadata has no banner', async () => {
      channelThumbnails.downloadImageToFile = jest.fn().mockResolvedValue();
      await channelThumbnails.processChannelBanner({ channel_id: 'UC123', thumbnails: [] }, 'UC123');
      expect(channelThumbnails.downloadImageToFile).not.toHaveBeenCalled();
    });

    test('logs a warning and resolves when the download fails', async () => {
      channelThumbnails.downloadImageToFile = jest.fn().mockRejectedValue(new Error('boom'));
      await expect(channelThumbnails.processChannelBanner({
        channel_id: 'UC123',
        thumbnails: [{ id: 'banner_uncropped', url: 'https://example.com/banner.jpg' }]
      }, 'UC123')).resolves.toBeUndefined();
      expect(logger.warn).toHaveBeenCalled();
    });
  });

  describe('processChannelThumbnail', () => {
    let originalExtractAvatarThumbnailUrl;
    let originalDownloadImageToFile;
    let originalDownloadChannelThumbnailViaYtdlp;
    let originalResizeChannelThumbnail;

    beforeEach(() => {
      originalExtractAvatarThumbnailUrl = channelThumbnails.extractAvatarThumbnailUrl;
      originalDownloadImageToFile = channelThumbnails.downloadImageToFile;
      originalDownloadChannelThumbnailViaYtdlp = channelThumbnails.downloadChannelThumbnailViaYtdlp;
      originalResizeChannelThumbnail = channelThumbnails.resizeChannelThumbnail;
    });

    afterEach(() => {
      channelThumbnails.extractAvatarThumbnailUrl = originalExtractAvatarThumbnailUrl;
      channelThumbnails.downloadImageToFile = originalDownloadImageToFile;
      channelThumbnails.downloadChannelThumbnailViaYtdlp = originalDownloadChannelThumbnailViaYtdlp;
      channelThumbnails.resizeChannelThumbnail = originalResizeChannelThumbnail;
    });

    test('should download from URL when avatar thumbnail is found', async () => {
      const channelData = { channel_id: 'UC123', thumbnails: [] };
      const channelId = 'UC123';
      const channelUrl = 'https://www.youtube.com/@testchannel';

      channelThumbnails.extractAvatarThumbnailUrl = jest.fn().mockReturnValue('https://example.com/avatar.jpg');
      channelThumbnails.downloadImageToFile = jest.fn().mockResolvedValue();
      channelThumbnails.resizeChannelThumbnail = jest.fn().mockResolvedValue();

      await channelThumbnails.processChannelThumbnail(channelData, channelId, channelUrl);

      expect(channelThumbnails.extractAvatarThumbnailUrl).toHaveBeenCalledWith(channelData);
      expect(channelThumbnails.downloadImageToFile).toHaveBeenCalledWith('https://example.com/avatar.jpg', 'channelthumb-UC123.jpg');
      expect(channelThumbnails.resizeChannelThumbnail).toHaveBeenCalledWith(channelId);
    });

    test('should fallback to yt-dlp when URL download fails', async () => {
      const channelData = { channel_id: 'UC123', thumbnails: [] };
      const channelId = 'UC123';
      const channelUrl = 'https://www.youtube.com/@testchannel';

      channelThumbnails.extractAvatarThumbnailUrl = jest.fn().mockReturnValue('https://example.com/avatar.jpg');
      channelThumbnails.downloadImageToFile = jest.fn().mockRejectedValue(new Error('Download failed'));
      channelThumbnails.downloadChannelThumbnailViaYtdlp = jest.fn().mockResolvedValue();
      channelThumbnails.resizeChannelThumbnail = jest.fn().mockResolvedValue();

      await channelThumbnails.processChannelThumbnail(channelData, channelId, channelUrl);

      expect(channelThumbnails.downloadImageToFile).toHaveBeenCalled();
      expect(channelThumbnails.downloadChannelThumbnailViaYtdlp).toHaveBeenCalledWith(channelUrl);
      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ channelId }),
        'Failed to download thumbnail via HTTP, falling back to yt-dlp'
      );
    });

    test('should use yt-dlp when no avatar thumbnail URL found', async () => {
      const channelData = { channel_id: 'UC123', thumbnails: [] };
      const channelId = 'UC123';
      const channelUrl = 'https://www.youtube.com/@testchannel';

      channelThumbnails.extractAvatarThumbnailUrl = jest.fn().mockReturnValue(null);
      channelThumbnails.downloadChannelThumbnailViaYtdlp = jest.fn().mockResolvedValue();
      channelThumbnails.resizeChannelThumbnail = jest.fn().mockResolvedValue();

      await channelThumbnails.processChannelThumbnail(channelData, channelId, channelUrl);

      expect(channelThumbnails.downloadChannelThumbnailViaYtdlp).toHaveBeenCalledWith(channelUrl);
      expect(logger.info).toHaveBeenCalledWith(
        expect.objectContaining({ channelId }),
        'No avatar thumbnail URL found in metadata, using yt-dlp'
      );
    });

    test('should always call resizeChannelThumbnail at the end', async () => {
      const channelData = { channel_id: 'UC123', thumbnails: [] };
      const channelId = 'UC123';
      const channelUrl = 'https://www.youtube.com/@testchannel';

      channelThumbnails.extractAvatarThumbnailUrl = jest.fn().mockReturnValue('https://example.com/avatar.jpg');
      channelThumbnails.downloadImageToFile = jest.fn().mockResolvedValue();
      channelThumbnails.resizeChannelThumbnail = jest.fn().mockResolvedValue();

      await channelThumbnails.processChannelThumbnail(channelData, channelId, channelUrl);

      expect(channelThumbnails.resizeChannelThumbnail).toHaveBeenCalledWith(channelId);
    });
  });

  describe('backfillChannelImagesInBackground', () => {
    const RECHECK_MS = 15 * 60 * 1000;
    const START = 1_700_000_000_000;
    const channelOne = { channel_id: 'UC1', uploader: 'Channel One' };
    const channelTwo = { channel_id: 'UC2', uploader: 'Channel Two' };
    const posterCopy = (channel) => [
      `/path/to/images/channelthumb-${channel.channel_id}.jpg`,
      `/path/to/videos/${channel.uploader}/poster.jpg`,
    ];
    const settle = () => new Promise((resolve) => setImmediate(resolve));

    let fsExtra;
    let originalPathExists;
    let existingPaths;
    let copySyncWithFallback;
    let configModule;
    let nowSpy;

    beforeEach(() => {
      fsExtra = require('fs-extra');
      originalPathExists = fsExtra.pathExists;
      // The copy is mocked, so a missing poster stays missing and every check
      // of a channel shows up as one more copy.
      existingPaths = new Set([
        '/path/to/videos',
        '/path/to/videos/Channel One',
        '/path/to/videos/Channel Two',
        '/path/to/images/channelthumb-UC1.jpg',
        '/path/to/images/channelthumb-UC2.jpg',
        '/path/to/images/channelbanner-UC1.jpg',
      ]);
      fsExtra.pathExists = jest.fn(async (p) => existingPaths.has(p));
      copySyncWithFallback = require('../../filesystem').copySyncWithFallback;
      configModule = require('../../configModule');
      nowSpy = jest.spyOn(Date, 'now').mockReturnValue(START);
    });

    afterEach(() => {
      fsExtra.pathExists = originalPathExists;
      nowSpy.mockRestore();
    });

    test('returns without waiting for the disk', () => {
      fsExtra.pathExists = jest.fn(() => new Promise(() => {}));

      expect(channelThumbnails.backfillChannelImagesInBackground([channelOne])).toBeUndefined();
      expect(fsExtra.pathExists).toHaveBeenCalled();
    });

    test('copies a missing poster into the channel folder', async () => {
      channelThumbnails.backfillChannelImagesInBackground([channelOne]);
      await settle();

      expect(copySyncWithFallback.mock.calls).toEqual([posterCopy(channelOne)]);
    });

    test('does not check a channel again on the next list load', async () => {
      channelThumbnails.backfillChannelImagesInBackground([channelOne]);
      await settle();
      channelThumbnails.backfillChannelImagesInBackground([channelOne]);
      await settle();

      expect(copySyncWithFallback).toHaveBeenCalledTimes(1);
    });

    test('does not repeat a check that is still running', async () => {
      channelThumbnails.backfillChannelImagesInBackground([channelOne]);
      channelThumbnails.backfillChannelImagesInBackground([channelOne]);
      await settle();

      expect(copySyncWithFallback).toHaveBeenCalledTimes(1);
    });

    test('checks a channel that was not on an earlier list load', async () => {
      channelThumbnails.backfillChannelImagesInBackground([channelOne]);
      await settle();
      channelThumbnails.backfillChannelImagesInBackground([channelOne, channelTwo]);
      await settle();

      expect(copySyncWithFallback.mock.calls).toEqual([
        posterCopy(channelOne),
        posterCopy(channelTwo),
      ]);
    });

    test('checks a channel again once the recheck window has passed', async () => {
      channelThumbnails.backfillChannelImagesInBackground([channelOne]);
      await settle();
      nowSpy.mockReturnValue(START + RECHECK_MS);
      channelThumbnails.backfillChannelImagesInBackground([channelOne]);
      await settle();

      expect(copySyncWithFallback).toHaveBeenCalledTimes(2);
    });

    test('still skips a channel just before the recheck window ends', async () => {
      channelThumbnails.backfillChannelImagesInBackground([channelOne]);
      await settle();
      nowSpy.mockReturnValue(START + RECHECK_MS - 1);
      channelThumbnails.backfillChannelImagesInBackground([channelOne]);
      await settle();

      expect(copySyncWithFallback).toHaveBeenCalledTimes(1);
    });

    test('writes newly enabled posters on the next list load', async () => {
      configModule.getConfig.mockReturnValue({ writeChannelPosters: false, writeBackdropImages: true });
      existingPaths.add('/path/to/videos/Channel One/backdrop.jpg');
      channelThumbnails.backfillChannelImagesInBackground([channelOne]);
      await settle();
      expect(copySyncWithFallback).not.toHaveBeenCalled();

      configModule.getConfig.mockReturnValue({ writeChannelPosters: true, writeBackdropImages: true });
      channelThumbnails.backfillChannelImagesInBackground([channelOne]);
      await settle();

      expect(copySyncWithFallback.mock.calls).toEqual([posterCopy(channelOne)]);
    });

    test('writes newly enabled backdrops on the next list load', async () => {
      existingPaths.add('/path/to/videos/Channel One/poster.jpg');
      channelThumbnails.backfillChannelImagesInBackground([channelOne]);
      await settle();
      expect(copySyncWithFallback).not.toHaveBeenCalled();

      configModule.getConfig.mockReturnValue({ writeChannelPosters: true, writeBackdropImages: true });
      channelThumbnails.backfillChannelImagesInBackground([channelOne]);
      await settle();

      expect(copySyncWithFallback.mock.calls).toEqual([
        ['/path/to/images/channelbanner-UC1.jpg', '/path/to/videos/Channel One/backdrop.jpg'],
      ]);
    });

    test('ignores channels without a channel id', async () => {
      channelThumbnails.backfillChannelImagesInBackground([{ channel_id: null, uploader: 'Channel One' }]);
      await settle();

      expect(fsExtra.pathExists).not.toHaveBeenCalled();
    });

    describe('TV channels', () => {
      let channelFolders;
      let showStore;
      const tvChannel = { channel_id: 'UC1', uploader: 'Channel One', sub_folder: 'Shows' };

      beforeEach(() => {
        channelFolders = require('../../tvShows/channelFolders');
        showStore = require('../../tvShows/showStore');
        channelFolders.channelTvFolder.mockReturnValue('Shows');
      });

      test('copies the poster into the show directory', async () => {
        const show = { library_folder: 'Shows', folder_name: 'Channel One' };
        showStore.findChannelShow.mockResolvedValue(show);
        channelFolders.showDirectory.mockReturnValue('/path/to/videos/__Shows/Channel One');
        existingPaths.add('/path/to/videos/__Shows/Channel One');

        channelThumbnails.backfillChannelImagesInBackground([tvChannel]);
        await settle();

        expect(showStore.findChannelShow).toHaveBeenCalledWith('UC1');
        expect(channelFolders.showDirectory).toHaveBeenCalledWith(show);
        expect(copySyncWithFallback.mock.calls).toEqual([
          ['/path/to/images/channelthumb-UC1.jpg', '/path/to/videos/__Shows/Channel One/poster.jpg'],
        ]);
      });

      test('skips a TV channel with no show yet, without an error', async () => {
        showStore.findChannelShow.mockResolvedValue(null);

        channelThumbnails.backfillChannelImagesInBackground([tvChannel]);
        await settle();

        expect(copySyncWithFallback).not.toHaveBeenCalled();
        expect(logger.error).not.toHaveBeenCalled();
      });

      test('a Videos channel still uses its channel path', async () => {
        channelFolders.channelTvFolder.mockReturnValue(null);

        channelThumbnails.backfillChannelImagesInBackground([channelOne]);
        await settle();

        expect(showStore.findChannelShow).not.toHaveBeenCalled();
        expect(copySyncWithFallback.mock.calls).toEqual([posterCopy(channelOne)]);
      });
    });
  });

  describe('downloadImageToFile', () => {
    let fsExtra;
    let mockWriteStream;
    let mockRequest;
    let mockResponse;
    let originalGet;
    let originalCreateWriteStream;

    beforeEach(() => {
      originalGet = realHttps.get;
      fsExtra = require('fs-extra');
      originalCreateWriteStream = fsExtra.createWriteStream;

      mockWriteStream = {
        on: jest.fn(),
        close: jest.fn(),
      };
      fsExtra.createWriteStream = jest.fn().mockReturnValue(mockWriteStream);

      mockRequest = {
        on: jest.fn().mockReturnThis(),
        destroy: jest.fn(),
      };

      mockResponse = {
        statusCode: 200,
        pipe: jest.fn(),
        on: jest.fn(),
        resume: jest.fn(),
        headers: {},
      };
    });

    afterEach(() => {
      realHttps.get = originalGet;
      fsExtra.createWriteStream = originalCreateWriteStream;
    });

    test('should pass timeout option to protocol.get', async () => {
      realHttps.get = jest.fn((url, opts, cb) => {
        cb(mockResponse);
        const finishCb = mockWriteStream.on.mock.calls.find(c => c[0] === 'finish')[1];
        finishCb();
        return mockRequest;
      });

      await channelThumbnails.downloadImageToFile('https://example.com/thumb.jpg', 'channelthumb-UC123.jpg');

      expect(realHttps.get).toHaveBeenCalledWith(
        'https://example.com/thumb.jpg',
        expect.objectContaining({ timeout: 15000 }),
        expect.any(Function)
      );
    });

    test('should reject and clean up partial file on timeout', async () => {
      fsExtra.existsSync = jest.fn().mockReturnValue(true);
      fsExtra.unlinkSync = jest.fn();

      realHttps.get = jest.fn(() => {
        return mockRequest;
      });

      const promise = channelThumbnails.downloadImageToFile('https://example.com/thumb.jpg', 'channelthumb-UC123.jpg');

      const timeoutHandler = mockRequest.on.mock.calls.find(c => c[0] === 'timeout')[1];
      timeoutHandler();

      await expect(promise).rejects.toThrow('Thumbnail download timed out');
      expect(mockRequest.destroy).toHaveBeenCalled();
      expect(mockWriteStream.close).toHaveBeenCalled();
      expect(fsExtra.unlinkSync).toHaveBeenCalled();
    });

    test('should reject on network error and clean up', async () => {
      fsExtra.existsSync = jest.fn().mockReturnValue(true);
      fsExtra.unlinkSync = jest.fn();

      realHttps.get = jest.fn(() => {
        return mockRequest;
      });

      const promise = channelThumbnails.downloadImageToFile('https://example.com/thumb.jpg', 'channelthumb-UC123.jpg');

      const errorHandler = mockRequest.on.mock.calls.find(c => c[0] === 'error')[1];
      errorHandler(new Error('ECONNREFUSED'));

      await expect(promise).rejects.toThrow('ECONNREFUSED');
      expect(mockWriteStream.close).toHaveBeenCalled();
      expect(fsExtra.unlinkSync).toHaveBeenCalled();
    });

    test('rejects and removes the partial file when the connection drops mid-download', async () => {
      fsExtra.unlinkSync = jest.fn();
      realHttps.get = jest.fn((url, opts, cb) => {
        cb(mockResponse);
        return mockRequest;
      });

      const promise = channelThumbnails.downloadImageToFile('https://example.com/thumb.jpg', 'channelthumb-UC123.jpg');
      const responseErrorHandler = mockResponse.on.mock.calls.find(c => c[0] === 'error')[1];
      responseErrorHandler(Object.assign(new Error('aborted'), { code: 'ECONNRESET' }));

      await expect(promise).rejects.toThrow('aborted');
      expect(fsExtra.unlinkSync).toHaveBeenCalled();
    });

    test('rejects when the image file cannot be written', async () => {
      fsExtra.unlinkSync = jest.fn();
      realHttps.get = jest.fn(() => mockRequest);

      const promise = channelThumbnails.downloadImageToFile('https://example.com/thumb.jpg', 'channelthumb-UC123.jpg');
      const fileErrorHandler = mockWriteStream.on.mock.calls.find(c => c[0] === 'error')[1];
      fileErrorHandler(Object.assign(new Error('permission denied'), { code: 'EACCES' }));

      await expect(promise).rejects.toThrow('permission denied');
    });

    test('releases the connection when the image file cannot be written', async () => {
      fsExtra.unlinkSync = jest.fn();
      realHttps.get = jest.fn(() => mockRequest);

      const promise = channelThumbnails.downloadImageToFile('https://example.com/thumb.jpg', 'channelthumb-UC123.jpg');
      const fileErrorHandler = mockWriteStream.on.mock.calls.find(c => c[0] === 'error')[1];
      fileErrorHandler(Object.assign(new Error('no space left on device'), { code: 'ENOSPC' }));

      await expect(promise).rejects.toThrow('no space left on device');
      expect(mockRequest.destroy).toHaveBeenCalled();
    });

    test('still rejects with the real error when the partial file is already gone', async () => {
      fsExtra.unlinkSync = jest.fn(() => {
        throw Object.assign(new Error('no such file'), { code: 'ENOENT' });
      });
      realHttps.get = jest.fn(() => mockRequest);

      const promise = channelThumbnails.downloadImageToFile('https://example.com/thumb.jpg', 'channelthumb-UC123.jpg');
      const timeoutHandler = mockRequest.on.mock.calls.find(c => c[0] === 'timeout')[1];

      expect(() => timeoutHandler()).not.toThrow();
      await expect(promise).rejects.toThrow('Thumbnail download timed out');
    });

    test('leaves the file alone when a later error follows a finished download', async () => {
      fsExtra.unlinkSync = jest.fn();
      realHttps.get = jest.fn((url, opts, cb) => {
        cb(mockResponse);
        return mockRequest;
      });

      const promise = channelThumbnails.downloadImageToFile('https://example.com/thumb.jpg', 'channelthumb-UC123.jpg');
      mockWriteStream.on.mock.calls.find(c => c[0] === 'finish')[1]();
      await promise;
      mockRequest.on.mock.calls.find(c => c[0] === 'error')[1](new Error('socket hang up'));

      expect(fsExtra.unlinkSync).not.toHaveBeenCalled();
    });
  });
});
