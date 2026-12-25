'use strict';

/**
 * Kontrak perkuliahan per kelas (jadwal kuliah): dosen mengunduh template, mengisinya, lalu mengunggah file final
 * (PDF/Word, disimpan sebagai data URL seperti dokumen peserta). Mahasiswa melihat kontrak kelas yang ada di KRS-nya.
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('kontrak_kuliah', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      jadwal_kuliah_id: { type: Sequelize.INTEGER, allowNull: false, unique: true, references: { model: 'jadwal_kuliah', key: 'id' }, onDelete: 'CASCADE' },
      file_name: { type: Sequelize.STRING(255), allowNull: false },
      file: { type: Sequelize.TEXT('long'), allowNull: false },
      ukuran: { type: Sequelize.INTEGER, allowNull: true },
      diunggah_oleh: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'dosen', key: 'id' }, onDelete: 'SET NULL' },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('kontrak_kuliah');
  },
};
