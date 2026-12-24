'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');

process.env.SUPABASE_URL = 'https://supabase.example.test';
process.env.SUPABASE_ANON_KEY = 'test-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
delete process.env.MINESKIN_API_KEY;

const UUID = '01234567-89ab-cdef-0123-456789abcdef';
const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SKIN_ID = '12345678-1234-4234-8234-123456789abc';
const TEXTURE_URL = `https://textures.minecraft.net/texture/${'a'.repeat(64)}`;
const PNG = Buffer.alloc(33);
Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(PNG, 0);
PNG.writeUInt32BE(13, 8); PNG.write('IHDR', 12, 'ascii');
PNG.writeUInt32BE(64, 16); PNG.writeUInt32BE(64, 20); PNG[24] = 8; PNG[25] = 6;
const SKIN_HASH = crypto.createHash('sha256').update(PNG).digest('hex');
const TEXTURE_VALUE = Buffer.from(JSON.stringify({
  timestamp: Date.now(),
  profileId: UUID.replace(/-/g, ''),
  profileName: 'Dufiy1',
  textures: { SKIN: { url: TEXTURE_URL, metadata: { model: 'slim' } } }
})).toString('base64');
const TEXTURE_SIGNATURE = 'signed-texture-property'.padEnd(256, 's');
const ACCESS_TOKEN = 'lamanor-access-token'.padEnd(64, 'L');
const MC_TOKEN = 'minecraft-access-token'.padEnd(64, 'M');

let insertedSkin = null;
let activeSkin = null;
const calls = [];

function response(payload, status = 200) {
  const isBuffer = Buffer.isBuffer(payload);
  const body = isBuffer ? '' : (typeof payload === 'string' ? payload : JSON.stringify(payload));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: name => name.toLowerCase() === 'content-length' && isBuffer ? String(payload.length) : null },
    text: async () => body,
    arrayBuffer: async () => isBuffer ? payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength) : Buffer.from(body)
  };
}

