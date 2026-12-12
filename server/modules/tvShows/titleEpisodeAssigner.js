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
 */

const { Op } = require('sequelize');
const VideoClassification = require('../../models/videoclassification');
const TvShow = require('../../models/tvshow');
const logger = require('../../logger');
const titleShowStore = require('./titleShowStore');
const episodeConflicts = require('./episodeConflicts');
const { matchVideos, MATCH_KIND } = require('./titleMatcher');
const { releaseTime } = require('./dateNumbering');
const { SEASON_SOURCE, EPISODE_SOURCE } = require('./patternCompiler');
const { KIND_TITLE_SHOW, STATUS, SOURCE } = require('./constants');
const { numberPending, isDateNumbered } = require('../reorganize/titlePending');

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

// The numbers other videos hold in the show, by season, and who holds each.
async function numbersInShow(showId, youtubeId) {
  const rows = await VideoClassification.findAll({
    where: { show_id: showId, youtube_id: { [Op.ne]: youtubeId } },
    attributes: ['youtube_id', 'season', 'episode'],
  });
  const taken = new Map();
  const holders = new Map();
  for (const row of rows) {
    if (!holdsNumber(row)) continue;
    if (!taken.has(row.season)) taken.set(row.season, new Set());
    taken.get(row.season).add(row.episode);
    holders.set(`${row.season}|${row.episode}`, row.youtube_id);
  }
  return { taken, holders };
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
 * @returns {Promise<{assignment: Object}|{claim: {season: number, episode: number}, holder: string|null}>}
 *   claim: the title episode another video already holds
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
    return { claim, holder: holders.get(`${claim.season}|${claim.episode}`) || null };
  }
  return { assignment: numbered.assignments.get(youtubeId) };
}

async function writeRow(stored, youtubeId, values) {
  if (stored) {
    await stored.update(values);
    return values;
  }
  return VideoClassification.create({ youtube_id: youtubeId, ...values });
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
    if (stored.status === STATUS.DUPLICATE || stored.status === STATUS.UNSUPPORTED) return null;
  } else if (stored) {
    // A video numbered in the channel's own show stays there; a row in a
    // removed title show is classified again.
    const show = await TvShow.findByPk(stored.show_id);
    if (!show || show.kind !== KIND_TITLE_SHOW) return null;
  }

  for (let attempt = 0; ; attempt += 1) {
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
    try {
      return await placeMatch({ match, shows, stored, youtubeId, channelId, info, now });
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
