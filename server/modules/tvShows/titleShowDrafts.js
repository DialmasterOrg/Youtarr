/**
 * The title shows a save sends: validated, normalized and compiled, before
 * anything is written or classified. A channel's drafts are always its whole
 * set of active title shows, in order (the first matching show wins).
 *
 * Draft (from the API):
 *   { id?, name, folderName?, excludeTerms?, seasonNames?, poster?: { source, youtubeId? },
 *     patterns: [{ text, kind, seasonSource, seasonFixed?, episodeSource }] }
 * Normalized: the same with key ('title:<id>' or 'new:<index>'), position,
 * the folder name defaulted, libraryFolder set to the channel's TV shows
 * folder (a title show lives in its channel's folder; a draft's own
 * libraryFolder is ignored), and each pattern compiled (key '<show key>#<index>').
 */

const titleFilterRegex = require('../titleFilterRegex');
const { VIDEO_ID_PATTERN } = require('../constants/youtube');
const { MAX_SEASON, MIN_YEAR_SEASON, MAX_YEAR_SEASON, POSTER_SOURCE } = require('./constants');
const {
  showFolderNameProblem, sanitizeShowFolderName, folderNameKey, defaultShowFolderName,
} = require('./showFolderNames');
const {
  compilePattern,
  validateSources,
  excludeTermRegex,
  buildShowFilter,
  isAssignableSeason,
  PatternError,
} = require('./patternCompiler');

const MAX_SHOWS_PER_CHANNEL = 50;
const MAX_PATTERNS_PER_SHOW = 20;
const MAX_EXCLUDE_TERMS = 20;
const MAX_EXCLUDE_TERM_LENGTH = 100;
const MAX_NAME_LENGTH = 255;
const POSTER_SOURCES = Object.values(POSTER_SOURCE);
const POSTER_MESSAGES = Object.freeze({
  source: 'poster.source must be first, episode or channel.',
  youtubeId: 'Choose an episode for the poster.',
});
// C0 (tab and line breaks included), DEL, C1, and the line and paragraph
// separators: names go into NFO files, and XML 1.0 forbids most of them.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u{0}-\u{1f}\u{7f}-\u{9f}\u{2028}\u{2029}]/gu;

function invalid(message) {
  return new PatternError(message);
}

function withoutControlCharacters(text) {
  return text.replace(CONTROL_CHARACTERS, ' ');
}

function showKeyOf(raw, index) {
  if (raw.id === undefined || raw.id === null) return `new:${index}`;
  if (!Number.isInteger(raw.id) || raw.id <= 0) throw invalid('A show id must be a positive whole number.');
  return `title:${raw.id}`;
}

function normalizeName(raw) {
  const name = typeof raw.name === 'string' ? withoutControlCharacters(raw.name).trim() : '';
  if (!name) throw invalid('Every show needs a name.');
  if (name.length > MAX_NAME_LENGTH) throw invalid(`Show names are limited to ${MAX_NAME_LENGTH} characters.`);
  return name;
}

const typedFolderName = (raw) => (typeof raw.folderName === 'string' ? raw.folderName.trim() : '');

// A typed folder name as typed; else an existing show keeps its stored folder
// (pinned at creation) and a new show gets the channel-prefixed default.
function normalizeFolderName(raw, name, { channelName = null, storedFolderNames = new Map() }) {
  const typed = typedFolderName(raw);
  if (!typed && raw.id && storedFolderNames.has(raw.id)) return storedFolderNames.get(raw.id);
  const folderName = typed ? sanitizeShowFolderName(typed) : defaultShowFolderName(channelName, name);
  const problem = showFolderNameProblem(folderName);
  if (problem) throw invalid(`${name}: ${problem}.`);
  return folderName;
}

