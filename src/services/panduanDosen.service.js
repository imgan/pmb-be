const { PanduanDosen } = require('../models');
const ApiError = require('../utils/ApiError');

const ORDER = [
  ['urutan', 'ASC'],
  ['id', 'ASC'],
];

// Admin: semua panduan (termasuk nonaktif), urut tampilan.
const listAdmin = () => PanduanDosen.findAll({ order: ORDER });

// Dosen: hanya panduan aktif, urut tampilan.
const listAktif = () => PanduanDosen.findAll({ where: { aktif: true }, order: ORDER });

const buat = async (payload) => {
  const kode = String(payload.kode || '').trim().toUpperCase().replace(/\s+/g, '_');
  if (!kode) throw new ApiError(400, 'Kode wajib diisi');
  if (await PanduanDosen.findOne({ where: { kode } })) throw new ApiError(409, 'Kode panduan sudah dipakai');
  return PanduanDosen.create({
    kode,
    judul: payload.judul,
    ikon: payload.ikon || null,
    konten: payload.konten,
    urutan: payload.urutan ?? 0,
    aktif: payload.aktif ?? true,
  });
};

const ubah = async (id, payload) => {
  const row = await PanduanDosen.findByPk(id);
  if (!row) throw new ApiError(404, 'Panduan tidak ditemukan');
  const data = {};
  for (const k of ['judul', 'ikon', 'konten', 'urutan', 'aktif']) if (payload[k] !== undefined) data[k] = payload[k];
  await row.update(data);
  return row;
};

const hapus = async (id) => {
  const row = await PanduanDosen.findByPk(id);
  if (!row) throw new ApiError(404, 'Panduan tidak ditemukan');
  await row.destroy();
};

module.exports = { listAdmin, listAktif, buat, ubah, hapus };
