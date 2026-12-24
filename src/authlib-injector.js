'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const AdmZip = require('adm-zip');

// Deliberately pinned. A release update must be reviewed and this checksum
// changed in source control; a remote metadata response alone cannot choose
// executable Java-agent code for the launcher.
const PINNED_RELEASE = Object.freeze({
  version: '1.2.8',
  buildNumber: 56,
  sha256: '9c7f4343e6c82034958ffb48c14a2cb0c85928be7283103ce17da00c6d5a7b10'
});
const METADATA_URL = 'https://authlib-injector.yushi.moe/artifact/latest.json';
const ALLOWED_DOWNLOAD_HOSTS = new Set(['authlib-injector.yushi.moe', 'github.com', 'release-assets.githubusercontent.com']);
const ALLOWED_PROVIDER_API_ROOTS = new Set([
  'https://authserver.ely.by/api/authlib-injector',
  'https://littleskin.cn/api/yggdrasil'
]);
const MAX_JAR_BYTES = 12 * 1024 * 1024;

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function validateMetadata(metadata) {
  if (!metadata || Number(metadata.build_number) !== PINNED_RELEASE.buildNumber || String(metadata.version || '') !== PINNED_RELEASE.version) {
    throw new Error(`authlib-injector sürümü beklenen sabit sürümle eşleşmiyor. Lamanor şu anda ${PINNED_RELEASE.version} / build ${PINNED_RELEASE.buildNumber} sürümünü doğrulayacak şekilde sabitlenmiş.`);
  }
  const remoteSha = String(metadata.checksums && metadata.checksums.sha256 || '').toLowerCase();
  if (remoteSha !== PINNED_RELEASE.sha256) throw new Error('authlib-injector SHA-256 bilgisi Lamanor tarafından sabitlenen değerle eşleşmiyor. Java agent indirilmedi.');
  let downloadUrl;
  try { downloadUrl = new URL(String(metadata.download_url || '')); } catch (_) { throw new Error('authlib-injector indirme adresi geçersiz.'); }
  if (downloadUrl.protocol !== 'https:' || !ALLOWED_DOWNLOAD_HOSTS.has(downloadUrl.hostname.toLowerCase()) || downloadUrl.username || downloadUrl.password) {
    throw new Error('authlib-injector indirme adresi güvenilir HTTPS kaynaklarından biri değil.');
  }
  return { downloadUrl: downloadUrl.toString(), version: PINNED_RELEASE.version, buildNumber: PINNED_RELEASE.buildNumber, sha256: PINNED_RELEASE.sha256 };
}

function normalizeProviderApiRoot(value) {
  let parsed;
  try { parsed = new URL(String(value || '')); } catch (_) { throw new Error('Yggdrasil sağlayıcı API adresi geçersiz.'); }
  const normalized = parsed.toString().replace(/\/+$/, '');
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || parsed.search || parsed.hash || !ALLOWED_PROVIDER_API_ROOTS.has(normalized)) {
    throw new Error('Authlib-injector için izin verilmeyen sağlayıcı API adresi.');
  }
  return normalized;
}

function validateProviderMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object' || !metadata.meta || typeof metadata.meta !== 'object' || Array.isArray(metadata.meta)) {
    throw new Error('Yggdrasil sağlayıcısı geçerli metadata döndürmedi.');
  }
  const publicKey = String(metadata.signaturePublickey || '');
  if (!publicKey.includes('-----BEGIN PUBLIC KEY-----') || !publicKey.includes('-----END PUBLIC KEY-----') || publicKey.length > 16 * 1024) {
    throw new Error('Yggdrasil sağlayıcısının imza anahtarı geçersiz.');
  }
  if (!Array.isArray(metadata.skinDomains) || metadata.skinDomains.length < 1 || metadata.skinDomains.length > 100) {
    throw new Error('Yggdrasil sağlayıcısının skin domain listesi geçersiz.');
  }
  const skinDomains = metadata.skinDomains.map(value => String(value || '').trim().toLowerCase());
  if (skinDomains.some(value => !value || value.length > 253 || !/^\.?[a-z0-9.-]+$/.test(value) || value.includes('..'))) {
    throw new Error('Yggdrasil sağlayıcısının skin domain listesinde geçersiz alan adı var.');
  }
  return { serverName: String(metadata.meta.serverName || 'Yggdrasil').slice(0, 80), skinDomains };
}

