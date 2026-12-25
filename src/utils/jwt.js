const crypto = require('crypto');
const jwt = require('jsonwebtoken');

/** expiresIn opsional (mis. '30d' untuk aplikasi mobile); default JWT_EXPIRES_IN / 1 jam. */
const generateAccessToken = (payload, expiresIn) =>
  jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: expiresIn || process.env.JWT_EXPIRES_IN || '1h' });

const generateRefreshToken = (payload) =>
  jwt.sign(payload, process.env.JWT_REFRESH_SECRET, { expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d' });

const verifyAccessToken = (token) => jwt.verify(token, process.env.JWT_SECRET);

const verifyRefreshToken = (token) => jwt.verify(token, process.env.JWT_REFRESH_SECRET);

/**
 * "Versi password" untuk token berumur panjang: sidik pendek dari hash password saat login.
 * Hash bcrypt berganti setiap password diubah / direset → token lama otomatis tidak berlaku.
 */
const versiPassword = (hashPassword) =>
  crypto.createHash('sha256').update(String(hashPassword ?? '')).digest('base64url').slice(0, 16);

module.exports = { generateAccessToken, generateRefreshToken, verifyAccessToken, verifyRefreshToken, versiPassword };
