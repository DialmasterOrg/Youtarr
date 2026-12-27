// Pure decision functions for a finished yt-dlp run. No I/O; the executor
// performs all persistence and emission based on what these return.

const { KIND, adviceFor, botCheckText } = require('../youtubeBlockAdvice');

function describeSponsorBlockFailures(count) {
  return `SponsorBlock unavailable for ${count} video${count !== 1 ? 's' : ''}`;
}

function describeIncompleteDownloads(count) {
  return `${count} video${count !== 1 ? 's' : ''} downloaded with missing fragments`;
}

function computeOutcomeFlags({
  code,
  expectedSkipCount,
  terminatedChannelCount,
  failedCount,
  unexpectedErrorCount,
  botDetected,
  httpForbiddenDetected,
  subtitleFailureCount = 0,
  sponsorBlockFailureCount = 0,
  incompleteWarningCount = 0,
  incompleteErrorCount = 0
}) {
  // yt-dlp exited with code 1 only because every error it emitted was an
  // expected skip (members-only, upcoming live, premiere, etc.). Treat
  // these as a clean completion rather than a failure. unexpectedErrorCount
  // catches real ERRORs that miss failedVideosList because currentVideoId
  // was null (covers both stdout and stderr). monitor.hasError on its own
  // would only catch the stdout path.
  const hasIncomplete = incompleteWarningCount > 0 || incompleteErrorCount > 0;
  const hasOnlyExpectedSkips = code === 1 &&
    expectedSkipCount > 0 &&
    sponsorBlockFailureCount === 0 &&
    !hasIncomplete &&
    failedCount === 0 &&
    unexpectedErrorCount === 0 &&
    !botDetected &&
    !httpForbiddenDetected;

  // Like hasOnlyExpectedSkips but also admits recognized terminations and
  // non-fatal SponsorBlock lookups.
  // Mixed failure modes still report as an error.
  const hasOnlyHandledErrors = code === 1 &&
    (expectedSkipCount > 0 || terminatedChannelCount > 0 || sponsorBlockFailureCount > 0) &&
    incompleteErrorCount === 0 &&
    failedCount === 0 &&
    unexpectedErrorCount === 0 &&
    !botDetected &&
    !httpForbiddenDetected;

  // yt-dlp exits 1 after any ERROR line, even a subtitle fetch that gave up
  // while the video downloaded fine. When that's all that went wrong, the job
  // is a warning-shaped success, not a partial failure.
  const hasOnlySubtitleFailures = code === 1 &&
    subtitleFailureCount > 0 &&
    incompleteErrorCount === 0 &&
    expectedSkipCount === 0 &&
    terminatedChannelCount === 0 &&
    failedCount === 0 &&
    unexpectedErrorCount === 0 &&
    !botDetected &&
    !httpForbiddenDetected;

  // A small gap of skipped HLS fragments, with the video saved, is also a
  // warning-shaped success.
  const hasOnlyIncompleteWarnings = code === 1 &&
    incompleteWarningCount > 0 &&
    incompleteErrorCount === 0 &&
    terminatedChannelCount === 0 &&
    failedCount === 0 &&
    unexpectedErrorCount === 0 &&
    !botDetected &&
    !httpForbiddenDetected;

  return { hasOnlyExpectedSkips, hasOnlyHandledErrors, hasOnlySubtitleFailures, hasOnlyIncompleteWarnings };
}

