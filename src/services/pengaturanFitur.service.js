const { PengaturanFitur, User } = require('../models');
const ApiError = require('../utils/ApiError');

/** Kode fitur yang dicek di kode aplikasi. */
const FITUR = { SOAL_AI: 'SOAL_AI' };

// Status dibaca di setiap request fitur terkait; cache singkat supaya tidak query terus. Dikosongkan saat admin mengubah.
const CACHE_MS = 30 * 1000;
const cache = new Map();

const list = async () =>
  PengaturanFitur.findAll({
    include: [{ model: User, as: 'updater', attributes: ['id', 'name'] }],
    order: [['modul', 'ASC'], ['nama', 'ASC']],
  });

const setAktif = async (kode, aktif, userId) => {
  const row = await PengaturanFitur.findByPk(kode);
  if (!row) throw new ApiError(404, 'Fitur tidak ditemukan');
  await row.update({ aktif: !!aktif, updatedBy: userId ?? null });
  cache.delete(kode);
  return row;
};

/** true bila fitur aktif. Fitur yang belum terdaftar dianggap aktif (tidak memblokir bila migration belum jalan). */
const isAktif = async (kode) => {
  const c = cache.get(kode);
  if (c && c.sampai > Date.now()) return c.aktif;
  const row = await PengaturanFitur.findByPk(kode, { attributes: ['aktif'] }).catch(() => null);
  const aktif = row ? !!row.aktif : true;
  cache.set(kode, { aktif, sampai: Date.now() + CACHE_MS });
  return aktif;
};

/** Lempar 403 bila fitur sedang dinonaktifkan admin. */
const pastikanAktif = async (kode, pesan = 'Fitur ini sedang dinonaktifkan oleh admin') => {
  if (!(await isAktif(kode))) throw new ApiError(403, pesan);
};

module.exports = { FITUR, list, setAktif, isAktif, pastikanAktif };
