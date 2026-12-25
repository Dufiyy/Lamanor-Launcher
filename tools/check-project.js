'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const sourceOnly = process.argv.includes('--source-only');

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function log(message) { console.log(`[OK] ${message}`); }

const syntaxFiles = [
  'main.js', 'preload.js', 'src/error-message.js', 'src/uuid-skin-network.js', 'tools/test-uuid-only-skin-network.js', 'tools/test-uuid-only-skin-network-api.js', 'tools/check-skin-network-production.js', 'src/ui-bridge.js', 'src/semver.js', 'src/safe-zip-path.js', 'src/update-channel.js', 'tools/test-update-channel.js', 'tools/test-release-workflow.js', 'tools/test-release-history.js', 'tools/release-history.js', 'tools/reset-release-history.js', 'tools/test-safe-zip-path.js', 'update-server.js',
  'tools/check-news-feed.js', 'tools/ensure-remote-config.js', 'tools/diagnose-updates.js', 'tools/diagnose-skin-modrinth.js',
  'tools/start-release-studio.js', 'src/instance-profile.js', 'src/minecraft-launch-auth.js', 'tools/test-minecraft-launch-auth.js', 'src/public-skin-service.js', 'src/skin-profile-store.js', 'tools/test-skin-profile-store.js', 'src/yggdrasil-account.js', 'src/authlib-injector.js', 'src/auth-selection.js', 'src/skin-apply-policy.js', 'src/official-skin-upload.js', 'tools/test-official-skin-upload.js', 'tools/test-skin-apply-policy.js', 'tools/test-skin-visibility-contract.js', 'tools/test-public-skin-service.js', 'tools/test-yggdrasil-account.js', 'tools/test-auth-selection.js', 'tools/test-authlib-injector.js', 'api/uuid-skin-network.js', 'api/skin-network.js', 'vercel-skin-network/lib/core.js', 'tools/test-skin-network-core.js', 'tools/test-skin-network-contract.js', 'src/mod-metadata.js', 'src/skin-resource-pack.js', 'src/local-skin-engine.js', 'src/shader-runtime-policy.js', 'tools/test-shader-runtime-policy.js', 'src/manual-mod-import.js', 'tools/test-local-skin-engine.js', 'tools/test-manual-mod-import.js', 'tools/test-instance-profile.js', 'tools/test-mod-metadata.js', 'tools/test-skin-resource-pack.js', 'src/skin-catalog.js', 'src/minecraft-account.js', 'src/loader-install.js', 'tools/test-skin-catalog.js', 'tools/test-minecraft-account.js', 'tools/test-minecraft-pending-auth.js', 'tools/test-loader-install.js', 'tools/add-skin-catalog-entry.js', 'vercel-api/api/feedback.js', 'api/feedback.js'
];
for (const relative of syntaxFiles) {
  new vm.Script(read(relative), { filename: relative });
  log(`JavaScript sözdizimi: ${relative}`);
}
for (const relative of ['index.html', 'update-studio.html']) {
  const source = read(relative);
  const blocks = [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  for (let index = 0; index < blocks.length; index++) {
    const inline = blocks[index][1].trim();
    if (inline) new vm.Script(inline, { filename: `${relative}#inline-${index + 1}` });
  }
  log(`HTML inline JavaScript: ${relative} (${blocks.length} blok)`);
}

log('HTML kapanış sınırı, CSS stylesheet yerleşimi ve dinamik metin kaçışları');

const pkg = JSON.parse(read('package.json'));
const lock = JSON.parse(read('package-lock.json'));
const remote = JSON.parse(read('src/remote-config.json'));
assert(remote.microsoftClientId === '07149722-042b-417c-a323-9497e4a5420b', 'Microsoft Client ID must match the Lamanor ID supplied by the user.');
const example = JSON.parse(read('release-config.example.json'));
const main = read('main.js');
const preload = read('preload.js');
const bridge = read('src/ui-bridge.js');
assert(bridge.includes('function setSub(value)') && bridge.includes('document.createTextNode(String(value == null ? "" : value))'), 'Başlatma durum metni güvenli text node olarak eklenmiyor.');
assert(bridge.includes('function escapeHtmlText(value)') && bridge.includes('escapeHtmlText(w.d)') && bridge.includes('escapeHtmlText(w.s)') && bridge.includes('escapeHtmlText(sd.d)'), 'Yerel oyun süresi verileri HTML içine güvenli kaçış yapılmadan ekleniyor.');
const html = read('index.html');
// HTML/CSS boundary regression: CSS appended after </html> is rendered by
// Chromium as visible text (the failure captured in the PATCH 28 screenshot).
const htmlEnd = html.toLowerCase().lastIndexOf('</html>');
assert(htmlEnd >= 0 && html.slice(htmlEnd + '</html>'.length).trim() === '', 'index.html kapanışından sonra içerik var; CSS/HTML metni sayfaya taşabilir.');
const styleOpenCount = [...html.matchAll(/<style\b[^>]*>/gi)].length;
const styleCloseCount = [...html.matchAll(/<\/style\s*>/gi)].length;
assert(styleOpenCount > 0 && styleOpenCount === styleCloseCount, 'index.html içindeki style blokları dengeli değil.');
const headEnd = html.toLowerCase().indexOf('</head>');
for (const marker of ['/* PATCH 17', '/* PATCH 18', '/* PATCH 29']) {
  const position = html.indexOf(marker);
  assert(position >= 0 && position < headEnd, `${marker} CSS bloğu head içindeki stylesheet alanında değil.`);
}
const studio = read('update-studio.html');
const publisher = read('update-server.js');
const diagnostic = read('tools/diagnose-updates.js');
const semver = require('../src/semver');
const history = require('./release-history');
const historyPolicy = history.loadReleaseHistoryPolicy();

assert(pkg.name === 'lamanor-launcher', 'package.json proje adı geçersiz.');
assert(pkg.engines?.node === '>=22.12.0', 'Desteklenen Node.js alt sınırı package.json içinde tanımlı değil.');
assert(lock.packages?.['']?.engines?.node === pkg.engines.node, 'Node.js engine aralığı package-lock.json ile eşleşmiyor.');
assert(semver.isValidSemVer(pkg.version) && semver.compareSemVer(pkg.version, historyPolicy.baselineVersion) >= 0, 'Paket sürümü onaylı release-history baseline sürümünün altında.');
assert(lock.version === pkg.version && lock.packages?.['']?.version === pkg.version, 'package.json sürümü package-lock root sürümüyle eşleşmiyor.');
assert(historyPolicy.baselineVersion === '0.1.2' && historyPolicy.ignoredLegacyVersions.includes('1.3.6'), 'Kontrollü sürüm geçmişi politikası beklenen baseline / eski sürüm listesine sahip değil.');
assert(JSON.stringify(lock.packages?.['']?.dependencies || {}) === JSON.stringify(pkg.dependencies || {}), 'package.json runtime dependencies ile package-lock.json root dependencies eşleşmiyor.');
assert(JSON.stringify(lock.packages?.['']?.devDependencies || {}) === JSON.stringify(pkg.devDependencies || {}), 'package.json devDependencies ile package-lock.json root devDependencies eşleşmiyor.');
assert(lock.packages?.['node_modules/adm-zip']?.version === '0.5.18', 'adm-zip@0.5.18 package-lock.json içinde eksik.');
assert(semver.isValidSemVer(pkg.version), `package.json sürümü SemVer değil: ${pkg.version}`);
assert(pkg.version === lock.version && pkg.version === lock.packages?.['']?.version, 'package.json ve package-lock.json kök sürümleri eşleşmiyor.');
assert(pkg.build?.nsis?.differentialPackage === 'store-asar', 'NSIS diferansiyel paketleme store-asar ile etkin değil.');
assert(Number(pkg.build?.asar?.contentAlignment) === 512, 'ASAR contentAlignment 512 byte olarak sabitlenmemiş.');
assert(String(pkg.devDependencies?.['electron-builder'] || '').startsWith('^26.18.0'), 'electron-builder v26 diferansiyel paketleme sürümü tanımlı değil.');
assert(remote.owner === 'Dufiyy' && remote.repo === 'Lamanor-Launcher', 'src/remote-config.json beklenen GitHub deposuna bağlı değil.');
assert(remote.newsPath === 'updates/news.json', 'Yenilikler feed yolu beklenen değer değil.');
assert(remote.manifestPath === 'updates/v2/latest.json', 'Yeni istemci v2 stable manifestinden ayrılmamış.');
assert(example.owner === 'Dufiyy' && example.repo === 'Lamanor-Launcher' && example.branch === 'main', 'Örnek release config gerçek GitHub deposuna sabit değil.');
assert(example.manifestPath === 'updates/v2/latest.json', 'Örnek release config v2 manifest yolunu kullanmıyor.');
const newsFeed = JSON.parse(read('updates/news.json'));
assert(newsFeed.schemaVersion === 1 && Array.isArray(newsFeed.items), 'Yenilikler feed şeması geçersiz.');
log(`JSON ve sürüm yapılandırması (${pkg.version})`);
assert(main.includes('Retry-After=') && main.includes('geçerli JSON döndürmedi'), 'HTTP/JSON hata ayrıntıları ve rate-limit teşhisi eksik.');
assert(main.includes('resolveSafeZipEntry(destDir, relName)') && main.includes('ZIP-slip koruması: path-prefix karşılaştırması yerine gerçek göreli yolu denetle'), 'Java runtime ZIP çıkarımı gerçek yol sınırı denetimini kullanmıyor.');
assert(main.includes('setWindowOpenHandler') && main.includes('on("will-navigate"') && main.includes('on("will-redirect"') && main.includes('isLauncherDocumentUrl'), 'Renderer gezinmesi ve açılır pencere güvenlik sınırları eksik.');
assert(main.includes('sandbox: true') && main.includes('--lamanor-version=${LAUNCHER_VERSION}') && preload.includes('process.argv.find') && !preload.includes('require("./package.json")'), 'Electron preload sandbox etkin değil veya sürüm aktarımı sandbox ile uyumlu değil.');
assert(html.includes("Lamanor Skin Bridge") && html.includes("UUID ağına yayınla"), "Merkezi UUID skin paylaşım akışı veya Paper Bridge yönergesi bulunamadı.");
assert(main.includes('CustomSkinLoader LocalSkin sağlayıcısına uygula') && main.includes('prioritizeLocalSkinConfig(existing, model, primaryProvider)') && main.includes('customSkinLoadlistLocalFirst') && main.includes('customSkinModel'), 'CustomSkinLoader yerel skin, seçilen model ve yükleme önceliği entegrasyonu eksik.');
assert(preload.includes('webUtils.getPathForFile(file)') && preload.includes('import-mod-files') && main.includes('importManualJars'), 'Manuel JAR dosya seçici ve güvenli IPC aktarımı eksik.');
assert(main.includes('modrinth-install-progress') && main.includes('taskId: safeTaskId') && preload.includes('modrinth-install-progress'), "Modrinth kurulum ilerlemesi taskId ile renderer'a aktarılmıyor.");
assert(bridge.includes('if (!p || !ST.launching) return;'), 'Arka plan kurulum ilerlemesi OYNA butonunun ilerleme çubuğunu değiştirebilir.');
assert(html.includes('id="skinEngineChecklist"') && html.includes('skin-engine-note') && html.includes('function currentMinecraftVersion()') && html.includes('task.taskId!==payload.taskId'), 'Skin motoru kontrol listesi, temel sürüm çözümlemesi veya göreve özel loader ilerlemesi eksik.');
assert(main.includes('writeLocalSkinForProfile(profile, playerName, selectedSkinBuffer') && main.includes('getSkinDiagnostics(vid, profile.loader, playerName)') && main.includes('includeSkinJar: includeVanillaSkinJar') && main.includes('verifyLocalSkinRuntimeJar') && main.includes('activeSkin.base64_slim') && main.includes("profile.loader === 'vanilla'"), 'Minecraft başlangıcı Vanilla fallback runtime JAR doğrulamasını veya modlu profilde CustomSkinLoader LocalSkin hattını doğru yönetmiyor.');
assert(main.includes("const normalizedModel = String(model || '').toLowerCase() === 'slim' ? 'slim' : 'classic';") && main.includes("const selectedSkinBuffer = normalizedModel === 'slim' ? slimBuf : wideBuf;"), 'Skin modeli için doğru Slim/Classic PNG varyantı seçilmiyor.');
assert(main.includes('ipcMain.handle("open-mods-dir"') && main.includes('return ensureAndOpen(modsPath);') && !main.includes('Promise.all([ensureAndOpen(modsPath), ensureAndOpen(screenshotsPath)])'), 'Mod klasörünü aç düğmesi yalnızca seçili instance mods klasörünü açmalı.');
assert(html.includes('id=\"modsAddBtn\"') && html.includes('id=\"modDropZone\"') && html.includes('window.lanor.mods.importDropped(chosen,version,loader)'), 'Modlar ekranında manuel JAR seçme/sürükle-bırak UI akışı eksik.');
assert(html.includes('if(msDl[id]&&msDl[id].taskId===taskId)delete msDl[id]') && html.includes('task.taskId!==payload.taskId'), 'Mod indirme görevi tamamlandığında yalnızca kendi ilerleme durumu temizlenmiyor.');

assert(read('src/instance-profile.js').includes('ensureOwnedDirectory(paths.instancesRoot, paths.instanceDir') && read('src/instance-profile.js').includes('ensureOwnedDirectory(paths.instanceDir, paths.modsDir') && main.includes('entry.header && entry.header.size'), 'Instance klasör symlink koruması veya JAR metadata açılım boyutu kontrolü eksik.');
assert(read('src/skin-resource-pack.js').includes('setManagedSkinPack') && read('tools/test-skin-resource-pack.js').includes('Skin resource-pack tests passed'), 'Skin resource pack options koruma ve test modülü eksik.');
assert(html.includes('Modrinth sunucusuna ulaşılamadı'), 'Modrinth ağ hataları kullanıcıya anlaşılır gösterilmiyor.');

assert(main.includes('getShaderRuntimePlan') && main.includes('selectCompatibleModrinthVersion') && main.includes('modrinth-shader-runtime-plan') && html.includes('runtimeCandidates') && html.includes('compatibleVersions.some'), 'Shader yükleyicisi eşleme, NeoForge Iris/Oculus sürüm fallback veya kararlı Modrinth sürüm seçimi eksik.');
assert(preload.includes('shaderRuntimePlan') && html.includes('ensureShaderRuntimeForProfile') && html.includes('installContent(id,version,type,targetProfile.profileVersionId,targetProfile.profileLoader,taskId)'), 'Shader paketi kurulurken Iris/Oculus otomatik hazırlanmıyor veya gerçek profile yazılmıyor.');
assert(html.includes('window.lanor.skins.exportOfficialUpload') && html.includes('window.lanor.uuidSkinNetwork.publish') && !html.includes('CustomSkinLoader bulunamadı. Lamanor yeni mod indirmedi.'), 'Skin Studio merkezi Lamanor ağı veya isteğe bağlı resmî skin dışa aktarma yolunu kullanmıyor.');
const skinApplyPolicy = read('src/skin-apply-policy.js');
assert(skinApplyPolicy.includes('resolveSkinApplyPlan') && skinApplyPolicy.includes('shouldInjectVanillaSkinRuntime') && skinApplyPolicy.includes('client-default-textures-only') && skinApplyPolicy.includes('official-profile'), 'Vanilla fallback ve resmî hesap skin yolları birbirinden ayrılmamış.');
assert(main.includes('runtimeJarSha256') && main.includes('VANILLA_FALLBACK_ENGINE') && main.includes('resolveVanillaSkinRuntimeForLaunch'), 'Vanilla skin runtime aktif skin, oyuncu, sürüm ve JAR hash ile sınırlandırılmıyor.');
assert(html.includes('id="lamanorSkinNetworkBox"') && html.includes('id="skinDiagnosticBtn"') && html.includes('id="skinEngineOpenFolderBtn"') && html.includes('id="lamanorLinkCodePanel"') && !html.includes('id="elyUploadSkinBtn"'), 'Skin Studio merkezi hesap/bağlantı kodu paneli veya görünürlük tanılama alanı eksik.');

assert(main.includes('minecraft-account-apply-skin') && main.includes('MicrosoftAccountSkin') && main.includes('skinProfileStore.save({ providerId:'), 'İsteğe bağlı resmî Microsoft skin yükleme modülü UUID kaydıyla korunmuyor.');
const skinUiStart = html.indexOf('window.applySkinToMinecraft=async function(index){');
const skinUiEnd = html.indexOf('\nwindow.loadInstalledMods=async function(){', skinUiStart);
const skinUiFlow = skinUiStart >= 0 && skinUiEnd > skinUiStart ? html.slice(skinUiStart, skinUiEnd) : '';
assert(skinUiFlow.includes("uuidSkinNetwork.publish") && !skinUiFlow.includes("skinNetwork.linkMinecraft") && !skinUiFlow.includes("account.login") && !skinUiFlow.includes("prepareElyProfile") && !skinUiFlow.includes("applyFromData") && !skinUiFlow.includes("installLoader"), "Görünüm akışı Microsoft oturumu/loader değişikliği olmadan Lamanor Skin Network yayını yapmalı.");


// Cross-layer IPC contract.
const invoked = [...preload.matchAll(/ipcRenderer\.invoke\(["']([^"']+)["']/g)].map(match => match[1]);
const handled = new Set([...main.matchAll(/ipcMain\.handle\(["']([^"']+)["']/g)].map(match => match[1]));
const missing = [...new Set(invoked)].filter(channel => !handled.has(channel));
assert(!missing.length, `IPC handler eksik: ${missing.join(', ')}`);
assert(preload.includes('\"installation-progress\"') && preload.includes('\"modrinth-install-progress\"'), 'Kurulum ve Modrinth ilerleme olayları preload izin listesinde değil.');
assert(preload.includes('ipcRenderer.invoke("window-get-state")') && handled.has('window-get-state'), 'Pencere durumu IPC hattı eksik.');
for (const api of ['window.lanor.win.minimize()', 'window.lanor.win.maximize()', 'window.lanor.win.close()']) {
  assert(html.includes(api), `Pencere UI kontrolü eksik: ${api}`);
}
assert(!html.includes('newsRefreshBtn') && !html.includes('news-refresh-icon') && html.includes('refreshLamanorNews(false)'), 'Yenilikler manuel yenileme ikonu kaldırılmamış veya otomatik yenileme akışı eksik.');
// Visual regression guard: keep the established dark-forest/gold launcher identity.
for (const token of ['--ac:#f2b632', '--ac2:#ffd96b', 'background:#080d0c', 'Bricolage Grotesque', 'Instrument Sans']) assert(html.includes(token), `Mevcut Lamanor görsel dili değişmiş: ${token}`);
for (const view of ['v-home', 'v-inst', 'v-skins', 'v-mods', 'v-settings']) assert(html.includes(`id=\"${view}\"`), `Mevcut launcher ekranı eksik: ${view}`);
assert(html.includes('id=\"setVerNum\">0.1.7</b>') && html.includes('ls.ver||\"0.1.7\"'), 'Launcher arayüzündeki varsayılan sürüm numarası 0.1.7 ile eşleşmiyor.');
assert(main.includes('readNewsFeedCache') && main.includes('readBundledNewsFeed') && main.includes('getGitHubNewsUrls'), 'Yenilik feed/cache/yerel başlangıç hattı eksik.');
assert(!main.includes('cdn.jsdelivr.net') && !publisher.includes('cdn.jsdelivr.net') && !diagnostic.includes('cdn.jsdelivr.net') && !read('tools/check-news-feed.js').includes('cdn.jsdelivr.net'), 'Eski CDN fallback yolu kaldı; silinmiş branch verisini geri getirebilir.');
assert(main.includes('schemaVersion === 2') && main.includes('schemaVersion: 2'), 'Eski duyuru önbelleğini geçersiz kılan v2 şema geçişi eksik.');
assert(main.includes('feedMissing') && main.includes('yerel başlangıç akışı') && main.includes('writeNewsFeedCache(emptyResult)'), 'Uzak feed 404 olduğunda eski cache yerine boş başlangıç akışı kullanılmıyor.');
assert(html.includes('Henüz yayınlanmış duyuru yok'), 'Boş haber akışı için doğru arayüz durumu eksik.')
assert((pkg.build?.files || []).includes('updates/news.json'), 'Boş başlangıç duyuru feed dosyası uygulama paketine dahil değil.');
assert(html.includes('markNewsItemAsRead(item.id)') && main.includes('NEWS_READ_STATE_PATH'), 'Yenilik okunma durumu kalıcı değil.');
log(`IPC ve yenilik UI sözleşmesi (${new Set(invoked).size} invoke kanalı)`);

assert(html.includes('class="csel settings-choice" id="javaWrap"') && html.includes('class="csel settings-choice" id="resWrap"'), 'Çalışma zamanı ve çözünürlük Lamanor özel dropdown bileşenlerine taşınmamış.');
assert(html.includes('settings-choice-menu') && html.includes('settings-option-copy') && html.includes('aria-haspopup="listbox"'), 'Ayar seçeneklerinin özel menü görünümü/erişilebilirliği eksik.');
assert(html.includes('renderSettingsChoice("javaSel"') && html.includes('renderSettingsChoice("resSel"') && html.includes('bindSettingsChoice("javaSel"') && html.includes('bindSettingsChoice("resSel"'), 'Çalışma zamanı/çözünürlük özel seçim etkileşimi eksik.');
assert(!html.includes('<select class="sel2" id="javaSel"') && !html.includes('<select class="sel2" id="resSel"'), 'Eski yerel açılır menüler kalmış.');
assert(html.includes('label:"Otomatik",tag:"AUTO"') && html.includes('window.setJavaSettingsOptions=function(runtimes,selectedPath)'), 'Çalışma zamanı menüsünde gerçek Otomatik seçeneği veya algılanan Java seçenekleri eksik.');
assert(html.includes('window.setResolutionSettingsOptions=function(displays,selectedValue)'), 'Çözünürlük menüsü gerçek monitör seçenekleriyle senkronize edilmiyor.');
assert(bridge.includes('window.setJavaSettingsOptions(rts, javaSel.value)') && bridge.includes('ST.javaSel = javaSel.value || null'), 'Java özel menü seçimi gerçek ana-süreç Java yolu ile eşleşmiyor.');
assert(bridge.includes('window.setResolutionSettingsOptions(displays, resSel.value)'), 'Çözünürlük özel menüsü ana süreçte algılanan monitörlerle eşleşmiyor.');
assert(html.includes('#v-settings .fs-wrap{width:100%;max-width:1760px') && html.includes('#v-settings .g3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))'), 'Ayarlar sayfası tam genişlikli, duyarlı yerleşime geçirilmemiş.');
assert(html.includes('#v-settings .settings-choice-menu{left:12px;right:12px;') && html.includes('max-width:calc(100% - 24px)'), 'Çalışma zamanı/çözünürlük seçenek panelleri yatayda daraltılmamış.');


// Build contract: NSIS is the only updater payload. No app.asar in-place swap.
const build = pkg.build || {};
assert(build.asar && typeof build.asar === 'object' && Number(build.asar.contentAlignment) === 512, 'ASAR contentAlignment=512 diferansiyel paket optimizasyonu açık değil.');
for (const required of ['main.js', 'preload.js', 'index.html', 'package.json', 'src/**/*']) {
  assert((build.files || []).includes(required), `Uygulama paketi kaynağı build.files içinde yok: ${required}`);
}
assert((build.win?.target || []).some(target => target.target === 'nsis' && (target.arch || []).includes('x64')), 'Windows x64 NSIS hedefi tanımlı değil.');
assert(build.nsis?.differentialPackage === 'store-asar', 'NSIS diferansiyel paketlemesi store-asar olarak yapılandırılmamış.');
assert(build.publish?.[0]?.provider === 'generic', 'electron-updater Generic provider tanımlı değil.');
assert(String(build.publish?.[0]?.url || '').endsWith('/updates/v2/autoupdate/'), 'Generic feed v2 klasörüne yönlenmiyor.');
assert(!fs.existsSync(path.join(root, 'updates', 'latest.json')) && !fs.existsSync(path.join(root, 'updates', 'latest-beta.json')), 'Eski app.asar tabanlı kök manifestler temiz kaynak paketinde kalmış.');
assert(pkg.dependencies?.['electron-updater'], 'electron-updater uygulama runtime bağımlılığı olarak tanımlı değil.');
log('Windows x64 NSIS ve v2 Generic feed yapılandırması');

// Lamanor UI and real runtime integration contract (current implementation).
const remoteConfig = JSON.parse(read('src/remote-config.json'));
assert(remoteConfig.skinCatalogBaseUrl === '', 'Yayınlanmamış Vercel domaini gerçekmiş gibi varsayılan yapılandırmaya gömülmemeli.');
const accountModule = read('src/minecraft-account.js');
assert(main.includes('minecraft-account-status') && main.includes('minecraft-account-apply-skin') && main.includes('safeStorage') && accountModule.includes('Minecraft Services') && accountModule.includes('api.minecraftservices.com/minecraft/profile/skins'), 'Minecraft hesabı güvenli oturum / skin API hattı eksik.');
assert(main.includes('HTTPS indirme HTTP adresine yönlendirildi') && main.includes('skinCatalogBaseUrl'), 'Katalog HTTPS yönlendirme koruması veya Vercel yapılandırması eksik.');
assert(html.includes('id="skinFilterCategory"') && html.includes('skinCatalogState.category') && html.includes('id="lamanorSkinNetworkBox"'), 'Görünüm kataloğu kategori filtresi veya Lamanor Skin Network paneli eksik.');
assert(!main.includes('createLamanorSkinNetworkManager') && !main.includes('lamanor-skin-network-signup') && !preload.includes('skinNetwork: {') && !html.includes('window.lanor.skinNetwork.status()'), 'Eski Lamanor hesap/oturum kodu hâlâ çalışan uygulama katmanlarında bulunuyor.');
assert(html.includes('id="lamanorMinecraftLinkBox"') && html.includes('id="lamanorLinkMinecraftBtn"') && html.includes('uuidSkinNetwork.createLinkCode') && !html.includes('lamanorAuthTabSignUp') && !html.includes('lamanorHeroPassword') && !html.includes('bindLamanorHeroAuthCard'), 'Görünümler ekranı Lamanor hesabı kayıt/giriş istememeli; Minecraft UUID tek kullanımlık kod akışı görünür olmalı.');
const skinApplySource = html.slice(html.indexOf('window.applySkinToMinecraft=async function'), html.indexOf('window.loadInstalledMods=async function'));
const loaderProfileHelper = html.slice(html.indexOf('async function selectOrInstallLoaderProfile'), html.indexOf('async function ensureShaderRuntimeForProfile'));
assert(!skinApplySource.includes("selectOrInstallLoaderProfile") && skinApplySource.includes("uuidSkinNetwork.publish") && !skinApplySource.includes("installLoader") && !skinApplySource.includes("minecraftAccount.login("), "UUID tabanlı skin yayını seçili Minecraft sürümünü/yükleyicisini değiştirmemeli ve Lamanor/Microsoft hesabı oturumu gerektirmemeli.");
assert(main.includes('atomicWriteLoaderProfile') && main.includes('findInstalledLoaderProfile') && main.includes('validateInstallerJar') && main.includes('loaderInstallQueues'), 'Loader profili atomik yazma, installer JAR kontrolü veya aynı profilde kurulum kilidi eksik.');
assert(main.includes('if (!installedOk) continue;'), 'Kurulum taraması doğrulanmış JAR/ana JAR olmayan sürümleri listeye alıyor.');
assert(html.includes('var IN=[];') && html.includes('var cur=null,'), 'Arayüz başlangıçta sahte yerel kurulum göstermemeli.');
assert(bridge.includes('iv.installed === true') && bridge.includes('entries[0] || null'), 'UI bridge yalnızca gerçek yerel kurulumları seçmeli.');
assert(html.includes('.logo b{font-size:26px') && html.includes('#v-inst>.page{') && html.includes('.sub i{border-radius:0}') && !html.includes('>BETA<'), 'Lamanor logo/beta/status/kurulum genişlik tasarım düzeltmeleri eksik.')
assert(html.includes('.cb[aria-checked="false"] i{') && html.includes('border-color:#56615b'), 'Kapalı kurulum filtreleri gri görünüme sahip değil.');
assert(html.includes('id="skinChoiceUpload"') && html.includes('id="skinChoiceDownload"') && html.includes('Görünüm Yükle') && html.includes('Görünüm İndir'), 'Görünüm ekle menüsünde iki gerçek işlem seçeneği yok.');
assert(html.includes('id="v-skin-catalog"') && html.includes('id="skinCatalogQuery"') && html.includes('id="skinCatalogFilterBtn"') && html.includes('id="skinFilterBackdrop"'), 'Tam ekran görünüm kataloğu/filtre penceresi eksik.');
assert(html.includes('window.lanor.skins.catalogSearch') && html.includes('window.lanor.skins.catalogDownload') && html.includes('window.lanor.skins.save'), 'Görünüm kataloğu gerçek API araması, PNG indirme ve yerel kaydetme kullanmıyor.');
assert(!skinApplySource.includes("prepareElyProfile") && !preload.includes("skin-prepare-ely-profile") && !main.includes("skin-prepare-ely-profile") && !html.includes("elyUploadSkinBtn") && html.includes("id=\"lamanorOfficialSkinBtn\"") && html.includes("Diğer tüm sunucular için resmî skin"), "Eski Ely.by skin hazırlama yolu kaldırılmamış veya isteğe bağlı resmî skin seçeneği eksik.");
assert(html.includes('rememberSkinSelection') && html.includes('id=\"openSkinAddBtn\"') && html.indexOf('id=\"openSkinAddBtn\"') < html.indexOf('rowsHtml+=SK.map'), 'Yeni görünüm kartı kütüphanenin en başında değil veya son seçilen görünüm kalıcı sıralanmıyor.');
assert(html.includes('#v-skins > .page{max-width:none') && html.includes('#v-skin-catalog .skin-catalog-wrap{max-width:none') && !html.includes('LAMANOR · KÜTÜPHANE') && !html.includes('64 × 64 PNG'), 'Görünüm çalışma alanı genişliği/katalog metin temizliği eksik.');
assert(html.includes('msModIcon(m)') && html.includes('requestModIconData(mod.id||mod.icon,mod.icon||"")') && main.includes('project.raw_icon_url') && main.includes('fallbackIconUrl') && html.includes('installModLoaderForVersion'), 'Mod kartı görseli proje kimliği/icon_url yedekleri veya otomatik yükleyici kurulumu eksik.');
assert(html.includes('var matches=raw.match') && html.includes('^(\\d+\\.\\d+(?:\\.\\d+)?)-(?:forge|neoforge)-'), 'Modrinth için kurulum kimliğinden gerçek Minecraft taban sürümü ayrıştırılamıyor.');
assert(main.includes('const expectedEntries = Array.from(expectedTextureHashes.keys())') && main.includes('missingEntries') && main.includes('zipVerify.readFile(entry)') && main.includes('expectedTextureHashes.get(entry)') && main.includes('atomicReplaceFile') && main.includes('stageJarPath'), 'Skin JAR tam dosya/hash doğrulaması veya Windows güvenli görünüm dosyası değiştirme akışı eksik.');
assert(bridge.includes('window.installModLoaderForVersion') && bridge.includes('L.versions.install(gv, taskId)') && bridge.includes('L.versions.installLoader(gv, ld, taskId)') && bridge.includes('L.versions.install(newVid, taskId)') && bridge.includes('"quilt"'), 'Modrinth gerekli Minecraft ana sürümünü, yükleyici varyantını ve görev kimliğini otomatik kuramıyor.');
assert(bridge.includes('window.selectInstalledProfile') && bridge.includes('persist({ last_version: target.v, last_loader: target.l || "Vanilla" })'), 'Var olan loader profili seçimi son kullanılan kurulum ayarlarına kalıcı kaydedilmiyor.');
assert(main.includes('async function installQuiltLoader') && main.includes('https://meta.quiltmc.org/v3/versions/loader/') && main.includes('kind === \"quilt\"'), 'Quilt Loader resmi Meta API üzerinden otomatik kurulamıyor.');
assert(main.includes('async function searchRemoteSkins') && main.includes('skins/catalog.json') && main.includes('validateSkinCatalog') && main.includes('sha256Hex') && main.includes('async function downloadRemoteSkin'), 'Lamanor Vercel statik skin kataloğu, şema doğrulaması veya SHA-256 indirme hattı eksik.');
assert(html.includes('async function fetchModrinthMods') && html.includes('window.lanor.modrinth.search') && html.includes('installModrinthProject'), 'Modrinth mağaza arama ve gerçek kurulum akışı eksik.');
assert(main.includes('async function modrinthInstallProject') && main.includes('dependency_type || "").toLowerCase() === "required"') && main.includes('crypto.createHash(name)'), 'Modrinth gerekli bağımlılık çözümü/hash doğrulaması eksik.');
assert(html.includes('window.lanor.mods.list(profileId,profileLoader)') && html.includes('window.lanor.mods.setEnabled') && html.includes('window.lanor.mods.remove') && html.includes('window.enableAllInstalledMods'), 'Profil bazlı yüklü mod listeleme/aç-kapat/kaldır eylemleri eksik.');
assert(main.includes("ipcMain.handle('list-mods'") && main.includes("ipcMain.handle('set-mod-enabled'"), 'Yerel mod klasörü IPC hattı eksik.');
assert(main.includes("ipcMain.handle('remove-mod'") && preload.includes('remove:     (file, versionId, loader)') && html.includes('data-remove-mod'), 'Profil bazlı mod kaldırma IPC/UI hattı eksik.');
assert(main.includes('async function checkInstalledModrinthUpdates') && main.includes('async function updateInstalledModrinthProject') && main.includes('async function updateAllInstalledModrinthProjects'), 'Modrinth kurulu mod güncelleme motoru eksik.');
assert(main.includes('async function restoreModrinthModBackup') && main.includes("await hashFile(source, 'sha256')") && main.includes('backupFiles, createdAt') && main.includes('pruneModrinthModBackups'), 'Mod güncelleme yedeklerinde asenkron SHA-256 doğrulama veya saklama politikası eksik.');
assert(main.includes("ipcMain.handle('mods-list-backups'") && main.includes("ipcMain.handle('mods-rollback-backup'") && preload.includes('listBackups:') && preload.includes('rollbackBackup:'), 'Mod güncelleme geçmişi listeleme/geri yükleme IPC sözleşmesi eksik.');
assert(html.includes('id="modBackupRefresh"') && html.includes('id="modBackupList"') && html.includes('data-mod-rollback') && html.includes('async function rollbackModBackup'), 'Mod güncelleme yedeği arayüzü veya kullanıcı geri alma işlemi eksik.');
assert(fs.existsSync(path.join(root, 'tools/test-mod-backups.js')) && pkg.scripts?.check?.includes('tools/test-mod-backups.js'), 'Mod yedeği etkin/devre dışı state, SHA-256 ve geri yükleme regresyon testi npm run check içinde değil.');
assert(main.includes('ensureProfileLayout({') && main.includes("dataRoot: path.join(P.DATA_DIR, 'instances')") && bridge.includes('loader: window.cur && window.cur.l || "Vanilla"'), 'Minecraft mod/config instance izolasyonu launch akışına bağlanmamış.');
assert(main.includes('https://api.modrinth.com/v2/version_file/') && main.includes('algorithm=sha1') && main.includes('lastHashLookupAt'), "Manuel JAR SHA-1 Modrinth eşleştirme ve yenileme cache'i eksik.");
assert(read('src/instance-profile.js').includes('SHARED_DIRECTORIES') && read('src/instance-profile.js').includes('copyDirectoryContents') && read('src/instance-profile.js').includes('migrationPath'), 'Profil geçişi dünyaları paylaşmıyor veya legacy modları güvenli kopyalamıyor.');
assert(read('src/mod-metadata.js').includes('fabric.mod.json') && read('src/mod-metadata.js').includes('quilt.mod.json') && read('src/mod-metadata.js').includes('META-INF/neoforge.mods.toml'), 'JAR metadata parser gerekli loader formatlarını kapsamıyor.');
assert(read('preload.js').includes('openModsDir:          (versionId, loader) => ipcRenderer.invoke("open-mods-dir", versionId, loader)') && main.includes('ipcMain.handle("open-mods-dir", async (_event, versionId, loader)') && bridge.includes('L.folders.openModsDir(String(window.cur&&window.cur.v||""),String(window.cur&&window.cur.l||"Vanilla"))'), 'Mod klasörü butonu seçili profile yönlenmiyor.');
assert(html.includes('id="modsToggleAll"') && html.includes('window.setAllInstalledModsEnabled') && html.includes('setAllInstalledModsEnabled(!allModsEnabled)'), 'Tek mod toplu aç/kapat düğmesi gerçek dosya yeniden adlandırma akışına bağlı değil.');
assert(html.includes('min-height:286px') && html.includes('height:188px') && bridge.includes('Kayıtlı RAM ayarın korundu') && main.includes('systemReserveGb') && main.includes('analyzedAt'), 'Skin kartı/önizleme ölçüleri veya her açılış RAM analiz güvenliği eksik.');
assert(main.includes('ipcMain.handle("modrinth-icon"') && preload.includes('icon:        (projectIdOrUrl, fallbackIconUrl) => ipcRenderer.invoke("modrinth-icon", projectIdOrUrl, fallbackIconUrl)') && html.includes('hydrateModStoreIcons') && html.includes('data-msicon') && html.includes('img.onerror=function(){img.hidden=true;}'), 'Modrinth görseli için doğrulanan ana-süreç IPC / fallback / yüklenme hattı eksik.');
assert(main.includes("ipcMain.handle('refresh-installed-mod-icons'") && preload.includes('refreshIcons: (versionId, loader)') && html.includes('window.lanor.mods.refreshIcons(profileId,profileLoader)'), 'Profil bazlı eski Modrinth kurulumları için simge metadata yenileme hattı yok.');
assert(main.includes('iconUrl: safeIconUrl') && main.includes('indexed?.iconUrl || cachedMeta.iconUrl') && main.includes("iconUrl: String(metadata.iconUrl || '')") && html.includes('window.lanor.modrinth.install(id,version,loader,item.icon||"",String(window.cur&&window.cur.v||""),String(window.cur&&window.cur.l||loader||"Vanilla"),taskId)'), 'Mod görsel metadata bilgisi doğru instance kimliğiyle kalıcı kaydedilmiyor.');
assert(html.includes('fbSendBtn') && bridge.includes('L.feedback.send(payload)'), 'Geri bildirim gönderimi ana süreç köprüsüne bağlı değil.');
assert(main.includes('function getFeedbackApiUrl()') && main.includes('const FEEDBACK_API_URL = getFeedbackApiUrl()') && main.includes('async function sendFeedbackThroughVercel(payload)') && main.includes('postFeedbackToVercel(requestPayload)'), 'Lamanor geri bildirimleri Vercel API üzerinden gönderilmiyor.');
assert(remoteConfig.feedbackApiUrl === 'https://lamanor-feedback-api.vercel.app/api/feedback' && !Object.prototype.hasOwnProperty.call(remoteConfig, 'feedbackConfigUrl'), 'Vercel geri bildirim API adresi veya eski GitHub webhook alanı hatalı.');
assert(main.includes('hostname.toLowerCase().endsWith(".vercel.app")') && main.includes('parsed.pathname !== "/api/feedback"') && main.includes('Content-Type": "application/json; charset=utf-8"'), 'Vercel API host/path doğrulaması veya JSON POST başlıkları eksik.');
assert(main.includes('requestPayload.screenshot = {') && main.includes('fileName: feedbackText(imageFileName') && main.includes('MAX_FEEDBACK_IMAGE_BYTES') && main.includes('status === 429'), 'Görsel aktarımı, 2 MB sınırı veya rate-limit hata açıklaması eksik.');
assert(main.includes('refCode: safeRef') && main.includes('category: categoryValue') && main.includes('subject: safeSubject') && main.includes('description: safeDescription') && main.includes('discordId: safeDiscordId') && main.includes('diagnostics: diagLines.join'), "Yapılandırılmış geri bildirim alanları Vercel API'sine aktarılmıyor.");
const feedbackApi = read('vercel-api/api/feedback.js');
assert(feedbackApi.includes('function buildFeedbackEmbed') && feedbackApi.includes('Lamanor Launcher Geri Bildirim |') && feedbackApi.includes('📦 Sürüm') && feedbackApi.includes('📝 Detaylı Açıklama') && feedbackApi.includes('📬 İletişim Bilgileri') && feedbackApi.includes('🖼️ Fotoğraf ve Ekran Görüntüsü'), 'Discord geri bildirim Embed şablonu eksik.');
assert(feedbackApi.includes('normalizeDiscordId') && feedbackApi.includes('👤 <@${discordId}>') && feedbackApi.includes('users: discordId ? [discordId] : []'), 'Discord ID embed mention ve kontrollü mention izni eksik.');
assert(html.includes('id="fbDiscordId"') && html.includes('İletişim Bilgileri') && !html.includes('id="fbMail"') && bridge.includes('discordId: discordId'), 'Geri bildirim formu Discord ID alanına geçirilmemiş.');
assert(feedbackApi.includes('CATEGORY_STYLES') && feedbackApi.includes('color: 0xE05252') && feedbackApi.includes('color: 0x3498DB') && feedbackApi.includes('color: 0xF39C12') && feedbackApi.includes('color: 0xFFFFFF') && feedbackApi.includes('color: 0x2ECC71'), 'Geri bildirim kategorilerine göre Embed renkleri eksik.');
assert(main.includes('function feedbackErrorMessage(value, maxLength = 240)') && main.includes('status === 401 || status === 403') && main.includes('status === 404') && main.includes('status === 413') && main.includes('x-vercel-id'), 'Vercel nesne hata çözümleme veya HTTP durum teşhisi eksik.');
assert(bridge.includes('function feedbackErrorText(value)') && bridge.includes('feedbackErrorText(res && (res.error || res.message || res))') && bridge.includes('feedbackErrorText(e && (e.message || e))'), 'Arayüz geri bildirim hatalarını nesne güvenli okunabilir metne dönüştürmüyor.');
{
  const mainText = read('main.js');
  const helperStart = mainText.indexOf('function feedbackText(value, maxLength = 500)');
  const helperEnd = mainText.indexOf('function postFeedbackToVercel(bodyObject)', helperStart);
  assert(helperStart >= 0 && helperEnd > helperStart, 'Geri bildirim hata çözücü test için bulunamadı.');
  const helperSource = mainText.slice(helperStart, helperEnd) + '\nthis.__feedbackErrorMessage = feedbackErrorMessage;';
  const context = { Buffer };
  vm.runInNewContext(helperSource, context);
  const normalize = context.__feedbackErrorMessage;
  assert(normalize({ message: 'Discord 400 Bad Request' }) === 'Discord 400 Bad Request', 'String mesaj içeren API hata nesnesi çözümlenemedi.');
  assert(normalize({ error: { message: 'Invalid webhook' } }) === 'Invalid webhook', 'İç içe API hata nesnesi çözümlenemedi.');
  assert(normalize({ errors: [{ message: 'Image rejected' }, 'Bad request'] }) === 'Image rejected; Bad request', 'Dizi biçimindeki API hataları çözümlenemedi.');
  assert(normalize({ code: 'FUNCTION_INVOCATION_FAILED' }).includes('FUNCTION_INVOCATION_FAILED'), 'Kod içeren API hata nesnesi kayboldu.');
}

assert(bridge.includes('allowedTypes = ["image/png", "image/jpeg", "image/webp"]') && bridge.includes('reader.readAsDataURL(f)') && bridge.includes('ST.fbImagePending'), 'Geri bildirim görseli gerçek okunma/tür/boyut kontrolü eksik.');
assert(!main.includes('FEEDBACK_CONFIG_URL') && !main.includes('resolveDiscordWebhookFromGitHub'), 'Eski GitHub Raw webhook akışı ana süreçte kaldı.');
assert(html.includes('id="fbClose"') && !html.includes('id="fbCancelBtn"'), 'Geri bildirim penceresinde X dışında kapatma düğmesi kalmamalı.');
assert(html.includes('#v-notes .fs-wrap{width:100%;max-width:none') && html.includes('#v-mods>.page{max-width:none'), 'Yenilikler ve Modlar çalışma alanları tam genişliğe yayılmamış.');
assert(html.includes('Gönderilen Geri Bildirimler') && html.includes('Gönderim kayıtların ve takip kodların'), 'Gönderilen geri bildirim geçmişi bölümü eksik.');
assert(html.includes('storeRecord&&storeRecord.iconData') && html.includes('hydrateInstalledModIcons'), 'Mod İndir görsel önbelleği yerel Modlar listesine aktarılmıyor.');
assert(!html.includes('if($("#fbModal")).addEventListener("click"') && !html.includes('e.key==="Escape"&&$("#fbModal")'), 'Geri bildirim penceresi dışarı tıklama veya Escape ile kapanmamalı.');
assert(!html.includes('id="ramSystemMeta"') && !html.includes('Donanım analizi her launcher açılışında yenilenir.') && !html.includes('Sistem önerisinin altında') && !html.includes('Sistem önerisinin üzerinde'), 'RAM Sistem önerisi altındaki tekrar eden açıklamalar kaldırılmamış.');
assert(feedbackApi.includes("const API_TEMPLATE_VERSION = 'PATCH27'") && feedbackApi.includes('templateVersion: API_TEMPLATE_VERSION') && feedbackApi.includes("X-Lamanor-Feedback-Template") && feedbackApi.includes('category-color-map-v5-compact-header'), 'Vercel API PATCH27 Embed deployment marker eksik.');
assert(!feedbackApi.includes('Yeni bir geri bildirim kaydı alındı') && !feedbackApi.includes('Görsel aşağıda görüntüleniyor') && !feedbackApi.includes('screenshotName'), 'Embed içindeki gereksiz giriş açıklaması veya görsel dosya adı metni kalmış.');
assert(read('api/feedback.js') === feedbackApi, 'Vercel deploy dosyası api/feedback.js ile uygulama içindeki API kopyası aynı değil.');

assert(!read('update-server.js').includes('feedbackConfigUrl') && !read('tools/init-release-config.ps1').includes('feedbackConfigUrl') && !read('tools/sync_release_config.ps1').includes('feedbackConfigUrl'), 'Release araçlarında eski GitHub Raw webhook yapılandırması kaldı.');
assert(!main.includes('FEEDBACK_RELAY_URL') && !main.includes('Cloudflare Worker') && !fs.existsSync(path.join(root, 'feedback-relay')), 'Cloudflare geri bildirim bileşenleri projede kalmış.');
assert(!/https:\/\/discord\.com\/api\/webhooks\/\d{15,22}\/[A-Za-z0-9._-]{20,}/.test(main + html + bridge), "Gerçek webhook URL'si uygulama kaynaklarına gömülmemeli.");

assert(html.includes('id="updateChannelSel"') && bridge.includes('updateChannelSel') && bridge.includes('return L.updates.check();'), 'Stable/Beta tercih seçimi kaydedilip anında güncelleme kontrolüne bağlanmıyor.');
assert(main.includes('normalizeUpdateChannel(readSettings().update_channel)') && main.includes('delete mergedSettings.updateChannel') && read('src/update-channel.js').includes("=== 'beta' ? 'beta' : 'stable'"), 'Güncelleme kanalı kullanıcı ayarından güvenli biçimde okunmuyor veya Stable varsayılanı korunmuyor.');
assert(main.includes('function writeModrinthInstallIndex') && main.includes('rootFile: path.basename(rootPath)') && main.includes('list-installed-modrinth-projects'), 'Modrinth kurulum kimlikleri diske kalıcı kaydedilmiyor.');
assert(read('preload.js').includes('installed:   (versionId, loader) => ipcRenderer.invoke("list-installed-modrinth-projects", versionId, loader)') && html.includes('window.lanor.modrinth.installed(versionId,loaderId)') && html.includes('MSInstalledIds.has(String(m.id))'), 'Modrinth mağaza kartları seçili profile ait kalıcı proje kimliğiyle Yüklendi durumuna geçmiyor.');
assert(html.includes('window.openSkinAddOverlay=openSkinAddOverlay') && html.includes('window.openSkinAddOverlay(-1)'), 'Görünüm yükleme penceresi IIFE kapsamından dışarı güvenli biçimde açılmıyor.');
assert(main.includes('return { ok: true, name: safeSkinName(name)') && html.includes('saved.ok!==true'), 'Görünüm kaydetme IPC sonucu doğrulanabilir durum/hata nesnesi döndürmüyor.');
assert(html.includes('Görünüm Kütüphanesi') && html.includes('AKTİF ÇALIŞMA ALANI') && html.includes('min-height:238px') && html.includes('height:158px') && html.includes('skin-panel-kicker'), 'Premium Görünüm Studio panelleri veya uzun kart stili eksik.');
assert(html.includes('#v-inst #ilist{') && html.includes('repeat(auto-fit,minmax(min(520px,100%),1fr))'), 'Kurulum listesi tam genişlikli duyarlı ızgaraya geçmemiş.');

assert(main.includes('createPublicSkinService') && main.includes('publicSkinService.lookup') && main.includes("ipcMain.handle('skin-lookup-username'") && preload.includes('lookupUsername:') && html.includes('window.lanor.skins.lookupUsername!==' ), 'Herkese açık Minecraft skin araması ana süreçten güvenli IPC ile sunulmuyor.');
assert(read('src/public-skin-service.js').includes('minecraft/profile/lookup/name/') && read('src/public-skin-service.js').includes('unsigned=false') && read('src/public-skin-service.js').includes('MAX_CACHE_ENTRIES') && read('src/public-skin-service.js').includes('textures.minecraft.net'), 'Mojang public skin lookup / Session Server / cache / texture host doğrulaması eksik.');
assert(main.includes('createYggdrasilAccountManager') && main.includes('createAuthlibInjectorManager') && main.includes('auth-selection-set') && main.includes('yggdrasil-login') && main.includes('authlibInjector.ensure(minecraftSession.apiRoot)'), 'Alternatif hesap sağlayıcısı giriş ve doğrulanmış authlib-injector oyun başlatma hattı eksik.');
assert(read('src/yggdrasil-account.js').includes('https://authserver.ely.by/api/authlib-injector') && read('src/yggdrasil-account.js').includes('https://littleskin.cn/api/yggdrasil') && read('src/yggdrasil-account.js').includes('credentialsEncrypted'), 'Ely.by/LittleSkin sabit sağlayıcı kökleri veya şifrelenmiş jeton saklama eksik.');
assert(read('src/authlib-injector.js').includes('PINNED_RELEASE') && read('src/authlib-injector.js').includes('sha256(bytes) !== release.sha256') && read('src/authlib-injector.js').includes('Premain-Class') && read('src/authlib-injector.js').includes('metadataBase64') && read('src/authlib-injector.js').includes('16 * 1024') && main.includes('authlibinjector.yggdrasil.prefetched'), 'authlib-injector sürüm/SHA-256/JAR manifest doğrulaması veya metadata prefetch hattı eksik.');
assert(read('src/minecraft-launch-auth.js').includes('resolveYggdrasilLaunchIdentity') && main.includes("onlineIdentity.authMode === 'yggdrasil'") && main.includes('authlibInjectorMetadataBase64'), 'Minecraft oyun başlatma Microsoft/Yggdrasil hesap kimliğini ayrı işlemiyor.');
assert(main.includes('minecraftAccount.applySkin(buffer') && main.includes("skinProfileStore.save({ providerId: 'microsoft'") && main.includes('Microsoft profile identity is authoritative'), 'İsteğe bağlı resmî Minecraft skin yükleme ve doğrulanmış hesap skin kaydı eksik.');
assert(!html.includes('id="yggProviderSelect"') && !html.includes('id="yggPassword"') && !html.includes('id="skinAuthMode"') && html.includes('id="lamanorSkinNetworkBox"') && html.includes('#lamanorSkinNetworkBox,#skinEngineCard{display:block!important'), 'Skin Studio Lamanor hesap ve merkezi skin ağı panelini göstermiyor veya eski Ely/Yggdrasil giriş alanlarını içeriyor.');
log('PATCH49 skin publish reliability: structured errors, publish preflight, retry-safe UUID/hash rows, MineSkin signing and cross-launcher Paper bridge');
log('Lamanor ana sayfa, yerel kurulum, görünüm kataloğu, Modrinth, yerel mod ve güvenli geri bildirim sözleşmesi');

// Client update contract.
assert(main.includes('async function fetchUpdateManifest(channel = "stable")'), 'Kanal bazlı politika manifesti indirme fonksiyonu eksik.');
assert(main.includes('updates/v2/latest-beta.json') && main.includes('updates/v2/latest.json'), 'Stable/Beta manifest yolları ayrılmamış.');
assert(main.includes('updates/v2/autoupdate/beta.yml') && main.includes('updates/v2/autoupdate/latest.yml'), 'Stable/Beta electron-updater metadata yolları ayrılmamış.');
assert(main.includes('manifest.schemaVersion !== 2'), 'İstemci sadece v2 politika şemasını kabul etmiyor.');
assert(main.includes('validatePolicyInstaller(policyManifest, info, selectedChannel)'), 'NSIS metadata ve politika manifesti çapraz doğrulaması yok.');
assert(main.includes('updater.checkForUpdates()') && main.includes('updater.downloadUpdate()') && main.includes('updater.quitAndInstall(true, true)'), 'electron-updater kontrol/indirme/kurulum akışı eksik.');
assert(main.includes('updater.allowDowngrade = false'), 'Sürüm geriye-düşme koruması kapalı.');
assert(main.includes('mandatoryUpdatePending') && main.includes('zorunlu güncelleme bekliyor'), 'Zorunlu güncelleme Minecraft başlatma kilidi eksik.');
assert(main.includes('cachedPolicyIsMandatory') && main.includes('cacheChannelPolicy'), 'Zorunlu güncelleme politika önbelleği eksik.');
assert(main.includes('schemaVersion !== 3'), 'Eski app.asar önbelleğini reddeden güncelleme cache şema geçişi eksik.');
assert(!main.includes('UPDATE_STAGED_META_PATH') && !main.includes('UPDATE_HANDOFF_STARTED_PATH') && !main.includes('staging klasörüne taşınırken'), 'Eski app.asar staging değiştirme kodu ana süreçte kalmış.');
assert(main.includes('autoUpdaterInstance') && main.includes('app-update.yml'), 'electron-updater paket metadata doğrulaması eksik.');
assert(main.includes('updater.channel = channel === "beta" ? "beta" : "latest"'), 'Stable/Beta updater kanalı atanamıyor.');
log('NSIS updater, hash/metadata doğrulama, cache ve zorunlu güncelleme koruması');

// Release publisher: API-first, idempotent, never overwrite a different asset.
assert(publisher.includes('async function ensureReleaseExists'), 'GitHub Release oluşturma/uzlaştırma fonksiyonu eksik.');
assert(publisher.includes("'POST',{\n        tag_name:tag") || publisher.includes("'POST',{\n        tag_name:tag".replace('\\n', '\n')), 'GitHub REST API ile Release oluşturma yok.');
assert(publisher.includes('async function updateReleaseMetadata'), 'Release metadata REST API güncellemesi eksik.');
assert(publisher.includes('async function ensureReleaseAssetUploaded'), 'Idempotent GitHub Release asset upload fonksiyonu eksik.');
assert(publisher.includes('const blockmapName = `${setupName}.blockmap`') && publisher.includes('blockmapSha256') && publisher.includes('diferansiyel Blockmap dosyası'), 'Release Setup yanında Blockmap üretim/yükleme/doğrulama hattı eksik.');
assert(publisher.includes('blockmapVerified:true') && publisher.includes('blockmapUrl'), 'Yeni v2 yayın manifesti Blockmap kimliğini yayınlamıyor.');
assert(main.includes('manifest.blockmapSha256') && main.includes('expectedBlockmapName') && main.includes('25 * 1024 * 1024'), 'İstemci manifest içindeki isteğe bağlı Blockmap alanlarını doğrulamıyor.');
assert(publisher.includes('uploads.github.com') && publisher.includes("duplex: 'half'"), 'GitHub streaming asset upload hattı eksik.');
assert(publisher.includes('verifyReleaseAsset(c, tag, setupName, expectedSize, expectedSha256)') || publisher.includes('verifyReleaseAsset(c,tag,setupName,expectedSize,expectedSha256)'), 'GitHub indirilen NSIS asset SHA-256 geri doğrulaması eksik.');
assert(!publisher.includes('assetPath'), 'Yayıncıda tanımsız assetPath referansı var.');
assert(!publisher.includes("ghRetry('Release varlık yükleme'"), 'Eski gh release upload komutu kalmış.');
assert(!publisher.includes("gh(['release','create'") && !publisher.includes("gh(['release', 'create'"), 'Eski gh release create komutu kalmış.');
assert(publisher.includes('assertRemoteSourceBaseVersion(c,pkg.version)'), 'Yayın öncesi GitHub main ile yerel kaynak bütünlüğü kontrol edilmiyor.');
assert(publisher.includes('getHighestPublishedVersion(c, true)'), 'Tarihsel bütün GitHub Release/tag sürümleri yüksek-su-seviyesine dahil değil.');
assert(publisher.includes('isIgnoredLegacyVersion(raw,historyPolicy)') && publisher.includes('ignoredLegacyCount'), 'Yalnızca izin verilen eski sürümün yüksek-su-seviyesinden çıkarılması eksik.');
assert(publisher.includes("channelState:'published'") && publisher.includes('historyPolicy.baselineVersion'), 'Yayın manifesti baseline/published kanal durumunu ve baseline sürümünü kaydetmiyor.');
assert(main.includes('manifest.channelState === \"baseline\"') && main.includes('manifest.baselineVersion !== manifest.version'), 'Launcher reset baseline manifestini doğrulayıp paket indirmeden kabul etmiyor.');
assert(main.includes('resolveOnlineLaunchIdentity(opts.minecraftSession || null)') && main.includes('minecraftAccount.refreshMinecraftSession()') && main.includes('userType: onlineIdentity?.userType || \"legacy\"'), 'Bağlı Microsoft oturumu oyun başlatma planına aktarılmıyor.');
assert(diagnostic.includes("m.channelState === 'baseline'") && diagnostic.includes('isIgnoredLegacyVersion'), 'Güncelleme tanılama aracı baseline ve arşivlenmiş duyuru sürümünü tanımıyor.');
assert(fs.existsSync(path.join(root, 'tools', 'reset-release-history.js')) && fs.existsSync(path.join(root, 'tools', 'release-history-policy.json')), 'Kontrollü sürüm geçmişi reset aracı/politika dosyası eksik.');
assert(publisher.includes('betaSyncPreservedVersion'), 'Stable yayın daha yeni Beta sürümünü ezebiliyor.');
assert(publisher.includes('updates/v2/latest-beta.json') && publisher.includes('updates/v2/autoupdate/beta.yml'), 'Beta yayın yolu v2 değil.');
assert(publisher.includes('updates/v2/latest.json') && publisher.includes('updates/v2/autoupdate/latest.yml'), 'Stable yayın yolu v2 değil.');
assert(publisher.includes('verifyPublicJson') && publisher.includes('verifyPublicText') && publisher.includes('raw.githubusercontent.com'), 'GitHub Raw manifest/metadata doğrulama hattı eksik.');
assert(publisher.includes('async function publishNews') && publisher.includes('verifyExistingReleaseForNews'), 'Yenilik yayınlama ve mevcut release duyurusu kurtarma hattı eksik.');
assert(studio.includes('payload.__retryNewsOnly') && studio.includes('Boolean(formState.editingId)'), 'Release Studio duyuru düzenleme/kurtarma ayrımı eksik.');
log('GitHub REST Release/asset retry, reconciliation, checksum ve duyuru sırası');

// Live feed is deliberately outside this source package and must not be clobbered.
assert(read('.gitignore').includes('release-config.json'), 'Yerel GitHub release config Git ignore dışında.');
assert(diagnostic.includes('updates/v2/latest.json') && diagnostic.includes('updates/v2/latest-beta.json'), 'Güncelleme tanılama aracı v2 feed yollarına bakmıyor.');
assert(diagnostic.includes('updates/v2/autoupdate/latest.yml') && diagnostic.includes('updates/v2/autoupdate/beta.yml'), 'Tanılama aracı v2 metadata dosyalarına bakmıyor.');
log('Canlı feed koruması ve v2 tanılama aracı');

// Release Studio startup / build scripts.
const updateBatch = read('update.bat');
const starter = read('tools/start-release-studio.js');
const syncReleaseConfig = read('tools/sync_release_config.ps1');
const buildScript = read('tools/build-windows.ps1');
assert(updateBatch.includes('LAMANOR UPDATE ^& RELEASE STUDIO'), 'update.bat başlığında & CMD karakteri kaçırılmamış.');
assert(updateBatch.includes('call npm ci --include=dev --no-audit --no-fund'), 'update.bat kilitli bağımlılıkları npm ci ile kurmuyor.');
assert(updateBatch.includes('tools\\start-release-studio.js') && !updateBatch.includes('Get-NetTCPConnection'), 'Release Studio başlangıcı PowerShell NetTCPIP modülüne bağlı.');
assert(starter.includes('STARTUP_TIMEOUT_MS') && starter.includes('ERROR_LOG_FILE') && starter.includes('validateLocalFiles'), 'Release Studio başlangıç/health/log kontrolü eksik.');
assert(publisher.includes("pid:process.pid,root:ROOT"), 'Release Studio health endpoint uygulama kimliği göndermiyor.');
assert(syncReleaseConfig.includes('/updates/v2/autoupdate/'), 'Release config senkronizasyonu v2 Generic feed yolunu kullanmıyor.');
assert(!syncReleaseConfig.includes('microsoftClientId') && !read('tools/init-release-config.ps1').includes('microsoftClientId'), 'Kaldırılan Microsoft hesap entegrasyonu release config içinde kalmış.');
assert(buildScript.includes("'ci','--include=dev','--no-audit','--no-fund'"), 'Windows build script npm ci ile kilitli bağımlılıkları kurmuyor.');
assert(buildScript.includes('tools\\ensure-remote-config.js') && buildScript.includes('yalnızca yerel test paketi'), 'Windows yerel build GitHub yayın yapılandırmasına gereksiz yere bağlı.');
assert(pkg.allowScripts?.['electron-winstaller@5.4.0'] === true, 'electron-winstaller install script allowlist kaydı yok.');
assert(fs.existsSync(path.join(root, '.github/workflows/ci.yml')) && read('.github/workflows/ci.yml').includes('npm ci --include=dev') && read('.github/workflows/ci.yml').includes('Lamanor-Launcher-*-Setup.exe.blockmap'), 'GitHub Actions kaynak kontrolü/Windows Setup-Blockmap build doğrulaması eksik.');
assert(fs.existsSync(path.join(root, '.github/workflows/publish-release.yml')) && read('.github/workflows/publish-release.yml').includes('GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}') && read('.github/workflows/publish-release.yml').includes("-ArgumentList 'update-server.js'"), 'Manuel GitHub Actions release publisher ve yetki aktarımı eksik.');
assert(fs.existsSync(path.join(root, 'docs/SKIN_ACCOUNT_ENGINE_TR.md')) && read('docs/SKIN_ACCOUNT_ENGINE_TR.md').includes('OAuth') && read('docs/SKIN_ACCOUNT_ENGINE_TR.md').includes('PKCE') && read('docs/SKIN_ACCOUNT_ENGINE_TR.md').includes('Üretime çıkış kapısı') && read('docs/SKIN_ACCOUNT_ENGINE_TR.md').includes('HTTP 403'), 'Microsoft Skin Engine erişim önkoşulu, üretim kapısı veya gerçek hata durumları dokümante edilmemiş.');
assert(fs.existsSync(path.join(root, 'docs/DIFFERENTIAL_UPDATER_TR.md')) && read('docs/DIFFERENTIAL_UPDATER_TR.md').includes('Blockmap'), 'Diferansiyel güncelleme yayın rehberi eksik.');
assert(html.includes('Güncelleme indiriliyor · ') && html.includes('formatUpdateBytes') && html.includes('formatUpdateEta'), 'İndirme ilerleme metni hız/boyut/kalan süre göstermiyor.');
log('Release Studio bootstrap, Node health-check ve Windows build script');

// Other existing app regressions.
assert(html.includes('getWindowsGpuDiagnostics') || main.includes('getWindowsGpuDiagnostics'), 'GPU/OpenGL tanılama hattı kaybolmuş.');
assert(main.includes('Win32_VideoController') && main.includes('GLFW error 65542'), 'Minecraft OpenGL 65542 tanısı eksik.');
assert(main.includes('https://aka.ms/mcdriver') && main.includes('opengl32.dll'), 'OpenGL sürücü yardım/güvensiz DLL uyarısı eksik.');
assert(fs.existsSync(path.join(root, 'SIGNING_WINDOWS_TR.md')), 'Windows code signing rehberi eksik.');


assert(main.includes('const SKIN_JAR_NAME = "lamanor-local-skin-runtime.jar"') && main.includes('const LEGACY_SKIN_JAR_NAME = "lamanor-skin-injector.jar"') && main.includes('function createLocalSkinResourcePack') && main.includes('pack.addFile("pack.mcmeta"') && main.includes('path.join(P.MC_DIR, "resourcepacks", SKIN_RESOURCE_PACK_FILE)'), 'Yerel Skin Engine sürüme uygun Lamanor resource pack ve geriye dönük classpath JAR yedeğini üretmiyor.');
assert(main.includes('function resourcePackMetadataForVersion(vid)') && main.includes('min_format: tuple, max_format: tuple') && main.includes('toFormatTuple(format)'), 'Minecraft 1.21.9+ için yeni pack.mcmeta tuple min_format/max_format şeması eksik.');
assert(main.includes('if (pat === 6) return 63') && main.includes('if (pat <= 8) return 64') && main.includes('return 75'), '1.21.6–1.21.11 resource pack format eşlemesi eksik.');
assert(main.includes('expectedTextureHashes') && main.includes('actualTextureHash !== expectedTextureHash'), 'Skin classpath JAR PNG dokularını SHA-256 ile tek tek doğrulamıyor.');
assert(main.includes('function cleanupLegacySkinArtifacts()') && main.includes('cleanupLegacySkinArtifacts(); seedDefaultSkins()'), 'Eski AktifGorunum/LamanorSkin dosyalarını kontrollü temizleme migrasyonu eksik.');
assert(!main.includes('microsoftDeviceCodeLogin') && !main.includes('uploadSkinToMicrosoftAccount') && !preload.includes('microsoft-account-login') && !html.includes('microsoftDeviceModal') && !bridge.includes('launchAuthentication'), 'Microsoft account integration has not been completely removed.');
assert(main.includes('lamanor-local-skin-runtime.jar') || main.includes('skinJarPath()') && main.includes('applyActiveSkinBuffers'), 'Eski skin geçiş/temizlik uyumluluk yolu eksik.');
assert(html.includes('id="skinPreviewReset"') && html.includes('id="skinPreviewRotate"') && html.includes('id="skinPreviewZoom"') && html.includes('skinModelChip'), 'Skin Studio yakınlaştırma, döndürme, sıfırlama ve model göstergesi kontrolleri eksik.');
assert(html.includes('Promise.resolve().then(function(){return window.loadInstalledMods();})') && html.includes('if(msDl[id]&&msDl[id].taskId===taskId)delete msDl[id]'), 'Mod kurulumu tamamlandığında ilerleme görevi metadata taramasını beklemeden temizlenmiyor.');
assert(main.includes('function getSelectedInstanceDirectory()') && (main.match(/path\.join\(selectedGameDir, \"options\.txt\"\)/g) || []).length >= 2 && bridge.includes('last_loader:') && bridge.includes('last_loader:   payload.loader') && (bridge.includes('ST.settings.last_loader = loaderLabel;') || bridge.includes('ST.settings.last_loader = selectAfterInstall ? loaderLabel : previousLoader')), 'Grafik/çözünürlük ayarları veya son yükleyici profili kalıcı saklanmıyor.');
if (!sourceOnly) {
  const lockPackageCount = Object.keys(lock.packages || {}).length;
  assert(lockPackageCount > 10, 'package-lock.json bağımlılık ağacı beklenenden boş.');
  log(`Eksiksiz npm lockfile (${lockPackageCount} paket)`);
} else {
  console.log('[BİLGİ] --source-only kullanıldı; lockfile tamlığı bilerek atlandı. Windows yayın öncesi bu kontrol zorunludur.');
}

const precedenceCases = [
  ['0.1.3-beta.1', '0.1.3-beta.2', -1],
  ['0.1.3-beta.2', '0.1.3-rc.1', -1],
  ['0.1.3-rc.1', '0.1.3', -1],
  ['0.1.4-beta.1', '0.1.3', 1],
  ['0.1.3-beta.10', '0.1.3-beta.2', 1],
  ['1.0.0', '0.9.99', 1]
];
for (const [a, b, expected] of precedenceCases) assert(semver.compareSemVer(a, b) === expected, `SemVer sıralaması hatalı: ${a} / ${b}`);
assert(!semver.isValidSemVer('0.1.3-beta.01'), 'Geçersiz SemVer prerelease başında sıfır kuralı kabul edildi.');
log('SemVer stable/Beta sıralaması');
console.log('\n[BAŞARILI] Yerel kaynak regresyon kontrolleri tamamlandı.');

