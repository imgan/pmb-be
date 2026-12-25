const router = require('express').Router();
const authenticate = require('../middlewares/auth.middleware');
const catchAsync = require('../utils/catchAsync');
const sendResponse = require('../utils/ApiResponse');
const { sequelize } = require('../models');
const { listAkunKasBank } = require('../utils/akunKasBank');

router.use(authenticate);

/**
 * @swagger
 * /keuangan/akun-kas-bank:
 *   get:
 *     summary: Daftar akun COA kas/bank Finance (akun rincian aktif) untuk pilihan "Masuk ke Akun" di form pembayaran
 *     tags: [Keuangan]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/',
  catchAsync(async (req, res) => sendResponse(res, 200, { message: 'Daftar akun kas/bank', data: await listAkunKasBank(sequelize) }))
);

module.exports = router;
