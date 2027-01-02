/**
 * Stored title shows (tv_shows rows of kind 'title' with their patterns and
 * seasons): reading them, saving a channel's whole set of definitions, order
 * high-water marks, folder availability and download filters.
 *
 * A save replaces each show's patterns and retires the active shows it
 * leaves out (a retired show keeps its row, location and numbers so it can
 * be restored). A channel's title shows live in its TV shows folder and
 * follow it to another one (followChannel).
 *
 * Requires model files directly; the `patterns` and `seasons` includes use
 * the associations models/index.js sets up.
 */

const { randomUUID } = require('crypto');
const logger = require('../../logger');
const TvShow = require('../../models/tvshow');
const TvShowPattern = require('../../models/tvshowpattern');
const TvShowSeason = require('../../models/tvshowseason');
const { VIDEO_ID_PATTERN } = require('../constants/youtube');
const { KIND_TITLE_SHOW, POSTER_SOURCE, posterSourceOf, folderKey } = require('./constants');
const { folderNameKey, nameStartsWith, sanitizeShowFolderName } = require('./showFolderNames');
const { folderNameCandidates, firstFreeFolderName } = require('./showStore');
const { buildShowFilter, excludeTermRegex } = require('./patternCompiler');

const LOAD_RETRY_MS = 15000;
const MAX_LOAD_ATTEMPTS = 3;

// Ids of channels with an active title show, read synchronously by
// hasActiveShows. Empty until loadChannelsWithShows runs, so an unloaded set
// answers false; saveDefinitions keeps it current in this process.
const channelsWithShows = new Set();
let loadRetryTimer = null;
// Bumped by every committed save, so a load can tell that one landed while
// its query was in flight and its rows may predate it.
let changeCount = 0;

function storeError(message, status, details = null) {
  const err = new Error(message);
  err.status = status;
  if (details) err.details = details;
  return err;
}

function parseTerms(text) {
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed.filter((term) => typeof term === 'string') : [];
  } catch (err) {
    return [];
  }
}

function serializePattern(row, showKey) {
  return {
    id: row.id,
    key: `${showKey}#${row.position}`,
    position: row.position,
    text: row.pattern_text,
    kind: row.pattern_kind,
    compiledRegex: row.compiled_regex,
    filterRegex: row.filter_regex,
    seasonSource: row.season_source,
    seasonFixed: row.season_fixed,
    episodeSource: row.episode_source,
  };
}

// An episode choice without a valid id answers as first, so the client never
// sends back a draft the server refuses.
function posterOf(row) {
  const source = posterSourceOf(row.poster_source);
  if (source !== POSTER_SOURCE.EPISODE) return { source, youtubeId: null };
  const youtubeId = row.poster_youtube_id;
  return typeof youtubeId === 'string' && VIDEO_ID_PATTERN.test(youtubeId)
    ? { source, youtubeId }
    : { source: POSTER_SOURCE.FIRST, youtubeId: null };
}

function serializeShow(row) {
  const key = `title:${row.id}`;
  const seasonNames = {};
  for (const season of row.seasons || []) {
    if (season.name) seasonNames[season.season] = season.name;
  }
  return {
    id: row.id,
    key,
    channelId: row.channel_id,
    name: row.name,
    folderName: row.folder_name,
    libraryFolder: row.library_folder || '',
    position: row.position,
    externalKey: row.external_key,
    excludeTerms: parseTerms(row.exclude_terms),
    seasonNames,
    poster: posterOf(row),
    retired: Boolean(row.retired_at),
    retiredAt: row.retired_at || null,
    patterns: [...(row.patterns || [])].sort((a, b) => a.position - b.position).map((pattern) => serializePattern(pattern, key)),
  };
}

const INCLUDE = [
  { model: TvShowPattern, as: 'patterns' },
  { model: TvShowSeason, as: 'seasons' },
];

