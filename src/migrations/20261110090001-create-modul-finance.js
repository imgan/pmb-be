'use strict';

/**
 * Modul Finance (akuntansi lembaga, mengikuti alur SEVIMA Finance Cloud) di database yang sama dengan SIAKAD, tabel
 * dipisah dengan awalan `fin_`. Login memakai akun staf (username = NIP karyawan). Isi:
 * - Referensi: jenis unit kerja, unit kerja, jenis akun, kode akun (COA), pengaturan (pemetaan akun sistem),
 *   saldo awal, arus kas, tahun anggaran, switching bank, jenis tagihan, pemetaan kas & bank, peraturan kode akun.
 * - Anggaran, transaksi masuk/keluar/mutasi (+ lampiran), jurnal (umum & hasil posting), penerimaan mahasiswa
 *   (tarikan dari pembayaran SIAKAD), tutup buku bulan/tahun.
 */
const ts = (S) => ({
  created_by: { type: S.INTEGER, allowNull: true },
  updated_by: { type: S.INTEGER, allowNull: true },
  created_at: { type: S.DATE, allowNull: false, defaultValue: S.literal('CURRENT_TIMESTAMP') },
  updated_at: { type: S.DATE, allowNull: false, defaultValue: S.literal('CURRENT_TIMESTAMP') },
});
const id = (S) => ({ id: { type: S.INTEGER, primaryKey: true, autoIncrement: true } });
const fk = (S, model, allowNull = true, onDelete = 'SET NULL') => ({ type: S.INTEGER, allowNull, references: { model, key: 'id' }, onDelete });
const uang = (S) => ({ type: S.DECIMAL(16, 2), allowNull: false, defaultValue: 0 });

const TABEL = [
  'fin_tutup_buku',
  'fin_penerimaan_mahasiswa',
  'fin_lampiran',
  'fin_jurnal_detail',
  'fin_jurnal',
  'fin_transaksi_detail',
  'fin_transaksi',
  'fin_anggaran_detail',
  'fin_anggaran',
  'fin_aturan_akun',
  'fin_pemetaan_kas_bank',
  'fin_jenis_tagihan',
  'fin_switching_bank',
  'fin_saldo_awal',
  'fin_arus_kas_akun',
  'fin_arus_kas_kategori',
  'fin_pengaturan',
  'fin_tahun_anggaran',
  'fin_akun',
  'fin_jenis_akun',
  'fin_unit_kerja',
  'fin_jenis_unit_kerja',
];

