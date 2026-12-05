/**
 * What a merge may leave at both ends without keeping a folder from counting
 * as moved (NAS index folders, and what the "effectively empty" checks
 * ignore), and removing a source folder left holding nothing else.
 */

const fs = require('fs');
const path = require('path');
const logger = require('../../logger');
const { isIgnorableEntry } = require('../filesystem/directoryManager');
const { videoIdOf } = require('./relocate');

// Index and thumbnail folders a NAS generates and rebuilds on its own
// (Synology, QNAP). directoryManager's "effectively empty" check does not
// know them.
const NAS_INDEX_FOLDERS = ['@eaDir', '.@__thumb'];

const isNasIndexFolder = (name) => NAS_INDEX_FOLDERS.includes(name);

// Whether a file of the video that is not ignorable is still in the folder
// of a collision. Unsure (the folder cannot be read) answers yes.
async function videoStaysBeside(collision, videoId) {
  let entries;
  try {
    entries = await fs.promises.readdir(path.dirname(collision), { withFileTypes: true });
  } catch {
    return true;
  }
  return entries.some((entry) => entry.isFile() && !isIgnorableEntry(entry.name) && videoIdOf(entry.name) === videoId);
}

// Junk may sit at both ends of a merge and never keeps a folder from counting
// as moved: anything in a NAS index folder (relocate groups a video's files
// per folder, so a refused group there holds NAS files only), and what the
// "effectively empty" checks ignore. Relocate lists one file per refused
// video, so an ignorable one carrying a video id (an AppleDouble ._ sidecar,
// say) stands for the whole video while a real file of it stays beside it.
// Judged below the moved folder.
async function isJunk(collision, source) {
  if (path.relative(source, collision).split(path.sep).some(isNasIndexFolder)) return true;
  const name = path.basename(collision);
  if (!isIgnorableEntry(name)) return false;
  const videoId = videoIdOf(name);
  return !videoId || !(await videoStaysBeside(collision, videoId));
}

async function holdsOnlyJunk(dir) {
  for (const entry of await fs.promises.readdir(dir, { withFileTypes: true })) {
    if (isNasIndexFolder(entry.name)) continue;
    if (entry.isDirectory()) {
      if (!(await holdsOnlyJunk(path.join(dir, entry.name)))) return false;
    } else if (!isIgnorableEntry(entry.name)) {
      return false;
    }
  }
  return true;
}

// Unlink the junk one entry at a time, then remove each folder only if it is
// empty: a file written meanwhile (art a media server saves) stays, and so
// does its folder.
async function clearJunk(dir, inNasIndex = false) {
  for (const entry of await fs.promises.readdir(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name);
    const nasIndex = inNasIndex || isNasIndexFolder(entry.name);
    if (entry.isDirectory()) {
      await clearJunk(entryPath, nasIndex);
    } else if (nasIndex || isIgnorableEntry(entry.name)) {
      await fs.promises.unlink(entryPath).catch((err) => {
        if (err.code !== 'ENOENT') throw err;
      });
    }
  }
  await fs.promises.rmdir(dir);
}

// A source folder the merge left holding junk only would keep the main
// folder listing it, so it goes.
async function removeJunkOnly(dir) {
  try {
    if (await holdsOnlyJunk(dir)) await clearJunk(dir);
  } catch (err) {
    logger.warn({ err, dir }, 'Left a folder the main folder move emptied: it could not be removed, or something new is in it');
  }
}

module.exports = {
  isJunk,
  removeJunkOnly,
};
