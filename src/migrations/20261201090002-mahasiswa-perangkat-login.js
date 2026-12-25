'use strict';

// Deteksi perangkat saat login mahasiswa: perangkat login terakhir (web/mobile) & waktu login mobile terakhir.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('mahasiswa', 'last_login_perangkat', { type: Sequelize.STRING(10), allowNull: true });
    await queryInterface.addColumn('mahasiswa', 'mobile_login_at', { type: Sequelize.DATE, allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('mahasiswa', 'last_login_perangkat');
    await queryInterface.removeColumn('mahasiswa', 'mobile_login_at');
  },
};
