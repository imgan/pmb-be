'use strict';

/**
 * Soal kuis e-learning dengan jawaban benar lebih dari satu (multiple answer).
 * Kolom lama `jawaban_benar` tetap diisi (indeks jawaban benar pertama) supaya data & kode lama tetap berlaku;
 * untuk soal multi, kunci lengkapnya di `jawaban_benar_list` (JSON array indeks pilihan, terurut).
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('elearning_soal', 'multi_jawaban', {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      after: 'jawaban_benar',
    });
    await queryInterface.addColumn('elearning_soal', 'jawaban_benar_list', {
      type: Sequelize.TEXT,
      allowNull: true,
      after: 'multi_jawaban',
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('elearning_soal', 'jawaban_benar_list');
    await queryInterface.removeColumn('elearning_soal', 'multi_jawaban');
  },
};
