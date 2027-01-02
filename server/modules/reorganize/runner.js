/**
 * Runs moves of downloaded files: a channel switching between Videos and TV
 * show (or to another TV shows folder), a change to a channel's title shows,
 * and the main folder move. One at a
 * time under reorganizeLock, and only while no download job runs or waits,
 * no task that reads or writes downloaded files runs, and the downloads
 * folder looks available.
 *
 * A run: check, take the lock, check again, make sure the destination folder
 * can be written, record the run and (a channel run) save the channel's
 * folder, answer; then in the background hold the watch state, move, finish
 * the files, record the end and release the lock; with the lock released,
 * ask the media servers to scan and schedule the watch state restores. A run
 * a restart interrupted holds the lock from startup and is resumed once
 * nothing else blocks it.
 *
 * The channel parts are in channelRun (a title show move is a channel run
 * with its own save step, titleRun), the main folder parts in mainFolderRun,
 * the progress broadcasts in progressReporter.
 */

const fs = require('fs');
const path = require('path');
const Channel = require('../../models/channel');
const Video = require('../../models/video');
const configModule = require('../configModule');
const logger = require('../../logger');
const watchStatusHolds = require('../mediaServers/watchStatusHolds');
const watchStatusPushBack = require('../mediaServers/watchStatusPushBack');
const {
  checkLibraryAvailable, libraryCheckCoversRows, forgetStoredFilesProbe, LIBRARY_CHECK_REASONS,
} = require('../libraryRootCheck');
const { SCHEDULES } = require('../scheduleConfig');
const { isDownloadJob } = require('../download/jobTypes');
const { buildSubfolderSegment } = require('../filesystem/pathBuilder');
const { HEALTHCHECK_FILE_PREFIX } = require('../filesystem/constants');
const { LAYOUT_TV } = require('../tvShows/constants');
const reorganizeLock = require('./reorganizeLock');
const runStore = require('./runStore');
const { scopeOf } = require('./channelPlan');
const { isInside } = require('./planFiles');
const channelRun = require('./channelRun');
const mainFolderRun = require('./mainFolderRun');
const { repairInterruptedMove } = require('./mainFolderMove');
const titleRun = require('./titleRun');
const { ProgressReporter } = require('./progressReporter');
const { finishServers } = require('./followUp');
const {
  KIND_CHANNEL, KIND_MAIN_FOLDER, KIND_TITLE_SHOWS, KINDS, CHANNEL_KINDS, RUN_STATUS,
} = require('./constants');

const { requestError } = channelRun;
const isChannelKind = (kind) => CHANNEL_KINDS.includes(kind);
// A run plans with the title rows as stored: the saved settings are the plan.
const storedTitlesOf = (channel) => titleRun.titlesOf(channel, { asStored: true });

const REASONS = Object.freeze({
  STARTING: 'starting',
  MOVING: reorganizeLock.REORGANIZE_BLOCK_REASON,
  DOWNLOADS: 'download-running',
  TASK: 'task-running',
  LIBRARY: 'library-unavailable',
  UNWRITABLE: 'destination-unwritable',
});
const MESSAGES = Object.freeze({
  starting: 'Youtarr is still starting. Try again in a moment.',
  moving: reorganizeLock.MOVING_MESSAGE,
  downloads: 'Wait for running and queued downloads to finish, then try again.',
  playlistSync: 'A media server playlist sync is running. Try again in a moment.',
  library: 'The downloads folder looks unavailable right now. Nothing can be moved until it is back.',
  interrupted: 'A restart interrupted this move and Youtarr was still busy when the server came up. Retry to finish it.',
  // Stored in place of an error's own text, which can name container paths.
  stopped: 'The move stopped before it finished. See Youtarr\'s log for the cause, then use Retry.',
  saveFailed: 'Youtarr could not save the channel\'s folder. See Youtarr\'s log.',
  showsSaveFailed: 'Youtarr could not save the shows. See Youtarr\'s log.',
  complete: 'This move is already complete.',
});
// Scheduled tasks that read or write downloaded files or their rows.
const EXCLUSIVE_TASK_IDS = Object.freeze([
  'videoRescanFrequency', 'archiveBackfillFrequency', 'autoRemovalFrequency', 'watchStatusSyncFrequency', 'ytdlpUpdateFrequency',
]);
const FRESH_SYNC_MAX_AGE_MS = 15 * 60 * 1000;
const FRESH_SYNC_TIMEOUT_MS = 2 * 60 * 1000;
const RECOVERY_POLL_MS = 5000;
const RECOVERY_MAX_WAIT_MS = 30 * 60 * 1000;
const LIBRARY_CHECK_TIMEOUT_MS = 10 * 1000;
// Repaired videos a refused Retry keeps on the run's detail (a TEXT column):
// the folders are always kept, and with them the next Retry also scans the
// target's videos (movedByMainFolderMove).
const KEPT_REPAIRED_IDS = 500;
// The healthcheck prefix: the library check never counts such a file as library content.
const WRITE_PROBE_PREFIX = `${HEALTHCHECK_FILE_PREFIX}move-`;

