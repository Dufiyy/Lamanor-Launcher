'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_TOKEN_LENGTH = 8192;
const MAX_SKIN_BASE64 = Math.ceil(512 * 1024 * 4 / 3) + 16;

function normalizeApiUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return '';
    if (!/^\/api\/skin-network\/?$/.test(url.pathname)) return '';
    return url.toString().replace(/\/$/, '');
  } catch (_) { return ''; }
}

function createLamanorSkinNetworkManager(options = {}) {
  const filePath = path.resolve(String(options.filePath || path.join(process.cwd(), 'lamanor-skin-network.enc')));
  const safeStorage = options.safeStorage;
  const fetchImpl = options.fetch || globalThis.fetch;
  const getApiUrl = typeof options.getApiUrl === 'function' ? options.getApiUrl : () => options.apiUrl || '';
  const timeoutMs = Math.max(5000, Math.min(30000, Number(options.timeoutMs) || 15000));
  let cachedSession = null;
  let cachedProfile = null;
  let profileFetchedAt = 0;

  function apiUrl() {
    const url = normalizeApiUrl(getApiUrl());
    if (!url) {
      const error = new Error('Lamanor Skin Network API adresi yapılandırılmamış. Vercel skin-network API yayınlandıktan sonra src/remote-config.json içindeki skinNetworkApiUrl alanı doldurulmalı.');
      error.code = 'LAMANOR_SKIN_API_NOT_CONFIGURED';
      throw error;
    }
    return url;
  }

  function readEncryptedSession() {
    if (!fs.existsSync(filePath)) return null;
    if (!safeStorage || !safeStorage.isEncryptionAvailable()) {
      const error = new Error('Lamanor hesap oturumu işletim sistemi güvenli depolamasıyla çözülemiyor. Oturum dosyası düz metin olarak okunmayacak.');
      error.code = 'LAMANOR_SECURE_STORAGE_UNAVAILABLE';
      throw error;
    }
    try {
      const encrypted = fs.readFileSync(filePath);
      const payload = JSON.parse(safeStorage.decryptString(encrypted));
      if (payload?.schemaVersion !== 1 || !payload.tokens || typeof payload.tokens.refreshToken !== 'string') return null;
      return payload;
    } catch (error) {
      if (error.code === 'LAMANOR_SECURE_STORAGE_UNAVAILABLE') throw error;
      return null;
    }
  }

  function writeEncryptedSession(session) {
    if (!safeStorage || !safeStorage.isEncryptionAvailable()) {
      const error = new Error('Lamanor hesabı oturumunu saklamak için Windows güvenli depolaması kullanılamıyor. Oturum düz metin olarak kaydedilmedi.');
      error.code = 'LAMANOR_SECURE_STORAGE_UNAVAILABLE';
      throw error;
    }
    const accessToken = String(session.accessToken || '');
    const refreshToken = String(session.refreshToken || '');
    if (accessToken.length < 40 || accessToken.length > MAX_TOKEN_LENGTH || refreshToken.length < 20 || refreshToken.length > MAX_TOKEN_LENGTH) {
      throw new Error('Lamanor API geçerli oturum jetonları döndürmedi.');
    }
    const expiresIn = Math.max(60, Math.min(86400, Number(session.expiresIn) || 3600));
    const payload = {
      schemaVersion: 1,
      tokens: { accessToken, refreshToken, expiresAt: Date.now() + expiresIn * 1000 - 30000 },
      user: {
        id: String(session.user?.id || '').slice(0, 64),
        email: String(session.user?.email || '').slice(0, 254),
        displayName: String(session.user?.displayName || '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 40)
      },
      updatedAt: new Date().toISOString()
    };
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const encrypted = safeStorage.encryptString(JSON.stringify(payload));
    const temporary = `${filePath}.${process.pid}.${Date.now()}.part`;
    try {
      fs.writeFileSync(temporary, encrypted, { flag: 'wx', mode: 0o600 });
      fs.renameSync(temporary, filePath);
    } catch (error) {
      try { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); } catch (_) {}
      throw error;
    }
    cachedSession = payload;
    cachedProfile = null;
    profileFetchedAt = 0;
  }

  function clearSession() {
    cachedSession = null;
    cachedProfile = null;
    profileFetchedAt = 0;
    try { fs.unlinkSync(filePath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }

  async function fetchJson(url, init = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('Lamanor Skin Network isteği zaman aşımına uğradı.')), timeoutMs);
    try {
      const response = await fetchImpl(url, { ...init, signal: controller.signal });
      let data = {};
      try { data = await response.json(); } catch (_) {}
      if (!response.ok) {
        const error = new Error(String(data.error || data.message || `Lamanor Skin Network isteği başarısız (HTTP ${response.status}).`).slice(0, 280));
        error.status = response.status;
        error.code = data.code || '';
        error.retryAfter = Number(response.headers?.get?.('retry-after')) || 0;
        throw error;
      }
      return data;
    } finally { clearTimeout(timer); }
  }

  async function rawAction(action, body = {}, accessToken = '', method = 'POST', query = '') {
    const headers = { Accept: 'application/json' };
    if (method !== 'GET') headers['Content-Type'] = 'application/json';
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    const url = `${apiUrl()}?action=${encodeURIComponent(action)}${query ? `&${query}` : ''}`;
    return fetchJson(url, { method, headers, ...(method === 'GET' ? {} : { body: JSON.stringify(body || {}) }) });
  }

  async function refreshSession() {
    const current = cachedSession || readEncryptedSession();
    if (!current) return null;
    if (current.tokens.expiresAt > Date.now() + 60000) { cachedSession = current; return current; }
    try {
      const result = await rawAction('auth.refresh', { refreshToken: current.tokens.refreshToken });
      if (!result.session) throw new Error('Lamanor oturumu yenilenemedi.');
      writeEncryptedSession(result.session);
      return cachedSession;
    } catch (error) {
      if (error.status === 400 || error.status === 401) clearSession();
      throw error;
    }
  }

  async function signup(email, password, displayName) {
    const result = await rawAction('auth.signup', { email: String(email || '').trim(), password: String(password || ''), displayName: String(displayName || '').trim() });
    if (result.session) writeEncryptedSession(result.session);
    return { ok: true, needsEmailVerification: result.needsEmailVerification === true, user: result.session?.user || null };
  }

  async function login(email, password) {
    const result = await rawAction('auth.login', { email: String(email || '').trim(), password: String(password || '') });
    writeEncryptedSession(result.session);
    return { ok: true, user: result.session?.user || null };
  }

  async function logout() {
    const current = cachedSession || readEncryptedSession();
    if (current?.tokens?.accessToken) {
      try { await rawAction('auth.logout', {}, current.tokens.accessToken); } catch (_) {}
    }
    clearSession();
    return { ok: true };
  }

  async function getProfile(force = false) {
    const session = await refreshSession();
    if (!session) return { ok: true, connected: false, configured: true, account: null, minecraftAccounts: [], skins: [] };
    if (!force && cachedProfile && Date.now() - profileFetchedAt < 15000) return { ok: true, connected: true, ...cachedProfile };
    const result = await rawAction('account.me', {}, session.tokens.accessToken, 'GET');
    cachedProfile = { account: result.account, minecraftAccounts: Array.isArray(result.minecraftAccounts) ? result.minecraftAccounts : [], skins: Array.isArray(result.skins) ? result.skins : [] };
    profileFetchedAt = Date.now();
    return { ok: true, connected: true, ...cachedProfile };
  }

  async function bindMinecraft(minecraftAccessToken) {
    const session = await refreshSession();
    if (!session) throw new Error('Önce Lamanor hesabına giriş yap.');
    const token = String(minecraftAccessToken || '');
    if (token.length < 40 || token.length > MAX_TOKEN_LENGTH) throw new Error('Minecraft oturumu geçersiz. Önce Microsoft hesabını Lamanor Launcher içinden bağla.');
    const result = await rawAction('minecraft.link', { minecraftAccessToken: token }, session.tokens.accessToken);
    cachedProfile = null;
    profileFetchedAt = 0;
    return result;
  }

  async function publishSkin(payload = {}) {
    const session = await refreshSession();
    if (!session) throw new Error('Önce Lamanor hesabına giriş yap.');
    const base64 = String(payload.base64 || '').replace(/^data:image\/png;base64,/i, '');
    if (!base64 || base64.length > MAX_SKIN_BASE64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw new Error('Skin PNG verisi geçersiz veya fazla büyük.');
    const result = await rawAction('skin.publish', {
      minecraftUuid: payload.minecraftUuid,
      username: payload.username,
      name: payload.name,
      model: payload.model === 'slim' ? 'slim' : 'classic',
      expectedTextureUrl: String(payload.expectedTextureUrl || ''),
      minecraftAccessToken: String(payload.minecraftAccessToken || ''),
      base64
    }, session.tokens.accessToken);
    cachedProfile = null;
    profileFetchedAt = 0;
    return result;
  }

  async function getSkinStatus(skinId) {
    const session = await refreshSession();
    if (!session) throw new Error('Lamanor hesabı oturumu bulunamadı.');
    return rawAction('skin.status', {}, session.tokens.accessToken, 'GET', `skinId=${encodeURIComponent(String(skinId || ''))}`);
  }

  async function status() {
    let url = '';
    try { url = apiUrl(); } catch (error) { return { ok: false, configured: false, connected: false, error: error.message }; }
    try {
      const profile = await getProfile(false);
      return { ...profile, configured: true, apiHost: new URL(url).host, secureStorageAvailable: !!(safeStorage && safeStorage.isEncryptionAvailable()) };
    } catch (error) {
      return { ok: false, configured: true, connected: false, error: error.message, secureStorageAvailable: !!(safeStorage && safeStorage.isEncryptionAvailable()) };
    }
  }

  return {
    filePath,
    status,
    signup,
    login,
    logout,
    getProfile,
    bindMinecraft,
    publishSkin,
    getSkinStatus,
    refreshSession,
    clearSession
  };
}

module.exports = { MAX_TOKEN_LENGTH, normalizeApiUrl, createLamanorSkinNetworkManager };
