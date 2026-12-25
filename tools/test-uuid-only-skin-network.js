'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  generateGuestDeviceToken,
  normalizeGuestDeviceToken,
  hashGuestDeviceToken
} = require('../vercel-skin-network/lib/core');
const { createUuidSkinNetworkManager, normalizeApiUrl } = require('../src/uuid-skin-network');
const { describeError, isObjectString } = require('../src/error-message');

function response(payload, status = 200) {
  return { ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => payload };
}

(async () => {
  assert.equal(normalizeApiUrl('https://skins.example.test/api/uuid-skin-network'), 'https://skins.example.test/api/uuid-skin-network');
  assert.equal(normalizeApiUrl('http://skins.example.test/api/uuid-skin-network'), '');
  assert.equal(describeError({ error: { message: 'MineSkin anahtarı reddedildi.' } }), 'MineSkin anahtarı reddedildi.');
  assert.notEqual(describeError({ code: 'SUPABASE_ERROR', status: 503 }), '[object Object]');
  assert.equal(isObjectString('[Object: Object]'), true);
  assert.equal(isObjectString('[object Object]'), true);
  assert.equal(describeError(Object.assign(new Error('[Object: Object]'), { code: 'STORAGE_DENIED', cause: { message: 'Storage yazma izni reddedildi.' } })), 'Storage yazma izni reddedildi.');

  const token = generateGuestDeviceToken();
  assert.equal(token.length, 43);
  assert.equal(normalizeGuestDeviceToken(token), token);
  assert.equal(normalizeGuestDeviceToken('not-a-token'), '');
  assert.match(hashGuestDeviceToken(token), /^[a-f0-9]{64}$/);
  assert.notEqual(hashGuestDeviceToken(token), hashGuestDeviceToken(generateGuestDeviceToken()));

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lamanor-uuid-skin-test-'));
  const filePath = path.join(temp, 'uuid-device.enc');
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: value => Buffer.from(value, 'utf8').toString('base64'),
    decryptString: value => Buffer.from(Buffer.isBuffer(value) ? value.toString('utf8') : String(value), 'base64').toString('utf8')
  };
  const calls = [];
  let paired = false;
  let lastToken = '';
  const fetch = async (url, init = {}) => {
    const parsed = new URL(url);
    const action = parsed.searchParams.get('action');
    const headers = init.headers || {};
    calls.push({ action, method: init.method || 'GET', headers, body: init.body ? JSON.parse(init.body) : null });
    if (action === 'network.status') return response({ ok: true, service: 'Lamanor UUID Skin Network', features: { accountRegistrationRequired: false, mineSkinSigningConfigured: true, paperBridgeConfigured: true } });
    if (action === 'guest.pair.create') {
      lastToken = headers['X-Lamanor-Device-Token'];
      assert.match(lastToken, /^[A-Za-z0-9_-]{43}$/);
      assert.equal(headers.Authorization, undefined, 'No Lamanor account Bearer token may be sent.');
      return response({ ok: true, code: 'ABCDE-FG234', expiresAt: '2026-12-25T18:00:00.000Z', expiresInSeconds: 600 }, 201);
    }
    if (action === 'guest.pair.status') {
      assert.equal(headers['X-Lamanor-Device-Token'], lastToken);
      return response(paired
        ? { ok: true, paired: true, pending: false, minecraft: { uuid: '01234567-89ab-cdef-0123-456789abcdef', username: 'Dufiy1' }, features: { mineSkinSigningConfigured: true, paperBridgeConfigured: true } }
        : { ok: true, paired: false, pending: true, expiresAt: '2026-12-25T18:00:00.000Z' });
    }
    if (action === 'guest.skin.preflight') return response({ ok: true, ready: true, accountRequired: false, checks: [{ id: 'database-table', ok: true }, { id: 'storage-bucket', ok: true }, { id: 'mineskin-key', ok: true }] });
    if (action === 'guest.skin.publish') {
      assert.equal(headers['X-Lamanor-Device-Token'], lastToken);
      assert.equal(headers.Authorization, undefined);
      assert.equal(Object.hasOwn(JSON.parse(init.body), 'minecraftUuid'), false, 'UUID must be obtained from the bound device token, not client input.');
      return response({ ok: true, status: 'processing', active: false, skinId: '12345678-1234-4234-8234-123456789abc' }, 202);
    }
    if (action === 'guest.skin.status') return response({ ok: true, status: 'ready', active: true });
    if (action === 'guest.device.revoke') return response({ ok: true, revoked: true });
    throw new Error(`Unexpected UUID Skin Network action: ${action}`);
  };

  try {
    const manager = createUuidSkinNetworkManager({ filePath, safeStorage, fetch, apiUrl: 'https://skins.example.test/api/uuid-skin-network' });
    const initial = await manager.status();
    assert.equal(initial.ok, true);
    assert.equal(initial.connected, false);
    assert.equal(initial.features.accountRegistrationRequired, false);

    const created = await manager.createLinkCode();
    assert.equal(created.ok, true);
    assert.equal(created.code, 'ABCDE-FG234');
    assert.equal(fs.existsSync(filePath), true);
    assert.equal(fs.readFileSync(filePath, 'utf8').includes(lastToken), false, 'Device token must never be written as plaintext.');
    const encryptedPayload = JSON.parse(safeStorage.decryptString(fs.readFileSync(filePath)));
    assert.equal(encryptedPayload.deviceToken, lastToken);
    assert.equal(encryptedPayload.pendingCode, 'ABCDE-FG234');

    const pending = await manager.status();
    assert.equal(pending.pending, true);
    assert.equal(pending.pendingCode, 'ABCDE-FG234');
    paired = true;
    const linked = await manager.status();
    assert.equal(linked.connected, true);
    assert.equal(linked.minecraftAccounts[0].minecraft_uuid, '01234567-89ab-cdef-0123-456789abcdef');
    assert.equal(linked.minecraftAccounts[0].username, 'Dufiy1');
    assert.equal(JSON.parse(safeStorage.decryptString(fs.readFileSync(filePath))).pendingCode, '', 'Pending code should be erased once UUID pairing is complete.');

    const preflight = await manager.preflight();
    assert.equal(preflight.ready, true);
    const publish = await manager.publishSkin({ name: 'Test Skin', model: 'slim', base64: 'A'.repeat(48) });
    assert.equal(publish.status, 'processing');
    const job = await manager.getSkinStatus('12345678-1234-4234-8234-123456789abc');
    assert.equal(job.status, 'ready');

    const recreated = createUuidSkinNetworkManager({ filePath, safeStorage, fetch, apiUrl: 'https://skins.example.test/api/uuid-skin-network' });
    const restored = await recreated.status();
    assert.equal(restored.connected, true, 'Encrypted UUID device token must persist across Launcher restarts.');

    await manager.forgetDevice();
    assert.equal(fs.existsSync(filePath), false);
    assert.ok(calls.some(call => call.action === 'guest.pair.create'));
    assert.ok(calls.some(call => call.action === 'guest.pair.status'));
    assert.ok(calls.some(call => call.action === 'guest.skin.preflight'));
    assert.ok(calls.some(call => call.action === 'guest.skin.publish'));
    assert.ok(calls.some(call => call.action === 'guest.skin.status'));
    assert.ok(calls.every(call => !call.headers.Authorization), 'Guest flow must not use email/password account bearer sessions.');
    console.log('UUID-only Skin Network manager tests passed: encrypted device capability, one-time pairing, account-free preflight/publish/status, structured errors, restart persistence and revoke.');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
