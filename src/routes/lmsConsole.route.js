const router = require('express').Router();
const Joi = require('joi');
const catchAsync = require('../utils/catchAsync');
const sendResponse = require('../utils/ApiResponse');
const { sendWorkbook } = require('../utils/excel');
const service = require('../services/lmsConsole.service');
const authenticate = require('../middlewares/auth.middleware');
const authorize = require('../middlewares/permission.middleware');
const validate = require('../middlewares/validate.middleware');
const MENU = require('../constants/menuCodes');
const ACTION = require('../constants/actions');

/**
 * @swagger
 * tags:
 *   name: LmsConsole
 *   description: Konsol LMS (modul staf /lms) — pemantauan e-learning seluruh kampus per tahun akademik
 * /lms-console/opsi:
 *   get: { summary: Pilihan tahun akademik & prodi, tags: [LmsConsole], security: [{ bearerAuth: [] }] }
 * /lms-console/dashboard:
 *   get: { summary: Ringkasan, tren 12 minggu, kelas teraktif & aktivitas terbaru, tags: [LmsConsole], security: [{ bearerAuth: [] }] }
 * /lms-console/kelas:
 *   get: { summary: Kelas online + rekap konten & keaktifan (tahunAjaranId, kodeProdi, search, status=ADA|KOSONG), tags: [LmsConsole], security: [{ bearerAuth: [] }] }
 * /lms-console/kelas/{id}:
 *   get: { summary: Detail kelas — konten & progres peserta, tags: [LmsConsole], security: [{ bearerAuth: [] }] }
 * /lms-console/materi:
 *   get: { summary: Materi & video (jenis, status=TERBIT|DRAF), tags: [LmsConsole], security: [{ bearerAuth: [] }] }
 * /lms-console/tugas:
 *   get: { summary: Tugas + pengumpulan & penilaian, tags: [LmsConsole], security: [{ bearerAuth: [] }] }
 * /lms-console/kuis:
 *   get: { summary: Kuis & ujian + pengerjaan & rata skor, tags: [LmsConsole], security: [{ bearerAuth: [] }] }
 * /lms-console/konten/{id}:
 *   get: { summary: Detail konten + status tiap penerima, tags: [LmsConsole], security: [{ bearerAuth: [] }] }
 * /lms-console/konten/{id}/terbit:
 *   patch: { summary: Terbitkan / sembunyikan konten, tags: [LmsConsole], security: [{ bearerAuth: [] }] }
 * /lms-console/forum:
 *   get: { summary: Komentar diskusi konten (peran=DOSEN|MAHASISWA), tags: [LmsConsole], security: [{ bearerAuth: [] }] }
 * /lms-console/forum/{id}:
 *   delete: { summary: Hapus komentar (moderasi), tags: [LmsConsole], security: [{ bearerAuth: [] }] }
 * /lms-console/obrolan:
 *   get: { summary: Pantau obrolan grup kelas & pribadi (?jenis, search, page, limit), tags: [LmsConsole], security: [{ bearerAuth: [] }] }
 * /lms-console/obrolan/{id}/pesan:
 *   get: { summary: Pesan satu obrolan (?setelah polling, ?sebelum), tags: [LmsConsole], security: [{ bearerAuth: [] }] }
 *   post: { summary: Admin ikut mengirim pesan (label Superadmin / Developer), tags: [LmsConsole], security: [{ bearerAuth: [] }] }
 * /lms-console/laporan:
 *   get: { summary: Laporan aktivitas per prodi & per kelas, tags: [LmsConsole], security: [{ bearerAuth: [] }] }
 * /lms-console/laporan/export:
 *   get: { summary: Export Excel laporan aktivitas, tags: [LmsConsole], security: [{ bearerAuth: [] }] }
 */
router.use(authenticate);

const SEMUA_MENU = Object.values(MENU).filter((c) => c.startsWith('LMS_'));
const KONTEN_MENU = [MENU.LMS_MATERI_MANAGEMENT, MENU.LMS_TUGAS_MANAGEMENT, MENU.LMS_KUIS_MANAGEMENT];
const ok = (message, fn) => catchAsync(async (req, res) => sendResponse(res, 200, { message, data: await fn(req) }));

router.get('/opsi', authorize(SEMUA_MENU, ACTION.READ), ok('Opsi LMS fetched', () => service.opsi()));
router.get('/dashboard', authorize(MENU.LMS_DASHBOARD, ACTION.READ), ok('Dashboard LMS fetched', (req) => service.dashboard(req.query)));
router.get('/kelas', authorize(MENU.LMS_KELAS_MANAGEMENT, ACTION.READ), ok('Kelas online fetched', (req) => service.listKelas(req.query)));
router.get('/kelas/:id', authorize([MENU.LMS_KELAS_MANAGEMENT, MENU.LMS_LAPORAN_MANAGEMENT], ACTION.READ), ok('Detail kelas fetched', (req) => service.detailKelas(req.params.id)));

