jest.mock('axios');
jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock('../../configModule', () => ({ getConfig: jest.fn(() => ({ plexApiKey: 'k' })) }));
jest.mock('../../plexModule', () => ({
  refreshLibrariesForSubfolders: jest.fn(),
  refreshLibrary: jest.fn(),
  REFRESH_SKIPPED_CODE: jest.requireActual('../../plexModule').REFRESH_SKIPPED_CODE,
}));
jest.mock('../serverRegistry', () => ({ getEnabledAdapters: jest.fn(() => []) }));

describe('libraryScanRequest', () => {
  let libraryScanRequest;
  let plexModule;
  let serverRegistry;
  let configModule;
  let logger;

  const failing = (serverType, error) => ({ serverType, triggerLibraryScan: jest.fn().mockRejectedValue(error) });

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    plexModule = require('../../plexModule');
    serverRegistry = require('../serverRegistry');
    configModule = require('../../configModule');
    logger = require('../../../logger');
    libraryScanRequest = require('../libraryScanRequest');
  });

  describe('requestScan', () => {
    test('refreshes the Plex libraries of the folders, the main folder as null', async () => {
      const scan = await libraryScanRequest.requestScan({ serverType: 'plex' }, ['', 'Videos'], { requestedBy: 'move' });

      expect(plexModule.refreshLibrariesForSubfolders).toHaveBeenCalledWith([null, 'Videos'], { strict: true });
      expect(scan).toEqual({ serverType: 'plex', ok: true, error: null });
    });

    test('refreshes exactly the Plex libraries named, not the libraries the folders map to', async () => {
      const scan = await libraryScanRequest.requestScan({ serverType: 'plex' }, ['TV'], { requestedBy: 'library check', libraryIds: ['7', '9'] });

      expect(plexModule.refreshLibrary).toHaveBeenCalledTimes(2);
      expect(plexModule.refreshLibrary).toHaveBeenCalledWith('7', { strict: true });
      expect(plexModule.refreshLibrary).toHaveBeenCalledWith('9', { strict: true });
      expect(plexModule.refreshLibrariesForSubfolders).not.toHaveBeenCalled();
      expect(scan).toEqual({ serverType: 'plex', ok: true, error: null });
    });

    test('a named Plex library that cannot be refreshed fails the request with its reason', async () => {
      plexModule.refreshLibrary.mockImplementation(async (id) => {
        if (id === '9') throw Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:32400'), { code: 'ECONNREFUSED' });
      });

      const scan = await libraryScanRequest.requestScan({ serverType: 'plex' }, ['TV'], { requestedBy: 'library check', libraryIds: ['7', '9'] });

      expect(plexModule.refreshLibrary).toHaveBeenCalledTimes(2);
      expect(scan).toEqual({ serverType: 'plex', ok: false, error: 'not reachable' });
    });

    test('Jellyfin and Emby ignore named libraries', async () => {
      const emby = { serverType: 'emby', triggerLibraryScan: jest.fn().mockResolvedValue(undefined) };

      const scan = await libraryScanRequest.requestScan(emby, ['TV'], { requestedBy: 'library check', libraryIds: ['7'] });

      expect(emby.triggerLibraryScan).toHaveBeenCalledWith(null, { strict: true });
      expect(plexModule.refreshLibrary).not.toHaveBeenCalled();
      expect(scan).toEqual({ serverType: 'emby', ok: true, error: null });
    });

    test('asks Jellyfin or Emby to scan every library', async () => {
      const emby = { serverType: 'emby', triggerLibraryScan: jest.fn().mockResolvedValue(undefined) };

      const scan = await libraryScanRequest.requestScan(emby, ['TV'], { requestedBy: 'move' });

      expect(emby.triggerLibraryScan).toHaveBeenCalledWith(null, { strict: true });
      expect(scan).toEqual({ serverType: 'emby', ok: true, error: null });
    });

    test('names a failure in plain words, never with an address', async () => {
      const errors = [
        { response: { status: 503 }, message: 'Request failed with status code 503' },
        Object.assign(new Error('getaddrinfo ENOTFOUND jellyfin.lan'), { code: 'ENOTFOUND' }),
        Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:8096'), { code: 'ECONNREFUSED' }),
        Object.assign(new Error('timeout of 10000ms exceeded'), { code: 'ECONNABORTED' }),
        Object.assign(new Error('connect ETIMEDOUT 10.0.0.5:8096'), { code: 'ETIMEDOUT' }),
        Object.assign(new Error('write EPROTO 10.0.0.5:8920'), { code: 'EPROTO' }),
        new Error('bad request to http://emby:8096/?api_key=secret'),
      ];

      const scans = [];
      for (const error of errors) {
        scans.push(await libraryScanRequest.requestScan(failing('jellyfin', error), ['TV'], { requestedBy: 'move' }));
      }

      expect(scans.map((scan) => scan.error)).toEqual([
        'HTTP 503', 'not reachable', 'not reachable', 'timed out', 'timed out', 'request failed', 'request failed',
      ]);
      expect(scans.every((scan) => scan.ok === false && scan.serverType === 'jellyfin')).toBe(true);
    });

    test('keeps the reason Plex gave for not refreshing', async () => {
      plexModule.refreshLibrariesForSubfolders.mockRejectedValue(
        Object.assign(new Error('no Plex library is selected'), { code: plexModule.REFRESH_SKIPPED_CODE })
      );

      const scan = await libraryScanRequest.requestScan({ serverType: 'plex' }, ['TV'], { requestedBy: 'move' });

      expect(plexModule.REFRESH_SKIPPED_CODE).toEqual(expect.any(String));
      expect(scan).toEqual({ serverType: 'plex', ok: false, error: 'no Plex library is selected' });
    });

    test('logs a failure with its reason and what asked, never the error itself', async () => {
      const error = Object.assign(new Error('Request failed'), {
        response: { status: 401 },
        config: { headers: { Authorization: 'MediaBrowser Token="SECRETKEY"' } },
      });

      await libraryScanRequest.requestScan(failing('emby', error), ['TV'], { requestedBy: 'library check' });

      expect(logger.warn).toHaveBeenCalledWith(
        { serverType: 'emby', reason: 'HTTP 401', requestedBy: 'library check' },
        'Could not ask a media server to scan'
      );
      expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('SECRETKEY');
    });
  });

  describe('requestServerScan', () => {
    test('asks the connected server of that type to scan the folders', async () => {
      const jellyfin = { serverType: 'jellyfin', triggerLibraryScan: jest.fn().mockResolvedValue(undefined) };
      serverRegistry.getEnabledAdapters.mockReturnValue([{ serverType: 'plex' }, jellyfin]);

      const scan = await libraryScanRequest.requestServerScan('jellyfin', ['Videos']);

      expect(serverRegistry.getEnabledAdapters).toHaveBeenCalledWith(configModule.getConfig());
      expect(jellyfin.triggerLibraryScan).toHaveBeenCalledWith(null, { strict: true });
      expect(plexModule.refreshLibrariesForSubfolders).not.toHaveBeenCalled();
      expect(scan).toEqual({ serverType: 'jellyfin', ok: true, error: null });
    });

    test('answers a failed request with its reason and logs it as asked by the library check', async () => {
      serverRegistry.getEnabledAdapters.mockReturnValue([{ serverType: 'plex' }]);
      plexModule.refreshLibrariesForSubfolders.mockRejectedValue(
        Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:32400'), { code: 'ECONNREFUSED' })
      );

      const scan = await libraryScanRequest.requestServerScan('plex', ['TV']);

      expect(scan).toEqual({ serverType: 'plex', ok: false, error: 'not reachable' });
      expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ requestedBy: 'library check' }), expect.any(String));
      expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('after a move');
    });

    test('passes the Plex libraries a check found holding the folders', async () => {
      serverRegistry.getEnabledAdapters.mockReturnValue([{ serverType: 'plex' }]);

      const scan = await libraryScanRequest.requestServerScan('plex', ['TV'], { libraryIds: ['41'] });

      expect(plexModule.refreshLibrary).toHaveBeenCalledWith('41', { strict: true });
      expect(plexModule.refreshLibrariesForSubfolders).not.toHaveBeenCalled();
      expect(scan).toEqual({ serverType: 'plex', ok: true, error: null });
    });

    test('answers null when no server of that type is connected', async () => {
      serverRegistry.getEnabledAdapters.mockReturnValue([{ serverType: 'plex' }]);

      expect(await libraryScanRequest.requestServerScan('emby', ['TV'])).toBeNull();
      expect(plexModule.refreshLibrariesForSubfolders).not.toHaveBeenCalled();
    });
  });
});
