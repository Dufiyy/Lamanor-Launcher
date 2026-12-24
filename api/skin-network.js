'use strict';

const {
  normalizeUuid,
  normalizeUsername,
  decodeSkinBase64,
  validateMinecraftSkinPng,
  isMinecraftTextureUrl,
  extractSignedSessionTexture,
  safeSkinName
} = require('../vercel-skin-network/lib/core');

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const PRIVATE_CACHE = 'no-store';
const PUBLIC_CACHE = 'public, max-age=5, stale-while-revalidate=5';

function send(res, status, payload, headers = {}) {
  res.statusCode = status;
  for (const [key, value] of Object.entries({ ...JSON_HEADERS, ...headers })) res.setHeader(key, value);
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch (_) { return {}; }
  }
  return {};
}

function requireEnvironment() {
  const supabaseUrl = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const anonKey = String(process.env.SUPABASE_ANON_KEY || '');
  const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '');
  if (!/^https:\/\/[A-Za-z0-9.-]+$/.test(supabaseUrl) || !anonKey || !serviceKey) {
    const error = new Error('Lamanor Skin Network sunucu yapılandırması tamamlanmamış. SUPABASE_URL, SUPABASE_ANON_KEY ve SUPABASE_SERVICE_ROLE_KEY gerekli.');
    error.status = 503;
    throw error;
  }
  return { supabaseUrl, anonKey, serviceKey };
}

async function fetchJson(url, init = {}, timeoutMs = 15_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('İstek zaman aşımına uğradı.')), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch (_) { data = { message: text.slice(0, 300) }; }
    return { response, data };
  } finally {
    clearTimeout(timer);
  }
}

async function supabaseAuth(env, path, body, accessToken = '') {
  const headers = { apikey: env.anonKey, 'Content-Type': 'application/json', Accept: 'application/json' };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  const { response, data } = await fetchJson(`${env.supabaseUrl}/auth/v1/${path}`, { method: 'POST', headers, body: JSON.stringify(body || {}) });
  if (!response.ok) {
    const rawMessage = String(data.msg || data.message || data.error_description || data.error || 'Lamanor hesap işlemi başarısız.').slice(0, 240);
    const normalizedMessage = /email not confirmed|email_not_confirmed|not confirmed/i.test(rawMessage)
      ? 'E-posta adresin henüz doğrulanmadı. Gelen Lamanor doğrulama bağlantısını aç veya doğrulama e-postasını yeniden gönder.'
      : rawMessage;
    const error = new Error(normalizedMessage);
    error.status = response.status;
    error.code = /email not confirmed|email_not_confirmed|not confirmed/i.test(rawMessage) ? 'AUTH_EMAIL_NOT_CONFIRMED' : String(data.code || data.error_code || '');
    throw error;
  }
  return data;
}


