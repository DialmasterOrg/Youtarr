/* eslint-env jest */

const {
  adviseFailures,
  mergeDiagnoses,
  isYoutubeBlock,
  diagnoseIncompleteDownload,
  adviseIncompleteVideos,
  buildIncompleteVideoRecords,
  attachVideoWarnings,
} = require('../failureAdvisor');
// The wording itself is tested with youtubeBlockAdvice; these tests check
// that each failure gets the advice for its kind and cookie state.
const { KIND, adviceFor } = require('../../youtubeBlockAdvice');

const failedVideo = (overrides = {}) => ({
  youtubeId: 'abc123def45',
  title: 'Some Video',
  channel: 'Some Channel',
  error: 'unable to download video data: HTTP Error 403: Forbidden',
  url: null,
  ...overrides,
});

const context = (overrides = {}) => ({
  cookiesEnabled: false,
  anonymousRetry: false,
  httpForbiddenDetected: false,
  botDetected: false,
  ...overrides,
});

describe('failureAdvisor', () => {
  describe('http-403 advice', () => {
    it('diagnoses a 403 failure with cookies enabled as a cookie problem', () => {
      const videos = [failedVideo()];
      const diagnoses = adviseFailures(videos, context({ cookiesEnabled: true }));

      expect(videos[0].diagnosisKey).toBe('http-403-cookies-enabled');
      expect(diagnoses).toHaveLength(1);
      expect(diagnoses[0].key).toBe('http-403-cookies-enabled');
      expect(diagnoses[0].count).toBe(1);
      expect(diagnoses[0].message).toMatch(/re-export fresh cookies/i);
      expect(diagnoses[0].message).toMatch(/disable cookies/i);
      expect(diagnoses[0].message).toBe(adviceFor(KIND.HTTP_403, { cookiesEnabled: true }).message);
    });

    it('diagnoses a 403 failure without cookies as possibly fixable by cookies', () => {
      const videos = [failedVideo()];
      const diagnoses = adviseFailures(videos, context({ cookiesEnabled: false }));

      expect(videos[0].diagnosisKey).toBe('http-403-cookies-disabled');
      expect(diagnoses[0].message).toBe(adviceFor(KIND.HTTP_403, { cookiesEnabled: false }).message);
    });

    it('diagnoses a 403 during the no-cookies fallback without recommending cookies', () => {
      const videos = [failedVideo()];
      const diagnoses = adviseFailures(videos, context({
        cookiesEnabled: false,
        anonymousRetry: true,
      }));

      expect(videos[0].diagnosisKey).toBe('http-403-anonymous-retry');
      expect(diagnoses[0].key).toBe('http-403-anonymous-retry');
      expect(diagnoses[0].message).toMatch(/no-cookies fallback/i);
      expect(diagnoses[0].message).toMatch(/genuinely unavailable/i);
      expect(diagnoses[0].message).not.toMatch(/upload.*cookies|set.*cookies|enable.*cookies|re-export/i);
    });

    it('matches fragment-shaped failures only when the run-level 403 flag is set', () => {
      const fragmentVideo = () => failedVideo({ error: 'fragment 3 not found, unable to continue' });

      const flagged = [fragmentVideo()];
      adviseFailures(flagged, context({ httpForbiddenDetected: true }));
      expect(flagged[0].diagnosisKey).toBe('http-403-cookies-disabled');

      const unflagged = [fragmentVideo()];
      const diagnoses = adviseFailures(unflagged, context({ httpForbiddenDetected: false }));
      expect(unflagged[0].diagnosisKey).toBeUndefined();
      expect(diagnoses).toEqual([]);
    });
  });

  describe('bot-check advice', () => {
    it('diagnoses the bot-check error with cookies enabled as stale cookies', () => {
      const videos = [failedVideo({ error: 'Sign in to confirm you\'re not a bot. Use --cookies for authentication' })];
      const diagnoses = adviseFailures(videos, context({ cookiesEnabled: true }));

      expect(videos[0].diagnosisKey).toBe('bot-check-cookies-enabled');
      expect(diagnoses[0].message).toMatch(/expired or rotated/i);
      expect(diagnoses[0].message).toBe(adviceFor(KIND.BOT_CHECK, { cookiesEnabled: true }).message);
    });

    it('diagnoses the bot-check error without cookies as needing cookies', () => {
      const videos = [failedVideo({ error: 'Sign in to confirm you\'re not a bot' })];
      const diagnoses = adviseFailures(videos, context({ cookiesEnabled: false }));

      expect(videos[0].diagnosisKey).toBe('bot-check-cookies-disabled');
      expect(diagnoses[0].message).toBe(adviceFor(KIND.BOT_CHECK, { cookiesEnabled: false }).message);
    });

    it('diagnoses a bot check during the no-cookies fallback without recommending cookies', () => {
      const videos = [failedVideo({ error: 'Sign in to confirm you\'re not a bot' })];
      const diagnoses = adviseFailures(videos, context({
        cookiesEnabled: false,
        anonymousRetry: true,
      }));

      expect(videos[0].diagnosisKey).toBe('bot-check-anonymous-retry');
      expect(diagnoses[0].key).toBe('bot-check-anonymous-retry');
      expect(diagnoses[0].message).toMatch(/no-cookies fallback/i);
      expect(diagnoses[0].message).toMatch(/genuinely unavailable/i);
      expect(diagnoses[0].message).not.toMatch(/upload.*cookies|set.*cookies|enable.*cookies|re-export/i);
    });

    it('applies bot-check advice to download failures when bot detection fired run-wide', () => {
      const videos = [failedVideo({ error: 'Unable to extract video data' })];
      adviseFailures(videos, context({ botDetected: true }));

      expect(videos[0].diagnosisKey).toBe('bot-check-cookies-disabled');
    });

    it('leaves unrelated failures undecorated even when bot detection fired run-wide', () => {
      const videos = [failedVideo({ error: 'Postprocessing failed with exit code 1' })];
      const diagnoses = adviseFailures(videos, context({ botDetected: true }));

      expect(videos[0].diagnosisKey).toBeUndefined();
      expect(diagnoses).toEqual([]);
    });

    it('prefers bot-check over http-403 when both match', () => {
      const videos = [failedVideo({ error: 'HTTP Error 403: Forbidden. Sign in to confirm you\'re not a bot' })];
      adviseFailures(videos, context({ cookiesEnabled: true }));

      expect(videos[0].diagnosisKey).toBe('bot-check-cookies-enabled');
    });
  });

  describe('out-of-space advice', () => {
    const mergeFailure = (overrides = {}) => failedVideo({ error: 'Conversion failed!', ...overrides });

    it('diagnoses a failure the finalizer measured as out of temp space', () => {
      const videos = [mergeFailure()];
      const diagnoses = adviseFailures(videos, context({ outOfSpaceVideoIds: new Set(['abc123def45']) }));

      expect(videos[0].diagnosisKey).toBe('temp-out-of-space');
      expect(diagnoses).toHaveLength(1);
      expect(diagnoses[0].count).toBe(1);
      expect(diagnoses[0].message).toMatch(/temporary download folder/i);
      expect(diagnoses[0].message).toMatch(/twice/i);
    });

    it('does not assume where the temp folder lives or that the setting can be changed', () => {
      const diagnoses = adviseFailures([mergeFailure()], context({ outOfSpaceVideoIds: new Set(['abc123def45']) }));

      expect(diagnoses[0].message).toMatch(/server log names the folder/i);
      expect(diagnoses[0].message).not.toMatch(/inside the container|docker|turning it off/i);
    });

    it('leaves a failed merge undiagnosed when it was not measured as out of space', () => {
      const videos = [mergeFailure()];
      const diagnoses = adviseFailures(videos, context({ outOfSpaceVideoIds: new Set(['othervideo1']) }));

      expect(videos[0].diagnosisKey).toBeUndefined();
      expect(diagnoses).toEqual([]);
    });

    it('prefers out-of-space over a run-wide bot check', () => {
      const videos = [mergeFailure({ error: 'unable to download video data: [Errno 28] No space left on device' })];
      adviseFailures(videos, context({
        botDetected: true,
        outOfSpaceVideoIds: new Set(['abc123def45']),
      }));

      expect(videos[0].diagnosisKey).toBe('temp-out-of-space');
    });
  });

  describe('destination-unavailable advice', () => {
    const moveRefused = () => failedVideo({ error: 'Command returned error code 1' });

    it('diagnoses a video the post-processor refused to move into a folder that looks unmounted', () => {
      const videos = [moveRefused()];
      const diagnoses = adviseFailures(videos, context({ destinationUnavailableIds: new Set(['abc123def45']) }));

      expect(videos[0].diagnosisKey).toBe('destination-unavailable');
      expect(diagnoses).toEqual([expect.objectContaining({ key: 'destination-unavailable', count: 1 })]);
      expect(diagnoses[0].message).toMatch(/not mounted/i);
      expect(diagnoses[0].message).toMatch(/server log names the folder/i);
    });

    it('points to "Rescan anyway", since a plain rescan holds back the videos of a folder that looks unmounted', () => {
      const [diagnosis] = adviseFailures([moveRefused()], context({ destinationUnavailableIds: new Set(['abc123def45']) }));

      expect(diagnosis.message).toMatch(/check that the drive or network share is mounted/i);
      expect(diagnosis.message).toMatch(/"Rescan anyway"/);
    });

    it('leaves another failed post-processing step undiagnosed', () => {
      const videos = [moveRefused()];
      const diagnoses = adviseFailures(videos, context({ destinationUnavailableIds: new Set(['othervideo1']) }));

      expect(videos[0].diagnosisKey).toBeUndefined();
      expect(diagnoses).toEqual([]);
    });
  });

  describe('aggregation', () => {
    it('dedupes repeated diagnoses into one entry with a count', () => {
      const videos = [failedVideo(), failedVideo({ youtubeId: 'second00000' }), failedVideo({ youtubeId: 'third000000' })];
      const diagnoses = adviseFailures(videos, context({ cookiesEnabled: true }));

      expect(diagnoses).toHaveLength(1);
      expect(diagnoses[0].count).toBe(3);
    });

    it('reports each distinct diagnosis separately', () => {
      const videos = [
        failedVideo(),
        failedVideo({ youtubeId: 'second00000', error: 'Sign in to confirm you\'re not a bot' }),
      ];
      const diagnoses = adviseFailures(videos, context());

      expect(diagnoses.map((d) => d.key).sort()).toEqual([
        'bot-check-cookies-disabled',
        'http-403-cookies-disabled',
      ]);
    });
  });

  describe('mergeDiagnoses', () => {
    const diagnosis = (overrides = {}) => ({
      key: 'http-403-cookies-enabled',
      title: 'YouTube blocked the download while using your cookies',
      message: 'advice text',
      count: 1,
      ...overrides,
    });

    it('sums counts for the same key and keeps distinct keys separate', () => {
      const merged = mergeDiagnoses(
        [diagnosis({ count: 2 })],
        [diagnosis({ count: 3 }), diagnosis({ key: 'bot-check-cookies-disabled', count: 1 })]
      );

      expect(merged).toHaveLength(2);
      expect(merged.find((d) => d.key === 'http-403-cookies-enabled').count).toBe(5);
      expect(merged.find((d) => d.key === 'bot-check-cookies-disabled').count).toBe(1);
    });

    it('preserves title and message from the first occurrence', () => {
      const merged = mergeDiagnoses([diagnosis()], [diagnosis({ title: 'other', message: 'other' })]);

      expect(merged[0].title).toBe('YouTube blocked the download while using your cookies');
      expect(merged[0].message).toBe('advice text');
    });

    it('tolerates missing or non-array inputs', () => {
      expect(mergeDiagnoses(null, [diagnosis()])).toHaveLength(1);
      expect(mergeDiagnoses([diagnosis()], undefined)).toHaveLength(1);
      expect(mergeDiagnoses(null, null)).toEqual([]);
      expect(mergeDiagnoses([null], [diagnosis()])).toHaveLength(1);
    });
  });

  describe('isYoutubeBlock', () => {
    it.each([
      'http-403-cookies-enabled',
      'http-403-cookies-disabled',
      'bot-check-cookies-enabled',
      'bot-check-cookies-disabled',
    ])('counts %s as a block', (key) => {
      expect(isYoutubeBlock(key)).toBe(true);
    });

    it.each([
      'http-403-anonymous-retry',
      'bot-check-anonymous-retry',
      'temp-out-of-space',
      undefined,
    ])('does not count %s as a block', (key) => {
      expect(isYoutubeBlock(key)).toBe(false);
    });
  });

  describe('skipped HLS fragments advice', () => {
    it('warns about a small gap and names the missing fragment', () => {
      const warning = diagnoseIncompleteDownload({ skippedFragments: [115], totalFragments: 115 });

      expect(warning).toEqual(expect.objectContaining({
        severity: 'warning',
        diagnosisKey: 'video-saved-with-missing-fragments',
        title: 'Video saved with missing fragments',
        skippedFragments: [115],
        totalFragments: 115,
      }));
      expect(warning.message).toBe(
        'YouTube returned no data for fragment 115 of 115. The video was saved without that part.'
      );
    });

    it('groups consecutive fragments into a range', () => {
      const warning = diagnoseIncompleteDownload({ skippedFragments: [115, 114], totalFragments: 2000 });

      expect(warning.message).toContain('fragments 114-115 of 2000');
      expect(warning.message).toContain('saved without those parts');
    });

    it.each([
      ['three fragments of 1000', [1, 2, 3], 1000],
      ['exactly five percent of the stream', [1, 2, 3], 60],
    ])('keeps the warning at the edge of the small-gap limits (%s)', (_name, skippedFragments, totalFragments) => {
      expect(diagnoseIncompleteDownload({ skippedFragments, totalFragments }).severity).toBe('warning');
    });

    it.each([
      ['more than three fragments', [1, 2, 3, 4], 1000],
      ['just over five percent of the stream', [1, 2, 3], 59],
      ['an unknown fragment total', [1], null],
    ])('reports %s as downloaded incomplete at error severity', (_name, skippedFragments, totalFragments) => {
      const warning = diagnoseIncompleteDownload({ skippedFragments, totalFragments });

      expect(warning).toEqual(expect.objectContaining({
        severity: 'error',
        diagnosisKey: 'downloaded-incomplete',
        title: 'Downloaded incomplete',
      }));
    });

    it('evaluates each media stream separately for multi-stream HLS downloads', () => {
      const warning = diagnoseIncompleteDownload({
        streams: [
          { skippedFragments: [10], totalFragments: 600 },
          { skippedFragments: [5], totalFragments: 30 },
        ],
      });

      expect(warning).toEqual(expect.objectContaining({
        severity: 'warning',
        diagnosisKey: 'video-saved-with-missing-fragments',
      }));
      expect(warning.message).toContain('fragment 10 of 600 and fragment 5 of 30');
      expect(warning.message).toContain('those parts');
    });

    it('reports a large gap on any stream as error severity', () => {
      const warning = diagnoseIncompleteDownload({
        streams: [
          { skippedFragments: [10], totalFragments: 600 },
          { skippedFragments: [5, 6], totalFragments: 30 },
        ],
      });

      expect(warning.severity).toBe('error');
      expect(warning.diagnosisKey).toBe('downloaded-incomplete');
    });

    it('reattaches saved warnings to videos reloaded from the database', () => {
      const warning = diagnoseIncompleteDownload({ skippedFragments: [115], totalFragments: 115 });
      const videos = [{ id: 1, youtubeId: '0eU4hW_cr5I', youTubeVideoName: 'Title' }];
      const jobData = {
        incompleteVideos: buildIncompleteVideoRecords([{
          youtubeId: '0eU4hW_cr5I',
          youTubeVideoName: 'Title',
          youTubeChannelName: 'Chan',
          downloadWarning: warning,
        }]),
        diagnoses: [{ key: warning.diagnosisKey, title: warning.title }],
      };

      expect(attachVideoWarnings(videos, jobData)[0].downloadWarning).toEqual(expect.objectContaining({
        diagnosisKey: warning.diagnosisKey,
        title: warning.title,
        message: warning.message,
        skippedFragments: [115],
        totalFragments: 115,
      }));
    });

    it('returns null when no fragment numbers were recorded', () => {
      expect(diagnoseIncompleteDownload({ skippedFragments: [], totalFragments: 10 })).toBeNull();
      expect(diagnoseIncompleteDownload()).toBeNull();
    });

    it('builds deduped incomplete-video diagnoses', () => {
      const records = [
        { youtubeId: 'one', diagnosisKey: 'video-saved-with-missing-fragments' },
        { youtubeId: 'two', diagnosisKey: 'video-saved-with-missing-fragments' },
        { youtubeId: 'three', diagnosisKey: 'downloaded-incomplete' },
      ];
      const diagnoses = adviseIncompleteVideos(records);

      expect(diagnoses).toEqual([
        expect.objectContaining({ key: 'video-saved-with-missing-fragments', count: 2 }),
        expect.objectContaining({ key: 'downloaded-incomplete', count: 1 }),
      ]);
    });

    it('builds video records for the job summary without the Unknown Channel placeholder', () => {
      const warning = diagnoseIncompleteDownload({ skippedFragments: [115], totalFragments: 115 });
      const records = buildIncompleteVideoRecords([
        {
          youtubeId: '0eU4hW_cr5I',
          youTubeVideoName: 'Title',
          youTubeChannelName: 'Unknown Channel',
          downloadWarning: warning,
        },
        { youtubeId: 'normalvideo', youTubeVideoName: 'Normal', fileSize: '1000' },
      ]);

      expect(records).toEqual([{
        youtubeId: '0eU4hW_cr5I',
        title: 'Title',
        channel: undefined,
        error: warning.message,
        diagnosisKey: warning.diagnosisKey,
        severity: warning.severity,
        skippedFragments: [115],
        totalFragments: 115,
      }]);
    });
  });

  describe('defensive behavior', () => {
    it('leaves unrecognized failures undecorated', () => {
      const videos = [failedVideo({ error: 'Video unavailable. This video is private' })];
      const diagnoses = adviseFailures(videos, context());

      expect(videos[0].diagnosisKey).toBeUndefined();
      expect(diagnoses).toEqual([]);
    });

    it('returns an empty list for empty or non-array input', () => {
      expect(adviseFailures([], context())).toEqual([]);
      expect(adviseFailures(null, context())).toEqual([]);
      expect(adviseFailures(undefined, context())).toEqual([]);
    });

    it('tolerates null entries and videos without an error string', () => {
      const videos = [null, failedVideo({ error: undefined }), failedVideo()];
      const diagnoses = adviseFailures(videos, context({ cookiesEnabled: true }));

      expect(diagnoses).toHaveLength(1);
      expect(diagnoses[0].count).toBe(1);
    });

    it('defaults to a safe context when none is provided', () => {
      const videos = [failedVideo()];
      const diagnoses = adviseFailures(videos);

      expect(videos[0].diagnosisKey).toBe('http-403-cookies-disabled');
      expect(diagnoses).toHaveLength(1);
    });
  });
});
