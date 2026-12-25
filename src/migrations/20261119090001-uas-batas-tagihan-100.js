'use strict';

/** Kesepakatan baru: syarat mengikuti UAS (cetak kartu UAS) = 100% tagihan semester berjalan (sebelumnya 75%). */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.changeColumn('batas_tagihan_akademik', 'min_bayar_uas', {
      type: Sequelize.DECIMAL(5, 2),
      allowNull: false,
      defaultValue: 100,
    });
    await queryInterface.sequelize.query('UPDATE batas_tagihan_akademik SET min_bayar_uas = 100 WHERE min_bayar_uas = 75');
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.changeColumn('batas_tagihan_akademik', 'min_bayar_uas', {
      type: Sequelize.DECIMAL(5, 2),
      allowNull: false,
      defaultValue: 75,
    });
    await queryInterface.sequelize.query('UPDATE batas_tagihan_akademik SET min_bayar_uas = 75 WHERE min_bayar_uas = 100');
  },
};
