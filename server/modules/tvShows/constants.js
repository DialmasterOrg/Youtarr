const { ROOT_SENTINEL } = require('../filesystem/constants');

const LAYOUT_VIDEOS = 'videos';
const LAYOUT_TV = 'tv';
const LAYOUTS = [LAYOUT_VIDEOS, LAYOUT_TV];

const KIND_CHANNEL_SHOW = 'channel';

const MP3_AUDIO_FORMATS = new Set(['mp3_only', 'video_mp3']);

function isMp3Format(audioFormat) {
  return MP3_AUDIO_FORMATS.has(audioFormat);
}

/**
 * Comparison key for a library folder name ('' = main folder). Folder names
 * compare ignoring case and diacritics, like the subfolders registry's collation.
 */
function folderKey(name) {
  if (!name || name === ROOT_SENTINEL) return '';
  return String(name)
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

module.exports = {
  LAYOUT_VIDEOS,
  LAYOUT_TV,
  LAYOUTS,
  KIND_CHANNEL_SHOW,
  MP3_AUDIO_FORMATS,
  isMp3Format,
  folderKey,
};
