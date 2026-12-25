'use strict';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_SKIN_BYTES = 5 * 1024 * 1024;

function safeSkinFileStem(value) {
  const stem = String(value || 'Lamanor-Skin')
    .normalize('NFKD')
    .replace(/[\\/]/g, '_')
    .replace(/[^A-Za-z0-9_.-]/g, '_')
    .replace(/\.{2,}/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 40);
  return stem || 'Lamanor-Skin';
}

function decodeOfficialSkinPng(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Skin dışa aktarma verisi geçersiz.');
  }

  const model = String(payload.model || '').toLowerCase() === 'slim' ? 'slim' : 'classic';
  let base64 = String(payload.base64 || '').trim();
  if (/^data:/i.test(base64)) {
    const match = base64.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) throw new Error('Yalnızca PNG biçimindeki skin dosyası dışa aktarılabilir.');
    base64 = match[1];
  }

  if (!base64 || base64.length > Math.ceil(MAX_SKIN_BYTES * 4 / 3) + 8 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw new Error('Skin PNG verisi boş, bozuk veya 5 MB sınırından büyük.');
  }

  const buffer = Buffer.from(base64, 'base64');
  if (!buffer.length || buffer.length > MAX_SKIN_BYTES) {
    throw new Error('Skin PNG dosyası boş veya 5 MB sınırından büyük.');
  }
  if (buffer.toString('base64').replace(/=+$/g, '') !== base64.replace(/=+$/g, '')) {
    throw new Error('Skin PNG verisinin Base64 kodlaması geçersiz.');
  }
  if (buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Seçilen dosya geçerli bir PNG değil.');
  }
  if (buffer.readUInt32BE(8) !== 13 || buffer.toString('ascii', 12, 16) !== 'IHDR' || buffer.readUInt32BE(16) !== 64 || buffer.readUInt32BE(20) !== 64) {
    throw new Error('Minecraft Java için 64×64 PNG skin gerekli.');
  }

  const name = safeSkinFileStem(payload.name);
  return {
    buffer,
    model,
    fileStem: `${name}-${model}`,
    size: buffer.length,
  };
}

module.exports = { MAX_SKIN_BYTES, safeSkinFileStem, decodeOfficialSkinPng };
