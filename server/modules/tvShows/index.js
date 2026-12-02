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

module.exports = {
  constants,
  libraryLayouts,
  folderChoice,
  mainFolder,
  episodeNaming,
  dateNumbering,
  showFolderNames,
  tvNfo,
};
