jest.mock('../../../models/tvshow', () => ({
  findOne: jest.fn(),
  findAll: jest.fn(),
  create: jest.fn(),
}));

const CHANNEL_ID = 'UCY1kMZp36IQSyNx_9h4mpCg';

function uniqueError() {
  const err = new Error('Validation error');
  err.name = 'SequelizeUniqueConstraintError';
  return err;
}

describe('showStore', () => {
  let showStore;
  let TvShow;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    TvShow = require('../../../models/tvshow');
    showStore = require('../showStore');
    TvShow.findOne.mockResolvedValue(null);
    TvShow.create.mockImplementation(async (values) => ({ id: 7, ...values }));
  });

  describe('showFolderNameProblem', () => {
    it.each([
      ['__kids', 'starts with __'],
      ['.hidden', 'starts with .'],
      ['Season 01', 'season folder'],
      ['trailers', 'extras folder'],
      ['Behind The Scenes', 'extras folder'],
      ['', 'empty'],
    ])('flags %s', (name) => {
      expect(showStore.showFolderNameProblem(name)).not.toBeNull();
    });

    it('accepts an ordinary show name', () => {
      expect(showStore.showFolderNameProblem('Mark Rober')).toBeNull();
    });
  });

  describe('findChannelShow', () => {
    it('looks up the active channel show of a channel', async () => {
      await showStore.findChannelShow(CHANNEL_ID);
      expect(TvShow.findOne).toHaveBeenCalledWith({
        where: { channel_id: CHANNEL_ID, kind: 'channel', retired_at: null },
      });
    });
  });

  describe('createChannelShow', () => {
    const create = (overrides = {}) => showStore.createChannelShow({
      channelId: CHANNEL_ID,
      name: 'Mark Rober',
      folderName: 'Mark Rober',
      libraryFolder: 'TV Shows',
      ...overrides,
    });

    it('returns the existing channel show instead of creating a second one', async () => {
      const existing = { id: 3, channel_id: CHANNEL_ID };
      TvShow.findOne.mockResolvedValue(existing);
      await expect(create()).resolves.toBe(existing);
      expect(TvShow.create).not.toHaveBeenCalled();
    });

    it('creates the show at the library folder with the channel id as its key', async () => {
      const show = await create({ previousVideosFolder: '##USE_GLOBAL_DEFAULT##' });
      expect(show).toMatchObject({
        channel_id: CHANNEL_ID,
        kind: 'channel',
        name: 'Mark Rober',
        folder_name: 'Mark Rober',
        library_folder: 'TV Shows',
        external_key: CHANNEL_ID,
        previous_videos_folder: '##USE_GLOBAL_DEFAULT##',
      });
    });

    it('sanitizes a raw folder name like a yt-dlp field', async () => {
      const show = await create({ folderName: 'AC/DC: Live?' });
      expect(show.folder_name).toBe('AC⧸DC： Live？');
    });

    it('adds the channel id when another show holds the folder name', async () => {
      TvShow.create.mockRejectedValueOnce(uniqueError());
      const show = await create();
      expect(show.folder_name).toBe(`Mark Rober (${CHANNEL_ID})`);
    });

    it('adds the channel id when the name is an extras folder name', async () => {
      const show = await create({ folderName: 'Trailers' });
      expect(show.folder_name).toBe(`Trailers (${CHANNEL_ID})`);
    });

    it('uses the channel id alone when no form of the name is valid', async () => {
      const show = await create({ folderName: '.hidden' });
      expect(show.folder_name).toBe(CHANNEL_ID);
    });

    it('rethrows errors other than a taken folder name', async () => {
      TvShow.create.mockRejectedValueOnce(new Error('connection lost'));
      await expect(create()).rejects.toThrow('connection lost');
    });

    describe('for a channel whose show was retired', () => {
      let retired;

      beforeEach(() => {
        retired = {
          id: 9, channel_id: CHANNEL_ID, folder_name: 'Mark Rober', library_folder: 'Old TV',
          retired_at: new Date('2026-12-01T00:00:00Z'), update: jest.fn(),
        };
        TvShow.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(retired);
      });

      it('brings the retired show back in the new folder instead of creating a second one', async () => {
        const show = await create();
        expect(show).toBe(retired);
        expect(retired.update).toHaveBeenCalledWith({ retired_at: null, library_folder: 'TV Shows', folder_name: 'Mark Rober' });
        expect(TvShow.create).not.toHaveBeenCalled();
      });

      it('looks the retired show up by channel and kind', async () => {
        await create();
        expect(TvShow.findOne).toHaveBeenLastCalledWith(expect.objectContaining({
          where: expect.objectContaining({ channel_id: CHANNEL_ID, kind: 'channel' }),
        }));
      });

      it('adds the channel id when another show holds the folder name there', async () => {
        retired.update.mockRejectedValueOnce(uniqueError()).mockResolvedValueOnce(undefined);
        await create();
        expect(retired.update).toHaveBeenLastCalledWith(expect.objectContaining({ folder_name: `Mark Rober (${CHANNEL_ID})` }));
      });

      it('records the Videos folder the channel left', async () => {
        await create({ previousVideosFolder: 'Kids' });
        expect(retired.update).toHaveBeenCalledWith(expect.objectContaining({ previous_videos_folder: 'Kids' }));
      });
    });
  });

  describe('planChannelShow', () => {
    const channel = { channel_id: CHANNEL_ID, title: 'Mark Rober', uploader: 'Mark Rober', folder_name: 'Mark Rober' };
    const plan = (libraryFolder = 'TV Shows') => showStore.planChannelShow({ channel, libraryFolder });
    const activeShow = (overrides = {}) => ({
      id: 3, channel_id: CHANNEL_ID, kind: 'channel', name: 'Mark Rober', folder_name: 'Mark Rober',
      library_folder: 'TV Shows', retired_at: null, update: jest.fn(), ...overrides,
    });

    beforeEach(() => {
      TvShow.findAll.mockResolvedValue([]);
    });

    it('keeps an active show that is already in the folder', async () => {
      TvShow.findOne.mockResolvedValueOnce(activeShow({ library_folder: 'tv shows' }));
      await expect(plan()).resolves.toEqual({
        action: 'keep', id: 3, name: 'Mark Rober', libraryFolder: 'tv shows', folderName: 'Mark Rober', from: null,
      });
    });

    it('moves an active show that is in another folder', async () => {
      TvShow.findOne.mockResolvedValueOnce(activeShow({ library_folder: 'Kids TV' }));
      await expect(plan()).resolves.toEqual({
        action: 'move', id: 3, name: 'Mark Rober', libraryFolder: 'TV Shows', folderName: 'Mark Rober',
        from: { libraryFolder: 'Kids TV', folderName: 'Mark Rober' },
      });
    });

    it('brings back a retired show when the channel has no active one', async () => {
      TvShow.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(activeShow({ id: 9, library_folder: 'Old TV', retired_at: new Date() }));
      await expect(plan()).resolves.toEqual({
        action: 'revive', id: 9, name: 'Mark Rober', libraryFolder: 'TV Shows', folderName: 'Mark Rober', from: null,
      });
    });

    it('creates a show when the channel has none', async () => {
      TvShow.findOne.mockResolvedValue(null);
      await expect(plan()).resolves.toEqual({
        action: 'create', id: null, name: 'Mark Rober', libraryFolder: 'TV Shows', folderName: 'Mark Rober', from: null,
      });
    });

    it('names the show of a second channel whose name collides in the folder with its channel id', async () => {
      TvShow.findOne.mockResolvedValue(null);
      TvShow.findAll.mockResolvedValue([{ id: 4, folder_name: 'mark rober' }]);
      const planned = await plan();
      expect(planned.folderName).toBe(`Mark Rober (${CHANNEL_ID})`);
      expect(TvShow.findAll).toHaveBeenCalledWith(expect.objectContaining({ where: { library_folder: 'TV Shows' } }));
    });

    it('does not count the show\'s own row as taking its name', async () => {
      TvShow.findOne.mockResolvedValueOnce(activeShow({ library_folder: 'Kids TV' }));
      TvShow.findAll.mockResolvedValue([{ id: 3, folder_name: 'Mark Rober' }]);
      await expect(plan()).resolves.toMatchObject({ action: 'move', folderName: 'Mark Rober' });
    });

    it('writes nothing', async () => {
      const moving = activeShow({ library_folder: 'Kids TV' });
      const retired = activeShow({ id: 9, retired_at: new Date() });
      TvShow.findOne.mockResolvedValueOnce(moving);
      await plan();
      TvShow.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(retired);
      await plan();
      TvShow.findOne.mockResolvedValue(null);
      await plan();
      expect(TvShow.create).not.toHaveBeenCalled();
      expect([moving.update, retired.update].map((update) => update.mock.calls.length)).toEqual([0, 0]);
    });
  });

  describe('relocateChannelShow', () => {
    it('moves the show to another library folder, keeping its folder name', async () => {
      const show = { channel_id: CHANNEL_ID, folder_name: 'Mark Rober', update: jest.fn() };
      await showStore.relocateChannelShow(show, 'Kids TV');
      expect(show.update).toHaveBeenCalledWith({ library_folder: 'Kids TV', folder_name: 'Mark Rober' });
    });

    it('adds the channel id when the folder name is taken in the new folder', async () => {
      const show = {
        channel_id: CHANNEL_ID,
        folder_name: 'Mark Rober',
        update: jest.fn().mockRejectedValueOnce(uniqueError()).mockResolvedValueOnce(undefined),
      };
      await showStore.relocateChannelShow(show, 'Kids TV');
      expect(show.update).toHaveBeenLastCalledWith({
        library_folder: 'Kids TV',
        folder_name: `Mark Rober (${CHANNEL_ID})`,
      });
    });
  });
});
