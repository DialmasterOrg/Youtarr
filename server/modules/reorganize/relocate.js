/**
 * Moves a whole folder of downloads to a new parent, then the stored paths of
 * the videos under it. A folder whose destination is free is renamed in one
 * step; one whose destination exists is merged into it entry by entry, and no
 * file there is ever replaced. Both ends must lie inside the downloads folder.
 */

const fsPromises = require('fs').promises;
const { W_OK } = require('fs').constants;
const fse = require('fs-extra');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { Op } = require('sequelize');
const Video = require('../../models/video');
const configModule = require('../configModule');
const logger = require('../../logger');
const videoInfoStore = require('../videoInfoStore');
const { unchangedSinceRead, GUARDED_COLUMNS } = require('../videoRowGuard');
const { escapeLike } = require('../libraryRootCheck');
const { moveFileNoClobber, safeRemove, NO_CLOBBER_STAGING_SUFFIX } = require('../filesystem/fileOperations');
const { SUBFOLDER_PREFIX, YOUTUBE_ID_BRACKET_PATTERN } = require('../filesystem/constants');

const execFileAsync = promisify(execFile);

const ROW_CHUNK_SIZE = 500;
const PATH_COLUMNS = ['filePath', 'audioFilePath'];
const ROW_ATTRIBUTES = ['id', 'youtubeId', 'removed', ...GUARDED_COLUMNS];
const ABSENT_CODES = ['ENOENT', 'ENOTDIR'];

function downloadsRoot() {
  if (!configModule.directoryPath) throw new Error('The downloads folder is not set');
  return path.resolve(configModule.directoryPath);
}

const childPrefix = (dir) => (dir.endsWith(path.sep) ? dir : dir + path.sep);
const isAtOrUnder = (filePath, dir) => filePath === dir || filePath.startsWith(childPrefix(dir));

// The path resolved, when it lies inside the downloads folder (never the
// folder itself); throws otherwise.
function insideDownloads(root, target, label) {
  const resolved = path.resolve(target);
  if (resolved === root || !resolved.startsWith(childPrefix(root))) {
    throw new Error(`"${label}" must be a path inside the downloads folder: ${resolved}`);
  }
  return resolved;
}

// One path as a filesystem that ignores case or accents reads it.
const foldPath = (value) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

async function lstatOrNull(target) {
  try {
    return await fsPromises.lstat(target);
  } catch (err) {
    if (ABSENT_CODES.includes(err.code)) return null;
    throw err;
  }
}

function destinationExistsError(dest) {
  return Object.assign(new Error(`Something already exists at ${dest}`), { code: 'EEXIST', path: dest });
}

// Some FUSE mounts (rclone) refuse Node's copy_file_range with EPERM; the
// system cp copies there. No --preserve: those mounts refuse utimes too.
async function copyTree(source, dest) {
  try {
    await fse.copy(source, dest, { overwrite: false, errorOnExist: true, preserveTimestamps: true });
  } catch (err) {
    if (!(err && err.code === 'EPERM' && err.syscall === 'copyfile')) throw err;
    await fse.remove(dest);
    await execFileAsync('cp', ['-r', '--', source, dest]);
  }
}

// Size and modification time of every regular file under dir, by path.
async function snapshotFiles(dir, files = new Map()) {
  for (const entry of await fsPromises.readdir(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await snapshotFiles(entryPath, files);
    } else if (entry.isFile()) {
      const { size, mtimeMs } = await fsPromises.lstat(entryPath);
      files.set(entryPath, { size, mtimeMs });
    }
  }
  return files;
}

/**
 * Move an entry to a destination that does not exist, recording into
 * `result`. On one filesystem this is a rename. Across filesystems the entry
 * is copied to `<target>.reorganize.part` and renamed into place, so the
 * destination never holds a partial copy (a copy left by an interrupted move
 * is discarded first). The source is then emptied only of what is verifiably
 * at the destination (see settleCopiedTree), so a file added or changed while
 * the copy ran is never lost. When something stays behind, `moves` lists
 * each file at the destination instead of the whole folder. A source that
 * cannot be emptied gets the copies of what it still holds removed again
 * before the error is rethrown, so nothing is left at both ends.
 * @returns {Promise<boolean>} whether the source is gone afterwards
 */
