const { Op } = require('sequelize');
const { sequelize, TahunAjaran, Mahasiswa, Jurusan, Yudisium } = require('../models');
const ApiError = require('../utils/ApiError');
const { getPagination, getPagingMeta } = require('../utils/pagination');
const { resolveOrder } = require('../utils/sorting');
const { resolveSemesterMahasiswa, maxSemesterWajarForJenjang } = require('../utils/hitungSemester');

const SORTABLE_COLUMNS = {
  nama: ['nama'],
  tahunMulai: ['tahunMulai'],
  tahunSelesai: ['tahunSelesai'],
  isActive: ['isActive'],
};

const listTahunAjaran = async (query) => {
  const { page, limit, offset } = getPagination(query);
  const where = {};
  if (query.search) {
    where.nama = { [Op.like]: `%${query.search}%` };
  }
  if (query.isActive !== undefined) {
    where.isActive = query.isActive === 'true' || query.isActive === true;
  }

  const { rows, count } = await TahunAjaran.findAndCountAll({
    where,
    limit,
    offset,
    order: resolveOrder(query, SORTABLE_COLUMNS, [['tahunMulai', 'DESC']]),
  });
  return { data: rows, meta: getPagingMeta(count, page, limit) };
};

const getTahunAjaranById = async (id) => {
  const tahunAjaran = await TahunAjaran.findByPk(id);
  if (!tahunAjaran) throw new ApiError(404, 'Tahun ajaran not found');
  return tahunAjaran;
};

// Satu tahun ajaran punya dua periode (Ganjil & Genap) dengan nama yang sama, jadi unik per nama + semester.
const ensureUniqueNama = async (nama, jenisSemester = 'GANJIL', excludeId) => {
  const where = { nama, jenisSemester };
  if (excludeId) where.id = { [Op.ne]: excludeId };
  const existing = await TahunAjaran.findOne({ where });
  if (existing) throw new ApiError(409, `Tahun ajaran ${nama} ${jenisSemester} sudah ada`);
};

const createTahunAjaran = async (payload, actorId) => {
  await ensureUniqueNama(payload.nama, payload.jenisSemester);
  return TahunAjaran.create({ ...payload, createdBy: actorId, updatedBy: actorId });
};

const updateTahunAjaran = async (id, payload, actorId) => {
  const tahunAjaran = await getTahunAjaranById(id);
  if (payload.nama || payload.jenisSemester) {
    await ensureUniqueNama(payload.nama ?? tahunAjaran.nama, payload.jenisSemester ?? tahunAjaran.jenisSemester, id);
  }
  await tahunAjaran.update({ ...payload, updatedBy: actorId });
  return tahunAjaran;
};

const deleteTahunAjaran = async (id, actorId) => {
  const tahunAjaran = await getTahunAjaranById(id);
  await tahunAjaran.update({ isDelete: true, updatedBy: actorId });
};

/**
 * "Naikkan semester" di sistem ini pakai pendekatan calculated (bukan kolom semester yang
 * di-increment) — semester mahasiswa selalu dihitung on-the-fly dari periode masuk vs periode
 * tahun ajaran yang aktif (lihat mahasiswaPortal.service.js#getSemesterBerjalan &
 * utils/hitungSemester.js). Jadi TRIGGER kenaikan semester ya perpindahan tahun ajaran aktif
 * ini sendiri — begitu tahun ajaran baru diaktifkan, semester seluruh mahasiswa otomatis naik
 * tanpa perlu di-update satu-satu.
 *
 * Yang dilakukan fungsi ini SEKALI per transisi periode (bukan setiap kali dipanggil — memanggil
 * ulang pada tahun ajaran yang sudah aktif ditolak, supaya jumlahSemesterCuti di bawah tidak
 * ke-increment berkali-kali untuk transisi yang sama):
 *  1. Pastikan hanya SATU tahun ajaran yang aktif pada satu waktu (sebelumnya tidak dipaksakan).
 *  2. Mahasiswa yang sedang cuti (statusKeluar = CUTI) di-skip dari "kenaikan" — TAPI
 *     jumlahSemesterCuti mereka otomatis ditambah 1 supaya ke-track otomatis tiap periode
 *     cuti dilalui, tidak lagi mengandalkan admin menghitung manual.
 *  3. Kembalikan laporan dampaknya: berapa mahasiswa aktif, siapa yang cuti-counternya baru
 *     ditambah, dan siapa saja yang semester barunya sudah melebihi batas wajar masa studi —
 *     supaya BAAK/prodi bisa meninjau manual (evaluasi DO dsb), BUKAN otomatis mengubah status
 *     mahasiswa manapun.
 */
