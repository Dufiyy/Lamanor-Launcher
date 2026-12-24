'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  PROFILE_LOOKUP_ENDPOINTS,
  MAX_PROFILE_LOOKUPS_PER_WINDOW,
  parseTextureProperty,
  normalizeUsername,
  createPublicSkinService
} = require('../src/public-skin-service');

const uuid = '123456781234123412341234567890ab';
const png = Buffer.alloc(33);
Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png, 0);
png.write('IHDR', 12, 'ascii');
png.writeUInt32BE(64, 16);
png.writeUInt32BE(64, 20);
function textureProperty(profileId, url, model = 'slim') {
  const value = Buffer.from(JSON.stringify({
    profileId,
    timestamp: Date.now(),
    textures: { SKIN: { url, metadata: { model } } }
  })).toString('base64');
  return { name: 'textures', value, signature: 'mock-signed-texture-property' };
}
const mojProperty = textureProperty(uuid, 'https://textures.minecraft.net/texture/abc123');

assert.equal(normalizeUsername('Player_123'), 'Player_123');
assert.throws(() => normalizeUsername('../bad'), /kullanıcı adı/);
assert.throws(() => parseTextureProperty({ ...mojProperty, value: Buffer.from(JSON.stringify({ profileId: 'ffffffffffffffffffffffffffffffff', textures: { SKIN: { url: 'https://textures.minecraft.net/texture/abc123' } } })).toString('base64') }, uuid), /eşleşmiyor/);
assert.throws(() => parseTextureProperty({ ...mojProperty, value: Buffer.from(JSON.stringify({ profileId: uuid, textures: { SKIN: { url: 'https://evil.example/skin.png' } } })).toString('base64') }, uuid), /güvenli textures/);
assert.throws(() => parseTextureProperty({ ...mojProperty, signature: '' }, uuid), /imzalı skin/);
assert.equal(PROFILE_LOOKUP_ENDPOINTS[0], 'https://api.minecraftservices.com/minecraft/profile/lookup/name/');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lamanor-public-skin-'));
(async () => {
  try {
    let mojCalls = 0;
    const mojService = createPublicSkinService({
      cacheDir: path.join(temp, 'mojang'),
      fetch: async url => {
        mojCalls++;
        if (url.startsWith(PROFILE_LOOKUP_ENDPOINTS[0])) return new Response(JSON.stringify({ id: uuid, name: 'Player_123' }), { status: 200, headers: { 'content-type': 'application/json' } });
        if (url.startsWith('https://sessionserver.mojang.com/')) return new Response(JSON.stringify({ id: uuid, name: 'Player_123', properties: [mojProperty] }), { status: 200, headers: { 'content-type': 'application/json' } });
        if (url === 'https://textures.minecraft.net/texture/abc123') return new Response(png, { status: 200, headers: { 'content-type': 'image/png', 'content-length': String(png.length) } });
        throw new Error(`Unexpected Mojang test URL: ${url}`);
      }
    });
    const first = await mojService.lookup('Player_123');
    assert.equal(first.ok, true);
    assert.equal(first.uuid, uuid);
    assert.equal(first.model, 'slim');
    assert.equal(first.resolvedVia, 'mojang');
    assert.equal(first.cached, false);
    assert.equal(Buffer.from(first.base64, 'base64').length, png.length);
    const countAfterFirst = mojCalls;
    const cached = await mojService.lookup('player_123');
    assert.equal(cached.cached, true);
    assert.equal(mojCalls, countAfterFirst, 'Case-insensitive Mojang lookup should use cache.');
    const forced = await mojService.lookup('Player_123', { force: true });
    assert.equal(forced.cached, false);
    assert.equal(mojCalls, countAfterFirst + 3, 'Forced Mojang refresh should query lookup, session and texture.');

    let rateCalls = 0;
    const rateLimited = createPublicSkinService({
      cacheDir: path.join(temp, 'rate-limit'),
      now: () => 2_000_000,
      fetch: async () => { rateCalls++; return new Response(null, { status: 204 }); }
    });
    // Two profile endpoints are attempted when a name is not found, so 90
    // lookups consume the shared 180-request budget.
    for (let i = 0; i < Math.floor(MAX_PROFILE_LOOKUPS_PER_WINDOW / 2); i++) {
      await assert.rejects(() => rateLimited.lookup(`Rate_${i}`), /bulunamadı|sorgulanamadı/);
    }
    const countAtLimit = rateCalls;
    await assert.rejects(() => rateLimited.lookup('Rate_Final'), /iki dakikada en fazla/);
    assert.equal(rateCalls, countAtLimit, 'Rate limiter must block before issuing another request.');

    const limited = createPublicSkinService({ cacheDir: path.join(temp, 'http429'), fetch: async () => new Response('{}', { status: 429, headers: { 'retry-after': '25' } }) });
    await assert.rejects(() => limited.lookup('Player_123'), /HTTP 429.*25 saniye/);

    assert.ok(fs.existsSync(path.join(temp, 'mojang', 'index.json')));
    // Ely-specific cache entries from older versions are discarded by schema 3.
    fs.mkdirSync(path.join(temp, 'ely-cache'), { recursive: true });
    fs.writeFileSync(path.join(temp, 'ely-cache', 'index.json'), JSON.stringify({ schemaVersion: 2, entries: [{ source: 'ely.by', uuid, username: 'Player_123', sha256: 'a'.repeat(64), fetchedAt: Date.now() }] }));
    const migrated = createPublicSkinService({ cacheDir: path.join(temp, 'ely-cache'), fetch: async () => new Response(null, { status: 204 }) });
    await assert.rejects(() => migrated.lookup('Player_123'), /bulunamadı/);
    assert.ok(!migrated.resolveElyIdentity, 'Ely identity lookup must not remain in the Lamanor public skin service.');
    console.log('Public skin service tests passed: Mojang UUID lookup, signed Session Server profile, PNG/hash validation, cache migration, request limits and HTTP 429 handling; no Ely skin provider.');
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