const block = (reason, message) => ({ reason, message });
const taskRunning = (taskId) => `${SCHEDULES[taskId].label} is running. Try again when it finishes.`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// An error written for the user: a refusal with a status below 500.
const isUserFacing = (err) => Boolean(err && err.status && err.status < 500);
const userText = (err, fallback) => (isUserFacing(err) ? err.message : fallback);

function assertChangeShape(change) {
  if (!change || typeof change !== 'object' || Array.isArray(change)) throw requestError('change must be an object', 400);
  if (!KINDS.includes(change.kind)) throw requestError('change.kind must be "channel", "mainFolder" or "titleShows"', 400);
}

const channelJob = (channel, subFolder) => ({
  kind: KIND_CHANNEL,
  scope: channel.channel_id,
  channelId: channel.channel_id,
  label: channelRun.channelNameOf(channel),
  channel,
  subFolder,
  folder: channelRun.destinationFolderOf(subFolder).libraryFolder,
});

const mainFolderJob = (target, tvFolder) => ({
  kind: KIND_MAIN_FOLDER, scope: '', label: runStore.MAIN_FOLDER_LABEL, target, tvFolder, folder: target,
});

// What moves ({ kind, channelId }) cover from the moment they hold the lock:
// every video of each channel, since deletes ask the lock by video id and a
// plan can take minutes; everything for a main folder move.
async function lockScope(moves) {
  if (moves.some((move) => !isChannelKind(move.kind))) return { everything: true };
  const videos = (await Promise.all(moves.map((move) => scopeOf(move.channelId)))).flat();
  return {
    channelIds: moves.map((move) => move.channelId),
    videoIds: videos.map((video) => video.id),
    youtubeIds: videos.map((video) => video.youtubeId),
  };
}

// Create and write the folder a move writes to (removing what the check
// itself created), so a common total failure is caught before anything is saved.
async function assertWritable(libraryFolder) {
  const root = path.resolve(configModule.directoryPath);
  const dir = libraryFolder ? path.join(root, buildSubfolderSegment(libraryFolder)) : root;
  const unwritable = () => {
    const label = libraryFolder ? buildSubfolderSegment(libraryFolder) : runStore.MAIN_FOLDER_LABEL;
    return requestError(`Youtarr cannot write to ${label}. Make sure it belongs to the user and group set by `
      + 'YOUTARR_UID and YOUTARR_GID, then try again.', 409, REASONS.UNWRITABLE);
  };
  // A stored folder name can lead out of the downloads folder; nothing is
  // created or written there.
  if (dir !== root && !isInside(root, dir)) {
    logger.warn({ libraryFolder }, 'A move\'s folder lies outside the downloads folder');
    throw unwritable();
  }
  const probe = path.join(dir, `${WRITE_PROBE_PREFIX}${process.pid}-${Date.now()}`);
  let created = false;
  try {
    created = !(await fs.promises.stat(dir).then(() => true, (err) => {
      if (err.code === 'ENOENT') return false;
      throw err;
    }));
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(probe, '');
    await fs.promises.unlink(probe);
  } catch (err) {
    logger.warn({ err, dir }, 'A move cannot write to the folder it moves videos into');
    throw unwritable();
  } finally {
    if (created) await fs.promises.rmdir(dir).catch(() => {});
  }
}

// A main folder move without a TV shows folder completes without creating one.
function finalStatus(job, { moved, failed, tvFolderCreated }) {
  if (failed > 0) return moved > 0 ? RUN_STATUS.PARTIAL : RUN_STATUS.FAILED;
  if (job.kind === KIND_MAIN_FOLDER && job.tvFolder && tvFolderCreated === false) return RUN_STATUS.PARTIAL;
  return RUN_STATUS.COMPLETED;
}

// What a channel run's retry keeps from the run it continues: where the show
// was, and where the channel moved from and to (left out when not stored).
function carriedDetail(detail) {
  const carried = { showFrom: detail.showFrom || null };
  if (detail.from) carried.from = detail.from;
  if (detail.to) carried.to = detail.to;
  return carried;
}

// What a retry keeps from the run it continues, of either kind: how many
// videos (folders for the main folder) the earlier runs of the move moved,
// and for a main folder move the servers recorded before files first moved
// (recorded again now, they could read moved files as the downloads folder).
function retryDetail(prior) {
  const detail = isChannelKind(prior.kind) ? carriedDetail(prior.detail) : {};
  detail.movedBefore = (prior.moved || 0) + (Number(prior.detail.movedBefore) || 0);
  if (prior.kind === KIND_MAIN_FOLDER && Array.isArray(prior.detail.servers)) detail.servers = prior.detail.servers;
  // The run whose holds of already-moved videos the Retry takes over (mainFolderRun), also when resumed.
  if (prior.kind === KIND_MAIN_FOLDER) detail.retryOf = prior.id;
  return detail;
}

const unique = (values) => [...new Set(values)];

// What a repair before the gate repaired (repairInterruptedMove's rows):
// Videos.id and YouTube ids, and the Videos folders they now sit in.
function repairedOf(rows) {
  return {
    videoIds: rows.map((row) => row.id),
    youtubeIds: rows.map((row) => row.youtubeId),
    libraryFolders: unique(rows.map((row) => row.libraryFolder)),
  };
}

