const os = require('os');
const { normalizeUrlToVideoId } = require('./youtubeUrlParser');
const configModule = require('./configModule');
const jobModule = require('./jobModule');
const plexModule = require('./plexModule');
const libraryRefresh = require('./mediaServers/libraryRefresh');
const DownloadExecutor = require('./download/downloadExecutor');
const YtdlpCommandBuilder = require('./download/ytdlpCommandBuilder');
const tempPathManager = require('./download/tempPathManager');
const downloadSettingsResolver = require('./download/downloadSettingsResolver');
const channelFolders = require('./tvShows/channelFolders');
const libraryLayouts = require('./tvShows/libraryLayouts');
const { isMp3Format } = require('./tvShows/constants');
const { coerceAudioFormat } = require('./tvShows/routing');
const videoOwner = require('./videoOwner');
const episodeConflicts = require('./tvShows/episodeConflicts');
const {
  MANUAL_DOWNLOAD_LABEL, EXTERNAL_REQUEST_JOB_LABEL, playlistJobLabel, playlistRetryJobLabel, autoRetryJobLabel,
  isArrBridgeJob,
} = require('./download/jobTypes');
const MessageEmitter = require('./messageEmitter');
const ChannelVideo = require('../models/channelvideo');
const logger = require('../logger');
const playlistDownloadModule = require('./playlistDownloadModule');
const storageGuard = require('./storageGuard');
const membersAccess = require('./membersAccess');
const { buildWatchUrl } = require('./constants/youtube');

const DEFAULT_FILES_TO_DOWNLOAD = 5;
// Statuses that end a grouped channel download before its remaining groups run.
const GROUP_STOP_STATUSES = new Set(['Error', 'Terminated', 'Killed']);

/**
 * Why a grouped channel download stopped at a group. Error carries its reason
 * in output (bot detection, unwritable output directory); a termination in
 * notes (e.g. "User requested termination").
 */
function describeGroupStop(group, job) {
  const reason = job.status === 'Error' ? job.output : (job.notes || job.output);
  return { group, status: job.status, reason: reason || null };
}

// Why a channel download could not start, for job output and run summaries.
// A full disk surfaces as a bare "ENOSPC: no space left on device, write"
// from the channel list written to the system temp folder. No trailing
// period: callers put this inside a longer sentence.
function describeStartError(err) {
  if (err && err.code === 'ENOSPC') {
    return `Out of disk space in the temporary folder (${os.tmpdir()}); free up space and try again`;
  }
  return err.message;
}

// The shape run summaries and notifications receive.
function toStoppedGroup(stopped) {
  return { group: stopped.group, reason: stopped.reason, terminated: stopped.status === 'Terminated' };
}

// Whether resolved groups keep show-only channels to their title shows (a
// group with show filters, or show-only channels left out of the run), which
// the single unfiltered channel job would undo.
function limitsShowOnlyChannels(groups) {
  if (!groups) return false;
  if (groups.channelsLeftOut && groups.channelsLeftOut.length > 0) return true;
  return groups.some((group) => Boolean(group.filterConfig && group.filterConfig.showFilters));
}

class DownloadModule {
  constructor() {
    this.config = configModule.getConfig(); // Get the initial configuration
    this.downloadExecutor = new DownloadExecutor({
      enqueueAutoRetry: (payload) => this.enqueueAutoRetryJob(payload),
    });
    configModule.on('change', this.handleConfigChange.bind(this)); // Listen for configuration changes

    // Clean temp directory on startup if temp downloads are enabled
    this.initializeTempDirectory();
  }

  async initializeTempDirectory() {
    try {
      await tempPathManager.cleanTempDirectory();
    } catch (error) {
      logger.error({ err: error }, 'Error cleaning temp directory on startup');
      // Don't fail initialization, just log the error
    }
  }

  handleConfigChange(newConfig) {
    this.config = newConfig; // Update the configuration
  }

  /**
   * Safely read a property from job payloads (handles queued jobs where data is nested)
   * @param {Object} jobData - job payload (direct invocation or queued job)
   * @param {string} key - property name to resolve
   * @returns {*|undefined} resolved value if found
   */
  getJobDataValue(jobData, key) {
    if (!jobData) {
      return undefined;
    }

    if (Object.prototype.hasOwnProperty.call(jobData, key)) {
      return jobData[key];
    }

    if (jobData.data && Object.prototype.hasOwnProperty.call(jobData.data, key)) {
      return jobData.data[key];
    }

    return undefined;
  }

  // An External API request, or an auto-retry of one.
  isExternalRequestJob(jobData, jobType) {
    return jobType === EXTERNAL_REQUEST_JOB_LABEL || this.getJobDataValue(jobData, 'externalRequest') === true;
  }

  /**
   * Set a property on both the job wrapper and nested data (if present)
   * @param {Object} jobData - job payload (direct invocation or queued job)
   * @param {string} key - property name to set
   * @param {*} value - value to assign
   */
  setJobDataValue(jobData, key, value) {
    if (!jobData) {
      return;
    }

    jobData[key] = value;

    if (jobData.data) {
      jobData.data[key] = value;
    }
  }

  /**
   * Resolve override settings from job payloads
   * @param {Object} jobData - job payload (direct invocation or queued job)
   * @returns {Object} override settings or empty object
   */
  getOverrideSettings(jobData) {
    const direct = this.getJobDataValue(jobData, 'overrideSettings');
    return direct && typeof direct === 'object' ? direct : {};
  }

  /**
   * Associate a freshly-created job with its download run (if any) so the run
   * can aggregate a single summary across all its jobs. No-op when the job is
   * not part of a run (e.g. a standalone manual download).
   * @param {Object} jobData - job payload that may carry a runId
   * @param {string} jobId - id returned from jobModule.addOrUpdateJob
   */
  registerJobWithRun(jobData, jobId) {
    const runId = this.getJobDataValue(jobData, 'runId');
    if (!runId || !jobId) return;
    const downloadRunTracker = require('./download/downloadRunTracker');
    downloadRunTracker.registerJob(runId, jobId);
  }

