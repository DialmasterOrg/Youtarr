/* eslint-env jest */

jest.mock('../../../logger');
jest.mock('../../membersAccess');

jest.mock('../../cookieHealth', () => ({
  reportDownloadRejection: jest.fn().mockResolvedValue()
}));

jest.mock('../../jobModule', () => ({
  updateJob: jest.fn().mockResolvedValue(),
  startNextJob: jest.fn(() => Promise.resolve()),
  getJob: jest.fn(),
  saveJobOnly: jest.fn().mockResolvedValue()
}));

jest.mock('../../configModule', () => ({
  getConfig: jest.fn().mockReturnValue({}),
  getCookiesPath: jest.fn().mockReturnValue(null)
}));

jest.mock('../failureAdvisor', () => {
  const actual = jest.requireActual('../failureAdvisor');
  return { ...actual, adviseFailures: jest.fn(actual.adviseFailures) };
});

jest.mock('../../messageEmitter', () => ({
  emitMessage: jest.fn()
}));

jest.mock('../../notificationModule', () => ({
  sendDownloadNotification: jest.fn().mockResolvedValue()
}));

jest.mock('../videoMetadataProcessor', () => ({
  processVideoMetadata: jest.fn().mockResolvedValue([])
}));

jest.mock('../downloadRunTracker', () => ({
  isActive: jest.fn().mockReturnValue(false),
  recordJobResult: jest.fn()
}));

jest.mock('../downloadResultProcessor', () => ({
  resolveUrlsToProcess: jest.fn().mockReturnValue([]),
  partitionDownloadResults: jest.fn().mockReturnValue({ successfulVideos: [], failedVideosList: [] }),
  reconcileArchive: jest.fn().mockResolvedValue()
}));

jest.mock('../downloadCleanup', () => ({
  cleanupInProgressVideos: jest.fn().mockResolvedValue(),
  cleanupPartialFiles: jest.fn().mockResolvedValue()
}));

jest.mock('../downloadCompletionEffects', () => ({
  runCompletionSideEffects: jest.fn().mockResolvedValue()
}));

jest.mock('../failedVideoEnricher', () => ({
  enrichFailedVideos: jest.fn().mockResolvedValue()
}));

jest.mock('../tempSpaceProbe', () => ({
  findOutOfSpaceFailures: jest.fn().mockResolvedValue(new Set())
}));

const jobModule = require('../../jobModule');
const cookieHealth = require('../../cookieHealth');
const configModule = require('../../configModule');
const failureAdvisor = require('../failureAdvisor');
// The wording itself is tested with youtubeBlockAdvice; these tests check
// which of its texts the finalizer stores.
const { KIND, adviceFor, botCheckSummary } = require('../../youtubeBlockAdvice');
const MessageEmitter = require('../../messageEmitter');
const notificationModule = require('../../notificationModule');
const downloadRunTracker = require('../downloadRunTracker');
const downloadResultProcessor = require('../downloadResultProcessor');
const downloadCleanup = require('../downloadCleanup');
const { runCompletionSideEffects } = require('../downloadCompletionEffects');
const failedVideoEnricher = require('../failedVideoEnricher');
const videoActivity = require('../videoActivity');
const tempSpaceProbe = require('../tempSpaceProbe');
const VideoMetadataProcessor = require('../videoMetadataProcessor');
const logger = require('../../../logger');
const {
  finalizeDownloadJob,
  saveIntermediateGroupResults,
  stderrHasOnlyBenignWarnings,
} = require('../downloadJobFinalizer');

const mockJobId = 'job-123';

// Minimal stand-ins for the run-state objects the finalizer reads
const makeMonitor = (overrides = {}) => ({
  videoCount: { current: 1, total: 0, completed: 0, skipped: 0 },
  hasError: false,
  lastParsed: null,
  currentChannelName: '',
  snapshot: jest.fn((state) => ({ state })),
  ...overrides
});

const makeErrorTracker = (overrides = {}) => ({
  failedVideos: new Map(),
  expectedSkipCount: 0,
  unexpectedErrorCount: 0,
  terminatedChannelIds: new Set(),
  terminatedChannels: [],
  terminationFailures: [],
  membersOnlyVideoIds: new Set(),
  upcomingVideoIds: new Set(),
  settlePersistence: jest.fn().mockResolvedValue(),
  ...overrides
});

const makeRouter = (overrides = {}) => ({
  stderrBuffer: '',
  botDetected: false,
  httpForbiddenDetected: false,
  partialDestinations: new Set(),
  archiveSkippedIds: new Set(),
  filterSkippedCount: 0,
  emitCookiesSuggestion: jest.fn(),
  ...overrides
});

const makeContext = (overrides = {}) => ({
  jobId: mockJobId,
  jobType: 'Manually Added Urls',
  code: 0,
  signal: null,
  monitor: makeMonitor(),
  errorTracker: makeErrorTracker(),
  timeoutController: { shutdownInProgress: false, shutdownReason: null },
  router: makeRouter(),
  wasManuallyTerminated: false,
  manualReason: null,
  initialCount: 0,
  originalUrls: null,
  allowRedownload: false,
  skipJobTransition: false,
  runId: null,
  tempChannelsFile: null,
  onTempChannelsFileCleaned: jest.fn(),
  anonymousRetry: false,
  ...overrides
});

