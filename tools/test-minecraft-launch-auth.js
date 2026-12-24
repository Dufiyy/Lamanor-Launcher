'use strict';

const assert = require('node:assert/strict');
const { normalizeUuid, resolveOnlineLaunchIdentity, YGGDRASIL_ROOTS } = require('../src/minecraft-launch-auth');

assert.equal(normalizeUuid('123456781234123412341234567890ab'), '12345678-1234-1234-1234-1234567890ab');
assert.equal(normalizeUuid('invalid'), '');
assert.equal(resolveOnlineLaunchIdentity(null), null);
const identity = resolveOnlineLaunchIdentity({
  profile: { id: '123456781234123412341234567890ab', name: 'Lamanor_Test' },
  accessToken: 'test-access-token',
  xuid: '2533274790000000',
  clientId: '12345678-1234-1234-1234-1234567890ab'
});
assert.equal(identity.username, 'Lamanor_Test');
assert.equal(identity.uuid, '12345678-1234-1234-1234-1234567890ab');
assert.equal(identity.userType, 'msa');
assert.equal(identity.xuid, '2533274790000000');
assert.equal(identity.clientId, '12345678-1234-1234-1234-1234567890ab');
assert.equal(identity.authMode, 'microsoft');
assert.throws(() => resolveOnlineLaunchIdentity({ profile: { id: 'bad', name: 'Test' }, accessToken: 'token', clientId: 'bad' }), /UUID/);
assert.throws(() => resolveOnlineLaunchIdentity({ profile: { id: '123456781234123412341234567890ab', name: 'Test' }, accessToken: '', clientId: '12345678-1234-1234-1234-1234567890ab' }), /jetonu/);
assert.throws(() => resolveOnlineLaunchIdentity({ profile: { id: '123456781234123412341234567890ab', name: 'Test' }, accessToken: 'token', clientId: '' }), /Client ID/);
const ygg = resolveOnlineLaunchIdentity({ authMode: 'yggdrasil', providerId: 'ely.by', apiRoot: YGGDRASIL_ROOTS['ely.by'], profile: { id: '123456781234123412341234567890ab', name: 'LamaPlayer' }, accessToken: 'ygg-test-access-token' });
assert.equal(ygg.userType, 'mojang');
assert.equal(ygg.xuid, '0');
assert.equal(ygg.authMode, 'yggdrasil');
assert.equal(ygg.apiRoot, 'https://authserver.ely.by/api/authlib-injector');
assert.throws(() => resolveOnlineLaunchIdentity({ authMode: 'yggdrasil', providerId: 'ely.by', apiRoot: 'https://evil.example/api', profile: { id: '123456781234123412341234567890ab', name: 'LamaPlayer' }, accessToken: 'ygg-test-access-token' }), /doğrulanamadı/);
console.log('Minecraft launch auth tests passed: MSA mapping, allowlisted Yggdrasil identity, provider URL and offline fallback.');
