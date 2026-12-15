/**
 * Watch-state holds. When a move changes where a video's files are, the
 * media servers see a new item: unwatched until Youtarr pushes the state
 * back, and until they rescan they still list the old path, which the sync's
 * current-copy rule rejects (resetting the row). A hold snapshots each
 * (video, server, user) row with watch state before the move and, while it
 * is pending, the sync does not downgrade that row.
 *
 * A hold ends (restored) when the server reports state at least equal to the
 * snapshot, or a newer state, for the item at the video's current path. One
 * not restored within 14 days ends (ended) with a log warning.
 *
 * Before files move, watchStatusPushBack.recordServerPaths stores where each
 * server lists the video (from_server_path): afterwards an item matching the
 * new path anywhere else is the moved file, even when the server sees the
 * destination folder under another name.
 *
 * Plex accounts other than the owner come from play history, which a move
 * never resets, so they get no hold.
 *
 * hasHolds() is a cached flag, so a sync on an install that never moved
 * anything reads nothing from watch_status_holds.
 */

const { Op } = require('sequelize');
const WatchStatusHold = require('../../models/watchstatushold');
const VideoWatchStatus = require('../../models/videowatchstatus');
const Video = require('../../models/video');
const logger = require('../../logger');
const { pathSegments, trailingSegmentMatch, samePath } = require('./adapters/baseAdapter');
const { PLEX_OWNER_ACCOUNT_ID } = require('./adapters/plexAdapter');
const { timeOf, isAtLeast, isLaterWatch } = require('./watchStateCompare');

const HOLD_STATE = Object.freeze({
  PENDING: 'pending',
  RESTORED: 'restored',
  ENDED: 'ended',
});
// Holds a sync reads: pending ones protect their row, restored ones keep the
// row's history while the server echoes a push.
const APPLIED_STATES = [HOLD_STATE.PENDING, HOLD_STATE.RESTORED];
const HOLD_TTL_MS = 14 * 24 * 60 * 60 * 1000;
// A server item is at the video's current path when its file and parent
// folder match (the sync's current-copy rule) and it is not the item the
// server listed before the move: until the server rescans, the stale item at
// the old path shares the file name, and often every folder below the
// library folder too.
const CURRENT_PATH_MIN_SEGMENTS = 2;
// A push stamps the server item with the push time as its last-watched time.
// A time this close to a successful push is that echo, not a new watch, so
// Youtarr's row keeps its historical play count and last-watched time.
const PUSH_ECHO_WINDOW_MS = 10 * 60 * 1000;
const NOT_TAKEN_MESSAGE = 'The media server shows less than the held state; the push is repeated.';

let holdsExist = false;

function holdKey(videoId, serverUserId) {
  return `${videoId}:${serverUserId}`;
}

/** Whether any hold may apply to a sync; false until loadHasHolds or createHolds says otherwise. */
function hasHolds() {
  return holdsExist;
}

/**
 * Read once at startup whether any pending or restored hold exists. Never
 * rejects: when the table can't be read, holds are assumed to exist, so a
 * sync reads them rather than lowering a row one protects.
 * @returns {Promise<boolean>}
 */
async function loadHasHolds() {
  try {
    const hold = await WatchStatusHold.findOne({ where: { state: APPLIED_STATES }, attributes: ['id'] });
    holdsExist = Boolean(hold);
  } catch (err) {
    holdsExist = true;
    logger.warn({ err }, 'Could not tell whether watch-state holds exist; the watch status sync applies them');
  }
  return holdsExist;
}

/**
 * Whether a stored watch-status row has state worth protecting.
 * @param {{server_type: string, server_user_id: string, played: boolean, position_ms: number|null}} row
 */
function isHoldable(row) {
  if (row.server_type === 'plex' && String(row.server_user_id) !== PLEX_OWNER_ACCOUNT_ID) return false;
  return Boolean(row.played) || Number(row.position_ms) > 0;
}

/**
 * @param {Object} row - video_watch_status row
 * @param {string|null} [fromPath] - The video's file path before the move
 */
