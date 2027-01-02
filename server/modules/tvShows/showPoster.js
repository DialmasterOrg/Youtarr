/**
 * A title show's own poster.jpg, built from an episode's thumbnail: the
 * thumbnail across the full width over a blurred, darkened copy of itself,
 * 1000x1500. The show's choice (tv_shows.poster_source) picks the episode
 * among the show's known episodes, downloaded or not: the first one (NULL),
 * a chosen one, or the channel's picture. A thumbnail not on disk is fetched
 * from YouTube (thumbnailFetch).
 *
 * Youtarr replaces a poster.jpg only when it is its own: absent, a regular
 * file carrying Youtarr's marker with a matching digest (posterMarker), or an
 * unmarked copy of the channel's cached avatar (what older versions wrote).
 * Anything else (another file, an edited poster, a symlink) is the user's and
 * is never touched. The marker also says what the poster was made from, so
 * the file, not the database, decides whether it is rebuilt.
 *
 * Runs in the server and in the per-video post-processor (its own process):
 * model files required directly; the only memory is in-flight writes and
 * thumbnailFetch's failed fetches.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const childProcess = require('child_process');
const configModule = require('../configModule');
const logger = require('../../logger');
const { isInside } = require('../reorganize/planFiles');
const { VIDEO_ID_PATTERN } = require('../constants/youtube');
const { SHOW_POSTER_TEMP_PREFIX, SHOW_POSTER_TEMP_FILE_PATTERN } = require('../filesystem/constants');
const { KIND_TITLE_SHOW, POSTER_SOURCE, posterSourceOf } = require('./constants');
const { markPoster, readMarker, isMarkerSource, MAX_MARKER_SCAN_BYTES } = require('./posterMarker');
const { fetchVideoThumbnail } = require('./thumbnailFetch');
const { posterCandidates, choosePosterVideo } = require('./posterChoice');
const { isNumbered, firstEpisode, chosenEpisode, episodeFilePath, knownEpisodes } = require('./posterEpisodes');

const POSTER_FILE = 'poster.jpg';
const MADE_FROM_CHANNEL = 'channel';
const POSTER_WIDTH = 1000;
const POSTER_HEIGHT = 1500;
const BACKGROUND_BLUR = 'boxblur=20:2';
const BACKGROUND_DARKEN = 'eq=brightness=-0.15';
const POSTER_COMPOSE_TIMEOUT_MS = 30 * 1000;
// The largest thumbnail file read from disk for a poster.
const MAX_THUMBNAIL_FILE_BYTES = 20 * 1024 * 1024;
// A poster temp file older than this belongs to no live writer (a compose
// ends within POSTER_COMPOSE_TIMEOUT_MS): a crash left it.
const STALE_TEMP_FILE_MS = 10 * 60 * 1000;
const TEMP_SUFFIX_BYTES = 6;

// The background covers the poster (scaled up, cropped), blurred and
// darkened; the thumbnail, scaled to the full width, sits centered on it.
const POSTER_FILTER = [
  '[0:v]split=2[bg][fg]',
  `[bg]scale=${POSTER_WIDTH}:${POSTER_HEIGHT}:force_original_aspect_ratio=increase,`
    + `crop=${POSTER_WIDTH}:${POSTER_HEIGHT},${BACKGROUND_BLUR},${BACKGROUND_DARKEN}[back]`,
  `[fg]scale=${POSTER_WIDTH}:-2[front]`,
  '[back][front]overlay=(W-w)/2:(H-h)/2,format=yuvj420p',
].join(';');

// One poster write at a time per poster path in this process: a second
// caller waits for the first, then decides again.
const inFlight = new Map();

function postersEnabled() {
  const config = configModule.getConfig() || {};
  return config.writeChannelPosters !== false;
}

function isMissing(err) {
  return Boolean(err) && (err.code === 'ENOENT' || err.code === 'ENOTDIR');
}

async function readIfPresent(filePath) {
  try {
    return await fs.promises.readFile(filePath);
  } catch (err) {
    if (isMissing(err)) return null;
    throw err;
  }
}

async function statIfPresent(filePath) {
  try {
    return await fs.promises.stat(filePath);
  } catch (err) {
    if (isMissing(err)) return null;
    throw err;
  }
}

async function isFile(filePath) {
  const stat = await statIfPresent(filePath);
  return Boolean(stat) && stat.isFile();
}

async function isDirectory(dirPath) {
  const stat = await statIfPresent(dirPath);
  return Boolean(stat) && stat.isDirectory();
}

// A file in the image cache; null for a name that would leave it.
function cachedImagePath(name) {
  const imageDir = path.resolve(configModule.getImagePath());
  const filePath = path.join(imageDir, name);
  return path.dirname(filePath) === imageDir ? filePath : null;
}

function avatarPath(channelId) {
  if (typeof channelId !== 'string' || !channelId) return null;
  return cachedImagePath(`channelthumb-${channelId}.jpg`);
}

// The cached avatar's bytes; null when it is missing or empty.
async function readAvatar(channelId) {
  const avatar = avatarPath(channelId);
  const bytes = avatar ? await readIfPresent(avatar) : null;
  return bytes && bytes.length > 0 ? bytes : null;
}

// Where a known episode's thumbnail may be on disk, best first: the image
// beside its file (<stem>.jpg), then the cached videothumb-<id>.jpg.
function thumbnailPathsOf(episode) {
  const paths = [];
  if (episode.filePath && isInside(configModule.directoryPath, episode.filePath)) {
    const parsed = path.parse(episode.filePath);
    paths.push(path.join(parsed.dir, `${parsed.name}.jpg`));
  }
  if (typeof episode.youtubeId === 'string' && VIDEO_ID_PATTERN.test(episode.youtubeId)) {
    paths.push(cachedImagePath(`videothumb-${episode.youtubeId}.jpg`));
  }
  return paths.filter(Boolean);
}

/**
 * A known episode's thumbnail file on disk. YouTube is the last source,
 * asked only by updatePoster (thumbnailFetch).
 * @param {{youtubeId: string, filePath: string|null}} episode
 * @returns {Promise<string|null>}
 */
