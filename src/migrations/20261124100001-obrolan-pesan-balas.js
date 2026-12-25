'use strict';

/**
 * Balas pesan obrolan (seperti WhatsApp): obrolan_pesan.balas_id → pesan yang dikutip (obrolan yang sama).
 * Pesan yang dikutip dihapus → balas_id jadi NULL (kutipan hilang, balasan tetap).
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('obrolan_pesan', 'balas_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
      after: 'dosen_id',
      references: { model: 'obrolan_pesan', key: 'id' },
      onDelete: 'SET NULL',
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('obrolan_pesan', 'balas_id');
  },
};
