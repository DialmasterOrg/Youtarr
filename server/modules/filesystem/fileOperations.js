/**
 * Resilient file operations with retries and safe error handling
 * All I/O operations for files are centralized here
 */

const fs = require('fs-extra');
const path = require('path');
const fsPromises = require('fs').promises;
const { execFile, execFileSync } = require('child_process');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);
const logger = require('../../logger');
const { sleep } = require('./sleep');
const { NO_CLOBBER_STAGING_SUFFIX } = require('./constants');

/**
 * Some FUSE-backed filesystems (e.g. rclone mounts) return EPERM instead of
 * EXDEV/EOPNOTSUPP when Node's copy_file_range-based fs.copyFile is used for
 * a cross-device copy, and fs-extra doesn't fall back to a plain read/write
 * copy in that case. The system 'cp' binary handles this correctly, so shell
 * out to it as a last resort.
 *
 * @param {string} src - Source path
 * @param {string} dest - Destination path
 * @param {boolean} overwrite - Whether to overwrite an existing destination
 * @returns {Promise<void>}
 */
async function moveViaCpFallback(src, dest, overwrite) {
  if (overwrite) {
    await fs.remove(dest);
  }
  // Plain recursive copy, no -a/--preserve: some FUSE mounts (e.g. rclone)
  // reject utimes()/chown() on the destination with EPERM even though the
  // actual data copy is allowed.
  await execFileAsync('cp', ['-r', '--', src, dest]);
  await fs.remove(src);
}

/**
 * Move a file or directory with exponential backoff retries
 * Handles transient filesystem errors that can occur during cross-device moves
 *
 * @param {string} src - Source path
 * @param {string} dest - Destination path
 * @param {Object} options - Options
 * @param {number} options.retries - Number of retry attempts (default: 5)
 * @param {number} options.delayMs - Base delay in milliseconds (default: 200)
 * @param {boolean} options.overwrite - Whether to overwrite existing (default: true)
 * @returns {Promise<void>}
 * @throws {Error} If all retries fail
 */
async function moveWithRetries(src, dest, { retries = 5, delayMs = 200, overwrite = true } = {}) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      await fs.move(src, dest, { overwrite });
      return;
    } catch (err) {
      if (err && err.code === 'EPERM' && err.syscall === 'copyfile') {
        try {
          await moveViaCpFallback(src, dest, overwrite);
          logger.warn({ src, dest }, 'Move succeeded via cp fallback after EPERM from fs.move');
          return;
        } catch (fallbackErr) {
          logger.warn({ err: fallbackErr, src, dest }, 'cp fallback for cross-device move also failed');
          throw fallbackErr;
        }
      }
      if (attempt === retries) {
        throw err;
      }
      const backoff = delayMs * Math.pow(2, attempt);
      logger.debug({ src, dest, attempt, backoff }, 'Move failed, retrying after backoff');
      await sleep(backoff);
    }
  }
}

// Staging name of a file being replaced; yt-dlp's in-progress suffix, which
// media servers and the library scans ignore.
const REPLACE_STAGING_SUFFIX = '.part';

/**
 * Move a file over an existing destination without a moment in which the
 * destination is missing. fs-extra's overwrite removes the destination before
 * it copies across filesystems, so a copy that fails (ENOSPC on a NAS) would
 * lose the file being replaced. The data is moved to a sibling staging file
 * first and an atomic rename then replaces the destination. The destination
 * is untouched on failure: a failed transfer removes the staging file, and a
 * failed final rename moves the staged file back to `src`.
 *
 * @param {string} src - Source file path
 * @param {string} dest - Destination file path (may not exist yet)
 * @param {Object} [options] - moveWithRetries options (retries, delayMs)
 * @returns {Promise<void>}
 */