function joinRepaired(a, b) {
  if (!a || !b) return a || b || null;
  return {
    videoIds: unique([...a.videoIds, ...b.videoIds]),
    youtubeIds: unique([...a.youtubeIds, ...b.youtubeIds]),
    libraryFolders: unique([...a.libraryFolders, ...b.libraryFolders]),
  };
}

// What a refused Retry repaired, kept on the run it continues (null for none).
function storedRepaired(row) {
  const stored = runStore.detailOf(row).repairedBefore;
  if (!stored || !Array.isArray(stored.videoIds)) return null;
  return { videoIds: stored.videoIds, youtubeIds: stored.youtubeIds || [], libraryFolders: stored.libraryFolders || [] };
}

// A running row the lock does not name has no move behind it (its end was
// never recorded): Retry treats it like a partial one.
function isUnderway(run) {
  if (run.status !== RUN_STATUS.RUNNING) return false;
  const active = reorganizeLock.getActive();
  return Boolean(active) && active.runId === run.id;
}

function endDetail(job, result) {
  if (job.kind !== KIND_MAIN_FOLDER) return {};
  const detail = {
    tvFolderCreated: Boolean(result.tvFolderCreated),
    tvFolderError: result.tvFolderError || null,
    stays: result.stays || [],
    videos: result.videos || 0,
  };
  // Where this run's part went; the result compares it with the run's totals.
  if (Array.isArray(result.destinations)) {
    detail.destinations = result.destinations;
    detail.looseVideos = result.looseVideos || 0;
  }
  return detail;
}

class ReorganizeRunner {
  constructor() {
    this.deps = null;
    // From guardInterrupted to recover: the runs a restart interrupted and the lock held over them.
    this.interrupted = null;
  }

  /**
   * @param {Object} deps - jobModule, scheduledTaskManager, videosModule, mediaServerSync,
   *   watchStatusSync, channelSettingsModule
   */
  initialize(deps) {
    this.deps = deps;
  }

  /**
   * Why a move cannot start now, or null.
   * @param {Object} [options]
   * @param {boolean} [options.ignoreLock] - Leave out the running move (the caller holds the lock)
   * @param {boolean} [options.ignoreQueued] - Leave out queued downloads (they wait for the lock the caller holds)
   * @param {boolean} [options.ignoreLibrary] - Leave out the downloads folder check (the caller checks it next)
   * @returns {Promise<{reason: string, message: string}|null>}
   */
  async blocker({ ignoreLock = false, ignoreQueued = false, ignoreLibrary = false } = {}) {
    if (!this.deps) return block(REASONS.STARTING, MESSAGES.starting);
    if (!ignoreLock && reorganizeLock.isActive()) return block(REASONS.MOVING, MESSAGES.moving);
    if (this._downloadsBusy(ignoreQueued)) return block(REASONS.DOWNLOADS, MESSAGES.downloads);
    const task = this._runningTask();
    if (task) return block(REASONS.TASK, task);
    if (!ignoreLibrary && await this._libraryUnavailable()) return block(REASONS.LIBRARY, MESSAGES.library);
    return null;
  }

  _downloadsBusy(ignoreQueued) {
    const { jobModule } = this.deps;
    const jobId = jobModule.getInProgressJobId();
    if (jobId) {
      const job = jobModule.getJob(jobId);
      if (!job || isDownloadJob(job.jobType)) return true;
    }
    return !ignoreQueued && jobModule.hasPendingDownloadJobs();
  }

  // What reads or writes downloaded files right now, as the refusal says it.
  _runningTask() {
    const { scheduledTaskManager, videosModule, watchStatusSync, mediaServerSync } = this.deps;
    const taskId = EXCLUSIVE_TASK_IDS.find((id) => scheduledTaskManager.isTaskRunningById(id));
    if (taskId) return taskRunning(taskId);
    if (videosModule.isBackfillRunning()) return taskRunning('videoRescanFrequency');
    if (watchStatusSync.getStatus().running) return taskRunning('watchStatusSyncFrequency');
    if (mediaServerSync.isAnySyncInFlight()) return MESSAGES.playlistSync;
    return null;
  }

  // A failing check blocks only while it covers downloaded videos: an empty
  // new TV shows folder fails it too. A check that cannot answer blocks.
  async _libraryUnavailable() {
    try {
      const check = await mainFolderRun.withinLimit(
        checkLibraryAvailable(configModule.directoryPath, Video), LIBRARY_CHECK_TIMEOUT_MS, 'The downloads folder check'
      );
      if (check.ok) return false;
      return await libraryCheckCoversRows(check, Video, { removed: false });
    } catch (err) {
      logger.warn({ err }, 'Could not check the downloads folder before a move');
      return true;
    }
  }

