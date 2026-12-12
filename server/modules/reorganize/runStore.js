/**
 * The record of each move (reorganize_runs): one row per run, with its
 * counts, a capped list of the videos or folders that did not move and why,
 * and a JSON detail (what a run needs to retry or resume, and what the
 * result view shows).
 */

const { Op } = require('sequelize');
const ReorganizeRun = require('../../models/reorganizerun');
const { KIND_MAIN_FOLDER, RUN_STATUS, MAX_STORED_FAILURES } = require('./constants');

const MAIN_FOLDER_LABEL = 'the main folder';
const COUNT_FIELDS = ['total', 'moved', 'failed'];

function parseJson(text, fallback) {
  if (text === null || text === undefined || text === '') return fallback;
  if (typeof text !== 'string') return text;
  try {
    return JSON.parse(text);
  } catch (err) {
    return fallback;
  }
}

/** A run's detail as an object ({} when none is stored). */
function detailOf(run) {
  const detail = parseJson(run && run.detail, {});
  return detail && typeof detail === 'object' && !Array.isArray(detail) ? detail : {};
}

/**
 * @param {Object} params
 * @param {string} params.kind - constants KINDS
 * @param {string} [params.scope] - A channel's YouTube id; '' for a main folder move
 * @param {Object} [params.detail]
 * @param {number} [params.total]
 * @returns {Promise<Object>} The new running row
 */
async function createRun({ kind, scope = '', detail = {}, total = 0 }) {
  return ReorganizeRun.create({
    kind,
    scope: scope || '',
    detail: JSON.stringify(detail || {}),
    status: RUN_STATUS.RUNNING,
    total,
    moved: 0,
    failed: 0,
    failures: null,
    error: null,
    started_at: new Date(),
    finished_at: null,
  });
}

/** Write the counts given (any of total, moved, failed). */
async function updateProgress(run, counts = {}) {
  const patch = {};
  for (const field of COUNT_FIELDS) {
    if (Number.isInteger(counts[field])) patch[field] = counts[field];
  }
  if (Object.keys(patch).length === 0) return run;
  return run.update(patch);
}

/** Add to a run's detail; what it held stays unless the patch replaces it. */
async function mergeDetail(run, patch) {
  const detail = { ...detailOf(run), ...patch };
  await run.update({ detail: JSON.stringify(detail) });
  return detail;
}

/**
 * Close a run. At most MAX_STORED_FAILURES failures are stored; how many more
 * there were is kept in detail.failuresOmitted.
 * @param {Object} run
 * @param {Object} params
 * @param {string} params.status - RUN_STATUS
 * @param {Array<Object>} [params.failures]
 * @param {string|null} [params.error]
 * @param {Object} [params.detail] - Merged into the stored detail
 */
async function finishRun(run, { status, failures = [], error = null, detail = {} }) {
  const list = Array.isArray(failures) ? failures : [];
  const stored = list.slice(0, MAX_STORED_FAILURES);
  return run.update({
    status,
    failures: JSON.stringify(stored),
    error: error || null,
    detail: JSON.stringify({ ...detailOf(run), ...detail, failuresOmitted: list.length - stored.length }),
    finished_at: new Date(),
  });
}

async function findRun(id) {
  return ReorganizeRun.findByPk(id);
}

async function findRunning() {
  return ReorganizeRun.findAll({ where: { status: RUN_STATUS.RUNNING }, order: [['id', 'ASC']] });
}

async function latestRun(kind, scope) {
  return ReorganizeRun.findOne({ where: { kind, scope: scope || '' }, order: [['id', 'DESC']] });
}

/**
 * @param {Object|null} row - reorganize_runs row (instance or plain)
 * @returns {Object|null} Run
 */
function describeRun(row) {
  if (!row) return null;
  const plain = typeof row.get === 'function' ? row.get({ plain: true }) : row;
  const detail = detailOf(plain);
  const failures = parseJson(plain.failures, []);
  return {
    id: plain.id,
    kind: plain.kind,
    scope: plain.scope,
    label: detail.label || (plain.kind === KIND_MAIN_FOLDER ? MAIN_FOLDER_LABEL : plain.scope),
    status: plain.status,
    total: plain.total,
    moved: plain.moved,
    failed: plain.failed,
    error: plain.error || null,
    startedAt: plain.started_at || null,
    finishedAt: plain.finished_at || null,
    failures: Array.isArray(failures) ? failures : [],
    failuresOmitted: Number(detail.failuresOmitted) || 0,
    detail,
  };
}

/**
 * The videos of a scope its latest run left where they were: that run, when
 * it ended partial or failed with videos that did not move. A later run of
 * the scope that completes clears it. A run whose settings save was refused
 * switched nothing and is passed over.
 * @param {string|string[]} kind - One kind, or several (a channel's moves and its title show moves):
 *   the latest run of any of them decides
 * @param {string} scope
 * @returns {Promise<{runId: number, moved: number, failed: number, status: string}|null>}
 */
async function unmovedFor(kind, scope) {
  let run = await latestRun(kind, scope);
  while (run && detailOf(run).saveRefused) {
    run = await ReorganizeRun.findOne({
      where: { kind, scope: scope || '', id: { [Op.lt]: run.id } },
      order: [['id', 'DESC']],
    });
  }
  if (!run || run.failed <= 0) return null;
  if (run.status !== RUN_STATUS.PARTIAL && run.status !== RUN_STATUS.FAILED) return null;
  return { runId: run.id, moved: run.moved, failed: run.failed, status: run.status };
}

module.exports = {
  MAIN_FOLDER_LABEL,
  detailOf,
  createRun,
  updateProgress,
  mergeDetail,
  finishRun,
  findRun,
  findRunning,
  latestRun,
  describeRun,
  unmovedFor,
};