async function replaceFileWithRetries(src, dest, options = {}) {
  const staging = `${dest}${REPLACE_STAGING_SUFFIX}`;
  try {
    await moveWithRetries(src, staging, { ...options, overwrite: true });
  } catch (err) {
    await safeRemove(staging);
    throw err;
  }
  try {
    await fsPromises.rename(staging, dest);
  } catch (err) {
    // The staged file is the only copy now: it goes back, never away.
    try {
      await moveWithRetries(staging, src, { ...options, overwrite: false });
    } catch (moveBackErr) {
      logger.error({ err: moveBackErr, staging, src },
        'Could not move a file back after it could not replace its destination; it is kept at the staging path');
    }
    throw err;
  }
}

/**
 * Remove a file or directory, ignoring ENOENT errors (already deleted)
 * Safe for cleanup operations where the file may already be gone
 *
 * @param {string} filePath - Path to remove
 * @returns {Promise<void>}
 */
async function safeRemove(filePath) {
  try {
    await fs.remove(filePath);
  } catch (err) {
    if (err && err.code !== 'ENOENT') {
      logger.warn({ err, filePath }, 'Error deleting file');
    }
  }
}

/**
 * Synchronous copy with the same EPERM/copy_file_range fallback as
 * moveWithRetries, for call sites that use fs.copySync directly.
 *
 * @param {string} src - Source path
 * @param {string} dest - Destination path
 * @param {Object} options - Options
 * @param {boolean} options.overwrite - Whether to overwrite existing (default: true)
 */
function copySyncWithFallback(src, dest, { overwrite = true } = {}) {
  try {
    fs.copySync(src, dest, { overwrite });
  } catch (err) {
    if (err && err.code === 'EPERM' && err.syscall === 'copyfile') {
      if (overwrite) {
        fs.removeSync(dest);
      }
      execFileSync('cp', ['-r', '--', src, dest]);
      return;
    }
    throw err;
  }
}

/**
 * Copy a file with optional overwrite protection
 *
 * @param {string} src - Source file path
 * @param {string} dest - Destination file path
 * @param {Object} options - Options
 * @param {boolean} options.overwrite - Whether to overwrite existing (default: false)
 * @returns {Promise<void>}
 */
async function safeCopy(src, dest, { overwrite = false } = {}) {
  try {
    await fs.copy(src, dest, { overwrite });
  } catch (err) {
    if (err && err.code !== 'ENOENT') {
      logger.warn({ err, src, dest }, 'Error copying file');
      throw err;
    }
  }
}

/**
 * Check if a path exists (file or directory)
 * Safe version that handles permission errors
 *
 * @param {string} targetPath - Path to check
 * @returns {Promise<boolean>} - True if path exists
 */
async function pathExists(targetPath) {
  try {
    await fsPromises.access(targetPath);
    return true;
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      return false;
    }
    throw err;
  }
}

/**
 * Get file/directory stats, returning null if not found
 * Safe version that doesn't throw on missing files
 *
 * @param {string} filePath - Path to stat
 * @returns {Promise<{path: string, stats: fs.Stats}|null>} - Stats object or null
 */
async function safeStat(filePath) {
  try {
    const stats = await fsPromises.stat(filePath);
    return { path: filePath, stats };
  } catch (err) {
    if (!err || (err.code !== 'ENOENT' && err.code !== 'ENOTDIR')) {
      throw err;
    }
    return null;
  }
}

/**
 * Set file timestamps (access time and modification time)
 *
 * @param {string} filePath - Path to the file
 * @param {Date|number} timestamp - The timestamp to set (Date object or Unix time in seconds)
 * @returns {Promise<void>}
 */
async function setTimestamp(filePath, timestamp) {
  const time = timestamp instanceof Date ? timestamp : new Date(timestamp * 1000);
  await fsPromises.utimes(filePath, time, time);
}

/**
 * Set file timestamps synchronously
 *
 * @param {string} filePath - Path to the file
 * @param {Date|number} timestamp - The timestamp to set (Date object or Unix time in seconds)
 */
function setTimestampSync(filePath, timestamp) {
  const time = timestamp instanceof Date ? timestamp : new Date(timestamp * 1000);
  require('fs').utimesSync(filePath, time, time);
}

