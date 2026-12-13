/**
 * TV shows module - saving channels as TV shows
 *
 * - constants: layout names and the folder comparison key
 * - libraryLayouts: in-memory cache of which subfolders are TV folders
 * - folderChoice: synchronous rules for a submitted folder value
 * - mainFolder: what still uses the main folder
 * - episodeNaming: season folder, episode code and file names
 * - dateNumbering: date-based episode numbers
 * - showFolderNames: show folder name validation and sanitizing
 * - tvNfo: tvshow, season and episode NFO files
 * - showStore: stored channel shows (tv_shows)
 * - episodeAllocator: date-based episode assignment, stored per video
 * - episodeInfo: show and SxxEyy of downloaded videos
 * - channelFolders: a channel's TV folder, show directories, layout queries
 * - routing: where one downloaded video goes, and the MP3 rule
 * - episodePlacement: the post-processor's episode show, number, files and NFOs
 * - channelLayout: guard and apply a channel's folder change; its TV state for the UI
 * - folderVideos: the videos on record in a library folder, and counts per folder
 * - folderUsage: what uses each library folder, and what blocks deleting it
 * - folderDetail: one library folder in detail
 * - libraryFolders: the folder listing
 * - titleShowDrafts: validate and compile the title shows a save sends
 * - titleShowStore: stored title shows, their folders and download filters
 * - titlePlanner: a channel's title show episodes after a change, and what moves
 * - titlePreview: a plan shaped for the show editor's preview
 * - titleRowWriter: write a plan's definitions, episode rows and duplicates
 * - titleShowSaver: save a channel's title shows, or ask for the move review
 * - titleShowQueries: read-only title show counts, missing episodes and listing data
 * - titleShowService: title shows as the API sees them
 * - showPoster: a title show's own poster.jpg, built from an episode's thumbnail
 * - posterMarker: the JPEG comment that marks a poster.jpg as Youtarr's
 * - posterChoice: which known episode a show's poster is made from
 * - posterEpisodes: the episode rows a show poster is chosen from
 * - thumbnailFetch: a not-downloaded episode's thumbnail from YouTube
 *
 * Usage:
 *   const { libraryLayouts } = require('./tvShows');
 */

const constants = require('./constants');
const libraryLayouts = require('./libraryLayouts');
const folderChoice = require('./folderChoice');
const mainFolder = require('./mainFolder');
const episodeNaming = require('./episodeNaming');
const dateNumbering = require('./dateNumbering');
const showFolderNames = require('./showFolderNames');
const tvNfo = require('./tvNfo');
const showStore = require('./showStore');
const episodeAllocator = require('./episodeAllocator');
const episodeInfo = require('./episodeInfo');
const channelFolders = require('./channelFolders');
const routing = require('./routing');
const episodePlacement = require('./episodePlacement');
const channelLayout = require('./channelLayout');
const folderVideos = require('./folderVideos');
const folderUsage = require('./folderUsage');
const folderDetail = require('./folderDetail');
const libraryFolders = require('./libraryFolders');
const titleShowDrafts = require('./titleShowDrafts');
const titleShowStore = require('./titleShowStore');
const titlePlanner = require('./titlePlanner');
const titlePreview = require('./titlePreview');
const titleRowWriter = require('./titleRowWriter');
const titleShowSaver = require('./titleShowSaver');
const titleShowQueries = require('./titleShowQueries');
const titleShowService = require('./titleShowService');
const showPoster = require('./showPoster');
const posterMarker = require('./posterMarker');
const posterChoice = require('./posterChoice');
const posterEpisodes = require('./posterEpisodes');
const thumbnailFetch = require('./thumbnailFetch');

module.exports = {
  constants,
  libraryLayouts,
  folderChoice,
  mainFolder,
  episodeNaming,
  dateNumbering,
  showFolderNames,
  tvNfo,
  showStore,
  episodeAllocator,
  episodeInfo,
  channelFolders,
  routing,
  episodePlacement,
  channelLayout,
  folderVideos,
  folderUsage,
  folderDetail,
  libraryFolders,
  titleShowDrafts,
  titleShowStore,
  titlePlanner,
  titlePreview,
  titleRowWriter,
  titleShowSaver,
  titleShowQueries,
  titleShowService,
  showPoster,
  posterMarker,
  posterChoice,
  posterEpisodes,
  thumbnailFetch,
};
