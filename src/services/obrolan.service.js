const { sequelize } = require('../models');
const ApiError = require('../utils/ApiError');
const { fotoThumbnail } = require('../utils/fotoProfil');
const { badgeMahasiswa } = require('./medali.service');

/**
 * Obrolan E-learning untuk mahasiswa & dosen ("pihak" = { tipe: 'M', id } atau { tipe: 'D', id, tahunAjaranId }).
 * - Grup kelas: otomatis untuk kelas yang diikuti (mahasiswa: KRS disetujui, TA aktif) / diampu (dosen: koordinator
 *   atau pengampu, TA pilihan dosen / aktif).
 * - Chat pribadi: mahasiswa–mahasiswa sekelas (kunci 'P:<idKecil>:<idBesar>') dan dosen–mahasiswa kelasnya
 *   (kunci 'D:<dosenId>:<mahasiswaId>').
 * - Pesan teks dan/atau lampiran (gambar / file, maks 5 MB); diambil dengan polling (?setelah=<id pesan terakhir>).
 * - Pengirim dapat menarik pesannya: isi & lampiran dihapus, baris tetap ada (ditarik_at) → tampil "Pesan ini telah ditarik".
 */
const q = (sql, replacements) => sequelize.query(sql, { replacements, type: sequelize.QueryTypes.SELECT });
const exec = (sql, replacements) => sequelize.query(sql, { replacements });
const MAKS_PESAN = 2000;
const MAKS_LAMPIRAN = 5 * 1024 * 1024;
// Lampiran yang diizinkan: ekstensi → MIME & tanda tangan awal file (PDF "%PDF"; ZIP / DOCX / PPTX = arsip ZIP "PK\x03\x04").
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const JENIS_LAMPIRAN = {
  pdf: { mime: 'application/pdf', tanda: Buffer.from('%PDF') },
  zip: { mime: 'application/zip', tanda: ZIP },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', tanda: ZIP },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', tanda: ZIP },
};

// Pihak: 'M' mahasiswa, 'D' dosen, 'A' admin staff (ikut obrolan dari LMS → Obrolan; tidak punya baris anggota).
const kolom = (p) => (p.tipe === 'D' ? 'dosen_id' : p.tipe === 'A' ? 'user_id' : 'mahasiswa_id');
/** id pemilik baris pesan sesuai tipe pihak (kolom mhs / dsn / usr hasil SELECT). */
const pemilikPesan = (p, r) => Number(p.tipe === 'D' ? r.dsn : p.tipe === 'A' ? r.usr : r.mhs);
const tipePengirim = (r) => (r.usr ? 'A' : r.dsn ? 'D' : 'M');
const NAMA_DOSEN = "CONCAT_WS(', ', NULLIF(d.nama_lengkap, ''), NULLIF(d.gelar, ''))";

/** Kelas milik pihak: mahasiswa = KRS disetujui (TA aktif); dosen = koordinator / pengampu (TA pilihan, default aktif). */
const kelasPihak = (p) =>
  p.tipe === 'D'
    ? q(
        `SELECT j.id, j.kelas, j.kode_mata_kuliah AS kodeMataKuliah, j.nama_mata_kuliah AS namaMataKuliah,
                (SELECT mk.ikon FROM mata_kuliah mk WHERE mk.id = j.mata_kuliah_id) AS ikon
           FROM jadwal_kuliah j JOIN tahun_ajaran t ON t.id = j.tahun_ajaran_id
          WHERE (j.dosen_kordinator_id = :id OR EXISTS (SELECT 1 FROM jadwal_kuliah_dosen_pengampu x WHERE x.jadwal_kuliah_id = j.id AND x.dosen_id = :id))
            AND ${p.tahunAjaranId ? 'j.tahun_ajaran_id = :ta' : 't.is_active = 1'}
          ORDER BY j.nama_mata_kuliah, j.kelas`,
        { id: p.id, ta: p.tahunAjaranId ?? 0 }
      )
    : q(
        `SELECT DISTINCT j.id, j.kelas, j.kode_mata_kuliah AS kodeMataKuliah, j.nama_mata_kuliah AS namaMataKuliah,
                (SELECT mk.ikon FROM mata_kuliah mk WHERE mk.id = j.mata_kuliah_id) AS ikon
           FROM krs k
           JOIN krs_detail d ON d.krs_id = k.id
           JOIN jadwal_kuliah j ON j.id = d.jadwal_kuliah_id
           JOIN tahun_ajaran t ON t.id = j.tahun_ajaran_id AND t.is_active = 1
          WHERE k.mahasiswa_id = :id AND k.status = 'DISETUJUI'
          ORDER BY j.nama_mata_kuliah, j.kelas`,
        { id: p.id }
      );

