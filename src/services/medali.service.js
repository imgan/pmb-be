const { sequelize } = require('../models');
const ApiError = require('../utils/ApiError');
const { GRADE_BOBOT } = require('../utils/gradeScale');
const { loadKelompokKode, pilihNilaiEfektif } = require('../utils/ekuivalensiMatkul');
const { getPagination, getPagingMeta } = require('../utils/pagination');

/**
 * Sistem Medali & Badge Mahasiswa (FSD 24-11-2026).
 *
 * Penghitungan (`sinkron`) dijalankan scheduler tiap 1 jam (jobs/medali.job.js) dan dari tombol "Sinkron sekarang"
 * di Modul Admin. Sumber data:
 * - nilai_mahasiswa      → IPS per semester (Σ bobot×SKS / Σ SKS, skala gradeScale), IPK dari nilai yang diakui
 *                          (MK ulang / konversi kurikulum dihitung sekali), jumlah MK bernilai A;
 * - yudisium             → status lulus (Legenda Akademik, Cumlaude);
 * - elearning_konten TUGAS (terbit, ditujukan ke mahasiswa lewat KRS disetujui) + elearning_tugas_jawaban;
 * - kehadiran_mahasiswa  → status HADIR / IZIN / SAKIT / ALPA per pertemuan (kehadiran_dosen, tidak dihapus).
 * Medali per-semester kehadiran / tugas hanya dihitung untuk tahun ajaran yang sudah lewat (sebelum TA aktif),
 * agar medali tidak diberikan di tengah semester. Medali yang sudah diperoleh tidak hilang; yang dicabut Admin tidak
 * diberikan ulang (barisnya tetap ada dengan dicabut_at). Rumus tiap medali dipilih dari kolom `rumus`; ambang tingkat
 * & parameter (rentang IPS, jam batas, dst.) dapat diubah Admin.
 */
const q = (sql, replacements = {}, t) => sequelize.query(sql, { replacements, type: sequelize.QueryTypes.SELECT, transaction: t });
const exec = (sql, replacements = {}, t) => sequelize.query(sql, { replacements, transaction: t });

const TINGKAT = ['PERUNGGU', 'PERAK', 'EMAS', 'BERLIAN'];
const KATEGORI = ['IPK', 'KONSISTENSI', 'TUGAS', 'KEHADIRAN', 'KELULUSAN'];
/** Rumus penghitungan yang dikenal sistem (dipilih Admin saat menambah medali). */
const RUMUS = {
  IPS_SEMESTER: { label: 'IPS semester dalam rentang (satu medali per semester)', bertingkat: false, satuan: 'IPS', parameter: ['min', 'max'] },
  JUMLAH_NILAI_A: { label: 'Jumlah mata kuliah bernilai A (kumulatif)', bertingkat: true, satuan: 'nilai A' },
  KONSISTENSI_IPS: { label: 'IPS ≥ batas selama N semester berturut-turut', bertingkat: false, satuan: 'semester', parameter: ['minIps', 'jumlahSemester'] },
  LEGENDA: { label: 'IPS ≥ batas di semua semester sampai lulus', bertingkat: false, satuan: 'semester', parameter: ['minIps'] },
  CUMLAUDE: { label: 'Lulus dengan IPK ≥ batas, tepat waktu, tanpa nilai D/E', bertingkat: false, satuan: 'IPK', parameter: ['minIpk', 'maksSemester'] },
  TUGAS_TEPAT_WAKTU: { label: 'Jumlah tugas terkumpul tepat waktu', bertingkat: true, satuan: 'tugas' },
  TUGAS_AWAL: { label: 'Jumlah tugas dikumpulkan ≥ N jam sebelum tenggat', bertingkat: true, satuan: 'tugas', parameter: ['jamSebelum'] },
  TUGAS_SEMPURNA: { label: 'Jumlah tugas dengan nilai ≥ batas', bertingkat: true, satuan: 'tugas', parameter: ['nilai'] },
  TUGAS_SEMESTER_LENGKAP: { label: 'Jumlah semester tanpa tugas terlewat', bertingkat: true, satuan: 'semester' },
  HADIR: { label: 'Jumlah pertemuan hadir (kumulatif)', bertingkat: true, satuan: 'pertemuan' },
  HADIR_ONTIME_BERUNTUN: { label: 'Hadir tepat waktu (tanpa telat) berturut-turut', bertingkat: true, satuan: 'kali beruntun', parameter: ['batasMenit'] },
  HADIR_SEMPURNA: { label: 'Jumlah semester dengan kehadiran 100%', bertingkat: true, satuan: 'semester' },
  TANPA_ALPA: { label: 'Semester berturut-turut tanpa Alpa', bertingkat: true, satuan: 'semester' },
};

const parseJson = (s, d) => {
  try {
    return s ? JSON.parse(s) : d;
  } catch {
    return d;
  }
};
const bentukMedali = (r) => ({
  id: Number(r.id),
  kode: r.kode,
  nama: r.nama,
  kategori: r.kategori,
  rumus: r.rumus,
  deskripsi: r.deskripsi,
  kriteria: r.kriteria,
  bertingkat: !!Number(r.bertingkat),
  tingkat: r.tingkat,
  ambang: parseJson(r.ambang, null),
  parameter: parseJson(r.parameter, {}),
  ikon: r.ikon,
  warnaPita: r.warna_pita ?? r.warnaPita,
  urutan: Number(r.urutan),
  isActive: !!Number(r.is_active ?? r.isActive),
});
const daftarMedali = async (hanyaAktif = false) =>
  (await q(`SELECT * FROM medali ${hanyaAktif ? 'WHERE is_active = 1' : ''} ORDER BY urutan, id`)).map(bentukMedali);
