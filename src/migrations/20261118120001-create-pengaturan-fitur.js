'use strict';

/**
 * Saklar fitur aplikasi yang bisa dinyalakan / dimatikan superadmin dari Modul Admin → Pengaturan Fitur.
 * Baris pertama: SOAL_AI (Buat soal kuis dari materi dengan AI di LMS dosen).
 * Menu baru disisipkan sebelum ReadMe; hak akses disalin dari Role Management.
 */
const MENU = { name: 'Pengaturan Fitur', code: 'ADMIN_PENGATURAN_FITUR_MANAGEMENT', path: '/pengaturan-fitur', icon: 'toggle_on' };

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('pengaturan_fitur', {
      kode: { type: Sequelize.STRING(60), primaryKey: true },
      nama: { type: Sequelize.STRING(150), allowNull: false },
      modul: { type: Sequelize.STRING(60), allowNull: true },
      keterangan: { type: Sequelize.TEXT, allowNull: true },
      aktif: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      updated_by: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'users', key: 'id' }, onDelete: 'SET NULL' },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    const now = new Date();
    await queryInterface.bulkInsert('pengaturan_fitur', [
      {
        kode: 'SOAL_AI',
        nama: 'Buat soal kuis dari materi (AI)',
        modul: 'LMS',
        keterangan:
          'Dosen mengunggah materi PDF / PPTX / DOCX di form kuis, lalu AI (Claude) menyusun soal pilihan ganda untuk direview. Memakai kredit Claude API (ANTHROPIC_API_KEY). Bila dimatikan, panel AI tidak tampil di form kuis dosen.',
        aktif: true,
        created_at: now,
        updated_at: now,
      },
    ]);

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
    const [menu] = await q('SELECT id, order_number FROM menus WHERE code = :code LIMIT 1', { code: MENU.code });
    if (menu) {
      await queryInterface.bulkDelete('role_menu_permissions', { menu_id: menu.id });
      await queryInterface.bulkDelete('menus', { id: menu.id });
      await queryInterface.sequelize.query("UPDATE menus SET order_number = order_number - 1 WHERE code = 'ADMIN_README_MANAGEMENT'");
    }
    await queryInterface.dropTable('pengaturan_fitur');
  },
};