/** Mahasiswa peserta (KRS disetujui) kelas-kelas tsb, kecuali dirinya. */
const pesertaDari = (jadwalIds, kecualiMahasiswaId = 0) =>
  q(
    `SELECT m.id, m.nim AS nomor, m.nama_lengkap AS nama, GROUP_CONCAT(DISTINCT j.nama_mata_kuliah ORDER BY j.nama_mata_kuliah SEPARATOR ', ') AS keterangan
       FROM krs k
       JOIN krs_detail kd ON kd.krs_id = k.id
       JOIN jadwal_kuliah j ON j.id = kd.jadwal_kuliah_id
       JOIN mahasiswa m ON m.id = k.mahasiswa_id
      WHERE k.status = 'DISETUJUI' AND kd.jadwal_kuliah_id IN (:ids) AND m.id <> :kecuali
      GROUP BY m.id, m.nim, m.nama_lengkap
      ORDER BY m.nama_lengkap`,
    { ids: jadwalIds, kecuali: kecualiMahasiswaId }
  );

/** Dosen koordinator / pengampu kelas-kelas tsb. */
const dosenDari = (jadwalIds) =>
  q(
    `SELECT d.id, d.nidn AS nomor, ${NAMA_DOSEN} AS nama, GROUP_CONCAT(DISTINCT j.nama_mata_kuliah ORDER BY j.nama_mata_kuliah SEPARATOR ', ') AS keterangan
       FROM jadwal_kuliah j
       JOIN dosen d ON d.id = j.dosen_kordinator_id OR d.id IN (SELECT x.dosen_id FROM jadwal_kuliah_dosen_pengampu x WHERE x.jadwal_kuliah_id = j.id)
      WHERE j.id IN (:ids)
      GROUP BY d.id, d.nidn, d.nama_lengkap, d.gelar
      ORDER BY d.nama_lengkap`,
    { ids: jadwalIds }
  );

/** Kontak chat pribadi: mahasiswa = dosen kelasnya + teman sekelas; dosen = mahasiswa kelas yang diampu. */
/** Admin kampus yang bisa dihubungi lewat chat pribadi: akun staff aktif ber-role SUPERADMIN / ADMIN. */
const adminKampus = () =>
  q(
    `SELECT u.id, r.name AS keterangan, u.name AS nama FROM users u JOIN roles r ON r.id = u.role_id
      WHERE r.code IN ('SUPERADMIN', 'ADMIN') AND u.is_active = 1 AND u.deleted_at IS NULL ORDER BY r.code DESC, u.name`
  );

const kontak = async (p) => {
  const ids = (await kelasPihak(p)).map((k) => k.id);
  const bentuk = (tipe) => (r) => ({ tipe, id: Number(r.id), nomor: r.nomor ?? 'Admin', nama: r.nama, keterangan: r.keterangan });
  const admin = (await adminKampus()).map(bentuk('A'));
  if (!ids.length) return admin;
  if (p.tipe === 'D') return [...admin, ...(await pesertaDari(ids)).map(bentuk('M'))];
  const [dosen, teman] = await Promise.all([dosenDari(ids), pesertaDari(ids, p.id)]);
  return [...admin, ...dosen.map(bentuk('D')), ...teman.map(bentuk('M'))];
};

/** Pastikan baris obrolan grup tiap kelas ada; kembalikan Map(jadwalId → obrolanId). */
const pastikanGrupKelas = async (jadwalIds) => {
  if (!jadwalIds.length) return new Map();
  await exec(
    `INSERT IGNORE INTO obrolan (jenis, kunci, jadwal_kuliah_id, created_at, updated_at) VALUES ${jadwalIds.map(() => "('KELAS', ?, ?, NOW(), NOW())").join(', ')}`,
    jadwalIds.flatMap((id) => [`K:${id}`, id])
  );
  const rows = await q("SELECT id, jadwal_kuliah_id AS jadwalId FROM obrolan WHERE jenis = 'KELAS' AND jadwal_kuliah_id IN (:ids)", { ids: jadwalIds });
  return new Map(rows.map((r) => [Number(r.jadwalId), Number(r.id)]));
};

/** Chat pribadi yang diikuti pihak + lawan bicaranya. */
const pribadiPihak = (p) =>
  q(
    `SELECT o.id, b.mahasiswa_id AS lawanMhs, b.dosen_id AS lawanDosen, b.user_id AS lawanAdmin,
            COALESCE(m.nama_lengkap, u.name, ${NAMA_DOSEN}) AS lawanNama, COALESCE(m.nim, d.nidn, 'Admin') AS lawanNomor
       FROM obrolan o
       JOIN obrolan_anggota a ON a.obrolan_id = o.id AND a.${kolom(p)} = :id
       JOIN obrolan_anggota b ON b.obrolan_id = o.id AND b.id <> a.id
       LEFT JOIN mahasiswa m ON m.id = b.mahasiswa_id
       LEFT JOIN dosen d ON d.id = b.dosen_id
       LEFT JOIN users u ON u.id = b.user_id
      WHERE o.jenis = 'PRIBADI'`,
    { id: p.id }
  );

/** Jumlah pesan belum dibaca per obrolan (pesan dari pihak lain setelah penanda baca). */
const hitungBelum = (p, ids) =>
  ids.length
    ? q(
        `SELECT p.obrolan_id AS id, COUNT(*) AS n
           FROM obrolan_pesan p
           LEFT JOIN obrolan_anggota a ON a.obrolan_id = p.obrolan_id AND a.${kolom(p)} = :id
          WHERE p.obrolan_id IN (:ids) AND COALESCE(p.${kolom(p)}, 0) <> :id AND p.id > COALESCE(a.terakhir_dibaca_id, 0) AND p.ditarik_at IS NULL
          GROUP BY p.obrolan_id`,
        { ids, id: p.id }
      )
    : Promise.resolve([]);