  /**
   * Enqueue a follow-up URL-list job for videos with retryable download
   * failures. Owning channels are resolved so channel-tier settings (quality,
   * audio format, subfolder routing) apply on the retry; the source job's
   * overrideSettings carry dialog-picked options through for manual and
   * playlist downloads.
   * @param {Object} params
   * @param {Array<{youtubeId: string, url: string}>} params.retryVideos
   * @param {number} params.autoRetryAttempt - attempt number stamped on the retry job
   * @param {string|null} params.runId - active run to fold the retry outcome into
   * @param {Object} params.sourceJobData - the failing job's data payload
   */
  async enqueueAutoRetryJob({ retryVideos, autoRetryAttempt, runId, sourceJobData = {} }) {
    if (!Array.isArray(retryVideos) || retryVideos.length === 0) return {};

    // Keep normal transient-403 retries authenticated, while videos that
    // specifically failed with cookie-induced "Video unavailable" are retried
    // anonymously. Never mix the two modes in one yt-dlp invocation.
    const anonymousVideos = retryVideos.filter(
      (video) => video && video.anonymousRetry === true
    );
    const authenticatedVideos = retryVideos.filter(
      (video) => !video || video.anonymousRetry !== true
    );

    if (anonymousVideos.length > 0 && authenticatedVideos.length > 0) {
      const links = {};
      let lastError;
      for (const videos of [authenticatedVideos, anonymousVideos]) {
        try {
          Object.assign(links, await this.enqueueAutoRetryJob({
            retryVideos: videos, autoRetryAttempt, runId, sourceJobData,
          }));
        } catch (err) {
          lastError = err;
          logger.error({ err }, 'Failed to enqueue one auto-retry group');
        }
      }
      // Preserve the successful group's handoff even if the other failed.
      if (Object.keys(links).length === 0 && lastError) throw lastError;
      return links;
    }

    const ownerChannelMap = { ...(this.getJobDataValue(sourceJobData, 'ownerChannelMap') || {}) };
    const unmappedIds = retryVideos
      .map((video) => video.youtubeId)
      .filter((id) => id && !ownerChannelMap[id]);
    if (unmappedIds.length > 0) {
      try {
        const rows = await ChannelVideo.findAll({
          where: { youtube_id: unmappedIds },
          attributes: ['youtube_id', 'channel_id'],
        });
        for (const row of rows) {
          if (row.channel_id) ownerChannelMap[row.youtube_id] = row.channel_id;
        }
      } catch (err) {
        logger.warn({ err }, 'Could not resolve owning channels for auto-retry; falling back to global settings');
      }
    }

    // A single owning channel lets doSpecificDownloads resolve channel-tier
    // quality/audio/skip-video-folder; with mixed channels those fall back to
    // the copied override or global settings (subfolder routing still resolves
    // per video via ownerChannelMap in post-processing).
    const mappedChannelIds = new Set(
      retryVideos.map((video) => ownerChannelMap[video.youtubeId]).filter(Boolean)
    );
    const channelId = this.getJobDataValue(sourceJobData, 'channelId')
      || (mappedChannelIds.size === 1 ? [...mappedChannelIds][0] : null);
    const effectiveQuality = this.getJobDataValue(sourceJobData, 'effectiveQuality') || null;

    const anonymousRetry = retryVideos.every(
      (video) => video && video.anonymousRetry === true
    );

    const sourceLabel = this.getJobDataValue(sourceJobData, 'jobLabel');
    const body = {
      urls: retryVideos.map((video) => video.url),
      overrideSettings: { ...this.getOverrideSettings(sourceJobData) },
      jobLabel: autoRetryJobLabel(retryVideos.length, {
        anonymous: anonymousRetry, arrBridge: isArrBridgeJob(sourceLabel),
      }),
      autoRetryAttempt,
      anonymousRetry,
    };
    if (Object.keys(ownerChannelMap).length > 0) body.ownerChannelMap = ownerChannelMap;
    if (channelId) body.channelId = channelId;
    if (effectiveQuality) body.effectiveQuality = effectiveQuality;
    if (runId) body.runId = runId;
    if (this.getJobDataValue(sourceJobData, 'structurePerVideo')) body.structurePerVideo = true;
    // The retry's label no longer names the External API, so the flag carries it.
    if (this.isExternalRequestJob(sourceJobData, sourceLabel)) body.externalRequest = true;
    // A repeat try of a blocked Sonarr/Radarr grab stays quiet through its retries.
    if (this.getJobDataValue(sourceJobData, 'quietBlockedFailure') === true) body.quietBlockedFailure = true;

    logger.info(
      { videoCount: retryVideos.length, autoRetryAttempt, channelId, runId },
      'Enqueueing auto-retry job for retryable download failures'
    );
    const admission = await this.doSpecificDownloads({ body }, false, { includeJobId: true });
    if (!admission?.jobId) return {};
    return Object.fromEntries(admission.acceptedIds.map((id) => [id, admission.jobId]));
  }

  async doChannelDownloads(jobData = {}, isNextJob = false) {
    // New requests are refused while storage limits pause downloads; a held
    // job being started from the queue (isNextJob) was admitted earlier.
    if (!isNextJob && !jobData?.id) {
      await storageGuard.assertDownloadsAllowed();
    }

    const overrideSettings = this.getOverrideSettings(jobData);
    const overrideResolution = overrideSettings.resolution || null;
    const channelDownloadGrouper = require('./channelDownloadGrouper');

    // Fresh invocations (cron tick / manual "run now") skip gracefully when no
    // enabled channel has any auto-download tab: creating a job that can only
    // fail pollutes Download History and logs a misleading ERROR every cycle
    // on playlist-only setups. Queued jobs (isNextJob / jobData.id set)
    // keep the existing create-then-fail path so startNextJob never loops on a
    // Pending job whose action returned without touching it.
    if (!isNextJob && !jobData?.id) {
      try {
        const channelModule = require('./channelModule');
        const channelUrls = await channelModule.getEnabledChannelDownloadUrls();
        if (channelUrls.length === 0) {
          logger.info('No enabled channels with enabled tabs; skipping channel downloads');
          return;
        }
      } catch (err) {
        logger.warn({ err }, 'Channel URL pre-check failed; continuing with normal job creation');
      }
    }

    let groups = null;
    try {
      groups = await channelDownloadGrouper.generateDownloadGroups(overrideResolution);

      // Show-only channels the grouper left out (their show filters could not
      // be read) are kept out only by the grouped path: the single job below
      // downloads every enabled channel. With no group left it ends at once.
      if (groups && groups.channelsLeftOut && groups.channelsLeftOut.length > 0) {
        return await this.doGroupedChannelDownloads(jobData, groups, isNextJob);
      }

      if (!groups || groups.length === 0) {
        // No enabled channels or failed to resolve groups - fall back to single job behavior
        return await this.doSingleChannelDownloadJob(jobData, isNextJob);
      }

      const effectiveGlobalQuality =
        overrideResolution || configModule.config.preferredResolution || '1080';

      // We need grouping when:
      // - Multiple distinct groups exist (different quality or subfolders or filters)
      // - Any group has a custom subfolder
      // - Any group has a quality that differs from the effective global quality
      // - Any group has download filters (duration or title regex)
      const needsGrouping =
        groups.length > 1 ||
        groups.some((g) => g.subFolder !== null) ||
        groups.some((g) => g.quality !== effectiveGlobalQuality) ||
        groups.some((g) => g.filterConfig && g.filterConfig.hasGroupingCriteria && g.filterConfig.hasGroupingCriteria());

      if (needsGrouping) {
        logger.info({ groupCount: groups.length }, 'Using grouped downloads with resolved settings');
        return await this.doGroupedChannelDownloads(jobData, groups, isNextJob);
      }

      // Single group with uniform settings – reuse the existing single-job flow but
      // ensure we pass along the resolved quality so overrides are respected.
      const singleGroup = groups[0];
      const jobDataWithQuality = {
        ...jobData,
        effectiveQuality: singleGroup?.quality || effectiveGlobalQuality,
      };
      this.setJobDataValue(jobDataWithQuality, 'effectiveQuality', jobDataWithQuality.effectiveQuality);

      return await this.doSingleChannelDownloadJob(jobDataWithQuality, isNextJob);
    } catch (err) {
      // The single job downloads every enabled channel unfiltered, so it never
      // stands in for groups that limit show-only channels: the caller ends
      // the run and logs the error.
      if (limitsShowOnlyChannels(groups)) {
        logger.warn({ channelsLeftOut: groups.channelsLeftOut || [] }, 'Grouped channel download failed; not falling back to the unfiltered single job');
        throw err;
      }
      console.error('Error generating channel download groups, falling back to single job:', err);
      return await this.doSingleChannelDownloadJob(jobData, isNextJob);
    }
  }