async function thumbnailOf(episode) {
  for (const candidate of thumbnailPathsOf(episode)) {
    if (await isFile(candidate)) return candidate;
  }
  return null;
}

/**
 * A thumbnail file's bytes, at most MAX_THUMBNAIL_FILE_BYTES.
 * @param {string} filePath
 * @returns {Promise<Buffer|null>} null when missing, empty, not a regular file or over the cap
 */
async function readThumbnail(filePath) {
  const stat = await statIfPresent(filePath);
  if (!stat || !stat.isFile() || stat.size === 0 || stat.size > MAX_THUMBNAIL_FILE_BYTES) return null;
  const bytes = await readIfPresent(filePath);
  return bytes && bytes.length > 0 && bytes.length <= MAX_THUMBNAIL_FILE_BYTES ? bytes : null;
}

// The bytes of a known episode's thumbnail on disk, or null.
async function thumbnailBytesOf(episode) {
  for (const candidate of thumbnailPathsOf(episode)) {
    const bytes = await readThumbnail(candidate);
    if (bytes) return bytes;
  }
  return null;
}

const NOT_OURS = Object.freeze({ present: true, ours: false, madeFrom: null });

// The first bytes of a file (where the marker sits).
async function readHead(filePath) {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const head = Buffer.alloc(MAX_MARKER_SCAN_BYTES);
    const { bytesRead } = await handle.read(head, 0, head.length, 0);
    return head.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/**
 * Whether Youtarr may replace this poster.jpg, and what its marker says it
 * was made from.
 * @param {Object} params
 * @param {string} params.posterPath
 * @param {string} params.channelId - The show's channel, whose cached avatar older versions copied
 * @returns {Promise<{present: boolean, ours: boolean, madeFrom: string|null, avatarCopy?: boolean,
 *   markable?: boolean}>} madeFrom null when absent or unmarked; an unmarked copy of the
 *   avatar (avatarCopy) is ours and rewritten once with the marker when the avatar can
 *   carry one (markable)
 */
async function posterOwnership({ posterPath, channelId }) {
  let stat;
  try {
    stat = await fs.promises.lstat(posterPath);
  } catch (err) {
    if (isMissing(err)) return { present: false, ours: true, madeFrom: null };
    throw err;
  }
  // A symlink, directory, FIFO or socket is never opened or replaced.
  if (!stat.isFile()) return NOT_OURS;
  // The head first: a user's large unmarked poster is read in full only
  // when it is as large as the avatar.
  if (readMarker(await readHead(posterPath))) {
    const marker = readMarker(await fs.promises.readFile(posterPath));
    // Only a digest that matches makes it ours: an edited poster, or a
    // marker without a digest, is the user's.
    return marker && marker.intact ? { present: true, ours: true, madeFrom: marker.source } : NOT_OURS;
  }
  const avatar = avatarPath(channelId);
  const avatarStat = avatar ? await statIfPresent(avatar) : null;
  if (!avatarStat || !avatarStat.isFile() || avatarStat.size === 0 || avatarStat.size !== stat.size) return NOT_OURS;
  const avatarBytes = await readIfPresent(avatar);
  const bytes = avatarBytes ? await fs.promises.readFile(posterPath) : null;
  if (!bytes || !avatarBytes.equals(bytes)) return NOT_OURS;
  return { present: true, ours: true, madeFrom: null, avatarCopy: true, markable: markPoster(avatarBytes, MADE_FROM_CHANNEL) !== null };
}

// Run ffmpeg with input on its standard input.
function runFfmpeg(args, input) {
  return new Promise((resolve, reject) => {
    // Argument array, no shell: the output path holds the show's folder name.
    // SIGKILL, so the timeout ends an ffmpeg that ignores SIGTERM.
    const child = childProcess.execFile(
      configModule.ffmpegPath,
      args,
      { timeout: POSTER_COMPOSE_TIMEOUT_MS, killSignal: 'SIGKILL' },
      (err) => (err ? reject(err) : resolve())
    );
    // EPIPE when ffmpeg exits before reading it all: its exit status reports
    // the failure, so the write error itself is dropped.
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

// Hidden, so a media server scanning meanwhile skips it; unique per call;
// .jpg, since ffmpeg picks the output format from the extension.
function tempPathFor(posterPath) {
  const suffix = crypto.randomBytes(TEMP_SUFFIX_BYTES).toString('hex');
  return path.join(path.dirname(posterPath), `${SHOW_POSTER_TEMP_PREFIX}${process.pid}-${suffix}.jpg`);
}

// Write through a temp file beside the poster and rename it over the poster,
// so a failure leaves the earlier poster; the temp file never stays.
async function replacePoster(posterPath, writeTemp) {
  const tempPath = tempPathFor(posterPath);
  try {
    await writeTemp(tempPath);
    await fs.promises.rename(tempPath, posterPath);
  } catch (err) {
    await fs.promises.unlink(tempPath).catch(() => {});
    throw err;
  }
}

/**
 * Build poster.jpg from a thumbnail with ffmpeg, marked as made from youtubeId.
 * The thumbnail goes in on standard input (`image2pipe`), so no file name
 * reaches ffmpeg as input: a name holding %d would be read as a sequence
 * pattern, and -pattern_type is refused for small or non-JPEG inputs.
 * @param {Object} params
 * @param {Buffer} params.thumbnailBytes - A JPEG, PNG or WebP
 * @param {string} params.posterPath
 * @param {string} params.youtubeId - The video the thumbnail belongs to
 * @returns {Promise<void>} Rejects when ffmpeg, the marker or the rename fails
 */
async function composePoster({ thumbnailBytes, posterPath, youtubeId }) {
  await replacePoster(posterPath, async (tempPath) => {
    await runFfmpeg([
      '-loglevel', 'error', '-y',
      '-f', 'image2pipe',
      '-i', '-',
      '-filter_complex', POSTER_FILTER,
      '-frames:v', '1',
      '-update', '1',
      '-q:v', '2',
      tempPath,
    ], thumbnailBytes);
    const marked = markPoster(await fs.promises.readFile(tempPath), youtubeId);
    if (!marked) throw new Error('ffmpeg wrote no JPEG');
    await fs.promises.writeFile(tempPath, marked);
  });
}

/**
 * Copy the channel's cached avatar over poster.jpg, marked as made from the
 * channel. An avatar that is not a JPEG is copied unmarked: it then counts as
 * Youtarr's only while it equals the cached avatar.
 * @returns {Promise<boolean>} False when the avatar isn't cached (or is empty)
 */
async function copyAvatar({ channelId, posterPath }) {
  const bytes = await readAvatar(channelId);
  if (!bytes) return false;
  const marked = markPoster(bytes, MADE_FROM_CHANNEL);
  await replacePoster(posterPath, (tempPath) => fs.promises.writeFile(tempPath, marked || bytes));
  return true;
}

// An id that cannot be a marker's source is never made into a poster; the
// skipped rows are logged once per ensure, as a count.
function usableCandidates(show, candidates) {
  const usable = candidates.filter((candidate) => isMarkerSource(candidate.youtubeId) && candidate.youtubeId !== MADE_FROM_CHANNEL);
  if (usable.length < candidates.length) {
    logger.debug({ showId: show.id, skipped: candidates.length - usable.length }, 'Skipping episodes whose video id cannot mark a show poster');
  }
  return usable;
}

// The first downloaded one of candidates with a thumbnail on disk, else the
// channel's picture. Only episodes with a stored file are looked at: the
// cache names of hundreds of episodes never downloaded would be stat'ed for
// nothing at every ensure.
async function posterOnDisk(candidates) {
  for (const candidate of candidates.filter((entry) => entry.filePath)) {
    const bytes = await thumbnailBytesOf(candidate);
    if (bytes) return { madeFrom: candidate.youtubeId, bytes };
  }
  return { madeFrom: MADE_FROM_CHANNEL };
}

function isUsable(episode) {
  return isMarkerSource(episode.youtubeId) && episode.youtubeId !== MADE_FROM_CHANNEL;
}

// The wanted episode by the pure order over the whole list (posterChoice).
async function wantedFromList(show, source, download) {
  const [wanted] = usableCandidates(show, posterCandidates({
    source,
    youtubeId: show.poster_youtube_id,
    episodes: await knownEpisodes(show, download),
  }));
  return wanted || null;
}

/**
 * The episode the poster should be made from, or null for the channel's
 * picture. Usually one row: the chosen episode, else the first one. The
 * whole list (with upload times) only when the first episode is pending and
 * the post-processor passed a download (a tie only upload times decide), or
 * when the row's id cannot mark a poster.
 * @returns {Promise<Object|null>} { youtubeId, season, episode, filePath? }
 */
async function wantedEpisode(show, download) {
  const source = posterSourceOf(show.poster_source);
  if (source === POSTER_SOURCE.CHANNEL) return null;
  let wanted = source === POSTER_SOURCE.EPISODE && show.poster_youtube_id
    ? await chosenEpisode(show.id, show.poster_youtube_id)
    : null;
  if (!wanted) {
    wanted = await firstEpisode(show.id);
    if (wanted && download && !isNumbered(wanted)) return wantedFromList(show, source, download);
  }
  if (wanted && !isUsable(wanted)) return wantedFromList(show, source, download);
  return wanted;
}

// The wanted episode's stored file (the passed download's, else its videos row's).
async function withFilePath(episode, download) {
  if (episode.filePath !== undefined) return episode;
  const filePath = download && download.youtubeId === episode.youtubeId
    ? download.filePath
    : await episodeFilePath(episode.youtubeId);
  return { ...episode, filePath };
}

// When the wanted thumbnail is neither on disk nor on YouTube: the show's
// downloaded episodes in the pure order (upload times included).
async function fallbackEpisodes(show, download, wantedId) {
  const downloaded = (await knownEpisodes(show, download))
    .filter((episode) => episode.filePath && episode.youtubeId !== wantedId);
  return usableCandidates(show, posterCandidates({ source: POSTER_SOURCE.FIRST, episodes: downloaded }));
}

// Write the poster a plan names: from thumbnail bytes, or the channel's
// picture. Answers whether something was written.
async function writePoster(show, posterPath, plan) {
  if (plan.bytes) {
    await composePoster({ thumbnailBytes: plan.bytes, posterPath, youtubeId: plan.madeFrom });
    return true;
  }
  return copyAvatar({ channelId: show.channel_id, posterPath });
}

// Whether the poster already is what plan asks for.
function alreadyMade(ownership, plan) {
  if (ownership.madeFrom === plan.madeFrom) return true;
  // An unmarked avatar copy that cannot carry a marker (not a JPEG) is
  // already what the channel source asks for.
  return Boolean(ownership.avatarCopy && !ownership.markable && plan.madeFrom === MADE_FROM_CHANNEL);
}

// Remove poster temp files a crash left in the show folder. Only names of
// the temp pattern, only regular files, only older than STALE_TEMP_FILE_MS.
async function removeStaleTempFiles(showFolderPath) {
  const now = Date.now();
  for (const name of await fs.promises.readdir(showFolderPath)) {
    if (!SHOW_POSTER_TEMP_FILE_PATTERN.test(name)) continue;
    const filePath = path.join(showFolderPath, name);
    const stat = await fs.promises.lstat(filePath).catch(() => null);
    if (!stat || !stat.isFile() || now - stat.mtimeMs < STALE_TEMP_FILE_MS) continue;
    await fs.promises.unlink(filePath).catch(() => {});
  }
}

// ffmpeg's error message carries the whole command line and stderr.
function describeError(err) {
  return { name: err && err.name, code: err && err.code, signal: err && err.signal, killed: err && err.killed };
}

async function updatePoster(show, { posterPath, showFolderPath, download }) {
  if (!(await isDirectory(showFolderPath))) return;
  // Housekeeping only: a folder it cannot list still gets its poster checked.
  await removeStaleTempFiles(showFolderPath).catch(() => {});
  const ownership = await posterOwnership({ posterPath, channelId: show.channel_id });
  if (!ownership.ours) return;
  const wanted = await wantedEpisode(show, download);
  let plan = { madeFrom: wanted ? wanted.youtubeId : MADE_FROM_CHANNEL };
  // Nothing more is read when the poster already is what it should be.
  if (alreadyMade(ownership, plan)) return;
  if (wanted) {
    // Only here, where the poster would be rebuilt, is the thumbnail read,
    // and YouTube asked when it is not on disk. When YouTube has none, the
    // poster is made from the next downloaded episode with one on disk and
    // names it, so the next ensure asks again.
    const bytes = await thumbnailBytesOf(await withFilePath(wanted, download))
      || await fetchVideoThumbnail(wanted.youtubeId);
    plan = bytes ? { madeFrom: wanted.youtubeId, bytes } : await posterOnDisk(await fallbackEpisodes(show, download, wanted.youtubeId));
    if (alreadyMade(ownership, plan)) return;
  }

  try {
    if (!(await writePoster(show, posterPath, plan))) return;
  } catch (err) {
    // Without a poster the show would have no picture at all: the channel's
    // for now. Its marker differs from the episode, so the next ensure
    // tries the compose again.
    if (ownership.present || plan.madeFrom === MADE_FROM_CHANNEL) throw err;
    logger.warn({ showId: show.id, error: describeError(err) }, 'Could not build a show poster; using the channel picture for now');
    if (await copyAvatar({ channelId: show.channel_id, posterPath })) {
      logger.info({ showId: show.id, madeFrom: MADE_FROM_CHANNEL }, 'Show poster written');
    }
    return;
  }
  logger.info({ showId: show.id, madeFrom: plan.madeFrom }, 'Show poster written');
}

// Run task once no other write of this poster runs in this process.
async function oneAtATime(key, task) {
  while (inFlight.has(key)) await inFlight.get(key);
  const run = task();
  const settled = run.then(() => {}, () => {});
  inFlight.set(key, settled);
  try {
    return await run;
  } finally {
    if (inFlight.get(key) === settled) inFlight.delete(key);
  }
}

/**
 * Make a title show's poster.jpg what its choice asks for, when the file is
 * Youtarr's own. Never rejects: a failure is logged and leaves what is there.
 *
 * @param {Object} show - tv_shows row
 * @param {Object} options
 * @param {string} options.showFolderPath - The show's folder (channelFolders.showDirectory)
 * @param {Object} [options.download] - { youtubeId, filePath, uploadDate } of a download placed
 *   in this show that has no videos row yet (the post-processor)
 * @returns {Promise<void>}
 */
async function ensureShowPoster(show, { showFolderPath, download = null } = {}) {
  if (!show || show.kind !== KIND_TITLE_SHOW || !showFolderPath) return;
  try {
    if (!postersEnabled()) return;
    const posterPath = path.join(showFolderPath, POSTER_FILE);
    if (!isInside(configModule.directoryPath, posterPath)) {
      logger.warn({ showId: show.id }, 'A show folder outside the downloads folder gets no poster');
      return;
    }
    await oneAtATime(path.resolve(posterPath), () => updatePoster(show, { posterPath, showFolderPath, download }));
  } catch (err) {
    logger.warn({ showId: show.id, error: describeError(err) }, 'Could not update a show poster');
  }
}

module.exports = {
  POSTER_FILE,
  POSTER_COMPOSE_TIMEOUT_MS,
  STALE_TEMP_FILE_MS,
  MAX_THUMBNAIL_FILE_BYTES,
  posterCandidates,
  choosePosterVideo,
  thumbnailOf,
  readThumbnail,
  posterOwnership,
  composePoster,
  ensureShowPoster,
};
