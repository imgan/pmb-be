'use strict';

// Info login mahasiswa: IP & jenis perangkat (merek/model HP + OS + versi aplikasi, atau browser di web).
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('mahasiswa', 'last_login_ip', { type: Sequelize.STRING(45), allowNull: true });
    await queryInterface.addColumn('mahasiswa', 'last_login_device', { type: Sequelize.STRING(180), allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('mahasiswa', 'last_login_ip');
    await queryInterface.removeColumn('mahasiswa', 'last_login_device');
  },
};
