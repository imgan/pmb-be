// Penghitung unduhan APK aplikasi mobile (SMART Mahasiswa) per berkas.
module.exports = (sequelize, DataTypes) => {
  const ApkUnduhan = sequelize.define(
    'ApkUnduhan',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      berkas: { type: DataTypes.STRING(100), allowNull: false, unique: true },
      jumlah: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      terakhirAt: { type: DataTypes.DATE, allowNull: true },
    },
    { tableName: 'apk_unduhan', underscored: true, timestamps: true }
  );
  return ApkUnduhan;
};
