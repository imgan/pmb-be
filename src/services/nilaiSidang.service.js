const { Op } = require('sequelize');
const { sequelize, PendaftarSidang, NilaiSidang, JadwalSidang, Mahasiswa, Yudisium } = require('../models');
const ApiError = require('../utils/ApiError');
const { gradeFor } = require('../utils/gradeScale');

// Urutan peran = urutan baris di Rekapitulasi Nilai Sidang.
const PERAN_LIST = ['PEMBIMBING_1', 'PEMBIMBING_2', 'PENGUJI_1', 'PENGUJI_2'];

/**
 * Peran dosen pada satu pendaftar sidang. Pembimbing dari PendaftarSidang, penguji dari
 * JadwalSidang (baru menyimpan satu penguji, jadi PENGUJI_2 belum bisa dimiliki siapa pun).
 */
const dosenIdByPeran = (pendaftar) => ({
  PEMBIMBING_1: pendaftar.pembimbing1Id ?? null,
  PEMBIMBING_2: pendaftar.pembimbing2Id ?? null,
  PENGUJI_1: pendaftar.jadwalSidang?.dosenPengujiId ?? null,
  PENGUJI_2: null,
});

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Nilai akhir = rata-rata nilai dari semua peran yang punya dosen. Baru dihitung bila seluruh
 * dosen tsb sudah menginput nilai — rata-rata parsial akan menyesatkan di dokumen resmi.
 */
const hitungNilaiAkhir = (pendaftar, nilaiList) => {
  const peranTerisi = Object.entries(dosenIdByPeran(pendaftar))
    .filter(([, dosenId]) => dosenId)
    .map(([peran]) => peran);
  if (!peranTerisi.length) return null;
  const byPeran = new Map(nilaiList.map((n) => [n.peran, n]));
  if (!peranTerisi.every((p) => byPeran.has(p))) return null;
  const nilai = round2(peranTerisi.reduce((sum, p) => sum + byPeran.get(p).nilai, 0) / peranTerisi.length);
  return { nilai, grade: gradeFor(nilai) };
};

const includeJadwal = { model: JadwalSidang, as: 'jadwalSidang', attributes: ['id', 'tanggal', 'jam', 'ruangan', 'dosenPengujiId'] };

/** Daftar mahasiswa yang dibimbing/diuji dosen, satu baris per (pendaftar, peran dosen). */
const listForDosen = async (dosenId) => {
  const pendaftarList = await PendaftarSidang.findAll({
    where: {
      [Op.or]: [
        { pembimbing1Id: dosenId },
        { pembimbing2Id: dosenId },
        { '$jadwalSidang.dosen_penguji_id$': dosenId },
      ],
    },
    include: [
      includeJadwal,
      { model: Mahasiswa, as: 'mahasiswa', attributes: ['id', 'nim', 'namaLengkap'] },
      { model: NilaiSidang, as: 'nilaiSidangList', required: false },
    ],
    order: [['id', 'DESC']],
  });

  return pendaftarList.flatMap((p) => {
    const byPeran = dosenIdByPeran(p);
    return PERAN_LIST.filter((peran) => byPeran[peran] === dosenId).map((peran) => {
      const nilai = p.nilaiSidangList.find((n) => n.peran === peran);
      return {
        pendaftarSidangId: p.id,
        peran,
        judul: p.judul,
        mahasiswa: p.mahasiswa,
        jadwalSidang: p.jadwalSidang
          ? { tanggal: p.jadwalSidang.tanggal, jam: p.jadwalSidang.jam, ruangan: p.jadwalSidang.ruangan }
          : null,
        nilai: nilai?.nilai ?? null,
        grade: nilai?.grade ?? null,
      };
    });
  });
};

/** Simpan/ubah nilai; dosen hanya boleh menilai peran yang memang miliknya. */
const saveForDosen = async (dosenId, pendaftarSidangId, { peran, nilai }) => {
  const pendaftar = await PendaftarSidang.findByPk(pendaftarSidangId, { include: [includeJadwal] });
  if (!pendaftar) throw new ApiError(404, 'Pendaftar sidang tidak ditemukan');
  if (dosenIdByPeran(pendaftar)[peran] !== dosenId) {
    throw new ApiError(403, 'Anda tidak terdaftar sebagai dosen dengan peran ini pada sidang tersebut');
  }

  const values = { dosenId, nilai, grade: gradeFor(nilai) };
  const yudisium = await sequelize.transaction(async (transaction) => {
    const existing = await NilaiSidang.findOne({ where: { pendaftarSidangId, peran }, transaction });
    if (existing) await existing.update(values, { transaction });
    else await NilaiSidang.create({ pendaftarSidangId, peran, ...values }, { transaction });
    return sinkronYudisium(pendaftar, transaction);
  });
  return { pendaftarSidangId: Number(pendaftarSidangId), peran, nilai, grade: values.grade, yudisium };
};

