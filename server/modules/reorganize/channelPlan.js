/**
 * Where each of a channel's downloaded videos belongs when the channel saves
 * to a given folder: an episode of its show in a TV shows folder, or
 * movie-style in its channel folder in a Videos folder. Reads the disk and the
 * database and writes nothing. The review shows this plan; a run computes it
 * again from the saved settings and moves its items.
 *
 * Numbering matches the post-processor's: a video keeps the number it holds
 * in the show; otherwise a file named by the Plex TV Series preset proposes
 * its code, and the rest are numbered by upload time.
 */

const path = require('path');
const { Op } = require('sequelize');
const Video = require('../../models/video');
const VideoClassification = require('../../models/videoclassification');
const configModule = require('../configModule');
const videoInfoStore = require('../videoInfoStore');
const downloadSettingsResolver = require('../download/downloadSettingsResolver');
const { GUARDED_COLUMNS } = require('../videoRowGuard');
const { buildChannelPath } = require('../filesystem/pathBuilder');
const { SEASON_FOLDER_PATTERN } = require('../filesystem/constants');
const { resolveLibraryFolder } = require('../filesystem/showFolderCleanup');
const { LAYOUT_TV, LAYOUT_VIDEOS, folderKey } = require('../tvShows/constants');
const libraryLayouts = require('../tvShows/libraryLayouts');
const showStore = require('../tvShows/showStore');
const routing = require('../tvShows/routing');
const { showDirectory } = require('../tvShows/channelFolders');
const { STATUS_ASSIGNED, SOURCE_ADOPTED } = require('../tvShows/episodeAllocator');
const { releaseTime, parseDateEpisodeCode, assignDateEpisodes } = require('../tvShows/dateNumbering');
const { buildEpisodeStem, episodeCode, episodeFileName, seasonFolderName } = require('../tvShows/episodeNaming');
const { renderMovieNames } = require('./movieNameRenderer');
const { DirectoryIndex, isInside, pathsInDownloads, destinationOf, statFile, planFiles } = require('./planFiles');
const { PROBLEM, FLAG } = require('./constants');

const VIDEO_ATTRIBUTES = [
  'id', 'youtubeId', 'channel_id', 'youTubeVideoName', 'youTubeChannelName', 'originalDate', 'removed',
  ...GUARDED_COLUMNS,
];

