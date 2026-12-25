module.exports = (sequelize, DataTypes) => {
  const TahunAjaran = sequelize.define(
    'TahunAjaran',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      // Unik bersama jenisSemester (index uq_tahun_ajaran_nama_semester): Ganjil & Genap memakai nama yang sama.
      nama: { type: DataTypes.STRING(20), allowNull: false },
      tahunMulai: { type: DataTypes.INTEGER, allowNull: false },
      tahunSelesai: { type: DataTypes.INTEGER, allowNull: false },
      jenisSemester: { type: DataTypes.ENUM('GANJIL', 'GENAP'), allowNull: false, defaultValue: 'GANJIL' },
      isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      isDelete: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      // Terisi saat periode ini pertama kali diaktifkan & counter cuti sudah ditambah; aktivasi ulang tidak menambah lagi.
      cutiDiprosesAt: { type: DataTypes.DATE, allowNull: true },
      createdBy: { type: DataTypes.INTEGER, allowNull: true },
      updatedBy: { type: DataTypes.INTEGER, allowNull: true },
    },
    {
      tableName: 'tahun_ajaran',
      underscored: true,
      timestamps: true,
      defaultScope: { where: { isDelete: false } },
      scopes: { withDeleted: {} },
    }
  );

  TahunAjaran.associate = (models) => {
    TahunAjaran.hasMany(models.Mahasiswa, { foreignKey: 'tahunAjaranId', as: 'mahasiswaList' });
    TahunAjaran.hasMany(models.JadwalKuliah, { foreignKey: 'tahunAjaranId', as: 'jadwalKuliahList' });
    TahunAjaran.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
    TahunAjaran.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' });
  };

  return TahunAjaran;
};
