/**
 * Episode numbers and file stems of downloaded videos a move takes into a
 * title show. Numbers the title plan decided are used as they are; a video
 * waiting for an upload-time number (year seasons, date episodes) is numbered
 * from its stored info.json the way the post-processor would, oldest first,
 * and its number is stored before any of its files move.
 */

const VideoClassification = require('../../models/videoclassification');
const titleShowStore = require('../tvShows/titleShowStore');
const { releaseTime, dateEpisodeFor, allocateEpisode, SOURCE_UPLOAD_DATE } = require('../tvShows/dateNumbering');
const { buildEpisodeStem } = require('../tvShows/episodeNaming');
const { SEASON_SOURCE, EPISODE_SOURCE } = require('../tvShows/patternCompiler');
const { STATUS, SOURCE } = require('../tvShows/constants');
const { FLAG, ROW_CHANGED_MESSAGE } = require('./constants');

const EPISODE_TAKEN_CODE = 'EPISODE_TAKEN';

function setOf(map, key) {
  if (!map.has(key)) map.set(key, new Set());
  return map.get(key);
}

// Only a date episode's number is MMDDHHMM, written with 8 digits.
function isDateNumbered(source) {
  return source === SOURCE.DATE;
}

// The upload time, else the download time (as the post-processor does).
function timeOf(entry) {
  const release = releaseTime(entry.info || {});
  if (release) return release;
  const downloaded = entry.downloadedAt ? Math.floor(new Date(entry.downloadedAt).getTime() / 1000) : null;
  return Number.isFinite(downloaded) ? { epochSeconds: downloaded, source: null, downloadTime: true } : null;
}

/**
 * @param {Object} params
 * @param {{key: string}} params.show - The title show
 * @param {Array<Object>} params.entries - { youtubeId, title, info, downloadedAt, after, pattern, stored }
 *   after: the title plan's row (assigned or pending_number); pattern: its { seasonSource, episodeSource };
 *   stored: the video's stored row in this show ({ showKey, season, episode, fileStem, timestampSource }) or null
 * @param {Map<number, Set<number>>} params.taken - Numbers other videos hold in the show after the change, by season
 * @param {Map<number, number>} params.highWater - Order high-water marks by season
 * @returns {{assignments: Map<string, Object>, flags: Map<string, string[]>, noDate: Set<string>, taken: Set<string>,
 *   claims: Map<string, {season: number, episode: number}>}}
 *   assignments: { showKey, season, episode, source, timestampSource, episodeTitle, fileStem };
 *   flags: how a waiting video was numbered (download time, upload day); taken: videos whose
 *   title episode another video already holds; claims: the number each of those claimed
 */
function numberPending({ show, entries, taken, highWater }) {
  const assignments = new Map();
  const flags = new Map();
  const noDate = new Set();
  const numberTaken = new Set();
  const claims = new Map();
  const held = new Map([...taken].map(([season, numbers]) => [season, new Set(numbers)]));
  const marks = new Map(highWater);

  const classification = (entry, { season, episode, source, timestampSource = null }) => {
    const { stored } = entry;
    // A number that stays keeps its time source and its stem, as the row writer does.
    const keepsNumber = Boolean(stored) && stored.showKey === show.key && stored.season === season && stored.episode === episode;
    return {
      showKey: show.key,
      season,
      episode,
      source,
      timestampSource: keepsNumber ? stored.timestampSource ?? null : timestampSource,
      episodeTitle: entry.after.episodeTitle || entry.title || null,
      fileStem: keepsNumber && stored.fileStem ? stored.fileStem : buildEpisodeStem({
        season,
        episode,
        dateNumbered: isDateNumbered(source),
        episodeTitle: entry.after.episodeTitle,
        videoTitle: entry.title,
        youtubeId: entry.youtubeId,
      }),
    };
  };

  const pending = [];
  for (const entry of entries) {
    if (entry.after.status === STATUS.ASSIGNED) {
      assignments.set(entry.youtubeId, classification(entry, entry.after));
      continue;
    }
    const time = timeOf(entry);
    if (!time) {
      noDate.add(entry.youtubeId);
      continue;
    }
    pending.push({ entry, time });
  }

  pending.sort((a, b) => (a.time.epochSeconds - b.time.epochSeconds) || (a.entry.youtubeId < b.entry.youtubeId ? -1 : 1));
  for (const { entry, time } of pending) {
    const dated = dateEpisodeFor(time.epochSeconds);
    const season = entry.pattern.seasonSource === SEASON_SOURCE.YEAR ? dated.season : entry.after.season;
    const numbers = setOf(held, season);
    let episode;
    let source;
    if (entry.pattern.episodeSource === EPISODE_SOURCE.DATE) {
      episode = allocateEpisode(dated.episode, numbers);
      source = SOURCE.DATE;
    } else if (entry.pattern.episodeSource === EPISODE_SOURCE.TITLE) {
      const titleEpisode = entry.after.titleEpisode ?? entry.after.episode;
      if (numbers.has(titleEpisode)) {
        numberTaken.add(entry.youtubeId);
        claims.set(entry.youtubeId, { season, episode: titleEpisode });
        continue;
      }
      episode = titleEpisode;
      source = SOURCE.TITLE;
    } else {
      episode = (marks.get(season) || 0) + 1;
      while (numbers.has(episode)) episode += 1;
      marks.set(season, episode);
      source = SOURCE.ORDER;
    }
    numbers.add(episode);
    assignments.set(entry.youtubeId, classification(entry, {
      season, episode, source, timestampSource: source === SOURCE.DATE ? time.source : null,
    }));
    // An upload day settles a year season but not a date episode's time.
    if (time.downloadTime) flags.set(entry.youtubeId, [FLAG.DOWNLOAD_TIME]);
    else if (source === SOURCE.DATE && time.source === SOURCE_UPLOAD_DATE) flags.set(entry.youtubeId, [FLAG.UPLOAD_DATE_ONLY]);
  }
  return { assignments, flags, noDate, taken: numberTaken, claims };
}

