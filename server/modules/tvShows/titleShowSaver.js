/**
 * Saving a channel's title shows. Every change (a show added, edited,
 * retired, restored or reordered, a manual episode assignment, "Not an
 * episode") is a new set of drafts plus overrides for the whole channel,
 * planned through titlePlanner. Only a TV channel has title shows; they live
 * in its TV shows folder. When no downloaded video's show, number or folder
 * changes the change is saved right away; otherwise the caller gets a
 * REORGANIZE_REQUIRED 409 naming the change, and the move saves it
 * (saveForMove) before it moves the files.
 */

const { sequelize } = require('../../db');
const logger = require('../../logger');
const configModule = require('../configModule');
const reorganizeLock = require('../reorganize/reorganizeLock');
const { KIND_TITLE_SHOWS, REORGANIZE_REQUIRED_CODE } = require('../reorganize/constants');
const { VIDEO_ID_PATTERN } = require('../constants/youtube');
const { channelTvFolder } = require('./channelFolders');
const { normalizeDrafts, idsKeepingFolder, assertDraftsCompile } = require('./titleShowDrafts');
const titleShowStore = require('./titleShowStore');
const { planChannel } = require('./titlePlanner');
const { applyPlan, isRowChangedError } = require('./titleRowWriter');
const archiveSuppressor = require('./archiveSuppressor');
const { isAssignableSeason, PatternError } = require('./patternCompiler');
const { KIND_TITLE_SHOW, STATUS, MAX_SEASON, MIN_YEAR_SEASON, MAX_YEAR_SEASON, MAX_EPISODE } = require('./constants');

const MAX_OVERRIDES = 100;
const NOT_A_TV_CHANNEL_CODE = 'NOT_A_TV_CHANNEL';
const MESSAGES = {
  notTvChannel: 'Shows need this channel to be a TV show. Switch it in Channel Settings > TV Show first.',
  moveRequired: 'Downloaded videos of this channel move with this change. Review the move first.',
  changedTwice: 'The shows changed while this was being saved. Try again.',
  duplicateEpisode: 'Two videos can\'t be given the same episode.',
  notAnEpisode: 'Only an episode of one of this channel\'s shows can be marked "Not an episode".',
};

function invalid(message) {
  return new PatternError(message);
}

function conflictError(message, fields = {}) {
  return Object.assign(new Error(message), { status: 409 }, fields);
}

function isUniqueConstraintError(err) {
  return Boolean(err && err.name === 'SequelizeUniqueConstraintError');
}

/**
 * @param {Array<Object>} rawOverrides - [{ youtubeId, showId, season, episode }], [{ youtubeId, notAnEpisode: true }]
 *   or [{ youtubeId, automatic: true }] (back to automatic classification)
 * @param {Array<Object>} drafts - Normalized drafts the assignments must point into
 * @returns {Map<string, Object>}
 */
function normalizeOverrides(rawOverrides, drafts) {
  if (!Array.isArray(rawOverrides)) throw invalid('overrides must be a list.');
  if (rawOverrides.length > MAX_OVERRIDES) throw invalid(`At most ${MAX_OVERRIDES} episode assignments at a time.`);
  const keys = new Set(drafts.map((draft) => draft.key));
  const overrides = new Map();
  for (const raw of rawOverrides) {
    if (!raw || typeof raw.youtubeId !== 'string' || !VIDEO_ID_PATTERN.test(raw.youtubeId)) throw invalid('Each assignment needs a video id.');
    if (raw.notAnEpisode === true) {
      overrides.set(raw.youtubeId, { optOut: true });
      continue;
    }
    if (raw.automatic === true) {
      overrides.set(raw.youtubeId, { reset: true });
      continue;
    }
    const showKey = `title:${raw.showId}`;
    if (!Number.isInteger(raw.showId) || !keys.has(showKey)) throw invalid('Choose one of this channel\'s shows.');
    if (!isAssignableSeason(raw.season)) {
      throw invalid(`The season must be 0 to ${MAX_SEASON}, or an upload year from ${MIN_YEAR_SEASON} to ${MAX_YEAR_SEASON}.`);
    }
    if (!Number.isInteger(raw.episode) || raw.episode < 1 || raw.episode > MAX_EPISODE) {
      throw invalid('The episode must be a whole number of at least 1.');
    }
    overrides.set(raw.youtubeId, { showKey, season: raw.season, episode: raw.episode });
  }
  // Checked on each video's last override: both videos would take the number
  // and the save would fail on the unique episode key.
  const assigned = new Set();
  for (const override of overrides.values()) {
    if (!override.showKey) continue;
    const key = `${override.showKey}|${override.season}|${override.episode}`;
    if (assigned.has(key)) throw invalid(MESSAGES.duplicateEpisode);
    assigned.add(key);
  }
  return overrides;
}

/**
 * Only a TV channel has title shows (P1).
 * @param {Object} channel - channels row
 * @returns {string} The channel's TV shows folder
 * @throws {Error} status 409, code NOT_A_TV_CHANNEL, when the channel's own folder is not a TV shows folder
 */
