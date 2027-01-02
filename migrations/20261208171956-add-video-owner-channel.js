'use strict';

const {
  addColumnIfMissing,
  removeColumnIfExists,
  addIndexIfMissing,
  removeIndexIfExists
} = require('./helpers');

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up (queryInterface, Sequelize) {
    // The subscribed channel a download was filed for when that is not its
    // uploader (a VEVO or Topic upload on an artist's channel). NULL means
    // the owner is channel_id. Rows downloaded before this column stay NULL.
    await addColumnIfMissing(queryInterface, 'videos', 'owner_channel_id', {
      type: Sequelize.STRING(64),
      allowNull: true,
      defaultValue: null
    });
    await addIndexIfMissing(queryInterface, 'videos', ['owner_channel_id']);
  },

  async down (queryInterface) {
    await removeIndexIfExists(queryInterface, 'videos', ['owner_channel_id']);
    await removeColumnIfExists(queryInterface, 'videos', 'owner_channel_id');
  }
};
