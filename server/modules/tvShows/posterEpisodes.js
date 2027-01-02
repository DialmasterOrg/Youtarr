/**
 * The episode rows a show poster is chosen from. The common path reads one
 * row: the chosen episode by its id, or the first episode by the poster
 * order (posterChoice), in up to three index-ordered steps. The whole list
 * of known episodes is read only when it is needed (a fallback, or a tie
 * between pending episodes that only upload times decide).
 *
 * Requires model files directly: the per-video post-processor loads it too.
 */

const { Op, literal } = require('sequelize');
const Video = require('../../models/video');
const VideoClassification = require('../../models/videoclassification');
const { STATUS } = require('./constants');

const EPISODE_STATUSES = [STATUS.ASSIGNED, STATUS.PENDING_NUMBER];
const ROW_ATTRIBUTES = ['youtube_id', 'season', 'episode'];

// The poster order as SQL, one step at a time; the first step with a row
// answers. Steps 1 and 2 are ordered by the unique index
// video_classifications_episode_unique (show_id, season, episode), so they
// stop at the first row whose status matches. Step 3 (pending episodes,
// usually none) sorts the show's pending rows.
const FIRST_EPISODE_STEPS = [
  {
    where: { season: { [Op.gte]: 1 }, episode: { [Op.ne]: null } },
    order: [['season', 'ASC'], ['episode', 'ASC']],
  },
  {
    where: { season: 0, episode: { [Op.ne]: null } },
    order: [['episode', 'ASC']],
  },
  {
    where: { [Op.or]: [{ season: null }, { episode: null }] },
    order: [
      [literal('season IS NULL'), 'ASC'],
      [literal('season = 0'), 'ASC'],
      ['season', 'ASC'],
      ['episode', 'ASC'],
      ['youtube_id', 'ASC'],
    ],
  },
];

function toEpisode(row) {
  return { youtubeId: row.youtube_id, season: row.season, episode: row.episode, uploadDate: null, rowId: null };
}

function isNumbered(episode) {
  return episode.season !== null && episode.episode !== null;
}

/**
 * The show's first episode by the poster order, without upload times (a tie
 * between pending episodes goes by video id here).
 * @param {number} showId
 * @returns {Promise<Object|null>} { youtubeId, season, episode } (no file path yet)
 */
async function firstEpisode(showId) {
  for (const step of FIRST_EPISODE_STEPS) {
    const row = await VideoClassification.findOne({
      where: { show_id: showId, status: EPISODE_STATUSES, ...step.where },
      attributes: ROW_ATTRIBUTES,
      order: step.order,
      raw: true,
    });
    if (row) return toEpisode(row);
  }
  return null;
}

/**
 * The chosen video, when it is a known episode of the show.
 * @returns {Promise<Object|null>}
 */
async function chosenEpisode(showId, youtubeId) {
  const row = await VideoClassification.findOne({
    where: { show_id: showId, youtube_id: youtubeId, status: EPISODE_STATUSES },
    attributes: ROW_ATTRIBUTES,
    raw: true,
  });
  return row ? toEpisode(row) : null;
}

/**
 * The stored file of a downloaded (present) video, or null.
 * @param {string} youtubeId
 * @returns {Promise<string|null>}
 */
async function episodeFilePath(youtubeId) {
  const video = await Video.findOne({
    where: { youtubeId, removed: false },
    attributes: ['filePath', 'audioFilePath'],
    raw: true,
  });
  return video ? video.filePath || video.audioFilePath || null : null;
}

/**
 * The show's known episodes (numbered or waiting for a number), downloaded
 * or not; a downloaded one carries its file path and upload date.
 * @param {Object} show - tv_shows row
 * @param {Object|null} download - { youtubeId, filePath, uploadDate }: a download the
 *   post-processor just placed, which has no videos row yet
 * @returns {Promise<Array<Object>>}
 */
async function knownEpisodes(show, download) {
  const rows = await VideoClassification.findAll({
    where: { show_id: show.id, status: EPISODE_STATUSES },
    attributes: ROW_ATTRIBUTES,
    raw: true,
  });
  if (rows.length === 0) return [];
  const videos = await Video.findAll({
    where: { youtubeId: rows.map((row) => row.youtube_id), removed: false },
    attributes: ['id', 'youtubeId', 'originalDate', 'filePath', 'audioFilePath'],
    raw: true,
  });
  const byId = new Map(videos.map((video) => [video.youtubeId, video]));
  return rows.map((row) => {
    const video = byId.get(row.youtube_id);
    const justDownloaded = download && download.youtubeId === row.youtube_id ? download : null;
    return {
      ...toEpisode(row),
      uploadDate: (video && video.originalDate) || (justDownloaded && justDownloaded.uploadDate) || null,
      rowId: video ? video.id : null,
      filePath: (justDownloaded && justDownloaded.filePath) || (video && (video.filePath || video.audioFilePath)) || null,
    };
  });
}

module.exports = {
  isNumbered,
  firstEpisode,
  chosenEpisode,
  episodeFilePath,
  knownEpisodes,
};
