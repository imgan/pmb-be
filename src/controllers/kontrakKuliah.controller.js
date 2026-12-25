const catchAsync = require('../utils/catchAsync');
const sendResponse = require('../utils/ApiResponse');
const service = require('../services/kontrakKuliah.service');

const kirimFile = (res, { buffer, mime, fileName }) => {
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', `inline; filename="${String(fileName).replace(/[^\w.\- ]+/g, '_')}"`);
  res.send(buffer);
};

// ---- Portal dosen ----
const detailDosen = catchAsync(async (req, res) => {
  sendResponse(res, 200, { message: 'Kontrak kuliah fetched', data: await service.getKontrakKelasDosen(req.dosen.id, Number(req.params.jadwalKuliahId)) });
});

const template = catchAsync(async (req, res) => {
  const { buffer, fileName } = await service.buildTemplate(req.dosen.id, Number(req.params.jadwalKuliahId));
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.send(buffer);
});

const upload = catchAsync(async (req, res) => {
  const data = await service.uploadKontrak(req.dosen.id, Number(req.params.jadwalKuliahId), req.body);
  sendResponse(res, 200, { message: 'Kontrak kuliah diunggah', data });
});

const fileDosen = catchAsync(async (req, res) => kirimFile(res, await service.unduhKontrakDosen(req.dosen.id, Number(req.params.jadwalKuliahId))));

const remove = catchAsync(async (req, res) => {
  await service.hapusKontrak(req.dosen.id, Number(req.params.jadwalKuliahId));
  sendResponse(res, 200, { message: 'Kontrak kuliah dihapus' });
});

// ---- Portal mahasiswa ----
const listMahasiswa = catchAsync(async (req, res) => {
  sendResponse(res, 200, { message: 'Kontrak kuliah fetched', data: await service.listKelasMahasiswa(req.mahasiswa.id) });
});

const fileMahasiswa = catchAsync(async (req, res) => kirimFile(res, await service.unduhKontrakMahasiswa(req.mahasiswa.id, Number(req.params.jadwalKuliahId))));

module.exports = { kirimFile, detailDosen, template, upload, fileDosen, remove, listMahasiswa, fileMahasiswa };