  // A main folder run stopped between a folder's rename and its rows' rewrite
  // left rows naming the old place, which the check above reads as videos
  // gone (not-found). Under the lock, before that check decides, the run's own
  // first step repairs them. Only after a not-found answer: its file reads came
  // back, and a folder that is empty or unreadable is nothing a repair fixes.
  // { attempted, repaired }: repaired (see repairedOf) when rows may now point
  // at a Videos folder (a repair that threw may have rewritten some), which
  // the run then never holds; null otherwise.
  async _repairMainFolderRows(runId, job) {
    const none = { attempted: false, repaired: null };
    if (job.kind !== KIND_MAIN_FOLDER) return none;
    let check;
    try {
      check = await mainFolderRun.withinLimit(
        checkLibraryAvailable(configModule.directoryPath, Video), LIBRARY_CHECK_TIMEOUT_MS, 'The downloads folder check'
      );
    } catch (err) {
      logger.warn({ err, runId }, 'Could not check the downloads folder before repairing a stopped main folder move');
      return none;
    }
    if (check.ok || check.reason !== LIBRARY_CHECK_REASONS.NOT_FOUND) return none;
    const rows = [];
    try {
      await repairInterruptedMove(job.target, rows);
      return { attempted: true, repaired: rows.length > 0 ? repairedOf(rows) : null };
    } catch (err) {
      logger.warn({ err, runId }, 'Could not repair the stored paths a stopped main folder move left behind');
      return { attempted: true, repaired: repairedOf(rows) };
    } finally {
      // The check caches its answer; it must read the rows the repair rewrote.
      forgetStoredFilesProbe();
    }
  }

  /**
   * What a change would move, without moving anything.
   * @param {Object} change - { kind: 'channel', channelId, layout, folder? }, { kind: 'channel', channelId,
   *   subFolder }, { kind: 'titleShows', channelId, shows, overrides? } or { kind: 'mainFolder', tvFolder?, target? }
   *   (tvFolder absent, null or '' for none)
   * @returns {Promise<Object>} Preview; throws 400, 404 or the title show save's refusal (err.status)
   */
  async preview(change) {
    assertChangeShape(change);
    let preview;
    if (change.kind === KIND_CHANNEL) preview = await channelRun.previewChannel(change, { titlesOf: titleRun.titlesOf });
    else if (change.kind === KIND_TITLE_SHOWS) preview = await titleRun.previewTitleShows(change);
    else preview = await mainFolderRun.previewMainFolder(change);
    return { ...preview, blocked: await this.blocker() };
  }

  /**
   * Start a move. A channel's folder (or its title shows) is saved before this
   * answers; the files move in the background.
   * @param {Object} change - See preview
   * @returns {Promise<{runId: number}>} Throws 400, 404, 409 with `code` (the blocker's reason), or
   *   the refused save's status, message and code
   */
  async start(change) {
    assertChangeShape(change);
    if (change.kind === KIND_CHANNEL) {
      const { channel, subFolder } = await channelRun.resolveChannelChange(change);
      // Where the channel saves today and where it will, as the preview shows them.
      const detail = {
        from: channelRun.destinationFolderOf(channel.sub_folder),
        to: channelRun.destinationFolderOf(subFolder),
      };
      return this._begin(channelJob(channel, subFolder), { save: true, detail });
    }
    if (change.kind === KIND_TITLE_SHOWS) {
      const { channel, rawShows, rawOverrides } = await titleRun.resolveTitleChange(change);
      const folder = channelRun.destinationFolderOf(channel.sub_folder);
      return this._begin(titleRun.titleJob(channel, { rawShows, rawOverrides }), { save: true, detail: { from: folder, to: folder } });
    }
    const { target, tvFolder } = await mainFolderRun.resolveMainFolderChange(change);
    return this._begin(mainFolderJob(target, tvFolder), { save: false, detail: {} });
  }

  /**
   * Run a move of the same kind and scope again, from the saved settings (a
   * main folder move from the target and TV shows folder it stored).
   * @returns {Promise<{runId: number}>} Throws 404, 400 for a move already complete, or 409 with
   *   `code` (a move still running reads `moving-downloads`)
   */
  async retry(runId) {
    const row = await runStore.findRun(runId);
    const prior = runStore.describeRun(row);
    if (!prior) throw requestError('Move not found', 404);
    if (isUnderway(prior)) throw requestError(MESSAGES.moving, 409, REASONS.MOVING);
    if (prior.status === RUN_STATUS.COMPLETED) throw requestError(MESSAGES.complete, 400);
    const job = await this._jobFromRun(prior);
    return this._begin(job, { save: false, detail: retryDetail(prior), repairFrom: job.kind === KIND_MAIN_FOLDER ? row : null });
  }

  async _jobFromRun(run) {
    if (isChannelKind(run.kind)) {
      const channel = await Channel.findOne({ where: { channel_id: run.scope } });
      if (!channel) throw requestError('Channel not found', 404);
      return run.kind === KIND_TITLE_SHOWS ? titleRun.titleJob(channel) : channelJob(channel, channel.sub_folder);
    }
    const { target, tvFolder } = run.detail;
    // A stored null tvFolder is a move without a TV shows folder; a missing one is a broken record.
    const tvFolderKnown = tvFolder === null || (typeof tvFolder === 'string' && tvFolder !== '');
    if (run.kind !== KIND_MAIN_FOLDER || !target || !tvFolderKnown) throw requestError('This move cannot be retried.', 400);
    return mainFolderJob(target, tvFolder);
  }

