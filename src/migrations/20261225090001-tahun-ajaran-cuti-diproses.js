'use strict';

// Penanda bahwa penambahan jumlah_semester_cuti untuk periode ini sudah dijalankan (lihat
// tahunAjaran.service.js#activateTahunAjaran), supaya mengaktifkan ulang tahun yang pernah aktif
// (mis. 2026/2027 → 2027/2028 → kembali 2026/2027) tidak menambah counter cuti lagi.
// Backfill: tahun yang sedang aktif dan semua periode sebelumnya dianggap sudah diproses.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('tahun_ajaran', 'cuti_diproses_at', { type: Sequelize.DATE, allowNull: true });
    await queryInterface.sequelize.query(`
      UPDATE tahun_ajaran t
      JOIN (
        SELECT tahun_mulai, jenis_semester FROM tahun_ajaran
        WHERE is_active = 1 AND is_delete = 0
        ORDER BY id DESC LIMIT 1
      ) a
      SET t.cuti_diproses_at = NOW()
      WHERE t.tahun_mulai < a.tahun_mulai
         OR (t.tahun_mulai = a.tahun_mulai AND (t.jenis_semester = 'GANJIL' OR t.jenis_semester = a.jenis_semester))
    `);
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('tahun_ajaran', 'cuti_diproses_at');
  },
};
