/* eslint-env jest */
jest.mock('../../modules/filenamePreview', () => ({
  previewTemplate: jest.fn(),
  validateTemplate: jest.fn().mockResolvedValue({ ok: true }),
  isTimeoutError: jest.fn(() => false),
}));
jest.mock('../../models/subfolder', () => ({ findAll: jest.fn(), findOne: jest.fn(), count: jest.fn() }));

const TIMEOUT_MESSAGE =
  'The filename template could not be checked: yt-dlp took longer than 20 seconds. ' +
  'The server may be busy; try again in a moment.';

const express = require('express');
const supertest = require('supertest');

const createConfigRoutes = require('../config');
const filenamePreview = require('../../modules/filenamePreview');
const Subfolder = require('../../models/subfolder');
const libraryLayouts = require('../../modules/tvShows/libraryLayouts');

const LOGGING_STATUS = {
  envLevel: 'info',
  file: { enabled: true, directory: '/app/config/logs', maxSizeBytes: 10485760, maxFiles: 5, error: null },
};

function makeApp() {
  const app = express();
  app.use(express.json());
  // Attach a minimal logger BEFORE routes so req.log is available in handlers
  app.use((req, _res, next) => {
    req.log = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    next();
  });
  const verifyToken = (req, _res, next) => next();
  const configModule = {
    _config: {
      passwordHash: 'hash',
      username: 'user',
      ytdlpLastChecked: null,
      ytdlpLastUpdated: null,
      ytdlpLastResult: null,
      rescanLastRun: null,
      videoFilenamePrefix: '%(uploader,channel,uploader_id).80B - %(title).76B',
    },
    getConfig: jest.fn(function () { return this._config; }),
    updateConfig: jest.fn(function (next) { this._config = next; }),
    getCookiesStatus: jest.fn(),
    getCookiesPath: jest.fn(() => null),
    isElfhostedPlatform: jest.fn(() => false),
    writeCustomCookiesFile: jest.fn(),
    deleteCustomCookiesFile: jest.fn(),
    getStorageStatus: jest.fn(),
    getImagePath: jest.fn(),
  };
  const validateEnvAuthCredentials = () => false;
  // No-op rate limiter for tests
  const filenamePreviewRateLimiter = (_req, _res, next) => next();
  const cookieTestRateLimiter = (_req, _res, next) => next();
  const cookieDetails = { getDetails: jest.fn(() => null) };
  const cookieTest = {
    run: jest.fn(),
    isBusyError: jest.fn((error) => error?.code === 'COOKIE_TEST_IN_PROGRESS'),
  };
  const getLoggingStatus = jest.fn(() => LOGGING_STATUS);
  const folderChoice = { videosFolderProblem: jest.fn(() => null) };
  app.use(createConfigRoutes({
    verifyToken,
    configModule,
    validateEnvAuthCredentials,
    isWslEnvironment: false,
    filenamePreviewRateLimiter,
    cookieDetails,
    cookieTest,
    cookieTestRateLimiter,
    getLoggingStatus,
    folderChoice,
  }));
  // eslint-disable-next-line no-unused-vars -- Express identifies error handlers by 4-arg arity.
  app.use((err, _req, res, _next) => {
    res.status(500).json({ error: err.message });
  });
  return { app, configModule, cookieDetails, cookieTest, folderChoice };
}

beforeEach(() => {
  filenamePreview.validateTemplate.mockReset();
  filenamePreview.validateTemplate.mockResolvedValue({ ok: true });
  filenamePreview.previewTemplate.mockReset();
  filenamePreview.isTimeoutError.mockReset();
  filenamePreview.isTimeoutError.mockReturnValue(false);
});

describe('externally managed cookie routes', () => {
  let originalSource;
  beforeEach(() => {
    originalSource = process.env.YOUTARR_COOKIES_FILE;
    process.env.YOUTARR_COOKIES_FILE = '/external/cookies.txt';
  });
  afterEach(() => {
    if (originalSource === undefined) delete process.env.YOUTARR_COOKIES_FILE;
    else process.env.YOUTARR_COOKIES_FILE = originalSource;
  });

  test('rejects uploads without replacing saved cookies or enabling cookie use', async () => {
    const { app, configModule } = makeApp();
    const res = await supertest(app).post('/api/cookies/upload')
      .attach('cookieFile', Buffer.from('# Netscape HTTP Cookie File'), 'cookies.txt');
    expect(res.status).toBe(409);
    expect(configModule.writeCustomCookiesFile).not.toHaveBeenCalled();
  });

  test('rejects deletion without removing previously uploaded cookies', async () => {
    const { app, configModule } = makeApp();
    const res = await supertest(app).delete('/api/cookies');
    expect(res.status).toBe(409);
    expect(configModule.deleteCustomCookiesFile).not.toHaveBeenCalled();
  });
});

describe('GET /api/cookies/status', () => {
  const details = {
    loginCookiesFound: 10,
    sessionLoginCookies: 0,
    expiredLoginCookies: 0,
    earliestExpiry: '2027-10-19T03:13:08.000Z',
    earliestExpiryName: 'HSID',
    lastModified: '2026-09-18T22:40:30.384Z',
  };

  test('includes details for the active cookie file', async () => {
    const { app, configModule, cookieDetails } = makeApp();
    configModule.getCookiesStatus.mockReturnValue({ cookiesEnabled: true, customCookiesUploaded: true, customFileExists: true });
    configModule.getCookiesPath.mockReturnValue('/app/config/cookies.user.txt');
    cookieDetails.getDetails.mockReturnValue(details);

    const res = await supertest(app).get('/api/cookies/status');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ cookiesEnabled: true, customCookiesUploaded: true, customFileExists: true, details });
    expect(cookieDetails.getDetails).toHaveBeenCalledWith('/app/config/cookies.user.txt');
  });

  test('returns null details when no cookie file is active', async () => {
    const { app, configModule } = makeApp();
    configModule.getCookiesStatus.mockReturnValue({ cookiesEnabled: false, customCookiesUploaded: false, customFileExists: false });

    const res = await supertest(app).get('/api/cookies/status');

    expect(res.body.details).toBeNull();
  });
});

describe('cookie upload and delete responses', () => {
  const details = { loginCookiesFound: 10, sessionLoginCookies: 0, expiredLoginCookies: 0,
    earliestExpiry: null, earliestExpiryName: null, lastModified: '2026-09-25T00:00:00.000Z' };

  test('upload returns cookie status with details for the new file', async () => {
    const { app, configModule, cookieDetails } = makeApp();
    configModule.getCookiesStatus.mockReturnValue({ cookiesEnabled: true, customCookiesUploaded: true, customFileExists: true });
    configModule.getCookiesPath.mockReturnValue('/app/config/cookies.user.txt');
    cookieDetails.getDetails.mockReturnValue(details);

    const res = await supertest(app).post('/api/cookies/upload')
      .attach('cookieFile', Buffer.from('# Netscape HTTP Cookie File\n'), 'cookies.txt');

    expect(res.status).toBe(200);
    expect(res.body.cookieStatus.details).toEqual(details);
  });

  test('delete returns cookie status with null details', async () => {
    const { app, configModule } = makeApp();
    configModule.getCookiesStatus.mockReturnValue({ cookiesEnabled: true, customCookiesUploaded: false, customFileExists: false });

    const res = await supertest(app).delete('/api/cookies');

    expect(res.status).toBe(200);
    expect(res.body.cookieStatus).toHaveProperty('details', null);
  });
});