/**
 * @param {string} channelId
 * @param {{includeRetired?: boolean}} [options]
 * @returns {Promise<Array<Object>>} Serialized shows, active ones by position first
 */
async function listTitleShows(channelId, { includeRetired = false } = {}) {
  const where = { channel_id: channelId, kind: KIND_TITLE_SHOW };
  if (!includeRetired) where.retired_at = null;
  const rows = await TvShow.findAll({ where, include: INCLUDE });
  return rows.map(serializeShow).sort((a, b) => (a.retired === b.retired ? a.position - b.position : a.retired ? 1 : -1));
}

/**
 * Active title shows of several channels, by channel id.
 * @returns {Promise<Map<string, Array<Object>>>}
 */
async function listActiveByChannel(channelIds) {
  const result = new Map();
  if (channelIds.length === 0) return result;
  const rows = await TvShow.findAll({ where: { channel_id: channelIds, kind: KIND_TITLE_SHOW, retired_at: null }, include: INCLUDE });
  for (const show of rows.map(serializeShow).sort((a, b) => a.position - b.position)) {
    if (!result.has(show.channelId)) result.set(show.channelId, []);
    result.get(show.channelId).push(show);
  }
  return result;
}

/**
 * A stored show as the draft that would save it unchanged.
 */
function toDraft(show) {
  return {
    id: show.id,
    name: show.name,
    folderName: show.folderName,
    libraryFolder: show.libraryFolder,
    excludeTerms: [...show.excludeTerms],
    seasonNames: { ...show.seasonNames },
    patterns: show.patterns.map((pattern) => ({
      text: pattern.text,
      kind: pattern.kind,
      seasonSource: pattern.seasonSource,
      seasonFixed: pattern.seasonFixed,
      episodeSource: pattern.episodeSource,
    })),
  };
}

async function saveSeasonNames(showId, seasonNames, transaction) {
  const rows = await TvShowSeason.findAll({ where: { show_id: showId }, transaction });
  const bySeason = new Map(rows.map((row) => [row.season, row]));
  for (const [key, name] of Object.entries(seasonNames)) {
    const season = Number(key);
    const row = bySeason.get(season);
    if (!row) await TvShowSeason.create({ show_id: showId, season, name }, { transaction });
    else if (row.name !== name) await row.update({ name }, { transaction });
  }
  for (const row of rows) {
    if (row.name && !Object.prototype.hasOwnProperty.call(seasonNames, row.season)) {
      await row.update({ name: null }, { transaction });
    }
  }
}

function noteChannelShows(channelId, hasShows) {
  changeCount += 1;
  if (hasShows) channelsWithShows.add(channelId);
  else channelsWithShows.delete(channelId);
}

/**
 * Write a channel's title shows: create or update each draft (by position),
 * replace its patterns and season names, and retire the channel's active
 * shows the drafts leave out.
 *
 * @param {Object} params
 * @param {string} params.channelId
 * @param {Array<Object>} params.drafts - Normalized drafts (titleShowDrafts)
 * @param {Object} [params.transaction] - hasActiveShows changes only once it commits
 * @returns {Promise<{showIds: Map<string, number>, patternIds: Map<string, number>}>} By draft and pattern key
 */
