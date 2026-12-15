/**
 * The videos on record in a library folder, read from their stored paths:
 * present rows only (removed: false). The main folder is ''.
 */

const path = require('path');
const { Op } = require('sequelize');
const Video = require('../../models/video');
const configModule = require('../configModule');
const { buildSubfolderSegment } = require('../filesystem/pathBuilder');
const { resolveLibraryFolder } = require('../filesystem/showFolderCleanup');
const { folderKey } = require('./constants');

const VIDEO_ATTRIBUTES = [
  'id', 'youtubeId', 'channel_id', 'youTubeChannelName', 'youTubeVideoName',
  'filePath', 'audioFilePath', 'last_downloaded_at',
];

const mediaPathOf = (video) => video.filePath || video.audioFilePath || null;

// Each video keeps its library root as spelled on disk: a channel set to
// `kids` downloads into __kids even when the registry row says Kids.
async function videosInFolder(name) {
  const base = configModule.directoryPath;
  const root = name ? path.join(base, buildSubfolderSegment(name)) : base;
  // DATA_PATH may end with a separator.
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  const rows = await Video.findAll({
    where: {
      removed: false,
      [Op.or]: [{ filePath: { [Op.startsWith]: prefix } }, { audioFilePath: { [Op.startsWith]: prefix } }],
    },
    attributes: VIDEO_ATTRIBUTES,
    raw: true,
  });
  const videos = [];
  for (const video of rows) {
    const located = resolveLibraryFolder(mediaPathOf(video), base);
    if (located && folderKey(located.libraryFolder) === folderKey(name)) {
      videos.push({ ...video, libraryRoot: located.libraryRoot });
    }
  }
  return videos;
}

// One scan of the videos table (no index on filePath), bucketed here.
async function countVideosByFolder() {
  const videos = await Video.findAll({ where: { removed: false }, attributes: ['filePath', 'audioFilePath'], raw: true });
  const counts = new Map();
  for (const video of videos) {
    const located = resolveLibraryFolder(mediaPathOf(video), configModule.directoryPath);
    if (!located) continue;
    const key = folderKey(located.libraryFolder);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

module.exports = { videosInFolder, countVideosByFolder };