async function moveWhole(source, target, result) {
  await fsPromises.mkdir(path.dirname(target), { recursive: true });
  try {
    await fsPromises.rename(source, target);
    result.moves.push({ from: source, to: target });
    return true;
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
  }

  const isDirectory = (await fsPromises.lstat(source)).isDirectory();
  await assertSourceRemovable(source, isDirectory);
  // Taken before the copy starts, so a change made while it runs shows.
  const snapshot = isDirectory ? await snapshotFiles(source) : null;
  const staging = `${target}${NO_CLOBBER_STAGING_SUFFIX}`;
  await fse.remove(staging);
  try {
    await copyTree(source, staging);
    if (await lstatOrNull(target)) throw destinationExistsError(target);
    await fsPromises.rename(staging, target);
  } catch (err) {
    await safeRemove(staging);
    throw err;
  }
  if (!isDirectory) {
    // A symbolic link: the copy is the link itself.
    try {
      await fsPromises.unlink(source);
    } catch (err) {
      if (err.code !== 'ENOENT') {
        await safeRemove(target);
        throw err;
      }
    }
    result.moves.push({ from: source, to: target });
    return true;
  }

  const settled = { moves: [], collisions: [] };
  try {
    await settleCopiedTree(source, target, snapshot, settled);
  } catch (err) {
    await discardCopiesStillAtSource(source, target);
    result.moves.push(...settled.moves);
    result.collisions.push(...settled.collisions);
    throw err;
  }
  const sourceRemoved = await removeIfEmpty(source);
  if (settled.collisions.length === 0) {
    result.moves.push({ from: source, to: target });
  } else {
    result.moves.push(...settled.moves);
    result.collisions.push(...settled.collisions);
  }
  return sourceRemoved;
}

// Emptying the source after a copy across drives needs write access to it and
// to its parent; checked first, so a refused source costs no copy.
async function assertSourceRemovable(source, isDirectory) {
  await fsPromises.access(path.dirname(source), W_OK);
  if (isDirectory) await fsPromises.access(source, W_OK);
}

async function discardCopiesUnder(source, target) {
  for (const entry of await fsPromises.readdir(target, { withFileTypes: true })) {
    const copy = path.join(target, entry.name);
    const original = path.join(source, entry.name);
    if (entry.isDirectory()) {
      await discardCopiesUnder(original, copy);
      await removeIfEmpty(copy);
    } else if (await lstatOrNull(original)) {
      await fsPromises.unlink(copy);
    }
  }
}

// After a source could not be emptied: the copy of everything still at the
// source goes, so nothing is left at both ends; what already moved stays.
async function discardCopiesStillAtSource(source, target) {
  try {
    await discardCopiesUnder(source, target);
    await removeIfEmpty(target);
  } catch (err) {
    logger.error({ err, from: source, to: target },
      'Could not remove the copy of a folder whose source could not be emptied; files may be in both places');
  }
}

async function removeIfEmpty(dir) {
  try {
    await fsPromises.rmdir(dir);
    return true;
  } catch (err) {
    if (ABSENT_CODES.includes(err.code)) return true;
    if (err.code !== 'ENOTEMPTY' && err.code !== 'EEXIST') {
      logger.warn({ err, dir }, 'Could not remove a folder emptied by a move');
    }
    return false;
  }
}

function isDroppable(name, droppable) {
  return droppable.some((entry) => (entry instanceof RegExp ? entry.test(name) : entry === name));
}

// A destination file that is a finished copy of the source (a cross-drive move
// that stopped before removing the source) completes the move; any other file
// there refuses it with EEXIST.
async function completesEarlierMove(from, to) {
  try {
    await moveFileNoClobber(from, to);
    return true;
  } catch (err) {
    if (err.code === 'EEXIST') return false;
    throw err;
  }
}

function videoIdOf(fileName) {
  const match = fileName.match(YOUTUBE_ID_BRACKET_PATTERN);
  return match ? match[1] : null;
}

// Destinations that exist go first, so a video that cannot move is usually
// refused before any of its files is copied across drives and back.
function moveOrder(a, b) {
  if (Boolean(a.existing) !== Boolean(b.existing)) return a.existing ? -1 : 1;
  return a.from < b.from ? -1 : 1;
}

