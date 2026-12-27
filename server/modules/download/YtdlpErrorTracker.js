const logger = require('../../logger');
const ytDlpRunner = require('../ytDlpRunner');
const { isNonFatalSponsorBlockError } = require('./ytdlpStderrSignals');

function isExpectedYtdlpSkipMessage(message = '') {
  const normalized = String(message);
  if (ytDlpRunner.isMembersOnlyError(normalized)) {
    return true;
  }
  const expectedPatterns = [
    /this live event will begin/i,
    /will begin in (?:a few moments|\d+)/i,
    /premiere (?:will begin|starts|is upcoming)/i,
    /premieres? in \d+/i,
    /pre[- ]release/i,
    /this video is not yet available/i,
    /release time of video is not known/i,
  ];

  return expectedPatterns.some(pattern => pattern.test(normalized));
}

// Narrower predicate than isExpectedYtdlpSkipMessage: only matches members-only
// patterns, not upcoming-premiere or pre-release ones. Used to decide whether
// to stamp channelvideos.availability with 'subscriber_only', which would be
// wrong for premiere/pre-release skips (those are temporary states).
function isMembersOnlyMessage(message = '') {
  return ytDlpRunner.isMembersOnlyError(message);
}

// yt-dlp prints this after a subtitle download fails; the video still downloads.
const SUBTITLE_DOWNLOAD_WARNING_PATTERN = /WARNING:\s*Unable to download video subtitles for/i;
// An empty HLS fragment is reported as this ERROR, then yt-dlp skips the
// fragment and still finishes the video file.
const FRAGMENT_DATA_ERROR_PATTERN = /^Did not get any data blocks\b/i;
const TOTAL_FRAGMENTS_PATTERN = /Total fragments:\s*(\d+)/i;
const SKIPPED_FRAGMENT_PATTERN = /\bSkipping fragment\s+(\d+)/i;

function extractYoutubeIdFromYtdlpError(message = '') {
  const match = String(message).match(/\[youtube\]\s+([a-zA-Z0-9_-]{11}):/);
  return match ? match[1] : null;
}

function extractChannelIdFromYtdlpError(message = '') {
  const match = String(message).match(/\[youtube:tab\]\s+(UC[a-zA-Z0-9_-]{22}):/);
  return match ? match[1] : null;
}

// yt-dlp starts an extractor's error with "[<extractor>] ". Only the video
// extractor, "[youtube]", reports on a video: a channel tab or a URL no YouTube
// extractor handles fails before any of its videos is reached. Other bracketed
// tags ("[download] Got error") do belong to the current video. yt-dlp prints
// "Unsupported URL: <url>" with no extractor name at all.
const NON_VIDEO_ERROR_PATTERN = /^(?:\[(?:youtube:[^\]]+|generic)\]|Unsupported URL:)/;

function isNonVideoError(message = '') {
  return NON_VIDEO_ERROR_PATTERN.test(String(message));
}

