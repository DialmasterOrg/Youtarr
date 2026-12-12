/**
 * The title show move: a change to a channel's title shows that moves
 * downloaded files. It is a channel run whose save step writes the show
 * definitions and episode numbers (titleShowSaver.saveForMove) instead of the
 * channel's folder; everything after the save is the channel run's reconcile.
 *
 * Also the title rows every channel plan to a TV shows folder needs
 * (titlesOf): they always come from the title planner, never straight from
 * the table, because a row waiting for its number carries its title episode
 * only there.
 */

const Channel = require('../../models/channel');
const TvShow = require('../../models/tvshow');
const VideoClassification = require('../../models/videoclassification');
const configModule = require('../configModule');
const logger = require('../../logger');
const titleShowStore = require('../tvShows/titleShowStore');
const titleShowSaver = require('../tvShows/titleShowSaver');
const titlePlanner = require('../tvShows/titlePlanner');
const { MAX_SHOWS_PER_CHANNEL } = require('../tvShows/titleShowDrafts');
const { folderNameCandidates } = require('../tvShows/showStore');
const { folderNameKey } = require('../tvShows/showFolderNames');
const { LAYOUT_TV, KIND_TITLE_SHOW, STATUS, folderKey } = require('../tvShows/constants');
const { planChannel, scopeOf } = require('./channelPlan');
const channelRun = require('./channelRun');
const { KIND_TITLE_SHOWS, FLAG, PREVIEW_ITEM_LIMIT } = require('./constants');

const { requestError, destinationFolderOf, channelNameOf } = channelRun;

const MAX_OVERRIDES = 100;
// The sentences titleShowDrafts and titleShowSaver refuse the same input with.
const MESSAGES = Object.freeze({
  channelRequired: 'channelId is required',
  channelNotFound: 'Channel not found',
  showsList: 'shows must be a list.',
  tooManyShows: `A channel can have at most ${MAX_SHOWS_PER_CHANNEL} shows.`,
  showObject: 'Each show must be an object.',
  overridesList: 'overrides must be a list.',
  tooManyOverrides: `At most ${MAX_OVERRIDES} episode assignments at a time.`,
});
const SHOW_ACTION = Object.freeze({ CREATE: 'create', KEEP: 'keep', RENAME: 'rename', REMOVE: 'remove' });

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * The channel a title show change names, with its shows and overrides.
 * @param {Object} change - { kind: 'titleShows', channelId, shows, overrides? }
 * @returns {Promise<{channel: Object, rawShows: Array<Object>, rawOverrides: Array<Object>}>} Throws 400 or 404
 */
async function resolveTitleChange(change) {
  const { channelId, shows } = change;
  const overrides = change.overrides === undefined ? [] : change.overrides;
  if (typeof channelId !== 'string' || channelId.trim() === '') throw requestError(MESSAGES.channelRequired, 400);
  if (!Array.isArray(shows)) throw requestError(MESSAGES.showsList, 400);
  if (shows.length > MAX_SHOWS_PER_CHANNEL) throw requestError(MESSAGES.tooManyShows, 400);
  if (!shows.every(isPlainObject)) throw requestError(MESSAGES.showObject, 400);
  if (!Array.isArray(overrides)) throw requestError(MESSAGES.overridesList, 400);
  if (overrides.length > MAX_OVERRIDES) throw requestError(MESSAGES.tooManyOverrides, 400);
  const channel = await Channel.findOne({ where: { channel_id: channelId } });
  if (!channel) throw requestError(MESSAGES.channelNotFound, 404);
  return { channel, rawShows: shows, rawOverrides: overrides };
}

/**
 * The stored title shows planned in the channel's TV shows folder: a show
 * still in another one follows the channel there under the folder name
 * followChannel would give it (its own when free, else the next candidate).
 * Nothing is written.
 */
async function followedShows(channelId, shows, libraryFolder) {
  const moving = shows.filter((show) => folderKey(show.libraryFolder) !== folderKey(libraryFolder));
  if (moving.length === 0) return shows;
  const movingIds = new Set(moving.map((show) => show.id));
  const rows = await TvShow.findAll({ where: { library_folder: libraryFolder }, attributes: ['id', 'folder_name'] });
  const taken = new Set(rows.filter((row) => !movingIds.has(row.id)).map((row) => folderNameKey(libraryFolder, row.folder_name)));
  return shows.map((show) => {
    if (!movingIds.has(show.id)) return show;
    const candidates = folderNameCandidates(show.folderName, channelId);
    const folderName = candidates.find((name) => !taken.has(folderNameKey(libraryFolder, name))) || show.folderName;
    taken.add(folderNameKey(libraryFolder, folderName));
    return { ...show, libraryFolder, folderName };
  });
}

