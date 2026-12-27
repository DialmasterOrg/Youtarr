const videoActivity = require('./videoActivity');
// Finalization of a finished yt-dlp run: derives the terminal job status,
// persists it, broadcasts the final WebSocket payload, reports to the run
// tracker, dispatches notifications, and triggers completion side effects.
// Pure decision logic stays in downloadStatusResolver; this module owns the
// I/O sequencing. finalizeDownloadJob never throws: its catch is the
// last-resort path that keeps the job queue moving.
const logger = require('../../logger');
const configModule = require('../configModule');
const jobModule = require('../jobModule');
const MessageEmitter = require('../messageEmitter');
const VideoMetadataProcessor = require('./videoMetadataProcessor');
const downloadRunTracker = require('./downloadRunTracker');
const notificationModule = require('../notificationModule');
const downloadResultProcessor = require('./downloadResultProcessor');
const downloadCleanup = require('./downloadCleanup');
const transient403RetryPlanner = require('./transient403RetryPlanner');
const failureAdvisor = require('./failureAdvisor');
const failedVideoEnricher = require('./failedVideoEnricher');
const membersAccess = require('../membersAccess');
const cookieHealth = require('../cookieHealth');
const tempSpaceProbe = require('./tempSpaceProbe');
const { containsHttp403, containsRejectedCookiesWarning } = require('./ytdlpStderrSignals');
const { isBotCheck } = require('../ytdlpBotCheck');
const { KIND, adviceFor, botCheckSummary } = require('../youtubeBlockAdvice');
const { isSpecificUrlDownloadJob } = require('./jobTypes');
const { runCompletionSideEffects } = require('./downloadCompletionEffects');
const {
  describeSponsorBlockFailures,
  describeIncompleteDownloads,
  computeOutcomeFlags,
  describeNonZeroExit,
  resolveTerminalStatus,
  resolveFinalPresentation,
  buildJobDataPayload
} = require('./downloadStatusResolver');

// yt-dlp writes certain warnings to stderr that do not indicate a problem with
// the download: the media still downloads and yt-dlp exits 0. These must not
// flip a successful job to "Complete with Warnings".
const BENIGN_STDERR_WARNING_PATTERNS = [
  // Emitted while fetching subtitles when no curl_cffi impersonation target is
  // installed. The subtitle still downloads; the message is purely advisory.
  /WARNING:.*extractor specified to use impersonation/i,
  // Emitted because our output template (-o) is an absolute temp path, so
  // yt-dlp ignores the --paths temp: redirect. The download still succeeds.
  /WARNING:.*--paths is ignored since an absolute path is given/i,
  // Printed on every free-account cookie run: mweb's https formats need a PO
  // token we don't have, so yt-dlp drops them and carries on with the other
  // clients.
  /WARNING:.*require a GVS PO Token/i,
  // Account-level SABR experiment: the router already broadcast its own
  // warning; the download itself completes on the fallback clients.
  /WARNING:.*SABR-only streaming experiment/i,
  // SponsorBlock holds segments submitted against an earlier cut of the video;
  // yt-dlp drops the ones whose duration does not match and uses the rest.
  /WARNING:.*Some SponsorBlock segments are from a video of different duration/i,
  // --throttled-rate tripped: yt-dlp re-extracts the formats and resumes the
  // same download. A video that still fails prints its own ERROR.
  /WARNING:.*download speed is below throttle limit/i,
];

// True when everything yt-dlp wrote to stderr is known-benign warnings (or
// whitespace). Used to avoid flagging a clean, exit-0 download as "Complete
// with Warnings" over informational noise like the subtitle impersonation
// notice. Returns false for empty stderr so callers keep their own guard.

// Terminal statuses a download run should report as a problem with the job
// itself, beyond its per-video counts.
const JOB_ISSUE_STATUSES = new Set(['Error', 'Failed', 'Terminated', 'Killed']);

// The job-level problem to hand the run, read back from the status the
// branches above persisted (they differ in how they choose it), or null. An
// error whose failed videos were all handed to an automatic retry is the
// retry's to report: its own result says whether they finally downloaded.
function describeJobIssue(jobId, { wasManuallyTerminated, failuresHandedOff, incompleteOnly }) {
  const job = jobModule.getJob(jobId);
  const status = job && job.status;
  if (!JOB_ISSUE_STATUSES.has(status)) return null;
  const terminated = status === 'Terminated' || status === 'Killed';
  if (!terminated && (failuresHandedOff || incompleteOnly)) return null;
  const reason = (terminated && job.notes) || job.output || status;
  return { status, reason, byUser: terminated && Boolean(wasManuallyTerminated) };
}

