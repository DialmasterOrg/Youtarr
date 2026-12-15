const fs = require('fs-extra');
const fsPromises = require('fs').promises;
const { execFile, execFileSync } = require('child_process');

// Mock fs-extra and fs.promises
jest.mock('fs-extra');
jest.mock('fs', () => ({
  ...jest.requireActual('fs'),
  promises: {
    access: jest.fn(),
    stat: jest.fn(),
    mkdir: jest.fn(),
    rename: jest.fn(),
    unlink: jest.fn(),
    open: jest.fn(),
    utimes: jest.fn(),
    readFile: jest.fn(),
    writeFile: jest.fn(),
    appendFile: jest.fn()
  },
  utimesSync: jest.fn()
}));

// Mock child_process (used by the cp fallback for FUSE-mount EPERM errors)
jest.mock('child_process', () => ({
  execFile: jest.fn(),
  execFileSync: jest.fn()
}));

// Mock logger
jest.mock('../../../logger', () => ({
  debug: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
  error: jest.fn()
}));

const logger = require('../../../logger');
const {
  sleep,
  moveWithRetries,
  moveFileNoClobber,
  safeRemove,
  safeCopy,
  copySyncWithFallback,
  pathExists,
  safeStat,
  setTimestamp,
  isFile,
  isDirectory
} = require('../fileOperations');

function eperm(syscall) {
  const err = new Error('operation not permitted');
  err.code = 'EPERM';
  err.syscall = syscall;
  return err;
}

