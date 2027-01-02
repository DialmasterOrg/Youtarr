/**
 * Moving downloaded files: a channel switching between Videos and TV show
 * (or to another TV shows folder), and the main folder move.
 *
 * - runner: preview, start, retry, startup recovery, progress and results
 * - lock: the running move (reorganizeLock); dependency-free, so modules that
 *   refuse work during a move require it directly
 * - constants: kinds, run statuses, problems and flags
 */

module.exports = {
  runner: require('./runner'),
  lock: require('./reorganizeLock'),
  constants: require('./constants'),
};
