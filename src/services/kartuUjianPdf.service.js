const PDFDocument = require('pdfkit');
const { drawLogoEmblem } = require('../utils/pdfKop');

/**
 * PDF Kartu Ujian (UTS / UAS) — A4 landscape, mengikuti format kartu ujian kampus:
 * kop (logo, nama kampus, SK, alamat, telp & website) → judul bergaris bawah → identitas (kiri/kanan) + foto 3×4
 * → tabel mata kuliah (hari/tanggal, kode, nama, SKS T/P, ruangan, dosen, paraf pengawas) → keterangan.
 * Data dari kartuUjian.service.getKartuUjianData.
 */
const SK_PENDIRIAN = 'SK Mendikbud No.149/M/2020';
const WEBSITE = 'www.poltekbhaktikartini.ac.id';
const BIRU = '#1F3A93';
const LINK = '#0563C1';
const MM = 72 / 25.4;

const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

/** "2026-11-23" → ["Senin,", "23-11-26"] (tanggal DATEONLY dibaca apa adanya, tanpa geser zona waktu). */
const hariTanggal = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return ['Belum', 'dijadwalkan'];
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return [`${HARI[d.getUTCDay()]},`, `${m[3]}-${m[2]}-${m[1].slice(2)}`];
};

const tanggalPanjang = (d = new Date()) => `${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()}`;

const imageBuffer = (dataUrl) => {
  if (!dataUrl) return null;
  try {
    return Buffer.from(dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl, 'base64');
  } catch {
    return null;
  }
};

const drawKop = (doc, kampus, left, width, top) => {
  const logoH = 74;
  drawLogoEmblem(doc, kampus?.logoUrl, left + 70, top, { height: logoH });
  const tx = left + 150;
  const tw = width - 300;
  doc.fillColor('black').font('Helvetica-Bold').fontSize(20).text((kampus?.namaKampus || 'Politeknik').toUpperCase(), tx, top + 2, { width: tw, align: 'center' });
  doc.fillColor(BIRU).font('Helvetica-Bold').fontSize(12).text(SK_PENDIRIAN, tx, doc.y + 2, { width: tw, align: 'center' });
  doc.fillColor('black').font('Helvetica-Bold').fontSize(9.5);
  if (kampus?.alamat) doc.text(kampus.alamat, tx, doc.y + 2, { width: tw, align: 'center' });
  const telp = kampus?.telepon ? `Telp : ${kampus.telepon} - ` : '';
  const yKontak = doc.y + 2;
  const teksKontak = `${telp}Website : `;
  const lebar = doc.widthOfString(teksKontak) + doc.widthOfString(WEBSITE);
  const x0 = tx + (tw - lebar) / 2;
  doc.text(teksKontak, x0, yKontak, { lineBreak: false });
  doc.fillColor(LINK).text(WEBSITE, x0 + doc.widthOfString(teksKontak), yKontak, { lineBreak: false });
  const yGaris = Math.max(top + logoH, yKontak + 14) + 8;
  doc.fillColor('black').lineWidth(2.5).moveTo(left, yGaris).lineTo(left + width, yGaris).stroke();
  doc.lineWidth(1);
  return yGaris;
};

/** Tabel dengan garis penuh; header 2 baris untuk kolom SKS (T / P). */
const drawTabel = (doc, x, y, rows) => {
  const kol = [
    { key: 'no', label: 'NO.', w: 30, align: 'center' },
    { key: 'tgl', label: 'HARI,\nTANGGAL', w: 70, align: 'center' },
    { key: 'kode', label: 'KODE', w: 52, align: 'center' },
    { key: 'nama', label: 'MATA KULIAH', w: 190, align: 'left' },
    { key: 't', label: 'T', w: 22, align: 'center', sks: true },
    { key: 'p', label: 'P', w: 22, align: 'center', sks: true },
    { key: 'ruang', label: 'RUANGAN', w: 82, align: 'center' },
    { key: 'dosen', label: 'DOSEN PENGAMPU', w: 228, align: 'left' },
    { key: 'paraf', label: 'PARAF\nPENGAWAS', w: 66, align: 'center' },
  ];
  const totalW = kol.reduce((s, k) => s + k.w, 0);
  const hHead = 34;
  const pad = 4;
  let cx = x;
  const xs = kol.map((k) => {
    const v = cx;
    cx += k.w;
    return v;
  });

  // Header
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor('black');
  doc.rect(x, y, totalW, hHead).stroke();
  kol.forEach((k, i) => {
    if (k.sks) return;
    if (i > 0) doc.moveTo(xs[i], y).lineTo(xs[i], y + hHead).stroke();
    const lines = k.label.split('\n');
    const th = lines.length * 11;
    doc.text(k.label, xs[i] + 1, y + (hHead - th) / 2, { width: k.w - 2, align: 'center', lineGap: 0 });
  });
  const iT = kol.findIndex((k) => k.key === 't');
  const sksW = kol[iT].w + kol[iT + 1].w;
  doc.moveTo(xs[iT], y).lineTo(xs[iT], y + hHead).stroke();
  doc.text('SKS', xs[iT], y + 5, { width: sksW, align: 'center' });
  doc.moveTo(xs[iT], y + hHead / 2).lineTo(xs[iT] + sksW, y + hHead / 2).stroke();
  doc.moveTo(xs[iT + 1], y + hHead / 2).lineTo(xs[iT + 1], y + hHead).stroke();
  doc.text('T', xs[iT], y + hHead / 2 + 5, { width: kol[iT].w, align: 'center' });
  doc.text('P', xs[iT + 1], y + hHead / 2 + 5, { width: kol[iT + 1].w, align: 'center' });
  doc.moveTo(xs[iT + 2], y).lineTo(xs[iT + 2], y + hHead).stroke();

  // Isi
  let yy = y + hHead;
  doc.font('Helvetica').fontSize(9.5);
  const isi = rows.length ? rows : [null];
  isi.forEach((r, n) => {
    const nilai = r
      ? {
          no: String(n + 1),
          tgl: hariTanggal(r.tanggal).join('\n'),
          kode: r.kode || '-',
          nama: r.nama || '-',
          t: String(r.sksTeori ?? 0),
          p: String(r.sksPraktik ?? 0),
          ruang: r.ruangan || '',
          dosen: r.dosen || '-',
          paraf: '',
        }
      : null;
    const hBaris = nilai
      ? Math.max(26, ...kol.map((k) => doc.heightOfString(nilai[k.key], { width: k.w - pad * 2 }) + pad * 2))
      : 26;
    // Mata kuliah sangat banyak: lanjut ke halaman berikutnya (tanpa memotong baris).
    if (yy + hBaris > doc.page.height - 40) {
      doc.addPage();
      yy = doc.page.margins.top;
    }
    doc.rect(x, yy, totalW, hBaris).stroke();
    kol.forEach((k, i) => {
      if (i > 0) doc.moveTo(xs[i], yy).lineTo(xs[i], yy + hBaris).stroke();
      if (!nilai) return;
      const h = doc.heightOfString(nilai[k.key], { width: k.w - pad * 2 });
      doc.text(nilai[k.key], xs[i] + pad, yy + (hBaris - h) / 2, { width: k.w - pad * 2, align: k.align });
    });
    if (!nilai) doc.text('Belum ada mata kuliah di KRS yang disetujui.', x, yy + 10, { width: totalW, align: 'center' });
    yy += hBaris;
  });
  return yy;
};