  /**
   * Trigger channel downloads, then enqueue auto-download for every enabled
   * playlist so playlist downloads always queue behind channel downloads.
   * Ungrouped channel downloads return after spawning yt-dlp (not on completion),
   * so the playlist YouTube refresh can overlap an active channel download; the
   * job queue still serializes the actual downloads. Manual override settings
   * (resolution, videoCount, allowRedownload) carry through to playlists too.
   * @param {Object} jobData - optional override settings payload
   * @returns {Promise<void>}
   */
  async doChannelAndPlaylistDownloads(jobData = {}) {
    await storageGuard.assertDownloadsAllowed();
    const downloadRunTracker = require('./download/downloadRunTracker');
    const runId = downloadRunTracker.startRun({ sweep: true });
    this.setJobDataValue(jobData, 'runId', runId);

    // Playlist failures must not undo the channel jobs already queued, so they
    // are reported to the caller rather than thrown: playlistError for a sweep
    // that died outright, playlistsFailed for playlists the sweep skipped over,
    // playlistsPausedReason when a storage pause stopped the sweep.
    let playlistError = null;
    let playlistsPausedReason = null;
    let playlistsFailed = 0;
    let playlistsChecked = 0;
    try {
      await this.doChannelDownloads(jobData);
      try {
        const playlistModule = require('./playlistModule');
        const overrideSettings = this.getOverrideSettings(jobData);
        const sweep = await playlistModule.playlistAutoDownload(overrideSettings, runId);
        playlistsFailed = (sweep && sweep.failed) || 0;
        playlistsChecked = (sweep && sweep.playlists) || 0;
        playlistsPausedReason = (sweep && sweep.pausedReason) || null;
      } catch (err) {
        logger.error({ err }, 'playlistAutoDownload failed after channel downloads');
        playlistError = err.message || 'Unknown error';
      }
    } finally {
      // Seal once every job is enqueued so the run can emit one aggregated
      // summary as soon as its last job finishes.
      downloadRunTracker.seal(runId);
    }
    return { playlistError, playlistsFailed, playlistsChecked, playlistsPausedReason };
  }

  async doSingleChannelDownloadJob(jobData = {}, isNextJob = false) {
    const jobType = 'Channel Downloads';
    logger.info('Running channel downloads job');

    const jobId = await jobModule.addOrUpdateJob(
      {
        jobType: jobType,
        status: '',
        output: '',
        id: jobData.id ? jobData.id : '',
        data: jobData,
        action: this.doChannelDownloads.bind(this),
      },
      isNextJob
    );

    // No id means another caller already started this queued job.
    if (!jobId) return;
    this.registerJobWithRun(jobData, jobId);

    if (jobModule.getJob(jobId).status === 'In Progress') {
      let tempChannelsFile = null;
      try {
        // Generate temporary channels file from database
        const channelModule = require('./channelModule');
        tempChannelsFile = await channelModule.generateChannelsFile();

        // Use override settings if provided, otherwise use defaults
        const overrideSettings = this.getOverrideSettings(jobData);
        const resolution =
          this.getJobDataValue(jobData, 'effectiveQuality') ||
          overrideSettings.resolution ||
          configModule.config.preferredResolution ||
          '1080';
        const videoCount = overrideSettings.videoCount || configModule.config.channelFilesToDownload;
        const allowRedownload = !!overrideSettings.allowRedownload;

        const membersFilter = await membersAccess.buildDownloadFilter({ cookiesEnabled: Boolean(configModule.getCookiesPath()) });
        const args = YtdlpCommandBuilder.getBaseCommandArgs(resolution, allowRedownload, null, null, null, false, { membersFilter });
        args.push('-a', tempChannelsFile);
        args.push('--playlist-end', String(videoCount));

        // Store temp file path for cleanup later
        this.downloadExecutor.tempChannelsFile = tempChannelsFile;

        this.downloadExecutor.doDownload(args, jobId, jobType);
      } catch (err) {
        logger.error({ err }, 'Error in channel downloads');
        if (tempChannelsFile) {
          // Clean up temp file on error
          const fs = require('fs').promises;
          try {
            await fs.unlink(tempChannelsFile);
          } catch (unlinkErr) {
            // Ignore cleanup errors
          }
        }
        const reason = describeStartError(err);
        await jobModule.updateJob(jobId, {
          status: 'Failed',
          output: `Error: ${reason}`,
        });
        // yt-dlp never started, so no finalizer will report this job or start
        // the next one: report the failure to its run so the sweep can finish,
        // then let the queue move on instead of stalling behind this job.
        const downloadRunTracker = require('./download/downloadRunTracker');
        const runId = this.getJobDataValue(jobData, 'runId');
        if (downloadRunTracker.isActive(runId)) {
          downloadRunTracker.recordJobResult(runId, jobId, {
            jobType,
            jobIssue: { status: 'Failed', reason, byUser: false },
          });
        }
        await jobModule.startNextJob();
      }
    }
  }

