/**
 * A channel is a TV channel when its own folder is a TV folder. These
 * functions guard and apply a channel's folder changes (Channel Settings, the
 * TV layout toggle, subscribing with initial settings), work out the folder a
 * layout toggle switches to, and describe a channel's TV state.
 */

const configModule = require('../configModule');
const logger = require('../../logger');
const { GLOBAL_DEFAULT_SENTINEL, ROOT_SENTINEL } = require('../filesystem/constants');
const { resolveEffectiveSubfolder } = require('../filesystem/pathBuilder');
const { cleanupOrphanShowFolder } = require('../filesystem/showFolderCleanup');
const { validateSubFolderName } = require('../filesystem/subfolderValidation');
const { LAYOUT_TV, LAYOUT_VIDEOS, LAYOUTS, folderKey, isMp3Format } = require('./constants');
const libraryLayouts = require('./libraryLayouts');
const showStore = require('./showStore');
const titleShowStore = require('./titleShowStore');
const channelFolders = require('./channelFolders');
const { videosFolderProblem } = require('./folderChoice');
const { describeMainFolderUse } = require('./mainFolder');
const { KIND_CHANNEL, REORGANIZE_REQUIRED_CODE } = require('../reorganize/constants');

const MESSAGES = {
  mp3: 'TV shows are video-only. Change this channel\'s download type to Video Only first.',
  running: 'Wait for the current download to finish before switching this channel between Videos and TV show.',
  moveRequired: 'This channel has downloaded videos. Review the move to switch it.',
  moveRequiredWhenSubscribing: 'This channel has downloaded videos. Subscribe to it first, then switch it in Channel Settings > TV Show.',
};

const VIDEOS_FOLDER_RULES = { emptyMeans: 'main' };

function guardError(message, status) {
  return Object.assign(new Error(message), { status });
}

function tvFolderOf(subFolder) {
  return channelFolders.channelTvFolder({ sub_folder: subFolder });
}

// The Videos folder a sub_folder value resolves to ('' = main folder).
function videosFolderOf(subFolder) {
  return resolveEffectiveSubfolder(subFolder, configModule.getDefaultSubfolder()) || '';
}

function libraryFolderOf(subFolder) {
  return tvFolderOf(subFolder) || videosFolderOf(subFolder);
}

// sub_folder value that targets a library folder explicitly.
function subFolderValueFor(libraryFolder) {
  return libraryFolder ? libraryFolder : ROOT_SENTINEL;
}

/**
 * Check a channel settings change before it is saved. Refuses an MP3 download
 * type for a channel that would be a TV channel. A folder change with a TV
 * folder on either side is refused while a download runs, and for a channel
 * with downloads it needs a move (REORGANIZE_REQUIRED), unless the move itself
 * saves it. A move between Videos folders is left to the existing checks.
 *
 * @param {Object} params
 * @param {Object} params.channel - Current channels row
 * @param {string|null} [params.newSubFolder] - New sub_folder value; undefined when unchanged
 * @param {string|null} [params.newAudioFormat] - New audio_format; undefined when unchanged
 * @param {() => boolean} [params.isDownloadRunning]
 * @param {boolean} [params.reorganizing] - The move of the channel's files saves this change
 * @param {boolean} [params.subscribing] - The change comes with subscribing, where no move can be reviewed
 * @returns {Promise<{oldTvFolder: string|null, newTvFolder: string|null, involvesTv: boolean, folderChanged: boolean}>}
 */
