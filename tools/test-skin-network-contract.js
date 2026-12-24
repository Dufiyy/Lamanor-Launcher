'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const main = read('main.js');
const preload = read('preload.js');
const html = read('index.html');
const api = read('api/skin-network.js');
const schema = read('supabase/lamanor-skin-network-schema.sql');
const paper = read('server-plugin/lamanor-skin-bridge/src/main/java/net/lamanor/skinbridge/LamanorSkinBridge.java');
const paperConfig = read('server-plugin/lamanor-skin-bridge/src/main/resources/config.yml');
const remote = JSON.parse(read('src/remote-config.json'));

for (const channel of [
  'lamanor-skin-network-status', 'lamanor-skin-network-signup', 'lamanor-skin-network-resend', 'lamanor-skin-network-login',
  'lamanor-skin-network-logout', 'lamanor-skin-network-link-minecraft',
  'lamanor-skin-network-publish', 'lamanor-skin-network-job-status'
]) {
  assert.ok(preload.includes(channel), `Preload IPC missing: ${channel}`);
  assert.ok(main.includes(channel), `Main IPC missing: ${channel}`);
}
assert.ok(html.includes('window.lanor.skinNetwork.publish'));
assert.ok(html.includes('id=\"lamanorResendEmailBtn\"') && preload.includes('resendSignupConfirmation') && api.includes("action === 'auth.resend'"));
assert.ok(api.includes('LAMANOR_PUBLIC_URL') && api.includes('verify-email.html'));
assert.ok(require('node:fs').existsSync(path.join(root,'verify-email.html')));
assert.ok(html.includes('id="lamanorSkinNetworkBox"') && html.includes('id="lamanorSignUpBtn"') && html.includes('id="lamanorLinkMinecraftBtn"'));
assert.ok(!html.includes('id="elyUploadSkinBtn"') && !html.includes('https://ely.by/skins/add'));
assert.ok(!main.includes("ipcMain.handle('skin-prepare-ely-profile'"));
assert.ok(!preload.includes('skin-prepare-ely-profile'));
assert.ok(/^https:\/\//.test(remote.skinNetworkApiUrl) && new URL(remote.skinNetworkApiUrl).pathname === '/api/skin-network', 'Skin Network must use a public HTTPS API endpoint without exposing server credentials.');
assert.ok(main.includes('minecraftAccount.refreshMinecraftSession()') && api.includes('api.minecraftservices.com/minecraft/profile'));
assert.ok(api.includes('SUPABASE_SERVICE_ROLE_KEY') && api.includes('sessionserver.mojang.com/session/minecraft/profile/'));
assert.ok(api.includes('body.minecraftAccessToken') && api.includes('body.expectedTextureUrl'));
assert.ok(!api.includes('MINESKIN_API_KEY') && !api.includes('api.mineskin.org'), 'Harici MineSkin anahtarı/servisi artık kullanılmamalı.');
assert.ok(api.includes('unsigned=false') && api.includes('extractSignedSessionTexture'), 'Mojang Session Server imzalı textures property kullanılmıyor.');
assert.ok(!read('src/remote-config.json').includes('SUPABASE_SERVICE_ROLE_KEY'));
assert.ok(api.includes('rpc/activate_lamanor_skin'));
assert.ok(api.includes('storagePublicUrl') && api.includes("image_url: row.status === 'ready'"), 'Lamanor account must expose owned cloud skin images on other devices.');
assert.ok(html.includes('remote.image_url') && html.includes('cloud:true'), 'Views library must load published Lamanor cloud skins.');
assert.ok(paper.includes('profileId.replace("-", "").equalsIgnoreCase(expectedProfileId)'), 'Paper bridge must verify the signed texture profile ID.');
assert.ok(schema.includes('create or replace function public.activate_lamanor_skin'));
assert.ok(schema.includes('revoke all on function public.activate_lamanor_skin(uuid, uuid) from anon'));
assert.ok(api.includes('rpc/link_lamanor_minecraft_account') && schema.includes('create or replace function public.link_lamanor_minecraft_account') && schema.includes('already linked to another Lamanor account'));
assert.ok(api.includes('UUID-only') && !api.includes('req.query?.username'), 'Public skin resolution kullanıcı adına göre fallback yapmamalı.');
assert.ok(schema.includes('perform 1 from public.minecraft_accounts where id = target_account_id') && schema.includes('for update'), 'Skin aktivasyonu hesap satırını kilitleyerek yarış durumunu önlemeli.');
assert.ok(paper.includes('player.setPlayerProfile(profile)'));
assert.ok(paper.includes('runTaskTimer(this, this::syncOnlinePlayers'));
assert.ok(!paperConfig.includes('allowUsernameFallback') && !paper.includes('&username=') && paper.includes('UUID-only lookup'));
assert.ok(paperConfig.includes("apiEndpoint: ''") && !paperConfig.includes('leaveOriginalSkinWhenMissing'));
assert.ok(!paper.includes('Bukkit.getScheduler().runTaskTimerAsynchronously(this, this::syncOnlinePlayers'));
assert.ok(main.includes('minecraftAccount.applySkin(buffer'));
assert.ok(!html.includes('window.lanor.skins.applyFromData(item.name,model,variants.wide,variants.slim,version,loader,username)'));

console.log('Lamanor Skin Network contract tests passed: account/API IPC, UUID verification, no Ely skin dependency, atomic activation, Paper signed profile bridge and secure online-mode defaults.');