// The channel's downloaded videos (the plan's scope) still waiting for an
// upload-time number. A listed video waits until it downloads: a move has
// nothing to classify for it.
async function waitingIds(channelId) {
  const rows = await VideoClassification.findAll({
    where: { channel_id: channelId, status: STATUS.PENDING_NUMBER },
    attributes: ['youtube_id'],
  });
  if (rows.length === 0) return new Set();
  const downloaded = new Set((await scopeOf(channelId)).map((video) => video.youtubeId));
  return new Set(rows.map((row) => row.youtube_id).filter((youtubeId) => downloaded.has(youtubeId)));
}

function titlesFromPlan(plan, drafts) {
  const draftKeys = new Set(drafts.map((draft) => draft.key));
  const showOf = (show, active) => ({
    key: show.key, id: show.id || null, name: show.name, folderName: show.folderName, libraryFolder: show.libraryFolder || '', active,
  });
  const removed = [...plan.storedShows.values()]
    .filter((show) => show.kind === KIND_TITLE_SHOW && !draftKeys.has(show.key));
  return {
    shows: [...drafts.map((draft) => showOf(draft, true)), ...removed.map((show) => showOf(show, false))],
    rows: new Map(plan.entries.map((entry) => [entry.youtubeId, entry.after])),
    patterns: new Map(drafts.flatMap((draft) => draft.patterns.map((pattern) => [pattern.key, {
      id: pattern.id || null, seasonSource: pattern.seasonSource, episodeSource: pattern.episodeSource,
    }]))),
    highWater: plan.highWater,
  };
}

/**
 * The channel's title shows and the row the title planner gives each video,
 * for channelPlan.planChannel. Null when the channel (as given: a review
 * passes the folder it is about to save) does not save to a TV shows folder
 * or has no active title show; that check is the only read for a channel
 * without title shows.
 *
 * @param {Object} channel - channels row (sub_folder as it is, or will be, saved)
 * @param {Object} [options]
 * @param {Array<Object>|null} [options.drafts] - Normalized drafts of a title show change (else the stored shows)
 * @param {Map<string, Object>} [options.overrides] - Its manual assignments
 * @param {Object|null} [options.plan] - The title plan already made for those drafts (titleShowSaver.prepare)
 * @param {boolean} [options.asStored] - A run: only downloaded videos waiting for their number are
 *   classified (none: no Python), every other video keeps its row as stored (the saved settings are the plan)
 * @returns {Promise<Object|null>} { shows, rows, patterns, highWater }
 */
async function titlesOf(channel, { drafts = null, overrides = new Map(), plan = null, asStored = false } = {}) {
  const { layout, libraryFolder } = destinationFolderOf(channel.sub_folder);
  if (layout !== LAYOUT_TV) return null;
  let shows = drafts;
  if (!shows) {
    const stored = await titleShowStore.listTitleShows(channel.channel_id);
    if (stored.length === 0) return null;
    shows = await followedShows(channel.channel_id, stored, libraryFolder);
  }
  const planned = plan || await titlePlanner.planChannel({
    channel,
    drafts: shows,
    overrides,
    onlyIds: asStored ? await waitingIds(channel.channel_id) : null,
    downloadsDir: configModule.directoryPath,
  });
  return titlesFromPlan(planned, shows);
}

const isHeld = (row) => row.status === STATUS.ASSIGNED || row.status === STATUS.PENDING_NUMBER;

/**
 * Per title show, the moving videos it gains or loses, judged by each video's
 * row as stored before the change (the title planner's `before`): arriving
 * (a new episode of the show), renumbered (already its episode, moving for its
 * number, stem or folder) and leaving (one of its episodes going to the
 * channel's own show).
 * @returns {Map<string, {arriving: number, renumbered: number, leaving: number}>} By show key
 */
function itemCountsByShow(titlePlan, plan) {
  const storedRows = new Map(titlePlan.entries.map((entry) => [entry.youtubeId, entry.before || null]));
  const counts = new Map();
  const countsOf = (key) => {
    if (!counts.has(key)) counts.set(key, { arriving: 0, renumbered: 0, leaving: 0 });
    return counts.get(key);
  };
  for (const item of plan.items) {
    const stored = storedRows.get(item.youtubeId) || null;
    if (item.episode && item.episode.titleNumbered) {
      const { key } = item.episode.show;
      // Only an episode the show holds is renumbered; a released or duplicate row is in no show.
      countsOf(key)[stored && stored.showKey === key && isHeld(stored) ? 'renumbered' : 'arriving'] += 1;
    } else if (stored && stored.showKind === KIND_TITLE_SHOW && isHeld(stored) && !item.flags.includes(FLAG.DUPLICATE)) {
      // A duplicate is counted once, in totals.duplicates.
      countsOf(stored.showKey).leaving += 1;
    }
  }
  return counts;
}

