const ApiError = require('./ApiError');

/**
 * Akun COA kas/bank Finance (tabel fin_akun, DB bersama) untuk kolom "Masuk ke Akun" di form pembayaran Keuangan
 * (kuliah, TA/skripsi, perpanjangan TA, wisuda, SP, sertifikasi, biaya lain). Hanya akun rincian (tanpa anak) yang aktif
 * dan berjenis kas/bank, mis. Kas Kecil, Kas Besar, Bank Mandiri, Bank BTN. Integrasi Finance memakai akun ini sebagai
 * sisi debit jurnal penerimaan mahasiswa.
 */
const SQL_AKUN = `SELECT a.id, a.kode, a.nama, a.nama_bank AS namaBank, a.no_rekening AS noRekening
                    FROM fin_akun a JOIN fin_jenis_akun j ON j.id = a.jenis_akun_id
                   WHERE j.is_kas_bank = 1 AND a.is_active = 1
                     AND NOT EXISTS (SELECT 1 FROM fin_akun c WHERE c.parent_id = a.id)`;

const listAkunKasBank = (sequelize) => sequelize.query(`${SQL_AKUN} ORDER BY a.kode`, { type: sequelize.QueryTypes.SELECT });

/**
 * Hook beforeSave model pembayaran: validasi akunKasId dan isi kodeBank (label bank di kwitansi, riwayat, dashboard
 * kasir) dari nama akun, supaya konsisten dengan akun yang dipilih.
 */
const isiKodeBankDariAkun = async (instance, options = {}) => {
  if (!instance.changed('akunKasId') || !instance.akunKasId) return;
  const { sequelize } = instance.constructor;
  const [akun] = await sequelize.query(`${SQL_AKUN} AND a.id = :id`, {
    replacements: { id: instance.akunKasId },
    type: sequelize.QueryTypes.SELECT,
    transaction: options.transaction,
  });
  if (!akun) throw new ApiError(400, 'Akun kas/bank tidak valid. Pilih akun rincian kas/bank yang aktif di COA Finance.');
  instance.kodeBank = String(akun.nama).slice(0, 30);
};

module.exports = { listAkunKasBank, isiKodeBankDariAkun };
