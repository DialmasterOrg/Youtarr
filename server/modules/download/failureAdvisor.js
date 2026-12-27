// Pure decision logic mapping known download-failure signatures to
// plain-language diagnoses with fix guidance. The finalizer runs this over
// the reportable failed videos. Advice text is stored once per job in the
// returned list; videos only carry a short diagnosisKey. No I/O here: disk
// measurements arrive in the context.

const { isTransient403Failure } = require('./transient403RetryPlanner');
const { isBotCheck } = require('../ytdlpBotCheck');
const { KIND, ADVICE: YOUTUBE_BLOCK_ADVICE, adviceKey } = require('../youtubeBlockAdvice');

// When bot detection fired run-wide, only download/extraction-shaped failures
// are attributed to it; unrelated errors (postprocessing, disk) in the same
// run stay undiagnosed rather than getting misleading bot-check advice.
const DOWNLOAD_FAILURE_PATTERN = /unable to (download|extract)/i;

// An HLS video whose only skipped fragments are a small gap is saved with a
// warning. A bigger gap (or an unknown stream length) is reported as an error.
const MAX_WARNING_SKIPPED_FRAGMENTS = 3;
const MAX_WARNING_SKIPPED_FRACTION = 0.05;
const UNKNOWN_CHANNEL_PLACEHOLDER = 'Unknown Channel';

const ADVICE = {
  'temp-out-of-space': {
    title: 'Not enough disk space to finish the download',
    message:
      'There was not enough free space in the temporary download folder to ' +
      'finish this video. Merging the video and audio needs roughly twice ' +
      'the video\'s size. Free up space there, then try again. The server ' +
      'log names the folder and how much space it had; where downloads are ' +
      'staged depends on "External temp directory" in Settings.',
  },
  'destination-unavailable': {
    title: 'The destination folder looks unmounted',
    message:
      'This video was downloaded but not moved into your library, because ' +
      'the folder it belongs in is missing, empty or unreadable, or most ' +
      'videos saved there are gone. That is how a drive or network share ' +
      'that is not mounted looks. Check that the drive or network share is ' +
      'mounted (or fix the volume mapping), then download the video again. ' +
      'If you removed those videos yourself, run a rescan under Maintenance ' +
      '& Rescan in Settings, and choose "Rescan anyway" if it holds back ' +
      'videos you know you removed. The server log names the folder.',
  },
  // A downloaded video whose only missing parts were skipped HLS fragments.
  'video-saved-with-missing-fragments': {
    title: 'Video saved with missing fragments',
    message:
      'YouTube returned no data for part of this video. The video was saved ' +
      'without the missing part.',
  },
  'downloaded-incomplete': {
    title: 'Downloaded incomplete',
    message:
      'YouTube returned no data for a significant part of this video. The ' +
      'video was saved without the missing part and will not be retried ' +
      'automatically.',
  },
  // The YouTube refusals are worded in youtubeBlockAdvice, with every other
  // text about them.
  ...YOUTUBE_BLOCK_ADVICE,
};

function normalizeSkippedFragments(skippedFragments) {
  const values = Array.isArray(skippedFragments) ? skippedFragments : [];
  return [...new Set(
    values
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value > 0)
  )].sort((a, b) => a - b);
}

function formatFragmentRanges(fragments) {
  const ranges = [];
  let start = fragments[0];
  let previous = fragments[0];
  for (const fragment of fragments.slice(1)) {
    if (fragment === previous + 1) {
      previous = fragment;
      continue;
    }
    ranges.push([start, previous]);
    start = fragment;
    previous = fragment;
  }
  ranges.push([start, previous]);
  return ranges
    .map(([from, to]) => (from === to ? `${from}` : `${from}-${to}`))
    .join(', ');
}

