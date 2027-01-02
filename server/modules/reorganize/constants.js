const KIND_CHANNEL = 'channel';
const KIND_MAIN_FOLDER = 'mainFolder';
const KIND_TITLE_SHOWS = 'titleShows';
const KINDS = Object.freeze([KIND_CHANNEL, KIND_MAIN_FOLDER, KIND_TITLE_SHOWS]);
// Kinds scoped by a channel: a title show edit is a channel run with another save step.
const CHANNEL_KINDS = Object.freeze([KIND_CHANNEL, KIND_TITLE_SHOWS]);

const RUN_STATUS = Object.freeze({
  RUNNING: 'running',
  COMPLETED: 'completed',
  PARTIAL: 'partial',
  FAILED: 'failed',
});

// Why a video cannot move.
const PROBLEM = Object.freeze({
  // None of its files is there.
  MISSING: 'missing',
  // One of its files is not where its row says, another is there.
  INCOMPLETE: 'incomplete',
  // Its folder is there but cannot be listed.
  UNREADABLE: 'unreadable',
  COLLISION: 'collision',
  NO_NAME: 'no-name',
  NO_DATE: 'no-date',
  UNSAFE_NAME: 'unsafe-name',
});

// The reason a run lists for a video its plan cannot move. Like the mover's
// reasons they name no path. None for MISSING: a run leaves such a video out.
const PROBLEM_REASONS = Object.freeze({
  [PROBLEM.INCOMPLETE]: 'Youtarr could not find all of its files.',
  [PROBLEM.UNREADABLE]: 'Youtarr could not read its folder.',
  [PROBLEM.COLLISION]: 'Another file is already at its new place.',
  [PROBLEM.NO_NAME]: 'Youtarr could not work out its file name.',
  [PROBLEM.NO_DATE]: 'It has no upload or download date to number it by.',
  [PROBLEM.UNSAFE_NAME]: 'Its name would leave the downloads folder.',
});

// Notes on a video that moves.
const FLAG = Object.freeze({
  ADOPTED: 'adopted',
  DOWNLOAD_TIME: 'download-time',
  AUDIO_TO_TV: 'audio-to-tv',
  OTHER_FOLDER: 'other-folder',
  // A move that stopped half way: its media file is already at the destination.
  RESUMED: 'resumed',
  // Into one of the channel's title shows.
  TO_SHOW: 'to-show',
  // A date episode numbered from its upload day only (no upload time).
  UPLOAD_DATE_ONLY: 'upload-date-only',
  // Its title episode is held by another video: kept in the channel's own show.
  DUPLICATE: 'duplicate',
});

const PREVIEW_ITEM_LIMIT = 200;
const MAX_STORED_FAILURES = 50;
const PROGRESS_MESSAGE_TYPE = 'reorganizeProgress';
const REORGANIZE_REQUIRED_CODE = 'REORGANIZE_REQUIRED';
// A moving video's row changed since the plan (the mover and titlePending).
const ROW_CHANGED_MESSAGE = 'The video changed while its files were moving; the next rescan corrects its path.';

module.exports = Object.freeze({
  KIND_CHANNEL,
  KIND_MAIN_FOLDER,
  KIND_TITLE_SHOWS,
  KINDS,
  CHANNEL_KINDS,
  RUN_STATUS,
  PROBLEM,
  PROBLEM_REASONS,
  FLAG,
  PREVIEW_ITEM_LIMIT,
  MAX_STORED_FAILURES,
  PROGRESS_MESSAGE_TYPE,
  REORGANIZE_REQUIRED_CODE,
  ROW_CHANGED_MESSAGE,
});