const daftarTingkat = async () =>
  (await q('SELECT kode, nama, urutan, warna, poin FROM medali_tingkat ORDER BY urutan')).map((t) => ({ ...t, urutan: Number(t.urutan), poin: Number(t.poin) }));

// ------------------------------------------------------------------ Pengumpulan data
const ipDari = (rows) => {
  const sks = rows.reduce((s, n) => s + Number(n.sks || 0), 0);
  if (!sks) return 0;
  return Math.round((rows.reduce((s, n) => s + (GRADE_BOBOT[n.grade] ?? 0) * Number(n.sks || 0), 0) / sks) * 100) / 100;
};
const kelompokkan = (rows, kunci = 'mhs') => {
  const m = new Map();
  rows.forEach((r) => {
    const k = Number(r[kunci]);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  });
  return m;
};
/** Urutan tahun ajaran (tahun mulai, Ganjil lalu Genap) & batas "sudah lewat" = sebelum TA aktif. */
const urutanTa = async () => {
  const ta = await q('SELECT id, tahun_mulai AS tahun, jenis_semester AS jenis, is_active AS aktif FROM tahun_ajaran WHERE is_delete = 0');
  const nilai = (t) => Number(t.tahun) * 2 + (t.jenis === 'GENAP' ? 1 : 0);
  const aktif = ta.find((t) => Number(t.aktif));
  const batas = aktif ? nilai(aktif) : Infinity;
  return { posisi: new Map(ta.map((t) => [Number(t.id), nilai(t)])), batas };
};

const kumpulkanData = async (mahasiswaId = null) => {
  const filter = (kolom) => (mahasiswaId ? `AND ${kolom} = :mhs` : '');
  const [nilai, yudisium, tugas, hadir, kelompokOf, ta] = await Promise.all([
    q(`SELECT mahasiswa_id AS mhs, mahasiswa_id AS mahasiswaId, kode_mata_kuliah AS kodeMataKuliah, semester, sks, grade FROM nilai_mahasiswa WHERE 1 ${filter('mahasiswa_id')}`, {
      mhs: mahasiswaId,
    }),
    q(`SELECT mahasiswa_id AS mhs FROM yudisium WHERE 1 ${filter('mahasiswa_id')}`, { mhs: mahasiswaId }),
    // Tugas yang ditujukan ke mahasiswa (KRS disetujui; target SEMUA atau dipilih/grup) + jawabannya bila ada.
    q(
      `SELECT k.mahasiswa_id AS mhs, c.id AS konten, c.tenggat, j.tahun_ajaran_id AS ta,
              tj.id AS jawaban, tj.terlambat, tj.created_at AS dikumpulkan, tj.nilai
         FROM krs k
         JOIN krs_detail kd ON kd.krs_id = k.id
         JOIN jadwal_kuliah j ON j.id = kd.jadwal_kuliah_id
         JOIN elearning_konten c ON c.jadwal_kuliah_id = kd.jadwal_kuliah_id AND c.jenis = 'TUGAS' AND c.is_published = 1
         LEFT JOIN elearning_tugas_jawaban tj ON tj.konten_id = c.id AND tj.mahasiswa_id = k.mahasiswa_id
        WHERE k.status = 'DISETUJUI' ${filter('k.mahasiswa_id')}
          AND (c.target = 'SEMUA' OR EXISTS (SELECT 1 FROM elearning_konten_mahasiswa x WHERE x.konten_id = c.id AND x.mahasiswa_id = k.mahasiswa_id))
        GROUP BY k.mahasiswa_id, c.id`,
      { mhs: mahasiswaId }
    ),
    q(
      `SELECT km.mahasiswa_id AS mhs, km.status, km.keterangan, km.created_at AS presensiAt, kd.tanggal_realisasi AS tanggal, kd.jam_masuk AS jam, j.tahun_ajaran_id AS ta
         FROM kehadiran_mahasiswa km
         JOIN kehadiran_dosen kd ON kd.id = km.kehadiran_dosen_id AND kd.is_delete = 0
         JOIN jadwal_kuliah j ON j.id = kd.jadwal_kuliah_id
        WHERE 1 ${filter('km.mahasiswa_id')}`,
      { mhs: mahasiswaId }
    ),
    loadKelompokKode(),
    urutanTa(),
  ]);
  return {
    nilai: kelompokkan(nilai),
    efektif: kelompokkan(pilihNilaiEfektif(nilai, kelompokOf)),
    lulus: new Set(yudisium.map((r) => Number(r.mhs))),
    tugas: kelompokkan(tugas),
    hadir: kelompokkan(hadir),
    ta,
  };
};

// ------------------------------------------------------------------ Rumus
/** IPS per semester (urut semester naik). */
const ipsPerSemester = (nilai) => {
  const per = kelompokkan(nilai, 'semester');
  return [...per.keys()].sort((a, b) => a - b).map((s) => ({ semester: s, ips: ipDari(per.get(s)) }));
};
/** Deret berturut-turut terpanjang; `cocok(i)` per elemen, `lanjut(a, b)` = b tepat setelah a. */
const deretTerpanjang = (list, cocok, lanjut) => {
  let best = { panjang: 0, akhir: null };
  let cur = 0;
  list.forEach((x, i) => {
    if (!cocok(x)) {
      cur = 0;
      return;
    }
    cur = i > 0 && cur > 0 && lanjut(list[i - 1], x) ? cur + 1 : 1;
    if (cur > best.panjang) best = { panjang: cur, akhir: x };
  });
  return best;
};
/** Semester (tahun ajaran sudah lewat) yang punya data: Map(posisiTa → baris[]), urut naik. */
const perTaLewat = (rows, ta) => {
  const m = new Map();
  rows.forEach((r) => {
    const pos = ta.posisi.get(Number(r.ta));
    if (pos == null || pos >= ta.batas) return;
    if (!m.has(pos)) m.set(pos, []);
    m.get(pos).push(r);
  });
  return [...m.entries()].sort((a, b) => a[0] - b[0]);
};
/** Presensi mandiri tercatat lebih dari batasMs setelah kelas dimulai (tanggal_realisasi + jam_masuk, jam lokal server). */
const telat = (h, batasMs) => {
  if (h.keterangan !== 'Presensi mandiri mahasiswa' || !h.jam || !h.tanggal || !h.presensiAt) return false;
  const mulai = new Date(`${h.tanggal}T${String(h.jam).slice(0, 8)}`);
  return !Number.isNaN(mulai.getTime()) && new Date(h.presensiAt).getTime() - mulai.getTime() > batasMs;
};
const jamKe = (s) => {
  const [h, mnt] = String(s ?? '').split(':').map(Number);
  return Number.isFinite(h) ? h * 60 + (mnt || 0) : null;
};