async function saveDefinitions({ channelId, drafts, transaction = null }) {
  const existing = await TvShow.findAll({ where: { channel_id: channelId, kind: KIND_TITLE_SHOW }, transaction });
  const byId = new Map(existing.map((row) => [row.id, row]));
  const showIds = new Map();
  const patternIds = new Map();
  const kept = new Set();

  for (const draft of drafts) {
    const values = {
      name: draft.name,
      folder_name: draft.folderName,
      library_folder: draft.libraryFolder || '',
      position: draft.position,
      exclude_terms: JSON.stringify(draft.excludeTerms),
      retired_at: null,
    };
    // A draft without a poster keeps the stored choice (a new show: NULL, first).
    if (draft.poster) {
      values.poster_source = draft.poster.source === POSTER_SOURCE.FIRST ? null : draft.poster.source;
      values.poster_youtube_id = draft.poster.youtubeId || null;
    }
    let showId;
    if (draft.id) {
      const row = byId.get(draft.id);
      if (!row) throw storeError('Show not found', 404);
      await row.update(values, { transaction });
      showId = row.id;
      kept.add(row.id);
    } else {
      const row = await TvShow.create({
        ...values, channel_id: channelId, kind: KIND_TITLE_SHOW, external_key: randomUUID(),
      }, { transaction });
      showId = row.id;
    }
    showIds.set(draft.key, showId);

    await TvShowPattern.destroy({ where: { show_id: showId }, transaction });
    const created = await TvShowPattern.bulkCreate(draft.patterns.map((pattern) => ({
      show_id: showId,
      position: pattern.position,
      pattern_text: pattern.text,
      pattern_kind: pattern.kind,
      compiled_regex: pattern.compiledRegex,
      filter_regex: pattern.filterRegex,
      season_source: pattern.seasonSource,
      season_fixed: pattern.seasonFixed,
      episode_source: pattern.episodeSource,
    })), { transaction });
    draft.patterns.forEach((pattern, index) => patternIds.set(pattern.key, created[index].id));
    await saveSeasonNames(showId, draft.seasonNames, transaction);
  }

  for (const row of existing) {
    if (!kept.has(row.id) && !row.retired_at) await row.update({ retired_at: new Date() }, { transaction });
  }

  // Every draft is active after the save and every other show retired. A
  // rolled-back save must not change the answer.
  const note = () => noteChannelShows(channelId, drafts.length > 0);
  if (transaction) transaction.afterCommit(note);
  else note();
  return { showIds, patternIds };
}

/**
 * Refuse drafts naming a show that isn't one of the channel's title shows
 * (saving them would fail; the preview would let them keep that show's folder).
 * @throws {Error} status 404
 */
async function assertOwnShows({ channelId, drafts }) {
  const ids = drafts.filter((draft) => draft.id).map((draft) => draft.id);
  if (ids.length === 0) return;
  const rows = await TvShow.findAll({ where: { channel_id: channelId, kind: KIND_TITLE_SHOW }, attributes: ['id'] });
  const own = new Set(rows.map((row) => row.id));
  if (ids.some((id) => !own.has(id))) throw storeError('Show not found', 404);
}

/**
 * The stored folder of each of the channel's title shows among ids (retired
 * ones included): an existing show whose draft types no folder name keeps it.
 * @param {Object} params
 * @param {string} params.channelId
 * @param {number[]} params.ids - No query without any
 * @returns {Promise<Map<number, string>>}
 */
async function folderNamesOf({ channelId, ids }) {
  if (ids.length === 0) return new Map();
  const rows = await TvShow.findAll({ where: { channel_id: channelId, kind: KIND_TITLE_SHOW, id: ids }, attributes: ['id', 'folder_name'] });
  return new Map(rows.map((row) => [row.id, row.folder_name]));
}

// Another folder for a show whose folder is taken: the show's name with the
// channel's, or with the channel id when the name already starts with the
// channel's name ("Grian (Grian)" would repeat it) or that folder is taken too
// (three channels of one name).
function folderSuggestion(draft, channelTitle, channelId, isTaken) {
  const withId = `${draft.name} (${channelId})`;
  if (nameStartsWith(draft.name, channelTitle)) return withId;
  const withTitle = `${draft.name} (${channelTitle})`;
  return isTaken(sanitizeShowFolderName(withTitle)) ? withId : withTitle;
}

/**
 * Refuse drafts whose folder another show already uses in that library
 * folder (retired shows included: their folder is kept for a restore).
 * @throws {Error} status 409 with details { suggestion, retiredShowId? }
 */