// Return files of one video that this merge already moved, latest first, so
// the video stays whole at the source. A file that cannot go back is logged
// and the error rethrown; it and the ones not tried yet stay at the
// destination and are recorded as moved.
async function moveBack(moved, result) {
  for (let i = moved.length - 1; i >= 0; i -= 1) {
    const { from, to } = moved[i];
    try {
      await moveFileNoClobber(to, from);
    } catch (err) {
      logger.error({ err, file: to, sourceFile: from },
        'Could not move a file back after another file of its video could not move; the video is split across two folders');
      result.moves.push(...moved.slice(0, i + 1));
      throw err;
    }
  }
}

/**
 * Move the files of one video (those carrying its [id]) all or none. When one
 * is refused because another file holds its place, the files this call
 * already moved go back and the refused path is listed in collisions. Any
 * other failure puts them back too, then rethrows. A file whose identical
 * copy was already at the destination loses its source only once every file
 * moved, so a refused video leaves both places as they were.
 * @returns {Promise<boolean>} whether the files moved
 */
async function moveVideoFiles(files, result) {
  const moved = [];
  const identical = [];
  for (const file of [...files].sort(moveOrder)) {
    try {
      if (file.existing && !file.existing.isFile()) throw destinationExistsError(file.to);
      const outcome = await moveFileNoClobber(file.from, file.to, {
        deferIdenticalRemoval: (removeSource) => identical.push({ from: file.from, to: file.to, removeSource }),
      });
      if (outcome !== 'identical') moved.push({ from: file.from, to: file.to });
    } catch (err) {
      await moveBack(moved, result);
      if (err.code !== 'EEXIST') throw err;
      result.collisions.push(file.from);
      return false;
    }
  }
  // The video is whole at the destination: a source that stays is logged.
  for (const { removeSource } of identical) await removeSource();
  result.moves.push(...moved, ...identical.map(({ from, to }) => ({ from, to })));
  return true;
}

// Where a source file stands once its folder's copy is in place: 'copied'
// (unchanged since the snapshot, and a file of its size is at the
// destination), 'new' (nothing at the destination: it appeared during the
// copy), 'gone' (removed meanwhile), or 'kept' (changed, or something else is
// at the destination). Times of the copy are not compared: the cp fallback
// cannot preserve them.
async function copyState({ from, to }, snapshot) {
  const [now, copy] = await Promise.all([lstatOrNull(from), lstatOrNull(to)]);
  if (!now) return 'gone';
  if (!copy) return 'new';
  const before = snapshot.get(from);
  const unchanged = Boolean(before) && now.size === before.size && now.mtimeMs === before.mtimeMs;
  return unchanged && copy.isFile() && copy.size === before.size ? 'copied' : 'kept';
}

// One video's files (or one file with no [id]) all or none: a kept file keeps
// the whole group at the source and is listed in collisions.
async function settleGroup(files, snapshot, result) {
  const states = await Promise.all(files.map((file) => copyState(file, snapshot)));
  const kept = files.find((_, i) => states[i] === 'kept');
  if (kept) {
    result.collisions.push(kept.from);
    return;
  }
  const appeared = files.filter((_, i) => states[i] === 'new').map((file) => ({ ...file, existing: null }));
  const firstMove = result.moves.length;
  if (!(await moveVideoFiles(appeared, result))) return;
  for (const [i, file] of files.entries()) {
    if (states[i] !== 'copied') continue;
    try {
      await fsPromises.unlink(file.from);
    } catch (err) {
      if (err.code !== 'ENOENT') {
        // The source keeps this file, so the video's moved files go back to it.
        await moveBack(result.moves.splice(firstMove), result);
        throw err;
      }
    }
    result.moves.push({ from: file.from, to: file.to });
  }
}

/**
 * Empty `source` of what its copy at `target` verifiably holds (see
 * copyState), recording into `result`. A folder created during the copy moves
 * whole; files carrying a video's [id] are settled per video.
 */