/**
 * Hitung satu medali untuk satu mahasiswa → { progres, perolehan: [{ tingkat, semester, nilai, keterangan }] }.
 * Medali bertingkat: semua tingkat yang tercapai (riwayat), semester 0.
 */
const hitungMedali = (m, mhsId, d) => {
  const p = m.parameter ?? {};
  const nilai = d.nilai.get(mhsId) ?? [];
  const efektif = d.efektif.get(mhsId) ?? [];
  const tugas = d.tugas.get(mhsId) ?? [];
  const hadir = d.hadir.get(mhsId) ?? [];
  const tingkatDari = (v) =>
    m.ambang ? TINGKAT.filter((t) => m.ambang[t] != null && Number(m.ambang[t]) > 0 && v >= Number(m.ambang[t])).map((t) => ({ tingkat: t, semester: 0, nilai: v })) : [];
  const tetap = (ok, v, keterangan) => ({ progres: v, perolehan: ok ? [{ tingkat: m.tingkat || 'EMAS', semester: 0, nilai: v, keterangan }] : [] });

  switch (m.rumus) {
    case 'IPS_SEMESTER': {
      const ips = ipsPerSemester(nilai);
      const min = Number(p.min ?? 0);
      const max = Number(p.max ?? 4);
      return {
        progres: ips.length ? ips[ips.length - 1].ips : 0,
        perolehan: ips
          .filter((x) => x.ips >= min && x.ips <= max)
          .map((x) => ({ tingkat: m.tingkat || 'PERUNGGU', semester: x.semester, nilai: x.ips, keterangan: `IPS semester ${x.semester} = ${x.ips.toFixed(2)}` })),
      };
    }
    case 'JUMLAH_NILAI_A': {
      const n = efektif.filter((x) => x.grade === 'A').length;
      return { progres: n, perolehan: tingkatDari(n) };
    }
    case 'KONSISTENSI_IPS': {
      const ips = ipsPerSemester(nilai);
      const min = Number(p.minIps ?? 3);
      const target = Number(p.jumlahSemester ?? 3);
      const d2 = deretTerpanjang(ips, (x) => x.ips >= min, (a, b) => b.semester === a.semester + 1);
      return tetap(d2.panjang >= target, d2.panjang, d2.panjang >= target ? `IPS ≥ ${min.toFixed(2)} selama ${d2.panjang} semester berturut-turut` : null);
    }
    case 'LEGENDA': {
      const ips = ipsPerSemester(nilai);
      const min = Number(p.minIps ?? 3.5);
      const semua = ips.length > 0 && ips.every((x) => x.ips >= min);
      const n = deretTerpanjang(ips, (x) => x.ips >= min, (a, b) => b.semester === a.semester + 1).panjang;
      return tetap(semua && d.lulus.has(mhsId), n, `IPS ≥ ${min.toFixed(2)} di ${ips.length} semester sampai lulus`);
    }
    case 'CUMLAUDE': {
      const ipk = ipDari(efektif);
      const maksSmt = nilai.reduce((s, x) => Math.max(s, Number(x.semester)), 0);
      const ok =
        d.lulus.has(mhsId) && ipk >= Number(p.minIpk ?? 3.51) && maksSmt <= Number(p.maksSemester ?? 8) && !efektif.some((x) => ['D', 'E'].includes(x.grade));
      return tetap(ok, ipk, `IPK ${ipk.toFixed(2)}, lulus dalam ${maksSmt} semester`);
    }
    case 'TUGAS_TEPAT_WAKTU': {
      const n = tugas.filter((t) => t.jawaban && !Number(t.terlambat)).length;
      return { progres: n, perolehan: tingkatDari(n) };
    }
    case 'TUGAS_AWAL': {
      const jam = Number(p.jamSebelum ?? 24);
      const n = tugas.filter((t) => t.jawaban && t.tenggat && new Date(t.dikumpulkan) <= new Date(new Date(t.tenggat).getTime() - jam * 3_600_000)).length;
      return { progres: n, perolehan: tingkatDari(n) };
    }
    case 'TUGAS_SEMPURNA': {
      const batas = Number(p.nilai ?? 100);
      const n = tugas.filter((t) => t.jawaban && t.nilai != null && Number(t.nilai) >= batas).length;
      return { progres: n, perolehan: tingkatDari(n) };
    }
    case 'TUGAS_SEMESTER_LENGKAP': {
      const n = perTaLewat(tugas, d.ta).filter(([, rows]) => rows.every((t) => t.jawaban)).length;
      return { progres: n, perolehan: tingkatDari(n) };
    }
    case 'HADIR': {
      const n = hadir.filter((h) => h.status === 'HADIR').length;
      return { progres: n, perolehan: tingkatDari(n) };
    }
    case 'HADIR_ONTIME_BERUNTUN': {
      // Urut kronologis semua pertemuan. HADIR tepat waktu → +1; telat atau ALPA → mulai dari nol; IZIN/SAKIT dilewati.
      // Telat = presensi mandiri lebih dari batasMenit setelah dosen memulai kelas (jam_masuk). HADIR yang diinput dosen
      // tidak punya jam datang → dianggap tepat waktu. Medali dari deret terpanjang; progres = deret yang sedang berjalan.
      const batasMs = Number(p.batasMenit ?? 15) * 60_000;
      const urut = [...hadir].sort((a, b) => String(a.tanggal).localeCompare(String(b.tanggal)) || String(a.jam ?? '').localeCompare(String(b.jam ?? '')));
      let jalan = 0;
      let terpanjang = 0;
      urut.forEach((h) => {
        if (h.status === 'IZIN' || h.status === 'SAKIT') return;
        if (h.status === 'HADIR' && !telat(h, batasMs)) {
          jalan += 1;
          terpanjang = Math.max(terpanjang, jalan);
        } else jalan = 0;
      });
      return { progres: jalan, perolehan: tingkatDari(terpanjang) };
    }
    case 'HADIR_SEMPURNA': {
      const n = perTaLewat(hadir, d.ta).filter(([, rows]) => rows.every((h) => h.status === 'HADIR')).length;
      return { progres: n, perolehan: tingkatDari(n) };
    }
    case 'TANPA_ALPA': {
      // Berturut-turut = semester (TA) berurutan yang diikuti mahasiswa (punya presensi), tanpa satu pun Alpa.
      const per = perTaLewat(hadir, d.ta);
      const n = deretTerpanjang(per, ([, rows]) => !rows.some((h) => h.status === 'ALPA'), () => true).panjang;
      return { progres: n, perolehan: tingkatDari(n) };
    }
    default:
      return { progres: 0, perolehan: [] };
  }
};