/** Nilai akhir sidang minimal untuk dinyatakan lulus sidang (grade C ke atas; D/E tidak lulus). */
const NILAI_MIN_LULUS_SIDANG = 55;

/**
 * Yudisium otomatis dari hasil sidang — dijalankan setiap kali nilai sidang disimpan:
 *  - Nilai akhir lengkap & >= 55 dan mahasiswa belum punya yudisium → dibuatkan yudisium
 *    (tanggal yudisium = tanggal sidang, judul & pembimbing dari pendaftaran sidang). No. SK, PIN
 *    dsb tetap dilengkapi BAAK/Prodi di menu Yudisium.
 *  - Yudisium otomatis dari sidang ini yang masih ada → judul & pembimbing diselaraskan.
 *  - Nilai dikoreksi jadi < 55 → yudisium otomatis dari sidang ini ditarik, selama No. SK belum diisi
 *    (sudah ber-SK = sudah resmi, diurus manual).
 *  - Yudisium yang dibuat manual (pendaftarSidangId kosong) tidak pernah disentuh.
 * Return: 'DIBUAT' | 'DIPERBARUI' | 'DITARIK' | null (tidak ada perubahan).
 */
const sinkronYudisium = async (pendaftar, transaction) => {
  const nilaiList = await NilaiSidang.findAll({ where: { pendaftarSidangId: pendaftar.id }, transaction });
  const akhir = hitungNilaiAkhir(pendaftar, nilaiList);
  if (!akhir) return null; // belum semua dosen menilai
  const lulus = akhir.nilai >= NILAI_MIN_LULUS_SIDANG;
  const existing = await Yudisium.findOne({ where: { mahasiswaId: pendaftar.mahasiswaId }, transaction });
  const dariSidangIni = existing && existing.pendaftarSidangId === pendaftar.id;

  if (lulus && !existing) {
    await Yudisium.create(
      {
        mahasiswaId: pendaftar.mahasiswaId,
        pendaftarSidangId: pendaftar.id,
        judul: pendaftar.judul,
        pembimbing1Id: pendaftar.pembimbing1Id,
        pembimbing2Id: pendaftar.pembimbing2Id,
        tanggalYudisium: pendaftar.jadwalSidang?.tanggal ?? new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }),
      },
      { transaction }
    );
    return 'DIBUAT';
  }
  if (lulus && dariSidangIni) {
    await existing.update(
      { judul: pendaftar.judul, pembimbing1Id: pendaftar.pembimbing1Id, pembimbing2Id: pendaftar.pembimbing2Id },
      { transaction }
    );
    return 'DIPERBARUI';
  }
  if (!lulus && dariSidangIni && !existing.noSk) {
    await existing.destroy({ transaction });
    return 'DITARIK';
  }
  return null;
};

/** Nilai per peran (urut PERAN_LIST) + nilai akhir, untuk Rekapitulasi Nilai Sidang. */
const getRekap = async (pendaftar) => {
  const nilaiList = await NilaiSidang.findAll({ where: { pendaftarSidangId: pendaftar.id } });
  const byPeran = new Map(nilaiList.map((n) => [n.peran, n]));
  return {
    perPeran: PERAN_LIST.map((peran) => {
      const n = byPeran.get(peran);
      return n ? { nilai: n.nilai, grade: n.grade } : null;
    }),
    nilaiAkhir: hitungNilaiAkhir(pendaftar, nilaiList),
  };
};

/**
 * Sekali jalan untuk data lama: proses semua pendaftar sidang yang nilainya sudah lengkap (dipakai oleh
 * scripts/sinkron-yudisium-dari-sidang.js). Aman diulang — yang sudah punya yudisium hanya diselaraskan.
 */
const sinkronSemuaYudisium = async () => {
  const pendaftarList = await PendaftarSidang.findAll({ include: [includeJadwal], order: [['id', 'ASC']] });
  const hasil = { DIBUAT: 0, DIPERBARUI: 0, DITARIK: 0 };
  for (const p of pendaftarList) {
    const r = await sequelize.transaction((transaction) => sinkronYudisium(p, transaction));
    if (r) hasil[r] += 1;
  }
  return { totalPendaftar: pendaftarList.length, ...hasil };
};

module.exports = {
  PERAN_LIST,
  NILAI_MIN_LULUS_SIDANG,
  dosenIdByPeran,
  includeJadwal,
  listForDosen,
  saveForDosen,
  getRekap,
  sinkronYudisium,
  sinkronSemuaYudisium,
};
