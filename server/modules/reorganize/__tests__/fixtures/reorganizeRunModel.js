const { Op } = require('sequelize');

/**
 * An in-memory stand-in for the ReorganizeRun model: create, findByPk,
 * findAll (id order) and findOne (newest id first), each matching a `where`
 * of plain equality, an array of values (IN) or `{ [Op.lt]: value }`. Rows
 * are instances with `update` and `get`.
 */
function createReorganizeRunModel() {
  const rows = [];
  let nextId = 1;
  const meets = (value, condition) => {
    if (Array.isArray(condition)) return condition.includes(value);
    return condition !== null && typeof condition === 'object' && Op.lt in condition
      ? value < condition[Op.lt]
      : value === condition;
  };
  const matches = (row, where = {}) => Object.entries(where).every(([key, condition]) => meets(row[key], condition));

  function instance(values) {
    const row = { ...values };
    Object.defineProperty(row, 'update', {
      enumerable: false,
      value: jest.fn(async (patch) => {
        Object.assign(row, patch);
        return row;
      }),
    });
    Object.defineProperty(row, 'get', { enumerable: false, value: () => ({ ...row }) });
    return row;
  }

  return {
    rows,
    create: jest.fn(async (values) => {
      const row = instance({ id: nextId, ...values });
      nextId += 1;
      rows.push(row);
      return row;
    }),
    findByPk: jest.fn(async (id) => rows.find((row) => row.id === Number(id)) || null),
    findAll: jest.fn(async ({ where } = {}) => rows.filter((row) => matches(row, where)).sort((a, b) => a.id - b.id)),
    findOne: jest.fn(async ({ where } = {}) => rows.filter((row) => matches(row, where)).sort((a, b) => b.id - a.id)[0] || null),
  };
}

module.exports = { createReorganizeRunModel };