// ---------- Menu sidebar ----------
const MENU = [
  { code: 'FIN_DASHBOARD', name: 'Dashboard', path: '/dashboard', icon: 'dashboard' },
  {
    code: 'FIN_REF_UMUM_GROUP', name: 'Data Pelengkap', icon: 'domain', children: [
      { code: 'FIN_JENIS_UNIT_KERJA_MANAGEMENT', name: 'Jenis Unit Kerja', path: '/referensi/jenis-unit-kerja', icon: 'category' },
      { code: 'FIN_UNIT_KERJA_MANAGEMENT', name: 'Unit Kerja', path: '/referensi/unit-kerja', icon: 'account_tree' },
    ],
  },
  {
    code: 'FIN_REF_AKUNTANSI_GROUP', name: 'Referensi Akuntansi', icon: 'menu_book', children: [
      { code: 'FIN_JENIS_AKUN_MANAGEMENT', name: 'Jenis Kode Akun', path: '/referensi/jenis-akun', icon: 'label' },
      { code: 'FIN_AKUN_MANAGEMENT', name: 'Kode Akun (COA)', path: '/referensi/kode-akun', icon: 'list_alt' },
      { code: 'FIN_PEMETAAN_AKUN_MANAGEMENT', name: 'Pemetaan Kode Akun', path: '/referensi/pemetaan-akun', icon: 'link' },
      { code: 'FIN_KAS_BANK_MANAGEMENT', name: 'Akun Kas & Bank', path: '/referensi/kas-bank', icon: 'account_balance' },
      { code: 'FIN_SALDO_AWAL_MANAGEMENT', name: 'Saldo Awal Akun', path: '/referensi/saldo-awal', icon: 'start' },
      { code: 'FIN_ARUS_KAS_MANAGEMENT', name: 'Pemetaan Arus Kas', path: '/referensi/arus-kas', icon: 'waterfall_chart' },
    ],
  },
  {
    code: 'FIN_REF_PENERIMAAN_GROUP', name: 'Referensi Penerimaan', icon: 'school', children: [
      { code: 'FIN_SWITCHING_BANK_MANAGEMENT', name: 'Switching Bank', path: '/referensi/switching-bank', icon: 'swap_horiz' },
      { code: 'FIN_JENIS_TAGIHAN_MANAGEMENT', name: 'Jenis Tagihan', path: '/referensi/jenis-tagihan', icon: 'receipt_long' },
      { code: 'FIN_PEMETAAN_KAS_BANK_MANAGEMENT', name: 'Pemetaan Kas & Bank', path: '/referensi/pemetaan-kas-bank', icon: 'compare_arrows' },
      { code: 'FIN_ATURAN_AKUN_MANAGEMENT', name: 'Peraturan Kode Akun', path: '/referensi/peraturan-akun', icon: 'rule' },
    ],
  },
  {
    code: 'FIN_ANGGARAN_GROUP', name: 'Anggaran', icon: 'savings', children: [
      { code: 'FIN_TAHUN_ANGGARAN_MANAGEMENT', name: 'Tahun Anggaran', path: '/anggaran/tahun', icon: 'calendar_month' },
      { code: 'FIN_ANGGARAN_MANAGEMENT', name: 'Anggaran', path: '/anggaran', icon: 'request_quote' },
    ],
  },
  {
    code: 'FIN_TRANSAKSI_GROUP', name: 'Transaksi', icon: 'sync_alt', children: [
      { code: 'FIN_TRANSAKSI_MASUK_MANAGEMENT', name: 'Transaksi Masuk', path: '/transaksi/masuk', icon: 'call_received' },
      { code: 'FIN_TRANSAKSI_KELUAR_MANAGEMENT', name: 'Transaksi Keluar', path: '/transaksi/keluar', icon: 'call_made' },
      { code: 'FIN_MUTASI_MANAGEMENT', name: 'Mutasi', path: '/transaksi/mutasi', icon: 'swap_vert' },
      { code: 'FIN_JURNAL_UMUM_MANAGEMENT', name: 'Jurnal Umum', path: '/transaksi/jurnal-umum', icon: 'edit_note' },
      { code: 'FIN_PENERIMAAN_MAHASISWA_MANAGEMENT', name: 'Penerimaan Mahasiswa', path: '/transaksi/penerimaan-mahasiswa', icon: 'school' },
      { code: 'FIN_POSTING_MANAGEMENT', name: 'Posting Jurnal', path: '/transaksi/posting', icon: 'task_alt' },
    ],
  },
  {
    code: 'FIN_TUTUP_BUKU_GROUP', name: 'Tutup Buku', icon: 'lock_clock', children: [
      { code: 'FIN_TUTUP_BULAN_MANAGEMENT', name: 'Tutup Buku Bulan', path: '/tutup-buku/bulan', icon: 'event_available' },
      { code: 'FIN_TUTUP_TAHUN_MANAGEMENT', name: 'Tutup Buku Tahun', path: '/tutup-buku/tahun', icon: 'event_busy' },
    ],
  },
  {
    code: 'FIN_LAPORAN_GROUP', name: 'Laporan', icon: 'summarize', children: [
      { code: 'FIN_LAP_ANGGARAN_MANAGEMENT', name: 'Anggaran Tahunan Unit', path: '/laporan/anggaran', icon: 'table_chart' },
      { code: 'FIN_LAP_SERAPAN_MANAGEMENT', name: 'Serapan Anggaran', path: '/laporan/serapan', icon: 'donut_large' },
      { code: 'FIN_LAP_MUTASI_KAS_MANAGEMENT', name: 'Mutasi Kas & Bank', path: '/laporan/mutasi-kas', icon: 'account_balance_wallet' },
      { code: 'FIN_LAP_JURNAL_MANAGEMENT', name: 'Daftar Jurnal', path: '/laporan/jurnal', icon: 'receipt' },
      { code: 'FIN_LAP_BUKU_BESAR_MANAGEMENT', name: 'Buku Besar', path: '/laporan/buku-besar', icon: 'book' },
      { code: 'FIN_LAP_NERACA_SALDO_MANAGEMENT', name: 'Neraca Saldo', path: '/laporan/neraca-saldo', icon: 'balance' },
      { code: 'FIN_LAP_LABA_RUGI_MANAGEMENT', name: 'Laba Rugi', path: '/laporan/laba-rugi', icon: 'trending_up' },
      { code: 'FIN_LAP_NERACA_MANAGEMENT', name: 'Neraca', path: '/laporan/neraca', icon: 'account_balance' },
      { code: 'FIN_LAP_ARUS_KAS_MANAGEMENT', name: 'Arus Kas', path: '/laporan/arus-kas', icon: 'waterfall_chart' },
      { code: 'FIN_LAP_AKTIVITAS_MANAGEMENT', name: 'Laporan Aktivitas', path: '/laporan/aktivitas', icon: 'insights' },
      { code: 'FIN_LAP_POSISI_KEUANGAN_MANAGEMENT', name: 'Posisi Keuangan', path: '/laporan/posisi-keuangan', icon: 'assured_workload' },
    ],
  },
  {
    code: 'FIN_PENGATURAN_GROUP', name: 'Pengaturan', icon: 'settings', children: [
      { code: 'FIN_PENGGUNA_MANAGEMENT', name: 'Pengguna & Role', path: '/pengaturan/pengguna', icon: 'manage_accounts' },
      { code: 'FIN_HAK_AKSES_MANAGEMENT', name: 'Hak Akses', path: '/pengaturan/hak-akses', icon: 'admin_panel_settings' },
      { code: 'FIN_APLIKASI_MANAGEMENT', name: 'Setting Aplikasi', path: '/pengaturan/aplikasi', icon: 'tune' },
    ],
  },
  { code: 'FIN_README_MANAGEMENT', name: 'Panduan', path: '/panduan', icon: 'help' },
];
const ENUM_LAMA = ['pmb', 'baak', 'sdi', 'prodi', 'keuangan', 'sim', 'admin', 'lms'];

