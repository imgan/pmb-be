const sharp = require('sharp');
const {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  AlignmentType,
  BorderStyle,
  ImageRun,
  VerticalAlign,
} = require('docx');
const { KontrakKuliah, JadwalKuliah, MataKuliah, Kurikulum, Jurusan, Dosen, TahunAjaran, Krs, KrsDetail, Cpmk } = require('../models');
const ApiError = require('../utils/ApiError');
const { formatTahunAjaran } = require('../utils/tahunAjaran');
const { findJadwalKuliahIdsForDosen } = require('./dosenPortal.service');
const { getKampus } = require('./kampus.service');
const { GRADE_RANGES, GRADE_BOBOT } = require('../utils/gradeScale');

/**
 * Kontrak perkuliahan per kelas (jadwal kuliah). Dosen pengampu/koordinator mengunduh template Word yang sudah terisi
 * identitas kelas, melengkapinya, lalu mengunggah file final (PDF/Word). Mahasiswa melihat kontrak kelas di KRS-nya.
 */

const MAKS_BYTE = 10 * 1024 * 1024;
const MIME_DIIZINKAN = {
  'application/pdf': 'PDF',
  'application/msword': 'Word',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'Word',
};

const includeKelas = [
  {
    model: MataKuliah,
    as: 'mataKuliah',
    required: false,
    include: [{ model: Kurikulum, as: 'kurikulum', required: false, include: [{ model: Jurusan, as: 'jurusan', attributes: ['id', 'namaJurusan'], required: false }] }],
  },
  { model: Dosen, as: 'dosenKordinator', attributes: ['id', 'namaLengkap', 'gelar', 'telpHp', 'noWhatsapp'], required: false },
  { model: TahunAjaran, as: 'tahunAjaran', required: false },
];

const namaDosen = (d) => (d ? [d.namaLengkap, d.gelar].filter(Boolean).join(', ') : '-');

const ringkasKelas = (j, kontrak) => ({
  jadwalKuliahId: j.id,
  kodeMataKuliah: j.kodeMataKuliah,
  namaMataKuliah: j.namaMataKuliah,
  sks: j.sks ?? j.mataKuliah?.sks ?? null,
  semester: j.semester ?? j.mataKuliah?.semester ?? null,
  kelas: j.kelas,
  prodi: j.mataKuliah?.kurikulum?.jurusan?.namaJurusan ?? null,
  tahunAjaran: formatTahunAjaran(j.tahunAjaran),
  dosen: namaDosen(j.dosenKordinator),
  kontrak: kontrak ? { fileName: kontrak.fileName, ukuran: kontrak.ukuran, diunggahPada: kontrak.updatedAt } : null,
});

const petaKontrak = async (jadwalIds) =>
  new Map((jadwalIds.length ? await KontrakKuliah.findAll({ where: { jadwalKuliahId: jadwalIds } }) : []).map((k) => [k.jadwalKuliahId, k]));

// ---------- Dosen ----------

const kelasMilikDosen = async (dosenId, jadwalKuliahId) => {
  const ids = await findJadwalKuliahIdsForDosen(dosenId);
  if (!ids.includes(Number(jadwalKuliahId))) throw new ApiError(403, 'Anda tidak mengampu kelas ini');
  const kelas = await JadwalKuliah.findByPk(jadwalKuliahId, { include: includeKelas });
  if (!kelas) throw new ApiError(404, 'Kelas tidak ditemukan');
  return kelas;
};