global.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  const method = String(init.method || 'GET').toUpperCase();
  calls.push({ url: url.toString(), method, headers: init.headers || {} });

  if (url.hostname === 'supabase.example.test' && url.pathname === '/auth/v1/user') {
    assert.equal(init.headers.Authorization, `Bearer ${ACCESS_TOKEN}`);
    return response({ id: USER_ID, email: 'player@example.test', user_metadata: { display_name: 'Dufiy' } });
  }
  if (url.hostname === 'api.minecraftservices.com' && url.pathname === '/minecraft/profile') {
    assert.equal(init.headers.Authorization, `Bearer ${MC_TOKEN}`);
    return response({
      id: UUID.replace(/-/g, ''),
      name: 'Dufiy1',
      skins: [{ id: 'active-skin-id', state: 'ACTIVE', url: TEXTURE_URL, variant: 'slim' }]
    });
  }
  if (url.hostname === 'textures.minecraft.net') {
    assert.equal(method, 'GET');
    assert.equal(init.redirect, 'error', 'Canonical texture fetch must not follow redirects.');
    return response(PNG);
  }
  if (url.hostname === 'sessionserver.mojang.com') {
    assert.match(url.pathname, new RegExp(`/session/minecraft/profile/${UUID.replace(/-/g, '')}$`));
    assert.equal(url.searchParams.get('unsigned'), 'false');
    return response({
      id: UUID.replace(/-/g, ''),
      name: 'Dufiy1',
      properties: [{ name: 'textures', value: TEXTURE_VALUE, signature: TEXTURE_SIGNATURE }]
    });
  }
  if (url.hostname === 'supabase.example.test' && url.pathname.startsWith('/storage/v1/object/lamanor-skins/')) {
    assert.equal(method, 'POST');
    return response({ Key: 'lamanor-skins/test.png' });
  }
  if (url.hostname === 'supabase.example.test' && url.pathname.startsWith('/rest/v1/')) {
    const resource = url.pathname.slice('/rest/v1/'.length);
    if (resource === 'minecraft_accounts') {
      if (url.searchParams.get('owner_id') === `eq.${USER_ID}` && url.searchParams.get('minecraft_uuid') === `eq.${UUID}`) {
        return response([{ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', username: 'Dufiy1' }]);
      }
      if (url.searchParams.get('minecraft_uuid') === `eq.${UUID}`) {
        return response([{ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', minecraft_uuid: UUID, username: 'Dufiy1', username_norm: 'dufiy1' }]);
      }
      if (url.searchParams.get('owner_id') === `eq.${USER_ID}`) {
        return response([{ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', minecraft_uuid: UUID, username: 'Dufiy1', verified_at: new Date().toISOString(), created_at: new Date().toISOString() }]);
      }
      return response([]);
    }
    if (resource === 'skin_profiles' && method === 'GET') {
      if (url.searchParams.get('id') === `eq.${SKIN_ID}`) return response(insertedSkin ? [insertedSkin] : []);
      if (url.searchParams.get('is_active') === 'eq.true') return response(activeSkin ? [activeSkin] : []);
      if (url.searchParams.get('owner_id') === `eq.${USER_ID}`) {
        return response(activeSkin ? [{ ...activeSkin, storage_path: `${USER_ID}/${UUID}/${SKIN_HASH}.png`, username: 'Dufiy1' }] : []);
      }
      return response([]);
    }
    if (resource === 'skin_profiles' && method === 'POST') {
      const body = JSON.parse(init.body);
      assert.equal(body.expected_texture_url, TEXTURE_URL);
      assert.equal(body.status, 'processing');
      insertedSkin = {
        ...body,
        id: SKIN_ID,
        owner_id: USER_ID,
        minecraft_account_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        created_at: new Date().toISOString()
      };
      return response([insertedSkin], 201);
    }
    if (resource === 'skin_profiles' && method === 'PATCH') {
      const patch = JSON.parse(init.body);
      insertedSkin = { ...insertedSkin, ...patch };
      return response(null, 204);
    }
    if (resource === 'rpc/activate_lamanor_skin') {
      insertedSkin = { ...insertedSkin, is_active: true };
      activeSkin = { ...insertedSkin, is_active: true };
      return response(true);
    }
  }
  throw new Error(`Unexpected fetch: ${method} ${url.toString()}`);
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

async function invoke(handler, { method = 'GET', query = {}, headers = {}, body = {} } = {}) {
  const req = { method, query, headers, body };
  const res = makeResponse();
  await handler(req, res);
  let payload = {};
  try { payload = res.body ? JSON.parse(res.body) : {}; } catch (_) {}
  return { status: res.statusCode, headers: res.headers, payload };
}

(async () => {
  const handler = require('../api/skin-network');
  const authHeaders = { authorization: `Bearer ${ACCESS_TOKEN}` };

  // CORS preflight must work even before server environment variables are configured.
  const savedEnv = {
    url: process.env.SUPABASE_URL,
    anon: process.env.SUPABASE_ANON_KEY,
    service: process.env.SUPABASE_SERVICE_ROLE_KEY
  };
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_ANON_KEY;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const preflight = await invoke(handler, { method: 'OPTIONS' });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers['access-control-allow-origin'], '*');
  process.env.SUPABASE_URL = savedEnv.url;
  process.env.SUPABASE_ANON_KEY = savedEnv.anon;
  process.env.SUPABASE_SERVICE_ROLE_KEY = savedEnv.service;

  const invalidResolve = await invoke(handler, { method: 'GET', query: { action: 'skin.resolve', username: 'Dufiy1' } });
  assert.equal(invalidResolve.status, 400, 'Public resolve must reject username-only lookup.');

  const published = await invoke(handler, {
    method: 'POST',
    query: { action: 'skin.publish' },
    headers: authHeaders,
    body: {
      minecraftUuid: UUID,
      username: 'Dufiy1',
      minecraftAccessToken: MC_TOKEN,
      expectedTextureUrl: TEXTURE_URL,
      name: 'Dufiy görünümü',
      model: 'slim',
      base64: PNG.toString('base64')
    }
  });
  assert.equal(published.status, 202);
  assert.equal(published.payload.status, 'processing');
  assert.equal(published.payload.signingSource, 'minecraft-sessionserver');
  assert.equal(insertedSkin.status, 'processing');

  const status = await invoke(handler, { method: 'GET', query: { action: 'skin.status', skinId: SKIN_ID }, headers: authHeaders });
  assert.equal(status.status, 200);
  assert.equal(status.payload.status, 'ready');
  assert.equal(status.payload.active, true);
  assert.equal(insertedSkin.texture_value, TEXTURE_VALUE);
  assert.equal(insertedSkin.texture_signature, TEXTURE_SIGNATURE);
  assert.equal(insertedSkin.status, 'ready');
  assert.equal(activeSkin.is_active, true);

  const accountMe = await invoke(handler, { method: 'GET', query: { action: 'account.me' }, headers: authHeaders });
  assert.equal(accountMe.status, 200);
  assert.equal(accountMe.payload.skins.length, 1);
  assert.equal(accountMe.payload.skins[0].image_url, `https://supabase.example.test/storage/v1/object/public/lamanor-skins/${USER_ID}/${UUID}/${SKIN_HASH}.png`);

  const resolved = await invoke(handler, { method: 'GET', query: { action: 'skin.resolve', uuid: UUID } });
  assert.equal(resolved.status, 200);
  assert.equal(resolved.payload.found, true);
  assert.equal(resolved.payload.skin.textureValue, TEXTURE_VALUE);
  assert.equal(resolved.payload.skin.textureSignature, TEXTURE_SIGNATURE);
  assert.match(resolved.headers['cache-control'], /max-age=5/);
  assert.ok(calls.some(call => call.url.includes('sessionserver.mojang.com/session/minecraft/profile/')));
  assert.ok(calls.some(call => call.url.startsWith(TEXTURE_URL)), 'API must store the exact PNG from the verified Minecraft texture URL.');
  assert.ok(calls.some(call => call.url.includes('api.minecraftservices.com/minecraft/profile')));
  assert.ok(!calls.some(call => call.url.includes('mineskin.org')));

  console.log('Lamanor Skin Network API integration tests passed: authenticated Minecraft profile check, canonical texture PNG verification, UUID-only resolve, official Session Server signature match, one active skin, account cloud-gallery asset URL, and no external signing account/key.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