function snapshotOf(row, fromPath = null) {
  return {
    played: Boolean(row.played),
    playCount: row.play_count || 0,
    positionMs: row.position_ms !== null && row.position_ms !== undefined ? Number(row.position_ms) : null,
    percentWatched: row.percent_watched !== null && row.percent_watched !== undefined ? Number(row.percent_watched) : null,
    lastWatchedAt: row.last_watched_at ? new Date(row.last_watched_at).toISOString() : null,
    fromPath: fromPath || null,
  };
}

// The stronger of two snapshots; the earlier hold's origin path is kept,
// since the stale item the servers may still list is the one at that path.
function mergeSnapshots(a, b) {
  const later = (x, y) => {
    if (!x) return y;
    if (!y) return x;
    return timeOf(x) >= timeOf(y) ? x : y;
  };
  const max = (x, y) => (x === null || x === undefined ? y : y === null || y === undefined ? x : Math.max(x, y));
  return {
    played: Boolean(a.played || b.played),
    playCount: max(a.playCount, b.playCount) || 0,
    positionMs: max(a.positionMs, b.positionMs),
    percentWatched: max(a.percentWatched, b.percentWatched),
    lastWatchedAt: later(a.lastWatchedAt, b.lastWatchedAt),
    fromPath: a.fromPath || b.fromPath || null,
  };
}

// When the hold's state was last written to the server, or null. An attempt
// that found the state already there wrote nothing and leaves no echo.
function pushedAt(hold) {
  return hold.last_pushed_at ? timeOf(hold.last_pushed_at) : null;
}

// The entry's last-watched time is the server echoing a push, not a watch.
function isPushEcho(entry, hold) {
  const pushTime = pushedAt(hold);
  const entryTime = timeOf(entry.lastWatchedAt);
  return pushTime !== null && entryTime !== null && Math.abs(entryTime - pushTime) <= PUSH_ECHO_WINDOW_MS;
}

// A push writes played alone (count 1) or a position alone, so a second
// play, or a position over a played snapshot, is a replay inside the window.
// Unverified: Jellyfin and Emby leave PlayCount 1 on "mark played" and raise it on playback.
function showsMoreThanAPush(entry, snapshot) {
  return Number(entry.playCount) > 1 || (Boolean(snapshot.played) && Number(entry.positionMs) > 0);
}

// A real change made after the snapshot: finished, or watched later, the
// server's echo of Youtarr's own push excepted.
function isNewer(entry, snapshot, hold = null) {
  if (entry.played && !snapshot.played) return true;
  if (hold && isPushEcho(entry, hold) && !showsMoreThanAPush(entry, snapshot)) return false;
  return isLaterWatch(entry, snapshot);
}

// A play the entry counts beyond the snapshot, or beyond a push on the item
// it pushed, without a time to date it. Its row's time becomes unknown, which
// auto-removal keeps, rather than the snapshot's older one. At the old path
// the push did not land, so only the snapshot's count is the baseline.
function isUndatedReplay(entry, snapshot, hold, atCurrentPath) {
  if (timeOf(entry.lastWatchedAt) !== null) return false;
  if (pushedAt(hold) !== null && atCurrentPath) return showsMoreThanAPush(entry, snapshot);
  return Number(entry.playCount) > (Number(snapshot.playCount) || 0);
}

// The entry with the row's history: a restored state carries the server's
// count of one and the push time, which must not replace the real ones.
function withHistory(entry, snapshot, undatedReplay = false) {
  return {
    ...entry,
    playCount: Math.max(entry.playCount || 0, snapshot.playCount || 0),
    lastWatchedAt: undatedReplay ? null : snapshot.lastWatchedAt || entry.lastWatchedAt || null,
  };
}

// The entry is the item the server listed for the video before the move.
function isAtServerPathBefore(entry, hold) {
  return Boolean(hold.from_server_path) && samePath(entry.path, hold.from_server_path);
}

// With the server's own path from before the move, any other item matching
// the new path is the moved file. Without it, the item must match the new
// path better than the old one (it fails when the move keeps every folder
// name the server sees).
function isAtCurrentPath(entry, video, hold, snapshot) {
  if (!entry.path || !video.filePath) return false;
  const entrySegments = pathSegments(entry.path);
  const current = trailingSegmentMatch(entrySegments, pathSegments(video.filePath));
  if (current < CURRENT_PATH_MIN_SEGMENTS) return false;
  if (hold.from_server_path) return !isAtServerPathBefore(entry, hold);
  const { fromPath } = snapshot;
  return !fromPath || current > trailingSegmentMatch(entrySegments, pathSegments(fromPath));
}

