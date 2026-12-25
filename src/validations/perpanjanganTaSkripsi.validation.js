const Joi = require('joi');

const createPerpanjangan = Joi.object({
  mahasiswaId: Joi.number().integer().required(),
  periode: Joi.number().integer().required(),
  tanggalBayar: Joi.date().required(),
  noBukti: Joi.string().max(50).required(),
  nominal: Joi.number().min(0).required(),
  kodeBank: Joi.string().max(30).allow('', null),
  akunKasId: Joi.number().integer().positive().allow(null),
  keterangan: Joi.string().max(150).allow('', null),
});

module.exports = { createPerpanjangan };
