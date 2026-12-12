const { ROOT_SENTINEL } = require('../filesystem/constants');

const LAYOUT_VIDEOS = 'videos';
const LAYOUT_TV = 'tv';
const LAYOUTS = [LAYOUT_VIDEOS, LAYOUT_TV];

// Show kinds (tv_shows.kind).
const KIND_CHANNEL_SHOW = 'channel';
const KIND_TITLE_SHOW = 'title';

// episode_conflicts.kind
const CONFLICT_KIND_DUPLICATE = 'duplicate';
const CONFLICT_KIND_ERROR = 'classification_error';
const CONFLICT_KIND_RELEASED = 'released';

// video_classifications.status
const STATUS = Object.freeze({
  ASSIGNED: 'assigned',
  PENDING_NUMBER: 'pending_number',
  DUPLICATE: 'duplicate',
  UNSUPPORTED: 'unsupported',
  OPTED_OUT: 'opted_out',
  ERROR: 'error',
  // A video with a Videos row that left the title show show_id names: no number, in
  // no show yet. The row is kept because it can be all that makes the video
  // its channel's (a VEVO or Topic upload); the next move numbers it in the
  // channel's own show over this row.
  // Not CONFLICT_KIND_RELEASED: that 'released' is a former duplicate whose complete.list line awaits removal.
  RELEASED: 'released',
});

// video_classifications.source
const SOURCE = Object.freeze({
  DATE: 'date',
  TITLE: 'title',
  ORDER: 'order',
  MANUAL: 'manual',
  ADOPTED: 'adopted',
});

const MAX_SEASON = 199;
const MIN_YEAR_SEASON = 1928;
const MAX_YEAR_SEASON = 2500;
// Largest value a signed INTEGER column holds.
const MAX_EPISODE = 2147483647;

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
  KIND_TITLE_SHOW,
  CONFLICT_KIND_DUPLICATE,
  CONFLICT_KIND_ERROR,
  CONFLICT_KIND_RELEASED,
  STATUS,
  SOURCE,
  MAX_SEASON,
  MIN_YEAR_SEASON,
  MAX_YEAR_SEASON,
  MAX_EPISODE,
  MP3_AUDIO_FORMATS,
  isMp3Format,
  folderKey,
};