// ------------------------------------------------------------------ Sinkron (scheduler / manual)
let sedangSinkron = null;

const jalankanSinkron = async (pemicu, userId) => {
  const mulai = new Date();
  const [idSinkron] = await exec('INSERT INTO medali_sinkron (pemicu, mulai, user_id) VALUES (:pemicu, :mulai, :user)', { pemicu, mulai, user: userId ?? null });
  try {
    const [medali, data] = await Promise.all([daftarMedali(true), kumpulkanData()]);
    const mhsIds = [...new Set([...data.nilai.keys(), ...data.tugas.keys(), ...data.hadir.keys(), ...data.lulus])];
    const sudah = new Set(
      (await q('SELECT mahasiswa_id AS m, medali_id AS d, tingkat, semester FROM medali_mahasiswa')).map((r) => `${r.m}|${r.d}|${r.tingkat}|${r.semester}`)
    );
    const baru = [];
    const progres = [];
    for (const mhs of mhsIds) {
      for (const m of medali) {
        const h = hitungMedali(m, mhs, data);
        progres.push([mhs, m.id, Math.round(Number(h.progres || 0) * 100) / 100]);
        h.perolehan.forEach((x) => {
          const k = `${mhs}|${m.id}|${x.tingkat}|${x.semester}`;
          if (sudah.has(k)) return;
          sudah.add(k);
          baru.push({ mhs, medali: m.id, ...x });
        });
      }
    }
    // Medali bertingkat: punya tingkat atas (mis. dari pemberian manual) → tingkat di bawahnya otomatis ikut diperoleh.
    const bertingkat = new Set(medali.filter((m) => m.bertingkat).map((m) => m.id));
    const aktif = await q('SELECT mahasiswa_id AS m, medali_id AS d, tingkat FROM medali_mahasiswa WHERE dicabut_at IS NULL AND semester = 0');
    [...aktif, ...baru.map((x) => ({ m: x.mhs, d: x.medali, tingkat: x.tingkat }))]
      .filter((r) => bertingkat.has(Number(r.d)))
      .forEach((r) => {
        TINGKAT.slice(0, TINGKAT.indexOf(r.tingkat)).forEach((t) => {
          const k = `${r.m}|${r.d}|${t}|0`;
          if (sudah.has(k)) return;
          sudah.add(k);
          baru.push({ mhs: Number(r.m), medali: Number(r.d), tingkat: t, semester: 0, nilai: null, keterangan: `Otomatis karena sudah meraih tingkat ${r.tingkat}` });
        });
      });
    // Medali IPK per semester (Cendekia … Cendekia Istimewa): meraih tingkat atas di suatu semester → medali IPK
    // bertingkat lebih rendah di semester yang sama ikut diperoleh.
    const medaliIps = medali.filter((m) => m.rumus === 'IPS_SEMESTER' && m.tingkat);
    const ipsOf = new Map(medaliIps.map((m) => [m.id, m]));
    const aktifIps = await q('SELECT mahasiswa_id AS m, medali_id AS d, tingkat, semester FROM medali_mahasiswa WHERE dicabut_at IS NULL AND semester > 0');
    [...aktifIps, ...baru.map((x) => ({ m: x.mhs, d: x.medali, tingkat: x.tingkat, semester: x.semester }))]
      .filter((r) => ipsOf.has(Number(r.d)))
      .forEach((r) => {
        const sumber = ipsOf.get(Number(r.d));
        medaliIps
          .filter((m) => TINGKAT.indexOf(m.tingkat) < TINGKAT.indexOf(r.tingkat))
          .forEach((m) => {
            const k = `${r.m}|${m.id}|${m.tingkat}|${r.semester}`;
            if (sudah.has(k)) return;
            sudah.add(k);
            baru.push({ mhs: Number(r.m), medali: m.id, tingkat: m.tingkat, semester: Number(r.semester), nilai: null, keterangan: `Otomatis karena meraih ${sumber.nama} di semester ${r.semester}` });
          });
      });
    await sequelize.transaction(async (t) => {
      for (let i = 0; i < progres.length; i += 500) {
        const part = progres.slice(i, i + 500);
        await exec(
          `INSERT INTO medali_progres (mahasiswa_id, medali_id, nilai, updated_at) VALUES ${part.map(() => '(?, ?, ?, NOW())').join(', ')}
           ON DUPLICATE KEY UPDATE nilai = VALUES(nilai), updated_at = NOW()`,
          part.flat(),
          t
        );
      }
      for (let i = 0; i < baru.length; i += 300) {
        const part = baru.slice(i, i + 300);
        await exec(
          `INSERT IGNORE INTO medali_mahasiswa (mahasiswa_id, medali_id, tingkat, semester, nilai, tanggal_perolehan, sumber, keterangan, created_at, updated_at)
           VALUES ${part.map(() => "(?, ?, ?, ?, ?, NOW(), 'OTOMATIS', ?, NOW(), NOW())").join(', ')}`,
          part.flatMap((x) => [x.mhs, x.medali, x.tingkat, x.semester, x.nilai ?? null, x.keterangan ?? null]),
          t
        );
        await exec(
          `INSERT INTO medali_log (mahasiswa_id, medali_id, tingkat, semester, aksi, sumber, alasan, created_at)
           VALUES ${part.map(() => "(?, ?, ?, ?, 'BERI', 'OTOMATIS', ?, NOW())").join(', ')}`,
          part.flatMap((x) => [x.mhs, x.medali, x.tingkat, x.semester, x.keterangan ?? null]),
          t
        );
      }
    });
    await exec('UPDATE medali_sinkron SET selesai = NOW(), jumlah_mahasiswa = :n, jumlah_baru = :b WHERE id = :id', { id: idSinkron, n: mhsIds.length, b: baru.length });
    return { mahasiswa: mhsIds.length, baru: baru.length };
  } catch (err) {
    await exec('UPDATE medali_sinkron SET selesai = NOW(), galat = :g WHERE id = :id', { id: idSinkron, g: String(err?.message ?? err).slice(0, 2000) }).catch(() => {});
    throw err;
  }
};

