const router = require('express').Router();
const kehadiranDosenController = require('../controllers/kehadiranDosen.controller');
const authenticate = require('../middlewares/auth.middleware');
const authorize = require('../middlewares/permission.middleware');
const validate = require('../middlewares/validate.middleware');
const { createKehadiranDosen, updateKehadiranDosen } = require('../validations/kehadiranDosen.validation');
const MENU = require('../constants/menuCodes');
const ACTION = require('../constants/actions');
const catchAsync = require('../utils/catchAsync');
const sendResponse = require('../utils/ApiResponse');
const { getPilihanForm, listPertemuanJadwal, getPresensiBaak, savePresensiBaak } = require('../services/kehadiranDosen.service');
const { savePresensiMahasiswa } = require('../validations/dosenRealisasiMengajar.validation');

router.use(authenticate);

/**
 * @swagger
 * tags:
 *   name: KehadiranDosen
 *   description: Master monitoring kehadiran (realisasi mengajar) dosen (modul BAAK)
 */

/**
 * @swagger
 * /kehadiran-dosen:
 *   get:
 *     summary: List kehadiran dosen (paginated, searchable, bisa difilter per kelas/status)
 *     tags: [KehadiranDosen]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: '#/components/parameters/PageParam'
 *       - $ref: '#/components/parameters/LimitParam'
 *       - $ref: '#/components/parameters/SearchParam'
 *     responses:
 *       200:
 *         description: List of kehadiran dosen
 *   post:
 *     summary: Create a new kehadiran dosen
 *     tags: [KehadiranDosen]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       201:
 *         description: Kehadiran dosen created
 */
router.get('/', authorize(MENU.KEHADIRAN_DOSEN_MANAGEMENT, ACTION.READ), kehadiranDosenController.list);
router.post(
  '/',
  authorize(MENU.KEHADIRAN_DOSEN_MANAGEMENT, ACTION.CREATE),
  validate(createKehadiranDosen),
  kehadiranDosenController.create
);

/**
 * @swagger
 * /kehadiran-dosen/status-summary:
 *   get:
 *     summary: Ringkasan jumlah kehadiran dosen per status (untuk grafik dashboard)
 *     tags: [KehadiranDosen]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Ringkasan per status
 */
/**
 * @swagger
 * /kehadiran-dosen/pilihan:
 *   get:
 *     summary: Pilihan jadwal kuliah & dosen untuk form kehadiran dosen
 *     tags: [KehadiranDosen]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/pilihan',
  authorize(MENU.KEHADIRAN_DOSEN_MANAGEMENT, ACTION.READ),
  catchAsync(async (req, res) => sendResponse(res, 200, { message: 'Pilihan form', data: await getPilihanForm() }))
);

/**
 * @swagger
 * /kehadiran-dosen/pertemuan/{jadwalKuliahId}:
 *   get:
 *     summary: Pertemuan yang sudah tercatat pada satu jadwal kuliah (cek duplikat "pertemuan ke")
 *     tags: [KehadiranDosen]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/pertemuan/:jadwalKuliahId',
  authorize(MENU.KEHADIRAN_DOSEN_MANAGEMENT, ACTION.READ),
  catchAsync(async (req, res) =>
    sendResponse(res, 200, { message: 'Pertemuan jadwal', data: await listPertemuanJadwal(Number(req.params.jadwalKuliahId) || 0) })
  )
);

/**
 * @swagger
 * /kehadiran-dosen/{id}/presensi:
 *   get:
 *     summary: Presensi mahasiswa (roster KRS disetujui) untuk satu data kehadiran dosen — input/revisi oleh BAAK
 *     tags: [KehadiranDosen]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *   put:
 *     summary: Simpan presensi mahasiswa oleh BAAK (items [{ mahasiswaId, status, keterangan }])
 *     tags: [KehadiranDosen]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get(
  '/:id/presensi',
  authorize(MENU.KEHADIRAN_DOSEN_MANAGEMENT, ACTION.READ),
  catchAsync(async (req, res) => sendResponse(res, 200, { message: 'Presensi mahasiswa', data: await getPresensiBaak(Number(req.params.id) || 0) }))
);
router.put(
  '/:id/presensi',
  authorize(MENU.KEHADIRAN_DOSEN_MANAGEMENT, ACTION.UPDATE),
  validate(savePresensiMahasiswa),
  catchAsync(async (req, res) =>
    sendResponse(res, 200, { message: 'Presensi mahasiswa disimpan', data: await savePresensiBaak(Number(req.params.id) || 0, req.body.items, req.user.id) })
  )
);

router.get(
  '/status-summary',
  authorize([MENU.KEHADIRAN_DOSEN_MANAGEMENT, MENU.BAAK_DASHBOARD], ACTION.READ),
  kehadiranDosenController.statusSummary
);

/**
 * @swagger
 * /kehadiran-dosen/{id}:
 *   get:
 *     summary: Get kehadiran dosen detail
 *     tags: [KehadiranDosen]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: '#/components/parameters/IdParam'
 *     responses:
 *       200:
 *         description: Kehadiran dosen detail
 *       404:
 *         description: Kehadiran dosen not found
 *   put:
 *     summary: Update a kehadiran dosen
 *     tags: [KehadiranDosen]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: '#/components/parameters/IdParam'
 *     responses:
 *       200:
 *         description: Kehadiran dosen updated
 *   delete:
 *     summary: Soft delete a kehadiran dosen (set isDelete = true)
 *     tags: [KehadiranDosen]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: '#/components/parameters/IdParam'
 *     responses:
 *       200:
 *         description: Kehadiran dosen deleted
 */
router.get('/:id', authorize(MENU.KEHADIRAN_DOSEN_MANAGEMENT, ACTION.READ), kehadiranDosenController.detail);
router.put(
  '/:id',
  authorize(MENU.KEHADIRAN_DOSEN_MANAGEMENT, ACTION.UPDATE),
  validate(updateKehadiranDosen),
  kehadiranDosenController.update
);
router.delete('/:id', authorize(MENU.KEHADIRAN_DOSEN_MANAGEMENT, ACTION.DELETE), kehadiranDosenController.remove);

module.exports = router;
