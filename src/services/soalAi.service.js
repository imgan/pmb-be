const Anthropic = require('@anthropic-ai/sdk');
const mammoth = require('mammoth');
const JSZip = require('jszip');
const ApiError = require('../utils/ApiError');

/**
 * Buat soal kuis pilihan ganda dari materi dosen (PDF / PPTX / DOCX) dengan Claude.
 *
 * - PDF dikirim utuh sebagai dokumen ke Claude, sehingga PDF hasil scan (gambar) tetap terbaca tanpa OCR terpisah.
 * - DOCX & PPTX diekstrak teksnya di server (Claude tidak menerima format Office); gambar di dalamnya tidak ikut terbaca.
 * - Hasil TIDAK disimpan: soal dikembalikan ke form kuis dosen untuk diperiksa & disunting sebelum Simpan.
 *
 * Butuh ANTHROPIC_API_KEY di .env.
 */

// Haiku 5.5: US$0,10 / US$0,50 per juta token input / output (prompt ≤100 ribu token; di atasnya US$0,50 / US$2,50).
const MODEL = 'claude-haiku-5-5';
const MAKS_FILE = 10 * 1024 * 1024; // 10 MB (body JSON dibatasi BODY_LIMIT, base64 ±1,33× ukuran file)
const MAKS_TEKS = 600000; // ±150 ribu token; lebih dari ini diminta unggah per bagian (tidak dipotong diam-diam)
const MIN_TEKS = 200;

const TIPE = {
  pdf: { mime: 'application/pdf', label: 'PDF' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', label: 'Word' },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', label: 'PowerPoint' },
};

const TINGKAT = {
  MUDAH: 'mudah: menguji ingatan & pemahaman dasar (definisi, fakta, istilah)',
  SEDANG: 'sedang: menguji pemahaman & penerapan konsep pada contoh',
  SULIT: 'sulit: menguji analisis, perbandingan antarkonsep, dan penerapan pada kasus',
  CAMPURAN: 'campuran: kira-kira sepertiga mudah, sepertiga sedang, sepertiga sulit',
};

let client = null;
const ambilClient = () => {
  if (!client) client = new Anthropic();
  return client;
};

/** Pisahkan data URL → { mime, buffer, base64 }. */
const bacaDataUrl = (dataUrl) => {
  const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(String(dataUrl || ''));
  const base64 = m ? m[3] : String(dataUrl || '');
  const buffer = Buffer.from(base64, 'base64');
  if (!buffer.length) throw new ApiError(400, 'File materi kosong atau tidak terbaca');
  return { mime: m?.[1] || '', buffer, base64: buffer.toString('base64') };
};

/** Jenis file dari ekstensi nama file (mime dari browser untuk Office sering kosong / tidak konsisten). */
const jenisFile = (namaFile) => {
  const ext = String(namaFile || '').toLowerCase().split('.').pop();
  if (TIPE[ext]) return ext;
  if (ext === 'doc' || ext === 'ppt') {
    throw new ApiError(400, `Format .${ext} (Office lama) belum didukung. Simpan ulang sebagai .${ext}x atau PDF, lalu unggah lagi.`);
  }
  throw new ApiError(400, 'Format file harus PDF, PPTX, atau DOCX');
};

const ENTITAS = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const dekodeXml = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
    return ENTITAS[e] ?? all;
  });

/** Teks per slide PPTX (urut nomor slide), tiap paragraf satu baris. */
const teksPptx = async (buffer) => {
  let zip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new ApiError(400, 'File PowerPoint tidak bisa dibuka. Pastikan file .pptx tidak rusak.');
  }
  const slides = Object.keys(zip.files)
    .map((nama) => ({ nama, no: Number(/^ppt\/slides\/slide(\d+)\.xml$/.exec(nama)?.[1]) }))
    .filter((s) => s.no)
    .sort((a, b) => a.no - b.no);
  const bagian = [];
  for (const s of slides) {
    const xml = await zip.file(s.nama).async('string');
    const paragraf = xml
      .split(/<\/a:p>/)
      .map((p) => [...p.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((x) => dekodeXml(x[1])).join(''))
      .map((p) => p.trim())
      .filter(Boolean);
    if (paragraf.length) bagian.push(`Slide ${s.no}:\n${paragraf.join('\n')}`);
  }
  return bagian.join('\n\n');
};

const teksDocx = async (buffer) => {
  try {
    return (await mammoth.extractRawText({ buffer })).value;
  } catch {
    throw new ApiError(400, 'File Word tidak bisa dibuka. Pastikan file .docx tidak rusak.');
  }
};

