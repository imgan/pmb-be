'use strict';

// Panduan dosen (popup saat login modul dosen) + menu Modul Admin untuk mengaturnya.
const MENU = { name: 'Panduan Dosen', code: 'ADMIN_PANDUAN_DOSEN_MANAGEMENT', path: '/panduan-dosen', icon: 'help_center' };

const SEED = [
  {
    kode: 'INPUT_NILAI',
    judul: 'Cara Input Nilai UTS / Tugas / UAS',
    ikon: 'grading',
    urutan: 1,
    konten: [
      'Buka E-learning → pilih kelas yang Anda ampu.',
      'Masuk ke menu Nilai / Input Nilai pada kelas tersebut.',
      'Pilih komponen penilaian: Tugas, UTS, atau UAS.',
      'Isikan nilai tiap mahasiswa, lalu klik Simpan.',
      'Nilai akhir dihitung otomatis sesuai bobot yang ditentukan prodi.',
    ].join('\n'),
  },
  {
    kode: 'KEHADIRAN_START_KELAS',
    judul: 'Cara Memulai Kelas & Mengisi Kehadiran',
    ikon: 'co_present',
    urutan: 2,
    konten: [
      'Pada hari & jam kelas, buka detail jadwal kuliah lalu klik Mulai Kelas.',
      'Setelah kelas dimulai, mahasiswa dapat melakukan presensi mandiri dari aplikasi.',
      'Periksa daftar kehadiran dan tandai mahasiswa yang Izin / Sakit / Alpa bila perlu.',
      'Isi materi/uraian pertemuan pada form realisasi mengajar.',
      'Klik Selesai bila kelas berakhir — mahasiswa yang belum presensi otomatis tercatat Alpa.',
    ].join('\n'),
  },
  {
    kode: 'BUAT_MATERI_TUGAS',
    judul: 'Cara Membuat Materi / Tugas',
    ikon: 'library_books',
    urutan: 3,
    konten: [
      'Buka E-learning → pilih kelas → klik Bagikan / Tambah Konten.',
      'Pilih jenis konten: Materi, Video, Kuis, atau Tugas.',
      'Isi judul, deskripsi, dan lampiran/berkas pendukung.',
      'Untuk Tugas/Kuis, atur tenggat dan (bila ada) batas waktu pengerjaan.',
      'Klik Terbitkan agar konten tampil di timeline mahasiswa.',
    ].join('\n'),
  },
];

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const now = new Date();
    await queryInterface.createTable('panduan_dosen', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      kode: { type: Sequelize.STRING(60), allowNull: false, unique: true },
      judul: { type: Sequelize.STRING(160), allowNull: false },
      ikon: { type: Sequelize.STRING(40), allowNull: true },
      konten: { type: Sequelize.TEXT, allowNull: false },
      urutan: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      aktif: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.bulkInsert(
      'panduan_dosen',
      SEED.map((s) => ({ ...s, aktif: true, created_at: now, updated_at: now }))
    );

    const q = (sql, replacements) => queryInterface.sequelize.query(sql, { replacements, type: queryInterface.sequelize.QueryTypes.SELECT });
    const [existing] = await q('SELECT id FROM menus WHERE code = :code LIMIT 1', { code: MENU.code });
    if (existing) return;
    const [last] = await q("SELECT MAX(order_number) AS n FROM menus WHERE module = 'admin' AND parent_id IS NULL");
    await queryInterface.bulkInsert('menus', [
      { parent_id: null, ...MENU, order_number: (last?.n ?? 0) + 1, is_active: true, is_public: false, module: 'admin', created_at: now, updated_at: now },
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
    }
    await queryInterface.dropTable('panduan_dosen');
  },
};
