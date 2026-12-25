// Panduan dosen (popup saat login modul dosen); diatur dari Modul Admin → Panduan Dosen.
module.exports = (sequelize, DataTypes) => {
  const PanduanDosen = sequelize.define(
    'PanduanDosen',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      kode: { type: DataTypes.STRING(60), allowNull: false, unique: true },
      judul: { type: DataTypes.STRING(160), allowNull: false },
      ikon: { type: DataTypes.STRING(40), allowNull: true },
      // Isi panduan: satu langkah per baris.
      konten: { type: DataTypes.TEXT, allowNull: false },
      urutan: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      aktif: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    { tableName: 'panduan_dosen', underscored: true, timestamps: true }
  );
  return PanduanDosen;
};