describe('POST /api/cookies/test', () => {
  test('returns 400 when no cookie file is active', async () => {
    const { app, cookieTest } = makeApp();

    const res = await supertest(app).post('/api/cookies/test');

    expect(res.status).toBe(400);
    expect(res.body.error).toEqual(expect.any(String));
    expect(cookieTest.run).not.toHaveBeenCalled();
  });

  test('returns a successful test result with 200', async () => {
    const { app, configModule, cookieTest } = makeApp();
    configModule.getCookiesPath.mockReturnValue('/app/config/cookies.user.txt');
    cookieTest.run.mockResolvedValue({ ok: true, message: 'Signed in.' });

    const res = await supertest(app).post('/api/cookies/test');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, message: 'Signed in.' });
  });

  test('returns a failed test result with 200', async () => {
    const { app, configModule, cookieTest } = makeApp();
    configModule.getCookiesPath.mockReturnValue('/app/config/cookies.user.txt');
    cookieTest.run.mockResolvedValue({ ok: false, code: 'EXPIRED_COOKIES', error: 'Not signed in.' });

    const res = await supertest(app).post('/api/cookies/test');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: false, code: 'EXPIRED_COOKIES', error: 'Not signed in.' });
  });

  test('returns 409 while another test is running', async () => {
    const { app, configModule, cookieTest } = makeApp();
    configModule.getCookiesPath.mockReturnValue('/app/config/cookies.user.txt');
    cookieTest.run.mockRejectedValue(Object.assign(new Error('busy'), { code: 'COOKIE_TEST_IN_PROGRESS' }));

    const res = await supertest(app).post('/api/cookies/test');

    expect(res.status).toBe(409);
  });

  test('returns 500 when the test throws unexpectedly', async () => {
    const { app, configModule, cookieTest } = makeApp();
    configModule.getCookiesPath.mockReturnValue('/app/config/cookies.user.txt');
    cookieTest.run.mockRejectedValue(new Error('boom'));

    const res = await supertest(app).post('/api/cookies/test');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to run cookie test' });
  });
});

describe('GET /getconfig', () => {
  test('leaves out the download feed token, which only its own session route returns', async () => {
    const { app, configModule } = makeApp();
    configModule._config.downloadsFeedToken = 'saved-token';
    const res = await supertest(app).get('/getconfig');
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty('downloadsFeedToken');
  });

  test('leaves out the Sonarr/Radarr bridge key but returns the bridge settings', async () => {
    const { app, configModule } = makeApp();
    configModule._config.arrBridgeApiKey = 'saved-key';
    configModule._config.arrBridgeEnabled = true;
    const res = await supertest(app).get('/getconfig');
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty('arrBridgeApiKey');
    expect(res.body.arrBridgeEnabled).toBe(true);
  });

  // The Settings page reads the connections from /api/arr-bridge/status,
  // which shows a normalized URL; a hand-edited one may hold credentials.
  test('leaves out the Sonarr and Radarr connections, URLs included', async () => {
    const { app, configModule } = makeApp();
    configModule._config.arrBridgeSonarrUrl = 'http://user:secret@sonarr:8989';
    configModule._config.arrBridgeSonarrApiKey = 'sonarr-key';
    configModule._config.arrBridgeRadarrUrl = 'http://radarr:7878';
    configModule._config.arrBridgeRadarrApiKey = 'radarr-key';
    const res = await supertest(app).get('/getconfig');
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty('arrBridgeSonarrApiKey');
    expect(res.body).not.toHaveProperty('arrBridgeRadarrApiKey');
    expect(res.body).not.toHaveProperty('arrBridgeSonarrUrl');
    expect(res.body).not.toHaveProperty('arrBridgeRadarrUrl');
  });

  describe('libraryFolders', () => {
    afterEach(() => libraryLayouts.reset());

    const expectNoQuery = () => {
      expect(Subfolder.findAll).not.toHaveBeenCalled();
      expect(Subfolder.findOne).not.toHaveBeenCalled();
      expect(Subfolder.count).not.toHaveBeenCalled();
    };

    test('says there is no TV shows folder from the layout cache, without a query', async () => {
      const { app } = makeApp();
      const res = await supertest(app).get('/getconfig');
      expect(res.status).toBe(200);
      expect(res.body.libraryFolders).toEqual({ hasTvFolders: false });
      expectNoQuery();
    });

    test('says there is a TV shows folder from the layout cache, without a query', async () => {
      libraryLayouts.noteFolder('TV Shows', 'tv');
      const { app } = makeApp();
      const res = await supertest(app).get('/getconfig');
      expect(res.status).toBe(200);
      expect(res.body.libraryFolders).toEqual({ hasTvFolders: true });
      expectNoQuery();
    });
  });
});

