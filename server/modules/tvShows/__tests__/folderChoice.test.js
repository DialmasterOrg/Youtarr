jest.mock('../libraryLayouts', () => ({
  isTvFolder: jest.fn(),
  hasTvFolders: jest.fn(),
  tvFolderName: jest.fn(),
}));
jest.mock('../../configModule', () => ({
  getDefaultSubfolder: jest.fn(),
  getConfig: jest.fn(),
}));

describe('folderChoice', () => {
  let libraryLayouts;
  let configModule;
  let folderChoice;

  const ROOT = '##ROOT##';
  const GLOBAL_DEFAULT = '##USE_GLOBAL_DEFAULT##';
  const MODES = ['none', 'default', 'main'];

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    libraryLayouts = require('../libraryLayouts');
    configModule = require('../../configModule');
    folderChoice = require('../folderChoice');
    libraryLayouts.isTvFolder.mockReturnValue(false);
    libraryLayouts.hasTvFolders.mockReturnValue(false);
    configModule.getDefaultSubfolder.mockReturnValue('Videos');
  });

  const withTvFolder = (defaultFolder) => {
    libraryLayouts.hasTvFolders.mockReturnValue(true);
    libraryLayouts.isTvFolder.mockImplementation((name) => name.toLowerCase() === 'tv shows');
    configModule.getDefaultSubfolder.mockReturnValue(defaultFolder);
  };

  describe('with no TV folders', () => {
    const values = [undefined, null, '', ROOT, GLOBAL_DEFAULT, 'Kids', '  Kids  ', 'TV Shows', 5, {}];

    test.each(values)('returns null for %p in every mode', (value) => {
      MODES.forEach((emptyMeans) => {
        expect(folderChoice.videosFolderProblem(value, { emptyMeans })).toBeNull();
      });
    });

    test('an empty default folder is fine', () => {
      configModule.getDefaultSubfolder.mockReturnValue(null);
      MODES.forEach((emptyMeans) => {
        expect(folderChoice.videosFolderProblem(GLOBAL_DEFAULT, { emptyMeans })).toBeNull();
        expect(folderChoice.videosFolderProblem(null, { emptyMeans })).toBeNull();
      });
    });
  });

  describe('with a TV folder and default folder Videos', () => {
    beforeEach(() => withTvFolder('Videos'));

    test('refuses the TV folder by name', () => {
      expect(folderChoice.videosFolderProblem('TV Shows', { emptyMeans: 'none' }))
        .toBe(folderChoice.TV_FOLDER_PER_CHANNEL_MESSAGE);
    });

    test('refuses the TV folder when only the case differs', () => {
      expect(folderChoice.videosFolderProblem('tv shows', { emptyMeans: 'none' }))
        .toBe(folderChoice.TV_FOLDER_PER_CHANNEL_MESSAGE);
    });

    test('trims the name before judging it', () => {
      expect(folderChoice.videosFolderProblem('  TV Shows ', { emptyMeans: 'none' }))
        .toBe(folderChoice.TV_FOLDER_PER_CHANNEL_MESSAGE);
    });

    test.each([
      [null, 'main'],
      ['', 'main'],
      [ROOT, 'none'],
    ])('refuses %p meaning the main folder (emptyMeans %s)', (value, emptyMeans) => {
      expect(folderChoice.videosFolderProblem(value, { emptyMeans }))
        .toBe(folderChoice.MAIN_FOLDER_UNAVAILABLE_MESSAGE);
    });

    test.each([
      [null, 'none'],
      [null, 'default'],
      [GLOBAL_DEFAULT, 'main'],
      ['Kids', 'main'],
      [undefined, 'main'],
      [5, 'main'],
    ])('accepts %p (emptyMeans %s)', (value, emptyMeans) => {
      expect(folderChoice.videosFolderProblem(value, { emptyMeans })).toBeNull();
    });
  });

  describe('with a TV folder and an empty default folder', () => {
    beforeEach(() => withTvFolder(null));

    test('refuses the global default sentinel', () => {
      expect(folderChoice.videosFolderProblem(GLOBAL_DEFAULT, { emptyMeans: 'none' }))
        .toBe(folderChoice.MAIN_FOLDER_UNAVAILABLE_MESSAGE);
    });

    test('refuses an empty value that means the default folder', () => {
      expect(folderChoice.videosFolderProblem(null, { emptyMeans: 'default' }))
        .toBe(folderChoice.MAIN_FOLDER_UNAVAILABLE_MESSAGE);
    });
  });

  describe('channelFolderProblem', () => {
    test('judges an empty value as the main folder', () => {
      withTvFolder('Videos');
      expect(folderChoice.channelFolderProblem(null)).toBe(folderChoice.MAIN_FOLDER_UNAVAILABLE_MESSAGE);
    });

    test('refuses the main folder sentinel while a TV folder exists', () => {
      withTvFolder('Videos');
      expect(folderChoice.channelFolderProblem(ROOT)).toBe(folderChoice.MAIN_FOLDER_UNAVAILABLE_MESSAGE);
    });

    test('accepts a TV folder as a channel\'s own folder', () => {
      withTvFolder('Videos');
      expect(folderChoice.channelFolderProblem('TV Shows')).toBeNull();
    });

    test('accepts a TV folder when only the case differs', () => {
      withTvFolder('Videos');
      expect(folderChoice.channelFolderProblem('tv shows')).toBeNull();
    });

    test('still judges a Videos folder by the Videos rules', () => {
      withTvFolder('Videos');
      expect(folderChoice.channelFolderProblem('Kids')).toBeNull();
      expect(folderChoice.channelFolderProblem(GLOBAL_DEFAULT)).toBeNull();
    });

    test('keeps refusing a TV folder everywhere else', () => {
      withTvFolder('Videos');
      expect(folderChoice.videosFolderProblem('TV Shows', { emptyMeans: 'none' }))
        .toBe(folderChoice.TV_FOLDER_PER_CHANNEL_MESSAGE);
    });

    test('accepts any value when no TV folder exists', () => {
      expect(folderChoice.channelFolderProblem(null)).toBeNull();
    });
  });

  describe('newChannelStartFolder and isNewChannelStartFolder', () => {
    const setSetting = (value) => {
      configModule.getConfig.mockReturnValue(value === undefined ? {} : { newChannelTvFolder: value });
    };

    beforeEach(() => {
      libraryLayouts.tvFolderName.mockImplementation((name) => (name.trim().toLowerCase() === 'tv shows' ? 'TV Shows' : null));
    });

    test('is the TV shows folder the setting names, in its registered spelling', () => {
      setSetting(' tv shows ');
      expect(folderChoice.newChannelStartFolder()).toBe('TV Shows');
      expect(folderChoice.isNewChannelStartFolder('TV SHOWS')).toBe(true);
      expect(folderChoice.isNewChannelStartFolder('Kids')).toBe(false);
    });

    test.each([
      ['empty', ''],
      ['missing (a config from an older version)', undefined],
      ['not a string', 7],
      ['a folder that is not a TV shows folder', 'Gone'],
    ])('is off when the setting is %s', (_label, value) => {
      setSetting(value);
      expect(folderChoice.newChannelStartFolder()).toBeNull();
      expect(folderChoice.isNewChannelStartFolder('Gone')).toBe(false);
    });
  });

  test('exports the exact messages', () => {
    expect(folderChoice.TV_FOLDER_PER_CHANNEL_MESSAGE).toBe('TV shows folders are set per channel, in Channel Settings.');
    expect(folderChoice.MAIN_FOLDER_UNAVAILABLE_MESSAGE).toBe('The main folder is not available while TV shows folders exist.');
  });
});