const uploadKontrak = async (dosenId, jadwalKuliahId, { fileName, file }) => {
  await kelasMilikDosen(dosenId, jadwalKuliahId);
  const mime = String(file).match(/^data:([^;]+);base64,/)?.[1];
  if (!MIME_DIIZINKAN[mime]) throw new ApiError(400, 'File kontrak harus berformat PDF atau Word (.doc/.docx)');
  const ukuran = Math.floor((String(file).length - String(file).indexOf(',') - 1) * 0.75);
  if (ukuran > MAKS_BYTE) throw new ApiError(400, 'Ukuran file kontrak maksimal 10 MB');
  const ada = await KontrakKuliah.findOne({ where: { jadwalKuliahId } });
  if (ada) await ada.update({ fileName, file, ukuran, diunggahOleh: dosenId });
  else await KontrakKuliah.create({ jadwalKuliahId, fileName, file, ukuran, diunggahOleh: dosenId });
  const kelas = await JadwalKuliah.findByPk(jadwalKuliahId, { include: includeKelas });
  return ringkasKelas(kelas, await KontrakKuliah.findOne({ where: { jadwalKuliahId } }));
};

const hapusKontrak = async (dosenId, jadwalKuliahId) => {
  await kelasMilikDosen(dosenId, jadwalKuliahId);
  const n = await KontrakKuliah.destroy({ where: { jadwalKuliahId } });
  if (!n) throw new ApiError(404, 'Kontrak kuliah belum diunggah');
};

/** File kontrak sebagai { buffer, mime, fileName }. */
const bacaFile = async (jadwalKuliahId) => {
  const kontrak = await KontrakKuliah.scope('withFile').findOne({ where: { jadwalKuliahId } });
  if (!kontrak) throw new ApiError(404, 'Kontrak kuliah untuk kelas ini belum diunggah dosen');
  const [kepala, isi] = kontrak.file.split(',');
  return { buffer: Buffer.from(isi, 'base64'), mime: kepala.match(/data:([^;]+)/)?.[1] ?? 'application/octet-stream', fileName: kontrak.fileName };
};

/** Info kontrak satu kelas (tab Kontrak Kuliah di detail kelas). Kepemilikan dicek pemanggil. */
const getKontrakKelas = async (jadwalKuliahId) => {
  const kelas = await JadwalKuliah.findByPk(jadwalKuliahId, { include: includeKelas });
  if (!kelas) throw new ApiError(404, 'Kelas tidak ditemukan');
  return ringkasKelas(kelas, await KontrakKuliah.findOne({ where: { jadwalKuliahId } }));
};

const getKontrakKelasDosen = async (dosenId, jadwalKuliahId) => {
  await kelasMilikDosen(dosenId, jadwalKuliahId);
  return getKontrakKelas(jadwalKuliahId);
};

const unduhKontrakDosen = async (dosenId, jadwalKuliahId) => {
  await kelasMilikDosen(dosenId, jadwalKuliahId);
  return bacaFile(jadwalKuliahId);
};

// ---------- Mahasiswa ----------

/** Kelas di KRS mahasiswa (semua periode, terbaru dulu) beserta ketersediaan kontraknya. */
const listKelasMahasiswa = async (mahasiswaId) => {
  const detail = await KrsDetail.findAll({
    include: [
      { model: Krs, as: 'krs', where: { mahasiswaId }, attributes: ['id', 'status', 'semester'], required: true },
      { model: JadwalKuliah, as: 'kelasKuliah', include: includeKelas, required: true },
    ],
  });
  const kelasMap = new Map(detail.map((d) => [d.kelasKuliah.id, d.kelasKuliah]));
  const kontrak = await petaKontrak([...kelasMap.keys()]);
  return [...kelasMap.values()]
    .sort((a, b) => (b.tahunAjaran?.tahunMulai ?? 0) - (a.tahunAjaran?.tahunMulai ?? 0) || String(b.tahunAjaran?.jenisSemester).localeCompare(String(a.tahunAjaran?.jenisSemester)) || a.namaMataKuliah.localeCompare(b.namaMataKuliah))
    .map((j) => ringkasKelas(j, kontrak.get(j.id)));
};

