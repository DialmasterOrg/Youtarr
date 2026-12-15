jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock('../../configModule', () => ({ directoryPath: '' }));
jest.mock('../../../models/video', () => ({ findAll: jest.fn(), update: jest.fn() }));
jest.mock('../../videoInfoStore', () => ({ rebaseActualPaths: jest.fn() }));

const fs = require('fs');
const os = require('os');
const path = require('path');
const { Op } = require('sequelize');

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// SQL LIKE as MariaDB reads it: backslash escapes, and the default
// collation ignores case.
function likeToRegExp(pattern) {
  let source = '';
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === '\\' && i + 1 < pattern.length) {
      i += 1;
      source += escapeRegExp(pattern[i]);
    } else if (ch === '%') {
      source += '[\\s\\S]*';
    } else if (ch === '_') {
      source += '[\\s\\S]';
    } else {
      source += escapeRegExp(ch);
    }
  }
  return new RegExp(`^${source}$`, 'i');
}

function matchesCondition(row, condition) {
  return Object.entries(condition).every(([column, expected]) => {
    const value = row[column];
    if (typeof value !== 'string') return false;
    if (typeof expected === 'string') return value.toLowerCase() === expected.toLowerCase();
    return likeToRegExp(expected[Op.like]).test(value);
  });
}

