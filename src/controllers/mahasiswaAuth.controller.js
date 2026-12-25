const catchAsync = require('../utils/catchAsync');
const sendResponse = require('../utils/ApiResponse');
const mahasiswaAuthService = require('../services/mahasiswaAuth.service');

const login = catchAsync(async (req, res) => {
  // IP klien: X-Forwarded-For (di belakang proxy/nginx) → req.ip → socket.
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || req.socket?.remoteAddress || null;
  const data = await mahasiswaAuthService.loginMahasiswa(req.body, { ip, userAgent: req.headers['user-agent'] });
  sendResponse(res, 200, { message: 'Login berhasil', data });
});

const resetPassword = catchAsync(async (req, res) => {
  await mahasiswaAuthService.resetPassword(req.body);
  sendResponse(res, 200, { message: 'Password berhasil direset ke NIM Anda. Silakan login lalu segera ganti password.' });
});

const me = catchAsync(async (req, res) => {
  const data = await mahasiswaAuthService.getProfile(req.mahasiswa.id);
  sendResponse(res, 200, { message: 'Profile fetched', data });
});

const updateProfile = catchAsync(async (req, res) => {
  const data = await mahasiswaAuthService.updateProfile(req.mahasiswa.id, req.body);
  sendResponse(res, 200, { message: 'Profil berhasil diperbarui', data });
});

const changePassword = catchAsync(async (req, res) => {
  await mahasiswaAuthService.changePassword(req.mahasiswa.id, req.body.oldPassword, req.body.newPassword);
  sendResponse(res, 200, { message: 'Password berhasil diubah' });
});

module.exports = { login, resetPassword, me, updateProfile, changePassword };