  async doGroupedChannelDownloads(jobData, groups, isNextJob = false) {
    logger.info({ groupCount: groups.length }, 'Processing channel download groups in a single job');

    // Create ONE job for all groups
    const jobType = `Channel Downloads - ${groups.length} group(s)`;
    const jobId = await jobModule.addOrUpdateJob(
      {
        jobType: jobType,
        status: '',
        output: '',
        id: jobData.id || '',
        data: { ...jobData, groups, totalGroups: groups.length },
        action: this.doChannelDownloads.bind(this),
      },
      isNextJob
    );

    if (!jobId) {
      logger.warn({ jobType }, 'Failed to create grouped channel download job');
      return;
    }

    this.registerJobWithRun(jobData, jobId);

    const job = jobModule.getJob(jobId);
    if (!job || job.status !== 'In Progress') {
      logger.warn({ jobId, status: job?.status }, 'Job not in progress, skipping group downloads');
      return;
    }

    // Process each group sequentially. A group that ends in Error, or a
    // termination, stops the run; the wrap-up below keeps that status, still
    // reports the earlier groups, and starts the next queued job.
    let stopped = null; // { group, status, reason }
    // Groups whose yt-dlp crashed or was killed. The rest still run.
    const unfinished = [];
    let exitsSeen = 0;
    for (let i = 0; i < groups.length; i++) {
      const group = groups[i];
      const groupDesc = `Group ${i + 1}/${groups.length} (${group.quality}p${group.subFolder ? `, ${group.subFolder}` : ''})`;
      const groupJobType = `Channel Downloads - ${groupDesc}`;

      // A termination that landed between groups
      const currentJob = jobModule.getJob(jobId);
      if (!currentJob) {
        logger.warn({ jobId }, 'Grouped download job disappeared, stopping group processing');
        return;
      }
      if (GROUP_STOP_STATUSES.has(currentJob.status)) {
        stopped = describeGroupStop(groupDesc, currentJob);
        break;
      }

      logger.info({ groupJobType, channelCount: group.channels.length }, 'Processing download group');

      // Update job type to show current group
      await jobModule.updateJob(jobId, {
        jobType: groupJobType,
      });

      try {
        // Execute this group's download (without starting next job)
        await this.executeGroupDownload(group, jobId, groupJobType, jobData, true);
        logger.info({ groupJobType }, 'Completed download group');
      } catch (err) {
        logger.error({ err, group: groupDesc }, 'Error processing download group');
        const reason = describeStartError(err);
        await jobModule.updateJob(jobId, {
          status: 'Error',
          output: `Error in ${groupDesc}: ${reason}`,
        });
        stopped = { group: groupDesc, status: 'Error', reason };
        break;
      }

      // An intermediate group never gets Error from ordinary video failures:
      // the finalizer saves a non-zero yt-dlp exit without a status while more
      // groups remain. Error here comes only from systemic paths (bot
      // detection, unwritable output directory, yt-dlp failing to start, a
      // crashed finalizer), which later groups would hit the same way.
      // Terminated means the user or a timeout stopped this group.
      const afterGroup = jobModule.getJob(jobId);
      const exits = afterGroup?.data?.unexplainedExits || [];
      if (exits.length > exitsSeen) {
        exitsSeen = exits.length;
        unfinished.push(`${groupDesc} did not finish: ${exits[exits.length - 1]}`);
      }
      if (afterGroup && GROUP_STOP_STATUSES.has(afterGroup.status)) {
        stopped = describeGroupStop(groupDesc, afterGroup);
        break;
      }
    }

    if (stopped) {
      logger.warn({ jobId, ...stopped }, 'Download group stopped, skipping remaining groups');
    } else {
      logger.info('All download groups completed, marking job as complete');
    }
    const stoppedTerminated = Boolean(stopped && stopped.status === 'Terminated');

    // Check terminations and termination-persistence failures before stamping
    // the status; both feed into the DB record and the WebSocket payload.
    const inFlightJob = jobModule.getJob(jobId);
    const terminatedChannelsForJob = (inFlightJob && inFlightJob.data && inFlightJob.data.terminatedChannels) || [];
    const terminationFailuresForJob = (inFlightJob && inFlightJob.data && inFlightJob.data.terminationFailures) || [];
    const hasTerminationActivity = terminatedChannelsForJob.length > 0 || terminationFailuresForJob.length > 0;
    const jobIssue = unfinished.length > 0
      ? { status: 'Error', reason: unfinished.join('; '), byUser: false }
      : null;
    const hasWarnings = hasTerminationActivity || Boolean(jobIssue);
    const completedStatus = hasWarnings ? 'Complete with Warnings' : 'Complete';
    let progressState = hasWarnings ? 'warning' : 'complete';
    if (stopped) progressState = stoppedTerminated ? 'terminated' : 'error';

    // Mark the job as complete - this will trigger video reload from DB.
    // A stopped group already persisted its status and reloaded videos.
    if (!stopped) {
      await jobModule.updateJob(jobId, {
        status: completedStatus,
        ...(jobIssue ? { notes: jobIssue.reason } : {}),
      });
    }

    // Get the updated job with all videos reloaded from database
    const completedJob = jobModule.getJob(jobId);

    if (completedJob && completedJob.data) {
      // Emit final summary WebSocket message with cumulative totals
      const MessageEmitter = require('./messageEmitter');
      const totalVideos = completedJob.data.videos?.length || 0;
      // Failures handed off to a queued auto-retry job report their final
      // outcome via that job; exclude them here so the summary isn't stale.
      const allFailedVideos = completedJob.data.failedVideos || [];
      const failedVideos = allFailedVideos.filter((video) => !(video && video.autoRetryQueued));
      const autoRetriedCount = allFailedVideos.length - failedVideos.length;
      const totalSkipped = completedJob.data.cumulativeSkipped || 0;
      const terminatedChannels = completedJob.data.terminatedChannels || [];
      const terminationFailures = completedJob.data.terminationFailures || [];
      const diagnoses = completedJob.data.diagnoses || [];

      const finalSummary = {
        totalDownloaded: totalVideos,
        totalSkipped: totalSkipped,
        totalFailed: failedVideos.length,
        totalAutoRetried: autoRetriedCount,
        totalTerminatedChannels: terminatedChannels.length,
        totalTerminationFailures: terminationFailures.length,
        failedVideos: failedVideos,
        diagnoses: diagnoses,
        terminatedChannels: terminatedChannels,
        terminationFailures: terminationFailures,
        jobType: 'Channel Downloads - All Groups',
        completedAt: new Date().toISOString(),
        ...(stopped ? { stoppedGroups: [toStoppedGroup(stopped)] } : {}),
        ...(jobIssue ? { jobIssues: [jobIssue] } : {}),
      };

      // Build completion message with counts
      const messageParts = [`${totalVideos} downloaded`];
      if (failedVideos.length > 0) messageParts.push(`${failedVideos.length} failed`);
      if (autoRetriedCount > 0) messageParts.push(`${autoRetriedCount} queued for auto-retry`);
      if (terminatedChannels.length > 0) {
        messageParts.push(`${terminatedChannels.length} channel${terminatedChannels.length !== 1 ? 's' : ''} marked terminated or deleted`);
      }
      if (terminationFailures.length > 0) {
        messageParts.push(`${terminationFailures.length} terminated or deleted channel${terminationFailures.length !== 1 ? 's' : ''} could not be auto-disabled`);
      }
      let completionText = `Download completed: ${messageParts.join(', ')} across ${groups.length} groups`;
      if (stopped) {
        const verb = stoppedTerminated ? 'terminated' : 'failed';
        const reason = stopped.reason ? `: ${stopped.reason}` : '';
        completionText = `Download ${verb} in ${stopped.group}${reason}. ${messageParts.join(', ')}`;
      }
      if (jobIssue) completionText += `. ${jobIssue.reason}`;

      const finalPayload = {
        text: completionText,
        progress: {
          jobId: jobId,
          state: progressState,
          videoCount: {
            completed: totalVideos,
            total: totalVideos,
            skipped: totalSkipped
          }
        },
        finalSummary: finalSummary
      };

      if (stoppedTerminated) {
        finalPayload.warning = true;
        finalPayload.terminationReason = stopped.reason;
      } else if (stopped) {
        finalPayload.error = true;
      } else if (hasWarnings) {
        finalPayload.warning = true;
      }

      // When this grouped job is part of a run, hand its totals to the run
      // tracker, which emits one aggregated summary and notification once the
      // run's last job finishes. Otherwise emit/notify per-job.
      const downloadRunTracker = require('./download/downloadRunTracker');
      const runId = this.getJobDataValue(jobData, 'runId');
      if (downloadRunTracker.isActive(runId)) {
        downloadRunTracker.recordJobResult(runId, jobId, {
          totalDownloaded: totalVideos,
          totalSkipped: totalSkipped,
          totalFailed: failedVideos.length,
          failedVideos: failedVideos,
          diagnoses: diagnoses,
          terminatedChannels: terminatedChannels,
          terminationFailures: terminationFailures,
          videoData: completedJob.data.videos || [],
          jobType: 'Channel Downloads',
          ...(stopped ? { stoppedGroup: toStoppedGroup(stopped) } : {}),
          ...(jobIssue ? { jobIssue } : {}),
        });
      } else {
        MessageEmitter.emitMessage(
          'broadcast',
          null,
          'download',
          'downloadProgress',
          finalPayload
        );

        logger.info({ jobId, totalVideos, totalFailed: failedVideos.length, totalTerminated: terminatedChannels.length, totalTerminationFailures: terminationFailures.length, groupCount: groups.length },
          'Emitted final summary for multi-group download');

        // Include termination-only runs (zero downloads, one or more terminated
        // or one or more termination-persistence failures), diagnosed
        // failure-only runs (the advice is the whole point of notifying), and
        // runs a failed group stopped early or left unfinished. A user termination alone does not notify.
        const stoppedByFailure = Boolean(stopped && !stoppedTerminated);
        if (totalVideos > 0 || terminatedChannels.length > 0 || terminationFailures.length > 0 || diagnoses.length > 0 || stoppedByFailure || jobIssue) {
          const notificationModule = require('./notificationModule');
          notificationModule.sendDownloadNotification({
            finalSummary: finalSummary,
            videoData: completedJob.data.videos || [],
            channelName: `${groups.length} groups`
          }).catch(err => {
            logger.error({ err }, 'Failed to send notification for multi-group download');
          });
        }
      }
    }

    // Refresh media servers once for the whole job, and only when a group
    // downloaded something (most scheduled checks find nothing new).
    if ((completedJob?.data?.videos?.length || 0) > 0) {
      // Each distinct Plex library mapped to the groups' subfolders.
      // Pre-condition: g.subFolder must already be a resolved effective subfolder
      // (clean name, no __ prefix, no ##USE_GLOBAL_DEFAULT## sentinel) as produced
      // by channelDownloadGrouper. null means root (no subfolder).
      // Defensive: refreshLibrary currently swallows errors internally
      plexModule.refreshLibrariesForSubfolders(groups.map(g => g.subFolder ?? null)).catch(err => {
        logger.error({ err }, 'Failed to refresh Plex libraries after grouped download');
      });

      // Jellyfin and Emby; also swallows its own errors.
      libraryRefresh.refreshAfterDownload().catch(err => {
        logger.error({ err }, 'Failed to refresh Jellyfin/Emby libraries after grouped download');
      });
    }

    // Now start the next job in the queue
    await jobModule.startNextJob();
  }

