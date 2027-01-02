const ROOT = '/data';

const folder = (name, layout, extra = {}) => ({ name, layout, isDefault: false, hasFiles: true, channels: 1, ...extra });
const server = (serverType, libraries, samples = []) => ({ serverType, libraries, samples });
const plexTv = (overrides = {}) => ({
  id: '41', name: 'YouTube TV', type: 'tv', agent: 'tv.plex.agents.nfo.series', scanner: 'Plex TV Series',
  locations: ['Q:\\Y\\__TV'], ...overrides,
});

describe('libraryCheck', () => {
  let libraryCheck;
  let configModule;
  let libraryFolders;
  let serverRegistry;
  let libraryLocator;
  let logger;
  let UnexpectedLibraryListError;
  let config;

  beforeEach(() => {
    jest.resetModules();
    config = { plexSubfolderLibraryMappings: [], plexYoutubeLibraryId: '37' };
    jest.doMock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
    jest.doMock('../../configModule', () => ({
      getConfig: jest.fn(() => config),
      updateConfig: jest.fn((next) => { config = next; }),
      directoryPath: ROOT,
    }));
    jest.doMock('../../tvShows/libraryFolders', () => ({ listLibraryFolders: jest.fn() }));
    jest.doMock('../serverRegistry', () => ({ getEnabledAdapters: jest.fn() }));
    jest.doMock('../libraryLocator', () => {
      const { matchLibraries } = jest.requireActual('../libraryMatcher');
      return {
        locate: jest.fn(async (adapter, folders) => {
          if (adapter.unreachable) throw Object.assign(new Error('connect ECONNREFUSED'), { isAxiosError: true });
          if (adapter.locateError) throw adapter.locateError;
          if (adapter.stalls) return new Promise(() => {});
          if (adapter.onLocate) adapter.onLocate();
          const libraries = adapter.listLibraries ? await adapter.listLibraries() : adapter.libraries;
          return {
            libraries,
            match: matchLibraries({ folders, libraries, samples: adapter.samples, containerRoot: ROOT }),
          };
        }),
      };
    });
    libraryCheck = require('../libraryCheck');
    configModule = require('../../configModule');
    libraryFolders = require('../../tvShows/libraryFolders');
    serverRegistry = require('../serverRegistry');
    libraryLocator = require('../libraryLocator');
    logger = require('../../../logger');
    ({ UnexpectedLibraryListError } = require('../adapters/baseAdapter'));
  });

  const run = async (folders, servers, options) => {
    libraryFolders.listLibraryFolders.mockResolvedValue(folders);
    serverRegistry.getEnabledAdapters.mockReturnValue(servers);
    return libraryCheck.check(options);
  };
  const reportOf = (result, folderName, serverType) => result.folders
    .find((entry) => entry.name === folderName).servers.find((entry) => entry.serverType === serverType);
  const codes = (report) => report.issues.map((issue) => issue.code);

  describe('TV folders', () => {
    test('is fine with a Plex TV library mapped for refreshes', async () => {
      config.plexSubfolderLibraryMappings = [{ subfolder: 'TV', libraryId: '41' }];
      const result = await run([folder('', 'videos'), folder('TV', 'tv')], [server('plex', [plexTv()])]);

      const report = reportOf(result, 'TV', 'plex');
      expect(report.status).toBe('ok');
      expect(report.plexMapping).toEqual({ mappedLibraryId: '41', suggestedLibraryId: '41', choice: 'library' });
    });

    test('suggests the Plex refresh mapping when the folder has none', async () => {
      const result = await run([folder('', 'videos'), folder('TV', 'tv')], [server('plex', [plexTv()])]);

      const report = reportOf(result, 'TV', 'plex');
      expect(report.plexMapping).toEqual({ mappedLibraryId: null, suggestedLibraryId: '41', choice: 'none' });
      expect(codes(report)).toEqual(['plexMappingMissing']);
    });

    test('reports a refresh mapping to another library', async () => {
      config.plexSubfolderLibraryMappings = [{ subfolder: 'TV', libraryId: '37' }];
      const result = await run([folder('', 'videos'), folder('TV', 'tv')], [server('plex', [plexTv()])]);

      const report = reportOf(result, 'TV', 'plex');
      expect(codes(report)).toEqual(['plexMappingMismatch']);
      expect(report.issues[0].message).toBe('New episodes in __TV refresh library 37, not YouTube TV.');
    });

    test('reports a missing TV library and the Plex root library that shows the episodes a second time', async () => {
      const result = await run([folder('', 'videos'), folder('Kids', 'videos'), folder('TV', 'tv')], [
        server('plex', [{ id: 'root', name: 'YouTube', type: 'videos', locations: ['Q:\\Y'] }, { id: 'k', name: 'Kids', type: 'videos', locations: ['Q:\\Y\\__Kids'] }]),
      ]);

      const report = reportOf(result, 'TV', 'plex');
      expect(report.status).toBe('missing');
      expect(codes(report)).toEqual(['noLibrary', 'overlap']);
    });

    test('treats a Jellyfin TV library inside another library as missing, since Jellyfin skips it', async () => {
      const result = await run([folder('', 'videos'), folder('Kids', 'videos'), folder('TV', 'tv')], [
        server('jellyfin', [
          { id: 'root', name: 'YouTube', type: 'mixed', locations: ['Q:\\Y'] },
          { id: 'tv', name: 'Shows', type: 'tv', locations: ['Q:\\Y\\__TV'] },
        ]),
      ]);

      const report = reportOf(result, 'TV', 'jellyfin');
      expect(report.status).toBe('missing');
      expect(codes(report)).toEqual(['nestedLibrary']);
      expect(report.issues[0].message).toContain('the TV library for it stays empty');
    });

    test('names the TV libraries that seem to hold the folder from different places', async () => {
      const result = await run([folder('', 'videos'), folder('TV', 'tv')], [
        server('plex', [
          plexTv(),
          plexTv({ id: '42', name: 'Old TV', locations: ['D:\\Old\\__TV'] }),
          { id: '2', name: 'YouTube', type: 'videos', locations: ['Q:\\Y\\__TV'] },
        ]),
      ]);

      const issue = reportOf(result, 'TV', 'plex').issues.find((entry) => entry.code === 'ambiguous');
      expect(issue.message).toContain('(YouTube TV, Old TV)');
    });

    test('reports two TV libraries pointed at the same folder', async () => {
      config.plexSubfolderLibraryMappings = [{ subfolder: 'TV', libraryId: '41' }];
      const result = await run([folder('', 'videos'), folder('TV', 'tv')], [
        server('plex', [plexTv(), plexTv({ id: '42', name: 'YouTube TV (Personal Media)', agent: 'tv.plex.agents.none' })]),
      ]);

      const report = reportOf(result, 'TV', 'plex');
      expect(codes(report)).toContain('duplicateLibrary');
      expect(report.issues.find((issue) => issue.code === 'duplicateLibrary').message)
        .toBe('YouTube TV, YouTube TV (Personal Media) all point at __TV. Keep one: each shows every episode.');
      expect(report.plexMapping.suggestedLibraryId).toBeNull();
    });

    test('reports a TV folder in a Movies library', async () => {
      const result = await run([folder('', 'videos'), folder('TV', 'tv')], [
        server('plex', [plexTv({ type: 'videos', agent: 'tv.plex.agents.none', scanner: 'Plex Movie' })]),
      ]);

      expect(codes(reportOf(result, 'TV', 'plex'))).toContain('wrongType');
    });

    test('names Emby library types as Emby spells them', async () => {
      const result = await run([folder('', 'videos'), folder('TV', 'tv')], [
        server('emby', [{ id: 'mx', name: 'Everything', type: 'mixed', locations: ['/media/__TV'] }]),
      ]);

      const issue = reportOf(result, 'TV', 'emby').issues.find((entry) => entry.code === 'wrongType');
      expect(issue.message).toBe('Everything is a Mixed content library. A TV shows folder needs a TV shows library.');
    });

    test.each([
      [{ agent: 'tv.plex.agents.series' }, 'plexSeriesAgent'],
      [{ agent: 'com.plexapp.agents.none' }, 'plexLegacyAgent'],
      [{ scanner: 'Plex Series Scanner' }, 'plexLegacyAgent'],
    ])('reports Plex agent %o as %s', async (overrides, code) => {
      config.plexSubfolderLibraryMappings = [{ subfolder: 'TV', libraryId: '41' }];
      const result = await run([folder('', 'videos'), folder('TV', 'tv')], [server('plex', [plexTv(overrides)])]);

      expect(codes(reportOf(result, 'TV', 'plex'))).toEqual([code]);
    });

    test('names Jellyfin\'s video library types as Jellyfin spells them', async () => {
      const result = await run([folder('', 'videos'), folder('TV', 'tv')], [
        server('jellyfin', [{ id: 'f', name: 'Films', type: 'videos', locations: ['/media/__TV'] }]),
      ]);

      const issue = reportOf(result, 'TV', 'jellyfin').issues.find((entry) => entry.code === 'wrongType');
      expect(issue.message).toBe('Films is a Movies or Home Videos and Photos library. A TV shows folder needs a Shows library.');
    });

    test('names Emby\'s video library types as Emby spells them', async () => {
      const result = await run([folder('', 'videos'), folder('TV', 'tv')], [
        server('emby', [{ id: 'f', name: 'Films', type: 'videos', locations: ['/media/__TV'] }]),
      ]);

      const issue = reportOf(result, 'TV', 'emby').issues.find((entry) => entry.code === 'wrongType');
      expect(issue.message).toBe('Films is a Movies or Home videos & photos library. A TV shows folder needs a TV shows library.');
    });

    test('reports a Jellyfin library that saves NFO files and looks episodes up online', async () => {
      const result = await run([folder('', 'videos'), folder('TV', 'tv')], [
        server('jellyfin', [{ id: 'tv', name: 'Shows', type: 'tv', locations: ['/media/__TV'], nfoSaver: true, onlineFetchers: true }]),
      ]);

      const report = reportOf(result, 'TV', 'jellyfin');
      expect(codes(report)).toEqual(['nfoSaver', 'onlineFetchers']);
      expect(report.issues[0].message).toBe(
        'Shows saves NFO files, so the server rewrites the NFO files Youtarr writes. Turn off Nfo under this library\'s metadata savers.'
      );
    });

    test('reads a library with no locations as holding no folder', async () => {
      const result = await run([folder('', 'videos'), folder('TV', 'tv')], [
        server('jellyfin', [
          { id: 'new', name: 'New Shows', type: 'tv', locations: [] },
          { id: 'tv', name: 'Shows', type: 'tv', locations: ['/media/__TV'] },
        ]),
      ]);

      expect(result.servers).toEqual([expect.objectContaining({ serverType: 'jellyfin', reachable: true, error: null })]);
      const report = reportOf(result, 'TV', 'jellyfin');
      expect(report.status).toBe('ok');
      expect(report.libraries.map((library) => library.id)).toEqual(['tv']);
    });

    test('raises nothing for a library mounted at the folder under another name', async () => {
      const result = await run([folder('', 'videos'), folder('TV', 'tv')], [
        server('emby', [{ id: 'tv', name: 'Shows', type: 'tv', locations: ['/tvshows'] }], [{
          serverPath: '/tvshows/Chan/Season 2024/S2024E01011200 - T [abcDEF12345].mp4',
          containerPath: `${ROOT}/__TV/Chan/Season 2024/S2024E01011200 - T [abcDEF12345].mp4`,
        }]),
      ]);

      const report = reportOf(result, 'TV', 'emby');
      expect(report.status).toBe('ok');
      expect(codes(report)).toEqual([]);
    });

    test('reports no missing mapping when the user chose the default library', async () => {
      config.plexSubfolderLibraryMappings = [{ subfolder: 'TV', libraryId: null }];
      const result = await run([folder('', 'videos'), folder('TV', 'tv')], [server('plex', [plexTv()])]);

      const report = reportOf(result, 'TV', 'plex');
      expect(report.plexMapping).toEqual({ mappedLibraryId: null, suggestedLibraryId: '41', choice: 'default' });
      expect(codes(report)).toEqual([]);
    });

    test('reads a hand-made entry with an empty library id as the default library', async () => {
      config.plexSubfolderLibraryMappings = [{ subfolder: 'TV Shows', libraryId: '' }];
      const result = await run([folder('', 'videos'), folder('TV Shows', 'tv')], [
        server('plex', [plexTv({ locations: ['Q:\\Y\\__TV Shows'] })]),
      ]);

      const report = reportOf(result, 'TV Shows', 'plex');
      expect(report.plexMapping).toEqual({ mappedLibraryId: null, suggestedLibraryId: '41', choice: 'default' });
      expect(codes(report)).toEqual([]);
      await expect(libraryCheck.applyPlexMapping('TV Shows', '41')).rejects.toMatchObject({ status: 409 });
      expect(configModule.updateConfig).not.toHaveBeenCalled();
    });

    test('applyPlexMapping refuses a folder that already has a setting', async () => {
      config.plexSubfolderLibraryMappings = [{ subfolder: 'TV', libraryId: null }];
      libraryFolders.listLibraryFolders.mockResolvedValue([folder('', 'videos'), folder('TV', 'tv')]);
      serverRegistry.getEnabledAdapters.mockReturnValue([server('plex', [plexTv()])]);

      await expect(libraryCheck.applyPlexMapping('TV', '41')).rejects.toMatchObject({
        status: 409, message: '__TV already refreshes another Plex library.',
      });
    });
  });

  describe('a library on the whole downloads folder beside a TV shows folder', () => {
    const libraries = [
      { id: '30', name: 'YouTube Movies', type: 'videos', locations: ['Q:\\Y'] },
      { id: '31', name: 'Shows', type: 'tv', locations: ['Q:\\Y\\__TV Shows'] },
    ];
    const folders = [folder('', 'videos'), folder('TV Shows', 'tv')];

    test('leaves the TV shows folder missing on Jellyfin, naming the covering library', async () => {
      const result = await run(folders, [server('jellyfin', libraries)]);

      const report = reportOf(result, 'TV Shows', 'jellyfin');
      expect(report.status).toBe('missing');
      expect(codes(report)).toEqual(['nestedLibrary']);
      expect(report.issues[0]).toMatchObject({ libraryId: '30' });
      expect(report.issues[0].message).toContain('YouTube Movies (at Q:\\Y) includes __TV Shows');
    });

    test('warns about the second copy on Plex', async () => {
      config.plexSubfolderLibraryMappings = [{ subfolder: 'TV Shows', libraryId: '31' }];
      const result = await run(folders, [server('plex', libraries)]);

      const report = reportOf(result, 'TV Shows', 'plex');
      expect(report.status).toBe('warning');
      expect(codes(report)).toEqual(['overlap']);
      expect(report.issues[0]).toMatchObject({ libraryId: '30' });
    });
  });

  describe('Video Library IDs', () => {
    const tvLibrary = (inScanList) => ({ id: 'tv', name: 'Shows', type: 'tv', locations: ['/media/__TV'], inScanList });

    test('warns when a Jellyfin library that holds the folder is not in the list', async () => {
      const result = await run([folder('', 'videos'), folder('TV', 'tv')], [server('jellyfin', [tvLibrary(false)])]);

      const report = reportOf(result, 'TV', 'jellyfin');
      expect(report.status).toBe('warning');
      expect(report.issues).toEqual([{
        code: 'notInScanList',
        libraryId: 'tv',
        message: 'New downloads in __TV wait for Jellyfin\'s own scan: Shows is not in Youtarr\'s Video Library IDs for Jellyfin.',
      }]);
    });

    test.each([null, true])('says nothing when inScanList is %p', async (inScanList) => {
      const result = await run([folder('', 'videos'), folder('TV', 'tv')], [server('jellyfin', [tvLibrary(inScanList)])]);

      const report = reportOf(result, 'TV', 'jellyfin');
      expect(report.status).toBe('ok');
      expect(report.issues).toEqual([]);
    });

    test('warns about an Emby library that covers a Videos folder', async () => {
      const result = await run([folder('', 'videos'), folder('Kids', 'videos')], [
        server('emby', [
          { id: 'root', name: 'YouTube', type: 'videos', locations: ['Q:\\Y'], inScanList: false },
          { id: 'k', name: 'Kids', type: 'videos', locations: ['Q:\\Y\\__Kids'], inScanList: true },
        ]),
      ]);

      const report = reportOf(result, 'Kids', 'emby');
      expect(report.status).toBe('warning');
      expect(report.issues).toEqual([expect.objectContaining({ code: 'notInScanList', libraryId: 'root' })]);
      expect(report.issues[0].message).toBe(
        'New downloads in __Kids wait for Emby\'s own scan: YouTube is not in Youtarr\'s Video Library IDs for Emby.'
      );
    });
  });

  describe('downloadsPath', () => {
    test('gives the server\'s downloads folder when one candidate is known', async () => {
      const result = await run([folder('', 'videos'), folder('TV', 'tv')], [server('plex', [plexTv()])]);
      expect(result.servers[0].downloadsPath).toBe('Q:\\Y');
    });

    test('is null when the main folder can\'t be found', async () => {
      const result = await run([folder('', 'videos')], [server('jellyfin', [{ id: '1', name: 'Films', type: 'videos', locations: ['/films'] }])]);
      expect(result.servers[0].downloadsPath).toBeNull();
    });

    test('is null when two candidates disagree', async () => {
      const libraries = [plexTv(), plexTv({ id: '42', name: 'Other', locations: ['R:\\Elsewhere\\__TV'] })];
      const result = await run([folder('', 'videos'), folder('TV', 'tv')], [server('plex', libraries)]);
      expect(result.servers[0].downloadsPath).toBeNull();
    });

    test('is null for an unreachable server', async () => {
      const result = await run([folder('', 'videos')], [{ serverType: 'plex', unreachable: true }]);
      expect(result.servers[0].downloadsPath).toBeNull();
    });

    test('is known when a sampled file carries the Windows extended-length prefix', async () => {
      const result = await run([folder('', 'videos'), folder('Videos', 'videos'), folder('TV Shows', 'tv')], [
        server('plex', [
          { id: '2', name: 'YouTube', type: 'videos', locations: ['Q:\\Youtube_test\\__Videos'] },
          plexTv({ locations: ['Q:\\Youtube_test\\__TV Shows'] }),
        ], [{
          serverPath: '\\\\?\\Q:\\Youtube_test\\__Videos\\Chan\\Chan - T [abcdefghijk].mp4',
          containerPath: `${ROOT}/__Videos/Chan/Chan - T [abcdefghijk].mp4`,
        }]),
      ]);

      expect(result.servers[0].downloadsPath).toBe('Q:\\Youtube_test');
    });
  });

  describe('Videos folders', () => {
    test('is fine inside a root library', async () => {
      const result = await run([folder('', 'videos'), folder('Kids', 'videos'), folder('TV', 'tv')], [
        server('emby', [{ id: 'root', name: 'YouTube', type: 'videos', locations: ['Q:\\Y'] }, { id: 'tv', name: 'TV', type: 'tv', locations: ['Q:\\Y\\__TV'] }]),
      ]);

      const report = reportOf(result, 'Kids', 'emby');
      expect(report.status).toBe('ok');
      expect(report.libraries).toEqual([expect.objectContaining({ id: 'root', relation: 'covers' })]);
    });

    test('reports a Videos folder in a TV library', async () => {
      const result = await run([folder('', 'videos'), folder('Kids', 'videos')], [
        server('jellyfin', [{ id: 'k', name: 'Kids', type: 'tv', locations: ['Q:\\Y\\__Kids'] }]),
      ]);

      const report = reportOf(result, 'Kids', 'jellyfin');
      expect(codes(report)).toEqual(['wrongType']);
      expect(report.issues[0].message).toBe('Kids is a Shows library, but __Kids is a Videos folder.');
    });

    test('says when no library holds the folder', async () => {
      const result = await run([folder('', 'videos'), folder('Kids', 'videos'), folder('TV', 'tv')], [
        server('plex', [plexTv({ locations: ['Q:\\Y\\__TV'] })]),
      ]);

      expect(reportOf(result, 'Kids', 'plex').status).toBe('missing');
    });

    test('counts a music library as holding the folder (MP3 channels)', async () => {
      const result = await run([folder('', 'videos'), folder('Music', 'videos'), folder('TV', 'tv')], [
        server('plex', [plexTv(), { id: '40', name: 'YouTube Music', type: 'music', locations: ['Q:\\Y\\__Music'], nfoSaver: true }]),
      ]);

      const report = reportOf(result, 'Music', 'plex');
      expect(report.status).toBe('ok');
      expect(report.libraries).toEqual([expect.objectContaining({ id: '40', relation: 'exact' })]);
    });

    test('does not count a music library at a parent folder: it says nothing about the videos', async () => {
      const result = await run([folder('', 'videos'), folder('Kids', 'videos'), folder('TV', 'tv')], [
        server('plex', [plexTv(), { id: '40', name: 'YouTube Music', type: 'music', locations: ['Q:\\Y'] }]),
      ]);

      expect(reportOf(result, 'Kids', 'plex').status).toBe('missing');
    });

    test('does not count a music library as holding a TV folder', async () => {
      const result = await run([folder('', 'videos'), folder('TV', 'tv')], [
        server('plex', [{ id: '40', name: 'YouTube Music', type: 'music', locations: ['Q:\\Y\\__TV'] }]),
      ]);

      expect(reportOf(result, 'TV', 'plex').status).toBe('missing');
    });
  });

  test('reports a server it could not read', async () => {
    const result = await run([folder('', 'videos')], [{ serverType: 'emby', unreachable: true }]);

    expect(result.servers).toEqual([expect.objectContaining({ serverType: 'emby', reachable: false })]);
    expect(reportOf(result, '', 'emby').status).toBe('unreachable');
  });

  test('reports the servers it could read beside one it could not, and writes nothing', async () => {
    config.plexSubfolderLibraryMappings = [{ subfolder: 'TV', libraryId: '41' }];
    const result = await run([folder('', 'videos'), folder('TV', 'tv')], [
      server('plex', [plexTv()]),
      { serverType: 'emby', unreachable: true },
    ]);

    expect(result.servers).toEqual([
      { serverType: 'plex', name: 'Plex', reachable: true, error: null, downloadsPath: 'Q:\\Y' },
      { serverType: 'emby', name: 'Emby', reachable: false, error: 'connect ECONNREFUSED', downloadsPath: null },
    ]);
    for (const entry of result.folders) {
      expect(reportOf(result, entry.name, 'emby')).toEqual({
        serverType: 'emby',
        status: 'unreachable',
        libraries: [],
        issues: [{ code: 'unreachable', message: 'Couldn\'t read Emby\'s libraries: connect ECONNREFUSED' }],
      });
    }
    expect(reportOf(result, 'TV', 'plex').status).toBe('ok');
    expect(configModule.updateConfig).not.toHaveBeenCalled();
  });

  test('reads a server that answers something other than a library list as unreachable, with the reason', async () => {
    config.plexSubfolderLibraryMappings = [{ subfolder: 'TV', libraryId: '41' }];
    const result = await run([folder('', 'videos'), folder('TV', 'tv')], [
      server('plex', [plexTv()]),
      { serverType: 'jellyfin', locateError: new UnexpectedLibraryListError('jellyfin') },
    ]);

    const reason = 'Jellyfin answered with something that is not a library list. Check the server address in Youtarr\'s settings.';
    expect(result.servers).toEqual([
      { serverType: 'plex', name: 'Plex', reachable: true, error: null, downloadsPath: 'Q:\\Y' },
      { serverType: 'jellyfin', name: 'Jellyfin', reachable: false, error: reason, downloadsPath: null },
    ]);
    expect(reportOf(result, 'TV', 'jellyfin')).toEqual({
      serverType: 'jellyfin',
      status: 'unreachable',
      libraries: [],
      issues: [{ code: 'unreachable', message: `Couldn't read Jellyfin's libraries: ${reason}` }],
    });
    expect(reportOf(result, 'TV', 'plex').status).toBe('ok');
    expect(logger.error).not.toHaveBeenCalled();
  });

  test('reports a failure inside Youtarr with a neutral reason and logs the error', async () => {
    const err = new TypeError('Cannot read properties of undefined (reading \'youtubeId\')');
    const result = await run([folder('', 'videos'), folder('TV', 'tv')], [{ serverType: 'plex', locateError: err }]);

    expect(result.servers).toEqual([{
      serverType: 'plex', name: 'Plex', reachable: false, error: 'Youtarr could not check this server. See Youtarr\'s log.', downloadsPath: null,
    }]);
    expect(reportOf(result, 'TV', 'plex').issues).toEqual([{
      code: 'unreachable', message: 'Couldn\'t read Plex\'s libraries: Youtarr could not check this server. See Youtarr\'s log.',
    }]);
    expect(logger.error).toHaveBeenCalledWith({ err, serverType: 'plex' }, expect.any(String));
  });

  describe('a server that does not answer', () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    test('reads unreachable after 30 seconds while the other servers are reported', async () => {
      jest.useFakeTimers();
      config.plexSubfolderLibraryMappings = [{ subfolder: 'TV', libraryId: '41' }];
      libraryFolders.listLibraryFolders.mockResolvedValue([folder('', 'videos'), folder('TV', 'tv')]);
      serverRegistry.getEnabledAdapters.mockReturnValue([server('plex', [plexTv()]), { serverType: 'jellyfin', stalls: true }]);
      let settled = false;
      const pending = libraryCheck.check().finally(() => { settled = true; });

      await jest.advanceTimersByTimeAsync(30 * 1000 - 1);
      expect(settled).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      const result = await pending;

      expect(result.servers).toEqual([
        { serverType: 'plex', name: 'Plex', reachable: true, error: null, downloadsPath: 'Q:\\Y' },
        { serverType: 'jellyfin', name: 'Jellyfin', reachable: false, error: 'Jellyfin did not answer within 30 seconds', downloadsPath: null },
      ]);
      expect(reportOf(result, 'TV', 'jellyfin').status).toBe('unreachable');
      expect(reportOf(result, 'TV', 'plex').status).toBe('ok');
      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ serverType: 'jellyfin' }), expect.any(String)
      );
    });
  });

  test('reports only the folders asked for', async () => {
    const result = await run([folder('', 'videos'), folder('TV', 'tv')], [server('plex', [plexTv()])], { folders: ['tv'] });

    expect(result.folders.map((entry) => entry.name)).toEqual(['TV']);
  });

  describe('applyPlexMapping', () => {
    beforeEach(() => {
      libraryFolders.listLibraryFolders.mockResolvedValue([folder('', 'videos'), folder('TV', 'tv')]);
      serverRegistry.getEnabledAdapters.mockReturnValue([server('plex', [plexTv()])]);
    });

    test('maps the folder to the one Plex TV library that holds it', async () => {
      config.plexSubfolderLibraryMappings = [{ subfolder: 'Kids', libraryId: '12' }];

      expect(await libraryCheck.applyPlexMapping('TV', '41')).toEqual({
        mappedLibraryId: '41',
        choice: 'library',
        plexSubfolderLibraryMappings: [{ subfolder: 'Kids', libraryId: '12' }, { subfolder: 'TV', libraryId: '41' }],
      });
      expect(configModule.updateConfig).toHaveBeenCalledWith(expect.objectContaining({
        plexSubfolderLibraryMappings: [{ subfolder: 'Kids', libraryId: '12' }, { subfolder: 'TV', libraryId: '41' }],
      }));
    });

    test('contacts only Plex', async () => {
      const jellyfin = { serverType: 'jellyfin', listLibraries: jest.fn(async () => []) };
      const emby = { serverType: 'emby', listLibraries: jest.fn(async () => []) };
      serverRegistry.getEnabledAdapters.mockReturnValue([jellyfin, server('plex', [plexTv()]), emby]);

      await libraryCheck.applyPlexMapping('TV', '41');

      expect(libraryLocator.locate).toHaveBeenCalledTimes(1);
      expect(libraryLocator.locate).toHaveBeenCalledWith(expect.objectContaining({ serverType: 'plex' }), expect.any(Array));
      expect(jellyfin.listLibraries).not.toHaveBeenCalled();
      expect(emby.listLibraries).not.toHaveBeenCalled();
    });

    test('answers with the saved mappings when the folder already maps to that library', async () => {
      config.plexSubfolderLibraryMappings = [{ subfolder: 'TV', libraryId: '41' }];

      expect(await libraryCheck.applyPlexMapping('TV', '41')).toEqual({
        mappedLibraryId: '41',
        choice: 'library',
        plexSubfolderLibraryMappings: [{ subfolder: 'TV', libraryId: '41' }],
      });
      expect(configModule.updateConfig).not.toHaveBeenCalled();
    });

    test('never replaces an existing mapping', async () => {
      config.plexSubfolderLibraryMappings = [{ subfolder: 'TV', libraryId: '37' }];

      await expect(libraryCheck.applyPlexMapping('TV', '41')).rejects.toMatchObject({ status: 409 });
      expect(configModule.updateConfig).not.toHaveBeenCalled();
    });

    test('refuses a library that does not hold the folder', async () => {
      await expect(libraryCheck.applyPlexMapping('TV', '99')).rejects.toMatchObject({ status: 409 });
    });

    test.each([
      ['the main folder', '', [folder('', 'videos')], 'Choose a TV shows folder to map.'],
      ['a Videos folder', 'Kids', [folder('', 'videos'), folder('Kids', 'videos')], '__Kids isn\'t a TV shows folder.'],
    ])('refuses %s with 400', async (_label, name, folders, message) => {
      libraryFolders.listLibraryFolders.mockResolvedValue(folders);

      await expect(libraryCheck.applyPlexMapping(name, '41')).rejects.toMatchObject({ status: 400, message });
      expect(configModule.updateConfig).not.toHaveBeenCalled();
    });

    test('refuses an entry saved while the check ran, and writes nothing', async () => {
      serverRegistry.getEnabledAdapters.mockReturnValue([{
        ...server('plex', [plexTv()]),
        onLocate: () => {
          config = { ...config, plexSubfolderLibraryMappings: [{ subfolder: 'TV', libraryId: '37' }] };
        },
      }]);

      await expect(libraryCheck.applyPlexMapping('TV', '41')).rejects.toMatchObject({
        status: 409, message: '__TV already refreshes another Plex library.',
      });
      expect(configModule.updateConfig).not.toHaveBeenCalled();
    });

    test('refuses while Plex is unreachable and writes nothing', async () => {
      serverRegistry.getEnabledAdapters.mockReturnValue([{ serverType: 'plex', unreachable: true }]);

      await expect(libraryCheck.applyPlexMapping('TV', '41')).rejects.toMatchObject({
        status: 409, message: 'Plex isn\'t configured or can\'t be reached.',
      });
      expect(configModule.updateConfig).not.toHaveBeenCalled();
    });
  });
});