async function checkChannelSettingsChange({
  channel, newSubFolder, newAudioFormat, isDownloadRunning, reorganizing = false, subscribing = false,
}) {
  const oldTvFolder = channelFolders.channelTvFolder(channel);
  const newTvFolder = newSubFolder === undefined ? oldTvFolder : tvFolderOf(newSubFolder);
  const involvesTv = oldTvFolder !== null || newTvFolder !== null;
  const folderChanged = newSubFolder !== undefined
    && folderKey(libraryFolderOf(channel.sub_folder)) !== folderKey(libraryFolderOf(newSubFolder));

  const audioFormat = newAudioFormat === undefined ? channel.audio_format : newAudioFormat;
  if (newTvFolder !== null && isMp3Format(audioFormat)) {
    throw guardError(MESSAGES.mp3, 400);
  }

  if (folderChanged && involvesTv) {
    if (!reorganizing && await channelFolders.channelHasDownloads(channel)) {
      throw Object.assign(guardError(subscribing ? MESSAGES.moveRequiredWhenSubscribing : MESSAGES.moveRequired, 409), {
        code: REORGANIZE_REQUIRED_CODE,
        change: { kind: KIND_CHANNEL, channelId: channel.channel_id, subFolder: newSubFolder },
      });
    }
    if (isDownloadRunning && isDownloadRunning()) {
      throw guardError(MESSAGES.running, 409);
    }
  }
  return { oldTvFolder, newTvFolder, involvesTv, folderChanged };
}

/**
 * After a checked folder change is saved, give a channel that is now TV its
 * show in the new TV folder (created, or pointed there; a channel with files
 * gets here only through the move, which moves them). The Videos folder it came from is kept
 * so switching back returns there. Its title shows, retired ones included,
 * follow it to the new TV folder. A channel leaving TV keeps its show row
 * (its location and numbering) but not the show folder it leaves behind,
 * which holds nothing but tvshow.nfo and art once its episodes are gone.
 *
 * @param {Object} params
 * @param {Object} params.channel - Updated channels row
 * @param {string|null} params.previousSubFolder - sub_folder before the change
 * @param {Object} params.change - checkChannelSettingsChange's result
 * @returns {Promise<Object|null>} The channel's show when it is now TV
 */
async function applyChannelFolderChange({ channel, previousSubFolder, change }) {
  if (change.newTvFolder === null) {
    if (change.oldTvFolder !== null) {
      const leftShow = await showStore.findChannelShow(channel.channel_id);
      if (leftShow) await cleanupOrphanShowFolder(channelFolders.showDirectory(leftShow));
    }
    return null;
  }
  // NULL and legacy '' both mean the main folder.
  const previousVideosFolder = change.oldTvFolder === null
    ? (previousSubFolder === null || previousSubFolder === '' ? ROOT_SENTINEL : previousSubFolder)
    : undefined;

  const followTitleShows = () => titleShowStore.followChannel({
    channelId: channel.channel_id, libraryFolder: change.newTvFolder,
  });

  let show = await showStore.findChannelShow(channel.channel_id);
  if (!show) {
    const created = await showStore.createChannelShow({
      channelId: channel.channel_id,
      name: channel.title || channel.uploader || channel.folder_name,
      folderName: channel.folder_name || channel.title || channel.uploader,
      libraryFolder: change.newTvFolder,
      previousVideosFolder: previousVideosFolder === undefined ? null : previousVideosFolder,
    });
    // Only a channel that had a channel show can have title shows: here, one
    // whose deleted TV folder retired it. The cached answer spares every new
    // TV channel a query.
    if (titleShowStore.hasActiveShows(channel.channel_id)) await followTitleShows();
    return created;
  }
  if (folderKey(show.library_folder) !== folderKey(change.newTvFolder)) {
    show = await showStore.relocateChannelShow(show, change.newTvFolder);
  }
  if (previousVideosFolder !== undefined) {
    await show.update({ previous_videos_folder: previousVideosFolder });
  }
  await followTitleShows();
  return show;
}

function resolveTvTarget(folder) {
  if (folder !== undefined && folder !== null) {
    const name = String(folder).trim();
    const tvFolder = libraryLayouts.tvFolderName(name);
    if (!tvFolder) {
      throw guardError(`${name ? `__${name}` : 'The main folder'} is not a TV shows folder.`, 400);
    }
    return tvFolder;
  }
  const tvFolders = libraryLayouts.tvFolderNames();
  if (tvFolders.length === 1) return tvFolders[0];
  throw guardError(tvFolders.length === 0 ? 'Create a TV shows folder first.' : 'Choose a TV shows folder.', 400);
}

