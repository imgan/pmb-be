'use strict';

/**
 * Master Jadwal Ujian:
 * - jadwal_ujian.ruangan : ruangan ujian (boleh beda dari ruangan kuliah); kosong = pakai ruangan jadwal kuliah.
 * - Menu BAAK → Jadwal Ujian (setelah Jadwal Kuliah) supaya BAAK bisa mengisi / mengedit jadwal ujian semua prodi;
 *   hak akses disalin dari menu BAAK → Jadwal Kuliah.
 */
const MENU = { name: 'Jadwal Ujian', code: 'BAAK_JADWAL_UJIAN_MANAGEMENT', path: '/jadwal-ujian', icon: 'event_note' };

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('jadwal_ujian', 'ruangan', { type: Sequelize.STRING(100), allowNull: true, after: 'tanggal' });

    const q = (sql, replacements) => queryInterface.sequelize.query(sql, { replacements, type: queryInterface.sequelize.QueryTypes.SELECT });
    const [ada] = await q('SELECT id FROM menus WHERE code = :code LIMIT 1', { code: MENU.code });
    if (ada) return;
    const [jk] = await q("SELECT id, order_number FROM menus WHERE code = 'JADWAL_KULIAH_MANAGEMENT' LIMIT 1");
    const [last] = await q("SELECT MAX(order_number) AS n FROM menus WHERE module = 'baak' AND parent_id IS NULL");
    const urutan = jk ? jk.order_number + 1 : (last?.n ?? 0) + 1;
    await queryInterface.sequelize.query("UPDATE menus SET order_number = order_number + 1 WHERE module = 'baak' AND parent_id IS NULL AND order_number >= :n", {
      replacements: { n: urutan },
    });
    const now = new Date();
    await queryInterface.bulkInsert('menus', [{ parent_id: null, ...MENU, order_number: urutan, is_active: true, is_public: false, module: 'baak', created_at: now, updated_at: now }]);
    const [menu] = await q('SELECT id FROM menus WHERE code = :code LIMIT 1', { code: MENU.code });
    const perms = await q('SELECT role_id, can_create, can_read, can_update, can_delete FROM role_menu_permissions WHERE menu_id = :id', { id: jk?.id ?? 0 });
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
      await queryInterface.sequelize.query("UPDATE menus SET order_number = order_number - 1 WHERE module = 'baak' AND parent_id IS NULL AND order_number > :n", {
        replacements: { n: menu.order_number },
      });
    }
    await queryInterface.removeColumn('jadwal_ujian', 'ruangan');
  },
};