describe('filesystem/fileOperations', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('sleep', () => {
    it('should wait for specified milliseconds', async () => {
      jest.useFakeTimers();
      const promise = sleep(100);
      jest.advanceTimersByTime(100);
      await promise;
      jest.useRealTimers();
    });
  });

  describe('moveWithRetries', () => {
    it('should move file successfully on first try', async () => {
      fs.move.mockResolvedValueOnce();

      await moveWithRetries('/src', '/dest');

      expect(fs.move).toHaveBeenCalledWith('/src', '/dest', { overwrite: true });
      expect(fs.move).toHaveBeenCalledTimes(1);
    });

    it('should retry on failure', async () => {
      jest.useFakeTimers();
      fs.move
        .mockRejectedValueOnce(new Error('EBUSY'))
        .mockResolvedValueOnce();

      const promise = moveWithRetries('/src', '/dest', { retries: 2, delayMs: 100 });

      // First attempt fails immediately
      await Promise.resolve();

      // Advance past first retry delay (100ms)
      jest.advanceTimersByTime(100);

      await promise;

      expect(fs.move).toHaveBeenCalledTimes(2);
      jest.useRealTimers();
    });

    it('should throw after all retries exhausted', async () => {
      jest.useFakeTimers();
      const error = new Error('Persistent error');
      fs.move.mockRejectedValue(error);

      const promise = moveWithRetries('/src', '/dest', { retries: 2, delayMs: 10 });

      // Advance through all retries
      for (let i = 0; i < 3; i++) {
        await Promise.resolve();
        jest.advanceTimersByTime(1000);
      }

      await expect(promise).rejects.toThrow('Persistent error');
      jest.useRealTimers();
    });

    it('should use custom overwrite option', async () => {
      fs.move.mockResolvedValueOnce();

      await moveWithRetries('/src', '/dest', { overwrite: false });

      expect(fs.move).toHaveBeenCalledWith('/src', '/dest', { overwrite: false });
    });

    it('should fall back to cp -r on EPERM copyfile error from FUSE mounts', async () => {
      fs.move.mockRejectedValueOnce(eperm('copyfile'));
      fs.remove.mockResolvedValue();
      execFile.mockImplementation((cmd, args, callback) => callback(null, '', ''));

      await moveWithRetries('/src', '/dest');

      expect(execFile).toHaveBeenCalledWith('cp', ['-r', '--', '/src', '/dest'], expect.any(Function));
      expect(fs.remove).toHaveBeenCalledWith('/src');
    });

    it('should remove destination before falling back when overwrite is true', async () => {
      fs.move.mockRejectedValueOnce(eperm('copyfile'));
      fs.remove.mockResolvedValue();
      execFile.mockImplementation((cmd, args, callback) => callback(null, '', ''));

      await moveWithRetries('/src', '/dest', { overwrite: true });

      expect(fs.remove).toHaveBeenCalledWith('/dest');
    });

    it('should throw the fallback error when cp -r also fails', async () => {
      fs.move.mockRejectedValueOnce(eperm('copyfile'));
      fs.remove.mockResolvedValue();
      const cpError = new Error('cp: cannot create fifo');
      execFile.mockImplementation((cmd, args, callback) => callback(cpError));

      await expect(moveWithRetries('/src', '/dest')).rejects.toThrow('cp: cannot create fifo');
    });

    it('should not use the cp fallback for EPERM errors from other syscalls', async () => {
      jest.useFakeTimers();
      const error = eperm('rename');
      fs.move.mockRejectedValue(error);

      const promise = moveWithRetries('/src', '/dest', { retries: 1, delayMs: 10 });
      for (let i = 0; i < 2; i++) {
        await Promise.resolve();
        jest.advanceTimersByTime(1000);
      }

      await expect(promise).rejects.toThrow(error);
      expect(execFile).not.toHaveBeenCalled();
      jest.useRealTimers();
    });
  });

  describe('copySyncWithFallback', () => {
    it('should copy synchronously without fallback on success', () => {
      fs.copySync.mockReturnValueOnce();

      copySyncWithFallback('/src', '/dest');

      expect(fs.copySync).toHaveBeenCalledWith('/src', '/dest', { overwrite: true });
      expect(execFileSync).not.toHaveBeenCalled();
    });

    it('should fall back to cp -r on EPERM copyfile error', () => {
      fs.copySync.mockImplementationOnce(() => {
        throw eperm('copyfile');
      });
      fs.removeSync.mockReturnValueOnce();

      copySyncWithFallback('/src', '/dest');

      expect(fs.removeSync).toHaveBeenCalledWith('/dest');
      expect(execFileSync).toHaveBeenCalledWith('cp', ['-r', '--', '/src', '/dest']);
    });

    it('should not remove the destination first when overwrite is false', () => {
      fs.copySync.mockImplementationOnce(() => {
        throw eperm('copyfile');
      });

      copySyncWithFallback('/src', '/dest', { overwrite: false });

      expect(fs.removeSync).not.toHaveBeenCalled();
      expect(execFileSync).toHaveBeenCalledWith('cp', ['-r', '--', '/src', '/dest']);
    });

    it('should rethrow errors that are not the FUSE-mount EPERM case', () => {
      fs.copySync.mockImplementationOnce(() => {
        throw eperm('rename');
      });

      expect(() => copySyncWithFallback('/src', '/dest')).toThrow();
      expect(execFileSync).not.toHaveBeenCalled();
    });
  });

  describe('safeRemove', () => {
    it('should remove file successfully', async () => {
      fs.remove.mockResolvedValueOnce();

      await safeRemove('/path/to/file');

      expect(fs.remove).toHaveBeenCalledWith('/path/to/file');
    });

    it('should ignore ENOENT errors', async () => {
      const error = new Error('File not found');
      error.code = 'ENOENT';
      fs.remove.mockRejectedValueOnce(error);

      await expect(safeRemove('/path/to/file')).resolves.not.toThrow();
    });

    it('should log warning for other errors', async () => {
      const logger = require('../../../logger');
      const error = new Error('Permission denied');
      error.code = 'EACCES';
      fs.remove.mockRejectedValueOnce(error);

      await safeRemove('/path/to/file');

      expect(logger.warn).toHaveBeenCalled();
    });
  });

  describe('safeCopy', () => {
    it('should copy file successfully', async () => {
      fs.copy.mockResolvedValueOnce();

      await safeCopy('/src', '/dest');

      expect(fs.copy).toHaveBeenCalledWith('/src', '/dest', { overwrite: false });
    });

    it('should use overwrite option', async () => {
      fs.copy.mockResolvedValueOnce();

      await safeCopy('/src', '/dest', { overwrite: true });

      expect(fs.copy).toHaveBeenCalledWith('/src', '/dest', { overwrite: true });
    });
  });

  describe('pathExists', () => {
    it('should return true when path exists', async () => {
      fsPromises.access.mockResolvedValueOnce();

      const result = await pathExists('/path/exists');

      expect(result).toBe(true);
    });

    it('should return false for ENOENT', async () => {
      const error = new Error('Not found');
      error.code = 'ENOENT';
      fsPromises.access.mockRejectedValueOnce(error);

      const result = await pathExists('/path/missing');

      expect(result).toBe(false);
    });

    it('should return false for ENOTDIR', async () => {
      const error = new Error('Not a directory');
      error.code = 'ENOTDIR';
      fsPromises.access.mockRejectedValueOnce(error);

      const result = await pathExists('/path/invalid');

      expect(result).toBe(false);
    });

    it('should throw for other errors', async () => {
      const error = new Error('Permission denied');
      error.code = 'EACCES';
      fsPromises.access.mockRejectedValueOnce(error);

      await expect(pathExists('/path')).rejects.toThrow('Permission denied');
    });
  });

  describe('safeStat', () => {
    it('should return stats for existing file', async () => {
      const mockStats = { isFile: () => true, isDirectory: () => false };
      fsPromises.stat.mockResolvedValueOnce(mockStats);

      const result = await safeStat('/path/file');

      expect(result).toEqual({ path: '/path/file', stats: mockStats });
    });

    it('should return null for missing file', async () => {
      const error = new Error('Not found');
      error.code = 'ENOENT';
      fsPromises.stat.mockRejectedValueOnce(error);

      const result = await safeStat('/path/missing');

      expect(result).toBeNull();
    });
  });

  describe('setTimestamp', () => {
    it('should set timestamp from Date object', async () => {
      fsPromises.utimes.mockResolvedValueOnce();
      const date = new Date('2024-01-01T00:00:00Z');

      await setTimestamp('/path/file', date);

      expect(fsPromises.utimes).toHaveBeenCalledWith('/path/file', date, date);
    });

    it('should set timestamp from Unix seconds', async () => {
      fsPromises.utimes.mockResolvedValueOnce();
      const unixSeconds = 1704067200; // 2024-01-01T00:00:00Z

      await setTimestamp('/path/file', unixSeconds);

      expect(fsPromises.utimes).toHaveBeenCalled();
      const [, atime] = fsPromises.utimes.mock.calls[0];
      expect(atime.getTime()).toBe(unixSeconds * 1000);
    });
  });

  describe('isFile', () => {
    it('should return true for files', async () => {
      fsPromises.stat.mockResolvedValueOnce({
        isFile: () => true,
        isDirectory: () => false
      });

      const result = await isFile('/path/file');

      expect(result).toBe(true);
    });

    it('should return false for directories', async () => {
      fsPromises.stat.mockResolvedValueOnce({
        isFile: () => false,
        isDirectory: () => true
      });

      const result = await isFile('/path/dir');

      expect(result).toBe(false);
    });

    it('should return false for missing paths', async () => {
      const error = new Error('Not found');
      error.code = 'ENOENT';
      fsPromises.stat.mockRejectedValueOnce(error);

      const result = await isFile('/path/missing');

      expect(result).toBe(false);
    });
  });

  describe('isDirectory', () => {
    it('should return true for directories', async () => {
      fsPromises.stat.mockResolvedValueOnce({
        isFile: () => false,
        isDirectory: () => true
      });

      const result = await isDirectory('/path/dir');

      expect(result).toBe(true);
    });

    it('should return false for files', async () => {
      fsPromises.stat.mockResolvedValueOnce({
        isFile: () => true,
        isDirectory: () => false
      });

      const result = await isDirectory('/path/file');

      expect(result).toBe(false);
    });
  });
});