  /**
   * Execute download for a single group within a multi-group job
   * This is a helper method that doesn't create its own job
   * @param {Object} group - Group configuration (quality, subFolder, channels)
   * @param {string} jobId - The job ID to use
   * @param {string} jobType - The job type string for logging
   * @param {Object} jobData - Original job data with settings
   * @param {boolean} skipJobTransition - If true, don't refresh Plex or start next job
   * @returns {Promise} Resolves when group download completes
   */
  async executeGroupDownload(group, jobId, jobType, jobData, skipJobTransition = false) {
    let tempChannelsFile = null;
    try {
      // Generate channels file for this specific group
      const channelModule = require('./channelModule');
      const fs = require('fs').promises;
      const path = require('path');
      const os = require('os');
      const { v4: uuidv4 } = require('uuid');

      tempChannelsFile = path.join(os.tmpdir(), `channels-group-${uuidv4()}.txt`);
      const urls = [];

      for (const channel of group.channels) {
        if (channel.channel_id) {
          const canonical = channelModule.resolveChannelUrlFromId(channel.channel_id);
          const enabledTabs = (channel.auto_download_enabled_tabs ?? '')
            .split(',')
            .map(t => t.trim())
            .filter(Boolean);

          for (const tabType of enabledTabs) {
            let tabUrl;
            switch (tabType) {
            case 'video': tabUrl = 'videos'; break;
            case 'short': tabUrl = 'shorts'; break;
            case 'livestream': tabUrl = 'streams'; break;
            default: tabUrl = 'videos';
            }
            urls.push(`${canonical}/${tabUrl}`);
          }
        }
      }

      // Check if we have any URLs to download
      if (urls.length === 0) {
        logger.warn({ jobType }, 'Skipping group - no enabled tabs for any channels in this group');
        logger.info({ jobType }, 'Skipping group - no enabled tabs for any channels');
        return; // Skip this group, continue with next group in sequence
      }

      await fs.writeFile(tempChannelsFile, urls.join('\n'));

      const overrideSettings = this.getOverrideSettings(jobData);
      const videoCount = overrideSettings.videoCount || configModule.config.channelFilesToDownload;
      const allowRedownload = !!overrideSettings.allowRedownload;

      // Do NOT pass subfolder to download - post-processing handles subfolder routing with __ prefix
      // Pass filter config for channel-specific duration and title filtering
      // Pass audioFormat from filterConfig for MP3 downloads
      const audioFormat = group.filterConfig?.audioFormat || null;
      const skipVideoFolder = group.filterConfig?.skipVideoFolder || false;
      const membersFilter = await membersAccess.buildDownloadFilter({ cookiesEnabled: Boolean(configModule.getCookiesPath()) });
      const args = YtdlpCommandBuilder.getBaseCommandArgs(group.quality, allowRedownload, null, group.filterConfig, audioFormat, skipVideoFolder, { membersFilter });
      args.push('-a', tempChannelsFile);
      args.push('--playlist-end', String(videoCount));

      // Store temp file path for cleanup later
      this.downloadExecutor.tempChannelsFile = tempChannelsFile;

      // Execute download with skipJobTransition flag
      await this.downloadExecutor.doDownload(args, jobId, jobType, 0, null, allowRedownload, skipJobTransition, { skipVideoFolder });
    } catch (err) {
      logger.error({ err, jobType }, 'Error executing group download');
      if (tempChannelsFile) {
        const fs = require('fs').promises;
        try {
          await fs.unlink(tempChannelsFile);
        } catch (unlinkErr) {
          logger.error({ err: unlinkErr }, 'Failed to cleanup temp channels file');
        }
      }
      throw err; // Re-throw to let caller handle the error
    }
  }

  // Whether a video among these URLs already belongs to a TV channel by its
  // stored owner (videoOwner.storedOwnerIds), so it will be saved as an episode.
  async storedOwnerIsTvChannel(urls) {
    const youtubeIds = (urls || []).flatMap((url) => {
      try { return [normalizeUrlToVideoId(url).id]; } catch { return []; }
    });
    const owners = await videoOwner.storedOwnerIds(youtubeIds);
    if (owners.size === 0) return false;
    return (await channelFolders.tvChannelIdsAmong([...new Set(owners.values())])).size > 0;
  }

