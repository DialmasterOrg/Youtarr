/**
 * Where one downloaded video goes, and the MP3 rule that follows from it.
 * Synchronous and free of I/O: the per-video post-processor is its own
 * process, so it awaits libraryLayouts.load() before calling in here.
 *
 * Order: a hard override (the download dialog's folder) saves a regular video
 * there; otherwise a channel whose own folder is a TV folder (subscribed or
 * not) saves an episode; otherwise the folder resolves as it always has. A
 * Videos answer never lands in a TV folder, nor in the main folder while TV
 * folders exist: it goes to the default folder instead, or the main folder
 * when the default folder is empty or a TV folder.
 */

const { LAYOUT_TV, LAYOUT_VIDEOS, isMp3Format } = require('./constants');
const libraryLayouts = require('./libraryLayouts');
const { channelTvFolder } = require('./channelFolders');
const downloadSettingsResolver = require('../download/downloadSettingsResolver');
const { resolveEffectiveSubfolder } = require('../filesystem/pathBuilder');

const REDIRECTED_FROM_TV_FOLDER = 'tv-folder';
const REDIRECTED_FROM_MAIN_FOLDER = 'main-folder';

// The caller logs a redirect; redirectedFrom stays null when there was none.
function videosDestination(subfolder, globalDefault) {
  let redirectedFrom = null;
  if (subfolder && libraryLayouts.isTvFolder(subfolder)) {
    redirectedFrom = REDIRECTED_FROM_TV_FOLDER;
  } else if (!subfolder && libraryLayouts.hasTvFolders()) {
    redirectedFrom = REDIRECTED_FROM_MAIN_FOLDER;
  }
  if (!redirectedFrom) return { layout: LAYOUT_VIDEOS, subfolder, redirectedFrom: null };

  // A hand-edited config can leave the default folder empty or a TV folder.
  const fallback = globalDefault && !libraryLayouts.isTvFolder(globalDefault) ? globalDefault : null;
  return { layout: LAYOUT_VIDEOS, subfolder: fallback, redirectedFrom };
}

/**
 * @param {Object} inputs
 * @param {string|null} [inputs.hardOverride] - the download dialog's folder
 * @param {{sub_folder: string|null, enabled: boolean}|null} [inputs.channelRecord] - the owner's channels row, subscribed or not
 * @param {string|null} [inputs.softFallback] - the playlist's folder
 * @param {string|null} [inputs.globalDefault] - the resolved default folder, not a sentinel
 * @returns {{layout: 'tv', libraryFolder: string}
 *   | {layout: 'videos', subfolder: string|null, redirectedFrom: null|'tv-folder'|'main-folder'}}
 */
function resolveDestination({ hardOverride = null, channelRecord = null, softFallback = null, globalDefault = null } = {}) {
  if (hardOverride) {
    return videosDestination(resolveEffectiveSubfolder(hardOverride, globalDefault), globalDefault);
  }

  const libraryFolder = channelTvFolder(channelRecord);
  if (libraryFolder) return { layout: LAYOUT_TV, libraryFolder };

  // Only an enabled channel contributes its folder setting to a Videos answer.
  const subfolder = downloadSettingsResolver.resolveFinalSubfolder({
    hardOverride: null,
    channelRecord: channelRecord && channelRecord.enabled ? channelRecord : null,
    softFallback,
    globalDefault,
  });
  return videosDestination(subfolder, globalDefault);
}

/**
 * True exactly when resolveDestination answers layout 'tv'.
 * @returns {boolean}
 */
function savesAsEpisode({ hardOverride = null, channelRecord = null } = {}) {
  return !hardOverride && channelTvFolder(channelRecord) !== null;
}

/**
 * TV is video-only: a download-time MP3 type for a video that becomes an
 * episode is downgraded to video.
 * @returns {{audioFormat: string|null, downgraded: boolean}}
 */
function coerceAudioFormat({ audioFormat, hardOverride = null, ownerIsTvChannel }) {
  if (isMp3Format(audioFormat) && ownerIsTvChannel && !hardOverride) {
    return { audioFormat: null, downgraded: true };
  }
  return { audioFormat, downgraded: false };
}

module.exports = {
  resolveDestination,
  savesAsEpisode,
  coerceAudioFormat,
};