// ---------- Data awal ----------
// [kode, nama, kelompok, subKelompok, saldoNormal, kasBank]
const JENIS_AKUN = [
  ['KAS', 'Kas', 'ASET', 'Aset Lancar', 'D', true],
  ['BANK', 'Bank', 'ASET', 'Aset Lancar', 'D', true],
  ['DEPOSITO', 'Deposito', 'ASET', 'Aset Lancar', 'D', false],
  ['PIUTANG', 'Piutang', 'ASET', 'Aset Lancar', 'D', false],
  ['PIUTANG_LAIN', 'Piutang Lainnya', 'ASET', 'Aset Lancar', 'D', false],
  ['PAJAK_DIMUKA', 'Pajak Dibayar Di Muka', 'ASET', 'Aset Lancar', 'D', false],
  ['BIAYA_DIMUKA', 'Biaya Dibayar Di Muka', 'ASET', 'Aset Lancar', 'D', false],
  ['ASET_LANCAR_LAIN', 'Aset Lancar Lainnya', 'ASET', 'Aset Lancar', 'D', false],
  ['ASET_TETAP', 'Aset Tetap', 'ASET', 'Aset Tidak Lancar', 'D', false],
  ['ASET_LAIN', 'Aset Lainnya', 'ASET', 'Aset Tidak Lancar', 'D', false],
  ['DEPRESIASI', 'Depresiasi & Amortisasi', 'ASET', 'Aset Tidak Lancar', 'K', false],
  ['HUTANG', 'Hutang', 'KEWAJIBAN', 'Kewajiban Jangka Pendek', 'K', false],
  ['HUTANG_ANTAR_UNIT', 'Hutang Antar Unit', 'KEWAJIBAN', 'Kewajiban Jangka Pendek', 'K', false],
  ['HUTANG_PAJAK', 'Hutang Pajak', 'KEWAJIBAN', 'Kewajiban Jangka Pendek', 'K', false],
  ['BIAYA_HARUS_DIBAYAR', 'Biaya yang Masih Harus Dibayar', 'KEWAJIBAN', 'Kewajiban Jangka Pendek', 'K', false],
  ['PENDAPATAN_DIMUKA', 'Pendapatan Diterima Di Muka', 'KEWAJIBAN', 'Kewajiban Jangka Pendek', 'K', false],
  ['KEWAJIBAN_LANCAR_LAIN', 'Kewajiban Jangka Pendek Lainnya', 'KEWAJIBAN', 'Kewajiban Jangka Pendek', 'K', false],
  ['KEWAJIBAN_KARYAWAN', 'Kewajiban Imbalan Kerja', 'KEWAJIBAN', 'Kewajiban Jangka Panjang', 'K', false],
  ['KEWAJIBAN_PANJANG_LAIN', 'Kewajiban Jangka Panjang Lainnya', 'KEWAJIBAN', 'Kewajiban Jangka Panjang', 'K', false],
  ['ASET_NETO_TERIKAT', 'Aset Neto Dengan Pembatasan', 'EKUITAS', 'Aset Neto', 'K', false],
  ['ASET_NETO_TIDAK_TERIKAT', 'Aset Neto Tanpa Pembatasan', 'EKUITAS', 'Aset Neto', 'K', false],
  ['EKUITAS_LAIN', 'Ekuitas Lainnya', 'EKUITAS', 'Aset Neto', 'K', false],
  ['PENDAPATAN', 'Pendapatan', 'PENDAPATAN', 'Pendapatan', 'K', false],
  ['PENDAPATAN_LAIN', 'Pendapatan Lainnya', 'PENDAPATAN', 'Pendapatan', 'K', false],
  ['BIAYA_ATAS_PENDAPATAN', 'Beban atas Pendapatan', 'BEBAN', 'Beban', 'D', false],
  ['BIAYA', 'Beban', 'BEBAN', 'Beban', 'D', false],
  ['BIAYA_LAIN', 'Beban Lainnya', 'BEBAN', 'Beban', 'D', false],
];