const unduhKontrakMahasiswa = async (mahasiswaId, jadwalKuliahId) => {
  const ada = await KrsDetail.count({ where: { jadwalKuliahId }, include: [{ model: Krs, as: 'krs', where: { mahasiswaId }, required: true }] });
  if (!ada) throw new ApiError(403, 'Kelas ini tidak ada di KRS Anda');
  return bacaFile(jadwalKuliahId);
};

// ---------- Template Word ----------

const FONT = 'Times New Roman';
const t = (text, opt = {}) => new TextRun({ text, font: FONT, size: opt.size ?? 22, bold: opt.bold, italics: opt.italics, color: opt.color });
const p = (children, opt = {}) =>
  new Paragraph({ children: [].concat(children).map((c) => (typeof c === 'string' ? t(c) : c)), alignment: opt.align, spacing: { after: opt.after ?? 80, before: opt.before ?? 0 }, bullet: opt.bullet, numbering: opt.numbering, keepNext: opt.keepNext, keepLines: opt.keepNext });
const petunjuk = (text) => p(t(text, { italics: true, color: '808080' }));
const garis = { style: BorderStyle.SINGLE, size: 6, color: '000000' };
const tanpaGaris = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const semuaGaris = { top: garis, bottom: garis, left: garis, right: garis };
const tanpaBorder = { top: tanpaGaris, bottom: tanpaGaris, left: tanpaGaris, right: tanpaGaris, insideHorizontal: tanpaGaris, insideVertical: tanpaGaris };

/** Isi sel: paragraf/tabel apa adanya, teks jadi paragraf; Word mewajibkan sel diakhiri paragraf (mis. setelah tabel). */
const isiSel = (isi, opt) => {
  const anak = [].concat(isi).map((x) => (x instanceof Paragraph || x instanceof Table ? x : p(typeof x === 'string' ? t(x, { bold: opt.bold }) : x, { align: opt.align, after: 40, keepNext: opt.keepNext })));
  if (anak[anak.length - 1] instanceof Table) anak.push(new Paragraph({ children: [] }));
  return anak;
};

const sel = (isi, opt = {}) =>
  new TableCell({
    children: isiSel(isi, opt),
    width: opt.width ? { size: opt.width, type: WidthType.PERCENTAGE } : undefined,
    borders: opt.borders ?? semuaGaris,
    shading: opt.shade ? { fill: opt.shade } : undefined,
    verticalAlign: opt.atas ? VerticalAlign.TOP : VerticalAlign.CENTER,
    columnSpan: opt.span,
    // Jarak isi ke garis kotak (sel tanpa garis tidak perlu).
    margins: opt.borders === tanpaBorder ? undefined : { top: 60, bottom: 60, left: 110, right: 110 },
  });

/** Kotak isian satu kolom (pengganti kotak bergaris di contoh kontrak). */
const kotak = (paragraf) => new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [new TableRow({ children: [sel(paragraf)] })] });
const judulBagian = (teks) => p(t(teks, { bold: true }), { before: 240, after: 80, keepNext: true });

/** Logo kampus (data URL) -> ImageRun setinggi 60 px dengan rasio asli. */
/** Lambang kampus (data URL) sebagai ImageRun setinggi 80 px; logo wordmark dipotong ke perisainya seperti kop PDF. */
const logoEmblem = async (logoUrl) => {
  if (!logoUrl) return null;
  try {
    const [kepala, isi] = logoUrl.split(',');
    let data = Buffer.from(isi ?? kepala, 'base64');
    let { width, height } = await sharp(data).metadata();
    if (width / height > 1.5) {
      data = await sharp(data).extract({ left: 0, top: 0, width: Math.min(width, Math.round(height * 0.9)), height }).png().toBuffer();
      ({ width, height } = await sharp(data).metadata());
    } else data = await sharp(data).png().toBuffer();
    const tinggi = 80;
    return new ImageRun({ type: 'png', data, transformation: { width: Math.round((width / height) * tinggi), height: tinggi } });
  } catch {
    return null;
  }
};

