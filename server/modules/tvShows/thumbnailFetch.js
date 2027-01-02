/**
 * A video's thumbnail fetched from YouTube's image host, for a show poster
 * whose episode is not downloaded. Only 16:9 sizes, largest first; only an
 * HTTP 200 JPEG of at most MAX_THUMBNAIL_BYTES; no redirects, no cookies.
 * The bytes are handed back, never cached: a cached videothumb-<id>.jpg means
 * a downloaded video to the rest of Youtarr.
 *
 * A video whose every size YouTube answered without a usable image is not
 * asked for again for an hour in this process. A size that gets no answer
 * at all (timeout, DNS, refused connection) ends the attempt and pauses every
 * fetch in this process for NO_ANSWER_PAUSE_MS, as youtubeExistenceCheck
 * does, whose c-ares lookup it uses: an offline dns.lookup holds a libuv
 * threadpool slot (issue #921). The per-video post-processor is a short
 * process of its own, so it tries once per download.
 */

const axios = require('axios');
const logger = require('../../logger');
const youtubeExistenceCheck = require('../youtubeExistenceCheck');
const { VIDEO_ID_PATTERN, WIDE_VIDEO_THUMBNAIL_SIZES, buildVideoThumbnailUrl } = require('../constants/youtube');

const MAX_THUMBNAIL_BYTES = 5 * 1024 * 1024;
const THUMBNAIL_FETCH_TIMEOUT_MS = 8 * 1000;
const FAILURE_MEMORY_MS = 60 * 60 * 1000;
const MAX_REMEMBERED_FAILURES = 500;
// The same pause the existence check takes after a request gets no answer.
const NO_ANSWER_PAUSE_MS = youtubeExistenceCheck.OFFLINE_COOLDOWN_MS;

// video id -> when its fetch failed; oldest first (Map insertion order)
const failedAt = new Map();
// No fetch before this time (ms since the epoch): YouTube did not answer.
let pausedUntil = 0;

const NO_ANSWER = Symbol('no answer');

// axios 1.x reports a body over maxContentLength as ERR_BAD_RESPONSE with
// this text in the message and no response: still an answer.
function isTooLarge(err) {
  return err.code === 'ERR_BAD_RESPONSE' && typeof err.message === 'string' && err.message.includes('maxContentLength');
}

function isJpeg(bytes) {
  return bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8;
}

function recentlyFailed(youtubeId) {
  const at = failedAt.get(youtubeId);
  if (at === undefined) return false;
  if (Date.now() - at < FAILURE_MEMORY_MS) return true;
  failedAt.delete(youtubeId);
  return false;
}

function rememberFailure(youtubeId) {
  failedAt.delete(youtubeId);
  failedAt.set(youtubeId, Date.now());
  while (failedAt.size > MAX_REMEMBERED_FAILURES) failedAt.delete(failedAt.keys().next().value);
}

// One size: its bytes, null for an answer without a usable image, or
// NO_ANSWER. Logs only the id, size, status and code.
async function fetchSize(youtubeId, size) {
  try {
    const response = await axios.get(buildVideoThumbnailUrl(youtubeId, size), {
      responseType: 'arraybuffer',
      lookup: youtubeExistenceCheck.lookup,
      // axios's timeout only limits the wait between bytes; the signal ends
      // an answer that keeps trickling in.
      timeout: THUMBNAIL_FETCH_TIMEOUT_MS,
      signal: AbortSignal.timeout(THUMBNAIL_FETCH_TIMEOUT_MS),
      maxRedirects: 0,
      maxContentLength: MAX_THUMBNAIL_BYTES,
      validateStatus: (status) => status === 200,
    });
    const bytes = Buffer.from(response.data || []);
    if (bytes.length > MAX_THUMBNAIL_BYTES || !isJpeg(bytes)) {
      logger.debug({ youtubeId, size }, 'A YouTube thumbnail answer was not a usable JPEG');
      return null;
    }
    return bytes;
  } catch (err) {
    const status = err && err.response ? err.response.status : null;
    const code = err && typeof err.code === 'string' ? err.code : null;
    logger.debug({ youtubeId, size, status, code }, 'Could not fetch a YouTube thumbnail size');
    return err && (err.response || isTooLarge(err)) ? null : NO_ANSWER;
  }
}

/**
 * @param {string} youtubeId
 * @returns {Promise<Buffer|null>} The JPEG bytes, or null (never rejects)
 */
async function fetchVideoThumbnail(youtubeId) {
  if (typeof youtubeId !== 'string' || !VIDEO_ID_PATTERN.test(youtubeId)) return null;
  if (Date.now() < pausedUntil || recentlyFailed(youtubeId)) return null;
  for (const size of WIDE_VIDEO_THUMBNAIL_SIZES) {
    const bytes = await fetchSize(youtubeId, size);
    if (bytes === NO_ANSWER) {
      pausedUntil = Date.now() + NO_ANSWER_PAUSE_MS;
      logger.warn({ youtubeId, pausedForMs: NO_ANSWER_PAUSE_MS }, 'YouTube did not answer a thumbnail request; pausing thumbnail fetches');
      return null;
    }
    if (bytes) return bytes;
  }
  rememberFailure(youtubeId);
  logger.warn({ youtubeId }, 'Could not fetch the video\'s thumbnail from YouTube for a show poster');
  return null;
}

module.exports = {
  MAX_THUMBNAIL_BYTES,
  THUMBNAIL_FETCH_TIMEOUT_MS,
  FAILURE_MEMORY_MS,
  MAX_REMEMBERED_FAILURES,
  NO_ANSWER_PAUSE_MS,
  fetchVideoThumbnail,
};
