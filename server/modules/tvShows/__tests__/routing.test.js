/* eslint-env jest */

jest.mock('../libraryLayouts', () => ({
  isTvFolder: jest.fn(),
  hasTvFolders: jest.fn(),
  tvFolderName: jest.fn(),
}));
jest.mock('../../configModule', () => ({
  directoryPath: '/downloads',
  config: {},
  getDefaultSubfolder: jest.fn(),
}));
jest.mock('../../../models/channel', () => ({ findAll: jest.fn() }));
jest.mock('../../../models/video', () => ({ count: jest.fn() }));
jest.mock('../../../models/videoclassification', () => ({ findAll: jest.fn() }));

const ROOT = '##ROOT##';
const USE_DEFAULT = '##USE_GLOBAL_DEFAULT##';

describe('routing', () => {
  let routing;
  let layouts;
  let resolver;

  // Fakes the layout cache with the given TV folder names (compared ignoring case).
  function useTvFolders(names) {
    const byKey = new Map(names.map((name) => [name.toLowerCase(), name]));
    const lookup = (name) => (name ? byKey.get(String(name).toLowerCase()) || null : null);
    layouts.tvFolderName.mockImplementation(lookup);
    layouts.isTvFolder.mockImplementation((name) => lookup(name) !== null);
    layouts.hasTvFolders.mockReturnValue(names.length > 0);
  }

  beforeEach(() => {
    jest.clearAllMocks();
    layouts = require('../libraryLayouts');
    resolver = require('../../download/downloadSettingsResolver');
    routing = require('../routing');
    useTvFolders([]);
  });

  describe('resolveDestination with no TV folders', () => {
    const hardOverrides = [null, 'Kids', ROOT, USE_DEFAULT];
    const channelRecords = [
      null,
      { sub_folder: null, enabled: true },
      { sub_folder: 'Kids', enabled: true },
      { sub_folder: USE_DEFAULT, enabled: true },
      { sub_folder: 'Kids', enabled: false },
    ];
    const softFallbacks = [null, 'Music', ROOT];
    const globalDefaults = ['Videos', null];

    const cases = [];
    for (const hardOverride of hardOverrides) {
      for (const channelRecord of channelRecords) {
        for (const softFallback of softFallbacks) {
          for (const globalDefault of globalDefaults) {
            const input = { hardOverride, channelRecord, softFallback, globalDefault };
            cases.push([JSON.stringify(input), input]);
          }
        }
      }
    }

    test.each(cases)('answers as resolveFinalSubfolder does for %s', (_label, input) => {
      const settingsRecord = input.channelRecord && input.channelRecord.enabled ? input.channelRecord : null;
      const expected = resolver.resolveFinalSubfolder({ ...input, channelRecord: settingsRecord });

      expect(routing.resolveDestination(input)).toEqual({
        layout: 'videos',
        subfolder: expected,
        redirectedFrom: null,
      });
    });

    test('answers the main folder when given nothing at all', () => {
      expect(routing.resolveDestination()).toEqual({ layout: 'videos', subfolder: null, redirectedFrom: null });
    });
  });

  describe('resolveDestination with TV folder "TV Shows" and default folder "Videos"', () => {
    const globalDefault = 'Videos';
    const tvChannel = { sub_folder: 'TV Shows', enabled: true };

    beforeEach(() => {
      useTvFolders(['TV Shows']);
    });

    test('an enabled channel in the TV folder saves to it', () => {
      expect(routing.resolveDestination({ channelRecord: tvChannel, globalDefault }))
        .toEqual({ layout: 'tv', libraryFolder: 'TV Shows' });
    });

    test('answers the registry spelling of the TV folder', () => {
      expect(routing.resolveDestination({ channelRecord: { sub_folder: 'tv shows', enabled: true }, globalDefault }))
        .toEqual({ layout: 'tv', libraryFolder: 'TV Shows' });
    });

    test('a disabled channel in the TV folder still saves to it', () => {
      expect(routing.resolveDestination({ channelRecord: { ...tvChannel, enabled: false }, globalDefault }))
        .toEqual({ layout: 'tv', libraryFolder: 'TV Shows' });
    });

    test('a disabled channel in the TV folder ignores a soft fallback', () => {
      expect(routing.resolveDestination({
        channelRecord: { ...tvChannel, enabled: false },
        softFallback: 'Music',
        globalDefault,
      })).toEqual({ layout: 'tv', libraryFolder: 'TV Shows' });
    });

    test('a hard override sends a TV channel video to that Videos folder', () => {
      expect(routing.resolveDestination({ hardOverride: 'Kids', channelRecord: tvChannel, globalDefault }))
        .toEqual({ layout: 'videos', subfolder: 'Kids', redirectedFrom: null });
    });

    test('a hard override naming the TV folder falls back to the default folder', () => {
      expect(routing.resolveDestination({ hardOverride: 'TV Shows', globalDefault }))
        .toEqual({ layout: 'videos', subfolder: 'Videos', redirectedFrom: 'tv-folder' });
    });

    test('a hard override to the main folder falls back to the default folder', () => {
      expect(routing.resolveDestination({ hardOverride: ROOT, globalDefault }))
        .toEqual({ layout: 'videos', subfolder: 'Videos', redirectedFrom: 'main-folder' });
    });

    test('a soft fallback naming the TV folder falls back to the default folder', () => {
      expect(routing.resolveDestination({ softFallback: 'TV Shows', globalDefault }))
        .toEqual({ layout: 'videos', subfolder: 'Videos', redirectedFrom: 'tv-folder' });
    });

    test('a soft fallback to the main folder falls back to the default folder', () => {
      expect(routing.resolveDestination({ softFallback: ROOT, globalDefault }))
        .toEqual({ layout: 'videos', subfolder: 'Videos', redirectedFrom: 'main-folder' });
    });

    test('an enabled channel in the main folder falls back to the default folder', () => {
      expect(routing.resolveDestination({ channelRecord: { sub_folder: null, enabled: true }, globalDefault }))
        .toEqual({ layout: 'videos', subfolder: 'Videos', redirectedFrom: 'main-folder' });
    });

    test('a Videos folder is not redirected', () => {
      expect(routing.resolveDestination({ channelRecord: { sub_folder: 'Kids', enabled: true }, globalDefault }))
        .toEqual({ layout: 'videos', subfolder: 'Kids', redirectedFrom: null });
    });
  });

  describe('resolveDestination with TV folder "TV Shows" and an unusable default folder', () => {
    beforeEach(() => {
      useTvFolders(['TV Shows']);
    });

    test('a default folder that is a TV folder falls back to the main folder', () => {
      expect(routing.resolveDestination({ globalDefault: 'TV Shows' }))
        .toEqual({ layout: 'videos', subfolder: null, redirectedFrom: 'tv-folder' });
    });

    test('an empty default folder leaves the main folder', () => {
      expect(routing.resolveDestination({ globalDefault: null }))
        .toEqual({ layout: 'videos', subfolder: null, redirectedFrom: 'main-folder' });
    });
  });

  describe('savesAsEpisode', () => {
    const tvChannel = { sub_folder: 'TV Shows', enabled: true };

    beforeEach(() => {
      useTvFolders(['TV Shows']);
    });

    test.each([
      ['an enabled TV channel', { channelRecord: tvChannel }, true],
      ['a disabled TV channel', { channelRecord: { ...tvChannel, enabled: false } }, true],
      ['a TV channel with a hard override', { hardOverride: 'Kids', channelRecord: tvChannel }, false],
      ['a hard override naming the TV folder', { hardOverride: 'TV Shows' }, false],
      ['a Videos channel', { channelRecord: { sub_folder: 'Kids', enabled: true } }, false],
      ['no channel', {}, false],
    ])('agrees with resolveDestination for %s', (_label, input, expected) => {
      const destination = routing.resolveDestination({ ...input, globalDefault: 'Videos' });
      expect(routing.savesAsEpisode(input)).toBe(expected);
      expect(destination.layout === 'tv').toBe(expected);
    });
  });

  describe('coerceAudioFormat', () => {
    test.each(['mp3_only', 'video_mp3'])('downgrades %s for a TV owner with no override', (audioFormat) => {
      expect(routing.coerceAudioFormat({ audioFormat, ownerIsTvChannel: true }))
        .toEqual({ audioFormat: null, downgraded: true });
    });

    test('keeps an MP3 type when a hard override is set', () => {
      expect(routing.coerceAudioFormat({ audioFormat: 'mp3_only', hardOverride: 'Kids', ownerIsTvChannel: true }))
        .toEqual({ audioFormat: 'mp3_only', downgraded: false });
    });

    test('keeps an MP3 type for an owner that is not a TV channel', () => {
      expect(routing.coerceAudioFormat({ audioFormat: 'video_mp3', ownerIsTvChannel: false }))
        .toEqual({ audioFormat: 'video_mp3', downgraded: false });
    });

    test('keeps a null audio format', () => {
      expect(routing.coerceAudioFormat({ audioFormat: null, ownerIsTvChannel: true }))
        .toEqual({ audioFormat: null, downgraded: false });
    });
  });
});
