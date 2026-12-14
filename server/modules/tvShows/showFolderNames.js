/**
 * Show folder names: what a show folder may be called and how names compare.
 * Dependency-free (no config, no database), so pure modules can use it.
 */

const { sanitizeFilenameLikeYtDlp, sanitizeNameLikeYtDlp } = require('../filesystem/sanitizer');
const { SEASON_FOLDER_PATTERN, SUBFOLDER_PREFIX } = require('../filesystem/constants');

// Same cap as the channel folder in the yt-dlp output template (.80B).
const SHOW_FOLDER_MAX_BYTES = 80;
// A new title show's default folder: `<channel> - <show>`, the channel part
// left out when less than this many bytes would remain for it.
const CHANNEL_PREFIX_SEPARATOR = ' - ';
const MIN_CHANNEL_PREFIX_BYTES = 8;

// Folder names Jellyfin reads as extras inside a show (compared ignoring case).
const EXTRAS_FOLDER_NAMES = new Set([
  'trailers', 'backdrops', 'theme-music', 'behind the scenes', 'deleted scenes', 'interviews',
  'scenes', 'samples', 'sample', 'shorts', 'featurettes', 'extras', 'extra', 'other', 'clips',
]);

/**
 * Why a name can't be a show folder, or null when it can.
 * @param {string} name
 * @returns {string|null}
 */
function showFolderNameProblem(name) {
  const value = typeof name === 'string' ? name.trim() : '';
  if (!value) return 'Show folder name is empty';
  if (value.startsWith(SUBFOLDER_PREFIX)) return `Show folder name can't start with ${SUBFOLDER_PREFIX}`;
  if (value.startsWith('.')) return 'Show folder name can\'t start with .';
  if (/[/\\]/.test(value)) return 'Show folder name can\'t contain a path separator';
  if (SEASON_FOLDER_PATTERN.test(value)) return 'Show folder name can\'t be a season folder name';
  if (EXTRAS_FOLDER_NAMES.has(value.toLowerCase())) return `"${value}" is a media-server extras folder name`;
  return null;
}

function sanitizeShowFolderName(name) {
  const sanitized = sanitizeFilenameLikeYtDlp(String(name || ''), { maxBytes: SHOW_FOLDER_MAX_BYTES });
  return sanitized ? sanitizeNameLikeYtDlp(sanitized) : '';
}

// Folder names compare like the unique key's utf8mb4_unicode_ci collation:
// ignoring case and accents.
const fold = (value) => String(value || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

function folderNameKey(libraryFolder, folderName) {
  return `${fold(libraryFolder)}/${fold(folderName)}`;
}

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/**
 * Whether a name starts with another as a whole word, ignoring case and
 * accents: the prefix ends the name or is followed by a character that is not
 * a letter or a digit ("Grian: Live" starts with "Grian", "Grianland" doesn't).
 * @param {string} name
 * @param {string} prefix - Never matches when empty
 * @returns {boolean}
 */
function nameStartsWith(name, prefix) {
  const start = fold(prefix).trim();
  const folded = fold(name).trim();
  if (start === '' || !folded.startsWith(start)) return false;
  // A whole code point: a letter outside the basic plane is two UTF-16 units.
  const code = folded.codePointAt(start.length);
  return code === undefined || !LETTER_OR_DIGIT.test(String.fromCodePoint(code));
}

const sameName = (a, b) => fold(a).trim() === fold(b).trim();

/**
 * The folder a new title show gets when none is typed: `<channel> - <show>`,
 * so two channels' shows of one name never share a folder. The show's name
 * alone when it already starts with the channel's name as a whole word (but
 * is not exactly that name), when there is no
 * channel name, or when fewer than MIN_CHANNEL_PREFIX_BYTES would be left for
 * the channel part, which is shortened first to keep the whole name within
 * SHOW_FOLDER_MAX_BYTES.
 *
 * @param {string|null} channelName - The name the channel's own show carries
 * @param {string} showName
 * @returns {string} '' only for an empty show name
 */
function defaultShowFolderName(channelName, showName) {
  // Trimmed after sanitizing (a dropped control character can leave a space
  // at an end), so the typed path, which trims, keeps the default as it is.
  const show = sanitizeShowFolderName(sanitizeFilenameLikeYtDlp(String(showName || '')).trim());
  const channel = sanitizeFilenameLikeYtDlp(typeof channelName === 'string' ? channelName : '').trim();
  // A show named exactly like its channel still gets the prefix: alone, its
  // folder would be the channel's own show folder.
  if (!show || !channel || (nameStartsWith(show, channel) && !sameName(show, channel))) return show;

  const budget = SHOW_FOLDER_MAX_BYTES - Buffer.byteLength(`${CHANNEL_PREFIX_SEPARATOR}${show}`, 'utf8');
  if (budget < MIN_CHANNEL_PREFIX_BYTES) return show;
  let prefix = channel;
  if (Buffer.byteLength(channel, 'utf8') > budget) {
    // Cutting sanitized text again changes nothing but its length.
    prefix = sanitizeFilenameLikeYtDlp(channel, { maxBytes: budget }).replace(/[\s._-]+$/u, '');
    // The cut answers '_' when even the first character does not fit; the
    // trim above empties that, as it does any all-underscore cut.
    if (!prefix) return show;
  }
  const folderName = `${prefix}${CHANNEL_PREFIX_SEPARATOR}${show}`;
  return showFolderNameProblem(folderName) ? show : folderName;
}

module.exports = {
  SHOW_FOLDER_MAX_BYTES,
  showFolderNameProblem,
  sanitizeShowFolderName,
  folderNameKey,
  nameStartsWith,
  defaultShowFolderName
};