router.get('/materi', authorize(MENU.LMS_MATERI_MANAGEMENT, ACTION.READ), ok('Materi fetched', (req) => service.listKonten(req.query, ['MATERI', 'VIDEO'])));
router.get('/tugas', authorize(MENU.LMS_TUGAS_MANAGEMENT, ACTION.READ), ok('Tugas fetched', (req) => service.listKonten(req.query, ['TUGAS'])));
router.get('/kuis', authorize(MENU.LMS_KUIS_MANAGEMENT, ACTION.READ), ok('Kuis fetched', (req) => service.listKonten(req.query, ['KUIS'])));
router.get('/konten/:id', authorize([...KONTEN_MENU, MENU.LMS_KELAS_MANAGEMENT], ACTION.READ), ok('Detail konten fetched', (req) => service.detailKonten(req.params.id)));
router.patch(
  '/konten/:id/terbit',
  authorize(KONTEN_MENU, ACTION.UPDATE),
  validate(Joi.object({ isPublished: Joi.boolean().required() })),
  ok('Status konten diperbarui', (req) => service.setTerbit(req.params.id, req.body.isPublished))
);

router.get('/forum', authorize(MENU.LMS_FORUM_MANAGEMENT, ACTION.READ), ok('Forum fetched', (req) => service.forum(req.query)));
router.delete(
  '/forum/:id',
  authorize(MENU.LMS_FORUM_MANAGEMENT, ACTION.DELETE),
  ok('Komentar dihapus', (req) => service.hapusKomentar(req.params.id))
);

// Obrolan e-learning (grup kelas & pribadi) — pantau, hanya-baca.
const obrolan = require('../services/obrolan.service');
const OBR = authorize(MENU.LMS_OBROLAN_MANAGEMENT, ACTION.READ);
router.get('/obrolan', OBR, catchAsync(async (req, res) => sendResponse(res, 200, { message: 'Obrolan fetched', ...(await obrolan.adminDaftar(req.query)) })));
router.get('/obrolan/foto', OBR, ok('Foto fetched', (req) => obrolan.adminFoto(req.query.kunci)));
router.get('/obrolan/kontak', OBR, ok('Kontak fetched', (req) => obrolan.adminKontak(req.query.search ?? '')));
router.get(
  '/obrolan/:id/pesan',
  OBR,
  ok('Pesan fetched', (req) =>
    obrolan.adminPesan(req.user.id, req.params.id, Number(req.query.setelah) || 0, Number(req.query.sebelum) || 0, Number(req.query.dari) || 0)
  )
);
// Admin ikut mengirim pesan (badge "Superadmin" / "Developer") & menarik pesannya sendiri — butuh hak create menu Obrolan.
const OBR_TULIS = authorize(MENU.LMS_OBROLAN_MANAGEMENT, ACTION.CREATE);
const pihakAdmin = (req) => ({ tipe: 'A', id: req.user.id, label: req.body?.label });
router.post(
  '/obrolan/:id/pesan',
  OBR_TULIS,
  validate(
    Joi.object({
      isi: Joi.string().trim().max(2000).allow('', null),
      lampiran: Joi.string().allow('', null),
      lampiranNama: Joi.string().trim().max(255).allow('', null),
      balasId: Joi.number().integer().positive().allow(null),
      label: Joi.string().valid('Superadmin', 'Developer').required(),
    }).or('isi', 'lampiran')
  ),
  ok('Pesan terkirim', (req) => obrolan.kirimPesan(pihakAdmin(req), req.params.id, req.body))
);
// Admin memulai chat pribadi dengan dosen / mahasiswa.
router.post(
  '/obrolan/pribadi',
  OBR_TULIS,
  validate(Joi.object({ tipe: Joi.string().valid('M', 'D').required(), id: Joi.number().integer().required() })),
  ok('Obrolan dibuka', (req) => obrolan.adminMulaiPribadi(req.user.id, req.body))
);
router.delete('/obrolan/:id/pesan/:pesanId', OBR_TULIS, ok('Pesan ditarik', (req) => obrolan.tarikPesan(pihakAdmin(req), req.params.id, req.params.pesanId)));
router.get('/obrolan/:id/pesan/:pesanId/lampiran', OBR, ok('Lampiran fetched', (req) => obrolan.adminLampiran(req.params.id, req.params.pesanId)));

router.get('/laporan', authorize(MENU.LMS_LAPORAN_MANAGEMENT, ACTION.READ), ok('Laporan LMS fetched', (req) => service.laporan(req.query)));
router.get(
  '/laporan/export',
  authorize(MENU.LMS_LAPORAN_MANAGEMENT, ACTION.READ),
  catchAsync(async (req, res) => sendWorkbook(res, await service.exportLaporan(req.query), 'laporan-aktivitas-lms.xlsx'))
);

module.exports = router;
