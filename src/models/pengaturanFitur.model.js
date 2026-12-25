// Saklar fitur aplikasi (Modul Admin → Pengaturan Fitur). kode = kunci tetap yang dicek di kode, mis. SOAL_AI.
module.exports = (sequelize, DataTypes) => {
  const PengaturanFitur = sequelize.define(
    'PengaturanFitur',
    {
      kode: { type: DataTypes.STRING(60), primaryKey: true },
      nama: { type: DataTypes.STRING(150), allowNull: false },
      modul: { type: DataTypes.STRING(60), allowNull: true },
      keterangan: { type: DataTypes.TEXT, allowNull: true },
      aktif: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      updatedBy: { type: DataTypes.INTEGER, allowNull: true },
    },
    { tableName: 'pengaturan_fitur', underscored: true, timestamps: true }
  );
  PengaturanFitur.associate = (models) => {
    PengaturanFitur.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' });
  };
  return PengaturanFitur;
};
