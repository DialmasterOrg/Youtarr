/**
 * Push held watch state back to the media servers after a move. Each pending
 * hold's video is looked up on its server by its current path, that user's
 * state of the item is read, and the snapshot (played, or the resume
 * position) is written unless the item already shows as much or more. The
 * hold itself ends only when a later sync sees the state on the item at the
 * new path (watchStatusHolds.applyHolds), so a push the server ignored is
 * simply retried.
 *
 * Servers index moved files on their own schedule, so a push finds no item
 * until the library scan reaches it: the move retries a few times shortly
 * after it finishes, and every watch-status sync retries holds whose last
 * attempt is old enough. Until then the stale item at the old path is what a
 * lookup finds. recordServerPaths stores, before files move, where each
 * server lists each held video; the lookup leaves that item out, so an item
 * matching the new path's file and folder is the new one. A hold without
 * that path falls back to taking an item only when it matches the new path
 * better than the old one.
 */

const { Op } = require('sequelize');
const Video = require('../../models/video');
const WatchStatusHold = require('../../models/watchstatushold');
const configModule = require('../configModule');
const serverRegistry = require('./serverRegistry');
const logger = require('../../logger');
const {
  describeHttpError,
  isServerUnavailableError,
  SERVER_NAMES,
  MediaServerUnavailableError,
} = require('./adapters/baseAdapter');
const { HOLD_STATE, CURRENT_PATH_MIN_SEGMENTS } = require('./watchStatusHolds');
const { isAtLeast, isLaterWatch } = require('./watchStateCompare');
const libraryLocator = require('./libraryLocator');

// A sync retries a hold whose last push did not take at most this often.
const PUSH_RETRY_INTERVAL_MS = 60 * 60 * 1000;
// After a move: pushes while the servers scan the moved files.
const FOLLOW_UP_DELAYS_MS = [60 * 1000, 5 * 60 * 1000, 15 * 60 * 1000];
// Each server's part of recording where it lists the held videos.
const SERVER_PATHS_TIMEOUT_MS = 30 * 1000;
const NOT_INDEXED_MESSAGE = 'The media server has not indexed the moved file yet.';
const NOT_CONFIGURED_MESSAGE = 'This media server is no longer configured.';

let pushInFlight = null;

// A short reason for the hold's last error: an HTTP status or an error code,
// never the request's message (it can name the server's address).
function errorMessage(err) {
  if (err && (err.isAxiosError || err instanceof MediaServerUnavailableError)) {
    const { status, code } = err.isAxiosError ? describeHttpError(err) : err;
    if (status) return `HTTP ${status}`;
    return code ? `Request failed (${code})` : 'Request failed';
  }
  return (err && err.message) || 'Unknown error';
}

// The server itself is down, timing out or answering 5xx, as opposed to an
// error about one item (a 404): its other holds would only wait 30 s each.
function isServerDown(err) {
  return err instanceof MediaServerUnavailableError || isServerUnavailableError(err);
}

// Raw axios errors carry the request config (tokens in headers and params).
function loggable(err) {
  return err && err.isAxiosError ? describeHttpError(err) : err;
}

/**
 * @param {Object} hold
 * @param {string|null} error
 * @param {Date} now
 * @param {Object} [options]
 * @param {Date|null} [options.pushedAt] - When the state was written to the
 *   server (not found already there): the sync reads the server's time stamp
 *   near it as an echo, so it is the time of this write, not of the run
 */
async function recordAttempt(hold, error, now, { pushedAt = null } = {}) {
  await hold.update({
    attempts: hold.attempts + 1,
    last_attempt_at: now,
    last_error: error,
    ...(pushedAt ? { last_pushed_at: pushedAt } : {}),
  });
}

function fromPathOf(hold) {
  return JSON.parse(hold.snapshot).fromPath || null;
}

// The item at the video's new path, or null while the only match is the
// stale item at the old path. With the server's own old path recorded, the
// lookup left that item out, so a match sharing the file and its folder is
// the new item (the file name alone may be another copy). Without it: the
// same item answers for both paths and fits the old one at least as well.
// Two different items mean the new file is indexed, whether or not the old
// one is still listed.
function indexedItemId(matches, newPath, hold) {
  const current = newPath ? matches.get(newPath) : null;
  if (!current || !current.id) return null;
  if (hold.from_server_path) return current.score >= CURRENT_PATH_MIN_SEGMENTS ? current.id : null;
  const fromPath = fromPathOf(hold);
  const previous = fromPath ? matches.get(fromPath) : null;
  if (previous && previous.id === current.id && previous.score >= current.score) return null;
  return current.id;
}

