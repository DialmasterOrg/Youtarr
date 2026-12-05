/**
 * The post-processor's TV branch: where an episode of a channel show goes and
 * under which name. Routing has already decided that the video is an episode.
 *
 *   <TV folder>/<show folder>/Season NN/<stem>.<ext>
 *
 * Files sit directly in the season folder (no per-video folders), renamed to
 * the episode stem, so their sidecars (.jpg, .<lang>.srt, .nfo) follow it.
 */

const fs = require('fs');
const path = require('path');
const VideoClassification = require('../../models/videoclassification');
const TvShow = require('../../models/tvshow');
const logger = require('../../logger');
const { isFileForVideo, replaceFileWithRetries, moveFileNoClobber, pathExists, ensureDirWithRetries } = require('../filesystem');
const showStore = require('./showStore');
const { assignDateEpisode, STATUS_ASSIGNED } = require('./episodeAllocator');
const { seasonFolderName, episodeFileName } = require('./episodeNaming');
const { showDirectory } = require('./channelFolders');
const { dateFromEpisodeCode, buildEpisodeNfo, writeTvShowNfoIfChanged, ID_TYPE_YOUTUBE } = require('./tvNfo');

const MOVE_RETRY_OPTIONS = { retries: 5, delayMs: 500 };

/**
 * Find or create the channel's show and number the episode. Throws on any
 * failure: an episode must never land as a regular video in a TV folder.
 *
 * @param {Object} params
 * @param {string} params.youtubeId
 * @param {Object} params.info - yt-dlp info dict
 * @param {string} params.channelId - YouTube id of the channel that owns the video
 * @param {Object} params.channelRecord - The owner's channels row
 * @param {string} params.libraryFolder - The TV folder routing chose
 * @param {string} params.uploaderFolderName - Channel folder name yt-dlp wrote in temp
 * @returns {Promise<{show: Object, assignment: Object, showDir: string, seasonDir: string, stem: string}>}
 */
async function planEpisode({ youtubeId, info, channelId, channelRecord, libraryFolder, uploaderFolderName }) {
  // The temp folder is the uploader's, which for a VEVO or Topic upload is not the owner.
  const folderName = (channelRecord && (channelRecord.folder_name || channelRecord.title || channelRecord.uploader))
    || uploaderFolderName;
  let show = await showStore.findChannelShow(channelId);
  if (!show) {
    show = await showStore.createChannelShow({
      channelId,
      name: (channelRecord && (channelRecord.title || channelRecord.uploader)) || folderName,
      folderName,
      libraryFolder,
    });
  } else if (show.library_folder !== libraryFolder) {
    // A channel with downloads cannot change folders, so this show holds no
    // files: it follows the channel.
    show = await showStore.relocateChannelShow(show, libraryFolder);
  }

  const assignment = await assignDateEpisode({ show, youtubeId, channelId, info });
  const showDir = showDirectory(show);
  return {
    show,
    assignment,
    showDir,
    seasonDir: path.join(showDir, seasonFolderName(assignment.season)),
    stem: assignment.fileStem,
  };
}

// Best effort: a file that cannot go back stays in the season folder, and the
// original failure is still the one reported.
async function moveBack(placed, youtubeId) {
  for (const { from, to } of placed) {
    try {
      await moveFileNoClobber(to, from, MOVE_RETRY_OPTIONS);
    } catch (err) {
      logger.warn({ err, youtubeId, file: to, sourceFile: from }, '[Post-Process] Could not move an episode file back after a failed move');
    }
  }
  if (placed.length > 0) {
    logger.warn({ youtubeId, count: placed.length }, '[Post-Process] Moved episode files back to the download folder after a failed move');
  }
}

/**
 * Move a video's files from sourceDir into seasonDir under the episode stem.
 * A file of the same name is replaced through a staging file, so the earlier
 * copy survives a transfer that fails. Only after every move succeeds are the
 * video's other files in the season folder removed: a re-download in another
 * container (.webm) would otherwise become a second version of the episode on
 * Plex and Jellyfin 12. With no file of the video in sourceDir it throws and
 * removes nothing: nothing would replace the earlier files. When a move fails,
 * the files this call placed at a name that was free are moved back to
 * sourceDir (a file that replaced an earlier copy stays) and the error is
 * rethrown.
 *
 * @returns {Promise<string[]>} The moved files' new names
 */