// Per-download classification and bookkeeping of yt-dlp ERROR lines.
// One instance per doDownload run.
class YtdlpErrorTracker {
  constructor({ persistMembersOnlyAvailability, persistTerminatedChannel, emitWarningMessage }) {
    this.persistMembersOnlyAvailability = persistMembersOnlyAvailability;
    this.persistTerminatedChannel = persistTerminatedChannel;
    this.emitWarningMessage = emitWarningMessage;

    this.failedVideos = new Map(); // youtubeId -> { url, error, youtubeId }
    // Count of yt-dlp errors that we treat as expected skips (members-only,
    // upcoming live, premiere, etc.). Only the count drives downstream
    // behavior; per-skip context goes to the structured log.
    this.expectedSkipCount = 0;
    // Set of youtube_id values that yt-dlp specifically rejected as
    // members-only. Tracked separately from expectedSkipCount so the final
    // summary can call out membership-gated skips (the user can't fix
    // those by waiting like with premieres). Set semantics dedupe across
    // stdout+stderr emitting the same error for one video (the persist
    // call itself is not deduped; it's idempotent).
    this.membersOnlyVideoIds = new Set();
    // The other expected skips: upcoming lives, premieres and pre-releases.
    this.upcomingVideoIds = new Set();
    // Count of yt-dlp errors that are NOT expected skips. Incremented in
    // both stdout and stderr handlers regardless of whether currentVideoId
    // is known, so unassociated errors still block the
    // "complete with only expected skips" classification.
    this.unexpectedErrorCount = 0;
    // Subtitle failures undone by handleWarningLine. yt-dlp still exits 1 for
    // them, so the finalizer needs this to tell a subtitle-only exit 1 from a
    // real partial failure.
    this.subtitleFailureCount = 0;
    // Path from the latest "[info] Writing video subtitles to:" line, until
    // the media download starts or the next video does. yt-dlp writes
    // subtitles before downloading the media, and an empty subtitle response
    // prints an ERROR with no WARNING after it while the video downloads.
    this.subtitleWritePath = null;
    // Per-video error categories, so a file that exists can be saved when its
    // errors were only subtitle and/or skipped-empty-fragment failures.
    this.subtitleErrorCounts = new Map();
    this.fragmentDataErrorCounts = new Map();
    this.otherErrorCounts = new Map();
    this.lastErrorCategory = null;
    // HLS fragment bookkeeping per video and stream (video/audio formats each
    // print their own Total fragments and skipped fragment numbers).
    this.fragmentStreamsByVideo = new Map();
    this.activeFragmentStream = null;
    this.sponsorBlockFailedVideoIds = new Set();
    // seenTerminatedChannelIds: sync dedupe across stdout/stderr.
    // terminatedChannelIds: only successful persists; drives hasOnlyHandledErrors.
    // terminatedChannels: rich entries for the summary, populated on success only.
    // terminationFailures: channel ids seen terminated but not
    //   auto-disabled (row missing or update threw). Surfaced
    //   separately so the multi-group finalizer can warn on them.
    // persistencePromises: awaited by the exit handler before final state.
    this.seenTerminatedChannelIds = new Set();
    this.terminatedChannelIds = new Set();
    this.terminatedChannels = [];
    this.terminationFailures = [];
    this.persistencePromises = [];
    this.currentVideoId = null; // Track the current video being processed
    this.lastErrorMessage = null; // Store the last error message seen
  }

  // Called when yt-dlp starts extracting a new URL; clears the per-video error.
  trackVideoStart(youtubeId) {
    this.currentVideoId = youtubeId;
    this.lastErrorMessage = null;
    this.lastErrorCategory = null;
    this.subtitleWritePath = null;
    this.activeFragmentStream = null;
  }

  // Called when a destination path reveals the video id (does not clear lastErrorMessage).
  trackVideoFromDestination(youtubeId) {
    this.currentVideoId = youtubeId;
  }

  trackSubtitleWrite(subtitlePath) {
    this.subtitleWritePath = subtitlePath;
  }

  // A subtitle download reports its own path as the destination; any other
  // destination is a media stream, which ends the subtitle step and starts a
  // new HLS fragment stream (video and audio formats are counted separately).
  trackDownloadDestination(destPath) {
    if (destPath !== this.subtitleWritePath) {
      this.subtitleWritePath = null;
      if (this.activeFragmentStream && this.activeFragmentStream.key === null) {
        this.activeFragmentStream.key = destPath;
      } else {
        this.startFragmentStream(destPath);
      }
    }
  }

  get sponsorBlockFailureCount() {
    return this.sponsorBlockFailedVideoIds.size;
  }

  recordExpectedSkip(reason, source) {
    this.expectedSkipCount += 1;
    logger.info({ youtubeId: this.currentVideoId, reason, source }, 'Expected video skip from yt-dlp');
  }

