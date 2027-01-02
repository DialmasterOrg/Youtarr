const { Model, DataTypes } = require('sequelize');
const { sequelize } = require('../db');

class WatchStatusHold extends Model {}

WatchStatusHold.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
    // Videos.id, like video_watch_status.video_id.
    video_id: { type: DataTypes.INTEGER, allowNull: false },
    server_type: { type: DataTypes.STRING(16), allowNull: false },
    server_user_id: { type: DataTypes.STRING(255), allowNull: false },
    run_id: { type: DataTypes.INTEGER, allowNull: true },
    // JSON: played, playCount, positionMs, percentWatched, lastWatchedAt.
    snapshot: { type: DataTypes.TEXT, allowNull: false },
    // pending | restored | ended
    state: { type: DataTypes.STRING(16), allowNull: false },
    attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    last_attempt_at: { type: DataTypes.DATE, allowNull: true },
    last_pushed_at: { type: DataTypes.DATE, allowNull: true },
    last_error: { type: DataTypes.TEXT, allowNull: true },
    // Where the server listed the video before the move, in its own spelling.
    from_server_path: { type: DataTypes.TEXT, allowNull: true },
    // The last sync that found the item still at that path with its watch state.
    unchanged_seen_at: { type: DataTypes.DATE, allowNull: true },
    expires_at: { type: DataTypes.DATE, allowNull: false },
  },
  {
    sequelize,
    modelName: 'WatchStatusHold',
    tableName: 'watch_status_holds',
    timestamps: true,
    underscored: true,
  }
);

module.exports = WatchStatusHold;
