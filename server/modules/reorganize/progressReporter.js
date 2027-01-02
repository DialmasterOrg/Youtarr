/**
 * Stores a move's counts on its row and broadcasts them as
 * `reorganizeProgress`: at most once a second, at least every 5 seconds
 * while it runs, and once at the end. Neither a failed write nor a failed
 * broadcast stops the move.
 */

const messageEmitter = require('../messageEmitter');
const logger = require('../../logger');
const runStore = require('./runStore');
const { RUN_STATUS, PROGRESS_MESSAGE_TYPE } = require('./constants');

const PROGRESS_MIN_INTERVAL_MS = 1000;
const PROGRESS_HEARTBEAT_MS = 5000;

class ProgressReporter {
  /**
   * @param {Object} run - reorganize_runs row
   * @param {{kind: string, scope: string, label: string}} job - What the run moves
   * @param {number} base - Videos or folders moved before a restart; added to total and moved
   */
  constructor(run, job, base) {
    this.run = run;
    this.job = job;
    this.base = base;
    this.counts = { total: run.total || 0, moved: run.moved || 0, failed: run.failed || 0 };
    this.status = RUN_STATUS.RUNNING;
    this.lastEmitAt = 0;
    this.timer = null;
  }

  start() {
    this.emit();
    this.timer = setInterval(() => this.emit(), PROGRESS_HEARTBEAT_MS);
    if (typeof this.timer.unref === 'function') this.timer.unref();
  }

  /** @param {{total: number, moved: number, failed: number}} counts - This run's own counts */
  async update({ total, moved, failed }) {
    this.counts = { total: this.base + total, moved: this.base + moved, failed };
    try {
      await runStore.updateProgress(this.run, this.counts);
    } catch (err) {
      logger.warn({ err, runId: this.run.id }, 'Could not record the progress of a move');
    }
    if (Date.now() - this.lastEmitAt >= PROGRESS_MIN_INTERVAL_MS) this.emit();
  }

  /**
   * @param {string} status - RUN_STATUS the run ended with
   * @param {{total: number, moved: number, failed: number}} counts - Its final counts
   */
  stop(status, counts) {
    clearInterval(this.timer);
    this.status = status;
    this.counts = counts;
    this.emit();
  }

  emit() {
    this.lastEmitAt = Date.now();
    const { run, job, status, counts } = this;
    try {
      messageEmitter.emitMessage('broadcast', null, 'reorganize', PROGRESS_MESSAGE_TYPE, {
        runId: run.id, kind: job.kind, scope: job.scope, label: job.label, status, ...counts,
      });
    } catch (err) {
      logger.debug({ err, runId: run.id }, 'Could not broadcast the progress of a move');
    }
  }
}

module.exports = { ProgressReporter };
