#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const main = read('main.js');
const html = read('index.html');
const preload = read('preload.js');
const api = read('api/skin-network.js');
const schema = read('supabase/lamanor-skin-network-schema.sql');
const bridge = read('server-plugin/lamanor-skin-bridge/src/main/java/net/lamanor/skinbridge/LamanorSkinBridge.java');
const bridgeConfig = read('server-plugin/lamanor-skin-bridge/src/main/resources/config.yml');
const network = read('src/lamanor-skin-network.js');

const applyStart = html.indexOf('window.applySkinToMinecraft=async function(index){');
const applyEnd = html.indexOf('\nwindow.loadInstalledMods=async function(){', applyStart);
assert(applyStart >= 0 && applyEnd > applyStart, 'Görünüm uygulama akışı bulunamadı.');
const applyUi = html.slice(applyStart, applyEnd);

// Views now publishes one selected skin to the Lamanor Network; it must not
// silently convert Vanilla to Fabric or call the previous local-provider path.
assert(applyUi.includes('window.lanor.skinNetwork.publish') && applyUi.includes('window.lanor.skinNetwork.jobStatus'), 'Skin seçimi merkezi Lamanor API ve imzalama kuyruğuna gitmiyor.');
assert(!applyUi.includes('selectOrInstallLoaderProfile') && !applyUi.includes('prepareElyProfile') && !applyUi.includes('applyFromData'), 'Skin seçimi eski Ely/CustomSkinLoader yerel akışına bağlı.');
assert(html.includes('id="lamanorSkinNetworkBox"') && !html.includes('id="elyUploadSkinBtn"') && !html.includes('id="yggProviderSelect"'), 'Skin Studio eski Ely/Yggdrasil hesap ekranını hâlâ gösteriyor.');

// A verified Minecraft Java identity is linked to one Lamanor account atomically.
assert(main.includes("ipcMain.handle('lamanor-skin-network-link-minecraft'") && main.includes('setSelectedAuthMode(\'microsoft\')'), 'Lamanor kimliği bağlandığında aynı Microsoft Minecraft UUID ile oyun başlatma seçilmiyor.');
assert(api.includes('api.minecraftservices.com/minecraft/profile') && api.includes('rpc/link_lamanor_minecraft_account'), 'Minecraft UUID, Minecraft Services ile doğrulanmıyor veya atomik tek-sahip kuralı yok.');
assert(schema.includes('create or replace function public.link_lamanor_minecraft_account') && schema.includes('already linked to another Lamanor account'), 'Aynı Minecraft UUID iki Lamanor hesabına atomik olarak bağlanmaya karşı korunmuyor.');

// Every account can have exactly one active signed skin; model differences are distinct.
assert(schema.includes('skin_profiles_one_active_per_account') && schema.includes('skin_profiles_account_hash_model'), 'Skin UUID başına tek aktif kayıt veya Classic/Slim ayrımı eksik.');
assert(api.includes('rpc/activate_lamanor_skin') && api.includes('texture_signature'), 'Aktif skin atomik ve imzalı texture property ile yayınlanmıyor.');
assert(api.includes('sessionserver.mojang.com/session/minecraft/profile/') && api.includes('unsigned=false'), 'Mojang Session Server imzalı texture kaynağı yok.');
assert(api.includes('extractSignedSessionTexture') && api.includes('expected_texture_url'), "İmzalı texture seçilen Minecraft hesabının aktif skin URL'siyle eşleştirilmiyor.");
assert(!api.includes('MINESKIN_API_KEY') && !api.includes('api.mineskin.org'), 'Skin sistemi harici imza sağlayıcısına bağımlı kalmış.');

// Paper bridge resolves by authenticated online UUID only and applies signed property.
assert(bridge.includes('?action=skin.resolve&uuid=') && bridge.includes('UUID-only lookup'), 'Paper bridge yalnızca UUID üzerinden çözümleme yapmıyor.');
assert(!bridge.includes('&username=') && !bridgeConfig.includes('allowUsernameFallback'), 'Offline-mode username spoof fallback hâlâ etkin.');
assert(bridge.includes('isValidSignedTexture') && bridge.includes('player.setPlayerProfile(profile)'), 'İmzalı texture Paper oyuncu profiline uygulanmıyor.');
assert(bridge.includes('runTaskAsynchronously') && bridge.includes('runTask(this,'), 'Ağ isteği async, Player profile değişikliği ana thread üzerinde yapılmıyor.');

// Session secrets remain encrypted on the launcher; service credentials stay server-only.
assert(network.includes('safeStorage.encryptString') && network.includes('safeStorage.decryptString'), 'Lamanor oturumu işletim sistemi güvenli depolamasında şifrelenmiyor.');
assert(api.includes('SUPABASE_SERVICE_ROLE_KEY') && !read('src/remote-config.json').includes('SUPABASE_SERVICE_ROLE_KEY'), 'Backend gizli anahtarları launcher yapılandırmasına sızıyor.');
const skinNetworkUrl = new URL(JSON.parse(read('src/remote-config.json')).skinNetworkApiUrl);
assert(skinNetworkUrl.protocol === 'https:' && skinNetworkUrl.pathname === '/api/skin-network', 'Skin Network public HTTPS endpoint formatı geçersiz.');
assert(api.includes('LAMANOR_PUBLIC_URL') && api.includes('redirect_to=') && fs.existsSync(path.join(root,'verify-email.html')), 'Supabase e-posta doğrulaması Vercel özel sayfasına yönlendirilmiyor.');

// Public Mojang lookup is still available as a read-only lookup, not ownership proof.
const publicSkin = read('src/public-skin-service.js');
assert(publicSkin.includes('minecraft/profile/lookup/name/') && publicSkin.includes('sessionserver.mojang.com/session/minecraft/profile/'), 'Herkese açık Mojang oyuncu skin araması korunmuyor.');
console.log('Skin visibility contract tests passed: Lamanor account, verified Minecraft UUID, atomic ownership, signed skin, UUID-only Paper bridge and no Ely skin-account requirement.');