function compareIds(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * The channel's present videos, each once, when a stored path is inside the
 * downloads folder. A video has one owner: the channel its classification
 * names (a VEVO or Topic upload keeps the uploader's id on its row), else the
 * channel on its row.
 * @param {string} channelId
 * @returns {Promise<Array<Object>>} raw videos rows
 */
async function scopeOf(channelId) {
  const classified = await VideoClassification.findAll({ where: { channel_id: channelId }, attributes: ['youtube_id'] });
  const classifiedHere = new Set(classified.map((row) => row.youtube_id));
  const matches = [{ channel_id: channelId }];
  if (classifiedHere.size > 0) matches.push({ youtubeId: [...classifiedHere] });
  const rows = (await Video.findAll({ where: { removed: false, [Op.or]: matches }, attributes: VIDEO_ATTRIBUTES, raw: true }))
    .filter((row) => pathsInDownloads(row).length > 0);

  const unclassifiedHere = rows.filter((row) => !classifiedHere.has(row.youtubeId)).map((row) => row.youtubeId);
  if (unclassifiedHere.length === 0) return rows;
  const classifiedElsewhere = new Set((await VideoClassification.findAll({
    where: { youtube_id: unclassifiedHere },
    attributes: ['youtube_id'],
  })).map((row) => row.youtube_id));
  return rows.filter((row) => !classifiedElsewhere.has(row.youtubeId));
}

async function storedClassifications(videos) {
  if (videos.length === 0) return new Map();
  const rows = await VideoClassification.findAll({ where: { youtube_id: videos.map((video) => video.youtubeId) } });
  return new Map(rows.map((row) => [row.youtube_id, row]));
}

function isStoredIn(row, showId) {
  return Boolean(showId && row && row.show_id === showId && row.status === STATUS_ASSIGNED
    && row.season !== null && row.episode !== null && row.file_stem);
}

function addTaken(taken, season, episode) {
  if (!taken.has(season)) taken.set(season, new Set());
  taken.get(season).add(episode);
}

async function takenNumbers(showId, excludedIds) {
  const taken = new Map();
  if (!showId) return taken;
  const rows = await VideoClassification.findAll({ where: { show_id: showId }, attributes: ['youtube_id', 'season', 'episode'] });
  for (const row of rows) {
    if (excludedIds.has(row.youtube_id) || row.season === null || row.episode === null) continue;
    addTaken(taken, row.season, row.episode);
  }
  return taken;
}

function episodeTitleOf(info, video) {
  return String(info.fulltitle || info.title || video.youTubeVideoName || '').trim() || null;
}

/**
 * Episode numbers for the videos going to the channel's show.
 * @param {number|null} showId
 * @param {Array<{video: Object, info: Object}>} entries
 * @param {Map<string, Object>} stored - classification rows by YouTube id
 * @returns {Promise<{episodes: Map<string, Object>, flags: Map<string, string[]>, noDate: Set<string>}>}
 */
async function numberShow(showId, entries, stored) {
  const episodes = new Map();
  const flags = new Map();
  const noDate = new Set();
  const toNumber = [];

  for (const { video, info } of entries) {
    const row = stored.get(video.youtubeId);
    flags.set(video.youtubeId, []);
    if (isStoredIn(row, showId)) {
      episodes.set(video.youtubeId, {
        season: row.season,
        episode: row.episode,
        code: episodeCode({ season: row.season, episode: row.episode, dateNumbered: true }),
        episodeTitle: row.episode_title,
        fileStem: row.file_stem,
        source: row.source,
        timestampSource: row.timestamp_source,
        stored: true,
        preferred: null,
        info,
      });
      continue;
    }
    const adoptedCode = parseDateEpisodeCode(path.basename(pathsInDownloads(video)[0]));
    let numberingInfo = info;
    if (!adoptedCode && !releaseTime(info)) {
      if (!video.last_downloaded_at) {
        noDate.add(video.youtubeId);
        continue;
      }
      // Like the post-processor: no upload time, so the download time.
      numberingInfo = { ...info, timestamp: Math.floor(new Date(video.last_downloaded_at).getTime() / 1000) };
      flags.get(video.youtubeId).push(FLAG.DOWNLOAD_TIME);
    }
    toNumber.push({ youtubeId: video.youtubeId, info: numberingInfo, adoptedCode, title: episodeTitleOf(info, video) });
  }

  const taken = await takenNumbers(showId, new Set(toNumber.map((entry) => entry.youtubeId)));
  for (const kept of episodes.values()) addTaken(taken, kept.season, kept.episode);
  const { assigned } = assignDateEpisodes(toNumber, taken);
  const byId = new Map(toNumber.map((entry) => [entry.youtubeId, entry]));
  for (const result of assigned) {
    const entry = byId.get(result.youtubeId);
    const itemFlags = flags.get(result.youtubeId);
    const adopted = result.source === SOURCE_ADOPTED;
    if (adopted) itemFlags.push(FLAG.ADOPTED);
    const numbers = { season: result.season, episode: result.episode };
    episodes.set(result.youtubeId, {
      ...numbers,
      code: episodeCode({ ...numbers, dateNumbered: true }),
      episodeTitle: entry.title,
      fileStem: buildEpisodeStem({ ...numbers, dateNumbered: true, videoTitle: entry.title, youtubeId: result.youtubeId }),
      source: result.source,
      timestampSource: itemFlags.includes(FLAG.DOWNLOAD_TIME) ? null : result.timestampSource,
      stored: false,
      preferred: adopted ? entry.adoptedCode : null,
      info: entry.info,
    });
  }
  return { episodes, flags, noDate };
}

// The library folder and layout a new download of the channel would get with
// this sub_folder (an unsubscribed channel's videos still follow its own folder).
function folderOf(subFolder) {
  const destination = routing.resolveDestination({
    channelRecord: { sub_folder: subFolder, enabled: true },
    globalDefault: configModule.getDefaultSubfolder(),
  });
  if (destination.layout === LAYOUT_TV) return { layout: LAYOUT_TV, libraryFolder: destination.libraryFolder };
  return { layout: LAYOUT_VIDEOS, libraryFolder: destination.subfolder || '' };
}

function currentFolderOf(video) {
  const located = resolveLibraryFolder(pathsInDownloads(video)[0], configModule.directoryPath);
  const libraryFolder = located ? located.libraryFolder : '';
  return { libraryFolder, layout: libraryLayouts.layoutOf(libraryFolder) };
}

function problemOf(video, problem, detail = null) {
  return { videoId: video.id, youtubeId: video.youtubeId, title: video.youTubeVideoName, problem, detail };
}

/**
 * Plan one video's files into destDir under stem and add its item, or the
 * problem that keeps it from moving.
 * @param {Object} state - The plan being built
 * @param {Object} params
 * @param {Object} params.video - The row as judged
 * @param {Object} [params.actual] - The row as stored, when judged elsewhere
 * @param {boolean} [params.resume] - Its destination is fixed (a stored number or a rendered
 *   name), so a media file already there finishes an interrupted move
 */
async function placeVideo(state, {
  video, actual = video, onDisk, layout, destDir, stem, episode = null, flags = [], resume = false,
}) {
  if (!isInside(configModule.directoryPath, destDir)) {
    state.problems.push(problemOf(actual, PROBLEM.UNSAFE_NAME));
    return;
  }
  const planned = await planFiles(video, destDir, stem, state.index, { onDisk, resume });
  if (planned.missing) {
    state.problems.push(problemOf(actual, PROBLEM.MISSING));
    return;
  }
  if (planned.repeated) {
    for (const target of planned.repeated) state.problems.push(problemOf(actual, PROBLEM.COLLISION, target));
    return;
  }
  const current = currentFolderOf(actual);
  const itemFlags = [...flags];
  if (planned.resumed) {
    itemFlags.push(FLAG.RESUMED);
  } else if (folderKey(current.libraryFolder) !== folderKey(state.from.libraryFolder)) {
    itemFlags.push(FLAG.OTHER_FOLDER);
  }
  if (layout === LAYOUT_TV && current.layout !== LAYOUT_TV
    && planned.files.some((file) => video.audioFilePath && file.from === video.audioFilePath)) {
    itemFlags.push(FLAG.AUDIO_TO_TV);
  }
  for (const collision of planned.collisions) state.problems.push(problemOf(actual, PROBLEM.COLLISION, collision));
  state.items.push({
    videoId: video.id,
    youtubeId: video.youtubeId,
    title: video.youTubeVideoName,
    layout,
    files: planned.files,
    nfoSources: planned.nfoSources,
    sourceDirs: planned.sourceDirs,
    oldVideoPath: video.filePath || null,
    newVideoPath: planned.newVideoPath,
    oldAudioPath: video.audioFilePath || null,
    newAudioPath: planned.newAudioPath,
    fromLayout: current.layout,
    episode,
    flags: itemFlags,
  });
}

function isInPlaceEpisode(filePath, showDir, fileStem) {
  const seasonDir = path.dirname(filePath);
  return path.dirname(seasonDir) === showDir && SEASON_FOLDER_PATTERN.test(path.basename(seasonDir))
    && path.basename(filePath).startsWith(fileStem);
}

// Maps a directory, or a path under it, to the same place under another.
function rebaser(fromDir, toDir) {
  return (filePath) => (filePath && (filePath === fromDir || isInside(fromDir, filePath))
    ? path.join(toDir, path.relative(fromDir, filePath))
    : filePath);
}

async function planToTv(state, videos) {
  const { show } = state;
  const showDir = showDirectory({ library_folder: show.libraryFolder, folder_name: show.folderName });
  let toNewShowDir = null;
  let toPresentShowDir = null;
  const presentDir = show.action === 'move'
    ? showDirectory({ library_folder: show.from.libraryFolder, folder_name: show.from.folderName })
    : null;
  // Only a show folder on disk moves: a channel back in Videos keeps its show
  // row but not the folder.
  const presentStat = presentDir ? await statFile(presentDir) : null;
  if (presentStat && presentStat.isDirectory()) {
    state.showFolderMove = { from: presentDir, to: showDir, videos: 0 };
    toNewShowDir = rebaser(presentDir, showDir);
    toPresentShowDir = rebaser(showDir, presentDir);
  }

  const stored = await storedClassifications(videos);
  const pending = [];
  for (const actual of videos) {
    let video = actual;
    let onDisk;
    // The show folder moves as it is, so a video in it is judged where it will be.
    if (state.showFolderMove && isInside(state.showFolderMove.from, pathsInDownloads(actual)[0])) {
      state.showFolderMove.videos += 1;
      video = { ...actual, filePath: toNewShowDir(actual.filePath), audioFilePath: toNewShowDir(actual.audioFilePath) };
      onDisk = toPresentShowDir;
    }
    const row = stored.get(video.youtubeId);
    if (isStoredIn(row, show.id) && isInPlaceEpisode(pathsInDownloads(video)[0], showDir, row.file_stem)) {
      if (!onDisk) state.unchanged += 1;
      continue;
    }
    pending.push({ video, actual, onDisk, info: await videoInfoStore.readInfoOrFallback(actual) });
  }

  const numbered = await numberShow(show.id, pending, stored);
  for (const { video, actual, onDisk } of pending) {
    if (numbered.noDate.has(video.youtubeId)) {
      state.problems.push(problemOf(actual, PROBLEM.NO_DATE));
      continue;
    }
    const episode = numbered.episodes.get(video.youtubeId);
    await placeVideo(state, {
      video,
      actual,
      onDisk,
      layout: LAYOUT_TV,
      destDir: path.join(showDir, seasonFolderName(episode.season)),
      stem: episode.fileStem,
      episode,
      flags: numbered.flags.get(video.youtubeId),
      // The mover stores the number before any file moves, so only a numbered video can be half moved.
      resume: episode.stored,
    });
  }
}

async function planToVideos(state, videos, channel) {
  const baseDir = configModule.directoryPath;
  const flat = downloadSettingsResolver.resolveSkipVideoFolder({ channel, config: configModule.getConfig() || {} });
  const channelDirFor = (channelFolder) => {
    let dir;
    try {
      dir = buildChannelPath(baseDir, state.to.libraryFolder || null, channelFolder);
    } catch (err) {
      // buildChannelPath refuses a path that leaves the downloads folder.
      return null;
    }
    return isInside(baseDir, dir) ? dir : null;
  };
  // folder_name is yt-dlp's sanitized name. A channel row without one gets each
  // video's rendered channel folder, never the raw uploader, which can hold path separators.
  const namedDir = channel.folder_name ? channelDirFor(channel.folder_name) : null;

  // A file anywhere under the channel folder is in place and never renamed there.
  const toRender = [];
  for (const video of videos) {
    if (channel.folder_name && !namedDir) {
      state.problems.push(problemOf(video, PROBLEM.UNSAFE_NAME));
    } else if (namedDir && isInside(namedDir, pathsInDownloads(video)[0])) {
      state.unchanged += 1;
    } else {
      toRender.push({ video, info: await videoInfoStore.readInfoOrFallback(video) });
    }
  }
  if (toRender.length === 0) return;

  const names = await renderMovieNames(toRender.map(({ video, info }) => ({ youtubeId: video.youtubeId, info })));
  for (const { video } of toRender) {
    const rendered = names.get(video.youtubeId);
    if (!rendered) {
      state.problems.push(problemOf(video, PROBLEM.NO_NAME));
      continue;
    }
    const channelDir = namedDir || channelDirFor(rendered.channelFolder);
    if (!channelDir) {
      state.problems.push(problemOf(video, PROBLEM.UNSAFE_NAME));
      continue;
    }
    if (!namedDir && isInside(channelDir, pathsInDownloads(video)[0])) {
      state.unchanged += 1;
      continue;
    }
    await placeVideo(state, {
      video,
      layout: LAYOUT_VIDEOS,
      destDir: flat ? channelDir : path.join(channelDir, rendered.videoFolder),
      stem: rendered.stem,
      resume: true,
    });
  }
}

/**
 * Plan where each of the channel's videos goes when it saves to subFolder.
 *
 * @param {Object} params
 * @param {Object} params.channel - channels row; its sub_folder is where it saves today
 * @param {string|null} params.subFolder - The sub_folder value to plan for
 * @returns {Promise<Object>} ChannelPlan
 */
async function planChannel({ channel, subFolder }) {
  const from = folderOf(channel.sub_folder);
  const to = folderOf(subFolder);
  const videos = await scopeOf(channel.channel_id);
  const show = to.layout === LAYOUT_TV
    ? await showStore.planChannelShow({ channel, libraryFolder: to.libraryFolder })
    : null;
  const state = { from, to, show, showFolderMove: null, items: [], problems: [], unchanged: 0, index: new DirectoryIndex() };
  if (to.layout === LAYOUT_TV) {
    await planToTv(state, videos);
  } else {
    await planToVideos(state, videos, channel);
  }

  const items = state.items.sort((a, b) => compareIds(a.youtubeId, b.youtubeId));
  const flagged = (flag) => items.filter((item) => item.flags.includes(flag)).length;
  return {
    channelId: channel.channel_id,
    channelName: channel.title || channel.uploader || channel.folder_name || channel.channel_id,
    from,
    to,
    show,
    showFolderMove: state.showFolderMove,
    items,
    problems: state.problems,
    unchanged: state.unchanged,
    totals: {
      videos: videos.length,
      toTv: items.filter((item) => item.layout === LAYOUT_TV).length,
      toVideos: items.filter((item) => item.layout === LAYOUT_VIDEOS).length,
      otherFolders: flagged(FLAG.OTHER_FOLDER),
      adopted: flagged(FLAG.ADOPTED),
      downloadTime: flagged(FLAG.DOWNLOAD_TIME),
      audioToTv: flagged(FLAG.AUDIO_TO_TV),
    },
  };
}

/**
 * The item with its files sent to the number the allocator actually stored,
 * which can differ from the planned one when another video took it first.
 *
 * @param {Object} item - An episode item of planChannel
 * @param {{season: number, episode: number, episodeTitle: string|null, fileStem: string}} assignment
 * @param {string} showDir
 * @returns {Object} item
 */
function retarget(item, assignment, showDir) {
  const seasonDir = path.join(showDir, seasonFolderName(assignment.season));
  const files = item.files.map(({ from }) => ({
    from,
    to: path.join(seasonDir, episodeFileName(path.basename(from), item.youtubeId, assignment.fileStem)),
  }));
  return {
    ...item,
    files,
    newVideoPath: destinationOf(files, item.oldVideoPath),
    newAudioPath: destinationOf(files, item.oldAudioPath),
    episode: {
      ...item.episode,
      season: assignment.season,
      episode: assignment.episode,
      code: episodeCode({ season: assignment.season, episode: assignment.episode, dateNumbered: true }),
      episodeTitle: assignment.episodeTitle,
      fileStem: assignment.fileStem,
      stored: true,
    },
  };
}

module.exports = {
  scopeOf,
  planChannel,
  retarget,
};
