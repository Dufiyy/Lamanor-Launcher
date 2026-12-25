'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const main = read('main.js');
const preload = read('preload.js');
const html = read('index.html');
const api = read('api/uuid-skin-network.js');
const legacyRoute = read('api/skin-network.js');
const schema = read('supabase/lamanor-skin-network-schema.sql');
const paper = read('server-plugin/lamanor-skin-bridge/src/main/java/net/lamanor/skinbridge/LamanorSkinBridge.java');
const paperConfig = read('server-plugin/lamanor-skin-bridge/src/main/resources/config.yml');
const remote = JSON.parse(read('src/remote-config.json'));
const pkg = JSON.parse(read('package.json'));
const manager = read('src/uuid-skin-network.js');
const errorMessage = read('src/error-message.js');

// The former account/session path must be absent from every runnable layer.
for (const forbidden of [
  'createLamanorSkinNetworkManager', 'lamanor-skin-network-status',
  'lamanor-skin-network-signup', 'lamanor-skin-network-resend', 'lamanor-skin-network-login',
  'lamanor-skin-network-logout', 'lamanor-skin-network-create-link-code',
  'lamanor-skin-network-publish', 'lamanor-skin-network-job-status',
  'window.lanor.skinNetwork', 'skinNetwork: {'
]) {
  assert.ok(!main.includes(forbidden), `Eski Lamanor hesap yolu main.js içinde kaldı: ${forbidden}`);
  assert.ok(!preload.includes(forbidden), `Eski Lamanor hesap yolu preload.js içinde kaldı: ${forbidden}`);
  assert.ok(!html.includes(forbidden), `Eski Lamanor hesap yolu index.html içinde kaldı: ${forbidden}`);
}
assert.ok(!fs.existsSync(path.join(root, 'src/lamanor-skin-network.js')), 'Eski e-posta/parola skin account manager dosyası silinmemiş.');
assert.ok(!fs.existsSync(path.join(root, 'verify-email.html')), 'Eski Lamanor e-posta doğrulama sayfası silinmemiş.');
assert.ok(!pkg.scripts.check.includes('test-auth-email-flow') && !pkg.scripts.check.includes('test-lamanor-skin-network'), 'Genel test zinciri eski Lamanor hesap akışını çalıştırıyor.');

// One UUID-only API is used by the renderer, main process, Vercel and Paper.
assert.ok(preload.includes('uuidSkinNetwork:') && preload.includes('lamanor-uuid-skin-network-create-link-code'));
assert.ok(main.includes("ipcMain.handle('lamanor-uuid-skin-network-create-link-code'") && main.includes('uuidSkinNetwork.publishSkin'));
assert.ok(html.includes('window.lanor.uuidSkinNetwork.status()') && html.includes('window.lanor.uuidSkinNetwork.publish') && html.includes('window.lanor.uuidSkinNetwork.createLinkCode'));
assert.ok(!html.includes('window.lanor.skinNetwork.status()'), 'Görünüm kütüphanesi eski account status metodunu çağırıyor.');
assert.ok(html.includes('PATCH49') && html.includes('id="lamanorLinkCodePanel"') && html.includes('/lamanorskin link '), 'Yeni build kimliği veya UUID kod paneli görünür değil.');
assert.ok(html.includes('E-posta / parola') && html.includes('Kullanılmıyor'), 'UI Lamanor hesabı gereksinimini açıkça kaldırmıyor.');
assert.ok(!html.includes('id="lamanorAccountConnectedRow"'), 'Eski account connected UI satırı kalmış.');
for (const obsoletePrompt of [
  'Lamanor hesabı gerekli',
  'Önce Lamanor hesabına giriş yap',
  'Lamanor hesabına giriş yap',
  'Lamanor hesabı oluştur',
  'Ücretsiz Lamanor hesabı oluştur'
]) {
  assert.ok(!html.includes(obsoletePrompt), `Eski kullanıcıya görünen Lamanor hesap istemi index.html içinde kaldı: ${obsoletePrompt}`);
}