describe('moveFileNoClobber with a busy file', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    fsPromises.rename.mockReset();
    fsPromises.stat.mockImplementation(async (file) => {
      if (file === '/src.mp4') return { ino: 1, dev: 1, size: 10, mtimeMs: 1 };
      throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    });
    fsPromises.mkdir.mockResolvedValue(undefined);
  });

  it('retries a rename while the file is busy', async () => {
    fsPromises.rename.mockRejectedValueOnce(Object.assign(new Error('busy'), { code: 'EBUSY' })).mockResolvedValueOnce(undefined);
    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4', { busyDelayMs: 1 })).resolves.toBe('moved');
    expect(fsPromises.rename).toHaveBeenCalledTimes(2);
  });

  it('gives up on a busy file after the retries', async () => {
    fsPromises.rename.mockRejectedValue(Object.assign(new Error('busy'), { code: 'EBUSY' }));
    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4', { busyRetries: 2, busyDelayMs: 1 }))
      .rejects.toMatchObject({ code: 'EBUSY' });
    expect(fsPromises.rename).toHaveBeenCalledTimes(3);
  });

  it('does not retry a permission error', async () => {
    fsPromises.rename.mockRejectedValue(Object.assign(new Error('perm'), { code: 'EACCES' }));
    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4', { busyDelayMs: 1 })).rejects.toMatchObject({ code: 'EACCES' });
    expect(fsPromises.rename).toHaveBeenCalledTimes(1);
  });
});

