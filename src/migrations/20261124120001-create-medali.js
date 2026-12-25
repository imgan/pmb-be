'use strict';

/**
 * Sistem Medali & Badge Mahasiswa (FSD 24-11-2026):
 * - medali_tingkat   : Perunggu / Perak / Emas / Berlian (urutan, warna koin, poin) — poin bisa diubah Admin.
 * - medali           : master medali (kode, nama, kategori, rumus, ambang per tingkat / parameter, ikon, aktif).
 * - medali_mahasiswa : perolehan (satu baris per medali + tingkat + semester; semester 0 = tidak per semester);
 *                      dicabut Admin → dicabut_at terisi (baris tetap ada agar sinkron otomatis tidak memberi ulang).
 * - medali_progres   : nilai progres terakhir per mahasiswa & medali (mis. 42 tugas) untuk tampilan "42/50 menuju Perak".
 * - medali_log       : log setiap pemberian & pencabutan (otomatis / manual).
 * - medali_sinkron   : riwayat jalannya penghitungan (scheduler per jam / tombol "Sinkron sekarang").
 * Menu Modul Admin → "Medali Mahasiswa" (sebelum ReadMe); hak akses disalin dari Role Management.
 */
const MENU = { name: 'Medali Mahasiswa', code: 'ADMIN_MEDALI_MANAGEMENT', path: '/medali', icon: 'military_tech' };

