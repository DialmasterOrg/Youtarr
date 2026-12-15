/**
 * The single running move of downloaded files, if any. While it runs,
 * download jobs are held, the file-touching scheduled tasks are refused, and
 * changes to the videos and channels it covers are refused with 409.
 *
 * Dependency-free (no models, no config) so jobModule, scheduledTaskManager
 * and the route layer can all consult it without import cycles. Every read is
 * a synchronous in-memory check.
 */

const { EventEmitter } = require('events');

const REORGANIZE_BLOCK_REASON = 'moving-downloads';
const REORGANIZE_RUNNING_CODE = 'REORGANIZE_RUNNING';
const DEFAULT_MESSAGE = 'Downloads are being moved. Try again when that finishes.';
const CHANNEL_MESSAGE = 'This channel\'s downloads are being moved. Try again when that finishes.';
const VIDEO_MESSAGE = 'This video is being moved. Try again when that finishes.';
const DEFAULT_LABEL = 'downloads';

function conflictError(message) {
  const err = new Error(message || DEFAULT_MESSAGE);
  err.status = 409;
  err.code = REORGANIZE_RUNNING_CODE;
  return err;
}

class ReorganizeLock extends EventEmitter {
  constructor() {
    super();
    this.active = null;
  }

  /**
   * Take the lock. Throws a 409 error when a move already holds it.
   * @param {Object} params
   * @param {string} params.label - What is being moved, for messages and logs
   * @param {string} [params.kind] - The kind of move (constants KINDS)
   * @returns {Object} The lock token, passed back to setScope and release
   */
  acquire({ label, kind } = {}) {
    if (this.active) throw conflictError();
    const token = {
      label: label || DEFAULT_LABEL,
      kind: kind || null,
      runId: null,
      everything: false,
      channelIds: new Set(),
      videoIds: new Set(),
      youtubeIds: new Set(),
      startedAt: new Date(),
    };
    this.active = token;
    return token;
  }

  /**
   * Record what the held lock covers once the move is planned.
   * @param {Object} token - acquire's result
   * @param {Object} scope
   * @param {number} [scope.runId]
   * @param {string} [scope.label]
   * @param {Iterable<string>} [scope.channelIds]
   * @param {Iterable<number>} [scope.videoIds] - Videos.id values
   * @param {Iterable<string>} [scope.youtubeIds]
   * @param {boolean} [scope.everything] - Cover every channel and video
   */
  setScope(token, { runId, label, channelIds = [], videoIds = [], youtubeIds = [], everything } = {}) {
    if (this.active !== token) return;
    if (runId !== undefined) token.runId = runId;
    if (label) token.label = label;
    if (everything !== undefined) token.everything = Boolean(everything);
    for (const id of channelIds) if (id) token.channelIds.add(id);
    for (const id of videoIds) if (id !== null && id !== undefined) token.videoIds.add(Number(id));
    for (const id of youtubeIds) if (id) token.youtubeIds.add(id);
  }

  release(token) {
    if (!this.active || this.active !== token) return;
    this.active = null;
    this.emit('released');
  }

  isActive() {
    return this.active !== null;
  }

  /** @returns {{runId: number|null, kind: string|null, label: string, startedAt: Date}|null} */
  getActive() {
    if (!this.active) return null;
    const { runId, kind, label, startedAt } = this.active;
    return { runId, kind, label, startedAt };
  }

  coversEverything() {
    return Boolean(this.active && this.active.everything);
  }

  coversChannel(channelId) {
    if (!this.active || !channelId) return false;
    return this.active.everything || this.active.channelIds.has(channelId);
  }

  /**
   * @param {Object} params
   * @param {Array<number|string>} [params.ids] - Videos.id values
   * @param {string[]} [params.youtubeIds]
   */
  coversAnyVideo({ ids = [], youtubeIds = [] } = {}) {
    if (!this.active) return false;
    if (this.active.everything) return ids.length > 0 || youtubeIds.length > 0;
    return ids.some((id) => this.active.videoIds.has(Number(id)))
      || youtubeIds.some((id) => this.active.youtubeIds.has(id));
  }

  /** Scheduled-task blocker shape, or null when nothing is running. */
  runBlocker() {
    if (!this.active) return null;
    return {
      reason: REORGANIZE_BLOCK_REASON,
      message: `Waiting for the move of ${this.active.label} to finish.`,
    };
  }

  assertInactive(message) {
    if (this.active) throw conflictError(message);
  }

  assertChannelFree(channelId, message) {
    if (this.coversChannel(channelId)) throw conflictError(message || CHANNEL_MESSAGE);
  }

  assertVideosFree(params, message) {
    if (this.coversAnyVideo(params)) throw conflictError(message || VIDEO_MESSAGE);
  }
}

const lock = new ReorganizeLock();

module.exports = lock;
module.exports.REORGANIZE_BLOCK_REASON = REORGANIZE_BLOCK_REASON;
module.exports.REORGANIZE_RUNNING_CODE = REORGANIZE_RUNNING_CODE;
module.exports.MOVING_MESSAGE = DEFAULT_MESSAGE;
module.exports.VIDEO_MESSAGE = VIDEO_MESSAGE;
module.exports.ReorganizeLock = ReorganizeLock;
