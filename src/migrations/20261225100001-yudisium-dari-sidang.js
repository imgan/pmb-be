'use strict';

// Asal data yudisium: diisi bila yudisium dibuat otomatis dari hasil sidang (nilaiSidang.service.js
// #sinkronYudisium). Null = dibuat manual / data lama. Dipakai supaya yudisium otomatis bisa ditarik
// kembali bila nilai sidang dikoreksi jadi tidak lulus, tanpa menyentuh yudisium yang diisi manual.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('yudisium', 'pendaftar_sidang_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: 'pendaftar_sidang', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('yudisium', 'pendaftar_sidang_id');
  },
};
