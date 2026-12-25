'use strict';

/**
 * Syarat pembayaran untuk mengikuti UAS (cetak kartu UAS) per prodi: minimal 75% tagihan semester berjalan.
 * Prodi yang sudah mengaktifkan cekal UTS otomatis ikut aktif cekal UAS (bisa diubah di Batas Tagihan Akademik).
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('batas_tagihan_akademik', 'uas_aktif', {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      after: 'min_bayar_uts',
    });
    await queryInterface.addColumn('batas_tagihan_akademik', 'min_bayar_uas', {
      type: Sequelize.DECIMAL(5, 2),
      allowNull: false,
      defaultValue: 75,
      after: 'uas_aktif',
    });
    await queryInterface.sequelize.query('UPDATE batas_tagihan_akademik SET uas_aktif = uts_aktif, min_bayar_uas = 75');
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('batas_tagihan_akademik', 'min_bayar_uas');
    await queryInterface.removeColumn('batas_tagihan_akademik', 'uas_aktif');
  },
};
