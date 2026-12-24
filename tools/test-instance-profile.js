'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildProfileId, getProfilePaths, ensureProfileLayout } = require('../src/instance-profile');

assert.equal(buildProfileId('fabric-loader-0.18.3-1.21.4', 'Fabric'), 'fabric-loader-0.18.3-1.21.4__fabric');
assert.equal(buildProfileId('1.21.4', 'Vanilla'), '1.21.4__vanilla');
assert.throws(() => buildProfileId('../escape', 'fabric'), /geçersiz/i);
assert.throws(() => getProfilePaths('/tmp/minecraft', 'C:\\outside', 'fabric'), /geçersiz|güvenli/i);

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lamanor-instance-test-'));
try {
  const mcRoot = path.join(tempRoot, '.minecraft');
  const dataRoot = path.join(tempRoot, 'Lamanor', 'data');
  fs.mkdirSync(path.join(mcRoot, 'mods'), { recursive: true });
  fs.mkdirSync(path.join(mcRoot, 'config'), { recursive: true });
  fs.mkdirSync(path.join(mcRoot, 'saves', 'ExistingWorld'), { recursive: true });
  fs.writeFileSync(path.join(mcRoot, 'mods', 'ExistingMod.jar'), 'legacy-mod');
  fs.writeFileSync(path.join(mcRoot, 'config', 'existing.json'), '{"ok":true}');
  fs.writeFileSync(path.join(mcRoot, 'options.txt'), 'language:en_us\n');

  const first = ensureProfileLayout({ mcRoot, dataRoot, versionId: 'fabric-loader-0.18.3-1.21.4', loader: 'fabric', platform: process.platform });
  assert.equal(fs.readFileSync(path.join(first.modsDir, 'ExistingMod.jar'), 'utf8'), 'legacy-mod');
  assert.equal(fs.readFileSync(path.join(first.configDir, 'existing.json'), 'utf8'), '{"ok":true}');
  assert.equal(fs.readFileSync(path.join(first.instanceDir, 'options.txt'), 'utf8'), 'language:en_us\n');
  assert.equal(fs.realpathSync(path.join(first.instanceDir, 'saves')), fs.realpathSync(path.join(mcRoot, 'saves')));
  assert.equal(fs.existsSync(path.join(first.instanceDir, 'saves', 'ExistingWorld')), true);
  assert.equal(fs.existsSync(path.join(mcRoot, 'mods', 'ExistingMod.jar')), true, 'Legacy mods must be copied, not moved.');

  const second = ensureProfileLayout({ mcRoot, dataRoot, versionId: '1.21.4', loader: 'Vanilla', platform: process.platform });
  assert.equal(second.profileId, '1.21.4__vanilla');
  assert.equal(fs.existsSync(path.join(second.modsDir, 'ExistingMod.jar')), false, 'Legacy mods should migrate only once to avoid cross-profile contamination.');
  assert.equal(fs.realpathSync(path.join(second.instanceDir, 'saves')), fs.realpathSync(path.join(mcRoot, 'saves')));

  fs.writeFileSync(path.join(second.modsDir, 'ProfileMod.jar'), 'profile-mod');
  const repeated = ensureProfileLayout({ mcRoot, dataRoot, versionId: '1.21.4', loader: 'Vanilla', platform: process.platform });
  assert.equal(fs.readFileSync(path.join(repeated.modsDir, 'ProfileMod.jar'), 'utf8'), 'profile-mod');

  // A pre-existing mods/config symlink must not redirect launcher writes outside the profile.
  if (process.platform !== 'win32') {
    const hostileRoot = path.join(tempRoot, 'hostile-minecraft');
    const outsideMods = path.join(tempRoot, 'outside-mods');
    const hostileData = path.join(tempRoot, 'hostile-data');
    const hostileProfile = getProfilePaths(hostileRoot, '1.20.1', 'fabric');
    fs.mkdirSync(outsideMods, { recursive: true });
    fs.mkdirSync(hostileProfile.instanceDir, { recursive: true });
    fs.symlinkSync(outsideMods, hostileProfile.modsDir, 'dir');
    assert.throws(() => ensureProfileLayout({ mcRoot: hostileRoot, dataRoot: hostileData, versionId: '1.20.1', loader: 'fabric', platform: process.platform }), /bağlantı|güvenli/i);
  }
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

console.log('Instance profile tests passed: path and symlink validation, legacy copy, shared-world junctions/symlinks, profile isolation and idempotency.');
