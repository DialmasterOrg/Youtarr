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
};
