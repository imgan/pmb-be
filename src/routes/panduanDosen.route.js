const express = require('express');
const Joi = require('joi');
const authenticate = require('../middlewares/auth.middleware');
const authorize = require('../middlewares/permission.middleware');
const authenticateDosen = require('../middlewares/dosenAuth.middleware');
const validate = require('../middlewares/validate.middleware');
const catchAsync = require('../utils/catchAsync');
const sendResponse = require('../utils/ApiResponse');
const MENU = require('../constants/menuCodes');
const ACTION = require('../constants/actions');
const service = require('../services/panduanDosen.service');

const buatSchema = Joi.object({
  kode: Joi.string().max(60).required(),
  judul: Joi.string().max(160).required(),
  ikon: Joi.string().max(40).allow('', null),
  konten: Joi.string().required(),
  urutan: Joi.number().integer().min(0),
  aktif: Joi.boolean(),
});
const ubahSchema = Joi.object({
  judul: Joi.string().max(160),
  ikon: Joi.string().max(40).allow('', null),
  konten: Joi.string(),
  urutan: Joi.number().integer().min(0),
  aktif: Joi.boolean(),
}).min(1);

// ---------------------------------------------------------------- Admin (CRUD)
const admin = express.Router();
admin.use(authenticate);
const baca = authorize(MENU.ADMIN_PANDUAN_DOSEN_MANAGEMENT, ACTION.READ);
const buat = authorize(MENU.ADMIN_PANDUAN_DOSEN_MANAGEMENT, ACTION.CREATE);
const ubah = authorize(MENU.ADMIN_PANDUAN_DOSEN_MANAGEMENT, ACTION.UPDATE);
const hapus = authorize(MENU.ADMIN_PANDUAN_DOSEN_MANAGEMENT, ACTION.DELETE);

admin.get('/', baca, catchAsync(async (req, res) => sendResponse(res, 200, { message: 'Panduan dosen fetched', data: await service.listAdmin() })));
admin.post('/', buat, validate(buatSchema), catchAsync(async (req, res) => sendResponse(res, 201, { message: 'Panduan dibuat', data: await service.buat(req.body) })));
admin.put('/:id', ubah, validate(ubahSchema), catchAsync(async (req, res) => sendResponse(res, 200, { message: 'Panduan diperbarui', data: await service.ubah(req.params.id, req.body) })));
admin.delete('/:id', hapus, catchAsync(async (req, res) => {
  await service.hapus(req.params.id);
  sendResponse(res, 200, { message: 'Panduan dihapus' });
}));

// ---------------------------------------------------------------- Dosen (baca panduan aktif)
const dosen = express.Router();
dosen.use(authenticateDosen);
dosen.get('/', catchAsync(async (req, res) => sendResponse(res, 200, { message: 'Panduan dosen', data: await service.listAktif() })));

module.exports = { admin, dosen };