function describeNonZeroExit({
  code,
  signal,
  videoCount,
  videoDataCount,
  terminatedChannelCount,
  httpForbiddenDetected,
  cookiesEnabled = false,
  anonymousRetry = false,
  flags,
  failureDetails,
  subtitleFailureCount = 0,
  sponsorBlockFailureCount = 0,
  incompleteWarningCount = 0,
  incompleteErrorCount = 0,
  failedCount = 0,
  autoRetryQueuedCount = 0
}) {
  let status = signal === 'SIGKILL' ? 'Killed' : 'Error';
  const hasPartialSuccess = code === 1 && videoDataCount > 0;
  let output;
  let notes;
  let errorCode;

  if (flags.hasOnlyExpectedSkips && terminatedChannelCount === 0) {
    status = 'Complete';
    output = `${videoCount} videos.`;
  } else if (flags.hasOnlyHandledErrors && terminatedChannelCount > 0) {
    // Code 1 but every error was recognized: warning-shaped success.
    output = `${videoCount} videos, ${terminatedChannelCount} channel${terminatedChannelCount !== 1 ? 's' : ''} marked terminated or deleted.`;
    notes = [
      `${terminatedChannelCount} channel${terminatedChannelCount !== 1 ? 's' : ''} terminated or deleted on YouTube`,
      incompleteWarningCount > 0 ? describeIncompleteDownloads(incompleteWarningCount) : null,
    ].filter(Boolean).join('; ');
  } else if (
    flags.hasOnlySubtitleFailures ||
    flags.hasOnlyIncompleteWarnings ||
    (flags.hasOnlyHandledErrors && sponsorBlockFailureCount > 0)
  ) {
    output = `${videoCount} videos.`;
    const notesParts = [];
    if (subtitleFailureCount > 0) {
      notesParts.push(`${subtitleFailureCount} subtitle download${subtitleFailureCount !== 1 ? 's' : ''} failed; the videos themselves downloaded`);
    }
    if (incompleteWarningCount > 0) {
      notesParts.push(describeIncompleteDownloads(incompleteWarningCount));
    }
    if (notesParts.length > 0) notes = notesParts.join('; ');
  } else if (incompleteErrorCount > 0) {
    status = 'Error';
    const problemParts = ['downloaded incomplete'];
    if (incompleteWarningCount > 0) problemParts.push(describeIncompleteDownloads(incompleteWarningCount));
    if (httpForbiddenDetected) problemParts.push('YouTube returned HTTP 403 (Forbidden)');
    if (failedCount > 0) problemParts.push(`${failedCount} failed`);
    if (autoRetryQueuedCount > 0) problemParts.push(`${autoRetryQueuedCount} queued for auto-retry`);
    output = `${videoCount} videos. Error: ${problemParts.join(', ')}`;
    const notesParts = [`${incompleteErrorCount} video${incompleteErrorCount !== 1 ? 's' : ''} downloaded incomplete`];
    if (incompleteWarningCount > 0) notesParts.push(describeIncompleteDownloads(incompleteWarningCount));
    if (httpForbiddenDetected) {
      notesParts.push(adviceFor(KIND.HTTP_403, { cookiesEnabled, anonymousRetry }).message);
      errorCode = anonymousRetry
        ? 'NO_COOKIES_FALLBACK_FAILED'
        : 'COOKIES_RECOMMENDED';
    }
    if (failedCount > 0) notesParts.push(`${failedCount} failed`);
    if (autoRetryQueuedCount > 0) notesParts.push(`${autoRetryQueuedCount} queued for auto-retry`);
    notes = notesParts.join('; ');
  } else if (httpForbiddenDetected) {
    // The note is the diagnosis the failed videos get, so the two agree.
    output = `${videoCount} videos. Error: YouTube returned HTTP 403 (Forbidden)`;
    notes = adviceFor(KIND.HTTP_403, { cookiesEnabled, anonymousRetry }).message;
    if (incompleteWarningCount > 0) {
      const incompleteNote = describeIncompleteDownloads(incompleteWarningCount);
      output += `, ${incompleteNote}`;
      notes += `; ${incompleteNote}`;
    }
    errorCode = anonymousRetry
      ? 'NO_COOKIES_FALLBACK_FAILED'
      : 'COOKIES_RECOMMENDED';
  } else {
    // Failed with other error
    output = `${videoCount} videos. Error: Command exited with code ${code}`;

    // Add stall detection note if applicable
    const failureReason = failureDetails && failureDetails.stalled
      ? `stall detected at ${failureDetails.progress.percent.toFixed(1)}% (${Math.round(
        failureDetails.progress.speedBytesPerSecond / 1024
      )} KiB/s)`
      : signal || `exit ${code}`;
    notes = hasPartialSuccess
      ? `Some videos failed (${failureReason})`
      : `Download failed (${failureReason})`;
    if (incompleteWarningCount > 0) {
      notes += `; ${describeIncompleteDownloads(incompleteWarningCount)}`;
    }
  }

  if (sponsorBlockFailureCount > 0) {
    const sponsorBlockNote = describeSponsorBlockFailures(sponsorBlockFailureCount);
    notes = notes ? `${notes}; ${sponsorBlockNote}` : sponsorBlockNote;
  }

  return { status, output, notes, errorCode, hasPartialSuccess };
}

function resolveTerminalStatus({ status, flags, terminatedChannelCount, hasPartialSuccess, incompleteErrorCount = 0 }) {
  let terminalStatus = status;
  if (status === 'Error' && incompleteErrorCount > 0) {
    terminalStatus = 'Error';
  } else if (flags.hasOnlyHandledErrors && terminatedChannelCount > 0) {
    terminalStatus = 'Complete with Warnings';
  } else if (flags.hasOnlyExpectedSkips) {
    terminalStatus = 'Complete';
  } else if (
    hasPartialSuccess ||
    flags.hasOnlySubtitleFailures ||
    flags.hasOnlyHandledErrors ||
    flags.hasOnlyIncompleteWarnings
  ) {
    terminalStatus = 'Complete with Warnings';
  }
  return terminalStatus;
}