async function assertFolderNamesFree({ channelId, channelTitle, drafts }) {
  if (drafts.length === 0) return;
  const folders = [...new Set(drafts.map((draft) => draft.libraryFolder || ''))];
  const rows = await TvShow.findAll({
    where: { library_folder: folders },
    attributes: ['id', 'name', 'folder_name', 'library_folder', 'channel_id', 'kind', 'retired_at'],
  });
  for (const draft of drafts) {
    // Only the show itself may hold its folder: a folder another of the
    // channel's shows gives up in the same change is refused too, since the
    // unique location index could fail the save partway through.
    const holderOf = (folderName) => {
      const key = folderNameKey(draft.libraryFolder, folderName);
      return rows.find((row) => row.id !== draft.id && folderNameKey(row.library_folder, row.folder_name) === key);
    };
    const holder = holderOf(draft.folderName);
    if (!holder) continue;
    const restorable = holder.kind === KIND_TITLE_SHOW && holder.retired_at && holder.channel_id === channelId;
    const details = { suggestion: folderSuggestion(draft, channelTitle, channelId, (folderName) => Boolean(holderOf(folderName))) };
    if (restorable) details.retiredShowId = holder.id;
    throw storeError(
      restorable
        ? `The removed show "${holder.name}" used the folder "${draft.folderName}". Restore it, or choose another folder name.`
        : `The folder "${draft.folderName}" is already used by the show "${holder.name}". Try "${details.suggestion}".`,
      409,
      details
    );
  }
}

/**
 * @returns {Promise<Map<string, number>>} order_high_water by `title:<id>|<season>`
 */
async function highWaterMarks(showIds) {
  const marks = new Map();
  if (showIds.length === 0) return marks;
  const rows = await TvShowSeason.findAll({ where: { show_id: showIds }, attributes: ['show_id', 'season', 'order_high_water'] });
  for (const row of rows) marks.set(`title:${row.show_id}|${row.season}`, row.order_high_water);
  return marks;
}

/**
 * Record an allocated order number; the mark never goes down.
 */
async function raiseHighWater(showId, season, value, { transaction = null } = {}) {
  let row = await TvShowSeason.findOne({ where: { show_id: showId, season }, transaction });
  if (!row) {
    try {
      await TvShowSeason.create({ show_id: showId, season, order_high_water: value }, { transaction });
      return;
    } catch (err) {
      // Another writer (a download or a save) created the season meanwhile.
      if (err.name !== 'SequelizeUniqueConstraintError') throw err;
      row = await TvShowSeason.findOne({ where: { show_id: showId, season }, transaction });
      if (!row) throw err;
    }
  }
  if (value > row.order_high_water) await row.update({ order_high_water: value }, { transaction });
}

/**
 * The show-only download filters of channels: per active title show, its
 * patterns as one alternation and its exclude terms.
 * @returns {Promise<Map<string, Array<{filterRegex: string, excludeRegexes: string[]}>>>}
 */
async function showFiltersByChannel(channelIds) {
  const filters = new Map();
  for (const [channelId, shows] of await listActiveByChannel(channelIds)) {
    filters.set(channelId, shows.map((show) => ({
      filterRegex: buildShowFilter(show.patterns.map((pattern) => pattern.filterRegex)),
      excludeRegexes: show.excludeTerms.map(excludeTermRegex),
    })));
  }
  return filters;
}

/**
 * Whether the channel has an active title show, from memory (no query).
 * Only this process keeps the answer current: another process (the
 * post-processor) reads listTitleShows instead.
 * @param {string} channelId
 * @returns {boolean}
 */
function hasActiveShows(channelId) {
  return channelsWithShows.has(channelId);
}

function cancelLoadRetry() {
  if (!loadRetryTimer) return;
  clearTimeout(loadRetryTimer);
  loadRetryTimer = null;
}