function stderrHasOnlyBenignWarnings(stderrBuffer = '') {
  const lines = String(stderrBuffer)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    return false;
  }

  return lines.every((line) =>
    BENIGN_STDERR_WARNING_PATTERNS.some((pattern) => pattern.test(line))
  );
}

async function persistCompletedVideosBeforeTerminalUpdate(jobId, videoData, failedVideosList) {
  if (!videoData || videoData.length === 0) {
    return;
  }

  const currentJob = jobModule.getJob(jobId);
  if (!currentJob) {
    logger.warn({ jobId }, 'Unable to persist completed videos before terminal update; job not found');
    return;
  }

  currentJob.data = currentJob.data || {};
  currentJob.data.videos = videoData;
  currentJob.data.failedVideos = failedVideosList || [];
  await jobModule.saveJobOnly(jobId, currentJob);
}

async function saveIntermediateGroupResults(jobId, output, videoData, failedVideosList, skippedCount, extraFields = {}, terminatedChannelsForGroup = [], terminationFailuresForGroup = [], diagnosesForGroup = []) {
  const currentJob = jobModule.getJob(jobId);
  if (!currentJob) {
    logger.warn({ jobId }, 'Unable to merge intermediate group results; job not found');
    return;
  }

  const existingVideos = currentJob.data?.videos || [];
  const existingFailedVideos = currentJob.data?.failedVideos || [];
  const existingIncomplete = currentJob.data?.incompleteVideos || [];
  const existingSkippedCount = currentJob.data?.cumulativeSkipped || 0;
  const existingTerminated = currentJob.data?.terminatedChannels || [];
  const existingFailures = currentJob.data?.terminationFailures || [];
  const existingDiagnoses = currentJob.data?.diagnoses || [];

  // First write wins so original uploader/url/date stick across groups.
  const seenChannelIds = new Set(existingTerminated.map(c => c.channelId));
  const mergedTerminated = [...existingTerminated];
  for (const entry of (terminatedChannelsForGroup || [])) {
    if (!entry || !entry.channelId || seenChannelIds.has(entry.channelId)) continue;
    seenChannelIds.add(entry.channelId);
    mergedTerminated.push(entry);
  }

  // Dedupe failures by channel id across groups.
  const mergedFailures = Array.from(new Set([...existingFailures, ...(terminationFailuresForGroup || [])]));

  // Incomplete videos stay keyed by video id across groups.
  const seenIncompleteIds = new Set(existingIncomplete.map((video) => video.youtubeId));
  const mergedIncomplete = [...existingIncomplete];
  for (const entry of failureAdvisor.buildIncompleteVideoRecords(videoData || [])) {
    if (!entry || !entry.youtubeId || seenIncompleteIds.has(entry.youtubeId)) continue;
    seenIncompleteIds.add(entry.youtubeId);
    mergedIncomplete.push(entry);
  }

  await jobModule.updateJob(jobId, {
    output: output,
    ...extraFields,
    data: {
      videos: [...existingVideos, ...(videoData || [])],
      failedVideos: [...existingFailedVideos, ...(failedVideosList || [])],
      incompleteVideos: mergedIncomplete,
      diagnoses: failureAdvisor.mergeDiagnoses(existingDiagnoses, diagnosesForGroup),
      cumulativeSkipped: existingSkippedCount + (skippedCount || 0),
      terminatedChannels: mergedTerminated,
      terminationFailures: mergedFailures
    },
  });

  const updatedJob = jobModule.getJob(jobId);
  if (updatedJob && updatedJob.data && updatedJob.data.videos) {
    await jobModule.saveJobOnly(jobId, updatedJob);
  }
}