  _acquire(job, scope) {
    let token;
    try {
      token = reorganizeLock.acquire({ label: job.label, kind: job.kind });
    } catch (err) {
      throw requestError(MESSAGES.moving, 409, REASONS.MOVING);
    }
    reorganizeLock.setScope(token, scope);
    return token;
  }

  // repairFrom: the run a main folder Retry continues (its row). A Retry
  // refused only by the downloads folder check takes the lock and, with no
  // other work running, repairs first; the check after the lock then decides.
  async _begin(job, { save, detail, repairFrom = null }) {
    const blocked = await this.blocker();
    const repair = Boolean(blocked) && blocked.reason === REASONS.LIBRARY && repairFrom !== null;
    if (blocked && !repair) throw requestError(blocked.message, 409, blocked.reason);
    const token = this._acquire(job, await lockScope([job]));
    let run;
    let repaired = null;
    try {
      if (repair) {
        // Work started while the lock was being taken refuses before any row changes.
        const competing = await this.blocker({ ignoreLock: true, ignoreLibrary: true });
        if (competing) throw requestError(competing.message, 409, competing.reason);
        ({ repaired } = await this._repairMainFolderRows(repairFrom.id, job));
      }
      // A job may have started while the lock was being taken.
      const busy = await this.blocker({ ignoreLock: true });
      if (busy) throw requestError(busy.message, 409, busy.reason);
      await assertWritable(job.folder);
      const stored = job.kind === KIND_MAIN_FOLDER ? { target: job.target, tvFolder: job.tvFolder } : {};
      run = await runStore.createRun({ kind: job.kind, scope: job.scope, detail: { label: job.label, ...stored, ...detail } });
      reorganizeLock.setScope(token, { runId: run.id });
    } catch (err) {
      if (repaired) await this._keepRepaired(repairFrom, repaired);
      reorganizeLock.release(token);
      throw err;
    }
    // What this Retry or a refused one repaired: this run's follow-up covers
    // it, so the old run hands it to no later Retry.
    const stored = repairFrom ? storedRepaired(repairFrom) : null;
    const repairedBefore = joinRepaired(stored, repaired);
    if (stored) await this._keepRepaired(repairFrom, null);
    if (save) await this._save(run, token, job);
    logger.info({ runId: run.id, kind: job.kind, scope: job.scope }, 'Started a move of downloaded files');
    // A channel saved into a TV shows folder has its videos classified for
    // its title shows again before the plan (videos downloaded while it rested as Videos).
    const reclassify = save && job.kind === KIND_CHANNEL && channelRun.destinationFolderOf(job.subFolder).layout === LAYOUT_TV;
    const running = reclassify
      ? titleRun.reclassifyAfterSave(job.channelId).then(() => this._execute(run, token, job))
      : this._execute(run, token, job, { repairedBefore });
    running.catch((err) => {
      logger.error({ err, runId: run.id }, 'A move of downloaded files failed');
    });
    return { runId: run.id };
  }

  // Before start answers: a refused save ends the run failed (marked, so it
  // hides no earlier unmoved run), frees the lock and rejects the start with
  // the save's status, message and code. Nothing was switched: no video counts.
  // A title show job saves through its own save; a channel job saves its folder.
  async _save(run, token, job) {
    try {
      if (job.save) {
        await job.save(job);
      } else {
        await channelRun.saveChannelFolder({
          run,
          channel: job.channel,
          subFolder: job.subFolder,
          saveSettings: (subFolder) => this.deps.channelSettingsModule.updateChannelSettings(
            job.channelId, { sub_folder: subFolder }, { reorganizing: true }
          ),
        });
      }
    } catch (err) {
      const savingShows = job.kind === KIND_TITLE_SHOWS;
      logger.warn(
        { err, runId: run.id, channelId: job.channelId },
        savingShows ? 'Could not save the shows of a move' : 'Could not save the channel folder of a move'
      );
      const text = userText(err, savingShows ? MESSAGES.showsSaveFailed : MESSAGES.saveFailed);
      await this._close(run, RUN_STATUS.FAILED, text, { saveRefused: true });
      reorganizeLock.release(token);
      throw Object.assign(requestError(text, err.status || 500, err.code || null), { cause: err });
    }
  }

