'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PROVIDERS = Object.freeze({
  'ely.by': Object.freeze({
    id: 'ely.by',
    name: 'Ely.by',
    apiRoot: 'https://authserver.ely.by/api/authlib-injector',
    website: 'https://ely.by/',
    registerUrl: 'https://account.ely.by/register',
    supportsOtp: true
  }),
  'littleskin': Object.freeze({
    id: 'littleskin',
    name: 'LittleSkin',
    apiRoot: 'https://littleskin.cn/api/yggdrasil',
    website: 'https://littleskin.cn/',
    registerUrl: 'https://littleskin.cn/auth/register',
    supportsOtp: false
  })
});
const UUID_RE = /^[0-9a-f]{32}$/i;
const PROFILE_NAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const TOKEN_RE = /^[A-Za-z0-9._~+/=-]{8,4096}$/;
const PENDING_TTL_MS = 3 * 60 * 1000;

function normalizeUuid(value) {
  const clean = String(value || '').replace(/-/g, '').toLowerCase();
  if (!UUID_RE.test(clean)) return '';
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20)}`;
}

function normalizeApiRoot(value, providerId) {
  const provider = PROVIDERS[String(providerId || '')];
  if (!provider) throw new Error('Desteklenmeyen alternatif skin sağlayıcısı.');
  const valueUrl = new URL(String(value || ''));
  const providerUrl = new URL(provider.apiRoot);
  if (valueUrl.protocol !== 'https:' || valueUrl.hostname !== providerUrl.hostname || valueUrl.port || valueUrl.username || valueUrl.password || valueUrl.search || valueUrl.hash) {
    throw new Error('Yggdrasil API adresi izin verilen HTTPS sağlayıcı adresiyle eşleşmiyor.');
  }
  const candidatePath = valueUrl.pathname.replace(/\/+$/, '');
  const allowedPath = providerUrl.pathname.replace(/\/+$/, '');
  if (candidatePath !== allowedPath) throw new Error('Yggdrasil API yolu doğrulanamadı.');
  return providerUrl.toString().replace(/\/+$/, '');
}

function normalizeProfile(profile) {
  const id = normalizeUuid(profile && profile.id);
  const name = String(profile && profile.name || '').trim();
  if (!id || !PROFILE_NAME_RE.test(name)) throw new Error('Yggdrasil sağlayıcısı geçerli oyuncu UUID/ismi döndürmedi.');
  return { id, name };
}

function createYggdrasilAccountManager(options = {}) {
  const dataDir = path.resolve(String(options.dataDir || path.join(process.cwd(), '.lamanor-yggdrasil')));
  const accountsDir = path.join(dataDir, 'accounts');
  const activePath = path.join(dataDir, 'active.json');
  const safeStorage = options.safeStorage;
  const fetchImpl = options.fetch || globalThis.fetch;
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const timeoutMs = Math.max(3_000, Math.min(45_000, Number(options.timeoutMs) || 15_000));
  const log = typeof options.log === 'function' ? options.log : () => {};
  const pending = new Map();

  if (typeof fetchImpl !== 'function') throw new Error('Yggdrasil hesap sistemi için fetch desteği bulunamadı.');

  function getProvider(providerId) {
    const provider = PROVIDERS[String(providerId || '')];
    if (!provider) throw new Error('Ely.by veya LittleSkin seçilmelidir.');
    return provider;
  }

  function ensureSecureStorage() {
    if (!safeStorage || !safeStorage.isEncryptionAvailable()) {
      throw new Error('Alternatif hesap jetonunu güvenli biçimde saklamak için Windows güvenli depolaması kullanılamıyor. Hesap kaydedilmedi.');
    }
  }

  function recordPath(providerId) {
    return path.join(accountsDir, `${getProvider(providerId).id}.json`);
  }

  function readActiveProvider() {
    try {
      const data = JSON.parse(fs.readFileSync(activePath, 'utf8'));
      return PROVIDERS[data.providerId] ? data.providerId : '';
    } catch (_) { return ''; }
  }

  function writeActiveProvider(providerId) {
    fs.mkdirSync(dataDir, { recursive: true });
    const temp = `${activePath}.${process.pid}.${Date.now()}.part`;
    fs.writeFileSync(temp, `${JSON.stringify({ providerId: PROVIDERS[providerId] ? providerId : '', updatedAt: new Date().toISOString() }, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    try { fs.renameSync(temp, activePath); }
    catch (error) { try { fs.unlinkSync(temp); } catch (_) {} throw error; }
  }

  function readRecord(providerId) {
    try {
      const raw = JSON.parse(fs.readFileSync(recordPath(providerId), 'utf8'));
      if (raw.schemaVersion !== 1 || raw.providerId !== providerId || typeof raw.credentialsEncrypted !== 'string') return null;
      const decrypted = safeStorage && safeStorage.isEncryptionAvailable()
        ? JSON.parse(safeStorage.decryptString(Buffer.from(raw.credentialsEncrypted, 'base64')))
        : null;
      if (!decrypted || !TOKEN_RE.test(String(decrypted.accessToken || '')) || !TOKEN_RE.test(String(decrypted.clientToken || ''))) return null;
      const profile = normalizeProfile(raw.profile);
      return { providerId, profile, accessToken: decrypted.accessToken, clientToken: decrypted.clientToken, updatedAt: String(raw.updatedAt || '') };
    } catch (_) { return null; }
  }

  function writeRecord(providerId, profile, accessToken, clientToken) {
    ensureSecureStorage();
    const normalizedProfile = normalizeProfile(profile);
    if (!TOKEN_RE.test(String(accessToken || '')) || !TOKEN_RE.test(String(clientToken || ''))) throw new Error('Yggdrasil sağlayıcısı güvenli olmayan veya geçersiz bir jeton döndürdü.');
    const encrypted = safeStorage.encryptString(JSON.stringify({ accessToken, clientToken })).toString('base64');
    fs.mkdirSync(accountsDir, { recursive: true });
    const target = recordPath(providerId);
    const temp = `${target}.${process.pid}.${Date.now()}.part`;
    try {
      fs.writeFileSync(temp, `${JSON.stringify({ schemaVersion: 1, providerId, profile: normalizedProfile, credentialsEncrypted: encrypted, updatedAt: new Date().toISOString() }, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
      fs.renameSync(temp, target);
    } catch (error) { try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch (_) {} throw error; }
  }

  async function requestJson(url, init = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, { ...init, redirect: 'error', signal: controller.signal, headers: { Accept: 'application/json', ...(init.headers || {}) } });
      const text = await response.text();
      if (text.length > 512 * 1024) throw new Error('Yggdrasil yanıtı boyut sınırını aşıyor.');
      let body = {};
      if (text) { try { body = JSON.parse(text); } catch (_) { throw new Error('Yggdrasil sağlayıcısı geçerli JSON döndürmedi.'); } }
      if (!response.ok) {
        let reason = String(body.errorMessage || body.error || '').replace(/[\r\n\0]/g, ' ').slice(0, 220);
        // A provider should not echo request credentials, but never trust an
        // upstream error string with a password or token in the request body.
        try {
          const requestBody = typeof init.body === 'string' ? JSON.parse(init.body) : null;
          for (const key of ['password', 'accessToken', 'clientToken', 'otp', 'token']) {
            const secret = String(requestBody && requestBody[key] || '');
            if (secret.length >= 4) reason = reason.split(secret).join('[gizlendi]');
          }
        } catch (_) {}
        const error = new Error(reason || `Yggdrasil isteği başarısız (HTTP ${response.status}).`);
        error.status = response.status;
        throw error;
      }
      return { body, status: response.status, headers: response.headers };
    } catch (error) {
      if (error && error.name === 'AbortError') throw new Error('Yggdrasil sağlayıcısı zamanında yanıt vermedi.');
      throw error;
    } finally { clearTimeout(timer); }
  }

  async function verifyProvider(providerId) {
    const provider = getProvider(providerId);
    const apiRoot = normalizeApiRoot(provider.apiRoot, providerId);
    const { body } = await requestJson(`${apiRoot}/`, { method: 'GET' });
    if (!body || typeof body !== 'object' || !body.meta || typeof body.meta !== 'object' || !body.signaturePublickey || !Array.isArray(body.skinDomains)) {
      throw new Error(`${provider.name} geçerli Yggdrasil API metadata'sı döndürmedi.`);
    }
    const domains = body.skinDomains.map(value => String(value || '').toLowerCase()).filter(value => /^[a-z0-9.-]+$/.test(value)).slice(0, 100);
    return { ok: true, provider: { id: provider.id, name: provider.name, apiRoot, serverName: String(body.meta.serverName || provider.name).slice(0, 80), implementationName: String(body.meta.implementationName || '').slice(0, 80), registerUrl: provider.registerUrl, skinDomains: domains } };
  }

  function cleanProfiles(items) {
    if (!Array.isArray(items)) return [];
    return items.map(item => {
      try { return normalizeProfile(item); } catch (_) { return null; }
    }).filter(Boolean).slice(0, 20);
  }

  function finishLogin(providerId, response, clientToken) {
    if (!response || !TOKEN_RE.test(String(response.accessToken || ''))) throw new Error('Yggdrasil sağlayıcısı geçerli accessToken döndürmedi.');
    const profile = normalizeProfile(response.selectedProfile);
    writeRecord(providerId, profile, String(response.accessToken), clientToken);
    writeActiveProvider(providerId);
    log(`[YGGDRASIL] ${getProvider(providerId).name} hesabı bağlandı: ${profile.name} (${profile.id}). Jeton loglanmadı.`);
    return { ok: true, providerId, providerName: getProvider(providerId).name, account: profile };
  }

  async function authenticate(providerId, username, password, oneTimeCode = '') {
    const provider = getProvider(providerId);
    const credentials = String(username || '').trim();
    const secret = String(password || '');
    if (!credentials || credentials.length > 254 || /[\r\n\0]/.test(credentials)) throw new Error('Alternatif hesap kullanıcı adı/e-posta bilgisi geçersiz.');
    if (!secret || secret.length > 1024 || /[\r\n\0]/.test(secret)) throw new Error('Alternatif hesap parolası geçersiz.');
    if (oneTimeCode && (!provider.supportsOtp || !/^\d{6,8}$/.test(String(oneTimeCode)))) throw new Error('Bu sağlayıcı için tek kullanımlık doğrulama kodu biçimi geçersiz.');
    // Check that the session token can be stored securely before sending a
    // credential to an external provider. Passwords are never persisted.
    ensureSecureStorage();
    await verifyProvider(providerId);
    const clientToken = crypto.randomUUID().replace(/-/g, '');
    const suppliedPassword = provider.supportsOtp && oneTimeCode ? `${secret}:${oneTimeCode}` : secret;
    const { body } = await requestJson(`${provider.apiRoot}/authserver/authenticate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent: { name: 'Minecraft', version: 1 }, username: credentials, password: suppliedPassword, clientToken, requestUser: true })
    });
    const selected = body.selectedProfile;
    if (selected) return finishLogin(providerId, body, String(body.clientToken || clientToken));
    const profiles = cleanProfiles(body.availableProfiles);
    if (profiles.length === 1) {
      const refreshed = await requestJson(`${provider.apiRoot}/authserver/refresh`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken: body.accessToken, clientToken: body.clientToken || clientToken, selectedProfile: profiles[0], requestUser: true })
      });
      return finishLogin(providerId, refreshed.body, String(refreshed.body.clientToken || body.clientToken || clientToken));
    }
    if (profiles.length > 1) {
      const loginId = crypto.randomUUID();
      pending.set(loginId, { providerId, accessToken: String(body.accessToken || ''), clientToken: String(body.clientToken || clientToken), profiles, expiresAt: now() + PENDING_TTL_MS });
      return { ok: true, needsProfileSelection: true, loginId, providerId, providerName: provider.name, profiles };
    }
    throw new Error('Yggdrasil hesabında kullanılabilir Minecraft profili bulunamadı.');
  }

  async function selectProfile(loginId, profileId) {
    const pendingLogin = pending.get(String(loginId || ''));
    if (!pendingLogin || pendingLogin.expiresAt < now()) {
      pending.delete(String(loginId || ''));
      throw new Error('Profil seçimi zaman aşımına uğradı. Hesap girişini yeniden başlat.');
    }
    const requestedProfileId = normalizeUuid(profileId);
    const selectedProfile = pendingLogin.profiles.find(item => item.id.toLowerCase() === requestedProfileId.toLowerCase());
    if (!selectedProfile) throw new Error('Seçilen profil bu girişe ait değil.');
    const provider = getProvider(pendingLogin.providerId);
    const { body } = await requestJson(`${provider.apiRoot}/authserver/refresh`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken: pendingLogin.accessToken, clientToken: pendingLogin.clientToken, selectedProfile, requestUser: true })
    });
    pending.delete(String(loginId));
    return finishLogin(pendingLogin.providerId, body, String(body.clientToken || pendingLogin.clientToken));
  }

  async function refreshRecord(providerId) {
    const record = readRecord(providerId);
    if (!record) throw new Error(`${getProvider(providerId).name} hesabı bağlı değil veya güvenli jeton kaydı okunamıyor.`);
    const provider = getProvider(providerId);
    const { body } = await requestJson(`${provider.apiRoot}/authserver/refresh`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken: record.accessToken, clientToken: record.clientToken, selectedProfile: record.profile, requestUser: true })
    });
    const profile = normalizeProfile(body.selectedProfile || record.profile);
    const accessToken = String(body.accessToken || '');
    const clientToken = String(body.clientToken || record.clientToken);
    writeRecord(providerId, profile, accessToken, clientToken);
    return { providerId, providerName: provider.name, apiRoot: provider.apiRoot, profile, accessToken, clientToken, userType: 'mojang', xuid: '0', clientId: '0', authMode: 'yggdrasil' };
  }

  async function getLaunchSession() {
    const activeProviderId = readActiveProvider();
    if (!activeProviderId) throw new Error('Aktif alternatif hesap seçilmedi.');
    return refreshRecord(activeProviderId);
  }

  async function setActive(providerId) {
    if (!PROVIDERS[String(providerId || '')]) throw new Error('Desteklenmeyen Yggdrasil sağlayıcısı.');
    if (!readRecord(providerId)) throw new Error('Önce bu sağlayıcıya bağlanmalısın.');
    writeActiveProvider(providerId);
    return { ok: true, activeProviderId: providerId };
  }

  async function logout(providerId) {
    const provider = getProvider(providerId);
    const record = readRecord(providerId);
    let invalidated = false;
    if (record) {
      try {
        await requestJson(`${provider.apiRoot}/authserver/invalidate`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accessToken: record.accessToken, clientToken: record.clientToken })
        });
        invalidated = true;
      } catch (error) { log(`[YGGDRASIL] ${provider.name} invalidate tamamlanamadı; yerel jeton yine silinecek (HTTP ${Number(error && error.status) || 'ağ hatası'}).`); }
    }
    try { fs.unlinkSync(recordPath(providerId)); } catch (_) {}
    if (readActiveProvider() === providerId) writeActiveProvider('');
    return { ok: true, invalidated };
  }

  function status() {
    const accounts = Object.values(PROVIDERS).map(provider => {
      const record = readRecord(provider.id);
      return { id: provider.id, name: provider.name, connected: !!record, username: record ? record.profile.name : '', uuid: record ? record.profile.id : '', apiRoot: provider.apiRoot, website: provider.website };
    });
    const activeProviderId = readActiveProvider();
    return { ok: true, accounts, activeProviderId, connected: accounts.some(item => item.connected), active: accounts.find(item => item.id === activeProviderId && item.connected) || null, secureStorageAvailable: !!(safeStorage && safeStorage.isEncryptionAvailable()) };
  }

  function providers() {
    return Object.values(PROVIDERS).map(provider => ({ id: provider.id, name: provider.name, apiRoot: provider.apiRoot, website: provider.website, registerUrl: provider.registerUrl, supportsOtp: provider.supportsOtp }));
  }

  return { providers, verifyProvider, authenticate, selectProfile, setActive, logout, status, getLaunchSession, refreshRecord };
}

module.exports = { PROVIDERS, normalizeUuid, normalizeApiRoot, normalizeProfile, createYggdrasilAccountManager };