/** Daftar obrolan: grup kelas + chat pribadi, dengan pesan terakhir & jumlah belum dibaca. */
const listObrolan = async (p) => {
  const kelas = await kelasPihak(p);
  const grupOf = await pastikanGrupKelas(kelas.map((k) => Number(k.id)));
  const pribadi = await pribadiPihak(p);
  const ids = [...grupOf.values(), ...pribadi.map((x) => Number(x.id))];
  if (!ids.length) return { obrolan: [], belumDibaca: 0 };
  const [terakhir, belum, anggota] = await Promise.all([
    q(
      `SELECT p.obrolan_id AS id, p.isi, p.lampiran_nama AS lampiranNama, p.ditarik_at AS ditarik, p.created_at AS waktu, p.mahasiswa_id AS mhs, p.dosen_id AS dsn, p.user_id AS usr,
              COALESCE(m.nama_lengkap, u.name, ${NAMA_DOSEN}) AS pengirim
         FROM obrolan_pesan p LEFT JOIN mahasiswa m ON m.id = p.mahasiswa_id LEFT JOIN dosen d ON d.id = p.dosen_id LEFT JOIN users u ON u.id = p.user_id
        WHERE p.id IN (SELECT MAX(id) FROM obrolan_pesan WHERE obrolan_id IN (:ids) GROUP BY obrolan_id)`,
      { ids }
    ),
    hitungBelum(p, ids),
    q(
      `SELECT kd.jadwal_kuliah_id AS jadwalId, COUNT(DISTINCT k.mahasiswa_id) AS n FROM krs_detail kd JOIN krs k ON k.id = kd.krs_id AND k.status = 'DISETUJUI'
        WHERE kd.jadwal_kuliah_id IN (:jids) GROUP BY kd.jadwal_kuliah_id`,
      { jids: kelas.length ? kelas.map((k) => k.id) : [0] }
    ),
  ]);
  const terakhirOf = new Map(terakhir.map((r) => [Number(r.id), r]));
  const belumOf = new Map(belum.map((r) => [Number(r.id), Number(r.n)]));
  const anggotaOf = new Map(anggota.map((r) => [Number(r.jadwalId), Number(r.n)]));
  const sayaKah = (r) => pemilikPesan(p, r) === p.id;
  const bentukTerakhir = (id) => {
    const t = terakhirOf.get(id);
    if (!t) return null;
    const isi = t.ditarik ? '🚫 Pesan ditarik' : t.isi || (t.lampiranNama ? `📎 ${t.lampiranNama}` : '');
    return { isi, waktu: t.waktu, pengirim: sayaKah(t) ? 'Anda' : t.pengirim, dariDosen: !!t.dsn };
  };
  const obrolan = [
    ...kelas.map((k) => {
      const id = grupOf.get(Number(k.id));
      return {
        id,
        jenis: 'KELAS',
        nama: k.namaMataKuliah,
        keterangan: `${k.kodeMataKuliah} · Kelas ${k.kelas} · ${anggotaOf.get(Number(k.id)) ?? 0} mahasiswa`,
        kodeMataKuliah: k.kodeMataKuliah,
        ikon: k.ikon ?? null,
        terakhir: bentukTerakhir(id),
        belumDibaca: belumOf.get(id) ?? 0,
      };
    }),
    ...pribadi.map((x) => {
      const id = Number(x.id);
      return {
        id,
        jenis: 'PRIBADI',
        nama: x.lawanNama,
        keterangan: x.lawanNomor,
        // Lawan 'A' = admin LMS yang memulai chat pribadi dari LMS → Obrolan.
        lawan: { tipe: x.lawanAdmin ? 'A' : x.lawanDosen ? 'D' : 'M', id: Number(x.lawanAdmin ?? x.lawanDosen ?? x.lawanMhs) },
        terakhir: bentukTerakhir(id),
        belumDibaca: belumOf.get(id) ?? 0,
      };
    }),
  ];
  // Pesan terbaru di atas; obrolan tanpa pesan di bawah.
  obrolan.sort((a, b) => new Date(b.terakhir?.waktu ?? 0) - new Date(a.terakhir?.waktu ?? 0));
  return { obrolan, belumDibaca: obrolan.reduce((s, o) => s + o.belumDibaca, 0) };
};

/** Total pesan belum dibaca (badge menu) — tanpa membuat grup baru. */
const totalBelumDibaca = async (p) => {
  const kelas = await kelasPihak(p);
  const grup = kelas.length
    ? await q("SELECT id FROM obrolan WHERE jenis = 'KELAS' AND jadwal_kuliah_id IN (:ids)", { ids: kelas.map((k) => k.id) })
    : [];
  const ids = [...grup.map((g) => Number(g.id)), ...(await pribadiPihak(p)).map((x) => Number(x.id))];
  return { belumDibaca: (await hitungBelum(p, ids)).reduce((s, r) => s + Number(r.n), 0) };
};