// What the change does to each title show, and the moving videos it gains or loses.
function showActions(drafts, titlePlan, plan) {
  const { storedShows } = titlePlan;
  const counts = itemCountsByShow(titlePlan, plan);
  const countsOf = (key) => counts.get(key) || { arriving: 0, renumbered: 0, leaving: 0 };
  const draftKeys = new Set(drafts.map((draft) => draft.key));
  const actionOf = (draft) => {
    const stored = storedShows.get(draft.key);
    if (!stored || !stored.active) return SHOW_ACTION.CREATE;
    return stored.name === draft.name && stored.folderName === draft.folderName ? SHOW_ACTION.KEEP : SHOW_ACTION.RENAME;
  };
  const shows = drafts.map((draft) => {
    const stored = storedShows.get(draft.key);
    const { arriving, renumbered, leaving } = countsOf(draft.key);
    return {
      key: draft.key,
      name: draft.name,
      folderName: draft.folderName,
      action: actionOf(draft),
      items: arriving + renumbered,
      arriving,
      renumbered,
      leaving,
      // Exact spelling: a case-only change still renames the folder on disk.
      folderChanged: Boolean(stored) && stored.folderName !== draft.folderName,
    };
  });
  for (const stored of storedShows.values()) {
    if (stored.kind !== KIND_TITLE_SHOW || !stored.active || draftKeys.has(stored.key)) continue;
    shows.push({
      key: stored.key,
      name: stored.name,
      folderName: stored.folderName,
      action: SHOW_ACTION.REMOVE,
      items: 0,
      arriving: 0,
      renumbered: 0,
      leaving: countsOf(stored.key).leaving,
      folderChanged: false,
    });
  }
  return shows;
}

/**
 * What a title show change moves, before anything is saved: the drafts are
 * validated and planned as the save would plan them.
 * @param {Object} change - { kind: 'titleShows', channelId, shows, overrides? }
 * @returns {Promise<Object>} Preview (blocked: null; the runner sets it)
 */
async function previewTitleShows(change) {
  const { channel, rawShows, rawOverrides } = await resolveTitleChange(change);
  const prepared = await titleShowSaver.prepare({ channel, rawShows, rawOverrides });
  const titles = await titlesOf(channel, { drafts: prepared.drafts, plan: prepared.plan });
  const plan = await planChannel(titles
    ? { channel, subFolder: channel.sub_folder, titles }
    : { channel, subFolder: channel.sub_folder });
  return {
    kind: KIND_TITLE_SHOWS,
    label: plan.channelName,
    // A mover the plan lists as a problem (file missing, no date, collision)
    // still makes the direct save refuse: only the move can save the change.
    needed: plan.items.length > 0 || Boolean(prepared.plan.requiresReorganize),
    change: { kind: KIND_TITLE_SHOWS, channelId: channel.channel_id, shows: rawShows, overrides: rawOverrides },
    channel: { channelId: channel.channel_id, name: plan.channelName, from: plan.from, to: plan.to },
    shows: showActions(prepared.drafts, prepared.plan, plan),
    totals: {
      ...plan.totals,
      moving: plan.items.length,
      unchanged: plan.unchanged,
      problems: new Set(plan.problems.map((problem) => problem.youtubeId)).size,
    },
    items: plan.items.slice(0, PREVIEW_ITEM_LIMIT).map(channelRun.previewItem),
    itemsMore: Math.max(0, plan.items.length - PREVIEW_ITEM_LIMIT),
    problems: plan.problems.slice(0, PREVIEW_ITEM_LIMIT).map(channelRun.previewProblem),
    problemsMore: Math.max(0, plan.problems.length - PREVIEW_ITEM_LIMIT),
    watchState: await channelRun.previewWatchState(plan.items.map((item) => item.videoId)),
    blocked: null,
  };
}

/**
 * A title show move as the runner runs it: a channel job whose save writes
 * the change. A retry or a resumed run saves nothing (save null).
 * @param {Object} channel - channels row
 * @param {Object} [change]
 * @param {Array<Object>|null} [change.rawShows]
 * @param {Array<Object>} [change.rawOverrides]
 * @returns {Object} job
 */
function titleJob(channel, { rawShows = null, rawOverrides = [] } = {}) {
  return {
    kind: KIND_TITLE_SHOWS,
    scope: channel.channel_id,
    channelId: channel.channel_id,
    label: channelNameOf(channel),
    channel,
    subFolder: channel.sub_folder,
    folder: destinationFolderOf(channel.sub_folder).libraryFolder,
    save: rawShows ? () => titleShowSaver.saveForMove({ channel, rawShows, rawOverrides }) : null,
  };
}

/**
 * Classify the channel's videos again with its stored title shows once its
 * folder is saved as a TV shows folder (videos downloaded while it rested as
 * Videos join their shows). A failure is logged and the move goes on from the
 * stored rows.
 * @param {string} channelId
 * @returns {Promise<void>} Never rejects
 */
async function reclassifyAfterSave(channelId) {
  try {
    // The saver refuses a row whose folder is not a TV shows folder: read it as saved.
    const channel = await Channel.findOne({ where: { channel_id: channelId } });
    if (!channel) return;
    await titleShowSaver.reclassify({ channel });
  } catch (err) {
    logger.warn({ err, channelId }, 'Could not classify the channel\'s videos for its title shows; moving from the stored rows');
  }
}

module.exports = {
  resolveTitleChange,
  titlesOf,
  previewTitleShows,
  titleJob,
  reclassifyAfterSave,
};
