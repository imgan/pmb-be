const Joi = require('joi');

// Login boleh pakai NIM atau email, keduanya opsional asal salah satu diisi.
const loginMahasiswa = Joi.object({
  nim: Joi.string().max(30),
  email: Joi.string().email(),
  password: Joi.string().required(),
  // 'mobile' = aplikasi SMART Mahasiswa → token berumur panjang (lihat mahasiswaAuth.service).
  perangkat: Joi.string().valid('web', 'mobile'),
  // Info perangkat dari aplikasi mobile (opsional) untuk ditampilkan ke admin.
  deviceModel: Joi.string().max(120).allow('', null),
  osVersion: Joi.string().max(60).allow('', null),
  appVersion: Joi.string().max(30).allow('', null),
})
  .xor('nim', 'email')
  .messages({ 'object.xor': 'Isi salah satu dari NIM atau email' });

// Reset password mandiri: NIM + salah satu dari tanggal lahir (YYYY-MM-DD) atau NIK KTP.
const resetPassword = Joi.object({
  nim: Joi.string().trim().max(30).required(),
  tanggalLahir: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .messages({ 'string.pattern.base': 'Tanggal lahir tidak valid' }),
  nik: Joi.string()
    .trim()
    .pattern(/^\d{16}$/)
    .messages({ 'string.pattern.base': 'NIK KTP harus 16 digit angka' }),
})
  .xor('tanggalLahir', 'nik')
  .messages({ 'object.xor': 'Isi tanggal lahir atau NIK KTP', 'object.missing': 'Isi tanggal lahir atau NIK KTP' });

const updateProfile = Joi.object({
  photo: Joi.string().allow('', null),
}).min(1);

const changePassword = Joi.object({
  oldPassword: Joi.string().required(),
  newPassword: Joi.string().min(8).required(),
});

module.exports = {
  loginMahasiswa,
  resetPassword,
  updateProfile,
  changePassword,
};
