const { Model, DataTypes } = require('sequelize');
const { sequelize } = require('../db');

class ReorganizeRun extends Model {}

ReorganizeRun.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
    // channel | mainFolder
    kind: { type: DataTypes.STRING(16), allowNull: false },
    // A channel's YouTube id, or '' for a main folder move.
    scope: { type: DataTypes.STRING(255), allowNull: false, defaultValue: '' },
    // JSON
    detail: { type: DataTypes.TEXT, allowNull: true },
    // running | completed | partial | failed
    status: { type: DataTypes.STRING(16), allowNull: false },
    total: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    moved: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    failed: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    // JSON array, at most MAX_STORED_FAILURES entries.
    failures: { type: DataTypes.TEXT, allowNull: true },
    error: { type: DataTypes.TEXT, allowNull: true },
    started_at: { type: DataTypes.DATE, allowNull: true },
    finished_at: { type: DataTypes.DATE, allowNull: true },
  },
  {
    sequelize,
    modelName: 'ReorganizeRun',
    tableName: 'reorganize_runs',
    timestamps: true,
    underscored: true,
  }
);

module.exports = ReorganizeRun;
