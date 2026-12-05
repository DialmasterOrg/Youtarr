const KIND_CHANNEL = 'channel';
const KIND_MAIN_FOLDER = 'mainFolder';
const KINDS = Object.freeze([KIND_CHANNEL, KIND_MAIN_FOLDER]);

const RUN_STATUS = Object.freeze({
  RUNNING: 'running',
  COMPLETED: 'completed',
  PARTIAL: 'partial',
  FAILED: 'failed',
});

// Why a video cannot move.
const PROBLEM = Object.freeze({
  MISSING: 'missing',
  COLLISION: 'collision',
  NO_NAME: 'no-name',
  NO_DATE: 'no-date',
  UNSAFE_NAME: 'unsafe-name',
});

// Notes on a video that moves.
const FLAG = Object.freeze({
  ADOPTED: 'adopted',
  DOWNLOAD_TIME: 'download-time',
  AUDIO_TO_TV: 'audio-to-tv',
  OTHER_FOLDER: 'other-folder',
  // A move that stopped half way: its media file is already at the destination.
  RESUMED: 'resumed',
});

const PREVIEW_ITEM_LIMIT = 200;
const MAX_STORED_FAILURES = 50;
const PROGRESS_MESSAGE_TYPE = 'reorganizeProgress';
const REORGANIZE_REQUIRED_CODE = 'REORGANIZE_REQUIRED';

module.exports = Object.freeze({
  KIND_CHANNEL,
  KIND_MAIN_FOLDER,
  KINDS,
  RUN_STATUS,
  PROBLEM,
  FLAG,
  PREVIEW_ITEM_LIMIT,
  MAX_STORED_FAILURES,
  PROGRESS_MESSAGE_TYPE,
  REORGANIZE_REQUIRED_CODE,
});
