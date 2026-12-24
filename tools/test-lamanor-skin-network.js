'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createLamanorSkinNetworkManager, normalizeApiUrl } = require('../src/lamanor-skin-network');

function response(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => payload
  };
}

(async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lamanor-skin-network-test-'));
  const sessionFile = path.join(temp, 'session.enc');
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: value => Buffer.from(value, 'utf8').toString('base64'),
    decryptString: value => Buffer.from(value).toString('utf8')
  };
  const calls = [];
  const accessToken = 'access-token-'.padEnd(64, 'a');
  const refreshToken = 'refresh-token-'.padEnd(64, 'r');
  const fetch = async (url, init = {}) => {
    const parsed = new URL(url);
    const action = parsed.searchParams.get('action');
    calls.push({ action, url: parsed.toString(), method: init.method || 'GET', headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null });
    if (action === 'auth.signup') return response({ ok: true, needsEmailVerification: true, session: null, user: { id: 'lamanor-user-1', email: 'player@example.test' } }, 201);
    if (action === 'auth.resend') return response({ ok: true, message: 'Doğrulama e-postası yeniden gönderildi.' });
    if (action === 'auth.login') return response({ ok: true, session: { access_token: accessToken, refresh_token: refreshToken, expires_in: 3600, user: { id: 'lamanor-user-1', email: 'player@example.test', user_metadata: { display_name: 'Dufiy' } } } });
    if (action === 'account.me') return response({ ok: true, account: { id: 'lamanor-user-1', email: 'player@example.test' }, minecraftAccounts: [{ minecraft_uuid: '01234567-89ab-cdef-0123-456789abcdef', username: 'Dufiy1' }], skins: [] });
    if (action === 'minecraft.link') return response({ ok: true, minecraftAccount: { uuid: '01234567-89ab-cdef-0123-456789abcdef', username: 'Dufiy1' } });
    if (action === 'skin.publish') return response({ ok: true, status: 'processing', skinId: '12345678-1234-1234-1234-123456789abc' }, 202);
    if (action === 'skin.status') return response({ ok: true, status: 'ready', active: true });
    if (action === 'auth.logout') return response({ ok: true });
    throw new Error(`Unexpected API action: ${action}`);
  };
  try {
    assert.equal(normalizeApiUrl('https://skins.example.test/api/skin-network'), 'https://skins.example.test/api/skin-network');
    assert.equal(normalizeApiUrl('http://skins.example.test/api/skin-network'), '');
    assert.equal(normalizeApiUrl('https://user:pass@skins.example.test/api/skin-network'), '');
    assert.equal(normalizeApiUrl('https://skins.example.test/api/other'), '');

    const manager = createLamanorSkinNetworkManager({ filePath: sessionFile, safeStorage, fetch, apiUrl: 'https://skins.example.test/api/skin-network' });
    const signup = await manager.signup('player@example.test', 'a sufficiently long test password', 'Dufiy');
    assert.equal(signup.needsEmailVerification, true);
    const resend = await manager.resendSignupConfirmation('player@example.test');
    assert.equal(resend.ok, true);
    const login = await manager.login('player@example.test', 'a sufficiently long test password');
    assert.equal(login.ok, true);
    assert.equal(fs.existsSync(sessionFile), true);
    assert.equal(fs.readFileSync(sessionFile, 'utf8').includes(accessToken), false, 'Access token was written as plaintext.');
    const status = await manager.status();
    assert.equal(status.connected, true);
    assert.equal(status.minecraftAccounts[0].username, 'Dufiy1');

    const linked = await manager.bindMinecraft('minecraft-access-token'.padEnd(64, 'm'));
    assert.equal(linked.minecraftAccount.username, 'Dufiy1');
    const base64 = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString('base64');
    const published = await manager.publishSkin({ minecraftUuid: '01234567-89ab-cdef-0123-456789abcdef', username: 'Dufiy1', name: 'Test Skin', model: 'slim', expectedTextureUrl: 'https://textures.minecraft.net/texture/' + 'a'.repeat(64), minecraftAccessToken: 'minecraft-access-token'.padEnd(64, 'm'), base64: 'A'.repeat(48) });
    assert.equal(published.status, 'processing');
    const job = await manager.getSkinStatus('12345678-1234-1234-1234-123456789abc');
    assert.equal(job.status, 'ready');
    assert.ok(calls.some(call => call.action === 'auth.resend' && call.body.email === 'player@example.test'));
    assert.ok(calls.some(call => call.action === 'account.me' && call.headers.Authorization === `Bearer ${accessToken}`));
    assert.ok(calls.some(call => call.action === 'minecraft.link' && call.body.minecraftAccessToken.length >= 40));
    assert.ok(calls.some(call => call.action === 'skin.publish' && call.body.minecraftUuid === '01234567-89ab-cdef-0123-456789abcdef' && call.body.expectedTextureUrl.startsWith('https://textures.minecraft.net/texture/') && call.body.minecraftAccessToken.length >= 40));

    await manager.logout();
    assert.equal(fs.existsSync(sessionFile), false);
    const brokenManager = createLamanorSkinNetworkManager({ filePath: path.join(temp, 'broken.enc'), safeStorage, fetch: async () => response({ ok: true, session: { access_token: accessToken } }), apiUrl: 'https://skins.example.test/api/skin-network' });
    await assert.rejects(() => brokenManager.login('player@example.test', 'a sufficiently long test password'), /refresh_token/);
    console.log('Lamanor Skin Network manager tests passed: HTTPS endpoint policy, encrypted session storage, email verification/resend, Supabase snake_case session normalization, incomplete-token diagnostics, login/profile, verified Minecraft link, skin publish/status and logout.');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
