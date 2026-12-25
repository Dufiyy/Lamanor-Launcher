'use strict';

const crypto = require('node:crypto');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_SKIN_BYTES = 512 * 1024;

const LINK_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const GUEST_DEVICE_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/; // 32 random bytes encoded as base64url

function generateGuestDeviceToken(randomBytes = crypto.randomBytes) {
  const bytes = randomBytes(32);
  if (!Buffer.isBuffer(bytes) || bytes.length !== 32) throw new Error('Guest device token random source must return 32 bytes.');
  return bytes.toString('base64url');
}

function normalizeGuestDeviceToken(value) {
  const token = String(value || '').trim();
  return GUEST_DEVICE_TOKEN_RE.test(token) ? token : '';
}

function hashGuestDeviceToken(value) {
  const token = normalizeGuestDeviceToken(value);
  if (!token) throw new Error('UUID cihaz anahtarı biçimi geçersiz.');
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

function generateMinecraftLinkCode(randomBytes = crypto.randomBytes) {
  const bytes = randomBytes(10);
  if (!Buffer.isBuffer(bytes) || bytes.length !== 10) throw new Error('Link code random source must return 10 bytes.');
  const raw = Array.from(bytes, byte => LINK_CODE_ALPHABET[byte & 31]).join('');
  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
}

function normalizeMinecraftLinkCode(value) {
  const raw = String(value || '').toUpperCase().replace(/[\s-]/g, '');
  return raw.length === 10 && new RegExp(`^[${LINK_CODE_ALPHABET}]{10}$`).test(raw) ? raw : '';
}

function hashMinecraftLinkCode(value) {
  const normalized = normalizeMinecraftLinkCode(value);
  if (!normalized) throw new Error('Minecraft link code formatı geçersiz.');
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

function extractMineSkinTexture(payload, expectedModel = 'classic') {
  const root = payload && typeof payload === 'object' ? payload : {};
  const skin = root.skin && typeof root.skin === 'object' ? root.skin : (root.result?.skin || {});
  const texture = skin.texture && typeof skin.texture === 'object' ? skin.texture : {};
  const data = texture.data && typeof texture.data === 'object' ? texture.data : texture;
  const value = String(data.value || '').trim();
  const signature = String(data.signature || '').trim();
  const skinUrl = String(texture.url?.skin || skin.url?.skin || '').trim();
  if (value.length < 100 || value.length >= 100_000 || signature.length < 40 || signature.length >= 10_000) return null;
  if (!isMinecraftTextureUrl(skinUrl)) return null;
  let decoded;
  try { decoded = JSON.parse(Buffer.from(value, 'base64').toString('utf8')); } catch (_) { return null; }
  const profileId = String(decoded?.profileId || '').replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/i.test(profileId)) return null;
  const embeddedUrl = String(decoded?.textures?.SKIN?.url || '').trim();
  if (!isMinecraftTextureUrl(embeddedUrl) || embeddedUrl !== skinUrl) return null;
  const metadataModel = String(decoded?.textures?.SKIN?.metadata?.model || '').toLowerCase();
  const responseModel = String(skin.variant || skin.model || '').toLowerCase();
  const model = responseModel === 'slim' || metadataModel === 'slim' ? 'slim' : 'classic';
  if (model !== (expectedModel === 'slim' ? 'slim' : 'classic')) return null;
  return { value, signature, skinUrl, model, profileId: profileId.toLowerCase(), source: 'mineskin' };
}

function normalizeUuid(value) {
  const compact = String(value || '').replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(compact)) return '';
  return `${compact.slice(0, 8)}-${compact.slice(8, 12)}-${compact.slice(12, 16)}-${compact.slice(16, 20)}-${compact.slice(20)}`;
}

function normalizeUsername(value) {
  const username = String(value || '').trim();
  if (!USERNAME_RE.test(username)) return '';
  return username;
}

function validateMinecraftSkinPng(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input || []);
  if (buffer.length < 33 || buffer.length > MAX_SKIN_BYTES || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Skin dosyası geçerli PNG değil veya 512 KB sınırını aşıyor.');
  }
  if (buffer.toString('ascii', 12, 16) !== 'IHDR') throw new Error('PNG IHDR başlığı bulunamadı.');
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (width !== 64 || height !== 64) throw new Error('Minecraft Java skin dosyası 64×64 piksel olmalıdır.');
  return { buffer, bytes: buffer.length, sha256: crypto.createHash('sha256').update(buffer).digest('hex'), width, height };
}

function decodeSkinBase64(value) {
  const raw = String(value || '').replace(/^data:image\/png;base64,/i, '').trim();
  if (!raw || raw.length > Math.ceil(MAX_SKIN_BYTES * 4 / 3) + 8 || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) {
    throw new Error('Skin Base64 verisi geçersiz veya fazla büyük.');
  }
  const buffer = Buffer.from(raw, 'base64');
  const validated = validateMinecraftSkinPng(buffer);
  return { ...validated, base64: raw };
}

function isMinecraftTextureUrl(value) {
  return /^https:\/\/textures\.minecraft\.net\/texture\/[a-f0-9]{32,64}$/i.test(String(value || ''));
}

function extractSignedSessionTexture(payload, expectedTextureUrl = '', expectedUuid = '') {
  const expected = String(expectedTextureUrl || '').trim();
  const requestedUuid = normalizeUuid(expectedUuid);
  const sessionUuid = normalizeUuid(payload?.id);
  if (!isMinecraftTextureUrl(expected) || !requestedUuid || sessionUuid !== requestedUuid) return null;
  const properties = Array.isArray(payload?.properties) ? payload.properties : [];
  const property = properties.find(item => String(item?.name || '').toLowerCase() === 'textures');
  const value = String(property?.value || '').trim();
  const signature = String(property?.signature || '').trim();
  if (value.length < 100 || value.length >= 100_000 || signature.length < 40 || signature.length >= 10_000) return null;
  let decoded;
  try { decoded = JSON.parse(Buffer.from(value, 'base64').toString('utf8')); } catch (_) { return null; }
  if (normalizeUuid(decoded?.profileId) !== requestedUuid) return null;
  const skinUrl = String(decoded?.textures?.SKIN?.url || '').trim();
  if (!isMinecraftTextureUrl(skinUrl) || skinUrl !== expected) return null;
  const model = String(decoded?.textures?.SKIN?.metadata?.model || '').toLowerCase() === 'slim' ? 'slim' : 'classic';
  return { value, signature, skinUrl, model, textureTimestamp: Number(decoded.timestamp) || 0 };
}

function safeSkinName(value) {
  const result = String(value || 'Lamanor Görünümü').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 48);
  return result || 'Lamanor Görünümü';
}

module.exports = {
  UUID_RE,
  USERNAME_RE,
  MAX_SKIN_BYTES,
  normalizeUuid,
  normalizeUsername,
  validateMinecraftSkinPng,
  decodeSkinBase64,
  isMinecraftTextureUrl,
  extractSignedSessionTexture,
  safeSkinName,
  LINK_CODE_ALPHABET,
  generateMinecraftLinkCode,
  normalizeMinecraftLinkCode,
  hashMinecraftLinkCode,
  extractMineSkinTexture,
  GUEST_DEVICE_TOKEN_RE,
  generateGuestDeviceToken,
  normalizeGuestDeviceToken,
  hashGuestDeviceToken
};
