'use strict';

const { addColumnIfMissing, removeColumnIfExists } = require('./helpers');

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up (queryInterface, Sequelize) {
    // The video a title show's poster is made from when its choice is
    // 'episode'. The choice itself is poster_source (NULL = first), which
    // 20261202210609-add-tv-shows already created.
    await addColumnIfMissing(queryInterface, 'tv_shows', 'poster_youtube_id', {
      type: Sequelize.STRING(32),
      allowNull: true,
      defaultValue: null
    });
  },

  async down (queryInterface) {
    await removeColumnIfExists(queryInterface, 'tv_shows', 'poster_youtube_id');
  }
};