const activateTahunAjaran = async (id, actorId) => {
  const tahunAjaran = await getTahunAjaranById(id);
  const sebelumnyaAktif = await TahunAjaran.findOne({ where: { isActive: true } });
  if (sebelumnyaAktif && sebelumnyaAktif.id === tahunAjaran.id) {
    throw new ApiError(400, 'Tahun ajaran ini sudah aktif');
  }

  // Counter cuti hanya ditambah saat periode ini PERTAMA kali diaktifkan (cutiDiprosesAt masih
  // kosong). Mengaktifkan ulang periode yang pernah aktif (mis. bolak-balik 2026/2027 ↔ 2027/2028)
  // tidak menambah lagi, karena tidak ada periode cuti baru yang benar-benar dilalui.
  const cutiSudahDiproses = !!tahunAjaran.cutiDiprosesAt;
  let mahasiswaCuti = [];

  await sequelize.transaction(async (transaction) => {
    await TahunAjaran.update(
      { isActive: false, updatedBy: actorId },
      { where: { isActive: true, id: { [Op.ne]: id } }, transaction }
    );
    await tahunAjaran.update(
      { isActive: true, updatedBy: actorId, ...(cutiSudahDiproses ? {} : { cutiDiprosesAt: new Date() }) },
      { transaction }
    );

    if (cutiSudahDiproses) return;
    // Mahasiswa sedang cuti: jumlahSemesterCuti otomatis bertambah 1 untuk periode yang baru saja
    // dilalui, dilakukan sebagai satu bulk update (bukan loop per-mahasiswa).
    mahasiswaCuti = await Mahasiswa.findAll({
      where: { isActive: true, statusKeluar: 'CUTI' },
      attributes: ['id', 'nim', 'namaLengkap', 'jumlahSemesterCuti'],
      transaction,
    });
    if (mahasiswaCuti.length) {
      await Mahasiswa.increment('jumlahSemesterCuti', {
        by: 1,
        where: { id: mahasiswaCuti.map((m) => m.id) },
        transaction,
      });
    }
  });

  const cutiDiproses = mahasiswaCuti
    .map((m) => ({ id: m.id, nim: m.nim, namaLengkap: m.namaLengkap, jumlahSemesterCutiBaru: m.jumlahSemesterCuti + 1 }))
    .sort((a, b) => a.nim.localeCompare(b.nim));

  const mahasiswaAktif = await Mahasiswa.findAll({
    where: { isActive: true, statusKeluar: null },
    // required: false wajib — tahunAjaranId & jurusanId nullable (lihat catatan sama di
    // jadwalKuliah.service.js & mahasiswaPortal.service.js), tanpa ini mahasiswa tanpa relasi
    // tsb hilang dari hasil.
    include: [
      { model: TahunAjaran, as: 'tahunAjaran', required: false },
      { model: Jurusan, as: 'jurusan', required: false, attributes: ['id', 'jenjangPendidikan'] },
    ],
  });

  // Yang sudah yudisium = sudah lulus, tidak perlu ditinjau lagi.
  const sudahLulus = new Set(
    (await Yudisium.findAll({ attributes: ['mahasiswaId'], raw: true })).map((y) => y.mahasiswaId)
  );

  const melebihiMasaStudi = mahasiswaAktif
    .filter((mhs) => !sudahLulus.has(mhs.id))
    .map((mhs) => {
      const maxSemesterWajar = maxSemesterWajarForJenjang(mhs.jurusan?.jenjangPendidikan);
      return {
        id: mhs.id,
        nim: mhs.nim,
        namaLengkap: mhs.namaLengkap,
        semester: resolveSemesterMahasiswa(mhs, tahunAjaran),
        maxSemesterWajar,
      };
    })
    .filter((mhs) => mhs.semester > mhs.maxSemesterWajar)
    .sort((a, b) => b.semester - a.semester);

  return {
    tahunAjaran: await getTahunAjaranById(id),
    totalMahasiswaAktif: mahasiswaAktif.length,
    cutiSudahDiproses,
    cutiDiproses,
    melebihiMasaStudi,
  };
};

const hariIni = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });

/**
 * Tindak lanjut mahasiswa yang melebihi masa studi (dipilih dari modal hasil aktivasi):
 *  - LULUS    → dibuatkan data yudisium (tanggal yudisium = hari ini). Status "lulus" di sistem ini
 *               dibaca dari tabel yudisium (lihat dosenDashboard/simStudentBody), jadi tidak ada
 *               kolom status yang diubah; No. SK dsb dilengkapi kemudian di menu Yudisium.
 *  - NONAKTIF → statusKeluar = HABIS_MASA_STUDI, tanggalKeluar = hari ini.
 * Mahasiswa yang sudah yudisium / sudah berstatus keluar dilewati (tidak ditimpa).
 */
const tindakLanjutMasaStudi = async ({ mahasiswaIds, aksi }, actorId) => {
  const ids = [...new Set(mahasiswaIds)];
  const tanggal = hariIni();

  return sequelize.transaction(async (transaction) => {
    const [mahasiswa, yudisium] = await Promise.all([
      Mahasiswa.findAll({ where: { id: ids }, attributes: ['id', 'statusKeluar'], transaction }),
      Yudisium.findAll({ where: { mahasiswaId: ids }, attributes: ['mahasiswaId'], raw: true, transaction }),
    ]);
    const sudahYudisium = new Set(yudisium.map((y) => y.mahasiswaId));
    const target = mahasiswa.filter((m) => !m.statusKeluar && !sudahYudisium.has(m.id)).map((m) => m.id);

    if (target.length) {
      if (aksi === 'LULUS') {
        await Yudisium.bulkCreate(
          target.map((mahasiswaId) => ({ mahasiswaId, tanggalYudisium: tanggal, createdBy: actorId, updatedBy: actorId })),
          { transaction }
        );
      } else {
        await Mahasiswa.update(
          {
            statusKeluar: 'HABIS_MASA_STUDI',
            tanggalKeluar: tanggal,
            alasanKeluar: 'Melebihi batas masa studi (ditetapkan saat aktivasi tahun ajaran)',
          },
          { where: { id: target }, transaction }
        );
      }
    }

    return { aksi, diproses: target, dilewati: ids.filter((id) => !target.includes(id)) };
  });
};

module.exports = {
  tindakLanjutMasaStudi,
  listTahunAjaran,
  getTahunAjaranById,
  createTahunAjaran,
  updateTahunAjaran,
  deleteTahunAjaran,
  activateTahunAjaran,
};