  // repairedBefore (see repairedOf): rows repaired before the check now point
  // at a Videos folder, so the run never holds them; they count as moved
  // before, like a resumed run's, and the follow-up names them and their folders.
  async _execute(run, token, job, { resumed = false, keepLock = false, repairedBefore = null } = {}) {
    const base = resumed ? (run.moved || 0) : 0;
    const progress = new ProgressReporter(run, job, base);
    progress.start();
    let result;
    let status;
    let error = null;
    try {
      result = isChannelKind(job.kind)
        ? await this._runChannel(run, token, job, progress)
        : await mainFolderRun.runMainFolder({
          run,
          target: job.target,
          tvFolder: job.tvFolder,
          onProgress: (counts) => progress.update(counts),
          holdWatchState: (videoIds) => this._holdWatchState(run.id, videoIds),
        });
      status = finalStatus(job, { ...result, moved: base + result.moved });
    } catch (err) {
      logger.error({ err, runId: run.id }, 'A move of downloaded files stopped');
      const reached = {
        total: progress.counts.total - base,
        moved: progress.counts.moved - base,
        failed: progress.counts.failed,
        failures: [],
        youtubeIds: [],
        libraryFolders: [],
        counted: [],
        planned: false,
        ...err.runProgress,
      };
      // With the whole plan counted, what the run did not reach did not move
      // either; otherwise what is left is counted now, past what it counted.
      const failed = reached.planned
        ? Math.max(reached.failed, reached.total - reached.moved)
        : reached.failed + await this._countLeft(run, job, { counted: reached.counted });
      result = { ...reached, total: reached.moved + failed, failed };
      status = RUN_STATUS.FAILED;
      error = userText(err, MESSAGES.stopped);
    }
    const counts = { total: base + result.total, moved: base + result.moved, failed: result.failed };
    try {
      await runStore.updateProgress(run, counts);
      await runStore.finishRun(run, { status, failures: result.failures, error, detail: endDetail(job, result) });
    } catch (err) {
      logger.error({ err, runId: run.id }, 'Could not record the end of a move');
    } finally {
      // keepLock: recover() hands the lock on to the next interrupted run.
      if (!keepLock) reorganizeLock.release(token);
      progress.stop(status, counts);
    }
    logger.info({ runId: run.id, status, ...counts }, 'Finished a move of downloaded files');
    // Also for videos whose files moved but did not finish, those moved before
    // a stop, and those a resumed run's part before the restart moved.
    const partBefore = base > 0 || Boolean(repairedBefore);
    if (result.youtubeIds.length > 0 || partBefore) {
      const covered = partBefore ? await this._withPartBeforeRestart(run, job, result, repairedBefore) : result;
      await this._finishServers(run, progress, covered);
    }
  }

  // A resumed run never saw the videos its part before the restart moved:
  // the folders the move goes between are scanned, and the playlists of the
  // videos now in them refreshed, as the run would have done. The same for
  // rows repaired before the gate (`repaired`), in whatever folder they joined.
  async _withPartBeforeRestart(run, job, result, repaired = null) {
    const known = repaired ? {
      ...result,
      youtubeIds: unique([...result.youtubeIds, ...repaired.youtubeIds]),
      libraryFolders: unique([...result.libraryFolders, ...repaired.libraryFolders]),
    } : result;
    try {
      const earlier = isChannelKind(job.kind)
        ? await channelRun.movedByChannelMove(run, job.channelId)
        : await mainFolderRun.movedByMainFolderMove(job.target);
      return {
        ...known,
        youtubeIds: unique([...known.youtubeIds, ...earlier.youtubeIds]),
        libraryFolders: unique([...known.libraryFolders, ...earlier.libraryFolders]),
      };
    } catch (err) {
      logger.warn({ err, runId: run.id }, 'Could not read what a move moved before a restart');
      return known;
    }
  }

  // A run that will not go on after a repair (a refused Retry, a closed
  // recovery) keeps what the repair did on its detail, ids bounded (see
  // KEPT_REPAIRED_IDS), for the next Retry's follow-up; null clears it once
  // an accepted Retry took it over.
  async _keepRepaired(row, repaired) {
    const kept = repaired ? joinRepaired(storedRepaired(row), repaired) : null;
    try {
      await runStore.mergeDetail(row, {
        repairedBefore: kept && {
          videoIds: kept.videoIds.slice(0, KEPT_REPAIRED_IDS),
          youtubeIds: kept.youtubeIds.slice(0, KEPT_REPAIRED_IDS),
          libraryFolders: kept.libraryFolders,
        },
      });
    } catch (err) {
      logger.warn({ err, runId: row.id }, 'Could not record what a repair before a move repaired');
    }
  }

  // The videos a run left to move: { videoIds, fromPlan } (fromPlan false
  // when a channel's plan could not be made), for a channel also unmovableIds
  // (see videosLeftToMove); null when they cannot be read.
  // A main folder run's videos whose files verifiably moved are not left.
  async _videosLeft(run, job) {
    try {
      return (job ? job.kind : run.kind) === KIND_MAIN_FOLDER
        ? { videoIds: await mainFolderRun.videosLeftInMainFolder(job ? job.target : null), fromPlan: true }
        : await channelRun.videosLeftToMove(run.scope, { titlesOf: storedTitlesOf });
    } catch (err) {
      logger.warn({ err, runId: run.id }, 'Could not count the videos a move left behind');
      return null;
    }
  }