/** Jalankan penghitungan; bila sedang berjalan, tunggu yang sedang berjalan (tidak dobel). */
const sinkron = (pemicu = 'JADWAL', userId = null) => {
  if (!sedangSinkron) {
    sedangSinkron = jalankanSinkron(pemicu, userId).finally(() => {
      sedangSinkron = null;
    });
  }
  return sedangSinkron;
};

// ------------------------------------------------------------------ Admin
const statusSinkron = async () => {
  const riwayat = await q(
    `SELECT s.id, s.pemicu, s.mulai, s.selesai, s.jumlah_mahasiswa AS jumlahMahasiswa, s.jumlah_baru AS jumlahBaru, s.galat, u.name AS oleh
       FROM medali_sinkron s LEFT JOIN users u ON u.id = s.user_id ORDER BY s.id DESC LIMIT 10`
  );
  return { berjalan: !!sedangSinkron, riwayat };
};

const ringkasanAdmin = async () => {
  const [medali, tingkat, jumlah, sinkronInfo] = await Promise.all([
    daftarMedali(),
    daftarTingkat(),
    q('SELECT medali_id AS id, COUNT(DISTINCT mahasiswa_id) AS n FROM medali_mahasiswa WHERE dicabut_at IS NULL GROUP BY medali_id'),
    statusSinkron(),
  ]);
  const n = new Map(jumlah.map((r) => [Number(r.id), Number(r.n)]));
  return {
    medali: medali.map((m) => ({ ...m, jumlahMahasiswa: n.get(m.id) ?? 0 })),
    tingkat,
    rumus: Object.entries(RUMUS).map(([kode, r]) => ({ kode, ...r })),
    kategori: KATEGORI,
    sinkron: sinkronInfo,
  };
};

const validasiMedali = (b, rumus) => {
  const r = RUMUS[rumus];
  if (!r) throw new ApiError(400, 'Rumus medali tidak dikenal');
  if (r.bertingkat) {
    const a = b.ambang ?? {};
    const angka = TINGKAT.map((t) => Number(a[t]));
    if (angka.some((x) => !Number.isFinite(x) || x <= 0)) throw new ApiError(400, 'Ambang setiap tingkat wajib diisi angka > 0');
    if (angka.some((x, i) => i > 0 && x <= angka[i - 1])) throw new ApiError(400, 'Ambang harus naik: Perunggu < Perak < Emas < Berlian');
  } else if (!TINGKAT.includes(b.tingkat)) throw new ApiError(400, 'Pilih tingkat medali');
  const p = b.parameter ?? {};
  if (rumus === 'IPS_SEMESTER' && !(Number(p.min) <= Number(p.max))) throw new ApiError(400, 'Rentang IPS tidak valid (min ≤ max)');
  if (rumus === 'HADIR_ONTIME_BERUNTUN' && !(Number(p.batasMenit) >= 0)) throw new ApiError(400, 'Batas menit telat tidak valid');
  return r;
};