function groupByServer(holds) {
  const byServer = new Map();
  for (const hold of holds) {
    if (!byServer.has(hold.server_type)) byServer.set(hold.server_type, []);
    byServer.get(hold.server_type).push(hold);
  }
  return byServer;
}

async function videoPaths(holds) {
  const videos = await Video.findAll({
    where: { id: [...new Set(holds.map((hold) => hold.video_id))] },
    attributes: ['id', 'filePath'],
    raw: true,
  });
  return new Map(videos.map((video) => [video.id, video.filePath]));
}

async function pushPass({ onlyDue = true, now = new Date() } = {}) {
  const retry = { last_error: { [Op.ne]: null } };
  if (onlyDue) retry.last_attempt_at = { [Op.lt]: new Date(now.getTime() - PUSH_RETRY_INTERVAL_MS) };
  const holds = await WatchStatusHold.findAll({
    where: { state: HOLD_STATE.PENDING, [Op.or]: [{ last_attempt_at: null }, retry] },
  });
  const result = { pushed: 0, notIndexed: 0, failed: 0 };
  if (holds.length === 0) return result;

  const adapters = new Map(serverRegistry.getEnabledAdapters(configModule.getConfig())
    .map((adapter) => [adapter.serverType, adapter]));
  const pathOf = await videoPaths(holds);

  for (const [serverType, serverHolds] of groupByServer(holds)) {
    const adapter = adapters.get(serverType);
    if (!adapter) {
      for (const hold of serverHolds) await recordAttempt(hold, NOT_CONFIGURED_MESSAGE, now);
      result.failed += serverHolds.length;
      continue;
    }
    let matches;
    try {
      const paths = [...new Set(serverHolds
        .flatMap((hold) => [pathOf.get(hold.video_id), hold.from_server_path ? null : fromPathOf(hold)])
        .filter(Boolean))];
      const excludePaths = [...new Set(serverHolds.map((hold) => hold.from_server_path).filter(Boolean))];
      // Only the libraries that hold Youtarr's folders, not every item on the server.
      matches = await adapter.resolveItemMatchesByPaths(paths, {
        libraryIds: await libraryLocator.scopeFor(adapter),
        excludePaths: excludePaths.length > 0 ? excludePaths : null,
      });
    } catch (err) {
      logger.warn({ err: loggable(err), serverType }, 'Could not look up moved files on the media server');
      for (const hold of serverHolds) await recordAttempt(hold, errorMessage(err), now);
      result.failed += serverHolds.length;
      continue;
    }
    // Set once the server is found down: its remaining holds get the same
    // reason without a request, and the pass goes on with the next server.
    let serverDownReason = null;
    for (const hold of serverHolds) {
      if (serverDownReason) {
        await recordAttempt(hold, serverDownReason, now);
        result.failed += 1;
        continue;
      }
      const itemId = indexedItemId(matches, pathOf.get(hold.video_id), hold);
      if (!itemId) {
        await recordAttempt(hold, NOT_INDEXED_MESSAGE, now);
        result.notIndexed += 1;
        continue;
      }
      try {
        const snapshot = JSON.parse(hold.snapshot);
        // Never write over a state at least as watched, or watched since the
        // snapshot (the item was indexed and someone has watched it already).
        // A failed read rejects here: the attempt is recorded and retried.
        const current = await adapter.getWatchState(itemId, hold.server_user_id);
        let pushedAt = null;
        if (!current || !(isAtLeast(current, snapshot) || isLaterWatch(current, snapshot))) {
          await adapter.setWatchState(itemId, hold.server_user_id, snapshot);
          pushedAt = new Date();
        }
        await recordAttempt(hold, null, now, { pushedAt });
        result.pushed += 1;
      } catch (err) {
        const reason = errorMessage(err);
        await recordAttempt(hold, reason, now);
        result.failed += 1;
        if (isServerDown(err)) {
          serverDownReason = reason;
          logger.warn({ err: loggable(err), serverType }, 'Media server stopped answering; its remaining held watch state waits for the next push');
        }
      }
    }
  }
  logger.info({ ...result }, 'Pushed held watch state to the media servers');
  return result;
}

/**
 * Push pending holds' state to their servers, one pass at a time: a call
 * made while a pass runs joins it (same promise, same result) rather than
 * starting a second one, which would write the same holds twice (on Plex a
 * second scrobble raises the view count again).
 *
 * A hold is pushed once; after a successful push it is pushed again only
 * when a sync found the item at the new path without the state
 * (watchStatusHolds.applyHolds records that as its last error). Pushing the
 * snapshot blindly again could undo a watch made in between.
 *
 * @param {Object} [options]
 * @param {boolean} [options.onlyDue=true] - Skip holds attempted within the retry interval
 * @param {Date} [options.now]
 * @returns {Promise<{pushed: number, notIndexed: number, failed: number}>}
 */
