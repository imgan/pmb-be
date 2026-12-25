'use strict';

/**
 * Admin (akun staff) bisa memulai chat pribadi dengan dosen / mahasiswa dari LMS → Obrolan:
 * obrolan_anggota.user_id = admin anggota chat (kunci obrolan 'A:<userId>:<M|D><id>').
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('obrolan_anggota', 'user_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
      after: 'dosen_id',
      references: { model: 'users', key: 'id' },
      onDelete: 'CASCADE',
    });
    await queryInterface.addIndex('obrolan_anggota', ['obrolan_id', 'user_id'], { unique: true, name: 'obrolan_anggota_obrolan_user' });
  },

  down: async (queryInterface) => {
    await queryInterface.sequelize.query("DELETE FROM obrolan WHERE kunci LIKE 'A:%'");
    await queryInterface.removeIndex('obrolan_anggota', 'obrolan_anggota_obrolan_user');
    await queryInterface.removeColumn('obrolan_anggota', 'user_id');
  },
};
