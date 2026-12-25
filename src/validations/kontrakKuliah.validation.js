const Joi = require('joi');

const uploadKontrak = Joi.object({
  fileName: Joi.string().trim().max(255).required(),
  // Data URL (data:<mime>;base64,...); jenis & ukuran dicek di service.
  file: Joi.string().pattern(/^data:[^;]+;base64,/).required().messages({ 'string.pattern.base': 'File tidak valid' }),
});

module.exports = { uploadKontrak };