  startFragmentStream(key = null, totalFragments = null) {
    if (!this.currentVideoId) return null;
    let streams = this.fragmentStreamsByVideo.get(this.currentVideoId);
    if (!streams) {
      streams = [];
      this.fragmentStreamsByVideo.set(this.currentVideoId, streams);
    }
    let streamTotal = totalFragments;
    const previous = this.activeFragmentStream;
    if (
      streamTotal === null &&
      previous &&
      previous.key !== null &&
      previous.totalFragments !== null &&
      previous.skippedFragments.size === 0
    ) {
      // The Total fragments line arrived between a non-HLS stream's Destination
      // and the next HLS stream's Destination; move it to the new stream.
      streamTotal = previous.totalFragments;
      previous.totalFragments = null;
    }
    const stream = { key, totalFragments: streamTotal, skippedFragments: new Set() };
    streams.push(stream);
    this.activeFragmentStream = stream;
    return stream;
  }

  getFragmentStreams(youtubeId) {
    const streams = this.fragmentStreamsByVideo.get(youtubeId) || [];
    return streams
      .filter((stream) => stream.skippedFragments.size > 0)
      .map((stream) => ({
        skippedFragments: [...stream.skippedFragments].sort((a, b) => a - b),
        totalFragments: stream.totalFragments,
      }));
  }

  // Reads the non-error lines yt-dlp prints for HLS downloads. yt-dlp prints
  // "Total fragments" before "Destination:" for hlsnative, but accept either
  // order. Returns true when the line carried HLS fragment bookkeeping.
  handleFragmentLine(line) {
    const text = String(line || '');
    const totalMatch = text.match(TOTAL_FRAGMENTS_PATTERN);
    if (totalMatch) {
      if (!this.currentVideoId) return false;
      const total = Number(totalMatch[1]);
      const active = this.activeFragmentStream;
      if (active && active.key !== null && active.totalFragments === null && active.skippedFragments.size === 0) {
        active.totalFragments = total;
      } else {
        this.startFragmentStream(null, total);
      }
      return true;
    }
    const skippedMatch = text.match(SKIPPED_FRAGMENT_PATTERN);
    if (skippedMatch) {
      if (!this.currentVideoId) return false;
      if (!this.activeFragmentStream) this.startFragmentStream(null);
      this.activeFragmentStream.skippedFragments.add(Number(skippedMatch[1]));
      return true;
    }
    return false;
  }