function normalizeExcludeTerms(raw) {
  if (raw.excludeTerms === undefined || raw.excludeTerms === null) return [];
  if (!Array.isArray(raw.excludeTerms)) throw invalid('excludeTerms must be a list.');
  const seen = new Set();
  const terms = [];
  for (const entry of raw.excludeTerms) {
    if (typeof entry !== 'string') throw invalid('Exclude terms must be text.');
    const term = entry.trim();
    if (!term || seen.has(term.toLowerCase())) continue;
    if (term.length > MAX_EXCLUDE_TERM_LENGTH) throw invalid(`Exclude terms are limited to ${MAX_EXCLUDE_TERM_LENGTH} characters.`);
    seen.add(term.toLowerCase());
    terms.push(term);
  }
  if (terms.length > MAX_EXCLUDE_TERMS) throw invalid(`A show can have at most ${MAX_EXCLUDE_TERMS} exclude terms.`);
  return terms;
}

function normalizeSeasonNames(raw) {
  if (raw.seasonNames === undefined || raw.seasonNames === null) return {};
  if (typeof raw.seasonNames !== 'object' || Array.isArray(raw.seasonNames)) throw invalid('seasonNames must map season numbers to names.');
  const names = {};
  for (const [key, value] of Object.entries(raw.seasonNames)) {
    const season = Number(key);
    if (!isAssignableSeason(season)) {
      throw invalid(`Season numbers must be 0 to ${MAX_SEASON}, or an upload year from ${MIN_YEAR_SEASON} to ${MAX_YEAR_SEASON}.`);
    }
    if (value !== null && typeof value !== 'string') throw invalid('Season names must be text.');
    const name = withoutControlCharacters(value || '').trim();
    if (!name) continue;
    if (name.length > MAX_NAME_LENGTH) throw invalid(`Season names are limited to ${MAX_NAME_LENGTH} characters.`);
    names[season] = name;
  }
  return names;
}

/**
 * What is wrong with a draft's poster choice, or null.
 * @param {*} poster - { source: 'first'|'episode'|'channel', youtubeId?: string|null }
 * @returns {string|null}
 */
function posterProblem(poster) {
  if (!poster || typeof poster !== 'object' || Array.isArray(poster) || !POSTER_SOURCES.includes(poster.source)) {
    return POSTER_MESSAGES.source;
  }
  if (poster.source !== POSTER_SOURCE.EPISODE) return null;
  return typeof poster.youtubeId === 'string' && VIDEO_ID_PATTERN.test(poster.youtubeId) ? null : POSTER_MESSAGES.youtubeId;
}

// Absent (undefined or null): the stored choice stays (a new show: first).
function normalizePoster(raw) {
  if (raw.poster === undefined || raw.poster === null) return undefined;
  const problem = posterProblem(raw.poster);
  if (problem) throw invalid(problem);
  const { source, youtubeId } = raw.poster;
  return { source, youtubeId: source === POSTER_SOURCE.EPISODE ? youtubeId : null };
}

function normalizePattern(raw, showName, showKey, index) {
  if (!raw || typeof raw !== 'object') throw invalid(`${showName}, pattern ${index + 1}: invalid pattern.`);
  const seasonFixed = raw.seasonFixed === undefined || raw.seasonFixed === null ? null : Number(raw.seasonFixed);
  try {
    const compiled = compilePattern({ text: raw.text, kind: raw.kind });
    const problem = validateSources({
      groups: compiled.groups, seasonSource: raw.seasonSource, seasonFixed, episodeSource: raw.episodeSource,
    });
    if (problem) throw invalid(problem);
    return {
      key: `${showKey}#${index}`,
      position: index,
      text: raw.text.trim(),
      kind: raw.kind,
      compiledRegex: compiled.compiledRegex,
      filterRegex: compiled.filterRegex,
      groups: compiled.groups,
      seasonSource: raw.seasonSource,
      seasonFixed: raw.seasonSource === 'fixed' ? seasonFixed : null,
      episodeSource: raw.episodeSource,
    };
  } catch (err) {
    if (err instanceof PatternError) throw invalid(`${showName}, pattern ${index + 1}: ${err.message}`);
    throw err;
  }
}

/**
 * Ids of the existing shows whose drafts type no folder name: they keep their
 * stored folder, which normalizeDrafts needs in context.storedFolderNames.
 * @param {*} rawDrafts - As the API sent them (not validated yet)
 * @returns {number[]}
 */
