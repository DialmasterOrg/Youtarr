/**
 * Stored shows (tv_shows). A channel show is created once per channel and its
 * location (library folder + folder name) is pinned at creation, so a later
 * uploader rename or default-folder change never starts a second show folder.
 */

const { Op } = require('sequelize');
const TvShow = require('../../models/tvshow');
const { KIND_CHANNEL_SHOW, folderKey } = require('./constants');
const {
  SHOW_FOLDER_MAX_BYTES,
  showFolderNameProblem,
  sanitizeShowFolderName,
  folderNameKey,
} = require('./showFolderNames');

// Folder names to try in order: the name itself, then the name with the
// channel id (a second channel with the same name, or a name media servers
// treat specially), then the channel id alone.
function folderNameCandidates(baseName, channelId) {
  const suffix = ` (${channelId})`;
  const base = baseName.endsWith(suffix) ? baseName.slice(0, -suffix.length) : baseName;
  return [base, `${base}${suffix}`, channelId]
    .filter((name) => name && showFolderNameProblem(name) === null);
}

function isUniqueConstraintError(err) {
  return Boolean(err && err.name === 'SequelizeUniqueConstraintError');
}

async function firstFreeFolderName(candidates, write) {
  for (const folderName of candidates) {
    try {
      return await write(folderName);
    } catch (err) {
      if (!isUniqueConstraintError(err)) throw err;
    }
  }
  throw new Error(`No free show folder name among: ${candidates.join(', ')}`);
}

/**
 * The channel's active channel show, if it has one.
 * @param {string} channelId - YouTube channel id
 */
async function findChannelShow(channelId) {
  return TvShow.findOne({ where: { channel_id: channelId, kind: KIND_CHANNEL_SHOW, retired_at: null } });
}

// The channel's most recently retired channel show (a deleted TV folder
// retires the shows in it), if it has one.
async function findRetiredChannelShow(channelId) {
  return TvShow.findOne({
    where: { channel_id: channelId, kind: KIND_CHANNEL_SHOW, retired_at: { [Op.ne]: null } },
    order: [['retired_at', 'DESC'], ['id', 'DESC']],
  });
}

/**
 * Return the channel's channel show, creating it at libraryFolder when it
 * doesn't exist yet. A retired show of the channel is brought back there
 * instead of a second row, so its episodes keep their numbers.
 *
 * @param {Object} params
 * @param {string} params.channelId - YouTube channel id (also the show's external key)
 * @param {string} params.name - Show name (the channel title)
 * @param {string} params.folderName - Wanted folder name; sanitized here
 * @param {string} params.libraryFolder - '' for the main folder, else the subfolder name
 * @param {string|null} [params.previousVideosFolder] - The channel's sub_folder before it switched to TV
 */
async function createChannelShow({ channelId, name, folderName, libraryFolder, previousVideosFolder = null }) {
  const existing = await findChannelShow(channelId);
  if (existing) return existing;

  const retired = await findRetiredChannelShow(channelId);
  if (retired) {
    return firstFreeFolderName(folderNameCandidates(retired.folder_name, channelId), async (folder) => {
      await retired.update({
        retired_at: null,
        library_folder: libraryFolder || '',
        folder_name: folder,
        ...(previousVideosFolder ? { previous_videos_folder: previousVideosFolder } : {}),
      });
      return retired;
    });
  }

  const candidates = folderNameCandidates(sanitizeShowFolderName(folderName || name), channelId);
  return firstFreeFolderName(candidates, (folder) => TvShow.create({
    channel_id: channelId,
    kind: KIND_CHANNEL_SHOW,
    name: name || folder,
    folder_name: folder,
    library_folder: libraryFolder || '',
    external_key: channelId,
    previous_videos_folder: previousVideosFolder,
  }));
}

/**
 * Point a channel show at another library folder. Only for shows with no
 * files on disk: nothing is moved.
 */
async function relocateChannelShow(show, libraryFolder) {
  const candidates = folderNameCandidates(show.folder_name, show.channel_id);
  return firstFreeFolderName(candidates, async (folder) => {
    await show.update({ library_folder: libraryFolder || '', folder_name: folder });
    return show;
  });
}

// The first candidate no other show in the library folder uses (folder
// names compare like the location key's collation).
async function freeFolderName({ baseName, channelId, libraryFolder, ownId = null }) {
  const candidates = folderNameCandidates(baseName, channelId);
  const used = await TvShow.findAll({ where: { library_folder: libraryFolder || '' }, attributes: ['id', 'folder_name'] });
  const taken = new Set(used
    .filter((row) => row.id !== ownId)
    .map((row) => folderNameKey(libraryFolder, row.folder_name)));
  const choice = candidates.find((name) => !taken.has(folderNameKey(libraryFolder, name)));
  if (!choice) throw new Error(`No free show folder name among: ${candidates.join(', ')}`);
  return choice;
}

/**
 * What saving the channel to a TV folder does to its show, without writing:
 * keep the active show where it is, move it from another TV folder, bring a
 * retired show back, or create one. The names match what createChannelShow
 * and relocateChannelShow would write now.
 *
 * @param {Object} params
 * @param {Object} params.channel - channels row
 * @param {string} params.libraryFolder - The TV folder
 * @returns {Promise<{action: 'keep'|'move'|'revive'|'create', id: number|null, name: string,
 *   libraryFolder: string, folderName: string, from: {libraryFolder: string, folderName: string}|null}>}
 */
async function planChannelShow({ channel, libraryFolder }) {
  const channelId = channel.channel_id;
  const active = await findChannelShow(channelId);
  if (active && folderKey(active.library_folder) === folderKey(libraryFolder)) {
    return {
      action: 'keep', id: active.id, name: active.name,
      libraryFolder: active.library_folder || '', folderName: active.folder_name, from: null,
    };
  }
  if (active) {
    return {
      action: 'move', id: active.id, name: active.name, libraryFolder: libraryFolder || '',
      folderName: await freeFolderName({ baseName: active.folder_name, channelId, libraryFolder, ownId: active.id }),
      from: { libraryFolder: active.library_folder || '', folderName: active.folder_name },
    };
  }
  const retired = await findRetiredChannelShow(channelId);
  if (retired) {
    return {
      action: 'revive', id: retired.id, name: retired.name, libraryFolder: libraryFolder || '',
      folderName: await freeFolderName({ baseName: retired.folder_name, channelId, libraryFolder, ownId: retired.id }),
      from: null,
    };
  }
  // The same names channelLayout.applyChannelFolderChange passes to createChannelShow.
  const name = channel.title || channel.uploader || channel.folder_name;
  const wanted = channel.folder_name || channel.title || channel.uploader;
  const folderName = await freeFolderName({ baseName: sanitizeShowFolderName(wanted || name), channelId, libraryFolder });
  return { action: 'create', id: null, name: name || folderName, libraryFolder: libraryFolder || '', folderName, from: null };
}

/**
 * @param {Object} show - tv_shows row
 * @returns {{id: number, libraryFolder: string, folderName: string}}
 */
function toLocation(show) {
  return { id: show.id, libraryFolder: show.library_folder || '', folderName: show.folder_name };
}

module.exports = {
  SHOW_FOLDER_MAX_BYTES,
  showFolderNameProblem,
  sanitizeShowFolderName,
  folderNameKey,
  folderNameCandidates,
  firstFreeFolderName,
  findChannelShow,
  createChannelShow,
  relocateChannelShow,
  planChannelShow,
  toLocation
};