  // Shared by stdout and stderr. Returns true when the line was consumed
  // by an expected skip, termination or optional SponsorBlock lookup, so the
  // caller can suppress it.
  handleErrorLine(line, source) {
    const errorMatch = line.match(/ERROR:\s*(.+)/);
    if (!errorMatch) return false;

    const errorMessage = errorMatch[1].trim();
    // With --ignore-errors this lookup can fail while the video still downloads.
    // A "Preprocessing:" error abandons the video and must remain a failure.
    if (isNonFatalSponsorBlockError(errorMessage)) {
      this.sponsorBlockFailedVideoIds.add(this.currentVideoId);
      logger.warn({ youtubeId: this.currentVideoId, error: errorMessage, source }, 'SponsorBlock lookup failed; video download continues');
      return true;
    }

    this.lastErrorMessage = errorMessage;

    if (isExpectedYtdlpSkipMessage(this.lastErrorMessage)) {
      this.recordExpectedSkip(this.lastErrorMessage, source);
      const skippedVideoId = extractYoutubeIdFromYtdlpError(this.lastErrorMessage) || this.currentVideoId;
      if (isMembersOnlyMessage(this.lastErrorMessage)) {
        if (skippedVideoId) {
          this.membersOnlyVideoIds.add(skippedVideoId);
          this.persistMembersOnlyAvailability(skippedVideoId);
        }
      } else if (skippedVideoId) {
        this.upcomingVideoIds.add(skippedVideoId);
      }
      return true;
    }

    if (ytDlpRunner.isTerminatedAccountError(this.lastErrorMessage)) {
      const channelId = extractChannelIdFromYtdlpError(this.lastErrorMessage);
      if (channelId) {
        if (!this.seenTerminatedChannelIds.has(channelId)) {
          this.seenTerminatedChannelIds.add(channelId);
          logger.warn({ channelId, source }, 'Detected terminated YouTube channel');

          // Broadcast after the lookup so we can name the uploader, not
          // the raw ID. Only mark as handled on success; persistence
          // failure stays in the unexpected-error branch so we don't
          // tell the user "disabled" when nothing was actually disabled.
          const lookupPromise = this.persistTerminatedChannel(channelId).then(row => {
            if (row) {
              this.terminatedChannelIds.add(channelId);
              this.terminatedChannels.push({
                channelId,
                uploader: row.uploader || null,
                url: row.url || null,
                terminatedAt: row.terminated_at || null
              });
              const displayName = row.uploader || channelId;
              this.emitWarningMessage(
                `Channel "${displayName}" was terminated or deleted on YouTube; scheduled downloads disabled`
              );
            } else {
              this.unexpectedErrorCount += 1;
              this.terminationFailures.push(channelId);
              logger.warn({ channelId, source }, 'Termination detected but could not be auto-disabled; channel will continue to retry');
              this.emitWarningMessage(
                `Channel ${channelId} was terminated or deleted on YouTube but could not be auto-disabled`
              );
            }
          });
          this.persistencePromises.push(lookupPromise);
        }
        return true;
      }
      // No channel id: fall through to the unexpected-error branch.
    }

    this.unexpectedErrorCount += 1;
    const errorLogMessage = source === 'stderr'
      ? 'Error detected in stderr'
      : 'Error detected during download';
    logger.warn({ error: this.lastErrorMessage, currentVideoId: this.currentVideoId }, errorLogMessage);
    // currentVideoId still names the last video of the previous channel here.
    // Recording this against it would drop a finished download from the
    // archive and download it again on every run.
    if (isNonVideoError(this.lastErrorMessage)) {
      return false;
    }
    if (this.currentVideoId) {
      const category = this.subtitleWritePath !== null
        ? 'subtitle'
        : FRAGMENT_DATA_ERROR_PATTERN.test(this.lastErrorMessage)
          ? 'fragmentData'
          : 'other';
      this.lastErrorCategory = category;
      const counts = category === 'subtitle'
        ? this.subtitleErrorCounts
        : category === 'fragmentData'
          ? this.fragmentDataErrorCounts
          : this.otherErrorCounts;
      counts.set(this.currentVideoId, (counts.get(this.currentVideoId) || 0) + 1);
    }
    if (this.currentVideoId && !this.failedVideos.has(this.currentVideoId)) {
      this.failedVideos.set(this.currentVideoId, {
        youtubeId: this.currentVideoId,
        error: this.lastErrorMessage,
        url: null
      });
      logger.info({ youtubeId: this.currentVideoId, error: this.lastErrorMessage }, 'Recorded video failure');
    }
    return false;
  }

  // yt-dlp prints the subtitle downloader's ERROR first, then this WARNING,
  // then still downloads the video. handleErrorLine already recorded that
  // ERROR as a failure of the current video; drop it here. Only the most
  // recent error is undone so an earlier real failure stays recorded.
  // Returns true when a failure was dropped.
  handleWarningLine(line, source) {
    if (!SUBTITLE_DOWNLOAD_WARNING_PATTERN.test(line)) return false;
    if (!this.currentVideoId) return false;

    const failure = this.failedVideos.get(this.currentVideoId);
    if (!failure || this.lastErrorMessage === null || failure.error !== this.lastErrorMessage) {
      return false;
    }

    this.failedVideos.delete(this.currentVideoId);
    const categoryCounts = this.lastErrorCategory === 'subtitle'
      ? this.subtitleErrorCounts
      : this.lastErrorCategory === 'fragmentData'
        ? this.fragmentDataErrorCounts
        : this.otherErrorCounts;
    const remaining = (categoryCounts.get(this.currentVideoId) || 0) - 1;
    if (remaining > 0) categoryCounts.set(this.currentVideoId, remaining);
    else categoryCounts.delete(this.currentVideoId);
    this.lastErrorCategory = null;
    this.unexpectedErrorCount -= 1;
    this.subtitleFailureCount += 1;
    this.lastErrorMessage = null;
    logger.warn(
      { youtubeId: this.currentVideoId, error: failure.error, source },
      'Subtitle download failed; video download continues and is not counted as failed'
    );
    return true;
  }