async function finalizeDownloadJob({
  jobId,
  jobType,
  code,
  signal,
  monitor,
  errorTracker,
  timeoutController,
  router,
  wasManuallyTerminated,
  manualReason,
  initialCount,
  originalUrls,
  allowRedownload,
  skipJobTransition,
  runId,
  tempChannelsFile,
  onTempChannelsFileCleaned,
  enqueueAutoRetry = null,
  cookiesEnabled = Boolean(configModule.getCookiesPath()),
  // Whether yt-dlp actually got --cookies; preparation drops it for an unusable file.
  cookiesPassed = cookiesEnabled,
  // membersAccess's key of the cookie file the run started with. A run can
  // outlive that file, so what it saw must not be pinned on a replacement.
  cookieKey,
  anonymousRetry = false,
  stdioClosed = true,
  // The user chose to protect this download from automatic removal.
  protectVideos = false,
}) {
  // True once the job's terminal status has been persisted; the catch
  // below must not overwrite it with 'Error' for failures that happen
  // after that point (broadcast, run tracking, completion side effects).
  let terminalUpdateDone = false;
  try {
    // Per-run output state snapshot from the router. botDetected and
    // httpForbiddenDetected may be upgraded by the full stderr buffer rescan
    // below, so they are locals rather than direct reads.
    const { stderrBuffer, partialDestinations } = router;
    let botDetected = router.botDetected;
    let httpForbiddenDetected = router.httpForbiddenDetected;

    // Also check the complete stderr buffer for bot detection
    if (!botDetected && isBotCheck(stderrBuffer)) {
      botDetected = true;
      logger.info('Bot detection found in stderr buffer');
    }

    if (!httpForbiddenDetected && stderrBuffer && containsHttp403(stderrBuffer)) {
      httpForbiddenDetected = true;
      logger.info('HTTP 403 detected in stderr buffer');
      router.emitCookiesSuggestion();
    }

    // Wait for terminated-channel lookups before deriving finalState.
    await errorTracker.settlePersistence();

    const sponsorBlockFailureCount = errorTracker.sponsorBlockFailureCount || 0;
    const sponsorBlockNote = sponsorBlockFailureCount > 0
      ? describeSponsorBlockFailures(sponsorBlockFailureCount)
      : null;

    const urlsToProcess = downloadResultProcessor.resolveUrlsToProcess(jobType, originalUrls, initialCount);

    const videoCount = urlsToProcess.length;
    const wasTerminated = Boolean(timeoutController.shutdownInProgress || timeoutController.shutdownReason || wasManuallyTerminated);
    const preTerminalJob = jobModule.getJob(jobId);
    const sourceJobData = (preTerminalJob && preTerminalJob.data) || {};
    const retryBudget = transient403RetryPlanner.resolveRetryCount(
      configModule.getConfig().downloadAutoRetryCount
    );
    const retryAttempt = Number(
      transient403RetryPlanner.readJobDataValue(sourceJobData, 'autoRetryAttempt')
    ) || 0;
    // Skipped empty fragments get one automatic retry (when the existing
    // auto-retry setting allows retries at all), not the full 403 budget.
    const retryFragmentSkips = typeof enqueueAutoRetry === 'function' &&
      !botDetected &&
      !wasTerminated &&
      retryBudget > 0 &&
      retryAttempt === 0;

    const metadataVideoData = await VideoMetadataProcessor.processVideoMetadata(urlsToProcess);
    let videoData = metadataVideoData;

    let { successfulVideos, failedVideosList } = downloadResultProcessor.partitionDownloadResults(
      metadataVideoData,
      errorTracker,
      urlsToProcess,
      router.archiveSkippedIds,
      { retryFragmentSkips }
    );
    // Use successful videos for further processing (archive, database, etc.)
    // The per-video post-processor already saved each video as protected; the
    // end-of-batch save repeats it for any video that save missed. The flag is
    // only ever set, never cleared, so a re-download keeps existing protection.
    videoData = protectVideos
      ? successfulVideos.map((video) => ({ ...video, protected: true }))
      : successfulVideos;

    // Failed attempts have ended; release them before retry admission. Keep
    // successful/unprocessed IDs until persistence or the terminal job update.
    for (const video of failedVideosList) {
      videoActivity.finish(jobId, video.youtubeId);
    }

    // Auto-retry eligible download failures. Enqueue while this job is still
    // In Progress so the retry queues as Pending behind it, and read job data
    // now, before the terminal update replaces it. Handed-off failures are
    // tagged so run summaries and notifications report the post-retry outcome
    // instead of a failure the retry is about to fix.
    let autoRetryQueuedCount = 0;
    if (typeof enqueueAutoRetry === 'function') {
      const retryPlan = transient403RetryPlanner.planAutoRetry({
        failedVideosList,
        httpForbiddenDetected,
        botDetected,
        wasTerminated,
        sourceJobData,
        maxAttempts: configModule.getConfig().downloadAutoRetryCount,
        cookiesEnabled,
      });
      if (retryPlan) {
        try {
          const retryJobs = await enqueueAutoRetry({
            retryVideos: retryPlan.retryVideos,
            autoRetryAttempt: retryPlan.nextAttempt,
            runId,
            sourceJobData,
          });
          const retryIds = new Set(Object.keys(retryJobs || {}));
          for (const failedVideo of failedVideosList) {
            if (retryIds.has(failedVideo.youtubeId)) {
              failedVideo.autoRetryQueued = true;
              failedVideo.autoRetryJobId = retryJobs[failedVideo.youtubeId];
            }
          }
          autoRetryQueuedCount = retryIds.size;
          logger.info(
            { jobId, count: autoRetryQueuedCount, attempt: retryPlan.nextAttempt },
            'Queued auto-retry job for retryable download failures'
          );
        } catch (err) {
          logger.error({ err, jobId }, 'Failed to enqueue auto-retry for retryable download failures');
        }
      }
    }

    // If a skipped-fragment retry could not be queued, save the video with its
    // warning instead of failing it and removing it from the archive.
    const unqueuedFragmentIds = new Set();
    for (const failedVideo of failedVideosList) {
      if (!failedVideo || !failedVideo.fragmentSkipRetry || failedVideo.autoRetryQueued) continue;
      const metadata = metadataVideoData.find((video) => video && video.youtubeId === failedVideo.youtubeId);
      if (!metadata) continue;
      const dropped = typeof errorTracker.dropFragmentSkipOnlyFailure === 'function'
        ? errorTracker.dropFragmentSkipOnlyFailure(failedVideo.youtubeId)
        : null;
      const warning = dropped ? failureAdvisor.diagnoseIncompleteDownload(dropped) : null;
      if (!warning) continue;
      videoData.push(protectVideos
        ? { ...metadata, protected: true, downloadWarning: warning }
        : { ...metadata, downloadWarning: warning });
      unqueuedFragmentIds.add(failedVideo.youtubeId);
    }
    if (unqueuedFragmentIds.size > 0) {
      failedVideosList = failedVideosList.filter(
        (video) => !(video && unqueuedFragmentIds.has(video.youtubeId))
      );
    }

    const incompleteVideos = failureAdvisor.buildIncompleteVideoRecords(videoData);
    const incompleteWarningCount = incompleteVideos.filter((video) => video.severity !== 'error').length;
    const incompleteErrorCount = incompleteVideos.filter((video) => video.severity === 'error').length;
    for (const video of incompleteVideos) {
      const log = video.severity === 'error' ? logger.error : logger.warn;
      log.call(logger, {
        youtubeId: video.youtubeId,
        skippedFragments: video.skippedFragments,
        totalFragments: video.totalFragments,
      }, video.severity === 'error'
        ? 'Video downloaded incomplete'
        : 'Video saved with missing fragments');
    }

    // Best-effort: name failed videos from what the DB already knows so
    // history, notifications, and run summaries can identify them.
    await failedVideoEnricher.enrichFailedVideos(failedVideosList);

    await downloadResultProcessor.reconcileArchive({ allowRedownload, failedVideosList, videoData, errorTracker });

    const usedCookies = cookiesEnabled && cookiesPassed && !anonymousRetry;

    // Best-effort: a failure here only means the next run checks again.
    try {
      await membersAccess.recordDownloadOutcome({
        membersOnlyIds: errorTracker.membersOnlyVideoIds,
        downloadedIds: videoData.map((video) => video.youtubeId),
        usedCookies,
        cookieKey,
        stderr: stderrBuffer,
      });
    } catch (err) {
      logger.warn({ err, jobId }, 'Could not record members-only access from the download');
    }

    // Tells the user their cookies stopped working, without holding up the
    // job. A run that also hit a bot check is left to the scheduled cookie
    // check: bot checks come and go by IP even with valid cookies.
    if (usedCookies && !botDetected && containsRejectedCookiesWarning(stderrBuffer)) {
      cookieHealth.reportDownloadRejection(cookieKey).catch((err) => {
        logger.warn({ err, jobId }, 'Could not report rejected cookies from the download');
      });
    }

    // Set by the Sonarr/Radarr bridge on a repeat try of a grab YouTube
    // blocked: the first blocked attempt already notified. Read here, before
    // the terminal update replaces the job's data.
    const quietBlockedFailure = transient403RetryPlanner.readJobDataValue(
      sourceJobData,
      'quietBlockedFailure'
    ) === true;

    // Failures handed off to the retry job are excluded from run totals and
    // summaries (the retry job reports their final outcome); the full list,
    // tags included, still persists in job.data for history.
    const reportableFailedVideos = failedVideosList.filter((video) => !video.autoRetryQueued);

    // Cookie state drives both the failure diagnoses and the cookie-related
    // terminal messages below. Use the effective state supplied by the
    // executor so anonymous retries remain anonymous throughout finalization.

    // Reportable failures are final by construction (the auto-retry already
    // failed or was never possible), so diagnose them. A diagnosis failure
    // must never break finalization.
    let diagnoses = [];
    try {
      // Measured here, while the failed videos' files are still in temp; the
      // cleanup further down frees the space this looks at.
      const outOfSpaceVideoIds = await tempSpaceProbe.findOutOfSpaceFailures(
        reportableFailedVideos,
        partialDestinations
      );
      diagnoses = failureAdvisor.adviseFailures(reportableFailedVideos, {
        cookiesEnabled,
        anonymousRetry,
        httpForbiddenDetected,
        botDetected,
        outOfSpaceVideoIds,
        destinationUnavailableIds: router.destinationUnavailableIds,
      });
    } catch (err) {
      logger.error({ err, jobId }, 'Failure advisor threw; continuing without diagnoses');
    }

    try {
      diagnoses = failureAdvisor.mergeDiagnoses(
        diagnoses,
        failureAdvisor.adviseIncompleteVideos(incompleteVideos)
      );
    } catch (err) {
      logger.error({ err, jobId }, 'Incomplete-download advisor threw; continuing without its diagnoses');
    }

    logger.info({ jobType, jobId }, 'Job complete (with or without errors)');

    const flags = computeOutcomeFlags({
      code,
      expectedSkipCount: errorTracker.expectedSkipCount,
      terminatedChannelCount: errorTracker.terminatedChannelIds.size,
      failedCount: failedVideosList.length,
      unexpectedErrorCount: errorTracker.unexpectedErrorCount,
      botDetected,
      httpForbiddenDetected,
      subtitleFailureCount: errorTracker.subtitleFailureCount || 0,
      sponsorBlockFailureCount,
      incompleteWarningCount,
      incompleteErrorCount
    });

    const dataPayload = buildJobDataPayload({
      videoData,
      failedVideosList,
      incompleteVideos,
      diagnoses,
      terminatedChannels: errorTracker.terminatedChannels,
      terminatedChannelIds: errorTracker.terminatedChannelIds,
      terminationFailures: errorTracker.terminationFailures
    });

    if (errorTracker.terminatedChannelIds.size > 0) {
      logger.warn({ terminatedChannels: errorTracker.terminatedChannels }, 'Channels marked terminated during this job');
    }

    let status = '';
    let output = '';
    let jobErrorCode;

    if (botDetected) {
      status = 'Error';
      output = botCheckSummary({ cookiesEnabled, anonymousRetry });

      // Same leftovers, and the same guard, as the non-zero exit branch below.
      if (stdioClosed) {
        await downloadCleanup.cleanupInProgressVideos(jobId);
      }

      await persistCompletedVideosBeforeTerminalUpdate(jobId, videoData, failedVideosList);
      await jobModule.updateJob(jobId, {
        status: status,
        endDate: Date.now(),
        output: output,
        data: dataPayload,
        notes: adviceFor(KIND.BOT_CHECK, { cookiesEnabled, anonymousRetry }).message,
        error: anonymousRetry ? 'NO_COOKIES_FALLBACK_FAILED' : 'COOKIES_REQUIRED'
      });
      jobErrorCode = anonymousRetry ? 'NO_COOKIES_FALLBACK_FAILED' : 'COOKIES_REQUIRED';
    } else if (timeoutController.shutdownInProgress || timeoutController.shutdownReason || wasManuallyTerminated) {
      // Handle timeout/graceful shutdown or manual termination
      await downloadCleanup.cleanupInProgressVideos(jobId);

      const completedCount = videoData.length;
      status = 'Terminated';
      output = `${completedCount} video${completedCount !== 1 ? 's' : ''} completed before termination`;

      const terminationReason = wasManuallyTerminated
        ? manualReason
        : (timeoutController.shutdownReason || 'Download terminated due to timeout');

      // Persist videos to DB before updateJob reloads them from DB.
      await persistCompletedVideosBeforeTerminalUpdate(jobId, videoData, failedVideosList);

      await jobModule.updateJob(jobId, {
        status: status,
        endDate: Date.now(),
        output: output,
        data: dataPayload,
        notes: terminationReason,
      });

      logger.info({ terminationReason, completedCount, failedCount: failedVideosList.length }, 'Job terminated, saved completed videos');
    } else if (code !== 0 || incompleteErrorCount > 0) {
      // Download failed, or a download was saved incomplete at error level.
      if (code !== 0) {
        await downloadCleanup.cleanupPartialFiles(Array.from(partialDestinations));
        // A video that failed after its streams finished downloading (a failed
        // merge, say) leaves them whole in temp, and they are not .part files.
        // Left there they can fill the disk before the next job's temp clean.
        // Skipped when yt-dlp's output never closed: a post-processor child may
        // still be moving a finished video out of temp.
        if (stdioClosed) {
          await downloadCleanup.cleanupInProgressVideos(jobId);
        }
      }

      const failureDetails = monitor.lastParsed || null;

      const nonZero = describeNonZeroExit({
        code,
        signal,
        videoCount,
        videoDataCount: videoData.length,
        terminatedChannelCount: errorTracker.terminatedChannelIds.size,
        httpForbiddenDetected,
        cookiesEnabled,
        anonymousRetry,
        flags,
        failureDetails,
        subtitleFailureCount: errorTracker.subtitleFailureCount || 0,
        sponsorBlockFailureCount,
        incompleteWarningCount,
        incompleteErrorCount,
        failedCount: reportableFailedVideos.length,
        autoRetryQueuedCount
      });
      status = nonZero.status;
      output = nonZero.output;

      if (nonZero.errorCode) {
        jobErrorCode = nonZero.errorCode;
      }

      if (skipJobTransition) {
        await saveIntermediateGroupResults(
          jobId,
          output,
          videoData,
          failedVideosList,
          monitor.videoCount.skipped || 0,
          {
            notes: nonZero.notes,
            ...(nonZero.errorCode ? { error: nonZero.errorCode } : {})
          },
          [...errorTracker.terminatedChannels],
          [...errorTracker.terminationFailures],
          diagnoses
        );
      } else {
        await persistCompletedVideosBeforeTerminalUpdate(jobId, videoData, failedVideosList);
        const terminalStatus = resolveTerminalStatus({
          status: nonZero.status,
          flags,
          terminatedChannelCount: errorTracker.terminatedChannelIds.size,
          hasPartialSuccess: nonZero.hasPartialSuccess,
          incompleteErrorCount
        });
        await jobModule.updateJob(jobId, {
          status: terminalStatus,
          endDate: Date.now(),
          output: output,
          data: dataPayload,
          notes: nonZero.notes,
          ...(nonZero.errorCode ? { error: nonZero.errorCode } : {})
        });
      }
    } else if (
      (stderrBuffer && !monitor.hasError && !stderrHasOnlyBenignWarnings(stderrBuffer)) ||
      sponsorBlockFailureCount > 0 ||
      incompleteWarningCount > 0
    ) {
      status = 'Complete with Warnings';
      output = `${videoCount} videos.`;
      const warningNote = [
        sponsorBlockNote,
        incompleteWarningCount > 0 ? describeIncompleteDownloads(incompleteWarningCount) : null,
      ].filter(Boolean).join('; ') || undefined;
      // Intermediate group: just save videos, don't mark complete yet.
      if (skipJobTransition) {
        await saveIntermediateGroupResults(
          jobId,
          output,
          videoData,
          failedVideosList,
          monitor.videoCount.skipped || 0,
          warningNote ? { notes: warningNote } : {},
          [...errorTracker.terminatedChannels],
          [...errorTracker.terminationFailures],
          diagnoses
        );
      } else {
        // Persist videos to DB before updateJob reloads them from DB.
        await persistCompletedVideosBeforeTerminalUpdate(jobId, videoData, failedVideosList);

        await jobModule.updateJob(jobId, {
          status: status,
          output: output,
          data: dataPayload,
          ...(warningNote ? { notes: warningNote } : {}),
        });
      }
    } else {
      // Upgrade to warning shape when terminations were recorded.
      if (errorTracker.terminatedChannelIds.size > 0) {
        status = 'Complete with Warnings';
        output = `${videoCount} videos, ${errorTracker.terminatedChannelIds.size} channel${errorTracker.terminatedChannelIds.size !== 1 ? 's' : ''} marked terminated or deleted.`;
      } else {
        status = 'Complete';
        output = `${videoCount} videos.`;
      }
      // Intermediate group: just save videos, don't mark complete yet.
      if (skipJobTransition) {
        await saveIntermediateGroupResults(
          jobId,
          output,
          videoData,
          failedVideosList,
          monitor.videoCount.skipped || 0,
          {},
          [...errorTracker.terminatedChannels],
          [...errorTracker.terminationFailures],
          diagnoses
        );
      } else {
        // Persist videos to DB before updateJob reloads them from DB.
        await persistCompletedVideosBeforeTerminalUpdate(jobId, videoData, failedVideosList);

        await jobModule.updateJob(jobId, {
          status: status,
          output: output,
          data: dataPayload,
        });
      }
    }

    // Every branch above ends in exactly one terminal persist
    // (updateJob or saveIntermediateGroupResults).
    terminalUpdateDone = true;

    // A job given specific videos accounts for each one. A channel job only
    // walks the newest videos of each tab, so these counts would just restate
    // its settings. archiveSkippedIds, not the monitor's skipped count, because
    // the monitor misses archive hits that follow a finished video.
    const listsSpecificVideos = isSpecificUrlDownloadJob(jobType);
    const perVideoCounts = {
      totalAlreadyDownloaded: listsSpecificVideos ? router.archiveSkippedIds.size : 0,
      totalNotAvailable: listsSpecificVideos ? router.filterSkippedCount + errorTracker.upcomingVideoIds.size : 0,
    };

    const presentation = resolveFinalPresentation({
      code,
      jobErrorCode,
      wasTerminated,
      terminationReason: wasManuallyTerminated ? manualReason : timeoutController.shutdownReason,
      botDetected,
      monitorHasError: monitor.hasError,
      flags,
      videoDataCount: videoData.length,
      failedCount: failedVideosList.length,
      skippedCount: monitor.videoCount.skipped || 0,
      alreadyDownloadedCount: perVideoCounts.totalAlreadyDownloaded,
      notAvailableCount: perVideoCounts.totalNotAvailable,
      terminatedChannelCount: errorTracker.terminatedChannelIds.size,
      terminationFailureCount: errorTracker.terminationFailures.length,
      videoCount,
      monitorCompletedCount: monitor.videoCount.completed,
      unexpectedErrorCount: errorTracker.unexpectedErrorCount,
      httpForbiddenDetected,
      cookiesEnabled,
      anonymousRetry,
      autoRetryQueuedCount,
      subtitleFailureCount: errorTracker.subtitleFailureCount || 0,
      sponsorBlockFailureCount,
      incompleteWarningCount,
      incompleteErrorCount
    });
    const { debugFlags } = presentation;

    logger.debug({
      code,
      hasProcessedVideos: debugFlags.hasProcessedVideos,
      hasDownloadedNewVideos: debugFlags.hasDownloadedNewVideos,
      isWarningOnly: debugFlags.isWarningOnly,
      hasError: monitor.hasError,
      hasFailures: debugFlags.hasFailures,
      hasSuccesses: debugFlags.hasSuccesses,
      hasNonFatalPartialSuccess: debugFlags.hasNonFatalPartialSuccess,
      expectedSkipCount: errorTracker.expectedSkipCount,
      unexpectedErrorCount: errorTracker.unexpectedErrorCount,
      hasOnlyExpectedSkips: flags.hasOnlyExpectedSkips,
      hasOnlyHandledErrors: flags.hasOnlyHandledErrors,
      hasOnlySubtitleFailures: flags.hasOnlySubtitleFailures,
      terminatedChannelCount: errorTracker.terminatedChannelIds.size,
      successCount: videoData.length,
      failureCount: failedVideosList.length,
      finalState: debugFlags.finalState
    }, 'Final state determination');

    const { finalState, finalText, finalErrorCode } = presentation;

    // Make sure final counts are accurate
    if (monitor.videoCount.completed === 0 && videoData.length > 0 && (finalState === 'complete' || finalState === 'warning')) {
      monitor.videoCount.completed = videoData.length;
    }

    const isFinalError = finalState !== 'complete' && finalState !== 'warning';
    const finalProgress = monitor.snapshot(finalState);
    const finalPayload = {
      text: finalText,
      progress: finalProgress
    };

    // When this job belongs to a run, the run owns the summary and notification.
    const runActive = !skipJobTransition && downloadRunTracker.isActive(runId);

    // Only include finalSummary if this is the final completion (not an intermediate group)
    // For multi-group downloads, skipJobTransition=true means more groups are coming
    if (!skipJobTransition && !runActive) {
      finalPayload.finalSummary = {
        // Use actual videoData.length for successful downloads
        totalDownloaded: videoData.length,
        totalSkipped: monitor.videoCount.skipped || 0,
        totalFailed: reportableFailedVideos.length,
        totalAutoRetried: autoRetryQueuedCount,
        totalMembersOnly: listsSpecificVideos ? errorTracker.membersOnlyVideoIds.size : 0,
        ...perVideoCounts,
        totalTerminatedChannels: errorTracker.terminatedChannelIds.size,
        totalTerminationFailures: errorTracker.terminationFailures.length,
        failedVideos: reportableFailedVideos,
        incompleteVideos,
        diagnoses,
        terminatedChannels: [...errorTracker.terminatedChannels],
        terminationFailures: [...errorTracker.terminationFailures],
        jobType: jobType,
        completedAt: new Date().toISOString()
      };
    }

    if (finalState === 'terminated') {
      // Terminated jobs are warnings, not full errors
      finalPayload.warning = true;
      finalPayload.terminationReason = wasManuallyTerminated ? manualReason : timeoutController.shutdownReason;
    } else if (finalState === 'warning') {
      // Partial failures - some videos succeeded, some failed
      finalPayload.warning = true;
      if (finalErrorCode) {
        finalPayload.errorCode = finalErrorCode;
      }
    } else if (isFinalError) {
      // A saved-incomplete video that is the only issue is shown through its
      // finalSummary diagnosis, not as a generic failed download.
      const incompleteOnly = incompleteErrorCount > 0 &&
        reportableFailedVideos.length === 0 &&
        !botDetected;
      if (!incompleteOnly) {
        finalPayload.error = true;
      }
      if (finalErrorCode) {
        finalPayload.errorCode = finalErrorCode;
      }
    }

    MessageEmitter.emitMessage(
      'broadcast',
      null,
      'download',
      'downloadProgress',
      finalPayload
    );

    // Fold this job's totals into the run; it emits one aggregated summary + notification when its last job finishes.
    if (runActive) {
      const jobIssue = describeJobIssue(jobId, {
        wasManuallyTerminated,
        failuresHandedOff: autoRetryQueuedCount > 0 && reportableFailedVideos.length === 0 && !botDetected,
        incompleteOnly: isFinalError && incompleteErrorCount > 0 && reportableFailedVideos.length === 0 && !botDetected,
      });
      downloadRunTracker.recordJobResult(runId, jobId, {
        ...(jobIssue ? { jobIssue } : {}),
        totalDownloaded: videoData.length,
        totalSkipped: monitor.videoCount.skipped || 0,
        totalFailed: reportableFailedVideos.length,
        totalMembersOnly: errorTracker.membersOnlyVideoIds.size,
        ...perVideoCounts,
        failedVideos: reportableFailedVideos,
        incompleteVideos,
        diagnoses,
        terminatedChannels: [...errorTracker.terminatedChannels],
        terminationFailures: [...errorTracker.terminationFailures],
        videoData: videoData,
        jobType,
      });
    }

    // Send notification if download was successful and notifications are enabled
    // Skip notifications for intermediate groups (only send for final completion).
    // Diagnosed failure-only jobs also notify (the advice is the point), except
    // manual/timeout terminations where the user was already acting.
    const successOutcome = (finalState === 'complete' || finalState === 'warning') && !isFinalError;
    const diagnosedFailureOutcome = diagnoses.length > 0 && finalState !== 'terminated';
    // Only a failure that is nothing but the block stays quiet.
    const quietOutcome = quietBlockedFailure && !successOutcome
      && diagnoses.every((diagnosis) => failureAdvisor.isYoutubeBlock(diagnosis.key));
    if ((successOutcome || diagnosedFailureOutcome) && !quietOutcome && !skipJobTransition && !runActive) {
      notificationModule.sendDownloadNotification({
        finalSummary: finalPayload.finalSummary,
        videoData: videoData,
        channelName: monitor.currentChannelName
      }).catch(err => {
        logger.error({ err }, 'Failed to send notification');
        // Continue execution - don't crash if notification fails
      });
    }

    await runCompletionSideEffects({
      jobId,
      videoData,
      skipJobTransition,
      tempChannelsFile,
      onTempChannelsFileCleaned,
    });
  } catch (err) {
    // Finalization failed partway (e.g. DB outage). Without this catch the
    // promise never settles, the job stays 'In Progress' forever, and the
    // queue stalls.
    logger.error({ err, jobId }, 'Unexpected error finalizing download job');
    if (!terminalUpdateDone) {
      await jobModule.updateJob(jobId, {
        status: 'Error',
        endDate: Date.now(),
        output: 'Job finalization error: ' + err.message,
      }).catch((dbErr) => logger.debug({ err: dbErr, jobId }, 'Best-effort error update failed'));
    }
    if (!skipJobTransition) {
      jobModule.startNextJob().catch(err2 => {
        logger.error({ err: err2 }, 'Failed to start next job');
      });
    }
  }
}

module.exports = {
  finalizeDownloadJob,
  saveIntermediateGroupResults,
  persistCompletedVideosBeforeTerminalUpdate,
  stderrHasOnlyBenignWarnings,
};