/**
 * Snapshot the watch state of videos about to move.
 *
 * @param {Object} params
 * @param {number|null} params.runId
 * @param {number[]} params.videoIds - Videos.id values
 * @param {Date} [params.now]
 * @returns {Promise<number>} Holds created or refreshed
 */
async function createHolds({ runId, videoIds, now = new Date() }) {
  if (videoIds.length === 0) return 0;
  const rows = (await VideoWatchStatus.findAll({
    where: { video_id: videoIds, [Op.or]: [{ played: true }, { position_ms: { [Op.gt]: 0 } }] },
    raw: true,
  })).filter(isHoldable);
  if (rows.length === 0) return 0;

  const heldVideoIds = [...new Set(rows.map((row) => row.video_id))];
  const [existing, videos] = await Promise.all([
    WatchStatusHold.findAll({ where: { video_id: heldVideoIds } }),
    Video.findAll({ where: { id: heldVideoIds }, attributes: ['id', 'filePath'], raw: true }),
  ]);
  const existingByKey = new Map(existing.map((hold) => [`${hold.server_type}:${holdKey(hold.video_id, hold.server_user_id)}`, hold]));
  const pathBefore = new Map(videos.map((video) => [video.id, video.filePath]));
  const expiresAt = new Date(now.getTime() + HOLD_TTL_MS);
  holdsExist = true;
  for (const row of rows) {
    const snapshot = snapshotOf(row, pathBefore.get(row.video_id));
    const hold = existingByKey.get(`${row.server_type}:${holdKey(row.video_id, row.server_user_id)}`);
    if (hold) {
      // A hold still pending from an earlier move keeps the stronger state:
      // the row it protected may be all that is left of it. Its push record
      // and server path start over: the files move again, so an earlier push
      // (to the earlier location) says nothing about the new one, and a hold
      // pushed successfully once would otherwise never be pushed again.
      const merged = hold.state === HOLD_STATE.PENDING ? mergeSnapshots(JSON.parse(hold.snapshot), snapshot) : snapshot;
      await hold.update({
        snapshot: JSON.stringify(merged), state: HOLD_STATE.PENDING, run_id: runId,
        expires_at: expiresAt, attempts: 0, last_attempt_at: null, last_pushed_at: null, last_error: null,
        from_server_path: null, unchanged_seen_at: null,
      });
    } else {
      await WatchStatusHold.create({
        video_id: row.video_id,
        server_type: row.server_type,
        server_user_id: String(row.server_user_id),
        run_id: runId,
        snapshot: JSON.stringify(snapshot),
        state: HOLD_STATE.PENDING,
        expires_at: expiresAt,
      });
    }
  }
  return rows.length;
}

/**
 * Filter a sync's matches for one server before they are written: drop
 * downgrades of held rows, end holds the server now reports as restored,
 * ask for another push where a pushed state did not take, note holds whose
 * state the server still shows at the old path, and keep the row's history
 * (play count, last watched) where the server only echoes a push, for
 * restored holds too.
 *
 * `unchanged_seen_at` says the most recent sync of that server still found
 * the item at its old place with its watch state, so every pending hold of
 * the server not seen that way in this call loses it, also when the server
 * listed nothing. Does nothing while hasHolds() is false.
 *
 * @param {string} serverType
 * @param {Array<{video: {id: number, filePath: string}, entry: Object}>} matches
 * @returns {Promise<Array<Object>>} The matches to write
 */
async function applyHolds(serverType, matches) {
  if (!holdsExist) return matches;
  const { kept, unchanged } = await judgeMatches(serverType, matches);
  const clearWhere = { server_type: serverType, state: HOLD_STATE.PENDING, unchanged_seen_at: { [Op.ne]: null } };
  if (unchanged.length > 0) clearWhere.id = { [Op.notIn]: unchanged };
  await WatchStatusHold.update({ unchanged_seen_at: null }, { where: clearWhere });
  return kept;
}