async function settleCopiedTree(source, target, snapshot, result) {
  const entries = await fsPromises.readdir(source, { withFileTypes: true });
  const groups = new Map();
  for (const entry of entries) {
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (!entry.isFile()) {
      const existing = await lstatOrNull(to);
      if (entry.isDirectory() && existing && existing.isDirectory()) {
        await settleCopiedTree(from, to, snapshot, result);
        await removeIfEmpty(from);
      } else {
        await mergeEntry(entry, from, to, existing, [], result);
      }
      continue;
    }
    const key = videoIdOf(entry.name) || from;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ from, to });
  }
  for (const files of groups.values()) {
    await settleGroup(files, snapshot, result);
  }
}

// One entry with no video id in its name.
async function mergeEntry(entry, from, to, existing, droppable, result) {
  if (!existing) {
    if (entry.isFile()) {
      await moveFileNoClobber(from, to);
      result.moves.push({ from, to });
    } else {
      await moveWhole(from, to, result);
    }
  } else if (entry.isDirectory() && existing.isDirectory()) {
    await mergeInto(from, to, [], result);
    await removeIfEmpty(from);
  } else if (entry.isFile() && isDroppable(entry.name, droppable)) {
    await fsPromises.unlink(from);
  } else if (entry.isFile() && existing.isFile() && await completesEarlierMove(from, to)) {
    result.moves.push({ from, to });
  } else {
    result.collisions.push(from);
  }
}

// Merge `source` into the existing directory `target`, recording into
// `result`. Files carrying a video's [id] move together, per video (a
// per-video folder holds one, a flat channel folder many); every other entry
// moves on its own. `droppable` applies to the top level only, where
// Youtarr's channel files are.
async function mergeInto(source, target, droppable, result) {
  const entries = await fsPromises.readdir(source, { withFileTypes: true });
  const videoFiles = new Map();
  for (const entry of entries) {
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    const existing = await lstatOrNull(to);
    const videoId = entry.isFile() ? videoIdOf(entry.name) : null;
    if (!videoId) {
      await mergeEntry(entry, from, to, existing, droppable, result);
      continue;
    }
    if (!videoFiles.has(videoId)) videoFiles.set(videoId, []);
    videoFiles.get(videoId).push({ from, to, existing });
  }
  for (const files of videoFiles.values()) {
    await moveVideoFiles(files, result);
  }
}

/**
 * Move the directory `from` to `to`.
 *
 * `to` absent: one rename of the whole directory (see moveWhole); `moves` is
 * `[{ from, to }]`, unless a file changed during a copy across drives: it
 * stays at the source with its video (in `collisions`) and `moves` lists each
 * file that is at the destination. `to` present: a merge entry by entry. A child directory
 * absent at the destination is moved whole and one present is merged; a
 * file absent is moved with moveFileNoClobber; a file present stays at the
 * source and is listed in `collisions`, unless it is a top-level name in
 * `droppable` (Youtarr's own channel files), which is removed from the source.
 * The files of one video (the [id] in their names) in a directory move all or
 * none, so a video is never split across the two places (see moveVideoFiles).
 * `moves` lists each entry that moved. The source is removed when it ends
 * empty. Safe to call again after an interruption: a move that stopped after
 * its copy was in place is completed, not reported as a collision.
 *
 * A failure part way rethrows the error with `relocated: { moves, collisions }`
 * attached, listing what had moved by then.
 *
 * @param {Object} params
 * @param {string} params.from - Directory inside the downloads folder
 * @param {string} params.to - Its new path inside the downloads folder
 * @param {Array<string|RegExp>} [params.droppable] - Top-level file names (or patterns) to discard when the destination has one
 * @returns {Promise<{ moves: Array<{from: string, to: string}>, collisions: string[], sourceRemoved: boolean }>}
 * @throws {Error} when either path is outside the downloads folder, or `to` is `from` or inside it
 */