describe('reorganize/relocate', () => {
  let base;
  let root;
  let relocate;
  let Video;
  let videoInfoStore;
  let logger;
  let fse;

  beforeEach(async () => {
    jest.resetModules();
    jest.clearAllMocks();
    base = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'relocate-'));
    root = path.join(base, 'downloads');
    await fs.promises.mkdir(root);
    require('../../configModule').directoryPath = root;
    Video = require('../../../models/video');
    videoInfoStore = require('../../videoInfoStore');
    videoInfoStore.rebaseActualPaths.mockResolvedValue(true);
    logger = require('../../../logger');
    fse = require('fs-extra');
    relocate = require('../relocate');
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await fs.promises.rm(base, { recursive: true, force: true });
  });

  const at = (...segments) => path.join(root, ...segments);
  const write = (rel, content = 'x') => {
    const file = at(rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    return file;
  };
  const exists = (rel) => fs.existsSync(at(rel));
  const read = (rel) => fs.readFileSync(at(rel), 'utf8');
  const sizeOf = (rel) => fs.statSync(at(rel)).size;
  // Every file under the folder, by path relative to it, with its content.
  const treeOf = (rel) => Object.fromEntries(fs.readdirSync(at(rel), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const file = path.join(entry.parentPath || entry.path, entry.name);
      return [path.relative(at(rel), file), fs.readFileSync(file, 'utf8')];
    }));
  // A finished copy, as a cross-drive move leaves it: same bytes and times.
  const copyKeepingTimes = (fromRel, toRel) => {
    fs.mkdirSync(path.dirname(at(toRel)), { recursive: true });
    fs.copyFileSync(at(fromRel), at(toRel));
    const { atime, mtime } = fs.statSync(at(fromRel));
    fs.utimesSync(at(toRel), atime, mtime);
  };
  const crossDevice = (blockedSource) => {
    const realRename = fs.promises.rename;
    return jest.spyOn(fs.promises, 'rename').mockImplementation((src, dest) => {
      if (src === blockedSource) {
        return Promise.reject(Object.assign(new Error('cross-device link not permitted'), { code: 'EXDEV' }));
      }
      return realRename(src, dest);
    });
  };

  const CHANNEL_FILES = ['poster.jpg', 'backdrop.jpg', 'tvshow.nfo', /\.m3u$/i];

  describe('relocateDirectory', () => {
    it('renames a whole folder, sidecars and unknown files included, as one move', async () => {
      write('Chan/V [aaaaaaaaaaa]/V [aaaaaaaaaaa].mp4', 'video');
      write('Chan/V [aaaaaaaaaaa]/V [aaaaaaaaaaa].nfo', 'nfo');
      write('Chan/V [aaaaaaaaaaa]/V [aaaaaaaaaaa].en.srt', 'srt');
      write('Chan/V [aaaaaaaaaaa]/poster.jpg', 'thumb');
      write('Chan/poster.jpg', 'channel art');
      write('Chan/my notes.unknown', 'mine');

      const result = await relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') });

      expect(result).toEqual({
        moves: [{ from: at('Chan'), to: at('__Videos', 'Chan') }],
        collisions: [],
        sourceRemoved: true,
      });
      expect(exists('Chan')).toBe(false);
      expect(read('__Videos/Chan/V [aaaaaaaaaaa]/V [aaaaaaaaaaa].mp4')).toBe('video');
      expect(read('__Videos/Chan/V [aaaaaaaaaaa]/V [aaaaaaaaaaa].nfo')).toBe('nfo');
      expect(read('__Videos/Chan/V [aaaaaaaaaaa]/V [aaaaaaaaaaa].en.srt')).toBe('srt');
      expect(read('__Videos/Chan/V [aaaaaaaaaaa]/poster.jpg')).toBe('thumb');
      expect(read('__Videos/Chan/poster.jpg')).toBe('channel art');
      expect(read('__Videos/Chan/my notes.unknown')).toBe('mine');
    });

    it('merges into an existing folder without replacing any file there', async () => {
      write('__Videos/Chan/A [aaaaaaaaaaa]/a.mp4', 'the copy already in the Videos folder');
      write('__Videos/Chan/poster.jpg', 'existing art');
      write('Chan/A [aaaaaaaaaaa]/a.mp4', 'another a');
      write('Chan/B [bbbbbbbbbbb]/b.mp4', 'b video');
      write('Chan/poster.jpg', 'older channel art, longer');
      write('Chan/notes.txt', 'notes');
      const destinationSizes = {
        '__Videos/Chan/A [aaaaaaaaaaa]/a.mp4': sizeOf('__Videos/Chan/A [aaaaaaaaaaa]/a.mp4'),
        '__Videos/Chan/poster.jpg': sizeOf('__Videos/Chan/poster.jpg'),
      };

      const result = await relocate.relocateDirectory({
        from: at('Chan'), to: at('__Videos', 'Chan'), droppable: CHANNEL_FILES,
      });

      expect(result.moves).toHaveLength(2);
      expect(result.moves).toEqual(expect.arrayContaining([
        { from: at('Chan', 'B [bbbbbbbbbbb]'), to: at('__Videos', 'Chan', 'B [bbbbbbbbbbb]') },
        { from: at('Chan', 'notes.txt'), to: at('__Videos', 'Chan', 'notes.txt') },
      ]));
      expect(result.collisions).toEqual([at('Chan', 'A [aaaaaaaaaaa]', 'a.mp4')]);
      expect(result.sourceRemoved).toBe(false);
      expect(read('Chan/A [aaaaaaaaaaa]/a.mp4')).toBe('another a');
      expect(read('__Videos/Chan/B [bbbbbbbbbbb]/b.mp4')).toBe('b video');
      expect(exists('Chan/B [bbbbbbbbbbb]')).toBe(false);
      expect(exists('Chan/poster.jpg')).toBe(false);
      expect(read('__Videos/Chan/notes.txt')).toBe('notes');
      expect(exists('Chan/notes.txt')).toBe(false);
      for (const [rel, size] of Object.entries(destinationSizes)) {
        expect(sizeOf(rel)).toBe(size);
      }
      expect(read('__Videos/Chan/A [aaaaaaaaaaa]/a.mp4')).toBe('the copy already in the Videos folder');
      expect(read('__Videos/Chan/poster.jpg')).toBe('existing art');
    });

    it('leaves a per-video folder whole at the source when one of its files collides', async () => {
      write('__Videos/Chan/A [aaaaaaaaaaa]/a [aaaaaaaaaaa].mp4', 'a different copy');
      write('Chan/A [aaaaaaaaaaa]/a [aaaaaaaaaaa].mp4', 'a video');
      write('Chan/A [aaaaaaaaaaa]/a [aaaaaaaaaaa].nfo', 'a nfo');

      const result = await relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') });

      expect(result).toEqual({
        moves: [],
        collisions: [at('Chan', 'A [aaaaaaaaaaa]', 'a [aaaaaaaaaaa].mp4')],
        sourceRemoved: false,
      });
      expect(read('Chan/A [aaaaaaaaaaa]/a [aaaaaaaaaaa].mp4')).toBe('a video');
      expect(read('Chan/A [aaaaaaaaaaa]/a [aaaaaaaaaaa].nfo')).toBe('a nfo');
      expect(fs.readdirSync(at('__Videos', 'Chan', 'A [aaaaaaaaaaa]'))).toEqual(['a [aaaaaaaaaaa].mp4']);
      expect(read('__Videos/Chan/A [aaaaaaaaaaa]/a [aaaaaaaaaaa].mp4')).toBe('a different copy');
    });

    it('moves each video of a flat channel folder all or none', async () => {
      write('__Videos/Chan/a [aaaaaaaaaaa].mp4', 'a different copy');
      write('Chan/a [aaaaaaaaaaa].mp4', 'a video');
      write('Chan/a [aaaaaaaaaaa].jpg', 'a thumb');
      write('Chan/b [bbbbbbbbbbb].mp4', 'b video');
      write('Chan/b [bbbbbbbbbbb].jpg', 'b thumb');

      const result = await relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') });

      expect(result.collisions).toEqual([at('Chan', 'a [aaaaaaaaaaa].mp4')]);
      expect(result.moves).toHaveLength(2);
      expect(result.moves).toEqual(expect.arrayContaining([
        { from: at('Chan', 'b [bbbbbbbbbbb].mp4'), to: at('__Videos', 'Chan', 'b [bbbbbbbbbbb].mp4') },
        { from: at('Chan', 'b [bbbbbbbbbbb].jpg'), to: at('__Videos', 'Chan', 'b [bbbbbbbbbbb].jpg') },
      ]));
      expect(result.sourceRemoved).toBe(false);
      expect(read('Chan/a [aaaaaaaaaaa].mp4')).toBe('a video');
      expect(read('Chan/a [aaaaaaaaaaa].jpg')).toBe('a thumb');
      expect(exists('__Videos/Chan/a [aaaaaaaaaaa].jpg')).toBe(false);
      expect(read('__Videos/Chan/a [aaaaaaaaaaa].mp4')).toBe('a different copy');
      expect(read('__Videos/Chan/b [bbbbbbbbbbb].mp4')).toBe('b video');
      expect(read('__Videos/Chan/b [bbbbbbbbbbb].jpg')).toBe('b thumb');
    });

    it('puts a file it already moved back when another file of the same video collides', async () => {
      // The subtitle's move finished earlier except for removing the source;
      // the video file at the destination is another file.
      write('Chan/a [aaaaaaaaaaa].en.srt', 'subs');
      copyKeepingTimes('Chan/a [aaaaaaaaaaa].en.srt', '__Videos/Chan/a [aaaaaaaaaaa].en.srt');
      write('Chan/a [aaaaaaaaaaa].mp4', 'a video');
      write('__Videos/Chan/a [aaaaaaaaaaa].mp4', 'a different copy');

      const result = await relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') });

      expect(result).toEqual({ moves: [], collisions: [at('Chan', 'a [aaaaaaaaaaa].mp4')], sourceRemoved: false });
      expect(read('Chan/a [aaaaaaaaaaa].en.srt')).toBe('subs');
      expect(read('Chan/a [aaaaaaaaaaa].mp4')).toBe('a video');
      expect(read('__Videos/Chan/a [aaaaaaaaaaa].mp4')).toBe('a different copy');
      expect(read('__Videos/Chan/a [aaaaaaaaaaa].en.srt')).toBe('subs');
    });

    it('leaves both folders as they were when a video meets its identical media file and a different sidecar', async () => {
      write('Chan/A [aaaaaaaaaaa]/a [aaaaaaaaaaa].mp4', 'a video');
      write('__Videos/Chan/A [aaaaaaaaaaa]/a [aaaaaaaaaaa].mp4', 'a video');
      write('Chan/A [aaaaaaaaaaa]/a [aaaaaaaaaaa].nfo', 'a nfo');
      write('__Videos/Chan/A [aaaaaaaaaaa]/a [aaaaaaaaaaa].nfo', 'another nfo');
      write('Chan/A [aaaaaaaaaaa]/a [aaaaaaaaaaa].jpg', 'a thumb');
      const before = { source: treeOf('Chan'), destination: treeOf('__Videos') };

      const result = await relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') });

      expect(result).toEqual({
        moves: [], collisions: [at('Chan', 'A [aaaaaaaaaaa]', 'a [aaaaaaaaaaa].nfo')], sourceRemoved: false,
      });
      expect({ source: treeOf('Chan'), destination: treeOf('__Videos') }).toEqual(before);
    });

    it('removes the sources of a video whose every file is already identical at the destination', async () => {
      write('Chan/A [aaaaaaaaaaa]/a [aaaaaaaaaaa].mp4', 'a video');
      write('__Videos/Chan/A [aaaaaaaaaaa]/a [aaaaaaaaaaa].mp4', 'a video');
      write('Chan/A [aaaaaaaaaaa]/a [aaaaaaaaaaa].nfo', 'a nfo');
      write('__Videos/Chan/A [aaaaaaaaaaa]/a [aaaaaaaaaaa].nfo', 'a nfo');

      const result = await relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') });

      expect(result.collisions).toEqual([]);
      expect(result.moves).toEqual(expect.arrayContaining([
        { from: at('Chan', 'A [aaaaaaaaaaa]', 'a [aaaaaaaaaaa].mp4'), to: at('__Videos', 'Chan', 'A [aaaaaaaaaaa]', 'a [aaaaaaaaaaa].mp4') },
        { from: at('Chan', 'A [aaaaaaaaaaa]', 'a [aaaaaaaaaaa].nfo'), to: at('__Videos', 'Chan', 'A [aaaaaaaaaaa]', 'a [aaaaaaaaaaa].nfo') },
      ]));
      expect(result.moves).toHaveLength(2);
      expect(result.sourceRemoved).toBe(true);
      expect(treeOf('__Videos')).toEqual({
        'Chan/A [aaaaaaaaaaa]/a [aaaaaaaaaaa].mp4': 'a video',
        'Chan/A [aaaaaaaaaaa]/a [aaaaaaaaaaa].nfo': 'a nfo',
      });
    });

    it('keeps a video moved when the source of its identical file cannot be removed afterwards', async () => {
      write('Chan/a [aaaaaaaaaaa].mp4', 'a video');
      write('__Videos/Chan/a [aaaaaaaaaaa].mp4', 'a video');
      write('Chan/a [aaaaaaaaaaa].nfo', 'a nfo');
      const realUnlink = fs.promises.unlink;
      jest.spyOn(fs.promises, 'unlink').mockImplementation((file) => {
        if (file === at('Chan', 'a [aaaaaaaaaaa].mp4')) {
          return Promise.reject(Object.assign(new Error('permission denied'), { code: 'EACCES' }));
        }
        return realUnlink(file);
      });

      const result = await relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') });

      expect(result.collisions).toEqual([]);
      expect(result.moves).toHaveLength(2);
      expect(treeOf('__Videos')).toEqual({ 'Chan/a [aaaaaaaaaaa].mp4': 'a video', 'Chan/a [aaaaaaaaaaa].nfo': 'a nfo' });
      expect(treeOf('Chan')).toEqual({ 'a [aaaaaaaaaaa].mp4': 'a video' });
      expect(logger.error).toHaveBeenCalled();
    });

    it('puts a video\'s moved files back before rethrowing another failure', async () => {
      write('__Videos/Chan/poster.jpg', 'art');
      write('Chan/a [aaaaaaaaaaa].en.srt', 'subs');
      write('Chan/a [aaaaaaaaaaa].mp4', 'a video');
      const realRename = fs.promises.rename;
      jest.spyOn(fs.promises, 'rename').mockImplementation((src, dest) => {
        if (src === at('Chan', 'a [aaaaaaaaaaa].mp4')) {
          return Promise.reject(Object.assign(new Error('permission denied'), { code: 'EACCES' }));
        }
        return realRename(src, dest);
      });

      const error = await relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') })
        .catch((err) => err);

      expect(error.code).toBe('EACCES');
      expect(error.relocated).toEqual({ moves: [], collisions: [] });
      expect(read('Chan/a [aaaaaaaaaaa].en.srt')).toBe('subs');
      expect(read('Chan/a [aaaaaaaaaaa].mp4')).toBe('a video');
      expect(exists('__Videos/Chan/a [aaaaaaaaaaa].en.srt')).toBe(false);
    });

    it('logs and rethrows when a file cannot go back, reporting it as moved', async () => {
      write('__Videos/Chan/poster.jpg', 'art');
      write('Chan/a [aaaaaaaaaaa].en.srt', 'subs');
      write('Chan/a [aaaaaaaaaaa].mp4', 'a video');
      const srcSubs = at('Chan', 'a [aaaaaaaaaaa].en.srt');
      const destSubs = at('__Videos', 'Chan', 'a [aaaaaaaaaaa].en.srt');
      const realRename = fs.promises.rename;
      jest.spyOn(fs.promises, 'rename').mockImplementation((src, dest) => {
        if (src === at('Chan', 'a [aaaaaaaaaaa].mp4')) {
          return Promise.reject(Object.assign(new Error('forward refused'), { code: 'EACCES' }));
        }
        if (src === destSubs) {
          return Promise.reject(Object.assign(new Error('back refused'), { code: 'EACCES' }));
        }
        return realRename(src, dest);
      });

      const error = await relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') })
        .catch((err) => err);

      expect(error.message).toBe('back refused');
      expect(error.relocated.moves).toEqual([{ from: srcSubs, to: destSubs }]);
      expect(logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ file: destSubs, sourceFile: srcSubs }), expect.any(String),
      );
      expect(read('__Videos/Chan/a [aaaaaaaaaaa].en.srt')).toBe('subs');
    });

    it('keeps a same-named file below the top level even when its name is droppable', async () => {
      write('__Videos/Chan/A [aaaaaaaaaaa]/poster.jpg', 'existing thumb');
      write('Chan/A [aaaaaaaaaaa]/poster.jpg', 'other thumb');

      const result = await relocate.relocateDirectory({
        from: at('Chan'), to: at('__Videos', 'Chan'), droppable: CHANNEL_FILES,
      });

      expect(result.collisions).toEqual([at('Chan', 'A [aaaaaaaaaaa]', 'poster.jpg')]);
      expect(read('Chan/A [aaaaaaaaaaa]/poster.jpg')).toBe('other thumb');
      expect(read('__Videos/Chan/A [aaaaaaaaaaa]/poster.jpg')).toBe('existing thumb');
    });

    it('drops a channel m3u the destination already has', async () => {
      write('__Videos/Chan/Chan.m3u', 'existing list');
      write('Chan/Chan.m3u', 'older list');

      const result = await relocate.relocateDirectory({
        from: at('Chan'), to: at('__Videos', 'Chan'), droppable: CHANNEL_FILES,
      });

      expect(result).toEqual({ moves: [], collisions: [], sourceRemoved: true });
      expect(read('__Videos/Chan/Chan.m3u')).toBe('existing list');
    });

    it('removes the source folder when a merge empties it', async () => {
      write('__Videos/Chan/A [aaaaaaaaaaa]/a.mp4', 'a');
      write('Chan/A [aaaaaaaaaaa]/a.nfo', 'nfo');
      write('Chan/B [bbbbbbbbbbb]/b.mp4', 'b');

      const result = await relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') });

      expect(result.collisions).toEqual([]);
      expect(result.sourceRemoved).toBe(true);
      expect(exists('Chan')).toBe(false);
      expect(read('__Videos/Chan/A [aaaaaaaaaaa]/a.nfo')).toBe('nfo');
      expect(read('__Videos/Chan/A [aaaaaaaaaaa]/a.mp4')).toBe('a');
    });

    it('finishes a move that stopped after the copy was in place, without listing collisions', async () => {
      write('Chan/A [aaaaaaaaaaa]/a.mp4', 'a video');
      write('Chan/poster.jpg', 'art');
      copyKeepingTimes('Chan/A [aaaaaaaaaaa]/a.mp4', '__Videos/Chan/A [aaaaaaaaaaa]/a.mp4');
      copyKeepingTimes('Chan/poster.jpg', '__Videos/Chan/poster.jpg');

      const result = await relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') });

      expect(result.collisions).toEqual([]);
      expect(result.moves).toEqual(expect.arrayContaining([
        { from: at('Chan', 'A [aaaaaaaaaaa]', 'a.mp4'), to: at('__Videos', 'Chan', 'A [aaaaaaaaaaa]', 'a.mp4') },
        { from: at('Chan', 'poster.jpg'), to: at('__Videos', 'Chan', 'poster.jpg') },
      ]));
      expect(result.sourceRemoved).toBe(true);
      expect(read('__Videos/Chan/A [aaaaaaaaaaa]/a.mp4')).toBe('a video');
    });

    it('copies across drives to a staging folder, renames it into place, then removes the source', async () => {
      write('Chan/V [aaaaaaaaaaa]/v.mp4', 'video');
      write('Chan/poster.jpg', 'art');
      write('__Videos/Chan.reorganize.part/stale.txt', 'left by an interrupted copy');
      crossDevice(at('Chan'));

      const result = await relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') });

      expect(result).toEqual({
        moves: [{ from: at('Chan'), to: at('__Videos', 'Chan') }],
        collisions: [],
        sourceRemoved: true,
      });
      expect(read('__Videos/Chan/V [aaaaaaaaaaa]/v.mp4')).toBe('video');
      expect(read('__Videos/Chan/poster.jpg')).toBe('art');
      expect(exists('__Videos/Chan/stale.txt')).toBe(false);
      expect(exists('__Videos/Chan.reorganize.part')).toBe(false);
      expect(exists('Chan')).toBe(false);
    });

    it('moves files added to the source during a copy across drives instead of deleting them', async () => {
      write('Chan/V [aaaaaaaaaaa]/v [aaaaaaaaaaa].mp4', 'video');
      crossDevice(at('Chan'));
      const realCopy = fse.copy;
      jest.spyOn(fse, 'copy').mockImplementation(async (src, dest, options) => {
        await realCopy(src, dest, options);
        fs.writeFileSync(at('Chan', 'V [aaaaaaaaaaa]', 'v [aaaaaaaaaaa].nfo'), 'saved by a media server');
        fs.writeFileSync(at('Chan', 'added.txt'), 'added by the user');
      });

      const result = await relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') });

      expect(read('__Videos/Chan/V [aaaaaaaaaaa]/v [aaaaaaaaaaa].nfo')).toBe('saved by a media server');
      expect(read('__Videos/Chan/added.txt')).toBe('added by the user');
      expect(read('__Videos/Chan/V [aaaaaaaaaaa]/v [aaaaaaaaaaa].mp4')).toBe('video');
      expect(result).toEqual({
        moves: [{ from: at('Chan'), to: at('__Videos', 'Chan') }],
        collisions: [],
        sourceRemoved: true,
      });
    });

    it('keeps a file changed during a copy across drives at the source, with the rest of its video', async () => {
      write('Chan/V [aaaaaaaaaaa]/v [aaaaaaaaaaa].mp4', 'video v');
      write('Chan/V [aaaaaaaaaaa]/v [aaaaaaaaaaa].nfo', 'old nfo');
      write('Chan/W [bbbbbbbbbbb]/w [bbbbbbbbbbb].mp4', 'video w');
      crossDevice(at('Chan'));
      const realCopy = fse.copy;
      jest.spyOn(fse, 'copy').mockImplementation(async (src, dest, options) => {
        await realCopy(src, dest, options);
        fs.writeFileSync(at('Chan', 'V [aaaaaaaaaaa]', 'v [aaaaaaaaaaa].nfo'), 'new nfo, rewritten during the copy');
      });

      const result = await relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') });

      expect(read('Chan/V [aaaaaaaaaaa]/v [aaaaaaaaaaa].nfo')).toBe('new nfo, rewritten during the copy');
      expect(read('Chan/V [aaaaaaaaaaa]/v [aaaaaaaaaaa].mp4')).toBe('video v');
      expect(result.collisions).toEqual([at('Chan', 'V [aaaaaaaaaaa]', 'v [aaaaaaaaaaa].nfo')]);
      expect(result.sourceRemoved).toBe(false);
      // Only what is at the destination alone, so no row of video v is rebased.
      expect(result.moves).toEqual([{
        from: at('Chan', 'W [bbbbbbbbbbb]', 'w [bbbbbbbbbbb].mp4'),
        to: at('__Videos', 'Chan', 'W [bbbbbbbbbbb]', 'w [bbbbbbbbbbb].mp4'),
      }]);
      expect(exists('Chan/W [bbbbbbbbbbb]')).toBe(false);
      expect(read('__Videos/Chan/W [bbbbbbbbbbb]/w [bbbbbbbbbbb].mp4')).toBe('video w');
    });

    it('keeps a per-video folder moved whole inside a merge at the source when a file changes during its copy', async () => {
      write('__Videos/Chan/poster.jpg', 'art');
      write('Chan/B [bbbbbbbbbbb]/b [bbbbbbbbbbb].mp4', 'b video');
      write('Chan/B [bbbbbbbbbbb]/b [bbbbbbbbbbb].nfo', 'old nfo');
      crossDevice(at('Chan', 'B [bbbbbbbbbbb]'));
      const realCopy = fse.copy;
      jest.spyOn(fse, 'copy').mockImplementation(async (src, dest, options) => {
        await realCopy(src, dest, options);
        fs.writeFileSync(at('Chan', 'B [bbbbbbbbbbb]', 'b [bbbbbbbbbbb].nfo'), 'new nfo, rewritten during the copy');
      });

      const result = await relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') });

      expect(result).toEqual({
        moves: [],
        collisions: [at('Chan', 'B [bbbbbbbbbbb]', 'b [bbbbbbbbbbb].nfo')],
        sourceRemoved: false,
      });
      expect(read('Chan/B [bbbbbbbbbbb]/b [bbbbbbbbbbb].mp4')).toBe('b video');
      expect(read('Chan/B [bbbbbbbbbbb]/b [bbbbbbbbbbb].nfo')).toBe('new nfo, rewritten during the copy');
    });

    it('keeps the source and leaves no staging folder when a copy across drives fails', async () => {
      write('Chan/V [aaaaaaaaaaa]/v.mp4', 'video');
      crossDevice(at('Chan'));
      jest.spyOn(fse, 'copy').mockImplementation(async (src, dest) => {
        await fs.promises.mkdir(dest, { recursive: true });
        await fs.promises.writeFile(path.join(dest, 'partial'), 'half');
        throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });
      });

      await expect(relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') }))
        .rejects.toMatchObject({ code: 'ENOSPC' });

      expect(read('Chan/V [aaaaaaaaaaa]/v.mp4')).toBe('video');
      expect(exists('__Videos/Chan')).toBe(false);
      expect(exists('__Videos/Chan.reorganize.part')).toBe(false);
    });

    const refusedUnlinkUnder = (dir, { allowFirst = 0 } = {}) => {
      const realUnlink = fs.promises.unlink;
      let allowed = 0;
      return jest.spyOn(fs.promises, 'unlink').mockImplementation((file) => {
        if (file.startsWith(dir + path.sep)) {
          if (allowed < allowFirst) {
            allowed += 1;
            return realUnlink(file);
          }
          return Promise.reject(Object.assign(new Error('permission denied'), { code: 'EACCES' }));
        }
        return realUnlink(file);
      });
    };

    it('removes its copy when the source cannot be emptied after a copy across drives', async () => {
      write('Chan/V [aaaaaaaaaaa]/v [aaaaaaaaaaa].mp4', 'video');
      write('Chan/V [aaaaaaaaaaa]/v [aaaaaaaaaaa].nfo', 'nfo');
      crossDevice(at('Chan'));
      refusedUnlinkUnder(at('Chan'));

      const error = await relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') })
        .catch((err) => err);

      expect(error.code).toBe('EACCES');
      expect(error.relocated.moves).toEqual([]);
      expect(read('Chan/V [aaaaaaaaaaa]/v [aaaaaaaaaaa].mp4')).toBe('video');
      expect(read('Chan/V [aaaaaaaaaaa]/v [aaaaaaaaaaa].nfo')).toBe('nfo');
      expect(exists('__Videos/Chan')).toBe(false);
    });

    it('puts a video back whole when only some of its files could leave the source after a copy across drives', async () => {
      write('Chan/a [aaaaaaaaaaa].mp4', 'video');
      write('Chan/a [aaaaaaaaaaa].nfo', 'nfo');
      crossDevice(at('Chan'));
      refusedUnlinkUnder(at('Chan'), { allowFirst: 1 });

      const error = await relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') })
        .catch((err) => err);

      expect(error.code).toBe('EACCES');
      expect(error.relocated.moves).toEqual([]);
      expect(read('Chan/a [aaaaaaaaaaa].mp4')).toBe('video');
      expect(read('Chan/a [aaaaaaaaaaa].nfo')).toBe('nfo');
      expect(exists('__Videos/Chan')).toBe(false);
    });

    it('copies nothing across drives when the source folder cannot be emptied', async () => {
      write('Chan/V [aaaaaaaaaaa]/v.mp4', 'video');
      crossDevice(at('Chan'));
      const copy = jest.spyOn(fse, 'copy');
      const realAccess = fs.promises.access;
      jest.spyOn(fs.promises, 'access').mockImplementation((target, mode) => {
        if (target === at('Chan')) return Promise.reject(Object.assign(new Error('permission denied'), { code: 'EACCES' }));
        return realAccess(target, mode);
      });

      await expect(relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') }))
        .rejects.toMatchObject({ code: 'EACCES' });

      expect(copy).not.toHaveBeenCalled();
      expect(read('Chan/V [aaaaaaaaaaa]/v.mp4')).toBe('video');
      expect(exists('__Videos/Chan')).toBe(false);
    });

    it('falls back to cp when a mount refuses the copy with EPERM', async () => {
      write('Chan/V [aaaaaaaaaaa]/v.mp4', 'video');
      crossDevice(at('Chan'));
      jest.spyOn(fse, 'copy').mockRejectedValue(
        Object.assign(new Error('operation not permitted'), { code: 'EPERM', syscall: 'copyfile' }),
      );

      const result = await relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') });

      expect(result.moves).toEqual([{ from: at('Chan'), to: at('__Videos', 'Chan') }]);
      expect(read('__Videos/Chan/V [aaaaaaaaaaa]/v.mp4')).toBe('video');
      expect(exists('Chan')).toBe(false);
    });

    it('reports the moves made before a failure on the error', async () => {
      write('__Videos/Chan/existing.txt', 'there');
      write('Chan/a.txt', 'a');
      write('Chan/b.txt', 'b');
      const realRename = fs.promises.rename;
      let calls = 0;
      jest.spyOn(fs.promises, 'rename').mockImplementation((src, dest) => {
        calls += 1;
        if (calls === 2) return Promise.reject(Object.assign(new Error('permission denied'), { code: 'EACCES' }));
        return realRename(src, dest);
      });

      const error = await relocate.relocateDirectory({ from: at('Chan'), to: at('__Videos', 'Chan') })
        .catch((err) => err);

      expect(error.code).toBe('EACCES');
      expect(error.relocated.moves).toHaveLength(1);
      const [{ from, to }] = error.relocated.moves;
      expect(fs.existsSync(from)).toBe(false);
      expect(fs.existsSync(to)).toBe(true);
    });

    it('resolves with nothing moved when the source folder does not exist', async () => {
      await expect(relocate.relocateDirectory({ from: at('Gone'), to: at('__Videos', 'Gone') }))
        .resolves.toEqual({ moves: [], collisions: [], sourceRemoved: false });
      expect(exists('__Videos')).toBe(false);
    });

    it('throws and moves nothing when the source is outside the downloads folder', async () => {
      const outside = path.join(base, 'elsewhere', 'Chan');
      fs.mkdirSync(outside, { recursive: true });
      fs.writeFileSync(path.join(outside, 'v.mp4'), 'video');

      await expect(relocate.relocateDirectory({ from: outside, to: at('__Videos', 'Chan') }))
        .rejects.toThrow(/inside the downloads folder/);
      await expect(relocate.relocateDirectory({ from: at('..', 'elsewhere', 'Chan'), to: at('__Videos', 'Chan') }))
        .rejects.toThrow(/inside the downloads folder/);

      expect(fs.readFileSync(path.join(outside, 'v.mp4'), 'utf8')).toBe('video');
      expect(exists('__Videos')).toBe(false);
    });

    it('throws and moves nothing when the destination is outside the downloads folder', async () => {
      write('Chan/v.mp4', 'video');

      await expect(relocate.relocateDirectory({ from: at('Chan'), to: path.join(base, 'elsewhere', 'Chan') }))
        .rejects.toThrow(/inside the downloads folder/);
      await expect(relocate.relocateDirectory({ from: at('Chan'), to: root }))
        .rejects.toThrow(/inside the downloads folder/);

      expect(read('Chan/v.mp4')).toBe('video');
      expect(fs.existsSync(path.join(base, 'elsewhere'))).toBe(false);
    });

    it('refuses to move a folder into itself, spelled in another case or not', async () => {
      write('Chan/poster.jpg', 'art');

      await expect(relocate.relocateDirectory({ from: at('Chan'), to: at('Chan', 'Inner') })).rejects.toThrow(/into itself/);
      await expect(relocate.relocateDirectory({ from: at('Chan'), to: at('chan'), droppable: CHANNEL_FILES }))
        .rejects.toThrow(/into itself/);

      expect(read('Chan/poster.jpg')).toBe('art');
    });
  });

  const row = (id, filePath, extra = {}) => ({
    id,
    youtubeId: `vid${String(id).padStart(8, '0')}`,
    removed: false,
    filePath,
    fileSize: 100,
    audioFilePath: null,
    audioFileSize: null,
    video_resolution: '1080',
    last_downloaded_at: null,
    ...extra,
  });

  // The videos table as the mocked model reads and guards it; returns the ids
  // the queries matched.
  function useTable(rows, { changedMeanwhile = [] } = {}) {
    const returned = new Set();
    Video.findAll.mockImplementation(async ({ where, limit }) => {
      const matched = rows
        .filter((candidate) => candidate.id > where.id[Op.gt]
          && where[Op.or].some((condition) => matchesCondition(candidate, condition)))
        .sort((a, b) => a.id - b.id)
        .slice(0, limit);
      matched.forEach((candidate) => returned.add(candidate.id));
      return matched.map((candidate) => ({ ...candidate }));
    });
    Video.update.mockImplementation(async (changes, { where }) => {
      const target = rows.find((candidate) => candidate.id === where.id);
      if (changedMeanwhile.includes(where.id)) target.fileSize += 1;
      const unchanged = Object.entries(where).every(([column, value]) => target[column] === value);
      if (!unchanged) return [0];
      Object.assign(target, changes);
      return [1];
    });
    return returned;
  }

  describe('rebaseRows', () => {
    it('moves the stored path of a video under the folder, keeping the rest', async () => {
      const rows = [row(1, at('Chan', 'V', 'a.mp4'))];
      useTable(rows);

      const result = await relocate.rebaseRows({ fromPath: at('Chan'), toPath: at('__Videos', 'Chan') });

      expect(result).toEqual({ rows: 1 });
      expect(rows[0].filePath).toBe(at('__Videos', 'Chan', 'V', 'a.mp4'));
      expect(videoInfoStore.rebaseActualPaths).toHaveBeenCalledWith(rows[0].youtubeId, at('Chan'), at('__Videos', 'Chan'));
    });

    it('updates the info.json before the row, so a repeat after a stop in between still finds the row', async () => {
      useTable([row(1, at('Chan', 'V', 'a.mp4'))]);

      await relocate.rebaseRows({ fromPath: at('Chan'), toPath: at('__Videos', 'Chan') });

      expect(videoInfoStore.rebaseActualPaths.mock.invocationCallOrder[0])
        .toBeLessThan(Video.update.mock.invocationCallOrder[0]);
    });

    it('moves an audio file path too', async () => {
      const rows = [row(1, null, { fileSize: null, audioFilePath: at('Chan', 'V', 'a.mp3'), audioFileSize: 50 })];
      useTable(rows);

      await expect(relocate.rebaseRows({ fromPath: at('Chan'), toPath: at('__Videos', 'Chan') })).resolves.toEqual({ rows: 1 });

      expect(rows[0].audioFilePath).toBe(at('__Videos', 'Chan', 'V', 'a.mp3'));
      expect(rows[0].filePath).toBeNull();
    });

    it('moves a path equal to the moved path itself', async () => {
      const rows = [row(1, at('a [aaaaaaaaaaa].mp4'))];
      useTable(rows);

      await relocate.rebaseRows({ fromPath: at('a [aaaaaaaaaaa].mp4'), toPath: at('__Videos', 'a [aaaaaaaaaaa].mp4') });

      expect(rows[0].filePath).toBe(at('__Videos', 'a [aaaaaaaaaaa].mp4'));
    });

    it('leaves a folder that only starts with the same name', async () => {
      const rows = [row(1, at('Chan', 'V', 'a.mp4')), row(2, at('Channel 2', 'x.mp4'))];
      useTable(rows);

      await expect(relocate.rebaseRows({ fromPath: at('Chan'), toPath: at('__Videos', 'Chan') })).resolves.toEqual({ rows: 1 });

      expect(rows[1].filePath).toBe(at('Channel 2', 'x.mp4'));
    });

    it('leaves a folder named the same but for case', async () => {
      const rows = [row(1, at('chan', 'V', 'a.mp4'))];
      useTable(rows);

      await expect(relocate.rebaseRows({ fromPath: at('Chan'), toPath: at('__Videos', 'Chan') })).resolves.toEqual({ rows: 0 });

      expect(rows[0].filePath).toBe(at('chan', 'V', 'a.mp4'));
      expect(Video.update).not.toHaveBeenCalled();
    });

    it('moves a removed video too', async () => {
      const rows = [row(1, at('Chan', 'V', 'a.mp4'), { removed: true })];
      useTable(rows);

      await expect(relocate.rebaseRows({ fromPath: at('Chan'), toPath: at('__Videos', 'Chan') })).resolves.toEqual({ rows: 1 });

      expect(rows[0].filePath).toBe(at('__Videos', 'Chan', 'V', 'a.mp4'));
    });

    it('matches a folder name holding % or _ only to itself', async () => {
      const rows = [
        row(1, at('100% A_B', 'x.mp4')),
        row(2, at('100% AxB', 'y.mp4')),
        row(3, at('100X A_B', 'z.mp4')),
      ];
      const returned = useTable(rows);

      await expect(relocate.rebaseRows({ fromPath: at('100% A_B'), toPath: at('__Videos', '100% A_B') }))
        .resolves.toEqual({ rows: 1 });

      expect(rows[0].filePath).toBe(at('__Videos', '100% A_B', 'x.mp4'));
      expect([...returned]).toEqual([1]);
    });

    it('skips and logs a video another writer changed since it was read', async () => {
      const rows = [row(1, at('Chan', 'V', 'a.mp4')), row(2, at('Chan', 'W', 'b.mp4'))];
      useTable(rows, { changedMeanwhile: [2] });

      await expect(relocate.rebaseRows({ fromPath: at('Chan'), toPath: at('__Videos', 'Chan') })).resolves.toEqual({ rows: 1 });

      expect(rows[1].filePath).toBe(at('Chan', 'W', 'b.mp4'));
      expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ videoId: 2 }), expect.any(String));
    });

    it('rewrites nothing on a repeat, even when the new folder is inside the old one', async () => {
      const rows = [row(1, at('Chan', 'V', 'a.mp4'))];
      useTable(rows);

      await relocate.rebaseRows({ fromPath: at('Chan'), toPath: at('Chan', 'Moved') });
      const repeat = await relocate.rebaseRows({ fromPath: at('Chan'), toPath: at('Chan', 'Moved') });

      expect(repeat).toEqual({ rows: 0 });
      expect(rows[0].filePath).toBe(at('Chan', 'Moved', 'V', 'a.mp4'));
      expect(Video.update).toHaveBeenCalledTimes(1);
    });

    it('reads the videos in chunks of 500', async () => {
      const rows = Array.from({ length: 1201 }, (_, i) => row(i + 1, at('Chan', `V${i}`, 'a.mp4')));
      useTable(rows);

      await expect(relocate.rebaseRows({ fromPath: at('Chan'), toPath: at('__Videos', 'Chan') })).resolves.toEqual({ rows: 1201 });

      expect(Video.findAll).toHaveBeenCalledTimes(3);
      expect(Video.findAll.mock.calls.every(([options]) => options.limit === 500)).toBe(true);
      expect(rows.every((candidate) => candidate.filePath.startsWith(at('__Videos', 'Chan') + path.sep))).toBe(true);
    });

    it('moves only videos none of whose files under the folder is still there, when asked', async () => {
      write('Chan/V/kept.mp4', 'here');
      write('Chan/W/b.mp3', 'audio here');
      write('Elsewhere/c.mp3', 'audio elsewhere');
      const rows = [
        row(1, at('Chan', 'V', 'kept.mp4')),
        row(2, at('Chan', 'gone.mp4'), { removed: true }),
        row(3, at('Chan', 'W', 'b.mp4'), { audioFilePath: at('Chan', 'W', 'b.mp3'), audioFileSize: 5 }),
        row(4, at('Chan', 'missing.mp4'), { audioFilePath: at('Elsewhere', 'c.mp3'), audioFileSize: 5 }),
      ];
      useTable(rows);

      await expect(relocate.rebaseRows({ fromPath: at('Chan'), toPath: at('__Videos', 'Chan'), onlyGone: true }))
        .resolves.toEqual({ rows: 2 });

      expect(rows.map((candidate) => [candidate.filePath, candidate.audioFilePath])).toEqual([
        [at('Chan', 'V', 'kept.mp4'), null],
        [at('__Videos', 'Chan', 'gone.mp4'), null],
        [at('Chan', 'W', 'b.mp4'), at('Chan', 'W', 'b.mp3')],
        [at('__Videos', 'Chan', 'missing.mp4'), at('Elsewhere', 'c.mp3')],
      ]);
      expect(videoInfoStore.rebaseActualPaths).toHaveBeenCalledWith(rows[1].youtubeId, at('Chan'), at('__Videos', 'Chan'));
    });

    it('refuses paths outside the downloads folder', async () => {
      await expect(relocate.rebaseRows({ fromPath: path.join(base, 'elsewhere'), toPath: at('__Videos', 'x') }))
        .rejects.toThrow(/inside the downloads folder/);
      expect(Video.findAll).not.toHaveBeenCalled();
    });
  });

  describe('repairMovedRows', () => {
    const destinationOf = (name) => at('__Videos', name);

    it('rebases a video whose file is only at the moved place', async () => {
      write('__Videos/Chan/V/a.mp4', 'moved');
      const rows = [row(1, at('Chan', 'V', 'a.mp4'))];
      useTable(rows);

      await expect(relocate.repairMovedRows({ fromRoot: root, destinationOf })).resolves.toBe(1);

      expect(rows[0].filePath).toBe(at('__Videos', 'Chan', 'V', 'a.mp4'));
      expect(videoInfoStore.rebaseActualPaths).toHaveBeenCalledWith(rows[0].youtubeId, at('Chan'), at('__Videos', 'Chan'));
    });

    it('leaves a video whose file is still at the stored place', async () => {
      write('Chan/V/a.mp4', 'still here');
      write('__Videos/Chan/V/a.mp4', 'another copy');
      const rows = [row(1, at('Chan', 'V', 'a.mp4'))];
      useTable(rows);

      await expect(relocate.repairMovedRows({ fromRoot: root, destinationOf })).resolves.toBe(0);

      expect(rows[0].filePath).toBe(at('Chan', 'V', 'a.mp4'));
      expect(Video.update).not.toHaveBeenCalled();
    });

    it('leaves a video whose file is gone from both places', async () => {
      const rows = [row(1, at('Chan', 'V', 'a.mp4'))];
      useTable(rows);

      await expect(relocate.repairMovedRows({ fromRoot: root, destinationOf })).resolves.toBe(0);

      expect(rows[0].filePath).toBe(at('Chan', 'V', 'a.mp4'));
      expect(Video.update).not.toHaveBeenCalled();
      expect(videoInfoStore.rebaseActualPaths).not.toHaveBeenCalled();
    });

    it('never looks into __ folders or dot folders', async () => {
      write('__Videos/__Kids/Chan/a.mp4', 'odd');
      write('__Videos/.arr-staging/a.mp4', 'odd');
      const rows = [row(1, at('__Kids', 'Chan', 'a.mp4')), row(2, at('.arr-staging', 'a.mp4'))];
      useTable(rows);
      const destination = jest.fn(destinationOf);

      await expect(relocate.repairMovedRows({ fromRoot: root, destinationOf: destination })).resolves.toBe(0);

      expect(destination).not.toHaveBeenCalled();
      expect(Video.update).not.toHaveBeenCalled();
    });

    it('rebases a video saved directly in the folder', async () => {
      write('__Videos/a [aaaaaaaaaaa].mp4', 'moved');
      const rows = [row(1, at('a [aaaaaaaaaaa].mp4'))];
      useTable(rows);

      await expect(relocate.repairMovedRows({ fromRoot: root, destinationOf })).resolves.toBe(1);

      expect(rows[0].filePath).toBe(at('__Videos', 'a [aaaaaaaaaaa].mp4'));
    });

    it('names each repaired row and the top-level entry it was in, and nothing it left alone', async () => {
      write('__Videos/Chan/V/a.mp4', 'moved');
      write('Other/b.mp4', 'still here');
      const rows = [row(1, at('Chan', 'V', 'a.mp4')), row(2, at('Other', 'b.mp4'))];
      useTable(rows);
      const onRepaired = jest.fn();

      await relocate.repairMovedRows({ fromRoot: root, destinationOf, onRepaired });

      expect(onRepaired.mock.calls).toEqual([[expect.objectContaining({ id: 1, youtubeId: rows[0].youtubeId }), 'Chan']]);
    });

    it('with write false only names the rows it would repair, and writes nothing', async () => {
      write('__Videos/Chan/V/a.mp4', 'moved');
      write('Other/b.mp4', 'still here');
      const rows = [row(1, at('Chan', 'V', 'a.mp4')), row(2, at('Other', 'b.mp4')), row(3, at('Gone', 'c.mp4'))];
      useTable(rows);
      const onRepaired = jest.fn();

      await expect(relocate.repairMovedRows({ fromRoot: root, destinationOf, onRepaired, write: false })).resolves.toBe(1);

      expect(onRepaired.mock.calls).toEqual([[expect.objectContaining({ id: 1 }), 'Chan']]);
      expect(rows[0].filePath).toBe(at('Chan', 'V', 'a.mp4'));
      expect(Video.update).not.toHaveBeenCalled();
      expect(videoInfoStore.rebaseActualPaths).not.toHaveBeenCalled();
    });
  });
});
