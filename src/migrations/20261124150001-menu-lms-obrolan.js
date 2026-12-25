'use strict';

/**
 * Menu LMS → Obrolan (pantau obrolan grup kelas & chat pribadi e-learning, hanya-baca), disisipkan setelah Forum Diskusi.
 * Hak baca: SUPERADMIN + role yang sudah punya akses baca Forum Diskusi.
 */
const MENU = { name: 'Obrolan', code: 'LMS_OBROLAN_MANAGEMENT', path: '/obrolan', icon: 'chat' };

module.exports = {
  up: async (queryInterface) => {
    const q = (sql, replacements) => queryInterface.sequelize.query(sql, { replacements, type: queryInterface.sequelize.QueryTypes.SELECT });
    const [ada] = await q('SELECT id FROM menus WHERE code = :code LIMIT 1', { code: MENU.code });
    if (ada) return;
    const [forum] = await q("SELECT id, order_number FROM menus WHERE code = 'LMS_FORUM_MANAGEMENT' LIMIT 1");
    const [last] = await q("SELECT MAX(order_number) AS n FROM menus WHERE module = 'lms' AND parent_id IS NULL");
    const urutan = forum ? forum.order_number + 1 : (last?.n ?? 0) + 1;
    await queryInterface.sequelize.query("UPDATE menus SET order_number = order_number + 1 WHERE module = 'lms' AND parent_id IS NULL AND order_number >= :n", {
      replacements: { n: urutan },
    });
    const now = new Date();
    await queryInterface.bulkInsert('menus', [{ parent_id: null, ...MENU, order_number: urutan, is_active: true, is_public: false, module: 'lms', created_at: now, updated_at: now }]);
    const [menu] = await q('SELECT id FROM menus WHERE code = :code LIMIT 1', { code: MENU.code });
    const roles = await q(
      `SELECT DISTINCT r.id FROM roles r
        LEFT JOIN role_menu_permissions p ON p.role_id = r.id AND p.can_read = 1 AND p.menu_id = :forum
        WHERE r.code = 'SUPERADMIN' OR p.id IS NOT NULL`,
      { forum: forum?.id ?? 0 }
    );
    if (roles.length) {
      await queryInterface.bulkInsert(
        'role_menu_permissions',
        roles.map((r) => ({ role_id: r.id, menu_id: menu.id, can_create: false, can_read: true, can_update: false, can_delete: false, created_at: now, updated_at: now }))
      );
    }
  },

  down: async (queryInterface) => {
    const q = (sql, replacements) => queryInterface.sequelize.query(sql, { replacements, type: queryInterface.sequelize.QueryTypes.SELECT });
    const [menu] = await q('SELECT id, order_number FROM menus WHERE code = :code LIMIT 1', { code: MENU.code });
    if (!menu) return;
    await queryInterface.bulkDelete('role_menu_permissions', { menu_id: menu.id });
    await queryInterface.bulkDelete('menus', { id: menu.id });
    await queryInterface.sequelize.query("UPDATE menus SET order_number = order_number - 1 WHERE module = 'lms' AND parent_id IS NULL AND order_number > :n", {
      replacements: { n: menu.order_number },
    });
  },
};