  // How much a run left to move, in the units its counts use (videos for a
  // channel, leaving out those it already counted; folders and videos saved
  // directly in the downloads folder for the main folder). 1 when it cannot
  // be counted, or when a channel's plan could not be made and nothing seems
  // left, so the run still reads as unmoved and Retry stays reachable.
  async _countLeft(run, job, { counted = [], known = null } = {}) {
    try {
      if ((job ? job.kind : run.kind) === KIND_MAIN_FOLDER) return await mainFolderRun.unitsLeftInMainFolder();
      const left = known || await channelRun.videosLeftToMove(run.scope, { titlesOf: storedTitlesOf });
      const already = new Set(counted);
      const remaining = [...left.videoIds, ...left.unmovableIds].filter((videoId) => !already.has(videoId)).length;
      return remaining === 0 && !left.fromPlan ? 1 : remaining;
    } catch (err) {
      logger.warn({ err, runId: run.id }, 'Could not count what a move left behind');
      return 1;
    }
  }

  _runChannel(run, token, job, progress) {
    return channelRun.runChannel({
      run,
      channel: job.channel,
      onProgress: (counts) => progress.update(counts),
      holdWatchState: (videoIds) => this._holdWatchState(run.id, videoIds),
      coverVideos: (videos) => reorganizeLock.setScope(token, {
        videoIds: videos.map((video) => video.id),
        youtubeIds: videos.map((video) => video.youtubeId),
      }),
      titlesOf: storedTitlesOf,
    });
  }

  async _holdWatchState(runId, videoIds) {
    if (videoIds.length === 0) return;
    await this._refreshWatchState();
    await watchStatusHolds.createHolds({ runId, videoIds });
    // Only these videos: a resumed run's earlier ones already moved.
    await watchStatusPushBack.recordServerPaths({ runId, videoIds });
  }

  // One sync when the last is old, so the holds snapshot current watch state.
  async _refreshWatchState() {
    if ((configModule.getConfig() || {}).watchStatusSyncEnabled === false) return;
    const { watchStatusSync } = this.deps;
    const { lastRun } = watchStatusSync.getStatus();
    const lastAt = lastRun && lastRun.completedAt ? new Date(lastRun.completedAt).getTime() : 0;
    if (Date.now() - lastAt < FRESH_SYNC_MAX_AGE_MS) return;
    let timer;
    try {
      await Promise.race([
        watchStatusSync.syncAll('reorganize'),
        new Promise((resolve) => {
          timer = setTimeout(resolve, FRESH_SYNC_TIMEOUT_MS);
          if (typeof timer.unref === 'function') timer.unref();
        }),
      ]);
    } catch (err) {
      logger.warn({ err }, 'The watch status sync before a move failed; the stored watch state is held');
    } finally {
      clearTimeout(timer);
    }
  }

  // The scans are stored and the final message sent again as soon as the
  // scans were requested, not after the playlist refresh that follows them.
  async _finishServers(run, progress, { youtubeIds, libraryFolders }) {
    let emitted = false;
    const storeScans = async (scans) => {
      try {
        await runStore.mergeDetail(run, { scans });
      } catch (err) {
        logger.warn({ err, runId: run.id }, 'Could not record the scan requests of a move');
      }
      emitted = true;
      // A watching client fetches the run on the final message: once more, now with the scans stored.
      progress.emit();
    };
    try {
      await finishServers({
        youtubeIds,
        libraryFolders,
        onScans: storeScans,
        scheduleRestores: () => watchStatusPushBack.scheduleFollowUps(),
      });
    } catch (err) {
      logger.warn({ err, runId: run.id }, 'Could not finish the media server work after a move');
    } finally {
      if (!emitted) progress.emit();
    }
  }

  /**
   * At startup, before requests are served: read the runs a restart
   * interrupted and hold the lock over them until recover() resumes or closes
   * them, since the file check, a delete or a save in between would act on
   * half-moved files. One read when none was interrupted; never throws.
   */
  async guardInterrupted() {
    try {
      const rows = await runStore.findRunning();
      let token = null;
      if (rows.length > 0) {
        const runs = rows.map((row) => runStore.describeRun(row));
        const scope = await lockScope(runs.map((run) => ({ kind: run.kind, channelId: run.scope })))
          .catch((err) => {
            logger.warn({ err, runIds: runs.map((run) => run.id) },
              'Could not read the videos of the moves a restart interrupted; the lock covers everything until they resume');
            return { everything: true };
          });
        // Free at startup; taken only when a startup read failed and a move started since, and
        // recover() then closes these runs.
        if (!reorganizeLock.isActive()) token = this._acquire(runs[0], { ...scope, runId: runs[0].id });
      }
      this.interrupted = { rows, token };
    } catch (err) {
      logger.error({ err }, 'Could not read the moves a restart interrupted');
    }
  }

  /** Let go of the lock guardInterrupted took when no recover() will follow (the database is unhealthy at listen). */
  releaseGuard() {
    if (this.interrupted && this.interrupted.token) reorganizeLock.release(this.interrupted.token);
    this.interrupted = null;
  }