async function resolveVideosTarget(channel, folder) {
  if (folder !== undefined && folder !== null) {
    const name = String(folder).trim();
    const validation = validateSubFolderName(name);
    if (!validation.valid) throw guardError(validation.error, 400);
    const problem = videosFolderProblem(name, VIDEOS_FOLDER_RULES);
    if (problem) throw guardError(problem, 400);
    return subFolderValueFor(name);
  }
  const show = await showStore.findChannelShow(channel.channel_id);
  const previous = show ? show.previous_videos_folder : null;
  if (previous && videosFolderProblem(previous, VIDEOS_FOLDER_RULES) === null) return previous;
  if (videosFolderProblem(GLOBAL_DEFAULT_SENTINEL, VIDEOS_FOLDER_RULES) === null) return GLOBAL_DEFAULT_SENTINEL;
  throw guardError('Choose a Videos folder.', 400);
}

/**
 * The sub_folder value a layout toggle saves.
 * With no folder chosen, the layout the channel already has keeps its own
 * value. TV: the chosen TV folder, else the only TV folder. Videos: the chosen
 * folder, else the folder the channel left for TV, else the default folder,
 * each only while the Videos folder rules allow it.
 *
 * @param {Object} params
 * @param {Object} params.channel - channels row
 * @param {string} params.layout - 'videos' | 'tv'
 * @param {string} [params.folder] - Chosen library folder ('' = main folder)
 * @returns {Promise<string|null>}
 */
async function resolveLayoutTarget({ channel, layout, folder }) {
  if (!LAYOUTS.includes(layout)) {
    throw guardError('layout must be "videos" or "tv"', 400);
  }
  // Any other folder would move the channel's files.
  const isTvChannel = channelFolders.channelTvFolder(channel) !== null;
  if ((folder === undefined || folder === null) && isTvChannel === (layout === LAYOUT_TV)) {
    return channel.sub_folder;
  }
  if (layout === LAYOUT_TV) return resolveTvTarget(folder);
  return resolveVideosTarget(channel, folder);
}

// Whether adding a TV shows folder would be refused because videos are saved
// in the main folder (subfolderModule.create's MAIN_FOLDER_IN_USE). Asked
// only while no TV shows folder exists; false when it cannot be read.
async function mainFolderInUse() {
  if (libraryLayouts.hasTvFolders()) return false;
  try {
    return (await describeMainFolderUse()).inUse === true;
  } catch (err) {
    logger.warn({ err }, 'Could not check whether videos are saved in the main folder');
    return false;
  }
}

/**
 * A channel's TV state for Channel Settings.
 * @param {Object} channel - channels row
 * @param {Object} [options]
 * @param {{running: boolean, runId: (number|null), unmoved: (Object|null)}} [options.reorganize] - The
 *   channel's move state (reorganize runner channelState); no switch while a move covers the channel
 */
async function getChannelTvState(channel, { reorganize } = {}) {
  const tvFolder = channelFolders.channelTvFolder(channel);
  const [show, hasDownloads, mainFolderBlocksTv] = await Promise.all([
    tvFolder ? showStore.findChannelShow(channel.channel_id) : null,
    channelFolders.channelHasDownloads(channel),
    mainFolderInUse(),
  ]);
  return {
    layout: tvFolder ? LAYOUT_TV : LAYOUT_VIDEOS,
    libraryFolder: tvFolder || videosFolderOf(channel.sub_folder),
    folderPath: tvFolder ? channelFolders.tvFolderDirectory(tvFolder) : null,
    show: show
      ? {
        name: show.name,
        folderName: show.folder_name,
        libraryFolder: show.library_folder,
        path: channelFolders.showDirectory(show),
      }
      : null,
    tvFolders: libraryLayouts.tvFolderNames(),
    defaultFolder: configModule.getDefaultSubfolder() || '',
    hasDownloads,
    canSwitch: reorganize ? !reorganize.running : true,
    mainFolderInUse: mainFolderBlocksTv,
    ...(reorganize ? { reorganize } : {}),
  };
}

module.exports = {
  MESSAGES,
  checkChannelSettingsChange,
  applyChannelFolderChange,
  resolveLayoutTarget,
  getChannelTvState,
};