const buildKartuUjianPdf = (data) => {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margins: { top: 28, bottom: 28, left: 40, right: 40 } });
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;

  const yGaris = drawKop(doc, data.kampus, left, width, 22);

  // Judul
  const yJudul = yGaris + 22;
  doc.font('Helvetica-Bold').fontSize(16).fillColor('black').text(data.judul, left, yJudul, { width, align: 'center', underline: true });

  // Identitas: kolom kiri & kanan + foto 3×4 di kanan.
  const yInfo = doc.y + 18;
  const fotoW = 30 * MM * 0.9;
  const fotoH = 40 * MM * 0.9;
  const fotoX = left + width - fotoW - 20;
  const baris = (x, y, label, nilai, wLabel, wNilai) => {
    doc.font('Helvetica').fontSize(11).fillColor('black');
    doc.text(label, x, y, { width: wLabel, lineBreak: false });
    doc.text(`: ${nilai ?? '-'}`, x + wLabel, y, { width: wNilai, lineBreak: false, ellipsis: true });
  };
  const kiri = [
    ['Program Studi', data.mahasiswa.programStudi],
    ['Nama Lengkap', data.mahasiswa.namaLengkap],
    ['NIM', data.mahasiswa.nim],
    ['Kelas', data.mahasiswa.kelas],
  ];
  const kanan = [
    ['Tahun Akademik', [data.tahunAkademik, data.jenisSemester].filter(Boolean).join(' ')],
    ['Semester', data.semesterLabel],
    ['Ruangan', '..............................'],
    ['Nomor Meja', '..............................'],
  ];
  const xKanan = left + width * 0.47;
  kiri.forEach(([l, v], i) => baris(left + 6, yInfo + i * 20, l, v, 92, xKanan - left - 110));
  kanan.forEach(([l, v], i) => baris(xKanan, yInfo + i * 20, l, v, 100, fotoX - xKanan - 110));

  const foto = imageBuffer(data.mahasiswa.photo);
  let fotoOk = false;
  if (foto) {
    try {
      doc.image(foto, fotoX, yInfo - 12, { fit: [fotoW, fotoH], align: 'center', valign: 'center' });
      fotoOk = true;
    } catch {
      fotoOk = false;
    }
  }
  if (!fotoOk) {
    doc.rect(fotoX, yInfo - 12, fotoW, fotoH).dash(3, { space: 3 }).stroke().undash();
    doc.font('Helvetica').fontSize(9).fillColor('#6B7280').text('FOTO\n3 × 4', fotoX, yInfo - 12 + fotoH / 2 - 10, { width: fotoW, align: 'center' });
    doc.fillColor('black');
  }

  // Tabel
  const yTabel = Math.max(yInfo + 4 * 20 + 14, yInfo - 12 + fotoH + 10);
  const yAkhir = drawTabel(doc, left, yTabel, data.matakuliah);

  // Keterangan (margin bawah dinolkan sementara supaya baris terakhir tidak memicu halaman kosong baru).
  let yKet = yAkhir + 10;
  if (yKet + 40 > doc.page.height - 12) {
    doc.addPage();
    yKet = doc.page.margins.top;
  }
  doc.page.margins.bottom = 0;
  doc.font('Helvetica').fontSize(9.5).fillColor('black');
  doc.text('Ket : Kartu wajib dibawa & ditunjukkan kepada pengawas setiap ujian. Ruangan & nomor meja diisi panitia ujian; kolom Ruangan di tabel = ruang kelas sesuai jadwal kuliah.', left, yKet, { width });
  doc.font('Helvetica-Oblique').fontSize(8).fillColor('#6B7280').text(`Dicetak dari SMART pada ${tanggalPanjang()}`, left, doc.y + 3, { width });
  doc.end();
  return doc;
};

module.exports = { buildKartuUjianPdf };
