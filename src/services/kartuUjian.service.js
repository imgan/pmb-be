const { Krs, KrsDetail, JadwalKuliah, JadwalUjian, Dosen, Mahasiswa } = require('../models');
const ApiError = require('../utils/ApiError');
const { formatTahunAjaran } = require('../utils/tahunAjaran');
const { getKampus } = require('./kampus.service');
const { getSemesterBerjalan } = require('./mahasiswaPortal.service');
const { getAksesMahasiswa } = require('./batasTagihanAkademik.service');

/**
 * Kartu Ujian (UTS / UAS) mahasiswa — portal Mahasiswa → Cetak.
 * Isi: mata kuliah dari KRS DISETUJUI pada tahun akademik aktif + jadwal ujian (tanggal) dari isian Prodi/Dosen.
 * Syarat cetak: lolos batas pembayaran akademik prodi (UTS = minBayarUts, UAS = minBayarUas, default 100%).
 * Ruangan & nomor meja ujian belum ada datanya → dicetak kosong untuk diisi panitia; ruangan kelas per mata kuliah
 * (jadwal kuliah) ikut dicetak di tabel.
 */

const JENIS = {
  UTS: { judul: 'KARTU UJIAN TENGAH SEMESTER', label: 'UTS', akses: 'uts' },
  UAS: { judul: 'KARTU UJIAN AKHIR SEMESTER', label: 'UAS', akses: 'uas' },
};

const ROMAWI = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV'];
const ANGKA = ['', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas', 'Dua Belas', 'Tiga Belas', 'Empat Belas'];
const labelSemester = (n) => (n && ROMAWI[n] ? `${ROMAWI[n]} (${ANGKA[n]})` : n ? String(n) : '-');

const namaDosen = (d) => (d ? [d.namaLengkap, d.gelar].filter(Boolean).join(', ') : null);

const jenisValid = (jenis) => {
  const key = String(jenis || '').toUpperCase();
  if (!JENIS[key]) throw new ApiError(400, 'Jenis ujian harus UTS atau UAS');
  return key;
};

/**
 * Data kartu ujian mahasiswa + status boleh cetak.
 * @returns {Promise<object>} { jenis, judul, bolehCetak, pesanCekal, mahasiswa, tahunAkademik, semester, kampus, matakuliah[] }
 */
const getKartuUjianData = async (mahasiswaId, jenisRaw) => {
  const jenis = jenisValid(jenisRaw);
  const mahasiswa = await Mahasiswa.scope(['defaultScope', 'withPhoto']).findByPk(mahasiswaId, {
    include: [{ association: 'jurusan' }, { association: 'golonganKelas' }],
  });
  if (!mahasiswa) throw new ApiError(404, 'Mahasiswa tidak ditemukan');
  if (!mahasiswa.isActive || mahasiswa.statusKeluar) throw new ApiError(403, 'Kartu ujian hanya untuk mahasiswa dengan status aktif');

  const [{ semester, tahunAjaranAktif }, kampus, akses] = await Promise.all([
    getSemesterBerjalan(mahasiswa.id),
    getKampus(),
    getAksesMahasiswa(mahasiswa),
  ]);
  const syarat = akses[JENIS[jenis].akses];

  const krs = await Krs.findOne({
    where: { mahasiswaId: mahasiswa.id, tahunAjaranId: tahunAjaranAktif.id, status: 'DISETUJUI' },
    include: [
      {
        model: KrsDetail,
        as: 'detailList',
        include: [
          {
            model: JadwalKuliah,
            as: 'kelasKuliah',
            include: [
              { model: Dosen.unscoped(), as: 'dosenKordinator', attributes: ['id', 'namaLengkap', 'gelar'], required: false },
              { model: Dosen.unscoped(), as: 'dosenPengampu', attributes: ['id', 'namaLengkap', 'gelar'], through: { attributes: [] }, required: false },
            ],
          },
        ],
      },
    ],
  });
  const kelasList = (krs?.detailList ?? []).map((d) => d.kelasKuliah).filter(Boolean);
  const ujian = kelasList.length ? await JadwalUjian.findAll({ where: { jadwalKuliahId: kelasList.map((k) => k.id), jenisUjian: jenis } }) : [];
  const ujianBy = new Map(ujian.map((u) => [u.jadwalKuliahId, u]));

  const matakuliah = kelasList
    .map((k) => {
      const u = ujianBy.get(k.id);
      const dosen = namaDosen(k.dosenKordinator) ?? namaDosen(k.dosenPengampu?.[0]);
      return {
        jadwalKuliahId: k.id,
        kode: k.kodeMataKuliah,
        nama: k.namaMataKuliah,
        sksTeori: k.sksTeori ?? 0,
        // Kolom P di kartu = praktik + lab.
        sksPraktik: (k.sksPraktik ?? 0) + (k.sksLab ?? 0),
        ruangan: k.ruangan || null,
        dosen,
        tanggal: u?.tanggal ?? null,
        status: u?.status ?? null,
        sifat: u?.sifat ?? null,
      };
    })
    // Urut tanggal ujian (yang belum dijadwalkan di akhir), lalu kode mata kuliah.
    .sort((a, b) => (a.tanggal || '9999').localeCompare(b.tanggal || '9999') || String(a.kode).localeCompare(String(b.kode)));

  let pesanCekal = null;
  if (!krs) pesanCekal = `KRS ${formatTahunAjaran(tahunAjaranAktif)} Anda belum disetujui, kartu ${JENIS[jenis].label} belum bisa dicetak.`;
  else if (!syarat.diizinkan) pesanCekal = syarat.pesan;
  return {
    jenis,
    judul: JENIS[jenis].judul,
    bolehCetak: !pesanCekal,
    pesanCekal,
    syaratPembayaran: { aktif: syarat.aktif, minBayar: syarat.minBayar, persenDibayar: akses.tagihanSemester > 0 ? Math.round(akses.persenDibayar * 100) / 100 : null },
    tahunAkademik: tahunAjaranAktif.nama,
    jenisSemester: tahunAjaranAktif.jenisSemester,
    semester,
    semesterLabel: labelSemester(semester),
    mahasiswa: {
      nim: mahasiswa.nim,
      namaLengkap: mahasiswa.namaLengkap,
      // "Diploma Tiga" + "D3 Farmasi" → "Diploma Tiga Farmasi" (singkatan jenjang di nama prodi dibuang).
      programStudi:
        [mahasiswa.jurusan?.jenjangPendidikan, String(mahasiswa.jurusan?.namaJurusan ?? '').replace(/^(D[1-4]|S[1-3]|Sarjana Terapan)\s+/i, '')]
          .filter(Boolean)
          .join(' ') || null,
      kelas: mahasiswa.golonganKelas?.namaKelas ?? null,
      photo: mahasiswa.photo ?? null,
    },
    kampus: kampus ? { namaKampus: kampus.namaKampus, alamat: kampus.alamat, telepon: kampus.telepon, email: kampus.email, logoUrl: kampus.logoUrl } : null,
    matakuliah,
  };
};

module.exports = { JENIS, jenisValid, getKartuUjianData };