function validateJar(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 50 * 1024 || buffer.length > MAX_JAR_BYTES) throw new Error('authlib-injector JAR boyutu beklenen sınırların dışında.');
  if (buffer.readUInt32LE(0) !== 0x04034b50) throw new Error('authlib-injector dosyası geçerli bir ZIP/JAR değil.');
  let manifest;
  try { manifest = new AdmZip(buffer).readAsText('META-INF/MANIFEST.MF'); }
  catch (_) { manifest = ''; }
  if (!manifest || !/^Premain-Class:\s*\S+/mi.test(manifest)) throw new Error('authlib-injector JAR içinde geçerli Premain-Class manifest bildirimi bulunamadı.');
}

function createAuthlibInjectorManager(options = {}) {
  const cacheDir = path.resolve(String(options.cacheDir || path.join(process.cwd(), '.lamanor-authlib')));
  const fetchImpl = options.fetch || globalThis.fetch;
  const log = typeof options.log === 'function' ? options.log : () => {};
  const timeoutMs = Math.max(5_000, Math.min(60_000, Number(options.timeoutMs) || 30_000));
  if (typeof fetchImpl !== 'function') throw new Error('authlib-injector indirmek için fetch desteği bulunamadı.');

  async function consumeWithTimeout(initialUrl, init, consume) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let current = new URL(initialUrl);
      if (current.protocol !== 'https:' || !ALLOWED_DOWNLOAD_HOSTS.has(current.hostname.toLowerCase())) {
        throw new Error('authlib-injector isteği izin verilmeyen HTTPS alan adına gidiyor.');
      }
      for (let redirects = 0; redirects <= 4; redirects++) {
        const response = await fetchImpl(current.toString(), {
          ...(init || {}),
          redirect: 'manual',
          signal: controller.signal,
          headers: { 'User-Agent': 'Lamanor-Launcher-AuthlibInjector/1.0', ...(init && init.headers || {}) }
        });
        if ([301, 302, 303, 307, 308].includes(response.status)) {
          const location = response.headers && response.headers.get && response.headers.get('location');
          if (!location || redirects === 4) throw new Error('authlib-injector yönlendirme sınırını aştı.');
          const next = new URL(location, current);
          if (next.protocol !== 'https:' || !ALLOWED_DOWNLOAD_HOSTS.has(next.hostname.toLowerCase()) || next.username || next.password) {
            throw new Error('authlib-injector yönlendirmesi izin verilmeyen bir HTTPS alan adına gitti.');
          }
          current = next;
          continue;
        }
        if (!response.ok) throw new Error(`authlib-injector isteği başarısız (HTTP ${response.status}).`);
        return await consume(response, current);
      }
      throw new Error('authlib-injector güvenli yönlendirme tamamlanamadı.');
    } catch (error) {
      if (error && error.name === 'AbortError') throw new Error('authlib-injector isteği zaman aşımına uğradı.');
      throw error;
    } finally { clearTimeout(timer); }
  }

  const providerMetadataCache = new Map();

  async function getProviderMetadata(apiRoot) {
    const normalizedRoot = normalizeProviderApiRoot(apiRoot);
    const cached = providerMetadataCache.get(normalizedRoot);
    if (cached && Date.now() - cached.fetchedAt < 15 * 60 * 1000) return { ...cached.result, cached: true };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`${normalizedRoot}/`, {
        method: 'GET',
        redirect: 'error',
        signal: controller.signal,
        headers: { Accept: 'application/json', 'User-Agent': 'Lamanor-Launcher-AuthlibInjector/1.0' }
      });
      if (!response.ok) throw new Error(`Yggdrasil sağlayıcı metadata isteği başarısız (HTTP ${response.status}).`);
      const metadataText = await response.text();
      if (!metadataText || Buffer.byteLength(metadataText, 'utf8') > 16 * 1024) throw new Error('Yggdrasil sağlayıcı metadata yanıtı boyut sınırını aşıyor.');
      let metadata;
      try { metadata = JSON.parse(metadataText); } catch (_) { throw new Error('Yggdrasil sağlayıcı metadata yanıtı geçerli JSON değil.'); }
      const verified = validateProviderMetadata(metadata);
      const result = {
        apiRoot: normalizedRoot,
        serverName: verified.serverName,
        skinDomains: verified.skinDomains,
        metadataBase64: Buffer.from(metadataText, 'utf8').toString('base64')
      };
      providerMetadataCache.set(normalizedRoot, { fetchedAt: Date.now(), result });
      return { ...result, cached: false };
    } catch (error) {
      if (error && error.name === 'AbortError') throw new Error('Yggdrasil sağlayıcı metadata isteği zaman aşımına uğradı.');
      throw error;
    } finally { clearTimeout(timer); }
  }

  async function ensure(providerApiRoot) {
    const providerMetadata = await getProviderMetadata(providerApiRoot);
    // Resolve the pinned cache path before asking the artifact service for
    // anything. A verified agent already on disk must remain usable during a
    // transient release-metadata outage. The provider metadata is still
    // fetched separately because it is specific to the selected account host.
    fs.mkdirSync(cacheDir, { recursive: true });
    const targetPath = path.join(cacheDir, `authlib-injector-${PINNED_RELEASE.version}-${PINNED_RELEASE.buildNumber}.jar`);
    try {
      const current = fs.readFileSync(targetPath);
      if (sha256(current) === PINNED_RELEASE.sha256) {
        validateJar(current);
        return { ok: true, path: targetPath, version: PINNED_RELEASE.version, buildNumber: PINNED_RELEASE.buildNumber, sha256: PINNED_RELEASE.sha256, metadataBase64: providerMetadata.metadataBase64, providerServerName: providerMetadata.serverName, cached: true };
      }
    } catch (_) { /* Missing, corrupt, or outdated cache will be replaced after verification. */ }

    const metadataPayload = await consumeWithTimeout(METADATA_URL, { headers: { Accept: 'application/json' } }, async metadataResponse => {
      const metadataText = await metadataResponse.text();
      if (metadataText.length > 128 * 1024) throw new Error('authlib-injector metadata yanıtı beklenenden büyük.');
      let metadata;
      try { metadata = JSON.parse(metadataText); } catch (_) { throw new Error('authlib-injector metadata JSON yanıtı geçersiz.'); }
      return { metadata, metadataText };
    });
    const release = validateMetadata(metadataPayload.metadata);
    // The Java agent needs the selected Yggdrasil provider metadata, not the
    // artifact download metadata. That distinct document was fetched above.
    const bytes = await consumeWithTimeout(release.downloadUrl, { headers: { Accept: 'application/java-archive, application/octet-stream' } }, async response => {
      const declared = Number(response.headers && response.headers.get && response.headers.get('content-length'));
      if (Number.isFinite(declared) && (declared < 50 * 1024 || declared > MAX_JAR_BYTES)) throw new Error('authlib-injector indirme boyutu geçersiz.');
      const arrayBuffer = await response.arrayBuffer();
      if (arrayBuffer.byteLength > MAX_JAR_BYTES) throw new Error('authlib-injector JAR boyutu sınırı aşıyor.');
      return Buffer.from(arrayBuffer);
    });
    if (sha256(bytes) !== release.sha256) throw new Error('authlib-injector SHA-256 doğrulaması başarısız; dosya çalıştırılmadı.');
    validateJar(bytes);
    const tempPath = `${targetPath}.${process.pid}.${Date.now()}.part`;
    try {
      fs.writeFileSync(tempPath, bytes, { flag: 'wx', mode: 0o600 });
      fs.renameSync(tempPath, targetPath);
    } catch (error) {
      try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch (_) {}
      throw error;
    }
    log(`[AUTHLIB-INJECTOR] Doğrulanmış sürüm hazır: ${release.version} / build ${release.buildNumber} / sha256=${release.sha256}`);
    return { ok: true, path: targetPath, version: release.version, buildNumber: release.buildNumber, sha256: release.sha256, metadataBase64: providerMetadata.metadataBase64, providerServerName: providerMetadata.serverName, cached: false };
  }

  return { ensure, getProviderMetadata, cacheDir };
}

module.exports = { PINNED_RELEASE, METADATA_URL, ALLOWED_PROVIDER_API_ROOTS, validateMetadata, validateProviderMetadata, normalizeProviderApiRoot, validateJar, createAuthlibInjectorManager };
