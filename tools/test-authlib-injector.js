'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const AdmZip = require('adm-zip');
const { PINNED_RELEASE, METADATA_URL, validateMetadata, validateProviderMetadata, normalizeProviderApiRoot, createAuthlibInjectorManager, validateJar } = require('../src/authlib-injector');

const validMetadata = {
  build_number: PINNED_RELEASE.buildNumber,
  version: PINNED_RELEASE.version,
  download_url: 'https://authlib-injector.yushi.moe/artifact/pinned/authlib-injector.jar',
  checksums: { sha256: PINNED_RELEASE.sha256 }
};
assert.equal(validateMetadata(validMetadata).version, PINNED_RELEASE.version);
const providerMetadata = { meta: { serverName: 'LittleSkin' }, signaturePublickey: '-----BEGIN PUBLIC KEY-----\ntest\n-----END PUBLIC KEY-----', skinDomains: ['littleskin.cn', '.littleskin.cn'] };
assert.equal(validateProviderMetadata(providerMetadata).serverName, 'LittleSkin');
assert.equal(normalizeProviderApiRoot('https://littleskin.cn/api/yggdrasil/'), 'https://littleskin.cn/api/yggdrasil');
assert.throws(() => normalizeProviderApiRoot('https://evil.example/api'), /izin verilmeyen/);
assert.throws(() => validateProviderMetadata({ ...providerMetadata, skinDomains: ['evil..example'] }), /geçersiz alan adı/);
assert.throws(() => validateMetadata({ ...validMetadata, build_number: 1 }), /sabit sürüm/);
assert.throws(() => validateMetadata({ ...validMetadata, checksums: { sha256: '0'.repeat(64) } }), /SHA-256/);
assert.throws(() => validateMetadata({ ...validMetadata, download_url: 'http://authlib-injector.yushi.moe/file.jar' }), /HTTPS/);
assert.throws(() => validateMetadata({ ...validMetadata, download_url: 'https://evil.example/file.jar' }), /güvenilir HTTPS/);
const metadataManager = createAuthlibInjectorManager({ cacheDir: require('node:os').tmpdir(), fetch: async url => {
  if (String(url) === 'https://littleskin.cn/api/yggdrasil/') return new Response(JSON.stringify(providerMetadata), { status: 200 });
  throw new Error(`Unexpected URL: ${url}`);
} });
(async () => {
  const prefetched = await metadataManager.getProviderMetadata('https://littleskin.cn/api/yggdrasil');
  assert.equal(prefetched.serverName, 'LittleSkin');
  assert.deepEqual(JSON.parse(Buffer.from(prefetched.metadataBase64, 'base64').toString('utf8')), providerMetadata);
  assert.equal((await metadataManager.getProviderMetadata('https://littleskin.cn/api/yggdrasil')).cached, true);

const zip = new AdmZip();
zip.addFile('META-INF/MANIFEST.MF', Buffer.from('Manifest-Version: 1.0\r\nPremain-Class: org.example.AuthlibInjector\r\n\r\n', 'utf8'));
zip.addFile('payload.bin', crypto.randomBytes(64 * 1024));
const jar = zip.toBuffer();
assert.doesNotThrow(() => validateJar(jar));
assert.throws(() => validateJar(Buffer.from('not a jar')));
const noAgentZip = new AdmZip();
noAgentZip.addFile('META-INF/MANIFEST.MF', Buffer.from('Manifest-Version: 1.0\r\nMain-Class: org.example.Main\r\n\r\n'));
noAgentZip.addFile('payload.bin', crypto.randomBytes(64 * 1024));
assert.throws(() => validateJar(noAgentZip.toBuffer()), /Premain-Class/);

  console.log('Authlib injector tests passed: pinned version/build/hash, HTTPS download allowlist, distinct provider metadata validation/prefetch/cache and Java-agent JAR manifest validation.');
})().catch(error => { console.error(error); process.exitCode = 1; });