/** Cek akses: grup kelas = peserta / pengajar kelas tsb; pribadi = anggota. */
const aksesObrolan = async (p, obrolanId) => {
  const [o] = await q('SELECT id, jenis, jadwal_kuliah_id AS jadwalId FROM obrolan WHERE id = :id', { id: Number(obrolanId) });
  if (!o) throw new ApiError(404, 'Obrolan tidak ditemukan');
  if (p.tipe === 'A') return o; // admin LMS: semua obrolan (izin menu dicek di route)
  let ok;
  if (o.jenis === 'PRIBADI') [ok] = await q(`SELECT 1 AS ok FROM obrolan_anggota WHERE obrolan_id = :o AND ${kolom(p)} = :id`, { o: o.id, id: p.id });
  else if (p.tipe === 'D')
    [ok] = await q(
      `SELECT 1 AS ok FROM jadwal_kuliah j WHERE j.id = :j
          AND (j.dosen_kordinator_id = :id OR EXISTS (SELECT 1 FROM jadwal_kuliah_dosen_pengampu x WHERE x.jadwal_kuliah_id = j.id AND x.dosen_id = :id))`,
      { j: o.jadwalId, id: p.id }
    );
  else
    [ok] = await q(`SELECT 1 AS ok FROM krs k JOIN krs_detail d ON d.krs_id = k.id WHERE k.mahasiswa_id = :id AND k.status = 'DISETUJUI' AND d.jadwal_kuliah_id = :j LIMIT 1`, {
      id: p.id,
      j: o.jadwalId,
    });
  if (!ok) throw new ApiError(403, 'Anda bukan anggota obrolan ini');
  return o;
};

const tandaiDibaca = (obrolanId, p, pesanId) =>
  p.tipe === 'A'
    ? Promise.resolve()
    : exec(
    `INSERT INTO obrolan_anggota (obrolan_id, ${kolom(p)}, terakhir_dibaca_id, created_at, updated_at) VALUES (:o, :id, :p, NOW(), NOW())
     ON DUPLICATE KEY UPDATE terakhir_dibaca_id = GREATEST(COALESCE(terakhir_dibaca_id, 0), VALUES(terakhir_dibaca_id)), updated_at = NOW()`,
    { o: obrolanId, id: p.id, p: pesanId }
  );

/**
 * Pesan obrolan: 100 terakhir, yang lebih baru dari ?setelah, atau lebih lama dari ?sebelum; menandai sudah dibaca.
 * Saat polling (?setelah) dengan ?dari = id pesan tertua di layar, `ditarik` berisi id pesan yang sudah ditarik dalam
 * rentang tsb agar tampilan anggota lain ikut berubah.
 */
const listPesan = async (p, obrolanId, setelah = 0, sebelum = 0, dari = 0) => {
  const o = await aksesObrolan(p, obrolanId);
  const rows = await q(
    `SELECT p.id, p.isi, p.created_at AS waktu, p.mahasiswa_id AS mhs, p.dosen_id AS dsn, p.user_id AS usr, p.label_admin AS label,
            p.lampiran_nama AS lampiranNama, p.lampiran_tipe AS lampiranTipe, p.lampiran_ukuran AS lampiranUkuran, p.ditarik_at AS ditarikAt,
            COALESCE(m.nim, d.nidn) AS nomor, COALESCE(m.nama_lengkap, u.name, ${NAMA_DOSEN}) AS nama,
            b.id AS bId, LEFT(b.isi, 200) AS bIsi, b.lampiran_nama AS bLampiran, b.ditarik_at AS bDitarik, b.mahasiswa_id AS bMhs, b.dosen_id AS bDsn, b.user_id AS bUsr,
            COALESCE(bm.nama_lengkap, bu.name, CONCAT_WS(', ', NULLIF(bd.nama_lengkap, ''), NULLIF(bd.gelar, ''))) AS bNama
       FROM obrolan_pesan p LEFT JOIN mahasiswa m ON m.id = p.mahasiswa_id LEFT JOIN dosen d ON d.id = p.dosen_id LEFT JOIN users u ON u.id = p.user_id
       LEFT JOIN obrolan_pesan b ON b.id = p.balas_id
       LEFT JOIN mahasiswa bm ON bm.id = b.mahasiswa_id LEFT JOIN dosen bd ON bd.id = b.dosen_id LEFT JOIN users bu ON bu.id = b.user_id
      WHERE p.obrolan_id = :o ${setelah ? 'AND p.id > :setelah' : ''} ${sebelum ? 'AND p.id < :sebelum' : ''}
      ORDER BY p.id DESC LIMIT 100`,
    { o: o.id, setelah: Number(setelah), sebelum: Number(sebelum) }
  );
  const pesan = rows.reverse().map((r) => ({
    id: Number(r.id),
    isi: r.isi ?? '',
    waktu: r.waktu,
    saya: pemilikPesan(p, r) === p.id,
    // tipe 'A' = admin LMS; label = badge pilihan admin (mis. Superadmin / Developer).
    pengirim: { tipe: tipePengirim(r), id: Number(r.usr ?? r.dsn ?? r.mhs), nomor: r.usr ? null : r.nomor, nama: r.nama, label: r.usr ? r.label || 'Admin' : null },
    lampiran: r.lampiranNama ? { nama: r.lampiranNama, tipe: r.lampiranTipe, ukuran: Number(r.lampiranUkuran) || 0 } : null,
    ditarik: !!r.ditarikAt,
    // Kutipan pesan yang dibalas (isi dipotong 200 karakter).
    balas: r.bId
      ? {
          id: Number(r.bId),
          nama: r.bNama ?? '-',
          tipe: r.bUsr ? 'A' : r.bDsn ? 'D' : 'M',
          saya: pemilikPesan(p, { dsn: r.bDsn, mhs: r.bMhs, usr: r.bUsr }) === p.id,
          isi: r.bDitarik ? '' : (r.bIsi ?? ''),
          lampiranNama: r.bDitarik ? null : r.bLampiran,
          ditarik: !!r.bDitarik,
        }
      : null,
  }));
  if (pesan.length && !sebelum) await tandaiDibaca(o.id, p, pesan[pesan.length - 1].id);
  const ditarik =
    setelah && dari
      ? (
          await q('SELECT id FROM obrolan_pesan WHERE obrolan_id = :o AND ditarik_at IS NOT NULL AND id BETWEEN :dari AND :setelah', {
            o: o.id,
            dari: Number(dari),
            setelah: Number(setelah),
          })
        ).map((r) => Number(r.id))
      : [];
  return { pesan, adaLebihLama: rows.length === 100 && !setelah, ditarik };
};