const simpanMedali = async (id, b, userId) => {
  const lama = id ? (await q('SELECT * FROM medali WHERE id = :id', { id }))[0] : null;
  if (id && !lama) throw new ApiError(404, 'Medali tidak ditemukan');
  const rumus = lama ? lama.rumus : b.rumus;
  const r = validasiMedali(b, rumus);
  const nilai = {
    nama: String(b.nama).trim(),
    kategori: b.kategori,
    deskripsi: b.deskripsi || null,
    kriteria: String(b.kriteria).trim(),
    bertingkat: r.bertingkat ? 1 : 0,
    tingkat: r.bertingkat ? null : b.tingkat,
    ambang: r.bertingkat ? JSON.stringify(Object.fromEntries(TINGKAT.map((t) => [t, Number(b.ambang[t])]))) : null,
    parameter: JSON.stringify(b.parameter ?? {}),
    ikon: b.ikon || 'star',
    warna: b.warnaPita || '#2f74d0',
    aktif: b.isActive === false ? 0 : 1,
    user: userId ?? null,
  };
  if (lama) {
    await exec(
      `UPDATE medali SET nama = :nama, kategori = :kategori, deskripsi = :deskripsi, kriteria = :kriteria, bertingkat = :bertingkat, tingkat = :tingkat,
              ambang = :ambang, parameter = :parameter, ikon = :ikon, warna_pita = :warna, is_active = :aktif, updated_by = :user, updated_at = NOW() WHERE id = :id`,
      { ...nilai, id }
    );
    return Number(id);
  }
  const kode = String(b.kode ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{2,20}$/.test(kode)) throw new ApiError(400, 'Kode medali 2–20 karakter (huruf besar, angka, tanda -)');
  if ((await q('SELECT id FROM medali WHERE kode = :kode', { kode })).length) throw new ApiError(400, `Kode ${kode} sudah dipakai`);
  const [urut] = await q('SELECT COALESCE(MAX(urutan), 0) + 1 AS n FROM medali');
  const [idBaru] = await exec(
    `INSERT INTO medali (kode, nama, kategori, rumus, deskripsi, kriteria, bertingkat, tingkat, ambang, parameter, ikon, warna_pita, urutan, is_active, updated_by, created_at, updated_at)
     VALUES (:kode, :nama, :kategori, :rumus, :deskripsi, :kriteria, :bertingkat, :tingkat, :ambang, :parameter, :ikon, :warna, :urutan, :aktif, :user, NOW(), NOW())`,
    { ...nilai, kode, rumus, urutan: urut.n }
  );
  return idBaru;
};

const setAktif = async (id, aktif, userId) => {
  const [m] = await q('SELECT id, nama FROM medali WHERE id = :id', { id });
  if (!m) throw new ApiError(404, 'Medali tidak ditemukan');
  await exec('UPDATE medali SET is_active = :a, updated_by = :u, updated_at = NOW() WHERE id = :id', { id, a: aktif ? 1 : 0, u: userId ?? null });
  return { id: Number(id), nama: m.nama, isActive: !!aktif };
};

const simpanTingkat = async (list) => {
  for (const t of list) {
    if (!TINGKAT.includes(t.kode)) throw new ApiError(400, `Tingkat ${t.kode} tidak dikenal`);
    await exec('UPDATE medali_tingkat SET poin = :poin, updated_at = NOW() WHERE kode = :kode', { kode: t.kode, poin: Math.max(0, Math.round(Number(t.poin) || 0)) });
  }
  return daftarTingkat();
};

const listPerolehan = async (query) => {
  const { page, limit, offset } = getPagination(query);
  const where = ['1 = 1'];
  const rep = { limit, offset };
  if (query.search) {
    where.push('(m.nim LIKE :s OR m.nama_lengkap LIKE :s)');
    rep.s = `%${query.search}%`;
  }
  if (query.medaliId) {
    where.push('mm.medali_id = :medali');
    rep.medali = Number(query.medaliId);
  }
  if (query.status === 'AKTIF') where.push('mm.dicabut_at IS NULL');
  if (query.status === 'DICABUT') where.push('mm.dicabut_at IS NOT NULL');
  const dari = `FROM medali_mahasiswa mm JOIN mahasiswa m ON m.id = mm.mahasiswa_id JOIN medali d ON d.id = mm.medali_id
                LEFT JOIN users ub ON ub.id = mm.diberi_oleh LEFT JOIN users uc ON uc.id = mm.dicabut_oleh WHERE ${where.join(' AND ')}`;
  const [rows, [total]] = await Promise.all([
    q(
      `SELECT mm.id, mm.tingkat, mm.semester, mm.nilai, mm.tanggal_perolehan AS tanggal, mm.sumber, mm.keterangan, mm.dicabut_at AS dicabutAt, mm.alasan_cabut AS alasanCabut,
              m.id AS mahasiswaId, m.nim, m.nama_lengkap AS nama, d.id AS medaliId, d.kode, d.nama AS medali, d.ikon, d.warna_pita AS warnaPita,
              ub.name AS diberiOleh, uc.name AS dicabutOleh
         ${dari} ORDER BY mm.tanggal_perolehan DESC, mm.id DESC LIMIT :limit OFFSET :offset`,
      rep
    ),
    q(`SELECT COUNT(*) AS n ${dari}`, rep),
  ]);
  return { data: rows.map((r) => ({ ...r, nilai: r.nilai == null ? null : Number(r.nilai) })), meta: getPagingMeta(Number(total.n), page, limit) };
};

