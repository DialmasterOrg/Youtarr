jest.mock('child_process', () => ({ execFile: jest.fn(), execFileSync: jest.fn() }));
jest.mock('axios', () => ({ get: jest.fn() }));
jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock('../../configModule', () => ({
  directoryPath: '/downloads',
  ffmpegPath: '/usr/bin/ffmpeg',
  getImagePath: jest.fn(() => '/config/images'),
  getConfig: jest.fn(() => ({})),
}));
jest.mock('../../../models/video', () => ({ findAll: jest.fn(), findOne: jest.fn() }));
jest.mock('../../../models/videoclassification', () => ({ findAll: jest.fn(), findOne: jest.fn() }));

const fs = require('fs');
const { Op } = require('sequelize');
const { EventEmitter } = require('events');
const { TINY_JPEG, PNG_START } = require('./fixtures/tinyJpeg');
const { markJpeg, markPoster, readMarker } = require('../posterMarker');

const CHANNEL_ID = 'UCY1kMZp36IQSyNx_9h4mpCg';
const SHOW_DIR = '/downloads/__TV/Final Life';
const POSTER = `${SHOW_DIR}/poster.jpg`;
const TEMP_PATTERN = /^\/downloads\/__TV\/Final Life\/\.poster\.youtarr-part-\d+-[0-9a-f]+\.jpg$/;
const AVATAR = `/config/images/channelthumb-${CHANNEL_ID}.jpg`;
// The avatar as a JPEG, different bytes from what ffmpeg writes in these tests.
const AVATAR_BYTES = Buffer.concat([TINY_JPEG.subarray(0, TINY_JPEG.length - 2), Buffer.from([0x00, 0xff, 0xd9])]);
const USER_POSTER = Buffer.concat([TINY_JPEG, Buffer.from('the user\'s own')]);
const FIRST_FILE = '/downloads/__TV/Final Life/Season 01/Final Life - s01e01 [firstfirst1].mp4';
const FIRST_THUMB = '/downloads/__TV/Final Life/Season 01/Final Life - s01e01 [firstfirst1].jpg';
const SECOND_FILE = '/downloads/__TV/Final Life/Season 01/Final Life - s01e02 [secondsec22].mp4';
const SECOND_THUMB = '/downloads/__TV/Final Life/Season 01/Final Life - s01e02 [secondsec22].jpg';
const FFMPEG_ERROR_TEXT = 'Command failed: /usr/bin/ffmpeg -i /downloads/__TV/Final Life/secret path.jpg';
const TEN_MINUTES_MS = 10 * 60 * 1000;

function enoent() {
  return Object.assign(new Error('missing'), { code: 'ENOENT' });
}

function episode(fields) {
  return { youtubeId: 'aaaaaaaaaaa', season: 1, episode: 1, uploadDate: '20240101', rowId: 1, filePath: null, ...fields };
}

function titleShow(fields = {}) {
  return { id: 5, kind: 'title', channel_id: CHANNEL_ID, poster_source: null, poster_youtube_id: null, ...fields };
}

const nextTick = () => new Promise((resolve) => setImmediate(resolve));

// A small stand-in for the two tables: where (equality, IN lists, null,
// Op.gte, Op.ne, Op.or) and order (columns, and the literals the module uses).
const DEFAULTS = { removed: false };

function valueOf(row, key) {
  return row[key] === undefined ? DEFAULTS[key] : row[key];
}

function matchesWhere(row, where) {
  return Reflect.ownKeys(where).every((key) => {
    const want = where[key];
    if (key === Op.or) return want.some((sub) => matchesWhere(row, sub));
    const value = valueOf(row, key);
    if (Array.isArray(want)) return want.includes(value);
    if (want === null) return value === null || value === undefined;
    if (typeof want === 'object') {
      return Reflect.ownKeys(want).every((op) => {
        if (op === Op.gte) return value !== null && value !== undefined && value >= want[op];
        if (op === Op.ne && want[op] === null) return value !== null && value !== undefined;
        throw new Error(`unsupported operator in ${String(key)}`);
      });
    }
    return value === want;
  });
}

const LITERAL_KEYS = {
  'season IS NULL': (row) => (row.season === null ? 1 : 0),
  'season = 0': (row) => (row.season === 0 ? 1 : 0),
};

function sortKey(row, column) {
  if (typeof column === 'string') return valueOf(row, column);
  const literal = LITERAL_KEYS[column.val];
  if (!literal) throw new Error(`unsupported order literal ${column.val}`);
  return literal(row);
}

// MySQL sorts NULL first in ascending order.
function compareSql(a, b) {
  if (a === b) return 0;
  if (a === null || a === undefined) return -1;
  if (b === null || b === undefined) return 1;
  return a < b ? -1 : 1;
}

function table(rowsOf) {
  const select = ({ where = {}, order = [] } = {}) => rowsOf()
    .filter((row) => matchesWhere(row, where))
    .sort((a, b) => order.reduce((found, [column]) => found || compareSql(sortKey(a, column), sortKey(b, column)), 0));
  return {
    findAll: async (options) => select(options),
    findOne: async (options) => select(options)[0] || null,
  };
}