describe('downloadJobFinalizer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // clearAllMocks does not reset implementations; one test replaces
    // emitMessage with a throwing implementation, so restore it here.
    MessageEmitter.emitMessage.mockImplementation(() => {});
    jobModule.updateJob.mockResolvedValue();
    jobModule.saveJobOnly.mockResolvedValue();
    jobModule.getJob.mockReturnValue(undefined);
    configModule.getConfig.mockReturnValue({});
    configModule.getCookiesPath.mockReturnValue(null);
    failureAdvisor.adviseFailures.mockImplementation(jest.requireActual('../failureAdvisor').adviseFailures);
    downloadRunTracker.isActive.mockReturnValue(false);
    downloadResultProcessor.resolveUrlsToProcess.mockReturnValue([]);
    downloadResultProcessor.partitionDownloadResults.mockReturnValue({ successfulVideos: [], failedVideosList: [] });
    tempSpaceProbe.findOutOfSpaceFailures.mockResolvedValue(new Set());
  });

  describe('finalizeDownloadJob', () => {
    it('marks a clean exit Complete without an endDate (legacy behavior)', async () => {
      await finalizeDownloadJob(makeContext());

      expect(jobModule.updateJob).toHaveBeenCalledTimes(1);
      const [jobId, fields] = jobModule.updateJob.mock.calls[0];
      expect(jobId).toBe(mockJobId);
      expect(fields.status).toBe('Complete');
      expect(fields.output).toBe('0 videos.');
      expect('endDate' in fields).toBe(false);
    });

    it('records members-only refusals from a run that used the cookies', async () => {
      const membersAccess = require('../../membersAccess');
      const membersOnlyVideoIds = new Set(['members1234']);

      await finalizeDownloadJob(makeContext({
        cookiesEnabled: true,
        errorTracker: makeErrorTracker({ membersOnlyVideoIds }),
        router: makeRouter({ stderrBuffer: 'ERROR: Join this channel' }),
      }));

      expect(membersAccess.recordDownloadOutcome).toHaveBeenCalledWith({
        membersOnlyIds: membersOnlyVideoIds,
        downloadedIds: [],
        usedCookies: true,
        stderr: 'ERROR: Join this channel',
      });
    });

    it('does not count an anonymous retry as a run with cookies', async () => {
      const membersAccess = require('../../membersAccess');

      await finalizeDownloadJob(makeContext({ cookiesEnabled: true, anonymousRetry: true }));

      expect(membersAccess.recordDownloadOutcome).toHaveBeenCalledWith(expect.objectContaining({ usedCookies: false }));
    });

    it('does not count a run whose cookies were dropped before yt-dlp started', async () => {
      const membersAccess = require('../../membersAccess');

      await finalizeDownloadJob(makeContext({ cookiesEnabled: true, cookiesPassed: false }));

      expect(membersAccess.recordDownloadOutcome).toHaveBeenCalledWith(expect.objectContaining({ usedCookies: false }));
    });

    it('still finishes the job when members-only access cannot be recorded', async () => {
      const membersAccess = require('../../membersAccess');
      membersAccess.recordDownloadOutcome.mockRejectedValueOnce(new Error('db down'));

      await finalizeDownloadJob(makeContext());

      expect(jobModule.updateJob.mock.calls[0][1].status).toBe('Complete');
    });

    describe('cookies YouTube rejected', () => {
      const REJECTED_WARNING = 'WARNING: [youtube] The provided YouTube account cookies are no longer valid. '
        + 'They have likely been rotated in the browser as a security measure.';

      // The cookie file the run was started with, which may have been replaced since.
      const STARTED_WITH = 'c'.repeat(64);

      it('reports a run that passed the cookies and saw yt-dlp\'s warning, naming the cookies it started with', async () => {
        await finalizeDownloadJob(makeContext({
          cookiesEnabled: true,
          cookieKey: STARTED_WITH,
          router: makeRouter({ stderrBuffer: REJECTED_WARNING }),
        }));

        expect(cookieHealth.reportDownloadRejection.mock.calls).toEqual([[STARTED_WITH]]);
      });

      it('tells the members-only record which cookies the run started with', async () => {
        const membersAccess = require('../../membersAccess');

        await finalizeDownloadJob(makeContext({ cookiesEnabled: true, cookieKey: STARTED_WITH }));

        expect(membersAccess.recordDownloadOutcome).toHaveBeenCalledWith(
          expect.objectContaining({ cookieKey: STARTED_WITH })
        );
      });

      it('reports nothing for a file error whose video title mentions rotated cookies', async () => {
        await finalizeDownloadJob(makeContext({
          cookiesEnabled: true,
          cookieKey: STARTED_WITH,
          router: makeRouter({
            stderrBuffer: 'ERROR: Unable to rename file: [Errno 2] No such file or directory: '
              + '\'/tmp/Baker - My cookies got rotated [abc123def45].f137.mp4.part\'',
          }),
        }));

        expect(cookieHealth.reportDownloadRejection).not.toHaveBeenCalled();
      });

      it('reports nothing for a run without the warning', async () => {
        await finalizeDownloadJob(makeContext({
          cookiesEnabled: true,
          router: makeRouter({ stderrBuffer: 'ERROR: Join this channel' }),
        }));

        expect(cookieHealth.reportDownloadRejection).not.toHaveBeenCalled();
      });

      it('reports nothing for an anonymous retry', async () => {
        await finalizeDownloadJob(makeContext({
          cookiesEnabled: true,
          anonymousRetry: true,
          router: makeRouter({ stderrBuffer: REJECTED_WARNING }),
        }));

        expect(cookieHealth.reportDownloadRejection).not.toHaveBeenCalled();
      });

      it('reports nothing when the cookies were dropped before yt-dlp started', async () => {
        await finalizeDownloadJob(makeContext({
          cookiesEnabled: true,
          cookiesPassed: false,
          router: makeRouter({ stderrBuffer: REJECTED_WARNING }),
        }));

        expect(cookieHealth.reportDownloadRejection).not.toHaveBeenCalled();
      });

      it('leaves a run that also hit a bot check to the scheduled check', async () => {
        await finalizeDownloadJob(makeContext({
          cookiesEnabled: true,
          router: makeRouter({ stderrBuffer: REJECTED_WARNING, botDetected: true }),
        }));

        expect(cookieHealth.reportDownloadRejection).not.toHaveBeenCalled();
      });

      it('does not turn the job into an error when the report fails', async () => {
        cookieHealth.reportDownloadRejection.mockRejectedValueOnce(new Error('unexpected'));

        await finalizeDownloadJob(makeContext({
          cookiesEnabled: true,
          router: makeRouter({ stderrBuffer: REJECTED_WARNING }),
        }));

        expect(jobModule.updateJob.mock.calls[0][1].status).toBe('Complete with Warnings');
      });
    });

    it('excludes the run\'s archive skips from the downloaded videos', async () => {
      const archiveSkippedIds = new Set(['skip1234567']);

      await finalizeDownloadJob(makeContext({ router: makeRouter({ archiveSkippedIds }) }));

      expect(downloadResultProcessor.partitionDownloadResults).toHaveBeenCalledWith(
        expect.anything(), expect.anything(), expect.anything(), archiveSkippedIds,
        { retryFragmentSkips: false }
      );
    });

    it('saves the downloaded videos as protected when the download was started with protection', async () => {
      jobModule.getJob.mockReturnValue({ data: {} });
      downloadResultProcessor.partitionDownloadResults.mockReturnValue({
        successfulVideos: [{ youtubeId: 'abc123def45', fileSize: '1000' }],
        failedVideosList: []
      });

      await finalizeDownloadJob(makeContext({ protectVideos: true }));

      expect(jobModule.saveJobOnly).toHaveBeenCalledWith(mockJobId, expect.objectContaining({
        data: expect.objectContaining({
          videos: [{ youtubeId: 'abc123def45', fileSize: '1000', protected: true }]
        })
      }));
    });

    it('never writes a protection value for a download started without protection', async () => {
      jobModule.getJob.mockReturnValue({ data: {} });
      downloadResultProcessor.partitionDownloadResults.mockReturnValue({
        successfulVideos: [{ youtubeId: 'abc123def45', fileSize: '1000' }],
        failedVideosList: []
      });

      await finalizeDownloadJob(makeContext());

      const savedVideos = jobModule.saveJobOnly.mock.calls[0][1].data.videos;
      expect(savedVideos).toEqual([{ youtubeId: 'abc123def45', fileSize: '1000' }]);
    });

    it('marks the job Error with COOKIES_REQUIRED when bot detection was seen', async () => {
      await finalizeDownloadJob(makeContext({ code: 1, router: makeRouter({ botDetected: true }) }));

      expect(jobModule.updateJob).toHaveBeenCalledWith(mockJobId, expect.objectContaining({
        status: 'Error',
        error: 'COOKIES_REQUIRED',
        endDate: expect.any(Number)
      }));
    });

    it('records a cookieless bot check with the summary and diagnosis for a run without cookies', async () => {
      await finalizeDownloadJob(makeContext({ code: 1, router: makeRouter({ botDetected: true }) }));

      const [, fields] = jobModule.updateJob.mock.calls.find(
        ([id, update]) => id === mockJobId && update.error === 'COOKIES_REQUIRED'
      );
      // Run summaries quote the output, so it says what stopped the job and no more.
      expect(fields.output).toBe(botCheckSummary({ cookiesEnabled: false }));
      expect(fields.notes).toBe(adviceFor(KIND.BOT_CHECK, { cookiesEnabled: false }).message);
    });

    it('uses stale-cookie messaging for bot detection when cookies are enabled', async () => {
      configModule.getCookiesPath.mockReturnValue('/app/config/cookies.user.txt');

      await finalizeDownloadJob(makeContext({ code: 1, router: makeRouter({ botDetected: true }) }));

      expect(jobModule.updateJob).toHaveBeenCalledWith(mockJobId, expect.objectContaining({
        status: 'Error',
        error: 'COOKIES_REQUIRED',
        output: botCheckSummary({ cookiesEnabled: true }),
        notes: adviceFor(KIND.BOT_CHECK, { cookiesEnabled: true }).message
      }));

      // The broadcast final presentation must match the persisted advice.
      const finalCall = MessageEmitter.emitMessage.mock.calls.find(
        (call) => call[4] && call[4].text && call[4].text.startsWith('Download failed')
      );
      expect(finalCall).toBeDefined();
      expect(finalCall[4].text).toMatch(/expired or rotated/i);
      expect(finalCall[4].text).not.toMatch(/set cookies/i);
    });

    it('uses no-cookies fallback messaging when bot detection hits an anonymous retry', async () => {
      configModule.getCookiesPath.mockReturnValue('/app/config/cookies.user.txt');

      await finalizeDownloadJob(makeContext({
        code: 1,
        anonymousRetry: true,
        cookiesEnabled: false,
        router: makeRouter({ botDetected: true })
      }));

      expect(jobModule.updateJob).toHaveBeenCalledWith(mockJobId, expect.objectContaining({
        status: 'Error',
        error: 'NO_COOKIES_FALLBACK_FAILED',
        output: expect.stringMatching(/no-cookies fallback/i),
        notes: expect.stringMatching(/no-cookies fallback/i)
      }));

      const [, fields] = jobModule.updateJob.mock.calls.find(
        ([id, update]) => id === mockJobId && update.error === 'NO_COOKIES_FALLBACK_FAILED'
      );
      expect(fields.output).toMatch(/genuinely unavailable/i);
      expect(fields.notes).toMatch(/genuinely unavailable/i);
      expect(fields.output).not.toMatch(/set.*cookies|enable.*cookies|re-export/i);
      expect(fields.notes).not.toMatch(/set.*cookies|enable.*cookies|re-export/i);

      const finalCall = MessageEmitter.emitMessage.mock.calls.find(
        (call) => call[4] && call[4].text && call[4].text.startsWith('Download failed')
      );
      expect(finalCall).toBeDefined();
      expect(finalCall[4].text).toMatch(/no-cookies fallback/i);
      expect(finalCall[4].text).not.toMatch(/set.*cookies|enable.*cookies|re-export/i);
    });

    it('marks a subtitle-only exit 1 Complete with Warnings without calling the videos failed', async () => {
      downloadResultProcessor.resolveUrlsToProcess.mockReturnValue(['https://youtu.be/abc123def45']);
      downloadResultProcessor.partitionDownloadResults.mockReturnValue({
        successfulVideos: [{ youtubeId: 'abc123def45', fileSize: '1000' }],
        failedVideosList: []
      });

      await finalizeDownloadJob(makeContext({
        code: 1,
        errorTracker: makeErrorTracker({ subtitleFailureCount: 1 }),
        router: makeRouter({
          stderrBuffer: 'ERROR: [download] Got error: Read timed out. Giving up after 2 retries\n' +
            'WARNING: Unable to download video subtitles for \'en\': Read timed out.\n'
        })
      }));

      expect(jobModule.updateJob).toHaveBeenCalledWith(mockJobId, expect.objectContaining({
        status: 'Complete with Warnings',
        output: '1 videos.',
        notes: '1 subtitle download failed; the videos themselves downloaded'
      }));
      const finalCall = MessageEmitter.emitMessage.mock.calls.find(
        (call) => call[3] === 'downloadProgress' && call[4] && call[4].finalSummary
      );
      expect(finalCall[4].text).toBe('Download completed with warnings: 1 video downloaded, 1 subtitle download failed');
      expect(finalCall[4].finalSummary.totalFailed).toBe(0);
    });

    it('detects bot detection from the stderr buffer rescan', async () => {
      await finalizeDownloadJob(makeContext({
        code: 1,
        router: makeRouter({ stderrBuffer: 'Sign in to confirm you are not a bot' })
      }));

      expect(jobModule.updateJob).toHaveBeenCalledWith(mockJobId, expect.objectContaining({
        status: 'Error',
        error: 'COOKIES_REQUIRED'
      }));
    });

    it('emits the cookies suggestion when 403 only appears in the stderr buffer', async () => {
      const ctx = makeContext({ router: makeRouter({ stderrBuffer: 'HTTP Error 403: Forbidden' }) });

      await finalizeDownloadJob(ctx);

      expect(ctx.router.emitCookiesSuggestion).toHaveBeenCalled();
    });

    it('does not treat the mweb PO-token advisory in the stderr buffer as a 403 or a warning', async () => {
      const ctx = makeContext({
        router: makeRouter({
          stderrBuffer: 'WARNING: [youtube] abc: mweb client https formats require a GVS PO Token which was not provided. ' +
            'They will be skipped as they may yield HTTP Error 403. You can manually pass a GVS PO Token\n'
        })
      });

      await finalizeDownloadJob(ctx);

      expect(ctx.router.emitCookiesSuggestion).not.toHaveBeenCalled();
      expect(jobModule.updateJob).toHaveBeenCalledWith(mockJobId, expect.objectContaining({
        status: 'Complete'
      }));
    });

    it('still detects a real 403 in a stderr buffer that also carries the PO-token advisory', async () => {
      const ctx = makeContext({
        code: 1,
        router: makeRouter({
          stderrBuffer: 'WARNING: [youtube] abc: mweb client https formats require a GVS PO Token which was not provided. ' +
            'They will be skipped as they may yield HTTP Error 403.\n' +
            'ERROR: unable to download video data: HTTP Error 403: Forbidden\n'
        })
      });

      await finalizeDownloadJob(ctx);

      expect(ctx.router.emitCookiesSuggestion).toHaveBeenCalled();
    });

    it('cleans up in-progress videos and marks Terminated with the manual reason', async () => {
      await finalizeDownloadJob(makeContext({
        code: null,
        signal: 'SIGTERM',
        wasManuallyTerminated: true,
        manualReason: 'User requested termination'
      }));

      expect(downloadCleanup.cleanupInProgressVideos).toHaveBeenCalledWith(mockJobId);
      expect(jobModule.updateJob).toHaveBeenCalledWith(mockJobId, expect.objectContaining({
        status: 'Terminated',
        notes: 'User requested termination',
        endDate: expect.any(Number)
      }));
    });

    it('cleans partial files and saves intermediate results for grouped non-zero exits', async () => {
      const job = { data: { videos: [], failedVideos: [] } };
      jobModule.getJob.mockReturnValue(job);

      await finalizeDownloadJob(makeContext({
        code: 2,
        skipJobTransition: true,
        router: makeRouter({ partialDestinations: new Set(['/output/partial.mp4']) })
      }));

      expect(downloadCleanup.cleanupPartialFiles).toHaveBeenCalledWith(['/output/partial.mp4']);
      // Intermediate path persists via saveIntermediateGroupResults (output merge), not a terminal status
      const [, fields] = jobModule.updateJob.mock.calls[0];
      expect(fields.status).toBeUndefined();
      expect(fields.data).toEqual(expect.objectContaining({ cumulativeSkipped: 0 }));
    });

    it('removes the temp files of unfinished videos when yt-dlp exits non-zero', async () => {
      await finalizeDownloadJob(makeContext({ code: 1 }));

      expect(downloadCleanup.cleanupInProgressVideos).toHaveBeenCalledWith(mockJobId);
    });

    it('keeps the temp files when yt-dlp\'s output never closed, since a child may still be moving them', async () => {
      await finalizeDownloadJob(makeContext({ code: 1, stdioClosed: false }));

      expect(downloadCleanup.cleanupInProgressVideos).not.toHaveBeenCalled();
    });

    it('removes the temp files of unfinished videos when a bot check ended the run', async () => {
      await finalizeDownloadJob(makeContext({ code: 1, router: makeRouter({ botDetected: true }) }));

      expect(downloadCleanup.cleanupInProgressVideos).toHaveBeenCalledWith(mockJobId);
    });

    it('keeps the temp files after a bot check when yt-dlp\'s output never closed', async () => {
      await finalizeDownloadJob(makeContext({
        code: 1,
        stdioClosed: false,
        router: makeRouter({ botDetected: true })
      }));

      expect(downloadCleanup.cleanupInProgressVideos).not.toHaveBeenCalled();
    });

    it('leaves in-progress tracking alone after a clean exit', async () => {
      await finalizeDownloadJob(makeContext());

      expect(downloadCleanup.cleanupInProgressVideos).not.toHaveBeenCalled();
    });

    it('broadcasts a final payload with finalSummary for standalone completions', async () => {
      await finalizeDownloadJob(makeContext());

      const finalCall = MessageEmitter.emitMessage.mock.calls.find(
        (call) => call[4] && call[4].finalSummary
      );
      expect(finalCall).toBeDefined();
      expect(finalCall[4].finalSummary).toEqual(expect.objectContaining({
        totalDownloaded: 0,
        totalFailed: 0,
        jobType: 'Manually Added Urls'
      }));
      expect(notificationModule.sendDownloadNotification).toHaveBeenCalled();
    });

    describe('per-video counts in the summary', () => {
      const emittedFinalSummary = () => MessageEmitter.emitMessage.mock.calls.find(
        (call) => call[4] && call[4].finalSummary
      )[4].finalSummary;
      const contextWithSkips = (overrides = {}) => makeContext({
        router: makeRouter({ archiveSkippedIds: new Set(['aaaaaaaaaaa', 'bbbbbbbbbbb']), filterSkippedCount: 1 }),
        errorTracker: makeErrorTracker({
          upcomingVideoIds: new Set(['ccccccccccc']),
          membersOnlyVideoIds: new Set(['ddddddddddd']),
        }),
        ...overrides,
      });

      it('accounts for each video in a job given specific videos', async () => {
        await finalizeDownloadJob(contextWithSkips());

        expect(emittedFinalSummary()).toMatchObject({
          totalAlreadyDownloaded: 2,
          totalNotAvailable: 2,
          totalMembersOnly: 1,
        });
      });

      it('names what it did not download in the text of a job given specific videos', async () => {
        await finalizeDownloadJob(contextWithSkips());

        const finalCall = MessageEmitter.emitMessage.mock.calls.find((call) => call[4] && call[4].finalSummary);
        expect(finalCall[4].text).toBe('Download completed: 2 already downloaded, 2 not available');
      });

      it('leaves the videos a channel job looked at out of its text', async () => {
        await finalizeDownloadJob(contextWithSkips({
          jobType: 'Channel Downloads',
          monitor: makeMonitor({ videoCount: { current: 1, total: 9, completed: 0, skipped: 9 } }),
        }));

        const finalCall = MessageEmitter.emitMessage.mock.calls.find((call) => call[4] && call[4].finalSummary);
        expect(finalCall[4].text).toBe('Download completed: No new videos to download');
      });

      it('reports none of them for a channel job, which only restates its settings', async () => {
        await finalizeDownloadJob(contextWithSkips({ jobType: 'Channel Downloads' }));

        expect(emittedFinalSummary()).toMatchObject({
          totalAlreadyDownloaded: 0,
          totalNotAvailable: 0,
          totalMembersOnly: 0,
        });
      });

      it('hands a job\'s counts to its run', async () => {
        downloadRunTracker.isActive.mockReturnValue(true);

        await finalizeDownloadJob(contextWithSkips({ runId: 'run-1' }));

        expect(downloadRunTracker.recordJobResult).toHaveBeenCalledWith('run-1', mockJobId, expect.objectContaining({
          totalAlreadyDownloaded: 2,
          totalNotAvailable: 2,
          totalMembersOnly: 1,
        }));
      });

      it('hands a channel job\'s raw members-only count to its run for the run record', async () => {
        downloadRunTracker.isActive.mockReturnValue(true);

        await finalizeDownloadJob(contextWithSkips({ jobType: 'Channel Downloads', runId: 'run-1' }));

        expect(downloadRunTracker.recordJobResult).toHaveBeenCalledWith('run-1', mockJobId, expect.objectContaining({
          totalAlreadyDownloaded: 0,
          totalNotAvailable: 0,
          totalMembersOnly: 1,
        }));
      });
    });

    describe('job issues reported to the run', () => {
      beforeEach(() => {
        downloadRunTracker.isActive.mockReturnValue(true);
      });

      it('reports a user termination with its reason', async () => {
        jobModule.getJob.mockReturnValue({
          status: 'Terminated', notes: 'User requested termination', output: '0 videos completed before termination', data: {},
        });

        await finalizeDownloadJob(makeContext({ runId: 'run-1', wasManuallyTerminated: true, manualReason: 'User requested termination' }));

        expect(downloadRunTracker.recordJobResult).toHaveBeenCalledWith('run-1', mockJobId, expect.objectContaining({
          jobIssue: { status: 'Terminated', reason: 'User requested termination', byUser: true },
        }));
      });

      it('reports a job that ended in an error with its output', async () => {
        jobModule.getJob.mockReturnValue({ status: 'Error', output: 'Bot detection encountered.', data: {} });

        await finalizeDownloadJob(makeContext({ runId: 'run-1' }));

        expect(downloadRunTracker.recordJobResult).toHaveBeenCalledWith('run-1', mockJobId, expect.objectContaining({
          jobIssue: { status: 'Error', reason: 'Bot detection encountered.', byUser: false },
        }));
      });

      describe('failures handed to an automatic retry', () => {
        const failure = (youtubeId, error = 'unable to download video data: HTTP Error 403: Forbidden') => ({
          youtubeId, title: 'Failing Video', channel: 'Some Channel', error, url: null,
        });

        const endWith = (failures) => {
          downloadResultProcessor.partitionDownloadResults.mockReturnValue({ successfulVideos: [], failedVideosList: failures });
          jobModule.getJob.mockReturnValue({ status: 'Error', output: '0 videos. Error: YouTube returned HTTP 403 (Forbidden)', data: {} });
        };

        it('reports no issue when every failed video went to the retry', async () => {
          endWith([failure('vid403aaaa1')]);

          await finalizeDownloadJob(makeContext({ runId: 'run-1', code: 1, enqueueAutoRetry: jest.fn().mockResolvedValue({ vid403aaaa1: 'retry-job-1' }) }));

          const [, , summary] = downloadRunTracker.recordJobResult.mock.calls[0];
          expect(summary).toMatchObject({ totalFailed: 0 });
          expect(summary).not.toHaveProperty('jobIssue');
        });

        it('still reports the error when a failed video was not retried', async () => {
          endWith([failure('vid403aaaa1'), failure('vidprivate1', 'Private video. Sign in if you have been granted access')]);

          await finalizeDownloadJob(makeContext({ runId: 'run-1', code: 1, enqueueAutoRetry: jest.fn().mockResolvedValue({ vid403aaaa1: 'retry-job-1' }) }));

          expect(downloadRunTracker.recordJobResult).toHaveBeenCalledWith('run-1', mockJobId, expect.objectContaining({
            totalFailed: 1,
            jobIssue: expect.objectContaining({ status: 'Error' }),
          }));
        });
      });

      it('reports no issue for a job that completed', async () => {
        jobModule.getJob.mockReturnValue({ status: 'Complete', output: '2 videos.', data: {} });

        await finalizeDownloadJob(makeContext({ runId: 'run-1' }));

        const [, , summary] = downloadRunTracker.recordJobResult.mock.calls[0];
        expect(summary).not.toHaveProperty('jobIssue');
      });
    });

    it('reports to the run tracker instead of summary/notification when the run is active', async () => {
      downloadRunTracker.isActive.mockReturnValue(true);

      await finalizeDownloadJob(makeContext({ runId: 'run-1' }));

      expect(downloadRunTracker.recordJobResult).toHaveBeenCalledWith('run-1', mockJobId, expect.any(Object));
      expect(notificationModule.sendDownloadNotification).not.toHaveBeenCalled();
      const finalCall = MessageEmitter.emitMessage.mock.calls.find(
        (call) => call[4] && call[4].finalSummary
      );
      expect(finalCall).toBeUndefined();
    });

    test('enriches failed videos with known metadata after partitioning', async () => {
      const failedVideosList = [{ youtubeId: 'abc123def45', error: 'HTTP Error 403: Forbidden', url: null }];
      downloadResultProcessor.partitionDownloadResults.mockReturnValue({
        successfulVideos: [],
        failedVideosList
      });

      await finalizeDownloadJob(makeContext({ code: 1 }));

      expect(failedVideoEnricher.enrichFailedVideos).toHaveBeenCalledWith(failedVideosList);
    });

    it('runs completion side effects with the temp channels file passthrough', async () => {
      const onCleaned = jest.fn();

      await finalizeDownloadJob(makeContext({
        tempChannelsFile: '/tmp/channels.txt',
        onTempChannelsFileCleaned: onCleaned
      }));

      expect(runCompletionSideEffects).toHaveBeenCalledWith({
        jobId: mockJobId,
        videoData: [],
        skipJobTransition: false,
        tempChannelsFile: '/tmp/channels.txt',
        onTempChannelsFileCleaned: onCleaned,
      });
    });

    it('never throws: marks the job Error best-effort and starts the next job when persistence fails', async () => {
      jobModule.updateJob
        .mockRejectedValueOnce(new Error('DB outage'))
        .mockResolvedValue();

      await expect(finalizeDownloadJob(makeContext())).resolves.toBeUndefined();

      expect(logger.error).toHaveBeenCalledWith(
        { err: expect.any(Error), jobId: mockJobId },
        'Unexpected error finalizing download job'
      );
      expect(jobModule.updateJob).toHaveBeenCalledWith(mockJobId, expect.objectContaining({
        status: 'Error',
        output: expect.stringContaining('Job finalization error')
      }));
      expect(jobModule.startNextJob).toHaveBeenCalled();
    });

    it('does not overwrite a persisted terminal status when a post-persist step throws', async () => {
      MessageEmitter.emitMessage.mockImplementation(() => {
        throw new Error('broadcast boom');
      });

      await finalizeDownloadJob(makeContext());

      // First call persisted Complete; the catch must not issue an Error update
      expect(jobModule.updateJob).toHaveBeenCalledTimes(1);
      expect(jobModule.updateJob.mock.calls[0][1].status).toBe('Complete');
      expect(jobModule.startNextJob).toHaveBeenCalled();
    });

    describe('auto-retry of retryable download failures', () => {
      const make403Failure = (overrides = {}) => ({
        youtubeId: 'vid403aaaa1',
        title: 'Failing Video',
        channel: 'Some Channel',
        error: 'unable to download video data: HTTP Error 403: Forbidden',
        url: null,
        ...overrides
      });

      const primeFailure = (failure) => {
        downloadResultProcessor.partitionDownloadResults.mockReturnValue({
          successfulVideos: [],
          failedVideosList: [failure]
        });
      };

      it('releases failed video activity before enqueueing auto-retry', async () => {
        primeFailure(make403Failure());
        jobModule.getJob.mockReturnValue({ data: {} });
        const order = [];
        const finishSpy = jest.spyOn(videoActivity, 'finish').mockImplementation(() => {
          order.push('finish');
        });
        const enqueueAutoRetry = jest.fn().mockImplementation(async () => {
          order.push('enqueue');
          return { vid403aaaa1: 'retry-job-1' };
        });

        await finalizeDownloadJob(makeContext({ code: 1, enqueueAutoRetry }));

        expect(order).toEqual(['finish', 'enqueue']);
        finishSpy.mockRestore();
      });

      it('enqueues an auto-retry job before the terminal persist', async () => {
        const failure = make403Failure();
        primeFailure(failure);
        jobModule.getJob.mockReturnValue({ data: { overrideSettings: { resolution: '720' } } });
        const enqueueAutoRetry = jest.fn().mockResolvedValue({ vid403aaaa1: 'retry-job-1' });

        await finalizeDownloadJob(makeContext({ code: 1, enqueueAutoRetry, runId: 'run-9' }));

        expect(enqueueAutoRetry).toHaveBeenCalledWith({
          retryVideos: [{
            youtubeId: 'vid403aaaa1',
            url: 'https://www.youtube.com/watch?v=vid403aaaa1',
            anonymousRetry: false
          }],
          autoRetryAttempt: 1,
          runId: 'run-9',
          sourceJobData: { overrideSettings: { resolution: '720' } }
        });
        // Enqueued while the source job is still In Progress, so the retry
        // queues as Pending instead of starting concurrently.
        expect(enqueueAutoRetry.mock.invocationCallOrder[0])
          .toBeLessThan(jobModule.updateJob.mock.invocationCallOrder[0]);
      });

      it('tags handed-off failures and excludes them from the final summary', async () => {
        const failure = make403Failure();
        primeFailure(failure);
        jobModule.getJob.mockReturnValue({ data: {} });
        const enqueueAutoRetry = jest.fn().mockResolvedValue({ vid403aaaa1: 'retry-job-1' });

        await finalizeDownloadJob(makeContext({ enqueueAutoRetry }));

        expect(failure.autoRetryQueued).toBe(true);
        const [, fields] = jobModule.updateJob.mock.calls[0];
        expect(fields.data.failedVideos[0]).toMatchObject({
          autoRetryQueued: true, autoRetryJobId: 'retry-job-1',
        });

        const finalCall = MessageEmitter.emitMessage.mock.calls.find(
          (call) => call[4] && call[4].finalSummary
        );
        expect(finalCall[4].finalSummary).toEqual(expect.objectContaining({
          totalFailed: 0,
          totalAutoRetried: 1,
          failedVideos: []
        }));
      });

      it('excludes handed-off failures from the run tracker totals', async () => {
        const failure = make403Failure();
        primeFailure(failure);
        jobModule.getJob.mockReturnValue({ data: {} });
        downloadRunTracker.isActive.mockReturnValue(true);
        const enqueueAutoRetry = jest.fn().mockResolvedValue({ vid403aaaa1: 'retry-job-1' });

        await finalizeDownloadJob(makeContext({ enqueueAutoRetry, runId: 'run-1' }));

        expect(downloadRunTracker.recordJobResult).toHaveBeenCalledWith('run-1', mockJobId, expect.objectContaining({
          totalFailed: 0,
          failedVideos: []
        }));
      });

      it('requeues cookie-specific Video unavailable anonymously when cookies are enabled', async () => {
        const failure = make403Failure({
          error: 'Video unavailable',
        });
        primeFailure(failure);
        configModule.getCookiesPath.mockReturnValue('/app/config/cookies.user.txt');
        const enqueueAutoRetry = jest.fn().mockResolvedValue({ vid403aaaa1: 'retry-job-1' });

        await finalizeDownloadJob(makeContext({
          code: 1,
          enqueueAutoRetry,
        }));

        expect(enqueueAutoRetry).toHaveBeenCalledWith(expect.objectContaining({
          retryVideos: [{
            youtubeId: 'vid403aaaa1',
            url: 'https://www.youtube.com/watch?v=vid403aaaa1',
            anonymousRetry: true,
          }],
        }));
        expect(failure.autoRetryQueued).toBe(true);
      });

      it('does not requeue cookie-specific Video unavailable after cookies were already disabled', async () => {
        const failure = make403Failure({
          error: 'Video unavailable',
        });
        primeFailure(failure);
        const enqueueAutoRetry = jest.fn();

        await finalizeDownloadJob(makeContext({
          code: 1,
          enqueueAutoRetry,
          cookiesEnabled: false,
        }));

        expect(enqueueAutoRetry).not.toHaveBeenCalled();
        expect(failure.autoRetryQueued).toBeUndefined();
      });

      it('does not mark failed videos as handed off when no retry was admitted', async () => {
        const failure = make403Failure();
        primeFailure(failure);
        await finalizeDownloadJob(makeContext({ enqueueAutoRetry: jest.fn().mockResolvedValue({}) }));
        expect(failure.autoRetryQueued).toBeUndefined();
        expect(failure.autoRetryJobId).toBeUndefined();
        expect(jobModule.updateJob.mock.calls[0][1].data.failedVideos).toContainEqual(
          expect.objectContaining({ youtubeId: failure.youtubeId })
        );
      });

      it('does not enqueue when bot detection fired', async () => {
        primeFailure(make403Failure());
        const enqueueAutoRetry = jest.fn();

        await finalizeDownloadJob(makeContext({
          code: 1,
          enqueueAutoRetry,
          router: makeRouter({ botDetected: true })
        }));

        expect(enqueueAutoRetry).not.toHaveBeenCalled();
      });

      it('does not enqueue when the job was manually terminated', async () => {
        primeFailure(make403Failure());
        const enqueueAutoRetry = jest.fn();

        await finalizeDownloadJob(makeContext({
          code: null,
          signal: 'SIGTERM',
          wasManuallyTerminated: true,
          manualReason: 'User requested termination',
          enqueueAutoRetry
        }));

        expect(enqueueAutoRetry).not.toHaveBeenCalled();
      });

      it('does not enqueue once the attempt budget is spent', async () => {
        primeFailure(make403Failure());
        jobModule.getJob.mockReturnValue({ data: { autoRetryAttempt: 1 } });
        const enqueueAutoRetry = jest.fn();

        await finalizeDownloadJob(makeContext({ code: 1, enqueueAutoRetry }));

        expect(enqueueAutoRetry).not.toHaveBeenCalled();
      });

      it('does not enqueue when downloadAutoRetryCount is 0', async () => {
        primeFailure(make403Failure());
        configModule.getConfig.mockReturnValue({ downloadAutoRetryCount: 0 });
        const enqueueAutoRetry = jest.fn();

        await finalizeDownloadJob(makeContext({ code: 1, enqueueAutoRetry }));

        expect(enqueueAutoRetry).not.toHaveBeenCalled();
      });

      it('does not enqueue for failures without the 403 signature', async () => {
        primeFailure(make403Failure({ error: 'Postprocessing failed' }));
        const enqueueAutoRetry = jest.fn();

        await finalizeDownloadJob(makeContext({ code: 1, enqueueAutoRetry }));

        expect(enqueueAutoRetry).not.toHaveBeenCalled();
      });

      it('keeps the failure reported when enqueueing the retry fails', async () => {
        const failure = make403Failure();
        primeFailure(failure);
        jobModule.getJob.mockReturnValue({ data: {} });
        const enqueueAutoRetry = jest.fn().mockRejectedValue(new Error('queue boom'));

        await finalizeDownloadJob(makeContext({ enqueueAutoRetry }));

        expect(logger.error).toHaveBeenCalledWith(
          { err: expect.any(Error), jobId: mockJobId },
          'Failed to enqueue auto-retry for retryable download failures'
        );
        expect(failure.autoRetryQueued).toBeUndefined();
        const finalCall = MessageEmitter.emitMessage.mock.calls.find(
          (call) => call[4] && call[4].finalSummary
        );
        expect(finalCall[4].finalSummary).toEqual(expect.objectContaining({
          totalFailed: 1,
          totalAutoRetried: 0
        }));
      });
    });

    describe('failure diagnoses', () => {
      const make403Failure = (overrides = {}) => ({
        youtubeId: 'vid403aaaa1',
        title: 'Failing Video',
        channel: 'Some Channel',
        error: 'unable to download video data: HTTP Error 403: Forbidden',
        url: null,
        ...overrides
      });

      const primeFailure = (failure) => {
        downloadResultProcessor.partitionDownloadResults.mockReturnValue({
          successfulVideos: [],
          failedVideosList: [failure]
        });
      };

      const emittedFinalSummary = () => {
        const finalCall = MessageEmitter.emitMessage.mock.calls.find(
          (call) => call[4] && call[4].finalSummary
        );
        return finalCall ? finalCall[4].finalSummary : null;
      };

      it('stamps a cookie-403 diagnosis and includes advice in payload and summary', async () => {
        const failure = make403Failure();
        primeFailure(failure);
        configModule.getCookiesPath.mockReturnValue('/app/config/cookies.user.txt');

        await finalizeDownloadJob(makeContext({ code: 1 }));

        expect(failure.diagnosisKey).toBe('http-403-cookies-enabled');
        const [, fields] = jobModule.updateJob.mock.calls[0];
        expect(fields.data.diagnoses).toHaveLength(1);
        expect(fields.data.diagnoses[0]).toEqual(expect.objectContaining({
          key: 'http-403-cookies-enabled',
          count: 1
        }));
        expect(emittedFinalSummary().diagnoses).toHaveLength(1);
      });

      it('uses the cookies-disabled advice when no cookie file is configured', async () => {
        const failure = make403Failure();
        primeFailure(failure);

        await finalizeDownloadJob(makeContext({ code: 1 }));

        expect(failure.diagnosisKey).toBe('http-403-cookies-disabled');
      });

      it('passes diagnoses to the run tracker when the job belongs to a run', async () => {
        primeFailure(make403Failure());
        configModule.getCookiesPath.mockReturnValue('/app/config/cookies.user.txt');
        downloadRunTracker.isActive.mockReturnValue(true);

        await finalizeDownloadJob(makeContext({ code: 1, runId: 'run-1' }));

        expect(downloadRunTracker.recordJobResult).toHaveBeenCalledWith('run-1', mockJobId, expect.objectContaining({
          diagnoses: [expect.objectContaining({ key: 'http-403-cookies-enabled', count: 1 })]
        }));
      });

      it('does not diagnose failures handed off to auto-retry', async () => {
        const failure = make403Failure();
        primeFailure(failure);
        jobModule.getJob.mockReturnValue({ data: {} });
        const enqueueAutoRetry = jest.fn().mockResolvedValue({ vid403aaaa1: 'retry-job-1' });

        await finalizeDownloadJob(makeContext({ enqueueAutoRetry }));

        expect(failure.diagnosisKey).toBeUndefined();
        expect(emittedFinalSummary().diagnoses).toEqual([]);
      });

      it('sends a notification for a diagnosed failure-only job', async () => {
        primeFailure(make403Failure());
        configModule.getCookiesPath.mockReturnValue('/app/config/cookies.user.txt');

        await finalizeDownloadJob(makeContext({ code: 1 }));

        expect(notificationModule.sendDownloadNotification).toHaveBeenCalledWith(
          expect.objectContaining({
            finalSummary: expect.objectContaining({
              totalFailed: 1,
              diagnoses: [expect.objectContaining({ key: 'http-403-cookies-enabled' })]
            })
          })
        );
      });

      describe('a quiet repeat try of a blocked Sonarr/Radarr grab', () => {
        beforeEach(() => {
          jobModule.getJob.mockReturnValue({ data: { quietBlockedFailure: true } });
        });

        it('does not notify when the block is the only failure', async () => {
          primeFailure(make403Failure());

          await finalizeDownloadJob(makeContext({ code: 1 }));

          expect(emittedFinalSummary().diagnoses).toEqual([expect.objectContaining({ key: 'http-403-cookies-disabled' })]);
          expect(notificationModule.sendDownloadNotification).not.toHaveBeenCalled();
        });

        it('reads the flag from a queued job, whose data is nested', async () => {
          jobModule.getJob.mockReturnValue({ data: { data: { quietBlockedFailure: true } } });
          primeFailure(make403Failure());

          await finalizeDownloadJob(makeContext({ code: 1 }));

          expect(notificationModule.sendDownloadNotification).not.toHaveBeenCalled();
        });

        it('still notifies for a failure that is not a block', async () => {
          const failure = make403Failure({ youtubeId: 'bigvideo001', error: 'Conversion failed!' });
          primeFailure(failure);
          tempSpaceProbe.findOutOfSpaceFailures.mockResolvedValue(new Set(['bigvideo001']));

          await finalizeDownloadJob(makeContext({ code: 1 }));

          expect(notificationModule.sendDownloadNotification).toHaveBeenCalled();
        });

        it('still notifies when the download succeeded', async () => {
          await finalizeDownloadJob(makeContext());

          expect(notificationModule.sendDownloadNotification).toHaveBeenCalled();
        });
      });

      it('does not notify for an undiagnosed failure-only job', async () => {
        primeFailure(make403Failure({ error: 'Postprocessing failed with exit code 1' }));

        await finalizeDownloadJob(makeContext({ code: 1 }));

        expect(notificationModule.sendDownloadNotification).not.toHaveBeenCalled();
      });

      it('does not notify for a manually terminated job even with diagnosed failures', async () => {
        primeFailure(make403Failure());
        configModule.getCookiesPath.mockReturnValue('/app/config/cookies.user.txt');

        await finalizeDownloadJob(makeContext({
          code: null,
          signal: 'SIGTERM',
          wasManuallyTerminated: true,
          manualReason: 'User requested termination'
        }));

        expect(notificationModule.sendDownloadNotification).not.toHaveBeenCalled();
      });

      describe('out of temp space', () => {
        const mergeFailure = () => make403Failure({ youtubeId: 'bigvideo001', error: 'Conversion failed!' });

        it('diagnoses a failed merge the probe measured as out of space', async () => {
          const failure = mergeFailure();
          primeFailure(failure);
          tempSpaceProbe.findOutOfSpaceFailures.mockResolvedValue(new Set(['bigvideo001']));

          await finalizeDownloadJob(makeContext({ code: 1 }));

          expect(failure.diagnosisKey).toBe('temp-out-of-space');
        });

        it('gives the probe the failed videos and the files this run downloaded', async () => {
          const failure = mergeFailure();
          primeFailure(failure);
          const partialDestinations = new Set(['/tmp/youtarr-downloads/Chan/Big [bigvideo001].f298.mp4']);

          await finalizeDownloadJob(makeContext({ code: 1, router: makeRouter({ partialDestinations }) }));

          expect(tempSpaceProbe.findOutOfSpaceFailures).toHaveBeenCalledWith([failure], partialDestinations);
        });

        it('measures before the failed video\'s temp files are removed', async () => {
          primeFailure(mergeFailure());

          await finalizeDownloadJob(makeContext({ code: 1 }));

          const [measuredAt] = tempSpaceProbe.findOutOfSpaceFailures.mock.invocationCallOrder;
          const [partialCleanedAt] = downloadCleanup.cleanupPartialFiles.mock.invocationCallOrder;
          const [videoCleanedAt] = downloadCleanup.cleanupInProgressVideos.mock.invocationCallOrder;
          expect(measuredAt).toBeLessThan(Math.min(partialCleanedAt, videoCleanedAt));
        });
      });

      it('diagnoses a video the post-processor refused to move into a folder that looks unmounted', async () => {
        const failure = make403Failure({ youtubeId: 'blockedvid1', error: 'Command returned error code 1' });
        primeFailure(failure);

        await finalizeDownloadJob(makeContext({
          code: 1,
          router: makeRouter({ destinationUnavailableIds: new Set(['blockedvid1']) }),
        }));

        expect(failure.diagnosisKey).toBe('destination-unavailable');
      });

      it('finalizes normally when the advisor throws', async () => {
        const failure = make403Failure();
        primeFailure(failure);
        failureAdvisor.adviseFailures.mockImplementation(() => {
          throw new Error('advisor boom');
        });

        await finalizeDownloadJob(makeContext({ code: 1 }));

        expect(jobModule.updateJob).toHaveBeenCalled();
        expect(emittedFinalSummary()).toEqual(expect.objectContaining({
          totalFailed: 1,
          diagnoses: []
        }));
        expect(logger.error).toHaveBeenCalledWith(
          { err: expect.any(Error), jobId: mockJobId },
          'Failure advisor threw; continuing without diagnoses'
        );
      });
    });
  });

  describe('saveIntermediateGroupResults', () => {
    it('should warn when intermediate group results cannot find the job', async () => {
      jobModule.getJob.mockReturnValue(undefined);

      await saveIntermediateGroupResults(
        mockJobId,
        '1 videos.',
        [{ youtubeId: 'success1234', filePath: '/output/new.mp4', fileSize: '1024' }],
        [],
        0
      );

      expect(logger.warn).toHaveBeenCalledWith(
        { jobId: mockJobId },
        'Unable to merge intermediate group results; job not found'
      );
      expect(jobModule.updateJob).not.toHaveBeenCalled();
      expect(jobModule.saveJobOnly).not.toHaveBeenCalled();
    });

    it('merges terminatedChannels across intermediate groups and dedupes by channelId', async () => {
      const job = {
        data: {
          videos: [],
          failedVideos: [],
          cumulativeSkipped: 0,
          terminatedChannels: [
            { channelId: 'UCdupe000000000000000000', uploader: 'First Wins', url: 'first', terminatedAt: '2026-01-01' }
          ]
        }
      };
      jobModule.getJob.mockReturnValue(job);

      await saveIntermediateGroupResults(
        mockJobId,
        'output',
        [],
        [],
        0,
        {},
        [
          { channelId: 'UCdupe000000000000000000', uploader: 'Should Not Replace', url: 'second', terminatedAt: '2026-02-02' },
          { channelId: 'UCnew0000000000000000000', uploader: 'New Channel', url: 'newurl', terminatedAt: '2026-02-02' }
        ]
      );

      const updateCall = jobModule.updateJob.mock.calls.find(call => call[0] === mockJobId);
      expect(updateCall).toBeDefined();
      const merged = updateCall[1].data.terminatedChannels;
      expect(merged).toHaveLength(2);
      // First write wins on duplicate
      expect(merged.find(c => c.channelId === 'UCdupe000000000000000000')).toEqual(
        expect.objectContaining({ uploader: 'First Wins' })
      );
      expect(merged.find(c => c.channelId === 'UCnew0000000000000000000')).toEqual(
        expect.objectContaining({ uploader: 'New Channel' })
      );
    });

    it('merges terminationFailures across intermediate groups and dedupes by channel id', async () => {
      const job = {
        data: {
          videos: [],
          failedVideos: [],
          cumulativeSkipped: 0,
          terminationFailures: ['UCdupe000000000000000000']
        }
      };
      jobModule.getJob.mockReturnValue(job);

      await saveIntermediateGroupResults(
        mockJobId,
        'output',
        [],
        [],
        0,
        {},
        [],
        ['UCdupe000000000000000000', 'UCnew0000000000000000000']
      );

      const updateCall = jobModule.updateJob.mock.calls.find(call => call[0] === mockJobId);
      const merged = updateCall[1].data.terminationFailures;
      expect(merged).toEqual(['UCdupe000000000000000000', 'UCnew0000000000000000000']);
    });

    it('merges incompleteVideos across intermediate groups and dedupes by video id', async () => {
      const warning = (fragment) => ({
        type: 'skipped-fragments',
        severity: 'warning',
        diagnosisKey: 'video-saved-with-missing-fragments',
        title: 'Video saved with missing fragments',
        message: `Saved without fragment ${fragment}.`,
        skippedFragments: [fragment],
        totalFragments: 115,
      });
      const job = {
        data: {
          videos: [],
          failedVideos: [],
          incompleteVideos: [{
            youtubeId: 'vid-one',
            error: 'Existing warning',
            diagnosisKey: 'video-saved-with-missing-fragments',
            severity: 'warning',
          }],
          cumulativeSkipped: 0,
        }
      };
      jobModule.getJob.mockReturnValue(job);

      await saveIntermediateGroupResults(
        mockJobId,
        'output',
        [
          { youtubeId: 'vid-one', youTubeVideoName: 'One', youTubeChannelName: 'Chan', downloadWarning: warning(115) },
          { youtubeId: 'vid-two', youTubeVideoName: 'Two', youTubeChannelName: 'Chan', downloadWarning: warning(116) },
        ],
        [],
        0
      );

      const updateCall = jobModule.updateJob.mock.calls.find(call => call[0] === mockJobId);
      const merged = updateCall[1].data.incompleteVideos;
      expect(merged.map((video) => video.youtubeId)).toEqual(['vid-one', 'vid-two']);
      expect(merged[0].error).toBe('Existing warning');
    });

    it('merges diagnoses across intermediate groups, deduping by key and summing counts', async () => {
      const job = {
        data: {
          videos: [],
          failedVideos: [],
          cumulativeSkipped: 0,
          diagnoses: [{ key: 'http-403-cookies-enabled', title: 't', message: 'm', count: 2 }]
        }
      };
      jobModule.getJob.mockReturnValue(job);

      await saveIntermediateGroupResults(
        mockJobId,
        'output',
        [],
        [],
        0,
        {},
        [],
        [],
        [
          { key: 'http-403-cookies-enabled', title: 't', message: 'm', count: 1 },
          { key: 'bot-check-cookies-disabled', title: 'bt', message: 'bm', count: 1 }
        ]
      );

      const updateCall = jobModule.updateJob.mock.calls.find(call => call[0] === mockJobId);
      const merged = updateCall[1].data.diagnoses;
      expect(merged).toHaveLength(2);
      expect(merged.find(d => d.key === 'http-403-cookies-enabled').count).toBe(3);
      expect(merged.find(d => d.key === 'bot-check-cookies-disabled').count).toBe(1);
    });
  });

  describe('skipped HLS fragments', () => {
    const incompleteWarning = () => ({
      type: 'skipped-fragments',
      severity: 'warning',
      diagnosisKey: 'video-saved-with-missing-fragments',
      title: 'Video saved with missing fragments',
      message: 'YouTube returned no data for fragment 115 of 115. The video was saved without that part.',
      skippedFragments: [115],
      totalFragments: 115,
    });

    const primeIncomplete = (downloadWarning) => {
      downloadResultProcessor.partitionDownloadResults.mockReturnValue({
        successfulVideos: [{
          youtubeId: '0eU4hW_cr5I',
          youTubeVideoName: 'Fragmented',
          youTubeChannelName: 'Chan',
          fileSize: '177226096',
          downloadWarning,
        }],
        failedVideosList: []
      });
    };

    it('saves a small-gap fragment video as downloaded and completes with warnings', async () => {
      primeIncomplete(incompleteWarning());

      await finalizeDownloadJob(makeContext({ code: 1 }));

      const [, fields] = jobModule.updateJob.mock.calls[0];
      expect(fields.status).toBe('Complete with Warnings');
      expect(fields.data.videos).toHaveLength(1);
      expect(fields.data.videos[0].downloadWarning.diagnosisKey).toBe('video-saved-with-missing-fragments');
      expect(fields.data.failedVideos).toEqual([]);
      expect(fields.data.diagnoses).toEqual([
        expect.objectContaining({ key: 'video-saved-with-missing-fragments', count: 1 })
      ]);
      expect(downloadResultProcessor.reconcileArchive).toHaveBeenCalledWith(expect.objectContaining({
        failedVideosList: [],
        videoData: [expect.objectContaining({ youtubeId: '0eU4hW_cr5I' })]
      }));
      const finalCall = MessageEmitter.emitMessage.mock.calls.find((call) => call[4] && call[4].finalSummary);
      expect(finalCall[4].finalSummary.incompleteVideos).toEqual([
        expect.objectContaining({
          youtubeId: '0eU4hW_cr5I',
          diagnosisKey: 'video-saved-with-missing-fragments',
        })
      ]);
      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ youtubeId: '0eU4hW_cr5I', skippedFragments: [115] }),
        'Video saved with missing fragments'
      );
    });

    it('reports a large fragment gap at error level while still saving and tracking the video', async () => {
      const warning = { ...incompleteWarning(), severity: 'error', diagnosisKey: 'downloaded-incomplete', title: 'Downloaded incomplete' };
      primeIncomplete(warning);

      await finalizeDownloadJob(makeContext({ code: 1 }));

      const [, fields] = jobModule.updateJob.mock.calls[0];
      expect(fields.status).toBe('Error');
      expect(fields.output).toBe('0 videos. Error: downloaded incomplete');
      expect(fields.data.videos).toHaveLength(1);
      expect(fields.data.failedVideos).toEqual([]);
      expect(fields.data.diagnoses).toEqual([
        expect.objectContaining({ key: 'downloaded-incomplete', count: 1 })
      ]);
      expect(logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ youtubeId: '0eU4hW_cr5I', skippedFragments: [115] }),
        'Video downloaded incomplete'
      );
    });

    it('does not report an incomplete-only grouped run as a job failure', async () => {
      const warning = { ...incompleteWarning(), severity: 'error', diagnosisKey: 'downloaded-incomplete', title: 'Downloaded incomplete' };
      primeIncomplete(warning);
      jobModule.getJob.mockReturnValue({ status: 'Error', output: '1 videos. Error: downloaded incomplete' });
      downloadRunTracker.isActive.mockReturnValue(true);

      await finalizeDownloadJob(makeContext({ code: 1, runId: 'run-1' }));

      const summary = downloadRunTracker.recordJobResult.mock.calls[0][2];
      expect(summary.incompleteVideos).toHaveLength(1);
      expect(summary).not.toHaveProperty('jobIssue');
    });

    it('saves the fragment video with a warning when queuing auto-retry fails', async () => {
      VideoMetadataProcessor.processVideoMetadata.mockReturnValue([{
        youtubeId: '0eU4hW_cr5I',
        youTubeVideoName: 'Fragmented',
        youTubeChannelName: 'Chan',
        fileSize: '177226096',
      }]);
      downloadResultProcessor.partitionDownloadResults.mockReturnValue({
        successfulVideos: [],
        failedVideosList: [{
          youtubeId: '0eU4hW_cr5I',
          title: 'Fragmented',
          channel: 'Chan',
          error: 'Did not get any data blocks',
          url: null,
          fragmentSkipRetry: true,
          skippedFragments: [115],
          totalFragments: 115,
        }]
      });
      const dropFragmentSkipOnlyFailure = jest.fn().mockReturnValue({
        skippedFragments: [115],
        totalFragments: 115,
      });
      const errorTracker = makeErrorTracker({ dropFragmentSkipOnlyFailure });
      const enqueueAutoRetry = jest.fn().mockRejectedValue(new Error('downloads paused'));

      await finalizeDownloadJob(makeContext({ code: 1, enqueueAutoRetry, errorTracker }));

      const [, fields] = jobModule.updateJob.mock.calls[0];
      expect(fields.status).toBe('Complete with Warnings');
      expect(fields.data.failedVideos).toEqual([]);
      expect(fields.data.videos[0].downloadWarning).toEqual(expect.objectContaining({
        diagnosisKey: 'video-saved-with-missing-fragments',
        skippedFragments: [115],
      }));
      expect(dropFragmentSkipOnlyFailure).toHaveBeenCalledWith('0eU4hW_cr5I');
      expect(downloadResultProcessor.reconcileArchive).toHaveBeenCalledWith(expect.objectContaining({
        failedVideosList: [],
      }));
    });

    it('asks result processing to retry skipped fragments while retry budget remains', async () => {
      configModule.getConfig.mockReturnValue({ downloadAutoRetryCount: 1 });
      await finalizeDownloadJob(makeContext({ enqueueAutoRetry: jest.fn() }));

      expect(downloadResultProcessor.partitionDownloadResults).toHaveBeenCalledWith(
        expect.anything(), expect.anything(), expect.anything(), expect.anything(),
        { retryFragmentSkips: true }
      );
    });

    it('only asks for one fragment retry even when the auto-retry budget is higher', async () => {
      configModule.getConfig.mockReturnValue({ downloadAutoRetryCount: 3 });
      jobModule.getJob.mockReturnValue({ data: { autoRetryAttempt: 1 } });
      await finalizeDownloadJob(makeContext({ enqueueAutoRetry: jest.fn() }));

      expect(downloadResultProcessor.partitionDownloadResults).toHaveBeenCalledWith(
        expect.anything(), expect.anything(), expect.anything(), expect.anything(),
        { retryFragmentSkips: false }
      );
    });

    it('does not ask for a fragment retry when auto-retry is disabled', async () => {
      configModule.getConfig.mockReturnValue({ downloadAutoRetryCount: 0 });
      await finalizeDownloadJob(makeContext({ enqueueAutoRetry: jest.fn() }));

      expect(downloadResultProcessor.partitionDownloadResults).toHaveBeenCalledWith(
        expect.anything(), expect.anything(), expect.anything(), expect.anything(),
        { retryFragmentSkips: false }
      );
    });
  });

  describe('stderrHasOnlyBenignWarnings', () => {
    it('returns true when every line matches a benign warning pattern', () => {
      const stderr = [
        'WARNING: [youtube] abc: The extractor specified to use impersonation for this download',
        'WARNING: --paths is ignored since an absolute path is given in output template'
      ].join('\n');

      expect(stderrHasOnlyBenignWarnings(stderr)).toBe(true);
    });

    it('returns false when any line is not a known benign warning', () => {
      const stderr = [
        'WARNING: [youtube] abc: The extractor specified to use impersonation for this download',
        'WARNING: Some unexpected non-whitelisted warning'
      ].join('\n');

      expect(stderrHasOnlyBenignWarnings(stderr)).toBe(false);
    });

    it('returns false for empty stderr so callers keep their own guard', () => {
      expect(stderrHasOnlyBenignWarnings('')).toBe(false);
      expect(stderrHasOnlyBenignWarnings('   \n  ')).toBe(false);
    });

    it('treats the PO-token advisory and the SABR experiment warning as benign', () => {
      const stderr = [
        'WARNING: [youtube] abc: mweb client https formats require a GVS PO Token which was not provided. They will be skipped as they may yield HTTP Error 403.',
        'WARNING: [youtube] abc: Some web_embedded client https formats have been skipped as they are missing a URL. YouTube may have enabled the SABR-only streaming experiment for your account.'
      ].join('\n');

      expect(stderrHasOnlyBenignWarnings(stderr)).toBe(true);
    });

    it('treats the SponsorBlock duration mismatch warning as benign', () => {
      const stderr = 'WARNING: Some SponsorBlock segments are from a video of different duration, maybe from an old version of this video\n';

      expect(stderrHasOnlyBenignWarnings(stderr)).toBe(true);
    });

    it('treats the throttle re-extraction warning as benign', () => {
      const stderr = '\nWARNING: The download speed is below throttle limit; Re-extracting data\n';

      expect(stderrHasOnlyBenignWarnings(stderr)).toBe(true);
    });

    it('still flags a failed subtitle download', () => {
      const stderr = [
        'WARNING: --paths is ignored since an absolute path is given in output template',
        'WARNING: Unable to download video subtitles for \'en\': HTTP Error 429: Too Many Requests',
        'WARNING: Skipping embedding en subtitle because the file is missing'
      ].join('\n');

      expect(stderrHasOnlyBenignWarnings(stderr)).toBe(false);
    });
  });
});
