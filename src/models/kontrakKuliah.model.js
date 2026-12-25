// Kontrak perkuliahan satu kelas (jadwal kuliah); `file` = data URL (PDF/Word) yang diunggah dosen.
module.exports = (sequelize, DataTypes) => {
  const KontrakKuliah = sequelize.define(
    'KontrakKuliah',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      jadwalKuliahId: { type: DataTypes.INTEGER, allowNull: false, unique: true },
      fileName: { type: DataTypes.STRING(255), allowNull: false },
      file: { type: DataTypes.TEXT('long'), allowNull: false },
      ukuran: { type: DataTypes.INTEGER, allowNull: true },
      diunggahOleh: { type: DataTypes.INTEGER, allowNull: true },
    },
    {
      tableName: 'kontrak_kuliah',
      underscored: true,
      timestamps: true,
      // File besar hanya dimuat saat diunduh.
      defaultScope: { attributes: { exclude: ['file'] } },
      scopes: { withFile: {} },
    }
  );

  KontrakKuliah.associate = (models) => {
    KontrakKuliah.belongsTo(models.JadwalKuliah, { foreignKey: 'jadwalKuliahId', as: 'jadwalKuliah' });
    KontrakKuliah.belongsTo(models.Dosen, { foreignKey: 'diunggahOleh', as: 'pengunggah' });
  };

  return KontrakKuliah;
};