/** Blok konten materi untuk Claude: PDF sebagai dokumen, Office sebagai teks. */
const blokMateri = async (jenis, { buffer, base64 }, namaFile) => {
  if (jenis === 'pdf') {
    return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 }, title: namaFile };
  }
  const teks = (jenis === 'pptx' ? await teksPptx(buffer) : await teksDocx(buffer)).replace(/\n{3,}/g, '\n\n').trim();
  if (teks.length < MIN_TEKS) {
    throw new ApiError(
      400,
      `Teks di file ${TIPE[jenis].label} terlalu sedikit untuk dibuat soal. Bila isi materinya berupa gambar/scan, simpan sebagai PDF lalu unggah PDF-nya.`
    );
  }
  if (teks.length > MAKS_TEKS) {
    throw new ApiError(400, 'Materi terlalu panjang untuk sekali proses. Unggah per bab / per pertemuan.');
  }
  return { type: 'text', text: `<materi nama_file="${namaFile.replace(/"/g, "'")}">\n${teks}\n</materi>` };
};

const SYSTEM = `Kamu membantu dosen perguruan tinggi di Indonesia menyusun soal kuis pilihan ganda dari materi kuliah yang diunggah dosen. Soal akan diperiksa dosen sebelum dipakai.

Aturan menyusun soal:
- Semua soal harus bisa dijawab dari isi materi. Jangan menguji hal yang tidak ada di materi.
- Tulis dalam bahasa Indonesia baku, kecuali materinya berbahasa lain: ikuti bahasa materi.
- Sebar soal ke seluruh bagian materi, jangan menumpuk di satu bagian, dan jangan ada dua soal yang menguji hal yang sama.
- Setiap soal berdiri sendiri: jangan merujuk "materi di atas", nomor slide, nomor halaman, atau soal lain.
- Pilihan jawaban ditulis tanpa huruf atau nomor di depannya (bukan "A. ..."). Pilihan salah harus masuk akal bagi mahasiswa yang belum paham, sejenis dan kira-kira sepanjang pilihan benar. Jangan memakai pilihan "semua benar", "semua salah", atau "A dan B benar".
- Sebar letak jawaban benar secara acak di antara pilihan.
- jawabanBenar berisi indeks pilihan yang benar, dimulai dari 0.`;

const SKEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['soal'],
  properties: {
    soal: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['pertanyaan', 'pilihan', 'jawabanBenar'],
        properties: {
          pertanyaan: { type: 'string' },
          pilihan: { type: 'array', items: { type: 'string' } },
          jawabanBenar: { type: 'array', items: { type: 'integer' } },
        },
      },
    },
  },
};

const JENIS_JAWABAN = {
  SATU: '- Jenis soal: tepat satu jawaban benar per soal.',
  MULTI:
    '- Jenis soal: jawaban benar lebih dari satu. Setiap soal punya minimal 2 jawaban benar dan minimal 1 jawaban salah. Akhiri setiap pertanyaan dengan "(Pilih semua jawaban yang benar.)".',
  CAMPURAN:
    '- Jenis soal: campuran. Kira-kira separuh soal punya tepat satu jawaban benar; separuh lainnya punya minimal 2 jawaban benar dan minimal 1 jawaban salah. Hanya soal dengan lebih dari satu jawaban benar yang diakhiri "(Pilih semua jawaban yang benar.)".',
};

const instruksi = ({ jumlahSoal, jumlahPilihan, jenisJawaban, tingkat, catatan }) =>
  [
    `Buat ${jumlahSoal} soal pilihan ganda dari materi di atas.`,
    `- Setiap soal punya tepat ${jumlahPilihan} pilihan jawaban.`,
    JENIS_JAWABAN[jenisJawaban] ?? JENIS_JAWABAN.SATU,
    `- Tingkat kesulitan ${TINGKAT[tingkat] ?? TINGKAT.CAMPURAN}.`,
    catatan ? `\nCatatan dari dosen (ikuti selama tidak bertentangan dengan aturan di atas):\n<catatan_dosen>\n${catatan}\n</catatan_dosen>` : '',
  ]
    .filter(Boolean)
    .join('\n');

/** Ubah galat SDK menjadi pesan yang bisa ditindaklanjuti dosen / admin. */
const galatAi = (err) => {
  if (err instanceof ApiError) return err;
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return new ApiError(503, 'Layanan AI belum dikonfigurasi dengan benar (ANTHROPIC_API_KEY). Hubungi admin.');
  }
  if (err instanceof Anthropic.RateLimitError) return new ApiError(429, 'Layanan AI sedang sibuk. Coba lagi beberapa saat lagi.');
  if (err instanceof Anthropic.BadRequestError) {
    return new ApiError(400, `Materi tidak bisa diproses AI: ${err.message}. Coba file yang lebih kecil atau unggah per bab.`);
  }
  if (err instanceof Anthropic.APIConnectionError) return new ApiError(503, 'Tidak bisa terhubung ke layanan AI. Coba lagi.');
  if (err instanceof Anthropic.APIError) return new ApiError(502, `Layanan AI gagal merespons (${err.status ?? '-'}). Coba lagi.`);
  if (/credentials|api key|apiKey/i.test(String(err?.message))) {
    return new ApiError(503, 'Layanan AI belum dikonfigurasi (ANTHROPIC_API_KEY belum diisi). Hubungi admin.');
  }
  return err;
};

