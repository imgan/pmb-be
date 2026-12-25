'use strict';

// Tabel penghitung unduhan APK + menu Modul Admin "Unduhan Aplikasi" (hak akses = Role Management).
const MENU = { name: 'Unduhan Aplikasi', code: 'ADMIN_APK_MANAGEMENT', path: '/unduhan-apk', icon: 'android' };

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const now = new Date();
    await queryInterface.createTable('apk_unduhan', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      berkas: { type: Sequelize.STRING(100), allowNull: false, unique: true },
      jumlah: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      terakhir_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });

    const q = (sql, replacements) => queryInterface.sequelize.query(sql, { replacements, type: queryInterface.sequelize.QueryTypes.SELECT });
    const [existing] = await q('SELECT id FROM menus WHERE code = :code LIMIT 1', { code: MENU.code });
    if (existing) return;
    // Taruh di urutan terakhir menu Modul Admin.
    const [last] = await q("SELECT MAX(order_number) AS n FROM menus WHERE module = 'admin' AND parent_id IS NULL");
    const urutan = (last?.n ?? 0) + 1;
    await queryInterface.bulkInsert('menus', [
      { parent_id: null, ...MENU, order_number: urutan, is_active: true, is_public: false, module: 'admin', created_at: now, updated_at: now },
    ]);
    const [menu] = await q('SELECT id FROM menus WHERE code = :code LIMIT 1', { code: MENU.code });
    const perms = await q(
      `SELECT p.role_id, p.can_create, p.can_read, p.can_update, p.can_delete
         FROM role_menu_permissions p JOIN menus m ON m.id = p.menu_id WHERE m.code = 'ROLE_MANAGEMENT'`
    );
    if (perms.length) {
      await queryInterface.bulkInsert(
        'role_menu_permissions',
        perms.map((p) => ({ ...p, menu_id: menu.id, created_at: now, updated_at: now }))
      );
    }
  },

  down: async (queryInterface) => {
    const q = (sql, replacements) => queryInterface.sequelize.query(sql, { replacements, type: queryInterface.sequelize.QueryTypes.SELECT });
    const [menu] = await q('SELECT id FROM menus WHERE code = :code LIMIT 1', { code: MENU.code });
    if (menu) {
      await queryInterface.bulkDelete('role_menu_permissions', { menu_id: menu.id });
      await queryInterface.bulkDelete('menus', { id: menu.id });
    }
    await queryInterface.dropTable('apk_unduhan');
  },
};