const beriManual = async ({ mahasiswaId, medaliId, tingkat, semester, alasan }, userId) => {
  const [m] = await q('SELECT id, nama FROM mahasiswa WHERE id = :id', { id: mahasiswaId });
  if (!m) throw new ApiError(404, 'Mahasiswa tidak ditemukan');
  const [d] = await q('SELECT id, nama, bertingkat, tingkat FROM medali WHERE id = :id', { id: medaliId });
  if (!d) throw new ApiError(404, 'Medali tidak ditemukan');
  const tk = Number(d.bertingkat) ? tingkat : d.tingkat || tingkat;
  if (!TINGKAT.includes(tk)) throw new ApiError(400, 'Pilih tingkat medali');
  const smt = Number(semester) || 0;
  const [ada] = await q('SELECT id, dicabut_at AS dicabut FROM medali_mahasiswa WHERE mahasiswa_id = :m AND medali_id = :d AND tingkat = :t AND semester = :s', {
    m: mahasiswaId,
    d: medaliId,
    t: tk,
    s: smt,
  });
  if (ada && !ada.dicabut) throw new ApiError(400, 'Mahasiswa sudah memiliki medali ini');
  await sequelize.transaction(async (t) => {
    if (ada) {
      // Medali yang pernah dicabut diberikan kembali secara manual.
      await exec(
        `UPDATE medali_mahasiswa SET dicabut_at = NULL, dicabut_oleh = NULL, alasan_cabut = NULL, sumber = 'MANUAL', keterangan = :alasan, diberi_oleh = :u,
                tanggal_perolehan = NOW(), updated_at = NOW() WHERE id = :id`,
        { id: ada.id, alasan, u: userId ?? null },
        t
      );
    } else {
      await exec(
        `INSERT INTO medali_mahasiswa (mahasiswa_id, medali_id, tingkat, semester, tanggal_perolehan, sumber, keterangan, diberi_oleh, created_at, updated_at)
         VALUES (:m, :d, :t, :s, NOW(), 'MANUAL', :alasan, :u, NOW(), NOW())`,
        { m: mahasiswaId, d: medaliId, t: tk, s: smt, alasan, u: userId ?? null },
        t
      );
    }
    await exec(
      "INSERT INTO medali_log (mahasiswa_id, medali_id, tingkat, semester, aksi, sumber, alasan, user_id, created_at) VALUES (:m, :d, :t, :s, 'BERI', 'MANUAL', :alasan, :u, NOW())",
      { m: mahasiswaId, d: medaliId, t: tk, s: smt, alasan, u: userId ?? null },
      t
    );
    // Medali bertingkat: tingkat di bawahnya yang belum dimiliki ikut diberikan (yang pernah dicabut tetap dicabut).
    if (Number(d.bertingkat)) {
      for (const bawah of TINGKAT.slice(0, TINGKAT.indexOf(tk))) {
        const ket = `Ikut diberikan bersama tingkat ${tk}`;
        const [, terpengaruh] = await exec(
          `INSERT IGNORE INTO medali_mahasiswa (mahasiswa_id, medali_id, tingkat, semester, tanggal_perolehan, sumber, keterangan, diberi_oleh, created_at, updated_at)
           VALUES (:m, :d, :t, 0, NOW(), 'MANUAL', :ket, :u, NOW(), NOW())`,
          { m: mahasiswaId, d: medaliId, t: bawah, ket, u: userId ?? null },
          t
        );
        if (Number(terpengaruh) > 0) {
          await exec(
            "INSERT INTO medali_log (mahasiswa_id, medali_id, tingkat, semester, aksi, sumber, alasan, user_id, created_at) VALUES (:m, :d, :t, 0, 'BERI', 'MANUAL', :ket, :u, NOW())",
            { m: mahasiswaId, d: medaliId, t: bawah, ket, u: userId ?? null },
            t
          );
        }
      }
    }
  });
  return { mahasiswa: m.nama, medali: d.nama, tingkat: tk };
};

const cabut = async (id, alasan, userId) => {
  const [r] = await q('SELECT * FROM medali_mahasiswa WHERE id = :id', { id });
  if (!r) throw new ApiError(404, 'Perolehan medali tidak ditemukan');
  if (r.dicabut_at) throw new ApiError(400, 'Medali ini sudah dicabut');
  await sequelize.transaction(async (t) => {
    await exec('UPDATE medali_mahasiswa SET dicabut_at = NOW(), dicabut_oleh = :u, alasan_cabut = :alasan, updated_at = NOW() WHERE id = :id', { id, u: userId ?? null, alasan }, t);
    await exec(
      "INSERT INTO medali_log (mahasiswa_id, medali_id, tingkat, semester, aksi, sumber, alasan, user_id, created_at) VALUES (:m, :d, :t, :s, 'CABUT', 'MANUAL', :alasan, :u, NOW())",
      { m: r.mahasiswa_id, d: r.medali_id, t: r.tingkat, s: r.semester, alasan, u: userId ?? null },
      t
    );
  });
  return { id: Number(id) };
};

const listLog = async (query) => {
  const { page, limit, offset } = getPagination(query);
  const rep = { limit, offset, s: `%${query.search ?? ''}%` };
  const dari = `FROM medali_log l JOIN mahasiswa m ON m.id = l.mahasiswa_id JOIN medali d ON d.id = l.medali_id LEFT JOIN users u ON u.id = l.user_id
                WHERE (:s = '%%' OR m.nim LIKE :s OR m.nama_lengkap LIKE :s OR d.nama LIKE :s)`;
  const [rows, [total]] = await Promise.all([
    q(
      `SELECT l.id, l.tingkat, l.semester, l.aksi, l.sumber, l.alasan, l.created_at AS waktu, m.nim, m.nama_lengkap AS nama, d.kode, d.nama AS medali, u.name AS oleh
         ${dari} ORDER BY l.id DESC LIMIT :limit OFFSET :offset`,
      rep
    ),
    q(`SELECT COUNT(*) AS n ${dari}`, rep),
  ]);
  return { data: rows, meta: getPagingMeta(Number(total.n), page, limit) };
};

/** Cari mahasiswa (NIM / nama) untuk form beri medali manual. */
const cariMahasiswa = (search) =>
  q('SELECT id, nim, nama_lengkap AS nama FROM mahasiswa WHERE nim LIKE :s OR nama_lengkap LIKE :s ORDER BY nama_lengkap LIMIT 20', { s: `%${search ?? ''}%` });

// ------------------------------------------------------------------ Mahasiswa / Dosen (tampilan medali)
/**
 * Medali seorang mahasiswa: semua medali aktif dengan perolehan (tidak dicabut), tingkat tertinggi, progres ke tingkat
 * berikutnya, dan total poin (poin tingkat tertinggi per medali; medali IPK per semester dijumlah per semester).
 */
