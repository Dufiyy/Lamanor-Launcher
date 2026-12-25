'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { describeError } = require('./error-message');

const MAX_SKIN_BASE64 = Math.ceil(512 * 1024 * 4 / 3) + 16;
const DEVICE_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

function normalizeApiUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return '';
    if (!/^\/api\/uuid-skin-network\/?$/.test(url.pathname)) return '';
    return url.toString().replace(/\/$/, '');
  } catch (_) { return ''; }
}

function createUuidSkinNetworkManager(options = {}) {
  const filePath = path.resolve(String(options.filePath || path.join(process.cwd(), 'lamanor-uuid-skin-device.enc')));
  const safeStorage = options.safeStorage;
  const fetchImpl = options.fetch || globalThis.fetch;
  const getApiUrl = typeof options.getApiUrl === 'function' ? options.getApiUrl : () => options.apiUrl || '';
  const timeoutMs = Math.max(5000, Math.min(30000, Number(options.timeoutMs) || 15000));
  let cachedDevice = null;

  function apiUrl() {
    const url = normalizeApiUrl(getApiUrl());
    if (!url) {
      const error = new Error('Lamanor UUID Skin Network API adresi yapılandırılmamış. src/remote-config.json içindeki skinNetworkApiUrl alanı /api/uuid-skin-network adresini göstermeli.');
      error.code = 'LAMANOR_SKIN_API_NOT_CONFIGURED';
      throw error;
    }
    return url;
  }

  function readDevicePayload() {
    if (cachedDevice && DEVICE_TOKEN_RE.test(cachedDevice.deviceToken || '')) return cachedDevice;
    if (!fs.existsSync(filePath)) return null;
    if (!safeStorage || !safeStorage.isEncryptionAvailable()) {
      const error = new Error('UUID cihaz anahtarı güvenli Windows depolamasından okunamıyor. Güvenlik için düz metin okunmayacak.');
      error.code = 'LAMANOR_SECURE_STORAGE_UNAVAILABLE';
      throw error;
    }
    try {
      const payload = JSON.parse(safeStorage.decryptString(fs.readFileSync(filePath)));
      if (payload?.schemaVersion !== 1 || !DEVICE_TOKEN_RE.test(String(payload.deviceToken || ''))) {
        try { fs.unlinkSync(filePath); } catch (_) {}
        return null;
      }
      cachedDevice = { schemaVersion: 1, deviceToken: payload.deviceToken, createdAt: payload.createdAt || '', pendingCode: String(payload.pendingCode || ''), pendingExpiresAt: String(payload.pendingExpiresAt || '') };
      return cachedDevice;
    } catch (error) {
      if (error.code === 'LAMANOR_SECURE_STORAGE_UNAVAILABLE') throw error;
      try { fs.unlinkSync(filePath); } catch (_) {}
      return null;
    }
  }

  function readDeviceToken() {
    return readDevicePayload()?.deviceToken || '';
  }

  function writeDeviceToken(token, extras = {}) {
    if (!DEVICE_TOKEN_RE.test(String(token || ''))) throw new Error('Yeni UUID cihaz anahtarı geçersiz.');
    if (!safeStorage || !safeStorage.isEncryptionAvailable()) {
      const error = new Error('UUID cihaz anahtarını korumak için Windows güvenli depolaması kullanılamıyor. Anahtar düz metin kaydedilmedi.');
      error.code = 'LAMANOR_SECURE_STORAGE_UNAVAILABLE';
      throw error;
    }
    const payload = { schemaVersion: 1, deviceToken: token, createdAt: new Date().toISOString(), pendingCode: String(extras.pendingCode || '').slice(0, 16), pendingExpiresAt: String(extras.pendingExpiresAt || '') };
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const temporary = `${filePath}.${process.pid}.${Date.now()}.part`;
    try {
      fs.writeFileSync(temporary, safeStorage.encryptString(JSON.stringify(payload)), { flag: 'wx', mode: 0o600 });
      fs.renameSync(temporary, filePath);
    } catch (error) {
      try { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); } catch (_) {}
      throw error;
    }
    cachedDevice = payload;
  }

  function clearDeviceToken() {
    cachedDevice = null;
    try { fs.unlinkSync(filePath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }

  async function request(action, { method = 'POST', body = {}, deviceToken = '', query = '' } = {}) {
    const headers = { Accept: 'application/json' };
    if (method !== 'GET') headers['Content-Type'] = 'application/json';
    if (deviceToken) headers['X-Lamanor-Device-Token'] = deviceToken;
    const url = `${apiUrl()}?action=${encodeURIComponent(action)}${query ? `&${query}` : ''}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('Lamanor Skin Network isteği zaman aşımına uğradı.')), timeoutMs);
    try {
      const response = await fetchImpl(url, { method, headers, ...(method === 'GET' ? {} : { body: JSON.stringify(body || {}) }), signal: controller.signal });
      let data = {};
      try { data = await response.json(); } catch (_) {}
      if (!response.ok) {
        const message = describeError(data, `Lamanor Skin Network isteği başarısız (HTTP ${response.status}).`);
        const error = new Error(message);
        error.status = response.status;
        error.code = String(data.code || data.error?.code || '');
        error.upstreamCode = String(data.upstreamCode || data.error?.upstreamCode || '');
        error.stage = String(data.stage || data.error?.stage || '');
        error.retryAfter = Number(response.headers?.get?.('retry-after')) || 0;
        throw error;
      }
      return data;
    } catch (cause) {
      const message = describeError(cause, 'Lamanor Skin Network sunucusuna ulaşılamadı. İnternet bağlantısını ve Vercel dağıtımını kontrol et.');
      const error = new Error(message);
      error.code = cause && cause.name === 'AbortError' ? 'SKIN_NETWORK_TIMEOUT' : (cause && cause.code ? String(cause.code) : 'SKIN_NETWORK_REQUEST_FAILED');
      error.stage = 'network-request';
      error.cause = cause;
      throw error;
    } finally { clearTimeout(timer); }
  }

  async function status() {
    const base = { configured: true, apiHost: '' };
    try {
      const url = apiUrl();
      base.apiHost = new URL(url).host;
      const token = readDeviceToken();
      if (!token) {
        const health = await request('network.status', { method: 'GET' });
        return { ...health, ...base, ok: true, connected: false, paired: false, needsPairing: true, minecraftAccounts: [], skins: [] };
      }
      const result = await request('guest.pair.status', { method: 'GET', deviceToken: token });
      if (result.paired === true && (cachedDevice?.pendingCode || readDevicePayload()?.pendingCode)) {
        const current = readDevicePayload();
        if (current) writeDeviceToken(token, { pendingCode: '', pendingExpiresAt: '' });
      }
      const stored = readDevicePayload();
      return { ...result, ...base, ok: true, connected: result.paired === true, paired: result.paired === true,
        pendingCode: result.pending ? String(stored?.pendingCode || '') : '', pendingExpiresAt: result.pending ? String(stored?.pendingExpiresAt || result.expiresAt || '') : '',
        needsPairing: result.paired !== true,
        minecraftAccounts: result.paired ? [{ minecraft_uuid: result.minecraft?.uuid, username: result.minecraft?.username }] : [],
        skins: Array.isArray(result.skins) ? result.skins : [] };
    } catch (error) {
      return { ok: false, configured: Boolean(base.apiHost), connected: false, paired: false, needsPairing: true, minecraftAccounts: [], error: describeError(error), code: error.code || '', status: error.status || 0, stage: error.stage || 'status' };
    }
  }

  async function createLinkCode() {
    apiUrl();
    // A 256-bit device capability is never sent as a JSON field to the Paper
    // plugin. Only its SHA-256 hash is stored server-side.
    // Reuse the same device capability until it is paired or explicitly forgotten.
    // This lets the API invalidate the previous pending code and enforce the
    // per-device creation rate limit instead of leaving multiple live codes.
    const token = readDeviceToken() || crypto.randomBytes(32).toString('base64url');
    writeDeviceToken(token);
    const result = await request('guest.pair.create', { body: {}, deviceToken: token });
    writeDeviceToken(token, { pendingCode: result.code, pendingExpiresAt: result.expiresAt });
    return { ...result, ok: true };
  }

  async function publishSkin(payload = {}) {
    const token = readDeviceToken();
    if (!token) throw new Error('Önce Minecraft UUID eşleştirmesini tamamla.');
    const base64 = String(payload.base64 || '').replace(/^data:image\/png;base64,/i, '');
    if (!base64 || base64.length > MAX_SKIN_BASE64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw new Error('Skin PNG verisi geçersiz veya fazla büyük.');
    return request('guest.skin.publish', { deviceToken: token, body: {
      name: String(payload.name || 'Lamanor Görünümü').slice(0, 48),
      model: payload.model === 'slim' ? 'slim' : 'classic',
      base64
    } });
  }

  async function preflight() {
    const token = readDeviceToken();
    if (!token) throw new Error('UUID cihaz eşleştirmesi bulunamadı. Önce Minecraft sunucusunda tek kullanımlık kodu doğrula.');
    return request('guest.skin.preflight', { deviceToken: token, body: {} });
  }

  async function getSkinStatus(skinId) {
    const token = readDeviceToken();
    if (!token) throw new Error('UUID cihaz eşleştirmesi bulunamadı.');
    return request('guest.skin.status', { method: 'GET', deviceToken: token, query: `skinId=${encodeURIComponent(String(skinId || ''))}` });
  }

  async function forgetDevice() {
    const token = readDeviceToken();
    if (token) {
      try { await request('guest.device.revoke', { deviceToken: token }); } catch (_) {}
    }
    clearDeviceToken();
    return { ok: true };
  }

  return { filePath, status, createLinkCode, preflight, publishSkin, getSkinStatus, forgetDevice, readDeviceToken };
}

module.exports = { DEVICE_TOKEN_RE, MAX_SKIN_BASE64, normalizeApiUrl, createUuidSkinNetworkManager };