// COA standar ISAK 35 (pola SEVIMA: 1 | 1.01 | 1.01.01 | 1.01.01.01). [kode, nama, jenis, pembatasan]
const T = 'TIDAK_TERIKAT';
const COA = [
  ['1', 'Aset', 'ASET_LANCAR_LAIN'],
  ['1.01', 'Aset Lancar', 'ASET_LANCAR_LAIN'],
  ['1.01.01', 'Kas', 'KAS'],
  ['1.01.01.01', 'Kas Kecil', 'KAS'],
  ['1.01.01.02', 'Kas Besar', 'KAS'],
  ['1.01.02', 'Bank', 'BANK'],
  ['1.01.02.01', 'Bank Mandiri', 'BANK'],
  ['1.01.03', 'Piutang', 'PIUTANG'],
  ['1.01.03.01', 'Piutang Mahasiswa', 'PIUTANG'],
  ['1.01.03.02', 'Piutang Lainnya', 'PIUTANG_LAIN'],
  ['1.01.04', 'Biaya Dibayar Di Muka', 'BIAYA_DIMUKA'],
  ['1.01.04.01', 'Sewa Dibayar Di Muka', 'BIAYA_DIMUKA'],
  ['1.01.05', 'Uang Muka Kegiatan', 'ASET_LANCAR_LAIN'],
  ['1.01.05.01', 'Uang Muka Kegiatan', 'ASET_LANCAR_LAIN'],
  ['1.02', 'Aset Tidak Lancar', 'ASET_TETAP'],
  ['1.02.01', 'Aset Tetap', 'ASET_TETAP'],
  ['1.02.01.01', 'Tanah', 'ASET_TETAP'],
  ['1.02.01.02', 'Gedung dan Bangunan', 'ASET_TETAP'],
  ['1.02.01.03', 'Peralatan dan Mesin', 'ASET_TETAP'],
  ['1.02.01.04', 'Kendaraan', 'ASET_TETAP'],
  ['1.02.01.05', 'Inventaris Kantor & Laboratorium', 'ASET_TETAP'],
  ['1.02.02', 'Akumulasi Penyusutan', 'DEPRESIASI'],
  ['1.02.02.01', 'Akumulasi Penyusutan Gedung', 'DEPRESIASI'],
  ['1.02.02.02', 'Akumulasi Penyusutan Peralatan & Inventaris', 'DEPRESIASI'],
  ['1.02.02.03', 'Akumulasi Penyusutan Kendaraan', 'DEPRESIASI'],
  ['2', 'Liabilitas', 'KEWAJIBAN_LANCAR_LAIN'],
  ['2.01', 'Liabilitas Jangka Pendek', 'KEWAJIBAN_LANCAR_LAIN'],
  ['2.01.01', 'Utang Usaha', 'HUTANG'],
  ['2.01.01.01', 'Utang kepada Pemasok', 'HUTANG'],
  ['2.01.02', 'Utang Pajak', 'HUTANG_PAJAK'],
  ['2.01.02.01', 'Utang PPh 21', 'HUTANG_PAJAK'],
  ['2.01.02.02', 'Utang PPh 23', 'HUTANG_PAJAK'],
  ['2.01.03', 'Pendapatan Diterima Di Muka', 'PENDAPATAN_DIMUKA'],
  ['2.01.03.01', 'Biaya Kuliah Diterima Di Muka', 'PENDAPATAN_DIMUKA'],
  ['2.01.04', 'Biaya yang Masih Harus Dibayar', 'BIAYA_HARUS_DIBAYAR'],
  ['2.01.04.01', 'Gaji yang Masih Harus Dibayar', 'BIAYA_HARUS_DIBAYAR'],
  ['2.02', 'Liabilitas Jangka Panjang', 'KEWAJIBAN_PANJANG_LAIN'],
  ['2.02.01', 'Utang Jangka Panjang', 'KEWAJIBAN_PANJANG_LAIN'],
  ['2.02.01.01', 'Utang Bank Jangka Panjang', 'KEWAJIBAN_PANJANG_LAIN'],
  ['3', 'Aset Neto', 'EKUITAS_LAIN'],
  ['3.01', 'Aset Neto Tanpa Pembatasan', 'ASET_NETO_TIDAK_TERIKAT'],
  ['3.01.01', 'Aset Neto Tanpa Pembatasan', 'ASET_NETO_TIDAK_TERIKAT'],
  ['3.01.01.01', 'Aset Neto Tanpa Pembatasan Ditahan', 'ASET_NETO_TIDAK_TERIKAT'],
  ['3.01.01.02', 'Surplus/Defisit Periode Berjalan', 'ASET_NETO_TIDAK_TERIKAT'],
  ['3.01.01.03', 'Ekuitas Saldo Awal', 'ASET_NETO_TIDAK_TERIKAT'],
  ['3.02', 'Aset Neto Dengan Pembatasan', 'ASET_NETO_TERIKAT'],
  ['3.02.01', 'Aset Neto Dengan Pembatasan', 'ASET_NETO_TERIKAT'],
  ['3.02.01.01', 'Aset Neto Dengan Pembatasan Temporer', 'ASET_NETO_TERIKAT'],
  ['3.02.01.02', 'Aset Neto Dengan Pembatasan Permanen', 'ASET_NETO_TERIKAT'],
  ['4', 'Pendapatan', 'PENDAPATAN', T],
  ['4.01', 'Pendapatan dari Mahasiswa', 'PENDAPATAN', T],
  ['4.01.01', 'Pendapatan Pendidikan', 'PENDAPATAN', T],
  ['4.01.01.01', 'Pendapatan Biaya Kuliah (SPP)', 'PENDAPATAN', T],
  ['4.01.01.02', 'Pendapatan Pendaftaran Mahasiswa Baru', 'PENDAPATAN', T],
  ['4.01.01.03', 'Pendapatan TA/Skripsi', 'PENDAPATAN', T],
  ['4.01.01.04', 'Pendapatan Wisuda', 'PENDAPATAN', T],
  ['4.01.01.05', 'Pendapatan Semester Pendek', 'PENDAPATAN', T],
  ['4.01.01.06', 'Pendapatan Sertifikasi', 'PENDAPATAN', T],
  ['4.01.01.07', 'Pendapatan Biaya Lain Mahasiswa', 'PENDAPATAN', T],
  ['4.02', 'Pendapatan Lainnya', 'PENDAPATAN_LAIN', T],
  ['4.02.01', 'Pendapatan Lain-lain', 'PENDAPATAN_LAIN', T],
  ['4.02.01.01', 'Pendapatan Jasa Giro/Bunga Bank', 'PENDAPATAN_LAIN', T],
  ['4.02.01.02', 'Pendapatan Hibah & Donasi', 'PENDAPATAN_LAIN', T],
  ['4.02.01.03', 'Pendapatan Lain-lain', 'PENDAPATAN_LAIN', T],
  ['5', 'Beban', 'BIAYA', T],
  ['5.01', 'Beban Pendidikan', 'BIAYA_ATAS_PENDAPATAN', T],
  ['5.01.01', 'Beban Akademik', 'BIAYA_ATAS_PENDAPATAN', T],
  ['5.01.01.01', 'Honor Dosen', 'BIAYA_ATAS_PENDAPATAN', T],
  ['5.01.01.02', 'Beban Praktikum & Laboratorium', 'BIAYA_ATAS_PENDAPATAN', T],
  ['5.01.01.03', 'Beban Wisuda', 'BIAYA_ATAS_PENDAPATAN', T],
  ['5.02', 'Beban Operasional', 'BIAYA', T],
  ['5.02.01', 'Beban Pegawai', 'BIAYA', T],
  ['5.02.01.01', 'Gaji dan Tunjangan Karyawan', 'BIAYA', T],
  ['5.02.02', 'Beban Umum & Administrasi', 'BIAYA', T],
  ['5.02.02.01', 'Beban Listrik, Air & Telepon', 'BIAYA', T],
  ['5.02.02.02', 'Beban Alat Tulis Kantor', 'BIAYA', T],
  ['5.02.02.03', 'Beban Pemeliharaan', 'BIAYA', T],
  ['5.02.02.04', 'Beban Penyusutan', 'BIAYA', T],
  ['5.02.02.05', 'Beban Promosi', 'BIAYA', T],
  ['5.03', 'Beban Lainnya', 'BIAYA_LAIN', T],
  ['5.03.01', 'Beban Lain-lain', 'BIAYA_LAIN', T],
  ['5.03.01.01', 'Beban Administrasi Bank', 'BIAYA_LAIN', T],
  ['5.03.01.02', 'Beban Lain-lain', 'BIAYA_LAIN', T],
];

// Jenis tagihan per sumber pembayaran SIAKAD + akun pendapatan bawaan.
const JENIS_TAGIHAN = [
  ['KULIAH', 'Biaya Kuliah (SPP)', 'KULIAH', '4.01.01.01'],
  ['TA_SKRIPSI', 'Pendaftaran TA/Skripsi', 'TA_SKRIPSI', '4.01.01.03'],
  ['PERPANJANGAN_TA', 'Perpanjangan TA/Skripsi', 'PERPANJANGAN_TA', '4.01.01.03'],
  ['WISUDA', 'Biaya Wisuda', 'WISUDA', '4.01.01.04'],
  ['SP', 'Semester Pendek', 'SP', '4.01.01.05'],
  ['SERTIFIKASI', 'Sertifikasi', 'SERTIFIKASI', '4.01.01.06'],
  ['BIAYA_LAIN', 'Biaya Lain Mahasiswa', 'BIAYA_LAIN', '4.01.01.07'],
];