describe('moveFileNoClobber with a file already at the destination', () => {
  const statsWith = (destDev, { destSize = 10, destMtimeMs = 1000 } = {}) => async (file) => (file === '/src.mp4'
    ? { ino: 1, dev: 1, size: 10, mtimeMs: 1000 }
    : { ino: 2, dev: destDev, size: destSize, mtimeMs: destMtimeMs });

  // A file handle over the content, read in chunks as a real one is.
  const handleOf = (content) => ({
    read: jest.fn(async (buffer, offset, length, position) => {
      const end = Math.min(content.length, position + length);
      if (position >= end) return { bytesRead: 0 };
      return { bytesRead: content.copy(buffer, offset, position, end) };
    }),
    close: jest.fn().mockResolvedValue(undefined),
  });
  const contents = (ofSrc, ofDest) => {
    fsPromises.open.mockImplementation(async (file) => handleOf(file === '/src.mp4' ? ofSrc : ofDest));
  };

  beforeEach(() => {
    jest.clearAllMocks();
    fsPromises.unlink.mockResolvedValue(undefined);
    fsPromises.open.mockReset();
  });

  it('keeps the source when a same-size, same-time file with other contents is there on the same device', async () => {
    fsPromises.stat.mockImplementation(statsWith(1));
    contents(Buffer.from('0123456789'), Buffer.from('abcdefghij'));
    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4')).rejects.toMatchObject({ code: 'EEXIST' });
    expect(fsPromises.unlink).not.toHaveBeenCalledWith('/src.mp4');
  });

  it('finishes an interrupted copy on another mount of the same device', async () => {
    fsPromises.stat.mockImplementation(statsWith(1));
    contents(Buffer.from('0123456789'), Buffer.from('0123456789'));
    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4')).resolves.toBe('already-moved');
    expect(fsPromises.unlink).toHaveBeenCalledWith('/src.mp4');
  });

  it('compares past the first chunk', async () => {
    const chunk = 1024 * 1024;
    const ofSrc = Buffer.alloc(chunk + 1, 'a');
    const ofDest = Buffer.alloc(chunk + 1, 'a');
    ofDest[chunk] = 'b'.charCodeAt(0);
    fsPromises.stat.mockImplementation(async (file) => ({ ino: file === '/src.mp4' ? 1 : 2, dev: 1, size: chunk + 1, mtimeMs: 1000 }));
    contents(ofSrc, ofDest);
    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4')).rejects.toMatchObject({ code: 'EEXIST' });
  });

  it('closes both files after comparing them', async () => {
    fsPromises.stat.mockImplementation(statsWith(1));
    const handles = [];
    fsPromises.open.mockImplementation(async () => { const handle = handleOf(Buffer.from('0123456789')); handles.push(handle); return handle; });
    await moveFileNoClobber('/src.mp4', '/dest.mp4');
    expect(handles.map((handle) => handle.close.mock.calls.length)).toEqual([1, 1]);
  });

  it('keeps the source when a same-size file with other contents is there on another filesystem', async () => {
    fsPromises.stat.mockImplementation(statsWith(2));
    contents(Buffer.from('0123456789'), Buffer.from('abcdefghij'));
    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4')).rejects.toMatchObject({ code: 'EEXIST' });
    expect(fsPromises.unlink).not.toHaveBeenCalledWith('/src.mp4');
  });

  it('finishes an interrupted copy across filesystems after reading both files', async () => {
    fsPromises.stat.mockImplementation(statsWith(2));
    contents(Buffer.from('0123456789'), Buffer.from('0123456789'));
    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4')).resolves.toBe('already-moved');
    expect(fsPromises.unlink).toHaveBeenCalledWith('/src.mp4');
    expect(fsPromises.open).toHaveBeenCalledWith('/src.mp4', 'r');
    expect(fsPromises.open).toHaveBeenCalledWith('/dest.mp4', 'r');
  });

  it('finishes an interrupted copy whose modification time was not kept', async () => {
    fsPromises.stat.mockImplementation(statsWith(2, { destMtimeMs: 1000 + 60 * 60 * 1000 }));
    contents(Buffer.from('0123456789'), Buffer.from('0123456789'));
    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4')).resolves.toBe('already-moved');
    expect(fsPromises.unlink).toHaveBeenCalledWith('/src.mp4');
  });

  it('keeps the source without reading when the file there has another size', async () => {
    fsPromises.stat.mockImplementation(statsWith(2, { destSize: 11 }));
    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4')).rejects.toMatchObject({ code: 'EEXIST' });
    expect(fsPromises.open).not.toHaveBeenCalled();
    expect(fsPromises.unlink).not.toHaveBeenCalledWith('/src.mp4');
  });

  it('never takes a spelling that differs only in case or accents for a finished copy', async () => {
    fsPromises.stat.mockImplementation(async (file) => (file === '/Show/Cafe\u0301.mp4'
      ? { ino: 1, dev: 1, size: 10, mtimeMs: 1000 }
      : { ino: 2, dev: 1, size: 10, mtimeMs: 1000 }));
    fsPromises.open.mockImplementation(async () => handleOf(Buffer.from('0123456789')));
    await expect(moveFileNoClobber('/Show/Cafe\u0301.mp4', '/show/cafe.mp4')).rejects.toMatchObject({ code: 'EEXIST' });
    expect(fsPromises.unlink).not.toHaveBeenCalledWith('/Show/Cafe\u0301.mp4');
  });

  it('keeps the source when the file there shrinks while it is read', async () => {
    fsPromises.stat.mockImplementation(statsWith(2));
    contents(Buffer.from('0123456789'), Buffer.from('01234'));
    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4')).rejects.toMatchObject({ code: 'EEXIST' });
    expect(fsPromises.unlink).not.toHaveBeenCalledWith('/src.mp4');
  });

  it('keeps the source and closes both files when a read fails part way', async () => {
    fsPromises.stat.mockImplementation(statsWith(2));
    const ofSrc = handleOf(Buffer.from('0123456789'));
    const ofDest = handleOf(Buffer.from('0123456789'));
    const readError = Object.assign(new Error('i/o error'), { code: 'EIO' });
    const readChunk = ofDest.read.getMockImplementation();
    ofDest.read.mockImplementationOnce(readChunk).mockRejectedValueOnce(readError);
    fsPromises.open.mockImplementation(async (file) => (file === '/src.mp4' ? ofSrc : ofDest));
    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4')).rejects.toBe(readError);
    expect(fsPromises.unlink).not.toHaveBeenCalledWith('/src.mp4');
    expect(ofSrc.close).toHaveBeenCalledTimes(1);
    expect(ofDest.close).toHaveBeenCalledTimes(1);
  });

  it('finishes an interrupted copy of an empty file', async () => {
    fsPromises.stat.mockImplementation(async (file) => ({ ino: file === '/src.mp4' ? 1 : 2, dev: 2, size: 0, mtimeMs: 1000 }));
    contents(Buffer.alloc(0), Buffer.alloc(0));
    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4')).resolves.toBe('already-moved');
    expect(fsPromises.unlink).toHaveBeenCalledWith('/src.mp4');
  });

  it('closes the file it opened when the other cannot be opened', async () => {
    fsPromises.stat.mockImplementation(statsWith(2));
    const opened = handleOf(Buffer.from('0123456789'));
    fsPromises.open.mockImplementation(async (file) => {
      if (file === '/src.mp4') return opened;
      throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
    });
    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4')).rejects.toMatchObject({ code: 'EACCES' });
    expect(opened.close).toHaveBeenCalledTimes(1);
    expect(fsPromises.unlink).not.toHaveBeenCalledWith('/src.mp4');
  });
});

