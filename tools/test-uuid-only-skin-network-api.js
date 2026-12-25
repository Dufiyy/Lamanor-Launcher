'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');

process.env.SUPABASE_URL = 'https://supabase.uuid-test.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-only-key';
process.env.SUPABASE_ANON_KEY = '';
process.env.MINESKIN_API_KEY = 'test-mineskin-key-not-real';
process.env.LAMANOR_BRIDGE_SHARED_SECRET = 'uuid-bridge-secret-for-tests-only'.padEnd(48, 'x');

const UUID = '01234567-89ab-cdef-0123-456789abcdef';
const USERNAME = 'Dufiy1';
const DEVICE_TOKEN = crypto.randomBytes(32).toString('base64url');
const DEVICE_HASH = crypto.createHash('sha256').update(DEVICE_TOKEN).digest('hex');
const BRIDGE_SECRET = process.env.LAMANOR_BRIDGE_SHARED_SECRET;
const SKIN_ID = '12345678-1234-4234-8234-123456789abc';
const TEXTURE_URL = `https://textures.minecraft.net/texture/${'b'.repeat(64)}`;
const TEXTURE_VALUE = Buffer.from(JSON.stringify({
  timestamp: Date.now(),
  profileId: 'fedcba9876543210fedcba9876543210',
  textures: { SKIN: { url: TEXTURE_URL } }
})).toString('base64');
const MINE_SKIN_RESPONSE = {
  success: true,
  job: { id: 'mine-job-123', status: 'completed' },
  skin: {
    name: 'Test Skin', variant: 'classic',
    texture: { data: { value: TEXTURE_VALUE, signature: 'signed-texture-property'.padEnd(256, 's') }, url: { skin: TEXTURE_URL } }
  }
};

let pairCodeHash = '';
let paired = false;
let savedRow = null;
let priorRows = [];
let failStorageUpload = false;
let failMineSkin = false;
let profilePostCount = 0;
let profilePatchCount = 0;
const calls = [];
const skinPng = (() => {
  const buffer = Buffer.alloc(128);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(buffer, 0);
  buffer.writeUInt32BE(13, 8);
  buffer.write('IHDR', 12, 'ascii');
  buffer.writeUInt32BE(64, 16);
  buffer.writeUInt32BE(64, 20);
  buffer[24] = 8; buffer[25] = 6;
  return buffer;
})();

function response(payload, status = 200) {
  const body = payload === null ? '' : JSON.stringify(payload);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    text: async () => body
  };
}