const ARUS_KAS = [
  ['OPERASIONAL', 'Penerimaan dari mahasiswa', ['4.01.01.01', '4.01.01.02', '4.01.01.03', '4.01.01.04', '4.01.01.05', '4.01.01.06', '4.01.01.07', '1.01.03.01', '2.01.03.01']],
  ['OPERASIONAL', 'Penerimaan lain-lain', ['4.02.01.01', '4.02.01.02', '4.02.01.03', '1.01.03.02']],
  ['OPERASIONAL', 'Pembayaran beban pendidikan', ['5.01.01.01', '5.01.01.02', '5.01.01.03']],
  ['OPERASIONAL', 'Pembayaran beban pegawai & operasional', ['5.02.01.01', '5.02.02.01', '5.02.02.02', '5.02.02.03', '5.02.02.05', '5.03.01.01', '5.03.01.02', '1.01.04.01', '1.01.05.01', '2.01.01.01', '2.01.02.01', '2.01.02.02', '2.01.04.01']],
  ['INVESTASI', 'Perolehan aset tetap', ['1.02.01.01', '1.02.01.02', '1.02.01.03', '1.02.01.04', '1.02.01.05']],
  ['FINANSIAL', 'Penerimaan/pembayaran pinjaman', ['2.02.01.01']],
  ['FINANSIAL', 'Penambahan aset neto', ['3.01.01.01', '3.02.01.01', '3.02.01.02']],
];