describe('moveFileNoClobber when a file changes while it is compared', () => {
  const same = Buffer.from('0123456789');
  // The first stat of each path answers the compared file; later ones the
  // replacement, for the path named.
  const statsReplacing = (replaced) => {
    const seen = new Map();
    return async (file) => {
      const count = (seen.get(file) || 0) + 1;
      seen.set(file, count);
      const original = file === '/src.mp4' ? { ino: 1, dev: 2, size: 10, mtimeMs: 1000 } : { ino: 2, dev: 1, size: 10, mtimeMs: 1000 };
      return file === replaced && count > 1 ? { ...original, ino: 7 } : original;
    };
  };
  const handleOf = (content) => ({
    read: jest.fn(async (buffer, offset, length, position) => {
      const end = Math.min(content.length, position + length);
      if (position >= end) return { bytesRead: 0 };
      return { bytesRead: content.copy(buffer, offset, position, end) };
    }),
    close: jest.fn().mockResolvedValue(undefined),
  });

  beforeEach(() => {
    jest.clearAllMocks();
    fsPromises.unlink.mockReset();
    fsPromises.unlink.mockResolvedValue(undefined);
    fsPromises.open.mockReset();
    fsPromises.open.mockImplementation(async () => handleOf(same));
  });

  it('keeps the source when the source was replaced during the comparison', async () => {
    fsPromises.stat.mockImplementation(statsReplacing('/src.mp4'));
    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4')).rejects.toMatchObject({ code: 'EEXIST' });
    expect(fsPromises.unlink).not.toHaveBeenCalled();
  });

  it('keeps the source when the destination was replaced during the comparison', async () => {
    fsPromises.stat.mockImplementation(statsReplacing('/dest.mp4'));
    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4')).rejects.toMatchObject({ code: 'EEXIST' });
    expect(fsPromises.unlink).not.toHaveBeenCalled();
  });

  it('removes the source when neither changed', async () => {
    fsPromises.stat.mockImplementation(statsReplacing(null));
    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4')).resolves.toBe('already-moved');
    expect(fsPromises.unlink).toHaveBeenCalledWith('/src.mp4');
  });

  describe('with the removal of an identical source deferred', () => {
    it('keeps the source and hands over its removal', async () => {
      fsPromises.stat.mockImplementation(statsReplacing(null));
      const deferred = [];
      await expect(moveFileNoClobber('/src.mp4', '/dest.mp4', { deferIdenticalRemoval: (remove) => deferred.push(remove) }))
        .resolves.toBe('identical');
      expect(fsPromises.unlink).not.toHaveBeenCalled();
      expect(deferred).toHaveLength(1);
      await expect(deferred[0]()).resolves.toBe(true);
      expect(fsPromises.unlink).toHaveBeenCalledWith('/src.mp4');
    });

    it('answers a different file at the destination with EEXIST, as without the option', async () => {
      fsPromises.stat.mockImplementation(statsReplacing(null));
      fsPromises.open.mockImplementation(async (file) => handleOf(file === '/src.mp4' ? same : Buffer.from('abcdefghij')));
      const deferred = [];
      await expect(moveFileNoClobber('/src.mp4', '/dest.mp4', { deferIdenticalRemoval: (remove) => deferred.push(remove) }))
        .rejects.toMatchObject({ code: 'EEXIST' });
      expect(deferred).toEqual([]);
    });

    it('moves a file whose destination is free, as without the option', async () => {
      fsPromises.stat.mockImplementation(async (file) => {
        if (file === '/src.mp4') return { ino: 1, dev: 1, size: 10, mtimeMs: 1000 };
        throw Object.assign(new Error('missing'), { code: 'ENOENT' });
      });
      fsPromises.mkdir.mockResolvedValue(undefined);
      fsPromises.rename.mockReset();
      fsPromises.rename.mockResolvedValue(undefined);
      await expect(moveFileNoClobber('/src.mp4', '/dest.mp4', { deferIdenticalRemoval: jest.fn() })).resolves.toBe('moved');
    });

    it('leaves the source and logs when it was replaced before its removal', async () => {
      const seen = { count: 0 };
      fsPromises.stat.mockImplementation(async (file) => {
        if (file !== '/src.mp4') return { ino: 2, dev: 1, size: 10, mtimeMs: 1000 };
        seen.count += 1;
        return { ino: seen.count > 2 ? 7 : 1, dev: 2, size: 10, mtimeMs: 1000 };
      });
      const deferred = [];
      await moveFileNoClobber('/src.mp4', '/dest.mp4', { deferIdenticalRemoval: (remove) => deferred.push(remove) });
      await expect(deferred[0]()).resolves.toBe(false);
      expect(fsPromises.unlink).not.toHaveBeenCalled();
      expect(logger.error).toHaveBeenCalled();
    });

    // The first two stats of each path are the call's own (before and after
    // the comparison); a later one is the removal's.
    const statsChangingDestAtRemoval = (later) => {
      let destStats = 0;
      return async (file) => {
        if (file === '/src.mp4') return { ino: 1, dev: 2, size: 10, mtimeMs: 1000 };
        destStats += 1;
        return destStats > 2 ? later() : { ino: 2, dev: 1, size: 10, mtimeMs: 1000 };
      };
    };

    it('leaves the source when the destination was replaced before its removal', async () => {
      fsPromises.stat.mockImplementation(statsChangingDestAtRemoval(() => ({ ino: 7, dev: 1, size: 10, mtimeMs: 1000 })));
      const deferred = [];
      await moveFileNoClobber('/src.mp4', '/dest.mp4', { deferIdenticalRemoval: (remove) => deferred.push(remove) });
      await expect(deferred[0]()).resolves.toBe(false);
      expect(fsPromises.unlink).not.toHaveBeenCalled();
    });

    it('leaves the source when the destination is gone by its removal', async () => {
      fsPromises.stat.mockImplementation(statsChangingDestAtRemoval(() => {
        throw Object.assign(new Error('missing'), { code: 'ENOENT' });
      }));
      const deferred = [];
      await moveFileNoClobber('/src.mp4', '/dest.mp4', { deferIdenticalRemoval: (remove) => deferred.push(remove) });
      await expect(deferred[0]()).resolves.toBe(false);
      expect(fsPromises.unlink).not.toHaveBeenCalled();
    });

    it('reads exact (bigint) stats of both paths, before and after the comparison and at the removal', async () => {
      fsPromises.stat.mockImplementation(statsReplacing(null));
      const deferred = [];
      await moveFileNoClobber('/src.mp4', '/dest.mp4', { deferIdenticalRemoval: (remove) => deferred.push(remove) });
      await deferred[0]();
      const exactStatsOf = (file) => fsPromises.stat.mock.calls
        .filter(([statted, options]) => statted === file && options && options.bigint === true).length;
      expect([exactStatsOf('/src.mp4'), exactStatsOf('/dest.mp4')]).toEqual([3, 3]);
    });

    it('logs and answers false when the source cannot be removed', async () => {
      fsPromises.stat.mockImplementation(statsReplacing(null));
      fsPromises.unlink.mockRejectedValue(Object.assign(new Error('permission denied'), { code: 'EACCES' }));
      const deferred = [];
      await moveFileNoClobber('/src.mp4', '/dest.mp4', { deferIdenticalRemoval: (remove) => deferred.push(remove) });
      await expect(deferred[0]()).resolves.toBe(false);
      expect(logger.error).toHaveBeenCalled();
    });
  });
});