/** Tarik pesan milik sendiri: hapus isi & lampiran, tandai ditarik. */
const tarikPesan = async (p, obrolanId, pesanId) => {
  const o = await aksesObrolan(p, obrolanId);
  const [r] = await q(`SELECT id, ${kolom(p)} AS pemilik, ditarik_at AS ditarik FROM obrolan_pesan WHERE id = :id AND obrolan_id = :o`, {
    id: Number(pesanId),
    o: o.id,
  });
  if (!r) throw new ApiError(404, 'Pesan tidak ditemukan');
  if (Number(r.pemilik) !== p.id) throw new ApiError(403, 'Hanya pengirim yang dapat menarik pesan ini');
  if (!r.ditarik) {
    await exec(
      'UPDATE obrolan_pesan SET isi = NULL, lampiran = NULL, lampiran_nama = NULL, lampiran_tipe = NULL, lampiran_ukuran = NULL, ditarik_at = NOW(), updated_at = NOW() WHERE id = :id',
      { id: r.id }
    );
  }
  return { id: Number(r.id) };
};

/** Isi lampiran satu pesan (data URL). */
const lampiranPesan = async (p, obrolanId, pesanId) => {
  const o = await aksesObrolan(p, obrolanId);
  const [r] = await q('SELECT lampiran, lampiran_nama AS nama, lampiran_tipe AS tipe FROM obrolan_pesan WHERE id = :id AND obrolan_id = :o', { id: Number(pesanId), o: o.id });
  if (!r?.lampiran) throw new ApiError(404, 'Lampiran tidak ditemukan');
  return r;
};

const kirimPesan = async (p, obrolanId, { isi, lampiran, lampiranNama, balasId } = {}) => {
  if (p.tipe === 'A' && !p.label) throw new ApiError(400, 'Pilih badge pengirim');
  const o = await aksesObrolan(p, obrolanId);
  // Balasan hanya boleh mengutip pesan di obrolan yang sama.
  let balas = null;
  if (balasId) {
    const [b] = await q('SELECT id FROM obrolan_pesan WHERE id = :id AND obrolan_id = :o', { id: Number(balasId), o: o.id });
    if (!b) throw new ApiError(400, 'Pesan yang dibalas tidak ditemukan');
    balas = Number(b.id);
  }
  const teks = String(isi ?? '').trim();
  if (!teks && !lampiran) throw new ApiError(400, 'Pesan tidak boleh kosong');
  if (teks.length > MAKS_PESAN) throw new ApiError(400, `Pesan maksimal ${MAKS_PESAN} karakter`);
  let tipe = null;
  let ukuran = null;
  if (lampiran) {
    const cocok = /^data:([^;,]+)?;base64,/.exec(String(lampiran));
    if (!cocok) throw new ApiError(400, 'Format lampiran tidak valid');
    ukuran = Math.floor(((String(lampiran).length - cocok[0].length) * 3) / 4);
    if (ukuran > MAKS_LAMPIRAN) throw new ApiError(400, 'Ukuran lampiran maksimal 5 MB');
    // Hanya PDF / ZIP / DOCX / PPTX: cek ekstensi nama file + tanda tangan isi file (bukan sekadar ganti nama).
    const ekstensi = String(lampiranNama ?? '').split('.').pop().toLowerCase();
    const jenis = JENIS_LAMPIRAN[ekstensi];
    if (!jenis) throw new ApiError(400, 'File yang boleh diunggah hanya PDF, ZIP, DOCX, atau PPTX');
    const awal = Buffer.from(String(lampiran).slice(cocok[0].length, cocok[0].length + 16), 'base64');
    if (!awal.subarray(0, jenis.tanda.length).equals(jenis.tanda)) throw new ApiError(400, `Isi file tidak sesuai format .${ekstensi}`);
    tipe = jenis.mime;
  }
  const [id] = await exec(
    `INSERT INTO obrolan_pesan (obrolan_id, ${kolom(p)}, label_admin, balas_id, isi, lampiran, lampiran_nama, lampiran_tipe, lampiran_ukuran, created_at, updated_at)
     VALUES (:o, :id, :label, :balas, :isi, :lampiran, :nama, :tipe, :ukuran, NOW(), NOW())`,
    { o: o.id, id: p.id, label: p.tipe === 'A' ? String(p.label).slice(0, 30) : null, balas, isi: teks || null, lampiran: lampiran || null, nama: lampiran ? String(lampiranNama || 'lampiran').slice(0, 255) : null, tipe, ukuran }
  );
  await exec('UPDATE obrolan SET updated_at = NOW() WHERE id = :o', { o: o.id });
  await tandaiDibaca(o.id, p, id);
  return { id };
};