const medaliMahasiswa = async (mahasiswaId) => {
  const [medali, tingkat, dapat, progres] = await Promise.all([
    daftarMedali(true),
    daftarTingkat(),
    q(
      `SELECT medali_id AS id, tingkat, semester, nilai, tanggal_perolehan AS tanggal, sumber, keterangan
         FROM medali_mahasiswa WHERE mahasiswa_id = :m AND dicabut_at IS NULL ORDER BY tanggal_perolehan`,
      { m: mahasiswaId }
    ),
    q('SELECT medali_id AS id, nilai FROM medali_progres WHERE mahasiswa_id = :m', { m: mahasiswaId }),
  ]);
  const urut = new Map(tingkat.map((t) => [t.kode, t.urutan]));
  const poinOf = new Map(tingkat.map((t) => [t.kode, t.poin]));
  const prog = new Map(progres.map((r) => [Number(r.id), Number(r.nilai)]));
  // Poin medali IPK per semester: hanya tingkat tertinggi tiap semester (tingkat bawah yang ikut diperoleh tidak dobel).
  const ipsIds = new Set(medali.filter((m) => m.rumus === 'IPS_SEMESTER').map((m) => m.id));
  const maksPerSemester = new Map();
  dapat
    .filter((r) => ipsIds.has(Number(r.id)))
    .forEach((r) => maksPerSemester.set(Number(r.semester), Math.max(maksPerSemester.get(Number(r.semester)) ?? 0, poinOf.get(r.tingkat) ?? 0)));
  let poin = [...maksPerSemester.values()].reduce((a, b) => a + b, 0);
  const hasil = medali.map((m) => {
    const rows = dapat.filter((r) => Number(r.id) === m.id).map((r) => ({ ...r, nilai: r.nilai == null ? null : Number(r.nilai), semester: Number(r.semester) }));
    const tertinggi = rows.reduce((a, r) => (!a || (urut.get(r.tingkat) ?? 0) > (urut.get(a.tingkat) ?? 0) ? r : a), null);
    if (m.rumus !== 'IPS_SEMESTER' && tertinggi) poin += poinOf.get(tertinggi.tingkat) ?? 0;
    const nilai = prog.get(m.id) ?? 0;
    const berikut = m.bertingkat && m.ambang ? TINGKAT.find((t) => !rows.some((r) => r.tingkat === t) && Number(m.ambang[t]) > 0) : null;
    return {
      id: m.id,
      kode: m.kode,
      nama: m.nama,
      kategori: m.kategori,
      kriteria: m.kriteria,
      deskripsi: m.deskripsi,
      bertingkat: m.bertingkat,
      ambang: m.ambang,
      tingkatTetap: m.tingkat,
      ikon: m.ikon,
      warnaPita: m.warnaPita,
      satuan: RUMUS[m.rumus]?.satuan ?? '',
      perSemester: m.rumus === 'IPS_SEMESTER',
      dimiliki: !!tertinggi,
      tingkat: tertinggi?.tingkat ?? null,
      tanggal: tertinggi?.tanggal ?? null,
      jumlah: rows.length,
      riwayat: rows,
      progres: { nilai, berikut, target: berikut ? Number(m.ambang[berikut]) : null },
    };
  });
  return { medali: hasil, tingkat, poin };
};

/**
 * Badge ringkas untuk banyak mahasiswa sekaligus (mis. di samping nama pada komentar e-learning): satu badge per medali
 * aktif yang dimiliki (tingkat tertinggi); medali IPK per semester hanya diwakili satu yang tingkatnya paling tinggi.
 * Diurutkan dari tingkat tertinggi. @returns {Promise<Map<number, {nama, tingkat, namaTingkat, ikon, warnaPita}[]>>}
 */
const badgeMahasiswa = async (mahasiswaIds) => {
  const ids = [...new Set(mahasiswaIds.map(Number).filter(Boolean))];
  const hasil = new Map();
  if (!ids.length) return hasil;
  const [rows, tingkat] = await Promise.all([
    q(
      `SELECT mm.mahasiswa_id AS mhs, mm.medali_id AS id, mm.tingkat, m.nama, m.ikon, m.warna_pita AS warnaPita, m.rumus, m.urutan
         FROM medali_mahasiswa mm JOIN medali m ON m.id = mm.medali_id
        WHERE mm.mahasiswa_id IN (:ids) AND mm.dicabut_at IS NULL AND m.is_active = 1`,
      { ids }
    ),
    daftarTingkat(),
  ]);
  const urut = (kode) => TINGKAT.indexOf(kode);
  const namaTingkat = new Map(tingkat.map((t) => [t.kode, t.nama]));
  const perMhs = new Map();
  rows.forEach((r) => {
    const mhs = Number(r.mhs);
    // Kunci: medali IPK per semester digabung jadi satu wakil per mahasiswa.
    const kunci = r.rumus === 'IPS_SEMESTER' ? 'IPS' : `M${r.id}`;
    const peta = perMhs.get(mhs) ?? new Map();
    const lama = peta.get(kunci);
    if (!lama || urut(r.tingkat) > urut(lama.tingkat)) peta.set(kunci, r);
    perMhs.set(mhs, peta);
  });
  perMhs.forEach((peta, mhs) =>
    hasil.set(
      mhs,
      [...peta.values()]
        .sort((a, b) => urut(b.tingkat) - urut(a.tingkat) || Number(a.urutan) - Number(b.urutan))
        .map((r) => ({ nama: r.nama, tingkat: r.tingkat, namaTingkat: namaTingkat.get(r.tingkat) ?? r.tingkat, ikon: r.ikon, warnaPita: r.warnaPita }))
    )
  );
  return hasil;
};

module.exports = {
  badgeMahasiswa,
  TINGKAT,
  RUMUS,
  sinkron,
  statusSinkron,
  ringkasanAdmin,
  simpanMedali,
  setAktif,
  simpanTingkat,
  listPerolehan,
  beriManual,
  cabut,
  listLog,
  cariMahasiswa,
  medaliMahasiswa,
};
