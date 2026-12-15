const { addColumnIfMissing, removeColumnIfExists } = require('./helpers');

module.exports = {
  async up(queryInterface, Sequelize) {
    await addColumnIfMissing(queryInterface, 'subfolders', 'layout', {
      type: Sequelize.STRING(10),
      allowNull: false,
      defaultValue: 'videos',
    });
  },
  async down(queryInterface) {
    await removeColumnIfExists(queryInterface, 'subfolders', 'layout');
  },
};