function pushPendingHolds(options = {}) {
  if (!pushInFlight) {
    pushInFlight = pushPass(options).finally(() => {
      pushInFlight = null;
    });
  }
  return pushInFlight;
}

// Rejects when the server takes longer than the limit; nothing is written then.
async function withinLimit(adapter, lookup) {
  const serverName = SERVER_NAMES[adapter.serverType] || adapter.serverType;
  let timer;
  const limit = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${serverName} did not answer within ${SERVER_PATHS_TIMEOUT_MS / 1000} seconds`));
    }, SERVER_PATHS_TIMEOUT_MS);
    if (typeof timer.unref === 'function') timer.unref();
  });
  try {
    return await Promise.race([lookup(), limit]);
  } finally {
    clearTimeout(timer);
  }
}

async function recordServerPathsOn(adapter, holds, pathOf) {
  const serverType = adapter.serverType;
  try {
    const paths = [...new Set(holds.map((hold) => pathOf.get(hold.video_id)).filter(Boolean))];
    const matches = await withinLimit(adapter, async () => adapter.resolveItemMatchesByPaths(paths, {
      libraryIds: await libraryLocator.scopeFor(adapter),
    }));
    const holdIdsByPath = new Map();
    for (const hold of holds) {
      const match = matches.get(pathOf.get(hold.video_id));
      // The file name alone may be another copy: the file and its folder at
      // least, and one item alone at that score. With two, the hold keeps the
      // older rule rather than exclude the wrong one later.
      if (!match || !match.path || match.score < CURRENT_PATH_MIN_SEGMENTS || match.tied) continue;
      if (!holdIdsByPath.has(match.path)) holdIdsByPath.set(match.path, []);
      holdIdsByPath.get(match.path).push(hold.id);
    }
    for (const [serverPath, ids] of holdIdsByPath) {
      await WatchStatusHold.update({ from_server_path: serverPath }, { where: { id: ids } });
    }
  } catch (err) {
    logger.warn({ err: loggable(err), serverType }, 'Could not record where the media server lists the videos before a move');
  }
}

/**
 * Before a run's files move: store, on each of its pending holds, the path of
 * the item its server lists for the video now, in the server's own spelling.
 * Each server is limited to 30 seconds; a failure is logged and leaves that
 * server's holds without a path. Never rejects.
 * @param {Object} params
 * @param {number} params.runId
 * @param {number[]} [params.videoIds] - Only these videos' holds (Videos.id): a resumed run must not
 *   record again a video whose files already moved, the server may list it at its new place by now
 * @returns {Promise<void>}
 */
async function recordServerPaths({ runId, videoIds }) {
  try {
    const where = { run_id: runId, state: HOLD_STATE.PENDING };
    if (Array.isArray(videoIds)) {
      if (videoIds.length === 0) return;
      where.video_id = videoIds;
    }
    const holds = await WatchStatusHold.findAll({ where });
    if (holds.length === 0) return;
    const byServer = groupByServer(holds);
    const adapters = serverRegistry.getEnabledAdapters(configModule.getConfig())
      .filter((adapter) => byServer.has(adapter.serverType));
    if (adapters.length === 0) return;
    const pathOf = await videoPaths(holds);
    await Promise.all(adapters.map((adapter) => recordServerPathsOn(adapter, byServer.get(adapter.serverType), pathOf)));
  } catch (err) {
    logger.warn({ err: loggable(err), runId }, 'Could not record where the media servers list the videos before a move');
  }
}

/**
 * Push again a few times after a move while the servers scan the moved
 * files. Timers are unref'd so they never hold the process open.
 *
 * @param {Object} [options]
 * @param {number[]} [options.delaysMs]
 * @param {(fn: Function, ms: number) => Object} [options.schedule]
 */
function scheduleFollowUps({ delaysMs = FOLLOW_UP_DELAYS_MS, schedule = setTimeout } = {}) {
  for (const delay of delaysMs) {
    const timer = schedule(() => {
      pushPendingHolds({ onlyDue: false }).catch((err) => {
        logger.error({ err: loggable(err) }, 'Watch state push after a move failed');
      });
    }, delay);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }
}

module.exports = {
  PUSH_RETRY_INTERVAL_MS,
  FOLLOW_UP_DELAYS_MS,
  pushPendingHolds,
  recordServerPaths,
  scheduleFollowUps
};