  /**
   * @param {Object} reqOrJobData - request (body) or job data
   * @param {boolean} [isNextJob]
   * @param {{jobId?: string, includeJobId?: boolean}} [options] - jobId: a stable UUID for the job, from
   *   trusted internal callers only (the external request executor). Kept out
   *   of the job data so a request body cannot choose a job id. includeJobId
   *   returns the admitted job identity to the internal retry finalizer.
   */
  async doSpecificDownloads(reqOrJobData, isNextJob = false, { jobId: preferredJobId = null, includeJobId = false } = {}) {
    const jobData = reqOrJobData.body ? reqOrJobData.body : reqOrJobData;
    if (!isNextJob && !jobData.id) {
      await storageGuard.assertDownloadsAllowed();
    }

    // Build job type with optional source indicator
    let jobType = MANUAL_DOWNLOAD_LABEL;
    const initiatedBy = this.getJobDataValue(jobData, 'initiatedBy');
    if (initiatedBy && initiatedBy.type === 'api_key' && initiatedBy.name) {
      jobType = `${MANUAL_DOWNLOAD_LABEL} (via API: ${initiatedBy.name})`;
    }
    const jobLabel = this.getJobDataValue(jobData, 'jobLabel');
    if (jobLabel && typeof jobLabel === 'string') {
      jobType = jobLabel;
    }

    logger.info({ jobData }, 'Running specific downloads job');

    const requestedUrls = this.getJobDataValue(jobData, 'urls') || [];
    const requestedIds = requestedUrls.flatMap(url => {
      try { return [normalizeUrlToVideoId(url).id]; } catch { return []; }
    });
    if (!isNextJob && preferredJobId) {
      const existingJob = jobModule.getJob(preferredJobId);
      if (existingJob) {
        if (['Error', 'Killed', 'Terminated'].includes(existingJob.status)) {
          throw new Error('Existing job with the requested id is terminal');
        }
        return preferredJobId;
      }
    }
    const addJobArgs = [
      {
        jobType: jobType,
        status: '',
        output: '',
        id: jobData.id ? jobData.id : '',
        data: jobData,
        action: this.doSpecificDownloads.bind(this),
      },
      isNextJob
    ];
    if (preferredJobId) addJobArgs.push(preferredJobId);
    const jobId = await jobModule.addOrUpdateJob(...addJobArgs);

    if (!jobId) return { queued: 0, acceptedIds: [], alreadyActiveIds: [...new Set(requestedIds)] };
    const job = jobModule.getJob(jobId);
    const urls = this.getJobDataValue(jobData, 'urls') || [];
    const acceptedIds = [...new Set(urls.flatMap(url => {
      try { return [normalizeUrlToVideoId(url).id]; } catch { return []; }
    }))];
    const accepted = new Set(acceptedIds);
    const admission = { acceptedIds, alreadyActiveIds: [...new Set(requestedIds.filter(id => !accepted.has(id)))] };
    this.registerJobWithRun(jobData, jobId);

    try {
      if (job.status === 'In Progress') {
        // Use override settings if provided, otherwise use defaults
        const overrideSettings = this.getOverrideSettings(jobData);
        let effectiveQuality = overrideSettings.resolution ||
          this.getJobDataValue(jobData, 'effectiveQuality') ||
          null;

        const channelId = this.getJobDataValue(jobData, 'channelId');

        let channelRecord = null;
        if (channelId) {
          try {
            const Channel = require('../models/channel');
            channelRecord = await Channel.findOne({
              where: { channel_id: channelId },
              attributes: ['video_quality', 'audio_format', 'skip_video_folder', 'sub_folder'],
            });

            if (!effectiveQuality && channelRecord && channelRecord.video_quality) {
              effectiveQuality = channelRecord.video_quality;
            }
          } catch (channelErr) {
            console.error('[DownloadModule] Error determining channel quality override:', channelErr.message);
          }
        }

        const resolution = effectiveQuality || configModule.config.preferredResolution || '1080';
        const allowRedownload = overrideSettings.allowRedownload || false;
        const subfolderOverride = overrideSettings.subfolder !== undefined ? overrideSettings.subfolder : null;
        const subfolderFallback = overrideSettings.subfolderFallback !== undefined ? overrideSettings.subfolderFallback : null;
        const ratingFallback = overrideSettings.ratingFallback !== undefined ? overrideSettings.ratingFallback : null;
        // Use override audioFormat if explicitly provided (even if null), otherwise fall back to channel's audio_format setting
        const requestedAudioFormat = overrideSettings.audioFormat !== undefined
          ? overrideSettings.audioFormat
          : (channelRecord && channelRecord.audio_format) || null;
        let ownerIsTvChannel = channelFolders.channelTvFolder(channelRecord) !== null;
        // A channel id with no channels row (the Videos page sends the
        // uploader's, untracked for a VEVO upload): the post-processor files
        // the video under its stored owner, so an MP3 type is predicted from
        // that owner. Asked only for an MP3 type with a TV shows folder.
        if (!ownerIsTvChannel && channelId && !channelRecord && !subfolderOverride
          && isMp3Format(requestedAudioFormat) && libraryLayouts.hasTvFolders()) {
          try {
            ownerIsTvChannel = await this.storedOwnerIsTvChannel(urls);
          } catch (ownerErr) {
            logger.warn({ err: ownerErr, jobId, channelId }, 'Could not read the stored owners of the videos to download');
          }
        }
        const audio = coerceAudioFormat({
          audioFormat: requestedAudioFormat,
          hardOverride: subfolderOverride,
          ownerIsTvChannel,
        });
        if (audio.downgraded) {
          logger.warn({ jobId, channelId }, 'MP3 download type downgraded to video for videos saved as TV episodes');
        }
        const { audioFormat } = audio;

        // Persist resolved quality for any subsequent retries of this job
        this.setJobDataValue(jobData, 'effectiveQuality', resolution);

        const structurePerVideo = !!this.getJobDataValue(jobData, 'structurePerVideo');

        // Per-video structure mode: the yt-dlp template always writes the nested
        // layout; the post-processor decides flat-vs-subfolder per video. Fixed
        // mode keeps the pre-resolved per-job value (flat-structure precedence:
        // override > channel explicit setting > global default).
        const skipVideoFolder = structurePerVideo
          ? false
          : downloadSettingsResolver.resolveSkipVideoFolder({
            override: overrideSettings,
            channel: channelRecord,
            config: configModule.config,
          });

        // For manual downloads, we don't apply duration filters; members-only videos follow membersAccess
        // Subfolder override is passed to post-processor via environment variable
        // Pass audioFormat for MP3 downloads
        const anonymousRetry = Boolean(this.getJobDataValue(jobData, 'anonymousRetry'));
        const cookiesEnabled = Boolean(configModule.getCookiesPath()) && !anonymousRetry;
        // An External API request never uses the owner's membership, so its
        // members-only videos stay filtered out as in a run without cookies.
        const externalRequest = this.isExternalRequestJob(jobData, jobType);
        // Videos the user picked are attempted even when a denial is on record,
        // and the attempt replaces it. yt-dlp checks a match filter on a video
        // URL only after fetching it, so playlist and Download All jobs leave
        // fresh denials out of their URL lists before queuing instead.
        const userPicked = jobType.includes(MANUAL_DOWNLOAD_LABEL) && !externalRequest;
        if (userPicked && cookiesEnabled) {
          await membersAccess.clearVerdicts(acceptedIds).catch((err) => {
            logger.warn({ err, jobId }, 'Could not clear members-only verdicts for a manual download');
          });
        }
        const membersFilter = await membersAccess.buildDownloadFilter({
          cookiesEnabled: cookiesEnabled && !externalRequest,
          skipDenied: false,
        });
        const args = YtdlpCommandBuilder.getBaseCommandArgsForManualDownload(
          resolution,
          allowRedownload,
          audioFormat,
          skipVideoFolder,
          { cookiesEnabled, membersFilter }
        );

        if (anonymousRetry) {
          logger.info(
            { urls },
            'Retrying cookie-specific Video unavailable failure without cookies'
          );
        }

        // Check if any URLs are for videos marked as ignored, and remove them from archive
        // This allows users to manually download videos they've marked to ignore for channel downloads
        if (!allowRedownload) {
          try {
            const archiveModule = require('./archiveModule');
            const ChannelVideo = require('../models/channelvideo');

            // Extract YouTube IDs from URLs
            const youtubeIds = urls.map(url => {
              // Match various YouTube URL formats
              const match = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
              return match ? match[1] : null;
            }).filter(Boolean);

            if (youtubeIds.length > 0) {
              // Find which of these videos are marked as ignored
              const ignoredVideos = await ChannelVideo.findAll({
                where: {
                  youtube_id: youtubeIds,
                  ignored: true
                },
                attributes: ['youtube_id']
              });

              // Remove ignored videos from archive so they can be downloaded
              for (const video of ignoredVideos) {
                await archiveModule.removeVideoFromArchive(video.youtube_id);
                logger.info({ youtubeId: video.youtube_id }, 'Removed ignored video from archive for manual download');
              }
              // A title-show duplicate Youtarr suppressed gets its line back
              // after the job unless it downloads.
              await episodeConflicts.noteArchiveLinesRemoved(ignoredVideos.map((video) => video.youtube_id));
            }
          } catch (err) {
            logger.error({ err }, 'Error removing ignored videos from archive');
            // Continue with download even if this fails
          }
        }

        // Add URLs to args array
        urls.forEach((url) => {
          if (url.startsWith('-')) {
            args.push('--', url);
          } else {
            args.push(url);
          }
        });

        // Pass URL count, URLs, allowRedownload flag, and subfolder override as additional parameters for manual downloads
        void Promise.resolve(this.downloadExecutor.doDownload(
          args,
          jobId,
          jobType,
          urls.length,
          urls,
          allowRedownload,
          false,
          {
            subfolderOverride,
            subfolderFallback,
            ratingOverride: overrideSettings.rating !== undefined ? overrideSettings.rating : undefined,
            ratingFallback,
            skipVideoFolder,
            // Fixed-mode jobs omit these (undefined) so the yt-dlp env stays
            // byte-for-byte unchanged; per-video mode jobs carry them through
            // to the post-processor via buildYtdlpEnv.
            structurePerVideo: structurePerVideo || undefined,
            skipVideoFolderOverride: structurePerVideo && overrideSettings.skipVideoFolder !== undefined
              ? !!overrideSettings.skipVideoFolder
              : undefined,
            // Owning channel / per-video owner map for routing at finalize; see
            // the resolution priority in videoDownloadPostProcessFiles.js.
            ownerChannelId: channelId || null,
            ownerChannelMap: this.getJobDataValue(jobData, 'ownerChannelMap') || null,
            cookiesEnabled,
            anonymousRetry,
            protectVideos: overrideSettings.protect === true,
          }
        )).catch(async err => {
          // Covers failures before the executor installs its own process
          // handlers. Never leave an admitted job permanently busy.
          logger.error({ err, jobId }, 'Failed to start download execution');
          await jobModule.updateJob(jobId, { status: 'Error', output: err.message });
          await jobModule.startNextJob();
        }).catch(err => logger.error({ err, jobId }, 'Failed to clean up download startup'));
      }
    } catch (err) {
      await jobModule.updateJob(jobId, { status: 'Error', output: err.message });
      await jobModule.startNextJob();
      throw err;
    }
    if (preferredJobId) return jobId;
    return { queued: urls.length, ...admission, ...(includeJobId ? { jobId } : {}) };
  }

