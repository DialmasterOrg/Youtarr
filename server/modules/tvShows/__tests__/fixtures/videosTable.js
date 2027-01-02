/**
 * Tables for mocked models, evaluated the way MariaDB reads the modules'
 * queries under utf8mb4_unicode_ci: `=` and LIKE ignore case, LIKE escapes
 * with a backslash. The raw entry queries of tvShows/mainFolder are evaluated
 * too; their DISTINCT and GROUP BY fold case unless the query compares its
 * result as utf8mb4_bin.
 */

const { Op } = require('sequelize');

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function likeToRegExp(pattern) {
  let source = '';
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === '\\' && i + 1 < pattern.length) {
      i += 1;
      source += escapeRegExp(pattern[i]);
    } else if (ch === '%') {
      source += '[\\s\\S]*';
    } else if (ch === '_') {
      source += '[\\s\\S]';
    } else {
      source += escapeRegExp(ch);
    }
  }
  return new RegExp(`^${source}$`, 'i');
}

function valueMatches(value, condition) {
  if (condition === null || condition === undefined) return value === null || value === undefined;
  if (Array.isArray(condition)) return condition.some((option) => valueMatches(value, option));
  if (typeof condition === 'object') {
    return Reflect.ownKeys(condition).every((op) => {
      const operand = condition[op];
      if (op === Op.or) return operand.some((option) => valueMatches(value, option));
      if (op === Op.like) return typeof value === 'string' && likeToRegExp(operand).test(value);
      if (op === Op.notLike) return typeof value === 'string' && !likeToRegExp(operand).test(value);
      if (op === Op.gt) return value > operand;
      throw new Error(`The fake table does not support ${String(op)}`);
    });
  }
  if (typeof condition === 'string') return typeof value === 'string' && value.toLowerCase() === condition.toLowerCase();
  return value === condition;
}

function rowMatches(row, where = {}) {
  return Reflect.ownKeys(where).every((key) => {
    if (key === Op.or) return where[key].some((option) => rowMatches(row, option));
    if (key === Op.and) return where[key].every((option) => rowMatches(row, option));
    return valueMatches(row[key], where[key]);
  });
}

/**
 * Point a mocked model's findAll, count and update at `rows`, which update
 * changes in place.
 */
function useTable(Model, rows) {
  if (Model.findAll) {
    Model.findAll.mockImplementation(async ({ where, limit } = {}) => rows
      .filter((row) => rowMatches(row, where))
      .sort((a, b) => a.id - b.id)
      .slice(0, limit || undefined)
      .map((row) => ({ ...row })));
  }
  if (Model.count) {
    Model.count.mockImplementation(async ({ where } = {}) => rows.filter((row) => rowMatches(row, where)).length);
  }
  if (Model.update) {
    Model.update.mockImplementation(async (changes, { where }) => {
      const matched = rows.filter((row) => rowMatches(row, where));
      matched.forEach((row) => Object.assign(row, changes));
      return [matched.length];
    });
  }
  return rows;
}

// SUBSTRING_INDEX(SUBSTRING(value, :start), :sep, 1) for a value LIKE :prefix.
function entryOf(value, { prefix, start, sep }) {
  if (typeof value !== 'string' || !likeToRegExp(prefix).test(value)) return null;
  return Array.from(value).slice(start - 1).join('').split(sep)[0];
}

function collationKey(sql) {
  return /COLLATE utf8mb4_bin/.test(sql) ? (value) => value : (value) => (value === null ? null : value.toLowerCase());
}

/**
 * Point a mocked Video model at `rows`: findAll, update and the raw queries
 * of tvShows/mainFolder (one DISTINCT query per path column, and the grouped
 * row count).
 */
function useVideosTable(Video, rows) {
  useTable(Video, rows);
  Video.sequelize.query.mockImplementation(async (sql, { replacements }) => {
    const keyOf = collationKey(sql);
    if (/GROUP BY/i.test(sql)) {
      const groups = new Map();
      for (const row of rows) {
        if (replacements.presentOnly && row.removed) continue;
        const videoEntry = entryOf(row.filePath, replacements);
        const audioEntry = entryOf(row.audioFilePath, replacements);
        if (videoEntry === null && audioEntry === null) continue;
        const key = JSON.stringify([keyOf(videoEntry), keyOf(audioEntry)]);
        const group = groups.get(key) || { video_entry: videoEntry, audio_entry: audioEntry, row_count: 0 };
        group.row_count += 1;
        groups.set(key, group);
      }
      // mysql2 hands BIGINT counts over as strings (bigNumberStrings).
      return [...groups.values()].map((group) => ({ ...group, row_count: String(group.row_count) }));
    }
    const column = sql.match(/\b(file_path|audio_file_path)\b/)[1];
    const attribute = column === 'file_path' ? 'filePath' : 'audioFilePath';
    const distinct = new Map();
    for (const row of rows) {
      const entry = entryOf(row[attribute], replacements);
      if (entry !== null && !distinct.has(keyOf(entry))) distinct.set(keyOf(entry), entry);
    }
    return [...distinct.values()].map((entry) => ({ entry }));
  });
  return rows;
}

module.exports = { useTable, useVideosTable, likeToRegExp };
