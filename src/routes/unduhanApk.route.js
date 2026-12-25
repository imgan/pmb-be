const path = require('path');
const fs = require('fs');
const express = require('express');
const authenticate = require('../middlewares/auth.middleware');
const authorize = require('../middlewares/permission.middleware');
const catchAsync = require('../utils/catchAsync');
const sendResponse = require('../utils/ApiResponse');
const MENU = require('../constants/menuCodes');
const ACTION = require('../constants/actions');
const { ApkUnduhan } = require('../models');

const DIR = path.join(__dirname, '..', '..', 'public', 'download');
// Berkas APK yang dikenal (urutan tampilan di admin & kunci penghitung).
const FILES = [
  { berkas: 'smart-mahasiswa-arm64.apk', label: 'Android 64-bit (arm64-v8a)' },
  { berkas: 'smart-mahasiswa-universal.apk', label: 'Universal (semua HP)' },
];
const DIKENAL = new Set(FILES.map((f) => f.berkas));

// ---------------------------------------------------------------- Publik: unduh APK (sekaligus menghitung)
const publik = express.Router();
publik.get('/:berkas', (req, res) => {
  const berkas = path.basename(req.params.berkas);
  if (!DIKENAL.has(berkas)) return res.status(404).json({ success: false, message: 'Berkas tidak ditemukan' });
  const file = path.join(DIR, berkas);
  if (!fs.existsSync(file)) return res.status(404).json({ success: false, message: 'Berkas belum tersedia' });

  // Hitung unduhan secara async — galat DB tidak boleh menggagalkan unduhan.
  ApkUnduhan.findOrCreate({ where: { berkas }, defaults: { jumlah: 0 } })
    .then(([row]) => row.increment('jumlah').then(() => row.update({ terakhirAt: new Date() }, { silent: true })))
    .catch(() => {});

  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.setHeader('Content-Disposition', `attachment; filename="${berkas}"`);
  res.setHeader('Content-Length', fs.statSync(file).size);
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  fs.createReadStream(file).pipe(res);
});

// ---------------------------------------------------------------- Admin: statistik unduhan
const admin = express.Router();
admin.use(authenticate);
admin.get(
  '/',
  authorize(MENU.ADMIN_APK_MANAGEMENT, ACTION.READ),
  catchAsync(async (req, res) => {
    const rows = await ApkUnduhan.findAll();
    const byBerkas = new Map(rows.map((r) => [r.berkas, r]));
    const berkas = FILES.map((f) => {
      const r = byBerkas.get(f.berkas);
      const file = path.join(DIR, f.berkas);
      const ada = fs.existsSync(file);
      return {
        berkas: f.berkas,
        label: f.label,
        jumlah: r ? r.jumlah : 0,
        terakhirAt: r ? r.terakhirAt : null,
        ukuran: ada ? fs.statSync(file).size : null,
        tersedia: ada,
      };
    });
    const total = berkas.reduce((s, d) => s + d.jumlah, 0);
    sendResponse(res, 200, { message: 'Statistik unduhan APK', data: { total, berkas } });
  })
);

module.exports = { publik, admin };
