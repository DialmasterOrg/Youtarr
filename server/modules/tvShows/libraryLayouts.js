const logger = require('../../logger');
const Subfolder = require('../../models/subfolder');
const { LAYOUT_VIDEOS, LAYOUT_TV, folderKey } = require('./constants');

const LOAD_RETRY_MS = 15000;
const MAX_LOAD_ATTEMPTS = 3;

// folderKey -> { name, layout }. Filled at startup and kept current by
// noteFolder/forgetFolder so callers can read it synchronously.
const cache = new Map();
let retryTimer = null;
// Bumped by noteFolder/forgetFolder, so a load can tell that a create or
// delete landed while its query was in flight and its rows may predate it.
let changeCount = 0;

function cancelRetry() {
  if (!retryTimer) return;
  clearTimeout(retryTimer);
  retryTimer = null;
}

// The server starts in degraded mode while the database is down and
// reconnects without a restart, so a failed load keeps retrying until one
// succeeds instead of leaving every folder rule off until the next restart.
function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    // load() never rejects: a failure schedules the next retry.
    load();
  }, LOAD_RETRY_MS);
  retryTimer.unref();
}

async function load() {
  try {
    for (let attempt = 1; attempt <= MAX_LOAD_ATTEMPTS; attempt += 1) {
      const changesBefore = changeCount;
      const rows = await Subfolder.findAll({ attributes: ['name', 'layout'] });
      if (changeCount !== changesBefore) continue;
      cache.clear();
      for (const row of rows) {
        cache.set(folderKey(row.name), { name: row.name, layout: row.layout });
      }
      cancelRetry();
      return true;
    }
    // The cache keeps what create and delete noted meanwhile.
    logger.warn(
      { attempts: MAX_LOAD_ATTEMPTS, retryInMs: LOAD_RETRY_MS },
      'Subfolder layouts changed during every load attempt; trying again later'
    );
    scheduleRetry();
    return false;
  } catch (err) {
    // The cache is left as it is: a failed retry must not drop folders that
    // create noted since the last failure.
    logger.warn(
      { err, retryInMs: LOAD_RETRY_MS },
      'Could not load subfolder layouts; folders not known yet read as videos'
    );
    scheduleRetry();
    return false;
  }
}

function layoutOf(name) {
  const key = folderKey(name);
  if (!key) return LAYOUT_VIDEOS;
  const entry = cache.get(key);
  return entry && entry.layout === LAYOUT_TV ? LAYOUT_TV : LAYOUT_VIDEOS;
}

function isTvFolder(name) {
  return layoutOf(name) === LAYOUT_TV;
}

function tvFolderName(name) {
  const entry = cache.get(folderKey(name));
  return entry && entry.layout === LAYOUT_TV ? entry.name : null;
}

function tvFolderNames() {
  return [...cache.values()]
    .filter((entry) => entry.layout === LAYOUT_TV)
    .map((entry) => entry.name)
    .sort();
}

function hasTvFolders() {
  return tvFolderNames().length > 0;
}

function noteFolder(name, layout) {
  const key = folderKey(name);
  if (!key) return;
  changeCount += 1;
  cache.set(key, { name, layout });
}

function forgetFolder(name) {
  changeCount += 1;
  cache.delete(folderKey(name));
}

function reset() {
  cancelRetry();
  cache.clear();
}

module.exports = {
  load,
  layoutOf,
  isTvFolder,
  tvFolderName,
  tvFolderNames,
  hasTvFolders,
  noteFolder,
  forgetFolder,
  reset,
};
