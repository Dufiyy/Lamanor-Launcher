'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createYggdrasilAccountManager, normalizeApiRoot } = require('../src/yggdrasil-account');

const uuid = '123456781234123412341234567890ab';
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lamanor-yggdrasil-'));
const safeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: value => Buffer.from(`enc:${value}`, 'utf8'),
  decryptString: value => {
    const text = value.toString('utf8');
    if (!text.startsWith('enc:')) throw new Error('bad encrypted token');
    return text.slice(4);
  }
};
const calls = [];
let multiProfileMode = false;
const profileB = { id: 'abcdefabcdefabcdefabcdefabcdefab', name: 'LamaAlt' };
const fetch = async (url, init = {}) => {
  calls.push({ url: String(url), method: init.method || 'GET', body: init.body || null });
  if (String(url) === 'https://littleskin.cn/api/yggdrasil/') {
    return new Response(JSON.stringify({ meta: { serverName: 'LittleSkin' }, signaturePublickey: 'test-key', skinDomains: ['littleskin.cn'] }), { status: 200 });
  }
  if (String(url).endsWith('/authserver/authenticate')) {
    if (multiProfileMode) return new Response(JSON.stringify({ accessToken: 'pending-access-token-12345', clientToken: 'pending-client-token-12345', availableProfiles: [{ id: uuid, name: 'LamaPlayer' }, profileB] }), { status: 200 });
    return new Response(JSON.stringify({ accessToken: 'access-token-12345', clientToken: 'client-token-12345', selectedProfile: { id: uuid, name: 'LamaPlayer' } }), { status: 200 });
  }
  if (String(url).endsWith('/authserver/refresh')) {
    const request = init.body ? JSON.parse(init.body) : {};
    const selectedProfile = request.selectedProfile && String(request.selectedProfile.id).replace(/-/g, '') === profileB.id ? profileB : { id: uuid, name: 'LamaPlayer' };
    return new Response(JSON.stringify({ accessToken: 'refreshed-token-12345', clientToken: 'client-token-12345', selectedProfile }), { status: 200 });
  }
  if (String(url).endsWith('/authserver/invalidate')) return new Response(null, { status: 204 });
  throw new Error(`Unexpected URL: ${url}`);
};
(async () => {
  try {
    assert.throws(() => normalizeApiRoot('https://evil.example/api', 'littleskin'), /izin verilen HTTPS/);
    const manager = createYggdrasilAccountManager({ dataDir: temp, safeStorage, fetch });
    const providers = manager.providers();
    assert.deepEqual(providers.map(item => item.id), ['ely.by', 'littleskin']);
    assert.equal(providers[0].apiRoot, 'https://authserver.ely.by/api/authlib-injector');
    assert.equal(providers[0].registerUrl, 'https://account.ely.by/register');
    assert.equal(providers[1].registerUrl, 'https://littleskin.cn/auth/register');
    const verified = await manager.verifyProvider('littleskin');
    assert.equal(verified.ok, true);
    const login = await manager.authenticate('littleskin', 'player@example.test', 'do-not-persist-this-password');
    assert.equal(login.ok, true);
    assert.equal(login.account.name, 'LamaPlayer');
    const recordText = fs.readFileSync(path.join(temp, 'accounts', 'littleskin.json'), 'utf8');
    assert.equal(recordText.includes('do-not-persist-this-password'), false, 'Provider password must never be written to disk.');
    const status = manager.status();
    assert.equal(status.activeProviderId, 'littleskin');
    assert.equal(status.active.username, 'LamaPlayer');
    assert.equal(JSON.stringify(status).includes('access-token-12345'), false, 'Status must never expose access tokens.');
    const session = await manager.getLaunchSession();
    assert.equal(session.authMode, 'yggdrasil');
    assert.equal(session.profile.name, 'LamaPlayer');
    assert.equal(session.accessToken, 'refreshed-token-12345');
    assert.equal(session.apiRoot, 'https://littleskin.cn/api/yggdrasil');
    assert.equal(calls.some(item => item.method === 'POST' && item.url.endsWith('/authserver/refresh')), true);
    // Account can own more than one game profile: the launcher must ask and bind the chosen profile.
    multiProfileMode = true;
    const pendingLogin = await manager.authenticate('littleskin', 'player@example.test', 'another-password-not-persisted');
    assert.equal(pendingLogin.needsProfileSelection, true);
    assert.equal(pendingLogin.profiles.length, 2);
    const selected = await manager.selectProfile(pendingLogin.loginId, profileB.id);
    assert.equal(selected.account.name, 'LamaAlt');
    assert.equal(manager.status().active.username, 'LamaAlt');
    const logout = await manager.logout('littleskin');
    assert.equal(logout.ok, true);
    assert.equal(manager.status().active, null);
    console.log('Yggdrasil account tests passed: allowlisted providers, metadata verification, password non-persistence, encrypted tokens, multi-profile selection, status redaction, refresh, active session and logout.');
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
