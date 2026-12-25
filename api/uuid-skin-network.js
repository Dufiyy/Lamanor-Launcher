'use strict';

// Account-free public Skin Network API.
// This endpoint intentionally has no Supabase Auth, email/password, Lamanor user
// session, OAuth, or user Bearer-token code. Identity is a one-time device token
// paired to a UUID by the trusted online-mode Paper bridge.

const crypto = require('node:crypto');
const { describeError } = require('../src/error-message');
const {
  normalizeUuid,
  normalizeUsername,
  decodeSkinBase64,
  safeSkinName,
  generateMinecraftLinkCode,
  normalizeMinecraftLinkCode,
  hashMinecraftLinkCode,
  extractMineSkinTexture,
  normalizeGuestDeviceToken,
  hashGuestDeviceToken
} = require('../vercel-skin-network/lib/core');

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, X-Lamanor-Bridge-Key, X-Lamanor-Device-Token',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
};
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

function getEnvironment() {
  const supabaseUrl = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '');
  if (!/^https:\/\/[A-Za-z0-9.-]+$/.test(supabaseUrl) || !serviceKey) {
    const error = new Error('Skin Network sunucu yapılandırması eksik. Vercel ortamında SUPABASE_URL ve SUPABASE_SERVICE_ROLE_KEY tanımlanmalı.');
    error.status = 503;
    error.code = 'UUID_SKIN_NETWORK_NOT_CONFIGURED';
    error.stage = 'configuration';
    throw error;
  }
  return { supabaseUrl, serviceKey };
}

async function fetchJson(url, init = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Skin Network isteği zaman aşımına uğradı.')), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch (_) { data = { message: text.slice(0, 300) }; }
    return { response, data };
  } finally { clearTimeout(timer); }
}

async function dbRequest(env, resource, init = {}) {
  const headers = {
    apikey: env.serviceKey,
    Authorization: `Bearer ${env.serviceKey}`,
    Accept: 'application/json',
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    ...(init.headers || {})
  };
  const { response, data } = await fetchJson(`${env.supabaseUrl}/rest/v1/${resource}`, { ...init, headers });
  if (!response.ok) {
    const error = new Error(describeError(data, `Veritabanı isteği başarısız (HTTP ${response.status}).`));
    error.status = response.status;
    error.code = String(data.code || data.error?.code || 'SUPABASE_REST_ERROR');
    error.upstreamCode = String(data.code || data.error?.code || '');
    error.stage = 'database';
    throw error;
  }
  return data;
}

function storagePublicUrl(env, objectPath) {
  const parts = String(objectPath || '').split('/');
  if (!parts.length || parts.some(part => !/^[A-Za-z0-9_.-]{1,180}$/.test(part) || part === '.' || part === '..')) return '';
  return `${env.supabaseUrl}/storage/v1/object/public/lamanor-skins/${parts.map(encodeURIComponent).join('/')}`;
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
  }, 20000);
  if (!response.ok) {
    const error = new Error(describeError(data, `Skin dosyası depolamaya yazılamadı (HTTP ${response.status}).`));
    error.status = response.status;
    error.code = 'SKIN_STORAGE_UPLOAD_FAILED';
    error.upstreamCode = String(data.statusCode || data.code || data.error?.code || '');
    error.stage = 'storage-upload';
    throw error;
  }
  return storagePublicUrl(env, objectPath);
}

async function setGuestSkinActive(env, row) {
  if (!row || !row.id || !row.minecraft_uuid) throw new Error('Etkinleştirilecek UUID skin kaydı eksik.');
  await dbRequest(env, 'rpc/activate_guest_lamanor_skin', {
    method: 'POST',
    body: JSON.stringify({ p_skin_id: row.id, p_minecraft_uuid: row.minecraft_uuid })
  });
}

function readGuestDeviceToken(req) {
  const raw = req.headers?.['x-lamanor-device-token'] || req.headers?.['X-Lamanor-Device-Token'] || '';
  return normalizeGuestDeviceToken(raw);
}

