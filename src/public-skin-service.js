'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PROFILE_LOOKUP_ENDPOINTS = Object.freeze([
  'https://api.minecraftservices.com/minecraft/profile/lookup/name/',
  'https://api.mojang.com/minecraft/profile/lookup/name/'
]);
const SESSION_PROFILE_ROOT = 'https://sessionserver.mojang.com/session/minecraft/profile/';
const TEXTURE_HOST = 'textures.minecraft.net';
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const UUID_RE = /^[a-f0-9]{32}$/i;
const SHA256_RE = /^[a-f0-9]{64}$/i;
const CACHE_SCHEMA = 3;
const DEFAULT_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const MAX_PROFILE_LOOKUPS_PER_WINDOW = 180;
const PROFILE_LOOKUP_WINDOW_MS = 2 * 60 * 1000;
const MAX_PNG_BYTES = 512 * 1024;

function normalizeUuid(value) {
  const clean = String(value || '').replace(/-/g, '').toLowerCase();
  return UUID_RE.test(clean) ? clean : '';
}

function normalizeUsername(value) {
  const username = String(value || '').trim();
  if (!USERNAME_RE.test(username)) {
    throw new Error('Minecraft kullanıcı adı 3–16 karakter olmalı; yalnızca harf, rakam ve alt çizgi kullanılabilir.');
  }
  return username;
}

function validateSkinPng(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 33 || buffer.length > MAX_PNG_BYTES || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Minecraft skin dosyası geçerli PNG değil veya 512 KB sınırını aşıyor.');
  }
  if (buffer.toString('ascii', 12, 16) !== 'IHDR' || buffer.readUInt32BE(16) !== 64 || buffer.readUInt32BE(20) !== 64) {
    throw new Error('Minecraft skin dosyası 64×64 piksel olmalıdır.');
  }
}

function normalizeTextureUrl(rawUrl) {
  let textureUrl;
  try { textureUrl = new URL(String(rawUrl || '')); } catch (_) { throw new Error('Skin dokusu adresi geçersiz.'); }
  if (textureUrl.protocol !== 'https:' || textureUrl.hostname.toLowerCase() !== TEXTURE_HOST || textureUrl.username || textureUrl.password || textureUrl.port || textureUrl.search || textureUrl.hash) {
    throw new Error('Skin dokusu yalnızca güvenli textures.minecraft.net adresinden alınabilir.');
  }
  return textureUrl.toString();
}