function isUniqueConstraintError(err) {
  return Boolean(err && err.name === 'SequelizeUniqueConstraintError');
}

/** Another video took the title episode after the plan (storeNumber met the holder). */
function isEpisodeTaken(err) {
  return Boolean(err) && err.code === EPISODE_TAKEN_CODE;
}

async function episodeTakenError(show, assignment, cause) {
  const holder = await VideoClassification.findOne({
    where: { show_id: show.id, season: assignment.season, episode: assignment.episode },
    attributes: ['youtube_id'],
  });
  return Object.assign(new Error('Another video holds this episode number'), {
    code: EPISODE_TAKEN_CODE,
    holder: holder ? holder.youtube_id : null,
    season: assignment.season,
    episode: assignment.episode,
    cause,
  });
}

/**
 * Store a waiting video's title episode: its row becomes assigned with the
 * number, but only while it still waits for its number in that show. Never
 * an upsert. An order number raises the season's high-water mark.
 *
 * @param {Object} params
 * @param {{id: number}} params.show - tv_shows row (or the item's show) of the title show
 * @param {string} params.youtubeId
 * @param {string} params.channelId - The owner channel
 * @param {Object} params.assignment - numberPending's assignment
 * @param {number|null} params.patternId - The pattern that matched
 * @returns {Promise<{season: number, episode: number, dateNumbered: boolean, episodeTitle: string|null, fileStem: string}>}
 * @throws {Error} ROW_CHANGED_MESSAGE when the row no longer waits; an EPISODE_TAKEN error
 *   (isEpisodeTaken) naming the holder when another video took the number meanwhile
 */
async function storeNumber({ show, youtubeId, channelId, assignment, patternId }) {
  const values = {
    channel_id: channelId,
    status: STATUS.ASSIGNED,
    season: assignment.season,
    episode: assignment.episode,
    source: assignment.source,
    timestamp_source: assignment.timestampSource ?? null,
    pattern_id: patternId ?? null,
    episode_title: assignment.episodeTitle ?? null,
    file_stem: assignment.fileStem,
  };
  let updated;
  try {
    [updated] = await VideoClassification.update(values, {
      where: { youtube_id: youtubeId, show_id: show.id, status: STATUS.PENDING_NUMBER },
    });
  } catch (err) {
    if (!isUniqueConstraintError(err)) throw err;
    throw await episodeTakenError(show, assignment, err);
  }
  if (!updated) throw new Error(ROW_CHANGED_MESSAGE);
  if (assignment.source === SOURCE.ORDER) await titleShowStore.raiseHighWater(show.id, assignment.season, assignment.episode);
  return {
    season: assignment.season,
    episode: assignment.episode,
    dateNumbered: isDateNumbered(assignment.source),
    episodeTitle: values.episode_title,
    fileStem: assignment.fileStem,
  };
}

module.exports = {
  isDateNumbered,
  numberPending,
  storeNumber,
  isEpisodeTaken,
};