async function verifyGuestDevice(env, req) {
  const token = readGuestDeviceToken(req);
  if (!token) {
    const error = new Error('Bu bilgisayarın UUID cihaz anahtarı bulunamadı. Önce tek kullanımlık Minecraft doğrulamasını tamamla.');
    error.status = 401;
    error.code = 'UUID_DEVICE_TOKEN_MISSING';
    throw error;
  }
  const tokenHash = hashGuestDeviceToken(token);
  const rows = await dbRequest(env, `guest_skin_devices?device_token_hash=eq.${encodeURIComponent(tokenHash)}&revoked_at=is.null&select=id,minecraft_uuid,username,device_token_hash&limit=1`);
  if (!rows.length) {
    const error = new Error('Bu bilgisayar Minecraft UUID ile eşleştirilmemiş veya eşleştirme iptal edilmiş. Yeni bir kod oluştur.');
    error.status = 401;
    error.code = 'UUID_DEVICE_NOT_PAIRED';
    throw error;
  }
  return rows[0];
}

async function persistGuestMineSkinResult(env, row, result) {
  const signed = extractMineSkinTexture(result, row.model);
  if (!signed) throw new Error('MineSkin tamamlandı ancak doğrulanabilir imzalı skin texture verisi dönmedi.');
  await dbRequest(env, `guest_skin_profiles?id=eq.${encodeURIComponent(row.id)}&minecraft_uuid=eq.${encodeURIComponent(row.minecraft_uuid)}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      texture_value: signed.value,
      texture_signature: signed.signature,
      expected_texture_url: signed.skinUrl,
      signing_job_id: null,
      status: 'ready',
      failure_reason: null,
      updated_at: new Date().toISOString()
    })
  });
  await setGuestSkinActive(env, row);
  return signed;
}

function constantTimeSecretMatch(provided, expected) {
  const left = Buffer.from(String(provided || ''), 'utf8');
  const right = Buffer.from(String(expected || ''), 'utf8');
  return left.length > 0 && left.length === right.length && crypto.timingSafeEqual(left, right);
}

function getMineSkinApiKey() {
  const key = String(process.env.MINESKIN_API_KEY || '').trim();
  if (!key || key.length < 20 || key.length > 512) {
    const error = new Error('Skin imza servisi yapılandırılmamış. Vercel ortamına MINESKIN_API_KEY ekleyip yeniden deploy et.');
    error.status = 503;
    error.code = 'MINESKIN_NOT_CONFIGURED';
    error.stage = 'mineskin-config';
    throw error;
  }
  return key;
}

function normalizeMineSkinFailure(data, status) {
  const first = Array.isArray(data?.errors) ? data.errors[0] : null;
  const message = describeError(first?.message ?? first ?? data, `MineSkin imza servisi isteği reddetti (HTTP ${status}).`);
  const error = new Error(message);
  error.status = status === 429 ? 429 : (status === 401 || status === 403 ? 503 : 502);
  error.code = status === 401 || status === 403 ? 'MINESKIN_API_KEY_REJECTED' : (status === 429 ? 'MINESKIN_RATE_LIMITED' : 'MINESKIN_REQUEST_FAILED');
  error.stage = 'mineskin-signing';
  return error;
}

async function submitMineSkinJob(buffer, model, name) {
  const apiKey = getMineSkinApiKey();
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: 'image/png' }), 'lamanor-skin.png');
  form.append('variant', model === 'slim' ? 'slim' : 'classic');
  form.append('name', safeSkinName(name));
  form.append('visibility', 'unlisted');
  const { response, data } = await fetchJson('https://api.mineskin.org/v2/queue', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'User-Agent': 'LamanorLauncher/0.1.7 (UUID Skin Network; https://lamanor.net)',
      Accept: 'application/json'
    },
    body: form
  }, 30000);
  if (!response.ok || data.success === false) throw normalizeMineSkinFailure(data, response.status);
  return data;
}

async function fetchMineSkinJob(jobId) {
  const apiKey = getMineSkinApiKey();
  const safeJobId = String(jobId || '').trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(safeJobId)) throw new Error('MineSkin iş kimliği geçersiz.');
  const { response, data } = await fetchJson(`https://api.mineskin.org/v2/queue/${encodeURIComponent(safeJobId)}`, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'User-Agent': 'LamanorLauncher/0.1.7 (UUID Skin Network; https://lamanor.net)',
      Accept: 'application/json'
    }
  }, 20000);
  if (!response.ok || data.success === false) throw normalizeMineSkinFailure(data, response.status);
  return data;
}