function parseTextureProperty(property, expectedUuid) {
  if (!property || property.name !== 'textures' || typeof property.value !== 'string' || !property.value) {
    throw new Error('Oyuncu profilinde textures verisi bulunamadı.');
  }
  if (typeof property.signature !== 'string' || !property.signature) {
    throw new Error('Minecraft Session Server imzalı skin verisi döndürmedi.');
  }
  const encoded = property.value;
  if (encoded.length > 64 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new Error('Minecraft skin metadata Base64 biçimi geçersiz.');
  }
  let payload;
  try { payload = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8')); }
  catch (_) { throw new Error('Minecraft skin metadata çözümlenemedi.'); }
  const profileId = normalizeUuid(payload && payload.profileId);
  if (!profileId || profileId !== expectedUuid) throw new Error('Skin metadata UUID değeri aranan oyuncuyla eşleşmiyor.');
  const skin = payload && payload.textures && payload.textures.SKIN;
  if (!skin || typeof skin.url !== 'string') throw new Error('Bu oyuncunun profilinde atanmış bir skin bulunmuyor.');
  const textureUrl = normalizeTextureUrl(skin.url);
  const model = String(skin.metadata && skin.metadata.model || '').toLowerCase() === 'slim' ? 'slim' : 'classic';
  return { textureUrl, model, timestamp: Number(payload.timestamp) || 0 };
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function atomicWrite(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.part`;
  try {
    fs.writeFileSync(tempPath, data, { flag: 'wx', mode: 0o600 });
    try { fs.renameSync(tempPath, filePath); }
    catch (error) {
      if (!fs.existsSync(filePath) || !['EEXIST', 'EPERM', 'ENOTEMPTY'].includes(error.code)) throw error;
      const backup = `${filePath}.${process.pid}.bak`;
      try { fs.renameSync(filePath, backup); } catch (_) { fs.rmSync(filePath, { force: true }); }
      try { fs.renameSync(tempPath, filePath); fs.rmSync(backup, { force: true }); }
      catch (replaceError) { if (!fs.existsSync(filePath) && fs.existsSync(backup)) fs.renameSync(backup, filePath); throw replaceError; }
    }
  } catch (error) {
    try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch (_) {}
    throw error;
  }
}

function createPublicSkinService(options = {}) {
  const cacheDir = path.resolve(String(options.cacheDir || path.join(process.cwd(), '.lamanor-public-skins')));
  const cacheIndexPath = path.join(cacheDir, 'index.json');
  const fetchImpl = options.fetch || globalThis.fetch;
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const ttlMs = Math.max(60_000, Math.min(24 * 60 * 60 * 1000, Number(options.ttlMs) || DEFAULT_TTL_MS));
  const timeoutMs = Math.max(3_000, Math.min(45_000, Number(options.timeoutMs) || 15_000));
  const memoryCache = new Map();
  const inFlight = new Map();
  const profileLookupTimes = [];
  let diskCache = null;

  if (typeof fetchImpl !== 'function') throw new Error('Public skin servisi için fetch desteği bulunamadı.');

  function cacheKey(username) { return `mojang:${username.toLowerCase()}`; }
  function cachePngName(uuid) { return `mojang-${uuid}.png`; }

  function readDiskCache() {
    if (diskCache) return diskCache;
    try {
      const raw = JSON.parse(fs.readFileSync(cacheIndexPath, 'utf8'));
      const entries = raw && Array.isArray(raw.entries) ? raw.entries : [];
      diskCache = new Map();
      if (raw && (raw.schemaVersion === CACHE_SCHEMA || raw.schemaVersion === 2 || raw.schemaVersion === 1)) {
        for (const item of entries) {
          // Previous schema entries from Ely.by are deliberately discarded. Public
          // player lookup in the Lamanor Skin Network is Mojang/Minecraft-only.
          if (!item || !UUID_RE.test(String(item.uuid || '')) || !USERNAME_RE.test(String(item.username || '')) || !SHA256_RE.test(String(item.sha256 || ''))) continue;
          if (raw.schemaVersion !== 1 && item.source && item.source !== 'mojang') continue;
          const normalized = { ...item, source: 'mojang', resolvedVia: 'mojang' };
          diskCache.set(cacheKey(normalized.username), normalized);
        }
      }
    } catch (_) { diskCache = new Map(); }
    return diskCache;
  }

  function writeDiskCache() {
    const entries = [...readDiskCache().values()].sort((a, b) => Number(b.fetchedAt) - Number(a.fetchedAt)).slice(0, MAX_CACHE_ENTRIES);
    diskCache = new Map(entries.map(item => [cacheKey(item.username), item]));
    atomicWrite(cacheIndexPath, `${JSON.stringify({ schemaVersion: CACHE_SCHEMA, entries }, null, 2)}\n`);
  }

  async function withResponseTimeout(url, init, consume) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('Skin sorgusu zaman aşımına uğradı.')), timeoutMs);
    try {
      const response = await fetchImpl(url, { ...(init || {}), signal: controller.signal, redirect: 'error', headers: { Accept: 'application/json', 'User-Agent': 'Lamanor-Launcher-SkinLookup/3.0', ...((init && init.headers) || {}) } });
      return await consume(response);
    } catch (error) {
      if (error && error.name === 'AbortError') throw new Error('Skin sorgusu zaman aşımına uğradı.');
      throw error;
    } finally { clearTimeout(timer); }
  }

  async function readJson(url, label) {
    return withResponseTimeout(url, {}, async response => {
      if (response.status === 404 || response.status === 204) return { notFound: true, status: response.status };
      if (!response.ok) {
        const error = new Error(`${label} başarısız (HTTP ${response.status}).`);
        error.status = response.status;
        const retryAfter = Number(response.headers && response.headers.get && response.headers.get('retry-after'));
        if (response.status === 429) error.retryAfter = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 3600) : 60;
        throw error;
      }
      const contentLength = Number(response.headers && response.headers.get && response.headers.get('content-length'));
      if (Number.isFinite(contentLength) && contentLength > 128 * 1024) throw new Error(`${label} beklenenden büyük bir yanıt döndürdü.`);
      const body = await response.text();
      if (body.length > 128 * 1024) throw new Error(`${label} JSON yanıtı boyut sınırını aşıyor.`);
      try { return JSON.parse(body); } catch (_) { throw new Error(`${label} geçerli JSON döndürmedi.`); }
    });
  }

  function reserveProfileLookup() {
    const cutoff = now() - PROFILE_LOOKUP_WINDOW_MS;
    while (profileLookupTimes.length && profileLookupTimes[0] <= cutoff) profileLookupTimes.shift();
    if (profileLookupTimes.length >= MAX_PROFILE_LOOKUPS_PER_WINDOW) {
      const waitMs = Math.max(1000, PROFILE_LOOKUP_WINDOW_MS - (now() - profileLookupTimes[0]));
      throw new Error(`Minecraft oyuncu arama koruması etkin: iki dakikada en fazla ${MAX_PROFILE_LOOKUPS_PER_WINDOW} profil sorgusu yapılabilir. ${Math.ceil(waitMs / 1000)} saniye sonra tekrar dene.`);
    }
    profileLookupTimes.push(now());
  }

  async function resolveMojangProfile(username) {
    let lastError = null;
    for (const root of PROFILE_LOOKUP_ENDPOINTS) {
      try {
        reserveProfileLookup();
        const payload = await readJson(`${root}${encodeURIComponent(username)}`, 'Minecraft oyuncu adı sorgusu');
        if (payload && payload.notFound) continue;
        const uuid = normalizeUuid(payload && payload.id);
        const canonicalName = normalizeUsername(payload && payload.name || username);
        if (!uuid) throw new Error('Minecraft API geçerli UUID döndürmedi.');
        return { source: 'mojang', uuid, username: canonicalName };
      } catch (error) {
        if (error.status === 429) throw new Error(`Minecraft oyuncu arama sınırına ulaşıldı (HTTP 429). ${error.retryAfter || 60} saniye sonra tekrar dene.`);
        lastError = error;
      }
    }
    if (lastError && lastError.status !== 404) throw new Error(`Minecraft profili sorgulanamadı: ${lastError.message}`);
    throw new Error('Bu kullanıcı adı için resmî Minecraft Java profili bulunamadı.');
  }

  async function fetchPng(textureUrl) {
    return withResponseTimeout(textureUrl, { headers: { Accept: 'image/png' } }, async response => {
      if (!response.ok) throw new Error(`Minecraft skin PNG indirilemedi (HTTP ${response.status}).`);
      const contentType = String(response.headers && response.headers.get && response.headers.get('content-type') || '').toLowerCase();
      if (contentType && !contentType.includes('image/png') && !contentType.includes('application/octet-stream')) throw new Error('Minecraft skin sunucusu PNG yerine beklenmeyen bir içerik türü döndürdü.');
      const declaredSize = Number(response.headers && response.headers.get && response.headers.get('content-length'));
      if (Number.isFinite(declaredSize) && declaredSize > MAX_PNG_BYTES) throw new Error('Skin dosyası 512 KB sınırını aşıyor.');
      const bytes = Buffer.from(await response.arrayBuffer());
      validateSkinPng(bytes);
      return bytes;
    });
  }

  async function fetchMojangSkin(profile) {
    const session = await readJson(`${SESSION_PROFILE_ROOT}${profile.uuid}?unsigned=false`, 'Minecraft Session Server sorgusu');
    if (session && session.notFound) throw new Error('Minecraft oyuncusunun imzalı skin profili bulunamadı.');
    if (normalizeUuid(session && session.id) !== profile.uuid) throw new Error('Session Server yanıtındaki UUID aranan profille eşleşmiyor.');
    if (String(session.name || '').toLowerCase() !== profile.username.toLowerCase()) throw new Error('Session Server oyuncu adı arama sonucuyla eşleşmiyor.');
    const property = Array.isArray(session.properties) ? session.properties.find(item => item && item.name === 'textures') : null;
    const texture = parseTextureProperty(property, profile.uuid);
    const png = await fetchPng(texture.textureUrl);
    return { png, model: texture.model, textureUrl: texture.textureUrl, textureTimestamp: texture.timestamp };
  }

  async function lookup(rawUsername, options = {}) {
    const username = normalizeUsername(rawUsername);
    const key = cacheKey(username);
    if (inFlight.has(key)) return inFlight.get(key);
    const job = (async () => {
      const cached = memoryCache.get(key) || readDiskCache().get(key);
      if (!options.force && cached && now() - Number(cached.fetchedAt) < ttlMs) {
        const cachedPngPath = path.join(cacheDir, cachePngName(cached.uuid));
        try {
          const png = fs.readFileSync(cachedPngPath);
          validateSkinPng(png);
          if (sha256(png) === cached.sha256) {
            memoryCache.set(key, cached);
            return { ok: true, source: 'mojang', provider: 'Minecraft', resolvedVia: 'mojang', username: cached.username, uuid: cached.uuid, model: cached.model, width: 64, height: 64, base64: png.toString('base64'), sha256: cached.sha256, sourceLabel: `Minecraft Skin API (cache)`, cached: true, textureUrl: cached.textureUrl };
          }
        } catch (_) { /* Cache bozuksa ağdan yeniden alınır. */ }
      }
      const profile = await resolveMojangProfile(username);
      const skin = await fetchMojangSkin(profile);
      const record = {
        source: 'mojang', resolvedVia: 'mojang', username: profile.username, uuid: profile.uuid,
        model: skin.model, textureUrl: skin.textureUrl, textureTimestamp: skin.textureTimestamp,
        sha256: sha256(skin.png), fetchedAt: now()
      };
      atomicWrite(path.join(cacheDir, cachePngName(profile.uuid)), skin.png);
      readDiskCache().delete(key);
      readDiskCache().set(key, record);
      memoryCache.set(key, record);
      writeDiskCache();
      return { ok: true, source: 'mojang', provider: 'Minecraft', resolvedVia: 'mojang', username: profile.username, uuid: profile.uuid, model: skin.model, width: 64, height: 64, base64: skin.png.toString('base64'), sha256: record.sha256, sourceLabel: 'Minecraft Skin API', cached: false, textureUrl: skin.textureUrl };
    })();
    inFlight.set(key, job);
    try { return await job; }
    finally { inFlight.delete(key); }
  }

  function clearMemoryCache() { memoryCache.clear(); }
  return { lookup, clearMemoryCache, cacheDir, ttlMs };
}

module.exports = {
  PROFILE_LOOKUP_ENDPOINTS,
  SESSION_PROFILE_ROOT,
  MAX_PROFILE_LOOKUPS_PER_WINDOW,
  PROFILE_LOOKUP_WINDOW_MS,
  normalizeUuid,
  normalizeUsername,
  validateSkinPng,
  parseTextureProperty,
  normalizeTextureUrl,
  createPublicSkinService
};
