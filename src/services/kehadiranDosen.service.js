const { Op, fn, col } = require('sequelize');
const { KehadiranDosen, JadwalKuliah, Dosen } = require('../models');
const ApiError = require('../utils/ApiError');
const { getPagination, getPagingMeta } = require('../utils/pagination');
const { resolveOrder } = require('../utils/sorting');

const includeRelations = [
  { model: JadwalKuliah, as: 'jadwalKuliah' },
  { model: Dosen, as: 'dosen' },
];

const SORTABLE_COLUMNS = {
  tanggalRealisasi: ['tanggalRealisasi'],
  status: ['status'],
  dosen: [{ model: Dosen, as: 'dosen' }, 'namaLengkap'],
  mataKuliah: [{ model: JadwalKuliah, as: 'jadwalKuliah' }, 'namaMataKuliah'],
};

const listKehadiranDosen = async (query) => {
  const { page, limit, offset } = getPagination(query);
  const where = {};
  if (query.status) {
    where.status = query.status;
  }

  const jadwalWhere = {};
  if (query.kelas) {
    jadwalWhere.kelas = query.kelas;
  }

  const include = [
    { model: JadwalKuliah, as: 'jadwalKuliah', where: Object.keys(jadwalWhere).length ? jadwalWhere : undefined },
    { model: Dosen, as: 'dosen' },
  ];

  if (query.search) {
    where[Op.or] = [
      { '$dosen.nama_lengkap$': { [Op.like]: `%${query.search}%` } },
      { '$jadwalKuliah.nama_mata_kuliah$': { [Op.like]: `%${query.search}%` } },
      { '$jadwalKuliah.kelas$': { [Op.like]: `%${query.search}%` } },
    ];
  }

  const { rows, count } = await KehadiranDosen.findAndCountAll({
    where,
    include,
    limit,
    offset,
    order: resolveOrder(query, SORTABLE_COLUMNS, [['tanggalRealisasi', 'DESC']]),
    subQuery: false,
    distinct: true,
  });

  return { data: rows, meta: getPagingMeta(count, page, limit) };
};

const getStatusSummary = async () => {
  const rows = await KehadiranDosen.findAll({
    attributes: ['status', [fn('COUNT', col('id')), 'total']],
    group: ['status'],
    raw: true,
  });
  return rows.map((row) => ({ status: row.status, total: Number(row.total) }));
};

const getKehadiranDosenById = async (id) => {
  const item = await KehadiranDosen.findByPk(id, { include: includeRelations });
  if (!item) throw new ApiError(404, 'Kehadiran dosen not found');
  return item;
};

const createKehadiranDosen = async (payload, actorId) => {
  const item = await KehadiranDosen.create({ ...payload, createdBy: actorId, updatedBy: actorId });
  return getKehadiranDosenById(item.id);
};

const updateKehadiranDosen = async (id, payload, actorId) => {
  const item = await getKehadiranDosenById(id);
  await item.update({ ...payload, updatedBy: actorId });
  return getKehadiranDosenById(id);
};

const deleteKehadiranDosen = async (id, actorId) => {
  const item = await getKehadiranDosenById(id);
  await item.update({ isDelete: true, updatedBy: actorId });
};

/**
 * Pilihan form Tambah/Ubah Kehadiran Dosen: semua jadwal kuliah (dengan dosen koordinator & pengampu untuk isian
 * otomatis) dan semua dosen. Endpoint sendiri supaya peran BAAK yang tidak punya akses menu Master Dosen tetap bisa memilih.
 */
const getPilihanForm = async () => {
  const [jadwal, dosen] = await Promise.all([
    JadwalKuliah.findAll({
      attributes: ['id', 'kelas', 'kodeMataKuliah', 'namaMataKuliah', 'dosenKordinatorId'],
      include: [{ model: Dosen.unscoped(), as: 'dosenPengampu', attributes: ['id'], through: { attributes: [] }, required: false }],
      order: [['kelas', 'ASC'], ['kodeMataKuliah', 'ASC']],
    }),
    Dosen.findAll({ attributes: ['id', 'namaLengkap', 'gelar'], order: [['namaLengkap', 'ASC']] }),
  ]);
  return {
    jadwal: jadwal.map((j) => ({
      id: j.id,
      kelas: j.kelas,
      kodeMataKuliah: j.kodeMataKuliah,
      namaMataKuliah: j.namaMataKuliah,
      dosenIds: [...new Set([j.dosenKordinatorId, ...(j.dosenPengampu ?? []).map((d) => d.id)].filter(Boolean))],
    })),
    dosen: dosen.map((d) => ({ id: d.id, namaLengkap: d.namaLengkap, gelar: d.gelar })),
  };
};

/**
 * Pertemuan yang sudah tercatat untuk satu jadwal kuliah (untuk saran "pertemuan ke" berikutnya dan peringatan duplikat).
 */
const listPertemuanJadwal = async (jadwalKuliahId) => {
  const rows = await KehadiranDosen.findAll({
    where: { jadwalKuliahId },
    attributes: ['id', 'pertemuanKe', 'tanggalRealisasi', 'status'],
    include: [{ model: Dosen, as: 'dosen', attributes: ['id', 'namaLengkap'] }],
    order: [['tanggalRealisasi', 'ASC'], ['id', 'ASC']],
  });
  return rows.map((r) => ({ id: r.id, pertemuanKe: r.pertemuanKe, tanggalRealisasi: r.tanggalRealisasi, status: r.status, dosen: r.dosen?.namaLengkap ?? null }));
};

/** BAAK: roster & presensi mahasiswa untuk satu data kehadiran dosen (tanpa batasan dosen pemilik jadwal). */
const realisasiAtauGagal = async (id) => {
  const realisasi = await KehadiranDosen.findByPk(id);
  if (!realisasi) throw new ApiError(404, 'Data kehadiran dosen tidak ditemukan');
  return realisasi;
};
const getPresensiBaak = async (id) => {
  const { rosterPresensi } = require('./dosenPortal.service');
  return rosterPresensi(await realisasiAtauGagal(id));
};
const savePresensiBaak = async (id, items, userId) => {
  const { simpanPresensi } = require('./dosenPortal.service');
  return simpanPresensi(await realisasiAtauGagal(id), items, userId);
};

module.exports = {
  getPresensiBaak,
  savePresensiBaak,
  listPertemuanJadwal,
  getPilihanForm,
  listKehadiranDosen,
  getStatusSummary,
  getKehadiranDosenById,
  createKehadiranDosen,
  updateKehadiranDosen,
  deleteKehadiranDosen,
};