  // Called once the video's file is known to exist. When every error of the
  // video came during the subtitle step, drops its failure and counts those
  // errors as subtitle failures. Returns true when a failure was dropped.
  dropSubtitleOnlyFailure(youtubeId) {
    const subtitleErrors = this.subtitleErrorCounts.get(youtubeId);
    if (!subtitleErrors) return false;
    if (this.fragmentDataErrorCounts.get(youtubeId) || this.otherErrorCounts.get(youtubeId)) return false;

    const failure = this.failedVideos.get(youtubeId);
    this.failedVideos.delete(youtubeId);
    this.subtitleErrorCounts.delete(youtubeId);
    this.unexpectedErrorCount -= subtitleErrors;
    this.subtitleFailureCount += subtitleErrors;
    logger.warn(
      { youtubeId, error: failure.error, subtitleErrors },
      'Subtitle download failed; video downloaded and is not counted as failed'
    );
    return true;
  }

  // Returns the skipped fragment numbers and per-stream lengths when every
  // non-subtitle error of this video was an empty-fragment error and fragments
  // were skipped.
  getFragmentSkipFailure(youtubeId) {
    if (!this.fragmentDataErrorCounts.get(youtubeId) || !this.failedVideos.has(youtubeId)) {
      return null;
    }
    if (this.otherErrorCounts.get(youtubeId)) return null;
    const streams = this.getFragmentStreams(youtubeId);
    if (streams.length === 0) return null;
    const skippedFragments = [...new Set(streams.flatMap((stream) => stream.skippedFragments))]
      .sort((a, b) => a - b);
    return {
      skippedFragments,
      totalFragments: streams.length === 1 ? streams[0].totalFragments : null,
      streams,
    };
  }

  // Called once the video's file is confirmed when Youtarr is not retrying it:
  // drops the empty-fragment failure so the video is saved as downloaded.
  dropFragmentSkipOnlyFailure(youtubeId) {
    const summary = this.getFragmentSkipFailure(youtubeId);
    if (!summary) return null;
    const subtitleErrors = this.subtitleErrorCounts.get(youtubeId) || 0;
    const fragmentErrors = this.fragmentDataErrorCounts.get(youtubeId) || 0;
    const failure = this.failedVideos.get(youtubeId);
    this.failedVideos.delete(youtubeId);
    this.subtitleErrorCounts.delete(youtubeId);
    this.fragmentDataErrorCounts.delete(youtubeId);
    this.unexpectedErrorCount -= subtitleErrors + fragmentErrors;
    this.subtitleFailureCount += subtitleErrors;
    logger.warn(
      { youtubeId, error: failure.error, ...summary },
      'Skipped HLS fragments only; video downloaded and is not counted as failed'
    );
    return summary;
  }

  // Barrier before final-state derivation so the final broadcast can name
  // uploaders instead of raw channel IDs.
  async settlePersistence() {
    if (this.persistencePromises.length > 0) {
      await Promise.allSettled(this.persistencePromises);
    }
  }
}

module.exports = {
  YtdlpErrorTracker,
  isExpectedYtdlpSkipMessage,
  isMembersOnlyMessage,
  extractYoutubeIdFromYtdlpError,
  extractChannelIdFromYtdlpError,
};