async function preflightGuestSkin(env) {
  const checks = [];
  async function check(name, fn, remediation) {
    try {
      await fn();
      checks.push({ id: name, ok: true, message: 'Hazır' });
    } catch (error) {
      checks.push({ id: name, ok: false, code: String(error.code || ''), upstreamCode: String(error.upstreamCode || ''), status: Number(error.status || 0), stage: String(error.stage || name), message: describeError(error, 'Kontrol başarısız.'), remediation });
    }
  }

  await check('database-table', async () => {
    await dbRequest(env, 'guest_skin_profiles?select=id,minecraft_uuid,username,display_name,model,skin_hash,storage_path,expected_texture_url,signing_source,signing_job_id,texture_value,texture_signature,status,failure_reason,is_active,created_at,updated_at&limit=1');
  }, 'Supabase SQL Editor içinde PATCH47 UUID Skin Network SQL migration dosyasını çalıştır.');

  await check('storage-bucket', async () => {
    const { response, data } = await fetchJson(`${env.supabaseUrl}/storage/v1/bucket/lamanor-skins`, {
      headers: { apikey: env.serviceKey, Authorization: `Bearer ${env.serviceKey}`, Accept: 'application/json' }
    });
    if (!response.ok || data.public !== true || Number(data.file_size_limit || 0) < 524288 || !Array.isArray(data.allowed_mime_types) || !data.allowed_mime_types.includes('image/png')) {
      const error = new Error(!response.ok ? describeError(data, `Skin Storage bucket kontrolü başarısız (HTTP ${response.status}).`) : 'lamanor-skins bucket ayarları uyumsuz. Public olmalı, en az 512 KB yüklemeye izin vermeli ve image/png kabul etmeli.');
      error.status = response.ok ? 503 : response.status;
      error.code = response.ok ? 'SKIN_STORAGE_BUCKET_MISCONFIGURED' : 'SKIN_STORAGE_BUCKET_MISSING';
      throw error;
    }
  }, 'Supabase Storage içinde public adı lamanor-skins olan bucket oluştur. PATCH47 SQL migration bunu otomatik oluşturur.');

  await check('mineskin-key', async () => {
    const key = getMineSkinApiKey();
    const { response, data } = await fetchJson('https://api.mineskin.org/v2/queue', {
      headers: {
        Authorization: `Bearer ${key}`,
        'User-Agent': 'LamanorLauncher/0.1.7 (UUID Skin Network; https://lamanor.net)',
        Accept: 'application/json'
      }
    }, 15000);
    if (!response.ok || data.success === false) throw normalizeMineSkinFailure(data, response.status);
  }, 'MineSkin API anahtarını Vercel Environment Variables içine MINESKIN_API_KEY adıyla ekle ve Production redeploy yap.');

  return { ok: true, ready: checks.every(item => item.ok), accountRequired: false, checks };
}

