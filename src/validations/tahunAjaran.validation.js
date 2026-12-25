const Joi = require('joi');

const createTahunAjaran = Joi.object({
  nama: Joi.string().max(20).required(),
  tahunMulai: Joi.number().integer().min(2000).max(2100).required(),
  tahunSelesai: Joi.number().integer().min(2000).max(2100).required(),
  jenisSemester: Joi.string().valid('GANJIL', 'GENAP'),
  isActive: Joi.boolean(),
});

const updateTahunAjaran = Joi.object({
  nama: Joi.string().max(20),
  tahunMulai: Joi.number().integer().min(2000).max(2100),
  tahunSelesai: Joi.number().integer().min(2000).max(2100),
  jenisSemester: Joi.string().valid('GANJIL', 'GENAP'),
  isActive: Joi.boolean(),
}).min(1);

// Tindak lanjut mahasiswa yang melebihi masa studi (dari hasil aktivasi tahun ajaran).
const tindakLanjutMasaStudi = Joi.object({
  mahasiswaIds: Joi.array().items(Joi.number().integer().positive()).min(1).max(1000).required(),
  aksi: Joi.string().valid('LULUS', 'NONAKTIF').required(),
});

module.exports = { createTahunAjaran, updateTahunAjaran, tindakLanjutMasaStudi };