const T = (p, s, e, b) => JSON.stringify({ PERUNGGU: p, PERAK: s, EMAS: e, BERLIAN: b });
// [kode, nama, kategori, rumus, kriteria, bertingkat, tingkat tetap, ambang, parameter, ikon, warna pita]
const MEDALI = [
  ['IPK-01', 'Cendekia', 'IPK', 'IPS_SEMESTER', 'IPS semester 3,00 – 3,24', 0, 'PERUNGGU', null, { min: 3.0, max: 3.24 }, 'star', '#2f74d0'],
  ['IPK-02', 'Cendekia Unggul', 'IPK', 'IPS_SEMESTER', 'IPS semester 3,25 – 3,49', 0, 'PERAK', null, { min: 3.25, max: 3.49 }, 'star', '#2f74d0'],
  ['IPK-03', 'Cendekia Cemerlang', 'IPK', 'IPS_SEMESTER', 'IPS semester 3,50 – 3,74', 0, 'EMAS', null, { min: 3.5, max: 3.74 }, 'star', '#2f74d0'],
  ['IPK-04', 'Cendekia Istimewa', 'IPK', 'IPS_SEMESTER', 'IPS semester 3,75 – 4,00', 0, 'BERLIAN', null, { min: 3.75, max: 4.0 }, 'star', '#2f74d0'],
  ['NLA-01', 'Pemburu Nilai A', 'IPK', 'JUMLAH_NILAI_A', 'Jumlah mata kuliah bernilai A (kumulatif, MK ulang dihitung sekali)', 1, null, T(5, 10, 20, 40), {}, 'teks:A', '#1e8a3a'],
  ['KON-01', 'Tiga Bintang', 'KONSISTENSI', 'KONSISTENSI_IPS', 'IPS ≥ 3,00 selama 3 semester berturut-turut', 0, 'PERAK', null, { minIps: 3.0, jumlahSemester: 3 }, 'hotel_class', '#e8673a'],
  ['KON-02', 'Pilar Prestasi', 'KONSISTENSI', 'KONSISTENSI_IPS', 'IPS ≥ 3,50 selama 4 semester berturut-turut', 0, 'EMAS', null, { minIps: 3.5, jumlahSemester: 4 }, 'account_balance', '#e8673a'],
  ['KON-03', 'Legenda Akademik', 'KONSISTENSI', 'LEGENDA', 'IPS ≥ 3,50 di semua semester, dari semester 1 sampai lulus', 0, 'BERLIAN', null, { minIps: 3.5 }, 'crown', '#e8673a'],
  ['TGS-01', 'Pejuang Tugas', 'TUGAS', 'TUGAS_TEPAT_WAKTU', 'Jumlah tugas e-learning terkumpul tepat waktu', 1, null, T(25, 50, 100, 200), {}, 'description', '#1aa37a'],
  ['TGS-02', 'Anti Deadline', 'TUGAS', 'TUGAS_AWAL', 'Tugas dikumpulkan ≥ 24 jam sebelum tenggat', 1, null, T(10, 25, 50, 100), { jamSebelum: 24 }, 'schedule', '#1aa37a'],
  ['TGS-03', 'Tugas Sempurna', 'TUGAS', 'TUGAS_SEMPURNA', 'Tugas dengan nilai 100', 1, null, T(5, 10, 25, 50), { nilai: 100 }, 'task_alt', '#1aa37a'],
  ['TGS-04', 'Tak Pernah Absen Tugas', 'TUGAS', 'TUGAS_SEMESTER_LENGKAP', 'Semester tanpa satu pun tugas terlewat', 1, null, T(1, 2, 4, 6), {}, 'content_copy', '#1aa37a'],
  ['HDR-01', 'Sang Hadir', 'KEHADIRAN', 'HADIR', 'Jumlah pertemuan hadir (kumulatif)', 1, null, T(25, 50, 100, 200), {}, 'event_available', '#1d3f73'],
  ['HDR-02', 'Pagi Juara', 'KEHADIRAN', 'HADIR_PAGI', 'Hadir di kelas yang dimulai sebelum pukul 09.00', 1, null, T(10, 25, 50, 100), { jamBatas: '09:00' }, 'light_mode', '#1d3f73'],
  ['HDR-03', 'Kehadiran Sempurna', 'KEHADIRAN', 'HADIR_SEMPURNA', 'Semester dengan kehadiran 100%', 1, null, T(1, 2, 4, 6), {}, 'calendar_month', '#1d3f73'],
  ['HDR-04', 'Tak Tergoyahkan', 'KEHADIRAN', 'TANPA_ALPA', 'Semester berturut-turut tanpa Alpa', 1, null, T(1, 2, 4, 6), {}, 'shield', '#1d3f73'],
  ['LLS-01', 'Cumlaude', 'KELULUSAN', 'CUMLAUDE', 'IPK akhir 3,51 – 4,00, lulus tepat waktu (maks. 8 semester), tanpa nilai D/E', 0, 'EMAS', null, { minIpk: 3.51, maksSemester: 8 }, 'school', '#d4507e'],
];

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const now = new Date();
    const waktu = {
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    };
    const userFk = { type: Sequelize.INTEGER, allowNull: true, references: { model: 'users', key: 'id' }, onDelete: 'SET NULL' };

    await queryInterface.createTable('medali_tingkat', {
      kode: { type: Sequelize.STRING(10), primaryKey: true },
      nama: { type: Sequelize.STRING(30), allowNull: false },
      urutan: { type: Sequelize.INTEGER, allowNull: false },
      warna: { type: Sequelize.STRING(10), allowNull: false },
      poin: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      ...waktu,
    });
    await queryInterface.bulkInsert('medali_tingkat', [
      { kode: 'PERUNGGU', nama: 'Perunggu', urutan: 1, warna: '#c97b3a', poin: 10, created_at: now, updated_at: now },
      { kode: 'PERAK', nama: 'Perak', urutan: 2, warna: '#b9bcc0', poin: 25, created_at: now, updated_at: now },
      { kode: 'EMAS', nama: 'Emas', urutan: 3, warna: '#e2b22a', poin: 50, created_at: now, updated_at: now },
      { kode: 'BERLIAN', nama: 'Berlian', urutan: 4, warna: '#a7e3f4', poin: 100, created_at: now, updated_at: now },
    ]);

    await queryInterface.createTable('medali', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      kode: { type: Sequelize.STRING(20), allowNull: false, unique: true },
      nama: { type: Sequelize.STRING(100), allowNull: false },
      kategori: { type: Sequelize.ENUM('IPK', 'KONSISTENSI', 'TUGAS', 'KEHADIRAN', 'KELULUSAN'), allowNull: false },
      rumus: { type: Sequelize.STRING(40), allowNull: false },
      deskripsi: { type: Sequelize.TEXT, allowNull: true },
      kriteria: { type: Sequelize.STRING(255), allowNull: false },
      bertingkat: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      tingkat: { type: Sequelize.STRING(10), allowNull: true },
      ambang: { type: Sequelize.TEXT, allowNull: true },
      parameter: { type: Sequelize.TEXT, allowNull: true },
      ikon: { type: Sequelize.STRING(40), allowNull: false, defaultValue: 'star' },
      warna_pita: { type: Sequelize.STRING(10), allowNull: false, defaultValue: '#2f74d0' },
      urutan: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      updated_by: userFk,
      ...waktu,
    });
    await queryInterface.bulkInsert(
      'medali',
      MEDALI.map(([kode, nama, kategori, rumus, kriteria, bertingkat, tingkat, ambang, parameter, ikon, warna], i) => ({
        kode,
        nama,
        kategori,
        rumus,
        kriteria,
        bertingkat: !!bertingkat,
        tingkat,
        ambang,
        parameter: JSON.stringify(parameter),
        ikon,
        warna_pita: warna,
        urutan: i + 1,
        is_active: true,
        created_at: now,
        updated_at: now,
      }))
    );

    const mhsFk = { type: Sequelize.INTEGER, allowNull: false, references: { model: 'mahasiswa', key: 'id' }, onDelete: 'CASCADE' };
    const medaliFk = { type: Sequelize.INTEGER, allowNull: false, references: { model: 'medali', key: 'id' }, onDelete: 'CASCADE' };

    await queryInterface.createTable('medali_mahasiswa', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      mahasiswa_id: mhsFk,
      medali_id: medaliFk,
      tingkat: { type: Sequelize.STRING(10), allowNull: false },
      semester: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      nilai: { type: Sequelize.DECIMAL(8, 2), allowNull: true },
      tanggal_perolehan: { type: Sequelize.DATE, allowNull: false },
      sumber: { type: Sequelize.ENUM('OTOMATIS', 'MANUAL'), allowNull: false, defaultValue: 'OTOMATIS' },
      keterangan: { type: Sequelize.TEXT, allowNull: true },
      diberi_oleh: userFk,
      dicabut_at: { type: Sequelize.DATE, allowNull: true },
      dicabut_oleh: userFk,
      alasan_cabut: { type: Sequelize.TEXT, allowNull: true },
      ...waktu,
    });
    await queryInterface.addIndex('medali_mahasiswa', ['mahasiswa_id', 'medali_id', 'tingkat', 'semester'], { unique: true, name: 'medali_mahasiswa_unik' });

    await queryInterface.createTable('medali_progres', {
      mahasiswa_id: { ...mhsFk, primaryKey: true },
      medali_id: { ...medaliFk, primaryKey: true },
      nilai: { type: Sequelize.DECIMAL(8, 2), allowNull: false, defaultValue: 0 },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });

    await queryInterface.createTable('medali_log', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      mahasiswa_id: mhsFk,
      medali_id: medaliFk,
      tingkat: { type: Sequelize.STRING(10), allowNull: false },
      semester: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      aksi: { type: Sequelize.ENUM('BERI', 'CABUT'), allowNull: false },
      sumber: { type: Sequelize.ENUM('OTOMATIS', 'MANUAL'), allowNull: false },
      alasan: { type: Sequelize.TEXT, allowNull: true },
      user_id: userFk,
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });

    await queryInterface.createTable('medali_sinkron', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      pemicu: { type: Sequelize.ENUM('JADWAL', 'MANUAL'), allowNull: false },
      mulai: { type: Sequelize.DATE, allowNull: false },
      selesai: { type: Sequelize.DATE, allowNull: true },
      jumlah_mahasiswa: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      jumlah_baru: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      galat: { type: Sequelize.TEXT, allowNull: true },
      user_id: userFk,
    });

    // Menu Modul Admin (sebelum ReadMe), hak akses = Role Management.
    const q = (sql, replacements) => queryInterface.sequelize.query(sql, { replacements, type: queryInterface.sequelize.QueryTypes.SELECT });
    const [existing] = await q('SELECT id FROM menus WHERE code = :code LIMIT 1', { code: MENU.code });
    if (existing) return;
    const [readme] = await q("SELECT id, order_number FROM menus WHERE code = 'ADMIN_README_MANAGEMENT' LIMIT 1");
    const [last] = await q("SELECT MAX(order_number) AS n FROM menus WHERE module = 'admin' AND parent_id IS NULL");
    const urutan = readme ? readme.order_number : (last?.n ?? 0) + 1;
    if (readme) await queryInterface.sequelize.query('UPDATE menus SET order_number = order_number + 1 WHERE id = :id', { replacements: { id: readme.id } });
    await queryInterface.bulkInsert('menus', [
      { parent_id: null, ...MENU, order_number: urutan, is_active: true, is_public: false, module: 'admin', created_at: now, updated_at: now },
    ]);
    const [menu] = await q('SELECT id FROM menus WHERE code = :code LIMIT 1', { code: MENU.code });
    const perms = await q(
      `SELECT p.role_id, p.can_create, p.can_read, p.can_update, p.can_delete
         FROM role_menu_permissions p JOIN menus m ON m.id = p.menu_id WHERE m.code = 'ROLE_MANAGEMENT'`
    );
    if (perms.length) {
      await queryInterface.bulkInsert('role_menu_permissions', perms.map((p) => ({ ...p, menu_id: menu.id, created_at: now, updated_at: now })));
    }
  },

  down: async (queryInterface) => {
    const q = (sql, replacements) => queryInterface.sequelize.query(sql, { replacements, type: queryInterface.sequelize.QueryTypes.SELECT });
    const [menu] = await q('SELECT id FROM menus WHERE code = :code LIMIT 1', { code: MENU.code });
    if (menu) {
      await queryInterface.bulkDelete('role_menu_permissions', { menu_id: menu.id });
      await queryInterface.bulkDelete('menus', { id: menu.id });
      await queryInterface.sequelize.query("UPDATE menus SET order_number = order_number - 1 WHERE code = 'ADMIN_README_MANAGEMENT'");
    }
    for (const t of ['medali_sinkron', 'medali_log', 'medali_progres', 'medali_mahasiswa', 'medali', 'medali_tingkat']) await queryInterface.dropTable(t);
  },
};