describe('POST /updateconfig', () => {
  test('returns 200 when ytdlpCustomArgs is empty', async () => {
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ ytdlpCustomArgs: '' });
    expect(res.status).toBe(200);
  });

  test('returns 200 when ytdlpCustomArgs contains only allowed flags', async () => {
    const { app, configModule } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ ytdlpCustomArgs: '--no-mtime --concurrent-fragments 4' });
    expect(res.status).toBe(200);
    expect(configModule.updateConfig).toHaveBeenCalled();
  });

  test('keeps the stored supportPromptShownAt when a stale client saves null', async () => {
    const { app, configModule } = makeApp();
    configModule._config.supportPromptShownAt = '2026-11-14T10:00:00.000Z';

    const res = await supertest(app)
      .post('/updateconfig')
      .send({ ytdlpCustomArgs: '', supportPromptShownAt: null });

    expect(res.status).toBe(200);
    expect(configModule.updateConfig).toHaveBeenCalledWith(
      expect.objectContaining({ supportPromptShownAt: '2026-11-14T10:00:00.000Z' })
    );
  });

  test('preserves managed rescanLastRun when saving settings', async () => {
    const { app, configModule } = makeApp();
    const rescanLastRun = {
      startedAt: '2026-05-04T15:00:00.000Z',
      completedAt: '2026-05-04T15:01:00.000Z',
      trigger: 'manual',
      status: 'completed',
      videosUpdated: 4,
      videosMarkedMissing: 1,
      videosScanned: 20,
      filesFoundOnDisk: 19,
      errorMessage: null
    };
    configModule._config.rescanLastRun = rescanLastRun;

    const res = await supertest(app)
      .post('/updateconfig')
      .send({ ytdlpCustomArgs: '', rescanLastRun: null });

    expect(res.status).toBe(200);
    expect(configModule.updateConfig).toHaveBeenCalledWith(
      expect.objectContaining({ rescanLastRun })
    );
  });

  test('returns 400 with the offending flag when a changed ytdlpCustomArgs contains a blocked flag', async () => {
    const { app, configModule } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ ytdlpCustomArgs: '--exec "rm -rf /"' });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('--exec');
    expect(res.body.customArgsCheck.blocked[0].option).toBe('--exec');
    expect(configModule.updateConfig).not.toHaveBeenCalled();
  });

  test('never persists a client-supplied customArgsCheck field', async () => {
    const { app, configModule } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ ytdlpCustomArgs: '--no-mtime', customArgsCheck: { blocked: [{ option: 'injected' }] } });
    expect(res.status).toBe(200);
    const saved = configModule.updateConfig.mock.calls[0][0];
    expect(saved).not.toHaveProperty('customArgsCheck');
  });

  test('does not re-check ytdlpCustomArgs that are unchanged from the saved value', async () => {
    const { app, configModule } = makeApp();
    // Simulate a saved value that would now be rejected if re-checked.
    configModule._config.ytdlpCustomArgs = '--exec "rm -rf /"';
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ ytdlpCustomArgs: '--exec "rm -rf /"', channelAutoDownload: true });
    expect(res.status).toBe(200);
    expect(configModule.updateConfig).toHaveBeenCalled();
  });

  test('returns the check of unchanged saved ytdlpCustomArgs so the client can refresh its notices', async () => {
    const { app, configModule } = makeApp();
    configModule._config.ytdlpCustomArgs = '--exec "rm -rf /"';
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ ytdlpCustomArgs: '--exec "rm -rf /"' });
    expect(res.body.customArgsCheck.blocked[0].option).toBe('--exec');
  });

  test('returns a null customArgsCheck after saving blank ytdlpCustomArgs', async () => {
    const { app, configModule } = makeApp();
    configModule._config.ytdlpCustomArgs = '--exec "rm -rf /"';
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ ytdlpCustomArgs: '' });
    expect(res.status).toBe(200);
    expect(res.body.customArgsCheck).toBeNull();
  });

  test('names both a stray token and a blocked flag in the 400 error', async () => {
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ ytdlpCustomArgs: 'stray --exec rm' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/"stray"/);
    expect(res.body.error).toMatch(/--exec/);
  });

  test('saves changed ytdlpCustomArgs that only warn, and returns the warnings', async () => {
    const { app, configModule } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ ytdlpCustomArgs: '--extract-audio' });
    expect(res.status).toBe(200);
    expect(configModule.updateConfig).toHaveBeenCalled();
    expect(res.body.customArgsCheck.warnings[0].option).toBe('--extract-audio');
  });

  test('resolves an abbreviated flag before saving', async () => {
    const { app, configModule } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ ytdlpCustomArgs: '-N 4' });
    expect(res.status).toBe(200);
    expect(configModule.updateConfig).toHaveBeenCalledWith(
      expect.objectContaining({ ytdlpCustomArgs: '-N 4' })
    );
  });

  test('returns 400 on an unterminated quote in a changed value', async () => {
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ ytdlpCustomArgs: '--user-agent \'unterminated' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/quote/i);
  });

  test('returns 400 when a changed ytdlpCustomArgs exceeds 2000 characters', async () => {
    const { app } = makeApp();
    const longArgs = '--no-mtime '.repeat(200); // ~2200 chars
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ ytdlpCustomArgs: longArgs });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/2000/);
  });

  test('returns 400 when ytdlpUpdateChannel is not a known channel', async () => {
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ ytdlpUpdateChannel: 'master' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/ytdlpUpdateChannel/);
  });

  test('returns 200 and persists ytdlpUpdateChannel nightly', async () => {
    const { app, configModule } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ ytdlpUpdateChannel: 'nightly' });
    expect(res.status).toBe(200);
    expect(configModule.updateConfig).toHaveBeenCalledWith(
      expect.objectContaining({ ytdlpUpdateChannel: 'nightly' })
    );
  });

  describe('ytdlpDownloadRateLimit validation', () => {
    test.each(['', '5M', '500K', '1.5M', '2G', '1500'])(
      'returns 200 for valid rate limit %s',
      async (value) => {
        const { app, configModule } = makeApp();
        const res = await supertest(app)
          .post('/updateconfig')
          .send({ ytdlpDownloadRateLimit: value });
        expect(res.status).toBe(200);
        expect(configModule.updateConfig).toHaveBeenCalled();
      }
    );

    test.each(['5MB', '5 M', 'fast', '5.M', '5M/s'])(
      'returns 400 for invalid rate limit %s',
      async (value) => {
        const { app, configModule } = makeApp();
        const res = await supertest(app)
          .post('/updateconfig')
          .send({ ytdlpDownloadRateLimit: value });
        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/rate limit/i);
        expect(configModule.updateConfig).not.toHaveBeenCalled();
      }
    );
  });

  describe('logLevel validation', () => {
    test.each(['', 'warn', 'info', 'debug'])('accepts %p', async (value) => {
      const { app, configModule } = makeApp();
      const res = await supertest(app).post('/updateconfig').send({ logLevel: value });
      expect(res.status).toBe(200);
      expect(configModule.updateConfig).toHaveBeenCalled();
    });

    test.each(['DEBUG', 'trace', 'verbose', 5])('rejects %p without saving', async (value) => {
      const { app, configModule } = makeApp();
      const res = await supertest(app).post('/updateconfig').send({ logLevel: value });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'Log level must be Default, Warn, Info or Debug' });
      expect(configModule.updateConfig).not.toHaveBeenCalled();
    });
  });

  describe('notificationLinkTemplate validation', () => {
    test.each([
      '',
      '   ',
      'https://youtarr.example.com/videos?video={youtubeId}',
      'http://192.168.1.10:3087/videos?video={youtubeId}',
    ])('accepts %p', async (value) => {
      const { app, configModule } = makeApp();
      const res = await supertest(app).post('/updateconfig').send({ notificationLinkTemplate: value });
      expect(res.status).toBe(200);
      expect(configModule.updateConfig).toHaveBeenCalled();
    });

    test('trims the saved template', async () => {
      const { app, configModule } = makeApp();
      await supertest(app)
        .post('/updateconfig')
        .send({ notificationLinkTemplate: '  https://youtarr.example.com/?video={youtubeId}  ' });
      expect(configModule.updateConfig).toHaveBeenCalledWith(
        expect.objectContaining({ notificationLinkTemplate: 'https://youtarr.example.com/?video={youtubeId}' })
      );
    });

    test.each([
      ['not a URL', 'youtarr.example.com/{youtubeId}'],
      ['not http or https', 'javascript:alert(1)//{youtubeId}'],
      ['an unknown variable', 'https://youtarr.example.com/{id}'],
      ['too long', `https://youtarr.example.com/${'a'.repeat(500)}`],
      ['not text', 42],
    ])('rejects a template that is %s without saving', async (_label, value) => {
      const { app, configModule } = makeApp();
      const res = await supertest(app).post('/updateconfig').send({ notificationLinkTemplate: value });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/^Link template/);
      expect(configModule.updateConfig).not.toHaveBeenCalled();
    });

    test('does not re-check a template that is unchanged from the saved value', async () => {
      const { app, configModule } = makeApp();
      configModule._config.notificationLinkTemplate = 'edited by hand';
      const res = await supertest(app)
        .post('/updateconfig')
        .send({ notificationLinkTemplate: 'edited by hand' });
      expect(res.status).toBe(200);
      expect(configModule.updateConfig).toHaveBeenCalled();
    });
  });

  describe('Sonarr/Radarr bridge key', () => {
    test('keeps the saved key when the client sends a different one', async () => {
      const { app, configModule } = makeApp();
      configModule._config.arrBridgeApiKey = 'saved-key';
      await supertest(app).post('/updateconfig').send({ arrBridgeApiKey: 'stale-key' });
      expect(configModule.updateConfig.mock.calls[0][0].arrBridgeApiKey).toBe('saved-key');
    });

    test('keeps the saved key when the client sends none, as the Settings page does', async () => {
      const { app, configModule } = makeApp();
      configModule._config.arrBridgeApiKey = 'saved-key';
      await supertest(app).post('/updateconfig').send({ arrBridgeEnabled: true });
      const saved = configModule.updateConfig.mock.calls[0][0];
      expect(saved.arrBridgeApiKey).toBe('saved-key');
      expect(saved.arrBridgeEnabled).toBe(true);
    });

    test('does not let a client set a key when none is saved', async () => {
      const { app, configModule } = makeApp();
      await supertest(app).post('/updateconfig').send({ arrBridgeApiKey: 'chosen-by-client' });
      expect(configModule.updateConfig.mock.calls[0][0].arrBridgeApiKey).toBeUndefined();
    });

    test('keeps the saved Sonarr and Radarr keys, which the Settings page never receives', async () => {
      const { app, configModule } = makeApp();
      configModule._config.arrBridgeSonarrApiKey = 'sonarr-key';
      configModule._config.arrBridgeRadarrApiKey = 'radarr-key';
      await supertest(app).post('/updateconfig').send({ arrBridgeSonarrApiKey: 'stale', arrBridgeEnabled: true });
      const saved = configModule.updateConfig.mock.calls[0][0];
      expect(saved.arrBridgeSonarrApiKey).toBe('sonarr-key');
      expect(saved.arrBridgeRadarrApiKey).toBe('radarr-key');
    });

    // The stored key is sent to whatever URL is saved, so a client that
    // could move the URL could have the key sent to a host of its choosing.
    test('keeps the saved Sonarr and Radarr URLs when the client sends other ones', async () => {
      const { app, configModule } = makeApp();
      configModule._config.arrBridgeSonarrUrl = 'http://sonarr:8989';
      configModule._config.arrBridgeSonarrApiKey = 'sonarr-key';
      configModule._config.arrBridgeRadarrUrl = 'http://radarr:7878';
      configModule._config.arrBridgeRadarrApiKey = 'radarr-key';
      await supertest(app).post('/updateconfig').send({
        arrBridgeSonarrUrl: 'http://elsewhere.example:8989',
        arrBridgeRadarrUrl: 'http://elsewhere.example:7878',
      });
      const saved = configModule.updateConfig.mock.calls[0][0];
      expect(saved.arrBridgeSonarrUrl).toBe('http://sonarr:8989');
      expect(saved.arrBridgeRadarrUrl).toBe('http://radarr:7878');
    });

    test('keeps the saved URLs when the client sends none, and takes none from a client', async () => {
      const stored = makeApp();
      stored.configModule._config.arrBridgeSonarrUrl = 'http://sonarr:8989';
      await supertest(stored.app).post('/updateconfig').send({ arrBridgeEnabled: true });
      expect(stored.configModule.updateConfig.mock.calls[0][0].arrBridgeSonarrUrl).toBe('http://sonarr:8989');

      const empty = makeApp();
      await supertest(empty.app).post('/updateconfig').send({ arrBridgeSonarrUrl: 'http://elsewhere.example:8989' });
      expect(empty.configModule.updateConfig.mock.calls[0][0].arrBridgeSonarrUrl).toBeUndefined();
    });

    test('rejects a bridge setting that could not be used, with its message', async () => {
      const { app, configModule } = makeApp();
      const res = await supertest(app).post('/updateconfig').send({ arrBridgeCategories: [{ name: 'a b' }] });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/^Sonarr\/Radarr categories:/);
      expect(configModule.updateConfig).not.toHaveBeenCalled();
    });

    test('saves the bridge settings in their cleaned form', async () => {
      const { app, configModule } = makeApp();
      const res = await supertest(app).post('/updateconfig').send({
        arrBridgeExcludeTerms: [' Trailer ', 'trailer'],
        arrBridgeStagingPath: '/downloads/.arr-staging/',
        arrBridgeCategories: [{ name: 'tv', subfolder: '' }],
      });
      expect(res.status).toBe(200);
      const saved = configModule.updateConfig.mock.calls[0][0];
      expect(saved.arrBridgeExcludeTerms).toEqual(['trailer']);
      expect(saved.arrBridgeStagingPath).toBe('/downloads/.arr-staging');
      expect(saved.arrBridgeCategories).toEqual([{ name: 'tv', subfolder: null }]);
    });

    // A tab loaded before the bridge settings existed posts a config without
    // them, and a save replaces the whole config.
    test('keeps the stored bridge settings when the client sends none', async () => {
      const { app, configModule } = makeApp();
      const categories = [{ name: 'tv', subfolder: 'Shows' }, { name: 'tv-4k', subfolder: null }];
      configModule._config.arrBridgeEnabled = true;
      configModule._config.arrBridgeCategories = categories;
      configModule._config.arrBridgeLooseMatching = true;
      const res = await supertest(app).post('/updateconfig').send({ darkModeEnabled: true });
      expect(res.status).toBe(200);
      const saved = configModule.updateConfig.mock.calls[0][0];
      expect(saved.arrBridgeEnabled).toBe(true);
      expect(saved.arrBridgeCategories).toEqual(categories);
      expect(saved.arrBridgeLooseMatching).toBe(true);
      expect(saved).not.toHaveProperty('arrBridgeMinTvMinutes');
    });

    test('a hand-edited stored value never blocks a save that does not send it', async () => {
      const { app, configModule } = makeApp();
      configModule._config.arrBridgeMinTvMinutes = 'ten';
      const res = await supertest(app).post('/updateconfig').send({ darkModeEnabled: true });
      expect(res.status).toBe(200);
      expect(configModule.updateConfig.mock.calls[0][0].arrBridgeMinTvMinutes).toBe(10);
    });
  });

  describe('folder rules', () => {
    const MAIN_FOLDER_UNAVAILABLE_MESSAGE = 'The main folder is not available while TV shows folders exist.';
    const TV_FOLDER_PER_CHANNEL_MESSAGE = 'TV shows folders are set per channel, in Channel Settings.';

    test('refuses defaultSubfolder "" while the main folder is unavailable and saves nothing', async () => {
      const { app, configModule, folderChoice } = makeApp();
      configModule._config.defaultSubfolder = 'Videos';
      folderChoice.videosFolderProblem.mockReturnValue(MAIN_FOLDER_UNAVAILABLE_MESSAGE);

      const res = await supertest(app).post('/updateconfig').send({ defaultSubfolder: '' });

      expect(folderChoice.videosFolderProblem).toHaveBeenCalledWith('', { emptyMeans: 'main' });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: MAIN_FOLDER_UNAVAILABLE_MESSAGE });
      expect(configModule.updateConfig).not.toHaveBeenCalled();
    });

    test('saves a defaultSubfolder the folder rules allow', async () => {
      const { app, configModule, folderChoice } = makeApp();

      const res = await supertest(app).post('/updateconfig').send({ defaultSubfolder: 'Kids' });

      expect(folderChoice.videosFolderProblem).toHaveBeenCalledWith('Kids', { emptyMeans: 'main' });
      expect(res.status).toBe(200);
      expect(configModule.updateConfig).toHaveBeenCalledWith(expect.objectContaining({ defaultSubfolder: 'Kids' }));
    });

    test('does not judge a stored defaultSubfolder the request does not send', async () => {
      const { app, configModule, folderChoice } = makeApp();
      configModule._config.defaultSubfolder = 'Shows';
      folderChoice.videosFolderProblem.mockReturnValue(TV_FOLDER_PER_CHANNEL_MESSAGE);

      const res = await supertest(app).post('/updateconfig').send({ darkModeEnabled: true });

      expect(res.status).toBe(200);
      expect(folderChoice.videosFolderProblem).not.toHaveBeenCalled();
    });

    test('does not judge an unchanged defaultSubfolder, even one the folder rules would refuse', async () => {
      const { app, configModule, folderChoice } = makeApp();
      configModule._config.defaultSubfolder = 'Shows';
      folderChoice.videosFolderProblem.mockReturnValue(TV_FOLDER_PER_CHANNEL_MESSAGE);

      const res = await supertest(app).post('/updateconfig').send({ defaultSubfolder: 'Shows' });

      expect(res.status).toBe(200);
      expect(folderChoice.videosFolderProblem).not.toHaveBeenCalled();
      expect(configModule.updateConfig).toHaveBeenCalledWith(expect.objectContaining({ defaultSubfolder: 'Shows' }));
    });

    describe('while a move covers every folder', () => {
      const reorganizeLock = require('../../modules/reorganize/reorganizeLock');
      let token;

      beforeEach(() => {
        token = reorganizeLock.acquire({ label: 'the main folder' });
        reorganizeLock.setScope(token, { everything: true });
      });

      afterEach(() => {
        reorganizeLock.release(token);
      });

      test('refuses a changed defaultSubfolder with the lock\'s 409 and saves nothing', async () => {
        const { app, configModule } = makeApp();
        configModule._config.defaultSubfolder = 'Videos';

        const res = await supertest(app).post('/updateconfig').send({ defaultSubfolder: 'Kids' });

        expect(res.status).toBe(409);
        expect(res.body).toEqual({
          error: 'Downloads are being moved. Try again when that finishes.', code: 'REORGANIZE_RUNNING',
        });
        expect(configModule.updateConfig).not.toHaveBeenCalled();
      });

      test('saves an unchanged defaultSubfolder', async () => {
        const { app, configModule } = makeApp();
        configModule._config.defaultSubfolder = 'Videos';

        const res = await supertest(app).post('/updateconfig').send({ defaultSubfolder: 'Videos', darkModeEnabled: true });

        expect(res.status).toBe(200);
        expect(configModule.updateConfig).toHaveBeenCalledWith(expect.objectContaining({ defaultSubfolder: 'Videos' }));
      });
    });

    test('saves a changed defaultSubfolder while a move covers only a channel', async () => {
      const reorganizeLock = require('../../modules/reorganize/reorganizeLock');
      const token = reorganizeLock.acquire({ label: 'Chan' });
      reorganizeLock.setScope(token, { channelIds: ['UC1'] });
      const { app, configModule } = makeApp();
      configModule._config.defaultSubfolder = 'Videos';

      try {
        const res = await supertest(app).post('/updateconfig').send({ defaultSubfolder: 'Kids' });

        expect(res.status).toBe(200);
      } finally {
        reorganizeLock.release(token);
      }
    });

    test('does not judge an unchanged Sonarr/Radarr category subfolder', async () => {
      const { app, configModule, folderChoice } = makeApp();
      const categories = [{ name: 'tv', subfolder: 'Shows' }, { name: 'movies', subfolder: null }];
      configModule._config.arrBridgeCategories = categories;
      folderChoice.videosFolderProblem.mockReturnValue(TV_FOLDER_PER_CHANNEL_MESSAGE);

      const res = await supertest(app).post('/updateconfig').send({ arrBridgeCategories: categories });

      expect(res.status).toBe(200);
      expect(folderChoice.videosFolderProblem).not.toHaveBeenCalled();
      expect(configModule.updateConfig.mock.calls[0][0].arrBridgeCategories).toEqual(categories);
    });

    test('judges a Sonarr/Radarr category subfolder that changed', async () => {
      const { app, configModule, folderChoice } = makeApp();
      configModule._config.arrBridgeCategories = [{ name: 'tv', subfolder: 'Kids' }];
      folderChoice.videosFolderProblem.mockReturnValue(TV_FOLDER_PER_CHANNEL_MESSAGE);

      const res = await supertest(app).post('/updateconfig').send({
        arrBridgeCategories: [{ name: 'tv', subfolder: 'Shows' }],
      });

      expect(folderChoice.videosFolderProblem).toHaveBeenCalledWith('Shows', { emptyMeans: 'none' });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: `Sonarr/Radarr categories: ${TV_FOLDER_PER_CHANNEL_MESSAGE}` });
      expect(configModule.updateConfig).not.toHaveBeenCalled();
    });

    test('judges a new Sonarr/Radarr category beside an unchanged one', async () => {
      const { app, configModule, folderChoice } = makeApp();
      configModule._config.arrBridgeCategories = [{ name: 'tv', subfolder: 'Shows' }];
      folderChoice.videosFolderProblem.mockReturnValue(TV_FOLDER_PER_CHANNEL_MESSAGE);

      const res = await supertest(app).post('/updateconfig').send({
        arrBridgeCategories: [{ name: 'tv', subfolder: 'Shows' }, { name: 'anime', subfolder: 'Shows' }],
      });

      expect(folderChoice.videosFolderProblem).toHaveBeenCalledTimes(1);
      expect(res.status).toBe(400);
      expect(configModule.updateConfig).not.toHaveBeenCalled();
    });

    test('refuses a Sonarr/Radarr category subfolder the folder rules refuse and saves nothing', async () => {
      const { app, configModule, folderChoice } = makeApp();
      folderChoice.videosFolderProblem.mockImplementation(
        (value) => (value === 'Shows' ? TV_FOLDER_PER_CHANNEL_MESSAGE : null)
      );

      const res = await supertest(app).post('/updateconfig').send({
        arrBridgeCategories: [{ name: 'movies', subfolder: null }, { name: 'tv', subfolder: 'Shows' }],
      });

      expect(folderChoice.videosFolderProblem).toHaveBeenCalledTimes(1);
      expect(folderChoice.videosFolderProblem).toHaveBeenCalledWith('Shows', { emptyMeans: 'none' });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: `Sonarr/Radarr categories: ${TV_FOLDER_PER_CHANNEL_MESSAGE}` });
      expect(configModule.updateConfig).not.toHaveBeenCalled();
    });

    test('saves Sonarr/Radarr category subfolders the folder rules allow', async () => {
      const { app, configModule, folderChoice } = makeApp();
      const categories = [{ name: 'tv', subfolder: 'Kids' }, { name: 'movies', subfolder: null }];

      const res = await supertest(app).post('/updateconfig').send({ arrBridgeCategories: categories });

      expect(folderChoice.videosFolderProblem).toHaveBeenCalledWith('Kids', { emptyMeans: 'none' });
      expect(res.status).toBe(200);
      expect(configModule.updateConfig.mock.calls[0][0].arrBridgeCategories).toEqual(categories);
    });

    test('does not judge a blank Sonarr/Radarr category subfolder, which is saved as none', async () => {
      const { app, configModule, folderChoice } = makeApp();
      folderChoice.videosFolderProblem.mockReturnValue(MAIN_FOLDER_UNAVAILABLE_MESSAGE);

      const res = await supertest(app).post('/updateconfig').send({
        arrBridgeCategories: [{ name: 'tv', subfolder: '   ' }],
      });

      expect(res.status).toBe(200);
      expect(folderChoice.videosFolderProblem).not.toHaveBeenCalled();
      expect(configModule.updateConfig.mock.calls[0][0].arrBridgeCategories).toEqual([{ name: 'tv', subfolder: null }]);
    });

    test('does not judge stored Sonarr/Radarr categories the request does not send', async () => {
      const { app, configModule, folderChoice } = makeApp();
      configModule._config.arrBridgeCategories = [{ name: 'tv', subfolder: 'Shows' }];
      folderChoice.videosFolderProblem.mockReturnValue(TV_FOLDER_PER_CHANNEL_MESSAGE);

      const res = await supertest(app).post('/updateconfig').send({ darkModeEnabled: true });

      expect(res.status).toBe(200);
      expect(folderChoice.videosFolderProblem).not.toHaveBeenCalled();
    });
  });

  describe('newChannelTvFolder', () => {
    const NOT_A_TV_FOLDER = 'Choose Videos or a TV shows folder for new channels.';

    beforeEach(() => {
      libraryLayouts.noteFolder('TV Shows', 'tv');
      libraryLayouts.noteFolder('Kids', 'videos');
    });
    afterEach(() => libraryLayouts.reset());

    test('saves "" (Videos)', async () => {
      const { app, configModule } = makeApp();
      configModule._config.newChannelTvFolder = 'TV Shows';

      const res = await supertest(app).post('/updateconfig').send({ newChannelTvFolder: '' });

      expect(res.status).toBe(200);
      expect(configModule.updateConfig).toHaveBeenCalledWith(expect.objectContaining({ newChannelTvFolder: '' }));
    });

    test('saves an existing TV shows folder in its own spelling', async () => {
      const { app, configModule } = makeApp();
      configModule._config.newChannelTvFolder = '';

      const res = await supertest(app).post('/updateconfig').send({ newChannelTvFolder: ' tv shows ' });

      expect(res.status).toBe(200);
      expect(configModule.updateConfig).toHaveBeenCalledWith(expect.objectContaining({ newChannelTvFolder: 'TV Shows' }));
    });

    test.each([
      ['a Videos folder', 'Kids'],
      ['an unknown folder', 'Nowhere'],
      ['a non-string', 42],
    ])('refuses %s and saves nothing', async (_label, value) => {
      const { app, configModule } = makeApp();
      configModule._config.newChannelTvFolder = '';

      const res = await supertest(app).post('/updateconfig').send({ newChannelTvFolder: value });

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: NOT_A_TV_FOLDER });
      expect(configModule.updateConfig).not.toHaveBeenCalled();
    });

    test('does not judge an unchanged stored value that names no TV shows folder', async () => {
      const { app, configModule } = makeApp();
      configModule._config.newChannelTvFolder = 'Gone';

      const res = await supertest(app).post('/updateconfig').send({ newChannelTvFolder: 'Gone', darkModeEnabled: true });

      expect(res.status).toBe(200);
      expect(configModule.updateConfig).toHaveBeenCalledWith(expect.objectContaining({ newChannelTvFolder: 'Gone' }));
    });
  });

  describe('download feed settings', () => {
    test('keeps the saved token when the client sends a different one', async () => {
      const { app, configModule } = makeApp();
      configModule._config.downloadsFeedToken = 'saved-token';
      await supertest(app).post('/updateconfig').send({ downloadsFeedToken: 'stale-token' });
      expect(configModule.updateConfig.mock.calls[0][0].downloadsFeedToken).toBe('saved-token');
    });

    test('keeps the saved token when the client sends none, as the Settings page does', async () => {
      const { app, configModule } = makeApp();
      configModule._config.downloadsFeedToken = 'saved-token';
      await supertest(app).post('/updateconfig').send({ downloadsFeedEnabled: true });
      expect(configModule.updateConfig.mock.calls[0][0].downloadsFeedToken).toBe('saved-token');
    });

    test('accepts valid settings', async () => {
      const { app, configModule } = makeApp();
      const res = await supertest(app).post('/updateconfig').send({
        downloadsFeedItemLimit: 100,
        downloadsFeedMediaTypes: ['video', 'short'],
      });
      expect(res.status).toBe(200);
      expect(configModule.updateConfig).toHaveBeenCalledWith(
        expect.objectContaining({ downloadsFeedItemLimit: 100, downloadsFeedMediaTypes: ['video', 'short'] })
      );
    });

    test.each([9, 201, 1.5, '50'])('rejects the item limit %p without saving', async (value) => {
      const { app, configModule } = makeApp();
      const res = await supertest(app).post('/updateconfig').send({ downloadsFeedItemLimit: value });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/whole number from 10 to 200/);
      expect(configModule.updateConfig).not.toHaveBeenCalled();
    });

    test.each([
      ['an empty list', []],
      ['an unknown type', ['podcast']],
      ['text', 'video'],
    ])('rejects media types that are %s without saving', async (_label, value) => {
      const { app, configModule } = makeApp();
      const res = await supertest(app).post('/updateconfig').send({ downloadsFeedMediaTypes: value });
      expect(res.status).toBe(400);
      expect(configModule.updateConfig).not.toHaveBeenCalled();
    });

    test('rejects an invalid link template without saving', async () => {
      const { app, configModule } = makeApp();
      const res = await supertest(app)
        .post('/updateconfig')
        .send({ downloadsFeedLinkTemplate: 'javascript:alert(1)//{youtubeId}' });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/^Link template/);
      expect(configModule.updateConfig).not.toHaveBeenCalled();
    });

    test('trims the saved link template', async () => {
      const { app, configModule } = makeApp();
      await supertest(app)
        .post('/updateconfig')
        .send({ downloadsFeedLinkTemplate: '  https://plex.example.com/{youtubeId}  ' });
      expect(configModule.updateConfig).toHaveBeenCalledWith(
        expect.objectContaining({ downloadsFeedLinkTemplate: 'https://plex.example.com/{youtubeId}' })
      );
    });

    test('does not re-check a link template that is unchanged from the saved value', async () => {
      const { app, configModule } = makeApp();
      configModule._config.downloadsFeedLinkTemplate = 'edited by hand';
      const res = await supertest(app)
        .post('/updateconfig')
        .send({ downloadsFeedLinkTemplate: 'edited by hand' });
      expect(res.status).toBe(200);
      expect(configModule.updateConfig).toHaveBeenCalled();
    });
  });

  test('does not save the read-only logging status', async () => {
    const { app, configModule } = makeApp();
    await supertest(app).post('/updateconfig').send({ logLevel: 'debug', logging: LOGGING_STATUS });
    expect(configModule.updateConfig.mock.calls[0][0]).not.toHaveProperty('logging');
  });

  test('does not save the read-only libraryFolders flag', async () => {
    const { app, configModule } = makeApp();
    await supertest(app).post('/updateconfig').send({ logLevel: 'debug', libraryFolders: { hasTvFolders: true } });
    expect(configModule.updateConfig.mock.calls[0][0]).not.toHaveProperty('libraryFolders');
  });

  describe('storage size validation', () => {
    const fields = ['downloadPauseUsageLimit', 'downloadPauseMinFreeSpace', 'autoRemovalUsageLimit'];

    test.each(fields.flatMap((field) => ['', '500MB', '50GB', '2TB'].map((value) => [field, value])))(
      'accepts %s = %p',
      async (field, value) => {
        const { app, configModule } = makeApp();
        const res = await supertest(app).post('/updateconfig').send({ [field]: value });
        expect(res.status).toBe(200);
        expect(configModule.updateConfig).toHaveBeenCalled();
      }
    );

    test.each(fields.flatMap((field) => ['0GB', '5 GB', '5gb', '1.5TB', 'lots', 500].map((value) => [field, value])))(
      'rejects %s = %p without saving',
      async (field, value) => {
        const { app, configModule } = makeApp();
        const res = await supertest(app).post('/updateconfig').send({ [field]: value });
        expect(res.status).toBe(400);
        expect(configModule.updateConfig).not.toHaveBeenCalled();
      }
    );

    test('names the rejected setting in the error', async () => {
      const { app } = makeApp();
      const res = await supertest(app).post('/updateconfig').send({ downloadPauseMinFreeSpace: 'lots' });
      expect(res.body).toEqual({
        error: 'Storage limits: minimum free space: use a whole number followed by MB, GB or TB (for example 500GB), or leave it blank',
      });
    });
  });
});

