const express = require('express');
const Joi = require('joi');
const authenticate = require('../middlewares/auth.middleware');
const authorize = require('../middlewares/permission.middleware');
const authenticateMahasiswa = require('../middlewares/mahasiswaAuth.middleware');
const validate = require('../middlewares/validate.middleware');
const catchAsync = require('../utils/catchAsync');
const sendResponse = require('../utils/ApiResponse');
const MENU = require('../constants/menuCodes');
const ACTION = require('../constants/actions');
const service = require('../services/medali.service');

/**
 * @swagger
 * tags:
 *   name: Medali
 *   description: Sistem Medali & Badge Mahasiswa (Modul Admin → Medali Mahasiswa; portal mahasiswa → e-learning)
 * /medali:
 *   get:
 *     summary: Daftar medali, tingkat & poin, rumus yang tersedia, dan status sinkron
 *     tags: [Medali]
 *     security: [{ bearerAuth: [] }]
 *   post:
 *     summary: Tambah medali (pilih rumus penghitungan)
 *     tags: [Medali]
 *     security: [{ bearerAuth: [] }]
 * /medali/{id}:
 *   put:
 *     summary: Ubah medali (nama, kriteria, ambang per tingkat, parameter, ikon, aktif)
 *     tags: [Medali]
 *     security: [{ bearerAuth: [] }]
 * /medali/sinkron:
 *   post:
 *     summary: Hitung ulang medali seluruh mahasiswa sekarang (scheduler juga menjalankannya tiap 1 jam)
 *     tags: [Medali]
 *     security: [{ bearerAuth: [] }]
 * /medali/perolehan:
 *   get:
 *     summary: Daftar perolehan medali mahasiswa (?search, medaliId, status AKTIF|DICABUT)
 *     tags: [Medali]
 *     security: [{ bearerAuth: [] }]
 *   post:
 *     summary: Beri medali manual (wajib alasan)
 *     tags: [Medali]
 *     security: [{ bearerAuth: [] }]
 * /medali/perolehan/{id}/cabut:
 *   post:
 *     summary: Cabut medali (wajib alasan); tidak akan diberikan ulang otomatis
 *     tags: [Medali]
 *     security: [{ bearerAuth: [] }]
 * /medali/log:
 *   get:
 *     summary: Log pemberian & pencabutan medali
 *     tags: [Medali]
 *     security: [{ bearerAuth: [] }]
 * /mahasiswa-portal/medali:
 *   get:
 *     summary: Medali mahasiswa yang login (dimiliki, progres, kriteria, poin)
 *     tags: [Medali]
 *     security: [{ mahasiswaBearerAuth: [] }]
 */
