const {
  computeOutcomeFlags,
  describeNonZeroExit,
  resolveTerminalStatus,
  resolveFinalPresentation,
  buildJobDataPayload
} = require('../downloadStatusResolver');
// The wording itself is tested with youtubeBlockAdvice; these tests check
// that the resolver picks the text for the right kind and cookie state.
const { KIND, adviceFor, botCheckText } = require('../../youtubeBlockAdvice');

describe('downloadStatusResolver', () => {
  describe('computeOutcomeFlags', () => {
    const baseInput = {
      code: 1,
      expectedSkipCount: 0,
      terminatedChannelCount: 0,
      failedCount: 0,
      unexpectedErrorCount: 0,
      botDetected: false,
      httpForbiddenDetected: false
    };

    it('treats exit 1 with only expected skips as both flags true', () => {
      const flags = computeOutcomeFlags({ ...baseInput, expectedSkipCount: 2 });
      expect(flags).toEqual({ hasOnlyExpectedSkips: true, hasOnlyHandledErrors: true, hasOnlySubtitleFailures: false, hasOnlyIncompleteWarnings: false });
    });

    it('returns both flags false when skips are mixed with unexpected errors', () => {
      const flags = computeOutcomeFlags({ ...baseInput, expectedSkipCount: 2, unexpectedErrorCount: 1 });
      expect(flags).toEqual({ hasOnlyExpectedSkips: false, hasOnlyHandledErrors: false, hasOnlySubtitleFailures: false, hasOnlyIncompleteWarnings: false });
    });

    it('returns both flags false when skips are mixed with failed videos', () => {
      const flags = computeOutcomeFlags({ ...baseInput, expectedSkipCount: 2, failedCount: 1 });
      expect(flags).toEqual({ hasOnlyExpectedSkips: false, hasOnlyHandledErrors: false, hasOnlySubtitleFailures: false, hasOnlyIncompleteWarnings: false });
    });

    it('treats terminations-only as handled errors but not expected skips', () => {
      const flags = computeOutcomeFlags({ ...baseInput, terminatedChannelCount: 1 });
      expect(flags).toEqual({ hasOnlyExpectedSkips: false, hasOnlyHandledErrors: true, hasOnlySubtitleFailures: false, hasOnlyIncompleteWarnings: false });
    });

    it('forces both flags false when bot detection fired', () => {
      const flags = computeOutcomeFlags({ ...baseInput, expectedSkipCount: 2, terminatedChannelCount: 1, botDetected: true });
      expect(flags).toEqual({ hasOnlyExpectedSkips: false, hasOnlyHandledErrors: false, hasOnlySubtitleFailures: false, hasOnlyIncompleteWarnings: false });
    });

    it('forces both flags false when HTTP 403 was detected', () => {
      const flags = computeOutcomeFlags({ ...baseInput, expectedSkipCount: 2, terminatedChannelCount: 1, httpForbiddenDetected: true });
      expect(flags).toEqual({ hasOnlyExpectedSkips: false, hasOnlyHandledErrors: false, hasOnlySubtitleFailures: false, hasOnlyIncompleteWarnings: false });
    });

    it('returns both flags false on exit code 0', () => {
      const flags = computeOutcomeFlags({ ...baseInput, code: 0, expectedSkipCount: 2, terminatedChannelCount: 1 });
      expect(flags).toEqual({ hasOnlyExpectedSkips: false, hasOnlyHandledErrors: false, hasOnlySubtitleFailures: false, hasOnlyIncompleteWarnings: false });
    });

    it('flags exit 1 as subtitle-failures-only when nothing else went wrong', () => {
      const flags = computeOutcomeFlags({ ...baseInput, subtitleFailureCount: 1 });
      expect(flags).toEqual({ hasOnlyExpectedSkips: false, hasOnlyHandledErrors: false, hasOnlySubtitleFailures: true, hasOnlyIncompleteWarnings: false });
    });

    it('does not flag subtitle-failures-only when a video also failed', () => {
      const flags = computeOutcomeFlags({ ...baseInput, subtitleFailureCount: 1, failedCount: 1 });
      expect(flags.hasOnlySubtitleFailures).toBe(false);
    });

    it('does not flag subtitle-failures-only on a clean exit', () => {
      const flags = computeOutcomeFlags({ ...baseInput, code: 0, subtitleFailureCount: 1 });
      expect(flags.hasOnlySubtitleFailures).toBe(false);
    });

    it('flags exit 1 as incomplete-warnings-only when a small skipped-fragment gap was saved', () => {
      const flags = computeOutcomeFlags({ ...baseInput, incompleteWarningCount: 1 });
      expect(flags.hasOnlyIncompleteWarnings).toBe(true);
      expect(flags.hasOnlySubtitleFailures).toBe(false);
    });

    it('does not hide other failures behind skipped-fragment warnings', () => {
      expect(computeOutcomeFlags({ ...baseInput, incompleteWarningCount: 1, failedCount: 1 })
        .hasOnlyIncompleteWarnings).toBe(false);
      expect(computeOutcomeFlags({ ...baseInput, incompleteWarningCount: 1, incompleteErrorCount: 1 })
        .hasOnlyIncompleteWarnings).toBe(false);
    });

    it('keeps SponsorBlock failures as handled warnings when mixed with expected skips', () => {
      const flags = computeOutcomeFlags({ ...baseInput, sponsorBlockFailureCount: 2, expectedSkipCount: 1 });
      expect(flags).toMatchObject({ hasOnlyExpectedSkips: false, hasOnlyHandledErrors: true });
    });

    it.each([
      { failedCount: 1 }, { unexpectedErrorCount: 1 }, { botDetected: true },
      { httpForbiddenDetected: true }, { code: 2 }
    ])('does not hide real failures behind a SponsorBlock warning: %j', (failure) => {
      const flags = computeOutcomeFlags({ ...baseInput, sponsorBlockFailureCount: 1, ...failure });
      expect(flags.hasOnlyHandledErrors).toBe(false);
    });
  });

  describe('describeNonZeroExit', () => {
    const noFlags = { hasOnlyExpectedSkips: false, hasOnlyHandledErrors: false };
    const baseInput = {
      code: 1,
      signal: null,
      videoCount: 0,
      videoDataCount: 0,
      terminatedChannelCount: 0,
      httpForbiddenDetected: false,
      flags: noFlags,
      failureDetails: null
    };

    it('describes both optional subtitle and SponsorBlock failures', () => {
      const result = describeNonZeroExit({
        ...baseInput, videoCount: 2, videoDataCount: 2,
        subtitleFailureCount: 1, sponsorBlockFailureCount: 2,
        flags: { hasOnlyHandledErrors: true, hasOnlySubtitleFailures: true }
      });
      expect(result.notes).toBe('1 subtitle download failed; the videos themselves downloaded; SponsorBlock unavailable for 2 videos');
    });

    it('reports status Killed when the process was SIGKILLed', () => {
      const result = describeNonZeroExit({ ...baseInput, code: 137, signal: 'SIGKILL' });
      expect(result.status).toBe('Killed');
    });

    it('upgrades to Complete when only expected skips occurred with no terminations', () => {
      const result = describeNonZeroExit({
        ...baseInput,
        videoCount: 3,
        flags: { hasOnlyExpectedSkips: true, hasOnlyHandledErrors: true }
      });
      expect(result.status).toBe('Complete');
      expect(result.output).toBe('3 videos.');
      expect(result.notes).toBeUndefined();
      expect(result.errorCode).toBeUndefined();
    });

    it('describes handled terminations in output and notes', () => {
      const result = describeNonZeroExit({
        ...baseInput,
        videoCount: 5,
        terminatedChannelCount: 2,
        flags: { hasOnlyExpectedSkips: false, hasOnlyHandledErrors: true }
      });
      expect(result.status).toBe('Error');
      expect(result.output).toBe('5 videos, 2 channels marked terminated or deleted.');
      expect(result.notes).toBe('2 channels terminated or deleted on YouTube');
    });

    it('prefers the handled-terminations branch over skips-only Complete when channels were terminated', () => {
      const result = describeNonZeroExit({
        ...baseInput,
        videoCount: 3,
        terminatedChannelCount: 2,
        flags: { hasOnlyExpectedSkips: true, hasOnlyHandledErrors: true }
      });
      expect(result.status).toBe('Error');
      expect(result.output).toBe('3 videos, 2 channels marked terminated or deleted.');
      expect(result.notes).toBe('2 channels terminated or deleted on YouTube');
    });

    it('uses singular wording for a single terminated channel', () => {
      const result = describeNonZeroExit({
        ...baseInput,
        videoCount: 1,
        terminatedChannelCount: 1,
        flags: { hasOnlyExpectedSkips: false, hasOnlyHandledErrors: true }
      });
      expect(result.output).toBe('1 videos, 1 channel marked terminated or deleted.');
      expect(result.notes).toBe('1 channel terminated or deleted on YouTube');
    });

    it('recommends cookies when HTTP 403 was detected without cookies configured', () => {
      const result = describeNonZeroExit({ ...baseInput, videoCount: 2, httpForbiddenDetected: true });
      expect(result.errorCode).toBe('COOKIES_RECOMMENDED');
      expect(result.output).toBe('2 videos. Error: YouTube returned HTTP 403 (Forbidden)');
      expect(result.notes).toBe(adviceFor(KIND.HTTP_403, { cookiesEnabled: false }).message);
    });

    it('notes the stale-cookie diagnosis when HTTP 403 hit a run that used cookies', () => {
      const result = describeNonZeroExit({
        ...baseInput,
        videoCount: 2,
        httpForbiddenDetected: true,
        cookiesEnabled: true
      });
      expect(result.errorCode).toBe('COOKIES_RECOMMENDED');
      expect(result.notes).toBe(adviceFor(KIND.HTTP_403, { cookiesEnabled: true }).message);
    });

    it('uses no-cookies fallback advice for HTTP 403 during an anonymous retry', () => {
      const result = describeNonZeroExit({
        ...baseInput,
        videoCount: 2,
        httpForbiddenDetected: true,
        cookiesEnabled: false,
        anonymousRetry: true
      });

      expect(result.errorCode).toBe('NO_COOKIES_FALLBACK_FAILED');
      expect(result.output).toBe('2 videos. Error: YouTube returned HTTP 403 (Forbidden)');
      expect(result.notes).toMatch(/no-cookies fallback/i);
      expect(result.notes).toMatch(/genuinely unavailable/i);
      expect(result.notes).not.toMatch(/configure.*cookies|set.*cookies|enable.*cookies|re-export/i);
    });

    it('recommends refreshing or disabling cookies when HTTP 403 was detected with cookies enabled', () => {
      const result = describeNonZeroExit({
        ...baseInput,
        videoCount: 2,
        httpForbiddenDetected: true,
        cookiesEnabled: true
      });
      expect(result.errorCode).toBe('COOKIES_RECOMMENDED');
      expect(result.output).toBe('2 videos. Error: YouTube returned HTTP 403 (Forbidden)');
      expect(result.notes).toMatch(/re-export fresh cookies/i);
      expect(result.notes).toMatch(/disable cookies/i);
      expect(result.notes).not.toMatch(/configure cookies/i);
    });

    it('describes a generic failure with the exit code when nothing succeeded', () => {
      const result = describeNonZeroExit({ ...baseInput, code: 2, videoCount: 4 });
      expect(result.output).toBe('4 videos. Error: Command exited with code 2');
      expect(result.notes).toBe('Download failed (exit 2)');
      expect(result.errorCode).toBeUndefined();
    });

    it('notes partial failure when some videos succeeded on exit 1', () => {
      const result = describeNonZeroExit({ ...baseInput, videoCount: 4, videoDataCount: 2 });
      expect(result.notes).toBe('Some videos failed (exit 1)');
    });

    it('describes subtitle-only failures without calling the videos failed', () => {
      const result = describeNonZeroExit({
        ...baseInput,
        videoCount: 2,
        videoDataCount: 2,
        subtitleFailureCount: 2,
        flags: { ...noFlags, hasOnlySubtitleFailures: true }
      });
      expect(result.output).toBe('2 videos.');
      expect(result.notes).toBe('2 subtitle downloads failed; the videos themselves downloaded');
      expect(result.errorCode).toBeUndefined();
    });

    it('uses singular wording for a single subtitle failure', () => {
      const result = describeNonZeroExit({
        ...baseInput,
        videoCount: 1,
        videoDataCount: 1,
        subtitleFailureCount: 1,
        flags: { ...noFlags, hasOnlySubtitleFailures: true }
      });
      expect(result.notes).toBe('1 subtitle download failed; the videos themselves downloaded');
    });

    it('includes stall detection details in the failure reason', () => {
      const result = describeNonZeroExit({
        ...baseInput,
        code: 2,
        failureDetails: {
          stalled: true,
          progress: { percent: 45.67, speedBytesPerSecond: 10240 }
        }
      });
      expect(result.notes).toBe('Download failed (stall detected at 45.7% (10 KiB/s))');
    });

    it('uses the signal as the failure reason when present', () => {
      const result = describeNonZeroExit({ ...baseInput, code: 143, signal: 'SIGTERM' });
      expect(result.notes).toBe('Download failed (SIGTERM)');
    });

    it('keeps the missing-fragment note when a small gap is mixed with expected skips or SponsorBlock', () => {
      const withExpectedSkip = describeNonZeroExit({
        ...baseInput,
        videoCount: 2,
        videoDataCount: 1,
        incompleteWarningCount: 1,
        expectedSkipCount: 1,
        flags: computeOutcomeFlags({
          code: 1,
          expectedSkipCount: 1,
          terminatedChannelCount: 0,
          failedCount: 0,
          unexpectedErrorCount: 0,
          botDetected: false,
          httpForbiddenDetected: false,
          incompleteWarningCount: 1,
        })
      });
      expect(withExpectedSkip.notes).toBe('1 video downloaded with missing fragments');

      const withSponsorBlock = describeNonZeroExit({
        ...baseInput,
        videoCount: 2,
        videoDataCount: 1,
        incompleteWarningCount: 1,
        sponsorBlockFailureCount: 1,
        flags: computeOutcomeFlags({
          code: 1,
          expectedSkipCount: 0,
          terminatedChannelCount: 0,
          failedCount: 0,
          unexpectedErrorCount: 0,
          botDetected: false,
          httpForbiddenDetected: false,
          incompleteWarningCount: 1,
          sponsorBlockFailureCount: 1,
        })
      });
      expect(withSponsorBlock.notes).toBe(
        '1 video downloaded with missing fragments; SponsorBlock unavailable for 1 video'
      );
    });

    it('describes a small skipped-fragment gap as a saved download with missing fragments', () => {
      const result = describeNonZeroExit({
        ...baseInput,
        videoCount: 1,
        videoDataCount: 1,
        incompleteWarningCount: 1,
        flags: { ...noFlags, hasOnlyIncompleteWarnings: true }
      });
      expect(result.status).toBe('Error');
      expect(result.output).toBe('1 videos.');
      expect(result.notes).toBe('1 video downloaded with missing fragments');
    });

    it('reports a large skipped-fragment gap at error level as downloaded incomplete', () => {
      const result = describeNonZeroExit({
        ...baseInput,
        videoCount: 1,
        videoDataCount: 1,
        incompleteErrorCount: 1
      });
      expect(result.status).toBe('Error');
      expect(result.output).toBe('1 videos. Error: downloaded incomplete');
      expect(result.notes).toBe('1 video downloaded incomplete');
    });

    it('mentions failed and auto-retried videos alongside an incomplete download', () => {
      const result = describeNonZeroExit({
        ...baseInput,
        videoCount: 3,
        videoDataCount: 2,
        incompleteErrorCount: 1,
        failedCount: 1,
        autoRetryQueuedCount: 1
      });
      expect(result.output).toBe('3 videos. Error: downloaded incomplete, 1 failed, 1 queued for auto-retry');
      expect(result.notes).toBe('1 video downloaded incomplete; 1 failed; 1 queued for auto-retry');
    });

    it('keeps the HTTP 403 cause and cookie error code alongside an incomplete download', () => {
      const result = describeNonZeroExit({
        ...baseInput,
        videoCount: 2,
        videoDataCount: 1,
        incompleteErrorCount: 1,
        failedCount: 1,
        httpForbiddenDetected: true,
        cookiesEnabled: false
      });
      expect(result.output).toContain('downloaded incomplete');
      expect(result.output).toContain('YouTube returned HTTP 403 (Forbidden)');
      expect(result.notes).toContain('1 video downloaded incomplete');
      expect(result.notes).toContain(adviceFor(KIND.HTTP_403, { cookiesEnabled: false }).message);
      expect(result.errorCode).toBe('COOKIES_RECOMMENDED');
    });

    it('mentions warning-level missing fragments alongside error-level incomplete or HTTP 403', () => {
      const mixed = describeNonZeroExit({
        ...baseInput,
        videoCount: 2,
        videoDataCount: 2,
        incompleteErrorCount: 1,
        incompleteWarningCount: 1
      });
      expect(mixed.output).toBe(
        '2 videos. Error: downloaded incomplete, 1 video downloaded with missing fragments'
      );
      expect(mixed.notes).toBe(
        '1 video downloaded incomplete; 1 video downloaded with missing fragments'
      );

      const forbidden = describeNonZeroExit({
        ...baseInput,
        videoCount: 2,
        videoDataCount: 2,
        httpForbiddenDetected: true,
        incompleteWarningCount: 1
      });
      expect(forbidden.output).toContain('1 video downloaded with missing fragments');
      expect(forbidden.notes).toContain('1 video downloaded with missing fragments');
    });

    it('returns hasPartialSuccess true only for exit 1 with successful videos', () => {
      expect(describeNonZeroExit({ ...baseInput, code: 1, videoDataCount: 1 }).hasPartialSuccess).toBe(true);
      expect(describeNonZeroExit({ ...baseInput, code: 2, videoDataCount: 1 }).hasPartialSuccess).toBe(false);
      expect(describeNonZeroExit({ ...baseInput, code: 1, videoDataCount: 0 }).hasPartialSuccess).toBe(false);
    });
  });

  describe('resolveTerminalStatus', () => {
    const noFlags = { hasOnlyExpectedSkips: false, hasOnlyHandledErrors: false };

    it('upgrades to Complete with Warnings for handled errors with terminations', () => {
      const status = resolveTerminalStatus({
        status: 'Error',
        flags: { hasOnlyExpectedSkips: false, hasOnlyHandledErrors: true },
        terminatedChannelCount: 1,
        hasPartialSuccess: false
      });
      expect(status).toBe('Complete with Warnings');
    });

    it('upgrades to Complete when only expected skips occurred', () => {
      const status = resolveTerminalStatus({
        status: 'Error',
        flags: { hasOnlyExpectedSkips: true, hasOnlyHandledErrors: true },
        terminatedChannelCount: 0,
        hasPartialSuccess: false
      });
      expect(status).toBe('Complete');
    });

    it('upgrades to Complete with Warnings on partial success', () => {
      const status = resolveTerminalStatus({
        status: 'Error',
        flags: noFlags,
        terminatedChannelCount: 0,
        hasPartialSuccess: true
      });
      expect(status).toBe('Complete with Warnings');
    });

    it('lets only-expected-skips Complete win over partial-success warnings', () => {
      const status = resolveTerminalStatus({
        status: 'Error',
        flags: { hasOnlyExpectedSkips: true, hasOnlyHandledErrors: false },
        terminatedChannelCount: 0,
        hasPartialSuccess: true
      });
      expect(status).toBe('Complete');
    });

    it('passes the input status through when no upgrade applies', () => {
      const status = resolveTerminalStatus({
        status: 'Killed',
        flags: noFlags,
        terminatedChannelCount: 0,
        hasPartialSuccess: false
      });
      expect(status).toBe('Killed');
    });

    it('upgrades to Complete with Warnings for subtitle-only failures', () => {
      const status = resolveTerminalStatus({
        status: 'Error',
        flags: { ...noFlags, hasOnlySubtitleFailures: true },
        terminatedChannelCount: 0,
        hasPartialSuccess: false
      });
      expect(status).toBe('Complete with Warnings');
    });

    it('upgrades a small skipped-fragment gap to Complete with Warnings', () => {
      const status = resolveTerminalStatus({
        status: 'Error',
        flags: { ...noFlags, hasOnlyIncompleteWarnings: true },
        terminatedChannelCount: 0,
        hasPartialSuccess: true
      });
      expect(status).toBe('Complete with Warnings');
    });

    it('keeps a large skipped-fragment gap at Error status', () => {
      const status = resolveTerminalStatus({
        status: 'Error',
        flags: noFlags,
        terminatedChannelCount: 0,
        hasPartialSuccess: true,
        incompleteErrorCount: 1
      });
      expect(status).toBe('Error');
    });
  });

  describe('resolveFinalPresentation', () => {
    const noFlags = { hasOnlyExpectedSkips: false, hasOnlyHandledErrors: false };
    const baseInput = {
      code: 0,
      jobErrorCode: undefined,
      wasTerminated: false,
      terminationReason: undefined,
      botDetected: false,
      monitorHasError: false,
      flags: noFlags,
      videoDataCount: 0,
      failedCount: 0,
      skippedCount: 0,
      terminatedChannelCount: 0,
      terminationFailureCount: 0,
      videoCount: 0,
      monitorCompletedCount: 0,
      unexpectedErrorCount: 0,
      httpForbiddenDetected: false
    };

    it('reports a clean success with the downloaded count', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        videoDataCount: 3,
        videoCount: 3,
        monitorCompletedCount: 3
      });
      expect(result.finalState).toBe('complete');
      expect(result.finalText).toBe('Download completed: 3 videos downloaded');
    });

    it('reports no new videos when nothing was downloaded or skipped', () => {
      const result = resolveFinalPresentation(baseInput);
      expect(result.finalState).toBe('complete');
      expect(result.finalText).toBe('Download completed: No new videos to download');
    });

    it('reports warning with failed count on clean exit with failures', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        videoDataCount: 1,
        failedCount: 2,
        videoCount: 3
      });
      expect(result.finalState).toBe('warning');
      expect(result.finalText).toBe('Download completed with errors: 1 video downloaded, 2 failed');
    });

    it('treats exit 1 with only expected skips as complete', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 1,
        flags: { hasOnlyExpectedSkips: true, hasOnlyHandledErrors: true }
      });
      expect(result.finalState).toBe('complete');
    });

    it('names requested videos that were already downloaded in the final text', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        videoDataCount: 1,
        skippedCount: 3,
        alreadyDownloadedCount: 3,
        videoCount: 1,
        monitorCompletedCount: 1
      });
      expect(result.finalText).toBe('Download completed: 1 video downloaded, 3 already downloaded');
    });

    it('names requested videos that were not available in the final text', () => {
      const result = resolveFinalPresentation({ ...baseInput, skippedCount: 1, notAvailableCount: 1 });

      expect(result.finalText).toBe('Download completed: 1 not available');
    });

    it('leaves videos a job only looked at out of the final text', () => {
      const result = resolveFinalPresentation({ ...baseInput, skippedCount: 9, monitorCompletedCount: 0 });

      expect(result.finalText).toBe('Download completed: No new videos to download');
    });

    it('reports warning for a single handled termination on exit 1', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 1,
        flags: { hasOnlyExpectedSkips: false, hasOnlyHandledErrors: true },
        terminatedChannelCount: 1
      });
      expect(result.finalState).toBe('warning');
      expect(result.finalText).toBe('Download completed with errors: 1 channel marked terminated or deleted');
    });

    it('pluralizes multiple handled terminations on exit 1', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 1,
        flags: { hasOnlyExpectedSkips: false, hasOnlyHandledErrors: true },
        terminatedChannelCount: 2
      });
      expect(result.finalState).toBe('warning');
      expect(result.finalText).toBe('Download completed with errors: 2 channels marked terminated or deleted');
    });

    it('reports warning for terminations on a clean exit', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        terminatedChannelCount: 1
      });
      expect(result.finalState).toBe('warning');
      expect(result.finalText).toBe('Download completed with errors: 1 channel marked terminated or deleted');
    });

    it('mentions termination failures that could not be auto-disabled', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        terminationFailureCount: 1
      });
      expect(result.finalText).toContain('1 terminated or deleted channel could not be auto-disabled');
    });

    it('pluralizes multiple termination failures that could not be auto-disabled', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        terminationFailureCount: 2
      });
      expect(result.finalText).toContain('2 terminated or deleted channels could not be auto-disabled');
    });

    it('reports warning with errors wording for partial success on exit 1', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 1,
        videoDataCount: 2,
        failedCount: 1,
        videoCount: 3,
        monitorCompletedCount: 2
      });
      expect(result.finalState).toBe('warning');
      expect(result.finalText).toBe('Download completed with errors: 2 videos downloaded, 1 failed');
    });

    it('reports a small skipped-fragment gap as a warning in the final text', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 1,
        flags: { ...noFlags, hasOnlyIncompleteWarnings: true },
        videoDataCount: 1,
        videoCount: 1,
        monitorCompletedCount: 1,
        incompleteWarningCount: 1
      });
      expect(result.finalState).toBe('warning');
      expect(result.finalText).toBe(
        'Download completed with warnings: 1 video downloaded, 1 video downloaded with missing fragments'
      );
    });

    it('reports a large skipped-fragment gap as error level, downloaded incomplete', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 1,
        videoDataCount: 1,
        videoCount: 1,
        monitorCompletedCount: 1,
        incompleteErrorCount: 1
      });
      expect(result.finalState).toBe('error');
      expect(result.finalText).toBe('Download incomplete: 1 video downloaded incomplete');
    });

    it('keeps the HTTP 403 cause and cookie error code in the incomplete-download presentation', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 1,
        jobErrorCode: 'COOKIES_RECOMMENDED',
        videoDataCount: 1,
        failedCount: 1,
        videoCount: 2,
        monitorCompletedCount: 1,
        incompleteErrorCount: 1,
        httpForbiddenDetected: true
      });
      expect(result.finalState).toBe('error');
      expect(result.finalErrorCode).toBe('COOKIES_RECOMMENDED');
      expect(result.finalText).toContain('YouTube returned HTTP 403 (Forbidden)');
      expect(result.finalText).toContain('1 failed');
    });

    it('mentions failed and auto-retried videos in the incomplete-download text', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 1,
        videoDataCount: 2,
        failedCount: 2,
        videoCount: 4,
        monitorCompletedCount: 2,
        incompleteErrorCount: 1,
        incompleteWarningCount: 1,
        autoRetryQueuedCount: 1
      });
      expect(result.finalText).toBe(
        'Download incomplete: 1 video downloaded incomplete, 1 video downloaded with missing fragments, 1 failed, 1 queued for auto-retry'
      );
    });

    it('reports subtitle-only failures as warnings, not errors', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 1,
        flags: { ...noFlags, hasOnlySubtitleFailures: true },
        videoDataCount: 2,
        videoCount: 2,
        monitorCompletedCount: 2,
        subtitleFailureCount: 1
      });
      expect(result.finalState).toBe('warning');
      expect(result.finalText).toBe('Download completed with warnings: 2 videos downloaded, 1 subtitle download failed');
    });

    it('reports a fully handed-off failure as queued for auto-retry, not failed', () => {
      // Matches finalSummary's split: the handed-off video is totalAutoRetried,
      // not totalFailed, so the text must not double-count it.
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 1,
        videoDataCount: 2,
        failedCount: 1,
        videoCount: 3,
        monitorCompletedCount: 2,
        autoRetryQueuedCount: 1
      });
      expect(result.finalState).toBe('warning');
      expect(result.finalText).toBe('Download completed with errors: 2 videos downloaded, 1 queued for auto-retry');
    });

    it('reports non-retried failures separately from queued auto-retries', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 1,
        videoDataCount: 2,
        failedCount: 2,
        videoCount: 4,
        monitorCompletedCount: 2,
        autoRetryQueuedCount: 1
      });
      expect(result.finalState).toBe('warning');
      expect(result.finalText).toBe('Download completed with errors: 2 videos downloaded, 1 failed, 1 queued for auto-retry');
    });

    it('mentions queued auto-retries when a hard failure processed nothing', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 1,
        failedCount: 1,
        autoRetryQueuedCount: 1
      });
      expect(result.finalState).toBe('error');
      expect(result.finalText).toBe('Download failed: 1 video queued for auto-retry');
    });

    it('pluralizes queued auto-retries in the hard-failure text', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 1,
        failedCount: 2,
        autoRetryQueuedCount: 2
      });
      expect(result.finalText).toBe('Download failed: 2 videos queued for auto-retry');
    });

    it('mentions non-retried failures in the hard-failure text', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 1,
        failedCount: 3,
        autoRetryQueuedCount: 1
      });
      expect(result.finalText).toBe('Download failed: 1 video queued for auto-retry, 2 other failures');
    });

    it('reports error when a hard failure processed nothing', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 2
      });
      expect(result.finalState).toBe('error');
      expect(result.finalText).toBe('Download failed');
    });

    it('reports failed with COOKIES_REQUIRED when bot detection fired', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 1,
        botDetected: true
      });
      expect(result.finalState).toBe('failed');
      expect(result.finalErrorCode).toBe('COOKIES_REQUIRED');
      expect(result.finalText).toBe(`Download failed: ${botCheckText({ cookiesEnabled: false })}`);
    });

    it('uses the stale-cookie wording when bot detection hit a run that used cookies', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 1,
        botDetected: true,
        cookiesEnabled: true
      });
      expect(result.finalErrorCode).toBe('COOKIES_REQUIRED');
      expect(result.finalText).toBe(`Download failed: ${botCheckText({ cookiesEnabled: true })}`);
    });

    it('uses no-cookies fallback messaging for bot detection during an anonymous retry', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 1,
        botDetected: true,
        cookiesEnabled: false,
        anonymousRetry: true
      });

      expect(result.finalState).toBe('failed');
      expect(result.finalErrorCode).toBe('NO_COOKIES_FALLBACK_FAILED');
      expect(result.finalText).toMatch(/no-cookies fallback/i);
      expect(result.finalText).toMatch(/genuinely unavailable/i);
      expect(result.finalText).not.toMatch(/set.*cookies|enable.*cookies|re-export/i);
    });

    it('uses stale-cookie messaging for bot detection when cookies are enabled', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 1,
        botDetected: true,
        cookiesEnabled: true
      });
      expect(result.finalState).toBe('failed');
      expect(result.finalErrorCode).toBe('COOKIES_REQUIRED');
      expect(result.finalText).toMatch(/expired or rotated/i);
      expect(result.finalText).toMatch(/re-export fresh cookies/i);
      expect(result.finalText).not.toMatch(/set cookies/i);
    });

    it('reports terminated with the reason and singular completed count', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        wasTerminated: true,
        terminationReason: 'Manually terminated by user',
        videoDataCount: 1
      });
      expect(result.finalState).toBe('terminated');
      expect(result.finalText).toBe('Download terminated: Manually terminated by user. 1 video completed successfully.');
    });

    it('pluralizes completed videos in the terminated message', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        wasTerminated: true,
        terminationReason: 'Download timeout',
        videoDataCount: 2
      });
      expect(result.finalText).toBe('Download terminated: Download timeout. 2 videos completed successfully.');
    });

    it('overrides a would-be-complete state to error when the monitor saw an error', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        monitorHasError: true,
        videoDataCount: 1,
        videoCount: 1
      });
      expect(result.finalState).toBe('error');
      expect(result.finalText).toBe('Download failed');
    });

    it('does not apply the monitor error override when all errors were handled', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 1,
        monitorHasError: true,
        flags: { hasOnlyExpectedSkips: true, hasOnlyHandledErrors: true }
      });
      expect(result.finalState).toBe('complete');
    });

    it('passes jobErrorCode through as finalErrorCode when not bot-detected', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 2,
        jobErrorCode: 'COOKIES_RECOMMENDED',
        httpForbiddenDetected: true
      });
      expect(result.finalErrorCode).toBe('COOKIES_RECOMMENDED');
    });

    it('returns debugFlags describing the pre-override derivation', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 1,
        videoDataCount: 1,
        failedCount: 1,
        videoCount: 2,
        monitorCompletedCount: 1
      });
      expect(result.debugFlags).toEqual({
        hasProcessedVideos: true,
        hasDownloadedNewVideos: true,
        isWarningOnly: true,
        hasFailures: true,
        hasSuccesses: true,
        hasNonFatalPartialSuccess: true,
        finalState: 'warning'
      });
    });

    it('keeps the pre-override state in debugFlags when an override applies', () => {
      const result = resolveFinalPresentation({
        ...baseInput,
        code: 2,
        wasTerminated: true,
        terminationReason: 'Download timeout'
      });
      expect(result.finalState).toBe('terminated');
      expect(result.debugFlags.finalState).toBe('error');
    });
  });

  describe('buildJobDataPayload', () => {
    const buildInput = () => ({
      videoData: [{ youtubeId: 'abc' }],
      failedVideosList: [{ youtubeId: 'def' }],
      terminatedChannels: [{ channelId: 'chan1' }],
      terminatedChannelIds: new Set(['chan1', 'chan2']),
      terminationFailures: [{ channelId: 'chan3' }]
    });

    it('maps every field with totals derived from the collections', () => {
      const payload = buildJobDataPayload(buildInput());
      expect(payload).toEqual({
        videos: [{ youtubeId: 'abc' }],
        failedVideos: [{ youtubeId: 'def' }],
        incompleteVideos: [],
        diagnoses: [],
        terminatedChannels: [{ channelId: 'chan1' }],
        totalTerminatedChannels: 2,
        terminationFailures: [{ channelId: 'chan3' }],
        totalTerminationFailures: 1
      });
    });

    it('defaults videos, failedVideos and incompleteVideos to empty arrays', () => {
      const payload = buildJobDataPayload({
        ...buildInput(),
        videoData: null,
        failedVideosList: undefined,
        incompleteVideos: undefined
      });
      expect(payload.videos).toEqual([]);
      expect(payload.failedVideos).toEqual([]);
      expect(payload.incompleteVideos).toEqual([]);
    });

    it('includes the diagnoses list in the payload', () => {
      const diagnoses = [{ key: 'http-403-cookies-enabled', title: 't', message: 'm', count: 2 }];
      const payload = buildJobDataPayload({ ...buildInput(), diagnoses });

      expect(payload.diagnoses).toEqual(diagnoses);
    });

    it('defaults diagnoses to an empty array when not provided', () => {
      const payload = buildJobDataPayload(buildInput());

      expect(payload.diagnoses).toEqual([]);
    });

    it('copies the termination arrays so later mutation does not change the payload', () => {
      const input = buildInput();
      const payload = buildJobDataPayload(input);

      input.terminatedChannels.push({ channelId: 'late' });
      input.terminationFailures.push({ channelId: 'late' });

      expect(payload.terminatedChannels).toEqual([{ channelId: 'chan1' }]);
      expect(payload.terminationFailures).toEqual([{ channelId: 'chan3' }]);
    });
  });
});
