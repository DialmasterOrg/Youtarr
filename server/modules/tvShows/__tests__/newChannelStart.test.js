jest.mock('../../configModule', () => ({ getConfig: jest.fn() }));
jest.mock('../channelFolders', () => ({ channelHasDownloads: jest.fn() }));

const configModule = require('../../configModule');
const channelFolders = require('../channelFolders');
const libraryLayouts = require('../libraryLayouts');
const { GLOBAL_DEFAULT_SENTINEL, ROOT_SENTINEL } = require('../../filesystem/constants');
const newChannelStart = require('../newChannelStart');

const NEW_ROW = {
  channel_id: 'UC1', enabled: false, sub_folder: GLOBAL_DEFAULT_SENTINEL, audio_format: null,
  folder_name: 'Chan', uploader: 'Chan',
};

function setSetting(value) {
  configModule.getConfig.mockReturnValue(value === undefined ? {} : { newChannelTvFolder: value });
}

describe('newChannelStart', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    libraryLayouts.reset();
    libraryLayouts.noteFolder('TV Shows', 'tv');
    libraryLayouts.noteFolder('Kids', 'videos');
    channelFolders.channelHasDownloads.mockResolvedValue(false);
    setSetting('TV Shows');
  });

  afterAll(() => libraryLayouts.reset());

  describe('newChannelTvFolder', () => {
    test('answers the TV shows folder for a new, unsubscribed channel without downloads', async () => {
      await expect(newChannelStart.newChannelTvFolder(NEW_ROW)).resolves.toBe('TV Shows');
      expect(channelFolders.channelHasDownloads).toHaveBeenCalledWith(NEW_ROW);
    });

    test('answers the folder in its registered spelling for a hand-edited setting', async () => {
      setSetting(' tv shows ');
      await expect(newChannelStart.newChannelTvFolder(NEW_ROW)).resolves.toBe('TV Shows');
    });

    test('runs no query and answers null for a config from an older version (no setting)', async () => {
      setSetting(undefined);
      await expect(newChannelStart.newChannelTvFolder(NEW_ROW)).resolves.toBeNull();
      expect(channelFolders.channelHasDownloads).not.toHaveBeenCalled();
    });

    test('answers null when there is no row to check', async () => {
      await expect(newChannelStart.newChannelTvFolder(null)).resolves.toBeNull();
      expect(channelFolders.channelHasDownloads).not.toHaveBeenCalled();
    });

    test('runs no query and answers null when the setting is empty', async () => {
      setSetting('');
      await expect(newChannelStart.newChannelTvFolder(NEW_ROW)).resolves.toBeNull();
      expect(channelFolders.channelHasDownloads).not.toHaveBeenCalled();
    });

    test.each([
      ['a folder that no longer exists', 'Gone'],
      ['a Videos folder', 'Kids'],
    ])('runs no query and answers null when the setting names %s', async (_label, value) => {
      setSetting(value);
      await expect(newChannelStart.newChannelTvFolder(NEW_ROW)).resolves.toBeNull();
      expect(channelFolders.channelHasDownloads).not.toHaveBeenCalled();
    });

    test('runs no query and answers null when no TV shows folder exists', async () => {
      libraryLayouts.reset();
      await expect(newChannelStart.newChannelTvFolder(NEW_ROW)).resolves.toBeNull();
      expect(channelFolders.channelHasDownloads).not.toHaveBeenCalled();
    });

    test('answers null for a subscribed channel', async () => {
      await expect(newChannelStart.newChannelTvFolder({ ...NEW_ROW, enabled: true })).resolves.toBeNull();
      expect(channelFolders.channelHasDownloads).not.toHaveBeenCalled();
    });

    test.each([
      ['the main folder (explicit null)', null],
      ['the main folder (root sentinel)', ROOT_SENTINEL],
      ['a Videos folder', 'Kids'],
      ['a TV shows folder', 'TV Shows'],
    ])('answers null for a channel whose own folder choice is %s', async (_label, subFolder) => {
      await expect(newChannelStart.newChannelTvFolder({ ...NEW_ROW, sub_folder: subFolder })).resolves.toBeNull();
      expect(channelFolders.channelHasDownloads).not.toHaveBeenCalled();
    });

    test('answers null for a channel with downloads', async () => {
      channelFolders.channelHasDownloads.mockResolvedValue(true);
      await expect(newChannelStart.newChannelTvFolder(NEW_ROW)).resolves.toBeNull();
    });

    test.each(['mp3_only', 'video_mp3'])('runs no query and answers null for a saved %s type', async (audioFormat) => {
      await expect(newChannelStart.newChannelTvFolder({ ...NEW_ROW, audio_format: audioFormat })).resolves.toBeNull();
      expect(channelFolders.channelHasDownloads).not.toHaveBeenCalled();
    });
  });
});