describe('showPoster', () => {
  let showPoster;
  let axios;
  let childProcess;
  let configModule;
  let logger;
  let Video;
  let VideoClassification;
  // path -> Buffer; special entries (symlink, fifo, dir) by path; mtimes by path
  let files;
  let special;
  let mtimes;
  let dirs;
  let stdinInputs;
  let ffmpeg;
  // rows of video_classifications (show_id 5, status assigned unless given) and videos
  let classRows;
  let videoRows;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    jest.restoreAllMocks();
    childProcess = require('child_process');
    axios = require('axios');
    // YouTube answers 404 unless a test says otherwise.
    axios.get.mockRejectedValue(Object.assign(new Error('Request failed with status code 404'), { response: { status: 404 } }));
    configModule = require('../../configModule');
    logger = require('../../../logger');
    Video = require('../../../models/video');
    VideoClassification = require('../../../models/videoclassification');
    classRows = [];
    videoRows = [];
    const classTable = table(() => classRows.map((row) => ({ show_id: 5, status: 'assigned', ...row })));
    const videoTable = table(() => videoRows);
    VideoClassification.findAll.mockImplementation(classTable.findAll);
    VideoClassification.findOne.mockImplementation(classTable.findOne);
    Video.findAll.mockImplementation(videoTable.findAll);
    Video.findOne.mockImplementation(videoTable.findOne);
    showPoster = require('../showPoster');

    configModule.getConfig.mockReturnValue({});
    files = new Map();
    special = new Map();
    mtimes = new Map();
    dirs = new Set([SHOW_DIR]);
    const statOf = (file) => {
      const kind = special.get(file) || (dirs.has(file) ? 'dir' : files.has(file) ? 'file' : null);
      if (!kind) throw enoent();
      return {
        isFile: () => kind === 'file',
        isDirectory: () => kind === 'dir',
        isSymbolicLink: () => kind === 'symlink',
        size: files.has(file) ? files.get(file).length : 0,
        mtimeMs: mtimes.has(file) ? mtimes.get(file) : Date.now(),
      };
    };
    jest.spyOn(fs.promises, 'lstat').mockImplementation(async (file) => statOf(file));
    jest.spyOn(fs.promises, 'stat').mockImplementation(async (file) => {
      if (special.get(file) === 'symlink') throw enoent();
      return statOf(file);
    });
    jest.spyOn(fs.promises, 'readFile').mockImplementation(async (file) => {
      if (special.has(file)) throw new Error(`readFile on ${special.get(file)}`);
      if (!files.has(file)) throw enoent();
      return files.get(file);
    });
    jest.spyOn(fs.promises, 'open').mockImplementation(async (file) => {
      if (special.has(file)) throw new Error(`open on ${special.get(file)}`);
      if (!files.has(file)) throw enoent();
      return {
        read: async (buffer, offset, length, position) => ({
          bytesRead: files.get(file).copy(buffer, offset, position, position + length),
        }),
        close: async () => {},
      };
    });
    jest.spyOn(fs.promises, 'readdir').mockImplementation(async (dir) => {
      const prefix = `${dir}/`;
      return [...files.keys(), ...special.keys()]
        .filter((file) => file.startsWith(prefix) && !file.slice(prefix.length).includes('/'))
        .map((file) => file.slice(prefix.length));
    });
    jest.spyOn(fs.promises, 'writeFile').mockImplementation(async (file, bytes) => {
      files.set(file, Buffer.from(bytes));
    });
    jest.spyOn(fs.promises, 'rename').mockImplementation(async (from, to) => {
      files.set(to, files.get(from));
      files.delete(from);
    });
    jest.spyOn(fs.promises, 'unlink').mockImplementation(async (file) => {
      files.delete(file);
    });
    // ffmpeg(args, callback, child) plays ffmpeg; what it reads from stdin is in stdinInputs.
    stdinInputs = [];
    ffmpeg = (args, callback) => {
      files.set(args[args.length - 1], TINY_JPEG);
      setImmediate(() => callback(null, '', ''));
    };
    childProcess.execFile.mockImplementation((file, args, options, callback) => {
      const stdin = new EventEmitter();
      stdin.end = jest.fn((bytes) => stdinInputs.push(Buffer.from(bytes)));
      const child = { stdin };
      ffmpeg(args, callback, child);
      return child;
    });
    files.set(AVATAR, AVATAR_BYTES);
  });

  const posterWrites = () => fs.promises.rename.mock.calls.filter(([, to]) => to === POSTER).length;
  const tempFiles = () => [...files.keys()].filter((file) => TEMP_PATTERN.test(file));

  describe('choosePosterVideo', () => {
    const first = episode({ youtubeId: 'firstfirst1', season: 1, episode: 1 });
    const second = episode({ youtubeId: 'secondsec22', season: 1, episode: 2 });
    const later = episode({ youtubeId: 'laterseason', season: 2, episode: 1 });

    it('takes the lowest season and episode for first', () => {
      expect(showPoster.choosePosterVideo({ source: 'first', episodes: [later, second, first] })).toBe(first);
    });

    it('treats a NULL source as first', () => {
      expect(showPoster.choosePosterVideo({ source: null, episodes: [second, first] })).toBe(first);
    });

    it('sorts an episode waiting for its number last', () => {
      const pending = episode({ youtubeId: 'pendingpend', season: null, episode: null, uploadDate: '20000101' });
      expect(showPoster.choosePosterVideo({ source: 'first', episodes: [pending, later] })).toBe(later);
    });

    it('breaks a tie by upload time, then by id', () => {
      const newer = episode({ youtubeId: 'newernewer1', uploadDate: '20240301', rowId: 1 });
      const older = episode({ youtubeId: 'olderolder1', uploadDate: '20240201', rowId: 9 });
      const sameTimeLaterId = episode({ youtubeId: 'samesame111', uploadDate: '20240201', rowId: 12 });
      expect(showPoster.choosePosterVideo({ source: 'first', episodes: [newer, sameTimeLaterId, older] })).toBe(older);
    });

    it('takes the chosen episode when it is a downloaded episode of the show', () => {
      expect(showPoster.choosePosterVideo({ source: 'episode', youtubeId: 'laterseason', episodes: [first, later] })).toBe(later);
    });

    it('falls back to first when the chosen video is not an episode of the show', () => {
      expect(showPoster.choosePosterVideo({ source: 'episode', youtubeId: 'notthere111', episodes: [second, first] })).toBe(first);
    });

    it('puts season 0 (specials) after every numbered season', () => {
      const special = episode({ youtubeId: 'specialsp00', season: 0, episode: 1 });
      const candidates = showPoster.posterCandidates({ source: 'first', episodes: [special, later, first] });
      expect(candidates.map((entry) => entry.youtubeId)).toEqual(['firstfirst1', 'laterseason', 'specialsp00']);
    });

    it('puts a pending episode after season 0', () => {
      const special = episode({ youtubeId: 'specialsp00', season: 0, episode: 1 });
      const pending = episode({ youtubeId: 'pendingpend', season: null, episode: null });
      const candidates = showPoster.posterCandidates({ source: 'first', episodes: [pending, special] });
      expect(candidates.map((entry) => entry.youtubeId)).toEqual(['specialsp00', 'pendingpend']);
    });

    it('breaks a tie between pending episodes by upload time when known, then by id', () => {
      const unknownTime = episode({ youtubeId: 'aaaaaaaaaaa', season: null, episode: null, uploadDate: null, rowId: null });
      const later2 = episode({ youtubeId: 'bbbbbbbbbbb', season: null, episode: null, uploadDate: '20240301', rowId: null });
      const earlier = episode({ youtubeId: 'ccccccccccc', season: null, episode: null, uploadDate: '20240201', rowId: null });
      const candidates = showPoster.posterCandidates({ source: 'first', episodes: [unknownTime, later2, earlier] });
      expect(candidates.map((entry) => entry.youtubeId)).toEqual(['ccccccccccc', 'bbbbbbbbbbb', 'aaaaaaaaaaa']);
    });

    it('chooses no video for the channel picture', () => {
      expect(showPoster.choosePosterVideo({ source: 'channel', episodes: [first] })).toBeNull();
    });

    it('chooses no video when no episode is downloaded', () => {
      expect(showPoster.choosePosterVideo({ source: 'first', episodes: [] })).toBeNull();
    });

    it('lists the chosen episode first and then the others in order, as fallbacks', () => {
      const candidates = showPoster.posterCandidates({ source: 'episode', youtubeId: 'laterseason', episodes: [later, second, first] });
      expect(candidates.map((entry) => entry.youtubeId)).toEqual(['laterseason', 'firstfirst1', 'secondsec22']);
    });
  });

  describe('thumbnailOf', () => {
    it('takes the image beside the episode file', async () => {
      files.set(FIRST_THUMB, Buffer.from('x'));
      expect(await showPoster.thumbnailOf(episode({ youtubeId: 'firstfirst1', filePath: FIRST_FILE }))).toBe(FIRST_THUMB);
    });

    it('falls back to the cached video thumbnail', async () => {
      files.set('/config/images/videothumb-firstfirst1.jpg', Buffer.from('x'));
      const found = await showPoster.thumbnailOf(episode({ youtubeId: 'firstfirst1', filePath: FIRST_FILE }));
      expect(found).toBe('/config/images/videothumb-firstfirst1.jpg');
    });

    it('ignores an image outside the downloads folder', async () => {
      files.set('/elsewhere/clip [firstfirst1].jpg', Buffer.from('x'));
      expect(await showPoster.thumbnailOf(episode({ youtubeId: 'firstfirst1', filePath: '/elsewhere/clip [firstfirst1].mp4' }))).toBeNull();
    });

    it('builds no cached thumbnail name from an id that is not a video id', async () => {
      files.set('/config/images/videothumb-../x.jpg', Buffer.from('x'));
      expect(await showPoster.thumbnailOf(episode({ youtubeId: '../x', filePath: null }))).toBeNull();
    });

    it('answers null when neither image exists', async () => {
      expect(await showPoster.thumbnailOf(episode({ youtubeId: 'firstfirst1', filePath: null }))).toBeNull();
    });
  });

  describe('posterOwnership', () => {
    const ownership = () => showPoster.posterOwnership({ posterPath: POSTER, channelId: CHANNEL_ID });

    it('owns an absent poster', async () => {
      expect(await ownership()).toEqual({ present: false, ours: true, madeFrom: null });
    });

    it('owns a poster whose marker and digest match, and reads what it was made from', async () => {
      files.set(POSTER, markPoster(TINY_JPEG, 'firstfirst1'));
      expect(await ownership()).toEqual({ present: true, ours: true, madeFrom: 'firstfirst1' });
    });

    it('does not own a Youtarr poster the user edited (the digest no longer matches)', async () => {
      const edited = Buffer.from(markPoster(TINY_JPEG, 'firstfirst1'));
      edited[edited.length - 5] ^= 0xff;
      files.set(POSTER, edited);
      expect(await ownership()).toEqual({ present: true, ours: false, madeFrom: null });
    });


    it('owns the unmarked avatar copy an older version made', async () => {
      files.set(POSTER, AVATAR_BYTES);
      expect(await ownership()).toEqual({ present: true, ours: true, madeFrom: null, avatarCopy: true, markable: true });
    });

    it('does not read the avatar, nor the whole poster, when an unmarked poster\'s size differs from the avatar', async () => {
      files.set(POSTER, USER_POSTER);
      expect(await ownership()).toEqual({ present: true, ours: false, madeFrom: null });
      expect(fs.promises.readFile).not.toHaveBeenCalledWith(AVATAR);
      expect(fs.promises.readFile).not.toHaveBeenCalledWith(POSTER);
    });

    it('reads the whole poster only once its head shows a marker', async () => {
      files.set(POSTER, markPoster(TINY_JPEG, 'firstfirst1'));
      await ownership();
      expect(fs.promises.open).toHaveBeenCalledWith(POSTER, 'r');
      expect(fs.promises.readFile).toHaveBeenCalledWith(POSTER);
    });

    it('does not own an unmarked poster when the cached avatar is empty', async () => {
      files.set(AVATAR, Buffer.alloc(0));
      files.set(POSTER, Buffer.alloc(0));
      expect(await ownership()).toEqual({ present: true, ours: false, madeFrom: null });
    });

    it('does not own a PNG named poster.jpg', async () => {
      files.set(POSTER, PNG_START);
      expect(await ownership()).toEqual({ present: true, ours: false, madeFrom: null });
    });

    it('does not own an unmarked poster when the avatar is not cached', async () => {
      files.delete(AVATAR);
      files.set(POSTER, AVATAR_BYTES);
      expect(await ownership()).toEqual({ present: true, ours: false, madeFrom: null });
    });

    it.each(['symlink', 'dir', 'fifo'])('does not own a %s named poster.jpg and opens nothing', async (kind) => {
      special.set(POSTER, kind);
      expect(await ownership()).toEqual({ present: true, ours: false, madeFrom: null });
      expect(fs.promises.readFile).not.toHaveBeenCalledWith(POSTER);
      expect(fs.promises.open).not.toHaveBeenCalled();
    });
  });

  describe('composePoster', () => {
    const THUMB_BYTES = Buffer.from('thumbnail bytes');
    const compose = () => showPoster.composePoster({ thumbnailBytes: THUMB_BYTES, posterPath: POSTER, youtubeId: 'firstfirst1' });

    it('runs the configured ffmpeg with an argument array, no shell, a timeout and SIGKILL', async () => {
      await compose();
      expect(childProcess.execFile).toHaveBeenCalledTimes(1);
      const [file, args, options] = childProcess.execFile.mock.calls[0];
      expect(file).toBe('/usr/bin/ffmpeg');
      expect(Array.isArray(args)).toBe(true);
      expect(options).not.toHaveProperty('shell');
      expect(options.timeout).toBe(showPoster.POSTER_COMPOSE_TIMEOUT_MS);
      expect(options.killSignal).toBe('SIGKILL');
      expect(args.join(' ')).toContain('1000:1500');
      expect(args[args.length - 1]).toMatch(TEMP_PATTERN);
    });

    it('feeds the thumbnail on standard input: no input file name and no -pattern_type', async () => {
      await compose();
      const args = childProcess.execFile.mock.calls[0][1];
      expect(args.slice(args.indexOf('-f'), args.indexOf('-i') + 2)).toEqual(['-f', 'image2pipe', '-i', '-']);
      expect(args).not.toContain('-pattern_type');
      expect(args.filter((arg) => arg.startsWith('/'))).toEqual([args[args.length - 1]]);
      expect(stdinInputs).toEqual([THUMB_BYTES]);
    });

    it('does not crash when ffmpeg closes its input early (EPIPE)', async () => {
      ffmpeg = (args, callback, child) => {
        setImmediate(() => {
          child.stdin.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
          callback(Object.assign(new Error('ffmpeg exited'), { code: 1 }));
        });
      };
      await expect(compose()).rejects.toThrow('ffmpeg exited');
      expect(tempFiles()).toEqual([]);
    });

    it('rejects and removes the temp file when the timeout kills ffmpeg', async () => {
      ffmpeg = (args, callback) => {
        files.set(args[args.length - 1], Buffer.from('half'));
        setImmediate(() => callback(Object.assign(new Error('killed'), { killed: true, signal: 'SIGKILL', code: null })));
      };
      await expect(compose()).rejects.toThrow('killed');
      expect(tempFiles()).toEqual([]);
    });

    it('marks the temp file with the source and digest and renames it over poster.jpg', async () => {
      await compose();
      expect(files.get(POSTER)).toEqual(markPoster(TINY_JPEG, 'firstfirst1'));
      expect(tempFiles()).toEqual([]);
    });

    it('uses a new temp name for every call', async () => {
      await Promise.all([compose(), compose()]);
      const [one, two] = childProcess.execFile.mock.calls.map(([, args]) => args[args.length - 1]);
      expect(one).not.toBe(two);
    });

    it('removes the temp file and leaves poster.jpg when ffmpeg fails', async () => {
      files.set(POSTER, markPoster(TINY_JPEG, 'channel'));
      ffmpeg = (args, callback) => {
        files.set(args[args.length - 1], Buffer.from('half'));
        callback(new Error('ffmpeg failed'));
      };
      await expect(compose()).rejects.toThrow('ffmpeg failed');
      expect(tempFiles()).toEqual([]);
      expect(files.get(POSTER)).toEqual(markPoster(TINY_JPEG, 'channel'));
    });

    it('fails without replacing poster.jpg when ffmpeg wrote no JPEG', async () => {
      ffmpeg = (args, callback) => {
        files.set(args[args.length - 1], PNG_START);
        callback(null, '', '');
      };
      await expect(compose()).rejects.toThrow();
      expect(tempFiles()).toEqual([]);
      expect(files.has(POSTER)).toBe(false);
    });
  });

  describe('readThumbnail', () => {
    it('reads a thumbnail file', async () => {
      files.set(FIRST_THUMB, Buffer.from('thumb'));
      expect(await showPoster.readThumbnail(FIRST_THUMB)).toEqual(Buffer.from('thumb'));
    });

    it('refuses a thumbnail over the size cap without reading it', async () => {
      files.set(FIRST_THUMB, Buffer.alloc(showPoster.MAX_THUMBNAIL_FILE_BYTES + 1));
      expect(await showPoster.readThumbnail(FIRST_THUMB)).toBeNull();
      expect(fs.promises.readFile).not.toHaveBeenCalledWith(FIRST_THUMB);
      expect(showPoster.MAX_THUMBNAIL_FILE_BYTES).toBe(20 * 1024 * 1024);
    });

    it('answers null for a missing or empty file', async () => {
      expect(await showPoster.readThumbnail(FIRST_THUMB)).toBeNull();
      files.set(FIRST_THUMB, Buffer.alloc(0));
      expect(await showPoster.readThumbnail(FIRST_THUMB)).toBeNull();
    });
  });

  describe('ensureShowPoster', () => {
    function downloadedEpisodes(withThumbnails = [FIRST_THUMB]) {
      classRows = [
        { youtube_id: 'firstfirst1', season: 1, episode: 1 },
        { youtube_id: 'secondsec22', season: 1, episode: 2 },
      ];
      videoRows = [
        { id: 3, youtubeId: 'firstfirst1', originalDate: '20240101', filePath: FIRST_FILE, audioFilePath: null },
        { id: 4, youtubeId: 'secondsec22', originalDate: '20240108', filePath: SECOND_FILE, audioFilePath: null },
      ];
      for (const thumb of withThumbnails) files.set(thumb, Buffer.from(`thumb ${thumb}`));
    }

    const ensure = (show = titleShow(), options = {}) => showPoster.ensureShowPoster(show, { showFolderPath: SHOW_DIR, ...options });
    const posterSource = () => {
      const marker = readMarker(files.get(POSTER));
      return marker && marker.intact ? marker.source : null;
    };

    it('builds the poster from the first episode, marked with its id', async () => {
      downloadedEpisodes();
      await ensure();
      expect(childProcess.execFile).toHaveBeenCalledTimes(1);
      expect(stdinInputs).toEqual([files.get(FIRST_THUMB)]);
      expect(posterSource()).toBe('firstfirst1');
    });

    it('takes no row of another status as an episode', async () => {
      downloadedEpisodes([FIRST_THUMB, SECOND_THUMB]);
      classRows[0].status = 'duplicate';
      await ensure();
      expect(stdinInputs).toEqual([files.get(SECOND_THUMB)]);
      expect(posterSource()).toBe('secondsec22');
    });

    it('takes no removed download\'s file for a thumbnail, wanted or fallback', async () => {
      downloadedEpisodes([FIRST_THUMB, SECOND_THUMB]);
      videoRows = videoRows.map((row) => ({ ...row, removed: true }));
      await ensure();
      expect(stdinInputs).toEqual([]);
      expect(posterSource()).toBe('channel');
    });

    it('when nothing changed, makes one small query: the wanted row, no list and no IN list', async () => {
      downloadedEpisodes();
      files.set(POSTER, markPoster(TINY_JPEG, 'firstfirst1'));
      await ensure();
      expect(VideoClassification.findOne).toHaveBeenCalledTimes(1);
      expect(VideoClassification.findAll).not.toHaveBeenCalled();
      expect(Video.findAll).not.toHaveBeenCalled();
      expect(Video.findOne).not.toHaveBeenCalled();
      expect(posterWrites()).toBe(0);
    });

    it('takes the chosen episode without reading the episode list', async () => {
      downloadedEpisodes([FIRST_THUMB, SECOND_THUMB]);
      await ensure(titleShow({ poster_source: 'episode', poster_youtube_id: 'secondsec22' }));
      expect(VideoClassification.findAll).not.toHaveBeenCalled();
      expect(posterSource()).toBe('secondsec22');
    });

    it('orders two pending downloads by upload time in the fallback list, as before', async () => {
      classRows = [
        { youtube_id: 'wantedfirst', season: 1, episode: 1 },
        { youtube_id: 'pendinglate', season: null, episode: null },
        { youtube_id: 'pendingerly', season: null, episode: null },
      ];
      const late = `${SHOW_DIR}/Season 2024/late [pendinglate].mp4`;
      const early = `${SHOW_DIR}/Season 2024/early [pendingerly].mp4`;
      videoRows = [
        { id: 1, youtubeId: 'pendinglate', originalDate: '20240301', filePath: late },
        { id: 2, youtubeId: 'pendingerly', originalDate: '20240201', filePath: early },
      ];
      files.set(`${SHOW_DIR}/Season 2024/late [pendinglate].jpg`, Buffer.from('late'));
      files.set(`${SHOW_DIR}/Season 2024/early [pendingerly].jpg`, Buffer.from('early'));
      await ensure();
      expect(axios.get).toHaveBeenCalledTimes(3);
      expect(posterSource()).toBe('pendingerly');
    });

    it('uses the next episode with a thumbnail on disk when the first has none and YouTube has none either', async () => {
      downloadedEpisodes([SECOND_THUMB]);
      await ensure();
      expect(axios.get).toHaveBeenCalledTimes(3);
      expect(stdinInputs).toEqual([files.get(SECOND_THUMB)]);
      expect(posterSource()).toBe('secondsec22');
    });

    describe('an episode that is not downloaded', () => {
      // Hermitcraft: episode 1 is known, only episode 28 is downloaded.
      const E1 = 'episode1aaa';
      const E28 = 'episode28bb';
      const E28_FILE = '/downloads/__TV/Final Life/Season 11/Final Life - s11e28 [episode28bb].mp4';
      const E28_THUMB = '/downloads/__TV/Final Life/Season 11/Final Life - s11e28 [episode28bb].jpg';
      const fetched = Buffer.concat([TINY_JPEG.subarray(0, TINY_JPEG.length - 2), Buffer.from([0x01, 0xff, 0xd9])]);

      beforeEach(() => {
        classRows = [
          { youtube_id: E28, season: 11, episode: 28 },
          { youtube_id: E1, season: 11, episode: 1 },
        ];
        videoRows = [{ id: 9, youtubeId: E28, originalDate: '20240301', filePath: E28_FILE, audioFilePath: null }];
        files.set(E28_THUMB, Buffer.from('thumb e28'));
      });

      it('makes the poster from the first known episode, its fetched thumbnail fed to ffmpeg with no file', async () => {
        axios.get.mockResolvedValueOnce({ status: 200, data: fetched });
        await ensure();
        expect(axios.get.mock.calls[0][0]).toBe(`https://i.ytimg.com/vi/${E1}/maxresdefault.jpg`);
        expect(stdinInputs).toEqual([fetched]);
        expect(posterSource()).toBe(E1);
      });

      it('writes the fetched thumbnail to no file at all', async () => {
        axios.get.mockResolvedValueOnce({ status: 200, data: fetched });
        await ensure();
        const written = fs.promises.writeFile.mock.calls.map(([, bytes]) => Buffer.from(bytes));
        expect(written.some((bytes) => bytes.equals(fetched))).toBe(false);
        expect(tempFiles()).toEqual([]);
      });

      it('keeps the poster when the compose from a fetched thumbnail fails', async () => {
        axios.get.mockResolvedValueOnce({ status: 200, data: fetched });
        files.set(POSTER, markPoster(TINY_JPEG, E28));
        ffmpeg = (args, callback) => callback(new Error(FFMPEG_ERROR_TEXT));
        await ensure();
        expect(tempFiles()).toEqual([]);
        expect(posterSource()).toBe(E28);
      });

      it('falls back to the next known episode with a thumbnail on disk after at most three requests', async () => {
        await ensure();
        expect(axios.get).toHaveBeenCalledTimes(3);
        expect(stdinInputs).toEqual([files.get(E28_THUMB)]);
        expect(posterSource()).toBe(E28);
      });

      it('looks for fallbacks only among downloaded episodes, not in the cache names of the others', async () => {
        classRows = [
          { youtube_id: E28, season: 11, episode: 28 },
          { youtube_id: E1, season: 11, episode: 1 },
          { youtube_id: 'episode2aaa', season: 11, episode: 2 },
          { youtube_id: 'episode3aaa', season: 11, episode: 3 },
        ];
        await ensure();
        const looked = fs.promises.stat.mock.calls.map(([file]) => file);
        expect(looked).not.toContain('/config/images/videothumb-episode2aaa.jpg');
        expect(looked).not.toContain('/config/images/videothumb-episode3aaa.jpg');
        expect(posterSource()).toBe(E28);
      });

      it('writes nothing when the fallback is what the poster is already made from', async () => {
        files.set(POSTER, markPoster(TINY_JPEG, E28));
        await ensure();
        expect(axios.get).toHaveBeenCalledTimes(3);
        expect(posterWrites()).toBe(0);
      });

      it('does not ask YouTube again for an hour after every size failed', async () => {
        files.set(POSTER, markPoster(TINY_JPEG, E28));
        await ensure();
        await ensure();
        expect(axios.get).toHaveBeenCalledTimes(3);
      });

      it('fetches nothing when the poster is already made from the wanted episode', async () => {
        files.set(POSTER, markPoster(TINY_JPEG, E1));
        await ensure();
        expect(axios.get).not.toHaveBeenCalled();
        expect(posterWrites()).toBe(0);
      });

      it('fetches nothing when the wanted episode\'s thumbnail is cached on disk', async () => {
        files.set(`/config/images/videothumb-${E1}.jpg`, Buffer.from('cached'));
        await ensure();
        expect(axios.get).not.toHaveBeenCalled();
        expect(stdinInputs).toEqual([Buffer.from('cached')]);
      });

      it('fetches the chosen episode when it is known but not downloaded', async () => {
        axios.get.mockResolvedValueOnce({ status: 200, data: fetched });
        await ensure(titleShow({ poster_source: 'episode', poster_youtube_id: E1 }));
        expect(axios.get.mock.calls[0][0]).toContain(E1);
        expect(posterSource()).toBe(E1);
      });

      it('falls back to the channel picture when no known episode has a thumbnail on disk', async () => {
        files.delete(E28_THUMB);
        await ensure();
        expect(childProcess.execFile).not.toHaveBeenCalled();
        expect(posterSource()).toBe('channel');
      });
    });

    it('never composes from a video id that cannot be a marker source, and logs the count once at debug', async () => {
      classRows = [
        { youtube_id: 'bad:id', season: 1, episode: 1 },
        { youtube_id: 'bad:id2', season: 1, episode: 2 },
      ];
      videoRows = [{ id: 3, youtubeId: 'bad:id', originalDate: '20240101', filePath: FIRST_FILE }];
      files.set(FIRST_THUMB, Buffer.from('thumb'));
      await ensure();
      expect(childProcess.execFile).not.toHaveBeenCalled();
      expect(logger.debug).toHaveBeenCalledWith({ showId: 5, skipped: 2 }, expect.any(String));
      expect(logger.warn).not.toHaveBeenCalled();
      expect(posterSource()).toBe('channel');
    });

    it('does nothing while the poster setting is off', async () => {
      downloadedEpisodes();
      configModule.getConfig.mockReturnValue({ writeChannelPosters: false });
      await ensure();
      expect(childProcess.execFile).not.toHaveBeenCalled();
      expect(files.has(POSTER)).toBe(false);
    });

    it('does nothing for the channel\'s own show', async () => {
      downloadedEpisodes();
      await ensure(titleShow({ kind: 'channel' }));
      expect(childProcess.execFile).not.toHaveBeenCalled();
      expect(files.has(POSTER)).toBe(false);
    });

    it('leaves the user\'s own poster alone', async () => {
      downloadedEpisodes();
      files.set(POSTER, USER_POSTER);
      await ensure();
      expect(childProcess.execFile).not.toHaveBeenCalled();
      expect(posterWrites()).toBe(0);
    });

    it('leaves a Youtarr poster the user edited alone', async () => {
      downloadedEpisodes();
      const edited = Buffer.from(markPoster(TINY_JPEG, 'gonegonegon'));
      edited[edited.length - 5] ^= 0xff;
      files.set(POSTER, edited);
      await ensure();
      expect(childProcess.execFile).not.toHaveBeenCalled();
      expect(files.get(POSTER)).toEqual(edited);
    });

    it.each(['symlink', 'dir', 'fifo'])('leaves a %s named poster.jpg alone', async (kind) => {
      downloadedEpisodes();
      special.set(POSTER, kind);
      await ensure();
      expect(childProcess.execFile).not.toHaveBeenCalled();
      expect(posterWrites()).toBe(0);
    });

    it('starts no ffmpeg and writes nothing when the marker names the video it should be made from', async () => {
      downloadedEpisodes();
      files.set(POSTER, markPoster(TINY_JPEG, 'firstfirst1'));
      await ensure();
      expect(childProcess.execFile).not.toHaveBeenCalled();
      expect(posterWrites()).toBe(0);
    });

    it('leaves a poster whose marker has no digest alone', async () => {
      downloadedEpisodes();
      const undigested = markJpeg(TINY_JPEG, 'Youtarr-Poster:gonegonegon');
      files.set(POSTER, undigested);
      await ensure();
      expect(childProcess.execFile).not.toHaveBeenCalled();
      expect(posterWrites()).toBe(0);
      expect(files.get(POSTER)).toEqual(undigested);
    });

    it('rebuilds when the marker names another video, as after two writers raced', async () => {
      downloadedEpisodes();
      files.set(POSTER, markPoster(TINY_JPEG, 'gonegonegon'));
      await ensure();
      expect(childProcess.execFile).toHaveBeenCalledTimes(1);
      expect(posterSource()).toBe('firstfirst1');
    });

    it('runs two overlapping ensures of one poster one after the other', async () => {
      downloadedEpisodes();
      await Promise.all([ensure(), ensure()]);
      expect(childProcess.execFile).toHaveBeenCalledTimes(1);
      expect(posterWrites()).toBe(1);
      expect(posterSource()).toBe('firstfirst1');
      expect(tempFiles()).toEqual([]);
    });

    it('lets the second of two overlapping ensures decide again after the first', async () => {
      downloadedEpisodes();
      const first = ensure();
      await nextTick();
      const second = ensure(titleShow({ poster_source: 'channel' }));
      await Promise.all([first, second]);
      expect(childProcess.execFile).toHaveBeenCalledTimes(1);
      expect(posterSource()).toBe('channel');
    });

    it('builds a deleted poster again', async () => {
      downloadedEpisodes();
      await ensure();
      files.delete(POSTER);
      await ensure();
      expect(childProcess.execFile).toHaveBeenCalledTimes(2);
      expect(posterSource()).toBe('firstfirst1');
    });

    it('uses the first episode when the chosen one is not downloaded', async () => {
      downloadedEpisodes();
      await ensure(titleShow({ poster_source: 'episode', poster_youtube_id: 'notdownload' }));
      expect(posterSource()).toBe('firstfirst1');
    });

    it('builds from the first episode for a stored source it does not know', async () => {
      downloadedEpisodes();
      await ensure(titleShow({ poster_source: 'avatar', poster_youtube_id: 'notdownload' }));
      expect(posterSource()).toBe('firstfirst1');
    });

    it('copies the channel picture, marked, when no episode is downloaded', async () => {
      await ensure();
      expect(childProcess.execFile).not.toHaveBeenCalled();
      expect(files.get(POSTER)).toEqual(markPoster(AVATAR_BYTES, 'channel'));
    });

    it('rewrites an older version\'s unmarked avatar copy once with the marker', async () => {
      files.set(POSTER, AVATAR_BYTES);
      await ensure();
      expect(files.get(POSTER)).toEqual(markPoster(AVATAR_BYTES, 'channel'));
      await ensure();
      expect(posterWrites()).toBe(1);
    });

    it('replaces an older version\'s unmarked avatar copy with an episode poster', async () => {
      downloadedEpisodes();
      files.set(POSTER, AVATAR_BYTES);
      await ensure();
      expect(posterSource()).toBe('firstfirst1');
    });

    it('copies an avatar that is not a JPEG unmarked, and does not copy it again', async () => {
      const pngAvatar = Buffer.concat([PNG_START, Buffer.from('rest of the png')]);
      files.set(AVATAR, pngAvatar);
      await ensure();
      expect(files.get(POSTER)).toEqual(pngAvatar);
      await ensure();
      expect(posterWrites()).toBe(1);
    });

    it('writes nothing when the cached avatar is empty and no episode is downloaded', async () => {
      files.set(AVATAR, Buffer.alloc(0));
      await ensure();
      expect(files.has(POSTER)).toBe(false);
    });

    it('copies the channel picture when no episode has a thumbnail', async () => {
      downloadedEpisodes([]);
      await ensure();
      expect(childProcess.execFile).not.toHaveBeenCalled();
      expect(posterSource()).toBe('channel');
    });

    it('copies the channel picture for the channel source without reading episodes', async () => {
      downloadedEpisodes();
      await ensure(titleShow({ poster_source: 'channel' }));
      expect(VideoClassification.findAll).not.toHaveBeenCalled();
      expect(childProcess.execFile).not.toHaveBeenCalled();
      expect(posterSource()).toBe('channel');
    });

    it('writes nothing when the channel picture is not cached and no episode is downloaded', async () => {
      files.delete(AVATAR);
      await ensure();
      expect(files.has(POSTER)).toBe(false);
    });

    it('counts a download not saved to the videos table yet', async () => {
      classRows = [{ youtube_id: 'firstfirst1', season: 1, episode: 1 }];
      videoRows = [];
      files.set(FIRST_THUMB, Buffer.from('thumb'));
      await ensure(titleShow(), { download: { youtubeId: 'firstfirst1', filePath: FIRST_FILE, uploadDate: '20240101' } });
      expect(posterSource()).toBe('firstfirst1');
    });

    it('orders a pending download against another pending episode by upload time, through the full list', async () => {
      classRows = [
        { youtube_id: 'aaaaaaaaaaa', season: null, episode: null },
        { youtube_id: 'zzzzzzzzzzz', season: null, episode: null },
      ];
      videoRows = [];
      const placed = `${SHOW_DIR}/Season 2024/new [zzzzzzzzzzz].mp4`;
      files.set(`${SHOW_DIR}/Season 2024/new [zzzzzzzzzzz].jpg`, Buffer.from('new'));
      await ensure(titleShow(), { download: { youtubeId: 'zzzzzzzzzzz', filePath: placed, uploadDate: '20240101' } });
      expect(VideoClassification.findAll).toHaveBeenCalled();
      expect(posterSource()).toBe('zzzzzzzzzzz');
    });

    it('writes the marked channel picture when the compose fails and the folder has no poster, and tries the compose again next time', async () => {
      downloadedEpisodes();
      const working = ffmpeg;
      ffmpeg = (args, callback) => callback(new Error(FFMPEG_ERROR_TEXT));
      await ensure();
      expect(posterSource()).toBe('channel');
      ffmpeg = working;
      await ensure();
      expect(childProcess.execFile).toHaveBeenCalledTimes(2);
      expect(posterSource()).toBe('firstfirst1');
    });

    it('removes poster temp files older than ten minutes and keeps newer ones and other files', async () => {
      const stale = `${SHOW_DIR}/.poster.youtarr-part-1-aaaaaaaaaaaa.jpg`;
      const fresh = `${SHOW_DIR}/.poster.youtarr-part-2-bbbbbbbbbbbb.jpg`;
      const other = `${SHOW_DIR}/.poster.notes.jpg`;
      for (const file of [stale, fresh, other]) files.set(file, Buffer.from('x'));
      mtimes.set(stale, Date.now() - TEN_MINUTES_MS - 1000);
      mtimes.set(fresh, Date.now() - 1000);
      mtimes.set(other, Date.now() - TEN_MINUTES_MS - 1000);
      await ensure();
      expect([files.has(stale), files.has(fresh), files.has(other)]).toEqual([false, true, true]);
    });

    it('writes nothing for a show folder outside the downloads folder', async () => {
      dirs.add('/etc/show');
      await showPoster.ensureShowPoster(titleShow(), { showFolderPath: '/etc/show' });
      expect(fs.promises.writeFile).not.toHaveBeenCalled();
      expect(childProcess.execFile).not.toHaveBeenCalled();
    });

    it('writes nothing when the show folder does not exist', async () => {
      dirs.clear();
      await ensure();
      expect(fs.promises.writeFile).not.toHaveBeenCalled();
    });

    it('never throws, and logs no ffmpeg text: the poster stays', async () => {
      downloadedEpisodes();
      files.set(POSTER, markPoster(TINY_JPEG, 'channel'));
      ffmpeg = (args, callback) => {
        callback(Object.assign(new Error(FFMPEG_ERROR_TEXT), { code: 1, killed: false, signal: null, stderr: FFMPEG_ERROR_TEXT }));
      };
      await expect(ensure()).resolves.toBeUndefined();
      expect(logger.warn).toHaveBeenCalledWith(
        { showId: 5, error: { name: 'Error', code: 1, signal: null, killed: false } },
        expect.any(String)
      );
      expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('secret path');
      expect(files.get(POSTER)).toEqual(markPoster(TINY_JPEG, 'channel'));
    });

    it('never throws when a query fails', async () => {
      VideoClassification.findOne.mockRejectedValue(new Error('db down'));
      await expect(ensure()).resolves.toBeUndefined();
      expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ showId: 5 }), expect.any(String));
    });
  });
});
