/**
 * The post-processor's title show decision for a downloaded video of a TV
 * channel (an unsubscribed one keeps its shows).
 *
 * A video with a stored episode in an active title show reuses it (no Python
 * call), so a re-download keeps its number and file name; a video numbered in
 * the channel's own show stays there. A video without a row (an upload newer
 * than the listing, a manual download), still waiting for an upload-time
 * number, or with a row in a removed title show is classified now by its full
 * title and numbered the way a move numbers it (titlePending). Duplicates,
 * compilations and parts, "Not an episode" and classification errors answer
 * null, so the channel's own show takes the video, and are recorded.
 *
 * A downloaded duplicate takes its title number from a holder that holds it
 * from its title and is not downloaded; the holder becomes the duplicate,
 * ignored as the planner leaves one, so an episode the user has keeps its number.
 */

const { Op } = require('sequelize');
const VideoClassification = require('../../models/videoclassification');
const TvShow = require('../../models/tvshow');
const Video = require('../../models/video');
const JobVideoDownload = require('../../models/jobvideodownload');
const { sequelize } = require('../../db');
const logger = require('../../logger');
const titleShowStore = require('./titleShowStore');
const episodeConflicts = require('./episodeConflicts');
const { matchVideos, MATCH_KIND } = require('./titleMatcher');
const { releaseTime } = require('./dateNumbering');
const { buildEpisodeStem } = require('./episodeNaming');
const { SEASON_SOURCE, EPISODE_SOURCE } = require('./patternCompiler');
const { KIND_TITLE_SHOW, STATUS, SOURCE } = require('./constants');
const { numberPending, isDateNumbered } = require('../reorganize/titlePending');

const HOLDER_CHANGED = 'HOLDER_CHANGED';

function isUniqueConstraintError(err) {
  return Boolean(err && err.name === 'SequelizeUniqueConstraintError');
}

function holdsNumber(row) {
  return row.season !== null && row.season !== undefined && row.episode !== null && row.episode !== undefined;
}

function toAssignment(row) {
  return {
    season: row.season,
    episode: row.episode,
    dateNumbered: isDateNumbered(row.source),
    episodeTitle: row.episode_title,
    fileStem: row.file_stem,
  };
}

function videoTitleOf(info) {
  return String(info.fulltitle || info.title || '').trim();
}

function needsUploadTime(pattern) {
  return pattern.seasonSource === SEASON_SOURCE.YEAR || pattern.episodeSource === EPISODE_SOURCE.DATE;
}

// The numbers other videos hold in the show, by season, and the row holding each.
async function numbersInShow(showId, youtubeId) {
  const rows = await VideoClassification.findAll({
    where: { show_id: showId, youtube_id: { [Op.ne]: youtubeId } },
    attributes: ['youtube_id', 'show_id', 'status', 'season', 'episode', 'source', 'pattern_id', 'title_opt_out'],
  });
  const taken = new Map();
  const holders = new Map();
  for (const row of rows) {
    if (!holdsNumber(row)) continue;
    if (!taken.has(row.season)) taken.set(row.season, new Set());
    taken.get(row.season).add(row.episode);
    holders.set(`${row.season}|${row.episode}`, row);
  }
  return { taken, holders };
}

// A number read from the title: not an upload-year season, an order or a date number.
function isTitleNumbered(pattern) {
  return Boolean(pattern) && pattern.seasonSource !== SEASON_SOURCE.YEAR && pattern.episodeSource === EPISODE_SOURCE.TITLE;
}

// Downloaded as the title planner counts it (a Videos row not removed, with a
// file), or downloaded or downloading in the running job: the post-processor
// writes the Videos row only after placement, and that write can fail. Only the
// running job's rows count: a job whose finalizing failed keeps its rows for
// ever. Without the job's id (never expected), any job's row counts.
async function isDownloaded(youtubeId) {
  const download = await Video.findOne({ where: { youtubeId, removed: false }, attributes: ['filePath', 'audioFilePath'] });
  if (download && (download.filePath || download.audioFilePath)) return true;
  const jobId = process.env.YOUTARR_JOB_ID;
  const where = jobId ? { job_id: jobId, youtube_id: youtubeId } : { youtube_id: youtubeId };
  return Boolean(await JobVideoDownload.findOne({ where, attributes: ['id'] }));
}

