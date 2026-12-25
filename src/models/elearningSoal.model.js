// E-learning: soal pilihan ganda sebuah kuis.
module.exports = (sequelize, DataTypes) => {
  const ElearningSoal = sequelize.define(
    'ElearningSoal',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      kontenId: { type: DataTypes.INTEGER, allowNull: false },
      urutan: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
      pertanyaan: { type: DataTypes.TEXT, allowNull: false },
      // Array teks pilihan jawaban (disimpan sebagai JSON).
      pilihan: {
        type: DataTypes.TEXT,
        allowNull: false,
        get() {
          try {
            const v = JSON.parse(this.getDataValue('pilihan') || '[]');
            return Array.isArray(v) ? v : [];
          } catch {
            return [];
          }
        },
        set(v) {
          this.setDataValue('pilihan', JSON.stringify(Array.isArray(v) ? v : []));
        },
      },
      // Soal satu jawaban: indeks jawaban benar. Soal multi: indeks jawaban benar pertama (kunci lengkap di jawabanBenarList).
      jawabanBenar: { type: DataTypes.INTEGER, allowNull: false },
      // true = mahasiswa memilih semua jawaban benar (checkbox); dinilai benar hanya bila pilihannya tepat sama dengan kunci.
      multiJawaban: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      // Kunci soal multi: array indeks pilihan yang benar, terurut (JSON). null untuk soal satu jawaban.
      jawabanBenarList: {
        type: DataTypes.TEXT,
        allowNull: true,
        get() {
          const raw = this.getDataValue('jawabanBenarList');
          if (!raw) return null;
          try {
            const v = JSON.parse(raw);
            return Array.isArray(v) ? v : null;
          } catch {
            return null;
          }
        },
        set(v) {
          this.setDataValue('jawabanBenarList', Array.isArray(v) && v.length ? JSON.stringify(v) : null);
        },
      },
    },
    { tableName: 'elearning_soal', underscored: true, timestamps: true }
  );

  ElearningSoal.associate = (models) => {
    ElearningSoal.belongsTo(models.ElearningKonten, { foreignKey: 'kontenId', as: 'konten' });
  };

  return ElearningSoal;
};