function parseFragmentTotal(totalFragments) {
  const parsed = Number(totalFragments);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function normalizeFragmentStreams({ skippedFragments, totalFragments, streams } = {}) {
  if (Array.isArray(streams) && streams.length > 0) {
    return streams
      .map((stream) => ({
        skippedFragments: normalizeSkippedFragments(stream && stream.skippedFragments),
        totalFragments: parseFragmentTotal(stream && stream.totalFragments),
      }))
      .filter((stream) => stream.skippedFragments.length > 0);
  }
  const fragments = normalizeSkippedFragments(skippedFragments);
  return fragments.length > 0
    ? [{ skippedFragments: fragments, totalFragments: parseFragmentTotal(totalFragments) }]
    : [];
}

function streamSeverity({ skippedFragments, totalFragments }) {
  const tooMany = skippedFragments.length > MAX_WARNING_SKIPPED_FRAGMENTS;
  const tooLarge = totalFragments === null ||
    (skippedFragments.length / totalFragments) > MAX_WARNING_SKIPPED_FRACTION;
  return tooMany || tooLarge ? 'error' : 'warning';
}

// Plain-language diagnosis for an HLS download that was saved without its
// skipped fragments. Returns null when no fragment numbers were recorded.
function diagnoseIncompleteDownload(input = {}) {
  const streams = normalizeFragmentStreams(input);
  if (streams.length === 0) return null;

  const severity = streams.some((stream) => streamSeverity(stream) === 'error')
    ? 'error'
    : 'warning';
  const diagnosisKey = severity === 'error'
    ? 'downloaded-incomplete'
    : 'video-saved-with-missing-fragments';
  const parts = streams.map((stream) => {
    const noun = stream.skippedFragments.length === 1 ? 'fragment' : 'fragments';
    const range = formatFragmentRanges(stream.skippedFragments);
    return stream.totalFragments === null
      ? `${noun} ${range}`
      : `${noun} ${range} of ${stream.totalFragments}`;
  });
  const onlyOneMissingPart = streams.length === 1 && streams[0].skippedFragments.length === 1;
  const message =
    `YouTube returned no data for ${parts.join(' and ')}. The video was saved without ` +
    `${onlyOneMissingPart ? 'that part' : 'those parts'}.`;
  const uniqueFragments = [...new Set(streams.flatMap((stream) => stream.skippedFragments))]
    .sort((a, b) => a - b);
  const totalFragments = streams.length === 1 ? streams[0].totalFragments : null;

  return {
    type: 'skipped-fragments',
    severity,
    diagnosisKey,
    title: ADVICE[diagnosisKey].title,
    message,
    skippedFragments: uniqueFragments,
    totalFragments,
  };
}

function buildIncompleteVideoRecords(videoData = []) {
  return (Array.isArray(videoData) ? videoData : [])
    .filter((video) => video && video.youtubeId && video.downloadWarning)
    .map((video) => {
      const warning = video.downloadWarning;
      return {
        youtubeId: video.youtubeId,
        title: video.youTubeVideoName,
        channel: video.youTubeChannelName === UNKNOWN_CHANNEL_PLACEHOLDER
          ? undefined
          : video.youTubeChannelName,
        error: warning.message,
        diagnosisKey: warning.diagnosisKey,
        severity: warning.severity,
        skippedFragments: warning.skippedFragments,
        totalFragments: warning.totalFragments,
      };
    });
}

// Reattaches saved-incomplete warnings to video rows reloaded from the Videos
// table, which has no column for them. The warnings live in job.data.
function attachVideoWarnings(videos = [], jobData = {}) {
  const incomplete = Array.isArray(jobData && jobData.incompleteVideos) ? jobData.incompleteVideos : [];
  if (incomplete.length === 0) return videos;
  const titleByKey = new Map(
    (Array.isArray(jobData.diagnoses) ? jobData.diagnoses : [])
      .filter((diagnosis) => diagnosis && diagnosis.key)
      .map((diagnosis) => [diagnosis.key, diagnosis.title])
  );
  const recordById = new Map(
    incomplete
      .filter((record) => record && record.youtubeId)
      .map((record) => [record.youtubeId, record])
  );
  return (Array.isArray(videos) ? videos : []).map((video) => {
    if (!video || video.downloadWarning) return video;
    const record = recordById.get(video.youtubeId);
    if (!record) return video;
    const diagnosisKey = record.diagnosisKey || 'downloaded-incomplete';
    return {
      ...video,
      downloadWarning: {
        type: 'skipped-fragments',
        severity: record.severity === 'error' ? 'error' : 'warning',
        diagnosisKey,
        title: titleByKey.get(diagnosisKey) || ADVICE[diagnosisKey].title,
        message: record.error || record.message || '',
        skippedFragments: Array.isArray(record.skippedFragments) ? record.skippedFragments : [],
        totalFragments: record.totalFragments ?? null,
      },
    };
  });
}

function adviseIncompleteVideos(incompleteVideos = []) {
  const counts = new Map();
  for (const video of Array.isArray(incompleteVideos) ? incompleteVideos : []) {
    if (!video || !video.diagnosisKey || !ADVICE[video.diagnosisKey]) continue;
    counts.set(video.diagnosisKey, (counts.get(video.diagnosisKey) || 0) + 1);
  }
  return [...counts.entries()].map(([key, count]) => ({
    key,
    title: ADVICE[key].title,
    message: ADVICE[key].message,
    count,
  }));
}

// The diagnoses that mean YouTube refused this server or these cookies, which
// often passes on its own. The "anonymous-retry" ones are left out: there the
// video failed with and without cookies and may really be unavailable.
const YOUTUBE_BLOCK_KEYS = new Set([
  'http-403-cookies-enabled',
  'http-403-cookies-disabled',
  'bot-check-cookies-enabled',
  'bot-check-cookies-disabled',
]);

const isYoutubeBlock = (key) => YOUTUBE_BLOCK_KEYS.has(key);

// Ordered registry; first match wins. Out-of-space comes first: the finalizer
// measured it for that video (tempSpaceProbe), so it is not a guess from the
// error text. Bot-check outranks http-403 because a bot-flagged run blocks the
// 403 retry plan and the bot advice is the more specific diagnosis.
const REGISTRY = [
  {
    matches: (video, context) =>
      Boolean(context.outOfSpaceVideoIds && context.outOfSpaceVideoIds.has(video.youtubeId)),
    keyFor: () => 'temp-out-of-space',
  },
  {
    // Reported by the post-processor itself (libraryRootCheck refused the
    // move); yt-dlp's own error only says its command failed.
    matches: (video, context) =>
      Boolean(context.destinationUnavailableIds && context.destinationUnavailableIds.has(video.youtubeId)),
    keyFor: () => 'destination-unavailable',
  },
  {
    matches: (video, context) => {
      const error = String(video.error || '');
      if (isBotCheck(error)) return true;
      return context.botDetected === true && DOWNLOAD_FAILURE_PATTERN.test(error);
    },
    keyFor: (context) => adviceKey(KIND.BOT_CHECK, context),
  },
  {
    matches: (video, context) =>
      isTransient403Failure(video, { httpForbiddenDetected: context.httpForbiddenDetected === true }),
    keyFor: (context) => adviceKey(KIND.HTTP_403, context),
  },
];

// Stamps diagnosisKey onto each matched video (in place, so the key flows
// into the persisted job payload) and returns the deduped advice list:
// [{ key, title, message, count }]. Unmatched videos are left untouched.
function adviseFailures(failedVideos, context = {}) {
  if (!Array.isArray(failedVideos)) return [];

  const counts = new Map();
  for (const video of failedVideos) {
    if (!video) continue;
    const entry = REGISTRY.find((candidate) => candidate.matches(video, context));
    if (!entry) continue;
    const key = entry.keyFor(context);
    video.diagnosisKey = key;
    counts.set(key, (counts.get(key) || 0) + 1);
  }

  return [...counts.entries()].map(([key, count]) => ({
    key,
    title: ADVICE[key].title,
    message: ADVICE[key].message,
    count,
  }));
}

// Merges diagnosis lists from separate finalize passes (download groups of
// one job, jobs of one run): dedupe by key, sum counts, first occurrence's
// text wins.
function mergeDiagnoses(existing, incoming) {
  const merged = new Map();
  for (const diagnosis of [...(Array.isArray(existing) ? existing : []), ...(Array.isArray(incoming) ? incoming : [])]) {
    if (!diagnosis || !diagnosis.key) continue;
    const current = merged.get(diagnosis.key);
    if (current) {
      current.count += diagnosis.count || 0;
    } else {
      merged.set(diagnosis.key, { ...diagnosis, count: diagnosis.count || 0 });
    }
  }
  return [...merged.values()];
}

module.exports = {
  adviseFailures,
  mergeDiagnoses,
  isYoutubeBlock,
  diagnoseIncompleteDownload,
  buildIncompleteVideoRecords,
  attachVideoWarnings,
  adviseIncompleteVideos,
  ADVICE,
  REGISTRY,
  MAX_WARNING_SKIPPED_FRAGMENTS,
  MAX_WARNING_SKIPPED_FRACTION,
};