global.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  const method = String(init.method || 'GET').toUpperCase();
  const headers = init.headers || {};
  calls.push({ url: url.toString(), method, headers, body: init.body });

  if (url.hostname === 'api.mineskin.org') {
    assert.equal(headers.Authorization, `Bearer ${process.env.MINESKIN_API_KEY}`);
    assert.match(String(headers['User-Agent'] || ''), /^LamanorLauncher\//);
    if (url.pathname === '/v2/queue' && method === 'GET') return response({ jobs: [] });
    if (url.pathname === '/v2/queue' && method === 'POST') {
      if (failMineSkin) return response({ errors: [{ message: 'MineSkin API anahtarı bu işlem için yetkisiz.' }] }, 403);
      assert.ok(init.body instanceof FormData, 'MineSkin upload must use multipart/form-data.');
      assert.equal(init.body.get('variant'), 'classic');
      assert.equal(init.body.get('visibility'), 'unlisted');
      return response(MINE_SKIN_RESPONSE, 200);
    }
    throw new Error(`Unexpected MineSkin request: ${method} ${url.pathname}`);
  }

  if (url.hostname !== 'supabase.uuid-test.invalid') throw new Error(`Unexpected host: ${url.hostname}`);
  assert.equal(headers.apikey, process.env.SUPABASE_SERVICE_ROLE_KEY);
  assert.equal(headers.Authorization, `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`);

  if (url.pathname === '/storage/v1/bucket/lamanor-skins' && method === 'GET') return response({ id: 'lamanor-skins', public: true, file_size_limit: 524288, allowed_mime_types: ['image/png'] });
  if (url.pathname.startsWith('/storage/v1/object/lamanor-skins/') && method === 'POST') {
    if (failStorageUpload) return response({ error: { message: 'Storage bucket yazma izni reddedildi.' } }, 403);
    assert.equal(headers['Content-Type'], 'image/png');
    assert.equal(headers['x-upsert'], 'true');
    assert.ok(Buffer.isBuffer(init.body));
    return response({ Key: url.pathname });
  }
  if (!url.pathname.startsWith('/rest/v1/')) throw new Error(`Unexpected Supabase path: ${url.pathname}`);

  const resource = url.pathname.slice('/rest/v1/'.length);
  const query = url.searchParams;
  if (resource === 'rpc/create_guest_skin_pair_code') {
    const body = JSON.parse(init.body);
    assert.match(body.p_code_hash, /^[a-f0-9]{64}$/);
    assert.equal(body.p_device_token_hash, DEVICE_HASH);
    assert.ok(Date.parse(body.p_expires_at) > Date.now());
    pairCodeHash = body.p_code_hash;
    return response(new Date(Date.now() + 600000).toISOString());
  }
  if (resource === 'rpc/consume_guest_skin_pair_code') {
    const body = JSON.parse(init.body);
    assert.equal(body.p_code_hash, pairCodeHash);
    assert.equal(body.p_minecraft_uuid, UUID);
    assert.equal(body.p_username, USERNAME);
    assert.equal(body.p_online_mode, true);
    paired = true;
    return response([{ minecraft_uuid: UUID, username: USERNAME }]);
  }
  if (resource === 'rpc/activate_guest_lamanor_skin') {
    const body = JSON.parse(init.body);
    assert.ok(body.p_skin_id);
    assert.equal(body.p_minecraft_uuid, UUID);
    return response(true);
  }
  if (resource === 'guest_skin_devices') return response(paired ? [{ minecraft_uuid: UUID, username: USERNAME, device_token_hash: DEVICE_HASH }] : []);
  if (resource === 'guest_skin_profiles') {
    if (method === 'POST') {
      profilePostCount++;
      const body = JSON.parse(init.body);
      savedRow = { id: SKIN_ID, ...body, minecraft_uuid: UUID, username: USERNAME, is_active: false };
      return response([savedRow], 201);
    }
    if (method === 'PATCH') {
      profilePatchCount++;
      const body = JSON.parse(init.body);
      savedRow = { ...(savedRow || {}), ...(priorRows[0] || {}), ...body, id: priorRows[0]?.id || SKIN_ID, minecraft_uuid: UUID, username: USERNAME };
      return response([savedRow]);
    }
    if (query.has('skin_hash')) return response(priorRows);
    if (query.get('select') === 'id,created_at') return response([]);
    if (query.get('select') === 'id') return response(savedRow ? [{ id: savedRow.id }] : []);
    if (query.has('is_active')) return response(savedRow ? [{ ...savedRow, status: 'ready', is_active: true, texture_value: TEXTURE_VALUE, texture_signature: 'signed-texture-property'.padEnd(256, 's'), skin_hash: 'a'.repeat(64) }] : []);
    return response(savedRow ? [savedRow] : []);
  }
  throw new Error(`Unexpected Supabase resource: ${method} ${resource}`);
};

function makeResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: '',
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(value = '') { this.body = String(value); }
  };
}

async function invoke(handler, { method = 'GET', action, headers = {}, body = {}, query = {} } = {}) {
  const req = { method, query: { ...(action ? { action } : {}), ...query }, headers, body };
  const res = makeResponse();
  await handler(req, res);
  let payload = {};
  try { payload = res.body ? JSON.parse(res.body) : {}; } catch (_) {}
  return { status: res.statusCode, headers: res.headers, payload };
}