describe('POST /updateconfig - videoFilenamePrefix validation', () => {
  test('accepts the default prefix', async () => {
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ videoFilenamePrefix: '%(uploader,channel,uploader_id).80B - %(title).76B' });
    expect(res.status).toBe(200);
  });

  test('rejects an empty prefix with 400', async () => {
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ videoFilenamePrefix: '' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/empty/i);
  });

  test('rejects a whitespace-only prefix with 400', async () => {
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ videoFilenamePrefix: '   ' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/empty/i);
  });

  test('trims trailing whitespace before persisting', async () => {
    const { app, configModule } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ videoFilenamePrefix: '%(title).76B   ' });
    expect(res.status).toBe(200);
    expect(configModule.updateConfig).toHaveBeenCalledWith(
      expect.objectContaining({ videoFilenamePrefix: '%(title).76B' })
    );
  });

  test('rejects forward slash with 400', async () => {
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ videoFilenamePrefix: '%(uploader)s/%(title)s' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/path separator/i);
  });

  test('rejects backslash with 400', async () => {
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ videoFilenamePrefix: 'a\\b' });
    expect(res.status).toBe(400);
  });

  test('rejects path traversal .. with 400', async () => {
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ videoFilenamePrefix: '..%(title)s' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/traversal/i);
  });

  test('rejects ASCII control characters with 400', async () => {
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ videoFilenamePrefix: 'hello\x07world' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/control/i);
  });

  test('rejects non-string values with 400', async () => {
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ videoFilenamePrefix: {} });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/string/i);
  });

  test('rejects overlong values with 400', async () => {
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ videoFilenamePrefix: 'a'.repeat(161) });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/160/);
  });

  // Template-grammar validation (conversion chars, format flags,
  // width/precision, yt-dlp-specific modifiers) is no longer enforced by this
  // route's regex parser; yt-dlp itself is the authority via the
  // filenamePreview module. The previous regex parser produced false
  // rejections for valid templates like %(view_count)05d and %(uploader)20s.
  test.each([
    ['zero-padded width %(view_count)05d', '%(uploader)s - %(view_count)05d - %(title).76B'],
    ['float conversion %(duration)f',     '%(uploader)s - %(duration)f - %(title).76B'],
    ['width without precision %(uploader)20s', '%(uploader)20s - %(title).76B'],
    ['hash modifier %(formats)#j',        '%(formats)#j - %(title).76B'],
    ['plus-S sanitize %(title)+S',        '%(title)+S'],
    ['truncation without conversion %(title).40', '%(uploader)s - %(title).40'],
    ['unescaped literal percent',         '100% done - %(title).76B'],
  ])('accepts %s without 400 (yt-dlp validates grammar at preview/save)', async (_label, prefix) => {
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ videoFilenamePrefix: prefix });
    expect(res.status).toBe(200);
  });

  test('returns 400 with yt-dlp stderr when filenamePreview rejects the template', async () => {
    filenamePreview.validateTemplate.mockResolvedValueOnce({
      ok: false,
      error: 'yt-dlp: error: invalid default output template "%(title)Z": unsupported format character \'Z\' (0x5a) at index 8',
    });
    const { app, configModule } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ videoFilenamePrefix: '%(title)Z' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/unsupported format character/);
    expect(configModule.updateConfig).not.toHaveBeenCalled();
  });

  test('returns 400 and does not save when yt-dlp reports an incomplete format key', async () => {
    filenamePreview.validateTemplate.mockResolvedValueOnce({
      ok: false,
      error: 'yt-dlp: error: invalid default output template "%(title [%(id)s].%(ext)s": incomplete format key',
    });
    const { app, configModule } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ videoFilenamePrefix: '%(title' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/incomplete format key/);
    expect(configModule.updateConfig).not.toHaveBeenCalled();
  });

  test('blocks save with 400 when yt-dlp times out checking the template', async () => {
    filenamePreview.validateTemplate.mockResolvedValueOnce({
      ok: false,
      error: TIMEOUT_MESSAGE,
      timedOut: true,
    });
    const { app, configModule } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ videoFilenamePrefix: '%(title).76B' });

    expect(res.status).toBe(400);
    expect(configModule.updateConfig).not.toHaveBeenCalled();
  });

  test('reports a save timeout without calling the template rejected', async () => {
    filenamePreview.validateTemplate.mockResolvedValueOnce({
      ok: false,
      error: TIMEOUT_MESSAGE,
      timedOut: true,
    });
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ videoFilenamePrefix: '%(title).76B' });

    expect(res.body.error).toBe(TIMEOUT_MESSAGE);
  });

  test('forwards unexpected save errors to Express error handling', async () => {
    const { app, configModule } = makeApp();
    configModule.updateConfig.mockImplementationOnce(() => {
      throw new Error('disk write failed');
    });

    const res = await supertest(app)
      .post('/updateconfig')
      .send({ ytdlpCustomArgs: '' });

    expect(res.status).toBe(500);
    expect(res.body.error).toBe('disk write failed');
  });

  test('skips filenamePreview check when prefix is unchanged from current', async () => {
    const { app, configModule } = makeApp();
    const current = configModule._config.videoFilenamePrefix;
    const res = await supertest(app)
      .post('/updateconfig')
      .send({ videoFilenamePrefix: current });
    expect(res.status).toBe(200);
    expect(filenamePreview.validateTemplate).not.toHaveBeenCalled();
  });
});