function idsKeepingFolder(rawDrafts) {
  if (!Array.isArray(rawDrafts)) return [];
  return rawDrafts
    .filter((raw) => raw && typeof raw === 'object' && Number.isInteger(raw.id) && raw.id > 0 && !typedFolderName(raw))
    .map((raw) => raw.id);
}

/**
 * @param {Array<Object>} rawDrafts - The channel's title shows after the change, in order
 * @param {Object} context
 * @param {string} context.libraryFolder - The channel's TV shows folder, given to every show
 * @param {string|null} [context.channelName] - Starts a new show's default folder name (none: the show's name alone)
 * @param {Map<number, string>} [context.storedFolderNames] - The stored folder of each idsKeepingFolder show
 * @returns {Array<Object>} Normalized drafts
 * @throws {PatternError} (status 400)
 */
function normalizeDrafts(rawDrafts, { libraryFolder, channelName = null, storedFolderNames = new Map() }) {
  if (!Array.isArray(rawDrafts)) throw invalid('shows must be a list.');
  if (rawDrafts.length > MAX_SHOWS_PER_CHANNEL) throw invalid(`A channel can have at most ${MAX_SHOWS_PER_CHANNEL} shows.`);
  const locations = new Set();
  const keys = new Set();
  return rawDrafts.map((raw, index) => {
    if (!raw || typeof raw !== 'object') throw invalid('Each show must be an object.');
    const key = showKeyOf(raw, index);
    if (keys.has(key)) throw invalid('A show appears more than once.');
    keys.add(key);
    const name = normalizeName(raw);
    const folderName = normalizeFolderName(raw, name, { channelName, storedFolderNames });
    const location = folderNameKey(libraryFolder, folderName);
    if (locations.has(location)) throw invalid(`Two shows can't use the same folder: "${folderName}".`);
    locations.add(location);

    if (!Array.isArray(raw.patterns) || raw.patterns.length === 0) throw invalid(`${name} needs at least one pattern.`);
    if (raw.patterns.length > MAX_PATTERNS_PER_SHOW) throw invalid(`A show can have at most ${MAX_PATTERNS_PER_SHOW} patterns.`);
    return {
      id: key.startsWith('title:') ? raw.id : null,
      key,
      position: index,
      name,
      folderName,
      libraryFolder,
      excludeTerms: normalizeExcludeTerms(raw),
      seasonNames: normalizeSeasonNames(raw),
      poster: normalizePoster(raw),
      patterns: raw.patterns.map((pattern, patternIndex) => normalizePattern(pattern, name, key, patternIndex)),
    };
  });
}

/**
 * Compile every pattern, filter form and exclude term of the drafts in Python
 * (yt-dlp doesn't catch a bad regex in a match filter: it would end the run).
 * @throws {PatternError}
 */
async function assertDraftsCompile(drafts) {
  const checks = [];
  for (const show of drafts) {
    show.patterns.forEach((pattern, index) => {
      const label = `${show.name}, pattern ${index + 1}`;
      checks.push({ label, regex: pattern.compiledRegex }, { label, regex: pattern.filterRegex });
    });
    if (show.patterns.length > 1) {
      checks.push({ label: `${show.name}, download filter`, regex: buildShowFilter(show.patterns.map((p) => p.filterRegex)) });
    }
    for (const term of show.excludeTerms) checks.push({ label: `${show.name}, exclude term "${term}"`, regex: excludeTermRegex(term) });
  }
  const errors = await titleFilterRegex.checkPatterns(checks.map((check) => check.regex));
  const failed = errors.findIndex((error) => error);
  if (failed >= 0) throw invalid(`${checks[failed].label}: ${errors[failed]}`);
}

module.exports = {
  MAX_SHOWS_PER_CHANNEL,
  MAX_PATTERNS_PER_SHOW,
  POSTER_MESSAGES,
  posterProblem,
  idsKeepingFolder,
  normalizeDrafts,
  assertDraftsCompile
};