/**
 * Read file contents
 *
 * @param {string} filePath - Path to the file
 * @param {string} encoding - File encoding (default: 'utf8')
 * @returns {Promise<string>} - File contents
 */
async function readFile(filePath, encoding = 'utf8') {
  return fsPromises.readFile(filePath, encoding);
}

/**
 * Write file contents
 *
 * @param {string} filePath - Path to the file
 * @param {string|Buffer} content - Content to write
 * @param {string} encoding - File encoding (default: 'utf8')
 * @returns {Promise<void>}
 */
async function writeFile(filePath, content, encoding = 'utf8') {
  await fsPromises.writeFile(filePath, content, encoding);
}

/**
 * Append content to a file
 *
 * @param {string} filePath - Path to the file
 * @param {string} content - Content to append
 * @param {string} encoding - File encoding (default: 'utf8')
 * @returns {Promise<void>}
 */
async function appendFile(filePath, content, encoding = 'utf8') {
  await fsPromises.appendFile(filePath, content, encoding);
}

// NO_CLOBBER_STAGING_SUFFIX names a file being copied across filesystems by a
// move that must never replace an existing file. Distinct from
// REPLACE_STAGING_SUFFIX, so a leftover of either is never mistaken for the
// other.

function destinationExistsError(dest) {
  return Object.assign(new Error(`A file already exists at ${dest}`), { code: 'EEXIST', path: dest });
}

// Two paths a filesystem that ignores case or accents reads as one.
function sameIgnoringCaseAndAccents(a, b) {
  const fold = (value) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  return fold(a) === fold(b);
}

// A path is absent when it or one of its parent folders is missing, and
// when a parent turns out to be a file (ENOTDIR).
async function statOrNull(filePath, options) {
  try {
    return await fsPromises.stat(filePath, options);
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return null;
    throw err;
  }
}

// A file another program holds open (Windows hosts, SMB shares) can refuse a
// rename for a moment; a permission error is not retried.
const BUSY_RENAME_RETRIES = 3;
const BUSY_RENAME_DELAY_MS = 500;

async function renameRetryingBusy(src, dest, { busyRetries, busyDelayMs }) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await fsPromises.rename(src, dest);
      return;
    } catch (err) {
      if (err.code !== 'EBUSY' || attempt >= busyRetries) throw err;
      await sleep(busyDelayMs * Math.pow(2, attempt));
    }
  }
}

async function copyWithFallback(src, dest) {
  try {
    await fs.copy(src, dest, { overwrite: true, preserveTimestamps: true });
  } catch (err) {
    if (!(err && err.code === 'EPERM' && err.syscall === 'copyfile')) throw err;
    await fs.remove(dest);
    await execFileAsync('cp', ['--', src, dest]);
  }
}

const CONTENT_COMPARE_CHUNK_BYTES = 1024 * 1024;

// Fills the buffer from the file at the position, short only at the end.
async function readFully(handle, buffer, position) {
  let filled = 0;
  while (filled < buffer.length) {
    const { bytesRead } = await handle.read(buffer, filled, buffer.length - filled, position + filled);
    if (bytesRead === 0) break;
    filled += bytesRead;
  }
  return filled;
}

// Whether two files hold the same bytes (their sizes already match).
async function sameContents(a, b) {
  const opened = await Promise.allSettled([fsPromises.open(a, 'r'), fsPromises.open(b, 'r')]);
  const failed = opened.find((result) => result.status === 'rejected');
  if (failed) {
    await Promise.all(opened.filter((result) => result.status === 'fulfilled').map((result) => result.value.close()));
    throw failed.reason;
  }
  const [left, right] = opened.map((result) => result.value);
  try {
    const bufferA = Buffer.allocUnsafe(CONTENT_COMPARE_CHUNK_BYTES);
    const bufferB = Buffer.allocUnsafe(CONTENT_COMPARE_CHUNK_BYTES);
    for (let position = 0; ; position += CONTENT_COMPARE_CHUNK_BYTES) {
      const [filledA, filledB] = await Promise.all([readFully(left, bufferA, position), readFully(right, bufferB, position)]);
      if (filledA !== filledB || !bufferA.subarray(0, filledA).equals(bufferB.subarray(0, filledB))) return false;
      if (filledA < CONTENT_COMPARE_CHUNK_BYTES) return true;
    }
  } finally {
    await Promise.all([left.close(), right.close()]);
  }
}