async function moveEpisodeFiles({ sourceDir, youtubeId, seasonDir, stem }) {
  const sources = (await fs.promises.readdir(sourceDir)).filter((file) => isFileForVideo(file, youtubeId));
  if (sources.length === 0) {
    throw new Error(`No files of video ${youtubeId} were found in ${sourceDir}`);
  }
  await ensureDirWithRetries(seasonDir, MOVE_RETRY_OPTIONS);

  const moved = [];
  // Files that went to a name nothing held before: the only ones a failure puts back.
  const placedNew = [];
  try {
    for (const file of sources) {
      const target = episodeFileName(file, youtubeId, stem);
      const targetPath = path.join(seasonDir, target);
      const isNew = !(await pathExists(targetPath));
      await replaceFileWithRetries(path.join(sourceDir, file), targetPath, MOVE_RETRY_OPTIONS);
      moved.push(target);
      if (isNew) placedNew.push({ from: path.join(sourceDir, file), to: targetPath });
    }
  } catch (err) {
    await moveBack(placedNew, youtubeId);
    throw err;
  }

  const movedNames = new Set(moved);
  const leftovers = (await fs.promises.readdir(seasonDir))
    .filter((file) => isFileForVideo(file, youtubeId) && !movedNames.has(file));
  for (const name of leftovers) {
    logger.info({ file: name, seasonDir }, '[Post-Process] Removing an earlier file of this episode');
    await fs.promises.rm(path.join(seasonDir, name), { force: true });
  }
  return moved;
}

/**
 * Air date of a show's earliest numbered episode (tvshow.nfo <premiered>).
 * Date-numbered episode codes sort chronologically.
 */
async function earliestEpisodeDate(showId) {
  const first = await VideoClassification.findOne({
    where: { show_id: showId, status: STATUS_ASSIGNED },
    order: [['season', 'ASC'], ['episode', 'ASC']],
    attributes: ['season', 'episode'],
  });
  return first ? dateFromEpisodeCode(first.season, first.episode) : null;
}

/**
 * Write the episode's <stem>.nfo and refresh the show's tvshow.nfo. Run after
 * the episode's files are in place, so premiered counts this episode.
 *
 * @param {Object} params
 * @param {Object} params.placement - planEpisode's result
 * @param {Object} params.info - yt-dlp info dict (with normalized_rating applied)
 * @param {string|null} [params.showPlot] - Show description (the channel description)
 */
async function writeEpisodeMetadata({ placement, info, showPlot = null }) {
  const { show, assignment, showDir, seasonDir, stem } = placement;
  const episodeXml = buildEpisodeNfo({
    info,
    showTitle: show.name,
    season: assignment.season,
    episode: assignment.episode,
    episodeTitle: assignment.episodeTitle,
  });
  await fs.promises.writeFile(path.join(seasonDir, `${stem}.nfo`), episodeXml, 'utf8');
  await writeTvShowNfoIfChanged(showDir, {
    title: show.name,
    plot: showPlot,
    premiered: await earliestEpisodeDate(show.id),
    externalKey: show.external_key,
    idType: ID_TYPE_YOUTUBE,
  });
}

/**
 * Rewrite the episode NFO of an already placed episode (a rating change), so a
 * movie-style NFO never replaces it. Only a file named as the stored episode
 * counts: a channel that went back to Videos keeps its classification.
 *
 * @param {Object} params
 * @param {string} params.youtubeId
 * @param {string} params.mediaPath - The episode's video or audio file
 * @param {Object} params.info - yt-dlp info dict (with normalized_rating applied)
 * @returns {Promise<boolean>} True when the episode NFO was written
 */
async function rewriteEpisodeNfo({ youtubeId, mediaPath, info }) {
  const row = await VideoClassification.findOne({ where: { youtube_id: youtubeId, status: STATUS_ASSIGNED } });
  if (!row || row.season === null || row.episode === null || !row.file_stem) return false;
  if (!path.basename(mediaPath).startsWith(row.file_stem)) return false;

  const show = await TvShow.findByPk(row.show_id);
  const episodeXml = buildEpisodeNfo({
    info,
    showTitle: show ? show.name : null,
    season: row.season,
    episode: row.episode,
    episodeTitle: row.episode_title,
  });
  await fs.promises.writeFile(path.join(path.dirname(mediaPath), `${row.file_stem}.nfo`), episodeXml, 'utf8');
  return true;
}

module.exports = {
  planEpisode,
  moveEpisodeFiles,
  earliestEpisodeDate,
  writeEpisodeMetadata,
  rewriteEpisodeNfo
};