// The holder gives the claimed number up only when it holds it from its title
// and is not downloaded: a hand assignment or an episode the user has never does.
// Only an assigned row holds a number; takeNumber's write checks the status.
async function yieldsNumber(holder, titleShow, claim) {
  if (!holder || holder.show_id !== titleShow.id || holder.source !== SOURCE.TITLE
    || holder.title_opt_out || holder.season !== claim.season || holder.episode !== claim.episode) {
    return false;
  }
  if (!isTitleNumbered(titleShow.patterns.find((entry) => entry.id === holder.pattern_id))) return false;
  return !(await isDownloaded(holder.youtube_id));
}

function titleNumberValues({ claim, episodeTitle, videoTitle, youtubeId, patternId }) {
  return {
    status: STATUS.ASSIGNED,
    season: claim.season,
    episode: claim.episode,
    source: SOURCE.TITLE,
    timestamp_source: null,
    pattern_id: patternId,
    episode_title: episodeTitle || videoTitle || null,
    file_stem: buildEpisodeStem({ season: claim.season, episode: claim.episode, dateNumbered: false, episodeTitle, videoTitle, youtubeId }),
  };
}

// Order high-water marks by season; only an order number reads them.
async function highWaterOf(showId, pattern) {
  const marks = new Map();
  if (pattern.episodeSource !== EPISODE_SOURCE.ORDER) return marks;
  const prefix = `title:${showId}|`;
  for (const [key, value] of await titleShowStore.highWaterMarks([showId])) {
    if (key.startsWith(prefix)) marks.set(Number(key.slice(prefix.length)), value);
  }
  return marks;
}

/**
 * The number a match gets now that the upload time is known.
 * @returns {Promise<{assignment: Object}|{claim: {season: number, episode: number}, holder: string|null,
 *   holderRow: Object|null}>}
 *   claim: the title episode another video already holds; holder: that video's id;
 *   holderRow: its video_classifications row (youtube_id, show_id, status, season, episode,
 *   source, pattern_id, title_opt_out)
 */
async function numberMatch({ match, titleShow, pattern, show, youtubeId, info, now }) {
  if (needsUploadTime(pattern) && !releaseTime(info)) {
    logger.warn({ youtubeId }, 'Title show episode has no upload time; numbering it by the download time');
  }
  const { taken, holders } = await numbersInShow(show.id, youtubeId);
  const numbered = numberPending({
    show: titleShow,
    entries: [{
      youtubeId,
      title: videoTitleOf(info),
      info,
      downloadedAt: new Date(now()),
      after: { status: STATUS.PENDING_NUMBER, season: match.season, titleEpisode: match.episode, episodeTitle: match.episodeTitle },
      pattern: { seasonSource: pattern.seasonSource, episodeSource: pattern.episodeSource },
      stored: null,
    }],
    taken,
    highWater: await highWaterOf(show.id, pattern),
  });
  if (numbered.taken.has(youtubeId)) {
    const claim = numbered.claims.get(youtubeId);
    const holderRow = holders.get(`${claim.season}|${claim.episode}`) || null;
    return { claim, holder: holderRow ? holderRow.youtube_id : null, holderRow };
  }
  return { assignment: numbered.assignments.get(youtubeId) };
}

async function writeRow(stored, youtubeId, values, transaction = null) {
  const options = transaction ? [{ transaction }] : [];
  if (stored) {
    await stored.update(values, ...options);
    return values;
  }
  return VideoClassification.create({ youtube_id: youtubeId, ...values }, ...options);
}

/**
 * The downloaded video takes the claimed number and its holder becomes its
 * duplicate, recorded as not downloaded (ignored, its complete.list line owed),
 * as a show's save records one. One transaction; the holder gives the number
 * up before the video takes it, so the unique episode key never sees it twice.
 * @returns {Promise<boolean>} false, with nothing written, when the holder changed since it was read
 */
