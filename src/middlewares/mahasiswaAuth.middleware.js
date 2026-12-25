const catchAsync = require('../utils/catchAsync');
const ApiError = require('../utils/ApiError');
const { verifyAccessToken, versiPassword } = require('../utils/jwt');
const { Mahasiswa } = require('../models');

// Mirror dosenAuth.middleware.js / pesertaAuth.middleware.js: portal Mahasiswa punya
// autentikasi sendiri, terpisah total dari sistem User/Role/Menu/Permission admin.
const authenticateMahasiswa = catchAsync(async (req, res, next) => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    throw new ApiError(401, 'Authentication token is missing');
  }

  const token = header.split(' ')[1];
  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (err) {
    throw new ApiError(401, 'Invalid or expired token');
  }

  if (payload.type !== 'mahasiswa') {
    throw new ApiError(401, 'Invalid token for this resource');
  }

  // Token mobile (berumur panjang) membawa `pv` = versi password saat login: bila password sudah
  // diganti / direset, token ditolak supaya sesi lama di perangkat lain ikut berakhir.
  const mahasiswa = payload.pv ? await Mahasiswa.scope('withPassword').findByPk(payload.sub) : await Mahasiswa.findByPk(payload.sub);
  if (!mahasiswa || !mahasiswa.isActive) {
    throw new ApiError(401, 'Mahasiswa is not authorized');
  }
  if (payload.pv) {
    if (payload.pv !== versiPassword(mahasiswa.password)) {
      throw new ApiError(401, 'Sesi berakhir karena password telah diubah. Silakan masuk kembali.');
    }
    // Jangan bawa hash password ke handler / respons.
    delete mahasiswa.dataValues.password;
  }

  req.mahasiswa = mahasiswa;
  next();
});

module.exports = authenticateMahasiswa;
