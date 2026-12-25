'use strict';

/**
 * Pembayaran Keuangan (kuliah, TA/skripsi, perpanjangan TA, wisuda, SP, sertifikasi, biaya lain) menyimpan akun COA
 * kas/bank tujuan (fin_akun.id) supaya Finance langsung tahu uangnya masuk ke Kas Kecil / Bank Mandiri / Bank BTN, dst.
 * Data lama diisi dari Pemetaan Kas & Bank Finance (kode bank -> akun).
 */
const TABEL = [
  'pembayaran_kuliah',
  'pembayaran_lain',
  'pembayaran_sertifikasi',
  'pembayaran_sp',
  'pembayaran_ta_skripsi',
  'pembayaran_wisuda',
  'perpanjangan_ta_skripsi',
];

module.exports = {
  up: async (queryInterface, Sequelize) => {
    for (const t of TABEL) {
      const kolom = await queryInterface.describeTable(t);
      if (!kolom.akun_kas_id) {
        await queryInterface.addColumn(t, 'akun_kas_id', { type: Sequelize.INTEGER, allowNull: true, after: 'kode_bank' });
      }
      await queryInterface.sequelize.query(
        `UPDATE ${t} p
           JOIN fin_switching_bank s ON UPPER(TRIM(s.kode)) = UPPER(TRIM(p.kode_bank))
           JOIN fin_pemetaan_kas_bank m ON m.switching_bank_id = s.id
            SET p.akun_kas_id = m.akun_id
          WHERE p.akun_kas_id IS NULL`
      );
    }
  },

  down: async (queryInterface) => {
    for (const t of TABEL) {
      const kolom = await queryInterface.describeTable(t);
      if (kolom.akun_kas_id) await queryInterface.removeColumn(t, 'akun_kas_id');
    }
  },
};