  /**
   * Resume the runs a restart interrupted, each once nothing else blocks it
   * (read every 5 s); one still blocked after 30 minutes is closed partial.
   * The lock taken by guardInterrupted is held until the last one ends.
   */
  async recover() {
    if (!this.interrupted) await this.guardInterrupted();
    const { rows = [], token = null } = this.interrupted || {};
    this.interrupted = null;
    if (rows.length === 0) return;
    const deadline = Date.now() + RECOVERY_MAX_WAIT_MS;
    try {
      for (const [index, row] of rows.entries()) {
        await this._resume(row, token, deadline, { keepLock: index < rows.length - 1 });
      }
    } finally {
      if (token) reorganizeLock.release(token);
    }
  }

  async _resume(row, token, deadline, { keepLock }) {
    let job;
    try {
      job = await this._jobFromRun(runStore.describeRun(row));
    } catch (err) {
      logger.warn({ err, runId: row.id }, 'A move a restart interrupted cannot be resumed');
      await this._closeUnfinished(row, null, RUN_STATUS.FAILED, userText(err, MESSAGES.stopped));
      return;
    }
    let repair = token ? await this._repairMainFolderRows(row.id, job) : { attempted: false, repaired: null };
    // A share that comes back during the wait reads not-found then: one more try, once.
    const repairOnce = async () => {
      if (repair.attempted) return false;
      repair = await this._repairMainFolderRows(row.id, job);
      return repair.attempted;
    };
    if (!token || !(await this._waitUntilFree(deadline, repairOnce))) {
      logger.warn({ runId: row.id }, 'Youtarr was still busy; the move a restart interrupted was not resumed');
      if (repair.repaired) await this._keepRepaired(row, repair.repaired);
      await this._closeUnfinished(row, job, RUN_STATUS.PARTIAL, MESSAGES.interrupted);
      return;
    }
    reorganizeLock.setScope(token, { runId: row.id, label: job.label });
    logger.info({ runId: row.id }, 'Resuming a move a restart interrupted');
    await this._execute(row, token, job, { resumed: true, keepLock, repairedBefore: repair.repaired });
  }

  // Whether nothing but the lock held since startup blocks a resume before
  // the deadline. Downloads queued meanwhile wait behind that lock.
  // onLibraryBlocked: called while the downloads folder check blocks; true
  // when it repaired, so the check is asked again at once.
  async _waitUntilFree(deadline, onLibraryBlocked = null) {
    for (;;) {
      const blocked = await this.blocker({ ignoreLock: true, ignoreQueued: true });
      if (!blocked) return true;
      if (Date.now() >= deadline) return false;
      if (onLibraryBlocked && blocked.reason === REASONS.LIBRARY && await onLibraryBlocked()) continue;
      await sleep(RECOVERY_POLL_MS);
    }
  }

  async _close(row, status, error, detail = {}) {
    try {
      await runStore.finishRun(row, { status, error, detail });
    } catch (err) {
      logger.error({ err, runId: row.id }, 'Could not record the end of a move');
    }
  }

  // Close a run that will not run (again): end the holds of the videos it
  // left to move, and record how many those are so the run reads as unmoved.
  async _closeUnfinished(row, job, status, error) {
    const left = await this._videosLeft(row, job);
    if (left && left.videoIds.length > 0) {
      try {
        await watchStatusHolds.releaseUnmovedHolds({ runId: row.id, videoIds: left.videoIds });
      } catch (err) {
        logger.warn({ err, runId: row.id }, 'Could not release the watch state holds of videos that did not move');
      }
    }
    const failed = await this._countLeft(row, job, { known: left });
    const counts = { total: (row.moved || 0) + failed, moved: row.moved || 0, failed };
    try {
      await runStore.updateProgress(row, { total: counts.total, failed });
    } catch (err) {
      logger.error({ err, runId: row.id }, 'Could not record what a move left behind');
    }
    await this._close(row, status, error);
    // A dialog open on the run reads its end from the final message, as after every other end.
    const described = runStore.describeRun(row);
    new ProgressReporter(row, job || { kind: described.kind, scope: described.scope, label: described.label }, 0)
      .stop(status, counts);
  }

  /** See mainFolderRun.libraryEdits. */
  async libraryEdits(run) {
    return mainFolderRun.libraryEdits(run);
  }

  async getRun(id) {
    return runStore.describeRun(await runStore.findRun(id));
  }

  async summary() {
    const active = reorganizeLock.getActive();
    const [activeRun, lastMainFolderRun, watchState] = await Promise.all([
      active && active.runId ? this.getRun(active.runId) : null,
      runStore.latestRun(KIND_MAIN_FOLDER, ''),
      watchStatusHolds.restoreProgress(),
    ]);
    return { activeRun, lastMainFolderRun: runStore.describeRun(lastMainFolderRun), watchState };
  }

  async channelState(channelId) {
    const running = reorganizeLock.coversChannel(channelId);
    const active = reorganizeLock.getActive();
    return {
      running,
      runId: running && active ? active.runId : null,
      // A channel move and a title show move of the channel: the latest decides.
      unmoved: await runStore.unmovedFor([...CHANNEL_KINDS], channelId),
    };
  }
}

module.exports = new ReorganizeRunner();
module.exports.ReorganizeRunner = ReorganizeRunner;
module.exports.EXCLUSIVE_TASK_IDS = EXCLUSIVE_TASK_IDS;