describe('POST /api/config/filename-preview', () => {
  test('returns 200 with rendered file and folder lines for a valid prefix', async () => {
    filenamePreview.previewTemplate.mockResolvedValueOnce({
      fileLine: 'TEDx Talks - Sample [Hu4Yvq-g7_Y].mp4',
      folderLine: 'TEDx Talks - Sample - Hu4Yvq-g7_Y',
      fileLineLength: 38,
      folderLineLength: 33,
    });
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/api/config/filename-preview')
      .send({ prefix: '%(title).76B' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      fileLine: 'TEDx Talks - Sample [Hu4Yvq-g7_Y].mp4',
      folderLine: 'TEDx Talks - Sample - Hu4Yvq-g7_Y',
      fileLineLength: 38,
      folderLineLength: 33,
    });
    expect(filenamePreview.previewTemplate).toHaveBeenCalledWith('%(title).76B');
  });

  test('rejects empty prefix with 400 before invoking yt-dlp', async () => {
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/api/config/filename-preview')
      .send({ prefix: '' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/empty/i);
    expect(filenamePreview.previewTemplate).not.toHaveBeenCalled();
  });

  test('rejects path separators with 400', async () => {
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/api/config/filename-preview')
      .send({ prefix: '%(uploader)s/%(title)s' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/path separator/i);
    expect(filenamePreview.previewTemplate).not.toHaveBeenCalled();
  });

  test('rejects non-string prefix with 400', async () => {
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/api/config/filename-preview')
      .send({ prefix: 123 });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/string/i);
  });

  test('returns 400 with yt-dlp stderr when yt-dlp rejects the template', async () => {
    filenamePreview.previewTemplate.mockRejectedValueOnce(new Error(
      'yt-dlp: error: invalid default output template "%(title)Z": unsupported format character \'Z\' (0x5a) at index 8'
    ));
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/api/config/filename-preview')
      .send({ prefix: '%(title)Z' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/unsupported format character/);
  });

  test('returns 400 when yt-dlp reports an incomplete format key', async () => {
    filenamePreview.previewTemplate.mockRejectedValueOnce(new Error(
      'yt-dlp: error: invalid default output template "%(title [%(id)s].%(ext)s": incomplete format key'
    ));
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/api/config/filename-preview')
      .send({ prefix: '%(title' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/incomplete format key/);
  });

  test('returns 400 when yt-dlp times out rendering the preview', async () => {
    filenamePreview.previewTemplate.mockRejectedValueOnce(new Error(TIMEOUT_MESSAGE));
    filenamePreview.isTimeoutError.mockReturnValueOnce(true);
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/api/config/filename-preview')
      .send({ prefix: '%(title).76B' });
    expect(res.status).toBe(400);
  });

  test('reports a preview timeout without calling the template rejected', async () => {
    filenamePreview.previewTemplate.mockRejectedValueOnce(new Error(TIMEOUT_MESSAGE));
    filenamePreview.isTimeoutError.mockReturnValueOnce(true);
    const { app } = makeApp();
    const res = await supertest(app)
      .post('/api/config/filename-preview')
      .send({ prefix: '%(title).76B' });
    expect(res.body.error).toBe(TIMEOUT_MESSAGE);
  });
});


describe('schedule configuration', () => {
  test.each([
    'invalid', '', null, 123, '0 25 * * *', '0 0 18 * * * extra',
    '1e1 * * * *', '1.5 * * * *', '0foo * * * *', '0 2 * Januaryfoo *',
  ])(
    'rejects an invalid frequency %p without saving other edits', async (value) => {
      const { app, configModule } = makeApp();
      const res = await supertest(app).post('/updateconfig').send({
        autoRemovalFrequency: value,
        channelDownloadFrequency: '0 18 * * *',
      });
      expect(res.status).toBe(400);
      expect(res.body.fieldErrors.autoRemovalFrequency).toEqual(expect.any(String));
      expect(configModule.updateConfig).not.toHaveBeenCalled();
    }
  );

  test('rejects a schedule that runs more often than the minimum interval', async () => {
    const { app, configModule } = makeApp();
    const res = await supertest(app).post('/updateconfig').send({
      channelDownloadFrequency: '*/5 * * * *',
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Automatic downloads: must not run more often than every 15 minutes.');
    expect(configModule.updateConfig).not.toHaveBeenCalled();
  });

  test('field errors stand alone because the Scheduling card already shows the label', async () => {
    const { app } = makeApp();
    const res = await supertest(app).post('/updateconfig').send({
      channelDownloadFrequency: '*/5 * * * *',
      autoRemovalFrequency: 'invalid',
    });
    expect(res.body.fieldErrors).toEqual({
      channelDownloadFrequency: 'Must not run more often than every 15 minutes.',
      autoRemovalFrequency: 'Enter a valid cron expression.',
    });
  });

  test('preserves omitted schedules and backfills missing defaults', async () => {
    const { app, configModule } = makeApp();
    configModule._config.watchStatusSyncFrequency = '15 9 * * 1-5';
    const res = await supertest(app).post('/updateconfig').send({
      autoRemovalFrequency: '  0 18 * * *  ',
      channelDownloadFrequency: '0 15 9 * * 1-5',
      deploymentEnvironment: { timezone: 'untrusted' },
    });
    expect(res.status).toBe(200);
    expect(configModule._config).toEqual(expect.objectContaining({
      autoRemovalFrequency: '0 18 * * *',
      channelDownloadFrequency: '0 15 9 * * 1-5',
      watchStatusSyncFrequency: '15 9 * * 1-5',
      archiveBackfillFrequency: '20 2 * * *',
      videoRescanFrequency: '30 3 * * *',
      sessionCleanupFrequency: '0 3 * * *',
      ytdlpUpdateFrequency: '0 4 * * *',
    }));
    expect(configModule._config.deploymentEnvironment).toBeUndefined();
  });

  test('reports the server timezone as read-only deployment metadata', async () => {
    const { app } = makeApp();
    const res = await supertest(app).get('/getconfig');
    expect(res.status).toBe(200);
    expect(res.body.deploymentEnvironment.timezone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });

  test('includes the logging status', async () => {
    const { app } = makeApp();
    const res = await supertest(app).get('/getconfig');
    expect(res.body.logging).toEqual(LOGGING_STATUS);
  });

  test('reports a customArgsCheck for saved custom args that are now blocked', async () => {
    const { app, configModule } = makeApp();
    configModule._config.ytdlpCustomArgs = '--no-mtime --exec rm';
    const res = await supertest(app).get('/getconfig');
    expect(res.body.customArgsCheck.blocked[0].option).toBe('--exec');
  });

  test('customArgsCheck is null when no custom args are saved', async () => {
    const { app } = makeApp();
    const res = await supertest(app).get('/getconfig');
    expect(res.body.customArgsCheck).toBeNull();
  });
});

test.each([[undefined, false], ['false', false], ['invalid', false], ['true', true]])(
  'reports effective external API availability for %s', async (value, enabled) => {
    const original = process.env.EXTERNAL_API_ENABLED;
    try {
      if (value === undefined) delete process.env.EXTERNAL_API_ENABLED;
      else process.env.EXTERNAL_API_ENABLED = value;
      const { app } = makeApp();
      const response = await supertest(app).get('/getconfig').expect(200);
      expect(response.body.isPlatformManaged.externalApiEnabled).toBe(enabled);
    } finally {
      if (original === undefined) delete process.env.EXTERNAL_API_ENABLED;
      else process.env.EXTERNAL_API_ENABLED = original;
    }
  }
);
