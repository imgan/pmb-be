const { sequelize } = require('../models');

/**
 * Thumbnail foto profil (96 px, JPEG) mahasiswa / dosen untuk avatar (obrolan, komentar timeline).
 * Kunci orang = 'M<id>' (mahasiswa) / 'D<id>' (dosen). Thumbnail di-cache di memori per (orang, MD5 foto) agar foto asli
 * (s.d. 2 MB) tidak dibaca & dikompres ulang tiap permintaan. Pemanggil bertanggung jawab atas cek akses.
 */
let sharp = null;
try {
  // eslint-disable-next-line global-require
  sharp = require('sharp');
} catch {
  sharp = null;
}

const q = (sql, replacements) => sequelize.query(sql, { replacements, type: sequelize.QueryTypes.SELECT });
const cache = new Map();

const thumb = async (dataUrl) => {
  const m = /^data:image\/[^;,]+;base64,/.exec(String(dataUrl ?? ''));
  if (!m) return null;
  if (!sharp) return dataUrl;
  try {
    const buf = await sharp(Buffer.from(String(dataUrl).slice(m[0].length), 'base64'), { failOn: 'none' })
      .rotate()
      .resize(96, 96, { fit: 'cover' })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 75, mozjpeg: true })
      .toBuffer();
    return `data:image/jpeg;base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
};

/** kunci: array 'M12' / 'D3' → { M12: dataUrl }; yang tidak punya foto tidak dicantumkan. */
const fotoThumbnail = async (kunci) => {
  const minta = [...new Set(kunci.filter((k) => /^[MDA]\d+$/.test(k)))];
  const hasil = {};
  for (const [t, tabel] of [
    ['M', 'mahasiswa'],
    ['D', 'dosen'],
    ['A', 'users'],
  ]) {
    const ids = minta.filter((k) => k[0] === t).map((k) => Number(k.slice(1)));
    if (!ids.length) continue;
    const hash = await q(`SELECT id, MD5(photo) AS h FROM ${tabel} WHERE id IN (:ids) AND photo IS NOT NULL AND photo <> ''`, { ids });
    const kurang = hash.filter((r) => cache.get(`${t}${r.id}`)?.h !== r.h);
    if (kurang.length) {
      const asli = await q(`SELECT id, photo FROM ${tabel} WHERE id IN (:ids)`, { ids: kurang.map((r) => r.id) });
      for (const r of asli) {
        const h = kurang.find((x) => Number(x.id) === Number(r.id))?.h;
        cache.set(`${t}${r.id}`, { h, data: await thumb(r.photo) });
      }
    }
    for (const r of hash) {
      const c = cache.get(`${t}${r.id}`);
      if (c?.data) hasil[`${t}${r.id}`] = c.data;
    }
  }
  return hasil;
};

module.exports = { fotoThumbnail };
