const router = require('express').Router();
const Joi = require('joi');
const authenticate = require('../middlewares/auth.middleware');
const authorize = require('../middlewares/permission.middleware');
const validate = require('../middlewares/validate.middleware');
const catchAsync = require('../utils/catchAsync');
const sendResponse = require('../utils/ApiResponse');
const MENU = require('../constants/menuCodes');
const ACTION = require('../constants/actions');
const service = require('../services/pengaturanFitur.service');

router.use(authenticate);

/**
 * @swagger
 * tags:
 *   name: PengaturanFitur
 *   description: Saklar fitur aplikasi (Modul Admin → Pengaturan Fitur)
 * /pengaturan-fitur:
 *   get:
 *     summary: Daftar fitur yang bisa dinyalakan / dimatikan
 *     tags: [PengaturanFitur]
 *     security: [{ bearerAuth: [] }]
 * /pengaturan-fitur/{kode}:
 *   put:
 *     summary: Nyalakan / matikan fitur (body aktif boolean)
 *     tags: [PengaturanFitur]
 *     security: [{ bearerAuth: [] }]
 */
router.get(
  '/',
  authorize(MENU.ADMIN_PENGATURAN_FITUR_MANAGEMENT, ACTION.READ),
  catchAsync(async (req, res) => sendResponse(res, 200, { message: 'Pengaturan fitur fetched', data: await service.list() }))
);
router.put(
  '/:kode',
  authorize(MENU.ADMIN_PENGATURAN_FITUR_MANAGEMENT, ACTION.UPDATE),
  validate(Joi.object({ aktif: Joi.boolean().required() })),
  catchAsync(async (req, res) => {
    const row = await service.setAktif(req.params.kode, req.body.aktif, req.user?.id);
    sendResponse(res, 200, { message: `Fitur "${row.nama}" ${row.aktif ? 'diaktifkan' : 'dinonaktifkan'}`, data: row });
  })
);

module.exports = router;