(async () => {
  const handler = require('../api/uuid-skin-network');

  for (const action of ['auth.signup', 'auth.login', 'account.me']) {
    const retired = await invoke(handler, { method: action === 'account.me' ? 'GET' : 'POST', action, body: { email: 'unused@example.test', password: 'unused' } });
    assert.equal(retired.status, 404);
    assert.equal(retired.payload.accountRequired, false);
    assert.match(retired.payload.error, /Lamanor hesabı, e-posta veya parola girişi kullanılmaz/i);
  }

  const legacyUrlHandler = require('../api/skin-network');
  const oldRouteLogin = await invoke(legacyUrlHandler, { method: 'POST', action: 'auth.login', body: { email: 'unused@example.test', password: 'unused' } });
  assert.equal(oldRouteLogin.status, 404);
  assert.equal(oldRouteLogin.payload.accountRequired, false);

  const health = await invoke(handler, { method: 'GET', action: 'network.status' });
  assert.equal(health.status, 200);
  assert.equal(health.payload.version, 7);
  assert.equal(health.payload.accountRegistrationRequired, false);
  assert.equal(health.payload.supabaseAuthRequired, false);
  assert.equal(health.payload.features.accountRegistrationRequired, false);

  const create = await invoke(handler, { method: 'POST', action: 'guest.pair.create', headers: { 'x-lamanor-device-token': DEVICE_TOKEN }, body: {} });
  assert.equal(create.status, 201);
  assert.match(create.payload.code, /^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
  assert.equal(create.payload.accountRequired, false);

  const noSecret = await invoke(handler, { method: 'POST', action: 'guest.pair.verify', body: { code: create.payload.code, uuid: UUID, username: USERNAME, onlineMode: true } });
  assert.equal(noSecret.status, 401);
  const offlineMode = await invoke(handler, { method: 'POST', action: 'guest.pair.verify', headers: { 'x-lamanor-bridge-key': BRIDGE_SECRET }, body: { code: create.payload.code, uuid: UUID, username: USERNAME, onlineMode: false } });
  assert.equal(offlineMode.status, 400);
  const verify = await invoke(handler, { method: 'POST', action: 'guest.pair.verify', headers: { 'x-lamanor-bridge-key': BRIDGE_SECRET }, body: { code: create.payload.code, uuid: UUID, username: USERNAME, onlineMode: true } });
  assert.equal(verify.status, 200);
  assert.equal(verify.payload.minecraft.uuid, UUID);

  const status = await invoke(handler, { method: 'GET', action: 'guest.pair.status', headers: { 'x-lamanor-device-token': DEVICE_TOKEN } });
  assert.equal(status.status, 200);
  assert.equal(status.payload.paired, true);
  assert.equal(status.payload.minecraft.uuid, UUID);

  const preflight = await invoke(handler, { method: 'POST', action: 'guest.skin.preflight', headers: { 'x-lamanor-device-token': DEVICE_TOKEN }, body: {} });
  assert.equal(preflight.status, 200);
  assert.equal(preflight.payload.ready, true);
  assert.deepEqual(preflight.payload.checks.map(check => check.id), ['database-table', 'storage-bucket', 'mineskin-key']);

  const publish = await invoke(handler, {
    method: 'POST', action: 'guest.skin.publish',
    headers: { 'x-lamanor-device-token': DEVICE_TOKEN },
    body: { name: 'Test Skin', model: 'classic', base64: skinPng.toString('base64') }
  });
  assert.equal(publish.status, 200, JSON.stringify(publish.payload));
  assert.equal(publish.payload.ok, true);
  assert.equal(publish.payload.status, 'ready');
  assert.equal(publish.payload.active, true);
  assert.equal(publish.payload.minecraftUuid, UUID);
  assert.ok(calls.some(call => call.url.includes('/storage/v1/object/lamanor-skins/')));
  assert.ok(calls.some(call => call.url === 'https://api.mineskin.org/v2/queue' && call.method === 'POST'));
  assert.ok(calls.some(call => call.url.includes('/rpc/activate_guest_lamanor_skin')));

  // Re-publishing a previously ready but inactive UUID/hash/model row must
  // reactivate it instead of violating the unique UUID/hash/model index.
  priorRows = [{ id: SKIN_ID, status: 'ready', is_active: false, minecraft_uuid: UUID }];
  const reapply = await invoke(handler, {
    method: 'POST', action: 'guest.skin.publish',
    headers: { 'x-lamanor-device-token': DEVICE_TOKEN },
    body: { name: 'Test Skin', model: 'classic', base64: skinPng.toString('base64') }
  });
  assert.equal(reapply.status, 200);
  assert.equal(reapply.payload.reused, true);
  assert.equal(reapply.payload.active, true);

  // Storage errors must identify the failing stage and never stringify an object.
  priorRows = [];
  savedRow = null;
  failStorageUpload = true;
  // Rate limiting isn't part of this test fixture; recent rows are empty.
  const storageFailure = await invoke(handler, {
    method: 'POST', action: 'guest.skin.publish',
    headers: { 'x-lamanor-device-token': DEVICE_TOKEN },
    body: { name: 'Another Skin', model: 'classic', base64: skinPng.toString('base64') }
  });
  assert.equal(storageFailure.status, 403);
  assert.equal(storageFailure.payload.code, 'SKIN_STORAGE_UPLOAD_FAILED');
  assert.equal(storageFailure.payload.stage, 'storage-upload');
  assert.equal(storageFailure.payload.error, 'Storage bucket yazma izni reddedildi.');
  assert.notEqual(storageFailure.payload.error, '[object Object]');

  // A previous failed row is reused and repaired, not duplicated (unique UUID/hash/model index).
  failStorageUpload = false;
  priorRows = [{ id: SKIN_ID, status: 'failed', is_active: false, minecraft_uuid: UUID, created_at: '2020-01-01T00:00:00.000Z' }];
  const postsBeforeFailedRetry = profilePostCount;
  const patchesBeforeFailedRetry = profilePatchCount;
  const failedRetry = await invoke(handler, {
    method: 'POST', action: 'guest.skin.publish',
    headers: { 'x-lamanor-device-token': DEVICE_TOKEN },
    body: { name: 'Test Skin Retry', model: 'classic', base64: skinPng.toString('base64') }
  });
  assert.equal(failedRetry.status, 200, JSON.stringify(failedRetry.payload));
  assert.equal(failedRetry.payload.status, 'ready');
  assert.equal(profilePostCount, postsBeforeFailedRetry, 'Failed row retry must PATCH the existing unique row instead of inserting a duplicate.');
  assert.equal(profilePatchCount, patchesBeforeFailedRetry + 1);

  // MineSkin object-shaped errors must be translated into a readable stage-specific response.
  priorRows = [];
  failMineSkin = true;
  const originalConsoleError = console.error;
  console.error = () => {};
  let mineSkinFailure;
  try {
    mineSkinFailure = await invoke(handler, {
      method: 'POST', action: 'guest.skin.publish',
      headers: { 'x-lamanor-device-token': DEVICE_TOKEN },
      body: { name: 'MineSkin Error Test', model: 'classic', base64: skinPng.toString('base64') }
    });
  } finally { console.error = originalConsoleError; }
  assert.equal(mineSkinFailure.status, 503);
  assert.equal(mineSkinFailure.payload.code, 'MINESKIN_API_KEY_REJECTED');
  assert.equal(mineSkinFailure.payload.stage, 'mineskin-signing');
  assert.match(mineSkinFailure.payload.error, /MineSkin API anahtarı/);
  assert.notEqual(mineSkinFailure.payload.error, '[Object: Object]');
  failMineSkin = false;

  assert.ok(calls.every(call => !call.url.includes('/auth/v1/')));
  const dbCalls = calls.filter(call => call.url.includes('/rest/v1/'));
  assert.ok(dbCalls.every(call => call.headers.Authorization === `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`));
  console.log('UUID-only Skin Network API tests passed: account-free pairing, publish preflight, Supabase Storage, MineSkin signed texture, UUID profile persistence/activation, safe stage errors, failed-row retry and duplicate retry handling.');
})().catch(error => { console.error(error); process.exitCode = 1; });