  /**
   * Entry point for manual URL-list downloads. When no owning channel is
   * given, attributes each URL to its channel (validation-captured channelId
   * first - server cache merged over the client echo - then DB) and splits
   * the batch into one doSpecificDownloads job per distinct (resolution,
   * audioFormat) bucket. File structure is NOT grouped: every manual job runs
   * in per-video structure mode, where the post-processor resolves
   * flat-vs-subfolder per video from its real channel. Multi-bucket batches
   * share a download run for a single aggregate summary. Falls back to a
   * single ungrouped (still per-video-structure) job when grouping fails.
   * @param {Object} reqOrJobData - Express request ({ body }) or jobData
   */
  async doGroupedManualDownloads(reqOrJobData) {
    const jobData = reqOrJobData.body ? reqOrJobData.body : reqOrJobData;
    const urls = this.getJobDataValue(jobData, 'urls');
    const channelId = this.getJobDataValue(jobData, 'channelId');

    // Channel-page downloads carry the owning channel; keep the single-job path.
    if (channelId || !Array.isArray(urls) || urls.length === 0) {
      return this.doSpecificDownloads(reqOrJobData);
    }

    const overrideSettings = this.getOverrideSettings(jobData);
    const manualDownloadGrouper = require('./manualDownloadGrouper');
    const videoValidationModule = require('./videoValidationModule');

    // Merge server-side validation-cache hits over the client-echoed map:
    // both originate from the same yt-dlp validation fetch, but the cache is
    // server-derived and covers stale clients that do not send the map.
    // Entries are only candidates gated to tracked+enabled channels.
    const videoChannelMap = { ...(this.getJobDataValue(jobData, 'videoChannelMap') || {}) };
    for (const url of urls) {
      const youtubeId = manualDownloadGrouper.extractYoutubeId(url);
      if (!youtubeId) continue;
      const cachedChannelId = videoValidationModule.getCachedChannelId(youtubeId);
      if (cachedChannelId) videoChannelMap[youtubeId] = cachedChannelId;
    }

    let groups;
    try {
      groups = await manualDownloadGrouper.buildGroups({
        urls,
        overrideSettings,
        videoChannelMap: Object.keys(videoChannelMap).length > 0 ? videoChannelMap : null,
      });
    } catch (err) {
      logger.warn({ err }, 'Manual download grouping failed; falling back to global command settings');
      // Structure still resolves per video at finalize even without grouping.
      this.setJobDataValue(jobData, 'structurePerVideo', true);
      return this.doSpecificDownloads(reqOrJobData);
    }

    logger.info(
      {
        urlCount: urls.length,
        attributedCount: Object.keys(videoChannelMap).length,
        groupCount: groups.length,
      },
      'Planned manual download groups'
    );

    const buildGroupBody = (group, runId) => ({
      urls: group.urls,
      overrideSettings: {
        ...overrideSettings,
        resolution: group.resolution,
        audioFormat: group.audioFormat,
      },
      structurePerVideo: true,
      initiatedBy: this.getJobDataValue(jobData, 'initiatedBy'),
      jobLabel: this.getJobDataValue(jobData, 'jobLabel'),
      ...(runId ? { runId } : {}),
    });

    if (groups.length === 1) {
      return this.doSpecificDownloads({ body: buildGroupBody(groups[0], null) });
    }

    const downloadRunTracker = require('./download/downloadRunTracker');
    const runId = downloadRunTracker.startRun();
    const result = { queued: 0, acceptedIds: [], alreadyActiveIds: [] };
    try {
      for (const group of groups) {
        const admission = await this.doSpecificDownloads({ body: buildGroupBody(group, runId) });
        result.queued += admission.queued;
        result.acceptedIds.push(...admission.acceptedIds);
        result.alreadyActiveIds.push(...admission.alreadyActiveIds);
      }
    } finally {
      downloadRunTracker.seal(runId);
    }
    return result;
  }

  /** Select newly discovered entries and explicitly requested existing videos. */
  async selectAutoDownloadEntries(playlist, overrideSettings = {}) {
    const PlaylistVideo = require('../models/playlistvideo');
    const Video = require('../models/video');
    const playlistModule = require('./playlistModule');
    const playlistAutoSelection = require('./download/playlistAutoSelection');

    const limit =
      overrideSettings.videoCount || configModule.config.channelFilesToDownload || DEFAULT_FILES_TO_DOWNLOAD;
    const allowRedownload = !!overrideSettings.allowRedownload;

    const { candidates, filteredIds, filterError } = await playlistDownloadModule.getTrackedVideos(playlist.playlist_id,
      { PlaylistVideo, Video, playlistModule }, { allowRedownload, excludeActive: true, filterBy: playlist });

    const baselineAt = playlist.auto_download_baseline_at || null;
    // Initializing requires a successful refresh, handled by doPlaylistDownloads.
    // Never guess an initial batch from playlist position.
    if (!baselineAt) return { discoveries: [], retries: [], filterError };
    const selected = playlistAutoSelection.selectNewSinceBaseline({
      candidates, baselineAt, baselineId: playlist.auto_download_baseline_id, limit, filteredIds,
    });
    // Rotate at selection time even if queueing fails or the admitted job is
    // terminated. Discovery/request overlap stays in the discovery allowance.
    await playlistDownloadModule.markRequestedAttempt(playlist.playlist_id,
      selected.retries.map((row) => row.youtube_id), { PlaylistVideo });
    logger.info(
      { playlist_id: playlist.playlist_id, candidateCount: candidates.length, filteredCount: filteredIds.size, discoveryCount: selected.discoveries.length, retryCount: selected.retries.length },
      'Playlist auto-download selection'
    );
    return { ...selected, filterError };
  }

