'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { formatUuid, validateSkinPng, createMinecraftAccountManager, REDIRECT_URI, CALLBACK_PORT, CALLBACK_HOST } = require('../src/minecraft-account');
assert.equal(formatUuid('123456781234123412341234567890ab'), '12345678-1234-1234-1234-1234567890ab');
assert.equal(formatUuid('not-a-uuid'), '');
assert.equal(CALLBACK_PORT, 0, 'OAuth port should be allocated dynamically');
assert.equal(CALLBACK_HOST, 'localhost');
assert.equal(REDIRECT_URI, 'http://localhost');
const png = Buffer.alloc(64 * 64 * 4 + 33);
Buffer.from([137,80,78,71,13,10,26,10]).copy(png, 0);
png.write('IHDR', 12, 'ascii');
png.writeUInt32BE(64, 16);
png.writeUInt32BE(64, 20);
assert.doesNotThrow(() => validateSkinPng(png));
assert.throws(() => validateSkinPng(Buffer.from('not png')));
const wrongSize = Buffer.from(png); wrongSize.writeUInt32BE(128, 16);
assert.throws(() => validateSkinPng(wrongSize));

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lamanor-ms-account-'));
try {
  const accountFile = path.join(tempRoot, 'microsoft-account.json');
  const encryptedToken = Buffer.from('fake-refresh-token', 'utf8').toString('base64');
  fs.writeFileSync(accountFile, JSON.stringify({
    schemaVersion: 1, uuid: '12345678-1234-1234-1234-1234567890ab', username: 'LamanorTest',
    refreshTokenEncrypted: encryptedToken,
    lastAppliedSkin: { name: 'Test Skin', variant: 'slim', skinId: 'skin-id-1', appliedAt: '2026-12-20T00:00:00.000Z' }
  }));
  const manager = createMinecraftAccountManager({
    accountFile,
    safeStorage: { isEncryptionAvailable: () => true, decryptString: value => value.toString('utf8'), encryptString: value => Buffer.from(value, 'utf8') },
    shell: { openExternal: async () => {} },
    http: { createServer: () => { throw new Error('Not used in status-only test'); } },
    fetch: async () => { throw new Error('Network must not be used in status-only test'); },
    getClientId: () => '12345678-1234-1234-1234-1234567890ab'
  });
  const status = manager.status();
  assert.equal(status.connected, true);
  assert.equal(status.username, 'LamanorTest');
  assert.equal(status.lastAppliedSkin.name, 'Test Skin');
  assert.equal(status.lastAppliedSkin.variant, 'slim');
} finally { fs.rmSync(tempRoot, { recursive: true, force: true }); }
console.log('Minecraft account helper tests passed.');


// Exercise the authenticated Microsoft profile read + skin upload verification
// with mocked endpoints. No real Microsoft credentials or network are used.
const profileTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'lamanor-ms-profile-'));
(async () => {
  try {
    const accountFile = path.join(profileTemp, 'microsoft-account.json');
    fs.writeFileSync(accountFile, JSON.stringify({
      schemaVersion: 1,
      uuid: '12345678-1234-1234-1234-1234567890ab',
      username: 'LamanorTest',
      refreshTokenEncrypted: Buffer.from('profile-test-refresh-token', 'utf8').toString('base64')
    }));
    let uploaded = false;
    const requests = [];
    const activeProfile = () => ({
      id: '123456781234123412341234567890ab',
      name: 'LamanorTest',
      skins: [{
        id: uploaded ? 'skin-updated-42' : 'skin-current-1',
        state: 'ACTIVE',
        variant: uploaded ? 'SLIM' : 'CLASSIC',
        url: uploaded ? 'https://textures.minecraft.net/texture/newskin42' : 'https://textures.minecraft.net/texture/oldskin1'
      }],
      capes: []
    });
    const mockedFetch = async (url, init = {}) => {
      const address = String(url);
      requests.push({ address, method: init.method || 'GET' });
      if (address === 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token') {
        return new Response(JSON.stringify({ access_token: 'mock-ms-access-token', refresh_token: 'mock-ms-refresh-rotated', expires_in: 3600 }), { status: 200 });
      }
      if (address === 'https://user.auth.xboxlive.com/user/authenticate') {
        return new Response(JSON.stringify({ Token: 'mock-xbl-token', DisplayClaims: { xui: [{ uhs: 'mock-user-hash', xid: '2533274790000000' }] } }), { status: 200 });
      }
      if (address === 'https://xsts.auth.xboxlive.com/xsts/authorize') {
        return new Response(JSON.stringify({ Token: 'mock-xsts-token' }), { status: 200 });
      }
      if (address === 'https://api.minecraftservices.com/authentication/login_with_xbox') {
        return new Response(JSON.stringify({ access_token: 'mock-minecraft-access-token', expires_in: 3600 }), { status: 200 });
      }
      if (address === 'https://api.minecraftservices.com/minecraft/profile' && (init.method || 'GET') === 'GET') {
        return new Response(JSON.stringify(activeProfile()), { status: 200 });
      }
      if (address === 'https://api.minecraftservices.com/minecraft/profile/skins' && init.method === 'POST') {
        uploaded = true;
        return new Response(null, { status: 200 });
      }
      throw new Error(`Unexpected mocked Microsoft endpoint: ${address}`);
    };
    const manager = createMinecraftAccountManager({
      accountFile,
      safeStorage: {
        isEncryptionAvailable: () => true,
        decryptString: value => value.toString('utf8'),
        encryptString: value => Buffer.from(value, 'utf8')
      },
      shell: { openExternal: async () => {} },
      http: { createServer: () => { throw new Error('OAuth server not used in this test'); } },
      fetch: mockedFetch,
      getClientId: () => '12345678-1234-1234-1234-1234567890ab'
    });
    const profile = await manager.getProfile();
    assert.equal(profile.ok, true);
    assert.equal(profile.account.username, 'LamanorTest');
    assert.equal(profile.activeSkin.id, 'skin-current-1');
    assert.equal(profile.activeSkin.variant, 'classic');
    assert.equal(profile.activeSkin.url, 'https://textures.minecraft.net/texture/oldskin1');

    const applied = await manager.applySkin(png, 'slim', 'Patch36 Test Skin');
    assert.equal(applied.ok, true);
    assert.equal(applied.activeSkin.id, 'skin-updated-42');
    assert.equal(applied.activeSkin.variant, 'slim');
    assert.equal(applied.skinId, 'skin-updated-42');
    assert.equal(manager.status().lastAppliedSkin.name, 'Patch36 Test Skin');
    assert.equal(requests.some(item => item.address.endsWith('/minecraft/profile/skins') && item.method === 'POST'), true);
    const persisted = fs.readFileSync(accountFile, 'utf8');
    assert.equal(persisted.includes('mock-minecraft-access-token'), false);
    assert.equal(persisted.includes('mock-ms-refresh-rotated'), false, 'Refresh token must remain encrypted in persisted account file.');
    console.log('Microsoft profile tests passed: refresh, public-safe active skin profile, upload POST, server-side active skin re-read, variant/id verification and encrypted refresh token.');
  } finally { fs.rmSync(profileTemp, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