// The server starts in degraded mode while the database is down and
// reconnects without a restart, so a failed load keeps retrying until one
// succeeds (as libraryLayouts does).
function scheduleLoadRetry() {
  if (loadRetryTimer) return;
  loadRetryTimer = setTimeout(() => {
    loadRetryTimer = null;
    // loadChannelsWithShows never rejects: a failure schedules the next retry.
    loadChannelsWithShows();
  }, LOAD_RETRY_MS);
  loadRetryTimer.unref();
}

/**
 * Load the ids of channels with an active title show (one query, read again
 * when a save commits meanwhile). Never rejects: a failure is logged and
 * retried every 15 s until a load succeeds, and until then every channel
 * answers false.
 * @returns {Promise<boolean>} Whether this load succeeded
 */
async function loadChannelsWithShows() {
  try {
    for (let attempt = 1; attempt <= MAX_LOAD_ATTEMPTS; attempt += 1) {
      const changesBefore = changeCount;
      const rows = await TvShow.findAll({ where: { kind: KIND_TITLE_SHOW, retired_at: null }, attributes: ['channel_id'] });
      if (changeCount !== changesBefore) continue;
      channelsWithShows.clear();
      for (const row of rows) channelsWithShows.add(row.channel_id);
      cancelLoadRetry();
      return true;
    }
    // The set keeps what saves noted meanwhile.
    logger.warn(
      { attempts: MAX_LOAD_ATTEMPTS, retryInMs: LOAD_RETRY_MS },
      'Title shows changed during every load attempt; trying again later'
    );
    scheduleLoadRetry();
    return false;
  } catch (err) {
    logger.warn({ err, retryInMs: LOAD_RETRY_MS }, 'Could not load the channels with title shows; trying again later');
    scheduleLoadRetry();
    return false;
  }
}

/**
 * Point every title show of the channel, retired ones included, at the
 * channel's new TV shows folder. Each keeps its folder name when that is free
 * there, else takes the first free one of the channel show's candidates. A
 * show already in that folder under another spelling (case or accents) takes
 * the folder's spelling and keeps its name: on a case-sensitive filesystem the
 * old spelling is a second directory. Writes rows only: a channel with
 * downloads changes folder only through a move, which moves the files.
 *
 * @param {Object} params
 * @param {string} params.channelId
 * @param {string} params.libraryFolder - The channel's new TV shows folder
 * @param {Object} [params.transaction]
 * @returns {Promise<Array<{id: number, from: {libraryFolder: string, folderName: string},
 *   to: {libraryFolder: string, folderName: string}}>>} The shows that changed
 */
async function followChannel({ channelId, libraryFolder, transaction = null }) {
  const rows = await TvShow.findAll({ where: { channel_id: channelId, kind: KIND_TITLE_SHOW }, transaction });
  const target = libraryFolder || '';
  const changed = [];
  for (const row of rows) {
    const from = { libraryFolder: row.library_folder || '', folderName: row.folder_name };
    if (from.libraryFolder === target) continue;
    if (folderKey(from.libraryFolder) === folderKey(target)) {
      // The location key folds both spellings into one slot, so this cannot collide.
      await row.update({ library_folder: target }, { transaction });
      changed.push({ id: row.id, from, to: { libraryFolder: target, folderName: row.folder_name } });
      continue;
    }
    const folderName = await firstFreeFolderName(folderNameCandidates(row.folder_name, channelId), async (folder) => {
      await row.update({ library_folder: target, folder_name: folder }, { transaction });
      return folder;
    });
    changed.push({ id: row.id, from, to: { libraryFolder: target, folderName } });
  }
  return changed;
}

module.exports = {
  listTitleShows,
  listActiveByChannel,
  toDraft,
  saveDefinitions,
  assertOwnShows,
  folderNamesOf,
  assertFolderNamesFree,
  highWaterMarks,
  raiseHighWater,
  showFiltersByChannel,
  hasActiveShows,
  loadChannelsWithShows,
  followChannel
};