async function takeNumber({ stored, youtubeId, channelId, showId, claim, holderId, values }) {
  try {
    await sequelize.transaction(async (transaction) => {
      const [freed] = await VideoClassification.update(
        { status: STATUS.DUPLICATE, season: null, episode: null, file_stem: null, timestamp_source: null },
        {
          where: {
            youtube_id: holderId, show_id: showId, status: STATUS.ASSIGNED, source: SOURCE.TITLE, season: claim.season, episode: claim.episode,
          },
          transaction,
        }
      );
      if (!freed) throw Object.assign(new Error('The episode\'s holder changed'), { code: HOLDER_CHANGED });
      await writeRow(stored, youtubeId, values, transaction);
      await episodeConflicts.recordDuplicate({
        youtubeId: holderId, channelId, showId, season: claim.season, episode: claim.episode, duplicateOf: youtubeId, downloaded: false, transaction,
      });
      await episodeConflicts.release(youtubeId, { transaction });
    });
  } catch (err) {
    if (!err || err.code !== HOLDER_CHANGED) throw err;
    logger.info({ youtubeId, holder: holderId }, 'The episode\'s holder changed meanwhile; keeping the download a duplicate');
    return false;
  }
  logger.info({ youtubeId, holder: holderId, season: claim.season, episode: claim.episode },
    'The video holding this episode is not downloaded; the download takes its number');
  return true;
}

async function placeMatch({ match, shows, stored, youtubeId, channelId, info, now }) {
  const titleShow = shows.find((entry) => entry.key === match.showKey);
  const pattern = titleShow.patterns.find((entry) => entry.key === match.patternKey);
  const show = await TvShow.findByPk(titleShow.id);
  const base = { channel_id: channelId, show_id: show.id, pattern_id: pattern.id, timestamp_source: null, title_opt_out: false };
  const episodeTitle = match.episodeTitle || videoTitleOf(info) || null;

  if (match.kind === MATCH_KIND.UNSUPPORTED) {
    await writeRow(stored, youtubeId, {
      ...base, status: STATUS.UNSUPPORTED, season: null, episode: null, source: null, episode_title: episodeTitle, file_stem: null,
    });
    logger.info({ youtubeId, reason: match.reason }, 'Title show match is not supported yet; saving the video in the channel\'s own show');
    return null;
  }

  const numbers = await numberMatch({ match, titleShow, pattern, show, youtubeId, info, now });
  if (numbers.claim && match.kind === MATCH_KIND.NUMBERED && await yieldsNumber(numbers.holderRow, titleShow, numbers.claim)) {
    const values = {
      ...base,
      ...titleNumberValues({ claim: numbers.claim, episodeTitle: match.episodeTitle, videoTitle: videoTitleOf(info), youtubeId, patternId: pattern.id }),
    };
    const taken = await takeNumber({ stored, youtubeId, channelId, showId: show.id, claim: numbers.claim, holderId: numbers.holder, values });
    if (taken) return { show, assignment: toAssignment(values), seasonNames: titleShow.seasonNames };
  }
  if (numbers.claim) {
    await writeRow(stored, youtubeId, {
      ...base, status: STATUS.DUPLICATE, season: null, episode: null, source: SOURCE.TITLE, episode_title: episodeTitle, file_stem: null,
    });
    await episodeConflicts.recordDuplicate({
      youtubeId,
      channelId,
      showId: show.id,
      season: numbers.claim.season,
      episode: numbers.claim.episode,
      duplicateOf: numbers.holder,
      downloaded: true,
    });
    logger.info({ youtubeId, duplicateOf: numbers.holder }, 'Another upload holds this episode; saving the duplicate in the channel\'s own show');
    return null;
  }

  const { assignment } = numbers;
  const row = {
    ...base,
    status: STATUS.ASSIGNED,
    season: assignment.season,
    episode: assignment.episode,
    source: assignment.source,
    timestamp_source: assignment.timestampSource,
    episode_title: assignment.episodeTitle,
    file_stem: assignment.fileStem,
  };
  await writeRow(stored, youtubeId, row);
  if (assignment.source === SOURCE.ORDER) await titleShowStore.raiseHighWater(show.id, assignment.season, assignment.episode);
  return { show, assignment: toAssignment(row), seasonNames: titleShow.seasonNames };
}

