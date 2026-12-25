/**
 * Sekali jalan: buatkan yudisium otomatis untuk pendaftar sidang LAMA yang nilai akhirnya sudah
 * lengkap & >= 55 (aturan yang sama dengan input nilai sidang, lihat nilaiSidang.service.js).
 * Aman diulang. Jalankan dari folder pmb-be:  node scripts/sinkron-yudisium-dari-sidang.js
 */
const { sequelize } = require('../src/models');
const { sinkronSemuaYudisium } = require('../src/services/nilaiSidang.service');

sinkronSemuaYudisium()
  .then((hasil) => console.log('Sinkron yudisium dari sidang:', hasil))
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => sequelize.close());
