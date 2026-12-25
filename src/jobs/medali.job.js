const medali = require('../services/medali.service');

/**
 * Scheduler medali: tarik data nilai / presensi / tugas & perbarui medali mahasiswa tiap 1 jam.
 * Jalan pertama 1 menit setelah server hidup. Matikan dengan MEDALI_SCHEDULER=false (mis. bila server dijalankan
 * beberapa instance, cukup satu yang menjalankan). Interval bisa diubah lewat MEDALI_SCHEDULER_MENIT (default 60).
 */
const start = () => {
  if (String(process.env.MEDALI_SCHEDULER ?? 'true').toLowerCase() === 'false') {
    console.log('[medali] scheduler dimatikan (MEDALI_SCHEDULER=false)');
    return;
  }
  const menit = Math.max(5, Number(process.env.MEDALI_SCHEDULER_MENIT) || 60);
  const jalan = async () => {
    try {
      const r = await medali.sinkron('JADWAL');
      console.log(`[medali] sinkron: ${r.mahasiswa} mahasiswa, ${r.baru} medali baru`);
    } catch (err) {
      console.error('[medali] sinkron gagal:', err?.message ?? err);
    }
  };
  setTimeout(jalan, 60_000).unref();
  setInterval(jalan, menit * 60_000).unref();
  console.log(`[medali] scheduler aktif: tiap ${menit} menit`);
};

module.exports = { start };