assert.equal(new URL(remote.skinNetworkApiUrl).pathname, '/api/uuid-skin-network');
assert.ok(manager.includes('/api\\/uuid-skin-network'), 'Launcher yalnızca yeni UUID API endpointini kabul etmeli.');
assert.ok(legacyRoute.includes("require('./uuid-skin-network')"), 'Eski URL geriye uyumlu UUID-only alias olmalı.');
assert.ok(api.includes('accountRegistrationRequired: false') && api.includes('supabaseAuthRequired: false'));
for (const forbidden of ['SUPABASE_ANON_KEY', '/auth/v1/', 'verifyLamanorUser', 'auth.signup', 'auth.login', 'account.me', 'access_token', 'refresh_token']) {
  assert.ok(!api.includes(forbidden), `UUID API içinde eski kullanıcı oturumu/auth bağımlılığı kaldı: ${forbidden}`);
}
assert.ok(api.includes("action === 'guest.pair.create'") && api.includes("action === 'guest.pair.verify'") && api.includes("action === 'guest.skin.publish'"));
assert.ok(api.includes("action === 'guest.skin.preflight'") && api.includes('publishGuestSkin') && api.includes('retryFailedSkins: true'));
assert.ok(api.includes('file_size_limit') && api.includes('allowed_mime_types') && api.includes('MINESKIN_API_KEY'), 'Yayın ön kontrolü Storage bucket boyut/MIME ayarlarını ve MineSkin erişimini denetlemeli.');
assert.ok(html.includes('function errorText(value,fallback)') && html.includes('detailsFor(error)') && html.includes('uuidSkinNetwork.preflight()'), 'Skin yayınlama hataları nesne olarak gösterilmemeli; yapılandırılmış hata ve preflight görünmeli.');
assert.ok(errorMessage.includes('isObjectString') && errorMessage.includes('value.cause') && manager.includes('describeError(data,'), 'API hata nesneleri metne güvenli dönüştürülmeli; [Object: Object] asla kullanıcıya sızmamalı.');
assert.ok(api.includes('LAMANOR_BRIDGE_SHARED_SECRET') && api.includes('timingSafeEqual') && api.includes('x-lamanor-bridge-key'));
assert.ok(api.includes('SUPABASE_SERVICE_ROLE_KEY') && api.includes('MINESKIN_API_KEY'));
assert.ok(api.includes('accountRequired: false'), "Yeni UUID API response'larında accountRequired=false dönmeli.");

// Old email/password calls sent by an older build are explicitly rejected by
// the UUID endpoint, with a clear account-free response rather than a login prompt.
assert.ok(api.includes('Auth actions are deliberately not implemented by this UUID-only endpoint'));
assert.ok(api.includes('Lamanor hesabı, e-posta veya parola girişi kullanılmaz.'));

assert.ok(schema.includes('create table if not exists public.guest_skin_pair_codes'));
assert.ok(schema.includes('consume_guest_skin_pair_code') && schema.includes('for update'));
assert.ok(schema.includes('guest_skin_profiles_one_active_per_uuid'));
assert.ok(paper.includes('Bukkit.getOnlineMode()') && paper.includes('player.getUniqueId()') && paper.includes('player.getName()'));
assert.ok(paper.includes('player.setPlayerProfile(profile)') && paper.includes('new ProfileProperty("textures"'));
assert.ok(paper.includes('endsWith("/api/uuid-skin-network")'), 'Paper eklentisi yeni API route adresini kabul etmeli.');
assert.ok(paperConfig.includes('/api/uuid-skin-network') || paperConfig.includes("apiEndpoint: ''"));
assert.ok(!paperConfig.includes('SUPABASE_SERVICE_ROLE_KEY') && !paperConfig.includes('MINESKIN_API_KEY'));

console.log('Accountless Skin Network contract passed: legacy account IPC/manager/UI removed, UUID-only API endpoint enforced, old API URL safely aliases UUID-only API, Paper bridge and profile skin sync retained.');
