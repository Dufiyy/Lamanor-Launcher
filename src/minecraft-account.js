'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const CALLBACK_HOST = 'localhost';
const REDIRECT_PATH = '/';
// Microsoft Entra localhost loopback redirect desteği dinamik port kullanımına izin verir.
// Uygulama her girişte kullanılabilir boş bir port seçer; port internete açılmaz.
const CALLBACK_PORT = 0;
const REDIRECT_URI = 'http://localhost';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLIENT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function base64Url(buffer) {
  return Buffer.from(buffer).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function formatUuid(value) {
  const clean = String(value || '').replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(clean)) return '';
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20)}`;
}
function validateSkinPng(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 33 || buffer.length > 512 * 1024 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Minecraft görünümü geçerli PNG değil veya 512 KB sınırını aşıyor.');
  }
  if (buffer.toString('ascii', 12, 16) !== 'IHDR' || buffer.readUInt32BE(16) !== 64 || buffer.readUInt32BE(20) !== 64) {
    throw new Error('Minecraft görünümü 64×64 PNG olmalıdır.');
  }
}

function createMinecraftAccountManager(options) {
  const accountFile = path.resolve(options.accountFile);
  const safeStorage = options.safeStorage;
  const shell = options.shell;
  const http = options.http;
  const fetchImpl = options.fetch || globalThis.fetch;
  const getClientId = options.getClientId;
  const log = typeof options.log === 'function' ? options.log : () => {};
  const requestTimeoutMs = Math.max(5_000, Math.min(60_000, Number(options.requestTimeoutMs) || 20_000));
  async function fetchWithTimeout(url, init = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('İstek zaman aşımına uğradı.')), requestTimeoutMs);
    try { return await fetchImpl(url, { ...init, signal: controller.signal }); }
    finally { clearTimeout(timer); }
  }
  let cachedSession = null;
  let activeServer = null;

  function readRecord() {
    try {
      const record = JSON.parse(fs.readFileSync(accountFile, 'utf8'));
      if (record?.schemaVersion !== 1 || typeof record.refreshTokenEncrypted !== 'string') return null;
      return record;
    } catch (_) { return null; }
  }
  function decryptRefreshToken(record) {
    if (!record || !safeStorage || !safeStorage.isEncryptionAvailable()) return '';
    try { return safeStorage.decryptString(Buffer.from(record.refreshTokenEncrypted, 'base64')); }
    catch (_) { return ''; }
  }
  function writeRecord(profile, refreshToken, updates = {}) {
    if (!safeStorage || !safeStorage.isEncryptionAvailable()) {
      throw new Error('Windows DPAPI / işletim sistemi token şifrelemesi kullanılamıyor. Microsoft hesabı güvenli biçimde saklanmadı.');
    }
    const encrypted = safeStorage.encryptString(String(refreshToken)).toString('base64');
    const previous = readRecord();
    const requestedSkin = updates && updates.lastAppliedSkin;
    const lastAppliedSkin = requestedSkin && typeof requestedSkin === 'object'
      ? {
          name: String(requestedSkin.name || '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 80),
          variant: requestedSkin.variant === 'slim' ? 'slim' : 'classic',
          skinId: String(requestedSkin.skinId || '').slice(0, 80),
          appliedAt: String(requestedSkin.appliedAt || new Date().toISOString()).slice(0, 40)
        }
      : (previous && previous.lastAppliedSkin && typeof previous.lastAppliedSkin === 'object' ? previous.lastAppliedSkin : null);
    const data = {
      schemaVersion: 1,
      uuid: formatUuid(profile.id),
      username: String(profile.name || '').slice(0, 16),
      refreshTokenEncrypted: encrypted,
      ...(lastAppliedSkin ? { lastAppliedSkin } : {}),
      updatedAt: new Date().toISOString()
    };
    fs.mkdirSync(path.dirname(accountFile), { recursive: true });
    const temp = `${accountFile}.${process.pid}.${Date.now()}.part`;
    try {
      fs.writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
      fs.renameSync(temp, accountFile);
    } catch (error) {
      try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch (_) {}
      throw error;
    }
  }
  function clearRecord() {
    cachedSession = null;
    try { if (fs.existsSync(accountFile)) fs.unlinkSync(accountFile); } catch (_) {}
  }
  function getClientIdOrThrow() {
    const value = String(typeof getClientId === 'function' ? getClientId() : '').trim();
    if (!CLIENT_ID_RE.test(value)) {
      const error = new Error('Lamanor için Microsoft Client ID yapılandırılmamış. src/remote-config.json içindeki microsoftClientId alanını kendi uygulama kimliğinle doldur.');
      error.code = 'MS_CLIENT_NOT_CONFIGURED';
      throw error;
    }
    return value;
  }
  async function parseJsonResponse(response, label) {
    let payload = {};
    try { payload = await response.json(); } catch (_) {}
    if (!response.ok) {
      const detail = String(payload.error_description || payload.errorMessage || payload.error || '').slice(0, 240);
      const error = new Error(`${label} başarısız (HTTP ${response.status})${detail ? `: ${detail}` : ''}`);
      error.status = response.status;
      error.payload = payload;
      throw error;
    }
    return payload;
  }
  async function exchangeMicrosoftForMinecraft(msAccessToken) {
    const xblResponse = await fetchWithTimeout('https://user.auth.xboxlive.com/user/authenticate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: `d=${msAccessToken}` },
        RelyingParty: 'http://auth.xboxlive.com',
        TokenType: 'JWT'
      })
    });
    const xbl = await parseJsonResponse(xblResponse, 'Xbox Live doğrulaması');
    const xblToken = String(xbl.Token || '');
    const xboxUser = xbl.DisplayClaims?.xui?.[0] || {};
    const uhs = String(xboxUser.uhs || '');
    const xuid = String(xboxUser.xid || '');
    if (!xblToken || !uhs) throw new Error('Xbox Live yanıtında gerekli kullanıcı jetonu bulunamadı.');

    const xstsResponse = await fetchWithTimeout('https://xsts.auth.xboxlive.com/xsts/authorize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ Properties: { SandboxId: 'RETAIL', UserTokens: [xblToken] }, RelyingParty: 'rp://api.minecraftservices.com/', TokenType: 'JWT' })
    });
    let xsts = {};
    try { xsts = await xstsResponse.json(); } catch (_) {}
    if (!xstsResponse.ok) {
      const xerr = Number(xsts.XErr || 0);
      if (xerr === 2148916233) throw new Error('Bu Microsoft hesabında Xbox profili bulunamadı. Xbox profilini tamamladıktan sonra tekrar dene.');
      if (xerr === 2148916235) throw new Error('Xbox Live bu hesap/bölge için kullanılamıyor.');
      if (xerr === 2148916238) throw new Error('Bu hesap için Microsoft Aile grubu onayı gerekiyor.');
      throw new Error(`Xbox XSTS doğrulaması başarısız (HTTP ${xstsResponse.status}, XErr ${xerr || 'bilinmiyor'}).`);
    }
    const xstsToken = String(xsts.Token || '');
    if (!xstsToken) throw new Error('Xbox XSTS yanıtında oturum jetonu yok.');

    const mcResponse = await fetchWithTimeout('https://api.minecraftservices.com/authentication/login_with_xbox', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ identityToken: `XBL3.0 x=${uhs};${xstsToken}` })
    });
    let mcAuth = {};
    try { mcAuth = await mcResponse.json(); } catch (_) {}
    if (!mcResponse.ok) {
      if (mcResponse.status === 403) {
        const providerDetail = String(mcAuth.errorMessage || mcAuth.error || '').replace(/[\r\n\t]+/g, ' ').slice(0, 180);
        const error = new Error(
          `Microsoft girişi ve Xbox doğrulaması tamamlandı; ancak Minecraft Services Lamanor Client ID'sine erişim izni vermedi (HTTP 403). ` +
          `Bu hata Microsoft hesabının parolasından veya localhost yönlendirmesinden kaynaklanmıyor. ` +
          `${getClientIdOrThrow()} uygulama kimliği için Minecraft Services uygulama kaydı/onayı gerekiyor. ` +
          `Onay verilene kadar resmî Minecraft profili okunamaz ve skin yüklenemez. ${providerDetail}`
        );
        error.code = 'MS_MINECRAFT_APP_NOT_APPROVED';
        error.status = 403;
        error.endpoint = 'https://api.minecraftservices.com/authentication/login_with_xbox';
        throw error;
      }
      const detail = String(mcAuth.errorMessage || mcAuth.error || '').replace(/[\r\n\t]+/g, ' ').slice(0, 180);
      const error = new Error(`Minecraft Services oturum doğrulaması başarısız (HTTP ${mcResponse.status})${detail ? `: ${detail}` : ''}.`);
      error.status = mcResponse.status;
      error.endpoint = 'https://api.minecraftservices.com/authentication/login_with_xbox';
      throw error;
    }
    const mcAccessToken = String(mcAuth.access_token || '');
    if (!mcAccessToken) throw new Error('Minecraft Services erişim jetonu döndürmedi.');

    const profileResponse = await fetchWithTimeout('https://api.minecraftservices.com/minecraft/profile', {
      headers: { Authorization: `Bearer ${mcAccessToken}`, Accept: 'application/json' }
    });
    if (profileResponse.status === 404) throw new Error('Bu Microsoft hesabında Minecraft Java Edition profili/sahipliği bulunamadı.');
    const profile = await parseJsonResponse(profileResponse, 'Minecraft Java profili');
    const uuid = formatUuid(profile.id);
    const username = String(profile.name || '').trim();
    if (!uuid || !/^[A-Za-z0-9_]{3,16}$/.test(username)) throw new Error('Minecraft profil yanıtı geçerli UUID veya oyuncu adı içermiyor.');
    return { accessToken: mcAccessToken, expiresAt: Date.now() + Math.max(60, Number(mcAuth.expires_in || 3600) - 180) * 1000, profile, xuid, clientId: getClientIdOrThrow() };
  }
  async function refreshMinecraftSession() {
    if (cachedSession && cachedSession.expiresAt > Date.now() + 30_000) return cachedSession;
    const clientId = getClientIdOrThrow();
    const record = readRecord();
    const refreshToken = decryptRefreshToken(record);
    if (!refreshToken) {
      const error = new Error('Minecraft hesabı bağlı değil veya güvenli oturum kaydı okunamadı.');
      error.code = 'MS_ACCOUNT_NOT_CONNECTED';
      throw error;
    }
    const tokenResponse = await fetchWithTimeout('https://login.microsoftonline.com/consumers/oauth2/v2.0/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, grant_type: 'refresh_token', refresh_token: refreshToken, scope: 'XboxLive.signin offline_access' })
    });
    let tokenData = {};
    try { tokenData = await tokenResponse.json(); } catch (_) {}
    if (!tokenResponse.ok || !tokenData.access_token) {
      if (tokenData.error === 'invalid_grant') clearRecord();
      const error = new Error(String(tokenData.error_description || 'Microsoft oturumu yenilenemedi. Yeniden bağlanman gerekiyor.').slice(0, 260));
      error.code = 'MS_REFRESH_FAILED';
      throw error;
    }
    const nextRefreshToken = String(tokenData.refresh_token || refreshToken);
    if (tokenData.refresh_token) writeRecord({ id: record.uuid, name: record.username }, nextRefreshToken);
    cachedSession = await exchangeMicrosoftForMinecraft(tokenData.access_token);
    // A pending record can become a fully verified Minecraft Java identity once
    // the application's Minecraft Services access has been approved.
    writeRecord(cachedSession.profile, nextRefreshToken);
    return cachedSession;
  }
  async function waitForAuthorizationCode(clientId, verifier, challenge, state) {
    if (activeServer) {
      try { activeServer.close(); } catch (_) {}
      activeServer = null;
    }
    return await new Promise((resolve, reject) => {
      let settled = false;
      let timer;
      let redirectUri = '';
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const server = activeServer;
        activeServer = null;
        if (server) { try { server.close(); } catch (_) {} }
        error ? reject(error) : resolve(value);
      };
      const server = http.createServer((req, res) => {
        let incoming;
        try { incoming = new URL(req.url || '/', redirectUri || 'http://localhost/'); }
        catch (_) { res.writeHead(400); res.end('Invalid request'); return; }
        if (req.method !== 'GET' || incoming.pathname !== REDIRECT_PATH) { res.writeHead(404); res.end('Not found'); return; }
        const errorCode = incoming.searchParams.get('error');
        const errorDescription = incoming.searchParams.get('error_description');
        if (errorCode) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end('<!doctype html><meta charset="utf-8"><title>Lamanor</title><p>Microsoft girişi tamamlanmadı. Bu sekmeyi kapatıp Lamanor’a dönebilirsin.</p>');
          finish(new Error(String(errorDescription || errorCode).slice(0, 240)));
          return;
        }
        if (incoming.searchParams.get('state') !== state || !incoming.searchParams.get('code')) {
          res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end('OAuth state mismatch');
          finish(new Error('Microsoft OAuth state doğrulaması başarısız.')); return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Lamanor</title><p>Microsoft oturum izni alındı. Lamanor şimdi Xbox Live ve Minecraft Java erişimini denetliyor. Tarayıcı sekmesini kapatabilir, Launcher açıkken sonucun görünmesini bekleyebilirsin. Bu sayfa tek başına Minecraft hesabının doğrulandığı anlamına gelmez.</p>');
        finish(null, { code: incoming.searchParams.get('code'), redirectUri });
      });
      activeServer = server;
      server.on('error', error => finish(new Error(`Microsoft giriş bağlantısı başlatılamadı: ${error.message}`)));
      timer = setTimeout(() => finish(new Error('Microsoft girişi 3 dakika içinde tamamlanmadı. Tekrar dene.')), 180_000);
      // Bind only to loopback. Never listen on 0.0.0.0 / a LAN interface.
      server.listen(CALLBACK_PORT, CALLBACK_HOST, async () => {
        try {
          const address = server.address();
          if (!address || typeof address === 'string' || !address.port) throw new Error('Yerel OAuth portu alınamadı.');
          redirectUri = `http://${CALLBACK_HOST}:${address.port}`;
          const authUrl = new URL('https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize');
          authUrl.search = new URLSearchParams({
            client_id: clientId,
            response_type: 'code',
            redirect_uri: redirectUri,
            response_mode: 'query',
            scope: 'XboxLive.signin offline_access',
            code_challenge: challenge,
            code_challenge_method: 'S256',
            state,
            prompt: 'select_account'
          }).toString();
          await shell.openExternal(authUrl.toString());
        } catch (error) {
          finish(new Error(`Microsoft tarayıcı girişi başlatılamadı: ${error.message}`));
        }
      });
    });
  }
  async function login() {
    const clientId = getClientIdOrThrow();
    if (!safeStorage || !safeStorage.isEncryptionAvailable()) throw new Error('Bu Windows oturumunda güvenli token şifrelemesi kullanılamıyor. Microsoft hesabı bağlanmadı.');
    const verifier = base64Url(crypto.randomBytes(48));
    const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());
    const state = base64Url(crypto.randomBytes(24));
    const authorization = await waitForAuthorizationCode(clientId, verifier, challenge, state);
    const code = authorization.code;
    const tokenResponse = await fetchWithTimeout('https://login.microsoftonline.com/consumers/oauth2/v2.0/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, grant_type: 'authorization_code', code, redirect_uri: authorization.redirectUri, code_verifier: verifier, scope: 'XboxLive.signin offline_access' })
    });
    const tokenData = await parseJsonResponse(tokenResponse, 'Microsoft erişim jetonu');
    if (!tokenData.access_token || !tokenData.refresh_token) throw new Error('Microsoft token yanıtında gerekli erişim/yenileme jetonları bulunamadı.');
    let session;
    try {
      session = await exchangeMicrosoftForMinecraft(tokenData.access_token);
    } catch (error) {
      // Microsoft OAuth succeeded and provided a refresh token. Keep it encrypted
      // even if Minecraft Services rejects the app registration, so the user is
      // not sent through the browser sign-in loop on every skin action. The
      // record remains pending (no UUID/name) until Minecraft profile access works.
      if (error && error.code === 'MS_MINECRAFT_APP_NOT_APPROVED') {
        try { writeRecord({ id: '', name: '' }, tokenData.refresh_token); }
        catch (storageError) {
          error.message = `${error.message} Microsoft oturumu güvenli saklanamadı: ${storageError.message}`;
        }
      }
      throw error;
    }
    writeRecord(session.profile, tokenData.refresh_token);
    cachedSession = session;
    log(`Microsoft Minecraft hesabı bağlandı: ${session.profile.name} (${formatUuid(session.profile.id)})`);
    return { ok: true, account: { username: session.profile.name, uuid: formatUuid(session.profile.id) } };
  }
  function normalizePublicSkinRecord(item) {
    if (!item || typeof item !== 'object') return null;
    let url = '';
    try {
      const parsed = new URL(String(item.url || ''));
      if (parsed.protocol === 'https:' && parsed.hostname.toLowerCase() === 'textures.minecraft.net' && !parsed.username && !parsed.password && !parsed.port) url = parsed.toString();
    } catch (_) {}
    return {
      id: String(item.id || '').slice(0, 100),
      state: String(item.state || '').slice(0, 30),
      variant: String(item.variant || '').toLowerCase() === 'slim' ? 'slim' : 'classic',
      url
    };
  }

  async function readProfileForSession(session) {
    const response = await fetchWithTimeout('https://api.minecraftservices.com/minecraft/profile', {
      headers: { Authorization: `Bearer ${session.accessToken}`, Accept: 'application/json' }
    });
    if (response.status === 401) {
      cachedSession = null;
      throw new Error('Minecraft profilini okuma oturumu geçersiz (HTTP 401). Hesabı yeniden bağla.');
    }
    if (response.status === 404) throw new Error('Minecraft Java profili bulunamadı.');
    const profile = await parseJsonResponse(response, 'Minecraft Java profilini okuma');
    const uuid = formatUuid(profile.id);
    const expectedUuid = formatUuid(session.profile && session.profile.id);
    if (!uuid || uuid !== expectedUuid) throw new Error('Minecraft profil yanıtı bağlı UUID ile eşleşmiyor. Hesap değişmiş olabilir.');
    const username = String(profile.name || '').trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) throw new Error('Minecraft profil yanıtındaki oyuncu adı geçersiz.');
    const skins = Array.isArray(profile.skins) ? profile.skins.map(normalizePublicSkinRecord).filter(Boolean).slice(0, 20) : [];
    const activeSkin = skins.find(item => String(item.state).toUpperCase() === 'ACTIVE') || null;
    return { id: uuid, name: username, skins, activeSkin };
  }

  async function getProfile() {
    const session = await refreshMinecraftSession();
    const profile = await readProfileForSession(session);
    cachedSession = { ...session, profile: { ...session.profile, id: profile.id, name: profile.name, skins: profile.skins } };
    return {
      ok: true,
      account: { username: profile.name, uuid: profile.id },
      skins: profile.skins,
      activeSkin: profile.activeSkin,
      lastAppliedSkin: status().lastAppliedSkin
    };
  }

  async function applySkin(png, variant, skinName = '') {
    validateSkinPng(png);
    const expectedVariant = variant === 'slim' ? 'slim' : 'classic';
    const session = await refreshMinecraftSession();
    const form = new FormData();
    form.set('variant', expectedVariant);
    form.set('file', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'lamanor-skin.png');
    const response = await fetchWithTimeout('https://api.minecraftservices.com/minecraft/profile/skins', {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.accessToken}` },
      body: form
    });
    if (!response.ok) {
      if (response.status === 403) throw new Error('Minecraft Services skin yüklemeyi reddetti (HTTP 403). Lamanor Client ID / servis erişimi yapılandırmasını kontrol et. Skin değiştirilmedi.');
      if (response.status === 401) { cachedSession = null; throw new Error('Minecraft oturumu geçersiz veya süresi dolmuş (HTTP 401). Hesabı yeniden bağla.'); }
      if (response.status === 429) throw new Error('Minecraft Services geçici istek sınırına ulaştı (HTTP 429). Bir süre sonra tekrar dene.');
      throw new Error(`Minecraft hesabına skin yüklenemedi (HTTP ${response.status}).`);
    }

    // Upload success is not enough. Read the authoritative account profile
    // again and verify UUID, ACTIVE state, model, and a valid Mojang texture URL.
    const profile = await readProfileForSession(session);
    const active = profile.activeSkin;
    if (!active || active.variant !== expectedVariant || !active.url || !active.id) {
      throw new Error('Skin yükleme isteği kabul edildi ancak Minecraft hesabındaki aktif skin, beklenen model ve doku URL’siyle doğrulanamadı.');
    }
    const appliedAt = new Date().toISOString();
    const previousRecord = readRecord();
    const refreshToken = decryptRefreshToken(previousRecord);
    if (refreshToken) {
      writeRecord(profile, refreshToken, { lastAppliedSkin: { name: String(skinName || 'Lamanor Görünümü').slice(0, 80), variant: expectedVariant, skinId: active.id, appliedAt } });
    }
    cachedSession = { ...session, profile: { ...session.profile, id: profile.id, name: profile.name, skins: profile.skins } };
    return {
      ok: true,
      account: { username: profile.name, uuid: profile.id },
      activeSkin: active,
      variant: active.variant,
      appliedAt,
      skinId: active.id,
      message: 'Görünüm Minecraft hesabına yüklendi ve Minecraft profilinden yeniden okunarak doğrulandı.'
    };
  }
  function status() {
    const record = readRecord();
    const tokenReadable = !!decryptRefreshToken(record);
    return {
      ok: true,
      connected: tokenReadable,
      minecraftVerified: tokenReadable && !!formatUuid(record.uuid) && /^[A-Za-z0-9_]{3,16}$/.test(String(record.username || '')),
      pendingMinecraftVerification: tokenReadable && !(!!formatUuid(record.uuid) && /^[A-Za-z0-9_]{3,16}$/.test(String(record.username || ''))),
      username: tokenReadable ? String(record.username || '') : '',
      uuid: tokenReadable ? formatUuid(record.uuid) : '',
      configured: CLIENT_ID_RE.test(String(typeof getClientId === 'function' ? getClientId() : '').trim()),
      secureStorageAvailable: !!(safeStorage && safeStorage.isEncryptionAvailable()),
      lastAppliedSkin: tokenReadable && record.lastAppliedSkin && typeof record.lastAppliedSkin === 'object' ? {
        name: String(record.lastAppliedSkin.name || '').slice(0, 80),
        variant: record.lastAppliedSkin.variant === 'slim' ? 'slim' : 'classic',
        appliedAt: String(record.lastAppliedSkin.appliedAt || '').slice(0, 40)
      } : null
    };
  }
  function logout() { clearRecord(); return { ok: true }; }

  return { login, applySkin, getProfile, status, logout, refreshMinecraftSession };
}

module.exports = { createMinecraftAccountManager, validateSkinPng, formatUuid, REDIRECT_URI, CALLBACK_PORT, CALLBACK_HOST };