const buildTemplate = async (dosenId, jadwalKuliahId) => {
  const kelas = await kelasMilikDosen(dosenId, jadwalKuliahId);
  const [kampus, cpmk] = await Promise.all([
    getKampus(),
    kelas.mataKuliahId ? Cpmk.findAll({ where: { mataKuliahId: kelas.mataKuliahId }, attributes: ['kode', 'deskripsi'], order: [['kode', 'ASC']] }) : [],
  ]);
  const info = ringkasKelas(kelas);
  const dosen = kelas.dosenKordinator;
  const namaKampus = (kampus?.namaKampus || 'Perguruan Tinggi').toUpperCase();
  const logo = await logoEmblem(kampus?.logoUrl);

  // Kop seperti PDF lain (utils/pdfKop.js): lambang di kiri; nama kampus, alamat & kontak rata tengah di sebelahnya.
  const LEBAR_ISI = 11906 - 1300 - 1100;
  const LEBAR_LOGO = logo ? 1350 : 0;
  const baris = (teks, opt = {}) => p(t(teks, { size: opt.size ?? 16, bold: opt.bold }), { align: AlignmentType.CENTER, after: opt.after ?? 0 });
  const kop = [
    new Table({
      width: { size: LEBAR_ISI, type: WidthType.DXA },
      columnWidths: logo ? [LEBAR_LOGO, LEBAR_ISI - LEBAR_LOGO] : [LEBAR_ISI],
      borders: tanpaBorder,
      rows: [
        new TableRow({
          children: [
            ...(logo ? [new TableCell({ children: [p(logo, { after: 0 })], width: { size: LEBAR_LOGO, type: WidthType.DXA }, borders: tanpaBorder, verticalAlign: VerticalAlign.CENTER })] : []),
            new TableCell({
              width: { size: LEBAR_ISI - LEBAR_LOGO, type: WidthType.DXA },
              borders: tanpaBorder,
              verticalAlign: VerticalAlign.CENTER,
              children: [
                baris(namaKampus, { size: 32, bold: true, after: 20 }),
                ...(kampus?.alamat ? [baris(kampus.alamat, { size: 17 })] : []),
                baris([kampus?.telepon ? `Telp : ${kampus.telepon}` : null, 'Website : www.poltekbhaktikartini.ac.id', kampus?.email ? `Email : ${kampus.email}` : null].filter(Boolean).join('   '), { size: 18 }),
              ],
            }),
          ],
        }),
      ],
    }),
  ];
  const garisKop = new Paragraph({ children: [], spacing: { before: 80, after: 0 }, border: { bottom: { style: BorderStyle.THICK, size: 18, color: '000000', space: 1 } } });

  const identitas = [
    ['Nama Mata Kuliah', info.namaMataKuliah],
    ['Kode Mata Kuliah', info.kodeMataKuliah],
    ['Bobot SKS', info.sks ?? ''],
    ['Semester', info.semester ?? ''],
    ['Program Studi', info.prodi ?? ''],
    ['Kelas', info.kelas],
    ['Tahun Akademik', info.tahunAjaran ?? ''],
    ['Dosen', info.dosen],
    ['No. Telp. Dosen', dosen?.telpHp || dosen?.noWhatsapp || ''],
    ['Mahasiswa (Ketua Kelas)', ''],
    ['Telp. Mahasiswa (Ketua Kelas)', ''],
  ];
  const tabelIdentitas = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: tanpaBorder,
    rows: identitas.map(([k, v]) => new TableRow({ children: [sel(k, { width: 35, borders: tanpaBorder }), sel(`: ${v === '' ? '..............................' : v}`, { width: 65, borders: tanpaBorder })] })),
  });

  // Skala nilai resmi sistem (utils/gradeScale.js), sama dengan perhitungan KHS/IPK.
  const SKALA = GRADE_RANGES.map((r, i) => [`${r.min} – ${i === 0 ? 100 : GRADE_RANGES[i - 1].min - 1}`, r.grade, GRADE_BOBOT[r.grade].toFixed(2)]);
  const tabelSkala = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: [1800, 1300, 1300],
    rows: [
      new TableRow({ tableHeader: true, cantSplit: true, children: ['Nilai Akhir', 'Huruf Mutu', 'Angka Mutu'].map((h) => sel(h, { bold: true, shade: 'D9E2F3', align: AlignmentType.CENTER, keepNext: true })) }),
      ...SKALA.map((r, i) => new TableRow({ cantSplit: true, children: r.map((c) => sel(c, { align: AlignmentType.CENTER, keepNext: i < SKALA.length - 1 })) })),
    ],
  });
  const tabelBobot = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: [2600, 1700],
    rows: [
      new TableRow({ tableHeader: true, cantSplit: true, children: ['Kategori', 'Persentase'].map((h) => sel(h, { bold: true, shade: 'D9E2F3', align: AlignmentType.CENTER, keepNext: true })) }),
      ...[['Aktivitas Partisipatif', '10%'], ['Tugas', '20%'], ['UTS', '30%'], ['UAS', '40%']].map(([k, v]) => new TableRow({ cantSplit: true, children: [sel(k, { keepNext: true }), sel(v, { align: AlignmentType.CENTER, keepNext: true })] })),
    ],
  });

  const minggu = Array.from({ length: 16 }, (_, i) => i + 1);
  const tabelRencana = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({ tableHeader: true, children: [['No.', 7], ['Pokok Bahasan', 50], ['Minggu Ke', 15], ['Dosen Pengajar', 28]].map(([h, w]) => sel(h, { bold: true, width: w, shade: 'D9E2F3', align: AlignmentType.CENTER })) }),
      ...minggu.map(
        (m) =>
          new TableRow({
            children: [
              sel(String(m), { align: AlignmentType.CENTER }),
              sel(m === 8 ? 'UTS' : m === 16 ? 'UAS' : ''),
              sel(String(m), { align: AlignmentType.CENTER }),
              sel(m === 1 ? info.dosen : ''),
            ],
          })
      ),
    ],
  });

  const ttd = (jabatan, nama, keepNext = true) => [p(jabatan, { align: AlignmentType.CENTER, after: 900, keepNext: true }), p(t(nama, { bold: true }), { align: AlignmentType.CENTER, keepNext })];
  const tabelTtd = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: tanpaBorder,
    rows: [
      new TableRow({ cantSplit: true, children: [sel(ttd('Dosen Pengampu', info.dosen), { width: 50, borders: tanpaBorder }), sel(ttd('Mahasiswa (Ketua Kelas)', '(..............................)'), { width: 50, borders: tanpaBorder })] }),
      new TableRow({ cantSplit: true, children: [sel([p('', { after: 200, keepNext: true }), ...ttd(`Ketua Program Studi${info.prodi ? ` ${info.prodi}` : ''}`, '(..............................)', false)], { span: 2, borders: tanpaBorder })] }),
    ],
  });

  const doc = new Document({
    creator: kampus?.namaKampus ?? 'SMART',
    title: `Kontrak Perkuliahan ${info.namaMataKuliah} ${info.kelas}`,
    styles: { default: { document: { run: { font: FONT, size: 22 } } } },
    sections: [
      {
        properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 900, bottom: 1000, left: 1300, right: 1100 } } },
        children: [
          ...kop,
          garisKop,
          p(t('KONTRAK PERKULIAHAN', { bold: true, size: 26 }), { align: AlignmentType.CENTER, before: 240, after: 200 }),
          tabelIdentitas,
          judulBagian('1. Deskripsi Mata Kuliah'),
          kotak([petunjuk('Tuliskan deskripsi singkat mata kuliah yang diampu.')]),
          judulBagian('2. Capaian Pembelajaran Mata Kuliah (CPMK)'),
          kotak(cpmk.length ? cpmk.map((c, i) => p(`${i + 1}. ${c.kode ? `${c.kode} – ` : ''}${c.deskripsi}`)) : [petunjuk('Tuliskan CPMK mata kuliah ini.')]),
          judulBagian('3. Standar Kompetensi'),
          kotak([
            p(t('a. Pengetahuan (Knowledge)', { bold: true })),
            petunjuk('Tuliskan kompetensi pengetahuan yang diharapkan.'),
            p(t('b. Keterampilan (Skill)', { bold: true })),
            petunjuk('Tuliskan kompetensi keterampilan yang diharapkan.'),
            p(t('c. Sikap (Attitude)', { bold: true })),
            petunjuk('Tuliskan sikap yang diharapkan.'),
          ]),
          judulBagian('4. Strategi Pembelajaran'),
          kotak([petunjuk('Mis. ceramah, diskusi, kuis, tugas kelompok, studi kasus, praktikum.')]),
          judulBagian('5. Kriteria dan Standar Penilaian'),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: tanpaBorder,
            rows: [new TableRow({ children: [sel(tabelSkala, { width: 48, borders: tanpaBorder, atas: true }), sel('', { width: 4, borders: tanpaBorder }), sel(tabelBobot, { width: 48, borders: tanpaBorder, atas: true })] })],
          }),
          petunjuk('Sesuaikan persentase penilaian bila berbeda.'),
          judulBagian('6. Materi Pokok'),
          kotak([petunjuk('Tuliskan daftar materi pokok perkuliahan.')]),
          judulBagian('7. Pustaka / Referensi'),
          kotak([p(t('Utama:', { bold: true })), petunjuk('Tuliskan referensi utama.'), p(t('Pendukung:', { bold: true })), petunjuk('Tuliskan referensi pendukung (opsional).')]),
          judulBagian('8. Tata Tertib Mahasiswa dan Dosen'),
          kotak([
            p('1. Kehadiran: mahasiswa wajib hadir minimal 80% dari total pertemuan perkuliahan.'),
            p('2. Pakaian: mahasiswa wajib berpakaian rapi dan sopan selama perkuliahan.'),
            p('3. Penggunaan gawai: hanya diperbolehkan untuk keperluan pembelajaran.'),
            p('4. Tata krama: mahasiswa dilarang mengganggu jalannya perkuliahan, berbicara tidak sopan, atau mengganggu kenyamanan mahasiswa lain.'),
            p('5. Penilaian: nilai akhir terdiri dari aktivitas partisipatif, tugas, ujian tengah semester, dan ujian akhir semester.'),
          ]),
          judulBagian('9. Rencana Kuliah (Course Outline)'),
          tabelRencana,
          judulBagian('10. Lain-lain'),
          p('Hal-hal di luar kesepakatan ini yang perlu disepakati dapat dibicarakan secara teknis pada setiap pertemuan perkuliahan. Apabila ada perubahan isi kontrak perkuliahan, akan ada pemberitahuan terlebih dahulu.'),
          p('Kontrak perkuliahan ini berlaku sejak kesepakatan ini disampaikan.', { after: 300, keepNext: true }),
          tabelTtd,
        ],
      },
    ],
  });
  const buffer = await Packer.toBuffer(doc);
  const aman = (s) => String(s ?? '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-');
  // Kontrak-Perkuliahan-(nama mata kuliah)-(kode)-(semester)-(tahun akademik).docx
  return { buffer, fileName: `Kontrak-Perkuliahan-${aman(info.namaMataKuliah)}-${aman(info.kodeMataKuliah)}-Semester-${aman(info.semester ?? '')}-${aman(String(info.tahunAjaran ?? '').replace('/', '-'))}.docx`.replace(/-+/g, '-') };
};

module.exports = { getKontrakKelas, getKontrakKelasDosen, bacaFile, uploadKontrak, hapusKontrak, unduhKontrakDosen, buildTemplate, listKelasMahasiswa, unduhKontrakMahasiswa };
