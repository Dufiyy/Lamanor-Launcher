'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createSkinProfileStore, normalizeIdentity, offlineUuid } = require('../src/skin-profile-store');

function makePng(seed) {
  const png = Buffer.alloc(33);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png, 0);
  png.write('IHDR', 12, 'ascii');
  png.writeUInt32BE(64, 16);
  png.writeUInt32BE(64, 20);
  // Different legal ancillary marker bytes make the hashes distinct for this storage test.
  png[24] = seed & 0xff;
  return png;
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lamanor-skin-profile-store-'));
try {
  const store = createSkinProfileStore({ rootDir: root });
  const dufiy1Ely = { providerId: 'ely.by', uuid: '11111111-1111-4111-8111-111111111111', username: 'Dufiy1' };
  const dufiy2Ely = { providerId: 'ely.by', uuid: '22222222-2222-4222-8222-222222222222', username: 'Dufiy2' };
  const dufiy1Mojang = { providerId: 'microsoft', uuid: '33333333-3333-4333-8333-333333333333', username: 'Dufiy1' };
  const png1 = makePng(1);
  const png2 = makePng(2);
  const png3 = makePng(3);

  const first = store.save(dufiy1Ely, { name: 'Dufiy1 Skin', model: 'classic', base64: png1.toString('base64') });
  const second = store.save(dufiy2Ely, { name: 'Dufiy2 Skin', model: 'slim', base64: png2.toString('base64') });
  const third = store.save(dufiy1Mojang, { name: 'Dufiy1 Mojang Skin', model: 'classic', base64: png3.toString('base64') });

  assert.notEqual(first.key, second.key, 'Two different Ely UUIDs must never share a profile key.');
  assert.notEqual(first.key, third.key, 'The same username under two providers must remain isolated.');
  assert.notEqual(second.key, third.key);
  assert.deepEqual(store.load(dufiy1Ely).identity, dufiy1Ely);
  assert.equal(store.load(dufiy1Ely).sha256, first.skin.sha256);
  assert.equal(store.load(dufiy2Ely).sha256, second.skin.sha256);
  assert.equal(store.load(dufiy1Mojang).sha256, third.skin.sha256);
  const renamedDufiy1 = store.load({ ...dufiy1Ely, username: 'Dufiy1_New' });
  assert.ok(renamedDufiy1, 'The UUID remains the account identity when a player changes their username.');
  assert.equal(renamedDufiy1.sha256, first.skin.sha256);
  assert.equal(renamedDufiy1.username, 'Dufiy1_New');

  const target = store.keyFor(dufiy2Ely).filePath;
  const tampered = JSON.parse(fs.readFileSync(target, 'utf8'));
  tampered.skin.base64 = png1.toString('base64');
  fs.writeFileSync(target, JSON.stringify(tampered));
  assert.equal(store.load(dufiy2Ely), null, 'Modified PNG data must fail its stored SHA-256 check.');

  assert.throws(() => normalizeIdentity({ providerId: 'https://evil.example', uuid: dufiy1Ely.uuid, username: 'Dufiy1' }), /Desteklenmeyen/);
  assert.equal(offlineUuid('Dufiy1').length, 36);
  assert.throws(() => store.save({ providerId: 'ely.by', uuid: '', username: 'Dufiy1' }, { base64: png1.toString('base64') }), /UUID/);
  console.log('Skin profile store tests passed: provider+UUID isolation, same-name provider separation, integrity verification and offline UUID derivation.');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
