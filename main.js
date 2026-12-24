/**
 * Lamanor Launcher - Main Process (Node.js / Electron)
 * Tüm sistem erişimi, Minecraft kurulumu/başlatma, Java tespiti, dosya işlemleri burada.
 *
 * Başlatma hattı (launch pipeline):
 *   1) Sürüm meta'sı çözülür (inheritsFrom zinciri dahil)
 *   2) Eksik dosyalar indirilir ve SHA-1 ile doğrulanır
 *      (client jar, kütüphaneler, natives-windows jar'ları, asset index + asset objects, log4j config)
 *   3) Natives JAR'ları gerçekten ZIP'ten çıkarılır (zip-slip korumalı)
 *   4) Sürümün istediği Java major bulunur (8 / 16+ / 17 / 21)
 *   5) JVM + oyun argümanları Mojang formatına göre kurulur ve süreç başlatılır
 *   6) stdout/stderr oyun günlüğüne akıtılır, çıkış kodu renderer'a bildirilir
 */
const { app, BrowserWindow, ipcMain, shell, Tray, Menu, nativeImage, screen, clipboard, dialog, net, safeStorage } = require("electron");
const path = require("path");
const fs = require("fs");
const https = require("https");
const http = require("http");
const zlib = require("zlib");
const os = require("os");
const { spawn, execSync, execFileSync } = require("child_process");
const crypto = require("crypto");
const { fileURLToPath } = require("node:url");
const { parseSemVer, compareSemVer } = require("./src/semver");
const { resolveSafeZipEntry } = require("./src/safe-zip-path");
const { ensureProfileLayout } = require("./src/instance-profile");
const { parseJarMetadataEntries } = require("./src/mod-metadata");
const { SKIN_RESOURCE_PACK_FILE, SKIN_RESOURCE_PACK_ENTRY, setManagedSkinPack, parseResourcePackList, skinTextureTargets } = require("./src/skin-resource-pack");
const { normalizeUpdateChannel } = require('./src/update-channel');
const { isSafeMinecraftUsername, getLocalSkinPaths, prioritizeLocalSkinConfig } = require('./src/local-skin-engine');
const { getSkinRuntimeCapability } = require("./src/skin-runtime-policy");
const { VANILLA_FALLBACK_ENGINE, resolveSkinApplyPlan, shouldInjectVanillaSkinRuntime } = require('./src/skin-apply-policy');
const { getShaderRuntimePlan, selectCompatibleModrinthVersion } = require('./src/shader-runtime-policy');
const { normalizeBaseUrl: normalizeSkinCatalogBaseUrl, validateSkinCatalog, filterSkinCatalog, MAX_CATALOG_BYTES, sha256Hex } = require('./src/skin-catalog');
const { createMinecraftAccountManager } = require('./src/minecraft-account');
const { createPublicSkinService } = require('./src/public-skin-service');
const { createSkinProfileStore, offlineUuid: skinOfflineUuid } = require('./src/skin-profile-store');
const { createYggdrasilAccountManager } = require('./src/yggdrasil-account');
const { createAuthlibInjectorManager } = require('./src/authlib-injector');
const { createAuthSelectionManager } = require('./src/auth-selection');
const { createLamanorSkinNetworkManager } = require('./src/lamanor-skin-network');
const { resolveOnlineLaunchIdentity } = require('./src/minecraft-launch-auth');
const { atomicWriteLoaderProfile, findInstalledLoaderProfile, validateInstallerJar } = require("./src/loader-install");
const { importManualJars } = require('./src/manual-mod-import');
let autoUpdaterInstance = null;
try { autoUpdaterInstance = require("electron-updater").autoUpdater; } catch (updaterLoadError) { /* npm install / packaged dependency check reports this clearly when update is requested. */ }

// ── GPU cache hatasını önle: Electron userData'sını .minecraft dışında tut ──
// Bu satır app.whenReady'den ÖNCE çalışmalıdır.
(function fixUserDataPath() {
  try {
    const appData = process.env.APPDATA || process.env.HOME || os.homedir();
    const correctPath = path.join(appData, "Lamanor Launcher", "electron-cache");
    app.setPath("userData", correctPath);
    fs.mkdirSync(correctPath, { recursive: true });
  } catch (e) { /* kritik değil; devam et */ }
})();

// ── Güvenlik sabitleri ───────────────────────────────────────────────
const SAFE_VERSION_ID = /^[A-Za-z0-9_.-]+$/;
const MAX_VERSION_LEN = 64;
const MAX_SKIN_BYTES = 5 * 1024 * 1024;
const MAX_DOWNLOAD_BYTES = 1024 * 1024 * 1024; // 1 GB tek dosya üst sınırı
const SAFE_USERNAME = /^[A-Za-z0-9_]{3,16}$/;
const ALLOWED_JVM_PREFIXES = ["-Xmx", "-Xms", "-Xss", "-XX:", "-XX:+", "-XX:-", "-D"];
const BAD_JVM_PREFIXES = [
  "-agentlib", "-agentpath", "-Xbootclasspath", "-Xrun", "-jar", "-cp", "-classpath",
  "-XX:+AllowUserSignalHandlers", "-XX:+TraceClassLoading", "-javaagent", "-splash",
];

const LAUNCHER_VERSION = require("./package.json").version;
const LAMANOR_BUILD_ID = `${LAUNCHER_VERSION}-patch39-lamanor-skin-network`; 
const BRAND = "LamanorLauncher";
const UA_HEADER = { "User-Agent": `Dufiyy/Lamanor-Launcher/${LAUNCHER_VERSION} (contact@lamanor.net)` };

// Geri bildirim Discord'a doğrudan gönderilmez. Launcher yalnızca Vercel
// Function adresine istek yapar; Discord webhook'u Vercel Environment Variables
// içinde kalır ve hiçbir zaman EXE/renderer içine alınmaz.
function getFeedbackApiUrl() {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, "src", "remote-config.json"), "utf8"));
    const candidate = String(process.env.LAMANOR_FEEDBACK_API_URL || cfg.feedbackApiUrl || "").trim();
    if (!candidate || /PLACEHOLDER|CHANGE-ME/i.test(candidate)) return "";
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) return "";
    if (!parsed.hostname.toLowerCase().endsWith(".vercel.app") || parsed.pathname !== "/api/feedback") return "";
    return parsed.toString();
  } catch (e) { return ""; }
}
const FEEDBACK_API_URL = getFeedbackApiUrl();
const MAX_FEEDBACK_IMAGE_BYTES = 2 * 1024 * 1024;

const MANIFEST_URLS = [
  "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json",
  "https://launchermeta.mojang.com/mc/game/version_manifest_v2.json",
];
const RESOURCE_HOST = "https://resources.download.minecraft.net";
const LIBRARY_FALLBACK_HOST = "https://libraries.minecraft.net";

// ── Yollar ───────────────────────────────────────────────────────────
function getPaths() {
  const appData = process.env.APPDATA || process.env.HOME;
  const mcDir = path.join(appData, ".minecraft");
  return {
    MC_DIR: mcDir,
    VERSIONS_DIR: path.join(mcDir, "versions"),
    LIBRARIES_DIR: path.join(mcDir, "libraries"),
    ASSETS_DIR: path.join(mcDir, "assets"),
    RUNTIME_DIR: path.join(mcDir, "runtime"),
    DATA_DIR: path.join(appData, "Lamanor Launcher", "data"),
    SKINS_DIR: path.join(appData, "Lamanor Launcher", "data", "skins"),
    LOGS_DIR: path.join(appData, "Lamanor Launcher", "logs"),
    CACHE_DIR: path.join(appData, "Lamanor Launcher", "data", "cache"),
    INSTANCES_DIR: path.join(mcDir, "instances"),
  };
}

const P = getPaths();
// Microsoft yenileme jetonu varsa yalnızca işletim sistemi DPAPI/safeStorage ile şifreli biçimde saklanır.
[P.DATA_DIR, P.SKINS_DIR, P.LOGS_DIR, P.CACHE_DIR, P.VERSIONS_DIR, P.LIBRARIES_DIR, P.ASSETS_DIR].forEach(d => {
  fs.mkdirSync(d, { recursive: true });
});

// ── Log ──────────────────────────────────────────────────────────────
function log(msg) {
  const ts = new Date().toLocaleTimeString("tr-TR", { hour12: false });
  const line = `[${ts}] ${msg}\n`;
  try { fs.appendFileSync(path.join(P.LOGS_DIR, "lamanor.log"), line, "utf8"); } catch (e) {}
  console.log(line.trim());
}

function getConfiguredMicrosoftClientId() {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, "src", "remote-config.json"), "utf8"));
    const candidate = String(process.env.LAMANOR_MICROSOFT_CLIENT_ID || cfg.microsoftClientId || "").trim();
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(candidate) ? candidate : "";
  } catch (_) { return ""; }
}
const minecraftAccount = createMinecraftAccountManager({
  accountFile: path.join(P.DATA_DIR, "microsoft-account.json"),
  safeStorage,
  shell,
  http,
  getClientId: getConfiguredMicrosoftClientId,
  log
});
const publicSkinService = createPublicSkinService({ cacheDir: path.join(P.CACHE_DIR, 'public-skins') });
// Görünüm seçimi tek bir global active_skin.json kaydına değil, sağlayıcı + UUID
// anahtarına bağlanır. Böylece aynı Windows kurulumundaki farklı oyuncular ayrılır.
const skinProfileStore = createSkinProfileStore({ rootDir: path.join(P.DATA_DIR, 'skin-profiles') });
const yggdrasilAccounts = createYggdrasilAccountManager({
  dataDir: path.join(P.DATA_DIR, 'yggdrasil'),
  safeStorage,
  log
});
const authlibInjector = createAuthlibInjectorManager({
  cacheDir: path.join(P.DATA_DIR, 'runtime', 'authlib-injector'),
  log
});
const authSelection = createAuthSelectionManager({ filePath: path.join(P.DATA_DIR, 'auth-selection.json') });
function getLamanorSkinNetworkApiUrl() {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'src', 'remote-config.json'), 'utf8'));
    return String(process.env.LAMANOR_SKIN_NETWORK_API_URL || cfg.skinNetworkApiUrl || '').trim();
  } catch (_) { return ''; }
}
const lamanorSkinNetwork = createLamanorSkinNetworkManager({
  filePath: path.join(P.DATA_DIR, 'lamanor-skin-network.enc'),
  safeStorage,
  getApiUrl: getLamanorSkinNetworkApiUrl,
  fetch: globalThis.fetch
});


function getSelectedAuthMode() {
  // Existing users with a connected Microsoft account retain the old default
  // behavior until they explicitly choose another account type in Skin Studio.
  if (fs.existsSync(authSelection.filePath)) return authSelection.read();
  // Ely.by/LittleSkin profili etkinse bunu varsayılan kabul et; Microsoft Client ID
  // yapılandırması alternatif sağlayıcıların kullanımını engellememelidir.
  try { if (yggdrasilAccounts.status().active) return 'yggdrasil'; } catch (_) {}
  try { if (minecraftAccount.status().connected && minecraftAccount.status().configured) return 'microsoft'; } catch (_) {}
  return 'offline';
}

function setSelectedAuthMode(mode) {
  const selected = String(mode || '').toLowerCase();
  if (selected === 'microsoft') {
    const status = minecraftAccount.status();
    if (!status.connected) throw new Error('Önce Microsoft hesabını bağlamalısın.');
    if (!status.configured) throw new Error('Microsoft Client ID yapılandırması eksik.');
  } else if (selected === 'yggdrasil') {
    const status = yggdrasilAccounts.status();
    if (!status.active) throw new Error('Önce Ely.by veya LittleSkin hesabını bağlayıp aktif profilini seçmelisin.');
  } else if (selected !== 'offline') {
    throw new Error('Desteklenmeyen hesap türü.');
  }
  const result = authSelection.write(selected);
  log(`[AUTH] Oyun hesap türü seçildi: ${selected}`);
  return result;
}

function resolveSkinIdentity(username, authMode = getSelectedAuthMode(), session = null) {
  const mode = String(authMode || 'offline').toLowerCase();
  if (mode === 'yggdrasil') {
    const active = yggdrasilAccounts.status().active;
    const profile = session && session.profile && typeof session.profile === 'object' ? session.profile : null;
    const providerId = String(session && session.providerId || active && active.id || '').toLowerCase();
    const uuid = String(profile && profile.id || active && active.uuid || '');
    const canonicalName = String(profile && profile.name || active && active.username || username || '').trim();
    if (!['ely.by', 'littleskin'].includes(providerId) || !uuid || !SAFE_USERNAME.test(canonicalName)) {
      throw new Error('Ely.by/LittleSkin skin kimliği doğrulanamadı. Önce doğru sağlayıcı profilini etkinleştir.');
    }
    return { providerId, uuid, username: canonicalName };
  }
  if (mode === 'microsoft') {
    const status = minecraftAccount.status();
    const profile = session && session.profile && typeof session.profile === 'object' ? session.profile : null;
    const uuid = String(profile && profile.id || status.uuid || '');
    const canonicalName = String(profile && profile.name || status.username || username || '').trim();
    if (!uuid || !SAFE_USERNAME.test(canonicalName)) throw new Error('Microsoft Minecraft UUID/oyuncu kimliği doğrulanamadı.');
    return { providerId: 'microsoft', uuid, username: canonicalName };
  }
  const canonicalName = String(username || '').trim();
  if (!SAFE_USERNAME.test(canonicalName)) throw new Error('Çevrimdışı skin kaydı için geçerli oyuncu adı gerekli.');
  return { providerId: 'offline', uuid: skinOfflineUuid(canonicalName), username: canonicalName };
}

function loadSkinForIdentity(username, authMode = getSelectedAuthMode(), session = null) {
  try { return skinProfileStore.load(resolveSkinIdentity(username, authMode, session)); }
  catch (_) { return null; }
}

function sendToRenderer(channel, payload) {
  try { mainWindow?.webContents.send(channel, payload); } catch (e) {}
}

function progress(stage, label, pct, done, total, channel = "progress", extra = {}) {
  // OYNA düğmesinin ilerlemesi yalnızca gerçek oyun başlatma hattına aittir.
  // Sürüm/loader kurulumu ve mod indirme ayrı kanallardan yayınlanır.
  sendToRenderer(channel, { stage, label, pct: Math.round(pct), done, total, ...extra });
}

// ── HTTP katmanı (yönlendirme + gzip + retry) ────────────────────────
function httpGetBuffer(url, timeoutMs = 30000, redirectsLeft = 5, maxBytes = MAX_DOWNLOAD_BYTES, onProgress = null) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch (e) { return reject(new Error("Geçersiz URL")); }
    if (u.protocol !== "https:" && u.protocol !== "http:") return reject(new Error("İzin verilmeyen protokol"));
    const lib = u.protocol === "https:" ? https : http;
    const req = lib.request(u, {
      method: "GET",
      headers: { ...UA_HEADER, "Accept-Encoding": "gzip, deflate, br", "Cache-Control": "no-cache, no-store, must-revalidate", "Pragma": "no-cache" },
      timeout: timeoutMs,
    }, (res) => {
      const status = res.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(status)) {
        const loc = res.headers.location;
        res.resume();
        if (!loc || redirectsLeft <= 0) return reject(new Error(`Yönlendirme hatası (${status})`));
        const nextUrl = new URL(loc, u);
        if (u.protocol === "https:" && nextUrl.protocol !== "https:") return reject(new Error("HTTPS indirme HTTP adresine yönlendirildi; güvenlik için reddedildi."));
        if (nextUrl.protocol !== "https:" && nextUrl.protocol !== "http:") return reject(new Error("İndirme yönlendirmesi izin verilmeyen protokole gidiyor."));
        const next = nextUrl.toString();
        return resolve(httpGetBuffer(next, timeoutMs, redirectsLeft - 1, maxBytes, onProgress));
      }
      if (status !== 200) {
        const errorChunks = [];
        let errorBytes = 0;
        res.on("data", chunk => {
          if (errorBytes < 4096) {
            const part = chunk.subarray(0, Math.max(0, 4096 - errorBytes));
            errorChunks.push(part);
            errorBytes += part.length;
          }
        });
        res.on("end", () => {
          let detail = Buffer.concat(errorChunks).toString("utf8").replace(/\s+/g, " ").trim();
          try {
            const parsed = JSON.parse(detail);
            detail = parsed.description || parsed.error || parsed.message || detail;
          } catch (_) {}
          const retryAfter = res.headers["retry-after"] ? ` · Retry-After=${res.headers["retry-after"]}` : "";
          reject(new Error(`HTTP ${status}${retryAfter}: ${detail || url}`));
        });
        res.on("error", reject);
        return;
      }
      const chunks = [];
      let received = 0;
      const contentLength = Number(res.headers["content-length"] || 0) || 0;
      if (typeof onProgress === "function") {
        try { onProgress({ received: 0, total: contentLength, percent: 0 }); } catch (_) {}
      }
      res.on("data", c => {
        received += c.length;
        if (typeof onProgress === "function") {
          try { onProgress({ received, total: contentLength, percent: contentLength > 0 ? Math.min(100, received / contentLength * 100) : null }); } catch (_) {}
        }
        if (received > maxBytes) {
          req.destroy();
          reject(new Error(`Yanıt boyut sınırı aşıldı (${Math.round(maxBytes / 1024)} KB)`));
          return;
        }
        chunks.push(c);
      });
      res.on("end", () => {
        let buf = Buffer.concat(chunks);
        const enc = String(res.headers["content-encoding"] || "").toLowerCase();
        try {
          if (enc === "gzip") buf = zlib.gunzipSync(buf);
          else if (enc === "deflate") buf = zlib.inflateSync(buf);
          else if (enc === "br") buf = zlib.brotliDecompressSync(buf);
        } catch (e) {
          // kodlanmamış gövde geldiğinde decode hatası normaldir; ham veriyi kullan
        }
        if (typeof onProgress === "function") {
          try { onProgress({ received, total: contentLength || received, percent: 100 }); } catch (_) {}
        }
        resolve(buf);
      });
      res.on("error", reject);
    });
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("İstek zaman aşımına uğradı")); });
    req.end();
  });
}

async function fetchBufferWithRetry(url, attempts = 3, timeoutMs = 30000, maxBytes = MAX_DOWNLOAD_BYTES, onProgress = null) {
  let lastErr = null;
  for (let i = 0; i < attempts; i++) {
    try { return await httpGetBuffer(url, timeoutMs, 5, maxBytes, onProgress); }
    catch (e) { lastErr = e; await new Promise(r => setTimeout(r, 400 * (i + 1))); }
  }
  throw lastErr || new Error("İndirme başarısız");
}

async function requestJson(url, timeoutMs = 15000) {
  const buf = await fetchBufferWithRetry(url, 2, timeoutMs);
  try {
    return JSON.parse(buf.toString("utf8"));
  } catch (error) {
    let host = "uzak sunucu";
    try { host = new URL(url).hostname; } catch (_) {}
    throw new Error(`${host} geçerli JSON döndürmedi: ${error.message}`);
  }
}

async function requestBuffer(url, timeoutMs = 60000, maxBytes = MAX_DOWNLOAD_BYTES, onProgress = null) {
  return fetchBufferWithRetry(url, 2, timeoutMs, maxBytes, onProgress);
}

// ── SHA-1 ────────────────────────────────────────────────────────────
function sha1File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha1");
    const stream = fs.createReadStream(filePath);
    stream.on("data", data => hash.update(data));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}
function hashFile(filePath, algorithm = "sha256") {
  if (!['sha1', 'sha256', 'sha512'].includes(String(algorithm))) throw new Error('Desteklenmeyen dosya özeti algoritması.');
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash(algorithm);
    const stream = fs.createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}
function sha1Buffer(buf) { return crypto.createHash("sha1").update(buf).digest("hex"); }

// Büyük oyun dosyaları belleğe alınmadan diske akıtılır. Her deneme benzersiz
// .part dosyası kullanır; doğrulama tamamlanmadan hedef dosya görünür hâle gelmez.
function downloadUrlToTempFile(rawUrl, tempPath, options = {}, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(String(rawUrl)); } catch (_) { reject(new Error('İndirme adresi geçersiz.')); return; }
    if (url.protocol !== 'https:') { reject(new Error('İndirme yalnızca HTTPS üzerinden yapılabilir.')); return; }
    const timeoutMs = Math.max(5000, Number(options.timeoutMs) || 60000);
    const maxBytes = Math.max(1, Number(options.maxBytes) || MAX_DOWNLOAD_BYTES);
    const req = https.get(url, {
      headers: { ...UA_HEADER, 'Accept-Encoding': 'identity', 'Cache-Control': 'no-cache' },
      timeout: timeoutMs
    }, (res) => {
      const status = Number(res.statusCode) || 0;
      if ([301, 302, 303, 307, 308].includes(status)) {
        const location = res.headers.location;
        res.resume();
        if (!location || redirectsLeft <= 0) { reject(new Error(`İndirme yönlendirmesi başarısız (HTTP ${status}).`)); return; }
        let next;
        try { next = new URL(location, url); } catch (_) { reject(new Error('İndirme yönlendirmesi geçersiz.')); return; }
        if (next.protocol !== 'https:') { reject(new Error('HTTPS indirme güvenli olmayan adrese yönlendirildi.')); return; }
        if (Array.isArray(options.allowedHosts) && options.allowedHosts.length) {
          const hostAllowed = options.allowedHosts.some(host => next.hostname === host || next.hostname.endsWith(`.${host}`));
          if (!hostAllowed) { reject(new Error('İndirme güvenilmeyen bir alan adına yönlendirildi.')); return; }
        }
        downloadUrlToTempFile(next.toString(), tempPath, options, redirectsLeft - 1).then(resolve, reject);
        return;
      }
      if (status !== 200) {
        const chunks = []; let bytes = 0;
        res.on('data', chunk => { if (bytes < 4096) { const part = chunk.subarray(0, 4096 - bytes); chunks.push(part); bytes += part.length; } });
        res.on('end', () => reject(new Error(`İndirme HTTP ${status}: ${Buffer.concat(chunks).toString('utf8').replace(/\s+/g, ' ').slice(0, 240)}`)));
        res.on('error', reject);
        return;
      }

      const declaredSize = Number(res.headers['content-length']) || 0;
      if (declaredSize > maxBytes) { res.destroy(); reject(new Error(`İndirilecek dosya ${maxBytes} bayt sınırını aşıyor.`)); return; }
      const hashNames = Object.keys(options.hashes || {}).filter(name => ['sha1', 'sha256', 'sha512'].includes(name) && /^[a-f0-9]+$/i.test(String(options.hashes[name] || '')));
      const hashers = Object.fromEntries(hashNames.map(name => [name, crypto.createHash(name)]));
      const output = fs.createWriteStream(tempPath, { flags: 'wx' });
      let received = 0; let settled = false;
      const cleanup = () => { try { output.destroy(); } catch (_) {} try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch (_) {} };
      const fail = error => { if (settled) return; settled = true; cleanup(); reject(error instanceof Error ? error : new Error(String(error))); };
      res.on('data', chunk => {
        if (settled) return;
        received += chunk.length;
        if (received > maxBytes) { fail(new Error(`İndirilen dosya ${maxBytes} bayt sınırını aşıyor.`)); res.destroy(); return; }
        for (const hasher of Object.values(hashers)) hasher.update(chunk);
        if (typeof options.onProgress === 'function') {
          try { options.onProgress({ received, total: declaredSize || Number(options.sizeHint) || 0, percent: declaredSize ? Math.min(100, received / declaredSize * 100) : null }); } catch (_) {}
        }
      });
      res.on('error', fail);
      output.on('error', fail);
      output.on('finish', () => {
        if (settled) return;
        try {
          if (received <= 0) throw new Error('İndirilen dosya boş.');
          const expectedSize = Number(options.sizeHint) || declaredSize;
          if (expectedSize > 0 && received !== expectedSize) throw new Error(`Boyut uyuşmuyor: ${path.basename(tempPath)} (${received}/${expectedSize}).`);
          const actualHashes = {};
          for (const name of hashNames) {
            actualHashes[name] = hashers[name].digest('hex').toLowerCase();
            if (actualHashes[name] !== String(options.hashes[name]).toLowerCase()) throw new Error(`${name.toUpperCase()} doğrulaması başarısız: ${path.basename(tempPath)}.`);
          }
          if (options.requireHash && !hashNames.length) throw new Error('Kaynak SHA-1/SHA-256/SHA-512 özeti sağlamadı; dosya güvenlik nedeniyle kurulmadı.');
          settled = true;
          if (typeof options.onProgress === 'function') { try { options.onProgress({ received, total: expectedSize || received, percent: 100 }); } catch (_) {} }
          resolve({ bytes: received, hashes: actualHashes });
        } catch (error) { fail(error); }
      });
      res.pipe(output);
    });
    req.on('error', error => { try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch (_) {} reject(error); });
    req.on('timeout', () => req.destroy(new Error('İndirme zaman aşımına uğradı.')));
  });
}

async function downloadVerifiedToDisk(url, dest, options = {}) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  let lastError = null;
  const attempts = Math.max(1, Math.min(5, Number(options.attempts) || 3));
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const tempPath = `${dest}.${process.pid}.${Date.now()}.${crypto.randomBytes(5).toString('hex')}.part`;
    try {
      const result = await downloadUrlToTempFile(url, tempPath, options);
      atomicReplaceFile(tempPath, dest);
      return result;
    } catch (error) {
      lastError = error;
      try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch (_) {}
      if (attempt < attempts) await new Promise(resolve => setTimeout(resolve, 350 * attempt));
    }
  }
  throw lastError || new Error('Dosya indirilemedi.');
}

// Mojang dosyaları SHA-1 ile tanımlanır; bu sarmalayıcı eski çağrı noktalarını
// korurken indirmeyi stream + benzersiz geçici dosya + atomik değiştirmeye taşır.
async function downloadVerified(url, dest, sha1, sizeHint, onProgress = null) {
  const hashes = {};
  if (sha1) hashes.sha1 = String(sha1).toLowerCase();
  const result = await downloadVerifiedToDisk(url, dest, {
    hashes,
    sizeHint,
    maxBytes: MAX_DOWNLOAD_BYTES,
    timeoutMs: 90000,
    attempts: 3,
    onProgress
  });
  return result.bytes;
}

// ── Güvenlik Yardımcıları ────────────────────────────────────────────
function safeVersionId(vid) {
  if (!vid || typeof vid !== "string") return false;
  if (vid.length > MAX_VERSION_LEN) return false;
  if (vid === "." || vid === "..") return false;
  return SAFE_VERSION_ID.test(vid);
}
function safeSkinName(name) {
  let base = path.basename(String(name || "")).trim().replace(/ /g, "_");
  if (!base || base === "." || base === "..") base = "skin";
  base = base.replace(/[^A-Za-z0-9_.-]/g, "_");
  if (!base.toLowerCase().endsWith(".png")) base += ".png";
  return base;
}
function sanitizeJavaArgs(raw) {
  const list = Array.isArray(raw) ? raw : String(raw || "").split(/\s+/);
  return list.map(t => String(t).trim()).filter(t => {
    if (!t) return false;
    if (BAD_JVM_PREFIXES.some(b => t.startsWith(b))) return false;
    return ALLOWED_JVM_PREFIXES.some(p => t.startsWith(p));
  });
}

// ── ZIP okuma (dış bağımlılık yok; natives DLL'lerini çıkarır) ───────
function extractZipInto(zipPath, destDir) {
  const buf = fs.readFileSync(zipPath);
  // EOCD kaydını bul
  let eocd = -1;
  const minEocd = Math.max(0, buf.length - 22 - 65536);
  for (let i = buf.length - 22; i >= minEocd; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("ZIP EOCD bulunamadı");
  const entryCount = buf.readUInt16LE(eocd + 10);
  let ptr = buf.readUInt32LE(eocd + 16);

  fs.mkdirSync(destDir, { recursive: true });
  let extracted = 0;
  for (let n = 0; n < entryCount; n++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const method = buf.readUInt16LE(ptr + 10);
    const compSize = buf.readUInt32LE(ptr + 20);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localOff = buf.readUInt32LE(ptr + 42);
    const name = buf.slice(ptr + 46, ptr + 46 + nameLen).toString("utf8");
    ptr += 46 + nameLen + extraLen + commentLen;

    if (!name || name.endsWith("/")) continue;
    if (name.startsWith("META-INF/")) continue;
    if (/\.(SF|RSA|DSA|EC)$/i.test(path.basename(name))) continue;

    // ZIP-slip koruması: yalnızca dosya adı kullanılır
    const outPath = path.join(destDir, path.basename(name));
    if (path.dirname(outPath).toLowerCase() !== path.resolve(destDir).toLowerCase() &&
        path.dirname(outPath).toLowerCase() !== path.resolve(destDir)) {
      continue;
    }

    if (buf.readUInt32LE(localOff) !== 0x04034b50) continue;
    const lhNameLen = buf.readUInt16LE(localOff + 26);
    const lhExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lhNameLen + lhExtraLen;
    const comp = buf.slice(dataStart, dataStart + compSize);

    let data;
    if (method === 0) data = comp;
    else if (method === 8) data = zlib.inflateRawSync(comp);
    else continue;

    fs.writeFileSync(outPath, data);
    extracted++;
  }
  return extracted;
}

// ── Java Tespiti (sürüm farkındalıklı) ───────────────────────────────
const javaMajorCache = new Map();

function parseJavaMajorFromText(text) {
  const m = String(text || "").match(/version\s+"(?:1\.)?(\d+)/);
  return m ? parseInt(m[1], 10) : null;
}

function detectJavaMajor(javaExe) {
  if (!javaExe) return null;
  const key = String(javaExe).toLowerCase();
  if (javaMajorCache.has(key)) return javaMajorCache.get(key);
  let major = null;

  const dir = path.dirname(javaExe);
  const base = path.basename(javaExe);
  const probeExes = [javaExe];
  if (/^javaw\.exe$/i.test(base)) probeExes.push(path.join(dir, "java.exe"));

  for (const exe of probeExes) {
    try {
      if (!fs.existsSync(exe)) continue;
      // javaw/konsol yönlendirmesi güvenilir olmadığından çıktı cmd üzerinden birleştirilir
      const cmd = `cmd /d /s /c ""${exe}" -version 2>&1"`;
      const out = execSync(cmd, { timeout: 12000, encoding: "utf8", windowsHide: true });
      major = parseJavaMajorFromText(out);
      if (major) break;
    } catch (e) {
      major = parseJavaMajorFromText(String(e.stdout || "") + String(e.stderr || ""));
      if (major) break;
    }
  }

  // "release" dosyasından çıkar (ör. <javaHome>/release → JAVA_VERSION="21.0.2")
  if (major == null) {
    for (const rel of [path.join(dir, "..", "release"), path.join(dir, "release")]) {
      try {
        const txt = fs.readFileSync(rel, "utf8");
        const m = txt.match(/JAVA_VERSION="(?:1\.)?(\d+)/);
        if (m) { major = parseInt(m[1], 10); break; }
      } catch (e) {}
    }
  }

  javaMajorCache.set(key, major);
  return major;
}

function findJavaExeCandidates() {
  const found = [];
  const seen = new Set();
  const push = (p) => {
    try {
      if (!p) return;
      p = path.resolve(String(p).trim().replace(/^"|"$/g, ""));
      if (!fs.existsSync(p)) return;
      if (seen.has(p.toLowerCase())) return;
      seen.add(p.toLowerCase());
      found.push(p);
    } catch (e) {}
  };
  const pushDirBin = (d) => { push(path.join(d, "javaw.exe")); push(path.join(d, "java.exe")); };

  // 1) Ortam değişkenleri
  if (process.env.LANOR_JAVA) push(process.env.LANOR_JAVA);
  if (process.env.JAVA_HOME) pushDirBin(path.join(process.env.JAVA_HOME, "bin"));

  // 2) .minecraft/runtime (Mojang runtime'ları)
  (function walkRuntime(dir, depth) {
    if (depth > 6) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walkRuntime(full, depth + 1);
      else if (e.name === "javaw.exe" || e.name === "java.exe") push(full);
    }
  })(P.RUNTIME_DIR, 0);

  // 3) PATH
  for (const name of ["javaw.exe", "java.exe", "javaw", "java"]) {
    try {
      const out = execSync(`where ${name}`, { encoding: "utf8", timeout: 8000, windowsHide: true });
      for (const line of String(out).split(/\r?\n/)) if (line.trim()) push(line.trim());
    } catch (e) {}
  }

  // 4) Yaygın kurulum dizinleri
  const pf = process.env.ProgramFiles || "C:\\Program Files";
  const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const la = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  const bases = [
    path.join(pf, "Java"), path.join(pf86, "Java"),
    path.join(pf, "Eclipse Adoptium"), path.join(pf86, "Eclipse Adoptium"),
    path.join(pf, "Microsoft"), path.join(pf86, "Microsoft"),
    path.join(pf, "Zulu"), path.join(pf86, "Zulu"),
    path.join(pf, "Amazon Corretto"), path.join(pf86, "Amazon Corretto"),
    path.join(pf, "BellSoft"), path.join(pf86, "BellSoft"),
    path.join(pf, "Common Files", "Oracle", "Java"),
    path.join(pf86, "Common Files", "Oracle", "Java"),
    path.join(la, "Programs", "Eclipse Adoptium"),
    path.join(la, "Programs", "Eclipse Foundation"),
    path.join(la, "Programs", "Zulu"),
  ];
  for (const base of bases) {
    let dirs = [];
    try { dirs = fs.readdirSync(base, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => path.join(base, e.name)); }
    catch (e) { continue; }
    for (const d of dirs) {
      pushDirBin(path.join(d, "bin"));
      pushDirBin(path.join(d, "jre", "bin")); // eski Java 8 düzeni
    }
  }
  return found;
}

function javaRequiredMajor(meta) {
  const maj = meta?.javaVersion?.majorVersion;
  if (typeof maj === "number" && maj > 0) return maj;
  const comp = meta?.javaVersion?.component || "";
  if (comp.includes("legacy")) return 8;
  if (comp.includes("gamma")) return 21;
  return 17;
}

function findJavaFor(requiredMajor) {
  const cands = findJavaExeCandidates();
  const entries = cands
    .map(p => ({ path: p, major: detectJavaMajor(p) }))
    .filter(e => typeof e.major === "number");
  if (!entries.length) return null;

  if (requiredMajor <= 8) {
    const exact = entries.find(e => e.major === 8);
    return exact ? exact.path : null;
  }
  const ok = entries.filter(e => e.major >= requiredMajor).sort((a, b) => a.major - b.major);
  return ok.length ? ok[0].path : null;
}

function findJavaAny() {
  return findJavaFor(17) || findJavaFor(8);
}

// ══════════════════════════════════════════════════════════════════════════════
// ── Java Otomatik İndirme (Adoptium/Eclipse Temurin) ─────────────────────────
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Adoptium API'den Java JRE indirme URL'sini çeker.
 * Windows x64 için ZIP formatında JRE döner.
 */
async function fetchAdoptiumJreInfo(majorVersion) {
  const url = `https://api.adoptium.net/v3/assets/latest/${majorVersion}/hotspot?architecture=x64&image_type=jre&os=windows&vendor=eclipse`;
  try {
    const buf = await fetchBufferWithRetry(url, 2, 20000);
    const arr = JSON.parse(buf.toString("utf8"));
    if (!Array.isArray(arr) || !arr.length) return null;
    const f = arr[0];
    const pkg = f?.binary?.package;
    if (!pkg?.link) return null;
    return {
      major: majorVersion,
      name: f.release_name || `jdk-${majorVersion}`,
      url: pkg.link,
      size: pkg.size || 0,
      sha256: pkg.checksum || "",
    };
  } catch (e) {
    log(`fetchAdoptiumJreInfo Java ${majorVersion} hata: ${e.message}`);
    return null;
  }
}

/**
 * ZIP dosyasından gereksiz üst-dizin olmaksızın hedef klasöre çıkarır.
 * Adoptium ZIP'ler genellikle `jdk-21.0.x+N-jre/` gibi tek bir üst klasörle gelir;
 * bu klasörü atlar ve içeriği doğrudan destDir'e yazar.
 */
async function extractJreZip(zipPath, destDir) {
  const buf = fs.readFileSync(zipPath);

  // EOCD
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65536); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("JRE ZIP: EOCD bulunamadı");

  const entryCount = buf.readUInt16LE(eocd + 10);
  let ptr = buf.readUInt32LE(eocd + 16);

  // İlk geçişte üst-dizin prefix'ini bul
  let topPrefix = null;
  const entries = [];
  for (let n = 0; n < entryCount; n++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const method   = buf.readUInt16LE(ptr + 10);
    const compSize = buf.readUInt32LE(ptr + 20);
    const nameLen  = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commLen  = buf.readUInt16LE(ptr + 32);
    const localOff = buf.readUInt32LE(ptr + 42);
    const name     = buf.slice(ptr + 46, ptr + 46 + nameLen).toString("utf8");
    ptr += 46 + nameLen + extraLen + commLen;

    if (!topPrefix && name.endsWith("/") && !name.slice(0, -1).includes("/")) {
      topPrefix = name; // ilk üst-dizin: "jdk-21.0.x+N-jre/"
    }
    entries.push({ name, method, compSize, localOff });
  }

  fs.mkdirSync(destDir, { recursive: true });
  let extracted = 0;
  for (const e of entries) {
    // Üst-dizini strip et
    let relName = e.name;
    if (topPrefix && relName.startsWith(topPrefix)) relName = relName.slice(topPrefix.length);
    const isDirectory = relName.endsWith("/");
    if (isDirectory) relName = relName.slice(0, -1);
    if (!relName || relName === "/") continue; // Kök/boş ZIP girdisi.

    // ZIP-slip koruması: path-prefix karşılaştırması yerine gerçek göreli yolu denetle.
    const outPath = resolveSafeZipEntry(destDir, relName);
    if (!outPath) {
      log(`JRE ZIP güvenli olmayan girdiyi atladı: ${String(e.name).slice(0, 160)}`);
      continue;
    }
    if (isDirectory) {
      fs.mkdirSync(outPath, { recursive: true });
      continue;
    }

    const lo = e.localOff;
    if (buf.readUInt32LE(lo) !== 0x04034b50) continue;
    const lhNameLen  = buf.readUInt16LE(lo + 26);
    const lhExtraLen = buf.readUInt16LE(lo + 28);
    const dataStart  = lo + 30 + lhNameLen + lhExtraLen;
    const comp       = buf.slice(dataStart, dataStart + e.compSize);

    let data;
    if (e.method === 0)      data = comp;
    else if (e.method === 8) data = zlib.inflateRawSync(comp);
    else continue;

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, data);
    extracted++;
  }
  return extracted;
}

/**
 * Verilen major sürümün JRE'sini indirir ve .minecraft/runtime/<component>/ altına kurar.
 * İlerlemeyi "java-install-progress" kanalıyla renderer'a akıtır.
 * Başarılıysa javaw.exe yolunu döner, aksi halde null.
 */
async function downloadAndInstallJava(requiredMajor) {
  const compMap = {
    8:  "java-runtime-legacy",
    17: "java-runtime-gamma",
    21: "java-runtime-delta",
  };
  const component = compMap[requiredMajor] || `java-runtime-${requiredMajor}`;
  const destDir   = path.join(P.RUNTIME_DIR, component, "windows", component);

  const sendJavaProgress = (label, pct) => {
    sendToRenderer("java-install-progress", { label, pct: Math.round(pct), component, major: requiredMajor });
    // Java kurulumu kendi kanalını kullanır; OYNA çubuğunu yalnızca launch hattı günceller.
    log(`[Java ${requiredMajor}] ${label} (%${Math.round(pct)})`);
  };

  sendJavaProgress(`Java ${requiredMajor} JRE bilgileri alınıyor…`, 2);

  const info = await fetchAdoptiumJreInfo(requiredMajor);
  if (!info) throw new Error(`Java ${requiredMajor} indirme bilgisi alınamadı (Adoptium API)`);

  const sizeMb = (info.size / (1024 * 1024)).toFixed(0);
  sendJavaProgress(`Java ${requiredMajor} indiriliyor (${sizeMb} MB)…`, 5);

  const zipPath = path.join(P.CACHE_DIR, `jre-${requiredMajor}-temurin.zip`);

  // İndirme — ilerleme bilgisiyle
  await new Promise((resolve, reject) => {
    let u;
    try { u = new URL(info.url); } catch (e) { return reject(e); }
    const lib = u.protocol === "https:" ? https : http;
    const req = lib.get(u, { headers: UA_HEADER, timeout: 300000 }, (res) => {
      const total = parseInt(res.headers["content-length"] || "0", 10) || info.size || 1;
      let received = 0;
      const chunks = [];

      // Yönlendirme
      if ([301, 302, 303, 307, 308].includes(res.statusCode)) {
        res.resume();
        const loc = res.headers.location;
        if (!loc) return reject(new Error("Yönlendirme hedefi yok"));
        const newUrl = new URL(loc, u).toString();
        // Basit recursive yönlendirme
        const req2 = https.get(new URL(newUrl), { headers: UA_HEADER, timeout: 300000 }, (res2) => {
          const total2 = parseInt(res2.headers["content-length"] || "0", 10) || info.size || 1;
          let recv2 = 0;
          const ch2 = [];
          res2.on("data", c => { ch2.push(c); recv2 += c.length; sendJavaProgress(`Java ${requiredMajor} indiriliyor…`, 5 + Math.min(55, (recv2 / total2) * 55)); });
          res2.on("end", () => { const data = Buffer.concat(ch2); fs.writeFileSync(zipPath, data); resolve(); });
          res2.on("error", reject);
        });
        req2.on("error", reject);
        return;
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode}: ${info.url}`)); }

      res.on("data", c => {
        chunks.push(c);
        received += c.length;
        sendJavaProgress(`Java ${requiredMajor} indiriliyor…`, 5 + Math.min(55, (received / total) * 55));
      });
      res.on("end", () => { fs.writeFileSync(zipPath, Buffer.concat(chunks)); resolve(); });
      res.on("error", reject);
    });
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("İndirme zaman aşımı")); });
  });

  // SHA-256 doğrula
  if (info.sha256) {
    sendJavaProgress("İndirilen dosya doğrulanıyor…", 62);
    const hash = crypto.createHash("sha256").update(fs.readFileSync(zipPath)).digest("hex");
    if (hash.toLowerCase() !== info.sha256.toLowerCase()) {
      try { fs.unlinkSync(zipPath); } catch (e) {}
      throw new Error(`Java JRE SHA-256 doğrulaması başarısız (beklenen: ${info.sha256.slice(0,16)}…)`);
    }
  }

  sendJavaProgress(`Java ${requiredMajor} kuruluyor…`, 65);
  fs.mkdirSync(destDir, { recursive: true });

  // Önceki kurulumu temizle
  try {
    for (const f of fs.readdirSync(destDir)) {
      try { fs.rmSync(path.join(destDir, f), { recursive: true, force: true }); } catch (e) {}
    }
  } catch (e) {}

  const count = await extractJreZip(zipPath, destDir);
  sendJavaProgress(`Java ${requiredMajor} çıkarıldı (${count} dosya)`, 92);

  // ZIP'i sil
  try { fs.unlinkSync(zipPath); } catch (e) {}

  // javaw.exe'yi bul
  javaMajorCache.clear();
  const javaExe = findJavaFor(requiredMajor);
  if (!javaExe) throw new Error(`Java ${requiredMajor} kuruldu ama javaw.exe bulunamadı`);

  sendJavaProgress(`Java ${requiredMajor} hazır`, 100);
  log(`Java ${requiredMajor} başarıyla kuruldu: ${javaExe}`);
  return javaExe;
}

/**
 * Java'yı bul; yoksa veya yetersizse indir+kur.
 * Sadece "Otomatik" seçili olduğunda (javaExe=null) çalışır.
 */
async function ensureJavaForVersion(requiredMajor, explicitJavaExe) {
  // Kullanıcı manuel Java seçtiyse kontrol et
  if (explicitJavaExe && fs.existsSync(String(explicitJavaExe))) {
    const selectedMajor = detectJavaMajor(String(explicitJavaExe));
    if (selectedMajor !== null && selectedMajor >= requiredMajor) return String(explicitJavaExe);
    // Yetersizse otomatik moda düş (kullanıcıya bildir ve indirmeye geç)
    log(`Manuel seçili Java ${selectedMajor} < gereken ${requiredMajor}; otomatik indirmeye geçiliyor.`);
  }

  // Sistemde uygun Java var mı?
  let found = findJavaFor(requiredMajor);
  if (found) return found;

  // Yok → otomatik indir
  log(`Java ${requiredMajor} bulunamadı; Adoptium'dan otomatik indiriliyor…`);
  return await downloadAndInstallJava(requiredMajor);
}

// IPC: Java indirme isteğini manuel tetikleme (ayarlar ekranı veya açılış)
ipcMain.handle("ensure-java", async (_, requiredMajor) => {
  try {
    const major = Number(requiredMajor) || 21;
    const javaExe = await ensureJavaForVersion(major, null);
    return { ok: true, javaExe, major };
  } catch (e) {
    log(`ensure-java hata: ${e.message}`);
    return { ok: false, error: e.message };
  }
});

// ── Sürüm Manifest ───────────────────────────────────────────────────
async function loadVersionManifest(offline = false) {
  const cachePath = path.join(P.VERSIONS_DIR, "version_manifest_v2.json");
  if (!offline) {
    for (const url of MANIFEST_URLS) {
      try {
        const buf = await fetchBufferWithRetry(url, 2, 15000);
        const data = JSON.parse(buf.toString("utf8"));
        fs.writeFileSync(cachePath, JSON.stringify(data), "utf8");
        return data;
      } catch (e) { log(`Manifest hatası (${new URL(url).host}): ${e.message}`); }
    }
  }
  if (fs.existsSync(cachePath)) {
    try { return JSON.parse(fs.readFileSync(cachePath, "utf8")); } catch (e) {}
  }
  return null;
}

async function findManifestEntry(vid) {
  const man = await loadVersionManifest(false);
  const list = man?.versions || [];
  return list.find(v => v.id === vid) || null;
}

async function ensureVersionJson(vid) {
  const jsonPath = path.join(P.VERSIONS_DIR, vid, vid + ".json");
  if (fs.existsSync(jsonPath)) {
    try { JSON.parse(fs.readFileSync(jsonPath, "utf8")); return jsonPath; } catch (e) {}
  }
  const entry = await findManifestEntry(vid);
  if (!entry?.url) throw new Error(`Sürüm bulunamadı: ${vid} (manifest'te yok)`);
  fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
  const buf = await fetchBufferWithRetry(entry.url, 3, 30000);
  JSON.parse(buf.toString("utf8")); // geçerli JSON olduğundan emin ol
  fs.writeFileSync(jsonPath, buf);
  return jsonPath;
}

// inheritsFrom zinciri dahil birleştirilmiş meta döndürür
async function resolveVersionMeta(vid) {
  const chain = [];
  const seen = new Set();
  let currentId = vid;
  while (currentId && !seen.has(currentId)) {
    seen.add(currentId);
    if (!safeVersionId(currentId)) throw new Error("Geçersiz sürüm kimliği");
    await ensureVersionJson(currentId);
    const meta = JSON.parse(fs.readFileSync(path.join(P.VERSIONS_DIR, currentId, currentId + ".json"), "utf8"));
    chain.push(meta);
    currentId = meta.inheritsFrom || null;
  }
  const oldestFirst = chain.slice().reverse();
  const merged = {};
  for (const m of oldestFirst) Object.assign(merged, m);
  merged.libraries = oldestFirst.flatMap(m => m.libraries || []);
  // Fabric/Quilt tarzı maven kütüphanelerini launcher formatına çevir
  normalizeLoaderLibraries(merged.libraries);
  return { merged, chain: oldestFirst };
}

// ── Yükleyici (loader) kütüphane normalizasyonu ──────────────────────
// Fabric profil JSON'ları kütüphaneleri { name, url, sha1, size } biçiminde
// verir; Mojang formatı ise downloads.artifact.{path,url,size,sha1} ister.
// Bu fonksiyon eksik biçimi Mojang formatına dönüştürür.
function mavenArtifactPathFromName(name) {
  const parts = String(name || "").split(":");
  if (parts.length < 3) return null;
  const [group, artifact, version, classifier] = parts;
  const g = group.replace(/\./g, "/");
  const file = classifier
    ? `${artifact}-${version}-${classifier}.jar`
    : `${artifact}-${version}.jar`;
  return `${g}/${artifact}/${version}/${file}`;
}

function normalizeLoaderLibraries(libs) {
  if (!Array.isArray(libs)) return;
  for (const lib of libs) {
    if (!lib || !lib.name) continue;
    if (lib.downloads?.artifact?.path) continue; // zaten Mojang biçimi
    const mvnPath = mavenArtifactPathFromName(lib.name);
    if (!mvnPath) continue;
    const base = String(lib.url || "https://maven.fabricmc.net/");
    lib.downloads = lib.downloads || {};
    lib.downloads.artifact = {
      path: mvnPath,
      url: base.replace(/\/?$/, "/") + mvnPath,
      size: Number(lib.size) || 0,
      sha1: lib.sha1 || null,
    };
  }
}

// ── Kurallar (kütüphane işletim sistemi eşleşmesi) ───────────────────
function ruleAllows(rule, osName, osArch) {
  if (!rule) return true;
  const os = rule.os || {};
  if (os.name && os.name !== osName) return false;
  if (os.arch) {
    const want = os.arch === "x86" ? "32" : "64";
    if (want !== (osArch === "x86" ? "32" : "64")) return false;
  }
  return true;
}
function libAllowedOnWindows(lib) {
  if (!Array.isArray(lib.rules) || !lib.rules.length) return true;
  let allowed = false;
  for (const r of lib.rules) {
    const isMatch = Object.keys(r.os || {}).length === 0 || ruleAllows(r, "windows", "x86_64");
    if (isMatch) allowed = r.action === "allow";
  }
  return allowed;
}
function windowsNativesKey(lib) {
  const nat = lib.natives || {};
  let key = nat["windows"] || nat["windows-64"] || null;
  if (process.arch === "arm64" && nat["windows-arm64"]) key = nat["windows-arm64"];
  if (!key) return null;
  return String(key).replace("${arch}", "64");
}

// Bir kütüphane için Windows natives JAR'larını bulur.
// Modern (1.20.5+) manifest: natives, kural tabanlı düz artifact'lardır.
// Eski manifestler: downloads.classifiers["natives-windows"].
function nativesJarEntries(lib) {
  const out = [];
  const dl = lib.downloads || {};
  const art = dl.artifact;
  if (art?.path && /-natives-windows(?:-[a-z0-9_]+)?\.jar$/i.test(art.path)) {
    const isArm = /arm64/i.test(art.path);
    if (!isArm || process.arch === "arm64") out.push(art);
  }
  const nKey = windowsNativesKey(lib);
  if (nKey) {
    const nat = (dl.classifiers || {})[nKey];
    if (nat?.path) out.push(nat);
  }
  return out;
}

// ── Yüklü Sürümleri Listele ──────────────────────────────────────────
function getInstalledVersions() {
  const result = [];
  if (!fs.existsSync(P.VERSIONS_DIR)) return result;
  for (const d of fs.readdirSync(P.VERSIONS_DIR)) {
    if (!safeVersionId(d)) continue;
    const jf = path.join(P.VERSIONS_DIR, d, d + ".json");
    if (!fs.existsSync(jf)) continue;
    try {
      const meta = JSON.parse(fs.readFileSync(jf, "utf8"));
      const jar = path.join(P.VERSIONS_DIR, d, d + ".jar");
      let sizeMb = "";
      try { sizeMb = (fs.statSync(jar).size / (1024 * 1024)).toFixed(0) + " MB"; } catch (e) {}

      // Kurulu bayrağı: sürüm JAR'ı yoksa ama inheritsFrom ile bağlandığı
      // vanilla ana sürümün JAR'ı mevcutsa (Fabric/Forge/NeoForge modeli)
      // kurulum tam sayılır — oyun classpath'e ana JAR'ı dahil eder.
      const inheritsId = String(meta.inheritsFrom || "").toLowerCase();
      const parentJarOk = inheritsId &&
        fs.existsSync(path.join(P.VERSIONS_DIR, inheritsId, inheritsId + ".jar"));
      const installedOk = fs.existsSync(jar) || parentJarOk;
      // Yalnızca başlatılabilir yerel kurulumları göster. JSON klasörünün tek
      // başına var olması kurulumun tamamlandığı anlamına gelmez.
      if (!installedOk) continue;

      // ── Loader tespiti ─────────────────────────────────────────────────
      // Sürüm JSON'undaki id, mainClass ve libraries alanlarından gerçek
      // loader'ı (Vanilla/Fabric/Forge/NeoForge/Quilt/LiteLoader) tespit et.
      let loader = "Vanilla";
      const mcId     = String(meta.id || d).toLowerCase();
      const mainCls  = String(meta.mainClass || "").toLowerCase();
      const inherits = String(meta.inheritsFrom || "").toLowerCase();
      const libNames = (meta.libraries || []).map(lib => String(lib.name || "").toLowerCase());
      const hasLib   = (kw) => libNames.some(n => n.includes(kw));

      if (mcId.includes("neoforge") || mainCls.includes("neoforge") || hasLib("neoforge")) {
        loader = "NeoForge";
      } else if (mcId.includes("fabric") || mainCls.includes("fabric") || hasLib("fabricloader") || hasLib("fabric-loader")) {
        loader = "Fabric";
      } else if (mcId.includes("quilt") || mainCls.includes("quilt") || hasLib("quilt_loader") || hasLib("quiltloader")) {
        loader = "Quilt";
      } else if (
        mcId.includes("forge") || mainCls.includes("forge") || hasLib("minecraftforge") ||
        hasLib("net.minecraftforge") || inherits.length > 0 && mcId.includes("forge")
      ) {
        loader = "Forge";
      } else if (mcId.includes("liteloader") || mainCls.includes("liteloader")) {
        loader = "LiteLoader";
      } else if (inherits.length > 0) {
        // inheritsFrom varsa ve yukarıdakiler eşleşmediyse kaynak sürüm JSON'unu kontrol et
        const parentJf = path.join(P.VERSIONS_DIR, inherits, inherits + ".json");
        if (fs.existsSync(parentJf)) {
          try {
            const parentMeta = JSON.parse(fs.readFileSync(parentJf, "utf8"));
            const parentId = String(parentMeta.id || inherits).toLowerCase();
            const parentCls = String(parentMeta.mainClass || "").toLowerCase();
            if (parentId.includes("neoforge") || parentCls.includes("neoforge")) loader = "NeoForge";
            else if (parentId.includes("fabric") || parentCls.includes("fabric")) loader = "Fabric";
            else if (parentId.includes("quilt") || parentCls.includes("quilt")) loader = "Quilt";
            else if (parentId.includes("forge") || parentCls.includes("forge")) loader = "Forge";
          } catch (e) {}
        }
      }

      result.push({
        id: meta.id || d,
        type: meta.type || "release",
        installed: installedOk,
        loader,
        dir: path.join(P.VERSIONS_DIR, d),
        size: sizeMb,
      });
    } catch (e) {}
  }
  // Vanilla sürümleri önce, ardından mod yükleyicileri
  return result.sort((a, b) => {
    const order = { Vanilla: 0, Fabric: 1, Forge: 2, NeoForge: 3, Quilt: 4, LiteLoader: 5 };
    const oa = order[a.loader] ?? 9, ob = order[b.loader] ?? 9;
    if (oa !== ob) return oa - ob;
    return b.id.localeCompare(a.id);
  });
}

// ── Natives Çıkar (gerçek ZIP okuma) ─────────────────────────────────
async function extractNatives(vid) {
  if (!safeVersionId(vid)) throw new Error("Geçersiz sürüm kimliği");
  const nativesDir = path.join(P.VERSIONS_DIR, vid, "natives");
  const { merged } = await resolveVersionMeta(vid);

  fs.mkdirSync(nativesDir, { recursive: true });
  for (const f of fs.readdirSync(nativesDir)) {
    try { fs.unlinkSync(path.join(nativesDir, f)); } catch (e) {}
  }

  let count = 0;
  for (const lib of (merged.libraries || [])) {
    if (!libAllowedOnWindows(lib)) continue;
    for (const nat of nativesJarEntries(lib)) {
      const jarPath = path.join(P.LIBRARIES_DIR, nat.path);
      if (!fs.existsSync(jarPath)) continue;
      try { count += extractZipInto(jarPath, nativesDir); }
      catch (e) { log(`Native çıkarma hatası (${path.basename(nat.path)}): ${e.message}`); }
    }
  }
  log(`Natives çıkarıldı: ${vid} → ${count} dosya (${nativesDir})`);
  return nativesDir;
}

// ── Sürüm Kurulumu (eksik dosyaları indirir, doğrular) ────────────────
async function ensureAssets(merged, pctStart, pctEnd, progressChannel = "progress", taskId = "") {
  const ai = merged.assetIndex || null;
  const legacyVirtual = merged.assets === "legacy";
  if (!ai && !legacyVirtual) return;

  const assetsDirForLaunch = legacyVirtual ? path.join(P.ASSETS_DIR, "virtual", "legacy") : P.ASSETS_DIR;

  let objects = {};
  if (ai?.id) {
    const idxPath = path.join(P.ASSETS_DIR, "indexes", ai.id + ".json");
    if (!fs.existsSync(idxPath)) {
      const entry = { url: ai.url, sha1: ai.sha1, size: ai.size };
      await downloadVerified(entry.url, idxPath, entry.sha1, entry.size);
    }
    objects = JSON.parse(fs.readFileSync(idxPath, "utf8")).objects || {};
  }

  const names = Object.keys(objects);
  const total = names.length || 1;
  let done = 0, downloaded = 0;
  const missing = [];
  for (const name of names) {
    const obj = objects[name];
    const hash = obj.hash;
    const objPath = path.join(P.ASSETS_DIR, "objects", hash.slice(0, 2), hash);
    let needDownload = true;
    try { needDownload = fs.statSync(objPath).size !== obj.size; } catch (e) {}
    if (needDownload) {
      try {
        await downloadVerified(`${RESOURCE_HOST}/${hash.slice(0, 2)}/${hash}`, objPath, hash, obj.size);
        downloaded++;
      } catch (e) {
        missing.push(name);
      }
    }
    // Eski (legacy) sürümler sanal dizin yapısı ister
    if (legacyVirtual || ai?.map_to_resources) {
      try {
        const virtualPath = path.join(assetsDirForLaunch, ...name.split("/"));
        fs.mkdirSync(path.dirname(virtualPath), { recursive: true });
        fs.copyFileSync(objPath, virtualPath);
      } catch (e) {}
    }
    done++;
    if (done % 25 === 0 || done === total) {
      progress("assets", `Varlıklar ${done}/${total}`, pctStart + (pctEnd - pctStart) * (done / total), done, total, progressChannel, taskId ? { taskId } : {});
    }
  }
  if (missing.length) {
    log(`Asset eksik (${missing.length}): ${missing.slice(0, 5).join(", ")}`);
    throw new Error(`Varlık dosyaları indirilemedi (${missing.length} adet). İnternet bağlantısını kontrol edin.`);
  }
  return assetsDirForLaunch;
}

async function ensureLibraries(merged, pctStart, pctEnd, progressChannel = "progress", taskId = "") {
  const libs = (merged.libraries || []).filter(libAllowedOnWindows);
  const total = libs.length || 1;
  let done = 0;
  for (const lib of libs) {
    const dl = lib.downloads || {};
    const art = dl.artifact;
    if (art?.path && art.url) {
      const libPath = path.join(P.LIBRARIES_DIR, art.path);
      let ok = false;
      try { ok = fs.statSync(libPath).size === art.size; } catch (e) {}
      if (!ok) {
        try {
          await downloadVerified(art.url, libPath, art.sha1, art.size);
        } catch (e) {
          // yedek host dene
          try {
            await downloadVerified(`${LIBRARY_FALLBACK_HOST}/${art.path}`, libPath, art.sha1, art.size);
          } catch (e2) {
            throw new Error(`Kütüphane indirilemedi: ${art.path}`);
          }
        }
      }
    }
    const natives = nativesJarEntries(lib);
    for (const nat of natives) {
      const natPath = path.join(P.LIBRARIES_DIR, nat.path);
      let ok = false;
      try { ok = fs.statSync(natPath).size === nat.size; } catch (e) {}
      if (!ok) {
        try {
          await downloadVerified(nat.url, natPath, nat.sha1, nat.size);
        } catch (e) {
          try {
            await downloadVerified(`${LIBRARY_FALLBACK_HOST}/${nat.path}`, natPath, nat.sha1, nat.size);
          } catch (e2) {
            throw new Error(`Natives indirilemedi: ${nat.path}`);
          }
        }
      }
    }
    done++;
    if (done % 5 === 0 || done === libs.length) {
      progress("libraries", `Kütüphaneler ${done}/${libs.length}`, pctStart + (pctEnd - pctStart) * (done / total), done, libs.length, progressChannel, taskId ? { taskId } : {});
    }
  }
}

async function ensureVersionInstalled(vid, progressChannel = "progress", taskId = "") {
  if (!safeVersionId(vid)) throw new Error("Geçersiz sürüm kimliği");
  progress("json", "Sürüm bilgisi doğrulanıyor", 8, undefined, undefined, progressChannel, taskId ? { taskId } : {});

  const { merged, chain } = await resolveVersionMeta(vid);

  // Client JAR'ları (inheritsFrom zincirindeki her üye için)
  for (const m of chain) {
    const client = (m.downloads || {}).client;
    if (!client?.url) continue;
    const jarPath = path.join(P.VERSIONS_DIR, m.id, m.id + ".jar");
    let ok = false;
    try { ok = fs.statSync(jarPath).size === client.size; } catch (e) {}
    if (!ok) {
      progress("jar", `Minecraft ${m.id} indiriliyor`, 20, undefined, undefined, progressChannel, taskId ? { taskId } : {});
      await downloadVerified(client.url, jarPath, client.sha1, client.size);
    }
  }

  // Log4j yapılandırması (opsiyonel ama hataları düzgün gösterir)
  const logFile = ((merged.logging || {}).client || {}).file;
  if (logFile?.url && logFile?.id) {
    const cfgPath = path.join(P.ASSETS_DIR, "log_configs", logFile.id);
    if (!fs.existsSync(cfgPath)) {
      try { await downloadVerified(logFile.url, cfgPath, logFile.sha1, logFile.size); } catch (e) {}
    }
  }

  await ensureLibraries(merged, 25, 60, progressChannel, taskId);
  await ensureAssets(merged, 60, 95, progressChannel, taskId);

  progress("finalize", "Dosyalar doğrulandı", 100, undefined, undefined, progressChannel, taskId ? { taskId } : {});
  return { merged, chain };
}

// Eski installVersion IPC uyumluluğu
async function installVersion(vid, progressChannel = "installation-progress", taskId = "") {
  await ensureVersionInstalled(vid, progressChannel, taskId);
  return true;
}

// ══════════════════════════════════════════════════════════════════════════════
// ── Gerçek Yükleyici (Loader) Kurulum Motoru ────────────────────────────────
//   Fabric   → resmi Fabric meta profil JSON'u (installer gerekmez)
//   Forge    → resmi Forge installer jar'ı (--installClient)
//   NeoForge → resmi NeoForged installer jar'ı (--installClient)
// Kurulum sonrası sürüm klasörü farkı (diff-scan) ile yeni vid bulunur.
// ══════════════════════════════════════════════════════════════════════════════

function snapshotVersionIds() {
  const set = new Set();
  try { for (const d of fs.readdirSync(P.VERSIONS_DIR)) set.add(d); } catch (e) {}
  return set;
}
function diffNewVersionIds(beforeSet) {
  const now = snapshotVersionIds();
  const fresh = [];
  for (const d of now) if (!beforeSet.has(d)) fresh.push(d);
  return fresh;
}

// Fabric: en güncel stabil loader sürümünü bul
async function fetchLatestFabricLoader() {
  const arr = await requestJson("https://meta.fabricmc.net/v2/versions/loader", 15000);
  const list = Array.isArray(arr) ? arr : [];
  const stable = list.find(l => l && l.stable) || list[0];
  if (!stable?.version) throw new Error("Fabric loader sürümü alınamadı");
  return stable.version;
}

// Fabric: profil JSON'unu sürüm olarak kaydet
async function installFabricLoader(gameVersion) {
  const loaderVer = await fetchLatestFabricLoader();
  const profileUrl = `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(gameVersion)}/${encodeURIComponent(loaderVer)}/profile/json`;
  const buf = await fetchBufferWithRetry(profileUrl, 3, 30000);
  const profile = JSON.parse(buf.toString("utf8")); // geçerlilik kontrolü
  const vid = profile.id || `fabric-loader-${loaderVer}-${gameVersion}`;
  if (!safeVersionId(vid)) throw new Error(`Geçersiz Fabric sürüm kimliği: ${vid}`);

  // Ana (vanilla) sürüm JSON'unu da hazır et ki inheritsFrom çözülebilsin
  await ensureVersionJson(gameVersion);

  atomicWriteLoaderProfile(P.VERSIONS_DIR, gameVersion, vid, buf, "Fabric", atomicReplaceFile);
  log(`installFabricLoader: ${vid} oluşturuldu (loader ${loaderVer})`);
  return vid;
}

// Installer jar'ını başsız çalıştır: java -jar <installer> --installClient <mcDir>
async function runInstallerHeadless(installerJarPath) {
  // Java 17 gerektirir; yoksa otomatik indir
  let javaExe = await ensureJavaForVersion(17, null);
  try {
    const javaSibling = path.join(path.dirname(javaExe), "java.exe");
    if (/javaw\.exe$/i.test(javaExe) && fs.existsSync(javaSibling)) javaExe = javaSibling;
  } catch (e) {}

  return await new Promise((resolve, reject) => {
    const proc = spawn(javaExe, ["-jar", installerJarPath, "--installClient", P.MC_DIR], {
      cwd: P.MC_DIR,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let tail = [];
    const cap = (d) => {
      const s = d.toString();
      for (const line of s.split(/\r?\n/)) {
        if (line.trim()) { tail.push(line); if (tail.length > 40) tail.shift(); }
      }
    };
    proc.stdout.on("data", cap);
    proc.stderr.on("data", cap);
    proc.on("error", (e) => reject(new Error(`Installer başlatılamadı: ${e.message}`)));
    proc.on("close", (code) => {
      if (code === 0) return resolve(true);
      reject(new Error(`Installer çıkış kodu ${code}: ${tail.slice(-6).join(" | ")}`));
    });
    // 15 dk güvenlik zaman aşımı
    const t = setTimeout(() => {
      try { proc.kill(); } catch (e) {}
      reject(new Error("Installer zaman aşımı (15 dk)"));
    }, 15 * 60 * 1000);
    proc.on("close", () => clearTimeout(t));
  });
}

// Forge: sürüm için önerilen yapı numarası
async function forgeBuildFor(gameVersion) {
  const data = await requestJson("https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json", 15000);
  const promos = (data && data.promos) || {};
  const build = promos[`${gameVersion}-recommended`] || promos[`${gameVersion}-latest`];
  if (!build) throw new Error(`Forge: ${gameVersion} için yapı bulunamadı`);
  return String(build);
}

// NeoForge: sürüm eşlemesi 1.21.4 → dal "21.4"; en yüksek yamayı seç
async function neoforgeVersionFor(gameVersion) {
  const branch = String(gameVersion).replace(/^1\./, "");       // 1.21.4 → 21.4 ; 1.20.6 → 20.6
  const xmlBuf = await fetchBufferWithRetry(
    "https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml", 3, 30000);
  const xml = xmlBuf.toString("utf8");
  const all = [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map(m => m[1]);
  const candidates = all.filter(v => v.startsWith(branch + "."));
  if (!candidates.length) throw new Error(`NeoForge: ${gameVersion} için sürüm bulunamadı (dal ${branch})`);
  const highest = candidates.sort((a, b) => {
    const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pb[i] || 0) - (pa[i] || 0);
      if (d !== 0) return d;
    }
    return 0;
  })[0];
  return highest;
}

// Forge kurulumu: installer indir + çalıştır + yeni vid bul
async function installForgeLoader(gameVersion, progressChannel = "installation-progress", taskId = "") {
  const build = await forgeBuildFor(gameVersion);
  const forgeVer = `${gameVersion}-${build}`;
  const installerUrl = `https://maven.minecraftforge.net/net/minecraftforge/forge/${forgeVer}/forge-${forgeVer}-installer.jar`;

  await ensureVersionJson(gameVersion); // vanilla meta hazır olsun

  const existing = findInstalledLoaderProfile(P.VERSIONS_DIR, gameVersion, "forge");
  if (existing) { log(`installForgeLoader: ${existing} zaten kurulu; tekrar kurulum atlandı.`); return existing; }
  const installerPath = path.join(P.CACHE_DIR, `forge-${forgeVer}-${process.pid}-${Date.now()}.installer.jar`);
  const partPath = `${installerPath}.part`;
  progress("loader", `Forge ${forgeVer} installer indiriliyor`, 12, undefined, undefined, progressChannel, taskId ? { taskId } : {});
  let installed = "";
  try {
    const buf = await requestBuffer(installerUrl, 300000, 200 * 1024 * 1024);
    validateInstallerJar(buf, "Forge");
    fs.mkdirSync(P.CACHE_DIR, { recursive: true });
    fs.writeFileSync(partPath, buf, { flag: "wx" });
    validateInstallerJar(fs.readFileSync(partPath), "Forge");
    atomicReplaceFile(partPath, installerPath);

    const before = snapshotVersionIds();
    progress("loader", `Forge ${forgeVer} kuruluyor (işlemciler çalışıyor)`, 45, undefined, undefined, progressChannel, taskId ? { taskId } : {});
    await runInstallerHeadless(installerPath);
    const fresh = diffNewVersionIds(before).filter(v => /forge/i.test(v));
    installed = fresh.find(v => findInstalledLoaderProfile(P.VERSIONS_DIR, gameVersion, "forge") === v) || findInstalledLoaderProfile(P.VERSIONS_DIR, gameVersion, "forge");
    if (!installed) throw new Error("Forge installer tamamlandı ancak Minecraft sürüm klasöründe inheritsFrom doğrulaması geçen Forge profili bulunamadı.");
  } finally {
    for (const file of [partPath, installerPath]) { try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch (_) {} }
  }
  log(`installForgeLoader: ${installed} oluşturuldu (${forgeVer})`);
  return installed;
}

// NeoForge kurulumu: installer indir + çalıştır + yeni vid bul
async function installNeoForgeLoader(gameVersion, progressChannel = "installation-progress", taskId = "") {
  const nf = await neoforgeVersionFor(gameVersion);
  const installerUrl = `https://maven.neoforged.net/releases/net/neoforged/neoforge/${nf}/neoforge-${nf}-installer.jar`;

  await ensureVersionJson(gameVersion);

  const existing = findInstalledLoaderProfile(P.VERSIONS_DIR, gameVersion, "neoforge");
  if (existing) { log(`installNeoForgeLoader: ${existing} zaten kurulu; tekrar kurulum atlandı.`); return existing; }
  const installerPath = path.join(P.CACHE_DIR, `neoforge-${nf}-${process.pid}-${Date.now()}.installer.jar`);
  const partPath = `${installerPath}.part`;
  progress("loader", `NeoForge ${nf} installer indiriliyor`, 12, undefined, undefined, progressChannel, taskId ? { taskId } : {});
  let installed = "";
  try {
    const buf = await requestBuffer(installerUrl, 300000, 200 * 1024 * 1024);
    validateInstallerJar(buf, "NeoForge");
    fs.mkdirSync(P.CACHE_DIR, { recursive: true });
    fs.writeFileSync(partPath, buf, { flag: "wx" });
    validateInstallerJar(fs.readFileSync(partPath), "NeoForge");
    atomicReplaceFile(partPath, installerPath);

    const before = snapshotVersionIds();
    progress("loader", `NeoForge ${nf} kuruluyor (işlemciler çalışıyor)`, 45, undefined, undefined, progressChannel, taskId ? { taskId } : {});
    await runInstallerHeadless(installerPath);
    const fresh = diffNewVersionIds(before).filter(v => /neoforge/i.test(v));
    installed = fresh.find(v => findInstalledLoaderProfile(P.VERSIONS_DIR, gameVersion, "neoforge") === v) || findInstalledLoaderProfile(P.VERSIONS_DIR, gameVersion, "neoforge");
    if (!installed) throw new Error("NeoForge installer tamamlandı ancak Minecraft sürüm klasöründe inheritsFrom doğrulaması geçen NeoForge profili bulunamadı.");
  } finally {
    for (const file of [partPath, installerPath]) { try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch (_) {} }
  }
  log(`installNeoForgeLoader: ${installed} oluşturuldu (${nf})`);
  return installed;
}

// Quilt: resmi Quilt Meta v3 API'sinden kararlı loader profilini al ve
// Fabric ile aynı biçimde sürüm JSON'u olarak kaydet. Profil inheritsFrom ile
// Mojang'ın temel Minecraft sürümüne bağlanır.
async function installQuiltLoader(gameVersion) {
  const endpoint = `https://meta.quiltmc.org/v3/versions/loader/${encodeURIComponent(gameVersion)}`;
  const releases = await requestJson(endpoint, 20000);
  if (!Array.isArray(releases) || !releases.length) {
    throw new Error(`Quilt: ${gameVersion} için loader sürümü bulunamadı.`);
  }
  // Quilt Meta v3 loader öğelerinde Fabric tarzı `stable` bayrağı yoktur.
  // Yalnızca açıkça kararlı SemVer biçimindeki yapıları seç; beta/alpha/rc
  // sürümünü yanlışlıkla kararlı diye yükleme.
  const selected = releases.find(item => {
    const version = item && item.loader && String(item.loader.version || "");
    return /^\d+\.\d+\.\d+(?:\+build\.\d+)?$/i.test(version);
  });
  const loaderVersion = selected && selected.loader && selected.loader.version;
  if (!loaderVersion) throw new Error(`Quilt: ${gameVersion} için doğrulanabilir kararlı loader sürümü bulunamadı.`);
  const profileUrl = `https://meta.quiltmc.org/v3/versions/loader/${encodeURIComponent(gameVersion)}/${encodeURIComponent(loaderVersion)}/profile/json`;
  const profileBuf = await fetchBufferWithRetry(profileUrl, 3, 30000);
  const profile = JSON.parse(profileBuf.toString("utf8"));
  const vid = profile.id || `quilt-loader-${loaderVersion}-${gameVersion}`;
  if (!safeVersionId(vid)) throw new Error(`Geçersiz Quilt sürüm kimliği: ${vid}`);
  await ensureVersionJson(gameVersion);
  atomicWriteLoaderProfile(P.VERSIONS_DIR, gameVersion, vid, profileBuf, "Quilt", atomicReplaceFile);
  log(`installQuiltLoader: ${vid} oluşturuldu (loader ${loaderVersion})`);
  return vid;
}

// Ortak yükleyici kurulum API'si. Aynı Minecraft+loader kurulumu eşzamanlı iki
// kez çağrılırsa paylaşılan versions/cache alanını yarış durumuna sokma.
const loaderInstallQueues = new Map();
async function installLoaderVersion(gameVersion, loader, progressChannel = "installation-progress", taskId = "") {
  const kind = String(loader || "").toLowerCase();
  const key = `${String(gameVersion)}::${kind}`;
  const previous = loaderInstallQueues.get(key) || Promise.resolve();
  const current = previous.catch(() => {}).then(async () => {
    progress("loader", `Yükleyici hazırlanıyor: ${loader}`, 5, undefined, undefined, progressChannel, taskId ? { taskId } : {});
    let vid;
    if (kind === "fabric")            vid = await installFabricLoader(gameVersion);
    else if (kind === "forge")        vid = await installForgeLoader(gameVersion, progressChannel, taskId);
    else if (kind === "neoforge")     vid = await installNeoForgeLoader(gameVersion, progressChannel, taskId);
    else if (kind === "quilt")        vid = await installQuiltLoader(gameVersion);
    else if (kind === "vanilla")      { await ensureVersionInstalled(gameVersion, progressChannel, taskId); vid = gameVersion; }
    else throw new Error(`Bilinmeyen yükleyici: ${loader}`);

    const jf = path.join(P.VERSIONS_DIR, vid, `${vid}.json`);
    if (!fs.existsSync(jf)) throw new Error(`Kurulum tamamlandı ama sürüm JSON'u yok: ${vid}`);
    const parsed = JSON.parse(fs.readFileSync(jf, "utf8"));
    if (!parsed || parsed.id !== vid) throw new Error(`Kurulum meta verisi sürüm kimliğiyle eşleşmiyor: ${vid}`);
    if (kind !== "vanilla" && String(parsed.inheritsFrom || "") !== String(gameVersion)) {
      throw new Error(`${loader} profili beklenen Minecraft ${gameVersion} sürümüne bağlı değil.`);
    }
    progress("loader", `${loader} kurulumu tamamlandı`, 100, undefined, undefined, progressChannel, taskId ? { taskId } : {});
    return vid;
  });
  loaderInstallQueues.set(key, current);
  try { return await current; }
  finally { if (loaderInstallQueues.get(key) === current) loaderInstallQueues.delete(key); }
}

// ── Başlatma Argümanları ─────────────────────────────────────────────
function offlineUuid(username) {
  return crypto.createHash("md5").update(`OfflinePlayer:${username}`).digest("hex");
}

function buildClasspath(merged, chain, includeSkinJar = true) {
  const jars = [];
  const missing = [];
  const push = (p) => {
    if (fs.existsSync(p)) jars.push(p);
    else missing.push(p);
  };
  for (const lib of (merged.libraries || [])) {
    if (!libAllowedOnWindows(lib)) continue;
    const art = (lib.downloads || {}).artifact;
    if (art?.path) push(path.join(P.LIBRARIES_DIR, art.path));
    for (const nat of nativesJarEntries(lib)) push(path.join(P.LIBRARIES_DIR, nat.path));
  }
  // Yerel görünüm runtime JAR'ı: classpath'in EN BAŞINA eklenir ki vanilla doku önceliği alsın
  if (includeSkinJar) {
    const skinJar = skinJarPath();
    if (fs.existsSync(skinJar)) jars.unshift(skinJar);
  }
  // Sürüm JAR'ları: Fabric/Forge/NeoForge kurulumlarında loader sürümünün
  // kendi JAR'ı olmaz; istemci JAR'ı vanilla ana sürümündedir. Bu yüzden
  // yalnızca VAR OLAN sürüm JAR'ları classpath'e eklenir ve zincirde hiç
  // JAR yoksa gerçek eksik olarak rapor edilir.
  const versionJars = chain
    .map(m => path.join(P.VERSIONS_DIR, m.id, m.id + ".jar"))
    .filter(p => fs.existsSync(p));
  if (!versionJars.length) {
    throw new Error(`Eksik client JAR: ${path.join(P.VERSIONS_DIR, chain[0]?.id || "", (chain[0]?.id || "") + ".jar")}`);
  }
  versionJars.forEach(p => jars.push(p));
  if (missing.length) {
    throw new Error(`Eksik oyun dosyası: ${missing[0]}${missing.length > 1 ? ` (+${missing.length - 1} dosya daha)` : ""}`);
  }
  return jars;
}

function gameArgsFromMeta(merged, ctx) {
  const out = [];
  const replace = (s) => String(s)
    .replace(/\$\{auth_player_name\}/g, ctx.username)
    .replace(/\$\{version_name\}/g, ctx.vid)
    .replace(/\$\{game_directory\}/g, ctx.gameDir || P.MC_DIR)
    .replace(/\$\{assets_root\}/g, ctx.assetsDir)
    // Minecraft 1.21+ "${assets_index_name}", eski sürümler "${asset_index_id}"
    .replace(/\$\{assets_index_name\}/g, ctx.assetIndexId)
    .replace(/\$\{asset_index_id\}/g,    ctx.assetIndexId)
    .replace(/\$\{auth_uuid\}/g, ctx.uuid)
    .replace(/\$\{auth_access_token\}/g, ctx.accessToken)
    .replace(/\$\{clientid\}/g, ctx.clientId || "0")
    .replace(/\$\{auth_xuid\}/g, ctx.xuid || "0")
    .replace(/\$\{user_type\}/g, ctx.userType || "legacy")
    .replace(/\$\{version_type\}/g, ctx.versionType)
    .replace(/\$\{natives_directory\}/g, ctx.nativesDir)
    .replace(/\$\{launcher_name\}/g, BRAND)
    .replace(/\$\{launcher_version\}/g, LAUNCHER_VERSION)
    .replace(/\$\{classpath\}/g, ctx.classpath)
    .replace(/\$\{classpath_separator\}/g, path.delimiter)
    .replace(/\$\{library_directory\}/g, P.LIBRARIES_DIR)
    // Fallback: kalan her ${...} placeholder'ı boş string ile değiştir
    .replace(/\$\{[^}]+\}/g, "");

  const argsBlock = merged.arguments?.game;
  if (Array.isArray(argsBlock)) {
    for (const item of argsBlock) {
      if (typeof item === "string") { out.push(replace(item)); continue; }
      const rules = item.rules || [];
      let include = false;
      const features = {
        is_demo_user: false, has_custom_resolution: false,
        has_quick_play_singleplayer: false, has_quick_play_multiplayer: false,
        has_quick_play_realms: false, quickPlayPath: false,
      };
      for (const r of rules) {
        const isMatch = Object.keys(r.os || {}).length === 0 || ruleAllows(r, "windows", "x86_64");
        const wants = Object.keys(r.features || {});
        const featureOk = wants.every(f => Boolean(features[f]));
        if (isMatch && featureOk) include = r.action === "allow";
      }
      if (!include) continue;
      const val = item.value;
      if (Array.isArray(val)) val.forEach(v => out.push(replace(v)));
      else if (val != null) out.push(replace(val));
    }
    return out;
  }
  if (typeof merged.minecraftArguments === "string") {
    return merged.minecraftArguments.split(/\s+/).filter(Boolean).map(replace);
  }
  return [];
}

function buildLaunchPlan(vid, opts) {
  const { merged, chain, nativesDir, assetsDirForLaunch } = opts;
  const onlineIdentity = resolveOnlineLaunchIdentity(opts.minecraftSession || null);
  const username = String(onlineIdentity?.username || opts.username || "");
  if (!SAFE_USERNAME.test(username)) throw new Error("Geçersiz oyuncu adı (3-16 karakter, harf/rakam/alt çizgi).");

  // Bağlı Microsoft hesabı varsa doğrulanmış çevrimiçi kimlik kullanılır.
  // Hesap bağlı değilse geriye uyumluluk için çevrimdışı/legacy kimlik korunur.
  const classpathJars = buildClasspath(merged, chain, opts.includeSkinJar !== false);
  const clientJar = path.join(P.VERSIONS_DIR, vid, vid + ".jar");
  if (!fs.existsSync(clientJar) && !chain.some(m => fs.existsSync(path.join(P.VERSIONS_DIR, m.id, m.id + ".jar")))) {
    throw new Error(`Eksik client JAR: ${clientJar}`);
  }

  const ramMb = Math.min(32768, Math.max(1024, Math.floor(Number(opts.ramMb) || 2048)));

  const assetsDir = assetsDirForLaunch || P.ASSETS_DIR;
  const gameDir = path.resolve(String(opts.gameDir || P.MC_DIR));
  const assetIndexId = merged.assetIndex?.id || (merged.assets === "legacy" ? "legacy" : vid);

  const ctx = {
    username,
    vid,
    gameDir,
    uuid: onlineIdentity?.uuid || offlineUuid(username),
    accessToken: onlineIdentity?.accessToken || crypto.randomBytes(16).toString("hex"),
    userType: onlineIdentity?.userType || "legacy",
    xuid: onlineIdentity?.xuid || "0",
    clientId: onlineIdentity?.clientId || "0",
    versionType: merged.type || "release",
    nativesDir,
    assetsDir,
    assetIndexId,
    classpath: classpathJars.join(path.delimiter),
  };

  // RAM hesapla — sisteme göre dinamik Xms
  // Xms: RAM'in %25'i (max 1GB) → küçük heap = hızlı başlama
  // Çok büyük Xms GC pause'u artırır, çok küçük ise tekrar tekrar GC yapar
  const xmsFinal = Math.max(256, Math.min(1024, Math.floor(ramMb / 4)));

  // Sistem bilgisini al (JVM argümanlarını sisteme göre ayarla)
  let sysInfo = null;
  try { sysInfo = analyzeSystem(); } catch (e) {}

  const totalRamGb = sysInfo ? sysInfo.totalRamGb : 8;
  const cpuCores   = sysInfo ? sysInfo.cpuCores   : 4;

  // G1HeapRegionSize: RAM büyükse daha büyük region daha iyi
  // 4-8GB → 8M, 8-16GB → 16M, 16GB+ → 32M
  const g1Region = ramMb >= 16384 ? "32M" : ramMb >= 8192 ? "16M" : "8M";

  // CPU çekirdek sayısına göre GC thread'leri
  const gcThreads = Math.max(2, Math.min(cpuCores, 8));

  const jvmArgs = [
    `-Xmx${ramMb}m`,
    `-Xms${xmsFinal}m`,
    `-Djava.library.path=${nativesDir}`,
    `-Dminecraft.launcher.brand=${BRAND}`,
    `-Dminecraft.launcher.version=${LAUNCHER_VERSION}`,

    // ── Aikar's Flags (kanıtlanmış Minecraft performans seti) ──────────
    // Kaynak: https://flags.sh
    "-XX:+UseG1GC",
    "-XX:+ParallelRefProcEnabled",
    "-XX:MaxGCPauseMillis=200",
    "-XX:+UnlockExperimentalVMOptions",
    "-XX:+DisableExplicitGC",
    "-XX:+AlwaysPreTouch",
    `-XX:G1HeapRegionSize=${g1Region}`,
    "-XX:G1NewSizePercent=30",
    "-XX:G1MaxNewSizePercent=40",
    "-XX:G1ReservePercent=20",
    "-XX:G1HeapWastePercent=5",
    "-XX:G1MixedGCCountTarget=4",
    "-XX:InitiatingHeapOccupancyPercent=15",
    "-XX:G1MixedGCLiveThresholdPercent=90",
    "-XX:G1RSetUpdatingPauseTimePercent=5",
    "-XX:SurvivorRatio=32",
    "-XX:+PerfDisableSharedMem",
    "-XX:MaxTenuringThreshold=1",

    // ── Ek performans ──────────────────────────────────────────────────
    `-XX:ConcGCThreads=${gcThreads}`,
    `-XX:ParallelGCThreads=${gcThreads}`,
    "-XX:+UseStringDeduplication",
    "-XX:+OptimizeStringConcat",
    "-Dsun.rmi.dgc.server.gcInterval=2147483646",
    "-Dsun.rmi.dgc.client.gcInterval=2147483646",

    // ── JIT derleyici optimizasyonları ─────────────────────────────────
    "-XX:+UseCompressedOops",
    "-XX:+UseCompressedClassPointers",

    // ── Ses altyapısı ──────────────────────────────────────────────────
    "-Djava.awt.headless=false",
  ];

  // meta'daki güvenli JVM argümanları (log4j vb.), yer tutucuları doldurarak
  if (onlineIdentity && onlineIdentity.authMode === 'yggdrasil') {
    const approvedRoot = path.resolve(P.DATA_DIR, 'runtime', 'authlib-injector');
    const injectorPath = path.resolve(String(opts.authlibInjectorJar || ''));
    const relativeInjector = path.relative(approvedRoot, injectorPath);
    if (!opts.authlibInjectorJar || !relativeInjector || relativeInjector.startsWith('..') || path.isAbsolute(relativeInjector) || !fs.existsSync(injectorPath)) {
      throw new Error('Yggdrasil hesabı için Lamanor tarafından doğrulanmış authlib-injector JAR bulunamadı.');
    }
    if (!['ely.by', 'littleskin'].includes(String(onlineIdentity.providerId || '')) || !/^https:\/\//.test(String(onlineIdentity.apiRoot || ''))) {
      throw new Error('Yggdrasil kimlik sağlayıcısı oyun başlatma için doğrulanamadı.');
    }
    // This argument is generated only from the pinned, hash-verified agent
    // path and a hard-coded provider URL. User JVM arguments remain blocked.
    const prefetchedMetadata = String(opts.authlibInjectorMetadataBase64 || '');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(prefetchedMetadata) || prefetchedMetadata.length > 24 * 1024) {
      throw new Error('Yggdrasil sağlayıcı metadata önbelleği eksik veya geçersiz.');
    }
    jvmArgs.unshift(`-Dauthlibinjector.yggdrasil.prefetched=${prefetchedMetadata}`);
    jvmArgs.unshift(`-javaagent:${injectorPath}=${onlineIdentity.apiRoot}`);
  }

  const metaJvm = merged.arguments?.jvm;
  if (Array.isArray(metaJvm)) {
    for (const item of metaJvm) {
      let vals = [];
      if (typeof item === "string") vals = [item];
      else if (item && item.rules && libAllowedOnWindows({ rules: item.rules })) vals = [].concat(item.value || []);
      for (const v of vals) {
        const raw = String(v);
        if (raw === "-cp" || raw === "-classpath" || raw === "${classpath}") continue;
        const s = raw
          .replace(/\$\{natives_directory\}/g, nativesDir)
          .replace(/\$\{launcher_name\}/g, BRAND)
          .replace(/\$\{launcher_version\}/g, LAUNCHER_VERSION)
          .replace(/\$\{classpath\}/g, ctx.classpath)
          .replace(/\$\{classpath_separator\}/g, path.delimiter)
          .replace(/\$\{library_directory\}/g, P.LIBRARIES_DIR);
        if (s.startsWith("-Dlog4j.configurationFile=")) {
          const cfgPath = s.slice("-Dlog4j.configurationFile=".length);
          if (fs.existsSync(cfgPath)) jvmArgs.push(s);
          continue;
        }
        if (s === "-cp" || s.startsWith("-cp ")) continue; // classpath'i kendimiz kuruyoruz
        if (BAD_JVM_PREFIXES.some(b => s.startsWith(b))) continue;
        jvmArgs.push(s);
      }
    }
  }
  // log4j yapılandırması (varsa) doğrudan ekle
  const logCfg = ((merged.logging || {}).client || {});
  if (logCfg.file?.id) {
    const cfgPath = path.join(P.ASSETS_DIR, "log_configs", logCfg.file.id);
    if (fs.existsSync(cfgPath)) {
      const arg = (logCfg.argument || "-Dlog4j.configurationFile=${path}")
        .replace(/\$\{path\}/g, cfgPath);
      if (!jvmArgs.includes(arg)) jvmArgs.push(arg);
    }
  }

  for (const extra of sanitizeJavaArgs(opts.extraArgs)) jvmArgs.push(extra);

  const gameArgs = gameArgsFromMeta(merged, ctx);
  if (!gameArgs.some(a => String(a).includes("--username"))) {
    gameArgs.push("--username", username, "--version", vid, "--gameDir", gameDir,
      "--assetsDir", assetsDir, "--assetIndex", assetIndexId, "--uuid", ctx.uuid,
      "--accessToken", ctx.accessToken, "--userType", ctx.userType, "--versionType", ctx.versionType);
  }

  // Minecraft HER ZAMAN normal, ortalanmış bir PENCERE olarak açılır.
  // --fullscreen argümanı geçilmez; pencere boyutu --width/--height ile verilir.
  // Boyut, ekranın çalışma alanının %90'ına sıkıştırılır: kullanıcı 1920×1080
  // gibi tam ekran boyutunda bir çözünürlük seçse bile oyun ekranı "kaplayan"
  // değil, ekrana sığan ortalanmış bir pencere olarak açılır (LWJGL yeni
  // pencereyi varsayılan olarak ortalar; --width/--height bunu bozmaz).
  const clampToWorkArea = (w, h) => {
    let wa = { width: 1920, height: 1040 };
    try { const d = screen.getPrimaryDisplay(); if (d && d.workArea) wa = d.workArea; } catch (e) {}
    const maxW = Math.max(1024, Math.floor(wa.width  * 0.90));
    const maxH = Math.max(600,  Math.floor(wa.height * 0.90));
    const cw = Math.max(1024, Math.min(Number(w) || 1280, maxW));
    const ch = Math.max(640,  Math.min(Number(h) || 720,  maxH));
    return [cw, ch];
  };
  const [winW, winH] = clampToWorkArea(opts.windowWidth, opts.windowHeight);
  if (!gameArgs.includes("--width") && !gameArgs.some(a => a === "--width")) {
    gameArgs.push("--width", String(winW), "--height", String(winH));
  }
  // Herhangi bir yerden sızan --fullscreen'u temizle
  const fsIdx = gameArgs.indexOf("--fullscreen");
  if (fsIdx >= 0) gameArgs.splice(fsIdx, 1);

  const mainClass = merged.mainClass || "net.minecraft.client.main.Main";

  return {
    javaExe: opts.javaExe,
    args: [...jvmArgs, "-cp", ctx.classpath, mainClass, ...gameArgs],
    javaMajor: javaRequiredMajor(merged),
    classpathCount: classpathJars.length,
    nativesDir,
    assetsDir,
    gameDir,
  };
}

// ── Modrinth API ─────────────────────────────────────────────────────
// Modrinth facet semantics: inner arrays are OR, outer arrays are AND.
// Electron net.fetch Chromium ağ yığınını kullanır (Windows sistem proxy/VPN
// ayarlarıyla daha uyumlu); Node HTTPS katmanı başarısız olursa bu yol denenir.
async function requestModrinthJson(url, timeoutMs = 25000) {
  const headers = {
    "Accept": "application/json",
    "User-Agent": UA_HEADER["User-Agent"],
    "Cache-Control": "no-cache",
    "Pragma": "no-cache"
  };
  const failures = [];
  const parseResponse = async (response, transport) => {
    const body = await response.text();
    if (!response.ok) {
      const retryAfter = response.headers && response.headers.get ? response.headers.get("retry-after") : null;
      throw new Error(`${transport} HTTP ${response.status}${response.statusText ? " " + response.statusText : ""}${retryAfter ? ` · Retry-After=${retryAfter}` : ""}: ${body.slice(0, 350)}`);
    }
    let data;
    try { data = JSON.parse(body); }
    catch (e) { throw new Error(`${transport}: Modrinth geçerli JSON döndürmedi: ${e.message}; yanıt=${body.slice(0, 180)}`); }
    if (!data || !Array.isArray(data.hits) || !Number.isFinite(Number(data.total_hits))) {
      throw new Error(`${transport}: Modrinth yanıt şeması geçersiz (hits/total_hits yok).`);
    }
    return data;
  };

  // Electron ağ yığını (Windows proxy/VPN ayarlarıyla uyumlu olabilir).
  if (net && typeof net.fetch === "function") {
    try {
      const response = await net.fetch(url, { method: "GET", headers, signal: AbortSignal.timeout(timeoutMs) });
      return await parseResponse(response, "Electron net.fetch");
    } catch (e) {
      failures.push(`Electron net.fetch: ${e.message}`);
      log(`[MODRINTH] ${failures[failures.length - 1]}`);
    }
  }

  // Node fetch (Electron ana sürecinin Node ağ yığını).
  if (typeof fetch === "function") {
    try {
      const response = await fetch(url, { method: "GET", headers, signal: AbortSignal.timeout(timeoutMs), redirect: "follow" });
      return await parseResponse(response, "Node fetch");
    } catch (e) {
      failures.push(`Node fetch: ${e.message}`);
      log(`[MODRINTH] ${failures[failures.length - 1]}`);
    }
  }

  // HTTPS son yolu. HTTP hata gövdesi de httpGetBuffer tarafından okunur.
  try {
    const data = await requestJson(url, timeoutMs);
    if (!data || !Array.isArray(data.hits) || !Number.isFinite(Number(data.total_hits))) {
      throw new Error("HTTPS yanıt şeması geçersiz (hits/total_hits yok).");
    }
    return data;
  } catch (e) {
    failures.push(`HTTPS: ${e.message}`);
  }
  throw new Error(failures.join(" | ") || "Modrinth'e bağlanılamadı.");
}

async function modrinthSearch(query, version, loader, limit, offset, projectType, category, sort) {
  const allowedTypes = new Set(["mod", "modpack", "resourcepack", "shader", "datapack"]);
  const safeType = allowedTypes.has(String(projectType || "mod").toLowerCase()) ? String(projectType || "mod").toLowerCase() : "mod";
  const safeLoader = ["fabric", "forge", "neoforge", "quilt"].includes(String(loader || "").toLowerCase()) ? String(loader).toLowerCase() : "";
  const safeVersion = String(version || "").trim().slice(0, 32);
  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 24));
  const safeOffset = Math.max(0, Math.min(5000, Number(offset) || 0));
  const q = String(query || "").trim().slice(0, 120);
  // Modrinth API alfabetik indeks sunmaz; A-Z, API'nin döndürdüğü sayfa üzerinde
  // yerel ve Türkçe duyarlı sıralanır. Popülerlik sorgusu arama terimi varken de
  // downloads indeksini kullanır.
  const sortMap = { pop: "downloads", downloads: "downloads", new: "newest", newest: "newest", updated: "updated", relevance: "relevance", az: "relevance" };
  const safeSort = sortMap[String(sort || "pop").toLowerCase()] || (q ? "relevance" : "downloads");
  const safeCategory = String(category || "").toLowerCase().replace(/[^a-z0-9_-]/g, "");
  const buildUrl = (withFacets) => {
    const params = new URLSearchParams();
    if (q) params.set("query", q);
    params.set("limit", String(safeLimit));
    params.set("offset", String(safeOffset));
    params.set("index", safeSort);
    if (withFacets) {
      const facets = [[`project_type:${safeType}`]];
      if (safeVersion) facets.push([`versions:${safeVersion}`]);
      if (safeLoader) facets.push([`categories:${safeLoader}`]);
      if (safeCategory) facets.push([`categories:${safeCategory}`]);
      params.set("facets", JSON.stringify(facets));
    }
    return `https://api.modrinth.com/v2/search?${params.toString()}`;
  };

  let payload = null;
  let primaryError = null;
  const filteredUrl = buildUrl(true);
  try {
    payload = await requestModrinthJson(filteredUrl, 25000);
  } catch (error) {
    primaryError = error;
    log(`[MODRINTH] Filtreli arama başarısız; filtresiz yedek deneniyor: ${error.message}`);
  }

  // Facet isteği gerçekten hata verdiyse aynı arama terimiyle facetsiz yedek
  // kullanılır; fakat sürüm/loader/kategori koşulları istemci tarafında korunur.
  // Başarılı 0 sonuç cevabında yedek arama yapılmaz; aksi hâlde kullanıcının
  // filtreleri sessizce kaldırılmış olurdu.
  if (!payload || !Array.isArray(payload.hits)) {
    try {
      const fallback = await requestModrinthJson(buildUrl(false), 25000);
      if (fallback && Array.isArray(fallback.hits)) {
        const matches = fallback.hits.filter(hit => {
          if (!hit || hit.project_type !== safeType) return false;
          const categories = Array.isArray(hit.categories) ? hit.categories.map(x => String(x).toLowerCase()) : [];
          const versions = Array.isArray(hit.versions) ? hit.versions.map(String) : [];
          if (safeVersion && !versions.includes(safeVersion)) return false;
          if (safeLoader && !categories.includes(safeLoader)) return false;
          if (safeCategory && !categories.includes(safeCategory)) return false;
          return true;
        });
        payload = { ...fallback, hits: matches, total_hits: Number(fallback.total_hits) || matches.length, filtersAppliedLocally: true };
        log(`[MODRINTH] Yerel filtreli yedek kullanıldı: ${matches.length}/${fallback.hits.length} sayfa sonucu; tür=${safeType}, sürüm=${safeVersion || "all"}, loader=${safeLoader || "all"}, kategori=${safeCategory || "all"}.`);
      }
    } catch (fallbackError) {
      log(`[MODRINTH] Filtresiz yedek başarısız: ${fallbackError.message}`);
      if (!payload) throw new Error(`Modrinth API bağlantı/arama hatası: ${primaryError ? primaryError.message + " | " : ""}${fallbackError.message}`);
    }
  }

  if (!payload || !Array.isArray(payload.hits) || !Number.isFinite(Number(payload.total_hits))) {
    throw new Error("Modrinth arama yanıtı geçersiz: hits/total_hits alanları eksik.");
  }
  // The API's faceted result is already filtered. When the fallback endpoint
  // was unfiltered, filter project type locally and preserve an honest count.
  payload.hits = payload.hits.filter(hit => hit && hit.project_type === safeType);
  if (!Number.isFinite(Number(payload.total_hits))) payload.total_hits = payload.hits.length;
  if (String(sort || "").toLowerCase() === "az") {
    payload.hits.sort((a, b) => String(a.title || a.slug || "").localeCompare(String(b.title || b.slug || ""), "tr", { sensitivity: "base", numeric: true }));
  }
  if (payload.hits.length === 0 && q) log(`[MODRINTH] ${JSON.stringify(q)} sorgusu için API 0 ${safeType} sonucu döndürdü.`);
  log(`[MODRINTH] query=${JSON.stringify(q)} version=${safeVersion || "all"} loader=${safeLoader || "all"} category=${safeCategory || "all"} offset=${safeOffset} hits=${payload.hits.length} total=${payload.total_hits} sort=${safeSort}`);
  return payload;
}

async function modrinthGetVersions(projectId, gameVersion, loader) {
  const id = String(projectId || "").trim();
  if (!/^[A-Za-z0-9_-]{2,80}$/.test(id)) throw new Error("Geçersiz Modrinth proje kimliği.");
  const params = new URLSearchParams();
  const gv = String(gameVersion || "").trim().slice(0, 32);
  const ld = String(loader || "").toLowerCase();
  if (gv) params.set("game_versions", JSON.stringify([gv]));
  if (["fabric", "forge", "neoforge", "quilt"].includes(ld)) params.set("loaders", JSON.stringify([ld]));
  params.set("include_changelog", "false");
  const qs = params.toString();
  return await requestJson(`https://api.modrinth.com/v2/project/${encodeURIComponent(id)}/version${qs ? `?${qs}` : ""}`, 20000);
}

async function downloadModrinthVersionObject(ver, destDir, onProgress = null) {
  if (!ver || !Array.isArray(ver.files) || !ver.files.length) throw new Error("Bu mod sürümünde indirilebilir dosya bulunamadı.");
  const primary = ver.files.find(f => f && f.primary) || ver.files[0];
  if (!primary || !primary.url || !primary.filename) throw new Error("Modrinth indirme dosyası eksik metadata içeriyor.");
  const fileUrl = new URL(String(primary.url));
  const allowedHosts = ['modrinth.com', 'cdn.modrinth.com'];
  if (fileUrl.protocol !== "https:" || !allowedHosts.some(host => fileUrl.hostname === host || fileUrl.hostname.endsWith(`.${host}`))) {
    throw new Error("Güvenilmeyen mod indirme adresi reddedildi.");
  }
  let filename = path.basename(String(primary.filename)).replace(/[<>:"/\\|?*\x00-\x1F]/g, "_").replace(/[. ]+$/g, "");
  if (!filename || !/\.jar$/i.test(filename)) throw new Error("İndirilen dosya geçerli bir .jar mod paketi değil.");
  const size = Number(primary.size) || 0;
  if (size <= 0 || size > 250 * 1024 * 1024) throw new Error("Mod dosyası 1 bayt–250 MB sınırının dışında.");
  const hashes = {};
  for (const algorithm of ["sha512", "sha1", "sha256"]) {
    const value = String(primary.hashes && primary.hashes[algorithm] || '').toLowerCase();
    if (value) hashes[algorithm] = value;
  }
  if (!Object.keys(hashes).length) throw new Error("Modrinth dosyası hash bilgisi sağlamadı; mod güvenlik nedeniyle kurulmadı.");
  fs.mkdirSync(destDir, { recursive: true });
  const ext = path.extname(filename);
  const base = path.basename(filename, ext);
  let finalPath = path.join(destDir, filename);
  let suffix = 2;
  while (fs.existsSync(finalPath)) finalPath = path.join(destDir, `${base}-${suffix++}${ext}`);
  const stagedPath = `${finalPath}.${process.pid}.${Date.now()}.${crypto.randomBytes(5).toString('hex')}.part`;
  try {
    const result = await downloadVerifiedToDisk(fileUrl.toString(), stagedPath, {
      hashes, sizeHint: size, maxBytes: 250 * 1024 * 1024, timeoutMs: 120000,
      attempts: 3, requireHash: true, allowedHosts, onProgress
    });
    const fd = fs.openSync(stagedPath, 'r');
    let signature;
    try { signature = Buffer.alloc(4); fs.readSync(fd, signature, 0, 4, 0); }
    finally { fs.closeSync(fd); }
    if (signature[0] !== 0x50 || signature[1] !== 0x4b) throw new Error("İndirilen dosya geçerli bir JAR/ZIP arşivi değil.");
    atomicReplaceFile(stagedPath, finalPath);
    return { path: finalPath, filename: path.basename(finalPath), bytes: result.bytes, hashes: result.hashes };
  } catch (error) {
    try { if (fs.existsSync(stagedPath)) fs.unlinkSync(stagedPath); } catch (_) {}
    throw error;
  }
}

async function modrinthDownload(versionId, destDir) {
  const id = String(versionId || "").trim();
  if (!/^[A-Za-z0-9_-]{2,80}$/.test(id)) throw new Error("Geçersiz Modrinth sürüm kimliği.");
  const ver = await requestJson(`https://api.modrinth.com/v2/version/${encodeURIComponent(id)}`, 20000);
  const downloaded = await downloadModrinthVersionObject(ver, destDir);
  return downloaded.path;
}

function modrinthVersionMatches(ver, gameVersion, loader) {
  return !!ver && Array.isArray(ver.game_versions) && ver.game_versions.includes(gameVersion) &&
    Array.isArray(ver.loaders) && ver.loaders.map(x => String(x).toLowerCase()).includes(String(loader).toLowerCase()) &&
    (!ver.status || ver.status === "listed");
}

async function modrinthInstallProject(projectId, gameVersion, loader, modsDir, iconUrl = "", taskContext = {}) {
  const pid = String(projectId || "").trim();
  const gv = String(gameVersion || "").trim();
  const ld = String(loader || "").toLowerCase();
  const taskId = String(taskContext.taskId || "").slice(0, 100);
  const report = (phase, label, extra = {}) => {
    if (typeof taskContext.onProgress === "function") {
      try { taskContext.onProgress({ projectId: pid, taskId, phase, label, ...extra }); } catch (_) {}
    }
  };
  let safeIconUrl = "";
  try {
    const icon = new URL(String(iconUrl || ""));
    if (icon.protocol === "https:" && icon.hostname === "cdn.modrinth.com") safeIconUrl = icon.toString();
  } catch (_) {}
  if (!/^[A-Za-z0-9_-]{2,80}$/.test(pid)) throw new Error("Geçersiz Modrinth proje kimliği.");
  if (!/^\d+\.\d+(?:\.\d+)?$/.test(gv)) throw new Error("Geçersiz Minecraft sürümü.");
  if (!["fabric", "forge", "neoforge", "quilt"].includes(ld)) throw new Error("Desteklenmeyen mod yükleyicisi.");

  report("resolve", "Uyumlu mod sürümü ve bağımlılıklar aranıyor…", { percent: null });
  const candidates = await modrinthGetVersions(pid, gv, ld);
  const rootVersion = selectCompatibleModrinthVersion(candidates, gv, ld);
  if (!rootVersion) throw new Error(`Bu mod için ${gv} / ${ld} uyumlu, listelenmiş bir sürüm bulunamadı.`);

  let projectMetadata = null;
  try { projectMetadata = await requestJson(`https://api.modrinth.com/v2/project/${encodeURIComponent(pid)}`, 14000); }
  catch (error) { log(`[MODRINTH] Mod kurulurken proje ayrıntısı alınamadı (${pid}): ${error.message}`); }
  for (const candidate of [projectMetadata?.icon_url, projectMetadata?.raw_icon_url]) {
    if (safeIconUrl) break;
    try {
      const parsed = new URL(String(candidate || ''));
      if (parsed.protocol === 'https:' && parsed.hostname === 'cdn.modrinth.com') safeIconUrl = parsed.toString();
    } catch (_) {}
  }

  fs.mkdirSync(modsDir, { recursive: true });
  const staging = path.join(modsDir, `.lamanor-modrinth-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`);
  fs.mkdirSync(staging, { recursive: false });
  const visited = new Set();
  const plannedVersions = [];

  async function fetchVersionById(versionId) {
    const safeId = String(versionId || "").trim();
    if (!/^[A-Za-z0-9_-]{2,80}$/.test(safeId)) throw new Error("Modrinth bağımlılığında geçersiz sürüm kimliği.");
    return requestJson(`https://api.modrinth.com/v2/version/${encodeURIComponent(safeId)}`, 20000);
  }

  async function compatibleDependencyVersion(dep) {
    if (dep.version_id) {
      const exact = await fetchVersionById(dep.version_id);
      if (modrinthVersionMatches(exact, gv, ld)) return exact;
    }
    if (dep.project_id) {
      const versions = await modrinthGetVersions(dep.project_id, gv, ld);
      if (Array.isArray(versions)) {
        const found = selectCompatibleModrinthVersion(versions, gv, ld);
        if (found) return found;
      }
    }
    throw new Error("Gerekli bir bağımlılığın seçili Minecraft/yükleyici sürümüyle uyumlu sürümü bulunamadı.");
  }

  // Önce bağımlılık grafiğini çöz. İndirme aşamasına geçmeden toplam dosya sayısı
  // belli olur; böylece yüzde hesabı yalnızca tahmin değil, gerçek görev toplamıdır.
  async function planVersion(version, depth) {
    if (depth > 6) throw new Error("Mod bağımlılık zinciri güvenlik sınırını aştı.");
    if (!version || !version.id) throw new Error("Modrinth sürüm bilgisi eksik.");
    if (visited.has(version.id)) return;
    visited.add(version.id);
    if (visited.size > 20) throw new Error("Tek mod için 20'den fazla gerekli bağımlılık bulundu; kurulum güvenlik nedeniyle durduruldu.");
    if (!modrinthVersionMatches(version, gv, ld)) throw new Error(`${version.name || version.id} seçili Minecraft sürümü/yükleyicisiyle uyumlu değil.`);
    const required = Array.isArray(version.dependencies)
      ? version.dependencies.filter(d => String(d.dependency_type || "").toLowerCase() === "required")
      : [];
    for (const dep of required) {
      const dependencyVersion = await compatibleDependencyVersion(dep);
      await planVersion(dependencyVersion, depth + 1);
    }
    plannedVersions.push(version);
  }

  const committed = [];
  try {
    await planVersion(rootVersion, 0);
    if (!plannedVersions.length) throw new Error("İndirilecek mod dosyası bulunamadı.");
    report("download", `${plannedVersions.length} mod/bağımlılık dosyası indiriliyor…`, { percent: 0, fileIndex: 0, fileCount: plannedVersions.length });

    const stagedFiles = [];
    for (let index = 0; index < plannedVersions.length; index++) {
      const version = plannedVersions[index];
      const fileNo = index + 1;
      report("download", `${version.name || version.version_number || "Mod"} indiriliyor (${fileNo}/${plannedVersions.length})`, {
        percent: (index / plannedVersions.length) * 90,
        fileIndex: fileNo, fileCount: plannedVersions.length, received: 0, total: 0
      });
      const downloaded = await downloadModrinthVersionObject(version, staging, ({ received, total, percent }) => {
        const localFraction = Number.isFinite(Number(percent)) ? Math.max(0, Math.min(100, Number(percent))) / 100 : null;
        const overallPercent = localFraction == null ? null : ((index + localFraction) / plannedVersions.length) * 90;
        report("download", `${path.basename(String((version.files.find(f => f.primary) || version.files[0]).filename || "Mod"))} indiriliyor`, {
          percent: overallPercent,
          fileIndex: fileNo,
          fileCount: plannedVersions.length,
          received: Number(received) || 0,
          total: Number(total) || 0
        });
      });
      stagedFiles.push(downloaded.path);
      report("verify", `${downloaded.filename} hash ve JAR bütünlüğü doğrulandı`, {
        percent: ((index + 1) / plannedVersions.length) * 90,
        fileIndex: fileNo, fileCount: plannedVersions.length, received: downloaded.bytes, total: downloaded.bytes
      });
    }
    if (!stagedFiles.length) throw new Error("İndirilecek mod dosyası bulunamadı.");

    report("commit", "Doğrulanan modlar profile aktarılıyor…", { percent: 94, fileIndex: plannedVersions.length, fileCount: plannedVersions.length });
    // Tüm dosyalar önce staging klasöründe doğrulandı; canlı mods klasörüne
    // geçiş bir transaction gibi yapılır, başarısız olursa eklenen dosyalar geri alınır.
    for (const stagedPath of stagedFiles) {
      const original = path.basename(stagedPath);
      const ext = path.extname(original);
      const base = path.basename(original, ext);
      let finalPath = path.join(modsDir, original);
      let suffix = 2;
      while (fs.existsSync(finalPath)) finalPath = path.join(modsDir, `${base}-${suffix++}${ext}`);
      fs.renameSync(stagedPath, finalPath);
      committed.push(finalPath);
    }
    const rootPath = committed[committed.length - 1];
    if (!rootPath) throw new Error("Mod kurulumu hiçbir JAR dosyası üretmedi.");
    const installIndex = readModrinthInstallIndex(modsDir);
    installIndex[pid] = {
      projectId: pid,
      versionId: rootVersion.id,
      version: String(rootVersion.version_number || rootVersion.name || ''),
      gameVersion: gv,
      loader: ld,
      name: String(projectMetadata?.title || rootVersion.name || pid).slice(0, 100),
      description: String(projectMetadata?.description || '').slice(0, 300),
      rootFile: path.basename(rootPath),
      files: committed.map(f => path.basename(f)),
      iconUrl: safeIconUrl,
      installedAt: new Date().toISOString(),
    };
    writeModrinthInstallIndex(installIndex, modsDir);
    log(`Modrinth kurulum işlemi tamamlandı: ${pid} (${gv}/${ld}, ${committed.length} dosya)`);
    report("done", "Mod ve gerekli bağımlılıkları başarıyla kuruldu.", { percent: 100, fileIndex: plannedVersions.length, fileCount: plannedVersions.length });
    return { projectId: pid, versionId: rootVersion.id, rootFile: path.basename(rootPath), files: committed.map(f => path.basename(f)) };
  } catch (error) {
    for (const finalPath of committed) {
      try { if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath); } catch (_) {}
    }
    report("error", error.message || "Mod kurulumu başarısız oldu.", { percent: null });
    throw error;
  } finally {
    try { fs.rmSync(staging, { recursive: true, force: true }); } catch (_) {}
  }
}

// ── Modrinth içerik mağazası: resource pack + shader ────────────────────────
const MODRINTH_CONTENT_TYPES = Object.freeze({
  resourcepack: { directory: 'resourcepacks', label: 'Kaynak paketi' },
  shader: { directory: 'shaderpacks', label: 'Shader' }
});
function contentIndexPath(directory) { return path.join(directory, '.lamanor-modrinth-content.json'); }
function readModrinthContentIndex(directory) {
  try {
    const value = JSON.parse(fs.readFileSync(contentIndexPath(directory), 'utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch (_) { return {}; }
}
function writeModrinthContentIndex(directory, index) {
  const target = contentIndexPath(directory);
  const temp = `${target}.${process.pid}.${crypto.randomBytes(5).toString('hex')}.part`;
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(temp, JSON.stringify(index, null, 2), { flag: 'wx' });
  atomicReplaceFile(temp, target);
}
function safeModrinthContentFilename(value) {
  let filename = path.basename(String(value || 'content.zip'))
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').replace(/[. ]+$/g, '').slice(0, 160);
  if (!filename || !/\.zip$/i.test(filename)) throw new Error('Modrinth kaynak paketi/shader dosyası .zip biçiminde olmalıdır.');
  return filename;
}
async function downloadModrinthContentVersion(version, destinationDirectory, onProgress = null) {
  if (!version || !Array.isArray(version.files) || !version.files.length) throw new Error('Modrinth sürümünde indirilebilir ZIP bulunamadı.');
  const file = version.files.find(item => item && item.primary) || version.files[0];
  if (!file || !file.url || !file.filename) throw new Error('Modrinth ZIP metadata bilgisi eksik.');
  const url = new URL(String(file.url));
  if (url.protocol !== 'https:' || !/(^|\.)modrinth\.com$/i.test(url.hostname) && !/(^|\.)cdn\.modrinth\.com$/i.test(url.hostname)) {
    throw new Error('Güvenilmeyen Modrinth içerik adresi reddedildi.');
  }
  const filename = safeModrinthContentFilename(file.filename);
  const hashes = {};
  for (const algorithm of ['sha512', 'sha1', 'sha256']) {
    const value = String(file.hashes && file.hashes[algorithm] || '').toLowerCase();
    if (value) hashes[algorithm] = value;
  }
  if (!Object.keys(hashes).length) throw new Error('Modrinth dosyası hash bilgisi içermiyor; kurulum güvenlik nedeniyle durduruldu.');
  const size = Number(file.size) || 0;
  if (size <= 0 || size > 512 * 1024 * 1024) throw new Error('Kaynak paketi/shader boyutu 1 bayt–512 MB sınırının dışında.');
  fs.mkdirSync(destinationDirectory, { recursive: true });
  const staging = path.join(destinationDirectory, `.lamanor-content-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`);
  fs.mkdirSync(staging, { recursive: false });
  const stagedPath = path.join(staging, filename);
  try {
    const download = await downloadVerifiedToDisk(url.toString(), stagedPath, {
      hashes, sizeHint: size, maxBytes: 512 * 1024 * 1024, timeoutMs: 120000,
      attempts: 3, requireHash: true, allowedHosts: ['modrinth.com', 'cdn.modrinth.com'], onProgress
    });
    const fd = fs.openSync(stagedPath, 'r');
    let signature;
    try { signature = Buffer.alloc(4); fs.readSync(fd, signature, 0, 4, 0); }
    finally { fs.closeSync(fd); }
    if (signature.toString('hex') !== '504b0304' && signature.toString('hex') !== '504b0506' && signature.toString('hex') !== '504b0708') {
      throw new Error('İndirilen dosya ZIP arşivi değil; dosya kurulmadı.');
    }
    let finalPath = path.join(destinationDirectory, filename);
    const base = path.basename(filename, '.zip'); let suffix = 2;
    while (fs.existsSync(finalPath)) finalPath = path.join(destinationDirectory, `${base}-${suffix++}.zip`);
    fs.renameSync(stagedPath, finalPath);
    return { path: finalPath, filename: path.basename(finalPath), bytes: download.bytes, hashes: download.hashes };
  } finally {
    try { fs.rmSync(staging, { recursive: true, force: true }); } catch (_) {}
  }
}
async function modrinthInstallContentProject(projectId, gameVersion, contentType, profileVersionId, profileLoader, taskContext = {}) {
  const pid = String(projectId || '').trim();
  const gv = String(gameVersion || '').trim();
  const type = String(contentType || '').toLowerCase();
  const config = MODRINTH_CONTENT_TYPES[type];
  if (!/^[A-Za-z0-9_-]{2,80}$/.test(pid)) throw new Error('Geçersiz Modrinth proje kimliği.');
  if (!/^\d+\.\d+(?:\.\d+)?$/.test(gv)) throw new Error('Geçerli Minecraft sürümü seçilmedi.');
  if (!config) throw new Error('Yalnızca resourcepack ve shader içerikleri kurulabilir.');
  const report = (phase, label, extra = {}) => {
    if (typeof taskContext.onProgress === 'function') {
      try { taskContext.onProgress({ projectId: pid, taskId: String(taskContext.taskId || ''), phase, label, ...extra }); } catch (_) {}
    }
  };
  const profile = getModsProfile(String(profileVersionId || ''), String(profileLoader || ''));
  const targetDirectory = path.join(profile.instanceDir, config.directory);
  fs.mkdirSync(targetDirectory, { recursive: true });
  report('resolve', `${config.label} için Minecraft ${gv} uyumluluğu denetleniyor…`, { percent: null });
  const versions = await modrinthGetVersions(pid, gv, '');
  // Shader/resource-pack sürümünde önce kararlı Release, sonra en yeni yayın
  // seçilir. Beta/Alpha yalnızca o Minecraft sürümü için Release yoksa kullanılır.
  const selected = selectCompatibleModrinthVersion(versions, gv, '');
  if (!selected) throw new Error(`Bu ${config.label.toLowerCase()} için Minecraft ${gv} ile uyumlu indirilebilir sürüm bulunamadı.`);
  let project = {};
  try { project = await requestJson(`https://api.modrinth.com/v2/project/${encodeURIComponent(pid)}`, 16000); } catch (_) {}
  if (project.project_type !== type) throw new Error(`Modrinth projesi ${type} türünde değil.`);
  report('download', `${String(project.title || selected.name || config.label)} indiriliyor…`, { percent: 0 });
  const downloaded = await downloadModrinthContentVersion(selected, targetDirectory, ({ received, total, percent }) => {
    report('download', `${config.label} dosyası indiriliyor…`, { received, total, percent });
  });
  const index = readModrinthContentIndex(targetDirectory);
  index[pid] = {
    projectId: pid,
    projectType: type,
    name: String(project.title || selected.name || downloaded.filename).slice(0, 120),
    versionId: String(selected.id || ''),
    version: String(selected.version_number || selected.name || '').slice(0, 80),
    versionType: String(selected.version_type || 'unknown').slice(0, 20),
    gameVersion: gv,
    filename: downloaded.filename,
    sha512: downloaded.hashes.sha512 || '',
    sha256: downloaded.hashes.sha256 || '',
    sha1: downloaded.hashes.sha1 || '',
    installedAt: new Date().toISOString()
  };
  try { writeModrinthContentIndex(targetDirectory, index); }
  catch (error) { try { fs.unlinkSync(downloaded.path); } catch (_) {} throw error; }
  report('done', `${config.label} doğrulandı ve ${config.directory} klasörüne eklendi.`, { percent: 100 });
  log(`[MODRINTH-CONTENT] ${type} kuruldu: ${pid} -> ${downloaded.filename} (${gv})`);
  return { ok: true, projectId: pid, projectType: type, filename: downloaded.filename, path: downloaded.path, versionId: selected.id };
}
function removeInstalledModrinthContent(projectId, contentType, profileVersionId, profileLoader) {
  const pid = String(projectId || '').trim();
  const config = MODRINTH_CONTENT_TYPES[String(contentType || '').toLowerCase()];
  if (!/^[A-Za-z0-9_-]{2,80}$/.test(pid) || !config) throw new Error('Geçersiz Modrinth içerik kimliği veya türü.');
  const profile = getModsProfile(String(profileVersionId || ''), String(profileLoader || ''));
  const directory = path.resolve(profile.instanceDir, config.directory);
  const index = readModrinthContentIndex(directory);
  const entry = index[pid];
  if (!entry) throw new Error('Bu içerik seçili profilin Lamanor kurulum kaydında bulunamadı.');
  const filename = String(entry.filename || '');
  if (!/^[^\\/]{1,160}\.zip$/i.test(filename) || path.basename(filename) !== filename) throw new Error('İçerik dosyası güvenli bir ZIP adı değil.');
  const target = path.resolve(directory, filename);
  const relative = path.relative(directory, target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('İçerik dosyası izin verilen klasörün dışında.');
  const stat = fs.lstatSync(target);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('İçerik dosyası normal bir dosya değil; kaldırma durduruldu.');
  const quarantine = path.join(directory, `.lamanor-remove-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.zip`);
  fs.renameSync(target, quarantine);
  try {
    delete index[pid];
    writeModrinthContentIndex(directory, index);
    fs.unlinkSync(quarantine);
  } catch (error) {
    try { if (fs.existsSync(quarantine) && !fs.existsSync(target)) fs.renameSync(quarantine, target); } catch (restoreError) { log(`[MODRINTH-CONTENT] Kaldırma geri alma uyarısı: ${restoreError.message}`); }
    throw error;
  }
  log(`[MODRINTH-CONTENT] ${config.label} kaldırıldı: ${pid} -> ${filename}`);
  return { ok: true, projectId: pid, filename };
}

function listInstalledModrinthContent(contentType, profileVersionId, profileLoader) {
  const config = MODRINTH_CONTENT_TYPES[String(contentType || '').toLowerCase()];
  if (!config) return [];
  const profile = getModsProfile(String(profileVersionId || ''), String(profileLoader || ''));
  const directory = path.join(profile.instanceDir, config.directory);
  const index = readModrinthContentIndex(directory);
  const result = [];
  for (const [projectId, entry] of Object.entries(index)) {
    const filename = String(entry && entry.filename || '');
    if (!/^[^\\/]{1,160}\.zip$/i.test(filename) || path.basename(filename) !== filename) continue;
    const fullPath = path.join(directory, filename);
    try {
      const stat = fs.lstatSync(fullPath);
      if (!stat.isFile() || stat.isSymbolicLink()) continue;
      result.push({ projectId, name: String(entry.name || filename), version: String(entry.version || ''), filename, size: stat.size, projectType: config.directory });
    } catch (_) {}
  }
  return result.sort((a, b) => a.name.localeCompare(b.name, 'tr'));
}

// Loader kimlikleri kendi sürüm numaralarını da taşıyabilir. Önce oyun
// sürümünü loader kimlik biçimine göre ayır; ilk semver parçasını körlemesine
// almak Fabric/Quilt sürümünü Minecraft sürümü sanma hatası üretir.
function extractMinecraftGameVersion(versionId, loader) {
  const raw = String(versionId || '').trim();
  const type = String(loader || '').toLowerCase();
  let match = null;
  if (type === 'fabric' || type === 'quilt') match = raw.match(/^(?:fabric|quilt)-loader-[^-]+-(\d+\.\d+(?:\.\d+)?)/i);
  if (!match && (type === 'forge' || type === 'neoforge')) match = raw.match(/^(\d+\.\d+(?:\.\d+)?)-(?:forge|neoforge)-/i);
  if (!match) match = raw.match(/^(\d+\.\d+(?:\.\d+)?)(?:$|-)/);
  if (!match) {
    const all = raw.match(/\d+\.\d+(?:\.\d+)?/g);
    if (all && all.length) match = [all[0], all[0]];
  }
  return match ? match[1] : '';
}

// ── Modrinth kurulu mod güncelleme merkezi ───────────────────────────────────
async function checkInstalledModrinthUpdates(profileVersionId, profileLoader) {
  const profile = getModsProfile(String(profileVersionId || ''), String(profileLoader || ''));
  const modsDir = profile.modsDir;
  const loader = String(profile.loader || '').toLowerCase();
  const gameVersion = extractMinecraftGameVersion(profileVersionId, loader);
  if (!gameVersion || !['fabric', 'forge', 'neoforge', 'quilt'].includes(loader)) {
    return { ok: true, scanned: 0, updates: [], skipped: 0, error: 'Mod güncellemelerini kontrol etmek için bir modlu Minecraft profili seçin.' };
  }
  const index = readModrinthInstallIndex(modsDir);
  const candidates = Object.entries(index).filter(([id, entry]) => /^[A-Za-z0-9_-]{2,80}$/.test(id) && entry && entry.versionId && entry.rootFile);
  const updates = []; const errors = []; let cursor = 0;
  async function worker() {
    while (cursor < candidates.length) {
      const [projectId, entry] = candidates[cursor++];
      try {
        const rootFile = path.basename(String(entry.rootFile || ''));
        if (!rootFile || rootFile !== entry.rootFile || !/\.jar$/i.test(rootFile)) continue;
        const active = path.join(modsDir, rootFile);
        const disabled = `${active}.disabled`;
        if (!fs.existsSync(active) && !fs.existsSync(disabled)) continue;
        const versions = await modrinthGetVersions(projectId, gameVersion, loader);
        const newest = Array.isArray(versions) ? versions.find(item => modrinthVersionMatches(item, gameVersion, loader) && Array.isArray(item.files) && item.files.length) : null;
        if (newest && String(newest.id) !== String(entry.versionId)) {
          updates.push({
            projectId,
            name: String(entry.name || projectId).slice(0, 100),
            installedVersion: String(entry.version || ''),
            latestVersion: String(newest.version_number || newest.name || ''),
            latestVersionId: String(newest.id),
            datePublished: String(newest.date_published || ''),
            rootFile,
            enabled: fs.existsSync(active),
            gameVersion,
            loader
          });
        }
      } catch (error) {
        errors.push({ projectId, name: String(entry.name || projectId), error: String(error.message || error).slice(0, 240) });
      }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  updates.sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  return { ok: true, scanned: candidates.length, updates, errors, skipped: Math.max(0, candidates.length - updates.length - errors.length) };
}
async function restoreModrinthModBackup(backupDir, modsDir, projectId, previousEntry) {
  const manifestPath = path.join(backupDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!manifest || manifest.projectId !== projectId || !manifest.previousEntry || typeof manifest.previousEntry !== 'object') throw new Error('Mod yedeğinin manifest doğrulaması başarısız.');
  const expectedFiles = new Map();
  for (const item of Array.isArray(manifest.backupFiles) ? manifest.backupFiles : []) {
    if (typeof item === 'string') expectedFiles.set(path.basename(item), null); // PATCH34 öncesi yedeklerle geriye uyumluluk
    else if (item && typeof item === 'object' && typeof item.name === 'string') expectedFiles.set(path.basename(item.name), item);
  }
  const backupFiles = fs.readdirSync(backupDir, { withFileTypes: true }).filter(entry => entry.isFile() && !entry.isSymbolicLink() && /\.jar(?:\.disabled)?$/i.test(entry.name));
  const restored = new Set();
  for (const entry of backupFiles) {
    const source = path.join(backupDir, entry.name);
    const expected = expectedFiles.get(entry.name);
    if (!expectedFiles.has(entry.name)) continue;
    const sourceStat = fs.lstatSync(source);
    if (!sourceStat.isFile() || sourceStat.isSymbolicLink() || sourceStat.size <= 0 || sourceStat.size > 250 * 1024 * 1024) throw new Error(`Yedek mod dosyası güvenli değil: ${entry.name}`);
    if (expected && Number(expected.size) !== sourceStat.size) throw new Error(`Yedek mod boyutu doğrulanamadı: ${entry.name}`);
    if (expected && expected.sha256) {
      const actual = await hashFile(source, 'sha256');
      if (actual.toLowerCase() !== String(expected.sha256).toLowerCase()) throw new Error(`Yedek mod SHA-256 doğrulaması başarısız: ${entry.name}`);
    }
    const target = path.join(modsDir, entry.name);
    const logicalBase = entry.name.replace(/\.disabled$/i, '');
    const opposite = entry.name.toLowerCase().endsWith('.disabled')
      ? path.join(modsDir, logicalBase)
      : `${target}.disabled`;
    const temp = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.restore`;
    // Önce yedeği hedef klasörde geçici dosyaya kopyala. Kaynak okunamıyorsa mevcut
    // etkin/devre dışı dosyaya dokunma; sonra karşıt biçimi kaldırıp atomik değiştir.
    fs.copyFileSync(source, temp, fs.constants.COPYFILE_EXCL);
    try {
      if (fs.existsSync(opposite)) fs.unlinkSync(opposite);
      atomicReplaceFile(temp, target);
    } catch (error) {
      try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch (_) {}
      throw new Error(`Önceki mod biçimi geri yüklenemedi (${path.basename(target)}): ${error.message}`);
    }
    restored.add(entry.name);
  }
  if (!restored.size) throw new Error('Güncelleme yedeğinde doğrulanabilir JAR bulunamadı.');
  // A .jar.disabled file is the disabled form of its .jar base name. Treat
  // both forms as the same logical file so rollback does not delete its own restore.
  const restoredBases = new Set(Array.from(restored).map(name => name.replace(/\.disabled$/i, '')));
  const currentIndex = readModrinthInstallIndex(modsDir);
  const currentEntry = currentIndex[projectId];
  const currentFiles = new Set([...(Array.isArray(currentEntry && currentEntry.files) ? currentEntry.files : []), currentEntry && currentEntry.rootFile].filter(Boolean).map(value => path.basename(String(value))));
  // Başka Modrinth projeleri tarafından da kullanılan bağımlılık dosyalarını silme.
  const referencedByOtherProject = new Set();
  for (const [otherId, other] of Object.entries(currentIndex)) {
    if (otherId === projectId || !other) continue;
    for (const filename of [...(Array.isArray(other.files) ? other.files : []), other.rootFile].filter(Boolean)) referencedByOtherProject.add(path.basename(String(filename)));
  }
  for (const filename of currentFiles) {
    if (restoredBases.has(filename) || referencedByOtherProject.has(filename)) continue;
    for (const candidate of [path.join(modsDir, filename), `${path.join(modsDir, filename)}.disabled`]) {
      try { if (fs.existsSync(candidate)) fs.unlinkSync(candidate); } catch (_) {}
    }
  }
  currentIndex[projectId] = previousEntry;
  writeModrinthInstallIndex(currentIndex, modsDir);
  return { restoredFiles: Array.from(restored) };
}

async function updateInstalledModrinthProject(projectId, profileVersionId, profileLoader, taskContext = {}) {
  const pid = String(projectId || '').trim();
  const profile = getModsProfile(String(profileVersionId || ''), String(profileLoader || ''));
  const modsDir = profile.modsDir;
  const indexBefore = readModrinthInstallIndex(modsDir);
  const previous = indexBefore[pid];
  if (!previous) throw new Error('Bu Modrinth projesi seçili profilin kurulum kaydında bulunamadı.');
  const profileBackupRoot = path.join(P.DATA_DIR, 'mod-backups', String(profile.profileId || 'legacy').replace(/[^A-Za-z0-9_.-]/g, '_'));
  const backupDir = path.join(profileBackupRoot, `${Date.now()}-${pid}-${crypto.randomBytes(3).toString('hex')}`);
  fs.mkdirSync(backupDir, { recursive: true });
  const oldFiles = Array.from(new Set([...(Array.isArray(previous.files) ? previous.files : []), previous.rootFile].filter(Boolean)))
    .map(value => path.basename(String(value))).filter(value => value && value === path.basename(value) && /\.jar$/i.test(value));
  try {
    const backupFiles = [];
    for (const filename of oldFiles) {
      const source = path.join(modsDir, filename);
      const disabled = `${source}.disabled`;
      const actual = fs.existsSync(source) ? source : fs.existsSync(disabled) ? disabled : '';
      if (actual) {
        const stat = fs.lstatSync(actual);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size <= 0 || stat.size > 250 * 1024 * 1024) throw new Error(`${filename} güvenli normal mod dosyası değil; güncelleme durduruldu.`);
        const backupName = path.basename(actual);
        const backupPath = path.join(backupDir, backupName);
        fs.copyFileSync(actual, backupPath, fs.constants.COPYFILE_EXCL);
        backupFiles.push({ name: backupName, size: stat.size, sha256: await hashFile(backupPath, 'sha256') });
      }
    }
    if (!backupFiles.length) throw new Error('Güncelleme öncesinde yedeklenecek mevcut mod dosyası bulunamadı; işlem güvenlik için durduruldu.');
    fs.writeFileSync(path.join(backupDir, 'manifest.json'), JSON.stringify({
      schemaVersion: 2, projectId: pid, profileId: profile.profileId,
      previousEntry: previous, backupFiles, createdAt: new Date().toISOString()
    }, null, 2), { flag: 'wx' });

    const gameVersion = extractMinecraftGameVersion(profileVersionId, profile.loader);
    if (!gameVersion) throw new Error('Seçili profilin Minecraft sürümü ayrıştırılamadı.');
    const installed = await modrinthInstallProject(pid, gameVersion, profile.loader, modsDir, previous.iconUrl || '', taskContext);
    const indexAfter = readModrinthInstallIndex(modsDir);
    const next = indexAfter[pid];
    if (!installed || !next || !next.rootFile || !fs.existsSync(path.join(modsDir, next.rootFile))) {
      throw new Error('Yeni mod dosyaları kuruldu olarak raporlandı ancak indeks doğrulaması başarısız.');
    }
    if (previous.rootFile && !fs.existsSync(path.join(modsDir, previous.rootFile)) && fs.existsSync(`${path.join(modsDir, previous.rootFile)}.disabled`)) {
      const newRoot = path.join(modsDir, next.rootFile);
      if (fs.existsSync(newRoot)) fs.renameSync(newRoot, `${newRoot}.disabled`);
    }
    const keep = new Set((Array.isArray(next.files) ? next.files : []).map(x => path.basename(String(x))));
    keep.add(path.basename(String(next.rootFile)));
    const cleanupErrors = [];
    for (const filename of oldFiles) {
      if (keep.has(filename)) continue;
      for (const candidate of [path.join(modsDir, filename), `${path.join(modsDir, filename)}.disabled`]) {
        try { if (fs.existsSync(candidate)) fs.unlinkSync(candidate); }
        catch (error) { cleanupErrors.push(`${path.basename(candidate)}: ${error.message}`); }
      }
    }
    log(`[MODRINTH-UPDATE] ${pid} ${previous.version || 'unknown'} -> ${next.version || 'unknown'}; backup=${backupDir}`);
    pruneModrinthModBackups(profileVersionId, profileLoader, 20, 180);
    return { ok: true, projectId: pid, name: next.name || previous.name, oldVersion: previous.version || '', newVersion: next.version || '', backupDir, cleanupWarnings: cleanupErrors };
  } catch (error) {
    // Commit sonrasında beklenmeyen bir sorun çıkarsa önceki mod ve indeks
    // kaydı geri yüklenir. Yedek yoksa asıl hatayı koruyarak ayrı bir uyarı yaz.
    try { await restoreModrinthModBackup(backupDir, modsDir, pid, previous); }
    catch (rollbackError) { log(`[MODS-UPDATE] ${pid} geri alma uyarısı: ${rollbackError.message}`); }
    throw error;
  }
}
function listModrinthModBackups(profileVersionId, profileLoader) {
  const profile = getModsProfile(String(profileVersionId || ''), String(profileLoader || ''));
  const root = path.resolve(P.DATA_DIR, 'mod-backups', String(profile.profileId || 'legacy').replace(/[^A-Za-z0-9_.-]/g, '_'));
  if (!fs.existsSync(root)) return [];
  const items = [];
  for (const dirent of fs.readdirSync(root, { withFileTypes: true })) {
    if (!dirent.isDirectory() || dirent.isSymbolicLink() || !/^[A-Za-z0-9_.-]{1,160}$/.test(dirent.name)) continue;
    const backupDir = path.join(root, dirent.name);
    try {
      const manifest = JSON.parse(fs.readFileSync(path.join(backupDir, 'manifest.json'), 'utf8'));
      if (!manifest || manifest.profileId !== profile.profileId || !/^[A-Za-z0-9_-]{2,80}$/.test(String(manifest.projectId || '')) || !manifest.previousEntry) continue;
      const files = Array.isArray(manifest.backupFiles) ? manifest.backupFiles : [];
      items.push({
        backupId: dirent.name, projectId: manifest.projectId,
        name: String(manifest.previousEntry.name || manifest.projectId).slice(0, 100),
        version: String(manifest.previousEntry.version || '').slice(0, 80),
        createdAt: String(manifest.createdAt || '').slice(0, 40),
        fileCount: files.length,
        schemaVersion: Number(manifest.schemaVersion) || 1
      });
    } catch (_) {}
  }
  return items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 50);
}
function pruneModrinthModBackups(profileVersionId, profileLoader, maxEntries = 20, maxAgeDays = 180) {
  const profile = getModsProfile(String(profileVersionId || ''), String(profileLoader || ''));
  const root = path.resolve(P.DATA_DIR, 'mod-backups', String(profile.profileId || 'legacy').replace(/[^A-Za-z0-9_.-]/g, '_'));
  if (!fs.existsSync(root)) return;
  const entries = listModrinthModBackups(profileVersionId, profileLoader);
  const cutoff = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
  entries.forEach((entry, index) => {
    const created = Date.parse(entry.createdAt) || 0;
    if (index >= maxEntries || (created > 0 && created < cutoff)) {
      const full = path.resolve(root, entry.backupId);
      const relative = path.relative(root, full);
      if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) {
        try { fs.rmSync(full, { recursive: true, force: true }); } catch (error) { log(`[MODS-UPDATE] Eski yedek temizlenemedi (${entry.backupId}): ${error.message}`); }
      }
    }
  });
}
async function rollbackModrinthModBackup(backupId, profileVersionId, profileLoader) {
  const profile = getModsProfile(String(profileVersionId || ''), String(profileLoader || ''));
  const root = path.resolve(P.DATA_DIR, 'mod-backups', String(profile.profileId || 'legacy').replace(/[^A-Za-z0-9_.-]/g, '_'));
  const safeId = String(backupId || '').trim();
  if (!/^[A-Za-z0-9_.-]{1,160}$/.test(safeId)) throw new Error('Yedek kimliği geçersiz.');
  const backupDir = path.resolve(root, safeId);
  const relative = path.relative(root, backupDir);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Yedek klasörü izin verilen profil alanının dışında.');
  const manifest = JSON.parse(fs.readFileSync(path.join(backupDir, 'manifest.json'), 'utf8'));
  if (!manifest || manifest.profileId !== profile.profileId || !/^[A-Za-z0-9_-]{2,80}$/.test(String(manifest.projectId || ''))) throw new Error('Yedek bu Minecraft profiline ait değil.');
  const previousEntry = manifest.previousEntry;
  if (!previousEntry || typeof previousEntry !== 'object' || !previousEntry.rootFile) throw new Error('Yedekte geri yüklenecek Modrinth kurulum kaydı yok.');
  const result = await restoreModrinthModBackup(backupDir, profile.modsDir, manifest.projectId, previousEntry);
  log(`[MODRINTH-ROLLBACK] ${manifest.projectId} için ${safeId} yedeği kullanıcı tarafından geri yüklendi.`);
  return { ok: true, projectId: manifest.projectId, name: String(previousEntry.name || manifest.projectId), version: String(previousEntry.version || ''), restoredFiles: result.restoredFiles };
}

async function updateAllInstalledModrinthProjects(profileVersionId, profileLoader) {
  const checked = await checkInstalledModrinthUpdates(profileVersionId, profileLoader);
  const updated = []; const failed = [];
  for (const item of checked.updates) {
    try { updated.push(await updateInstalledModrinthProject(item.projectId, profileVersionId, profileLoader)); }
    catch (error) { failed.push({ projectId: item.projectId, name: item.name, error: String(error.message || error).slice(0, 240) }); }
  }
  return { ok: failed.length === 0, checked: checked.scanned, available: checked.updates.length, updated, failed, checkErrors: checked.errors || [] };
}

// ── Skin Yönetimi ────────────────────────────────────────────────────
const SKIN_META_FILE = () => path.join(P.DATA_DIR, "skins", "meta.json");

function readSkinMeta() {
  try { return JSON.parse(fs.readFileSync(SKIN_META_FILE(), "utf8")) || {}; }
  catch (e) { return {}; }
}
function writeSkinMeta(meta) {
  try {
    fs.mkdirSync(path.dirname(SKIN_META_FILE()), { recursive: true });
    fs.writeFileSync(SKIN_META_FILE(), JSON.stringify(meta, null, 2), "utf8");
  } catch (e) {}
}
const DEFAULT_SKINS_FILE = () => path.join(__dirname, "src", "default-skins.json");

// Dağıtımla gelen resmi 9 varsayılan görünüm (JSON önbelleği).
let defaultSkinsCache = null;
function readDefaultSkins() {
  if (defaultSkinsCache) return defaultSkinsCache;
  try {
    const raw = JSON.parse(fs.readFileSync(DEFAULT_SKINS_FILE(), "utf8"));
    defaultSkinsCache = Array.isArray(raw)
      ? raw.filter(s => s && s.name && typeof s.data === "string" && s.data.length > 100)
      : [];
  } catch (e) { defaultSkinsCache = []; }
  return defaultSkinsCache;
}
function defaultSkinNamesLower() {
  const set = new Set(["steve", "alex"]);
  readDefaultSkins().forEach(s => set.add(String(s.name).toLowerCase()));
  return set;
}

// Her kullanıcıda kurulumdan sonra kesinlikle 9 varsayılan görünümün
// bulunmasını sağlar: eksik olanları src/default-skins.json'dan yazar
// ve mevcut olanların model alanını da default-skins.json ile senkronize eder.
function seedDefaultSkins() {
  const defaults = readDefaultSkins();
  if (!defaults.length) return 0;
  const existing = new Map();  // key: lowercase name → actual filename base
  try {
    for (const f of fs.readdirSync(P.SKINS_DIR)) {
      if (f.toLowerCase().endsWith(".png")) {
        const base = f.replace(/\.png$/i, "");
        existing.set(base.toLowerCase(), base);
      }
    }
  } catch (e) {}
  const meta = readSkinMeta();
  let written = 0, metaChanged = false;
  for (const s of defaults) {
    const base = String(s.name);
    const correctModel = s.model === "slim" ? "slim" : "classic";
    const existingBase = existing.get(base.toLowerCase());
    if (existingBase) {
      // Dosya var: model yanlışsa düzelt
      if (meta[existingBase]?.model !== correctModel) {
        meta[existingBase] = { model: correctModel };
        metaChanged = true;
        log(`seedDefaultSkins: model düzeltildi ${existingBase} → ${correctModel}`);
      }
      continue;
    }
    // Dosya yok: yaz
    try {
      const buf = Buffer.from(s.data, "base64");
      const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      if (!buf.length || !buf.slice(0, 8).equals(pngSig)) continue;
      fs.writeFileSync(path.join(P.SKINS_DIR, base + ".png"), buf);
      meta[base] = { model: correctModel };
      existing.set(base.toLowerCase(), base);
      written++;
      metaChanged = true;
    } catch (e) { log(`seedDefaultSkins: ${base} yazılamadı: ${e.message}`); }
  }
  if (metaChanged) {
    writeSkinMeta(meta);
    if (written) log(`seedDefaultSkins: ${written} varsayılan görünüm eklendi (toplam ${defaults.length} hedef)`);
  }
  return written;
}

function listSkins() {
  seedDefaultSkins();
  const defaults = readDefaultSkins();
  const builtins = defaultSkinNamesLower();
  const meta = readSkinMeta();

  // Mevcut PNG dosyalarını indexle
  const fileMap = new Map();  // lowercase name → actual filename base
  if (fs.existsSync(P.SKINS_DIR)) {
    for (const f of fs.readdirSync(P.SKINS_DIR)) {
      if (f.toLowerCase().endsWith(".png")) {
        const base = f.replace(/\.png$/i, "");
        fileMap.set(base.toLowerCase(), base);
      }
    }
  }

  const skins = [];
  const added = new Set();

  // 1) Önce default-skins.json sırasına göre yerleştir (Steve, Alex, Ari…)
  for (const s of defaults) {
    const lower = String(s.name).toLowerCase();
    const actualBase = fileMap.get(lower);
    if (!actualBase || added.has(lower)) continue;
    added.add(lower);
    const correctModel = s.model === "slim" ? "slim" : "classic";
    skins.push({
      name: actualBase,
      model: meta[actualBase]?.model === "slim" ? "slim" : (meta[actualBase]?.model === "classic" ? "classic" : correctModel),
      builtin: true,
      path: path.join(P.SKINS_DIR, actualBase + ".png"),
      sha256: crypto.createHash("sha256").update(fs.readFileSync(path.join(P.SKINS_DIR, actualBase + ".png"))).digest("hex"),
    });
  }

  // 2) Kullanıcının eklediği görünümler (default dışı, alfabetik)
  const customEntries = [];
  for (const [lower, actualBase] of fileMap) {
    if (added.has(lower)) continue;
    customEntries.push({
      name: actualBase,
      model: meta[actualBase]?.model === "slim" ? "slim" : "classic",
      builtin: false,
      path: path.join(P.SKINS_DIR, actualBase + ".png"),
      sha256: crypto.createHash("sha256").update(fs.readFileSync(path.join(P.SKINS_DIR, actualBase + ".png"))).digest("hex"),
    });
  }
  customEntries.sort((a, b) => a.name.localeCompare(b.name, "tr"));
  skins.push(...customEntries);

  return skins;
}
function skinFilePath(name) {
  return path.join(P.SKINS_DIR, safeSkinName(name));
}
function isMinecraftSkinPng(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 100) return false;
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buf.slice(0, 8).equals(pngSig) || buf.length < 24) return false;
  try { return buf.readUInt32BE(16) === 64 && buf.readUInt32BE(20) === 64; }
  catch (_) { return false; }
}

function atomicReplaceFile(tmpPath, destinationPath) {
  const backupPath = `${destinationPath}.backup-${process.pid}-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
  let backedUp = false;
  try {
    if (fs.existsSync(destinationPath)) {
      fs.renameSync(destinationPath, backupPath);
      backedUp = true;
    }
    fs.renameSync(tmpPath, destinationPath);
    if (backedUp) fs.rmSync(backupPath, { force: true });
    return true;
  } catch (error) {
    try {
      if (fs.existsSync(destinationPath)) fs.unlinkSync(destinationPath);
      if (backedUp && fs.existsSync(backupPath)) fs.renameSync(backupPath, destinationPath);
    } catch (restoreError) {
      log(`atomicReplaceFile: önceki dosya geri yüklenemedi (${destinationPath}): ${restoreError.message}`);
    }
    throw error;
  } finally {
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (_) {}
    try { if (fs.existsSync(backupPath) && fs.existsSync(destinationPath)) fs.unlinkSync(backupPath); } catch (_) {}
  }
}

function saveSkinFile(name, model, base64Png) {
  const dest = skinFilePath(name);
  const b64 = String(base64Png || "").replace(/^data:[^;]+;base64,/, "");
  let buf;
  try { buf = Buffer.from(b64, "base64"); } catch (e) { return false; }
  if (!buf.length || buf.length > MAX_SKIN_BYTES) return false;
  if (!isMinecraftSkinPng(buf)) {
    log(`saveSkinFile: geçersiz PNG veya boyut (64x64 bekleniyor): ${name}`);
    return false;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.${process.pid}.${Date.now()}.part`;
  fs.writeFileSync(tmp, buf, { flag: "wx" });
  atomicReplaceFile(tmp, dest);
  const meta = readSkinMeta();
  const key = path.basename(dest).replace(/\.png$/i, "");
  meta[key] = { model: model === "slim" ? "slim" : "classic" };
  writeSkinMeta(meta);
  log(`saveSkinFile: kaydedildi ${dest} (${buf.length} bytes)`);
  return true;
}
function deleteSkinFile(name) {
  const file = skinFilePath(name);
  try {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    const meta = readSkinMeta();
    delete meta[path.basename(file).replace(/\.png$/i, "")];
    writeSkinMeta(meta);
    return true;
  } catch (e) { return false; }
}
function skinDataBase64(name) {
  try {
    const file = skinFilePath(name);
    if (!fs.existsSync(file)) return null;
    return fs.readFileSync(file).toString("base64");
  } catch (e) { return null; }
}
function inspectSkinFile(name) {
  try {
    const file = skinFilePath(name);
    if (!fs.existsSync(file)) return { ok: false, error: "Skin dosyası bulunamadı.", path: file };
    const buf = fs.readFileSync(file);
    if (!isMinecraftSkinPng(buf)) {
      return { ok: false, error: "Dosya geçerli 64x64 PNG değil.", path: file, bytes: buf.length };
    }
    return {
      ok: true,
      name: path.basename(file).replace(/\.png$/i, ""),
      path: file,
      bytes: buf.length,
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
      sha256: crypto.createHash("sha256").update(buf).digest("hex"),
    };
  } catch (e) {
    return { ok: false, error: e.message || "Skin dosyası incelenemedi.", path: skinFilePath(name) };
  }
}
// Seçili skini oyun dizinine aktarır
// Minecraft offline modda .minecraft/assets/skins/{hash[0:2]}/{hash} formatında saklar.
// Biz kullanıcının UUID'sine karşılık gelen hash dosyasını güncelleriz.
function applySkin() {
  // Deprecated: this legacy implementation wrote a single texture into every
  // UUID in usercache.json. Keeping it inert prevents cross-player contamination.
  log('applySkin: eski global skin-cache yöntemi devre dışı; Görünümler > Bu Görünümü Kullan akışını kullan.');
  return { ok: false, error: 'Eski global skin-cache yöntemi devre dışı. Görünümü UUID tabanlı profil kaydıyla uygula.' };
}

async function downloadSkinFromUrl(url, name) {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const safeName = safeSkinName(name);
    const dest = path.join(P.SKINS_DIR, safeName);
    const buf = await requestBuffer(url, 30000);
    if (buf.length > MAX_SKIN_BYTES) return false;
    const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (!buf.slice(0, 8).equals(pngSig)) return false;
    fs.writeFileSync(dest, buf);
    const meta0 = readSkinMeta();
    meta0[path.basename(dest).replace(/\.png$/i, "")] = { model: "classic" };
    writeSkinMeta(meta0);
    return true;
  } catch (e) { return false; }
}

// ══════════════════════════════════════════════════════════════════════
// ── OFFLINE SKIN: varsayılan oyuncu dokularını dahili classpath JAR'ı ile geçersiz kıl ──
// Bu dosya mods/ veya resourcepacks/ dizinine kurulmaz ve plugin/resource-pack
// olarak görünmez. Minecraft Java classpath'inin başına eklenir; yalnızca
// istemcinin varsayılan Steve/Alex doku kaynaklarını yalnızca yerel/çevrimdışı
// oturumda değiştirir. Çevrimiçi hesap entegrasyonu bu sürümde bulunmaz.
// ══════════════════════════════════════════════════════════════════════

// ZIP merkez dizininden tüm giriş adlarını listeler (skin dokuları için).
function listZipEntries(zipPath) {
  const buf = fs.readFileSync(zipPath);
  let eocd = -1;
  const minEocd = Math.max(0, buf.length - 22 - 65536);
  for (let i = buf.length - 22; i >= minEocd; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return [];
  const entryCount = buf.readUInt16LE(eocd + 10);
  let ptr = buf.readUInt32LE(eocd + 16);
  const names = [];
  for (let n = 0; n < entryCount; n++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const name = buf.slice(ptr + 46, ptr + 46 + nameLen).toString("utf8");
    names.push(name);
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

// Sürüm kimliğine göre eski kaynak paketi formatını hesaplayan yardımcı (tanılama/uyumluluk).
function packFormatForVersion(vid) {
  const matches = String(vid || "").match(/\d+\.\d+(?:\.\d+)?/g);
  const gameVersion = matches && matches.length ? matches[matches.length - 1] : String(vid || "");
  const m = gameVersion.match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) return 34;
  const maj = parseInt(m[1], 10), min = parseInt(m[2], 10), pat = parseInt(m[3] || "0", 10);
  if (maj >= 26) {
    if (maj === 26 && min <= 1) return 84;
    if (maj === 26 && min === 2) return 88;
    if (maj === 26 && min === 3) return 97.1;
    if (maj === 26 && min >= 4) return 104;
    return 104;
  }
  if (maj < 1 || (maj === 1 && min < 9)) return 1;
  if (maj === 1 && min <= 10) return 2;
  if (maj === 1 && min <= 12) return 3;
  if (maj === 1 && min <= 14) return 4;
  if (maj === 1 && min === 15) return 5;
  if (maj === 1 && min === 16) return pat >= 2 ? 6 : 5;
  if (maj === 1 && min === 17) return 7;
  if (maj === 1 && min === 18) return 8;
  if (maj === 1 && min === 19) return pat >= 4 ? 13 : (pat >= 3 ? 12 : 9);
  if (maj === 1 && min === 20) {
    if (pat <= 1) return 15;
    if (pat === 2) return 18;
    if (pat <= 4) return 22;
    return 32;
  }
  if (maj === 1 && min === 21) {
    if (pat <= 1) return 34;
    if (pat <= 3) return 42;
    if (pat === 4) return 46;
    if (pat === 5) return 55;
    if (pat === 6) return 63;
    if (pat <= 8) return 64;
    if (pat <= 10) return 69;
    return 75;
  }
  return 34;
}

// 1.21.9+ changed pack.mcmeta: pack_format was replaced by min_format/max_format.
// Old releases still require the integer pack_format field.
function resourcePackMetadataForVersion(vid) {
  const matches = String(vid || "").match(/\d+\.\d+(?:\.\d+)?/g);
  const gameVersion = matches && matches.length ? matches[matches.length - 1] : String(vid || "");
  const m = gameVersion.match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
  const maj = m ? Number(m[1]) : 1;
  const min = m ? Number(m[2]) : 21;
  const pat = m ? Number(m[3] || 0) : 1;
  const format = packFormatForVersion(gameVersion);
  if ((maj === 1 && min === 21 && pat >= 9) || maj >= 26) {
    const tuple = toFormatTuple(format);
    return { min_format: tuple, max_format: tuple };
  }
  return { pack_format: format };
}

const SKIN_JAR_NAME = "lamanor-local-skin-runtime.jar";
const LEGACY_SKIN_JAR_NAME = "lamanor-skin-injector.jar";
function skinJarPath() { return path.join(P.DATA_DIR, SKIN_JAR_NAME); }
function removeLegacySkinRuntimeFile() {
  const oldPath = path.join(P.DATA_DIR, LEGACY_SKIN_JAR_NAME);
  try { if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath); } catch (error) { log(`Eski skin runtime dosyası temizlenemedi: ${error.message}`); }
}

// Önceki Lamanor sürümleri görünür kaynak paketi/eklenti adlarını kullanmış olabilir.
// Yalnızca bu iki tam ada ait launcher-eski kalıntıları temizlenir; kullanıcının
// diğer modlarına, resource pack'lerine ve options.txt tercihlerine dokunulmaz.
function cleanupLegacySkinArtifacts() {
  const managedNames = new Set(["aktifgorunum", "lamanorskin"]);
  const isManagedFile = (name) => {
    const base = path.basename(String(name || "")).toLowerCase();
    const match = base.match(/^([a-z0-9]+)(?:[-_.][a-z0-9._-]*)?\.(jar|zip)$/i);
    return !!(match && managedNames.has(match[1]));
  };
  const removeKnown = (directory, allowDirectories) => {
    try {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const base = entry.name.replace(/\.(?:jar|zip)$/i, "").toLowerCase();
        if (managedNames.has(base) && (entry.isFile() || (allowDirectories && entry.isDirectory()))) {
          const target = path.join(directory, entry.name);
          try { fs.rmSync(target, { recursive: entry.isDirectory(), force: true }); log(`Eski görünüm kalıntısı temizlendi: ${target}`); }
          catch (error) { log(`Eski görünüm kalıntısı silinemedi (${target}): ${error.message}`); }
          continue;
        }
        if (entry.isFile() && isManagedFile(entry.name)) {
          const target = path.join(directory, entry.name);
          try { fs.rmSync(target, { force: true }); log(`Eski görünüm eklentisi temizlendi: ${target}`); }
          catch (error) { log(`Eski görünüm eklentisi silinemedi (${target}): ${error.message}`); }
        }
      }
    } catch (_) { /* klasör yoksa migrasyon gerekmiyor */ }
  };
  removeKnown(path.join(P.MC_DIR, "mods"), false);
  removeKnown(path.join(P.MC_DIR, "resourcepacks"), true);

  const optionsPath = path.join(P.MC_DIR, "options.txt");
  try {
    if (fs.existsSync(optionsPath)) {
      const lines = fs.readFileSync(optionsPath, "utf8").split(/\r?\n/);
      let changed = false;
      const next = lines.map(line => {
        if (!line.startsWith("resourcePacks:")) return line;
        const raw = line.slice("resourcePacks:".length);
        try {
          const values = JSON.parse(raw);
          if (!Array.isArray(values)) return line;
          const filtered = values.filter(value => {
            const normalized = String(value).replace(/^file\//i, "").replace(/\.zip$/i, "").toLowerCase();
            const keep = !managedNames.has(normalized);
            if (!keep) changed = true;
            return keep;
          });
          return changed ? `resourcePacks:${JSON.stringify(filtered)}` : line;
        } catch (_) { return line; }
      });
      if (changed) writeOptionsLines(optionsPath, next.filter((line, index, arr) => index < arr.length - 1 || line));
    }
  } catch (error) { log(`Eski görünüm options.txt temizliği atlandı: ${error.message}`); }
}

async function createLocalSkinRuntimeJar(vid, wideBuf, slimBuf) {
  if (!isMinecraftSkinPng(wideBuf)) throw new Error("Geniş (classic) skin PNG'si geçersiz; 64x64 PNG gerekli.");
  if (slimBuf && !isMinecraftSkinPng(slimBuf)) throw new Error("İnce (slim) skin PNG'si geçersiz; 64x64 PNG gerekli.");

  const jarPath = skinJarPath();
  const nonce = `${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  const stageDir = `${jarPath}.staging-${nonce}`;
  const stageJarPath = `${jarPath}.new-${nonce}`;
  const backupDir = `${jarPath}.backup-${nonce}`;
  const backupJarPath = path.join(backupDir, path.basename(jarPath));
  const texRoot = path.join(stageDir, "assets", "minecraft", "textures", "entity");
  let previousMoved = false;
  let newInstalled = false;
  fs.mkdirSync(texRoot, { recursive: true });

  try {
    let jarPathGame = null;
    try {
      const { chain } = await resolveVersionMeta(vid);
      for (const meta of chain || []) {
        const candidate = path.join(P.VERSIONS_DIR, meta.id, `${meta.id}.jar`);
        if (fs.existsSync(candidate)) { jarPathGame = candidate; break; }
      }
    } catch (e) {
      log(`createLocalSkinRuntimeJar: sürüm metası okunamadı (${vid}): ${e.message}`);
    }
    if (!jarPathGame && vid) {
      const direct = path.join(P.VERSIONS_DIR, vid, `${vid}.jar`);
      if (fs.existsSync(direct)) jarPathGame = direct;
    }

    const targets = [];
    const modernRe = /^assets\/minecraft\/textures\/entity\/player\/(slim|wide)\/[A-Za-z0-9_.-]+\.png$/i;
    if (jarPathGame) {
      for (const entry of listZipEntries(jarPathGame)) {
        const normalized = String(entry).replace(/\\/g, "/");
        if (modernRe.test(normalized)) targets.push(normalized);
      }
      log(`createLocalSkinRuntimeJar: oyun JAR'ı bulundu (${path.basename(jarPathGame)}), varsayılan skin dokuları=${targets.length}`);
    } else {
      log(`createLocalSkinRuntimeJar: oyun JAR'ı bulunamadı (${vid}); bilinen varsayılan doku yolları kullanılacak.`);
    }

    const defaultSkinNames = ["alex", "ari", "efe", "kai", "makena", "noor", "steve", "sunny", "zuri"];
    for (const name of defaultSkinNames) {
      targets.push(`assets/minecraft/textures/entity/player/slim/${name}.png`);
      targets.push(`assets/minecraft/textures/entity/player/wide/${name}.png`);
    }
    targets.push(
      "assets/minecraft/textures/entity/steve.png",
      "assets/minecraft/textures/entity/alex.png",
      "assets/minecraft/textures/entity/player/steve.png",
      "assets/minecraft/entity/steve.png"
    );

    const uniqueTargets = Array.from(new Set(targets));
    let written = 0;
    const expectedTextureHashes = new Map();
    for (const rel of uniqueTargets) {
      const normalized = rel.replace(/\\/g, "/");
      const isSlim = /\/slim\//i.test(normalized) || /\/(alex|ari|efe|makena|noor)\.png$/i.test(normalized);
      const bytes = (isSlim ? slimBuf : null) || wideBuf;
      const expectedTextureHash = crypto.createHash("sha256").update(bytes).digest("hex");
      const output = path.join(stageDir, ...normalized.split("/"));
      fs.mkdirSync(path.dirname(output), { recursive: true });
      fs.writeFileSync(output, bytes, { flag: "w" });
      const persisted = fs.readFileSync(output);
      const actualTextureHash = crypto.createHash("sha256").update(persisted).digest("hex");
      if (persisted.length !== bytes.length || actualTextureHash !== expectedTextureHash || !isMinecraftSkinPng(persisted)) {
        throw new Error(`Skin dokusu bayt/hash doğrulaması başarısız: ${normalized} (beklenen=${expectedTextureHash}, bulunan=${actualTextureHash})`);
      }
      expectedTextureHashes.set(normalized, expectedTextureHash);
      written++;
    }
    if (written === 0) throw new Error("Yerel görünüm runtime JAR'ına hiçbir skin dokusu yazılamadı.");

    const manifestPath = path.join(stageDir, "META-INF", "MANIFEST.MF");
    fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
    fs.writeFileSync(manifestPath, `Manifest-Version: 1.0\nCreated-By: Lamanor Launcher\nLamanor-Local-Skin-Runtime: true\n`, "utf8");

    const { execFileSync } = require("node:child_process");
    const jarCmd = process.platform === "win32" ? "jar.exe" : "jar";
    try {
      execFileSync(jarCmd, ["cf", stageJarPath, "-C", stageDir, "."], { stdio: "ignore", timeout: 15000, windowsHide: true });
    } catch (jarError) {
      const AdmZip = require("adm-zip");
      const zip = new AdmZip();
      zip.addLocalFolder(stageDir);
      zip.writeZip(stageJarPath);
    }

    const verifyBytes = fs.readFileSync(stageJarPath);
    if (!verifyBytes.length) throw new Error("Oluşturulan JAR dosyası boş.");
    const AdmZipVerify = require("adm-zip");
    const zipVerify = new AdmZipVerify(stageJarPath);
    // Validate the exact set of files we wrote. A legacy compatibility path
    // (assets/minecraft/entity/steve.png) intentionally lives outside
    // textures/entity, so counting only that folder used to reject a valid
    // 22-file archive as 22 written / 21 found.
    const entries = zipVerify.getEntries().map(e => String(e.entryName).replace(/\\/g, "/").replace(/^\.\//, ""));
    const pngEntries = entries.filter(e => /\.png$/i.test(e));
    const expectedEntries = Array.from(expectedTextureHashes.keys());
    const missingEntries = expectedEntries.filter(entry => !entries.includes(entry));
    const verified = expectedEntries.length === written && missingEntries.length === 0 && expectedEntries.every(entry => {
      const expected = expectedTextureHashes.get(entry);
      const data = zipVerify.readFile(entry);
      return !!data && crypto.createHash("sha256").update(data).digest("hex") === expected && isMinecraftSkinPng(data);
    });
    if (!verified) {
      const missing = missingEntries.length ? `; eksik=${missingEntries.slice(0, 4).join(",")}` : "";
      throw new Error(`JAR doğrulaması başarısız: yazılan=${written}, beklenen=${expectedEntries.length}, arşiv PNG=${pngEntries.length}${missing}`);
    }

    // Keep the last known-good JAR until the newly built archive has passed full validation.
    if (fs.existsSync(jarPath)) {
      fs.mkdirSync(backupDir, { recursive: true });
      fs.renameSync(jarPath, backupJarPath);
      previousMoved = true;
    }
    fs.renameSync(stageJarPath, jarPath);
    newInstalled = true;

    // Verify the final destination after the atomic rename as well.
    const finalStat = fs.statSync(jarPath);
    if (!finalStat.isFile() || finalStat.size !== verifyBytes.length) {
      throw new Error("JAR son konum doğrulaması başarısız; önceki dosya geri yüklenecek.");
    }
    if (previousMoved) fs.rmSync(backupDir, { recursive: true, force: true });

    log(`createLocalSkinRuntimeJar: ${written} doku JAR'a paketlendi → ${jarPath} (${verifyBytes.length} bytes)`);
    return { ok: true, written, textureCount: expectedEntries.length, jarPath, expectedTextureHashes: Object.fromEntries(expectedTextureHashes) };
  } catch (e) {
    try { if (newInstalled && fs.existsSync(jarPath)) fs.unlinkSync(jarPath); } catch (_) {}
    try {
      if (previousMoved && fs.existsSync(backupJarPath)) {
        if (fs.existsSync(jarPath)) fs.unlinkSync(jarPath);
        fs.renameSync(backupJarPath, jarPath);
      }
    } catch (restoreError) {
      log(`createLocalSkinRuntimeJar: önceki JAR geri yüklenemedi: ${restoreError.message}`);
    }
    throw e;
  } finally {
    try { if (fs.existsSync(stageDir)) fs.rmSync(stageDir, { recursive: true, force: true }); } catch (_) {}
    try { if (fs.existsSync(stageJarPath)) fs.unlinkSync(stageJarPath); } catch (_) {}
    try { if (fs.existsSync(backupDir)) fs.rmSync(backupDir, { recursive: true, force: true }); } catch (_) {}
  }
}


function verifyLocalSkinRuntimeJar(expectedSha256 = '') {
  const jarPath = skinJarPath();
  try {
    const stat = fs.lstatSync(jarPath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size <= 0 || stat.size > 8 * 1024 * 1024) {
      return { ok: false, error: 'Yerel görünüm JAR dosyası güvenli bir normal dosya değil veya boyut sınırını aşıyor.' };
    }
    const bytes = fs.readFileSync(jarPath);
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    if (expectedSha256 && sha256 !== String(expectedSha256).toLowerCase()) {
      return { ok: false, error: 'Yerel görünüm JAR SHA-256 değeri aktif skin kaydıyla eşleşmiyor.', sha256 };
    }
    const AdmZip = require('adm-zip');
    const zip = new AdmZip(jarPath);
    const manifestEntry = zip.getEntry('META-INF/MANIFEST.MF');
    const manifest = manifestEntry ? manifestEntry.getData().toString('utf8') : '';
    if (!/Lamanor-Local-Skin-Runtime:\s*true/i.test(manifest)) {
      return { ok: false, error: 'JAR, Lamanor tarafından oluşturulmuş yerel skin runtime dosyası olarak doğrulanamadı.', sha256 };
    }
    const pngEntries = zip.getEntries().filter(entry => /\.png$/i.test(String(entry.entryName || '')));
    if (pngEntries.length < 4 || pngEntries.length > 64) {
      return { ok: false, error: 'Yerel skin runtime JAR içindeki doku sayısı beklenen aralıkta değil.', sha256, textureCount: pngEntries.length };
    }
    for (const entry of pngEntries) {
      const texture = entry.getData();
      if (!isMinecraftSkinPng(texture)) {
        return { ok: false, error: `Yerel skin runtime JAR içinde geçersiz oyuncu dokusu var: ${entry.entryName}`, sha256 };
      }
    }
    return { ok: true, path: jarPath, sha256, textureCount: pngEntries.length, size: stat.size };
  } catch (error) {
    return { ok: false, error: `Yerel görünüm JAR doğrulanamadı: ${error.message}` };
  }
}

function resolveVanillaSkinRuntimeForLaunch(versionId, username, loader, authMode, identity = null) {
  let activeSkin = null;
  try {
    const resolvedIdentity = identity || resolveSkinIdentity(username, authMode);
    activeSkin = skinProfileStore.load(resolvedIdentity);
  } catch (error) {
    return { ok: false, enabled: false, reason: error.message || 'Skin kimliği doğrulanamadı.' };
  }
  if (!activeSkin) return { ok: false, enabled: false, reason: 'Bu oyuncu UUID sağlayıcı kimliği için ayrı skin kaydı bulunamadı.' };
  const jar = verifyLocalSkinRuntimeJar(activeSkin.runtimeJarSha256 || '');
  const eligible = shouldInjectVanillaSkinRuntime({
    loader, authMode, activeSkin, username, versionId,
    jarSha256: jar.sha256 || '', jarVerified: jar.ok === true
  });
  if (!eligible) {
    return { ok: false, enabled: false, reason: jar.error || 'Skin kaydı bu sağlayıcı UUID, Vanilla profil ve sürümle eşleşmiyor.', activeSkin, jar };
  }
  return { ok: true, enabled: true, activeSkin, jar };
}

function verifyLocalSkinResourcePack(profileDir, expectedSha256 = '') {
  const resolvedProfileDir = path.resolve(String(profileDir || P.MC_DIR));
  const packPath = path.join(P.MC_DIR, 'resourcepacks', SKIN_RESOURCE_PACK_FILE);
  const optionsPath = path.join(resolvedProfileDir, 'options.txt');
  try {
    const stat = fs.lstatSync(packPath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size <= 0 || stat.size > 8 * 1024 * 1024) {
      return { ok: false, error: 'Vanilla görünüm resource pack dosyası güvenli veya beklenen boyutta değil.' };
    }
    const bytes = fs.readFileSync(packPath);
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    if (expectedSha256 && sha256 !== String(expectedSha256).toLowerCase()) {
      return { ok: false, error: 'Vanilla görünüm resource pack SHA-256 değeri aktif kayıtla eşleşmiyor.', sha256 };
    }
    const AdmZip = require('adm-zip');
    const zip = new AdmZip(packPath);
    const entries = zip.getEntries().map(entry => String(entry.entryName || '').replace(/\\/g, '/'));
    const metadataEntry = zip.getEntry('pack.mcmeta');
    if (!metadataEntry || !entries.includes('pack.png')) return { ok: false, error: 'Vanilla görünüm resource pack metadata veya ikon dosyası eksik.', sha256 };
    const textureEntries = entries.filter(name => /^assets\/minecraft\/textures\/entity\/(?:player\/(?:slim|wide)\/|(?:steve|alex)\.png$)/i.test(name));
    if (textureEntries.length < 4 || textureEntries.length > 64) return { ok: false, error: 'Vanilla görünüm resource pack içindeki oyuncu doku sayısı beklenen aralıkta değil.', sha256, textureCount: textureEntries.length };
    for (const name of textureEntries) {
      const texture = zip.readFile(name);
      if (!texture || !isMinecraftSkinPng(texture)) return { ok: false, error: `Vanilla görünüm resource pack içinde geçersiz doku var: ${name}`, sha256 };
    }
    let resourcePackEnabled = false;
    let optionsValid = true;
    try {
      const currentOptions = fs.readFileSync(optionsPath, 'utf8');
      const parsed = parseResourcePackList(currentOptions);
      optionsValid = parsed.valid;
      resourcePackEnabled = parsed.valid && parsed.packs.includes(SKIN_RESOURCE_PACK_ENTRY);
    } catch (_) { optionsValid = false; }
    if (!optionsValid) return { ok: false, error: 'Seçili profilin options.txt resource pack listesi okunamadı veya geçersiz.', sha256, textureCount: textureEntries.length };
    return { ok: true, path: packPath, sha256, textureCount: textureEntries.length, enabled: resourcePackEnabled };
  } catch (error) {
    return { ok: false, error: `Vanilla görünüm resource pack doğrulanamadı: ${error.message}` };
  }
}

async function ensureVanillaSkinResourcePackForLaunch(versionId, profile, activeSkin) {
  if (!profile || profile.loader !== 'vanilla' || !activeSkin) return { ok: false, error: 'Vanilla profil veya aktif skin kaydı bulunamadı.' };
  const wide = decodeBase64Png(activeSkin.base64, 100);
  const slimCandidate = decodeBase64Png(activeSkin.base64_slim, 100);
  const slim = isMinecraftSkinPng(slimCandidate) ? slimCandidate : wide;
  if (!isMinecraftSkinPng(wide) || !isMinecraftSkinPng(slim)) return { ok: false, error: 'Aktif görünümün Vanilla resource pack için saklanan PNG verisi geçersiz.' };

  let verified = verifyLocalSkinResourcePack(profile.instanceDir, activeSkin.resourcePackSha256 || '');
  if (!verified.ok || !activeSkin.resourcePackSha256) {
    const created = await createLocalSkinResourcePack(String(versionId), wide, slim);
    if (!created || created.ok !== true) return { ok: false, error: created && created.error || 'Vanilla resource pack oluşturulamadı.' };
    const bytes = fs.readFileSync(created.path);
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    activeSkin.resourcePackSha256 = sha256;
    activeSkin.resourcePackPath = created.path;
    activeSkin.resourcePackTextureCount = created.textureCount;
    activeSkin.updatedAt = new Date().toISOString();
    if (!activeSkin.identity) throw new Error('Vanilla skin kaydının oyuncu sağlayıcı/UUID kimliği yok; global skin kaydı kullanılmayacak.');
    skinProfileStore.save(activeSkin.identity, {
      ...activeSkin,
      base64: activeSkin.base64,
      base64Slim: activeSkin.base64Slim || activeSkin.base64_slim || '',
      versionId: activeSkin.versionId || activeSkin.vid || String(versionId),
      runtimeJarSha256: activeSkin.runtimeJarSha256 || '',
      resourcePackSha256: sha256,
      scope: 'offline-vanilla-default-textures'
    });
    verified = verifyLocalSkinResourcePack(profile.instanceDir, sha256);
  }

  if (!verified.ok) return verified;
  const activation = setSkinResourcePackForGameDirectory(profile.instanceDir, true);
  verified = verifyLocalSkinResourcePack(profile.instanceDir, verified.sha256);
  if (!verified.ok || !activation.enabled || !verified.enabled) {
    return { ok: false, error: verified.error || 'Vanilla skin resource pack seçili profilin options.txt dosyasında etkinleştirilemedi.' };
  }
  return { ...verified, enabled: true };
}

async function createLocalSkinResourcePack(vid, wideBuf, slimBuf) {
  if (!isMinecraftSkinPng(wideBuf)) throw new Error("Geniş (classic) skin PNG'si geçersiz; 64x64 PNG gerekli.");
  if (slimBuf && !isMinecraftSkinPng(slimBuf)) throw new Error("İnce (slim) skin PNG'si geçersiz; 64x64 PNG gerekli.");

  let clientJarPath = null;
  const resolved = await resolveVersionMeta(String(vid || ""));
  for (const meta of resolved.chain || []) {
    const candidate = path.join(P.VERSIONS_DIR, meta.id, `${meta.id}.jar`);
    if (fs.existsSync(candidate)) { clientJarPath = candidate; break; }
  }
  if (!clientJarPath) throw new Error(`Skin resource pack için Minecraft client JAR bulunamadı (${vid}).`);

  const AdmZip = require("adm-zip");
  const clientZip = new AdmZip(clientJarPath);
  const packMetadataEntry = clientZip.getEntry("pack.mcmeta");
  let packMetadata = null;
  if (packMetadataEntry) {
    try { packMetadata = JSON.parse(packMetadataEntry.getData().toString("utf8")); }
    catch (_) { log(`[SKIN-PACK] ${vid} client.jar pack.mcmeta JSON değil; sürüm tablosu yedeği kullanılacak.`); }
  }
  if (!hasUsablePackMetadata(packMetadata)) {
    packMetadata = { pack: { ...resourcePackMetadataForVersion(vid), description: `Lamanor Local Skin · ${String(vid).slice(0, 48)}` } };
  } else {
    packMetadata.pack.description = `Lamanor Local Skin · ${String(vid).slice(0, 48)}`;
  }

  const discoveredEntries = clientZip.getEntries().map(entry => String(entry.entryName || "").replace(/\\/g, "/"));
  const textureTargets = skinTextureTargets(discoveredEntries);
  const target = path.join(P.MC_DIR, "resourcepacks", SKIN_RESOURCE_PACK_FILE);
  const temp = `${target}.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString("hex")}.part`;
  fs.mkdirSync(path.dirname(target), { recursive: true });

  const pack = new AdmZip();
  pack.addFile("pack.mcmeta", Buffer.from(JSON.stringify(packMetadata, null, 2), "utf8"));
  pack.addFile("pack.png", Buffer.from(wideBuf));
  const expected = new Map();
  for (const entryName of textureTargets) {
    const isSlim = /\/slim\//i.test(entryName) || /\/(alex|ari|efe|makena|noor)\.png$/i.test(entryName);
    const bytes = (isSlim ? slimBuf : null) || wideBuf;
    const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
    pack.addFile(entryName, Buffer.from(bytes));
    expected.set(entryName, sha256);
  }

  try {
    pack.writeZip(temp);
    const verification = new AdmZip(temp);
    const entries = new Set(verification.getEntries().map(entry => String(entry.entryName || "").replace(/\\/g, "/")));
    if (!entries.has("pack.mcmeta") || !entries.has("pack.png")) throw new Error("Skin resource pack metadata veya ikon dosyası eksik.");
    const matches = [];
    for (const [entryName, expectedHash] of expected.entries()) {
      if (!entries.has(entryName)) throw new Error(`Skin resource pack içinde doku eksik: ${entryName}`);
      const bytes = verification.readFile(entryName);
      if (!bytes || !isMinecraftSkinPng(bytes) || crypto.createHash("sha256").update(bytes).digest("hex") !== expectedHash) {
        throw new Error(`Skin resource pack doku hash doğrulaması başarısız: ${entryName}`);
      }
      matches.push(entryName);
    }
    if (!matches.length) throw new Error("Skin resource pack içinde doğrulanmış oyuncu dokusu bulunamadı.");
    atomicReplaceFile(temp, target);
    const finalStat = fs.statSync(target);
    if (!finalStat.isFile() || finalStat.size <= 0) throw new Error("Skin resource pack son dosya doğrulaması başarısız.");
    log(`[SKIN-PACK] ${vid}: ${matches.length} texture doğrulandı → ${target} (${finalStat.size} bytes)`);
    return { ok: true, path: target, file: SKIN_RESOURCE_PACK_FILE, textureCount: matches.length, packFormat: packMetadata.pack.pack_format ?? packMetadata.pack.supported_formats };
  } catch (error) {
    try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch (_) {}
    throw error;
  }
}

function setSkinResourcePackForGameDirectory(gameDir, enabled) {
  const optionsPath = path.join(path.resolve(String(gameDir || P.MC_DIR)), "options.txt");
  let current = "";
  try { current = fs.readFileSync(optionsPath, "utf8"); } catch (_) {}
  const updated = setManagedSkinPack(current, Boolean(enabled), SKIN_RESOURCE_PACK_ENTRY);
  if (updated.text !== current) writeOptionsLines(optionsPath, updated.text.split(/\r?\n/).filter(Boolean));
  return { ...updated, optionsPath };
}

function removeSkinInjectionJar() {
  const jarPath = skinJarPath();
  try {
    if (fs.existsSync(jarPath)) fs.unlinkSync(jarPath);
    return true;
  } catch (e) {
    log(`removeSkinInjectionJar: ${e.message}`);
    return false;
  }
}
 
// Deprecated legacy cache writer. Previous implementations copied one PNG
// into every OfflinePlayer hash found in usercache.json, which made unrelated
// players inherit each other's skin. PATCH38 intentionally keeps this inert.
async function applyActiveSkinBuffers(name, model, wideBuf, slimBuf, vid) {
  log(`[SKIN-LEGACY] Global skin cache fan-out disabled for '${String(name || '').slice(0, 48)}'; use provider+UUID skin-profile records instead.`);
  return {
    cache: false,
    jar: { ok: false, skipped: true, reason: 'Global classpath skin injection is disabled.' },
    resourcePack: { ok: false, skipped: true, reason: 'Global default-player texture replacement is disabled.' },
    identityRequired: true
  };
}

function decodeBase64Png(base64Data, minBytes) {
  if (!base64Data || String(base64Data).length < 100) return null;
  const b64 = String(base64Data).replace(/^data:[^;]+;base64,/, "");
  let buf;
  try { buf = Buffer.from(b64, "base64"); } catch (e) { return null; }
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buf.length || buf.length < (minBytes || 100)) return null;
  if (!buf.slice(0, 8).equals(pngSig)) return null;
  return buf;
}


// ── Ayarlar okuma (başlatma sırasında dil/küçültme için) ───────────────
function readSettings() {
  try {
    const p = path.join(P.DATA_DIR, "profiles.json");
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, "utf8")) || {};
  } catch (e) {}
  return {};
}

// Launcher dil seçimini Minecraft dil koduna çevirir ve options.txt'e yazar.
// KULLANICI AYARLARI KORUNUR:
//  - soundCategory_* (ses kaydırıcıları) asla yazılmaz/değiştirilmez
//  - fullscreen / overrideWidth / overrideHeight dokunulmaz
//  - renderDistance, maxFps vb. oyun içi grafik ayarları burada yazılmaz
//  - lang yalnızca options.txt'de lang yoksa YA DA launcher dil seçimi
//    son uygulamadan değiştiyse yazılır (böylece oyuncunun oyun içi dil
//    tercihi her açılışta ezilmez).
const MC_LANG_MAP = {
  "türkçe": "tr_tr", "turkce": "tr_tr", "tr": "tr_tr",
  "english": "en_us", "en": "en_us",
  "deutsch": "de_de", "de": "de_de",
  "français": "fr_fr", "francais": "fr_fr", "fr": "fr_fr",
  "español": "es_es", "espanol": "es_es", "es": "es_es",
};

// settings dosyasına atomik anahtar güncellemesi yazar (mevcut anahtarları korur).
function updateSettings(patch) {
  try {
    const p = path.join(P.DATA_DIR, "profiles.json");
    let cur = {};
    try { if (fs.existsSync(p)) cur = JSON.parse(fs.readFileSync(p, "utf8")) || {}; } catch (e) {}
    const next = { ...cur, ...(patch || {}) };
    fs.writeFileSync(p, JSON.stringify(next, null, 2), "utf8");
    return true;
  } catch (e) { return false; }
}

function readOptionsLines(optPath) {
  try { return fs.readFileSync(optPath, "utf8").split(/\r?\n/).filter(l => l.length); }
  catch (e) { return []; }
}
function writeOptionsLines(optPath, lines) {
  const tmp = optPath + ".part";
  fs.writeFileSync(tmp, lines.join("\r\n") + "\r\n", "utf8");
  atomicReplaceFile(tmp, optPath);
}

function optionsFindValue(lines, key) {
  const pre = key + ":";
  for (const l of lines) if (l.startsWith(pre)) return l.slice(pre.length);
  return null;
}

function patchMinecraftOptions(languageLabel, gameDir = P.MC_DIR) {
  const langCode = MC_LANG_MAP[String(languageLabel || "").trim().toLowerCase()] || "tr_tr";
  const optPath = path.join(gameDir, "options.txt");
  let lines = readOptionsLines(optPath);

  // Eski hatalı biçimli "soundCategory:x" satırlarını temizle (geçerli
  // biçim her zaman "soundCategory_<kanal>:<0.0-1.0>" olur). Ses değerlerinin
  // kendisine asla dokunulmaz.
  const before = lines.length;
  lines = lines.filter(l => !/^soundCategory:[^_]/i.test(l));
  const cleanedLegacy = before !== lines.length;

  // Dil: yalnızca gerekliyse yaz.
  const curLang = optionsFindValue(lines, "lang");
  const settings = readSettings();
  const appliedMarker = settings.mc_lang_code || null;
  let langWritten = false;
  if (curLang === null || appliedMarker !== langCode) {
    const idx = lines.findIndex(l => l.startsWith("lang:"));
    if (idx >= 0) lines[idx] = `lang:${langCode}`;
    else lines.push(`lang:${langCode}`);
    langWritten = true;
    updateSettings({ mc_lang_code: langCode });
  }

  // Pencere modu: her zaman fullscreen:false ve overrideWidth/Height temizle.
  // overrideWidth:0 / overrideHeight:0 olsa bile kaldır — bazı MC sürümleri
  // bu değerleri 0×0 pencere açmak için kullanıyor.
  // Bu satırlar kullanıcının oyun içi ayarlarını (grafik, ses, dil) etkilemez;
  // yalnızca pencere modunu garanti eder.
  const setVal = (key, value) => {
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].startsWith(key + ":")) { lines[i] = `${key}:${value}`; return; }
    }
    lines.push(`${key}:${value}`);
  };
  setVal("fullscreen", "false");
  // exclusiveFullscreen bazı sürümlerde tam ekran zorlar
  const exclIdx = lines.findIndex(l => l.startsWith("exclusiveFullscreen:"));
  if (exclIdx >= 0) lines[exclIdx] = "exclusiveFullscreen:false";
  // overrideWidth/Height'ı tamamen kaldır (0 değeri dahil)
  lines = lines.filter(l =>
    !l.startsWith("overrideWidth:") &&
    !l.startsWith("overrideHeight:")
  );

  // Her durumda yaz: fullscreen/exclusiveFullscreen/overrideWidth-Height değerleri
  // her açılışta ve kapanışta değişebilir, güvence için mutlaka güncellenmeli.
  // Kullanıcının ses/grafik/dil tercihleri bu satırlar dışında korunur.
  try { writeOptionsLines(optPath, lines); } catch (e) { log(`options.txt yazılamadı: ${e.message}`); }
  log(`options.txt kontrol edildi: lang=${langCode}${langWritten ? " (uygulandı)" : " (kullanıcı tercihi korundu)"}, fullscreen=false`);
  return langCode;
}


// ── GitHub duyuruları ve doğrulamalı Lamanor app.asar güncelleyicisi ──
const NEWS_FEED_URL = process.env.LAMANOR_NEWS_FEED_URL || "";
let updateCheckPromise = null;
let updateCheckChannel = null;
let latestUpdateManifest = null;
let activeUpdaterInfo = null;
let activeUpdaterChannel = "stable";
let updateAvailableInUpdater = false;
let updateDownloadedInUpdater = false;
let updaterEventsBound = false;
let updaterManifestMismatch = null;
let mandatoryUpdatePending = false;
let updateDownloadPromise = null;
let updateInstallInProgress = false;
const UPDATE_CHECK_TTL_MS = 0;
const NEWS_CACHE_PATH = path.join(P.DATA_DIR, "news-feed-cache.json");
const NEWS_READ_STATE_PATH = path.join(P.DATA_DIR, "news-read-state.json");
function readNewsReadIds() {
  try {
    const value = JSON.parse(fs.readFileSync(NEWS_READ_STATE_PATH, "utf8"));
    if (value && value.schemaVersion === 1 && Array.isArray(value.readIds)) {
      return [...new Set(value.readIds.filter(x => typeof x === "string" && x.length > 0 && x.length <= 200))].slice(-1000);
    }
  } catch (e) {}
  return [];
}
function writeNewsReadIds(ids) {
  const safeIds = [...new Set((Array.isArray(ids) ? ids : []).filter(x => typeof x === "string" && x.length > 0 && x.length <= 200))].slice(-1000);
  fs.mkdirSync(P.DATA_DIR, { recursive: true });
  const temp = NEWS_READ_STATE_PATH + ".tmp";
  const serialized = JSON.stringify({ schemaVersion: 1, readIds: safeIds, updatedAt: new Date().toISOString() }, null, 2);
  fs.writeFileSync(temp, serialized, "utf8");
  try {
    fs.renameSync(temp, NEWS_READ_STATE_PATH);
  } catch (renameError) {
    // Bazı Windows kilit/antivirüs durumlarında hedef dosyanın üstüne rename
    // başarısız olabilir. Okunma bilgisini kaybetmemek için güvenli fallback.
    fs.writeFileSync(NEWS_READ_STATE_PATH, serialized, "utf8");
    try { fs.unlinkSync(temp); } catch (cleanupError) {}
  }
  return safeIds;
}
function getUpdateCachePath() { return path.join(P.DATA_DIR, "update-check.json"); }
function readUpdateCache() { try { const v=JSON.parse(fs.readFileSync(getUpdateCachePath(), "utf8")); return v&&typeof v==="object"?v:{}; } catch { return {}; } }
function writeUpdateCache(data) {
  try {
    fs.mkdirSync(P.DATA_DIR,{recursive:true});
    const dest=getUpdateCachePath(),tmp=dest+`.${process.pid}.tmp`;
    fs.writeFileSync(tmp,JSON.stringify(data,null,2),"utf8");
    try { fs.renameSync(tmp,dest); }
    catch (renameError) { fs.copyFileSync(tmp,dest); fs.unlinkSync(tmp); }
  } catch(e) { log(`Güncelleme önbelleği yazılamadı: ${e.message}`); }
}
function getCachedChannelPolicy(channel) {
  const cache=readUpdateCache();
  // Schema 3 belongs exclusively to the NSIS/electron-updater policy engine.
  // Ignore old app.asar updater cache entries during the one-time migration.
  if (cache?.schemaVersion !== 3) return null;
  const value=cache?.channels?.[channel];
  if(!value||typeof value!=="object")return null;
  return value;
}
function cacheChannelPolicy(channel,manifest) {
  const cache=readUpdateCache();
  cache.schemaVersion=3;
  cache.channels=cache.channels&&typeof cache.channels==="object"?cache.channels:{};
  cache.channels[channel]={version:String(manifest.version),mandatory:!!manifest.mandatory,releaseNotes:String(manifest.releaseNotes||""),tag:String(manifest.tag||""),checkedAt:new Date().toISOString()};
  writeUpdateCache(cache);
}
function clearCachedChannelPolicy(channel) {
  const cache=readUpdateCache();
  cache.schemaVersion=3;
  cache.channels=cache.channels&&typeof cache.channels==="object"?cache.channels:{};
  delete cache.channels[channel];
  writeUpdateCache(cache);
}
function cachedPolicyIsMandatory(channel) {
  const value=getCachedChannelPolicy(channel);
  return !!(value?.mandatory&&parseSemVer(value.version)&&compareSemVer(value.version,LAUNCHER_VERSION)>0);
}
const DEFAULT_REMOTE_CONFIG = { owner: "Dufiyy", repo: "Lamanor-Launcher", branch: "main", newsPath: "updates/news.json", manifestPath: "updates/v2/latest.json" };
mandatoryUpdatePending = cachedPolicyIsMandatory(normalizeUpdateChannel(readSettings().update_channel));
function getRemoteConfig() {
  let fileConfig = {};
  try { fileConfig = JSON.parse(fs.readFileSync(path.join(__dirname, "src", "remote-config.json"), "utf8")); } catch (e) { log(`Uzak yapılandırma dosyası okunamadı; varsayılan GitHub adresi kullanılacak: ${e.message}`); }
  const cfg = { ...DEFAULT_REMOTE_CONFIG, ...(fileConfig || {}) };
  // Eski/yanlış paketlerde kalmış örnek değerler, doğrulanmış proje adresini bloke etmesin.
  if (!cfg.owner || /^GITHUB_/i.test(String(cfg.owner))) cfg.owner = DEFAULT_REMOTE_CONFIG.owner;
  if (!cfg.repo || /^LAMANOR_/i.test(String(cfg.repo))) cfg.repo = DEFAULT_REMOTE_CONFIG.repo;
  if (!cfg.branch) cfg.branch = DEFAULT_REMOTE_CONFIG.branch;
  if (!cfg.newsPath) cfg.newsPath = DEFAULT_REMOTE_CONFIG.newsPath;
  // Never read or overwrite the legacy app.asar manifest from the new updater.
  // Old clients remain pinned to updates/latest*.json; new clients use v2 only.
  cfg.manifestPath = "updates/v2/latest.json";
  return cfg;
}
function getGitHubNewsUrls() {
  const cfg = getRemoteConfig();
  const owner = encodeURIComponent(cfg.owner), repo = encodeURIComponent(cfg.repo);
  const branch = encodeURIComponent(cfg.branch || "main");
  const file = String(cfg.newsPath || "updates/news.json").split("/").map(encodeURIComponent).join("/");
  // GitHub Raw is the single source of truth. CDN mirrors can keep serving deleted
  // branch content after a repository reset, so they must never be used for news.
  return [`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${file}`];
}
function getUpdateManifestUrls(channel = "stable") {
  const cfg = getRemoteConfig();
  const owner = encodeURIComponent(cfg.owner), repo = encodeURIComponent(cfg.repo);
  const branch = encodeURIComponent(cfg.branch || "main");
  const safeChannel = channel === "beta" ? "beta" : "stable";
  const manifestPath = safeChannel === "beta" ? "updates/v2/latest-beta.json" : "updates/v2/latest.json";
  const file = manifestPath.split("/").map(encodeURIComponent).join("/");
  // Policy manifests are authoritative too; never accept stale CDN mirror data.
  return [`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${file}`];
}
function getAutoUpdateFeedUrl() {
  const cfg = getRemoteConfig();
  const owner = encodeURIComponent(cfg.owner);
  const repo = encodeURIComponent(cfg.repo);
  const branch = encodeURIComponent(cfg.branch || "main");
  return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/updates/v2/autoupdate/`;
}
function readBundledNewsFeed() {
  try {
    const file = path.join(__dirname, "updates", "news.json");
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    if (value && value.schemaVersion === 1 && Array.isArray(value.items)) {
      return {
        items: value.items.filter(x => x && typeof x === "object" && !Array.isArray(x) && typeof x.title === "string" && x.title.trim()).slice(0, 100),
        updatedAt: value.updatedAt || null
      };
    }
  } catch (e) { log(`Pakete dahil başlangıç duyuruları okunamadı: ${e.message}`); }
  return { items: [], updatedAt: null };
}
function readNewsFeedCache() {
  try {
    const value = JSON.parse(fs.readFileSync(NEWS_CACHE_PATH, "utf8"));
    // Schema 2 deliberately invalidates the old app's news cache. That cache may
    // contain announcements from the pre-reset repository and must not reappear.
    if (value && value.schemaVersion === 2 && Array.isArray(value.items)) return value;
  } catch (e) {}
  return null;
}
function writeNewsFeedCache(feed) {
  try {
    fs.mkdirSync(P.DATA_DIR, { recursive: true });
    const temp = NEWS_CACHE_PATH + ".tmp";
    fs.writeFileSync(temp, JSON.stringify({ schemaVersion: 2, items: feed.items, updatedAt: feed.updatedAt || null, cachedAt: Date.now() }, null, 2), "utf8");
    try { fs.renameSync(temp, NEWS_CACHE_PATH); }
    catch (renameError) { fs.copyFileSync(temp, NEWS_CACHE_PATH); fs.unlinkSync(temp); }
  } catch (e) { log(`Duyuru önbelleği yazılamadı: ${e.message}`); }
}
async function fetchPublicNewsFeed() {
  const urls = getGitHubNewsUrls();
  const failures = [];
  for (const baseUrl of urls) {
    try {
      const separator = baseUrl.includes("?") ? "&" : "?";
      const url = `${baseUrl}${separator}_lamanor=${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const raw = await httpGetBuffer(url, 20000);
      const parsed = JSON.parse(raw.toString("utf8").replace(/^\uFEFF/, ""));
      if (!parsed || parsed.schemaVersion !== 1 || !Array.isArray(parsed.items)) throw new Error("Duyuru JSON şeması geçersiz (schemaVersion/items).");
      const items = parsed.items.filter(x => x && typeof x === "object" && !Array.isArray(x) && typeof x.title === "string" && x.title.trim()).slice(0, 100);
      const result = { ok: true, items, updatedAt: parsed.updatedAt || null, source: "github-raw", stale: false, fetchedAt: new Date().toISOString() };
      writeNewsFeedCache(result);
      return result;
    } catch (e) {
      failures.push(`${new URL(baseUrl).hostname}: ${e.message}`);
      log(`Duyuru kaynağı başarısız: ${failures[failures.length - 1]}`);
    }
  }

  const bundled = readBundledNewsFeed();
  const feedMissing = failures.some(message => /\bHTTP 404\b/.test(message));
  if (feedMissing) {
    // A 404 from the authoritative origin means the feed has not been published
    // (or was intentionally removed). Do not revive a stale CDN or old cache.
    const emptyResult = { ok: true, items: bundled.items, updatedAt: bundled.updatedAt, source: "yerel başlangıç akışı", stale: false, fetchedAt: new Date().toISOString() };
    writeNewsFeedCache(emptyResult);
    return emptyResult;
  }

  const cached = readNewsFeedCache();
  if (cached) {
    log(`Canlı duyuru kaynağına erişilemedi; yeni şemalı son başarılı önbellek gösteriliyor. ${failures.join(" | ")}`);
    return { ok: true, items: cached.items.slice(0, 100), updatedAt: cached.updatedAt || null, source: "yerel önbellek", stale: true, error: failures.join(" | "), fetchedAt: cached.cachedAt ? new Date(cached.cachedAt).toISOString() : null };
  }

  // First launch / no published feed: provide the bundled empty feed instead of
  // displaying legacy cached announcements or failing the whole news panel.
  return { ok: true, items: bundled.items, updatedAt: bundled.updatedAt, source: "paket başlangıç akışı", stale: true, error: failures.join(" | "), fetchedAt: null };
}
function compareLauncherVersions(a, b) { return compareSemVer(a, b); }
async function fetchUpdateManifest(channel = "stable") {
  const selectedChannel = channel === "beta" ? "beta" : "stable";
  const failures = [];
  for (const baseUrl of getUpdateManifestUrls(selectedChannel)) {
    try {
      const url = baseUrl + (baseUrl.includes("?") ? "&" : "?") + "_=" + Date.now();
      const raw = await httpGetBuffer(url, 20000);
      const manifest = JSON.parse(raw.toString("utf8").replace(/^\uFEFF/, ""));
      if (manifest.schemaVersion !== 2) throw new Error("Yeni güncelleme manifesti v2 şemasında değil. Eski app.asar manifesti yeni kurulum motoruyla kullanılamaz.");
      parseSemVer(manifest.version);
      if (typeof manifest.mandatory !== "boolean") throw new Error("Güncelleme manifestindeki mandatory alanı zorunlu olarak true/false olmalıdır.");
      if (manifest.channel !== selectedChannel) throw new Error("Manifest seçilen güncelleme kanalıyla eşleşmiyor.");
      // A baseline is a valid, non-downloadable pointer used only during the
      // controlled migration away from the archived release line.
      if (manifest.channelState === "baseline") {
        if (manifest.baselineVersion !== manifest.version || manifest.mandatory !== false) {
          throw new Error("Başlangıç manifesti baselineVersion/version/mandatory alanlarında tutarsız.");
        }
        if (typeof manifest.resetAt !== "string" || !Number.isFinite(Date.parse(manifest.resetAt))) {
          throw new Error("Başlangıç manifestinin resetAt tarihi geçersiz.");
        }
        return { ...manifest, _sourceHost: new URL(baseUrl).hostname, _fetchedAt: new Date().toISOString() };
      }
      if (manifest.channelState != null && manifest.channelState !== "published") {
        throw new Error("Güncelleme manifestinin channelState değeri baseline/published değil.");
      }
      const installerName = String(manifest.installerName || "");
      const installerUrl = String(manifest.installerUrl || "");
      const installerSha256 = String(manifest.installerSha256 || manifest.sha256 || "");
      const installerSha512 = String(manifest.installerSha512 || "");
      const installerSize = Number(manifest.installerSize || manifest.size);
      const expectedName = `Lamanor-Launcher-${manifest.version}-Setup.exe`;
      const expectedMetadataPath = selectedChannel === "beta" ? "updates/v2/autoupdate/beta.yml" : "updates/v2/autoupdate/latest.yml";
      if (installerName !== expectedName || path.basename(installerName) !== installerName) throw new Error("Manifestteki NSIS Setup adı sürümle eşleşmiyor.");
      if (!/^https:\/\//i.test(installerUrl) || !/^[a-f0-9]{64}$/i.test(installerSha256)) throw new Error("Manifestteki NSIS indirme adresi veya SHA-256 bilgisi eksik/geçersiz.");
      const parsedSetup = new URL(installerUrl);
      if (!["github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"].includes(parsedSetup.hostname) || decodeURIComponent(parsedSetup.pathname.split("/").pop() || "") !== installerName) throw new Error("NSIS indirme adresi güvenilir GitHub alanında değil veya beklenen dosyayı göstermiyor.");
      const setupDigest = Buffer.from(installerSha512, "base64");
      if (setupDigest.length !== 64 || setupDigest.toString("base64") !== installerSha512) throw new Error("Manifestteki NSIS SHA-512 değeri geçerli Base64 değil.");
      if (!Number.isSafeInteger(installerSize) || installerSize < 10 * 1024 * 1024) throw new Error("NSIS kurulum paketi boyutu geçersiz.");
      if (manifest.updaterMetadataPath !== expectedMetadataPath) throw new Error(`Güncelleme metadata yolu ${expectedMetadataPath} olmalı.`);
      if (String(manifest.sha256 || "").toLowerCase() !== installerSha256.toLowerCase() || Number(manifest.size) !== installerSize) throw new Error("Manifest genel SHA-256/boyut alanları kurulum paketi bütünlüğüyle eşleşmiyor.");
      // Backward compatibility: older v2 manifests do not contain blockmap fields.
      // New releases publish all fields; if any is present, validate the complete tuple.
      const blockmapFields = [manifest.blockmapName, manifest.blockmapUrl, manifest.blockmapSha256, manifest.blockmapSize];
      if (blockmapFields.some(value => value != null && value !== "")) {
        const blockmapName = String(manifest.blockmapName || "");
        const blockmapUrl = String(manifest.blockmapUrl || "");
        const blockmapSha256 = String(manifest.blockmapSha256 || "");
        const blockmapSize = Number(manifest.blockmapSize);
        if (blockmapName !== `${installerName}.blockmap` || path.basename(blockmapName) !== blockmapName) throw new Error("Diferansiyel Blockmap dosya adı Setup ile eşleşmiyor.");
        if (!/^https:\/\//i.test(blockmapUrl) || !/^[a-f0-9]{64}$/i.test(blockmapSha256)) throw new Error("Diferansiyel Blockmap URL/SHA-256 alanları eksik veya geçersiz.");
        const parsedBlockmap = new URL(blockmapUrl);
        if (! ["github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"].includes(parsedBlockmap.hostname) || decodeURIComponent(parsedBlockmap.pathname.split("/").pop() || "") !== blockmapName || blockmapUrl !== `${installerUrl}.blockmap`) throw new Error("Diferansiyel Blockmap adresi güvenilir GitHub Setup asset'iyle eşleşmiyor.");
        if (!Number.isSafeInteger(blockmapSize) || blockmapSize < 32 || blockmapSize > 25 * 1024 * 1024) throw new Error("Diferansiyel Blockmap boyutu geçersiz.");
      }
      return { ...manifest, _sourceHost: new URL(baseUrl).hostname, _fetchedAt: new Date().toISOString() };
    } catch (e) {
      failures.push(`${new URL(baseUrl).hostname}: ${e.message}`);
      log(`Güncelleme manifesti kaynağı başarısız: ${failures[failures.length - 1]}`);
    }
  }
  throw new Error(failures.join(" | ") || "Güncelleme manifestine ulaşılamadı.");
}
function validatePolicyInstaller(policy, updateInfo, channel) {
  if (!policy || !updateInfo || policy.schemaVersion !== 2) throw new Error("v2 güncelleme politikası veya electron-updater bilgisi eksik.");
  const expectedName = String(policy.installerName || "");
  const expectedUrl = String(policy.installerUrl || "");
  const expectedSha512 = String(policy.installerSha512 || "");
  const expectedSize = Number(policy.installerSize);
  const expectedSha256 = String(policy.installerSha256 || "");
  const expectedMetadata = channel === "beta" ? "updates/v2/autoupdate/beta.yml" : "updates/v2/autoupdate/latest.yml";
  if (!/^Lamanor-Launcher-[0-9A-Za-z.+-]+-Setup\.exe$/.test(expectedName)) throw new Error("Politika manifestindeki NSIS kurulum dosyası adı geçersiz.");
  if (expectedName !== `Lamanor-Launcher-${policy.version}-Setup.exe`) throw new Error("Kurulum paketi adı ve politika sürümü eşleşmiyor.");
  if (!/^https:\/\//i.test(expectedUrl) || !/^[a-f0-9]{64}$/i.test(expectedSha256)) throw new Error("Politika manifestindeki kurulum URL/SHA-256 bilgisi geçersiz.");
  const expectedUrlObject = new URL(expectedUrl);
  if (!["github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"].includes(expectedUrlObject.hostname)) throw new Error("Kurulum paketi güvenilmeyen bir host üzerinde.");
  if (decodeURIComponent(expectedUrlObject.pathname.split("/").pop() || "") !== expectedName) throw new Error("Kurulum URL dosya adı, manifestteki NSIS dosyasıyla eşleşmiyor.");
  if (!Number.isSafeInteger(expectedSize) || expectedSize < 10 * 1024 * 1024) throw new Error("Politika manifestindeki kurulum boyutu geçersiz.");
  if (policy.updaterMetadataPath !== expectedMetadata) throw new Error(`Güncelleme metadata yolu beklenenden farklı: ${policy.updaterMetadataPath || "yok"}; beklenen: ${expectedMetadata}.`);
  if (policy.blockmapName || policy.blockmapUrl || policy.blockmapSha256 || policy.blockmapSize != null) {
    const expectedBlockmapName = `${expectedName}.blockmap`;
    const expectedBlockmapUrl = `${expectedUrl}.blockmap`;
    if (String(policy.blockmapName || "") !== expectedBlockmapName || String(policy.blockmapUrl || "") !== expectedBlockmapUrl) throw new Error("Blockmap adı/adresi NSIS Setup asset'i ile eşleşmiyor.");
    if (!/^[a-f0-9]{64}$/i.test(String(policy.blockmapSha256 || ""))) throw new Error("Blockmap SHA-256 biçimi geçersiz.");
    const blockmapSize = Number(policy.blockmapSize);
    if (!Number.isSafeInteger(blockmapSize) || blockmapSize < 32 || blockmapSize > 25 * 1024 * 1024) throw new Error("Blockmap boyutu geçersiz.");
  }
  const decodedSha512 = Buffer.from(expectedSha512, "base64");
  if (decodedSha512.length !== 64 || decodedSha512.toString("base64") !== expectedSha512) throw new Error("Politika manifestindeki SHA-512 değeri geçerli Base64 SHA-512 değil.");
  const files = Array.isArray(updateInfo.files) ? updateInfo.files : [];
  const installer = files.find(file => {
    try {
      const url = new URL(String(file.url || ""), getAutoUpdateFeedUrl());
      return decodeURIComponent(url.pathname.split("/").pop() || "") === expectedName;
    } catch { return false; }
  });
  if (!installer) throw new Error(`${expectedMetadata} içinde ${expectedName} NSIS kurulum paketi bulunamadı.`);
  if (String(installer.sha512 || "") !== expectedSha512) throw new Error("NSIS paketi SHA-512 değeri politika manifestiyle eşleşmiyor.");
  if (Number(installer.size) !== expectedSize) throw new Error("NSIS paketi boyutu politika manifestiyle eşleşmiyor.");
  const actualUrl = new URL(String(installer.url || ""), getAutoUpdateFeedUrl()).href;
  if (actualUrl !== expectedUrlObject.href) throw new Error("NSIS indirme URL'si politika manifestiyle eşleşmiyor.");
  return { name: expectedName, url: expectedUrlObject.href, size: expectedSize, sha512: expectedSha512 };
}
function updaterLog(level, args) {
  const text = args.map(value => {
    if (value instanceof Error) return value.stack || value.message;
    if (typeof value === "string") return value;
    try { return JSON.stringify(value); } catch { return String(value); }
  }).join(" ").slice(0, 4000);
  log(`[electron-updater:${level}] ${text}`);
}
let updaterFeedFallbackConfigured = false;
function ensureAutoUpdaterAvailable() {
  if (!autoUpdaterInstance) {
    throw new Error("Güncelleme bileşeni yüklenemedi (electron-updater). Bu Launcher sürümü yeni güncelleme motorunu içermiyor. Bir defalık tam Setup kurulumu gerekir.");
  }
  const configPath = app.isPackaged && process.resourcesPath ? path.join(process.resourcesPath, "app-update.yml") : "";
  if (app.isPackaged && configPath && !fs.existsSync(configPath) && !updaterFeedFallbackConfigured) {
    if (typeof autoUpdaterInstance.setFeedURL !== "function") {
      throw new Error("Kurulum paketinde app-update.yml yok ve electron-updater Generic feed yedek ayarı desteklenmiyor. Bir defalık tam Setup kurulumu gerekir.");
    }
    // One-time compatibility fallback for packages whose builder metadata was omitted.
    // The normal path always uses the app-update.yml generated by electron-builder.
    autoUpdaterInstance.setFeedURL({provider:"generic",url:getAutoUpdateFeedUrl()});
    updaterFeedFallbackConfigured = true;
    log("app-update.yml bulunamadı; doğrulanmış Lamanor Generic feed yedek ayarı etkinleştirildi.");
  }
  return autoUpdaterInstance;
}
function configureAutoUpdater(channel) {
  const updater = ensureAutoUpdaterAvailable();
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.allowPrerelease = channel === "beta";
  updater.channel = channel === "beta" ? "beta" : "latest";
  // electron-updater channel setter intentionally enables downgrades; Lamanor never
  // silently rolls an installed user back to an older build.
  updater.allowDowngrade = false;
  updater.logger = {
    info: (...args) => updaterLog("info", args),
    warn: (...args) => updaterLog("warn", args),
    error: (...args) => updaterLog("error", args),
    debug: (...args) => updaterLog("debug", args)
  };
  if (!updaterEventsBound) {
    updaterEventsBound = true;
    updater.on("checking-for-update", () => log(`electron-updater kontrol ediyor: ${activeUpdaterChannel}.`));
    updater.on("update-available", info => {
      activeUpdaterInfo = info || null;
      updateAvailableInUpdater = true;
      const expected = String(latestUpdateManifest?.version || "");
      const actual = String(info?.version || "");
      if (expected && actual && expected !== actual) {
        updaterManifestMismatch = `Politika manifesti ${expected}, NSIS güncelleme kaydı ${actual} sürümünü gösteriyor.`;
        log(updaterManifestMismatch);
        sendToRenderer("update-status", { state: "error", channel: activeUpdaterChannel, message: updaterManifestMismatch, mandatory: mandatoryUpdatePending, version: expected });
        return;
      }
      mandatoryUpdatePending = !!latestUpdateManifest?.mandatory;
      sendToRenderer("update-status", {
        state: "available",
        version: actual || expected,
        channel: activeUpdaterChannel,
        mandatory: mandatoryUpdatePending,
        releaseNotes: latestUpdateManifest?.releaseNotes || ""
      });
    });
    updater.on("update-not-available", info => {
      // checkForUpdates() resolves after this event; the IPC handler owns the final
      // policy-vs-package decision. Never clear a verified mandatory policy here.
      updateAvailableInUpdater = false;
      updateDownloadedInUpdater = false;
      activeUpdaterInfo = info || null;
      log(`electron-updater yeni paket bildirmedi; zorunlu politika=${mandatoryUpdatePending}. Final karar IPC kontrolünde verilecek.`);
    });
    updater.on("download-progress", info => {
      const percent = Math.max(0, Math.min(99, Number(info?.percent) || 0));
      sendToRenderer("update-progress", {
        percent,
        transferred: Number(info?.transferred) || 0,
        total: Number(info?.total) || 0,
        bytesPerSecond: Number(info?.bytesPerSecond) || 0
      });
    });
    updater.on("update-downloaded", info => {
      updateDownloadedInUpdater = true;
      activeUpdaterInfo = info || activeUpdaterInfo;
      sendToRenderer("update-progress", { percent: 100, transferred: Number(info?.files?.[0]?.size) || 0, total: Number(info?.files?.[0]?.size) || 0 });
      sendToRenderer("update-status", { state: "downloaded", version: info?.version || latestUpdateManifest?.version || LAUNCHER_VERSION });
    });
    updater.on("error", error => {
      const message = error?.message || String(error || "Bilinmeyen electron-updater hatası");
      log(`electron-updater hatası: ${error?.stack || message}`);
      sendToRenderer("update-status", { state: "error", channel: activeUpdaterChannel, message, mandatory: mandatoryUpdatePending, version: latestUpdateManifest?.version || "" });
    });
  }
  return updater;
}

ipcMain.handle("updates-get-news", async () => {
  try {
    const result = await fetchPublicNewsFeed();
    log(`Duyuru akışı alındı: ${result.items.length} kayıt (${result.source}); son duyuru: ${result.items[0]?.title || "yok"}.`);
    return result;
  } catch (e) {
    log(`Duyuru akışı alınamadı: ${e.message}`);
    return { ok: false, items: [], error: e.message };
  }
});
ipcMain.handle("updates-get-read-ids", () => {
  try { return { ok: true, readIds: readNewsReadIds() }; }
  catch (e) { log(`Okunmuş duyuru durumu okunamadı: ${e.message}`); return { ok: false, readIds: [], error: e.message }; }
});
ipcMain.handle("updates-mark-read-ids", (_event, ids) => {
  try {
    const previous = readNewsReadIds();
    const incoming = Array.isArray(ids) ? ids : [];
    const merged = writeNewsReadIds(previous.concat(incoming));
    return { ok: true, readIds: merged };
  } catch (e) {
    log(`Okunmuş duyuru durumu kaydedilemedi: ${e.message}`);
    return { ok: false, error: e.message };
  }
});
ipcMain.handle("updates-check", async () => {
  // Stable is the safe default; Beta is opt-in and stored in the user's settings.
  const selectedChannel = normalizeUpdateChannel(readSettings().update_channel);
  if (updateCheckPromise) {
    if (updateCheckChannel === selectedChannel) return updateCheckPromise;
    try { await updateCheckPromise; } catch {}
  }
  updateCheckChannel = selectedChannel;
  updateCheckPromise = (async () => {
    // Preserve a previously verified mandatory policy during a temporary network outage.
    mandatoryUpdatePending = cachedPolicyIsMandatory(selectedChannel);
    const cachedPolicy = getCachedChannelPolicy(selectedChannel);
    let policyManifest = null;
    // Do not let a manifest cached from the previously selected channel influence this check.
    latestUpdateManifest = null;
    activeUpdaterInfo = null;
    updateAvailableInUpdater = false;
    updateDownloadedInUpdater = false;
    updaterManifestMismatch = null;
    sendToRenderer("update-status", {
      state: "checking", channel: selectedChannel,
      mandatory: mandatoryUpdatePending,
      version: mandatoryUpdatePending ? (cachedPolicy?.version || "") : ""
    });
    try {
      if (!app.isPackaged) {
        sendToRenderer("update-status", { state: "dev-mode", version: LAUNCHER_VERSION, channel: selectedChannel, message: "Uygulama güncellemesi kurulu Setup sürümünde test edilir." });
        return { ok: true, devMode: true, channel: selectedChannel };
      }
      const updater = configureAutoUpdater(selectedChannel);
      policyManifest = await fetchUpdateManifest(selectedChannel);
      latestUpdateManifest = policyManifest;
      activeUpdaterChannel = selectedChannel;
      activeUpdaterInfo = null;
      updaterManifestMismatch = null;
      updateAvailableInUpdater = false;
      updateDownloadedInUpdater = false;
      const policyIsNewer = compareLauncherVersions(policyManifest.version, LAUNCHER_VERSION) > 0;
      mandatoryUpdatePending = !!(policyIsNewer && policyManifest.mandatory);
      if (policyIsNewer) cacheChannelPolicy(selectedChannel, policyManifest);
      else clearCachedChannelPolicy(selectedChannel);

      if (!policyIsNewer) {
        mandatoryUpdatePending = false;
        sendToRenderer("update-status", { state: "current", version: LAUNCHER_VERSION, channel: selectedChannel });
        return { ok: true, updateInfo: null, channel: selectedChannel };
      }

      const result = await updater.checkForUpdates();
      const info = result?.updateInfo || activeUpdaterInfo || null;
      const updaterVersion = String(info?.version || "");
      if (!updaterVersion) {
        throw new Error("electron-updater latest.yml/beta.yml içinden sürüm bilgisi döndürmedi. Release asset'i ve feed metadata dosyasını kontrol edin.");
      }
      if (updaterVersion !== String(policyManifest.version)) {
        throw new Error(`Yayın katmanları eşleşmiyor: electron-updater ${updaterVersion}, politika manifesti ${policyManifest.version}. Güvenlik için indirme başlatılmadı.`);
      }
      if (policyIsNewer) validatePolicyInstaller(policyManifest, info, selectedChannel);
      if (!result?.isUpdateAvailable || compareLauncherVersions(updaterVersion, LAUNCHER_VERSION) <= 0) {
        updateAvailableInUpdater = false;
        if (mandatoryUpdatePending) {
          throw new Error(`Zorunlu güncelleme ${updaterVersion} olarak yayınlanmış ancak updater paketi yeni sürüm olarak algılamadı. Manifest ve ${selectedChannel === "beta" ? "beta.yml" : "latest.yml"} dosyası birlikte kontrol edilmeli.`);
        }
        sendToRenderer("update-status", { state: "current", version: LAUNCHER_VERSION, channel: selectedChannel });
        return { ok: true, updateInfo: null, channel: selectedChannel };
      }
      updateAvailableInUpdater = true;
      sendToRenderer("update-status", {
        state: "available", version: updaterVersion, channel: selectedChannel,
        mandatory: mandatoryUpdatePending, releaseNotes: policyManifest.releaseNotes || ""
      });
      log(`Güncelleme doğrulandı: kurulu=${LAUNCHER_VERSION}; yayın=${updaterVersion}; kanal=${selectedChannel}; zorunlu=${mandatoryUpdatePending}.`);
      return { ok: true, updateInfo: { version: updaterVersion }, channel: selectedChannel, mandatory: mandatoryUpdatePending };
    } catch (error) {
      const policy = policyManifest || null;
      const policyIsNewer = !!(policy?.version && compareLauncherVersions(policy.version, LAUNCHER_VERSION) > 0);
      // A fresh validated policy replaces the cached state. If the network/policy fetch
      // failed before a fresh response, retain only this channel's previously verified rule.
      if (policy) {
        mandatoryUpdatePending = !!(policyIsNewer && policy.mandatory);
        if (policyIsNewer) cacheChannelPolicy(selectedChannel, policy);
        else clearCachedChannelPolicy(selectedChannel);
      } else {
        mandatoryUpdatePending = cachedPolicyIsMandatory(selectedChannel);
      }
      const message = error.message || "Güncelleme kontrol edilemedi.";
      log(`Güncelleme kontrolü başarısız: ${error.stack || message}; zorunlu=${mandatoryUpdatePending}.`);
      sendToRenderer("update-status", {
        state: "error", channel: selectedChannel, message,
        mandatory: mandatoryUpdatePending,
        version: policy?.version || (mandatoryUpdatePending ? cachedPolicy?.version : "") || ""
      });
      return { ok: false, error: message, channel: selectedChannel, mandatory: mandatoryUpdatePending };
    } finally {
      updateCheckPromise = null;
    }
  })();
  return updateCheckPromise;
});

ipcMain.handle("updates-download", async () => {
  if (updateDownloadPromise) return updateDownloadPromise;
  updateDownloadPromise = (async () => {
    try {
      const updater = ensureAutoUpdaterAvailable();
      if (!latestUpdateManifest || !updateAvailableInUpdater) {
        throw new Error("Önce güncelleme kontrolü tamamlanmalı. Güncelleme listede görünmüyorsa tekrar kontrol edin.");
      }
      updaterManifestMismatch = null;
      sendToRenderer("update-progress", { percent: 0, transferred: 0, total: 0 });
      log(`NSIS güncelleme paketi indiriliyor: ${latestUpdateManifest.version}; kanal=${activeUpdaterChannel}.`);
      await updater.downloadUpdate();
      if (updaterManifestMismatch) throw new Error(updaterManifestMismatch);
      // Usually update-downloaded fires before the promise resolves; this fallback
      // keeps the UI correct if an updater release changes event ordering.
      if (!updateDownloadedInUpdater) {
        updateDownloadedInUpdater = true;
        sendToRenderer("update-status", { state: "downloaded", version: latestUpdateManifest.version });
        sendToRenderer("update-progress", { percent: 100, transferred: 0, total: 0 });
      }
      return { ok: true, version: latestUpdateManifest.version };
    } catch (error) {
      log(`Güncelleme indirme başarısız: ${error.stack || error.message}`);
      sendToRenderer("update-status", { state:"error", channel:activeUpdaterChannel, message:error.message || "Güncelleme indirilemedi.", mandatory:mandatoryUpdatePending, version:latestUpdateManifest?.version || "" });
      return { ok: false, error: error.message || "Güncelleme indirilemedi." };
    }
  })().finally(() => { updateDownloadPromise = null; });
  return updateDownloadPromise;
});

ipcMain.handle("updates-install", async () => {
  if (updateInstallInProgress) return { ok: false, error: "Güncelleme zaten başlatıldı." };
  updateInstallInProgress = true;
  try {
    const updater = ensureAutoUpdaterAvailable();
    if (!app.isPackaged) throw new Error("Güncelleme yalnızca kurulu Windows Setup sürümünde uygulanabilir.");
    if (!updateDownloadedInUpdater) throw new Error("Kurulum için doğrulanmış güncelleme bulunamadı. Önce indirme işlemini tamamlayın.");
    const expected = String(latestUpdateManifest?.version || "");
    const actual = String(activeUpdaterInfo?.version || expected);
    if (!expected || actual !== expected) throw new Error("İndirilen NSIS paketi ile güncelleme manifesti aynı sürümü göstermiyor.");
    log(`Electron-updater kurulumu başlatılıyor: ${expected}; kanal=${activeUpdaterChannel}.`);
    appIsQuitting = true;
    try { disableBackgroundMode(); } catch (error) { log(`Güncelleme sırasında tepsi modu kapatılamadı: ${error.message}`); }
    // NSIS setup is verified by electron-updater (SHA-512); no app.asar rename,
    // custom PowerShell process handoff, or staging-folder replacement is used.
    updater.quitAndInstall(true, true);
    return { ok: true, restarting: true, message: "Doğrulanmış kurulum paketi başlatıldı. Launcher kapanıp güncellenecek." };
  } catch (error) {
    appIsQuitting = false;
    updateInstallInProgress = false;
    log(`Güncelleme kurulumu başlatılamadı: ${error.stack || error.message}`);
    sendToRenderer("update-status", { state:"error", channel:activeUpdaterChannel, message:error.message || "Güncelleme kurulamadı.", mandatory:mandatoryUpdatePending, version:latestUpdateManifest?.version || "" });
    return { ok: false, error: error.message || "Güncelleme kurulamadı." };
  }
});

// ── Pencere ──────────────────────────────────────────────────────────
let mainWindow = null;
let appIsQuitting = false;
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 760,
    minWidth: 900,
    minHeight: 600,
    frame: false,
    backgroundColor: "#080d0c",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      // Preload yalnızca Electron API'sini yükler; sürüm additionalArguments ile
      // aktarılır. Böylece renderer ve preload için Chromium sandbox açık kalır.
      sandbox: true,
      additionalArguments: [`--lamanor-version=${LAUNCHER_VERSION}`],
      preload: path.join(__dirname, "preload.js"),
    },
    icon: path.join(__dirname, "src", "icon.png"),
  });
  const launcherDocumentPath = path.resolve(__dirname, "index.html");
  const isLauncherDocumentUrl = (candidate) => {
    try {
      const parsed = new URL(String(candidate || ""));
      return parsed.protocol === "file:" && !parsed.search && !parsed.hash &&
        path.resolve(fileURLToPath(parsed)) === launcherDocumentPath;
    } catch (_) { return false; }
  };

  // Renderer yalnızca paket içindeki launcher belgesinde kalır. Açılır pencere
  // istekleri yerel pencere açmak yerine güvenli web bağlantılarını sistem
  // tarayıcısına aktarır; file:, javascript: ve diğer şemalar reddedilir.
  mainWindow.webContents.on("will-navigate", (event, targetUrl) => {
    if (!isLauncherDocumentUrl(targetUrl)) {
      event.preventDefault();
      log(`Engellenen renderer gezinmesi: ${String(targetUrl).slice(0, 240)}`);
    }
  });
  mainWindow.webContents.on("will-redirect", (event, targetUrl) => {
    if (!isLauncherDocumentUrl(targetUrl)) {
      event.preventDefault();
      log(`Engellenen renderer yönlendirmesi: ${String(targetUrl).slice(0, 240)}`);
    }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const target = new URL(String(url || ""));
      if (target.protocol === "https:" || target.protocol === "http:") {
        shell.openExternal(target.toString()).catch(error => log(`Dış bağlantı açılamadı: ${error.message}`));
      }
    } catch (_) {}
    return { action: "deny" };
  });

  mainWindow.webContents.on("preload-error", (_event, preloadPath, error) => {
    log(`PRELOAD HATASI (${preloadPath}): ${error && error.stack ? error.stack : String(error)}`);
  });
  mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL) => {
    log(`SAYFA YÜKLEME HATASI (${errorCode}): ${errorDescription} - ${validatedURL}`);
  });
  mainWindow.loadFile(path.join(__dirname, "index.html"));

  // ── Simge durumuna küçültme / geri yükleme eşitlemesi ────────────────
  // Renderer'daki "Simge durumunda · Geri Yükle" paneli yalnızca kendi
  // butonuna basıldığında kapanıyordu; kullanıcı pencereyi görev çubuğu ya
  // da tepsi üzerinden geri açtığında panel ekranda kalıyordu. Bu yüzden
  // her geri gelme olayı renderer'a "window-state" olarak bildirilir.
  try {
    mainWindow.on("minimize", () => sendToRenderer("window-state", { minimized: true, maximized: false, fullscreen: false }));
    const announceWindowState = () => sendToRenderer("window-state", {
      restored: true,
      minimized: false,
      maximized: !!mainWindow && mainWindow.isMaximized(),
      fullscreen: !!mainWindow && mainWindow.isFullScreen(),
    });
    for (const ev of ["restore", "show", "focus", "maximize", "unmaximize", "enter-full-screen", "leave-full-screen", "resize"])
      mainWindow.on(ev, announceWindowState);
  } catch (e) {}

  // Renderer konsol çıktılarını launcher günlüğüne akıt (arayüz hatalarını
  // destek sürecinde görebilmek için). Electron 45+: olay parametreleri
  // tek nesne olarak gelir; eski imzayla da uyumlu kalır.
  try {
    mainWindow.webContents.on("console-message", (...args) => {
      try {
        const ev = args[0] && typeof args[0] === "object" ? args[0] : null;
        let level, message, line, sourceId;
        if (ev && ev.message != null) {
          level = ev.level; message = ev.message; line = ev.lineNumber; sourceId = ev.sourceId;
        } else {
          [level, message, line, sourceId] = args.slice(1);
        }
        if (Number(level) >= 2) {
          log(`[renderer] ${String(message).slice(0, 400)} (${sourceId || "?"}:${line || 0})`);
        }
      } catch (e) {}
    });
  } catch (e) {}

  // Pencere kapanmadan önce: arka plan modu açıksa gizle, kapatma
  mainWindow.on("close", (e) => {
    if (backgroundModeActive && !appIsQuitting) {
      e.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on("closed", () => { mainWindow = null; });
}

app.whenReady().then(() => {
  log(`BUILD=${LAMANOR_BUILD_ID}; VERSION=${LAUNCHER_VERSION}; APP_PATH=${app.getAppPath()}; USER_DATA=${app.getPath("userData")}`);
  // --hidden argümanıyla başlatıldıysa (autostart) pencereyi gösterme
  const startHidden = process.argv.includes("--hidden");

  // Varsayılan görünümleri hazırla ve önceki dahili runtime adına ait kalıntıyı temizle.
  try { removeLegacySkinRuntimeFile(); cleanupLegacySkinArtifacts(); seedDefaultSkins(); } catch (e) { log(`Görünüm geçiş temizliği uyarısı: ${e.message}`); }

  createWindow();
  app.setAppUserModelId("com.lanor.launcher");

  if (startHidden) {
    // Arka plan modunu etkinleştir ve pencereyi gizle
    enableBackgroundMode();
    mainWindow?.hide();
  } else {
    // Kullanıcı arka plan (tepsi) modunu açtıysa tepsi simgesi ilk açılışta
    // da hazır olsun; pencere normal şekilde gösterilir.
    try { if (readSettings().backgroundMode === true) enableBackgroundMode(); } catch (e) {}
  }
});

app.on("window-all-closed", () => {
  // Arka plan modu aktifse pencereler kapanmış olsa bile uygulamadan çıkma
  if (backgroundModeActive && !appIsQuitting) return;
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
  else mainWindow?.show();
});

// ── IPC Handler'lar ──────────────────────────────────────────────────
ipcMain.handle("find-java", () => { try { return findJavaAny(); } catch (e) { return null; } });

ipcMain.handle("get-installed-versions", () => { try { return getInstalledVersions(); } catch (e) { return []; } });

ipcMain.handle("load-manifest", async (_, offline) => {
  try { return await loadVersionManifest(offline); } catch (e) { return null; }
});

ipcMain.handle("install-version", async (_, versionId, taskId) => {
  const safeTaskId = String(taskId || "").slice(0, 100);
  try {
    await installVersion(versionId, "installation-progress", safeTaskId);
    return { ok: true };
  } catch (e) {
    log(`Kurulum hatası (${versionId}): ${e.message}`);
    return { ok: false, error: e.message };
  }
});

// Gerçek yükleyici kurulumu: loader = Vanilla | Fabric | Forge | NeoForge
ipcMain.handle("install-loader", async (_, gameVersion, loader, taskId) => {
  const safeTaskId = String(taskId || "").slice(0, 100);
  try {
    const gv = String(gameVersion || "");
    if (!safeVersionId(gv)) return { ok: false, error: "Geçersiz sürüm kimliği" };
    const vid = await installLoaderVersion(gv, loader, "installation-progress", safeTaskId);
    return { ok: true, vid, loader: loader };
  } catch (e) {
    log(`Yükleyici kurulum hatası (${loader} @ ${gameVersion}): ${e.message}`);
    sendToRenderer("installation-error", { taskId: safeTaskId, message: `${loader} kurulumu başarısız: ${e.message}` });
    return { ok: false, error: e.message };
  }
});

ipcMain.handle("extract-natives", async (_, versionId) => {
  try { return await extractNatives(versionId); }
  catch (e) { return path.join(P.VERSIONS_DIR, versionId || "1.21", "natives"); }
});

ipcMain.handle('modrinth-shader-runtime-plan', (_event, loader) => {
  try { return { ok: true, ...getShaderRuntimePlan(loader) }; }
  catch (error) { return { ok: false, error: error.message || 'Shader motoru planı çözümlenemedi.' }; }
});

ipcMain.handle("modrinth-search", async (_, q, v, l, lim, off, pt, category, sort) => {
  try { return await modrinthSearch(q, v, l, lim, off, pt, category, sort); }
  catch (e) { log(`Modrinth arama hatası: ${e.message}`); return { hits: [], total_hits: 0, error: e.message || "Modrinth araması başarısız." }; }
});
ipcMain.handle("modrinth-get-versions", async (_, pid, gv, l) => {
  try { return await modrinthGetVersions(pid, gv, l); }
  catch (e) { log(`Modrinth sürüm listesi hatası: ${e.message}`); return { error: e.message || "Uyumlu mod sürümü bulunamadı." }; }
});
ipcMain.handle("modrinth-download", async (_, versionId, profileVersionId, profileLoader) => {
  try {
    const modsDir = getModsDir(profileVersionId, profileLoader);
    fs.mkdirSync(modsDir, { recursive: true });
    const result = await modrinthDownload(versionId, modsDir);
    return { ok: true, name: path.basename(result), path: result };
  } catch (e) {
    log(`Modrinth indirme hatası (${String(versionId || "")}): ${e.stack || e.message}`);
    return { ok: false, error: e.message || "Mod indirilemedi." };
  }
});

ipcMain.handle("modrinth-install", async (_, projectId, gameVersion, loader, iconUrl, profileVersionId, profileLoader, taskId) => {
  const safeTaskId = String(taskId || "").slice(0, 100);
  const onProgress = payload => sendToRenderer("modrinth-install-progress", { ...payload, taskId: safeTaskId });
  try {
    const modsDir = getModsDir(profileVersionId, profileLoader || loader);
    const result = await modrinthInstallProject(projectId, gameVersion, loader, modsDir, iconUrl, { taskId: safeTaskId, onProgress });
    return { ok: true, ...result };
  } catch (e) {
    log(`Modrinth kurulum hatası (${String(projectId || "")}): ${e.stack || e.message}`);
    onProgress({ projectId: String(projectId || ""), phase: "error", label: e.message || "Mod ve bağımlılıkları kurulamadı.", percent: null });
    return { ok: false, error: e.message || "Mod ve bağımlılıkları kurulamadı." };
  }
});

// Modrinth ikonlarını renderer'dan doğrudan uzak URL olarak yüklemek yerine
// ana süreçte doğrula ve küçük bir yerel önbellekten data URL olarak sun.
const MODRINTH_ICON_CACHE_DIR = () => path.join(P.DATA_DIR, "cache", "modrinth-icons");
function detectModrinthImageMime(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return "";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))) return "image/png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.subarray(0, 6).toString("ascii").startsWith("GIF8")) return "image/gif";
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return "";
}
async function getModrinthIconData(iconOrProjectId, fallbackIconUrl = "") {
  const input = String(iconOrProjectId || "").trim();
  const fallback = String(fallbackIconUrl || "").trim();
  if (!input && !fallback) throw new Error("Mod simgesi için proje kimliği veya görsel adresi bulunamadı.");
  const allowedHosts = new Set(["cdn.modrinth.com"]);
  const isProjectId = /^[A-Za-z0-9_-]{2,80}$/.test(input);
  const projectId = isProjectId ? input : "";
  const cacheDir = MODRINTH_ICON_CACHE_DIR();
  let lastError = null;

  async function loadCandidate(candidate) {
    let parsed;
    try { parsed = new URL(String(candidate || "")); } catch (_) { return null; }
    if (parsed.protocol !== "https:" || !allowedHosts.has(parsed.hostname) || parsed.username || parsed.password) return null;
    const key = crypto.createHash("sha256").update(parsed.toString()).digest("hex");
    const cacheFile = path.join(cacheDir, `${key}.img`);
    let bytes = null;
    try {
      const cached = fs.readFileSync(cacheFile);
      if (cached.length <= 2 * 1024 * 1024 && detectModrinthImageMime(cached)) bytes = cached;
    } catch (_) {}
    if (!bytes) {
      try {
        const response = await fetch(parsed.toString(), {
          method: "GET", redirect: "follow", signal: AbortSignal.timeout(18000),
          headers: { "User-Agent": UA_HEADER["User-Agent"], "Accept": "image/webp,image/png,image/jpeg,image/gif,*/*;q=0.5" }
        });
        if (!response.ok) throw new Error(`CDN HTTP ${response.status}`);
        const finalUrl = new URL(response.url);
        if (finalUrl.protocol !== "https:" || !allowedHosts.has(finalUrl.hostname)) throw new Error("Görsel beklenmeyen bir adrese yönlendirildi.");
        const declaredType = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        const arrayBuffer = await response.arrayBuffer();
        if (arrayBuffer.byteLength > 2 * 1024 * 1024) throw new Error("Mod görseli 2 MB sınırını aşıyor.");
        bytes = Buffer.from(arrayBuffer);
        // Bazı CDN/proxy katmanları image/* yerine octet-stream verebilir.
        // Güvenlik kontrolü başlıktan çok gerçek PNG/JPEG/GIF/WebP imzasına dayanır.
        const detected = detectModrinthImageMime(bytes);
        if (!detected || (declaredType && !declaredType.startsWith("image/") && declaredType !== "application/octet-stream")) throw new Error("Modrinth geçerli bir görsel döndürmedi.");
        fs.mkdirSync(cacheDir, { recursive: true });
        const tmp = `${cacheFile}.${process.pid}.${Date.now()}.part`;
        fs.writeFileSync(tmp, bytes);
        atomicReplaceFile(tmp, cacheFile);
      } catch (error) { lastError = error; return null; }
    }
    const mime = detectModrinthImageMime(bytes);
    if (!mime) return null;
    return { ok: true, dataUrl: `data:${mime};base64,${bytes.toString("base64")}`, projectId };
  }

  // Arama sonucu zaten icon_url içerir; önce onu dene ki gereksiz ikinci API
  // çağrısı yüzünden kart simgesi 10–15 saniye gecikmesin.
  const directCandidates = isProjectId ? [fallback] : [input, fallback];
  for (const candidate of [...new Set(directCandidates.filter(Boolean))]) {
    const result = await loadCandidate(candidate);
    if (result) return result;
  }

  // Arama sonucu simgesi yoksa ya da CDN adresi bozuksa proje detayları,
  // raw_icon_url ve galeri görselleri yedek kaynak olarak denenir.
  if (projectId) {
    try {
      const project = await requestJson(`https://api.modrinth.com/v2/project/${encodeURIComponent(projectId)}`, 16000);
      const candidates = [project && project.icon_url, project && project.raw_icon_url]
        .concat((Array.isArray(project && project.gallery) ? project.gallery : []).map(item => item && item.url));
      for (const candidate of [...new Set(candidates.filter(Boolean).map(String))]) {
        const result = await loadCandidate(candidate);
        if (result) return result;
      }
    } catch (error) {
      lastError = error;
      log(`[MODRINTH] Proje simge metadata isteği başarısız (${projectId}): ${error.message}`);
    }
  }
  throw lastError || new Error("Modrinth bu proje için kullanılabilir bir simge veya galeri görseli sağlamadı.");
}

ipcMain.handle("modrinth-icon", async (_, iconUrl, fallbackIconUrl) => {
  try { return await getModrinthIconData(iconUrl, fallbackIconUrl); }
  catch (error) { log(`[MODRINTH] Mod simgesi yüklenemedi: ${error.message}`); return { ok: false, error: error.message || "Mod simgesi yüklenemedi." }; }
});

// ── Mods: profillere ayrılmış gerçek dosya listesi + JAR metadata ─────────────
function getModsProfile(versionId = '', loader = '') {
  const version = String(versionId || '').trim();
  if (!version) {
    const modsDir = path.join(P.MC_DIR, 'mods');
    fs.mkdirSync(modsDir, { recursive: true });
    return { profileId: 'legacy', modsDir, configDir: path.join(P.MC_DIR, 'config'), instanceDir: P.MC_DIR, loader: 'unknown' };
  }
  if (!safeVersionId(version)) throw new Error('Mod profili için Minecraft sürüm kimliği geçersiz.');
  return ensureProfileLayout({
    mcRoot: P.MC_DIR,
    dataRoot: path.join(P.DATA_DIR, 'instances'),
    versionId: version,
    loader: String(loader || '')
  });
}
function getModsDir(versionId = '', loader = '') { return getModsProfile(versionId, loader).modsDir; }
function getSelectedInstanceDirectory() {
  const settings = readSettings();
  const versionId = String(settings.last_version || '').trim();
  if (!versionId) return P.MC_DIR;
  const loader = String(settings.last_loader || '');
  return getModsProfile(versionId, loader).instanceDir;
}
function modrinthInstallIndexPath(modsDir = getModsDir()) {
  return path.join(modsDir, '.lamanor-modrinth-installed.json');
}
function readModrinthInstallIndex(modsDir = getModsDir()) {
  try {
    const value = JSON.parse(fs.readFileSync(modrinthInstallIndexPath(modsDir), 'utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch (_) { return {}; }
}
function writeModrinthInstallIndex(index, modsDir = getModsDir()) {
  fs.mkdirSync(modsDir, { recursive: true });
  const target = modrinthInstallIndexPath(modsDir);
  const tmp = `${target}.${process.pid}.${Date.now()}.part`;
  fs.writeFileSync(tmp, JSON.stringify(index, null, 2), 'utf8');
  atomicReplaceFile(tmp, target);
}
function listInstalledModrinthProjectIds(modsDir = getModsDir()) {
  const index = readModrinthInstallIndex(modsDir);
  const ids = [];
  let changed = false;
  for (const [projectId, entry] of Object.entries(index)) {
    const rootFile = entry && typeof entry.rootFile === 'string' ? path.basename(entry.rootFile) : '';
    if (!rootFile || path.basename(rootFile) !== rootFile || /[\\/]/.test(rootFile) || !/\.jar$/i.test(rootFile)) {
      delete index[projectId]; changed = true; continue;
    }
    const enabledPath = path.join(modsDir, rootFile);
    const disabledPath = `${enabledPath}.disabled`;
    if (!fs.existsSync(enabledPath) && !fs.existsSync(disabledPath)) {
      delete index[projectId]; changed = true; continue;
    }
    if (/^[A-Za-z0-9_-]{2,80}$/.test(projectId)) ids.push(projectId);
  }
  if (changed) {
    try { writeModrinthInstallIndex(index, modsDir); }
    catch (error) { log(`[MODRINTH] Kurulu mod indeksi temizlenemedi: ${error.message}`); }
  }
  return ids;
}

async function refreshInstalledModrinthIconMetadata(modsDir = getModsDir()) {
  const index = readModrinthInstallIndex(modsDir);
  const missing = Object.entries(index).filter(([id, entry]) => /^[A-Za-z0-9_-]{2,80}$/.test(id) && entry && !entry.iconUrl);
  if (!missing.length) return { ok: true, updated: 0 };
  let cursor = 0;
  let updated = 0;
  async function worker() {
    while (cursor < missing.length) {
      const [projectId, entry] = missing[cursor++];
      try {
        const project = await requestJson(`https://api.modrinth.com/v2/project/${encodeURIComponent(projectId)}`, 16000);
        const candidates = [project && project.icon_url, project && project.raw_icon_url]
          .concat((Array.isArray(project && project.gallery) ? project.gallery : []).map(item => item && item.url));
        if (project?.title) entry.name = String(project.title).slice(0, 100);
        if (project?.description) entry.description = String(project.description).slice(0, 300);
        for (const candidate of candidates) {
          try {
            const icon = new URL(String(candidate || ''));
            if (icon.protocol === 'https:' && icon.hostname === 'cdn.modrinth.com') {
              entry.iconUrl = icon.toString(); updated++; break;
            }
          } catch (_) {}
        }
      } catch (_) { /* Keep the local metadata and category artwork when offline. */ }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  if (updated) writeModrinthInstallIndex(index, modsDir);
  return { ok: true, updated };
}

function getModJarMetadata(jarPath) {
  try {
    const AdmZip = require('adm-zip');
    const zip = new AdmZip(jarPath);
    const entries = {};
    for (const entryName of ['fabric.mod.json', 'quilt.mod.json', 'META-INF/mods.toml', 'META-INF/neoforge.mods.toml', 'mcmod.info']) {
      const entry = zip.getEntry(entryName);
      if (!entry) continue;
      const declaredSize = Number(entry.header && entry.header.size || 0);
      if (declaredSize > 1024 * 1024) continue;
      const data = entry.getData();
      if (!data || data.length > 1024 * 1024) continue;
      entries[entryName] = data.toString('utf8');
    }
    return parseJarMetadataEntries(entries);
  } catch (error) {
    log(`[MODS] JAR metadata okunamadı (${path.basename(jarPath)}): ${error.message}`);
    return { name: '', modId: '', version: '', description: '', loader: 'unknown', source: 'Dosya adı' };
  }
}

function readModMetadataCache(modsDir) {
  const file = path.join(modsDir, '.lamanor-mod-metadata.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (_) { return {}; }
}
function writeModMetadataCache(modsDir, cache) {
  const file = path.join(modsDir, '.lamanor-mod-metadata.json');
  const tmp = `${file}.${process.pid}.${Date.now()}.part`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(cache, null, 2), 'utf8');
    atomicReplaceFile(tmp, file);
  } catch (error) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) {}
    log(`[MODS] Mod metadata önbelleği yazılamadı: ${error.message}`);
  }
}
async function matchModrinthVersionByHash(sha1) {
  if (!/^[a-f0-9]{40}$/i.test(String(sha1 || ''))) return null;
  try {
    const version = await requestJson(`https://api.modrinth.com/v2/version_file/${encodeURIComponent(sha1)}?algorithm=sha1`, 14000);
    const projectId = String(version?.project_id || '').trim();
    if (!/^[A-Za-z0-9_-]{2,80}$/.test(projectId)) return null;
    let project = null;
    try { project = await requestJson(`https://api.modrinth.com/v2/project/${encodeURIComponent(projectId)}`, 14000); } catch (_) {}
    const iconUrl = String(project?.icon_url || project?.raw_icon_url || '');
    let safeIconUrl = '';
    try { const url = new URL(iconUrl); if (url.protocol === 'https:' && url.hostname === 'cdn.modrinth.com') safeIconUrl = url.toString(); } catch (_) {}
    return {
      projectId,
      name: String(project?.title || version?.name || '').slice(0, 100),
      version: String(version?.version_number || '').slice(0, 80),
      description: String(project?.description || '').slice(0, 300),
      iconUrl: safeIconUrl,
      source: 'Modrinth'
    };
  } catch (error) {
    if (!/HTTP 404/i.test(error.message || '')) log(`[MODS] SHA-1 ile Modrinth eşleşmesi alınamadı: ${error.message}`);
    return null;
  }
}

async function listInstalledMods(modsDir) {
  fs.mkdirSync(modsDir, { recursive: true });
  const installedIndex = readModrinthInstallIndex(modsDir);
  const metadataCache = readModMetadataCache(modsDir);
  const indexedByFile = new Map();
  for (const [projectId, entry] of Object.entries(installedIndex)) {
    if (!entry || typeof entry !== 'object') continue;
    const names = Array.isArray(entry.files) ? entry.files : [entry.rootFile].filter(Boolean);
    for (const name of names) {
      const base = path.basename(String(name || '')).toLowerCase();
      if (!base || base !== String(name || '').toLowerCase()) continue;
      if (String(entry.rootFile || '').toLowerCase() === base) {
        indexedByFile.set(base, { projectId, name: String(entry.name || ''), version: String(entry.version || ''), description: String(entry.description || ''), iconUrl: String(entry.iconUrl || ''), source: 'Modrinth' });
      }
    }
  }

  const files = fs.readdirSync(modsDir).filter(file => /\.jar(?:\.disabled)?$/i.test(file));
  const discovered = [];
  for (const file of files) {
    const full = path.join(modsDir, file);
    let stat;
    try { stat = fs.statSync(full); } catch (_) { continue; }
    if (!stat.isFile() || stat.size <= 0 || stat.size > 250 * 1024 * 1024) continue;
    const key = file.toLowerCase();
    const cached = metadataCache[key];
    const indexed = indexedByFile.get(file.replace(/\.disabled$/i, '').toLowerCase()) || null;
    if (cached && Number(cached.size) === stat.size && Number(cached.mtimeMs) === Math.floor(stat.mtimeMs)) {
      const cachedMeta = cached.metadata && typeof cached.metadata === 'object' ? cached.metadata : {};
      const merged = {
        ...cachedMeta,
        ...(indexed || {}),
        name: indexed?.name || cachedMeta.name || '',
        version: indexed?.version || cachedMeta.version || '',
        description: indexed?.description || cachedMeta.description || '',
        projectId: indexed?.projectId || cachedMeta.projectId || '',
        iconUrl: indexed?.iconUrl || cachedMeta.iconUrl || '',
        source: indexed?.source || cachedMeta.source || 'Manuel'
      };
      const lastHashLookupAt = Number(cached.lastHashLookupAt || 0);
      const hashLookupDue = !merged.projectId && (!lastHashLookupAt || Date.now() - lastHashLookupAt > 7 * 24 * 60 * 60 * 1000);
      discovered.push({ file, full, stat, metadata: merged, cached: !hashLookupDue, cacheEntry: cached });
      continue;
    }
    const metadata = getModJarMetadata(full);
    const record = {
      file, full, stat,
      metadata: {
        ...metadata,
        ...(indexed || {}),
        name: (indexed?.name || metadata.name || '').slice(0, 100),
        version: (indexed?.version || metadata.version || '').slice(0, 80),
        description: (indexed?.description || metadata.description || '').slice(0, 300),
        loader: metadata.loader || 'unknown',
        projectId: indexed?.projectId || '',
        iconUrl: indexed?.iconUrl || '',
        source: indexed?.source || metadata.source || 'Manuel'
      },
      cached: false
    };
    discovered.push(record);
  }

  // New/manual JARs are identified by SHA-1 using Modrinth's public hash lookup.
  // Only cache misses are queried and at most two requests are active at once.
  let cursor = 0;
  async function hashWorker() {
    while (cursor < discovered.length) {
      const item = discovered[cursor++];
      if (item.cached || item.metadata.projectId) continue;
      try {
        const sha1 = item.metadata.sha1 || await sha1File(item.full);
        item.metadata.sha1 = sha1;
        const match = await matchModrinthVersionByHash(sha1);
        if (match) item.metadata = { ...item.metadata, ...match, loader: item.metadata.loader || 'unknown' };
        item.lastHashLookupAt = Date.now();
      } catch (error) {
        item.lastHashLookupAt = Date.now();
        log(`[MODS] JAR parmak izi/eşleştirme kontrolü başarısız (${item.file}): ${error.message}`);
      }
    }
  }
  await Promise.all([hashWorker(), hashWorker()]);

  const result = discovered.map(item => {
    const enabled = !/\.jar\.disabled$/i.test(item.file);
    const rawBase = item.file.replace(/\.jar(?:\.disabled)?$/i, '');
    const metadata = item.metadata || {};
    const name = String(metadata.name || metadata.modId || rawBase).slice(0, 100);
    const version = String(metadata.version || 'Bilinmiyor').slice(0, 80);
    const info = {
      file: item.file,
      name,
      modId: String(metadata.modId || '').slice(0, 100),
      version,
      description: String(metadata.description || (metadata.modId ? `${metadata.modId} · Yerel mod dosyası` : 'Yerel mod dosyası')).slice(0, 300),
      loader: String(metadata.loader || 'unknown'),
      source: String(metadata.source || 'Manuel'),
      sizeMb: `${(item.stat.size / (1024 * 1024)).toFixed(1)} MB`,
      enabled,
      projectId: String(metadata.projectId || ''),
      iconUrl: String(metadata.iconUrl || ''),
      sha1: String(metadata.sha1 || '')
    };
    const previousCache = metadataCache[item.file.toLowerCase()] || {};
    metadataCache[item.file.toLowerCase()] = {
      size: item.stat.size,
      mtimeMs: Math.floor(item.stat.mtimeMs),
      metadata: {
        name: info.name, modId: info.modId, version: info.version,
        description: info.description, loader: info.loader, source: info.source,
        projectId: info.projectId, iconUrl: info.iconUrl, sha1: info.sha1
      },
      lastHashLookupAt: item.lastHashLookupAt || previousCache.lastHashLookupAt || 0,
      cachedAt: new Date().toISOString()
    };
    return info;
  }).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  writeModMetadataCache(modsDir, metadataCache);
  return result;
}

ipcMain.handle('mods-check-updates', async (_event, versionId, loader) => {
  try { return await checkInstalledModrinthUpdates(versionId, loader); }
  catch (error) { log(`[MODS-UPDATE] Güncelleme kontrolü başarısız: ${error.message}`); return { ok: false, updates: [], error: error.message }; }
});
ipcMain.handle('mods-update-project', async (_event, projectId, versionId, loader, taskId) => {
  const safeTaskId = String(taskId || '').slice(0, 100);
  const onProgress = payload => sendToRenderer('modrinth-install-progress', { ...payload, taskId: safeTaskId });
  try { return await updateInstalledModrinthProject(projectId, versionId, loader, { taskId: safeTaskId, onProgress }); }
  catch (error) { log(`[MODS-UPDATE] ${String(projectId || '')} güncellenemedi: ${error.message}`); return { ok: false, error: error.message }; }
});
ipcMain.handle('mods-update-all', async (_event, versionId, loader) => {
  try { return await updateAllInstalledModrinthProjects(versionId, loader); }
  catch (error) { log(`[MODS-UPDATE] Toplu güncelleme başarısız: ${error.message}`); return { ok: false, error: error.message, updated: [], failed: [] }; }
});
ipcMain.handle('mods-list-backups', async (_event, versionId, loader) => {
  try { return { ok: true, backups: listModrinthModBackups(versionId, loader) }; }
  catch (error) { log(`[MODS-UPDATE] Yedek listesi alınamadı: ${error.message}`); return { ok: false, backups: [], error: error.message }; }
});
ipcMain.handle('mods-rollback-backup', async (_event, backupId, versionId, loader) => {
  try { return await rollbackModrinthModBackup(backupId, versionId, loader); }
  catch (error) { log(`[MODS-ROLLBACK] Yedek geri yüklenemedi: ${error.message}`); return { ok: false, error: error.message }; }
});
ipcMain.handle('modrinth-content-install', async (_event, projectId, gameVersion, contentType, profileVersionId, profileLoader, taskId) => {
  const safeTaskId = String(taskId || '').slice(0, 100);
  const onProgress = payload => sendToRenderer('modrinth-install-progress', { ...payload, taskId: safeTaskId });
  try { return await modrinthInstallContentProject(projectId, gameVersion, contentType, profileVersionId, profileLoader, { taskId: safeTaskId, onProgress }); }
  catch (error) { log(`[MODRINTH-CONTENT] ${String(contentType || '')} kurulamadı: ${error.message}`); return { ok: false, error: error.message }; }
});
ipcMain.handle('modrinth-content-installed', (_event, contentType, profileVersionId, profileLoader) => {
  try { return listInstalledModrinthContent(contentType, profileVersionId, profileLoader); }
  catch (error) { log(`[MODRINTH-CONTENT] Kurulu içerik listelenemedi: ${error.message}`); return []; }
});
ipcMain.handle('modrinth-content-remove', (_event, projectId, contentType, profileVersionId, profileLoader) => {
  try { return removeInstalledModrinthContent(projectId, contentType, profileVersionId, profileLoader); }
  catch (error) { log(`[MODRINTH-CONTENT] İçerik kaldırılamadı: ${error.message}`); return { ok: false, error: error.message }; }
});

ipcMain.handle('refresh-installed-mod-icons', async (_event, versionId, loader) => {
  try { return await refreshInstalledModrinthIconMetadata(getModsDir(versionId, loader)); }
  catch (error) { log(`[MODRINTH] Mod görsel metadata yenilenemedi: ${error.message}`); return { ok: false, updated: 0, error: error.message }; }
});

ipcMain.handle('list-installed-modrinth-projects', (_event, versionId, loader) => {
  try { return listInstalledModrinthProjectIds(getModsDir(versionId, loader)); }
  catch (error) { log(`[MODRINTH] Kurulu proje kimlikleri okunamadı: ${error.message}`); return []; }
});

ipcMain.handle('list-mods', async (_event, versionId, loader) => {
  try {
    const profile = getModsProfile(versionId, loader);
    const mods = await listInstalledMods(profile.modsDir);
    log(`[MODS] Profil=${profile.profileId}; ${mods.length} mod listelendi; ikon/proje metadata önbelleği güncel.`);
    return mods;
  } catch (error) {
    log(`[MODS] Mod profili okunamadı: ${error.stack || error.message}`);
    return [];
  }
});

ipcMain.handle('import-mod-files', async (_event, selections, versionId, loader) => {
  try {
    const profile = getModsProfile(versionId, loader);
    const result = await importManualJars({
      files: Array.isArray(selections) ? selections : [],
      modsDir: profile.modsDir,
      loader: profile.loader,
      inspectJar: getModJarMetadata,
      sha1File
    });
    if (result.added && result.added.length) {
      log(`[MODS] ${result.added.length} manuel JAR seçili profile aktarıldı (${profile.profileId}).`);
    }
    if (result.errors && result.errors.length) {
      log(`[MODS] Manuel JAR içe aktarma ${result.errors.length} dosyada hata verdi: ${result.errors.map(x => `${x.name}: ${x.error}`).join(' | ')}`);
    }
    return result;
  } catch (error) {
    log(`[MODS] Manuel JAR içe aktarma hatası: ${error.stack || error.message}`);
    return { ok: false, error: error.message || 'Mod dosyaları eklenemedi.', added: [], duplicates: [], errors: [] };
  }
});

ipcMain.handle('set-mod-enabled', (_event, fileName, enable, versionId, loader) => {
  try {
    const modsDir = getModsDir(versionId, loader);
    const safe = String(fileName || '');
    if (path.basename(safe) !== safe || !/^.+\.jar(?:\.disabled)?$/i.test(safe)) return { ok: false, error: 'Geçersiz mod dosyası adı.' };
    const enabledPath = path.join(modsDir, safe.replace(/\.jar(?:\.disabled)?$/i, '.jar'));
    const disabledPath = `${enabledPath}.disabled`;
    const src = enable ? disabledPath : enabledPath;
    const dst = enable ? enabledPath : disabledPath;
    if (!fs.existsSync(src)) return { ok: false, error: 'Mod dosyası bulunamadı.' };
    if (fs.existsSync(dst)) return { ok: false, error: 'Hedef dosya zaten var.' };
    fs.renameSync(src, dst);
    log(`[MODS] Profil mod ${enable ? 'açıldı' : 'kapatıldı'}: ${path.basename(dst)} (${versionId || 'legacy'})`);
    return { ok: true, file: path.basename(dst) };
  } catch (error) {
    log(`[MODS] Mod aç/kapat hatası: ${error.message}`);
    return { ok: false, error: error.message };
  }
});

ipcMain.handle('remove-mod', (_event, fileName, versionId, loader) => {
  try {
    const modsDir = getModsDir(versionId, loader);
    const safe = String(fileName || '');
    if (path.basename(safe) !== safe || !/^.+\.jar(?:\.disabled)?$/i.test(safe)) return { ok: false, error: 'Geçersiz mod dosyası adı.' };
    const index = readModrinthInstallIndex(modsDir);
    const rootEntry = Object.entries(index).find(([, entry]) => String(entry?.rootFile || '').toLowerCase() === safe.replace(/\.disabled$/i, '').toLowerCase());
    const removeFiles = new Set([safe.replace(/\.disabled$/i, '')]);
    if (rootEntry) {
      const [projectId, entry] = rootEntry;
      const ownedFiles = Array.isArray(entry.files) ? entry.files.map(value => path.basename(String(value))) : [path.basename(String(entry.rootFile || ''))];
      for (const candidate of ownedFiles) {
        const referencedElsewhere = Object.entries(index).some(([otherId, other]) => otherId !== projectId && Array.isArray(other?.files) && other.files.some(value => path.basename(String(value)).toLowerCase() === candidate.toLowerCase()));
        if (!referencedElsewhere) removeFiles.add(candidate);
      }
      delete index[projectId];
      writeModrinthInstallIndex(index, modsDir);
    }
    let removed = 0;
    for (const candidate of removeFiles) {
      for (const actual of [candidate, `${candidate}.disabled`]) {
        const full = path.resolve(modsDir, actual);
        if (path.dirname(full) !== path.resolve(modsDir) || !fs.existsSync(full)) continue;
        const stat = fs.lstatSync(full);
        if (!stat.isFile()) continue;
        fs.unlinkSync(full); removed++;
      }
    }
    const metadataCache = readModMetadataCache(modsDir);
    for (const candidate of removeFiles) { delete metadataCache[candidate.toLowerCase()]; delete metadataCache[`${candidate}.disabled`.toLowerCase()]; }
    writeModMetadataCache(modsDir, metadataCache);
    return { ok: true, removedFiles: removed };
  } catch (error) {
    log(`[MODS] Mod kaldırma hatası: ${error.message}`);
    return { ok: false, error: error.message };
  }
});

// ── Lamanor tarafından yönetilen Vercel görünüm kataloğu ─────────────────────
let skinCatalogMemoryCache = null;
const SKIN_CATALOG_CACHE_FILE = path.join(P.CACHE_DIR, "skin-catalog-cache-v1.json");
function getSkinCatalogBaseUrl() {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, "src", "remote-config.json"), "utf8"));
    const candidate = String(process.env.LAMANOR_SKIN_CATALOG_URL || cfg.skinCatalogBaseUrl || "").trim();
    return normalizeSkinCatalogBaseUrl(candidate);
  } catch (error) {
    throw new Error(error.message || "Lamanor Vercel katalog adresi yapılandırılmamış.");
  }
}
function readSkinCatalogDiskCache() {
  try {
    const raw = JSON.parse(fs.readFileSync(SKIN_CATALOG_CACHE_FILE, "utf8"));
    const catalog = validateSkinCatalog(raw.catalog);
    return { fetchedAt: Number(raw.fetchedAt) || 0, catalog };
  } catch (_) { return null; }
}
function writeSkinCatalogDiskCache(catalog) {
  const tmp = `${SKIN_CATALOG_CACHE_FILE}.${process.pid}.${Date.now()}.part`;
  try {
    fs.mkdirSync(path.dirname(SKIN_CATALOG_CACHE_FILE), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify({ fetchedAt: Date.now(), catalog }, null, 2), { flag: "wx" });
    atomicReplaceFile(tmp, SKIN_CATALOG_CACHE_FILE);
  } catch (error) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) {}
    log(`[SKIN-CATALOG] Yerel katalog önbelleği yazılamadı: ${error.message}`);
  }
}
async function loadLamanorSkinCatalog(force = false) {
  const now = Date.now();
  if (!force && skinCatalogMemoryCache && now - skinCatalogMemoryCache.fetchedAt < 5 * 60 * 1000) {
    return { catalog: skinCatalogMemoryCache.catalog, stale: false, baseUrl: getSkinCatalogBaseUrl() };
  }
  const disk = readSkinCatalogDiskCache();
  if (!force && !skinCatalogMemoryCache && disk && now - disk.fetchedAt < 5 * 60 * 1000) {
    skinCatalogMemoryCache = disk;
    return { catalog: disk.catalog, stale: false, baseUrl: getSkinCatalogBaseUrl() };
  }
  const baseUrl = getSkinCatalogBaseUrl();
  try {
    const response = await requestBuffer(`${baseUrl}/skins/catalog.json`, 20000, MAX_CATALOG_BYTES);
    if (!response || response.length > MAX_CATALOG_BYTES) throw new Error("Katalog JSON 2 MB sınırını aşıyor.");
    const payload = JSON.parse(response.toString("utf8"));
    const catalog = validateSkinCatalog(payload);
    skinCatalogMemoryCache = { fetchedAt: now, catalog };
    writeSkinCatalogDiskCache(catalog);
    log(`[SKIN-CATALOG] Lamanor Vercel kataloğu yüklendi: ${catalog.skins.length} skin, revision=${catalog.revision}`);
    return { catalog, stale: false, baseUrl };
  } catch (error) {
    const fallback = skinCatalogMemoryCache || disk;
    if (fallback && now - fallback.fetchedAt < 90 * 24 * 60 * 60 * 1000) {
      skinCatalogMemoryCache = fallback;
      log(`[SKIN-CATALOG] Uzak katalog erişilemedi; son doğrulanmış yerel kopya kullanılıyor: ${error.message}`);
      return { catalog: fallback.catalog, stale: true, baseUrl };
    }
    throw error;
  }
}
async function searchRemoteSkins(query, page, sort, arms, category) {
  const loaded = await loadLamanorSkinCatalog(false);
  const result = filterSkinCatalog(loaded.catalog, query, page, sort, arms, category);
  const skins = result.skins.map(item => ({
    id: item.id,
    name: item.name,
    by: item.by,
    author: item.by,
    category: item.category,
    arms: item.model,
    model: item.model,
    width: 64,
    height: 64,
    picture: `${loaded.baseUrl}/${item.thumbPath}`,
    png: `${loaded.baseUrl}/${item.rawPath}`,
    sha256: item.sha256,
    license: item.license,
    sourceUrl: item.sourceUrl
  }));
  log(`[SKIN-CATALOG] Vercel q=${JSON.stringify(String(query || "").slice(0, 100))} page=${result.page}/${result.pages} results=${skins.length} total=${result.total} stale=${loaded.stale}`);
  return { ok: true, total: result.total, page: result.page, pages: result.pages, next: result.next, skins, categories: loaded.catalog.categories, stale: loaded.stale, credit: { text: "Lamanor Skin Catalog", url: loaded.baseUrl } };
}
async function downloadRemoteSkin(id, model) {
  const safeId = String(id || "").toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{2,63}$/.test(safeId)) throw new Error("Geçersiz katalog görünüm kimliği.");
  const loaded = await loadLamanorSkinCatalog(false);
  const item = loaded.catalog.skins.find(skin => skin.id === safeId);
  if (!item) throw new Error("Bu görünüm güncel katalogda bulunamadı. Kataloğu yenileyip tekrar dene.");
  const url = `${loaded.baseUrl}/${item.rawPath}`;
  const buf = await requestBuffer(url, 30000, 512 * 1024);
  if (!isMinecraftSkinPng(buf)) throw new Error("Katalogdan gelen dosya geçerli 64×64 Minecraft PNG değil.");
  const actualSha = sha256Hex(buf);
  if (actualSha !== item.sha256) throw new Error("Katalog skin SHA-256 doğrulaması başarısız; dosya kaydedilmedi.");
  return {
    ok: true,
    name: `Lamanor_${safeId}`,
    model: model === "slim" ? "slim" : item.model,
    base64: buf.toString("base64"),
    sha256: actualSha,
    bytes: buf.length,
    license: item.license,
    sourceUrl: item.sourceUrl
  };
}

async function lookupMinecraftSkinByUsername(username, force = false, source = 'mojang') {
  return publicSkinService.lookup(username, { force: Boolean(force), source });
}

ipcMain.handle('lamanor-skin-network-status', async () => {
  try { return await lamanorSkinNetwork.status(); }
  catch (error) { return { ok: false, configured: Boolean(getLamanorSkinNetworkApiUrl()), connected: false, error: error.message }; }
});
ipcMain.handle('lamanor-skin-network-signup', async (_event, email, password, displayName) => {
  try { return await lamanorSkinNetwork.signup(email, password, displayName); }
  catch (error) { log(`[LAMANOR-ACCOUNT] Kayıt başarısız: ${error.message}`); return { ok: false, error: error.message }; }
});
ipcMain.handle('lamanor-skin-network-resend', async (_event, email) => {
  try { return await lamanorSkinNetwork.resendSignupConfirmation(email); }
  catch (error) { log(`[LAMANOR-ACCOUNT] Doğrulama e-postası yeniden gönderilemedi: ${error.message}`); return { ok: false, error: error.message }; }
});
ipcMain.handle('lamanor-skin-network-login', async (_event, email, password) => {
  try { return await lamanorSkinNetwork.login(email, password); }
  catch (error) { log(`[LAMANOR-ACCOUNT] Giriş başarısız: ${error.message}`); return { ok: false, error: error.message }; }
});
ipcMain.handle('lamanor-skin-network-logout', async () => {
  try { return await lamanorSkinNetwork.logout(); }
  catch (error) { return { ok: false, error: error.message }; }
});
ipcMain.handle('lamanor-skin-network-link-minecraft', async () => {
  try {
    const accountStatus = await lamanorSkinNetwork.status();
    if (!accountStatus.connected) throw new Error('Önce Lamanor hesabına giriş yap.');
    let minecraftStatus = minecraftAccount.status();
    if (!minecraftStatus.connected) {
      const loginResult = await minecraftAccount.login();
      if (!loginResult || loginResult.ok !== true) throw new Error(loginResult && loginResult.error || 'Minecraft hesabı bağlanamadı.');
    }
    const session = await minecraftAccount.refreshMinecraftSession();
    const profile = session && session.profile;
    const result = await lamanorSkinNetwork.bindMinecraft(session.accessToken);
    // Binding is only identity verification. Keep the user's current game login
    // preference until they actually publish a skin; publishing changes the
    // official Minecraft profile and then selects this same Microsoft UUID.
    log(`[LAMANOR-ACCOUNT] Minecraft Java hesabı Lamanor hesabına doğrulanarak bağlandı: ${profile?.name || 'unknown'} (${profile?.id || 'unknown'}). Oyun giriş tercihi değiştirilmedi; token loglanmadı.`);
    return { ...result, ok: true, gameAuthMode: getSelectedAuthMode() };
  } catch (error) {
    log(`[LAMANOR-ACCOUNT] Minecraft hesap bağlama başarısız: ${error.message}`);
    return { ok: false, error: error.message };
  }
});
ipcMain.handle('lamanor-skin-network-publish', async (_event, payload = {}) => {
  try {
    const accountStatus = await lamanorSkinNetwork.status();
    if (!accountStatus.connected) throw new Error('Önce Lamanor hesabına giriş yap.');
    const minecraftStatus = minecraftAccount.status();
    if (!minecraftStatus.connected) {
      const loginResult = await minecraftAccount.login();
      if (!loginResult || loginResult.ok !== true) throw new Error(loginResult && loginResult.error || 'Minecraft hesabına giriş yapılamadı.');
    }
    const session = await minecraftAccount.refreshMinecraftSession();
    const linked = await lamanorSkinNetwork.bindMinecraft(session.accessToken);
    const buffer = decodeBase64Png(payload.base64, 100);
    if (!buffer || !isMinecraftSkinPng(buffer)) throw new Error('Lamanor Skin Network için geçerli 64×64 PNG gerekli.');
    if (buffer.length > 512 * 1024) throw new Error('Skin PNG dosyası 512 KB sınırını aşıyor.');
    const model = payload.model === 'slim' ? 'slim' : 'classic';
    const username = String(session.profile?.name || linked.minecraftAccount?.username || '').trim();
    const uuid = String(session.profile?.id || linked.minecraftAccount?.uuid || '').trim();
    if (!username || !uuid) throw new Error('Doğrulanmış Minecraft Java kimliği bulunamadı.');
    // First update and verify the user's authoritative Minecraft Java skin.
    // The backend then reads the corresponding Mojang Session Server property
    // (unsigned=false) and stores the original signed value/signature. This
    // avoids a separate MineSkin signing account or external API key.
    const applied = await minecraftAccount.applySkin(buffer, model, String(payload.name || 'Lamanor Görünümü'));
    // The official profile now contains the selected skin. Use the exact same
    // verified Microsoft UUID for the next game session and Paper bridge lookup.
    setSelectedAuthMode('microsoft');
    const expectedTextureUrl = String(applied.activeSkin?.url || '').trim();
    if (!/^https:\/\/textures\.minecraft\.net\/texture\/[a-f0-9]{32,64}$/i.test(expectedTextureUrl)) {
      throw new Error('Minecraft hesabına yüklenen aktif skin için geçerli texture URL alınamadı. Skin merkezi ağa yayınlanmadı.');
    }
    const result = await lamanorSkinNetwork.publishSkin({
      minecraftUuid: uuid,
      username,
      name: String(payload.name || 'Lamanor Görünümü'),
      model,
      expectedTextureUrl,
      minecraftAccessToken: session.accessToken,
      base64: buffer.toString('base64')
    });
    const officialAccount = { ok: true, username: applied.account?.username || username, uuid: applied.account?.uuid || uuid };
    log(`[LAMANOR-SKIN] Minecraft profili güncellendi ve merkezi skin imza beklemesine alındı: uuid=${uuid}; username=${username}; sha256=${result.sha256 || 'pending'}; state=${result.status}.`);
    return { ...result, ok: true, minecraftAccount: { uuid, username }, officialAccount };
  } catch (error) {
    log(`[LAMANOR-SKIN] Skin yayınlama başarısız: ${error.message}`);
    return { ok: false, error: error.message };
  }
});
ipcMain.handle('lamanor-skin-network-job-status', async (_event, skinId) => {
  try { return await lamanorSkinNetwork.getSkinStatus(skinId); }
  catch (error) { return { ok: false, error: error.message }; }
});

ipcMain.handle('minecraft-account-status', () => {
  try { return { ...minecraftAccount.status(), activeAuthMode: getSelectedAuthMode() }; }
  catch (error) { return { ok: false, connected: false, error: error.message }; }
});
ipcMain.handle('minecraft-account-profile', async () => {
  try { return await minecraftAccount.getProfile(); }
  catch (error) { return { ok: false, error: error.message }; }
});
ipcMain.handle('minecraft-account-login', async () => {
  try {
    const result = await minecraftAccount.login();
    if (result && result.ok) setSelectedAuthMode('microsoft');
    return result;
  } catch (error) { log(`[MS-ACCOUNT] Giriş başarısız: ${error.message}`); return { ok: false, code: error.code || '', error: error.message }; }
});
ipcMain.handle('minecraft-account-logout', () => {
  try {
    const result = minecraftAccount.logout();
    if (getSelectedAuthMode() === 'microsoft') {
      const alternative = yggdrasilAccounts.status();
      authSelection.write(alternative.active ? 'yggdrasil' : 'offline');
    }
    return result;
  } catch (error) { return { ok: false, error: error.message }; }
});
ipcMain.handle('minecraft-account-apply-skin', async (_event, skinName, model, base64) => {
  try {
    if (!minecraftAccount.status().connected) throw new Error('Resmî Minecraft skin uygulaması için önce Microsoft hesabını bağla. Oyun giriş türü seçimini değiştirmek gerekmez.');
    const buffer = decodeBase64Png(base64, 100);
    if (!buffer || !isMinecraftSkinPng(buffer)) throw new Error('Minecraft için geçerli 64×64 PNG gerekli.');
    const normalizedModel = model === 'slim' ? 'slim' : 'classic';
    const normalizedName = String(skinName || 'Lamanor Görünümü').slice(0, 80);
    const normalizedSafeName = safeSkinName(normalizedName);
    const skinPath = skinFilePath(normalizedSafeName);

    // The remote account upload is authoritative; do not switch to a local-only
    // mode and do not create the local selection record until the service verifies it.
    const result = await minecraftAccount.applySkin(buffer, normalizedModel, normalizedName);
    const skinHash = crypto.createHash('sha256').update(buffer).digest('hex');
    let activeSelectionPersisted = false;
    let persistenceWarning = '';
    try {
      fs.mkdirSync(path.dirname(skinPath), { recursive: true });
      const persisted = fs.existsSync(skinPath) ? fs.readFileSync(skinPath) : null;
      if (!persisted || crypto.createHash('sha256').update(persisted).digest('hex') !== skinHash) {
        const skinTmp = `${skinPath}.${process.pid}.${Date.now()}.account.part`;
        fs.writeFileSync(skinTmp, buffer, { flag: 'wx' });
        atomicReplaceFile(skinTmp, skinPath);
      }
      const meta = readSkinMeta();
      meta[path.basename(skinPath).replace(/\.png$/i, '')] = { model: normalizedModel };
      writeSkinMeta(meta);
      const activeRecord = {
        name: normalizedName,
        model: normalizedModel,
        base64: buffer.toString('base64'),
        base64_slim: normalizedModel === 'slim' ? buffer.toString('base64') : '',
        sha256: skinHash,
        bytes: buffer.length,
        username: String(result.account?.username || ''),
        uuid: String(result.account?.uuid || ''),
        engine: 'MicrosoftAccountSkin',
        officialSkinId: String(result.skinId || result.activeSkin?.id || ''),
        officialTextureUrl: String(result.activeSkin?.url || ''),
        scope: 'official-minecraft-java-profile',
        updatedAt: new Date().toISOString()
      };
      skinProfileStore.save({ providerId: 'microsoft', uuid: activeRecord.uuid, username: activeRecord.username }, {
        ...activeRecord,
        base64: activeRecord.base64,
        base64Slim: activeRecord.base64_slim,
        versionId: '',
        engine: 'MicrosoftAccountSkin',
        scope: 'official-minecraft-java-profile'
      });
      // PATCH38: account skin is stored only under provider + UUID. Never write
      // a global active_skin.json that could be consumed by another player.
      activeSelectionPersisted = true;
    } catch (persistError) {
      persistenceWarning = `Minecraft hesabındaki skin yüklendi ancak Lamanor yerel seçim kaydı yazılamadı: ${persistError.message}`;
      log(`[MS-ACCOUNT] ${persistenceWarning}`);
      // No global skin file is written or removed. Each account has its own UUID key.
    }
    log(`[MS-ACCOUNT] Hesap skin güncellendi: ${normalizedName} / ${result.account?.username || 'account'} / ${result.skinId || 'verified'}`);
    return {
      ...result,
      activeSelection: { name: normalizedName, engine: 'MicrosoftAccountSkin', sha256: skinHash },
      activeSelectionPersisted,
      ...(persistenceWarning ? { persistenceWarning } : {})
    };
  } catch (error) {
    log(`[MS-ACCOUNT] Skin yükleme başarısız: ${error.message}`);
    return { ok: false, error: error.message || 'Minecraft hesabına skin yüklenemedi.' };
  }
});
ipcMain.handle('auth-selection-status', () => ({ ok: true, mode: getSelectedAuthMode(), microsoft: minecraftAccount.status(), yggdrasil: yggdrasilAccounts.status() }));
ipcMain.handle('auth-selection-set', (_event, mode) => {
  try { return setSelectedAuthMode(mode); }
  catch (error) { return { ok: false, error: error.message }; }
});
ipcMain.handle('yggdrasil-providers', () => ({ ok: true, providers: yggdrasilAccounts.providers() }));
ipcMain.handle('yggdrasil-verify-provider', async (_event, providerId) => {
  try { return await yggdrasilAccounts.verifyProvider(providerId); }
  catch (error) { return { ok: false, error: error.message }; }
});
ipcMain.handle('yggdrasil-status', () => yggdrasilAccounts.status());
ipcMain.handle('yggdrasil-login', async (_event, providerId, username, password, otp) => {
  try {
    const result = await yggdrasilAccounts.authenticate(providerId, username, password, otp);
    if (result && result.ok && !result.needsProfileSelection) setSelectedAuthMode('yggdrasil');
    return result;
  } catch (error) { log(`[YGGDRASIL] Giriş başarısız (${String(providerId || '').slice(0, 24)}). Ayrıntı kullanıcı arayüzünde gösterildi; gizli bilgiler loglanmadı.`); return { ok: false, error: error.message }; }
});
ipcMain.handle('yggdrasil-select-profile', async (_event, loginId, profileId) => {
  try {
    const result = await yggdrasilAccounts.selectProfile(loginId, profileId);
    if (result && result.ok) setSelectedAuthMode('yggdrasil');
    return result;
  } catch (error) { return { ok: false, error: error.message }; }
});
ipcMain.handle('yggdrasil-set-active', async (_event, providerId) => {
  try {
    const result = await yggdrasilAccounts.setActive(providerId);
    setSelectedAuthMode('yggdrasil');
    return result;
  } catch (error) { return { ok: false, error: error.message }; }
});
ipcMain.handle('yggdrasil-logout', async (_event, providerId) => {
  try {
    const result = await yggdrasilAccounts.logout(providerId);
    if (getSelectedAuthMode() === 'yggdrasil' && !yggdrasilAccounts.status().active) {
      const ms = minecraftAccount.status();
      authSelection.write(ms.connected && ms.configured ? 'microsoft' : 'offline');
    }
    return result;
  } catch (error) { return { ok: false, error: error.message }; }
});

ipcMain.handle("list-skins", async () => {
  try {
    seedDefaultSkins();
    return listSkins();
  } catch (e) { return []; }
});
ipcMain.handle('skin-lookup-username', async (_event, username, force, source = 'mojang') => {
  try { return await lookupMinecraftSkinByUsername(username, force, source); }
  catch (error) { log(`[SKIN-USERNAME] ${String(username || '').slice(0, 16)} sorgusu başarısız: ${error.message}`); return { ok: false, error: error.message }; }
});
ipcMain.handle("skin-catalog-search", async (_, query, page, sort, arms, category) => { try { return await searchRemoteSkins(query, page, sort, arms, category); } catch (e) { log(`[SKIN-CATALOG] arama hatası: ${e.message}`); return { ok: false, error: e.message }; } });
ipcMain.handle("skin-catalog-download", async (_, id, model) => { try { return await downloadRemoteSkin(id, model); } catch (e) { log(`[SKIN-CATALOG] indirme hatası: ${e.message}`); return { ok: false, error: e.message }; } });
ipcMain.handle("save-skin", (_, name, model, base64) => {
  try {
    const saved = saveSkinFile(name, model, base64);
    if (!saved) return { ok: false, error: "Görünüm PNG dosyası doğrulanamadı. 64×64 PNG ve en fazla 5 MB dosya kullanın." };
    return { ok: true, name: safeSkinName(name), model: model === "slim" ? "slim" : "classic" };
  } catch (error) {
    log(`[SKIN] Görünüm kaydedilemedi (${String(name || "")}); ${error.stack || error.message}`);
    return { ok: false, error: error.message || "Görünüm diske kaydedilemedi." };
  }
});
ipcMain.handle("delete-skin", (_, name) => {
  try { return deleteSkinFile(name); } catch (e) { return false; }
});
ipcMain.handle("skin-data", (_, name) => {
  try { return skinDataBase64(name); } catch (e) { return null; }
});
ipcMain.handle("skin-inspect", (_, name) => inspectSkinFile(name));
ipcMain.handle("download-skin-url", async (_, url, name) => {
  try { return await downloadSkinFromUrl(url, name); } catch (e) { return false; }
});
ipcMain.handle("apply-skin", (_, skinName) => { try { return applySkin(skinName); } catch (e) { return false; } });

// Skin'i seçili profilin CustomSkinLoader LocalSkin sağlayıcısına uygula.
// Bu yerel istemci görünümüdür; Microsoft/Mojang çevrimiçi profilini değiştirmez.
function ensureSafeProfileDirectories(rootDirectory, segments) {
  const root = path.resolve(String(rootDirectory || ''));
  if (!root || root === path.parse(root).root) throw new Error('Minecraft profil klasörü geçersiz.');
  let current = root;
  const rootStat = fs.lstatSync(root);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw new Error('Minecraft profil klasörü güvenli bir normal klasör değil.');
  const realRoot = fs.realpathSync(root);
  for (const segment of segments) {
    if (!/^[A-Za-z0-9_. -]{1,80}$/.test(String(segment || '')) || segment === '.' || segment === '..') throw new Error('Skin klasör yolu geçersiz.');
    current = path.resolve(current, segment);
    const rel = path.relative(realRoot, current);
    if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error('Skin klasörü seçili Minecraft profilinin dışına çıkıyor.');
    try {
      const stat = fs.lstatSync(current);
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error(`Skin hedefi güvenli bir klasör değil: ${segment}`);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      fs.mkdirSync(current, { recursive: false });
    }
    const realCurrent = fs.realpathSync(current);
    const realRel = path.relative(realRoot, realCurrent);
    if (!realRel || realRel === '..' || realRel.startsWith(`..${path.sep}`) || path.isAbsolute(realRel)) throw new Error('Skin klasörü gerçek dosya sisteminde profil sınırının dışına çıkıyor.');
  }
  return current;
}

function findCustomSkinLoader(modsDir) {
  let files = [];
  try { files = fs.readdirSync(modsDir).filter(name => /\.jar(?:\.disabled)?$/i.test(name)); } catch (_) {}
  for (const file of files) {
    const full = path.join(modsDir, file);
    try {
      const stat = fs.lstatSync(full);
      if (!stat.isFile() || stat.isSymbolicLink()) continue;
      const meta = getModJarMetadata(full);
      if (/customskinloader/i.test([file, meta.name, meta.modId].join(' '))) {
        return { file, path: full, enabled: /\.jar$/i.test(file), metadata: meta };
      }
    } catch (_) {}
  }
  return null;
}

/**
 * Ensure the official CustomSkinLoader client mod exists in the selected
 * mod-loader profile. This is intentionally automatic: users should not have
 * to discover/install a technical dependency themselves. Vanilla is rejected
 * explicitly because it cannot load a client mod without changing the
 * selected game distribution or using an authenticated account skin.
 */
async function ensureCustomSkinLoaderForProfile(profile, minecraftVersion) {
  if (!profile || !profile.modsDir || !profile.instanceDir) throw new Error('Görünüm profili bulunamadı.');
  const capability = getSkinRuntimeCapability(profile.loader);
  if (!capability.supported) {
    throw new Error("Bu Vanilla profilde yerel PNG görünümü mod olmadan uygulanamaz. Lamanor mevcut oyun sürümünü veya yükleyiciyi izinsiz değiştirmez. Mod kurmadan skin kullanmak için Microsoft Minecraft Java hesabını bağlayıp resmî hesap skinini kullan.");
  }
  const existing = findCustomSkinLoader(profile.modsDir);
  if (existing) {
    if (!existing.enabled) {
      const enabledPath = existing.path.replace(/\.disabled$/i, '');
      if (fs.existsSync(enabledPath)) throw new Error('CustomSkinLoader kapalı dosyası etkin dosyayla çakışıyor; güvenli biçimde otomatik açılamadı.');
      fs.renameSync(existing.path, enabledPath);
      return { installed: false, enabled: true, mod: { ...existing, file: path.basename(enabledPath), path: enabledPath, enabled: true } };
    }
    return { installed: false, enabled: true, mod: existing };
  }

  // Resmî Modrinth projesini slug ile çözüyoruz; sabit proje kimliği kod içine
  // gömülmez. Modrinth sürüm/loader uyumluluğu, bağımlılık grafiği, hash ve JAR
  // kontrolleri ortak kurulum motorundan geçer. Profilin loader'ı değiştirilmez.
  const gameVersion = extractMinecraftGameVersion(minecraftVersion, profile.loader) || String(minecraftVersion || '').trim();
  if (!/^\d+\.\d+(?:\.\d+)?$/.test(gameVersion)) throw new Error('CustomSkinLoader kurulumu için Minecraft sürümü belirlenemedi.');
  let project;
  try { project = await requestJson('https://api.modrinth.com/v2/project/CustomSkinLoader', 20000); }
  catch (error) { throw new Error(`CustomSkinLoader Modrinth projesi alınamadı: ${error.message}`); }
  if (!project || project.project_type !== 'mod' || !/customskinloader/i.test(String(project.slug || ''))) {
    throw new Error('Modrinth CustomSkinLoader projesi doğrulanamadı; güvenlik için mod kurulmadı.');
  }
  await modrinthInstallProject(String(project.id || ''), gameVersion, capability.loader, profile.modsDir, project.icon_url || '');
  const installed = findCustomSkinLoader(profile.modsDir);
  if (!installed || !installed.enabled) throw new Error('CustomSkinLoader indirilip doğrulandı ancak hedef profile etkin JAR olarak kaydedilemedi.');
  log(`[SKIN-RUNTIME] CustomSkinLoader otomatik kuruldu: ${profile.profileId || profile.instanceDir} (${gameVersion}/${capability.loader})`);
  return { installed: true, enabled: true, mod: installed };
}

function writeLocalSkinForProfile(profile, username, skinBuffer, model = "classic", primaryProvider = "mojang") {
  if (!profile || !profile.instanceDir || !isSafeMinecraftUsername(username)) throw new Error('Seçili Minecraft profili veya oyuncu adı geçersiz.');
  const paths = getLocalSkinPaths(profile.instanceDir, username);
  ensureSafeProfileDirectories(profile.instanceDir, ['CustomSkinLoader', 'LocalSkin', 'skins']);
  ensureSafeProfileDirectories(profile.instanceDir, ['CustomSkinLoader', 'LocalSkin', 'capes']);
  ensureSafeProfileDirectories(profile.instanceDir, ['CustomSkinLoader', 'LocalSkin', 'elytras']);
  const configDir = ensureSafeProfileDirectories(profile.instanceDir, ['CustomSkinLoader']);
  let existing = {};
  if (fs.existsSync(paths.configPath)) {
    try {
      existing = JSON.parse(fs.readFileSync(paths.configPath, 'utf8'));
      if (!existing || typeof existing !== 'object' || Array.isArray(existing)) throw new Error('JSON kök değeri nesne değil.');
    } catch (error) {
      throw new Error(`CustomSkinLoader yapılandırması okunamadı; kullanıcı ayarları korunmak için değiştirilmedi: ${error.message}`);
    }
  }
  const nextConfig = prioritizeLocalSkinConfig(existing, model, primaryProvider);
  const skinTmp = `${paths.skinPath}.${process.pid}.${Date.now()}.part`;
  const configTmp = `${paths.configPath}.${process.pid}.${Date.now()}.part`;
  try {
    fs.writeFileSync(skinTmp, skinBuffer, { flag: 'wx' });
    fs.writeFileSync(configTmp, JSON.stringify(nextConfig, null, 2), { flag: 'wx' });
    const writtenSkin = fs.readFileSync(skinTmp);
    if (!isMinecraftSkinPng(writtenSkin)) throw new Error('Kaydedilen yerel skin 64×64 PNG doğrulamasından geçmedi.');
    const parsedConfig = JSON.parse(fs.readFileSync(configTmp, 'utf8'));
    if (!Array.isArray(parsedConfig.loadlist) || !parsedConfig.loadlist.length || parsedConfig.loadlist[0].name !== 'LocalSkin') throw new Error('CustomSkinLoader LocalSkin kaynağı öncelikli yapılandırılamadı.');
    atomicReplaceFile(skinTmp, paths.skinPath);
    atomicReplaceFile(configTmp, paths.configPath);
  } catch (error) {
    try { if (fs.existsSync(skinTmp)) fs.unlinkSync(skinTmp); } catch (_) {}
    try { if (fs.existsSync(configTmp)) fs.unlinkSync(configTmp); } catch (_) {}
    throw error;
  }
  const sha256 = crypto.createHash('sha256').update(skinBuffer).digest('hex');
  return { ...paths, sha256, size: skinBuffer.length, config: nextConfig };
}

ipcMain.handle("apply-skin-from-data", async (_, skinName, model, base64Wide, base64Slim, vid, loader, username) => {
  try {
    const authMode = getSelectedAuthMode();
    // Local client skin application is independent of the game's authentication
    // provider. Microsoft mode does not invoke OAuth or upload to Minecraft;
    // it only scopes local CustomSkinLoader data to that authenticated UUID.
    const wideBuf = decodeBase64Png(base64Wide, 100);
    if (!isMinecraftSkinPng(wideBuf)) return { ok: false, error: "Geçersiz skin verisi. Minecraft için 64×64 PNG gerekli." };
    const slimCandidate = decodeBase64Png(base64Slim, 100);
    const slimBuf = isMinecraftSkinPng(slimCandidate) ? slimCandidate : wideBuf;
    const safeName = safeSkinName(skinName);
    const identity = resolveSkinIdentity(String(username || '').trim(), authMode);
    const playerName = identity.username;
    if (!safeVersionId(String(vid || ''))) return { ok: false, error: 'Önce geçerli bir Minecraft kurulumu seçin.' };

    const profile = getModsProfile(String(vid), String(loader || ''));
    const normalizedModel = String(model || '').toLowerCase() === 'slim' ? 'slim' : 'classic';
    const selectedSkinBuffer = normalizedModel === 'slim' ? slimBuf : wideBuf;
    const dest = path.join(P.SKINS_DIR, safeName);
    const tmpSkin = `${dest}.${process.pid}.${Date.now()}.part`;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(tmpSkin, selectedSkinBuffer, { flag: 'wx' });
    atomicReplaceFile(tmpSkin, dest);
    const metaKey = path.basename(dest).replace(/\.png$/i, '');
    const meta = readSkinMeta();
    meta[metaKey] = { model: normalizedModel };
    writeSkinMeta(meta);

    const commonRecord = {
      name: String(skinName || safeName).slice(0, 80),
      model: normalizedModel,
      base64: selectedSkinBuffer.toString('base64'),
      base64Slim: slimBuf.toString('base64'),
      sha256: crypto.createHash('sha256').update(selectedSkinBuffer).digest('hex'),
      engine: 'IdentityScopedSkinSelection',
      versionId: String(vid),
      loader: String(profile.loader || 'vanilla'),
      scope: authMode === 'yggdrasil' ? 'provider-player-local-selection' : authMode === 'microsoft' ? 'microsoft-player-local-selection' : 'offline-player-local-selection'
    };

    // Vanilla + offline: keep Vanilla untouched. The generated resource pack and
    // fallback JAR are strictly client-default texture fallbacks, not server skins.
    if (profile.loader === 'vanilla' && authMode === 'offline') {
      const resourcePack = await createLocalSkinResourcePack(String(vid), wideBuf, slimBuf);
      if (!resourcePack || resourcePack.ok !== true) throw new Error(resourcePack && resourcePack.error || 'Vanilla yerel skin resource pack hazırlanamadı.');
      const resourcePackBytes = fs.readFileSync(resourcePack.path);
      const resourcePackSha256 = crypto.createHash('sha256').update(resourcePackBytes).digest('hex');
      const resourcePackActivation = setSkinResourcePackForGameDirectory(profile.instanceDir, true);
      const runtime = await createLocalSkinRuntimeJar(String(vid), wideBuf, slimBuf);
      const jarBytes = fs.readFileSync(runtime.jarPath);
      const runtimeJarSha256 = crypto.createHash('sha256').update(jarBytes).digest('hex');
      const activeRecord = {
        ...commonRecord,
        identity,
        sha256: crypto.createHash('sha256').update(selectedSkinBuffer).digest('hex'),
        bytes: selectedSkinBuffer.length,
        vid: String(vid),
        loader: 'vanilla',
        username: playerName,
        engine: VANILLA_FALLBACK_ENGINE,
        runtimeJarPath: runtime.jarPath,
        runtimeJarSha256,
        resourcePackPath: resourcePack.path,
        resourcePackSha256,
        resourcePackTextureCount: resourcePack.textureCount,
        resourcePackEnabled: resourcePackActivation.enabled === true,
        scope: 'offline-vanilla-default-textures',
        updatedAt: new Date().toISOString()
      };
      skinProfileStore.save(identity, { ...activeRecord, base64: activeRecord.base64, base64Slim: activeRecord.base64Slim, versionId: String(vid) });
      const verifiedJar = verifyLocalSkinRuntimeJar(runtimeJarSha256);
      if (!verifiedJar.ok) throw new Error(verifiedJar.error || 'Vanilla skin runtime JAR son doğrulamadan geçmedi.');
      const verifiedPack = verifyLocalSkinResourcePack(profile.instanceDir, resourcePackSha256);
      if (!verifiedPack.ok || !verifiedPack.enabled) throw new Error(verifiedPack.error || 'Vanilla skin resource pack etkinliği doğrulanamadı.');
      log(`[SKIN-APPLY] Identity-scoped Vanilla görünümü hazırlandı: provider=${identity.providerId}; uuid=${identity.uuid}; player=${playerName}; packSha256=${resourcePackSha256}; jarSha256=${runtimeJarSha256}`);
      return {
        ok: true,
        identity: { providerId: identity.providerId, uuid: identity.uuid, username: playerName },
        hash: activeRecord.sha256,
        size: selectedSkinBuffer.length,
        engine: VANILLA_FALLBACK_ENGINE,
        profileUnchanged: true,
        runtimeJar: { path: runtime.jarPath, sha256: runtimeJarSha256, textureCount: verifiedJar.textureCount },
        resourcePack: { path: resourcePack.path, sha256: resourcePackSha256, textureCount: verifiedPack.textureCount, enabled: verifiedPack.enabled },
        localSkin: { username: playerName, model: normalizedModel, method: 'vanilla-default-resource-pack+runtime', scope: 'client-default-skin-textures' },
        visibleToOtherPlayers: false,
        visibility: 'Yalnızca bu bilgisayardaki Vanilla istemcisinin varsayılan Steve/Alex dokuları değişir; çevrimiçi oyuncu profili veya sunucu skin verisi değişmez.'
      };
    }

    // Ely.by/LittleSkin skin yüklemesi kimlik başına yerel olarak saklanır.
    // Sağlayıcıların belgelenmiş herkese açık API'leri skin okur; hesap skin'ini
    // değiştiren bir upload API'si belgelenmediği için burada sahte upload yapılmaz.
    if (authMode === 'yggdrasil' && profile.loader === 'vanilla') {
      const providerRecord = {
        ...commonRecord,
        engine: 'YggdrasilProviderProfileSelection',
        scope: 'provider-profile-selection-pending',
        username: playerName,
        identity
      };
      const stored = skinProfileStore.save(identity, providerRecord);
      const providerName = identity.providerId === 'ely.by' ? 'Ely.by' : 'LittleSkin';
      return {
        ok: true,
        identity: { providerId: identity.providerId, uuid: identity.uuid, username: playerName },
        storedForIdentity: true,
        localSkinApplied: false,
        providerProfileUpdateRequired: true,
        visibleToOtherPlayers: false,
        engine: 'YggdrasilProviderProfileSelection',
        profileUnchanged: true,
        skinProfileKey: stored.key,
        visibility: `${providerName} hesabının çevrimiçi skin'i henüz değiştirilmedi. Bu dosya yalnızca Dufiy hesabının Lamanor seçim kaydıdır. Sunucularda herkesin görmesi için aynı skin'i ${providerName} profilinde seç ve sunucuda Ely.by Skin System/Authlib uyumluluğunu etkinleştir.`
      };
    }

    // Modded profiles use CustomSkinLoader. For Yggdrasil the override is local
    // to this client; the server/provider remains authoritative for other clients.
    const plan = resolveSkinApplyPlan({ loader: profile.loader, authMode: 'offline' });
    if (plan.strategy !== 'custom-skin-loader') throw new Error('Seçilen profil için yerel skin yöntemi belirlenemedi.');
    const ensured = await ensureCustomSkinLoaderForProfile(profile, String(vid));
    const skinLoader = ensured.mod;
    const localSkin = writeLocalSkinForProfile(profile, playerName, selectedSkinBuffer, normalizedModel, identity.providerId);
    const activeRecord = {
      ...commonRecord,
      identity,
      name: String(skinName || safeName).slice(0, 80),
      sha256: localSkin.sha256,
      bytes: selectedSkinBuffer.length,
      vid: String(vid),
      versionId: String(vid),
      loader: profile.loader,
      username: playerName,
      localSkinPath: localSkin.skinPath,
      customSkinLoaderConfig: localSkin.configPath,
      engine: 'CustomSkinLoader-LocalSkin',
      scope: authMode === 'yggdrasil' ? 'ely-profile-local-client-override' : 'offline-player-local-client',
      updatedAt: new Date().toISOString()
    };
    const stored = skinProfileStore.save(identity, { ...activeRecord, base64: activeRecord.base64, base64Slim: activeRecord.base64Slim, versionId: String(vid) });
    const diagnostics = getSkinDiagnostics(vid, profile.loader, playerName);
    if (!diagnostics.localSkinReady) throw new Error('CustomSkinLoader LocalSkin kaydedildi ancak son tanılama doğrulaması başarısız.');
    return {
      ok: true,
      identity: { providerId: identity.providerId, uuid: identity.uuid, username: playerName },
      skinProfileKey: stored.key,
      hash: localSkin.sha256,
      size: selectedSkinBuffer.length,
      engine: 'CustomSkinLoader-LocalSkin',
      profileUnchanged: true,
      localSkin: { path: localSkin.skinPath, configPath: localSkin.configPath, username: playerName, sha256: localSkin.sha256, size: selectedSkinBuffer.length, model: normalizedModel, loadlistLocalFirst: true },
      mod: { file: skinLoader.file || null, enabled: true },
      providerProfileUpdateRequired: authMode === 'yggdrasil',
      visibleToOtherPlayers: false,
      visibility: authMode === 'yggdrasil'
        ? 'Bu görünüm yalnızca bu Lamanor istemcisinde ve seçili Ely.by/LittleSkin UUID için yerel override olur. Diğer oyuncuların da görmesi için skin sağlayıcı profilinde atanmalı ve sunucu aynı sağlayıcının skin sistemini desteklemelidir.'
        : 'Bu yerel görünüm yalnızca CustomSkinLoader kullanan bu istemcide görünür; diğer oyunculara gönderilmez.'
    };
  } catch (e) {
    log(`apply-skin-from-data hatası: ${e.stack || e.message}`);
    return { ok: false, error: e.message };
  }
});


ipcMain.handle("save-settings", (_, data) => {
  try {
    const p = path.join(P.DATA_DIR, "profiles.json");
    let prev = {};
    try { if (fs.existsSync(p)) prev = JSON.parse(fs.readFileSync(p, "utf8")) || {}; } catch (e) {}
    const incoming = data && typeof data === "object" && !Array.isArray(data) ? { ...data } : {};
    // Legacy camelCase field is retired; the validated snake_case preference is canonical.
    delete incoming.updateChannel;
    if (Object.prototype.hasOwnProperty.call(incoming, "update_channel")) {
      incoming.update_channel = normalizeUpdateChannel(incoming.update_channel);
    }
    const mergedSettings = { ...prev, ...incoming };
    delete mergedSettings.updateChannel;
    mergedSettings.update_channel = normalizeUpdateChannel(mergedSettings.update_channel);
    fs.mkdirSync(P.DATA_DIR, { recursive: true });
    fs.writeFileSync(p, JSON.stringify(mergedSettings, null, 2), "utf8");
    return true;
  } catch (e) { return false; }
});
ipcMain.handle("load-settings", () => {
  try {
    const p = path.join(P.DATA_DIR, "profiles.json");
    if (fs.existsSync(p)) {
      const saved = JSON.parse(fs.readFileSync(p, "utf8"));
      if (saved && typeof saved === "object") {
        delete saved.updateChannel;
        saved.update_channel = normalizeUpdateChannel(saved.update_channel);
      }
      return saved;
    }
  } catch (e) {}
  return {
    last_username: "", last_version: "", ram_gb: 0, ram_mode: "auto", java_args: "",
    fullscreen: false, minimize_on_launch: true, language: "Türkçe", last_skin: "steve",
    lowGfx: false, parallax: true, resolution: "", java_path: "",
    installations: [], mc_lang_code: "", feedback_history: [], update_channel: "stable", last_loader: "",
  };
});

ipcMain.handle("open-url", async (_, rawUrl) => {
  try {
    const parsed = new URL(String(rawUrl || ""));
    if (!["https:", "http:"].includes(parsed.protocol)) return { ok: false, error: "Yalnızca HTTP/HTTPS bağlantıları açılabilir." };
    await shell.openExternal(parsed.toString());
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle("clipboard-copy", async (_, rawText) => {
  try {
    const value = String(rawText == null ? "" : rawText);
    if (!value || value.length > 20000) return { ok: false, error: "Kopyalanacak metin boş veya çok uzun." };
    clipboard.writeText(value);
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle("window-minimize", () => { try { mainWindow?.minimize(); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; } });
ipcMain.handle("window-restore", () => { try { mainWindow?.restore(); mainWindow?.show(); mainWindow?.focus(); return { ok: true, maximized: !!mainWindow?.isMaximized() }; } catch (e) { return { ok: false, error: e.message }; } });
ipcMain.handle("window-maximize", () => {
  try {
    if (!mainWindow) return { ok: false, error: "Pencere bulunamadı." };
    if (mainWindow.isMaximized()) mainWindow.unmaximize(); else mainWindow.maximize();
    return { ok: true, maximized: mainWindow.isMaximized() };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle("window-get-state", () => ({
  minimized: !!mainWindow?.isMinimized(),
  maximized: !!mainWindow?.isMaximized(),
  fullscreen: !!mainWindow?.isFullScreen(),
}));
ipcMain.handle("window-close", () => {
  // Arka plan (tepsi) modu açıksa: uygulamayı kapatma, gizle — tepside kalır.
  if (backgroundModeActive) {
    try { mainWindow?.hide(); } catch (e) {}
    sendToRenderer("launcher-hidden", { tray: true });
    return;
  }
  app.quit();
});

// ══════════════════════════════════════════════════════════════════════════════
// ── Sistem & Donanım Analizi ──────────────────────────────────────────────────
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Bilgisayarı derinlemesine analiz eder:
 *  - Toplam/serbest RAM
 *  - CPU çekirdek sayısı ve modeli
 *  - GPU bilgisi (wmic üzerinden)
 *  - Ekran çözünürlüğü
 *  - İşletim sistemi
 * Sonuçlara göre Minecraft için en iyi RAM/JVM/grafik ayarlarını önerir.
 */
function analyzeSystem() {
  // Windows kullanılabilir RAM'i fiziksel RAM'den biraz düşük raporlayabilir.
  // En yakın GB'ye yuvarlamak, 4 GB sistemlerin 3 GB olarak algılanmasını önler.
  const totalRamGb = Math.max(1, Math.round(os.totalmem() / (1024 ** 3)));
  const freeRamGb  = Math.round(os.freemem()  / (1024 ** 3) * 10) / 10;
  const cpuModel   = (os.cpus()[0]?.model || "").trim();
  const cpuCores   = os.cpus().length;
  const platform   = `${os.type()} ${os.release()}`;
  const arch       = os.arch();

  // GPU – Çok yöntemli Windows GPU tespiti
  let gpuModel = "";
  // 1) PowerShell Get-CimInstance (en güvenilir, tüm GPU'ları listeler)
  if (!gpuModel) {
    try {
      const out = execSync(
        `powershell -NoProfile -NonInteractive -Command "Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name | Select-Object -First 2 | Out-String"`,
        { encoding: "utf8", timeout: 8000, windowsHide: true }
      );
      const names = out.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 2);
      if (names.length) gpuModel = names.join(" / ");
    } catch (e) {}
  }
  // 2) wmic yedek yöntemi
  if (!gpuModel) {
    try {
      const out = execSync(
        "wmic path win32_VideoController get name /format:list",
        { encoding: "utf8", timeout: 6000, windowsHide: true }
      );
      const matches = [...out.matchAll(/Name=([^\r\n]+)/gi)].map(m => m[1].trim()).filter(Boolean);
      if (matches.length) gpuModel = matches.join(" / ");
    } catch (e) {}
  }
  // 3) reg query DirectX yedek yöntemi
  if (!gpuModel) {
    try {
      const out = execSync(
        `reg query "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0000" /v DriverDesc 2>nul`,
        { encoding: "utf8", timeout: 5000, windowsHide: true }
      );
      const m = out.match(/DriverDesc\s+REG_SZ\s+(.+)/i);
      if (m) gpuModel = m[1].trim();
    } catch (e) {}
  }
  if (!gpuModel) gpuModel = "Bilinmiyor";

  // Ekran çözünürlüğü – Electron'un screen modülünden
  let primaryDisplay = { width: 1920, height: 1080 };
  try {
    const d = screen.getPrimaryDisplay();
    primaryDisplay = { width: d.bounds.width, height: d.bounds.height };
  } catch (e) {}

  // ── RAM önerisi: her launcher açılışında fiziksel + kullanılabilir bellek ──
  // Önce Windows ve arka plan uygulamaları için fiziksel RAM'in yaklaşık %22'sini
  // (en az 3 GB) ayır; sonra donanıma göre Minecraft heap önerisini hesapla.
  let recommendedRamGb = 2;
  if      (totalRamGb >= 24) recommendedRamGb = 8;
  else if (totalRamGb >= 16) recommendedRamGb = 6;
  else if (totalRamGb >= 12) recommendedRamGb = 4;
  else if (totalRamGb >= 8)  recommendedRamGb = 3;
  else                       recommendedRamGb = 2;
  const systemReserveGb = Math.max(3, Math.ceil(totalRamGb * 0.22));
  const physicalHeapCapGb = Math.max(2, Math.floor(totalRamGb - systemReserveGb));
  recommendedRamGb = Math.max(2, Math.min(recommendedRamGb, physicalHeapCapGb));
  // Kullanılabilir RAM çok düşükse (ör. ağır uygulamalar açıkken) öneriyi bir
  // kademe düşür; tek başına freeRam değeri 2 GB altına zorlamaz.
  if (freeRamGb >= 4) recommendedRamGb = Math.max(2, Math.min(recommendedRamGb, Math.floor(freeRamGb - 1.5)));
  const analyzedAt = new Date().toISOString();

  // ── Düşük grafik modu gerekli mi? ─────────────────────────────────
  // İşaretçi: toplam RAM ≤ 6 GB VEYA çekirdek sayısı ≤ 4 VEYA entegre GPU
  const integratedGpuKeywords = ["intel hd", "intel uhd", "intel iris", "intel(r) hd", "intel(r) uhd", "radeon vega", "radeon rx vega"];
  const gpuLower = gpuModel.toLowerCase();
  const isIntegrated = integratedGpuKeywords.some(k => gpuLower.includes(k));
  const lowPerf = totalRamGb <= 6 || cpuCores <= 4 || isIntegrated;

  // ── Minecraft grafik önerileri ─────────────────────────────────────
  // Yüksek performanslı sistemler için detaylı JVM ve grafik flag önerileri
  const jvmRecommendations = [];
  if (totalRamGb >= 16 && cpuCores >= 8) {
    jvmRecommendations.push("-XX:+UseG1GC");
    jvmRecommendations.push("-XX:MaxGCPauseMillis=100");
    jvmRecommendations.push("-XX:G1HeapRegionSize=16M");
    jvmRecommendations.push("-XX:G1NewSizePercent=20");
    jvmRecommendations.push("-XX:G1ReservePercent=20");
    jvmRecommendations.push("-XX:G1HeapWastePercent=5");
    jvmRecommendations.push("-XX:G1MixedGCCountTarget=4");
    jvmRecommendations.push("-XX:InitiatingHeapOccupancyPercent=15");
    jvmRecommendations.push("-XX:G1MixedGCLiveThresholdPercent=90");
    jvmRecommendations.push("-XX:G1RSetUpdatingPauseTimePercent=5");
    jvmRecommendations.push("-XX:SurvivorRatio=32");
    jvmRecommendations.push("-XX:+DisableExplicitGC");
    jvmRecommendations.push("-XX:+AlwaysPreTouch");
    jvmRecommendations.push("-XX:+ParallelRefProcEnabled");
  } else if (lowPerf) {
    jvmRecommendations.push("-XX:+UseG1GC");
    jvmRecommendations.push("-XX:MaxGCPauseMillis=200");
    jvmRecommendations.push("-XX:+DisableExplicitGC");
    jvmRecommendations.push("-Dsun.rmi.dgc.server.gcInterval=2147483646");
  } else {
    jvmRecommendations.push("-XX:+UseG1GC");
    jvmRecommendations.push("-XX:MaxGCPauseMillis=150");
    jvmRecommendations.push("-XX:G1HeapRegionSize=8M");
    jvmRecommendations.push("-XX:+DisableExplicitGC");
    jvmRecommendations.push("-XX:+ParallelRefProcEnabled");
  }

  // ── Minecraft options.txt grafik önerileri ─────────────────────────
  // renderDistance, simulationDistance, maxFps, graphicsMode, clouds, particles
  let renderDistance      = 12;
  let simulationDistance  = 10;
  let maxFps              = 120;
  let graphicsQuality     = "fancy";   // fancy | fast
  let clouds              = "fancy";   // fancy | fast | false
  let particles           = "all";     // all | decreased | minimal

  if (lowPerf) {
    renderDistance     = 6;
    simulationDistance = 5;
    maxFps             = 60;
    graphicsQuality    = "fast";
    clouds             = "false";
    particles          = "minimal";
  } else if (totalRamGb >= 16 && !isIntegrated && cpuCores >= 8) {
    renderDistance     = 16;
    simulationDistance = 12;
    maxFps             = 0;    // 0 = sınırsız
    graphicsQuality    = "fancy";
    clouds             = "fancy";
    particles          = "all";
  }

  return {
    totalRamGb,
    freeRamGb,
    recommendedRamGb,
    systemReserveGb,
    analyzedAt,
    cpuModel,
    cpuCores,
    gpuModel,
    platform,
    arch,
    primaryDisplay,
    lowPerf,
    isIntegrated,
    jvmRecommendations,
    graphics: { renderDistance, simulationDistance, maxFps, graphicsQuality, clouds, particles },
  };
}

ipcMain.handle("analyze-system", () => {
  try { return analyzeSystem(); } catch (e) { log(`Sistem analizi hatası: ${e.message}`); return null; }
});

// ══════════════════════════════════════════════════════════════════════════════
// ── Düşük Grafik Modu – Minecraft options.txt'e detaylı grafik ayarları yaz ──
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Sistemin donanımına göre belirlenen grafik ayarlarını Minecraft options.txt'e yazar.
 * "Düşük grafik modu" toggle'ı açıldığında çağrılır.
 * lowMode=true  → kısıtlı ayarlar (donanıma özel, çok düşük da olabilir)
 * lowMode=false → donanıma göre en iyi kalite ayarları
 */
function applyGraphicsToMinecraft(lowMode) {
  const sys = analyzeSystem();

  let g;
  if (lowMode) {
    // Düşük grafik modu — donanıma göre ölçekle, fazla kısıtlama
    if (sys.lowPerf) {
      // Gerçekten düşük donanım
      g = { renderDistance: 6, simulationDistance: 5, maxFps: 60,
            graphicsQuality: "fast", clouds: "false", particles: "minimal" };
    } else {
      // Orta donanım — makul düşük ayar
      g = { renderDistance: 10, simulationDistance: 8, maxFps: 120,
            graphicsQuality: "fast", clouds: "fast", particles: "decreased" };
    }
  } else {
    // Yüksek kalite modu — donanıma göre en iyi
    g = sys.graphics;
    // Minimum değerleri garanti et
    g.renderDistance    = Math.max(g.renderDistance, 12);
    g.simulationDistance= Math.max(g.simulationDistance, 10);
    g.maxFps            = g.maxFps === 0 ? 0 : Math.max(g.maxFps, 60);
  }

  const selectedGameDir = getSelectedInstanceDirectory();
  const optPath = path.join(selectedGameDir, "options.txt");
  let lines = [];
  try { lines = fs.readFileSync(optPath, "utf8").split(/\r?\n/).filter(l => l.length); }
  catch (e) { lines = []; }

  const setVal = (key, value) => {
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].startsWith(key + ":")) { lines[i] = `${key}:${value}`; return; }
    }
    lines.push(`${key}:${value}`);
  };

  setVal("renderDistance",      String(g.renderDistance));
  setVal("simulationDistance",  String(g.simulationDistance));
  setVal("maxFps",              String(g.maxFps));
  // graphicsMode: 0=fast 1=fancy 2=fabulous (Minecraft 1.16+)
  setVal("graphicsMode",        g.graphicsQuality === "fancy" ? "1" : "0");
  setVal("ao",                  g.graphicsQuality === "fancy" ? "true" : "false");
  setVal("renderClouds",        g.clouds === "false" ? '"false"' : (g.clouds === "fast" ? '"fast"' : '"true"'));
  setVal("particles",           g.particles === "minimal" ? "2" : (g.particles === "decreased" ? "1" : "0"));
  setVal("entityShadows",       g.graphicsQuality === "fancy" ? "true" : "false");
  setVal("forceUnicodeFont",    "false");
  setVal("reducedDebugInfo",    "false");
  setVal("mipmapLevels",        lowMode ? "2" : "4");
  setVal("biomeBlendRadius",    lowMode ? "1" : "2");
  setVal("entityDistanceMul",   lowMode ? (sys.lowPerf ? "0.5" : "0.75") : "1.0");
  setVal("vbo",                 "true");

  // enableVsync: düşük moddaysa kapat (daha az input lag + daha yüksek FPS)
  setVal("enableVsync", lowMode ? "false" : "true");

  try {
    const tmp = optPath + ".part";
    fs.writeFileSync(tmp, lines.join("\r\n") + "\r\n", "utf8");
    fs.renameSync(tmp, optPath);
    log(`Grafik ayarları uygulandı (lowMode=${lowMode}; profile=${selectedGameDir}): render=${g.renderDistance} sim=${g.simulationDistance} fps=${g.maxFps}`);
    return { ok: true, applied: g };
  } catch (e) {
    log(`Grafik ayarları yazılamadı: ${e.message}`);
    return { ok: false, error: e.message };
  }
}

ipcMain.handle("apply-graphics-settings", (_, lowMode) => {
  try { return applyGraphicsToMinecraft(Boolean(lowMode)); }
  catch (e) { return { ok: false, error: e.message }; }
});

// ══════════════════════════════════════════════════════════════════════════════
// ── Bilgisayar Açılırken Başlat (Windows Kayıt Defteri / Autorun) ─────────────
// ══════════════════════════════════════════════════════════════════════════════

const AUTORUN_REG_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const AUTORUN_VALUE_NAME = "LamanorLauncher";

function setAutoStart(enable) {
  try {
    const exePath = process.execPath;
    if (enable) {
      // --hidden: pencere açmadan arka planda başlat
      execSync(
        `reg add "${AUTORUN_REG_KEY}" /v "${AUTORUN_VALUE_NAME}" /t REG_SZ /d "\\"${exePath}\\" --hidden" /f`,
        { windowsHide: true, encoding: "utf8", timeout: 8000 }
      );
      log("Otomatik başlatma etkinleştirildi");
    } else {
      try {
        execSync(
          `reg delete "${AUTORUN_REG_KEY}" /v "${AUTORUN_VALUE_NAME}" /f`,
          { windowsHide: true, encoding: "utf8", timeout: 8000 }
        );
      } catch (e) { /* zaten yoksa hata vermez */ }
      log("Otomatik başlatma devre dışı bırakıldı");
    }
    return { ok: true };
  } catch (e) {
    log(`Otomatik başlatma hatası: ${e.message}`);
    return { ok: false, error: e.message };
  }
}

function getAutoStartState() {
  try {
    const out = execSync(
      `reg query "${AUTORUN_REG_KEY}" /v "${AUTORUN_VALUE_NAME}"`,
      { windowsHide: true, encoding: "utf8", timeout: 6000 }
    );
    return out.includes(AUTORUN_VALUE_NAME);
  } catch (e) { return false; }
}

ipcMain.handle("set-auto-start",  (_, enable) => setAutoStart(Boolean(enable)));
ipcMain.handle("get-auto-start",  ()           => { try { return getAutoStartState(); } catch (e) { return false; } });

// ══════════════════════════════════════════════════════════════════════════════
// ── Sistem Tepsisi (Tray) + Arka Plan Modu ───────────────────────────────────
// ══════════════════════════════════════════════════════════════════════════════

let tray = null;
let backgroundModeActive = false;

function buildTrayMenu() {
  return Menu.buildFromTemplate([
    { label: "Lamanor Launcher", enabled: false },
    { type: "separator" },
    { label: "Aç",    click: () => { mainWindow?.show(); mainWindow?.focus(); } },
    { label: "Küçült", click: () => { mainWindow?.hide(); } },
    { type: "separator" },
    { label: "Çıkış", click: () => { appIsQuitting = true; disableBackgroundMode(); app.quit(); } },
  ]);
}

function enableBackgroundMode() {
  if (tray) return; // zaten aktif
  try {
    const iconPath = path.join(__dirname, "src", "icon.png");
    const img = fs.existsSync(iconPath)
      ? nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
      : nativeImage.createEmpty();
    tray = new Tray(img);
    tray.setToolTip("Lamanor Launcher");
    tray.setContextMenu(buildTrayMenu());
    tray.on("double-click", () => { mainWindow?.show(); mainWindow?.focus(); });
    backgroundModeActive = true;
    log("Arka plan modu etkinleştirildi (sistem tepsisi)");
  } catch (e) { log(`Tray oluşturma hatası: ${e.message}`); }
}

function disableBackgroundMode() {
  if (tray) { try { tray.destroy(); } catch (e) {} tray = null; }
  backgroundModeActive = false;
  log("Arka plan modu devre dışı");
}

ipcMain.handle("set-background-mode", (_, enable) => {
  try {
    if (enable) enableBackgroundMode();
    else disableBackgroundMode();
    return { ok: true, active: backgroundModeActive };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle("get-background-mode", () => backgroundModeActive);

// Pencere kapatma (X) butonuna basıldığında: arka plan modu açıksa gizle, kapatma
function handleWindowClose(e) {
  if (backgroundModeActive) {
    e.preventDefault();
    mainWindow?.hide();
    return false;
  }
  return true;
}

// ══════════════════════════════════════════════════════════════════════════════
// ── Klasör Açma (Gerçek dosya gezgini) ───────────────────────────────────────
// ══════════════════════════════════════════════════════════════════════════════

async function ensureAndOpen(folderPath) {
  try {
    fs.mkdirSync(folderPath, { recursive: true });
    const openError = await shell.openPath(folderPath);
    if (openError) throw new Error(openError);
    log(`Klasör açıldı: ${folderPath}`);
    return { ok: true, path: folderPath };
  } catch (e) {
    log(`Klasör açma hatası (${folderPath}): ${e.message}`);
    return { ok: false, error: e.message, path: folderPath };
  }
}

ipcMain.handle("open-skins-dir", async () => { try { fs.mkdirSync(P.SKINS_DIR, { recursive: true }); const error = await shell.openPath(P.SKINS_DIR); return error ? { ok: false, error } : { ok: true, path: P.SKINS_DIR }; } catch (error) { return { ok: false, error: error.message }; } });
ipcMain.handle("open-game-dir", () => ensureAndOpen(P.MC_DIR));

ipcMain.handle("open-mods-dir", async (_event, versionId, loader) => {
  // This control must open only the active instance's mods directory.
  // Screenshots have their own dedicated folder action; opening both here
  // caused two Explorer windows and made external-mod import confusing.
  const modsPath = getModsDir(versionId, loader);
  return ensureAndOpen(modsPath);
});

ipcMain.handle("open-custom-skin-dir", async (_event, versionId, loader, username) => {
  try {
    if (!safeVersionId(String(versionId || ''))) return { ok: false, error: 'Önce Minecraft kurulumu seçin.' };
    if (!isSafeMinecraftUsername(username)) return { ok: false, error: 'Geçerli bir Minecraft oyuncu adı belirleyin.' };
    const profile = getModsProfile(String(versionId), String(loader || ''));
    const paths = getLocalSkinPaths(profile.instanceDir, username);
    ensureSafeProfileDirectories(profile.instanceDir, ['CustomSkinLoader', 'LocalSkin', 'skins']);
    return await ensureAndOpen(paths.localSkinDir);
  } catch (error) {
    return { ok: false, error: error.message || 'Skin klasörü açılamadı.' };
  }
});

ipcMain.handle("open-screenshots-dir", () => ensureAndOpen(path.join(P.MC_DIR, "screenshots")));
ipcMain.handle("open-saves-dir",       () => ensureAndOpen(path.join(P.MC_DIR, "saves")));
ipcMain.handle("open-logs-dir",        () => ensureAndOpen(P.LOGS_DIR));
ipcMain.handle("open-resourcepacks-dir", () => ensureAndOpen(path.join(P.MC_DIR, "resourcepacks")));
ipcMain.handle("open-shaderpacks-dir",   () => ensureAndOpen(path.join(P.MC_DIR, "shaderpacks")));

// Kurulum satırındaki klasör ikonu: .minecraft/versions/<vid> klasörünü açar.
ipcMain.handle("open-version-dir", (_, vid) => {
  try {
    const id = String(vid || "");
    if (!safeVersionId(id)) return { ok: false, error: "Geçersiz sürüm kimliği" };
    return ensureAndOpen(path.join(P.VERSIONS_DIR, id));
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// ── Önbellek Temizleme (Gerçek) ───────────────────────────────────────────────
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Lamanor Launcher önbelleğini temizler:
 *  - %APPDATA%\Lamanor Launcher\data\cache  (launcher metadatası)
 *  - .minecraft\assets\indexes çakışması olmayan gecici dosyalar
 *  - Natives klasörleri (sürüm başlatıldığında yeniden çıkarılır)
 *  - Launcher manifest cache (version_manifest_v2.json — yeniden çekilir)
 * Oyun JAR, kütüphane ve asset OBJECT dosyalarına dokunmaz.
 */
function clearLauncherCache() {
  let freedBytes = 0;
  const removed = [];

  const deleteDir = (dirPath) => {
    if (!fs.existsSync(dirPath)) return;
    try {
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });
      for (const entry of entries) {
        const full = path.join(dirPath, entry.name);
        try {
          if (entry.isDirectory()) {
            deleteDir(full);
            try { fs.rmdirSync(full); } catch (e) {}
          } else {
            const size = fs.statSync(full).size;
            fs.unlinkSync(full);
            freedBytes += size;
            removed.push(full);
          }
        } catch (e) { log(`Önbellek silme hatası (${full}): ${e.message}`); }
      }
    } catch (e) {}
  };

  const deleteFile = (filePath) => {
    if (!fs.existsSync(filePath)) return;
    try {
      freedBytes += fs.statSync(filePath).size;
      fs.unlinkSync(filePath);
      removed.push(filePath);
    } catch (e) {}
  };

  // 1) Launcher'ın kendi önbellek dizini
  deleteDir(P.CACHE_DIR);

  // 2) Manifest önbelleği (bir sonraki açılışta yeniden indirilir)
  deleteFile(path.join(P.VERSIONS_DIR, "version_manifest_v2.json"));

  // 3) Tüm sürümlerin natives klasörleri (otomatik yeniden oluşturulur)
  try {
    if (fs.existsSync(P.VERSIONS_DIR)) {
      for (const ver of fs.readdirSync(P.VERSIONS_DIR)) {
        const nDir = path.join(P.VERSIONS_DIR, ver, "natives");
        deleteDir(nDir);
        try { fs.rmdirSync(nDir); } catch (e) {}
      }
    }
  } catch (e) {}

  // 4) .part geçici dosyalar (yarıda kalan indirmeler)
  const cleanPartFiles = (dir, depth = 0) => {
    if (depth > 5) return;
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) cleanPartFiles(full, depth + 1);
        else if (entry.name.endsWith(".part")) {
          try { freedBytes += fs.statSync(full).size; fs.unlinkSync(full); removed.push(full); } catch (e) {}
        }
      }
    } catch (e) {}
  };
  cleanPartFiles(P.MC_DIR);

  const freedMb = (freedBytes / (1024 * 1024)).toFixed(1);
  log(`Önbellek temizlendi: ${removed.length} dosya, ${freedMb} MB`);
  return { ok: true, freedMb: parseFloat(freedMb), fileCount: removed.length };
}

ipcMain.handle("clear-cache", () => {
  try { return clearLauncherCache(); }
  catch (e) { return { ok: false, error: e.message }; }
});

/** Önbellek boyutunu hesaplar (temizlemeden önce göstermek için) */
function getCacheSize() {
  let bytes = 0;
  const walk = (dir, depth = 0) => {
    if (depth > 5) return;
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        try {
          if (entry.isDirectory()) walk(full, depth + 1);
          else bytes += fs.statSync(full).size;
        } catch (e) {}
      }
    } catch (e) {}
  };
  walk(P.CACHE_DIR);
  // Natives boyutlarını da say
  if (fs.existsSync(P.VERSIONS_DIR)) {
    try {
      for (const ver of fs.readdirSync(P.VERSIONS_DIR)) {
        const nDir = path.join(P.VERSIONS_DIR, ver, "natives");
        walk(nDir);
      }
    } catch (e) {}
  }
  return { bytes, mb: parseFloat((bytes / (1024 * 1024)).toFixed(1)) };
}

ipcMain.handle("get-cache-size", () => {
  try { return getCacheSize(); } catch (e) { return { bytes: 0, mb: 0 }; }
});

// ══════════════════════════════════════════════════════════════════════════════
// ── Dosya Onarımı (Gerçek SHA-1 doğrulaması + yeniden indirme) ───────────────
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Aktif sürümün tüm dosyalarını (JAR, kütüphaneler, asset'ler) SHA-1 ile doğrular.
 * Eksik veya bozuk dosyaları yeniden indirir.
 * İşlem ilerlemesi "repair-progress" kanalıyla renderer'a akıtılır.
 */
async function repairFiles(vid) {
  if (!vid || !safeVersionId(vid)) throw new Error("Geçersiz sürüm kimliği");

  sendToRenderer("repair-progress", { label: "Sürüm meta'sı doğrulanıyor…", pct: 2 });

  // Sürüm JSON'unu yeniden indir (her zaman taze)
  let merged, chain;
  try {
    const entry = await findManifestEntry(vid);
    if (entry?.url) {
      const buf = await fetchBufferWithRetry(entry.url, 3, 30000);
      const jsonPath = path.join(P.VERSIONS_DIR, vid, vid + ".json");
      fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
      fs.writeFileSync(jsonPath, buf);
    }
    ({ merged, chain } = await resolveVersionMeta(vid));
  } catch (e) {
    throw new Error(`Meta indirilemedi: ${e.message}`);
  }

  let total = 0, done = 0, fixed = 0, errors = [];

  // ── 1) Client JAR ─────────────────────────────────────────────────
  for (const m of chain) {
    const client = (m.downloads || {}).client;
    if (!client?.url) continue;
    total++;
    const jarPath = path.join(P.VERSIONS_DIR, m.id, m.id + ".jar");
    let needFix = !fs.existsSync(jarPath);
    if (!needFix && client.sha1) {
      const actual = await sha1File(jarPath).catch(() => "");
      needFix = actual.toLowerCase() !== client.sha1.toLowerCase();
    }
    if (needFix) {
      sendToRenderer("repair-progress", { label: `${m.id}.jar yeniden indiriliyor…`, pct: 10 });
      try {
        await downloadVerified(client.url, jarPath, client.sha1, client.size);
        fixed++;
      } catch (e) { errors.push(`${m.id}.jar: ${e.message}`); }
    }
    done++;
  }

  // ── 2) Kütüphaneler ───────────────────────────────────────────────
  const libs = (merged.libraries || []).filter(libAllowedOnWindows);
  total += libs.length;
  for (let i = 0; i < libs.length; i++) {
    const lib = libs[i];
    const pct = 15 + Math.round((i / libs.length) * 50);
    if (i % 10 === 0) sendToRenderer("repair-progress", { label: `Kütüphane ${i + 1}/${libs.length} doğrulanıyor…`, pct });
    const art = (lib.downloads || {}).artifact;
    if (art?.path && art?.url) {
      const libPath = path.join(P.LIBRARIES_DIR, art.path);
      let needFix = !fs.existsSync(libPath);
      if (!needFix && art.sha1) {
        const actual = await sha1File(libPath).catch(() => "");
        needFix = actual.toLowerCase() !== art.sha1.toLowerCase();
      }
      if (needFix) {
        try { await downloadVerified(art.url, libPath, art.sha1, art.size); fixed++; }
        catch (e) {
          try { await downloadVerified(`${LIBRARY_FALLBACK_HOST}/${art.path}`, libPath, art.sha1, art.size); fixed++; }
          catch (e2) { errors.push(`lib:${art.path.split("/").pop()}: ${e2.message}`); }
        }
      }
    }
    done++;
  }

  // ── 3) Asset'ler ──────────────────────────────────────────────────
  sendToRenderer("repair-progress", { label: "Asset index'i doğrulanıyor…", pct: 68 });
  const ai = merged.assetIndex;
  if (ai?.id && ai?.url) {
    const idxPath = path.join(P.ASSETS_DIR, "indexes", ai.id + ".json");
    let idxNeedFix = !fs.existsSync(idxPath);
    if (!idxNeedFix && ai.sha1) {
      const actual = await sha1File(idxPath).catch(() => "");
      idxNeedFix = actual.toLowerCase() !== ai.sha1.toLowerCase();
    }
    if (idxNeedFix) {
      try { await downloadVerified(ai.url, idxPath, ai.sha1, ai.size); fixed++; }
      catch (e) { errors.push(`asset-index: ${e.message}`); }
    }

    let objects = {};
    try { objects = JSON.parse(fs.readFileSync(idxPath, "utf8")).objects || {}; } catch (e) {}
    const names = Object.keys(objects);
    total += names.length;
    for (let i = 0; i < names.length; i++) {
      const obj = objects[names[i]];
      const hash = obj.hash;
      const objPath = path.join(P.ASSETS_DIR, "objects", hash.slice(0, 2), hash);
      if (i % 50 === 0) {
        const pct = 70 + Math.round((i / names.length) * 25);
        sendToRenderer("repair-progress", { label: `Asset ${i + 1}/${names.length} doğrulanıyor…`, pct });
      }
      let needFix = !fs.existsSync(objPath);
      if (!needFix) {
        const actual = await sha1File(objPath).catch(() => "");
        needFix = actual.toLowerCase() !== hash.toLowerCase();
      }
      if (needFix) {
        try {
          await downloadVerified(`${RESOURCE_HOST}/${hash.slice(0, 2)}/${hash}`, objPath, hash, obj.size);
          fixed++;
        } catch (e) { errors.push(`asset:${hash.slice(0, 8)}: ${e.message}`); }
      }
      done++;
    }
  }

  sendToRenderer("repair-progress", { label: "Onarım tamamlandı", pct: 100 });
  log(`Dosya onarımı tamamlandı: ${done} kontrol, ${fixed} düzeltme, ${errors.length} hata`);
  return { ok: errors.length === 0, total: done, fixed, errors };
}

ipcMain.handle("repair-files", async (_, vid) => {
  try { return await repairFiles(vid); }
  catch (e) { return { ok: false, error: e.message, total: 0, fixed: 0, errors: [e.message] }; }
});

// ══════════════════════════════════════════════════════════════════════════════
// ── Çözünürlük Ayarı ─────────────────────────────────────────────────────────
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Verilen çözünürlük ayarını Minecraft options.txt'e yazar.
 * "Tam ekran" seçilirse fullscreen:1, diğerlerinde pencereli mod ve boyut.
 */
function applyResolutionToMinecraft(resolutionStr) {
  const selectedGameDir = getSelectedInstanceDirectory();
  const optPath = path.join(selectedGameDir, "options.txt");
  let lines = [];
  try { lines = fs.readFileSync(optPath, "utf8").split(/\r?\n/).filter(l => l.length); }
  catch (e) { lines = []; }

  const setVal = (key, value) => {
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].startsWith(key + ":")) { lines[i] = `${key}:${value}`; return; }
    }
    lines.push(`${key}:${value}`);
  };

  // Minecraft her zaman PENCERE modunda başlar: "Tam ekran" seçilse bile
  // burada fullscreen zorlanmaz (boyut --width/--height ile verilir).
  setVal("fullscreen", "false");
  lines = lines.filter(l => !l.startsWith("overrideWidth:") && !l.startsWith("overrideHeight:"));

  try {
    const tmp = optPath + ".part";
    fs.writeFileSync(tmp, lines.join("\r\n") + "\r\n", "utf8");
    fs.renameSync(tmp, optPath);
    log(`Çözünürlük ayarlandı: ${resolutionStr}; profile=${selectedGameDir}`);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

ipcMain.handle("apply-resolution", (_, res) => {
  try { return applyResolutionToMinecraft(String(res || "1920×1080")); }
  catch (e) { return { ok: false, error: e.message }; }
});

// ══════════════════════════════════════════════════════════════════════════════
// ── Mevcut ekran çözünürlüklerini listele ─────────────────────────────────────
// ══════════════════════════════════════════════════════════════════════════════
ipcMain.handle("get-displays", () => {
  try {
    const displays = screen.getAllDisplays();
    return displays.map(d => ({
      label: `${d.bounds.width}×${d.bounds.height}${d.bounds.x === 0 && d.bounds.y === 0 ? " (Ana)" : ""}`,
      width: d.bounds.width,
      height: d.bounds.height,
      primary: d.bounds.x === 0 && d.bounds.y === 0,
      scaleFactor: d.scaleFactor,
    }));
  } catch (e) { return [{ label: "1920×1080 (Ana)", width: 1920, height: 1080, primary: true }]; }
});

// ══════════════════════════════════════════════════════════════════════════════
// ── Java çalışma zamanlarını listele (tam sürüm bilgisiyle) ───────────────────
// ══════════════════════════════════════════════════════════════════════════════
ipcMain.handle("list-java-runtimes", () => {
  try {
    const cands = findJavaExeCandidates();
    const result = [];
    const seen = new Set();
    for (const p of cands) {
      const major = detectJavaMajor(p);
      if (!major) continue;
      // Her major versiyondan birden fazlasını da göster (farklı yollar)
      const key = `${major}-${path.dirname(p).toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      let vendor = "OpenJDK";
      const lower = p.toLowerCase();
      if (lower.includes("adoptium") || lower.includes("temurin")) vendor = "Temurin";
      else if (lower.includes("microsoft"))   vendor = "Microsoft";
      else if (lower.includes("corretto"))    vendor = "Corretto";
      else if (lower.includes("zulu"))        vendor = "Zulu";
      else if (lower.includes("liberica"))    vendor = "Liberica";
      else if (lower.includes("graalvm"))     vendor = "GraalVM";
      else if (lower.includes("oracle"))      vendor = "Oracle";
      result.push({ path: p, major, label: `${vendor} ${major}`, vendor });
    }
    result.sort((a, b) => b.major - a.major);
    return result;
  } catch (e) { return []; }
});

// ══════════════════════════════════════════════════════════════════════════════
// ── Vercel üzerinden güvenli geri bildirim gönderimi ──────────────────────────
// ══════════════════════════════════════════════════════════════════════════════

function feedbackText(value, maxLength = 500) {
  return String(value == null ? "" : value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, maxLength);
}

// API/hosting platform error alanları bazen string değil, nesne döndürebilir.
// String({ ... }) kullanıcıya yalnızca "[object Object]" gösterdiğinden,
// bilinen alanları güvenli biçimde açıp okunabilir bir mesaj üret.
function feedbackErrorMessage(value, maxLength = 240) {
  if (value == null) return "";
  if (typeof value === "string") return feedbackText(value, maxLength);
  if (typeof value === "number" || typeof value === "boolean") return String(value).slice(0, maxLength);
  if (value instanceof Error && value.message) return feedbackText(value.message, maxLength);
  if (Array.isArray(value)) {
    const items = value.map((item) => feedbackErrorMessage(item, 100)).filter(Boolean);
    return feedbackText(items.join("; "), maxLength);
  }
  if (typeof value === "object") {
    const preferred = ["message", "error_description", "detail", "description", "title", "reason", "statusText", "code", "error", "cause", "data"];
    for (const key of preferred) {
      const candidate = value[key];
      if (typeof candidate === "string" && candidate.trim()) return feedbackText(candidate, maxLength);
      if (candidate && typeof candidate === "object") {
        const nested = feedbackErrorMessage(candidate, maxLength);
        if (nested) return nested;
      }
    }
    if (Array.isArray(value.errors)) {
      const nested = feedbackErrorMessage(value.errors, maxLength);
      if (nested) return nested;
    }
    try {
      const serialized = JSON.stringify(value);
      if (serialized && serialized !== "{}") return feedbackText(serialized, maxLength);
    } catch (_) {}
  }
  return "";
}

function postFeedbackToVercel(bodyObject) {
  if (!FEEDBACK_API_URL) {
    return Promise.reject(new Error("Geri bildirim API adresi yapılandırılmamış. Lütfen Lamanor'un güncel sürümünü kullanın."));
  }
  const body = Buffer.from(JSON.stringify(bodyObject), "utf8");
  // Vercel Function bodyParser sınırı 4 MB; görsel 2 MB ile sınırlandırıldığı
  // için Base64 + JSON gövdesi güvenli biçimde bu sınırın altında kalır.
  if (body.length > 4 * 1024 * 1024) {
    return Promise.reject(new Error("Geri bildirim çok büyük. Görseli 2 MB altına küçültüp tekrar deneyin."));
  }

  return new Promise((resolve, reject) => {
    const url = new URL(FEEDBACK_API_URL);
    const req = https.request({
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || 443,
      path: url.pathname,
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Accept": "application/json",
        "Content-Length": body.length,
        "User-Agent": UA_HEADER["User-Agent"],
      },
      timeout: 25000,
    }, (res) => {
      const chunks = [];
      let received = 0;
      res.on("data", (chunk) => {
        received += chunk.length;
        if (received > 32 * 1024) {
          req.destroy(new Error("Geri bildirim API yanıtı beklenenden büyük."));
          return;
        }
        chunks.push(chunk);
      });
      res.on("end", () => {
        const status = Number(res.statusCode) || 0;
        const raw = Buffer.concat(chunks).toString("utf8");
        let result = {};
        try { result = raw ? JSON.parse(raw) : {}; } catch (_) {}
        if (status >= 200 && status < 300 && result.ok === true) {
          log(`Geri bildirim Vercel üzerinden iletildi (HTTP ${status}).`);
          resolve({ ok: true, status, message: result.message || "Geri bildirim iletildi." });
          return;
        }
        const serverError = feedbackErrorMessage(
          result.error || result.message || result.details || result.detail || result,
          240
        );
        const vercelRequestId = feedbackText(res.headers["x-vercel-id"] || "", 100);
        const requestSuffix = vercelRequestId ? ` (İstek: ${vercelRequestId})` : "";
        if (status === 429) {
          const retryAfter = feedbackText(res.headers["retry-after"] || "", 30);
          reject(new Error("Çok sık geri bildirim gönderildi. " + (retryAfter ? `${retryAfter} saniye sonra ` : "Biraz sonra ") + "tekrar deneyin."));
          return;
        }
        if (status === 503) {
          reject(new Error((serverError || "Geri bildirim servisi şu anda yapılandırılamıyor. Vercel Environment Variables bölümünde DISCORD_WEBHOOK_URL tanımlı mı kontrol edin.") + requestSuffix));
          return;
        }
        if (status === 502) {
          reject(new Error((serverError || "Discord geri bildirimi kabul etmedi. Vercel Function Logs bölümünü kontrol edin.") + requestSuffix));
          return;
        }
        if (status === 401 || status === 403) {
          reject(new Error("Vercel isteği yetki nedeniyle engelledi (HTTP " + status + "). Deployment Protection veya Firewall ayarlarını kontrol edin." + requestSuffix));
          return;
        }
        if (status === 404) {
          reject(new Error("Geri bildirim API adresi bulunamadı (HTTP 404). Production API adresini ve /api/feedback yolunu kontrol edin." + requestSuffix));
          return;
        }
        if (status === 413) {
          reject(new Error("Geri bildirim isteği çok büyük. Ekran görüntüsünü küçültüp tekrar deneyin."));
          return;
        }
        if (status >= 500) {
          reject(new Error((serverError || `Geri bildirim sunucusunda hata oluştu (HTTP ${status}).`) + requestSuffix));
          return;
        }
        reject(new Error((serverError || `Geri bildirim servisi beklenmeyen bir HTTP ${status || "bilinmeyen"} yanıtı verdi.`) + requestSuffix));
      });
      res.on("error", reject);
    });
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("Geri bildirim servisine bağlanırken zaman aşımı oluştu.")));
    req.end(body);
  });
}

async function sendFeedbackThroughVercel(payload) {
  const {
    category = "Hata Bildirimi",
    subject = "",
    description = "",
    discordId = "",
    diagInfo = {},
    refCode = "",
    sysInfo = true,
    imageBase64 = null,
    imageFileName = "ekran_goruntusu.png",
  } = payload || {};

  const safeCategory = feedbackText(category, 80) || "Bilinmiyor";
  const safeSubject = feedbackText(subject, 80);
  const safeDescription = feedbackText(description, 700);
  const rawDiscordId = feedbackText(discordId, 32);
  const discordMatch = rawDiscordId.match(/^(?:<@!?(\d{17,20})>|(\d{17,20}))$/);
  if (rawDiscordId && !discordMatch) {
    throw new Error("Discord ID 17–20 rakamdan oluşmalı. Discord kullanıcı adını değil, Kullanıcı Kimliğini girin.");
  }
  const safeDiscordId = discordMatch ? (discordMatch[1] || discordMatch[2]) : "";
  if (!safeSubject || !safeDescription) throw new Error("Konu ve açıklama boş olamaz.");

  const allowedCategories = new Set([
    "Hata Bildirimi", "Özellik Önerisi", "Performans / FPS",
    "Tasarım / Arayüz", "Mod Uyumluluğu",
  ]);
  const categoryValue = allowedCategories.has(safeCategory) ? safeCategory : "Diğer";
  const safeRef = /^#?LMN-[A-Z0-9-]{4,24}$/i.test(String(refCode))
    ? String(refCode).slice(0, 32)
    : `#LMN-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

  const parts = [
    `Kategori: ${categoryValue}`,
    `Konu: ${safeSubject}`,
    `Açıklama:\n${safeDescription}`,
    safeDiscordId ? `İletişim Bilgileri: <@${safeDiscordId}>` : "İletişim Bilgileri: Belirtilmedi",
    `Takip kodu: ${safeRef}`,
  ];

  if (sysInfo) {
    const sys = analyzeSystem();
    parts.push([
      "Sistem bilgisi:",
      `RAM: ${feedbackText(sys.totalRamGb, 16)} GB (boş: ${feedbackText(sys.freeRamGb, 16)} GB)`,
      `CPU: ${feedbackText(sys.cpuModel, 120)} (${feedbackText(sys.cpuCores, 8)} çekirdek)`,
      `GPU: ${feedbackText(sys.gpuModel, 160)}`,
      `Ekran: ${feedbackText(sys.primaryDisplay && sys.primaryDisplay.width, 8)}×${feedbackText(sys.primaryDisplay && sys.primaryDisplay.height, 8)}`,
      `İşletim sistemi: ${feedbackText(sys.platform, 40)} (${feedbackText(sys.arch, 20)})`,
    ].join("\n"));
  }

  const safeDiag = diagInfo && typeof diagInfo === "object" ? diagInfo : {};
  const diagLines = [
    safeDiag.launcherVersion ? `Launcher: ${feedbackText(safeDiag.launcherVersion, 40)}` : "",
    safeDiag.installation ? `Kurulum: ${feedbackText(safeDiag.installation, 120)}` : "",
    safeDiag.ram ? `Bellek & Java: ${feedbackText(safeDiag.ram, 100)}` : "",
    safeDiag.gfx ? `Grafik & Dil: ${feedbackText(safeDiag.gfx, 100)}` : "",
  ].filter(Boolean);
  if (diagLines.length) parts.push("Tanılama özeti:\n" + diagLines.join("\n"));

  const message = parts.join("\n\n").slice(0, 3500);
  // Structured payload: Vercel builds a category-colored Discord Embed from
  // these fields. Keep `message` for backward compatibility with older clients.
  const requestPayload = {
    message,
    version: LAUNCHER_VERSION,
    refCode: safeRef,
    category: categoryValue,
    subject: safeSubject,
    description: safeDescription,
    discordId: safeDiscordId,
    diagnostics: diagLines.join("\n").slice(0, 1200),
  };

  if (imageBase64 && typeof imageBase64 === "string") {
    const match = imageBase64.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/i);
    if (!match) throw new Error("Ekran görüntüsü PNG, JPEG veya WEBP biçiminde olmalı.");
    const imageBuffer = Buffer.from(match[2], "base64");
    if (!imageBuffer.length || imageBuffer.length > MAX_FEEDBACK_IMAGE_BYTES) {
      throw new Error("Ekran görüntüsü en fazla 2 MB olabilir.");
    }
    requestPayload.screenshot = {
      dataBase64: imageBase64,
      fileName: feedbackText(imageFileName, 100) || "ekran_goruntusu.png",
    };
  }

  const result = await postFeedbackToVercel(requestPayload);
  return { ok: true, status: result.status, refCode: safeRef, message: result.message };
}

ipcMain.handle("send-feedback", async (_, payload) => {
  try { return await sendFeedbackThroughVercel(payload); }
  catch (e) {
    const message = feedbackErrorMessage(e, 320) || "Geri bildirim gönderimi sırasında açıklanamayan bir hata oluştu.";
    log(`Geri bildirim gönderme hatası: ${message}`);
    return { ok: false, error: message };
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// ── Oyun Süresi (Playtime) Kayıt / Yükle ─────────────────────────────────────
// ══════════════════════════════════════════════════════════════════════════════

function getPlaytimePath() {
  return path.join(P.DATA_DIR, "playtime.json");
}

function loadPlaytime() {
  try {
    const p = getPlaytimePath();
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, "utf8")) || {};
  } catch (e) {}
  // Varsayılan: 7 günlük sıfır veri
  const days = ["Pazartesi","Salı","Çarşamba","Perşembe","Cuma","Cumartesi","Pazar"];
  const shorts = ["P","S","Ç","P","C","C","P"];
  return { week: days.map((d,i) => ({ d, s: shorts[i], h: 0, p: "-" })), totalHours: 0, sessions: [] };
}

function savePlaytime(data) {
  try {
    const p = getPlaytimePath();
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify(data, null, 2), "utf8");
    return true;
  } catch (e) { return false; }
}

/** Oyun kapandığında çağrılır — o günün saatine ekler */
function recordSession(durationSeconds, installationName) {
  const hours = durationSeconds / 3600;
  const data = loadPlaytime();
  const now = new Date();
  // 0=Pazar → Türkçe sırası: 0=Pazartesi
  const jsDay = now.getDay(); // 0=Sun
  const trDay = jsDay === 0 ? 6 : jsDay - 1; // 0=Mon..6=Sun

  data.week[trDay].h = Math.round((data.week[trDay].h + hours) * 10) / 10;
  if (installationName) data.week[trDay].p = installationName;
  data.totalHours = Math.round(((data.totalHours || 0) + hours) * 10) / 10;

  // Son 50 oturumu tut
  if (!Array.isArray(data.sessions)) data.sessions = [];
  data.sessions.unshift({
    date: now.toLocaleDateString("tr-TR"),
    hours: Math.round(hours * 10) / 10,
    installation: installationName || "Bilinmiyor",
  });
  if (data.sessions.length > 50) data.sessions = data.sessions.slice(0, 50);

  savePlaytime(data);
  return data;
}

ipcMain.handle("load-playtime",    ()            => { try { return loadPlaytime(); }              catch (e) { return null; } });
ipcMain.handle("save-playtime",    (_, data)     => { try { return savePlaytime(data); }          catch (e) { return false; } });
ipcMain.handle("record-session",   (_, secs, nm) => { try { return recordSession(secs, nm); }     catch (e) { return null; } });

// Legacy IPC kept for compatibility only. It must never mutate shared
// assets/skins, usercache UUID mappings, a global active skin, or all profiles.
ipcMain.handle("save-active-skin", async () => ({
  ok: false,
  error: 'Global aktif skin kaydı kaldırıldı. PATCH38 görünümü sağlayıcı + UUID kimliğiyle ayrı kaydeder; Görünümler > Bu Görünümü Kullan işlemini kullan.'
}));


function getSkinDiagnostics(versionId = '', loader = '', username = '') {
  const jarPath = skinJarPath();
  const version = String(versionId || '').trim();
  const playerName = String(username || '').trim();
  let profile = null;
  let resolvedGameDir = P.MC_DIR;
  if (version && safeVersionId(version)) {
    try { profile = getModsProfile(version, loader); resolvedGameDir = profile.instanceDir; } catch (_) {}
  } else if (version && path.isAbsolute(version)) {
    // Compatibility for earlier diagnostics callers that passed a full gameDir.
    resolvedGameDir = path.resolve(version);
  }
  const customSkinPaths = profile && isSafeMinecraftUsername(playerName) ? getLocalSkinPaths(profile.instanceDir, playerName) : null;
  const skinLoaderJar = profile ? findEnabledCustomSkinLoader(profile.modsDir) : null;
  let customSkinFileExists = false;
  let customSkinValid = false;
  let customSkinHash = '';
  let customSkinLoadlistLocalFirst = false;
  let customSkinModel = "";
  let customSkinConfigExists = false;
  if (customSkinPaths) {
    try {
      const skinStat = fs.lstatSync(customSkinPaths.skinPath);
      customSkinFileExists = skinStat.isFile() && !skinStat.isSymbolicLink();
      if (customSkinFileExists) {
        const bytes = fs.readFileSync(customSkinPaths.skinPath);
        customSkinValid = isMinecraftSkinPng(bytes);
        customSkinHash = crypto.createHash('sha256').update(bytes).digest('hex');
      }
    } catch (_) {}
    try {
      const config = JSON.parse(fs.readFileSync(customSkinPaths.configPath, 'utf8'));
      customSkinConfigExists = true;
      customSkinLoadlistLocalFirst = Array.isArray(config.loadlist) && !!config.loadlist[0] && String(config.loadlist[0].name || '').toLowerCase() === 'localskin';
      customSkinModel = customSkinLoadlistLocalFirst ? String(config.loadlist[0].model || "auto") : "";
    } catch (_) {}
  }
  const optionsPath = path.join(resolvedGameDir, "options.txt");
  const resourcePackPath = path.join(P.MC_DIR, "resourcepacks", SKIN_RESOURCE_PACK_FILE);
  let active = null;
  try { active = loadSkinForIdentity(playerName, getSelectedAuthMode()); } catch (_) { active = null; }
  const activeHash = active && active.sha256 ? String(active.sha256) : "";
  let textureFiles = [];
  let textureHashDetails = [];
  let jarMeta = null;
  try {
    if (fs.existsSync(jarPath)) {
      const AdmZip = require("adm-zip");
      const zip = new AdmZip(jarPath);
      const entries = zip.getEntries();
      for (const entry of entries) {
        const name = entry.entryName;
        if (/\.png$/i.test(name)) {
          textureFiles.push(name);
          const bytes = entry.getData();
          textureHashDetails.push({ path: name, sha256: crypto.createHash("sha256").update(bytes).digest("hex") });
        } else if (name === "pack.mcmeta") {
          try { jarMeta = JSON.parse(entry.getData().toString("utf8")); } catch (_) {}
        }
      }
    }
  } catch (_) {}
  const matchingActiveTextures = activeHash ? textureHashDetails.filter(x => x.sha256 === activeHash).length : 0;
  let resourcePackTextureCount = 0;
  let resourcePackMatchesActive = false;
  let resourcePackEnabled = false;
  let resourcePackMetadata = null;
  try {
    if (fs.existsSync(resourcePackPath)) {
      const AdmZip = require("adm-zip");
      const resourceZip = new AdmZip(resourcePackPath);
      const resourceEntries = resourceZip.getEntries();
      resourcePackTextureCount = resourceEntries.filter(entry => /\.png$/i.test(entry.entryName)).length;
      resourcePackMatchesActive = !!(activeHash && resourceEntries.some(entry => {
        const entryName = String(entry.entryName || "").replace(/\\/g, "/");
        if (!/^assets\/minecraft\/textures\/entity\/(?:player\/(?:slim|wide)\/|(?:steve|alex)\.png$)/i.test(entryName) || !/\.png$/i.test(entryName)) return false;
        const bytes = entry.getData();
        return crypto.createHash("sha256").update(bytes).digest("hex") === activeHash;
      }));
      const metaEntry = resourceZip.getEntry("pack.mcmeta");
      if (metaEntry) { try { resourcePackMetadata = JSON.parse(metaEntry.getData().toString("utf8")); } catch (_) {} }
    }
    if (fs.existsSync(optionsPath)) {
      const currentOptions = fs.readFileSync(optionsPath, "utf8");
      const parsed = parseResourcePackList(currentOptions);
      resourcePackEnabled = parsed.valid && parsed.packs.includes(SKIN_RESOURCE_PACK_ENTRY);
    }
  } catch (_) {}
  const activeDisk = active && active.name ? inspectSkinFile(active.name) : null;
  const activeDiskHash = activeDisk && activeDisk.ok ? activeDisk.sha256 : null;
  const vanillaRuntime = resolveVanillaSkinRuntimeForLaunch(version, playerName, loader, getSelectedAuthMode());
  return {
    build: LAMANOR_BUILD_ID,
    profileId: profile ? profile.profileId : (version || 'legacy'),
    gameDirectory: resolvedGameDir,
    playerName: playerName || null,
    customSkinLoaderInstalled: !!skinLoaderJar,
    customSkinLoaderEnabled: !!skinLoaderJar,
    customSkinLoaderFile: skinLoaderJar ? skinLoaderJar.file : null,
    customSkinConfigPath: customSkinPaths ? customSkinPaths.configPath : null,
    customSkinConfigExists,
    customSkinLoadlistLocalFirst,
    customSkinModel,
    customSkinFilePath: customSkinPaths ? customSkinPaths.skinPath : null,
    customSkinFileExists,
    customSkinValid,
    customSkinSha256: customSkinHash || null,
    localSkinReady: !!(skinLoaderJar && customSkinFileExists && customSkinValid && customSkinLoadlistLocalFirst),
    vanillaRuntimeReady: !!vanillaRuntime.ok,
    vanillaRuntimeReason: vanillaRuntime.reason || null,
    vanillaRuntimeTextureCount: vanillaRuntime.jar && vanillaRuntime.jar.textureCount || 0,
    skinDirectory: P.SKINS_DIR,
    jarPath,
    resourcePackPath,
    activeSkin: active ? { name: active.name || null, model: active.model || null, version: active.vid || null, sha256: activeHash || null } : null,
    jarExists: fs.existsSync(jarPath),
    textureCount: textureFiles.length,
    textureHashCount: textureHashDetails.length,
    matchingActiveTextures,
    resourcePackExists: fs.existsSync(resourcePackPath),
    resourcePackTextureCount,
    resourcePackMatchesActive,
    resourcePackEnabled,
    resourcePackSha256: (() => { try { return crypto.createHash('sha256').update(fs.readFileSync(resourcePackPath)).digest('hex'); } catch (_) { return null; } })(),
    resourcePackVerified: !!(profile && active && active.resourcePackSha256 && verifyLocalSkinResourcePack(profile.instanceDir, active.resourcePackSha256).ok),
    resourcePackMetadata,
    activeDiskHash,
    activeDiskMatchesRecord: !!(activeHash && activeDiskHash && activeHash === activeDiskHash),
    sampleTextures: textureFiles.slice(0, 18),
    packFormat: resourcePackMetadata?.pack?.pack_format ?? (jarMeta && jarMeta.pack ? (jarMeta.pack.pack_format ?? jarMeta.pack.max_format) : null),
    packMetadata: resourcePackMetadata?.pack || (jarMeta && jarMeta.pack ? jarMeta.pack : null),
    optionsFileExists: fs.existsSync(optionsPath),
    note: "Görünüm kayıtları doğrulanmış Minecraft UUID'siyle Lamanor Skin Network'te saklanır. Global active_skin.json veya usercache toplu kopyalama kullanılmaz. Paper sunucularındaki Lamanor Skin Bridge, her oyuncunun imzalı textures profilini UUID üzerinden çözer; standart Vanilla istemcileri de sunucu köprüsü sayesinde skin'i görür."
  };
}

ipcMain.handle("skin-diagnostics", (_event, versionId, loader, username) => getSkinDiagnostics(versionId, loader, username));

ipcMain.handle("load-active-skin", () => {
  try {
    const mode = getSelectedAuthMode();
    if (mode === 'yggdrasil') {
      const activeAccount = yggdrasilAccounts.status().active;
      if (!activeAccount) return null;
      return skinProfileStore.load({ providerId: activeAccount.id, uuid: activeAccount.uuid, username: activeAccount.username });
    }
    if (mode === 'microsoft') {
      const account = minecraftAccount.status();
      if (!account.connected || !account.uuid) return null;
      return skinProfileStore.load({ providerId: 'microsoft', uuid: account.uuid, username: account.username });
    }
    // Offline profiles are keyed by their OfflinePlayer UUID derived from the
    // launcher's last saved username. The legacy global active_skin.json is never read.
    const settings = readSettings();
    const offlineName = String(settings.last_username || '').trim();
    if (!SAFE_USERNAME.test(offlineName)) return null;
    return skinProfileStore.load(resolveSkinIdentity(offlineName, 'offline'));
  } catch (_) { return null; }
});



let launcherMinimizedForGame = false;

function getWindowsGpuDiagnostics() {
  if (process.platform !== "win32") return { available: false, adapters: [], note: "Windows dışında GPU tanısı alınmadı." };
  const command = 'Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion,DriverDate,PNPDeviceID,Status,ConfigManagerErrorCode,VideoModeDescription | ConvertTo-Json -Compress';
  try {
    const raw = execFileSync("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", command], {
      encoding: "utf8", windowsHide: true, timeout: 8000, stdio: ["ignore", "pipe", "ignore"]
    }).trim();
    if (!raw) return { available: false, adapters: [], note: "Windows ekran bağdaştırıcısı bilgisi boş döndü." };
    const parsed = JSON.parse(raw);
    const adapters = (Array.isArray(parsed) ? parsed : [parsed]).map(item => ({
      name: String(item.Name || "Bilinmeyen bağdaştırıcı"),
      driverVersion: String(item.DriverVersion || "Bilinmiyor"),
      driverDate: String(item.DriverDate || "Bilinmiyor"),
      status: String(item.Status || "Bilinmiyor"),
      configManagerErrorCode: item.ConfigManagerErrorCode == null ? null : (Number.isFinite(Number(item.ConfigManagerErrorCode)) ? Number(item.ConfigManagerErrorCode) : null),
      videoMode: String(item.VideoModeDescription || "Bilinmiyor"),
      pnpDeviceId: String(item.PNPDeviceID || "")
    }));
    const generic = adapters.some(item => /Microsoft Basic Display Adapter|Microsoft Remote Display Adapter|Standard VGA Graphics Adapter/i.test(item.name));
    const deviceError = adapters.some(item => item.configManagerErrorCode != null && item.configManagerErrorCode !== 0);
    return { available: true, adapters, genericDriverDetected: generic, deviceErrorDetected: deviceError };
  } catch (error) {
    return { available: false, adapters: [], note: `GPU tanısı alınamadı: ${error.message}` };
  }
}
function isOpenGlDriverError(text) {
  return /GLFW error 65542|WGL:\s*The driver does not appear to support OpenGL|OpenGL is not supported/i.test(String(text || ""));
}
async function showOpenGlHelpDialog(gpuInfo, logFile, javaExe) {
  const adapters = (gpuInfo?.adapters || []).map(x => `${x.name} | sürücü ${x.driverVersion} | tarih ${x.driverDate} | durum ${x.status} | aygıt kodu ${x.configManagerErrorCode ?? "bilinmiyor"}`).join("\n") || "Ekran kartı bilgisi alınamadı.";
  const javaPath = javaExe || "Java yolu alınamadı.";
  const detail = `Minecraft Java Edition, Windows grafik sürücüsünden ihtiyaç duyduğu OpenGL bağlamını alamadı. Bu hata çoğunlukla üretici ekran kartı sürücüsünün eksik/bozuk olması, Windows'un genel görüntü sürücüsüne düşmesi, yanlış GPU'nun seçilmesi veya donanımın bu Minecraft sürümünün grafik gereksinimini karşılamaması nedeniyle oluşur.\n\nAlgılanan ekran bağdaştırıcıları:\n${adapters}\n\nMinecraft için kullanılan Java:\n${javaPath}\n\nÇözüm sırası:\n1. Aygıt Yöneticisi > Görüntü bağdaştırıcıları bölümünde gerçek NVIDIA/AMD/Intel GPU modelini doğrulayın. Microsoft Basic Display Adapter görünüyorsa üretici sürücüsü kurulu değildir.\n2. Sürücüyü Windows Update'in isteğe bağlı sürücülerinden değil, GPU üreticisinin veya dizüstü bilgisayar üreticisinin resmî destek sayfasından kurun; ardından Windows'u yeniden başlatın.\n3. Hem entegre hem harici GPU varsa Windows Ayarları > Sistem > Ekran > Grafik bölümüne bu Java dosyasını ekleyip Yüksek performans GPU'sunu seçin.\n4. Uzak Masaüstü/sanal makine kullanılıyorsa fiziksel GPU hızlandırmasının oturuma sunulduğunu doğrulayın.\n5. Donanım Minecraft sürümünün gerekli OpenGL özelliklerini desteklemiyorsa sürücü güncellemesi tek başına yeterli olmaz; uyumlu bir Minecraft sürümü gerekir.\n\nOyun günlüğü: ${logFile || "Lamanor Launcher günlük klasörü"}\n\nJava klasörüne internetten opengl32.dll indirmeyin veya kopyalamayın. Bu dosya grafik sürücüsünün yerini tutmaz ve oyunu daha kararsız/güvensiz hâle getirebilir. Resmî Minecraft sürücü yardımı: https://aka.ms/mcdriver`;
  try {
    const result = await dialog.showMessageBox(mainWindow || undefined, {
      type: "warning",
      title: "Minecraft OpenGL sürücüsü başlatılamadı",
      message: "Minecraft bu bilgisayarda kullanılabilir OpenGL desteği bulamadı.",
      detail,
      buttons: ["Resmî Minecraft yardımını aç", "Kapat"],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    });
    if (result.response === 0) await shell.openExternal("https://aka.ms/mcdriver");
  } catch (error) { log(`OpenGL yardım penceresi açılamadı: ${error.message}`); }
}

ipcMain.handle("launch-minecraft", async (_, payload) => {
  if (mandatoryUpdatePending) throw new Error("Lamanor Launcher için zorunlu güncelleme bekliyor. Güncellemeyi indirip kurmadan Minecraft başlatılamaz.");
  const vid = String(payload?.vid || "");
  if (!vid || !safeVersionId(vid)) throw new Error("Geçersiz sürüm kimliği");
  let username = String(payload?.username || "");
  const ramMb = Number(payload?.ramMb) || 6144;
  const settings = readSettings();
  try {
    let minecraftSession = null;
    let authlibInjectorJar = '';
    let authlibInjectorMetadataBase64 = '';
    const selectedAuthMode = getSelectedAuthMode();
    if (selectedAuthMode === 'microsoft') {
      progress('auth', 'Microsoft hesabı doğrulanıyor', 1);
      try {
        minecraftSession = await minecraftAccount.refreshMinecraftSession();
        const onlineIdentity = resolveOnlineLaunchIdentity(minecraftSession);
        username = onlineIdentity.username;
        log(`[AUTH] Microsoft/Minecraft çevrimiçi oturumu hazır: ${onlineIdentity.username} (${onlineIdentity.uuid}). Erişim jetonu günlük dosyasına yazılmadı.`);
      } catch (authError) {
        throw new Error(`Seçili Microsoft hesabı oyun başlatılmadan önce yenilenemedi. Çevrimdışı hesaba sessizce düşülmedi: ${authError.message}`);
      }
    } else if (selectedAuthMode === 'yggdrasil') {
      progress('auth', 'Alternatif skin hesabı doğrulanıyor', 1);
      try {
        minecraftSession = await yggdrasilAccounts.getLaunchSession();
        const onlineIdentity = resolveOnlineLaunchIdentity(minecraftSession);
        username = onlineIdentity.username;
        const agent = await authlibInjector.ensure(minecraftSession.apiRoot);
        authlibInjectorJar = agent.path;
        authlibInjectorMetadataBase64 = agent.metadataBase64;
        log(`[AUTH] ${minecraftSession.providerName} oturumu hazır: ${onlineIdentity.username} (${onlineIdentity.uuid}). Token loglanmadı; doğrulanmış authlib-injector kullanılacak.`);
      } catch (authError) {
        throw new Error(`Seçili alternatif hesap doğrulanamadı. Çevrimdışı veya Microsoft hesaba sessizce düşülmedi: ${authError.message}`);
      }
    } else {
      log('[AUTH] Çevrimdışı/legacy hesap modu seçili; bağlı çevrimiçi hesaplar kullanılmayacak.');
    }

    // Minecraft'ın ortak indirme deposu .minecraft altında kalır; mods/config
    // ise seçili sürüm + loader profiline ayrılır. Dünyalar, ekran görüntüleri,
    // resourcepacks, shaderpacks ve günlükler profil klasörüne junction/symlink
    // ile bağlanır; mevcut kullanıcı verisi kopyalanmadan paylaşılmaya devam eder.
    const profile = ensureProfileLayout({
      mcRoot: P.MC_DIR,
      dataRoot: path.join(P.DATA_DIR, "instances"),
      versionId: vid,
      loader: payload?.loader || ""
    });
    log(`[INSTANCE] Profil hazır: ${profile.profileId}; mods=${profile.modsDir}; config=${profile.configDir}; legacyMods=${profile.copiedLegacyMods}`);

    // Kimlik doğrulaması yukarıda yapıldı; burada seçili profilin oyun dosyaları hazırlanır.
    progress("verify", "Sürüm doğrulanıyor", 3);
    const { merged, chain } = await ensureVersionInstalled(vid, "progress");

    progress("natives", "Natives hazırlanıyor", 96);
    const nativesDir = await extractNatives(vid);

    const requiredMajor = javaRequiredMajor(merged);
    progress("java", `Java ${requiredMajor} hazırlanıyor`, 97);

    // Önce payload'daki javaExe'yi dene; yetersizse veya yoksa ensureJavaForVersion
    // Otomatik seçili ise explicitJavaExe = null
    const explicitJavaExe = payload?.javaExe && fs.existsSync(String(payload.javaExe))
      ? String(payload.javaExe) : null;

    let javaExe;
    try {
      javaExe = await ensureJavaForVersion(requiredMajor, explicitJavaExe);
    } catch (installErr) {
      throw new Error(`Java ${requiredMajor} bulunamadı ve indirilemedi: ${installErr.message}`);
    }

    // GUI çalıştırması için javaw tercih et (konsol penceresi açılmasın)
    try {
      const javawSibling = path.join(path.dirname(javaExe), "javaw.exe");
      if (/java\.exe$/i.test(javaExe) && fs.existsSync(javawSibling)) javaExe = javawSibling;
    } catch (e) {}

    const assetsDirForLaunch = merged.assets === "legacy"
      ? path.join(P.ASSETS_DIR, "virtual", "legacy") : P.ASSETS_DIR;

    const launchSkinIdentity = resolveSkinIdentity(username, selectedAuthMode, minecraftSession);
    const launchSkinRecord = skinProfileStore.load(launchSkinIdentity);
    log(`[SKIN-IDENTITY] Launch identity: provider=${launchSkinIdentity.providerId}; uuid=${launchSkinIdentity.uuid}; player=${launchSkinIdentity.username}; storedSkin=${Boolean(launchSkinRecord)}.`);
    const vanillaSkinRuntime = resolveVanillaSkinRuntimeForLaunch(
      vid, username, profile.loader, selectedAuthMode, launchSkinIdentity
    );
    const includeVanillaSkinJar = vanillaSkinRuntime.ok === true;
    let vanillaSkinPack = { ok: false, error: 'Bu oturum için Vanilla yerel skin paketi kullanılmıyor.' };
    if (includeVanillaSkinJar) {
      try {
        vanillaSkinPack = await ensureVanillaSkinResourcePackForLaunch(vid, profile, vanillaSkinRuntime.activeSkin);
        if (vanillaSkinPack.ok) {
          log(`[SKIN-LAUNCH] Vanilla skin resource pack doğrulandı ve etkin: textures=${vanillaSkinPack.textureCount}; sha256=${vanillaSkinPack.sha256}`);
        } else {
          log(`[SKIN-LAUNCH] Vanilla skin resource pack kullanılamadı; doğrulanmış classpath JAR yedeği kullanılacak: ${vanillaSkinPack.error}`);
        }
      } catch (skinPackError) {
        vanillaSkinPack = { ok: false, error: skinPackError.message };
        log(`[SKIN-LAUNCH] Vanilla skin resource pack hazırlanamadı; classpath JAR yedeği kullanılacak: ${skinPackError.message}`);
      }
      log(`[SKIN-LAUNCH] Vanilla fallback skin runtime doğrulandı: ${vanillaSkinRuntime.jar.textureCount} JAR dokusu; Minecraft sürümü ve oyuncu adı eşleşiyor.`);
    }

    const plan = buildLaunchPlan(vid, {
      merged, chain, nativesDir, assetsDirForLaunch,
      username, ramMb, gameDir: profile.instanceDir,
      // Classpath runtime yalnızca doğrulanmış offline Vanilla fallback için açılır.
      // Microsoft/Yggdrasil oturumlarında veya modlu profillerde skin JAR enjekte edilmez.
      includeSkinJar: includeVanillaSkinJar,
      minecraftSession,
      authlibInjectorJar,
      authlibInjectorMetadataBase64,
      extraArgs: payload?.extraArgs,
      fullscreen: Boolean(payload?.fullscreen),
      windowWidth:  Number(payload?.windowWidth)  || 1280,
      windowHeight: Number(payload?.windowHeight) || 720,
      javaExe,
    });

    // Dil: yalnızca launcher dil seçimi değiştiyse yazılır; ses kaydırıcıları,
    // tam ekran ve grafik tercihleri gibi tüm kullanıcı ayarları korunur.
    const targetLang = payload?.language || settings.language || "Türkçe";
    let appliedLang = null;
    try { appliedLang = patchMinecraftOptions(targetLang, profile.instanceDir); }
    catch (e) { log(`options.txt güncellenemedi: ${e.message}`); }

    // Grafik ayarları burada uygulanmaz: kullanıcı ayarları her açılışta
    // ezilmesin diye yalnızca Ayarlar ekranındaki "Düşük grafik modu"
    // anahtarı değiştirildiğinde uygulanır (apply-graphics-settings IPC).

    // PATCH38: never read a global active_skin.json while launching. Resolve
    // one skin record from the exact authenticated provider + UUID. A different
    // player/account cannot inherit the last selected user's texture.
    if (selectedAuthMode === 'microsoft') {
      log('[SKIN-LAUNCH] Microsoft profile identity is authoritative. No local texture is copied over the online profile.');
    } else if (selectedAuthMode === 'yggdrasil' || selectedAuthMode === 'offline') {
      if (profile.loader === 'vanilla') {
        if (selectedAuthMode === 'yggdrasil') {
          log(`[SKIN-LAUNCH] ${minecraftSession?.providerName || 'Ely.by'} UUID profile is authoritative for Vanilla. Its skin must be selected on the provider and the server must support Ely.by skins for other clients.`);
        } else if (vanillaSkinRuntime.ok) {
          log('[SKIN-LAUNCH] Vanilla local default-texture fallback exists, but it is not a player/profile skin and cannot change multiplayer identity.');
        } else {
          log(`[SKIN-LAUNCH] Vanilla has no identity-scoped player skin engine: ${vanillaSkinRuntime.reason || 'no matching profile record'}`);
        }
      } else if (launchSkinRecord && launchSkinRecord.base64) {
        try {
          const selectedBase64 = launchSkinRecord.model === 'slim' && launchSkinRecord.base64Slim
            ? launchSkinRecord.base64Slim : launchSkinRecord.base64;
          const skinBuffer = decodeBase64Png(selectedBase64, 100);
          if (!isMinecraftSkinPng(skinBuffer)) throw new Error('Kimliğe bağlı skin PNG doğrulanamadı.');
          const primaryProvider = launchSkinIdentity.providerId === 'ely.by' || launchSkinIdentity.providerId === 'littleskin'
            ? launchSkinIdentity.providerId : 'mojang';
          const ensured = await ensureCustomSkinLoaderForProfile(profile, String(vid));
          if (!ensured || !ensured.mod || !ensured.mod.enabled) throw new Error('CustomSkinLoader seçili profile etkin kurulmadı.');
          const localSkin = writeLocalSkinForProfile(profile, username, skinBuffer, launchSkinRecord.model || 'classic', primaryProvider);
          const diagnostics = getSkinDiagnostics(vid, profile.loader, username);
          if (!diagnostics.localSkinReady) throw new Error('CustomSkinLoader LocalSkin son doğrulaması başarısız.');
          log(`[SKIN-LAUNCH] UUID-scoped LocalSkin applied: provider=${launchSkinIdentity.providerId}; uuid=${launchSkinIdentity.uuid}; profile=${profile.profileId}; player=${username}; sha256=${localSkin.sha256}. Local override is client-only; server-wide skin comes from the provider/server.`);
        } catch (skinError) {
          log(`[SKIN-LAUNCH] Identity-scoped skin could not be applied locally: ${skinError.stack || skinError.message}`);
        }
      } else {
        log(`[SKIN-LAUNCH] No skin selection exists for ${launchSkinIdentity.providerId}/${launchSkinIdentity.uuid}; no other player's/global skin will be used.`);
      }
    }
    try {
      if (includeVanillaSkinJar && vanillaSkinPack && vanillaSkinPack.ok) {
        const state = setSkinResourcePackForGameDirectory(profile.instanceDir, true);
        if (!state.enabled) throw new Error('Kimliğe özel Vanilla fallback pack etkinleştirilemedi.');
      } else {
        setSkinResourcePackForGameDirectory(profile.instanceDir, false);
      }
    } catch (skinPackStateError) { log(`[SKIN-LAUNCH] Vanilla skin pack durumu uygulanamadı: ${skinPackStateError.message}`); }

    const gpuDiagnostics = getWindowsGpuDiagnostics();
    log(`Minecraft GPU tanısı: ${JSON.stringify(gpuDiagnostics)}`);
    if (gpuDiagnostics.genericDriverDetected) {
      log("UYARI: Windows genel görüntü sürücüsü algılandı; bu sürücü Minecraft'ın OpenGL gereksinimini karşılamayabilir.");
    }
    log(`Minecraft başlatılıyor: ${vid} | ${username} | auth=${minecraftSession?.authMode || 'offline/legacy'} | ${ramMb}MB | Java: ${javaExe} (major ${detectJavaMajor(javaExe)}) | natives: ${nativesDir}`);

    const gameLogFile = path.join(P.LOGS_DIR, `game-${vid}-${Date.now()}.log`);
    const logStream = fs.createWriteStream(gameLogFile, { flags: "a" });
    const gameStartedAt = Date.now();

    const proc = spawn(javaExe, plan.args, {
      cwd: profile.instanceDir,
      detached: false,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    let tail = [];
    let openGlFailureDetected = false;
    const capture = (d) => {
      const s = d.toString();
      logStream.write(s);
      sendToRenderer("game-log", s);
      if (isOpenGlDriverError(s)) openGlFailureDetected = true;
      for (const line of s.split(/\r?\n/)) {
        if (line.trim()) { tail.push(line); if (tail.length > 60) tail.shift(); }
      }
    };
    proc.stdout.on("data", capture);
    proc.stderr.on("data", capture);
    proc.on("error", (err) => {
      log(`Süreç hatası: ${err.message}`);
      sendToRenderer("launch-error", { message: `Java başlatılamadı: ${err.message}` });
      logStream.end();
    });
    proc.on("close", (code) => {
      logStream.end();
      const sessionSeconds = Math.max(0, Math.round((Date.now() - gameStartedAt) / 1000));
      log(`Oyun kapandı: ${vid} (kod ${code}, süre ${sessionSeconds} sn)`);
      const tailText = tail.join("\n");
      if (isOpenGlDriverError(tailText)) openGlFailureDetected = true;
      sendToRenderer("game-exited", { code, logFile: gameLogFile, tail, sessionSeconds, vid });
      if (openGlFailureDetected) {
        log("Minecraft OpenGL/GLFW 65542 sürücü hatası algılandı; kullanıcıya resmî çözüm yönergesi gösteriliyor.");
        setTimeout(() => showOpenGlHelpDialog(gpuDiagnostics, gameLogFile, javaExe), 250);
      }

      // Gerçek oturum süresini oyun süresi istatistiklerine işle
      try { if (sessionSeconds >= 5) recordSession(sessionSeconds, vid); } catch (e) {}

      // Oyun kapandıktan sonra options.txt'ten overrideWidth/Height'ı temizle.
      // Minecraft bazı sürümlerde kapanışta bu değerleri sıfıra geri yazar (0×0 bug).
      // fullscreen:false da tekrar yazılır çünkü Minecraft bazı durumlarda onu değiştirir.
      // Kullanıcının ses/grafik/dil ayarlarına DOKUNULMAZ.
      try {
        const optPath = path.join(profile.instanceDir, "options.txt");
        if (fs.existsSync(optPath)) {
          let optLines = fs.readFileSync(optPath, "utf8").split(/\r?\n/);
          let changed = false;
          optLines = optLines.map(l => {
            if (l.startsWith("fullscreen:") && l !== "fullscreen:false") { changed = true; return "fullscreen:false"; }
            return l;
          }).filter(l => {
            const rm = l.startsWith("overrideWidth:") || l.startsWith("overrideHeight:");
            if (rm) changed = true;
            return !rm;
          });
          if (changed) {
            const tmp = optPath + ".part";
            fs.writeFileSync(tmp, optLines.join("\r\n") + "\r\n", "utf8");
            fs.renameSync(tmp, optPath);
            log("Oyun kapandı: options.txt pencere modu korundu (fullscreen:false, overrideWidth/Height temizlendi)");
          }
        }
      } catch (e) { log(`Oyun sonrası options.txt temizleme hatası: ${e.message}`); }

      // Launcher'ı geri getir
      if (launcherMinimizedForGame) {
        launcherMinimizedForGame = false;
        try { mainWindow?.show(); mainWindow?.restore(); mainWindow?.focus(); } catch (e) {}
      }
    });

    // Oyun süreci gerçekten başladı → arayüze %100 + ÇALIŞIYOR bildir
    sendToRenderer("game-started", {
      pid: proc.pid, vid, javaExe, javaMajor: detectJavaMajor(javaExe),
      language: appliedLang, classpathCount: plan.classpathCount,
    });

    // "Oyun açılınca küçült" = launcher'ı tamamen kapat (hide), oyun kapanınca geri aç.
    // "Arka plan hareketi" değil — bu launcher'ın tray'de gizli kalmasıdır.
    const shouldClose = payload?.minimize_on_launch !== undefined
      ? Boolean(payload.minimize_on_launch)
      : settings.minimize_on_launch !== false;
    if (shouldClose) {
      launcherMinimizedForGame = true;
      try { mainWindow?.hide(); } catch (e) {}
    }

    return {
      pid: proc.pid,
      javaExe,
      javaMajor: detectJavaMajor(javaExe),
      nativesDir,
      classpathCount: plan.classpathCount,
    };
  } catch (e) {
    log(`Başlatma hatası (${vid}): ${e.message}`);
    sendToRenderer("launch-error", { message: e.message });
    throw e;
  }
});

// ── Hata ayıklama / otomatik doğrulama dışa aktarımları ──────────────
if (process.env.LANOR_EXPORT === "1") {
  module.exports = {
    P, resolveVersionMeta, ensureVersionInstalled, extractNatives,
    buildLaunchPlan, findJavaFor, detectJavaMajor, getInstalledVersions,
    loadVersionManifest, ensureVersionJson,
    patchMinecraftOptions, readSettings, listSkins, saveSkinFile, deleteSkinFile,
    __skinJarForTest: createLocalSkinRuntimeJar,
    __skinDiagnosticsForTest: getSkinDiagnostics,
    __packFormatForTest: packFormatForVersion,
    __applyActiveSkinBuffers: applyActiveSkinBuffers,
    updateSettings,
    seedDefaultSkinsForTest: seedDefaultSkins,
    __mavenPathForTest: mavenArtifactPathFromName,
    __normalizeLibsForTest: normalizeLoaderLibraries,
    __forgeBuildForTest: forgeBuildFor,
    __neoforgeVersionForTest: neoforgeVersionFor,
    __installLoaderForTest: installLoaderVersion,
    __ensureJavaForTest: ensureJavaForVersion,
    __buildClasspathForTest: buildClasspath,
    __modrinthSearchForTest: modrinthSearch,
    __modrinthGetVersionsForTest: modrinthGetVersions,
    __modrinthInstallForTest: modrinthInstallProject,
    __isMinecraftSkinPngForTest: isMinecraftSkinPng,
    __writeLocalSkinForProfileForTest: writeLocalSkinForProfile,
    __ensureCustomSkinLoaderForProfileForTest: ensureCustomSkinLoaderForProfile,
    __getSkinDiagnosticsForTest: getSkinDiagnostics,
    __verifyLocalSkinRuntimeJarForTest: verifyLocalSkinRuntimeJar,
    __resolveVanillaSkinRuntimeForLaunchForTest: resolveVanillaSkinRuntimeForLaunch,
  };
}
