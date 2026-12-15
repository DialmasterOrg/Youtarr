'use strict';

const {
  createTableIfNotExists,
  dropTableIfExists,
  addIndexIfMissing,
} = require('./helpers');

const TABLE_OPTIONS = { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' };

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // A move of downloaded files to where the settings say they belong.
    // Recorded so an interrupted run resumes on startup and the last result
    // can be shown.
    await createTableIfNotExists(queryInterface, 'reorganize_runs', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      // channel | mainFolder
      kind: { type: Sequelize.STRING(16), allowNull: false },
      // A channel's YouTube id, or '' for a main folder move.
      scope: { type: Sequelize.STRING(255), allowNull: false, defaultValue: '' },
      // JSON: what the move was asked to do.
      detail: { type: Sequelize.TEXT, allowNull: true },
      // running | completed | partial | failed
      status: { type: Sequelize.STRING(16), allowNull: false },
      total: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      moved: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      failed: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      // JSON array, at most 50 entries.
      failures: { type: Sequelize.TEXT, allowNull: true },
      error: { type: Sequelize.TEXT, allowNull: true },
      started_at: { type: Sequelize.DATE, allowNull: true },
      finished_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    }, TABLE_OPTIONS);
    await addIndexIfMissing(queryInterface, 'reorganize_runs', ['kind', 'scope', 'id'], {
      name: 'reorganize_runs_scope_idx',
    });
    await addIndexIfMissing(queryInterface, 'reorganize_runs', ['status'], {
      name: 'reorganize_runs_status_idx',
    });

    // Watch state Youtarr protects while a move changes a video's files: the
    // media servers report the moved item as new (unwatched) until the state
    // is pushed back, and the sync must not overwrite Youtarr's rows. No
    // foreign key: a hold outlives neither its video nor its run.
    await createTableIfNotExists(queryInterface, 'watch_status_holds', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      // Videos.id, like video_watch_status.video_id.
      video_id: { type: Sequelize.INTEGER, allowNull: false },
      server_type: { type: Sequelize.STRING(16), allowNull: false },
      server_user_id: { type: Sequelize.STRING(255), allowNull: false },
      run_id: { type: Sequelize.INTEGER, allowNull: true },
      // JSON: played, playCount, positionMs, percentWatched, lastWatchedAt.
      snapshot: { type: Sequelize.TEXT, allowNull: false },
      // pending | restored | ended
      state: { type: Sequelize.STRING(16), allowNull: false },
      attempts: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      last_attempt_at: { type: Sequelize.DATE, allowNull: true },
      // When the state was last written to the server (an attempt that found
      // the state already there writes nothing): the server stamps the item
      // with this time, which the sync must not read as a new watch.
      last_pushed_at: { type: Sequelize.DATE, allowNull: true },
      last_error: { type: Sequelize.TEXT, allowNull: true },
      // Where that server listed the video before the move, in its own spelling.
      from_server_path: { type: Sequelize.TEXT, allowNull: true },
      // The last sync that found the item still at that path with its watch state.
      unchanged_seen_at: { type: Sequelize.DATE, allowNull: true },
      expires_at: { type: Sequelize.DATE, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    }, TABLE_OPTIONS);
    await addIndexIfMissing(queryInterface, 'watch_status_holds', ['video_id', 'server_type', 'server_user_id'], {
      name: 'watch_status_holds_video_server_user_uq',
      unique: true,
    });
    await addIndexIfMissing(queryInterface, 'watch_status_holds', ['state'], {
      name: 'watch_status_holds_state_idx',
    });
  },

  async down(queryInterface) {
    await dropTableIfExists(queryInterface, 'watch_status_holds');
    await dropTableIfExists(queryInterface, 'reorganize_runs');
  },
};