function resolveFinalPresentation({
  code,
  jobErrorCode,
  wasTerminated,
  terminationReason,
  botDetected,
  monitorHasError,
  flags,
  videoDataCount,
  failedCount,
  skippedCount,
  alreadyDownloadedCount = 0,
  notAvailableCount = 0,
  terminatedChannelCount,
  terminationFailureCount,
  videoCount,
  monitorCompletedCount,
  unexpectedErrorCount,
  httpForbiddenDetected,
  cookiesEnabled = false,
  anonymousRetry = false,
  // Failures already handed off to a queued auto-retry job. Affects only the
  // presented text; state derivation still counts them as failures.
  autoRetryQueuedCount = 0,
  subtitleFailureCount = 0,
  sponsorBlockFailureCount = 0,
  incompleteWarningCount = 0,
  incompleteErrorCount = 0
}) {
  // Consider it successful if:
  // - Exit code is 0 (normal success), OR
  // - Exit code is 1 with stderr warnings but videos were processed (yt-dlp returns 1 for warnings)
  // - We found new video files that were downloaded
  // Only treat as real error if exit code > 1, was killed, or nothing was processed
  const hasProcessedVideos = (monitorCompletedCount > 0 || skippedCount > 0);
  const hasDownloadedNewVideos = videoCount > 0;
  const isWarningOnly = (code === 1 && !monitorHasError && (hasProcessedVideos || hasDownloadedNewVideos));

  // If videos failed but some succeeded, treat as warning rather than complete error
  const hasFailures = failedCount > 0;
  const hasSuccesses = videoDataCount > 0;
  const hasNonFatalPartialSuccess = code === 1 && hasSuccesses;

  const hasOnlySuccessfulTerminationsOnCleanExit = code === 0 &&
    terminatedChannelCount > 0 &&
    failedCount === 0 &&
    unexpectedErrorCount === 0 &&
    !botDetected &&
    !httpForbiddenDetected;

  let finalState;
  if (incompleteErrorCount > 0) {
    finalState = 'error';
  } else if (
    (flags.hasOnlyHandledErrors && (terminatedChannelCount > 0 || sponsorBlockFailureCount > 0)) ||
    hasOnlySuccessfulTerminationsOnCleanExit ||
    flags.hasOnlyIncompleteWarnings
  ) {
    // Handled terminations, optional SponsorBlock lookups and small skipped-fragment gaps are warnings.
    finalState = 'warning';
  } else if (code === 0 || flags.hasOnlyExpectedSkips) {
    finalState = hasFailures || sponsorBlockFailureCount > 0 || incompleteWarningCount > 0 ? 'warning' : 'complete';
  } else if (isWarningOnly || hasNonFatalPartialSuccess) {
    finalState = 'warning';
  } else {
    finalState = 'error';
  }

  // The executor logs these intermediates (plus the pre-override finalState)
  // in its 'Final state determination' debug entry.
  const debugFlags = {
    hasProcessedVideos,
    hasDownloadedNewVideos,
    isWarningOnly,
    hasFailures,
    hasSuccesses,
    hasNonFatalPartialSuccess,
    finalState
  };

  let finalText;
  let finalErrorCode = jobErrorCode;
  if (wasTerminated) {
    finalState = 'terminated';
    const completedCount = videoDataCount;
    finalText = `Download terminated: ${terminationReason}. ${completedCount} video${completedCount !== 1 ? 's' : ''} completed successfully.`;
  } else if (botDetected) {
    finalState = 'failed';
    finalErrorCode = anonymousRetry
      ? 'NO_COOKIES_FALLBACK_FAILED'
      : 'COOKIES_REQUIRED';
    finalText = `Download failed: ${botCheckText({ cookiesEnabled, anonymousRetry })}`;
  } else if (monitorHasError && finalState === 'complete' && !flags.hasOnlyHandledErrors) {
    // Don't let a recognized termination flip the state back to error
    // via DownloadProgressMonitor's broad hasError flag.
    finalState = 'error';
    finalText = 'Download failed';
  } else if (finalState === 'complete' || finalState === 'warning') {
    const actualCount = videoDataCount;

    const parts = [];
    if (actualCount > 0) {
      parts.push(`${actualCount} video${actualCount !== 1 ? 's' : ''} downloaded`);
    }
    // Failures handed to a queued auto-retry are reported under the retry
    // part only, matching finalSummary's totalFailed/totalAutoRetried split.
    const reportedFailedCount = Math.max(0, failedCount - autoRetryQueuedCount);
    if (reportedFailedCount > 0) {
      parts.push(`${reportedFailedCount} failed`);
    }
    if (autoRetryQueuedCount > 0) {
      parts.push(`${autoRetryQueuedCount} queued for auto-retry`);
    }
    if (alreadyDownloadedCount > 0) {
      parts.push(`${alreadyDownloadedCount} already downloaded`);
    }
    if (notAvailableCount > 0) {
      parts.push(`${notAvailableCount} not available`);
    }
    if (terminatedChannelCount > 0) {
      parts.push(`${terminatedChannelCount} channel${terminatedChannelCount !== 1 ? 's' : ''} marked terminated or deleted`);
    }
    if (terminationFailureCount > 0) {
      parts.push(`${terminationFailureCount} terminated or deleted channel${terminationFailureCount !== 1 ? 's' : ''} could not be auto-disabled`);
    }
    if (subtitleFailureCount > 0) {
      parts.push(`${subtitleFailureCount} subtitle download${subtitleFailureCount !== 1 ? 's' : ''} failed`);
    }
    if (sponsorBlockFailureCount > 0) {
      parts.push(describeSponsorBlockFailures(sponsorBlockFailureCount));
    }
    if (incompleteWarningCount > 0) {
      parts.push(describeIncompleteDownloads(incompleteWarningCount));
    }
    if (incompleteErrorCount > 0) {
      parts.push(`${incompleteErrorCount} video${incompleteErrorCount !== 1 ? 's' : ''} downloaded incomplete`);
    }

    if (parts.length > 0) {
      const warningOnly = flags.hasOnlySubtitleFailures ||
        flags.hasOnlyIncompleteWarnings ||
        ((sponsorBlockFailureCount > 0 || incompleteWarningCount > 0) && !hasFailures && incompleteErrorCount === 0 && unexpectedErrorCount === 0);
      const statusText = finalState !== 'warning'
        ? 'completed'
        : warningOnly
          ? 'completed with warnings' : 'completed with errors';
      finalText = `Download ${statusText}: ${parts.join(', ')}`;
    } else {
      finalText = 'Download completed: No new videos to download';
    }
  } else if (incompleteErrorCount > 0) {
    const parts = [`${incompleteErrorCount} video${incompleteErrorCount !== 1 ? 's' : ''} downloaded incomplete`];
    if (incompleteWarningCount > 0) parts.push(describeIncompleteDownloads(incompleteWarningCount));
    if (httpForbiddenDetected) parts.push('YouTube returned HTTP 403 (Forbidden)');
    const reportedFailedCount = Math.max(0, failedCount - autoRetryQueuedCount);
    if (reportedFailedCount > 0) parts.push(`${reportedFailedCount} failed`);
    if (autoRetryQueuedCount > 0) parts.push(`${autoRetryQueuedCount} queued for auto-retry`);
    finalText = `Download incomplete: ${parts.join(', ')}`;
  } else if (autoRetryQueuedCount > 0) {
    finalText = `Download failed: ${autoRetryQueuedCount} video${autoRetryQueuedCount !== 1 ? 's' : ''} queued for auto-retry`;
    const remainingFailedCount = Math.max(0, failedCount - autoRetryQueuedCount);
    if (remainingFailedCount > 0) {
      finalText += `, ${remainingFailedCount} other failure${remainingFailedCount !== 1 ? 's' : ''}`;
    }
  } else {
    finalText = 'Download failed';
  }

  return { finalState, finalText, finalErrorCode, debugFlags };
}

function buildJobDataPayload({
  videoData,
  failedVideosList,
  incompleteVideos,
  terminatedChannels,
  terminatedChannelIds,
  terminationFailures,
  diagnoses
}) {
  return {
    videos: videoData || [],
    failedVideos: failedVideosList || [],
    incompleteVideos: incompleteVideos || [],
    diagnoses: diagnoses || [],
    terminatedChannels: [...terminatedChannels],
    totalTerminatedChannels: terminatedChannelIds.size,
    terminationFailures: [...terminationFailures],
    totalTerminationFailures: terminationFailures.length
  };
}

module.exports = {
  describeSponsorBlockFailures,
  describeIncompleteDownloads,
  computeOutcomeFlags,
  describeNonZeroExit,
  resolveTerminalStatus,
  resolveFinalPresentation,
  buildJobDataPayload
};
