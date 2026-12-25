const Joi = require('joi');

const STATUS_OPTIONS = ['HADIR', 'TIDAK_HADIR', 'IZIN', 'SAKIT'];

const createKehadiranDosen = Joi.object({
  jadwalKuliahId: Joi.number().integer().required(),
  dosenId: Joi.number().integer().required(),
  tanggalRealisasi: Joi.date().required(),
  status: Joi.string().valid(...STATUS_OPTIONS),
  pertemuanKe: Joi.number().integer().min(1).max(32).allow(null),
  // Uraian materi (Pokok Bahasan) & keterangan (Rincian) -> kolom cetak Realisasi Dosen Mengajar.
  uraian: Joi.string().allow('', null),
  keterangan: Joi.string().allow('', null),
});

const updateKehadiranDosen = Joi.object({
  jadwalKuliahId: Joi.number().integer(),
  dosenId: Joi.number().integer(),
  tanggalRealisasi: Joi.date(),
  status: Joi.string().valid(...STATUS_OPTIONS),
  pertemuanKe: Joi.number().integer().min(1).max(32).allow(null),
  // Uraian materi (Pokok Bahasan) & keterangan (Rincian) -> kolom cetak Realisasi Dosen Mengajar.
  uraian: Joi.string().allow('', null),
  keterangan: Joi.string().allow('', null),
}).min(1);

module.exports = { createKehadiranDosen, updateKehadiranDosen };