async function relocateDirectory({ from, to, droppable = [] }) {
  const root = downloadsRoot();
  const source = insideDownloads(root, from, 'from');
  const target = insideDownloads(root, to, 'to');
  if (isAtOrUnder(foldPath(target), foldPath(source))) {
    throw new Error(`Cannot move a folder into itself: ${source} -> ${target}`);
  }

  const sourceStat = await lstatOrNull(source);
  if (!sourceStat) return { moves: [], collisions: [], sourceRemoved: false };
  if (!sourceStat.isDirectory()) {
    throw Object.assign(new Error(`Not a folder: ${source}`), { code: 'ENOTDIR', path: source });
  }

  const result = { moves: [], collisions: [] };
  try {
    const targetStat = await lstatOrNull(target);
    let sourceRemoved;
    if (!targetStat) {
      sourceRemoved = await moveWhole(source, target, result);
    } else if (targetStat.isDirectory()) {
      await mergeInto(source, target, droppable, result);
      sourceRemoved = await removeIfEmpty(source);
    } else {
      result.collisions.push(source);
      sourceRemoved = false;
    }
    logger.info({
      from: source, to: target, moves: result.moves.length, collisions: result.collisions.length, sourceRemoved,
    }, 'Moved a downloads folder');
    return { ...result, sourceRemoved };
  } catch (err) {
    err.relocated = { moves: [...result.moves], collisions: [...result.collisions] };
    throw err;
  }
}

// Rows whose video or audio path is `dir` or under it, removed or not, read
// in id order a chunk at a time. Rows rewritten meanwhile no longer match,
// which is why the next chunk starts after the last id, never at an offset.
async function* rowChunksUnder(dir) {
  const pattern = `${escapeLike(childPrefix(dir))}%`;
  let lastId = 0;
  for (;;) {
    const rows = await Video.findAll({
      attributes: ROW_ATTRIBUTES,
      where: {
        id: { [Op.gt]: lastId },
        [Op.or]: PATH_COLUMNS.flatMap((column) => [{ [column]: dir }, { [column]: { [Op.like]: pattern } }]),
      },
      order: [['id', 'ASC']],
      limit: ROW_CHUNK_SIZE,
      raw: true,
    });
    if (rows.length > 0) yield rows;
    if (rows.length < ROW_CHUNK_SIZE) return;
    lastId = rows[rows.length - 1].id;
  }
}

// A stored path at or under fromPath, moved under toPath; null otherwise. The
// database matches ignoring case, so the prefix is checked again exactly. A
// path already under toPath stays, so a repeat changes nothing even when
// toPath lies inside fromPath.
function rebasePath(stored, fromPath, toPath) {
  if (typeof stored !== 'string' || isAtOrUnder(stored, toPath) || !isAtOrUnder(stored, fromPath)) return null;
  return toPath + stored.slice(fromPath.length);
}

/**
 * Write a row's moved paths. The info.json goes first: should the process stop
 * in between, the repeat still finds the row under its old path and finishes
 * both. A row another writer changed since it was read is skipped and logged.
 * @returns {Promise<boolean>} whether the row was written
 */
async function writeRebasedRow(row, changes, folderMoves) {
  for (const { from, to } of folderMoves) {
    try {
      await videoInfoStore.rebaseActualPaths(row.youtubeId, from, to);
    } catch (err) {
      logger.warn({ err, youtubeId: row.youtubeId }, 'Could not update the stored info.json of a moved video');
    }
  }
  const [affected] = await Video.update(changes, { where: unchangedSinceRead(row) });
  if (affected > 0) return true;
  logger.warn({ videoId: row.id, youtubeId: row.youtubeId },
    'A video changed while its files were moving; its stored path was left for the next rescan to correct');
  return false;
}

// Every stored path the rebase would change is gone from its place. Any doubt
// (a failed check) answers no.
async function goneFromStoredPlace(row, changes) {
  for (const column of Object.keys(changes)) {
    if (await pathState(row[column]) !== 'absent') return false;
  }
  return true;
}

/**
 * Point every videos row (removed or not) whose video or audio path is
 * `fromPath` or under it at `toPath`, and its info.json with it.
 * @param {Object} params
 * @param {string} params.fromPath - Moved file or folder, inside the downloads folder
 * @param {string} params.toPath - Where it is now, inside the downloads folder
 * @param {boolean} [params.onlyGone] - Only rows none of whose files under `fromPath` is still there:
 *   after a merge that left the folder in place, the deleted and missing videos follow it
 * @returns {Promise<{ rows: number }>} rows rewritten
 */
