'use strict';

/**
 * Admin (akun staff) bisa ikut mengirim pesan di obrolan e-learning dari LMS → Obrolan:
 * - obrolan_pesan.user_id     : pengirim akun staff (mahasiswa_id & dosen_id kosong);
 * - obrolan_pesan.label_admin : badge yang tampil di samping nama (mis. "Superadmin" / "Developer").
 * Hak kirim = can_create menu LMS_OBROLAN_MANAGEMENT → diberikan ke SUPERADMIN.
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('obrolan_pesan', 'user_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
      after: 'dosen_id',
      references: { model: 'users', key: 'id' },
      onDelete: 'SET NULL',
    });
    await queryInterface.addColumn('obrolan_pesan', 'label_admin', { type: Sequelize.STRING(30), allowNull: true, after: 'user_id' });
    await queryInterface.sequelize.query(
      `UPDATE role_menu_permissions p JOIN menus m ON m.id = p.menu_id JOIN roles r ON r.id = p.role_id
          SET p.can_create = 1 WHERE m.code = 'LMS_OBROLAN_MANAGEMENT' AND r.code = 'SUPERADMIN'`
    );
  },

  down: async (queryInterface) => {
    await queryInterface.sequelize.query('DELETE FROM obrolan_pesan WHERE user_id IS NOT NULL');
    await queryInterface.removeColumn('obrolan_pesan', 'label_admin');
    await queryInterface.removeColumn('obrolan_pesan', 'user_id');
  },
};