async function judgeMatches(serverType, matches) {
  if (matches.length === 0) return { kept: matches, unchanged: [] };
  const holds = await WatchStatusHold.findAll({
    where: {
      server_type: serverType,
      state: APPLIED_STATES,
      video_id: [...new Set(matches.map(({ video }) => video.id))],
    },
  });
  if (holds.length === 0) return { kept: matches, unchanged: [] };

  const holdsByKey = new Map(holds.map((hold) => [holdKey(hold.video_id, hold.server_user_id), hold]));
  const restored = [];
  const notTaken = [];
  const unchanged = [];
  const kept = [];
  for (const match of matches) {
    const hold = holdsByKey.get(holdKey(match.video.id, String(match.entry.serverUserId)));
    if (!hold) {
      kept.push(match);
      continue;
    }
    const snapshot = JSON.parse(hold.snapshot);
    const { entry } = match;
    const newer = isNewer(entry, snapshot, hold);
    const atCurrentPath = isAtCurrentPath(entry, match.video, hold, snapshot);
    const written = newer ? entry : withHistory(entry, snapshot, isUndatedReplay(entry, snapshot, hold, atCurrentPath));
    if (hold.state === HOLD_STATE.RESTORED) {
      kept.push(written === entry ? match : { ...match, entry: written });
      continue;
    }
    const atLeast = isAtLeast(entry, snapshot);
    if (atCurrentPath && (atLeast || newer)) {
      restored.push(hold.id);
      kept.push(written === entry ? match : { ...match, entry: written });
    } else if (newer || atLeast) {
      // At the server's old path this is the stale item before a scan, or a
      // server that sees no change (the folder mounted where the old one
      // was): the row keeps the state and the hold stays pending.
      if (atLeast && isAtServerPathBefore(entry, hold)) unchanged.push(hold.id);
      kept.push(match);
    } else if (atCurrentPath && hold.attempts > 0 && !hold.last_error) {
      // The item at the new path shows less than the state an attempt found
      // or wrote there: it is pushed again.
      notTaken.push(hold.id);
    }
    // Anything else would lower the protected state: Youtarr keeps its row.
  }
  if (restored.length > 0) {
    await WatchStatusHold.update(
      { state: HOLD_STATE.RESTORED, last_error: null },
      { where: { id: [...new Set(restored)] } }
    );
    logger.info({ serverType, restored: restored.length }, 'Watch state restored on the media server after a move');
  }
  if (notTaken.length > 0) {
    await WatchStatusHold.update({ last_error: NOT_TAKEN_MESSAGE }, { where: { id: [...new Set(notTaken)] } });
  }
  const unchangedIds = [...new Set(unchanged)];
  if (unchangedIds.length > 0) {
    await WatchStatusHold.update({ unchanged_seen_at: new Date() }, { where: { id: unchangedIds } });
  }
  return { kept, unchanged: unchangedIds };
}

/**
 * End the holds a run took for videos it did not move: their files are where
 * the servers already know them, so the servers' state is accurate again.
 * @param {Object} params
 * @param {number} params.runId
 * @param {number[]} params.videoIds - Videos.id values
 * @returns {Promise<number>}
 */
async function releaseUnmovedHolds({ runId, videoIds }) {
  if (videoIds.length === 0) return 0;
  const [count] = await WatchStatusHold.update(
    { state: HOLD_STATE.ENDED },
    { where: { run_id: runId, video_id: videoIds, state: HOLD_STATE.PENDING } }
  );
  return count;
}

/**
 * Give a run the pending holds another run has for the videos `chooseVideos`
 * picks (a main folder Retry takes over those of videos already moved, so its
 * result counts their restores). One read of that run's pending holds; only
 * run_id changes. An ended hold is never brought back: it was ended on
 * purpose or by expiry, and the user may have changed the state since.
 * @param {Object} params
 * @param {number} params.fromRunId - The run that took the holds
 * @param {number} params.runId - The run they now belong to
 * @param {function(number[]): Promise<number[]>} params.chooseVideos - Videos.id values -> those to take over
 * @returns {Promise<number>} Holds taken over
 */
async function takeOverHolds({ fromRunId, runId, chooseVideos }) {
  const holds = await WatchStatusHold.findAll({
    where: { run_id: fromRunId, state: HOLD_STATE.PENDING },
    attributes: ['id', 'video_id'],
    raw: true,
  });
  if (holds.length === 0) return 0;
  const chosen = new Set(await chooseVideos([...new Set(holds.map((hold) => hold.video_id))]));
  const ids = holds.filter((hold) => chosen.has(hold.video_id)).map((hold) => hold.id);
  if (ids.length > 0) await WatchStatusHold.update({ run_id: runId }, { where: { id: ids, state: HOLD_STATE.PENDING } });
  return ids.length;
}