/** Mulai / buka chat pribadi dengan kontak (lawan = { tipe: 'M' | 'D', id }); kembalikan id obrolan. */
const mulaiPribadi = async (p, lawan) => {
  const l = { tipe: ['D', 'A'].includes(lawan.tipe) ? lawan.tipe : 'M', id: Number(lawan.id) };
  if (l.tipe === p.tipe && l.id === p.id) throw new ApiError(400, 'Tidak bisa mengobrol dengan diri sendiri');
  if (!(await kontak(p)).some((k) => k.tipe === l.tipe && k.id === l.id)) {
    throw new ApiError(403, p.tipe === 'D' ? 'Chat pribadi hanya dengan mahasiswa kelas Anda atau admin kampus' : 'Chat pribadi hanya dengan teman sekelas, dosen kelas Anda, atau admin kampus');
  }
  const pasangan = [p, l];
  const dosen = pasangan.find((x) => x.tipe === 'D');
  const mhs = pasangan.filter((x) => x.tipe === 'M').map((x) => x.id);
  // Chat dengan admin memakai kunci yang sama dengan chat yang dibuka admin dari LMS → Obrolan ('A:<userId>:<M|D><id>').
  const kunci =
    l.tipe === 'A'
      ? `A:${l.id}:${p.tipe}${p.id}`
      : dosen
        ? `D:${dosen.id}:${mhs[0]}`
        : `P:${Math.min(...mhs)}:${Math.max(...mhs)}`;
  await exec("INSERT IGNORE INTO obrolan (jenis, kunci, created_at, updated_at) VALUES ('PRIBADI', :kunci, NOW(), NOW())", { kunci });
  const [o] = await q('SELECT id FROM obrolan WHERE kunci = :kunci', { kunci });
  for (const x of pasangan) {
    await exec(`INSERT IGNORE INTO obrolan_anggota (obrolan_id, ${kolom(x)}, created_at, updated_at) VALUES (:o, :id, NOW(), NOW())`, { o: o.id, id: x.id });
  }
  return { id: Number(o.id) };
};

/**
 * Foto profil (thumbnail 96 px) untuk avatar obrolan. `kunci` = 'M12,D3,...'; hanya orang yang sekelas dengan pihak
 * (kontak + dosen kelasnya + diri sendiri) yang dilayani. Hasil { M12: dataUrl } — yang tanpa foto tidak dicantumkan.
 */
/** Kunci orang ('M12' / 'D3') yang diminta & boleh dilihat pihak (diri sendiri, kontak, dosen kelasnya). */
const kunciBoleh = async (p, kunci = '') => {
  const minta = [...new Set(String(kunci).split(',').map((k) => k.trim()).filter((k) => /^[MDA]\d+$/.test(k)))].slice(0, 200);
  if (!minta.length) return [];
  const boleh = new Set([`${p.tipe}${p.id}`, ...(await kontak(p)).map((k) => `${k.tipe}${k.id}`)]);
  const kelasIds = (await kelasPihak(p)).map((k) => k.id);
  if (kelasIds.length) (await dosenDari(kelasIds)).forEach((d) => boleh.add(`D${d.id}`));
  // Foto admin (staff) yang ikut obrolan boleh dilihat semua anggota.
  return minta.filter((k) => boleh.has(k) || k[0] === 'A');
};
const fotoProfil = async (p, kunci = '') => fotoThumbnail(await kunciBoleh(p, kunci));

/** Badge medali mahasiswa untuk ditampilkan di samping nama pengirim obrolan → { M12: [badge, ...] }. */
const medaliProfil = async (p, kunci = '') => {
  const ids = (await kunciBoleh(p, kunci)).filter((k) => k[0] === 'M').map((k) => Number(k.slice(1)));
  const badge = await badgeMahasiswa(ids);
  return Object.fromEntries([...badge.entries()].filter(([, v]) => v.length).map(([id, v]) => [`M${id}`, v]));
};

// ------------------------------------------------------------------ Admin LMS → Obrolan (pantau, hanya-baca)
/**
 * Daftar semua obrolan (grup kelas & pribadi) yang sudah ada pesannya: ?jenis=KELAS|PRIBADI, ?search (nama MK / kelas /
 * nama atau NIM/NIDN anggota / isi pesan), ?page, ?limit. Terbaru di atas.
 */
