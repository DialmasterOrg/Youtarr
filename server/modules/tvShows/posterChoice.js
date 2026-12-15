/**
 * Which of a show's known episodes its poster is made from (pure): the
 * show's choice over episode rows, best first.
 */

const { POSTER_SOURCE } = require('./constants');

function compareNullsLast(a, b) {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  return a < b ? -1 : 1;
}

// Season 0 (specials) after every other season.
function seasonRank(season) {
  return season === 0 ? Number.MAX_SAFE_INTEGER : season;
}

// Numbered episodes by season (specials last) and episode, a pending number
// last; ties by upload time when known, then videos row id, then video id.
function compareEpisodes(a, b) {
  const aNumbered = a.season !== null && a.episode !== null;
  const bNumbered = b.season !== null && b.episode !== null;
  if (aNumbered !== bNumbered) return aNumbered ? -1 : 1;
  return compareNullsLast(seasonRank(a.season), seasonRank(b.season))
    || compareNullsLast(a.episode, b.episode)
    || compareNullsLast(a.uploadDate, b.uploadDate)
    || compareNullsLast(a.rowId, b.rowId)
    || compareNullsLast(a.youtubeId, b.youtubeId);
}

/**
 * The known episodes a show's poster may be made from, best first: the
 * chosen episode (source 'episode', when it is an episode of the show), then
 * every episode in order. Empty for the channel's picture.
 *
 * @param {Object} params
 * @param {string|null} params.source - 'first' (or null), 'episode' or 'channel'
 * @param {string|null} [params.youtubeId] - The chosen video for 'episode'
 * @param {Array<{youtubeId: string, season: number|null, episode: number|null,
 *   uploadDate: string|null, rowId: number|null}>} params.episodes - The show's known episodes
 * @returns {Array<Object>}
 */
function posterCandidates({ source, youtubeId = null, episodes }) {
  if (source === POSTER_SOURCE.CHANNEL) return [];
  const ordered = [...episodes].sort(compareEpisodes);
  const chosen = source === POSTER_SOURCE.EPISODE && youtubeId
    ? ordered.find((entry) => entry.youtubeId === youtubeId)
    : null;
  return chosen ? [chosen, ...ordered.filter((entry) => entry !== chosen)] : ordered;
}

/**
 * The episode a show's poster should be made from.
 * @returns {Object|null} One of episodes, or null for the channel's picture
 */
function choosePosterVideo(params) {
  return posterCandidates(params)[0] || null;
}

module.exports = {
  posterCandidates,
  choosePosterVideo,
};
