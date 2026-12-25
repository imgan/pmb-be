'use strict';

/**
 * HDR-02 "Pagi Juara" diganti "Sipaling Ontime": hadir tepat waktu (tanpa telat) berturut-turut 5 / 10 / 15 / 20 kali.
 * Telat = presensi mandiri mahasiswa lebih dari `batasMenit` (default 15) setelah dosen memulai kelas.
 */
module.exports = {
  up: async (queryInterface) => {
    await queryInterface.sequelize.query(
      `UPDATE medali SET nama = 'Sipaling Ontime', rumus = 'HADIR_ONTIME_BERUNTUN',
              kriteria = 'Hadir tepat waktu (tanpa telat) berturut-turut',
              deskripsi = 'Telat = presensi lebih dari batas menit setelah dosen memulai kelas. Alpa atau telat mengulang hitungan dari nol; Izin/Sakit tidak memutus.',
              ambang = :ambang, parameter = :parameter, ikon = 'alarm_on', updated_at = NOW()
        WHERE kode = 'HDR-02'`,
      { replacements: { ambang: JSON.stringify({ PERUNGGU: 5, PERAK: 10, EMAS: 15, BERLIAN: 20 }), parameter: JSON.stringify({ batasMenit: 15 }) } }
    );
    // Progres lama (hitungan Pagi Juara) tidak berlaku lagi; dihitung ulang pada sinkron berikutnya.
    await queryInterface.sequelize.query("DELETE p FROM medali_progres p JOIN medali d ON d.id = p.medali_id WHERE d.kode = 'HDR-02'");
  },

  down: async (queryInterface) => {
    await queryInterface.sequelize.query(
      `UPDATE medali SET nama = 'Pagi Juara', rumus = 'HADIR_PAGI', kriteria = 'Hadir di kelas yang dimulai sebelum pukul 09.00', deskripsi = NULL,
              ambang = :ambang, parameter = :parameter, ikon = 'light_mode', updated_at = NOW()
        WHERE kode = 'HDR-02'`,
      { replacements: { ambang: JSON.stringify({ PERUNGGU: 10, PERAK: 25, EMAS: 50, BERLIAN: 100 }), parameter: JSON.stringify({ jamBatas: '09:00' }) } }
    );
  },
};
