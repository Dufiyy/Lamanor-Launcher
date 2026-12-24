'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { atomicWriteLoaderProfile, findInstalledLoaderProfile, validateInstallerJar } = require('../src/loader-install');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lamanor-loader-test-'));
try {
  const versions = path.join(temp, 'versions');
  fs.mkdirSync(versions, { recursive: true });
  const profile = Buffer.from(JSON.stringify({ id: 'fabric-loader-0.16.10-1.21.4', inheritsFrom: '1.21.4', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient' }));
  const file = atomicWriteLoaderProfile(versions, '1.21.4', 'fabric-loader-0.16.10-1.21.4', profile, 'Fabric');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).inheritsFrom, '1.21.4');
  assert.throws(() => atomicWriteLoaderProfile(versions, '1.20.1', 'fabric-loader-0.16.10-1.21.4', profile, 'Fabric'), /inheritsFrom/);
  const forgeId = '1.21.4-forge-54.0.10';
  atomicWriteLoaderProfile(versions, '1.21.4', forgeId, Buffer.from(JSON.stringify({ id: forgeId, inheritsFrom: '1.21.4' })), 'Forge');
  assert.equal(findInstalledLoaderProfile(versions, '1.21.4', 'forge'), forgeId);
  assert.equal(findInstalledLoaderProfile(versions, '1.20.1', 'forge'), '');
  assert.equal(validateInstallerJar(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00])), true);
  assert.throws(() => validateInstallerJar(Buffer.from('<html>error</html>')), /JAR\/ZIP/);
  assert.throws(() => validateInstallerJar(Buffer.alloc(201 * 1024 * 1024)), /200 MB/);
  console.log('Loader install hardening tests passed.');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