const adminDaftar = async (query = {}) => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(5, Number(query.limit) || 20));
  const rep = { limit, offset: (page - 1) * limit };
  // ?id = ambil satu obrolan tertentu (mis. chat pribadi yang baru dibuat admin, belum ada pesannya).
  const where = query.id ? ['o.id = :oid'] : ['EXISTS (SELECT 1 FROM obrolan_pesan x WHERE x.obrolan_id = o.id)'];
  if (query.id) rep.oid = Number(query.id);
  if (query.jenis === 'KELAS' || query.jenis === 'PRIBADI') {
    where.push('o.jenis = :jenis');
    rep.jenis = query.jenis;
  }
  if (query.search) {
    rep.s = `%${String(query.search).trim()}%`;
    where.push(`(j.nama_mata_kuliah LIKE :s OR j.kode_mata_kuliah LIKE :s OR j.kelas LIKE :s
      OR EXISTS (SELECT 1 FROM obrolan_anggota a LEFT JOIN mahasiswa m ON m.id = a.mahasiswa_id LEFT JOIN dosen d ON d.id = a.dosen_id LEFT JOIN users u ON u.id = a.user_id
                  WHERE a.obrolan_id = o.id AND (m.nama_lengkap LIKE :s OR m.nim LIKE :s OR d.nama_lengkap LIKE :s OR d.nidn LIKE :s OR u.name LIKE :s))
      OR EXISTS (SELECT 1 FROM obrolan_pesan x WHERE x.obrolan_id = o.id AND x.isi LIKE :s))`);
  }
  const dari = `FROM obrolan o LEFT JOIN jadwal_kuliah j ON j.id = o.jadwal_kuliah_id WHERE ${where.join(' AND ')}`;
  const [rows, [total]] = await Promise.all([
    q(
      `SELECT o.id, o.jenis, j.nama_mata_kuliah AS mk, j.kode_mata_kuliah AS kodeMk, j.kelas,
              (SELECT mk.ikon FROM mata_kuliah mk WHERE mk.id = j.mata_kuliah_id) AS ikon,
              (SELECT COUNT(*) FROM obrolan_pesan x WHERE x.obrolan_id = o.id) AS jumlahPesan,
              (SELECT MAX(x.id) FROM obrolan_pesan x WHERE x.obrolan_id = o.id) AS pesanTerakhirId
         ${dari} ORDER BY pesanTerakhirId DESC LIMIT :limit OFFSET :offset`,
      rep
    ),
    q(`SELECT COUNT(*) AS n ${dari}`, rep),
  ]);
  const ids = rows.map((r) => Number(r.id));
  const [anggota, terakhir] = ids.length
    ? await Promise.all([
        q(
          `SELECT a.obrolan_id AS id, a.mahasiswa_id AS mhs, a.dosen_id AS dsn, a.user_id AS usr, COALESCE(m.nama_lengkap, u.name, ${NAMA_DOSEN}) AS nama, COALESCE(m.nim, d.nidn) AS nomor
             FROM obrolan_anggota a JOIN obrolan o ON o.id = a.obrolan_id AND o.jenis = 'PRIBADI'
             LEFT JOIN mahasiswa m ON m.id = a.mahasiswa_id LEFT JOIN dosen d ON d.id = a.dosen_id LEFT JOIN users u ON u.id = a.user_id
            WHERE a.obrolan_id IN (:ids)`,
          { ids }
        ),
        q(
          `SELECT p.obrolan_id AS id, p.isi, p.lampiran_nama AS lampiranNama, p.ditarik_at AS ditarik, p.created_at AS waktu,
                  COALESCE(m.nama_lengkap, u.name, ${NAMA_DOSEN}) AS pengirim
             FROM obrolan_pesan p LEFT JOIN mahasiswa m ON m.id = p.mahasiswa_id LEFT JOIN dosen d ON d.id = p.dosen_id LEFT JOIN users u ON u.id = p.user_id
            WHERE p.id IN (:pids)`,
          { pids: rows.map((r) => Number(r.pesanTerakhirId)) }
        ),
      ])
    : [[], []];
  const data = rows.map((r) => {
    const id = Number(r.id);
    const t = terakhir.find((x) => Number(x.id) === id);
    const ang = anggota
      .filter((a) => Number(a.id) === id)
      .map((a) => ({ tipe: a.usr ? 'A' : a.dsn ? 'D' : 'M', id: Number(a.usr ?? a.dsn ?? a.mhs), nama: a.nama, nomor: a.nomor ?? 'Admin' }))
      // Admin ditampilkan terakhir (foto kecil di daftar), lawan bicaranya yang utama.
      .sort((x, y) => (x.tipe === 'A') - (y.tipe === 'A'));
    return {
      id,
      jenis: r.jenis,
      nama: r.jenis === 'KELAS' ? r.mk ?? 'Grup kelas' : ang.map((a) => a.nama).join(' & ') || 'Chat pribadi',
      keterangan: r.jenis === 'KELAS' ? `${r.kodeMk ?? ''} · Kelas ${r.kelas ?? '-'}` : ang.map((a) => (a.tipe === 'A' ? 'Admin' : `${a.tipe === 'D' ? 'Dosen' : 'NIM'} ${a.nomor}`)).join(' · '),
      kodeMataKuliah: r.kodeMk ?? null,
      ikon: r.ikon ?? null,
      anggota: ang,
      jumlahPesan: Number(r.jumlahPesan),
      terakhir: t
        ? { isi: t.ditarik ? '🚫 Pesan ditarik' : t.isi || (t.lampiranNama ? `📎 ${t.lampiranNama}` : ''), waktu: t.waktu, pengirim: t.pengirim }
        : null,
    };
  });
  return { data, meta: { total: Number(total.n), page, limit, totalPages: Math.max(1, Math.ceil(Number(total.n) / limit)) } };
};

