'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const UUID_RE = /^[0-9a-f]{32}$/i;
const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const SHA256_RE = /^[a-f0-9]{64}$/i;
const PROVIDERS = new Set(['offline', 'microsoft', 'ely.by', 'littleskin']);
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_SKIN_BYTES = 512 * 1024;

function normalizeUuid(value) {
  const compact = String(value || '').replace(/-/g, '').toLowerCase();
  if (!UUID_RE.test(compact)) return '';
  return `${compact.slice(0, 8)}-${compact.slice(8, 12)}-${compact.slice(12, 16)}-${compact.slice(16, 20)}-${compact.slice(20)}`;
}

function offlineUuid(username) {
  const name = String(username || '').trim();
  if (!USERNAME_RE.test(name)) throw new Error('Çevrimdışı skin kimliği için geçerli oyuncu adı gerekli.');
  const bytes = crypto.createHash('md5').update(`OfflinePlayer:${name}`, 'utf8').digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x30;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function normalizeIdentity(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Skin profili kimliği geçersiz.');
  const providerId = String(raw.providerId || '').trim().toLowerCase();
  if (!PROVIDERS.has(providerId)) throw new Error('Desteklenmeyen skin kimlik sağlayıcısı.');
  const username = String(raw.username || '').trim();
  if (!USERNAME_RE.test(username)) throw new Error('Skin profili için geçerli Minecraft kullanıcı adı gerekli.');
  const uuid = providerId === 'offline' && !raw.uuid ? offlineUuid(username) : normalizeUuid(raw.uuid);
  if (!uuid) throw new Error('Skin profili için geçerli UUID gerekli.');
  return Object.freeze({ providerId, uuid, username });
}

function validateSkinBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 33 || buffer.length > MAX_SKIN_BYTES || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Skin verisi geçerli PNG değil veya boyut sınırını aşıyor.');
  }
  if (buffer.toString('ascii', 12, 16) !== 'IHDR' || buffer.readUInt32BE(16) !== 64 || buffer.readUInt32BE(20) !== 64) {
    throw new Error('Minecraft skin dosyası 64×64 piksel olmalıdır.');
  }
  return buffer;
}

function atomicReplace(target, data) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.${crypto.randomBytes(5).toString('hex')}.part`;
  const backup = `${target}.${process.pid}.bak`;
  fs.writeFileSync(temp, data, { flag: 'wx', mode: 0o600 });
  try {
    try {
      fs.renameSync(temp, target);
    } catch (error) {
      if (!fs.existsSync(target) || !['EEXIST', 'EPERM', 'ENOTEMPTY'].includes(error.code)) throw error;
      try { fs.renameSync(target, backup); } catch (_) { fs.rmSync(target, { force: true }); }
      try {
        fs.renameSync(temp, target);
        fs.rmSync(backup, { force: true });
      } catch (replaceError) {
        if (!fs.existsSync(target) && fs.existsSync(backup)) fs.renameSync(backup, target);
        throw replaceError;
      }
    }
  } finally {
    try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch (_) {}
  }
}

function createSkinProfileStore(options = {}) {
  const rootDir = path.resolve(String(options.rootDir || path.join(process.cwd(), '.lamanor-skin-profiles')));

  function keyFor(rawIdentity) {
    const identity = normalizeIdentity(rawIdentity);
    const digest = crypto.createHash('sha256').update(`${identity.providerId}\0${identity.uuid}`).digest('hex');
    return { identity, digest, filePath: path.join(rootDir, identity.providerId, `${digest}.json`) };
  }

  function save(rawIdentity, rawSkin) {
    const { identity, digest, filePath } = keyFor(rawIdentity);
    if (!rawSkin || typeof rawSkin !== 'object' || Array.isArray(rawSkin)) throw new Error('Skin kaydı geçersiz.');
    const base64 = String(rawSkin.base64 || '');
    if (!base64 || base64.length > Math.ceil(MAX_SKIN_BYTES * 4 / 3) + 8 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw new Error('Skin Base64 verisi geçersiz.');
    const buffer = Buffer.from(base64, 'base64');
    validateSkinBuffer(buffer);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    if (rawSkin.sha256 && !SHA256_RE.test(String(rawSkin.sha256))) throw new Error('Skin SHA-256 alanı geçersiz.');
    if (rawSkin.sha256 && String(rawSkin.sha256).toLowerCase() !== sha256) throw new Error('Skin SHA-256 doğrulaması başarısız.');
    const slimBase64 = String(rawSkin.base64Slim || '');
    let validatedSlim = '';
    if (slimBase64) {
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(slimBase64) || slimBase64.length > Math.ceil(MAX_SKIN_BYTES * 4 / 3) + 8) throw new Error('Slim skin Base64 verisi geçersiz.');
      validateSkinBuffer(Buffer.from(slimBase64, 'base64'));
      validatedSlim = slimBase64;
    }
    const record = {
      schemaVersion: 1,
      key: digest,
      identity: { ...identity },
      skin: {
        name: String(rawSkin.name || 'Lamanor Görünümü').replace(/[\r\n\0]/g, ' ').slice(0, 80),
        model: rawSkin.model === 'slim' ? 'slim' : 'classic',
        base64,
        base64Slim: validatedSlim,
        sha256,
        bytes: buffer.length,
        engine: String(rawSkin.engine || 'LocalSkin').slice(0, 64),
        versionId: String(rawSkin.versionId || '').slice(0, 64),
        loader: String(rawSkin.loader || '').slice(0, 24),
        runtimeJarSha256: SHA256_RE.test(String(rawSkin.runtimeJarSha256 || '')) ? String(rawSkin.runtimeJarSha256).toLowerCase() : '',
        resourcePackSha256: SHA256_RE.test(String(rawSkin.resourcePackSha256 || '')) ? String(rawSkin.resourcePackSha256).toLowerCase() : '',
        scope: String(rawSkin.scope || 'identity-local').slice(0, 64),
        updatedAt: new Date().toISOString()
      }
    };
    atomicReplace(filePath, `${JSON.stringify(record, null, 2)}\n`);
    return { ok: true, key: digest, identity, filePath, skin: { name: record.skin.name, model: record.skin.model, sha256, bytes: buffer.length, engine: record.skin.engine } };
  }

  function load(rawIdentity) {
    const { identity, digest, filePath } = keyFor(rawIdentity);
    try {
      const stat = fs.lstatSync(filePath);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size <= 0 || stat.size > 2 * 1024 * 1024) return null;
      const record = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (record.schemaVersion !== 1 || record.key !== digest || !record.identity || record.identity.providerId !== identity.providerId || normalizeUuid(record.identity.uuid) !== identity.uuid) return null;
      const base64 = String(record.skin && record.skin.base64 || '');
      if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
      const buffer = validateSkinBuffer(Buffer.from(base64, 'base64'));
      const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
      if (sha256 !== String(record.skin.sha256 || '').toLowerCase()) return null;
      const slimBase64 = String(record.skin.base64Slim || '');
      if (slimBase64) validateSkinBuffer(Buffer.from(slimBase64, 'base64'));
      return { ok: true, identity, key: digest, filePath, ...record.skin, vid: String(record.skin.versionId || ''), username: identity.username };
    } catch (_) { return null; }
  }

  function remove(rawIdentity) {
    const { filePath } = keyFor(rawIdentity);
    try { fs.unlinkSync(filePath); return true; } catch (error) { return error.code === 'ENOENT'; }
  }

  return { rootDir, keyFor, save, load, remove };
}

module.exports = { PROVIDERS, normalizeUuid, offlineUuid, normalizeIdentity, validateSkinBuffer, createSkinProfileStore };