// A duplicate recorded earlier (at the show's save, or an earlier download)
// stays one unless the holder its conflict names still holds that number and
// gives it up.
async function placeStoredDuplicate({ stored, titleShow, youtubeId, channelId, info }) {
  if (!isTitleNumbered(titleShow.patterns.find((entry) => entry.id === stored.pattern_id))) return null;
  const claim = await episodeConflicts.duplicateClaimOf(youtubeId);
  if (!claim || claim.showId !== titleShow.id || !claim.duplicateOf) return null;
  const holder = await VideoClassification.findByPk(claim.duplicateOf);
  if (!(await yieldsNumber(holder, titleShow, claim))) return null;
  // Read before the swap: a holder must never lose its number to a download
  // that then goes to the channel's own show.
  const show = await TvShow.findByPk(titleShow.id);
  if (!show) return null;
  const values = titleNumberValues({
    claim, episodeTitle: stored.episode_title, videoTitle: videoTitleOf(info), youtubeId, patternId: stored.pattern_id,
  });
  const taken = await takeNumber({ stored, youtubeId, channelId, showId: titleShow.id, claim, holderId: holder.youtube_id, values });
  if (!taken) return null;
  return { show, assignment: toAssignment(values), seasonNames: titleShow.seasonNames };
}

async function placeVideo({ shows, stored, youtubeId, channelId, info, now }) {
  const storedShow = stored ? shows.find((entry) => entry.id === stored.show_id) : null;
  if (storedShow && stored.status === STATUS.DUPLICATE) {
    return placeStoredDuplicate({ stored, titleShow: storedShow, youtubeId, channelId, info });
  }
  let matches;
  try {
    matches = await matchVideos(shows, [{ youtubeId, title: videoTitleOf(info) }]);
  } catch (err) {
    logger.error({ err, youtubeId, channelId }, 'Could not check the title against the channel\'s title shows; saving the video in the channel\'s own show');
    await episodeConflicts.recordError({ youtubeId, channelId });
    return null;
  }
  const match = matches.get(youtubeId);
  if (!match) {
    if (stored && stored.status === STATUS.PENDING_NUMBER) await stored.destroy();
    return null;
  }
  return placeMatch({ match, shows, stored, youtubeId, channelId, info, now });
}

/**
 * Only called for a TV channel's video. The first read is the channel's
 * active title shows; a channel without one ends there.
 *
 * @param {Object} params
 * @param {string} params.youtubeId
 * @param {Object} params.info - yt-dlp info dict
 * @param {string|null} params.ownerChannelId - YouTube id of the channel that owns the video
 * @param {() => number} [params.now] - Clock for videos with no upload time
 * @returns {Promise<null|{show: Object, assignment: Object, seasonNames: Object<string, string>}>}
 *   null: not a title show episode (the channel's own show takes it); show is the tv_shows row,
 *   seasonNames its named seasons by season number
 */
async function resolveTitlePlacement({ youtubeId, info, ownerChannelId, now = Date.now }) {
  if (!ownerChannelId) return null;
  const channelId = ownerChannelId;
  const shows = await titleShowStore.listTitleShows(channelId);
  if (shows.length === 0) return null;

  let stored = await VideoClassification.findByPk(youtubeId);
  if (stored && stored.channel_id !== channelId) return null;
  if (stored && stored.title_opt_out) return null;
  const storedShow = stored ? shows.find((entry) => entry.id === stored.show_id) : null;
  if (storedShow) {
    if (stored.status === STATUS.ASSIGNED && holdsNumber(stored) && stored.file_stem) {
      return { show: await TvShow.findByPk(storedShow.id), assignment: toAssignment(stored), seasonNames: storedShow.seasonNames };
    }
    if (stored.status === STATUS.UNSUPPORTED) return null;
  } else if (stored) {
    // A video numbered in the channel's own show stays there; a row in a
    // removed title show is classified again.
    const show = await TvShow.findByPk(stored.show_id);
    if (!show || show.kind !== KIND_TITLE_SHOW) return null;
  }

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await placeVideo({ shows, stored, youtubeId, channelId, info, now });
    } catch (err) {
      if (attempt > 0 || !isUniqueConstraintError(err)) throw err;
      logger.info({ youtubeId }, 'Episode number taken meanwhile; numbering again once');
      stored = await VideoClassification.findByPk(youtubeId);
    }
  }
}

module.exports = {
  resolveTitlePlacement
};
