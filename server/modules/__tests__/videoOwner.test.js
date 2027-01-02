/* eslint-env jest */

jest.mock('../../logger');
jest.mock('../configModule', () => ({ directoryPath: '/downloads' }));
jest.mock('../tvShows/libraryLayouts', () => ({
  hasTvFolders: jest.fn(() => true),
  isTvFolder: jest.fn((name) => name === 'TV Shows'),
}));
jest.mock('../../models/video', () => ({ findAll: jest.fn() }));
jest.mock('../../models/channel', () => ({ findAll: jest.fn(), count: jest.fn() }));
jest.mock('../../models/channelvideo', () => ({ findAll: jest.fn() }));
jest.mock('../../models/videoclassification', () => ({ findAll: jest.fn() }));

const { Op } = require('sequelize');

const ARTIST = 'UCartistartistartistart1';
const VEVO = 'UCvevovevovevovevovevo01';
const OTHER = 'UCotherotherotherother01';
const artist = { channel_id: ARTIST, folder_name: 'Maroon 5', uploader: 'Maroon 5' };

describe('videoOwner', () => {
  let videoOwner;
  let Video;
  let Channel;
  let ChannelVideo;
  let VideoClassification;
  let libraryLayouts;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    Video = require('../../models/video');
    Channel = require('../../models/channel');
    ChannelVideo = require('../../models/channelvideo');
    VideoClassification = require('../../models/videoclassification');
    libraryLayouts = require('../tvShows/libraryLayouts');
    libraryLayouts.hasTvFolders.mockReturnValue(true);
    libraryLayouts.isTvFolder.mockImplementation((name) => name === 'TV Shows');
    Video.findAll.mockResolvedValue([]);
    Channel.findAll.mockResolvedValue([]);
    Channel.count.mockResolvedValue(0);
    ChannelVideo.findAll.mockResolvedValue([]);
    VideoClassification.findAll.mockResolvedValue([]);
    videoOwner = require('../videoOwner');
  });

  describe('walkedChannelIdOf', () => {
    it('answers the channel id of a channel tab walk', () => {
      expect(videoOwner.walkedChannelIdOf({ playlist_id: ARTIST, playlist_channel_id: ARTIST })).toBe(ARTIST);
    });

    it('answers the channel id when playlist_channel_id is absent', () => {
      expect(videoOwner.walkedChannelIdOf({ playlist_id: ARTIST })).toBe(ARTIST);
    });

    it('never answers a playlist walk', () => {
      expect(videoOwner.walkedChannelIdOf({ playlist_id: 'PLabcdefabcdefabcdefabcdefabcdefab', playlist_channel_id: ARTIST })).toBeNull();
    });

    it('never answers an uploads playlist id', () => {
      expect(videoOwner.walkedChannelIdOf({ playlist_id: `UU${ARTIST.slice(2)}` })).toBeNull();
    });

    it('answers null when playlist_channel_id names another channel', () => {
      expect(videoOwner.walkedChannelIdOf({ playlist_id: ARTIST, playlist_channel_id: OTHER })).toBeNull();
    });

    it('answers null for a handle or a channel id of the wrong length', () => {
      expect(videoOwner.walkedChannelIdOf({ playlist_id: '@maroon5' })).toBeNull();
      expect(videoOwner.walkedChannelIdOf({ playlist_id: `${ARTIST}x` })).toBeNull();
    });

    it.each([
      ['null', null],
      ['undefined', undefined],
      ['a string', 'UC'],
      ['an array', [ARTIST]],
      ['a number id', { playlist_id: 42 }],
      ['an object id', { playlist_id: { id: ARTIST } }],
      ['an object channel id', { playlist_id: ARTIST, playlist_channel_id: { id: ARTIST } }],
      ['no playlist fields', { channel_id: ARTIST }],
    ])('answers null for %s', (_label, info) => {
      expect(videoOwner.walkedChannelIdOf(info)).toBeNull();
    });
  });

  describe('ownedWhere', () => {
    it('matches rows whose owner is the channel, or whose own channel it is with no owner', () => {
      expect(videoOwner.ownedWhere(ARTIST)).toEqual({
        [Op.or]: [
          { owner_channel_id: ARTIST },
          { channel_id: ARTIST, owner_channel_id: null },
        ],
      });
    });
  });

  describe('ownerIdOf', () => {
    const video = { channel_id: VEVO, owner_channel_id: ARTIST };

    it('answers the classification channel first', () => {
      expect(videoOwner.ownerIdOf(video, { channel_id: OTHER })).toBe(OTHER);
    });

    it('answers the stored owner when there is no classification', () => {
      expect(videoOwner.ownerIdOf(video, null)).toBe(ARTIST);
    });

    it('answers the row channel when there is no stored owner', () => {
      expect(videoOwner.ownerIdOf({ channel_id: VEVO, owner_channel_id: null })).toBe(VEVO);
    });

    it('answers null with nothing to go by', () => {
      expect(videoOwner.ownerIdOf(null, null)).toBeNull();
      expect(videoOwner.ownerIdOf({}, {})).toBeNull();
    });
  });

  describe('untrackedChannelIds', () => {
    it('answers the ids that have no channels row, in one query', async () => {
      Channel.findAll.mockResolvedValue([{ channel_id: ARTIST }]);

      const result = await videoOwner.untrackedChannelIds([ARTIST, VEVO, VEVO, null]);

      expect(result).toEqual(new Set([VEVO]));
      expect(Channel.findAll).toHaveBeenCalledTimes(1);
      expect(Channel.findAll).toHaveBeenCalledWith(expect.objectContaining({ where: { channel_id: [ARTIST, VEVO] } }));
    });

    it('runs no query for no ids', async () => {
      expect(await videoOwner.untrackedChannelIds([])).toEqual(new Set());
      expect(Channel.findAll).not.toHaveBeenCalled();
    });
  });

  describe('unclaimedRows', () => {
    const vevoRow = { id: 1, youtubeId: 'vevoRow0001', channel_id: VEVO };
    const listers = (rows) => ChannelVideo.findAll.mockResolvedValue(rows);

    it('keeps a row whose uploader and every other lister have no channels row, in two queries', async () => {
      listers([
        { youtube_id: 'vevoRow0001', channel_id: ARTIST },
        { youtube_id: 'vevoRow0001', channel_id: VEVO },
      ]);

      expect(await videoOwner.unclaimedRows(ARTIST, [vevoRow])).toEqual([vevoRow]);
      expect(ChannelVideo.findAll).toHaveBeenCalledTimes(1);
      expect(ChannelVideo.findAll).toHaveBeenCalledWith(expect.objectContaining({ where: { youtube_id: ['vevoRow0001'] } }));
      expect(Channel.findAll).toHaveBeenCalledTimes(1);
      expect(Channel.findAll).toHaveBeenCalledWith(expect.objectContaining({ where: { channel_id: [VEVO] } }));
    });

    it('keeps a row that only this channel lists, whatever number of rows its own id has', async () => {
      listers([
        { youtube_id: 'vevoRow0001', channel_id: ARTIST },
        { youtube_id: 'vevoRow0001', channel_id: ARTIST },
      ]);
      Channel.findAll.mockImplementation(async ({ where }) => (where.channel_id.includes(ARTIST)
        ? [{ channel_id: ARTIST }, { channel_id: ARTIST }]
        : []));

      expect(await videoOwner.unclaimedRows(ARTIST, [vevoRow])).toEqual([vevoRow]);
      expect(Channel.findAll).toHaveBeenCalledWith(expect.objectContaining({ where: { channel_id: [VEVO] } }));
    });

    it('drops a row whose uploader has a channels row', async () => {
      listers([]);
      Channel.findAll.mockResolvedValue([{ channel_id: VEVO }]);

      expect(await videoOwner.unclaimedRows(ARTIST, [vevoRow])).toEqual([]);
    });

    it('drops a row another channels row lists', async () => {
      listers([{ youtube_id: 'vevoRow0001', channel_id: OTHER }]);
      Channel.findAll.mockResolvedValue([{ channel_id: OTHER }]);

      expect(await videoOwner.unclaimedRows(ARTIST, [vevoRow])).toEqual([]);
    });

    it('runs no query for no rows', async () => {
      expect(await videoOwner.unclaimedRows(ARTIST, [])).toEqual([]);
      expect(ChannelVideo.findAll).not.toHaveBeenCalled();
      expect(Channel.findAll).not.toHaveBeenCalled();
    });
  });

  describe('storedOwnerIds', () => {
    it('answers the classification channel, else the stored owner, in two queries', async () => {
      VideoClassification.findAll.mockResolvedValue([{ youtube_id: 'classified1', channel_id: OTHER }]);
      Video.findAll.mockResolvedValue([{ youtubeId: 'storedOwner', owner_channel_id: ARTIST }]);

      const owners = await videoOwner.storedOwnerIds(['classified1', 'storedOwner', 'noOwnerAtAl']);

      expect(owners).toEqual(new Map([['classified1', OTHER], ['storedOwner', ARTIST]]));
      expect(VideoClassification.findAll).toHaveBeenCalledWith(expect.objectContaining({ where: { youtube_id: ['classified1', 'storedOwner', 'noOwnerAtAl'] } }));
      expect(Video.findAll).toHaveBeenCalledWith(expect.objectContaining({
        where: { youtubeId: ['storedOwner', 'noOwnerAtAl'], owner_channel_id: { [Op.ne]: null } },
      }));
    });

    it('skips the videos query when every video is classified', async () => {
      VideoClassification.findAll.mockResolvedValue([{ youtube_id: 'classified1', channel_id: OTHER }]);

      expect(await videoOwner.storedOwnerIds(['classified1'])).toEqual(new Map([['classified1', OTHER]]));
      expect(Video.findAll).not.toHaveBeenCalled();
    });

    it('runs no query for no ids', async () => {
      expect(await videoOwner.storedOwnerIds([null])).toEqual(new Map());
      expect(VideoClassification.findAll).not.toHaveBeenCalled();
      expect(Video.findAll).not.toHaveBeenCalled();
    });
  });

  describe('adoptableRows', () => {
    const listedVevo = { id: 1, youtubeId: 'listedVevo1', channel_id: VEVO, filePath: '/downloads/__Videos/Maroon 5/a [listedVevo1].mp4', audioFilePath: null };
    const folderVevo = { id: 2, youtubeId: 'folderVevo1', channel_id: VEVO, filePath: '/downloads/__Videos/Maroon 5/b [folderVevo1]/b [folderVevo1].mp4', audioFilePath: null };

    function listing(ids) {
      ChannelVideo.findAll.mockResolvedValue(ids.map((youtube_id) => ({ youtube_id })));
    }

    // The listed query and the folder query are told apart by their where.
    function videosFor({ listed = [], byFolder = [] }) {
      Video.findAll.mockImplementation(async ({ where }) => (where.youtubeId ? listed : byFolder));
    }

    it('runs no query without a TV shows folder', async () => {
      libraryLayouts.hasTvFolders.mockReturnValue(false);

      expect(await videoOwner.adoptableRows(artist, ['id'])).toEqual([]);
      expect(ChannelVideo.findAll).not.toHaveBeenCalled();
      expect(Video.findAll).not.toHaveBeenCalled();
      expect(Channel.findAll).not.toHaveBeenCalled();
      expect(Channel.count).not.toHaveBeenCalled();
      expect(VideoClassification.findAll).not.toHaveBeenCalled();
    });

    it('takes a listed present download with no owner whose channel is untracked', async () => {
      listing(['listedVevo1']);
      videosFor({ listed: [listedVevo] });

      const rows = await videoOwner.adoptableRows(artist, ['id', 'youtubeId']);

      expect(rows).toEqual([listedVevo]);
      const listedQuery = Video.findAll.mock.calls.find(([options]) => options.where.youtubeId)[0];
      expect(listedQuery.where).toEqual({
        removed: false,
        owner_channel_id: null,
        channel_id: { [Op.ne]: ARTIST },
        youtubeId: ['listedVevo1'],
      });
      expect(listedQuery.raw).toBe(true);
      expect(listedQuery.attributes).toEqual(expect.arrayContaining(['id', 'youtubeId', 'channel_id', 'filePath', 'audioFilePath']));
    });

    it('never takes a row whose own channel has a channels row', async () => {
      listing(['listedVevo1']);
      videosFor({ listed: [listedVevo] });
      Channel.findAll.mockResolvedValue([{ channel_id: VEVO }]);

      expect(await videoOwner.adoptableRows(artist, ['id'])).toEqual([]);
    });

    describe('a row other channels list too', () => {
      // The listers query asks by youtube id; the listing query by channel id.
      function listers(rows) {
        ChannelVideo.findAll.mockImplementation(async ({ where }) => (where.youtube_id
          ? rows
          : rows.filter((row) => row.channel_id === where.channel_id)));
      }

      it('takes a listed row only this channel and untracked channels list', async () => {
        listers([{ youtube_id: 'listedVevo1', channel_id: ARTIST }, { youtube_id: 'listedVevo1', channel_id: VEVO }]);
        videosFor({ listed: [listedVevo] });

        expect(await videoOwner.adoptableRows(artist, ['id'])).toEqual([listedVevo]);
        expect(ChannelVideo.findAll).toHaveBeenCalledWith(expect.objectContaining({ where: { youtube_id: ['listedVevo1'] } }));
      });

      it('never takes a listed row another channels row lists too', async () => {
        listers([{ youtube_id: 'listedVevo1', channel_id: ARTIST }, { youtube_id: 'listedVevo1', channel_id: OTHER }]);
        videosFor({ listed: [listedVevo] });
        Channel.findAll.mockResolvedValue([{ channel_id: ARTIST }, { channel_id: OTHER }]);

        expect(await videoOwner.adoptableRows(artist, ['id'])).toEqual([]);
      });

      it('never takes a row in its folder that another channels row lists', async () => {
        listers([{ youtube_id: 'folderVevo1', channel_id: OTHER }]);
        videosFor({ byFolder: [folderVevo] });
        Channel.findAll.mockResolvedValue([{ channel_id: OTHER }]);

        expect(await videoOwner.adoptableRows(artist, ['id'])).toEqual([]);
      });

      it('takes a row in its folder that only untracked channels list', async () => {
        listers([{ youtube_id: 'folderVevo1', channel_id: VEVO }]);
        videosFor({ byFolder: [folderVevo] });

        expect(await videoOwner.adoptableRows(artist, ['id'])).toEqual([folderVevo]);
      });

      it('asks whether the uploader and the other listers are tracked in one query', async () => {
        listers([{ youtube_id: 'listedVevo1', channel_id: ARTIST }, { youtube_id: 'listedVevo1', channel_id: OTHER }]);
        videosFor({ listed: [listedVevo] });

        await videoOwner.adoptableRows(artist, ['id']);

        expect(Channel.findAll).toHaveBeenCalledTimes(1);
        expect(Channel.findAll.mock.calls[0][0].where.channel_id.sort()).toEqual([VEVO, OTHER].sort());
      });
    });

    it('never takes a row that has a classification', async () => {
      listing(['listedVevo1']);
      videosFor({ listed: [listedVevo] });
      VideoClassification.findAll.mockResolvedValue([{ youtube_id: 'listedVevo1' }]);

      expect(await videoOwner.adoptableRows(artist, ['id'])).toEqual([]);
    });

    it('takes an unlisted download in a Videos folder under the channel folder name', async () => {
      videosFor({ byFolder: [folderVevo] });

      expect(await videoOwner.adoptableRows(artist, ['id'])).toEqual([folderVevo]);
      const folderQuery = Video.findAll.mock.calls.find(([options]) => !options.where.youtubeId)[0];
      expect(folderQuery.where).toEqual({
        removed: false,
        owner_channel_id: null,
        channel_id: { [Op.ne]: ARTIST },
        [Op.or]: [
          { filePath: { [Op.like]: '%/Maroon 5/%' } },
          { audioFilePath: { [Op.like]: '%/Maroon 5/%' } },
        ],
      });
    });

    it('takes a download in the main folder under the channel folder name', async () => {
      const inMain = { ...folderVevo, filePath: '/downloads/Maroon 5/c [folderVevo1].mp4' };
      videosFor({ byFolder: [inMain] });

      expect(await videoOwner.adoptableRows(artist, ['id'])).toEqual([inMain]);
    });

    it('takes an MP3-only download by its audio path', async () => {
      const audioOnly = { ...folderVevo, filePath: null, audioFilePath: '/downloads/__Music/Maroon 5/c [folderVevo1].mp3' };
      videosFor({ byFolder: [audioOnly] });

      expect(await videoOwner.adoptableRows(artist, ['id'])).toEqual([audioOnly]);
    });

    it('escapes LIKE wildcards in the folder name', async () => {
      await videoOwner.adoptableRows({ channel_id: ARTIST, folder_name: '100%_Hits' }, ['id']);

      const folderQuery = Video.findAll.mock.calls.find(([options]) => !options.where.youtubeId)[0];
      expect(folderQuery.where[Op.or][0]).toEqual({ filePath: { [Op.like]: '%/100\\%\\_Hits/%' } });
    });

    it('checks the folder name exactly: the database folds case', async () => {
      const otherCase = { ...folderVevo, filePath: '/downloads/__Videos/MAROON 5/c [folderVevo1].mp4' };
      videosFor({ byFolder: [otherCase] });

      expect(await videoOwner.adoptableRows(artist, ['id'])).toEqual([]);
    });

    it('needs the channel folder directly under the library folder', async () => {
      const deeper = { ...folderVevo, filePath: '/downloads/__Videos/Someone/Maroon 5/c [folderVevo1].mp4' };
      videosFor({ byFolder: [deeper] });

      expect(await videoOwner.adoptableRows(artist, ['id'])).toEqual([]);
    });

    it('never takes a download in a TV shows folder by its folder', async () => {
      const inTv = { ...folderVevo, filePath: '/downloads/__TV Shows/Maroon 5/Season 2024/c [folderVevo1].mp4' };
      videosFor({ byFolder: [inTv] });

      expect(await videoOwner.adoptableRows(artist, ['id'])).toEqual([]);
    });

    it('never takes a path outside the downloads folder', async () => {
      const outside = { ...folderVevo, filePath: '/elsewhere/Maroon 5/c [folderVevo1].mp4' };
      videosFor({ byFolder: [outside] });

      expect(await videoOwner.adoptableRows(artist, ['id'])).toEqual([]);
    });

    it('skips the folder rule when another channels row has the folder name', async () => {
      Channel.count.mockResolvedValue(1);
      videosFor({ byFolder: [folderVevo] });

      expect(await videoOwner.adoptableRows(artist, ['id'])).toEqual([]);
      expect(Channel.count).toHaveBeenCalledWith({
        where: {
          channel_id: { [Op.ne]: ARTIST },
          [Op.or]: [
            { folder_name: 'Maroon 5' },
            { folder_name: { [Op.or]: [null, ''] }, uploader: 'Maroon 5' },
          ],
        },
      });
      expect(Video.findAll).not.toHaveBeenCalled();
    });

    it('skips the folder rule when the channel has no folder name', async () => {
      await videoOwner.adoptableRows({ channel_id: ARTIST, folder_name: null, uploader: null }, ['id']);

      expect(Channel.count).not.toHaveBeenCalled();
      expect(Video.findAll).not.toHaveBeenCalled();
    });

    it('answers each row once when both rules find it', async () => {
      listing(['folderVevo1']);
      videosFor({ listed: [folderVevo], byFolder: [{ ...folderVevo }] });

      expect(await videoOwner.adoptableRows(artist, ['id'])).toEqual([folderVevo]);
    });

    it('runs a fixed number of queries whatever the listing size', async () => {
      const ids = Array.from({ length: 5000 }, (_, index) => `v${String(index).padStart(10, '0')}`);
      listing(ids);
      videosFor({
        listed: ids.slice(0, 50).map((youtubeId, index) => ({ ...listedVevo, id: index + 10, youtubeId })),
        byFolder: [folderVevo],
      });

      await videoOwner.adoptableRows(artist, ['id']);

      expect(ChannelVideo.findAll).toHaveBeenCalledTimes(2);
      expect(Video.findAll).toHaveBeenCalledTimes(2);
      expect(Channel.count).toHaveBeenCalledTimes(1);
      expect(Channel.findAll).toHaveBeenCalledTimes(1);
      expect(VideoClassification.findAll).toHaveBeenCalledTimes(1);
    });

    it('runs neither the listers, channels nor classification query when nothing matched', async () => {
      await videoOwner.adoptableRows(artist, ['id']);

      expect(ChannelVideo.findAll).toHaveBeenCalledTimes(1);
      expect(Channel.findAll).not.toHaveBeenCalled();
      expect(VideoClassification.findAll).not.toHaveBeenCalled();
    });
  });
});