function assertTvChannel(channel) {
  const libraryFolder = channelTvFolder(channel);
  if (!libraryFolder) throw conflictError(MESSAGES.notTvChannel, { code: NOT_A_TV_CHANNEL_CODE });
  return libraryFolder;
}

/**
 * Validate the drafts and overrides and plan the channel with them.
 *
 * @param {Object} params
 * @param {Object} params.channel - channels row
 * @param {Array<Object>} params.rawShows - The channel's title shows after the change, in order
 * @param {Array<Object>} [params.rawOverrides]
 * @returns {Promise<{drafts: Array<Object>, overrides: Map<string, Object>, plan: Object}>}
 * @throws {Error} status 409, code NOT_A_TV_CHANNEL, when the channel's own folder is not a TV shows folder
 */
async function prepare({ channel, rawShows, rawOverrides = [] }) {
  const libraryFolder = assertTvChannel(channel);
  const keptFolderIds = idsKeepingFolder(rawShows);
  const storedFolderNames = keptFolderIds.length > 0
    ? await titleShowStore.folderNamesOf({ channelId: channel.channel_id, ids: keptFolderIds })
    : new Map();
  const drafts = normalizeDrafts(rawShows, {
    libraryFolder,
    // The name channelLayout.applyChannelFolderChange gives the channel's own show.
    channelName: channel.title || channel.uploader || channel.folder_name || null,
    storedFolderNames,
  });
  const overrides = normalizeOverrides(rawOverrides, drafts);
  await assertDraftsCompile(drafts);
  await titleShowStore.assertOwnShows({ channelId: channel.channel_id, drafts });
  await titleShowStore.assertFolderNamesFree({
    channelId: channel.channel_id,
    channelTitle: channel.title || channel.uploader || channel.channel_id,
    drafts,
  });
  const plan = await planChannel({ channel, drafts, overrides, downloadsDir: configModule.directoryPath });
  assertOptOutsAllowed(overrides, drafts, plan.stored);
  return { drafts, overrides, plan };
}

// "Not an episode" only for a video stored in one of the drafts' title shows
// and not marked already: a channel-show episode would lose its number, and a
// removed show's kept number would be rewritten without a show. A released
// row is in no show.
function assertOptOutsAllowed(overrides, drafts, stored) {
  const draftKeys = new Set(drafts.map((draft) => draft.key));
  for (const [youtubeId, override] of overrides) {
    if (!override.optOut) continue;
    const row = stored.get(youtubeId);
    const allowed = row && row.showKind === KIND_TITLE_SHOW && draftKeys.has(row.showKey) && !row.titleOptOut
      && row.status !== STATUS.RELEASED;
    if (!allowed) throw invalid(MESSAGES.notAnEpisode);
  }
}

/**
 * The marks a plan started from (its allocations raise them).
 */
async function highWaterOf(plan) {
  const ids = [...plan.storedShows.values()].filter((show) => show.kind === KIND_TITLE_SHOW).map((show) => show.id);
  return titleShowStore.highWaterMarks(ids);
}

/**
 * Write a prepared plan (definitions, rows, conflicts) in one transaction,
 * then apply the archive changes it queued.
 * @param {Object} prepared
 * @param {Object} prepared.channel
 * @param {Array<Object>} prepared.drafts
 * @param {Object} prepared.plan
 * @returns {Promise<{showIds: Map<string, number>, patternIds: Map<string, number>}>}
 */
async function applyPrepared({ channel, drafts, plan }) {
  const highWaterBefore = await highWaterOf(plan);
  const saved = await sequelize.transaction((transaction) => applyPlan({ channel, drafts, plan, highWaterBefore, transaction }));
  await archiveSuppressor.flush();
  return saved;
}

/**
 * Run one save attempt, and once more when a download post-processed
 * meanwhile took a number the plan gave away (unique key) or numbered a row
 * the plan rewrites (ROW_CHANGED). A second ROW_CHANGED is refused with a
 * fixed sentence.
 */
async function withOneReplan(channel, attempt) {
  try {
    return await attempt();
  } catch (err) {
    if (!isUniqueConstraintError(err) && !isRowChangedError(err)) throw err;
  }
  try {
    return await attempt();
  } catch (err) {
    if (!isRowChangedError(err)) throw err;
    logger.warn({ err, channelId: channel.channel_id }, 'Episode rows changed during both attempts to save the title shows');
    throw conflictError(MESSAGES.changedTwice);
  }
}

/**
 * Save a change to a channel's title shows, or refuse with REORGANIZE_REQUIRED.
 *
 * @param {Object} params
 * @param {Object} params.channel
 * @param {Array<Object>} params.rawShows
 * @param {Array<Object>} [params.rawOverrides]
 * @returns {Promise<Object>} The plan that was saved
 */