/** Pesan satu obrolan untuk admin (sebagai pihak 'A': pesan miliknya = saya); tidak menandai dibaca. */
const adminPesan = (userId, obrolanId, setelah = 0, sebelum = 0, dari = 0) =>
  listPesan({ tipe: 'A', id: Number(userId) }, obrolanId, setelah, sebelum, dari);

const adminLampiran = async (obrolanId, pesanId) => {
  const [r] = await q('SELECT lampiran, lampiran_nama AS nama, lampiran_tipe AS tipe FROM obrolan_pesan WHERE id = :id AND obrolan_id = :o', {
    id: Number(pesanId),
    o: Number(obrolanId),
  });
  if (!r?.lampiran) throw new ApiError(404, 'Lampiran tidak ditemukan');
  return r;
};

/** Cari dosen & mahasiswa (aktif) untuk memulai chat pribadi dari LMS → Obrolan. */
const adminKontak = async (search = '') => {
  const s = `%${String(search).trim()}%`;
  const [mhs, dsn] = await Promise.all([
    q(
      `SELECT m.id, m.nim AS nomor, m.nama_lengkap AS nama, j.nama_jurusan AS keterangan FROM mahasiswa m LEFT JOIN jurusan j ON j.id = m.jurusan_id
        WHERE m.is_active = 1 AND (m.nama_lengkap LIKE :s OR m.nim LIKE :s) ORDER BY m.nama_lengkap LIMIT 20`,
      { s }
    ),
    q(
      `SELECT d.id, d.nidn AS nomor, ${NAMA_DOSEN} AS nama FROM dosen d
        WHERE d.is_delete = 0 AND d.is_active = 1 AND (d.nama_lengkap LIKE :s OR d.nidn LIKE :s) ORDER BY d.nama_lengkap LIMIT 20`,
      { s }
    ),
  ]);
  return [
    ...dsn.map((r) => ({ tipe: 'D', id: Number(r.id), nomor: r.nomor, nama: r.nama, keterangan: 'Dosen' })),
    ...mhs.map((r) => ({ tipe: 'M', id: Number(r.id), nomor: r.nomor, nama: r.nama, keterangan: r.keterangan ?? 'Mahasiswa' })),
  ];
};

/** Admin memulai / membuka chat pribadi dengan dosen atau mahasiswa (kunci 'A:<userId>:<M|D><id>'); kembalikan id obrolan. */
const adminMulaiPribadi = async (userId, lawan) => {
  const l = { tipe: lawan.tipe === 'D' ? 'D' : 'M', id: Number(lawan.id) };
  const [ada] = await q(l.tipe === 'D' ? 'SELECT id FROM dosen WHERE id = :id AND is_delete = 0' : 'SELECT id FROM mahasiswa WHERE id = :id', { id: l.id });
  if (!ada) throw new ApiError(404, l.tipe === 'D' ? 'Dosen tidak ditemukan' : 'Mahasiswa tidak ditemukan');
  const kunci = `A:${Number(userId)}:${l.tipe}${l.id}`;
  await exec("INSERT IGNORE INTO obrolan (jenis, kunci, created_at, updated_at) VALUES ('PRIBADI', :kunci, NOW(), NOW())", { kunci });
  const [o] = await q('SELECT id FROM obrolan WHERE kunci = :kunci', { kunci });
  await exec('INSERT IGNORE INTO obrolan_anggota (obrolan_id, user_id, created_at, updated_at) VALUES (:o, :id, NOW(), NOW())', { o: o.id, id: Number(userId) });
  await exec(`INSERT IGNORE INTO obrolan_anggota (obrolan_id, ${kolom(l)}, created_at, updated_at) VALUES (:o, :id, NOW(), NOW())`, { o: o.id, id: l.id });
  return { id: Number(o.id) };
};

/** Foto (thumbnail) anggota untuk avatar di tampilan admin — tanpa cek kekerabatan kelas. */
const adminFoto = (kunci = '') =>
  fotoThumbnail([...new Set(String(kunci).split(',').map((k) => k.trim()).filter((k) => /^[MDA]\d+$/.test(k)))].slice(0, 200));

module.exports = { adminKontak, adminMulaiPribadi, adminDaftar, adminPesan, adminLampiran, adminFoto, fotoProfil, medaliProfil, listObrolan, totalBelumDibaca, kontak, listPesan, lampiranPesan, kirimPesan, tarikPesan, mulaiPribadi };