// Bigint stats: inode numbers above 2^53 are exact, and so is the mtime.
const EXACT_STAT = { bigint: true };
const SAME_FILE_FIELDS = ['dev', 'ino', 'size', 'mtimeMs', 'mtimeNs'];

// Both paths still name the files that were compared: neither was replaced
// or rewritten meanwhile. Throws EEXIST otherwise, keeping the source.
async function assertStillCompared(src, dest, srcStat, destStat) {
  const [srcNow, destNow] = await Promise.all([statOrNull(src, EXACT_STAT), statOrNull(dest, EXACT_STAT)]);
  const unchanged = (before, now) => Boolean(now) && SAME_FILE_FIELDS.every((field) => before[field] === now[field]);
  if (!unchanged(srcStat, srcNow) || !unchanged(destStat, destNow)) throw destinationExistsError(dest);
}

// The removal of a source whose identical copy was already at the destination,
// handed to a caller that removes it once the rest of its files moved. It
// answers whether the source is gone; a source changed since the comparison,
// or one that cannot be removed, stays and is logged: its copy is whole at the
// destination, so the caller's move stands.
function identicalSourceRemoval(src, dest, srcStat, destStat) {
  return async () => {
    try {
      await assertStillCompared(src, dest, srcStat, destStat);
      await fsPromises.unlink(src);
      return true;
    } catch (err) {
      if (err.code === 'ENOENT') return true;
      logger.error({ err, file: src, copy: dest },
        'Could not remove a file whose identical copy is at its new place; it stays in both places');
      return false;
    }
  };
}

/**
 * Move one file to a destination that must not already hold another file.
 * Safe to call again after an interruption: a leftover staging copy is
 * removed, a source already moved is reported as such, and a destination
 * that is a finished copy of the source (left when a cross-filesystem move
 * stopped before removing the source) completes the move, unless the two
 * paths differ only in case or accents. Such a copy is recognized only by
 * equal size and equal bytes, read on every filesystem: size and time prove
 * nothing, since Youtarr stamps every download with its upload date and the
 * cp fallback keeps no times. The read costs one pass over the file, and only
 * when a namesake of the same size is in the way. Both paths are checked again
 * after the read, and a file replaced or rewritten meanwhile refuses the move
 * (EEXIST), so the source removed is always the file that was compared.
 * With `deferIdenticalRemoval` such a source is kept and the call answers
 * 'identical': the function is handed the source's removal (resolving to
 * whether it is gone; a failure is logged), for a caller moving a group of
 * files all or none to run once the whole group moved, so a group refused
 * later leaves the destination's file where it was.
 *
 * On one filesystem the move is a rename. Across filesystems (a __subfolder
 * can be another mount) the file is copied to `<dest>.reorganize.part`,
 * renamed into place, and only then is the source removed, so no moment
 * exists in which neither copy is complete. A source that cannot be removed
 * gets its copy removed again before the error is rethrown, so a failed move
 * never leaves the file in two places.
 *
 * @param {string} src - Source file path
 * @param {string} dest - Destination file path
 * @param {Object} [options]
 * @param {number} [options.retries=3] - Attempts for the cross-filesystem copy
 * @param {number} [options.delayMs=200] - Base backoff between copy attempts
 * @param {number} [options.busyRetries=3] - Retries of a rename refused with EBUSY
 * @param {number} [options.busyDelayMs=500] - Base backoff between busy retries
 * @param {function(function(): Promise<boolean>): void} [options.deferIdenticalRemoval] - Receives the
 *   removal of a source whose identical copy is at the destination, instead of it running now
 * @returns {Promise<'moved'|'already-moved'|'identical'>}
 * @throws {Error} code EEXIST when another file holds the destination, ENOENT when neither exists
 */