/** Rapikan & saring soal dari AI: pilihan sesuai jumlah, kunci valid, sesuai jenis jawaban (SATU / MULTI / CAMPURAN). */
const saringSoal = (mentah, { jumlahPilihan, jenisJawaban = 'SATU' }) => {
  const hasil = [];
  let dibuang = 0;
  for (const s of mentah) {
    const pertanyaan = String(s?.pertanyaan ?? '').trim();
    // Buang awalan "A. " / "a) " bila AI tetap menuliskannya.
    const pilihan = (Array.isArray(s?.pilihan) ? s.pilihan : []).map((p) => String(p ?? '').replace(/^\s*[A-Fa-f][.)]\s+/, '').trim());
    const kunci = [...new Set((Array.isArray(s?.jawabanBenar) ? s.jawabanBenar : []).filter((i) => Number.isInteger(i) && i >= 0 && i < pilihan.length))].sort(
      (a, b) => a - b
    );
    const ok =
      pertanyaan &&
      pilihan.length === jumlahPilihan &&
      pilihan.every(Boolean) &&
      new Set(pilihan.map((p) => p.toLowerCase())).size === pilihan.length &&
      kunci.length >= 1 &&
      kunci.length < pilihan.length &&
      (jenisJawaban === 'SATU' ? kunci.length === 1 : jenisJawaban === 'MULTI' ? kunci.length >= 2 : true);
    if (!ok) {
      dibuang += 1;
      continue;
    }
    // Soal multi = kuncinya lebih dari satu (mode CAMPURAN ditentukan per soal dari kunci buatan AI).
    const multiJawaban = jenisJawaban === 'MULTI' || kunci.length > 1;
    hasil.push({ pertanyaan, pilihan, jawabanBenar: kunci[0], multiJawaban, jawabanBenarList: multiJawaban ? kunci : null });
  }
  return { soal: hasil, dibuang };
};

/**
 * @param {{ file: string, namaFile: string, jumlahSoal: number, jumlahPilihan: number, jenisJawaban: 'SATU'|'MULTI'|'CAMPURAN', tingkat?: string, catatan?: string }} p
 * @returns {Promise<{ soal: object[], diminta: number, dibuang: number }>}
 */
const buatSoalDariMateri = async (p) => {
  const jenis = jenisFile(p.namaFile);
  if (p.jenisJawaban && p.jenisJawaban !== 'SATU' && p.jumlahPilihan < 3) throw new ApiError(400, 'Soal dengan jawaban benar lebih dari satu butuh minimal 3 pilihan jawaban');
  const file = bacaDataUrl(p.file);
  if (file.buffer.length > MAKS_FILE) throw new ApiError(400, 'Ukuran file materi maksimal 10 MB');
  const materi = await blokMateri(jenis, file, p.namaFile);

  let pesan;
  try {
    // Haiku 5.5 tidak punya fallback server-side; penolakan ditangani lewat stop_reason 'refusal' di bawah.
    const stream = ambilClient().messages.stream({
      model: MODEL,
      max_tokens: 64000,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SKEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: [materi, { type: 'text', text: instruksi(p) }] }],
    });
    pesan = await stream.finalMessage();
  } catch (err) {
    throw galatAi(err);
  }

  if (pesan.stop_reason === 'refusal') throw new ApiError(422, 'AI menolak memproses materi ini. Periksa isi file atau coba materi lain.');
  if (pesan.stop_reason === 'max_tokens') throw new ApiError(422, 'Jawaban AI terpotong. Kurangi jumlah soal lalu coba lagi.');
  const teks = pesan.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('');
  let data;
  try {
    data = JSON.parse(teks);
  } catch {
    throw new ApiError(502, 'Hasil AI tidak bisa dibaca. Coba lagi.');
  }
  const u = pesan.usage || {};
  console.log(`[soal-ai] ${jenis} ${p.jumlahSoal} soal · input ${u.input_tokens ?? '-'} · output ${u.output_tokens ?? '-'} token`);

  const { soal, dibuang } = saringSoal(Array.isArray(data?.soal) ? data.soal : [], p);
  if (!soal.length) throw new ApiError(422, 'AI tidak menghasilkan soal yang valid dari materi ini. Coba lagi atau ubah parameter.');
  return { soal: soal.slice(0, p.jumlahSoal), diminta: p.jumlahSoal, dibuang };
};

module.exports = { buatSoalDariMateri, teksPptx, teksDocx, saringSoal };