async function publishGuestSkin(env, req, body) {
  let stage = 'device-authentication';
  try {
    const device = await verifyGuestDevice(env, req);
    const uuid = normalizeUuid(device.minecraft_uuid);
    const username = normalizeUsername(device.username);
    if (!uuid || !username) {
      const error = new Error('Eşleştirilmiş Minecraft UUID veya oyuncu adı geçersiz.');
      error.status = 409;
      error.code = 'UUID_DEVICE_PROFILE_INVALID';
      throw error;
    }

    stage = 'png-validation';
    const skin = decodeSkinBase64(body.base64);
    const model = body.model === 'slim' ? 'slim' : 'classic';
    const displayName = safeSkinName(body.name);
    const queryBase = `minecraft_uuid=eq.${encodeURIComponent(uuid)}&skin_hash=eq.${encodeURIComponent(skin.sha256)}&model=eq.${encodeURIComponent(model)}`;

    stage = 'existing-skin-lookup';
    // One UUID/hash/model row is allowed by the database unique index. Reuse it
    // whether it is active, inactive, processing or failed instead of attempting
    // a duplicate INSERT on every retry.
    const priorRows = await dbRequest(env, `guest_skin_profiles?${queryBase}&select=id,status,is_active,signing_job_id,created_at&limit=1`);
    const prior = Array.isArray(priorRows) ? priorRows[0] : null;
    if (prior?.status === 'ready') {
      stage = 'activate-existing-skin';
      await setGuestSkinActive(env, { id: prior.id, minecraft_uuid: uuid });
      return send(req.res, 200, { ok: true, status: 'ready', active: true, reused: true, skinId: prior.id, minecraftUuid: uuid, username, sha256: skin.sha256, signingSource: 'mineskin', accountRequired: false }, { 'Cache-Control': PRIVATE_CACHE });
    }
    if (prior?.status === 'processing' && prior.signing_job_id) {
      return send(req.res, 202, { ok: true, status: 'processing', active: false, reused: true, skinId: prior.id, minecraftUuid: uuid, username, sha256: skin.sha256, retryAfterMs: 2500, signingSource: 'mineskin', accountRequired: false }, { 'Cache-Control': PRIVATE_CACHE });
    }

    stage = 'rate-limit';
    const recent = await dbRequest(env, `guest_skin_profiles?minecraft_uuid=eq.${encodeURIComponent(uuid)}&select=id,created_at&order=created_at.desc&limit=1`);
    if (recent.length && Date.now() - new Date(recent[0].created_at).getTime() < 12000) {
      const error = new Error('Görünüm yayınlama sıklığı sınırlandı. Birkaç saniye bekleyip tekrar dene.');
      error.status = 429;
      error.code = 'SKIN_PUBLISH_RATE_LIMITED';
      throw error;
    }
    if (!prior) {
      const history = await dbRequest(env, `guest_skin_profiles?minecraft_uuid=eq.${encodeURIComponent(uuid)}&select=id&limit=100`);
      if (history.length >= 100) {
        const error = new Error('Bu Minecraft UUID için en fazla 100 görünüm geçmişi saklanabilir.');
        error.status = 429;
        error.code = 'SKIN_HISTORY_LIMIT_REACHED';
        throw error;
      }
    }

    stage = 'configuration';
    getMineSkinApiKey();

    stage = 'storage-upload';
    const objectPath = `guest/${uuid}/${skin.sha256}.png`;
    await storageUpload(env, objectPath, skin.buffer, skin.sha256);

    stage = 'mineskin-submit';
    const signedResponse = await submitMineSkinJob(skin.buffer, model, displayName);
    const immediateTexture = extractMineSkinTexture(signedResponse, model);
    const job = signedResponse.job && typeof signedResponse.job === 'object' ? signedResponse.job : null;
    const jobId = String(job?.id || '').trim();
    if (!immediateTexture && (!jobId || job.status === 'failed')) {
      const failure = describeError(signedResponse.errors?.[0] || signedResponse.message, 'MineSkin imza isteği kabul edilmedi veya iş kimliği dönmedi.');
      const error = new Error(failure);
      error.code = 'MINESKIN_JOB_NOT_ACCEPTED';
      error.stage = 'mineskin-submit';
      throw error;
    }

    const ready = Boolean(immediateTexture);
    const rowPayload = {
      minecraft_uuid: uuid,
      username,
      display_name: displayName,
      model,
      skin_hash: skin.sha256,
      storage_path: objectPath,
      expected_texture_url: ready ? immediateTexture.skinUrl : null,
      signing_source: 'mineskin',
      signing_job_id: ready ? null : jobId,
      texture_value: ready ? immediateTexture.value : null,
      texture_signature: ready ? immediateTexture.signature : null,
      status: ready ? 'ready' : 'processing',
      failure_reason: null,
      is_active: false,
      updated_at: new Date().toISOString()
    };

    stage = 'database-save';
    let saved;
    if (prior?.id) {
      saved = await dbRequest(env, `guest_skin_profiles?id=eq.${encodeURIComponent(prior.id)}&minecraft_uuid=eq.${encodeURIComponent(uuid)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(rowPayload)
      });
    } else {
      saved = await dbRequest(env, 'guest_skin_profiles', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(rowPayload)
      });
    }
    const row = Array.isArray(saved) ? saved[0] : null;
    if (!row?.id) {
      const error = new Error('Skin imza işi oluşturuldu ancak Supabase UUID skin kaydı dönmedi.');
      error.code = 'SKIN_PROFILE_SAVE_EMPTY';
      error.stage = 'database-save';
      throw error;
    }

    if (ready) {
      stage = 'activate-skin';
      await setGuestSkinActive(env, row);
    }

    return send(req.res, ready ? 200 : 202, {
      ok: true,
      status: ready ? 'ready' : 'processing',
      active: ready,
      skinId: row.id,
      minecraftUuid: uuid,
      username,
      sha256: skin.sha256,
      retryAfterMs: 2500,
      signingSource: 'mineskin',
      accountRequired: false
    }, { 'Cache-Control': PRIVATE_CACHE });
  } catch (error) {
    if (!error.stage) error.stage = stage;
    throw error;
  }
}

function featureStatus() {
  return {
    mineSkinSigningConfigured: Boolean(String(process.env.MINESKIN_API_KEY || '').trim()),
    publishPreflightAvailable: true,
    retryFailedSkins: true,
    paperBridgeConfigured: String(process.env.LAMANOR_BRIDGE_SHARED_SECRET || '').trim().length >= 32,
    accountRegistrationRequired: false,
    supabaseAuthRequired: false
  };
}

async function handle(req, res) {
  const method = String(req.method || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    res.statusCode = 204;
    for (const [key, value] of Object.entries(JSON_HEADERS)) res.setHeader(key, value);
    res.setHeader('Cache-Control', 'no-store');
    return res.end();
  }

  const body = readBody(req);
  const action = String(body.action || req.query?.action || '').trim().toLowerCase();

  // Health routes intentionally work without Supabase Auth and expose no secrets.
  if ((method === 'GET' && !action) || (action === 'network.status' && method === 'GET')) {
    const supabaseConfigured = Boolean(String(process.env.SUPABASE_URL || '').trim() && String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim());
    const features = featureStatus();
    return send(res, 200, {
      ok: true,
      service: 'Lamanor UUID Skin Network',
      version: 7,
      accountRegistrationRequired: false,
      supabaseAuthRequired: false,
      supabaseConfigured,
      features
    }, { 'Cache-Control': PRIVATE_CACHE });
  }

  if (!action) return send(res, 400, { ok: false, error: 'action gerekli.', accountRequired: false });
  const env = getEnvironment();

  if (action === 'skin.resolve' && method === 'GET') {
    const uuid = normalizeUuid(req.query?.uuid || '');
    if (!uuid) return send(res, 400, { ok: false, found: false, error: 'Geçerli Minecraft Java UUID gerekli.' }, { 'Cache-Control': PUBLIC_CACHE });
    const skins = await dbRequest(env, `guest_skin_profiles?minecraft_uuid=eq.${encodeURIComponent(uuid)}&is_active=eq.true&status=eq.ready&select=id,minecraft_uuid,username,display_name,model,skin_hash,texture_value,texture_signature,updated_at&limit=1`);
    if (!skins.length) return send(res, 200, { ok: true, found: false, source: 'mojang-fallback' }, { 'Cache-Control': PUBLIC_CACHE });
    const skin = skins[0];
    return send(res, 200, {
      ok: true,
      found: true,
      source: 'lamanor-uuid',
      version: `${String(skin.skin_hash || skin.id)}:${String(skin.model || 'classic')}`,
      minecraft: { uuid: skin.minecraft_uuid, username: skin.username },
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

  if (action === 'guest.pair.create' && method === 'POST') {
    const deviceToken = readGuestDeviceToken(req);
    if (!deviceToken) return send(res, 400, { ok: false, error: 'Güvenli cihaz anahtarı eksik.', accountRequired: false });
    const code = generateMinecraftLinkCode();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    try {
      await dbRequest(env, 'rpc/create_guest_skin_pair_code', {
        method: 'POST',
        body: JSON.stringify({
          p_code_hash: hashMinecraftLinkCode(code),
          p_device_token_hash: hashGuestDeviceToken(deviceToken),
          p_expires_at: expiresAt
        })
      });
    } catch (error) {
      if (/rate limited/i.test(error.message)) return send(res, 429, { ok: false, error: 'Yeni eşleştirme kodu için 10 saniye bekle.' }, { 'Cache-Control': PRIVATE_CACHE, 'Retry-After': '10' });
      throw error;
    }
    return send(res, 201, { ok: true, code, expiresAt, expiresInSeconds: 600, commandPrefix: '/lamanorskin link', accountRequired: false }, { 'Cache-Control': PRIVATE_CACHE });
  }

  if (action === 'guest.pair.status' && method === 'GET') {
    const deviceToken = readGuestDeviceToken(req);
    if (!deviceToken) return send(res, 401, { ok: false, error: 'UUID cihaz anahtarı eksik.', accountRequired: false });
    const tokenHash = hashGuestDeviceToken(deviceToken);
    const devices = await dbRequest(env, `guest_skin_devices?device_token_hash=eq.${encodeURIComponent(tokenHash)}&revoked_at=is.null&select=minecraft_uuid,username&limit=1`);
    if (devices.length) {
      const device = devices[0];
      const rows = await dbRequest(env, `guest_skin_profiles?minecraft_uuid=eq.${encodeURIComponent(device.minecraft_uuid)}&select=id,display_name,model,skin_hash,status,is_active,storage_path,updated_at&order=updated_at.desc&limit=100`);
      const skins = rows.map(row => ({
        ...row,
        image_url: row.storage_path ? storagePublicUrl(env, row.storage_path) : ''
      }));
      return send(res, 200, {
        ok: true,
        paired: true,
        pending: false,
        minecraft: { uuid: device.minecraft_uuid, username: device.username },
        skins,
        features: featureStatus(),
        accountRequired: false
      }, { 'Cache-Control': PRIVATE_CACHE });
    }
    const latest = await dbRequest(env, `guest_skin_pair_codes?device_token_hash=eq.${encodeURIComponent(tokenHash)}&select=expires_at,consumed_at,created_at&order=created_at.desc&limit=1`);
    const pending = Boolean(latest.length && !latest[0].consumed_at && Date.parse(latest[0].expires_at) > Date.now());
    return send(res, 200, {
      ok: true,
      paired: false,
      pending,
      expired: Boolean(latest.length && !pending),
      expiresAt: latest[0]?.expires_at || null,
      features: featureStatus(),
      accountRequired: false
    }, { 'Cache-Control': PRIVATE_CACHE });
  }

  if (action === 'guest.skin.preflight' && method === 'POST') {
    await verifyGuestDevice(env, req);
    const result = await preflightGuestSkin(env);
    return send(res, 200, result, { 'Cache-Control': PRIVATE_CACHE });
  }

  if (action === 'guest.pair.verify' && method === 'POST') {
    const configuredSecret = String(process.env.LAMANOR_BRIDGE_SHARED_SECRET || '').trim();
    if (configuredSecret.length < 32) return send(res, 503, { ok: false, error: 'Paper Bridge sunucu anahtarı yapılandırılmamış.' });
    const suppliedSecret = req.headers?.['x-lamanor-bridge-key'] || req.headers?.['X-Lamanor-Bridge-Key'] || '';
    if (!constantTimeSecretMatch(suppliedSecret, configuredSecret)) return send(res, 401, { ok: false, error: 'Paper Bridge sunucu anahtarı geçersiz.' });
    const code = normalizeMinecraftLinkCode(body.code);
    const uuid = normalizeUuid(body.uuid);
    const username = normalizeUsername(body.username);
    if (!code || !uuid || !username || body.onlineMode !== true) return send(res, 400, { ok: false, error: 'Kod, online-mode Minecraft UUID ve oyuncu adı doğrulanamadı.' });
    try {
      const rows = await dbRequest(env, 'rpc/consume_guest_skin_pair_code', {
        method: 'POST',
        body: JSON.stringify({ p_code_hash: hashMinecraftLinkCode(code), p_minecraft_uuid: uuid, p_username: username, p_online_mode: true })
      });
      const paired = Array.isArray(rows) ? rows[0] : null;
      if (!paired?.minecraft_uuid) throw new Error('UUID eşleştirmesi veritabanında tamamlanamadı.');
      return send(res, 200, { ok: true, linked: true, minecraft: { uuid: paired.minecraft_uuid, username: paired.username }, accountRequired: false }, { 'Cache-Control': PRIVATE_CACHE });
    } catch (error) {
      if (/already bound to another/i.test(error.message)) return send(res, 409, { ok: false, error: 'Bu cihaz anahtarı başka bir Minecraft UUID ile eşleştirilmiş.' });
      if (/Pair code is invalid|expired|already used/i.test(error.message)) return send(res, 400, { ok: false, error: 'Eşleştirme kodu geçersiz, süresi dolmuş veya kullanılmış. Launcher’dan yeni kod oluştur.' });
      throw error;
    }
  }

  if (action === 'guest.device.revoke' && method === 'POST') {
    const deviceToken = readGuestDeviceToken(req);
    if (!deviceToken) return send(res, 400, { ok: false, error: 'UUID cihaz anahtarı eksik.' });
    const tokenHash = hashGuestDeviceToken(deviceToken);
    await dbRequest(env, `guest_skin_devices?device_token_hash=eq.${encodeURIComponent(tokenHash)}&revoked_at=is.null`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ revoked_at: new Date().toISOString() })
    });
    await dbRequest(env, `guest_skin_pair_codes?device_token_hash=eq.${encodeURIComponent(tokenHash)}&consumed_at=is.null`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ consumed_at: new Date().toISOString(), expires_at: new Date().toISOString() })
    });
    return send(res, 200, { ok: true, revoked: true, accountRequired: false }, { 'Cache-Control': PRIVATE_CACHE });
  }

  if (action === 'guest.skin.publish' && method === 'POST') {
    // publishGuestSkin sends the response after the full staged workflow succeeds.
    return publishGuestSkin(env, { ...req, res }, body);
  }

  if (action === 'guest.skin.status' && method === 'GET') {
    const device = await verifyGuestDevice(env, req);
    const uuid = normalizeUuid(device.minecraft_uuid);
    const skinId = String(req.query?.skinId || body.skinId || '');
    if (!/^[0-9a-f-]{36}$/i.test(skinId)) return send(res, 400, { ok: false, error: 'Skin işi kimliği geçersiz.' });
    const rows = await dbRequest(env, `guest_skin_profiles?id=eq.${encodeURIComponent(skinId)}&minecraft_uuid=eq.${encodeURIComponent(uuid)}&select=id,minecraft_uuid,username,status,is_active,expected_texture_url,texture_value,texture_signature,display_name,skin_hash,model,signing_source,signing_job_id,created_at&limit=1`);
    if (!rows.length) return send(res, 404, { ok: false, error: 'Bu UUID için skin işi bulunamadı.' });
    const row = rows[0];
    if (row.status === 'processing') {
      try {
        const jobPayload = await fetchMineSkinJob(row.signing_job_id);
        const job = jobPayload.job && typeof jobPayload.job === 'object' ? jobPayload.job : {};
        if (job.status === 'failed' || jobPayload.success === false) {
          const reason = String(jobPayload.errors?.[0]?.message || 'MineSkin imza üretimini tamamlayamadı.').slice(0, 220);
          await dbRequest(env, `guest_skin_profiles?id=eq.${encodeURIComponent(row.id)}&minecraft_uuid=eq.${encodeURIComponent(uuid)}`, {
            method: 'PATCH', headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({ status: 'failed', failure_reason: reason, signing_job_id: null, updated_at: new Date().toISOString() })
          });
          return send(res, 200, { ok: true, status: 'failed', skinId, error: reason, signingSource: 'mineskin', accountRequired: false }, { 'Cache-Control': PRIVATE_CACHE });
        }
        if (job.status === 'completed' || jobPayload.skin) {
          const signed = await persistGuestMineSkinResult(env, row, jobPayload);
          return send(res, 200, { ok: true, status: 'ready', skinId, name: row.display_name, sha256: row.skin_hash, active: true, signingSource: 'mineskin', textureUrl: signed.skinUrl, accountRequired: false }, { 'Cache-Control': PRIVATE_CACHE });
        }
        const createdAt = Date.parse(row.created_at || '');
        if (Number.isFinite(createdAt) && Date.now() - createdAt > 10 * 60_000) {
          const reason = 'MineSkin imza kuyruğu 10 dakika içinde tamamlanmadı. Yeniden yayınlamayı dene.';
          await dbRequest(env, `guest_skin_profiles?id=eq.${encodeURIComponent(row.id)}&minecraft_uuid=eq.${encodeURIComponent(uuid)}`, {
            method: 'PATCH', headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({ status: 'failed', failure_reason: reason, signing_job_id: null, updated_at: new Date().toISOString() })
          });
          return send(res, 200, { ok: true, status: 'failed', skinId, error: reason, accountRequired: false }, { 'Cache-Control': PRIVATE_CACHE });
        }
        return send(res, 200, { ok: true, status: 'processing', skinId, active: false, retryAfterMs: 2500, signingSource: 'mineskin', accountRequired: false }, { 'Cache-Control': PRIVATE_CACHE });
      } catch (error) {
        if (error.status === 429) return send(res, 200, { ok: true, status: 'processing', skinId, active: false, retryAfterMs: 5000, warning: 'İmza servisi kısa süreli hız sınırı uyguladı.', accountRequired: false }, { 'Cache-Control': PRIVATE_CACHE });
        throw error;
      }
    }
    return send(res, 200, { ok: true, status: row.status, skinId, active: row.status === 'ready' && row.is_active === true, error: row.failure_reason || undefined, signingSource: 'mineskin', accountRequired: false }, { 'Cache-Control': PRIVATE_CACHE });
  }

  // Auth actions are deliberately not implemented by this UUID-only endpoint.
  // This makes any stale email/password client fail closed instead of asking
  // users to create a Lamanor account.
  return send(res, 404, { ok: false, error: 'Bu işlem UUID Skin Network tarafından desteklenmiyor. Lamanor hesabı, e-posta veya parola girişi kullanılmaz.', accountRequired: false }, { 'Cache-Control': PRIVATE_CACHE });
}

module.exports = async function handler(req, res) {
  try {
    await handle(req, res);
  } catch (error) {
    const status = Number(error.status) >= 400 && Number(error.status) <= 599 ? Number(error.status) : 500;
    if (status >= 500) console.error('[Lamanor UUID Skin Network]', error.message);
    send(res, status, {
      ok: false,
      error: describeError(error, 'Sunucu hatası'),
      code: error.code ? String(error.code).slice(0, 80) : 'UUID_SKIN_NETWORK_ERROR',
      upstreamCode: error.upstreamCode ? String(error.upstreamCode).slice(0, 80) : '',
      stage: error.stage ? String(error.stage).slice(0, 80) : 'server',
      accountRequired: false
    }, { 'Cache-Control': PRIVATE_CACHE });
  }
};