async function moveFileNoClobber(src, dest, {
  retries = 3,
  delayMs = 200,
  busyRetries = BUSY_RENAME_RETRIES,
  busyDelayMs = BUSY_RENAME_DELAY_MS,
  deferIdenticalRemoval = null,
} = {}) {
  const staging = `${dest}${NO_CLOBBER_STAGING_SUFFIX}`;
  await safeRemove(staging);

  const [srcStat, destStat] = await Promise.all([statOrNull(src, EXACT_STAT), statOrNull(dest, EXACT_STAT)]);
  if (!srcStat) {
    if (destStat) return 'already-moved';
    throw Object.assign(new Error(`Source file is missing: ${src}`), { code: 'ENOENT', path: src });
  }
  if (destStat) {
    // The same file under another spelling (a case-only rename on a
    // case-insensitive filesystem): rename it.
    if (srcStat.ino === destStat.ino && srcStat.dev === destStat.dev) {
      await fsPromises.rename(src, dest);
      return 'moved';
    }
    // A spelling that differs only in case or accents may be the source
    // itself on a filesystem whose inode numbers vary by spelling (SMB
    // without server inode numbers): never taken for a finished copy, which
    // would delete the only one.
    if (!sameIgnoringCaseAndAccents(src, dest)
      && srcStat.size === destStat.size
      && await sameContents(src, dest)) {
      await assertStillCompared(src, dest, srcStat, destStat);
      if (deferIdenticalRemoval) {
        deferIdenticalRemoval(identicalSourceRemoval(src, dest, srcStat, destStat));
        return 'identical';
      }
      await fsPromises.unlink(src);
      return 'already-moved';
    }
    throw destinationExistsError(dest);
  }

  await fsPromises.mkdir(path.dirname(dest), { recursive: true });
  try {
    await renameRetryingBusy(src, dest, { busyRetries, busyDelayMs });
    return 'moved';
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
  }

  for (let attempt = 0; ; attempt++) {
    try {
      await copyWithFallback(src, staging);
      break;
    } catch (err) {
      await safeRemove(staging);
      // A file that did not fit will not fit on the next attempt either.
      if (attempt >= retries || err.code === 'ENOSPC') throw err;
      await sleep(delayMs * Math.pow(2, attempt));
    }
  }
  try {
    if (await statOrNull(dest)) throw destinationExistsError(dest);
    await fsPromises.rename(staging, dest);
  } catch (err) {
    await safeRemove(staging);
    throw err;
  }
  try {
    await fsPromises.unlink(src);
  } catch (err) {
    if (err.code === 'ENOENT') return 'moved';
    // The destination was absent when this call began, so it is this call's
    // copy: removing it leaves the file in one place, the source.
    await safeRemove(dest);
    throw err;
  }
  return 'moved';
}

/**
 * Check if a path is a file
 *
 * @param {string} filePath - Path to check
 * @returns {Promise<boolean>} - True if path is a file
 */
async function isFile(filePath) {
  const result = await safeStat(filePath);
  return result ? result.stats.isFile() : false;
}

/**
 * Check if a path is a directory
 *
 * @param {string} dirPath - Path to check
 * @returns {Promise<boolean>} - True if path is a directory
 */
async function isDirectory(dirPath) {
  const result = await safeStat(dirPath);
  return result ? result.stats.isDirectory() : false;
}

module.exports = {
  sleep,
  moveWithRetries,
  replaceFileWithRetries,
  moveFileNoClobber,
  NO_CLOBBER_STAGING_SUFFIX,
  safeRemove,
  safeCopy,
  copySyncWithFallback,
  pathExists,
  safeStat,
  setTimestamp,
  setTimestampSync,
  readFile,
  writeFile,
  appendFile,
  isFile,
  isDirectory
};