const TINGKAT = Joi.string().valid(...service.TINGKAT);
const medaliSchema = Joi.object({
  kode: Joi.string().trim().max(20).allow('', null),
  rumus: Joi.string().valid(...Object.keys(service.RUMUS)).allow(null),
  nama: Joi.string().trim().max(100).required(),
  kategori: Joi.string().valid('IPK', 'KONSISTENSI', 'TUGAS', 'KEHADIRAN', 'KELULUSAN').required(),
  deskripsi: Joi.string().allow('', null),
  kriteria: Joi.string().trim().max(255).required(),
  tingkat: TINGKAT.allow(null),
  ambang: Joi.object().pattern(TINGKAT, Joi.number().min(0)).allow(null),
  parameter: Joi.object().unknown(true).allow(null),
  ikon: Joi.string().trim().max(40).allow('', null),
  warnaPita: Joi.string().pattern(/^#[0-9a-fA-F]{6}$/).allow('', null),
  isActive: Joi.boolean(),
}).unknown(true);
const alasan = Joi.string().trim().min(3).max(1000).required().messages({ 'any.required': 'Alasan wajib diisi', 'string.empty': 'Alasan wajib diisi' });

const admin = express.Router();
admin.use(authenticate);
const baca = authorize(MENU.ADMIN_MEDALI_MANAGEMENT, ACTION.READ);
const ubah = authorize(MENU.ADMIN_MEDALI_MANAGEMENT, ACTION.UPDATE);
const buat = authorize(MENU.ADMIN_MEDALI_MANAGEMENT, ACTION.CREATE);

admin.get('/', baca, catchAsync(async (req, res) => sendResponse(res, 200, { message: 'Medali fetched', data: await service.ringkasanAdmin() })));
admin.get('/sinkron', baca, catchAsync(async (req, res) => sendResponse(res, 200, { message: 'Status sinkron', data: await service.statusSinkron() })));
admin.post(
  '/sinkron',
  ubah,
  catchAsync(async (req, res) => {
    const r = await service.sinkron('MANUAL', req.user?.id);
    sendResponse(res, 200, { message: `Sinkron selesai: ${r.mahasiswa} mahasiswa diperiksa, ${r.baru} medali baru`, data: r });
  })
);
admin.put(
  '/tingkat',
  ubah,
  validate(Joi.object({ tingkat: Joi.array().items(Joi.object({ kode: TINGKAT.required(), poin: Joi.number().min(0).required() }).unknown(true)).required() })),
  catchAsync(async (req, res) => sendResponse(res, 200, { message: 'Poin tingkat disimpan', data: await service.simpanTingkat(req.body.tingkat) }))
);
admin.get('/perolehan', baca, catchAsync(async (req, res) => sendResponse(res, 200, { message: 'Perolehan fetched', ...(await service.listPerolehan(req.query)) })));
admin.post(
  '/perolehan',
  buat,
  validate(
    Joi.object({
      mahasiswaId: Joi.number().integer().required(),
      medaliId: Joi.number().integer().required(),
      tingkat: TINGKAT.allow(null),
      semester: Joi.number().integer().min(0).max(14).allow(null),
      alasan,
    })
  ),
  catchAsync(async (req, res) => {
    const r = await service.beriManual(req.body, req.user?.id);
    sendResponse(res, 201, { message: `Medali ${r.medali} diberikan ke ${r.mahasiswa}`, data: r });
  })
);
admin.post(
  '/perolehan/:id/cabut',
  ubah,
  validate(Joi.object({ alasan })),
  catchAsync(async (req, res) => sendResponse(res, 200, { message: 'Medali dicabut', data: await service.cabut(Number(req.params.id), req.body.alasan, req.user?.id) }))
);
admin.get('/mahasiswa', baca, catchAsync(async (req, res) => sendResponse(res, 200, { message: 'Mahasiswa fetched', data: await service.cariMahasiswa(req.query.search) })));
admin.get('/log', baca, catchAsync(async (req, res) => sendResponse(res, 200, { message: 'Log fetched', ...(await service.listLog(req.query)) })));
admin.post(
  '/',
  buat,
  validate(medaliSchema),
  catchAsync(async (req, res) => sendResponse(res, 201, { message: 'Medali ditambahkan', data: { id: await service.simpanMedali(null, req.body, req.user?.id) } }))
);
admin.put(
  '/:id',
  ubah,
  validate(medaliSchema),
  catchAsync(async (req, res) => sendResponse(res, 200, { message: 'Medali disimpan', data: { id: await service.simpanMedali(Number(req.params.id), req.body, req.user?.id) } }))
);
admin.put(
  '/:id/aktif',
  ubah,
  validate(Joi.object({ aktif: Joi.boolean().required() })),
  catchAsync(async (req, res) => {
    const r = await service.setAktif(Number(req.params.id), req.body.aktif, req.user?.id);
    sendResponse(res, 200, { message: `Medali "${r.nama}" ${r.isActive ? 'diaktifkan' : 'dinonaktifkan'}`, data: r });
  })
);

const mahasiswa = express.Router();
mahasiswa.use(authenticateMahasiswa);
mahasiswa.get('/', catchAsync(async (req, res) => sendResponse(res, 200, { message: 'Medali fetched', data: await service.medaliMahasiswa(req.mahasiswa.id) })));

module.exports = { admin, mahasiswa };