module.exports = {
  up: async (queryInterface, S) => {
    const qi = queryInterface;
    await qi.createTable('fin_jenis_unit_kerja', { ...id(S), kode: { type: S.STRING(30), allowNull: false, unique: true }, nama: { type: S.STRING(100), allowNull: false }, keterangan: { type: S.STRING(255), allowNull: true }, urutan: { type: S.INTEGER, allowNull: false, defaultValue: 0 }, ...ts(S) });
    await qi.createTable('fin_unit_kerja', {
      ...id(S),
      kode: { type: S.STRING(30), allowNull: false, unique: true },
      nama: { type: S.STRING(150), allowNull: false },
      jenis_unit_kerja_id: fk(S, 'fin_jenis_unit_kerja'),
      parent_id: fk(S, 'fin_unit_kerja'),
      kode_prodi: { type: S.STRING(20), allowNull: true },
      keterangan: { type: S.STRING(255), allowNull: true },
      is_active: { type: S.BOOLEAN, allowNull: false, defaultValue: true },
      ...ts(S),
    });
    await qi.createTable('fin_jenis_akun', {
      ...id(S),
      kode: { type: S.STRING(30), allowNull: false, unique: true },
      nama: { type: S.STRING(100), allowNull: false },
      kelompok: { type: S.ENUM('ASET', 'KEWAJIBAN', 'EKUITAS', 'PENDAPATAN', 'BEBAN'), allowNull: false },
      sub_kelompok: { type: S.STRING(60), allowNull: true },
      saldo_normal: { type: S.ENUM('D', 'K'), allowNull: false },
      is_kas_bank: { type: S.BOOLEAN, allowNull: false, defaultValue: false },
      urutan: { type: S.INTEGER, allowNull: false, defaultValue: 0 },
      ...ts(S),
    });
    await qi.createTable('fin_akun', {
      ...id(S),
      kode: { type: S.STRING(30), allowNull: false, unique: true },
      nama: { type: S.STRING(150), allowNull: false },
      parent_id: fk(S, 'fin_akun'),
      jenis_akun_id: fk(S, 'fin_jenis_akun', false, 'RESTRICT'),
      jenis_pembatasan: { type: S.ENUM('TIDAK_TERIKAT', 'TERIKAT_TEMPORER', 'TERIKAT_PERMANEN'), allowNull: true },
      nama_bank: { type: S.STRING(100), allowNull: true },
      no_rekening: { type: S.STRING(50), allowNull: true },
      atas_nama: { type: S.STRING(150), allowNull: true },
      keterangan: { type: S.STRING(255), allowNull: true },
      urutan: { type: S.INTEGER, allowNull: false, defaultValue: 0 },
      is_active: { type: S.BOOLEAN, allowNull: false, defaultValue: true },
      ...ts(S),
    });
    await qi.createTable('fin_tahun_anggaran', {
      ...id(S),
      tahun: { type: S.INTEGER, allowNull: false, unique: true },
      nama: { type: S.STRING(60), allowNull: false },
      tanggal_mulai: { type: S.DATEONLY, allowNull: false },
      tanggal_selesai: { type: S.DATEONLY, allowNull: false },
      is_active: { type: S.BOOLEAN, allowNull: false, defaultValue: false },
      ...ts(S),
    });
    await qi.createTable('fin_pengaturan', {
      ...id(S),
      nama_instansi: { type: S.STRING(150), allowNull: true },
      nama_yayasan: { type: S.STRING(150), allowNull: true },
      alamat: { type: S.STRING(255), allowNull: true },
      kota: { type: S.STRING(80), allowNull: true },
      telepon: { type: S.STRING(50), allowNull: true },
      email: { type: S.STRING(100), allowNull: true },
      nama_pimpinan: { type: S.STRING(150), allowNull: true },
      jabatan_pimpinan: { type: S.STRING(100), allowNull: true },
      nama_bendahara: { type: S.STRING(150), allowNull: true },
      jabatan_bendahara: { type: S.STRING(100), allowNull: true },
      akun_ekuitas_saldo_awal_id: fk(S, 'fin_akun'),
      akun_laba_ditahan_id: fk(S, 'fin_akun'),
      akun_laba_berjalan_id: fk(S, 'fin_akun'),
      ...ts(S),
    });
    await qi.createTable('fin_arus_kas_kategori', {
      ...id(S),
      aktivitas: { type: S.ENUM('OPERASIONAL', 'INVESTASI', 'FINANSIAL'), allowNull: false },
      nama: { type: S.STRING(150), allowNull: false },
      urutan: { type: S.INTEGER, allowNull: false, defaultValue: 0 },
      ...ts(S),
    });
    await qi.createTable('fin_arus_kas_akun', {
      ...id(S),
      kategori_id: fk(S, 'fin_arus_kas_kategori', false, 'CASCADE'),
      akun_id: fk(S, 'fin_akun', false, 'CASCADE'),
      created_at: { type: S.DATE, allowNull: false, defaultValue: S.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: S.DATE, allowNull: false, defaultValue: S.literal('CURRENT_TIMESTAMP') },
    });
    await qi.addIndex('fin_arus_kas_akun', ['akun_id'], { unique: true, name: 'fin_arus_kas_akun_akun' });
    await qi.createTable('fin_saldo_awal', {
      ...id(S),
      tahun_anggaran_id: fk(S, 'fin_tahun_anggaran', false, 'CASCADE'),
      akun_id: fk(S, 'fin_akun', false, 'CASCADE'),
      debit: uang(S),
      kredit: uang(S),
      ...ts(S),
    });
    await qi.addIndex('fin_saldo_awal', ['tahun_anggaran_id', 'akun_id'], { unique: true, name: 'fin_saldo_awal_tahun_akun' });
    await qi.createTable('fin_switching_bank', { ...id(S), kode: { type: S.STRING(60), allowNull: false, unique: true }, nama: { type: S.STRING(100), allowNull: false }, keterangan: { type: S.STRING(255), allowNull: true }, ...ts(S) });
    await qi.createTable('fin_jenis_tagihan', {
      ...id(S),
      kode: { type: S.STRING(60), allowNull: false, unique: true },
      nama: { type: S.STRING(150), allowNull: false },
      sumber: { type: S.ENUM('KULIAH', 'TA_SKRIPSI', 'PERPANJANGAN_TA', 'WISUDA', 'SP', 'SERTIFIKASI', 'BIAYA_LAIN', 'MANUAL'), allowNull: false, defaultValue: 'MANUAL' },
      ...ts(S),
    });
    await qi.createTable('fin_pemetaan_kas_bank', {
      ...id(S),
      switching_bank_id: { ...fk(S, 'fin_switching_bank', false, 'CASCADE'), unique: true },
      akun_id: fk(S, 'fin_akun', false, 'CASCADE'),
      ...ts(S),
    });
    await qi.createTable('fin_aturan_akun', {
      ...id(S),
      akun_id: fk(S, 'fin_akun', false, 'CASCADE'),
      jenis_tagihan_id: fk(S, 'fin_jenis_tagihan', false, 'CASCADE'),
      unit_kerja_id: fk(S, 'fin_unit_kerja', true, 'CASCADE'),
      ...ts(S),
    });
    await qi.createTable('fin_anggaran', {
      ...id(S),
      tahun_anggaran_id: fk(S, 'fin_tahun_anggaran', false, 'RESTRICT'),
      unit_kerja_id: fk(S, 'fin_unit_kerja', false, 'RESTRICT'),
      no_usulan: { type: S.STRING(60), allowNull: false, unique: true },
      tanggal_usulan: { type: S.DATEONLY, allowNull: false },
      uraian: { type: S.STRING(255), allowNull: false },
      ...ts(S),
    });
    await qi.createTable('fin_anggaran_detail', {
      ...id(S),
      anggaran_id: fk(S, 'fin_anggaran', false, 'CASCADE'),
      akun_id: fk(S, 'fin_akun', false, 'RESTRICT'),
      nominal: uang(S),
      keterangan: { type: S.STRING(255), allowNull: true },
      ...ts(S),
    });
    await qi.createTable('fin_jurnal', {
      ...id(S),
      tahun_anggaran_id: fk(S, 'fin_tahun_anggaran', true, 'SET NULL'),
      no_jurnal: { type: S.STRING(60), allowNull: false, unique: true },
      tanggal: { type: S.DATEONLY, allowNull: false },
      sumber: { type: S.ENUM('UMUM', 'MASUK', 'KELUAR', 'MUTASI', 'PENERIMAAN_MAHASISWA', 'SALDO_AWAL', 'TUTUP_BULAN', 'TUTUP_TAHUN'), allowNull: false },
      unit_kerja_id: fk(S, 'fin_unit_kerja'),
      no_referensi: { type: S.STRING(60), allowNull: true },
      keterangan: { type: S.STRING(255), allowNull: true },
      ...ts(S),
    });
    await qi.addIndex('fin_jurnal', ['tanggal'], { name: 'fin_jurnal_tanggal' });
    await qi.createTable('fin_jurnal_detail', {
      ...id(S),
      jurnal_id: fk(S, 'fin_jurnal', false, 'CASCADE'),
      akun_id: fk(S, 'fin_akun', false, 'RESTRICT'),
      unit_kerja_id: fk(S, 'fin_unit_kerja'),
      keterangan: { type: S.STRING(255), allowNull: true },
      debit: uang(S),
      kredit: uang(S),
      created_at: { type: S.DATE, allowNull: false, defaultValue: S.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: S.DATE, allowNull: false, defaultValue: S.literal('CURRENT_TIMESTAMP') },
    });
    await qi.addIndex('fin_jurnal_detail', ['akun_id'], { name: 'fin_jurnal_detail_akun' });
    await qi.createTable('fin_transaksi', {
      ...id(S),
      jenis: { type: S.ENUM('MASUK', 'KELUAR', 'MUTASI'), allowNull: false },
      tahun_anggaran_id: fk(S, 'fin_tahun_anggaran', false, 'RESTRICT'),
      unit_kerja_id: fk(S, 'fin_unit_kerja', false, 'RESTRICT'),
      tanggal: { type: S.DATEONLY, allowNull: false },
      no_transaksi: { type: S.STRING(60), allowNull: false, unique: true },
      akun_kas_id: fk(S, 'fin_akun', false, 'RESTRICT'),
      akun_tujuan_id: fk(S, 'fin_akun', true, 'RESTRICT'),
      no_referensi: { type: S.STRING(60), allowNull: true },
      tanggal_referensi: { type: S.DATEONLY, allowNull: true },
      catatan: { type: S.STRING(255), allowNull: false },
      total: uang(S),
      jurnal_id: fk(S, 'fin_jurnal'),
      ...ts(S),
    });
    await qi.createTable('fin_transaksi_detail', {
      ...id(S),
      transaksi_id: fk(S, 'fin_transaksi', false, 'CASCADE'),
      akun_id: fk(S, 'fin_akun', false, 'RESTRICT'),
      uraian: { type: S.STRING(255), allowNull: true },
      nominal: uang(S),
      created_at: { type: S.DATE, allowNull: false, defaultValue: S.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: S.DATE, allowNull: false, defaultValue: S.literal('CURRENT_TIMESTAMP') },
    });
    await qi.createTable('fin_lampiran', {
      ...id(S),
      transaksi_id: fk(S, 'fin_transaksi', false, 'CASCADE'),
      file_name: { type: S.STRING(255), allowNull: false },
      file: { type: S.TEXT('long'), allowNull: false },
      ukuran: { type: S.INTEGER, allowNull: true },
      ...ts(S),
    });
    await qi.createTable('fin_penerimaan_mahasiswa', {
      ...id(S),
      sumber: { type: S.ENUM('KULIAH', 'TA_SKRIPSI', 'PERPANJANGAN_TA', 'WISUDA', 'SP', 'SERTIFIKASI', 'BIAYA_LAIN'), allowNull: false },
      sumber_id: { type: S.INTEGER, allowNull: false },
      mahasiswa_id: { type: S.INTEGER, allowNull: true },
      nim: { type: S.STRING(30), allowNull: true },
      nama: { type: S.STRING(150), allowNull: true },
      kode_prodi: { type: S.STRING(20), allowNull: true },
      jenis_tagihan_id: fk(S, 'fin_jenis_tagihan'),
      keterangan_tagihan: { type: S.STRING(255), allowNull: true },
      tanggal_bayar: { type: S.DATEONLY, allowNull: false },
      tanggal_penerimaan: { type: S.DATEONLY, allowNull: false },
      no_bukti: { type: S.STRING(60), allowNull: true },
      bank: { type: S.STRING(60), allowNull: true },
      nominal: uang(S),
      status: { type: S.ENUM('BERHASIL', 'BATAL'), allowNull: false, defaultValue: 'BERHASIL' },
      tahun_anggaran_id: fk(S, 'fin_tahun_anggaran'),
      akun_kas_id: fk(S, 'fin_akun'),
      unit_kerja_id: fk(S, 'fin_unit_kerja'),
      akun_pendapatan_id: fk(S, 'fin_akun'),
      jurnal_id: fk(S, 'fin_jurnal'),
      disinkron_pada: { type: S.DATE, allowNull: true },
      ...ts(S),
    });
    await qi.addIndex('fin_penerimaan_mahasiswa', ['sumber', 'sumber_id'], { unique: true, name: 'fin_penerimaan_sumber' });
    await qi.createTable('fin_tutup_buku', {
      ...id(S),
      tahun_anggaran_id: fk(S, 'fin_tahun_anggaran', false, 'CASCADE'),
      jenis: { type: S.ENUM('BULAN', 'TAHUN'), allowNull: false },
      periode: { type: S.STRING(7), allowNull: false },
      tanggal: { type: S.DATEONLY, allowNull: false },
      jurnal_id: fk(S, 'fin_jurnal'),
      ...ts(S),
    });
    await qi.addIndex('fin_tutup_buku', ['jenis', 'periode'], { unique: true, name: 'fin_tutup_buku_periode' });

    // ---------- Data awal ----------
    const now = new Date();
    const q = (sql, replacements) => qi.sequelize.query(sql, { replacements, type: qi.sequelize.QueryTypes.SELECT });
    await qi.bulkInsert('fin_jenis_akun', JENIS_AKUN.map(([kode, nama, kelompok, sub, sn, kb], i) => ({ kode, nama, kelompok, sub_kelompok: sub, saldo_normal: sn, is_kas_bank: kb, urutan: i + 1, created_at: now, updated_at: now })));
    const jenisId = Object.fromEntries((await q('SELECT id, kode FROM fin_jenis_akun')).map((r) => [r.kode, r.id]));
    for (const [i, [kode, nama, jenis, pembatasan]] of COA.entries()) {
      const induk = kode.includes('.') ? kode.slice(0, kode.lastIndexOf('.')) : null;
      const [parent] = induk ? await q('SELECT id FROM fin_akun WHERE kode = :induk', { induk }) : [];
      await qi.bulkInsert('fin_akun', [{ kode, nama, parent_id: parent?.id ?? null, jenis_akun_id: jenisId[jenis], jenis_pembatasan: pembatasan ?? null, nama_bank: kode === '1.01.02.01' ? 'Bank Mandiri' : null, urutan: i + 1, is_active: true, created_at: now, updated_at: now }]);
    }
    const akunId = Object.fromEntries((await q('SELECT id, kode FROM fin_akun')).map((r) => [r.kode, r.id]));

    const [kampus] = await q('SELECT nama_kampus, alamat, telepon, email FROM kampus ORDER BY id LIMIT 1').catch(() => []);
    await qi.bulkInsert('fin_pengaturan', [{
      nama_instansi: kampus?.nama_kampus ?? null,
      alamat: kampus?.alamat ?? null,
      kota: 'Bekasi',
      telepon: kampus?.telepon ?? null,
      email: kampus?.email ?? null,
      jabatan_pimpinan: 'Direktur',
      jabatan_bendahara: 'Kepala Bagian Keuangan',
      akun_ekuitas_saldo_awal_id: akunId['3.01.01.03'],
      akun_laba_ditahan_id: akunId['3.01.01.01'],
      akun_laba_berjalan_id: akunId['3.01.01.02'],
      created_at: now,
      updated_at: now,
    }]);

    await qi.bulkInsert('fin_jenis_unit_kerja', [
      ['YAYASAN', 'Yayasan'], ['INSTITUSI', 'Institusi / Direktorat'], ['PRODI', 'Program Studi'], ['UNIT', 'Unit / Biro'],
    ].map(([kode, nama], i) => ({ kode, nama, urutan: i + 1, created_at: now, updated_at: now })));
    const jenisUnit = Object.fromEntries((await q('SELECT id, kode FROM fin_jenis_unit_kerja')).map((r) => [r.kode, r.id]));
    await qi.bulkInsert('fin_unit_kerja', [{ kode: 'PT', nama: kampus?.nama_kampus ?? 'Institusi', jenis_unit_kerja_id: jenisUnit.INSTITUSI, is_active: true, created_at: now, updated_at: now }]);
    const [pt] = await q("SELECT id FROM fin_unit_kerja WHERE kode = 'PT'");
    const prodi = await q('SELECT kode_prodi, MIN(nama_jurusan) nama FROM jurusan WHERE kode_prodi IS NOT NULL AND kode_prodi <> "" GROUP BY kode_prodi ORDER BY nama').catch(() => []);
    const unitBaru = [
      ...prodi.map((p) => ({ kode: p.kode_prodi, nama: p.nama, jenis_unit_kerja_id: jenisUnit.PRODI, parent_id: pt.id, kode_prodi: p.kode_prodi })),
      { kode: 'KEU', nama: 'Bagian Keuangan', jenis_unit_kerja_id: jenisUnit.UNIT, parent_id: pt.id, kode_prodi: null },
      { kode: 'UMUM', nama: 'Bagian Umum', jenis_unit_kerja_id: jenisUnit.UNIT, parent_id: pt.id, kode_prodi: null },
    ];
    await qi.bulkInsert('fin_unit_kerja', unitBaru.map((u) => ({ ...u, is_active: true, created_at: now, updated_at: now })));

    const tahun = now.getFullYear();
    await qi.bulkInsert('fin_tahun_anggaran', [{ tahun, nama: `Tahun Anggaran ${tahun}`, tanggal_mulai: `${tahun}-01-01`, tanggal_selesai: `${tahun}-12-31`, is_active: true, created_at: now, updated_at: now }]);

    for (const [i, [aktivitas, nama, kodeAkun]] of ARUS_KAS.entries()) {
      await qi.bulkInsert('fin_arus_kas_kategori', [{ aktivitas, nama, urutan: i + 1, created_at: now, updated_at: now }]);
      const [kat] = await q('SELECT id FROM fin_arus_kas_kategori WHERE nama = :nama AND aktivitas = :aktivitas ORDER BY id DESC LIMIT 1', { nama, aktivitas });
      await qi.bulkInsert('fin_arus_kas_akun', kodeAkun.filter((k) => akunId[k]).map((k) => ({ kategori_id: kat.id, akun_id: akunId[k], created_at: now, updated_at: now })));
    }

    await qi.bulkInsert('fin_jenis_tagihan', JENIS_TAGIHAN.map(([kode, nama, sumber]) => ({ kode, nama, sumber, created_at: now, updated_at: now })));
    const tagihanId = Object.fromEntries((await q('SELECT id, kode FROM fin_jenis_tagihan')).map((r) => [r.kode, r.id]));
    await qi.bulkInsert('fin_aturan_akun', JENIS_TAGIHAN.map(([kode, , , akun]) => ({ akun_id: akunId[akun], jenis_tagihan_id: tagihanId[kode], unit_kerja_id: null, created_at: now, updated_at: now })));

    // Switching bank dari nama bank yang dipakai pembayaran SIAKAD; Mandiri dipetakan ke akun Bank Mandiri.
    await qi.bulkInsert('fin_switching_bank', [{ kode: 'BANK MANDIRI', nama: 'Bank Mandiri', created_at: now, updated_at: now }]);
    const [mandiri] = await q("SELECT id FROM fin_switching_bank WHERE kode = 'BANK MANDIRI'");
    await qi.bulkInsert('fin_pemetaan_kas_bank', [{ switching_bank_id: mandiri.id, akun_id: akunId['1.01.02.01'], created_at: now, updated_at: now }]);

    // ---------- Menu & hak akses ----------
    await qi.changeColumn('menus', 'module', { type: S.ENUM(...ENUM_LAMA, 'finance'), allowNull: false, defaultValue: 'pmb' });
    const [ada] = await q('SELECT id FROM menus WHERE code = :code LIMIT 1', { code: 'FIN_DASHBOARD' });
    if (ada) return;
    const tambahMenu = async (m, parentId, urutan) => {
      await qi.bulkInsert('menus', [{ parent_id: parentId, name: m.name, code: m.code, path: m.path ?? null, icon: m.icon, order_number: urutan, is_active: true, is_public: false, module: 'finance', created_at: now, updated_at: now }]);
      const [baru] = await q('SELECT id FROM menus WHERE code = :code', { code: m.code });
      for (const [i, anak] of (m.children ?? []).entries()) await tambahMenu(anak, baru.id, i + 1);
    };
    for (const [i, m] of MENU.entries()) await tambahMenu(m, null, i + 1);
    const [role] = await q("SELECT id FROM roles WHERE code = 'SUPERADMIN' LIMIT 1");
    if (!role) return;
    const menus = await q("SELECT id FROM menus WHERE module = 'finance'");
    await qi.bulkInsert('role_menu_permissions', menus.map((m) => ({ role_id: role.id, menu_id: m.id, can_create: true, can_read: true, can_update: true, can_delete: true, created_at: now, updated_at: now })));
  },

  down: async (queryInterface, S) => {
    const qi = queryInterface;
    const menus = await qi.sequelize.query("SELECT id FROM menus WHERE module = 'finance'", { type: qi.sequelize.QueryTypes.SELECT });
    if (menus.length) {
      const ids = menus.map((m) => m.id);
      await qi.bulkDelete('role_menu_permissions', { menu_id: ids });
      await qi.sequelize.query('UPDATE menus SET parent_id = NULL WHERE id IN (:ids)', { replacements: { ids } });
      await qi.bulkDelete('menus', { id: ids });
    }
    await qi.changeColumn('menus', 'module', { type: S.ENUM(...ENUM_LAMA), allowNull: false, defaultValue: 'pmb' });
    for (const t of TABEL) await qi.dropTable(t);
  },
};
