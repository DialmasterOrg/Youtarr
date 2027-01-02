/* eslint-env jest */

// Mock configModule before requiring the module under test
jest.mock('../../configModule', () => ({
  getConfig: jest.fn(),
  directoryPath: '/mock/youtube/output',
  ffmpegPath: '/usr/bin/ffmpeg',
  getCookiesPath: jest.fn(),
  getYtdlpCacheDir: jest.fn(() => '/app/config/.yt-dlp-cache')
}));

jest.mock('../../archiveModule', () => ({
  getArchivePath: jest.fn(() => '/app/config/complete.list')
}));

// Mock tempPathManager
jest.mock('../tempPathManager', () => ({
  isEnabled: jest.fn(),
  getTempBasePath: jest.fn()
}));

jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

const path = require('path');
const YtdlpCommandBuilder = require('../ytdlpCommandBuilder');
const configModule = require('../../configModule');
const tempPathManager = require('../tempPathManager');

describe('YtdlpCommandBuilder', () => {
  let mockConfig;

  beforeEach(() => {
    jest.clearAllMocks();

    // Default mock configuration
    mockConfig = {
      preferredResolution: '1080',
      downloadSocketTimeoutSeconds: 30,
      downloadThrottledRate: '100K',
      downloadRetryCount: 2,
      sponsorblockEnabled: false,
      sponsorblockCategories: {},
      sponsorblockAction: null,
      sponsorblockApiUrl: null,
      ytdlpIpFamily: 'ipv4',
      ytdlpDownloadRateLimit: '',
      ytdlpCustomArgs: ''
    };

    configModule.getConfig.mockReturnValue(mockConfig);
    configModule.getCookiesPath.mockReturnValue(null);

    // Default tempPathManager behavior - always returns a temp path (staging always enabled)
    tempPathManager.isEnabled.mockReturnValue(true);
    tempPathManager.getTempBasePath.mockReturnValue('/mock/youtube/output/.youtarr_tmp');
  });

  describe('buildSearchArgs', () => {
    it('returns argv with ytsearch<count>:<query> for given query and count', () => {
      const result = YtdlpCommandBuilder.buildSearchArgs('Minecraft', 25);
      expect(result).toContain('--flat-playlist');
      expect(result).toContain('--dump-json');
      expect(result).toContain('--no-warnings');
      expect(result).toContain('--default-search');
      expect(result).toContain('ytsearch');
      expect(result).toContain('ytsearch25:Minecraft');
      const extractorIdx = result.indexOf('--extractor-args');
      expect(extractorIdx).toBeGreaterThanOrEqual(0);
      expect(result[extractorIdx + 1]).toBe('youtubetab:approximate_date');
    });

    it('includes common args (-4, --paths temp:) from buildCommonArgs', () => {
      const result = YtdlpCommandBuilder.buildSearchArgs('test', 10);
      expect(result).toContain('-4');
      const pathsIdx = result.indexOf('--paths');
      expect(pathsIdx).toBeGreaterThanOrEqual(0);
      expect(result[pathsIdx + 1]).toMatch(/^temp:/);
    });

    it('includes --proxy when config.proxy is set', () => {
      mockConfig.proxy = 'http://proxy.local:8080';
      const result = YtdlpCommandBuilder.buildSearchArgs('test', 10);
      const proxyIdx = result.indexOf('--proxy');
      expect(proxyIdx).toBeGreaterThanOrEqual(0);
      expect(result[proxyIdx + 1]).toBe('http://proxy.local:8080');
    });

    it('does not include --sleep-requests (search is one-shot)', () => {
      mockConfig.sleepRequests = 5;
      const result = YtdlpCommandBuilder.buildSearchArgs('test', 10);
      expect(result).not.toContain('--sleep-requests');
    });

    it('includes --cookies when getCookiesPath returns a path', () => {
      configModule.getCookiesPath.mockReturnValue('/path/to/cookies.txt');
      const result = YtdlpCommandBuilder.buildSearchArgs('test', 10);
      const cookiesIdx = result.indexOf('--cookies');
      expect(cookiesIdx).toBeGreaterThanOrEqual(0);
      expect(result[cookiesIdx + 1]).toBe('/path/to/cookies.txt');
      expect(result).toContain('ytsearch10:test');
    });

    it('does not include --cookies flag when getCookiesPath returns null', () => {
      configModule.getCookiesPath.mockReturnValue(null);
      const result = YtdlpCommandBuilder.buildSearchArgs('test', 10);
      expect(result).not.toContain('--cookies');
    });
  });

  describe('buildChannelSearchArgs', () => {
    it('targets the channel-filtered results URL with an encoded query', () => {
      const result = YtdlpCommandBuilder.buildChannelSearchArgs('My Query & Co', 25);
      expect(result).toContain('--flat-playlist');
      expect(result).toContain('--dump-json');
      expect(result).toContain('--no-warnings');
      expect(result[result.length - 1]).toBe(
        'https://www.youtube.com/results?search_query=My%20Query%20%26%20Co&sp=EgIQAg%3D%3D'
      );
    });

    it('caps results via --playlist-items 1-<count>', () => {
      const result = YtdlpCommandBuilder.buildChannelSearchArgs('test', 50);
      const idx = result.indexOf('--playlist-items');
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(result[idx + 1]).toBe('1-50');
    });

    it('does not use video-search specific args', () => {
      const result = YtdlpCommandBuilder.buildChannelSearchArgs('test', 10);
      expect(result).not.toContain('--default-search');
      expect(result).not.toContain('youtubetab:approximate_date');
    });

    it('includes common args (-4) from buildCommonArgs', () => {
      const result = YtdlpCommandBuilder.buildChannelSearchArgs('test', 10);
      expect(result).toContain('-4');
    });
  });

  describe('buildSponsorblockArgs', () => {
    it('should return empty array when sponsorblock is disabled', () => {
      const config = { sponsorblockEnabled: false };
      const result = YtdlpCommandBuilder.buildSponsorblockArgs(config);
      expect(result).toEqual([]);
    });

    it('should return empty array when no categories are enabled', () => {
      const config = {
        sponsorblockEnabled: true,
        sponsorblockCategories: {
          sponsor: false,
          intro: false,
          outro: false
        }
      };
      const result = YtdlpCommandBuilder.buildSponsorblockArgs(config);
      expect(result).toEqual([]);
    });

    it('should build remove args when action is remove', () => {
      const config = {
        sponsorblockEnabled: true,
        sponsorblockCategories: {
          sponsor: true,
          intro: false,
          outro: true,
          selfpromo: true
        },
        sponsorblockAction: 'remove'
      };
      const result = YtdlpCommandBuilder.buildSponsorblockArgs(config);
      expect(result).toEqual(['--sponsorblock-remove', 'sponsor,outro,selfpromo']);
    });

    it('should build mark args when action is mark', () => {
      const config = {
        sponsorblockEnabled: true,
        sponsorblockCategories: {
          sponsor: true,
          intro: true
        },
        sponsorblockAction: 'mark'
      };
      const result = YtdlpCommandBuilder.buildSponsorblockArgs(config);
      expect(result).toEqual(['--sponsorblock-mark', 'sponsor,intro']);
    });

    it('should include custom API URL when specified', () => {
      const config = {
        sponsorblockEnabled: true,
        sponsorblockCategories: {
          sponsor: true
        },
        sponsorblockAction: 'remove',
        sponsorblockApiUrl: 'https://custom.sponsorblock.api/api'
      };
      const result = YtdlpCommandBuilder.buildSponsorblockArgs(config);
      expect(result).toEqual([
        '--sponsorblock-remove',
        'sponsor',
        '--sponsorblock-api',
        'https://custom.sponsorblock.api/api'
      ]);
    });

    it('should trim API URL whitespace', () => {
      const config = {
        sponsorblockEnabled: true,
        sponsorblockCategories: {
          sponsor: true
        },
        sponsorblockAction: 'mark',
        sponsorblockApiUrl: '  https://api.example.com  '
      };
      const result = YtdlpCommandBuilder.buildSponsorblockArgs(config);
      expect(result).toContain('--sponsorblock-api');
      expect(result).toContain('https://api.example.com');
    });

    it('should not include API URL if empty after trimming', () => {
      const config = {
        sponsorblockEnabled: true,
        sponsorblockCategories: {
          sponsor: true
        },
        sponsorblockAction: 'remove',
        sponsorblockApiUrl: '   '
      };
      const result = YtdlpCommandBuilder.buildSponsorblockArgs(config);
      expect(result).toEqual(['--sponsorblock-remove', 'sponsor']);
    });
  });

  describe('buildFormatString', () => {
    it('should build default format string with no codec preference', () => {
      const result = YtdlpCommandBuilder.buildFormatString('1080', 'default');
      expect(result).toBe('bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should build default format string when codec is undefined', () => {
      const result = YtdlpCommandBuilder.buildFormatString('1080');
      expect(result).toBe('bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should build H.264 format string with avc codec preference', () => {
      const result = YtdlpCommandBuilder.buildFormatString('1080', 'h264');
      expect(result).toBe('bestvideo[height<=1080][ext=mp4][vcodec^=avc]+bestaudio[ext=m4a]/bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should build H.265 format string with hevc codec preference', () => {
      const result = YtdlpCommandBuilder.buildFormatString('1080', 'h265');
      expect(result).toBe('bestvideo[height<=1080][ext=mp4][vcodec^=hev]+bestaudio[ext=m4a]/bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should build the default MP4 format string for AV1 at 1080p', () => {
      const result = YtdlpCommandBuilder.buildFormatString('1080', 'av1');
      expect(result).toBe('bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should build the default format string for AV1 above 1080p', () => {
      expect(YtdlpCommandBuilder.buildFormatString('1440', 'av1')).toBe('bestvideo[height<=1440]+bestaudio[ext=m4a]/best[ext=mp4]/best');
      expect(YtdlpCommandBuilder.buildFormatString('2160', 'av1')).toBe('bestvideo[height<=2160]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should handle 720p resolution with h264', () => {
      const result = YtdlpCommandBuilder.buildFormatString('720', 'h264');
      expect(result).toBe('bestvideo[height<=720][ext=mp4][vcodec^=avc]+bestaudio[ext=m4a]/bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should handle 720p resolution with h265', () => {
      const result = YtdlpCommandBuilder.buildFormatString('720', 'h265');
      expect(result).toBe('bestvideo[height<=720][ext=mp4][vcodec^=hev]+bestaudio[ext=m4a]/bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should handle 4K resolution with default codec by dropping [ext=mp4] (YouTube has no H.264 MP4 above 1080p)', () => {
      const result = YtdlpCommandBuilder.buildFormatString('2160', 'default');
      expect(result).toBe('bestvideo[height<=2160]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should handle 1440p resolution with default codec by dropping [ext=mp4]', () => {
      const result = YtdlpCommandBuilder.buildFormatString('1440', 'default');
      expect(result).toBe('bestvideo[height<=1440]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should keep [ext=mp4] for 720p default codec (H.264 MP4 available)', () => {
      const result = YtdlpCommandBuilder.buildFormatString('720', 'default');
      expect(result).toBe('bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should use default resolution (1080) when resolution is null', () => {
      const result = YtdlpCommandBuilder.buildFormatString(null, 'h264');
      expect(result).toBe('bestvideo[height<=1080][ext=mp4][vcodec^=avc]+bestaudio[ext=m4a]/bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should use default resolution (1080) when resolution is undefined', () => {
      const result = YtdlpCommandBuilder.buildFormatString(undefined, 'h265');
      expect(result).toBe('bestvideo[height<=1080][ext=mp4][vcodec^=hev]+bestaudio[ext=m4a]/bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should handle unknown codec as default', () => {
      const result = YtdlpCommandBuilder.buildFormatString('1080', 'unknown-codec');
      expect(result).toBe('bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should include fallback to best mp4 and ultimate fallback', () => {
      const result = YtdlpCommandBuilder.buildFormatString('1080', 'h264');
      // Should have multiple fallback options separated by /
      expect(result).toContain('best[ext=mp4]');
      expect(result).toMatch(/\/best$/); // Should end with ultimate fallback
    });
  });

  describe('buildFormatSortArgs', () => {
    it('sorts on resolution before codec', () => {
      expect(YtdlpCommandBuilder.buildFormatSortArgs()).toEqual(['-S', 'res,vcodec:avc']);
      expect(YtdlpCommandBuilder.buildFormatSortArgs('default')).toEqual(['-S', 'res,vcodec:avc']);
      expect(YtdlpCommandBuilder.buildFormatSortArgs('av1')).toEqual(['-S', 'res,vcodec:av01']);
    });

    it('puts res ahead of vcodec, so a higher resolution beats an AVC stream below it', () => {
      const [, sort] = YtdlpCommandBuilder.buildFormatSortArgs();
      expect(sort.indexOf('res')).toBeLessThan(sort.indexOf('vcodec'));
    });
  });

  describe('buildOutputPath', () => {
    it('should always build path using temp path (staging is always enabled)', () => {
      tempPathManager.getTempBasePath.mockReturnValue('/mock/youtube/output/.youtarr_tmp');
      const result = YtdlpCommandBuilder.buildOutputPath();
      expect(result).toContain('/mock/youtube/output/.youtarr_tmp');
      expect(result).toContain('%(uploader,channel,uploader_id).80B');
      expect(result).toContain('%(title).64B');
      expect(result).toContain('%(id)s');
      expect(result).toContain('%(ext)s');
    });

    it('should build path using external temp path when configured', () => {
      tempPathManager.getTempBasePath.mockReturnValue('/tmp/youtarr-temp');
      const result = YtdlpCommandBuilder.buildOutputPath();
      expect(result).toContain('/tmp/youtarr-temp');
      expect(result).toContain('%(uploader,channel,uploader_id).80B');
    });

    it('should include subfolder when provided', () => {
      tempPathManager.getTempBasePath.mockReturnValue('/mock/youtube/output/.youtarr_tmp');
      const result = YtdlpCommandBuilder.buildOutputPath('TechChannel');
      expect(result).toContain('/mock/youtube/output/.youtarr_tmp');
      expect(result).toContain('TechChannel');
      expect(result).toContain('%(uploader,channel,uploader_id).80B');
    });

    it('should not include subfolder when null', () => {
      tempPathManager.getTempBasePath.mockReturnValue('/mock/youtube/output/.youtarr_tmp');
      const result = YtdlpCommandBuilder.buildOutputPath(null);
      expect(result).toContain('/mock/youtube/output/.youtarr_tmp');
      expect(result).toContain('%(uploader,channel,uploader_id).80B');
    });

    it('should use temp path with subfolder', () => {
      tempPathManager.getTempBasePath.mockReturnValue('/tmp/downloads');
      const result = YtdlpCommandBuilder.buildOutputPath('GameChannel');
      expect(result).toContain('/tmp/downloads');
      expect(result).toContain('GameChannel');
    });

    it('uses configured videoFilenamePrefix when provided', () => {
      tempPathManager.getTempBasePath.mockReturnValue('/mock/youtube/output/.youtarr_tmp');
      configModule.getConfig.mockReturnValue({
        videoFilenamePrefix: '%(upload_date>%Y-%m-%d)s - %(title).76B',
      });
      const result = YtdlpCommandBuilder.buildOutputPath();
      expect(result).toContain('%(upload_date>%Y-%m-%d)s - %(title).76B [%(id)s].%(ext)s');
    });

    it('falls back to default prefix when config is missing the field', () => {
      tempPathManager.getTempBasePath.mockReturnValue('/mock/youtube/output/.youtarr_tmp');
      configModule.getConfig.mockReturnValue({});
      const result = YtdlpCommandBuilder.buildOutputPath();
      expect(result).toContain('%(uploader,channel,uploader_id).80B - %(title).64B [%(id)s].%(ext)s');
    });

    it('uses configured videoFilenamePrefix for the per-video folder name as well', () => {
      tempPathManager.getTempBasePath.mockReturnValue('/mock/youtube/output/.youtarr_tmp');
      configModule.getConfig.mockReturnValue({
        videoFilenamePrefix: '%(upload_date>%Y-%m-%d)s - %(title).76B',
      });
      const result = YtdlpCommandBuilder.buildOutputPath();
      // Folder portion uses " - %(id)s" suffix (no brackets)
      expect(result).toContain('%(upload_date>%Y-%m-%d)s - %(title).76B - %(id)s');
    });
  });

  describe('buildThumbnailPath', () => {
    it('should always build thumbnail path using temp path (staging is always enabled)', () => {
      tempPathManager.getTempBasePath.mockReturnValue('/mock/youtube/output/.youtarr_tmp');
      const result = YtdlpCommandBuilder.buildThumbnailPath();
      expect(result).toContain('/mock/youtube/output/.youtarr_tmp');
      expect(result).toContain('%(uploader,channel,uploader_id).80B');
      expect(result).toContain('%(title).64B');
      expect(result).toContain('[%(id)s]');
      // Should NOT contain extension since yt-dlp adds .jpg
      expect(result).not.toMatch(/\.%(ext)s$/);
    });

    it('should build thumbnail path using external temp path when configured', () => {
      tempPathManager.getTempBasePath.mockReturnValue('/tmp/youtarr-temp');
      const result = YtdlpCommandBuilder.buildThumbnailPath();
      expect(result).toContain('/tmp/youtarr-temp');
      expect(result).toContain('%(uploader,channel,uploader_id).80B');
    });

    it('should include subfolder when provided', () => {
      tempPathManager.getTempBasePath.mockReturnValue('/mock/youtube/output/.youtarr_tmp');
      const result = YtdlpCommandBuilder.buildThumbnailPath('NewsChannel');
      expect(result).toContain('/mock/youtube/output/.youtarr_tmp');
      expect(result).toContain('NewsChannel');
      expect(result).toContain('%(uploader,channel,uploader_id).80B');
    });

    it('should not include subfolder when null', () => {
      tempPathManager.getTempBasePath.mockReturnValue('/mock/youtube/output/.youtarr_tmp');
      const result = YtdlpCommandBuilder.buildThumbnailPath(null);
      expect(result).toContain('/mock/youtube/output/.youtarr_tmp');
      expect(result).toContain('%(uploader,channel,uploader_id).80B');
    });

    it('should match video filename pattern without extension', () => {
      tempPathManager.getTempBasePath.mockReturnValue('/mock/youtube/output/.youtarr_tmp');
      const outputPath = YtdlpCommandBuilder.buildOutputPath();
      const thumbnailPath = YtdlpCommandBuilder.buildThumbnailPath();

      // Thumbnail should have the same pattern as video file but without the .%(ext)s
      expect(outputPath).toContain('%(uploader,channel,uploader_id).80B - %(title).64B [%(id)s].%(ext)s');
      expect(thumbnailPath).toContain('%(uploader,channel,uploader_id).80B - %(title).64B [%(id)s]');
    });

    it('uses configured videoFilenamePrefix for the thumbnail stem', () => {
      tempPathManager.getTempBasePath.mockReturnValue('/mock/youtube/output/.youtarr_tmp');
      configModule.getConfig.mockReturnValue({
        videoFilenamePrefix: '%(upload_date>%Y-%m-%d)s - %(title).76B',
      });
      const result = YtdlpCommandBuilder.buildThumbnailPath();
      expect(result).toContain('%(upload_date>%Y-%m-%d)s - %(title).76B [%(id)s]');
      expect(result).not.toMatch(/\.%\(ext\)s$/);
    });

    it('uses configured videoFilenamePrefix for the per-video folder name as well', () => {
      tempPathManager.getTempBasePath.mockReturnValue('/mock/youtube/output/.youtarr_tmp');
      configModule.getConfig.mockReturnValue({
        videoFilenamePrefix: '%(upload_date>%Y-%m-%d)s - %(title).76B',
      });
      const result = YtdlpCommandBuilder.buildThumbnailPath();
      expect(result).toContain('%(upload_date>%Y-%m-%d)s - %(title).76B - %(id)s');
    });
  });

  describe('buildCookiesArgs', () => {
    it('should return empty array when no cookies path exists', () => {
      configModule.getCookiesPath.mockReturnValue(null);
      const result = YtdlpCommandBuilder.buildCookiesArgs();
      expect(result).toEqual([]);
    });

    it('should return cookies args when path exists', () => {
      configModule.getCookiesPath.mockReturnValue('/path/to/cookies.txt');
      const result = YtdlpCommandBuilder.buildCookiesArgs();
      expect(result).toEqual(['--cookies', '/path/to/cookies.txt']);
    });
  });

  describe('buildTempPathArgs', () => {
    it('should return --paths temp: args with temp base path', () => {
      tempPathManager.getTempBasePath.mockReturnValue('/mock/youtube/output/.youtarr_tmp');
      const result = YtdlpCommandBuilder.buildTempPathArgs();
      expect(result).toEqual(['--paths', 'temp:/mock/youtube/output/.youtarr_tmp']);
    });

    it('should use external temp path when configured', () => {
      tempPathManager.getTempBasePath.mockReturnValue('/tmp/youtarr-downloads');
      const result = YtdlpCommandBuilder.buildTempPathArgs();
      expect(result).toEqual(['--paths', 'temp:/tmp/youtarr-downloads']);
    });
  });

  describe('buildSubtitleArgs', () => {
    it('should return empty array when subtitles disabled', () => {
      const config = { subtitlesEnabled: false };
      const result = YtdlpCommandBuilder.buildSubtitleArgs(config);
      expect(result).toEqual([]);
    });

    // yt-dlp matches every --sub-langs entry as a case-insensitive full regex,
    // so a bare code must be expanded to also accept YouTube's Script and
    // REGION subtags (en-GB, zh-Hans, zh-Hans-SG, es-419). The subtag groups
    // switch case-sensitivity back on so "en-orig" (original auto captions)
    // and the machine translations of uploaded tracks, named
    // "<target>-<source>" (en-fr, en-zh-SG), stay out. These tests pin the
    // string handed to yt-dlp; Node 20 cannot evaluate the (?-i:...) groups,
    // so the matching itself was checked against yt-dlp's own matcher
    // (orderedSet_from_options with use_regex=True). Do the same after
    // changing the suffix.
    const VARIANT_SUFFIX = '(-(?-i:[A-Z][a-z]{3}))?(-(?-i:[A-Z]{2}|[0-9]{3}))?';

    const subLangsOf = (result) => result[result.indexOf('--sub-langs') + 1];

    it('should include subtitle args when enabled with default language', () => {
      const config = { subtitlesEnabled: true };
      const result = YtdlpCommandBuilder.buildSubtitleArgs(config);
      expect(result).toEqual([
        '--write-sub',
        '--write-auto-sub',
        '--sub-langs', `en${VARIANT_SUFFIX}`,
        '--convert-subs', 'srt',
        '--sleep-subtitles', '5'
      ]);
    });

    it('expands a selected language so its regional and script variants match', () => {
      const config = {
        subtitlesEnabled: true,
        subtitleLanguage: 'es'
      };
      const result = YtdlpCommandBuilder.buildSubtitleArgs(config);
      expect(subLangsOf(result)).toBe(`es${VARIANT_SUFFIX}`);
    });

    it('expands every selected language when several are configured', () => {
      const config = {
        subtitlesEnabled: true,
        subtitleLanguage: 'en,es,fr'
      };
      const result = YtdlpCommandBuilder.buildSubtitleArgs(config);
      expect(subLangsOf(result)).toBe(
        `en${VARIANT_SUFFIX},es${VARIANT_SUFFIX},fr${VARIANT_SUFFIX}`
      );
    });

    it('expands three-letter language codes too', () => {
      const config = {
        subtitlesEnabled: true,
        subtitleLanguage: 'fil'
      };
      const result = YtdlpCommandBuilder.buildSubtitleArgs(config);
      expect(subLangsOf(result)).toBe(`fil${VARIANT_SUFFIX}`);
    });

    it('keeps the Original/Uploaded option as an exact match', () => {
      const config = {
        subtitlesEnabled: true,
        subtitleLanguage: 'en,en-orig'
      };
      const result = YtdlpCommandBuilder.buildSubtitleArgs(config);
      expect(subLangsOf(result)).toBe(`en${VARIANT_SUFFIX},en-orig`);
    });

    it('passes hand-edited regional codes and patterns through unchanged', () => {
      const config = {
        subtitlesEnabled: true,
        subtitleLanguage: 'pt-BR,en.*'
      };
      const result = YtdlpCommandBuilder.buildSubtitleArgs(config);
      expect(subLangsOf(result)).toBe('pt-BR,en.*');
    });

    it('passes the yt-dlp "all" alias through unchanged', () => {
      const config = {
        subtitlesEnabled: true,
        subtitleLanguage: 'all'
      };
      const result = YtdlpCommandBuilder.buildSubtitleArgs(config);
      expect(subLangsOf(result)).toBe('all');
    });

    it('keeps "all" combined with an exclusion as yt-dlp expects it', () => {
      const config = {
        subtitlesEnabled: true,
        subtitleLanguage: 'all,-live_chat'
      };
      const result = YtdlpCommandBuilder.buildSubtitleArgs(config);
      expect(subLangsOf(result)).toBe('all,-live_chat');
    });

    it('trims whitespace around hand-edited language codes', () => {
      const config = {
        subtitlesEnabled: true,
        subtitleLanguage: 'en, zh'
      };
      const result = YtdlpCommandBuilder.buildSubtitleArgs(config);
      expect(subLangsOf(result)).toBe(`en${VARIANT_SUFFIX},zh${VARIANT_SUFFIX}`);
    });

    it('should default to en when language is not specified', () => {
      const config = {
        subtitlesEnabled: true,
        subtitleLanguage: null
      };
      const result = YtdlpCommandBuilder.buildSubtitleArgs(config);
      expect(subLangsOf(result)).toBe(`en${VARIANT_SUFFIX}`);
    });

    it('defaults to en when the value holds only separators and spaces', () => {
      const config = {
        subtitlesEnabled: true,
        subtitleLanguage: ' , '
      };
      const result = YtdlpCommandBuilder.buildSubtitleArgs(config);
      expect(subLangsOf(result)).toBe(`en${VARIANT_SUFFIX}`);
    });
  });

  describe('buildMatchFilters', () => {
    it('uses the members-only clause it is given', () => {
      const result = YtdlpCommandBuilder.buildMatchFilters(null, 'id!~=\'^(?:aaaaaaaaaaa)$\'');
      expect(result).toBe('id!~=\'^(?:aaaaaaaaaaa)$\' & !is_live & live_status!=is_upcoming');
    });

    it('drops the members-only clause when it is given none', () => {
      const result = YtdlpCommandBuilder.buildMatchFilters(null, null);
      expect(result).toBe('!is_live & live_status!=is_upcoming');
    });

    it('should return base filters when no filter config provided', () => {
      const result = YtdlpCommandBuilder.buildMatchFilters();
      expect(result).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming');
    });

    it('should return base filters when filter config is null', () => {
      const result = YtdlpCommandBuilder.buildMatchFilters(null);
      expect(result).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming');
    });

    it('should return base filters when filterConfig.hasGroupingCriteria is false', () => {
      const filterConfig = { hasGroupingCriteria: false };
      const result = YtdlpCommandBuilder.buildMatchFilters(filterConfig);
      expect(result).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming');
    });

    it('should return base filters when filterConfig.hasGroupingCriteria() returns false', () => {
      const filterConfig = { hasGroupingCriteria: () => false };
      const result = YtdlpCommandBuilder.buildMatchFilters(filterConfig);
      expect(result).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming');
    });

    it('should add minimum duration filter when specified', () => {
      const filterConfig = {
        hasGroupingCriteria: true,
        minDuration: 300 // 5 minutes
      };
      const result = YtdlpCommandBuilder.buildMatchFilters(filterConfig);
      expect(result).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming & duration >= 300');
    });

    it('should add maximum duration filter when specified', () => {
      const filterConfig = {
        hasGroupingCriteria: true,
        maxDuration: 600 // 10 minutes
      };
      const result = YtdlpCommandBuilder.buildMatchFilters(filterConfig);
      // Max duration should add 59 seconds to include the full minute
      expect(result).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming & duration <= 659');
    });

    it('should add both min and max duration filters when specified', () => {
      const filterConfig = {
        hasGroupingCriteria: true,
        minDuration: 60, // 1 minute
        maxDuration: 1800 // 30 minutes
      };
      const result = YtdlpCommandBuilder.buildMatchFilters(filterConfig);
      expect(result).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming & duration >= 60 & duration <= 1859');
    });

    it('should add title regex filter when specified', () => {
      const filterConfig = {
        hasGroupingCriteria: true,
        titleFilterRegex: 'tutorial'
      };
      const result = YtdlpCommandBuilder.buildMatchFilters(filterConfig);
      expect(result).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming & title ~= \'tutorial\'');
    });

    it('passes backslashes through unchanged, since yt-dlp does not unescape them', () => {
      const filterConfig = {
        hasGroupingCriteria: true,
        titleFilterRegex: '\\d+' // Match one or more digits
      };
      const result = YtdlpCommandBuilder.buildMatchFilters(filterConfig);
      expect(result).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming & title ~= \'\\d+\'');
    });

    it('escapes ampersands so yt-dlp does not split the filter on them', () => {
      const filterConfig = {
        hasGroupingCriteria: true,
        titleFilterRegex: 'Q&A'
      };
      const result = YtdlpCommandBuilder.buildMatchFilters(filterConfig);
      expect(result).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming & title ~= \'Q\\&A\'');
    });

    it('should escape single quotes in title regex', () => {
      const filterConfig = {
        hasGroupingCriteria: true,
        titleFilterRegex: 'Let\'s Go'
      };
      const result = YtdlpCommandBuilder.buildMatchFilters(filterConfig);
      expect(result).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming & title ~= \'Let\\\'s Go\'');
    });

    it('escapes quotes while keeping backslashes in a complex regex', () => {
      const filterConfig = {
        hasGroupingCriteria: true,
        titleFilterRegex: 'Part \\d+: It\'s Here'
      };
      const result = YtdlpCommandBuilder.buildMatchFilters(filterConfig);
      expect(result).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming & title ~= \'Part \\d+: It\\\'s Here\'');
    });

    it('should combine all filters when specified', () => {
      const filterConfig = {
        hasGroupingCriteria: true,
        minDuration: 120,
        maxDuration: 900,
        titleFilterRegex: 'review'
      };
      const result = YtdlpCommandBuilder.buildMatchFilters(filterConfig);
      expect(result).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming & duration >= 120 & duration <= 959 & title ~= \'review\'');
    });

    it('should handle zero as minimum duration', () => {
      const filterConfig = {
        hasGroupingCriteria: true,
        minDuration: 0
      };
      const result = YtdlpCommandBuilder.buildMatchFilters(filterConfig);
      expect(result).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming & duration >= 0');
    });

    it('should handle zero as maximum duration', () => {
      const filterConfig = {
        hasGroupingCriteria: true,
        maxDuration: 0
      };
      const result = YtdlpCommandBuilder.buildMatchFilters(filterConfig);
      expect(result).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming & duration <= 59');
    });

    it('should ignore null minimum duration', () => {
      const filterConfig = {
        hasGroupingCriteria: true,
        minDuration: null,
        maxDuration: 600
      };
      const result = YtdlpCommandBuilder.buildMatchFilters(filterConfig);
      expect(result).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming & duration <= 659');
    });

    it('should ignore undefined maximum duration', () => {
      const filterConfig = {
        hasGroupingCriteria: true,
        minDuration: 180,
        maxDuration: undefined
      };
      const result = YtdlpCommandBuilder.buildMatchFilters(filterConfig);
      expect(result).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming & duration >= 180');
    });

    it('should handle empty string title regex as no filter', () => {
      const filterConfig = {
        hasGroupingCriteria: true,
        titleFilterRegex: '',
        minDuration: 60
      };
      const result = YtdlpCommandBuilder.buildMatchFilters(filterConfig);
      expect(result).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming & duration >= 60');
    });
  });

  describe('escapeMatchFilterValue', () => {
    it('escapes quotes and ampersands and passes backslashes through', () => {
      expect(YtdlpCommandBuilder.escapeMatchFilterValue('(?i:Tom\'s\\s+&\\s+Jerry\\d)'))
        .toBe('(?i:Tom\\\'s\\s+\\&\\s+Jerry\\d)');
    });
  });

  describe('buildMatchFilterList', () => {
    const BASE = 'availability!=subscriber_only & !is_live & live_status!=is_upcoming';

    it('holds the one channel filter when the channel downloads every video', () => {
      expect(YtdlpCommandBuilder.buildMatchFilterList({ hasGroupingCriteria: () => true, minDuration: 60 }))
        .toEqual([`${BASE} & duration >= 60`]);
    });

    it('holds the base filter without a filter config', () => {
      expect(YtdlpCommandBuilder.buildMatchFilterList(null)).toEqual([BASE]);
    });

    it('holds one filter per title show, each with the channel\'s own filters', () => {
      const filterConfig = {
        hasGroupingCriteria: () => true,
        minDuration: 60,
        titleFilterRegex: 'EN',
        showFilters: [
          { filterRegex: '(?i:BEYBLADE\\s+EN\\s+Episode\\s+(?:[0-9]+))', excludeRegexes: ['(?i:Official\\s+Clip)'] },
          { filterRegex: '(?i:Clip)', excludeRegexes: [] },
        ],
      };
      expect(YtdlpCommandBuilder.buildMatchFilterList(filterConfig)).toEqual([
        `${BASE} & duration >= 60 & title ~= 'EN' & title ~= '(?i:BEYBLADE\\s+EN\\s+Episode\\s+(?:[0-9]+))' & title !~= '(?i:Official\\s+Clip)'`,
        `${BASE} & duration >= 60 & title ~= 'EN' & title ~= '(?i:Clip)'`,
      ]);
    });

    it('escapes quotes and ampersands in show filters and exclude terms', () => {
      const filterConfig = {
        hasGroupingCriteria: () => true,
        showFilters: [{ filterRegex: '(?i:Rock\\s+&\\s+Roll\'s)', excludeRegexes: ['(?i:Q&A\'s)'] }],
      };
      expect(YtdlpCommandBuilder.buildMatchFilterList(filterConfig)).toEqual([
        `${BASE} & title ~= '(?i:Rock\\s+\\&\\s+Roll\\'s)' & title !~= '(?i:Q\\&A\\'s)'`,
      ]);
    });
  });

  describe('getBaseCommandArgs with title shows', () => {
    const BASE = 'availability!=subscriber_only & !is_live & live_status!=is_upcoming';
    const matchFiltersOf = (args) => args.filter((arg, index) => args[index - 1] === '--match-filter');

    it('passes one --match-filter per title show', () => {
      const filterConfig = {
        hasGroupingCriteria: () => true,
        showFilters: [{ filterRegex: '(?i:a)', excludeRegexes: [] }, { filterRegex: '(?i:b)', excludeRegexes: [] }],
      };
      const result = YtdlpCommandBuilder.getBaseCommandArgs('1080', false, null, filterConfig);
      expect(matchFiltersOf(result)).toEqual([
        'availability!=subscriber_only & !is_live & live_status!=is_upcoming & title ~= \'(?i:a)\'',
        'availability!=subscriber_only & !is_live & live_status!=is_upcoming & title ~= \'(?i:b)\'',
      ]);
    });

    it('gives every title show filter the members-only clause it was handed', () => {
      const filterConfig = {
        hasGroupingCriteria: () => true,
        showFilters: [{ filterRegex: '(?i:a)', excludeRegexes: [] }, { filterRegex: '(?i:b)', excludeRegexes: [] }],
      };
      const result = YtdlpCommandBuilder.getBaseCommandArgs('1080', false, null, filterConfig, null, false, { membersFilter: null });
      expect(matchFiltersOf(result)).toEqual([
        '!is_live & live_status!=is_upcoming & title ~= \'(?i:a)\'',
        '!is_live & live_status!=is_upcoming & title ~= \'(?i:b)\'',
      ]);
    });

    it('gives two shows two entries, each with the channel\'s duration and title filters and only its own exclude terms', () => {
      const filterConfig = {
        hasGroupingCriteria: () => true,
        minDuration: 60,
        maxDuration: 600,
        titleFilterRegex: 'EN',
        showFilters: [
          { filterRegex: '(?i:Cartoon\\s+Hour\\s+(?:[0-9]+))', excludeRegexes: ['(?i:Tom\'s\\s+&\\s+Jerry)'] },
          { filterRegex: '(?i:Bob\'s\\s+Show)', excludeRegexes: [] },
        ],
      };
      const result = YtdlpCommandBuilder.getBaseCommandArgs('1080', false, null, filterConfig);
      expect(matchFiltersOf(result)).toEqual([
        `${BASE} & duration >= 60 & duration <= 659 & title ~= 'EN' & title ~= '(?i:Cartoon\\s+Hour\\s+(?:[0-9]+))' & title !~= '(?i:Tom\\'s\\s+\\&\\s+Jerry)'`,
        `${BASE} & duration >= 60 & duration <= 659 & title ~= 'EN' & title ~= '(?i:Bob\\'s\\s+Show)'`,
      ]);
    });

    it('keeps the rest of the command as it is without show filters', () => {
      const channelFilters = { hasGroupingCriteria: () => true, minDuration: 60 };
      const withShows = YtdlpCommandBuilder.getBaseCommandArgs('1080', false, null, {
        ...channelFilters,
        showFilters: [{ filterRegex: '(?i:a)', excludeRegexes: [] }, { filterRegex: '(?i:b)', excludeRegexes: [] }],
      });
      const withoutShows = YtdlpCommandBuilder.getBaseCommandArgs('1080', false, null, channelFilters);
      const filterIndex = withoutShows.indexOf('--match-filter');
      expect(withShows).toEqual([
        ...withoutShows.slice(0, filterIndex),
        '--match-filter', `${BASE} & duration >= 60 & title ~= '(?i:a)'`,
        '--match-filter', `${BASE} & duration >= 60 & title ~= '(?i:b)'`,
        ...withoutShows.slice(filterIndex + 2),
      ]);
    });
  });

  describe('channel download command without show filters', () => {
    const BASE = 'availability!=subscriber_only & !is_live & live_status!=is_upcoming';
    const VIDEO_DIR = '/mock/youtube/output/.youtarr_tmp/%(uploader,channel,uploader_id).80B/%(uploader,channel,uploader_id).80B - %(title).64B - %(id)s';
    // The full command as built at 9699d922, before title shows existed.
    const commandWith = (matchFilter) => [
      '-4',
      '--sleep-requests', '1',
      '--paths', 'temp:/mock/youtube/output/.youtarr_tmp',
      '--cache-dir', '/app/config/.yt-dlp-cache',
      '--windows-filenames',
      '--ffmpeg-location', '/usr/bin/ffmpeg',
      '--socket-timeout', '30',
      '--throttled-rate', '100K',
      '--retries', '2',
      '--fragment-retries', '2',
      '--extractor-retries', '3',
      '--retry-sleep', 'http:5',
      '--newline',
      '--progress',
      '--progress-template',
      '{"percent":"%(progress._percent_str)s","downloaded":"%(progress.downloaded_bytes|0)s","total":"%(progress.total_bytes|0)s","speed":"%(progress.speed|0)s","eta":"%(progress.eta|0)s"}',
      '--output-na-placeholder', 'Unknown Channel',
      '--replace-in-metadata', 'uploader_id', '^@', '',
      '-f', 'bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best',
      '-S', 'res,vcodec:avc',
      '--write-thumbnail',
      '--convert-thumbnails', 'jpg',
      '--download-archive', '/app/config/complete.list',
      '--ignore-errors',
      '--embed-metadata',
      '--write-info-json',
      '--no-write-playlist-metafiles',
      '--extractor-args', 'youtubetab:tab=videos;sort=dd',
      '--match-filter', matchFilter,
      '-o', `${VIDEO_DIR}/%(uploader,channel,uploader_id).80B - %(title).64B [%(id)s].%(ext)s`,
      '--datebefore', 'now',
      '-o', `thumbnail:${VIDEO_DIR}/%(uploader,channel,uploader_id).80B - %(title).64B [%(id)s]`,
      '-o', 'pl_thumbnail:',
      '--exec', `node ${path.resolve(__dirname, '../../videoDownloadPostProcessFiles.js')} {}`,
    ];

    it('builds a channel group\'s command with its filters in one --match-filter', () => {
      const filterConfig = { hasGroupingCriteria: () => true, minDuration: 60, titleFilterRegex: 'EN', showFilters: null };
      expect(YtdlpCommandBuilder.getBaseCommandArgs('1080', false, null, filterConfig))
        .toEqual(commandWith(`${BASE} & duration >= 60 & title ~= 'EN'`));
    });

    it('builds the ungrouped channel command with the base filter', () => {
      expect(YtdlpCommandBuilder.getBaseCommandArgs()).toEqual(commandWith(BASE));
    });

    it('keeps a manual download to its one --match-filter', () => {
      expect(YtdlpCommandBuilder.getBaseCommandArgsForManualDownload()).toEqual(commandWith(BASE));
    });
  });

  describe('getBaseCommandArgs', () => {
    it('passes the members-only clause from its options into the match filter', () => {
      const result = YtdlpCommandBuilder.getBaseCommandArgs('1080', false, null, null, null, false, { membersFilter: null });

      const filterIndex = result.indexOf('--match-filter');
      expect(result[filterIndex + 1]).toBe('!is_live & live_status!=is_upcoming');
    });

    it('should build basic command args with default values', () => {
      const result = YtdlpCommandBuilder.getBaseCommandArgs();

      // Check basic structure
      expect(result).toContain('-4');
      expect(result).toContain('--ffmpeg-location');
      expect(result).toContain('/usr/bin/ffmpeg');
      expect(result).toContain('--socket-timeout');
      expect(result).toContain('30');
      expect(result).toContain('--throttled-rate');
      expect(result).toContain('100K');
      expect(result).toContain('--retries');
      expect(result).toContain('2');
      expect(result).toContain('--fragment-retries');
      expect(result).toContain('2');

      // Check temp path args (fixes permission errors on Docker setups)
      expect(result).toContain('--paths');
      const pathsIndex = result.indexOf('--paths');
      expect(result[pathsIndex + 1]).toMatch(/^temp:/);

      // Check progress template
      expect(result).toContain('--newline');
      expect(result).toContain('--progress');
      expect(result).toContain('--progress-template');

      // Check format selection for 1080p
      const formatIndex = result.indexOf('-f');
      expect(result[formatIndex + 1]).toMatch(/bestvideo\[height<=1080\]/);

      // Check metadata and thumbnail options
      expect(result).toContain('--write-thumbnail');
      expect(result).toContain('--convert-thumbnails');
      expect(result).toContain('jpg');
      expect(result).toContain('--embed-metadata');
      expect(result).toContain('--write-info-json');

      // Check filter for availability and live videos
      const filterIndex = result.indexOf('--match-filter');
      expect(result[filterIndex + 1]).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming');

      // Check output paths
      expect(result).toContain('-o');
      const outputPaths = result.filter((arg, i) => result[i - 1] === '-o');
      expect(outputPaths.length).toBe(3); // main output, thumbnail output, pl_thumbnail

      // Check exec post-processing
      expect(result).toContain('--exec');
      const execIndex = result.indexOf('--exec');
      expect(result[execIndex + 1]).toContain('videoDownloadPostProcessFiles.js');
    });

    it('should use custom resolution when provided', () => {
      const result = YtdlpCommandBuilder.getBaseCommandArgs('720');
      const formatIndex = result.indexOf('-f');
      expect(result[formatIndex + 1]).toMatch(/bestvideo\[height<=720\]/);
    });

    it('should use config resolution when not provided', () => {
      mockConfig.preferredResolution = '480';
      const result = YtdlpCommandBuilder.getBaseCommandArgs();
      const formatIndex = result.indexOf('-f');
      expect(result[formatIndex + 1]).toMatch(/bestvideo\[height<=480\]/);
    });

    it('should include cookies args when cookies are available', () => {
      configModule.getCookiesPath.mockReturnValue('/path/to/cookies.txt');
      const result = YtdlpCommandBuilder.getBaseCommandArgs();
      const cookiesIndex = result.indexOf('--cookies');
      expect(cookiesIndex).toBeGreaterThan(-1);
      expect(result[cookiesIndex + 1]).toBe('/path/to/cookies.txt');
    });

    it('should omit cookies when cookiesEnabled is false', () => {
      configModule.getCookiesPath.mockReturnValue('/cookies/file.txt');

      const result = YtdlpCommandBuilder.getBaseCommandArgsForManualDownload(
        undefined,
        false,
        null,
        false,
        { cookiesEnabled: false }
      );

      expect(result).not.toContain('--cookies');
      expect(result).not.toContain('/cookies/file.txt');
    });

    it('should include sponsorblock args when configured', () => {
      mockConfig.sponsorblockEnabled = true;
      mockConfig.sponsorblockCategories = { sponsor: true };
      mockConfig.sponsorblockAction = 'remove';

      const result = YtdlpCommandBuilder.getBaseCommandArgs();
      expect(result).toContain('--sponsorblock-remove');
      expect(result).toContain('sponsor');
    });

    it('should use correct output templates', () => {
      const result = YtdlpCommandBuilder.getBaseCommandArgs();

      // Find all -o arguments
      const outputIndices = result.reduce((acc, arg, i) => {
        if (arg === '-o') acc.push(i);
        return acc;
      }, []);

      expect(outputIndices.length).toBe(3);

      // Check main output template
      const mainOutput = result[outputIndices[0] + 1];
      expect(mainOutput).toContain('/mock/youtube/output');
      expect(mainOutput).toContain('%(uploader,channel,uploader_id).80B');
      expect(mainOutput).toContain('%(title).64B');
      expect(mainOutput).toContain('%(id)s');
      expect(mainOutput).toContain('%(ext)s');

      // Check thumbnail output template
      const thumbOutput = result[outputIndices[1] + 1];
      expect(thumbOutput).toContain('thumbnail:');
      expect(thumbOutput).toContain('/mock/youtube/output');
      // Thumbnail should use same filename as video (without extension)
      expect(thumbOutput).toContain('%(uploader,channel,uploader_id).80B - %(title).64B [%(id)s]');

      // Check playlist thumbnail is disabled
      const plThumbOutput = result[outputIndices[2] + 1];
      expect(plThumbOutput).toBe('pl_thumbnail:');
    });

    it('should include uploader_id cleanup', () => {
      const result = YtdlpCommandBuilder.getBaseCommandArgs();
      expect(result).toContain('--replace-in-metadata');

      const replaceIndex = result.indexOf('--replace-in-metadata');
      expect(result[replaceIndex + 1]).toBe('uploader_id');
      expect(result[replaceIndex + 2]).toBe('^@');
      expect(result[replaceIndex + 3]).toBe('');
    });

    it('should use config values for timeouts and retries', () => {
      mockConfig.downloadSocketTimeoutSeconds = 60;
      mockConfig.downloadRetryCount = 5;
      mockConfig.downloadThrottledRate = '200K';

      const result = YtdlpCommandBuilder.getBaseCommandArgs();

      expect(result).toContain('--socket-timeout');
      expect(result).toContain('60');
      expect(result).toContain('--throttled-rate');
      expect(result).toContain('200K');
      expect(result).toContain('--retries');
      expect(result).toContain('5');
      expect(result).toContain('--fragment-retries');
      expect(result).toContain('5');
    });

    it('should use default videoCodec when not configured', () => {
      const result = YtdlpCommandBuilder.getBaseCommandArgs();
      const formatIndex = result.indexOf('-f');
      const formatString = result[formatIndex + 1];
      // Default codec at 1080p keeps [ext=mp4] for Plex compatibility
      expect(formatString).toBe('bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should not include --merge-output-format at <=1080p', () => {
      const result = YtdlpCommandBuilder.getBaseCommandArgs('1080');
      expect(result).not.toContain('--merge-output-format');
    });

    it('should include --merge-output-format mp4 at 1440p to keep container MP4 after VP9 remux', () => {
      const result = YtdlpCommandBuilder.getBaseCommandArgs('1440');
      const idx = result.indexOf('--merge-output-format');
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(result[idx + 1]).toBe('mp4');
    });

    it('should include --merge-output-format mp4 at 2160p', () => {
      const result = YtdlpCommandBuilder.getBaseCommandArgs('2160');
      const idx = result.indexOf('--merge-output-format');
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(result[idx + 1]).toBe('mp4');
    });

    it('should use h264 videoCodec when configured', () => {
      mockConfig.videoCodec = 'h264';
      const result = YtdlpCommandBuilder.getBaseCommandArgs();
      const formatIndex = result.indexOf('-f');
      const formatString = result[formatIndex + 1];
      expect(formatString).toContain('[vcodec^=avc]');
      expect(formatString).toBe('bestvideo[height<=1080][ext=mp4][vcodec^=avc]+bestaudio[ext=m4a]/bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should use h265 videoCodec when configured', () => {
      mockConfig.videoCodec = 'h265';
      const result = YtdlpCommandBuilder.getBaseCommandArgs();
      const formatIndex = result.indexOf('-f');
      const formatString = result[formatIndex + 1];
      expect(formatString).toContain('[vcodec^=hev]');
      expect(formatString).toBe('bestvideo[height<=1080][ext=mp4][vcodec^=hev]+bestaudio[ext=m4a]/bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
      // YouTube rarely has HEVC, so the fallback needs the sort to avoid AV1
      const sortIndex = result.indexOf('-S');
      expect(result.slice(sortIndex, sortIndex + 2)).toEqual(['-S', 'res,vcodec:avc']);
    });

    it('should use av1 videoCodec when configured', () => {
      mockConfig.videoCodec = 'av1';
      const result = YtdlpCommandBuilder.getBaseCommandArgs();
      const formatIndex = result.indexOf('-f');
      const formatString = result[formatIndex + 1];
      expect(formatString).toBe('bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
      const sortIndex = result.indexOf('-S');
      expect(result.slice(sortIndex, sortIndex + 2)).toEqual(['-S', 'res,vcodec:av01']);
    });

    it('should use av1 videoCodec at 2160p with the default format and av01 sort args', () => {
      mockConfig.videoCodec = 'av1';
      const result = YtdlpCommandBuilder.getBaseCommandArgs('2160');
      const formatIndex = result.indexOf('-f');
      expect(result[formatIndex + 1]).toBe('bestvideo[height<=2160]+bestaudio[ext=m4a]/best[ext=mp4]/best');
      const sortIndex = result.indexOf('-S');
      expect(result.slice(sortIndex, sortIndex + 2)).toEqual(['-S', 'res,vcodec:av01']);
      const mergeIndex = result.indexOf('--merge-output-format');
      expect(mergeIndex).toBeGreaterThanOrEqual(0);
      expect(result[mergeIndex + 1]).toBe('mp4');
    });

    it('should combine custom resolution with h264 codec', () => {
      mockConfig.videoCodec = 'h264';
      const result = YtdlpCommandBuilder.getBaseCommandArgs('720');
      const formatIndex = result.indexOf('-f');
      const formatString = result[formatIndex + 1];
      expect(formatString).toBe('bestvideo[height<=720][ext=mp4][vcodec^=avc]+bestaudio[ext=m4a]/bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should combine custom resolution with h265 codec', () => {
      mockConfig.videoCodec = 'h265';
      const result = YtdlpCommandBuilder.getBaseCommandArgs('2160');
      const formatIndex = result.indexOf('-f');
      const formatString = result[formatIndex + 1];
      expect(formatString).toBe('bestvideo[height<=2160][ext=mp4][vcodec^=hev]+bestaudio[ext=m4a]/bestvideo[height<=2160][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should use base match filters when no filterConfig provided', () => {
      const result = YtdlpCommandBuilder.getBaseCommandArgs('1080', false, null, null);
      const filterIndex = result.indexOf('--match-filter');
      expect(result[filterIndex + 1]).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming');
    });

    it('should apply filterConfig with minimum duration', () => {
      const filterConfig = {
        hasGroupingCriteria: true,
        minDuration: 300
      };
      const result = YtdlpCommandBuilder.getBaseCommandArgs('1080', false, null, filterConfig);
      const filterIndex = result.indexOf('--match-filter');
      expect(result[filterIndex + 1]).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming & duration >= 300');
    });

    it('should apply filterConfig with maximum duration', () => {
      const filterConfig = {
        hasGroupingCriteria: true,
        maxDuration: 900
      };
      const result = YtdlpCommandBuilder.getBaseCommandArgs('1080', false, null, filterConfig);
      const filterIndex = result.indexOf('--match-filter');
      expect(result[filterIndex + 1]).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming & duration <= 959');
    });

    it('should apply filterConfig with title regex', () => {
      const filterConfig = {
        hasGroupingCriteria: true,
        titleFilterRegex: 'gameplay'
      };
      const result = YtdlpCommandBuilder.getBaseCommandArgs('1080', false, null, filterConfig);
      const filterIndex = result.indexOf('--match-filter');
      expect(result[filterIndex + 1]).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming & title ~= \'gameplay\'');
    });

    it('should apply filterConfig with all filters combined', () => {
      const filterConfig = {
        hasGroupingCriteria: true,
        minDuration: 60,
        maxDuration: 600,
        titleFilterRegex: 'tutorial'
      };
      const result = YtdlpCommandBuilder.getBaseCommandArgs('720', false, null, filterConfig);
      const filterIndex = result.indexOf('--match-filter');
      expect(result[filterIndex + 1]).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming & duration >= 60 & duration <= 659 & title ~= \'tutorial\'');
    });

    it('should work with subfolder and filterConfig together', () => {
      const filterConfig = {
        hasGroupingCriteria: true,
        minDuration: 120
      };
      const result = YtdlpCommandBuilder.getBaseCommandArgs('1080', false, 'MyChannel', filterConfig);

      // Check that subfolder is in output path
      const outputIndex = result.indexOf('-o');
      const mainOutput = result[outputIndex + 1];
      expect(mainOutput).toContain('MyChannel');

      // Check that filter is applied
      const filterIndex = result.indexOf('--match-filter');
      expect(result[filterIndex + 1]).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming & duration >= 120');
    });
  });

  describe('getBaseCommandArgsForManualDownload', () => {
    it('should build command args without duration filter', () => {
      const result = YtdlpCommandBuilder.getBaseCommandArgsForManualDownload();

      // Check that duration filter is NOT included, but live video filtering is
      const filterIndex = result.indexOf('--match-filter');
      expect(result[filterIndex + 1]).toBe('availability!=subscriber_only & !is_live & live_status!=is_upcoming');
    });

    it('uses the members-only clause from its options', () => {
      const result = YtdlpCommandBuilder.getBaseCommandArgsForManualDownload(null, false, null, false, { membersFilter: null });

      const filterIndex = result.indexOf('--match-filter');
      expect(result[filterIndex + 1]).toBe('!is_live & live_status!=is_upcoming');
    });

    it('should otherwise be identical to regular command args', () => {
      const regularArgs = YtdlpCommandBuilder.getBaseCommandArgs();
      const manualArgs = YtdlpCommandBuilder.getBaseCommandArgsForManualDownload();

      // Remove match-filter arguments for comparison
      const regularFiltered = regularArgs.filter((arg, i) =>
        arg !== '--match-filter' && regularArgs[i - 1] !== '--match-filter'
      );
      const manualFiltered = manualArgs.filter((arg, i) =>
        arg !== '--match-filter' && manualArgs[i - 1] !== '--match-filter'
      );

      expect(regularFiltered).toEqual(manualFiltered);
    });

    it('should use custom resolution when provided', () => {
      const result = YtdlpCommandBuilder.getBaseCommandArgsForManualDownload('2160');
      const formatIndex = result.indexOf('-f');
      expect(result[formatIndex + 1]).toMatch(/bestvideo\[height<=2160\]/);
    });

    it('should include cookies args when available', () => {
      configModule.getCookiesPath.mockReturnValue('/cookies/file.txt');
      const result = YtdlpCommandBuilder.getBaseCommandArgsForManualDownload();
      const cookiesIndex = result.indexOf('--cookies');
      expect(cookiesIndex).toBeGreaterThan(-1);
      expect(result[cookiesIndex + 1]).toBe('/cookies/file.txt');
    });

    it('should include sponsorblock args when configured', () => {
      mockConfig.sponsorblockEnabled = true;
      mockConfig.sponsorblockCategories = {
        sponsor: true,
        selfpromo: true
      };
      mockConfig.sponsorblockAction = 'mark';
      mockConfig.sponsorblockApiUrl = 'https://api.example.com';

      const result = YtdlpCommandBuilder.getBaseCommandArgsForManualDownload();
      expect(result).toContain('--sponsorblock-mark');
      expect(result).toContain('sponsor,selfpromo');
      expect(result).toContain('--sponsorblock-api');
      expect(result).toContain('https://api.example.com');
    });

    it('should handle all same configuration options as regular download', () => {
      mockConfig.downloadSocketTimeoutSeconds = 45;
      mockConfig.downloadRetryCount = 3;
      mockConfig.downloadThrottledRate = '150K';
      mockConfig.preferredResolution = '360';

      const result = YtdlpCommandBuilder.getBaseCommandArgsForManualDownload();

      expect(result).toContain('--socket-timeout');
      expect(result).toContain('45');
      expect(result).toContain('--throttled-rate');
      expect(result).toContain('150K');
      expect(result).toContain('--retries');
      expect(result).toContain('3');
      expect(result).toContain('--fragment-retries');
      expect(result).toContain('3');

      const formatIndex = result.indexOf('-f');
      expect(result[formatIndex + 1]).toMatch(/bestvideo\[height<=360\]/);
    });

    it('should use default videoCodec when not configured', () => {
      const result = YtdlpCommandBuilder.getBaseCommandArgsForManualDownload();
      const formatIndex = result.indexOf('-f');
      const formatString = result[formatIndex + 1];
      expect(formatString).toBe('bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should not include --merge-output-format at <=1080p', () => {
      const result = YtdlpCommandBuilder.getBaseCommandArgsForManualDownload('1080');
      expect(result).not.toContain('--merge-output-format');
    });

    it('should include --merge-output-format mp4 at 2160p', () => {
      const result = YtdlpCommandBuilder.getBaseCommandArgsForManualDownload('2160');
      const idx = result.indexOf('--merge-output-format');
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(result[idx + 1]).toBe('mp4');
    });

    it('should use h264 videoCodec when configured', () => {
      mockConfig.videoCodec = 'h264';
      const result = YtdlpCommandBuilder.getBaseCommandArgsForManualDownload();
      const formatIndex = result.indexOf('-f');
      const formatString = result[formatIndex + 1];
      expect(formatString).toContain('[vcodec^=avc]');
      expect(formatString).toBe('bestvideo[height<=1080][ext=mp4][vcodec^=avc]+bestaudio[ext=m4a]/bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should use h265 videoCodec when configured', () => {
      mockConfig.videoCodec = 'h265';
      const result = YtdlpCommandBuilder.getBaseCommandArgsForManualDownload();
      const formatIndex = result.indexOf('-f');
      const formatString = result[formatIndex + 1];
      expect(formatString).toContain('[vcodec^=hev]');
      expect(formatString).toBe('bestvideo[height<=1080][ext=mp4][vcodec^=hev]+bestaudio[ext=m4a]/bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
      const sortIndex = result.indexOf('-S');
      expect(result.slice(sortIndex, sortIndex + 2)).toEqual(['-S', 'res,vcodec:avc']);
    });

    it('should use av1 videoCodec when configured', () => {
      mockConfig.videoCodec = 'av1';
      const result = YtdlpCommandBuilder.getBaseCommandArgsForManualDownload();
      const formatIndex = result.indexOf('-f');
      const formatString = result[formatIndex + 1];
      expect(formatString).toBe('bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
      const sortIndex = result.indexOf('-S');
      expect(result.slice(sortIndex, sortIndex + 2)).toEqual(['-S', 'res,vcodec:av01']);
    });

    it('should combine custom resolution with h264 codec', () => {
      mockConfig.videoCodec = 'h264';
      const result = YtdlpCommandBuilder.getBaseCommandArgsForManualDownload('480');
      const formatIndex = result.indexOf('-f');
      const formatString = result[formatIndex + 1];
      expect(formatString).toBe('bestvideo[height<=480][ext=mp4][vcodec^=avc]+bestaudio[ext=m4a]/bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });

    it('should combine custom resolution with h265 codec', () => {
      mockConfig.videoCodec = 'h265';
      const result = YtdlpCommandBuilder.getBaseCommandArgsForManualDownload('1440');
      const formatIndex = result.indexOf('-f');
      const formatString = result[formatIndex + 1];
      expect(formatString).toBe('bestvideo[height<=1440][ext=mp4][vcodec^=hev]+bestaudio[ext=m4a]/bestvideo[height<=1440][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
    });
  });

  describe('Template Constants', () => {
    it('should generate consistent file and folder names', () => {
      const result = YtdlpCommandBuilder.getBaseCommandArgs();

      // Find the main output template
      const outputIndex = result.indexOf('-o');
      const mainOutput = result[outputIndex + 1];

      // Check that output contains the expected template patterns
      expect(mainOutput).toContain('/mock/youtube/output');
      expect(mainOutput).toContain('%(uploader,channel,uploader_id).80B');

      // Folder should have channel - title - id format
      expect(mainOutput).toContain('%(uploader,channel,uploader_id).80B - %(title).64B - %(id)s');

      // File should have channel - title [id].ext format
      expect(mainOutput).toContain('%(uploader,channel,uploader_id).80B - %(title).64B [%(id)s].%(ext)s');
    });
  });

  describe('Edge Cases', () => {
    it('should handle missing config values with defaults', () => {
      mockConfig = {};
      configModule.getConfig.mockReturnValue(mockConfig);

      const result = YtdlpCommandBuilder.getBaseCommandArgs();

      // Should use default values
      expect(result).toContain('30'); // default socket timeout
      expect(result).toContain('100K'); // default throttled rate
      expect(result).toContain('2'); // default retry count

      // Should default to 1080p resolution
      const formatIndex = result.indexOf('-f');
      expect(result[formatIndex + 1]).toMatch(/bestvideo\[height<=1080\]/);
    });

    it('should handle null config gracefully', () => {
      configModule.getConfig.mockReturnValue({});

      // Should not throw and use defaults
      expect(() => YtdlpCommandBuilder.getBaseCommandArgs()).not.toThrow();

      const result = YtdlpCommandBuilder.getBaseCommandArgs();
      expect(Array.isArray(result)).toBe(true);
      expect(result.length).toBeGreaterThan(0);

      // Should use default resolution of 1080
      const formatIndex = result.indexOf('-f');
      expect(result[formatIndex + 1]).toMatch(/bestvideo\[height<=1080\]/);
    });

    it('should convert numeric config values to strings', () => {
      mockConfig.downloadSocketTimeoutSeconds = 45;
      mockConfig.downloadRetryCount = 3;

      const result = YtdlpCommandBuilder.getBaseCommandArgs();

      // All args should be strings
      result.forEach(arg => {
        expect(typeof arg).toBe('string');
      });

      expect(result).toContain('45');
      expect(result).toContain('3');
    });
  });

  describe('buildCommonArgs — IP family', () => {
    test('adds -4 when ytdlpIpFamily is "ipv4"', () => {
      configModule.getConfig.mockReturnValue({ ...mockConfig, ytdlpIpFamily: 'ipv4' });
      const args = YtdlpCommandBuilder.buildCommonArgs(configModule.getConfig());
      expect(args).toContain('-4');
      expect(args).not.toContain('-6');
    });

    test('adds -6 when ytdlpIpFamily is "ipv6"', () => {
      configModule.getConfig.mockReturnValue({ ...mockConfig, ytdlpIpFamily: 'ipv6' });
      const args = YtdlpCommandBuilder.buildCommonArgs(configModule.getConfig());
      expect(args).toContain('-6');
      expect(args).not.toContain('-4');
    });

    test('adds neither -4 nor -6 when ytdlpIpFamily is "auto"', () => {
      configModule.getConfig.mockReturnValue({ ...mockConfig, ytdlpIpFamily: 'auto' });
      const args = YtdlpCommandBuilder.buildCommonArgs(configModule.getConfig());
      expect(args).not.toContain('-4');
      expect(args).not.toContain('-6');
    });

    test('defaults to -4 when ytdlpIpFamily is undefined (backwards compat)', () => {
      const cfg = { ...mockConfig };
      delete cfg.ytdlpIpFamily;
      const args = YtdlpCommandBuilder.buildCommonArgs(cfg);
      expect(args).toContain('-4');
    });
  });

  describe('buildCommonArgs — download rate limit', () => {
    test('appends --limit-rate when ytdlpDownloadRateLimit is set', () => {
      configModule.getConfig.mockReturnValue({ ...mockConfig, ytdlpDownloadRateLimit: '5M' });
      const args = YtdlpCommandBuilder.buildCommonArgs(configModule.getConfig());
      const i = args.indexOf('--limit-rate');
      expect(i).toBeGreaterThanOrEqual(0);
      expect(args[i + 1]).toBe('5M');
    });

    test('omits --limit-rate when ytdlpDownloadRateLimit is empty', () => {
      configModule.getConfig.mockReturnValue({ ...mockConfig, ytdlpDownloadRateLimit: '' });
      const args = YtdlpCommandBuilder.buildCommonArgs(configModule.getConfig());
      expect(args).not.toContain('--limit-rate');
    });

    test('omits --limit-rate when ytdlpDownloadRateLimit is undefined', () => {
      const cfg = { ...mockConfig };
      delete cfg.ytdlpDownloadRateLimit;
      const args = YtdlpCommandBuilder.buildCommonArgs(cfg);
      expect(args).not.toContain('--limit-rate');
    });
  });

  describe('buildCommonArgs — yt-dlp cache', () => {
    test('points --cache-dir at the config volume', () => {
      const args = YtdlpCommandBuilder.buildCommonArgs(mockConfig);
      const i = args.indexOf('--cache-dir');
      expect(args[i + 1]).toBe('/app/config/.yt-dlp-cache');
    });
  });

  describe('download archive path', () => {
    test('channel downloads use the absolute archive path', () => {
      const args = YtdlpCommandBuilder.getBaseCommandArgs();
      const i = args.indexOf('--download-archive');
      expect(args[i + 1]).toBe('/app/config/complete.list');
    });

    test('manual downloads use the absolute archive path', () => {
      const args = YtdlpCommandBuilder.getBaseCommandArgsForManualDownload();
      const i = args.indexOf('--download-archive');
      expect(args[i + 1]).toBe('/app/config/complete.list');
    });
  });

  describe('buildCommonArgs — custom args isolation', () => {
    test('does NOT include custom args (they are appended by each builder, not by buildCommonArgs)', () => {
      configModule.getConfig.mockReturnValue({
        ...mockConfig,
        ytdlpCustomArgs: '--concurrent-fragments 4',
      });
      const args = YtdlpCommandBuilder.buildCommonArgs(configModule.getConfig());
      expect(args).not.toContain('--concurrent-fragments');
    });
  });

  describe('buildCustomArgs', () => {
    test('returns empty array when ytdlpCustomArgs is empty / unset', () => {
      expect(YtdlpCommandBuilder.buildCustomArgs({ ytdlpCustomArgs: '' })).toEqual([]);
      expect(YtdlpCommandBuilder.buildCustomArgs({})).toEqual([]);
    });

    test('returns tokenized args when valid', () => {
      expect(
        YtdlpCommandBuilder.buildCustomArgs({ ytdlpCustomArgs: '--concurrent-fragments 4' })
      ).toEqual(['--concurrent-fragments', '4']);
    });

    test('drops a blocked flag but keeps the allowed flags around it, and warns', () => {
      const logger = require('../../../logger');
      const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {});
      const result = YtdlpCommandBuilder.buildCustomArgs({
        ytdlpCustomArgs: '--concurrent-fragments 4 --exec rm --retries 5',
      });
      expect(result).toEqual(['--concurrent-fragments', '4', '--retries', '5']);
      expect(warnSpy).toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    test('the warn log names the skipped option but never its value', () => {
      const logger = require('../../../logger');
      const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {});
      YtdlpCommandBuilder.buildCustomArgs({ ytdlpCustomArgs: '--exec SECRETCMD123' });
      const logged = JSON.stringify(warnSpy.mock.calls);
      expect(logged).toContain('--exec');
      expect(logged).not.toContain('SECRETCMD123');
      warnSpy.mockRestore();
    });

    test('the warn log never includes a stray token that follows an unknown option', () => {
      const logger = require('../../../logger');
      const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {});
      YtdlpCommandBuilder.buildCustomArgs({ ytdlpCustomArgs: '--made-up-opt hunter2SECRET' });
      const logged = JSON.stringify(warnSpy.mock.calls);
      expect(logged).not.toContain('hunter2SECRET');
      warnSpy.mockRestore();
    });

    test('drops args with an unterminated quote and logs a warning', () => {
      const logger = require('../../../logger');
      const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {});
      const result = YtdlpCommandBuilder.buildCustomArgs({
        ytdlpCustomArgs: '--user-agent \'unterminated',
      });
      expect(result).toEqual([]);
      expect(warnSpy).toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    test('drops a flag that bypassed the old denylist via --flag=value form', () => {
      const logger = require('../../../logger');
      const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {});
      const result = YtdlpCommandBuilder.buildCustomArgs({
        ytdlpCustomArgs: '--exec=evil',
      });
      expect(result).toEqual([]);
      expect(warnSpy).toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    test('resolves an abbreviated allowed flag to its canonical name', () => {
      expect(
        YtdlpCommandBuilder.buildCustomArgs({ ytdlpCustomArgs: '-N 4 --embed-th' })
      ).toEqual(['--concurrent-fragments', '4', '--embed-thumbnail']);
    });
  });

  describe('custom args ordering — yt-dlp last-wins', () => {
    test('getBaseCommandArgs appends custom args AFTER managed --retries so user override wins', () => {
      mockConfig.downloadRetryCount = 2;
      mockConfig.ytdlpCustomArgs = '--retries 5';
      const args = YtdlpCommandBuilder.getBaseCommandArgs();

      // Both --retries should appear; the user's value must be the LAST one
      const retriesIndices = args.reduce((acc, a, i) => (a === '--retries' ? [...acc, i] : acc), []);
      expect(retriesIndices.length).toBe(2);
      const lastRetriesIdx = retriesIndices[retriesIndices.length - 1];
      expect(args[lastRetriesIdx + 1]).toBe('5');
    });

    test('getBaseCommandArgs appends custom args AFTER managed --fragment-retries so user override wins', () => {
      mockConfig.downloadRetryCount = 2;
      mockConfig.ytdlpCustomArgs = '--fragment-retries 10';
      const args = YtdlpCommandBuilder.getBaseCommandArgs();

      const idxs = args.reduce((acc, a, i) => (a === '--fragment-retries' ? [...acc, i] : acc), []);
      expect(idxs.length).toBe(2);
      expect(args[idxs[idxs.length - 1] + 1]).toBe('10');
    });

    test('getBaseCommandArgsForManualDownload appends custom args AFTER managed --retries', () => {
      mockConfig.downloadRetryCount = 2;
      mockConfig.ytdlpCustomArgs = '--retries 7';
      const args = YtdlpCommandBuilder.getBaseCommandArgsForManualDownload();

      const idxs = args.reduce((acc, a, i) => (a === '--retries' ? [...acc, i] : acc), []);
      expect(idxs.length).toBe(2);
      expect(args[idxs[idxs.length - 1] + 1]).toBe('7');
    });

    test('getBaseCommandArgs ends with custom args (last tokens in array)', () => {
      mockConfig.ytdlpCustomArgs = '--concurrent-fragments 4';
      const args = YtdlpCommandBuilder.getBaseCommandArgs();
      expect(args.slice(-2)).toEqual(['--concurrent-fragments', '4']);
    });

    test('buildSearchArgs places custom args before the search operand', () => {
      mockConfig.ytdlpCustomArgs = '--concurrent-fragments 4';
      const args = YtdlpCommandBuilder.buildSearchArgs('test', 5);
      // Last token must still be the search operand
      expect(args[args.length - 1]).toBe('ytsearch5:test');
      // Custom args must appear, and immediately before the operand
      expect(args.slice(-3, -1)).toEqual(['--concurrent-fragments', '4']);
    });

    test('buildThumbnailDownloadArgs places custom args before the URL operand', () => {
      mockConfig.ytdlpCustomArgs = '--concurrent-fragments 4';
      const args = YtdlpCommandBuilder.buildThumbnailDownloadArgs('https://x/y', '/tmp/out');
      expect(args[args.length - 1]).toBe('https://x/y');
      expect(args.slice(-3, -1)).toEqual(['--concurrent-fragments', '4']);
    });

    test('buildMetadataFetchArgs places custom args before the URL operand', () => {
      mockConfig.ytdlpCustomArgs = '--concurrent-fragments 4';
      const args = YtdlpCommandBuilder.buildMetadataFetchArgs('https://x/y');
      expect(args[args.length - 1]).toBe('https://x/y');
      expect(args.slice(-3, -1)).toEqual(['--concurrent-fragments', '4']);
    });

    test('buildMetadataFetchArgs dumps a single JSON document by default', () => {
      const args = YtdlpCommandBuilder.buildMetadataFetchArgs('https://x/y');
      expect(args).toContain('--dump-single-json');
      expect(args).not.toContain('--lazy-playlist');
    });

    test('buildMetadataFetchArgs passes the configured cookies by default', () => {
      configModule.getCookiesPath.mockReturnValue('/cookies/file.txt');
      const args = YtdlpCommandBuilder.buildMetadataFetchArgs('https://x/y', { flatPlaylist: true });
      expect(args).toEqual(expect.arrayContaining(['--cookies', '/cookies/file.txt']));
    });

    test('buildMetadataFetchArgs omits cookies when cookiesEnabled is false', () => {
      configModule.getCookiesPath.mockReturnValue('/cookies/file.txt');
      const args = YtdlpCommandBuilder.buildMetadataFetchArgs('https://x/y', { flatPlaylist: true, cookiesEnabled: false });
      expect(args).not.toContain('--cookies');
    });

    test('buildMetadataFetchArgs streams one JSON line per entry when streamEntries is set', () => {
      const args = YtdlpCommandBuilder.buildMetadataFetchArgs('https://x/y', { flatPlaylist: true, streamEntries: true });
      expect(args).toEqual(expect.arrayContaining(['--dump-json', '--lazy-playlist']));
      expect(args).not.toContain('--dump-single-json');
    });

    test('buildMetadataFetchArgs prints one JSON line per entry without lazy mode when entryPerLine is set', () => {
      const args = YtdlpCommandBuilder.buildMetadataFetchArgs('https://x/y', { flatPlaylist: true, entryPerLine: true });
      expect(args).toContain('--dump-json');
      expect(args).not.toContain('--lazy-playlist');
      expect(args).not.toContain('--dump-single-json');
    });
  });

  describe('cookie player clients', () => {
    const MANAGED_TOKEN = 'youtube:player_client=default,mweb,web_safari';
    const youtubeTokens = (args) => args.filter((a) => /^youtube:/i.test(a));

    test('getBaseCommandArgs selects the cookie player clients when cookies are enabled', () => {
      configModule.getCookiesPath.mockReturnValue('/path/to/cookies.txt');
      const args = YtdlpCommandBuilder.getBaseCommandArgs();

      const idx = args.indexOf(MANAGED_TOKEN);
      expect(idx).toBeGreaterThan(0);
      expect(args[idx - 1]).toBe('--extractor-args');
    });

    test('getBaseCommandArgs leaves player clients to yt-dlp when cookies are disabled', () => {
      configModule.getCookiesPath.mockReturnValue(null);
      const args = YtdlpCommandBuilder.getBaseCommandArgs();

      expect(youtubeTokens(args)).toEqual([]);
    });

    test('getBaseCommandArgsForManualDownload selects the cookie player clients when cookies are enabled', () => {
      configModule.getCookiesPath.mockReturnValue('/path/to/cookies.txt');
      const args = YtdlpCommandBuilder.getBaseCommandArgsForManualDownload();

      expect(args).toContain(MANAGED_TOKEN);
    });

    test('keeps the managed youtubetab extractor args alongside the youtube player clients', () => {
      configModule.getCookiesPath.mockReturnValue('/path/to/cookies.txt');
      const args = YtdlpCommandBuilder.getBaseCommandArgs();

      expect(args).toContain('youtubetab:tab=videos;sort=dd');
      expect(youtubeTokens(args)).toHaveLength(1);
    });

    test('folds the player clients into a user-supplied youtube: extractor arg so neither is lost', () => {
      configModule.getCookiesPath.mockReturnValue('/path/to/cookies.txt');
      mockConfig.ytdlpCustomArgs = '--extractor-args youtube:lang=en';
      const args = YtdlpCommandBuilder.getBaseCommandArgs();

      expect(youtubeTokens(args)).toEqual(['youtube:lang=en;player_client=default,mweb,web_safari']);
    });

    test('lets a user-supplied player_client override the managed list', () => {
      configModule.getCookiesPath.mockReturnValue('/path/to/cookies.txt');
      mockConfig.ytdlpCustomArgs = '--extractor-args youtube:player_client=web_safari';
      const args = YtdlpCommandBuilder.getBaseCommandArgs();

      expect(youtubeTokens(args)).toEqual(['youtube:player_client=web_safari']);
    });

    test('still ends with unrelated custom args so yt-dlp last-wins holds', () => {
      configModule.getCookiesPath.mockReturnValue('/path/to/cookies.txt');
      mockConfig.ytdlpCustomArgs = '--concurrent-fragments 4';
      const args = YtdlpCommandBuilder.getBaseCommandArgs();

      expect(args).toContain(MANAGED_TOKEN);
      expect(args.slice(-2)).toEqual(['--concurrent-fragments', '4']);
    });

    test('buildMetadataFetchArgs selects the cookie player clients for a single-video fetch', () => {
      configModule.getCookiesPath.mockReturnValue('/path/to/cookies.txt');
      const args = YtdlpCommandBuilder.buildMetadataFetchArgs('https://www.youtube.com/watch?v=abc');

      expect(args).toContain(MANAGED_TOKEN);
    });

    test('buildMetadataFetchArgs with cookiesEnabled false sends neither the cookies nor their player clients', () => {
      configModule.getCookiesPath.mockReturnValue('/path/to/cookies.txt');
      const url = 'https://www.youtube.com/watch?v=abc';

      const cookieless = YtdlpCommandBuilder.buildMetadataFetchArgs(url, { cookiesEnabled: false });
      const byDefault = YtdlpCommandBuilder.buildMetadataFetchArgs(url);

      expect(cookieless).not.toContain('--cookies');
      expect(youtubeTokens(cookieless)).toEqual([]);
      expect(byDefault).toEqual(expect.arrayContaining(['--cookies', '/path/to/cookies.txt', MANAGED_TOKEN]));
    });

    test('buildMetadataFetchArgs skips the player clients for flat playlist listings', () => {
      configModule.getCookiesPath.mockReturnValue('/path/to/cookies.txt');
      const args = YtdlpCommandBuilder.buildMetadataFetchArgs('https://www.youtube.com/@chan/videos', {
        flatPlaylist: true,
        extractorArgs: 'youtubetab:approximate_date',
      });

      expect(youtubeTokens(args)).toEqual([]);
      expect(args).toContain('youtubetab:approximate_date');
    });
  });
});