  async doPlaylistDownloads(playlist, options = {}) {
    // Checked before the YouTube refresh so a paused request does no work.
    await storageGuard.assertDownloadsAllowed();
    const PlaylistVideo = require('../models/playlistvideo');
    const Video = require('../models/video');
    const playlistModule = require('./playlistModule');

    const overrideSettings =
      options.overrideSettings && typeof options.overrideSettings === 'object'
        ? options.overrideSettings
        : {};
    const allowRedownload = !!overrideSettings.allowRedownload;

    const youtubeIds = Array.isArray(options.youtubeIds) ? options.youtubeIds : [];
    const isBulk = youtubeIds.length === 0;

    // Bulk "download new" runs refresh from YouTube first so newly-added videos
    // are discovered; explicit-id downloads never refresh.
    if (isBulk && options.refreshFirst) {
      // Reload first: callers may hold an instance from before a settings change.
      await playlist.reload();
      if (options.limitToRecent && (!playlist.enabled || !playlist.auto_download)) return 0;
      try {
        await playlistModule.refreshForFollowing(playlist, { followFromNow: !!options.limitToRecent });
      } catch (err) {
        if (options.limitToRecent && !playlist.auto_download_baseline_at && playlistModule.isFollowingSetupError(err)) {
          await playlistModule.recoverFollowingSetup(playlist, err);
        }
        // A recovered listing still has no safe starting point. Report a failed
        // sweep, never queue videos or record a successful idle run here.
        throw err;
      }
    }
    if (options.limitToRecent && (!playlist.enabled || !playlist.auto_download)) return 0;

    if (isBulk && options.limitToRecent) {
      const { discoveries, retries, filterError } = await this.selectAutoDownloadEntries(playlist, overrideSettings);
      // Finish admitting every discovery settings group before any retry group.
      // Separate jobs make saved retries visible in Download History.
      const discoveriesQueued = await this.queuePlaylistEntries(playlist, discoveries, {
        overrideSettings, runId: options.runId, jobLabel: playlistJobLabel(playlist),
      });
      const queued = discoveriesQueued + await this.queuePlaylistEntries(playlist, retries, {
        overrideSettings, runId: options.runId, jobLabel: playlistRetryJobLabel(playlist),
      });
      if (filterError) {
        // The videos the user selected are queued above; everything else is
        // held. Failing here keeps the sweep from recording "no new videos"
        // for a playlist whose automatic downloads have stopped. The caller
        // reads `queued` so those jobs still count.
        throw Object.assign(
          new Error(`Download filters could not be evaluated, so automatic downloads for this playlist are on hold: ${filterError}`),
          { code: 'PLAYLIST_FILTER_ERROR', queued }
        );
      }
      return queued;
    }

    // Explicit IDs override ignored and the playlist's download filters, which
    // apply to "download all"; all other eligibility rules are shared.
    const { candidates, filteredIds } = await playlistDownloadModule.getTrackedVideos(playlist.playlist_id,
      { PlaylistVideo, Video, playlistModule }, {
        youtubeIds: isBulk ? undefined : youtubeIds,
        includeIgnored: !isBulk, allowRedownload, excludeActive: true,
        filterBy: isBulk ? playlist : null,
      });
    const entries = candidates.filter((row) => !filteredIds.has(row.youtube_id));
    return this.queuePlaylistEntries(playlist, entries, {
      overrideSettings, runId: options.runId, jobLabel: playlistJobLabel(playlist),
    });
  }

  async queuePlaylistEntries(playlist, entries, { overrideSettings, runId, jobLabel }) {
    const Video = require('../models/video');
    const Channel = require('../models/channel');
    const playlistModule = require('./playlistModule');
    const playlistDownloadGrouper = require('./playlistDownloadGrouper');
    const allowRedownload = !!overrideSettings.allowRedownload;

    if (!entries.length) return 0;

    // yt-dlp would fetch a denied video before its match filter skips it.
    const deniedIds = configModule.getCookiesPath()
      ? await membersAccess.getFreshDeniedIdSet()
      : new Set();

    const toDownload = [];
    for (const entry of entries) {
      if (deniedIds.has(entry.youtube_id)) continue;
      // Downloads may finish after candidate loading. Re-check before admission;
      // doSpecificDownloads also claims queue ownership atomically.
      if (!allowRedownload) {
        const already = await Video.findOne({ where: { youtubeId: entry.youtube_id } });
        if (already) continue;
      }

      if (entry.channel_id) {
        const channelExists = await Channel.findOne({ where: { channel_id: entry.channel_id } });
        if (!channelExists) {
          await playlistModule.ensureSourceChannel(
            { channel_id: entry.channel_id, uploader: entry.channel_name || null },
            playlist
          );
        }
      }

      toDownload.push({ youtube_id: entry.youtube_id, channel_id: entry.channel_id });
    }

    if (!toDownload.length) return 0;

    const groups = await playlistDownloadGrouper.buildGroups(playlist, toDownload, overrideSettings);

    // Per-video owner channel captured at playlist sync, so the post-processor
    // can route VEVO/Topic videos by the real owning channel instead of the
    // auto-generated upload channel in their .info.json.
    const ownerChannelMap = {};
    for (const entry of toDownload) {
      if (entry.channel_id) ownerChannelMap[entry.youtube_id] = entry.channel_id;
    }

    // Routing directives (dialog override + playlist default) are uniform across the
    // whole download, so resolve them once; channel and global tiers resolve per-video
    // at finalize. See downloadSettingsResolver.
    const routing = downloadSettingsResolver.buildRoutingDirectives({ override: overrideSettings, playlist });

    let queued = 0;
    for (const group of groups) {
      const urls = group.youtubeIds.map((id) => buildWatchUrl(id));
      const groupOverride = {
        resolution: group.resolution,
        audioFormat: group.audioFormat,
        skipVideoFolder: group.skipVideoFolder,
        allowRedownload,
      };
      if (routing.subfolderOverride !== undefined) groupOverride.subfolder = routing.subfolderOverride;
      if (routing.subfolderFallback !== undefined) groupOverride.subfolderFallback = routing.subfolderFallback;
      if (routing.ratingOverride !== undefined) groupOverride.rating = routing.ratingOverride;
      if (routing.ratingFallback !== undefined) groupOverride.ratingFallback = routing.ratingFallback;
      if (overrideSettings.protect === true) groupOverride.protect = true;
      // doSpecificDownloads accepts an Express-request shape (.body). runId ties
      // these jobs into the parent run so its summary aggregates them.
      const admission = await this.doSpecificDownloads({ body: { urls, overrideSettings: groupOverride, jobLabel, runId, ownerChannelMap } });
      queued += admission.queued;
    }

    return queued;
  }

  async afterDownloadHook(downloadedYoutubeIds) {
    if (!downloadedYoutubeIds?.length) return;

    const PlaylistVideo = require('../models/playlistvideo');
    const Playlist = require('../models/playlist');
    const m3uGenerator = require('./m3uGenerator');
    const { mediaServerSync } = require('./mediaServers');

    const rows = await PlaylistVideo.findAll({
      where: { youtube_id: downloadedYoutubeIds },
      attributes: ['playlist_id'],
    });

    await PlaylistVideo.update(
      { auto_download_requested: false },
      { where: { youtube_id: downloadedYoutubeIds } }
    );
    const playlistIds = [...new Set(rows.map((r) => r.playlist_id))];
    if (playlistIds.length === 0) return;

    const playlists = await Playlist.findAll({
      where: { playlist_id: playlistIds, enabled: true },
    });

    for (const p of playlists) {
      try {
        await m3uGenerator.generatePlaylistM3U(p.id);
        await mediaServerSync.syncPlaylist(p.id);
      } catch (err) {
        logger.error({ err, playlist_id: p.playlist_id }, 'afterDownloadHook failed for playlist');
      }
    }
  }

  terminateCurrentDownload() {
    const terminatedJobId = this.downloadExecutor.terminateCurrentJob('User requested termination');
    return terminatedJobId;
  }

  // Snapshot for GET /api/jobs/current-activity: the executor's live monitor
  // state plus the same final-state payload the WebSocket replays on connect.
  getCurrentActivitySnapshot() {
    const snapshot = this.downloadExecutor.getActivitySnapshot() || {
      jobId: null,
      capturedAt: null,
      terminal: true,
      activity: null,
    };
    return {
      ...snapshot,
      lastFinalActivity: MessageEmitter.getLastFinalActivity(),
    };
  }
}

module.exports = new DownloadModule();