function getAuthEmailRedirectUrl() {
  const configured = String(process.env.LAMANOR_PUBLIC_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL || '').trim();
  if (!configured) {
    const error = new Error('E-posta doğrulama adresi yapılandırılmamış. Vercel Environment Variables bölümüne LAMANOR_PUBLIC_URL=https://<vercel-domain> ekle ve yeniden deploy et.');
    error.status = 503;
    error.code = 'LAMANOR_EMAIL_REDIRECT_NOT_CONFIGURED';
    throw error;
  }
  let url;
  try { url = new URL(/^https:\/\//i.test(configured) ? configured : `https://${configured}`); }
  catch (_) { throw new Error('LAMANOR_PUBLIC_URL geçerli bir HTTPS adresi değil.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || (url.pathname && url.pathname !== '/')) {
    throw new Error('LAMANOR_PUBLIC_URL yalnızca HTTPS kök adresi olmalı; path, query veya kullanıcı bilgisi içeremez.');
  }
  return `${url.origin}/verify-email.html`;
}

function makeClientSession(data, fallbackEmail = '', fallbackDisplayName = '', fallbackRefreshToken = '') {
  const accessToken = String(data?.access_token || data?.accessToken || '').trim();
  const refreshToken = String(data?.refresh_token || data?.refreshToken || fallbackRefreshToken || '').trim();
  if (!accessToken && !refreshToken) return null;
  if (accessToken.length < 16 || accessToken.length > 8192 || refreshToken.length < 16 || refreshToken.length > 8192) {
    const error = new Error(`Supabase Auth eksik oturum döndürdü (access_token: ${accessToken ? 'var' : 'yok'}, refresh_token: ${refreshToken ? 'var' : 'yok'}). E-posta doğrulaması açıksa kayıt yanıtında oturum dönmemesi normaldir; kullanıcı e-postasını doğruladıktan sonra giriş yapmalıdır.`);
    error.status = 502;
    error.code = 'AUTH_SESSION_INCOMPLETE';
    throw error;
  }
  const user = data?.user || {};
  const metadata = user.user_metadata || user.userMetadata || {};
  return {
    accessToken,
    refreshToken,
    expiresIn: Number(data?.expires_in || data?.expiresIn) || 3600,
    user: {
      id: String(user.id || '').slice(0, 64),
      email: String(user.email || fallbackEmail).slice(0, 254),
      displayName: String(metadata.display_name || metadata.full_name || fallbackDisplayName).slice(0, 40)
    }
  };
}

async function verifyLamanorUser(env, accessToken) {
  const token = String(accessToken || '').trim();
  if (!token || token.length < 40 || token.length > 8192) {
    const error = new Error('Lamanor hesabı oturumu gerekli.'); error.status = 401; throw error;
  }
  const { response, data } = await fetchJson(`${env.supabaseUrl}/auth/v1/user`, {
    headers: { apikey: env.anonKey, Authorization: `Bearer ${token}`, Accept: 'application/json' }
  });
  if (!response.ok || !data.id) {
    const error = new Error('Lamanor hesabı oturumu geçersiz veya süresi dolmuş.'); error.status = 401; throw error;
  }
  return { id: String(data.id), email: String(data.email || ''), displayName: String(data.user_metadata?.display_name || '') };
}

async function dbRequest(env, path, init = {}) {
  const headers = {
    apikey: env.serviceKey,
    Authorization: `Bearer ${env.serviceKey}`,
    Accept: 'application/json',
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    ...(init.headers || {})
  };
  const { response, data } = await fetchJson(`${env.supabaseUrl}/rest/v1/${path}`, { ...init, headers });
  if (!response.ok) {
    const error = new Error(String(data.message || data.hint || data.details || data.error || `Veritabanı isteği başarısız (HTTP ${response.status}).`).slice(0, 300));
    error.status = response.status;
    throw error;
  }
  return data;
}

function storagePublicUrl(env, objectPath) {
  const parts = String(objectPath || '').split('/');
  if (!parts.length || parts.some(part => !/^[A-Za-z0-9_.-]{1,180}$/.test(part) || part === '.' || part === '..')) {
    throw new Error('Skin depolama yolu geçersiz.');
  }
  const safePath = parts.map(encodeURIComponent).join('/');
  return `${env.supabaseUrl}/storage/v1/object/public/lamanor-skins/${safePath}`;
}

async function storageUpload(env, objectPath, buffer, sha256) {
  const safePath = objectPath.split('/').map(encodeURIComponent).join('/');
  const { response, data } = await fetchJson(`${env.supabaseUrl}/storage/v1/object/lamanor-skins/${safePath}`, {
    method: 'POST',
    headers: {
      apikey: env.serviceKey,
      Authorization: `Bearer ${env.serviceKey}`,
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'x-upsert': 'true',
      'x-skin-sha256': sha256
    },
    body: buffer
  }, 20_000);
  if (!response.ok) {
    const error = new Error(String(data.message || data.error || `Skin depolamaya yazılamadı (HTTP ${response.status}).`).slice(0, 240));
    error.status = response.status;
    throw error;
  }
  return `${env.supabaseUrl}/storage/v1/object/public/lamanor-skins/${safePath}`;
}

async function fetchCanonicalSkinPng(textureUrl) {
  const target = String(textureUrl || '').trim();
  if (!isMinecraftTextureUrl(target)) throw new Error('Minecraft skin texture adresi güvenli değil.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Minecraft skin dokusu indirme zaman aşımına uğradı.')), 15_000);
  try {
    const response = await fetch(target, {
      method: 'GET',
      redirect: 'error',
      signal: controller.signal,
      headers: { Accept: 'image/png', 'User-Agent': 'Lamanor-Skin-Network/1.0' }
    });
    if (!response.ok) {
      const error = new Error(`Minecraft skin dokusu indirilemedi (HTTP ${response.status}).`);
      error.status = response.status === 429 ? 429 : 502;
      throw error;
    }
    const contentLength = Number(response.headers.get('content-length') || 0);
    if (contentLength > 512 * 1024) throw new Error('Minecraft CDN skin dosyası 512 KB sınırını aşıyor.');
    const bytes = Buffer.from(await response.arrayBuffer());
    const canonical = validateMinecraftSkinPng(bytes);
    if (canonical.bytes > 512 * 1024) throw new Error('Minecraft CDN skin dosyası 512 KB sınırını aşıyor.');
    return canonical;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSignedSessionTexture(uuidValue, expectedTextureUrl) {
  const uuid = normalizeUuid(uuidValue);
  const expectedUrl = String(expectedTextureUrl || '').trim();
  if (!uuid || !isMinecraftTextureUrl(expectedUrl)) return null;
  const { response, data } = await fetchJson(
    `https://sessionserver.mojang.com/session/minecraft/profile/${encodeURIComponent(uuid.replace(/-/g, ''))}?unsigned=false`,
    { headers: { Accept: 'application/json', 'Cache-Control': 'no-cache', 'User-Agent': 'Lamanor-Skin-Network/1.0 (+https://lamanor.net)' } },
    15_000
  );
  if (response.status === 404 || response.status === 204) return null;
  if (!response.ok) {
    const error = new Error(`Minecraft Session Server imzalı profil döndürmedi (HTTP ${response.status}).`);
    error.status = response.status === 429 ? 429 : 502;
    error.retryAfter = Number(response.headers.get('retry-after')) || 0;
    throw error;
  }
  return extractSignedSessionTexture(data, expectedUrl, uuid);
}

async function setSkinActive(env, row) {
  if (!row || !row.id || !row.owner_id) throw new Error('Etkinleştirilecek skin kaydı eksik.');
  await dbRequest(env, 'rpc/activate_lamanor_skin', {
    method: 'POST',
    body: JSON.stringify({ p_skin_id: row.id, p_owner_id: row.owner_id })
  });
}

async function handle(req, res) {
  const method = String(req.method || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    res.statusCode = 204;
    for (const [key, value] of Object.entries(JSON_HEADERS)) res.setHeader(key, value);
    res.setHeader('Cache-Control', 'no-store');
    return res.end();
  }
  const env = requireEnvironment();
  const body = readBody(req);
  const action = String(body.action || req.query?.action || '').trim().toLowerCase();
  if (!action) return send(res, 400, { ok: false, error: 'action gerekli.' });

  if (action === 'auth.signup' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const displayName = String(body.displayName || '').trim().slice(0, 40);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return send(res, 400, { ok: false, error: 'Geçerli bir e-posta adresi gir.' });
    if (password.length < 10 || password.length > 128) return send(res, 400, { ok: false, error: 'Parola 10–128 karakter arasında olmalı.' });
    const confirmationRedirect = getAuthEmailRedirectUrl();
    const redirectQuery = `?redirect_to=${encodeURIComponent(confirmationRedirect)}`;
    const data = await supabaseAuth(env, `signup${redirectQuery}`, { email, password, data: { display_name: displayName } });
    const session = makeClientSession(data, email, displayName);
    return send(res, 201, {
      ok: true,
      needsEmailVerification: !session,
      session,
      user: { id: String(data.user?.id || ''), email: String(data.user?.email || email), displayName },
      confirmationRedirect
    }, { 'Cache-Control': PRIVATE_CACHE });
  }

  if (action === 'auth.resend' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return send(res, 400, { ok: false, error: 'Doğrulama e-postası için geçerli bir adres gir.' });
    const confirmationRedirect = getAuthEmailRedirectUrl();
    const redirectQuery = `?redirect_to=${encodeURIComponent(confirmationRedirect)}`;
    await supabaseAuth(env, `resend${redirectQuery}`, { type: 'signup', email });
    return send(res, 200, { ok: true, message: 'Doğrulama e-postası yeniden gönderildi.', confirmationRedirect }, { 'Cache-Control': PRIVATE_CACHE });
  }

  if (action === 'auth.login' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!email || !password) return send(res, 400, { ok: false, error: 'E-posta ve parola gerekli.' });
    const data = await supabaseAuth(env, 'token?grant_type=password', { email, password });
    const session = makeClientSession(data, email, data.user?.user_metadata?.display_name || '');
    if (!session) {
      const error = new Error('Supabase giriş yanıtında erişim ve yenileme oturumu bulunamadı. E-posta doğrulanmamış olabilir; gelen doğrulama bağlantısını açıp tekrar dene.');
      error.status = 502;
      error.code = 'AUTH_LOGIN_SESSION_MISSING';
      throw error;
    }
    return send(res, 200, { ok: true, session }, { 'Cache-Control': PRIVATE_CACHE });
  }

  if (action === 'auth.refresh' && method === 'POST') {
    const refreshToken = String(body.refreshToken || '');
    if (!refreshToken || refreshToken.length > 8192) return send(res, 400, { ok: false, error: 'Yenileme oturumu geçersiz.' });
    const data = await supabaseAuth(env, 'token?grant_type=refresh_token', { refresh_token: refreshToken });
    const session = makeClientSession(data, data.user?.email || '', data.user?.user_metadata?.display_name || '', refreshToken);
    if (!session) {
      const error = new Error('Supabase oturum yenileme yanıtında geçerli jeton bulunamadı. Lamanor hesabına yeniden giriş yap.');
      error.status = 401;
      error.code = 'AUTH_REFRESH_SESSION_MISSING';
      throw error;
    }
    return send(res, 200, { ok: true, session }, { 'Cache-Control': PRIVATE_CACHE });
  }

  if (action === 'auth.logout' && method === 'POST') {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (token) {
      try { await fetchJson(`${env.supabaseUrl}/auth/v1/logout`, { method: 'POST', headers: { apikey: env.anonKey, Authorization: `Bearer ${token}` } }); } catch (_) {}
    }
    return send(res, 200, { ok: true });
  }

  if (action === 'skin.resolve' && method === 'GET') {
    // Public bridge resolution is UUID-only. Usernames are mutable and cannot
    // prove identity; accepting them here could bind the wrong skin after a
    // name change or on a server with offline-mode identity spoofing.
    const uuid = normalizeUuid(req.query?.uuid || '');
    if (!uuid) return send(res, 400, { ok: false, found: false, error: 'Geçerli Minecraft Java UUID gerekli.' }, { 'Cache-Control': PUBLIC_CACHE });
    const accounts = await dbRequest(env, `minecraft_accounts?minecraft_uuid=eq.${encodeURIComponent(uuid)}&select=id,minecraft_uuid,username,username_norm&limit=1`);
    if (!accounts.length) return send(res, 200, { ok: true, found: false, source: 'mojang-fallback' }, { 'Cache-Control': PUBLIC_CACHE });
    const account = accounts[0];
    const skins = await dbRequest(env, `skin_profiles?minecraft_account_id=eq.${encodeURIComponent(account.id)}&is_active=eq.true&status=eq.ready&select=id,display_name,model,skin_hash,texture_value,texture_signature,updated_at&limit=1`);
    if (!skins.length) return send(res, 200, { ok: true, found: false, source: 'mojang-fallback', minecraft: { uuid: account.minecraft_uuid, username: account.username } }, { 'Cache-Control': PUBLIC_CACHE });
    const skin = skins[0];
    return send(res, 200, {
      ok: true,
      found: true,
      version: `${String(skin.skin_hash || skin.id)}:${String(skin.model || 'classic')}`,
      minecraft: { uuid: account.minecraft_uuid, username: account.username },
      skin: {
        id: skin.id,
        name: skin.display_name,
        model: skin.model,
        sha256: skin.skin_hash,
        textureValue: skin.texture_value,
        textureSignature: skin.texture_signature,
        updatedAt: skin.updated_at
      }
    }, { 'Cache-Control': PUBLIC_CACHE });
  }

  const accessToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const user = await verifyLamanorUser(env, accessToken);

  if (action === 'account.me' && method === 'GET') {
    const accounts = await dbRequest(env, `minecraft_accounts?owner_id=eq.${encodeURIComponent(user.id)}&select=id,minecraft_uuid,username,verified_at,created_at&order=created_at.desc`);
    const skins = await dbRequest(env, `skin_profiles?owner_id=eq.${encodeURIComponent(user.id)}&select=id,minecraft_uuid,username,display_name,model,skin_hash,status,is_active,storage_path,updated_at&order=updated_at.desc&limit=100`);
    const skinsWithAssets = skins.map(row => ({
      id: row.id,
      minecraft_uuid: row.minecraft_uuid,
      username: row.username,
      display_name: row.display_name,
      model: row.model,
      skin_hash: row.skin_hash,
      status: row.status,
      is_active: row.is_active === true,
      updated_at: row.updated_at,
      image_url: row.status === 'ready' && row.storage_path ? storagePublicUrl(env, row.storage_path) : ''
    }));
    return send(res, 200, { ok: true, account: user, minecraftAccounts: accounts, skins: skinsWithAssets });
  }

  if (action === 'minecraft.link' && method === 'POST') {
    const minecraftAccessToken = String(body.minecraftAccessToken || '');
    if (minecraftAccessToken.length < 40 || minecraftAccessToken.length > 8192) return send(res, 400, { ok: false, error: 'Minecraft oturumu geçersiz.' });
    const { response, data } = await fetchJson('https://api.minecraftservices.com/minecraft/profile', {
      headers: { Authorization: `Bearer ${minecraftAccessToken}`, Accept: 'application/json' }
    }, 15_000);
    if (!response.ok) return send(res, response.status === 401 ? 401 : 502, { ok: false, error: 'Minecraft hesabı doğrulanamadı. Launcher oturumunu yenileyip tekrar dene.' });
    const uuid = normalizeUuid(data.id);
    const username = normalizeUsername(data.name);
    if (!uuid || !username) return send(res, 400, { ok: false, error: 'Minecraft profili geçerli UUID veya oyuncu adı döndürmedi.' });
    // Ownership is enforced atomically in PostgreSQL. A client-side preflight
    // SELECT followed by an UPSERT would allow two Lamanor accounts racing to
    // claim the same verified Minecraft UUID.
    let linkedRows;
    try {
      linkedRows = await dbRequest(env, 'rpc/link_lamanor_minecraft_account', {
        method: 'POST',
        body: JSON.stringify({ p_owner_id: user.id, p_minecraft_uuid: uuid, p_username: username })
      });
    } catch (error) {
      if (error.status === 409 || /already linked|another Lamanor account|başka bir Lamanor/i.test(error.message)) {
        return send(res, 409, { ok: false, error: 'Bu Minecraft hesabı başka bir Lamanor hesabına bağlı. Hesap sahipliği doğrulanmadan taşınamaz.' });
      }
      throw error;
    }
    const linked = Array.isArray(linkedRows) ? linkedRows[0] : null;
    return send(res, 200, { ok: true, linked: true, minecraftAccount: linked ? { id: linked.id, uuid, username } : { uuid, username } });
  }

  if (action === 'skin.publish' && method === 'POST') {
    const uuid = normalizeUuid(body.minecraftUuid);
    const username = normalizeUsername(body.username);
    if (!uuid || !username) return send(res, 400, { ok: false, error: 'Skin yayınlamak için bağlı Minecraft UUID ve adı gerekli.' });
    const owned = await dbRequest(env, `minecraft_accounts?owner_id=eq.${encodeURIComponent(user.id)}&minecraft_uuid=eq.${encodeURIComponent(uuid)}&select=id,username&limit=1`);
    if (!owned.length || String(owned[0].username).toLowerCase() !== username.toLowerCase()) return send(res, 403, { ok: false, error: 'Bu Minecraft profili Lamanor hesabına bağlı değil. Önce Minecraft hesabını bağla.' });
    const minecraftAccessToken = String(body.minecraftAccessToken || '');
    if (minecraftAccessToken.length < 40 || minecraftAccessToken.length > 8192) return send(res, 400, { ok: false, error: 'Minecraft hesabı doğrulama oturumu eksik. Hesabı yeniden bağla.' });
    const { response: minecraftResponse, data: minecraftProfile } = await fetchJson('https://api.minecraftservices.com/minecraft/profile', {
      headers: { Authorization: `Bearer ${minecraftAccessToken}`, Accept: 'application/json' }
    }, 15_000);
    if (!minecraftResponse.ok) return send(res, minecraftResponse.status === 401 ? 401 : 502, { ok: false, error: 'Minecraft hesabının aktif skin profili doğrulanamadı. Oturumu yenileyip tekrar dene.' });
    const verifiedUuid = normalizeUuid(minecraftProfile.id);
    const verifiedUsername = normalizeUsername(minecraftProfile.name);
    const activeSkin = Array.isArray(minecraftProfile.skins) ? minecraftProfile.skins.find(item => String(item.state || '').toUpperCase() === 'ACTIVE') : null;
    const verifiedTextureUrl = String(activeSkin?.url || '').trim();
    const verifiedModel = String(activeSkin?.variant || '').toLowerCase() === 'slim' ? 'slim' : 'classic';
    const expectedTextureUrl = String(body.expectedTextureUrl || '').trim();
    const model = body.model === 'slim' ? 'slim' : 'classic';
    if (verifiedUuid !== uuid || verifiedUsername.toLowerCase() !== username.toLowerCase() || !isMinecraftTextureUrl(expectedTextureUrl) || verifiedTextureUrl !== expectedTextureUrl || verifiedModel !== model) {
      return send(res, 409, { ok: false, error: 'Seçilen skin Minecraft hesabının aktif profiliyle eşleşmiyor. Görünümü yeniden yükleyip tekrar dene.' });
    }
    // Store the exact canonical PNG served by the verified Minecraft texture
    // URL, rather than trusting a client-supplied image that could differ from
    // the active official profile. This keeps the cloud preview byte-for-byte
    // aligned with the signed in-game texture.
    decodeSkinBase64(body.base64); // Validate the submitted 64x64 PNG before any network/storage work.
    const skin = await fetchCanonicalSkinPng(expectedTextureUrl);
    const displayName = safeSkinName(body.name);
    const existing = await dbRequest(env, `skin_profiles?minecraft_account_id=eq.${encodeURIComponent(owned[0].id)}&skin_hash=eq.${encodeURIComponent(skin.sha256)}&model=eq.${encodeURIComponent(model)}&status=eq.ready&select=id,texture_value,texture_signature,model,expected_texture_url&limit=1`);
    if (existing.length && existing[0].texture_value && existing[0].texture_signature && existing[0].expected_texture_url === expectedTextureUrl) {
      await setSkinActive(env, { id: existing[0].id, owner_id: user.id });
      return send(res, 200, { ok: true, status: 'ready', active: true, reused: true, skinId: existing[0].id, minecraftUuid: uuid, username, sha256: skin.sha256 });
    }
    const pending = await dbRequest(env, `skin_profiles?minecraft_account_id=eq.${encodeURIComponent(owned[0].id)}&skin_hash=eq.${encodeURIComponent(skin.sha256)}&model=eq.${encodeURIComponent(model)}&expected_texture_url=eq.${encodeURIComponent(expectedTextureUrl)}&status=eq.processing&select=id&limit=1`);
    if (pending.length) return send(res, 202, { ok: true, status: 'processing', reused: true, skinId: pending[0].id, minecraftUuid: uuid, username, sha256: skin.sha256, retryAfterMs: 1800, signingSource: 'minecraft-sessionserver' });
    const recent = await dbRequest(env, `skin_profiles?minecraft_account_id=eq.${encodeURIComponent(owned[0].id)}&select=id,created_at&order=created_at.desc&limit=1`);
    if (recent.length && Date.now() - new Date(recent[0].created_at).getTime() < 12000) {
      return send(res, 429, { ok: false, error: 'Görünüm yayınlama sıklığı sınırlandı. Birkaç saniye sonra tekrar dene.' }, { 'Cache-Control': PRIVATE_CACHE, 'Retry-After': '12' });
    }
    const history = await dbRequest(env, `skin_profiles?minecraft_account_id=eq.${encodeURIComponent(owned[0].id)}&select=id&limit=100`);
    if (history.length >= 100) return send(res, 429, { ok: false, error: 'Bu Minecraft hesabı için en fazla 100 görünüm geçmişi saklanabilir.' }, { 'Cache-Control': PRIVATE_CACHE });
    const objectPath = `${user.id}/${uuid}/${skin.sha256}.png`;
    await storageUpload(env, objectPath, skin.buffer, skin.sha256);
    // The launcher has just uploaded this skin to the verified Minecraft Java
    // account. The official Session Server will expose the signed textures
    // property for that UUID; the API waits until its URL matches exactly.
    const inserted = await dbRequest(env, 'skin_profiles', {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        owner_id: user.id,
        minecraft_account_id: owned[0].id,
        minecraft_uuid: uuid,
        username,
        display_name: displayName,
        model,
        skin_hash: skin.sha256,
        storage_path: objectPath,
        expected_texture_url: expectedTextureUrl,
        texture_value: null,
        texture_signature: null,
        status: 'processing',
        is_active: false
      })
    });
    const row = Array.isArray(inserted) ? inserted[0] : null;
    return send(res, 202, { ok: true, status: 'processing', skinId: row?.id || '', minecraftUuid: uuid, username, sha256: skin.sha256, retryAfterMs: 1800, signingSource: 'minecraft-sessionserver' });
  }

  if (action === 'skin.status' && method === 'GET') {
    const skinId = String(req.query?.skinId || body.skinId || '');
    if (!/^[0-9a-f-]{36}$/i.test(skinId)) return send(res, 400, { ok: false, error: 'Skin işi kimliği geçersiz.' });
    const rows = await dbRequest(env, `skin_profiles?id=eq.${encodeURIComponent(skinId)}&owner_id=eq.${encodeURIComponent(user.id)}&select=id,owner_id,minecraft_account_id,minecraft_uuid,status,is_active,expected_texture_url,texture_value,texture_signature,display_name,skin_hash,model,created_at&limit=1`);
    if (!rows.length) return send(res, 404, { ok: false, error: 'Skin işi bulunamadı.' });
    const row = rows[0];
    if (row.status === 'processing') {
      const signed = await fetchSignedSessionTexture(row.minecraft_uuid, row.expected_texture_url);
      if (signed && signed.model === (row.model === 'slim' ? 'slim' : 'classic')) {
        await dbRequest(env, `skin_profiles?id=eq.${encodeURIComponent(row.id)}&owner_id=eq.${encodeURIComponent(user.id)}`, {
          method: 'PATCH', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ texture_value: signed.value, texture_signature: signed.signature, status: 'ready', model: signed.model, updated_at: new Date().toISOString() })
        });
        await setSkinActive(env, row);
        return send(res, 200, { ok: true, status: 'ready', skinId, name: row.display_name, sha256: row.skin_hash, active: true, signingSource: 'minecraft-sessionserver' });
      }
      if (signed && signed.model !== (row.model === 'slim' ? 'slim' : 'classic')) {
        const reason = 'Minecraft Session Server skin modeli seçilen Classic/Slim modeliyle eşleşmiyor.';
        await dbRequest(env, `skin_profiles?id=eq.${encodeURIComponent(row.id)}&owner_id=eq.${encodeURIComponent(user.id)}`, {
          method: 'PATCH', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ status: 'failed', failure_reason: reason, updated_at: new Date().toISOString() })
        });
        return send(res, 200, { ok: true, status: 'failed', skinId, error: reason });
      }
      const createdAt = Date.parse(row.created_at || '');
      if (Number.isFinite(createdAt) && Date.now() - createdAt > 180_000) {
        const reason = 'Minecraft Session Server yeni skin imzasını 3 dakika içinde yayınlamadı. Görünümü Minecraft hesabında tekrar uygula.';
        await dbRequest(env, `skin_profiles?id=eq.${encodeURIComponent(row.id)}&owner_id=eq.${encodeURIComponent(user.id)}`, {
          method: 'PATCH', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ status: 'failed', failure_reason: reason, updated_at: new Date().toISOString() })
        });
        return send(res, 200, { ok: true, status: 'failed', skinId, error: reason });
      }
      return send(res, 200, { ok: true, status: 'processing', skinId, active: false, retryAfterMs: 1800, signingSource: 'minecraft-sessionserver' });
    }
    return send(res, 200, { ok: true, status: row.status, skinId, active: row.status === 'ready' && row.is_active === true });
  }

  if (action === 'skin.list' && method === 'GET') {
    const rows = await dbRequest(env, `skin_profiles?owner_id=eq.${encodeURIComponent(user.id)}&select=id,minecraft_uuid,username,display_name,model,skin_hash,status,is_active,updated_at&order=updated_at.desc&limit=100`);
    return send(res, 200, { ok: true, skins: rows });
  }

  return send(res, 404, { ok: false, error: 'Bilinmeyen Skin Network işlemi.' }, { 'Cache-Control': PRIVATE_CACHE });
}

module.exports = async function handler(req, res) {
  try {
    if (req.method === 'GET' && !req.query?.action) {
      let emailConfirmationConfigured = false;
      try { getAuthEmailRedirectUrl(); emailConfirmationConfigured = true; } catch (_) {}
      return send(res, 200, { ok: true, service: 'Lamanor Skin Network', version: 2, emailConfirmationConfigured });
    }
    await handle(req, res);
  } catch (error) {
    const status = Number(error.status) >= 400 && Number(error.status) <= 599 ? Number(error.status) : 500;
    if (status >= 500) console.error('[Lamanor Skin Network]', error.message);
    send(res, status, { ok: false, error: String(error.message || 'Sunucu hatası').slice(0, 280), ...(error.code ? { code: String(error.code).slice(0, 80) } : {}) }, { 'Cache-Control': PRIVATE_CACHE });
  }
};