describe('moveFileNoClobber without clobbering', () => {
  const missing = () => Object.assign(new Error('missing'), { code: 'ENOENT' });
  let files;

  beforeEach(() => {
    jest.clearAllMocks();
    fsPromises.rename.mockReset();
    fsPromises.unlink.mockReset();
    fsPromises.open.mockReset();
    files = new Map();
    fsPromises.stat.mockImplementation(async (file) => {
      if (!files.has(file)) throw missing();
      return files.get(file);
    });
    fsPromises.mkdir.mockResolvedValue(undefined);
    fsPromises.unlink.mockImplementation(async (file) => { files.delete(file); });
    fsPromises.rename.mockImplementation(async (from, to) => {
      files.set(to, files.get(from));
      files.delete(from);
    });
    fs.remove.mockImplementation(async (file) => { files.delete(file); });
  });

  it('throws EEXIST and leaves both files when a different file is at the destination', async () => {
    files.set('/src.mp4', { ino: 1, dev: 1, size: 10, mtimeMs: 1000 });
    files.set('/dest.mp4', { ino: 2, dev: 1, size: 99, mtimeMs: 5000 });
    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4')).rejects.toMatchObject({ code: 'EEXIST' });
    expect(files.has('/src.mp4')).toBe(true);
    expect(files.get('/dest.mp4').size).toBe(99);
    expect(fsPromises.rename).not.toHaveBeenCalled();
    expect(fsPromises.unlink).not.toHaveBeenCalled();
  });

  it('creates the destination folder before it renames', async () => {
    files.set('/src.mp4', { ino: 1, dev: 1, size: 10, mtimeMs: 1000 });
    await expect(moveFileNoClobber('/src.mp4', '/new/dir/dest.mp4')).resolves.toBe('moved');
    expect(fsPromises.mkdir).toHaveBeenCalledWith('/new/dir', { recursive: true });
  });

  it('copies through a staging file when the rename crosses devices', async () => {
    files.set('/src.mp4', { ino: 1, dev: 1, size: 10, mtimeMs: 1000 });
    fsPromises.rename.mockImplementationOnce(async () => {
      throw Object.assign(new Error('cross-device'), { code: 'EXDEV' });
    });
    fs.copy.mockImplementation(async (from, to) => { files.set(to, files.get(from)); });

    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4')).resolves.toBe('moved');

    expect(fs.copy).toHaveBeenCalledWith('/src.mp4', '/dest.mp4.reorganize.part', expect.any(Object));
    expect(files.has('/dest.mp4')).toBe(true);
    expect(files.has('/src.mp4')).toBe(false);
    expect(files.has('/dest.mp4.reorganize.part')).toBe(false);
  });

  it('keeps the source and removes the staging file when a cross-device copy keeps failing', async () => {
    files.set('/src.mp4', { ino: 1, dev: 1, size: 10, mtimeMs: 1000 });
    fsPromises.rename.mockImplementationOnce(async () => {
      throw Object.assign(new Error('cross-device'), { code: 'EXDEV' });
    });
    fs.copy.mockImplementation(async (from, to) => {
      files.set(to, { partial: true });
      throw Object.assign(new Error('no space'), { code: 'ENOSPC' });
    });

    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4', { retries: 0 })).rejects.toMatchObject({ code: 'ENOSPC' });

    expect(files.has('/src.mp4')).toBe(true);
    expect(files.has('/dest.mp4')).toBe(false);
    expect(files.has('/dest.mp4.reorganize.part')).toBe(false);
  });

  it('does not copy again after running out of space', async () => {
    files.set('/src.mp4', { ino: 1, dev: 1, size: 10, mtimeMs: 1000 });
    fsPromises.rename.mockImplementationOnce(async () => {
      throw Object.assign(new Error('cross-device'), { code: 'EXDEV' });
    });
    fs.copy.mockRejectedValue(Object.assign(new Error('no space'), { code: 'ENOSPC' }));

    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4', { delayMs: 1 })).rejects.toMatchObject({ code: 'ENOSPC' });

    expect(fs.copy).toHaveBeenCalledTimes(1);
  });

  it('removes its copy and keeps the source when the source cannot be removed after a cross-device copy', async () => {
    files.set('/src.mp4', { ino: 1, dev: 1, size: 10, mtimeMs: 1000 });
    fsPromises.rename.mockImplementationOnce(async () => {
      throw Object.assign(new Error('cross-device'), { code: 'EXDEV' });
    });
    fs.copy.mockImplementation(async (from, to) => { files.set(to, files.get(from)); });
    fsPromises.unlink.mockImplementation(async (file) => {
      if (file === '/src.mp4') throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
      files.delete(file);
    });

    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4')).rejects.toMatchObject({ code: 'EACCES' });

    expect(files.has('/src.mp4')).toBe(true);
    expect(files.has('/dest.mp4')).toBe(false);
    expect(files.has('/dest.mp4.reorganize.part')).toBe(false);
  });

  it('keeps its copy when the source vanished before it could be removed', async () => {
    files.set('/src.mp4', { ino: 1, dev: 1, size: 10, mtimeMs: 1000 });
    fsPromises.rename.mockImplementationOnce(async () => {
      throw Object.assign(new Error('cross-device'), { code: 'EXDEV' });
    });
    fs.copy.mockImplementation(async (from, to) => { files.set(to, files.get(from)); });
    fsPromises.unlink.mockImplementation(async (file) => {
      if (file === '/src.mp4') {
        files.delete(file);
        throw Object.assign(new Error('gone'), { code: 'ENOENT' });
      }
      files.delete(file);
    });

    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4')).resolves.toBe('moved');

    expect(files.has('/dest.mp4')).toBe(true);
  });

  it('resolves already-moved when the source is gone and the destination is there', async () => {
    files.set('/dest.mp4', { ino: 2, dev: 1, size: 10, mtimeMs: 1000 });
    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4')).resolves.toBe('already-moved');
    expect(fsPromises.rename).not.toHaveBeenCalled();
  });

  it('throws ENOENT when neither file exists', async () => {
    await expect(moveFileNoClobber('/src.mp4', '/dest.mp4')).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
