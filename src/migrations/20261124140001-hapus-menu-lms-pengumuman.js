'use strict';

/**
 * Berita Kampus di e-learning dihapus → menu LMS → Pengumuman (CRUD berita kampus) ikut dihapus.
 * Data pengumuman & menu BAAK → Pengumuman tetap (dipakai halaman Pengumuman portal mahasiswa / dosen).
 */
const MENU = { name: 'Pengumuman', code: 'LMS_PENGUMUMAN_MANAGEMENT', path: '/pengumuman', icon: 'campaign' };
const q = (queryInterface, sql, replacements) => queryInterface.sequelize.query(sql, { replacements, type: queryInterface.sequelize.QueryTypes.SELECT });

module.exports = {
  up: async (queryInterface) => {
    const [menu] = await q(queryInterface, 'SELECT id, order_number FROM menus WHERE code = :code LIMIT 1', { code: MENU.code });
    if (!menu) return;
    await queryInterface.bulkDelete('role_menu_permissions', { menu_id: menu.id });
    await queryInterface.bulkDelete('menus', { id: menu.id });
    // Rapatkan urutan menu LMS setelahnya.
    await queryInterface.sequelize.query("UPDATE menus SET order_number = order_number - 1 WHERE module = 'lms' AND parent_id IS NULL AND order_number > :n", {
      replacements: { n: menu.order_number },
    });
  },

  down: async (queryInterface) => {
    const [ada] = await q(queryInterface, 'SELECT id FROM menus WHERE code = :code LIMIT 1', { code: MENU.code });
    if (ada) return;
    const [laporan] = await q(queryInterface, "SELECT order_number FROM menus WHERE code = 'LMS_LAPORAN_MANAGEMENT' LIMIT 1");
    const urutan = laporan?.order_number ?? 99;
    await queryInterface.sequelize.query("UPDATE menus SET order_number = order_number + 1 WHERE module = 'lms' AND parent_id IS NULL AND order_number >= :n", {
      replacements: { n: urutan },
    });
    const now = new Date();
    await queryInterface.bulkInsert('menus', [{ parent_id: null, ...MENU, order_number: urutan, is_active: true, is_public: false, module: 'lms', created_at: now, updated_at: now }]);
  },
};
