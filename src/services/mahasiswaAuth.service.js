const bcrypt = require('bcryptjs');
const { Mahasiswa, GolonganKelas, Jurusan, MahasiswaBiodata } = require('../models');
const ApiError = require('../utils/ApiError');
const { generateAccessToken, versiPassword } = require('../utils/jwt');

// Masa berlaku token login dari aplikasi mobile (default 30 hari). Web tetap JWT_EXPIRES_IN (1 jam).
const MASA_TOKEN_MOBILE = () => process.env.JWT_MOBILE_EXPIRES_IN || '30d';

// Ringkas User-Agent browser (web) → "Chrome · Windows" dsb. untuk kolom perangkat.
const deviceDariUA = (ua) => {
  if (!ua) return 'Browser web';
  const browser =
    /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os =
    /Android/.test(ua) ? 'Android' : /iPhone|iPad|iOS/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return [browser, os].filter(Boolean).join(' · ') + ' (web)';
};

const loginMahasiswa = async (payload, meta = {}) => {
  const { nim, email, password, perangkat, deviceModel, osVersion, appVersion } = payload;
  const { ip, userAgent } = meta;
  const where = nim ? { nim } : { email };
  const mahasiswa = await Mahasiswa.scope('withPassword').findOne({ where });
  if (!mahasiswa || !mahasiswa.password) throw new ApiError(401, 'NIM/email atau password salah');
  if (!mahasiswa.isActive) throw new ApiError(403, 'Akun mahasiswa tidak aktif');

  const isMatch = await bcrypt.compare(password, mahasiswa.password);
  if (!isMatch) throw new ApiError(401, 'NIM/email atau password salah');

  // silent: login bukan perubahan data mahasiswa, updated_at tidak ikut berubah.
  const kiniLogin = new Date();
  const mobile = perangkat === 'mobile';
  // Jenis perangkat: dari aplikasi (merek/model + OS + versi app) atau dari User-Agent browser.
  const device = mobile
    ? [deviceModel, osVersion, appVersion && `App ${appVersion}`].map((x) => (x || '').trim()).filter(Boolean).join(' · ').slice(0, 180) || 'Aplikasi mobile'
    : deviceDariUA(userAgent);
  await Mahasiswa.update(
    {
      lastLoginAt: kiniLogin,
      lastLoginPerangkat: mobile ? 'mobile' : 'web',
      lastLoginIp: ip ? String(ip).slice(0, 45) : null,
      lastLoginDevice: device,
      // Hanya diisi saat login dari aplikasi; login web tidak menghapusnya.
      ...(mobile ? { mobileLoginAt: kiniLogin } : {}),
    },
    { where: { id: mahasiswa.id }, silent: true }
  );

  // Mobile: token 30 hari + `pv` (versi password) supaya otomatis batal bila password diganti / direset.
  const accessToken =
    perangkat === 'mobile'
      ? generateAccessToken({ sub: mahasiswa.id, type: 'mahasiswa', pv: versiPassword(mahasiswa.password) }, MASA_TOKEN_MOBILE())
      : generateAccessToken({ sub: mahasiswa.id, type: 'mahasiswa' });
  return { mahasiswa: await Mahasiswa.findByPk(mahasiswa.id), accessToken };
};

// Batas percobaan reset password per NIM (in-memory): 5x gagal → dikunci 15 menit.
const RESET_MAKS_GAGAL = 5;
const RESET_KUNCI_MS = 15 * 60 * 1000;
const percobaanReset = new Map();

/**
 * Reset password mandiri dari halaman login: NIM + tanggal lahir (biodata) atau NIK KTP.
 * Bila cocok, password dikembalikan ke NIM. NIK dipakai bila tanggal lahir belum diinput.
 */
const resetPassword = async ({ nim, tanggalLahir, nik }) => {
  const kunci = String(nim).trim();
  const kini = Date.now();
  let catatan = percobaanReset.get(kunci);
  if (catatan && catatan.sampai <= kini) {
    percobaanReset.delete(kunci);
    catatan = null;
  }
  if (catatan && catatan.gagal >= RESET_MAKS_GAGAL) {
    const menit = Math.ceil((catatan.sampai - kini) / 60000);
    throw new ApiError(429, `Terlalu banyak percobaan. Coba lagi dalam ${menit} menit atau hubungi BAAK.`);
  }
  const gagal = (pesan) => {
    const c = catatan ?? { gagal: 0, sampai: kini + RESET_KUNCI_MS };
    c.gagal += 1;
    percobaanReset.set(kunci, c);
    return new ApiError(400, pesan);
  };

  const mahasiswa = await Mahasiswa.findOne({
    where: { nim: kunci },
    include: [{ model: MahasiswaBiodata, as: 'biodata' }],
  });
  if (!mahasiswa) throw gagal('Data tidak cocok. Periksa kembali NIM dan data verifikasi Anda.');
  const biodata = mahasiswa.biodata;

  if (tanggalLahir) {
    const tersimpan = biodata?.tanggalLahir ? String(biodata.tanggalLahir).slice(0, 10) : '';
    if (!tersimpan || tersimpan === '0000-00-00') {
      throw new ApiError(400, 'Tanggal lahir Anda belum tercatat. Silakan verifikasi menggunakan NIK KTP.');
    }
    if (tersimpan !== tanggalLahir) throw gagal('Data tidak cocok. Periksa kembali NIM dan tanggal lahir Anda.');
  } else {
    const tersimpan = String(biodata?.noKtp ?? '').replace(/\D/g, '');
    if (!tersimpan) throw new ApiError(400, 'NIK KTP Anda belum tercatat. Silakan hubungi BAAK untuk reset password.');
    if (tersimpan !== String(nik).replace(/\D/g, '')) throw gagal('Data tidak cocok. Periksa kembali NIM dan NIK KTP Anda.');
  }

  if (!mahasiswa.isActive) throw new ApiError(403, 'Akun mahasiswa tidak aktif. Silakan hubungi BAAK.');

  await Mahasiswa.update({ password: await bcrypt.hash(mahasiswa.nim, 10) }, { where: { id: mahasiswa.id } });
  percobaanReset.delete(kunci);
};

const getProfile = async (mahasiswaId) => {
  const mahasiswa = await Mahasiswa.scope(['defaultScope', 'withPhoto']).findByPk(mahasiswaId, {
    include: [
      { model: GolonganKelas, as: 'golonganKelas' },
      { model: Jurusan, as: 'jurusan' },
      { model: MahasiswaBiodata, as: 'biodata' },
    ],
  });
  if (!mahasiswa) throw new ApiError(404, 'Mahasiswa not found');
  return mahasiswa;
};

const updateProfile = async (mahasiswaId, payload) => {
  const mahasiswa = await Mahasiswa.findByPk(mahasiswaId);
  if (!mahasiswa) throw new ApiError(404, 'Mahasiswa not found');

  await mahasiswa.update(payload);
  return getProfile(mahasiswaId);
};

const changePassword = async (mahasiswaId, oldPassword, newPassword) => {
  const mahasiswa = await Mahasiswa.scope('withPassword').findByPk(mahasiswaId);
  if (!mahasiswa) throw new ApiError(404, 'Mahasiswa not found');

  const isMatch = await bcrypt.compare(oldPassword, mahasiswa.password);
  if (!isMatch) throw new ApiError(400, 'Password lama salah');

  const hashedPassword = await bcrypt.hash(newPassword, 10);
  await mahasiswa.update({ password: hashedPassword });
};

module.exports = {
  loginMahasiswa,
  resetPassword,
  getProfile,
  updateProfile,
  changePassword,
};