async function save({ channel, rawShows, rawOverrides = [] }) {
  reorganizeLock.assertChannelFree(channel.channel_id);
  return withOneReplan(channel, async () => {
    const { drafts, plan } = await prepare({ channel, rawShows, rawOverrides });
    if (plan.requiresReorganize) {
      throw conflictError(MESSAGES.moveRequired, {
        code: REORGANIZE_REQUIRED_CODE,
        change: { kind: KIND_TITLE_SHOWS, channelId: channel.channel_id, shows: rawShows, overrides: rawOverrides },
      });
    }
    // Planning a big channel takes seconds: a move of it may have started meanwhile.
    reorganizeLock.assertChannelFree(channel.channel_id);
    await applyPrepared({ channel, drafts, plan });
    return plan;
  });
}

/**
 * Save a change whether or not downloaded videos move: the move calls this
 * under its own lock, before it moves the files.
 *
 * @param {Object} params
 * @param {Object} params.channel
 * @param {Array<Object>} params.rawShows
 * @param {Array<Object>} [params.rawOverrides]
 * @returns {Promise<void>}
 */
async function saveForMove({ channel, rawShows, rawOverrides = [] }) {
  await withOneReplan(channel, async () => {
    const { drafts, plan } = await prepare({ channel, rawShows, rawOverrides });
    await applyPrepared({ channel, drafts, plan });
  });
}

/**
 * Classify the channel's videos again with its stored title shows (a channel
 * back to TV show, or moved to another TV shows folder).
 * @param {Object} params
 * @param {Object} params.channel
 * @returns {Promise<void>}
 */
async function reclassify({ channel }) {
  const shows = await titleShowStore.listTitleShows(channel.channel_id);
  if (shows.length === 0) return;
  await saveForMove({ channel, rawShows: shows.map((show) => titleShowStore.toDraft(show)) });
}

/**
 * Classify videos a listing refresh just found, with the channel's stored
 * shows. Every other video keeps its row exactly (a creator's retitle never
 * renumbers); a new video whose file is already downloaded somewhere else is
 * left for the next show save, whose move takes it there.
 *
 * @param {Object} params
 * @param {Object} params.channel
 * @param {string[]} params.youtubeIds - The new videos
 * @returns {Promise<Object|null>} The plan written, or null when there was nothing to classify
 */
async function classifyNew({ channel, youtubeIds }) {
  if (youtubeIds.length === 0) return null;
  // A channel resting as Videos keeps its shows but classifies nothing.
  if (!channelTvFolder(channel)) return null;
  const shows = await titleShowStore.listTitleShows(channel.channel_id);
  if (shows.length === 0 || reorganizeLock.coversChannel(channel.channel_id)) return null;
  const definitions = {
    showIds: new Map(shows.map((show) => [show.key, show.id])),
    patternIds: new Map(shows.flatMap((show) => show.patterns.map((pattern) => [pattern.key, pattern.id]))),
  };
  const planFor = (ids) => planChannel({ channel, drafts: shows, onlyIds: ids, downloadsDir: configModule.directoryPath });
  // Only videos this call classifies count: a frozen entry stays as stored.
  const newMovers = (planned, moving) => planned.entries
    .filter((entry) => entry.moves && entry.classified !== false && !moving.has(entry.youtubeId)).map((entry) => entry.youtubeId);
  for (let attempt = 0; ; attempt += 1) {
    // Videos that would have to move are left out and the channel planned
    // again without them, until no other one would (a duplicate of one can
    // win next): otherwise their order numbers would be spent (high-water
    // marks only go up) and the videos losing to them recorded as duplicates
    // of a video that holds nothing. Each pass leaves out at least one video.
    const moving = new Set();
    let planned = await planFor(new Set(youtubeIds));
    for (let found = newMovers(planned, moving); found.length > 0; found = newMovers(planned, moving)) {
      for (const youtubeId of found) moving.add(youtubeId);
      planned = await planFor(new Set(youtubeIds.filter((youtubeId) => !moving.has(youtubeId))));
    }
    const plan = {
      ...planned,
      entries: planned.entries.filter((entry) => !moving.has(entry.youtubeId)),
      duplicates: planned.duplicates.filter((duplicate) => !moving.has(duplicate.youtubeId)),
    };
    const highWaterBefore = await highWaterOf(plan);
    try {
      await sequelize.transaction((transaction) => applyPlan({
        channel,
        drafts: shows,
        plan,
        highWaterBefore,
        transaction,
        definitions,
        clearErrorsOf: youtubeIds.filter((youtubeId) => !moving.has(youtubeId)),
      }));
    } catch (err) {
      if (attempt === 0 && (isUniqueConstraintError(err) || isRowChangedError(err))) continue;
      throw err;
    }
    await archiveSuppressor.flush();
    return plan;
  }
}

module.exports = {
  assertTvChannel,
  prepare,
  save,
  applyPrepared,
  saveForMove,
  reclassify,
  classifyNew,
  normalizeOverrides
};