/**
 * End pending holds past their deadline. One warning counts those whose state
 * never reached the moved file; a hold last seen unchanged at the old path
 * had its state on the server all along.
 * @returns {Promise<number>}
 */
async function expireHolds(now = new Date()) {
  const expired = await WatchStatusHold.findAll({
    where: { state: HOLD_STATE.PENDING, expires_at: { [Op.lt]: now } },
    attributes: ['id', 'server_type', 'unchanged_seen_at'],
    raw: true,
  });
  if (expired.length === 0) return 0;
  const [count] = await WatchStatusHold.update(
    { state: HOLD_STATE.ENDED },
    { where: { id: expired.map((hold) => hold.id), state: HOLD_STATE.PENDING } }
  );
  const lost = expired.filter((hold) => !hold.unchanged_seen_at);
  if (lost.length > 0) {
    logger.warn(
      { count: lost.length, serverTypes: [...new Set(lost.map((hold) => hold.server_type))] },
      'Watch state was not restored on the media server within 14 days of a move'
    );
  }
  return count;
}

// A pending hold pushed without an error was read or written on the item at
// the new path: its watch state is back, though only a sync marks it restored.
const countsRestored = (hold) => hold.state === HOLD_STATE.RESTORED || (Number(hold.attempts) > 0 && !hold.last_error);

/**
 * How far each server's restores have come, in videos: one entry per server
 * type with holds, ended ones left out. A video is restored once all its
 * holds on that server are (one per user), and pending while any is.
 * `unchanged` counts pending videos whose pending holds the server was all
 * last seen showing at the old path.
 * @param {Object} [options]
 * @param {number|null} [options.runId] - One run's holds; when null, the
 *   holds of every run that still has a pending hold (the restores in progress)
 * @returns {Promise<Array<{serverType: string, held: number, restored: number, pending: number, unchanged: number}>>}
 */
async function restoreProgress({ runId = null } = {}) {
  const where = { state: APPLIED_STATES };
  if (runId !== null && runId !== undefined) {
    where.run_id = runId;
  } else {
    const pendingRuns = await WatchStatusHold.findAll({
      where: { state: HOLD_STATE.PENDING },
      attributes: ['run_id'],
      group: ['run_id'],
      raw: true,
    });
    const runIds = [...new Set(pendingRuns.map((row) => row.run_id).filter((id) => id !== null && id !== undefined))];
    if (runIds.length === 0) return [];
    where.run_id = runIds;
  }
  const rows = await WatchStatusHold.findAll({
    where,
    attributes: ['video_id', 'server_type', 'state', 'attempts', 'last_error', 'unchanged_seen_at'],
    raw: true,
  });
  // Server type -> video id -> { restored, unchanged }, each true until a hold says otherwise.
  const byServer = new Map();
  for (const row of rows) {
    if (!byServer.has(row.server_type)) byServer.set(row.server_type, new Map());
    const videos = byServer.get(row.server_type);
    const video = videos.get(row.video_id) || { restored: true, unchanged: true };
    if (!countsRestored(row)) {
      video.restored = false;
      if (!row.unchanged_seen_at) video.unchanged = false;
    }
    videos.set(row.video_id, video);
  }
  return [...byServer.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([serverType, videos]) => {
      const pending = [...videos.values()].filter((video) => !video.restored);
      return {
        serverType,
        held: videos.size,
        restored: videos.size - pending.length,
        pending: pending.length,
        unchanged: pending.filter((video) => video.unchanged).length,
      };
    });
}

module.exports = {
  HOLD_STATE,
  HOLD_TTL_MS,
  CURRENT_PATH_MIN_SEGMENTS,
  samePath,
  hasHolds,
  loadHasHolds,
  isHoldable,
  snapshotOf,
  mergeSnapshots,
  isAtLeast,
  isNewer,
  createHolds,
  applyHolds,
  releaseUnmovedHolds,
  takeOverHolds,
  expireHolds,
  restoreProgress
};