async function rebaseRows({ fromPath, toPath, onlyGone = false }) {
  const root = downloadsRoot();
  const from = insideDownloads(root, fromPath, 'fromPath');
  const to = insideDownloads(root, toPath, 'toPath');
  let rewritten = 0;
  for await (const rows of rowChunksUnder(from)) {
    for (const row of rows) {
      const changes = {};
      for (const column of PATH_COLUMNS) {
        const moved = rebasePath(row[column], from, to);
        if (moved !== null) changes[column] = moved;
      }
      if (Object.keys(changes).length === 0) continue;
      if (onlyGone && !(await goneFromStoredPlace(row, changes))) continue;
      if (await writeRebasedRow(row, changes, [{ from, to }])) rewritten += 1;
    }
  }
  return { rows: rewritten };
}

// Top-level entries no walk of a library folder looks into: `__` folders
// (other library folders, the playlist folder) and dot entries (.arr-staging,
// .youtarr_tmp).
const isSkippedTopLevel = (name) => name.startsWith(SUBFOLDER_PREFIX) || name.startsWith('.');

// 'file', 'other', 'absent', or 'unknown' when the check itself failed.
async function pathState(target) {
  try {
    return (await fsPromises.stat(target)).isFile() ? 'file' : 'other';
  } catch (err) {
    return ABSENT_CODES.includes(err.code) ? 'absent' : 'unknown';
  }
}

// Where each of the row's paths would be had its top-level entry moved, or
// null when none of them is in an entry that has a destination.
function repairPlan(row, base, root, destinationOf) {
  const changes = {};
  const checks = [];
  const folderMoves = new Map();
  for (const column of PATH_COLUMNS) {
    const stored = row[column];
    if (typeof stored !== 'string' || !stored.startsWith(childPrefix(base))) continue;
    const topLevel = stored.slice(childPrefix(base).length).split(path.sep)[0];
    if (!topLevel || isSkippedTopLevel(topLevel)) continue;
    const destination = destinationOf(topLevel);
    if (!destination) continue;
    const entry = path.join(base, topLevel);
    const to = insideDownloads(root, destination, 'destination');
    const moved = to + stored.slice(entry.length);
    changes[column] = moved;
    checks.push({ stored, moved });
    folderMoves.set(entry, to);
  }
  if (checks.length === 0) return null;
  return { changes, checks, folderMoves: [...folderMoves].map(([from, to]) => ({ from, to })) };
}

// Every planned path is gone from where it is stored and a file where it
// moved. Any doubt (a failed check) answers no.
async function movedIntact(checks) {
  for (const { stored, moved } of checks) {
    if (await pathState(stored) !== 'absent' || await pathState(moved) !== 'file') return false;
  }
  return true;
}

/**
 * Finish the path updates of a move that stopped between moving a top-level
 * entry and rewriting its rows. For each row stored under `fromRoot` in a
 * top-level entry that is not a `__` folder or a dot entry: when its file is
 * gone and the same relative path is a file under `destinationOf(name)`, the
 * row is rebased there. A file still at its stored place, or gone from both
 * places, leaves the row alone.
 * @param {Object} params
 * @param {string} params.fromRoot - The downloads folder, or a library folder inside it
 * @param {function(string): (string|null|undefined)} params.destinationOf - Top-level entry name -> its new path
 * @param {function(Object, string): void} [params.onRepaired] - Called with each repaired row and the
 *   top-level entry it was in, as it is written
 * @param {boolean} [params.write] - false: only name (onRepaired, count) the rows it would repair
 * @returns {Promise<number>} rows repaired
 */
async function repairMovedRows({ fromRoot, destinationOf, onRepaired = () => {}, write = true }) {
  const root = downloadsRoot();
  const base = path.resolve(fromRoot) === root ? root : insideDownloads(root, fromRoot, 'fromRoot');
  let repaired = 0;
  for await (const rows of rowChunksUnder(base)) {
    for (const row of rows) {
      const plan = repairPlan(row, base, root, destinationOf);
      if (!plan || !(await movedIntact(plan.checks))) continue;
      if (write && !(await writeRebasedRow(row, plan.changes, plan.folderMoves))) continue;
      repaired += 1;
      onRepaired(row, path.basename(plan.folderMoves[0].from));
    }
  }
  if (repaired > 0 && write) {
    logger.info({ fromRoot: base, repaired }, 'Updated the stored paths of videos whose folders had already moved');
  }
  return repaired;
}

module.exports = {
  relocateDirectory,
  rebaseRows,
  repairMovedRows,
  videoIdOf,
};
