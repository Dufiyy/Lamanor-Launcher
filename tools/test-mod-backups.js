'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const start = source.indexOf('async function restoreModrinthModBackup(');
const end = source.indexOf('\nasync function updateInstalledModrinthProject(', start);
assert.ok(start >= 0 && end > start, 'restoreModrinthModBackup kaynak fonksiyonu bulunamadı.');
const helperSource = source.slice(start, end) + '\nthis.__restoreModrinthModBackup = restoreModrinthModBackup;';

let installIndex = {};
const context = {
  fs,
  path,
  crypto,
  Buffer,
  process: { pid: 1234 },
  hashFile: async (filename, algorithm = 'sha256') => {
    const hash = crypto.createHash(algorithm);
    hash.update(fs.readFileSync(filename));
    return hash.digest('hex');
  },
  atomicReplaceFile(temp, target) {
    try { if (fs.existsSync(target)) fs.unlinkSync(target); } catch (_) {}
    fs.renameSync(temp, target);
  },
  readModrinthInstallIndex() { return installIndex; },
  writeModrinthInstallIndex(next) { installIndex = next; }
};
vm.runInNewContext(helperSource, context);
const restore = context.__restoreModrinthModBackup;

function createFixture(suffix, backupName, expectedHashOverride) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), `lamanor-mod-backup-${suffix}-`));
  const modsDir = path.join(base, 'mods');
  const backupDir = path.join(base, 'backup');
  fs.mkdirSync(modsDir, { recursive: true });
  fs.mkdirSync(backupDir, { recursive: true });
  fs.writeFileSync(path.join(modsDir, 'new-project.jar'), 'new-current-mod');
  const oldBytes = Buffer.from('previous-mod-jar-content');
  fs.writeFileSync(path.join(backupDir, backupName), oldBytes);
  const actualHash = crypto.createHash('sha256').update(oldBytes).digest('hex');
  const manifest = {
    schemaVersion: 2,
    projectId: 'AbCdEf12',
    previousEntry: { name: 'Previous Mod', version: '1.2.3', rootFile: 'old-project.jar', files: ['old-project.jar'] },
    backupFiles: [{ name: backupName, size: oldBytes.length, sha256: expectedHashOverride || actualHash }],
    createdAt: new Date().toISOString()
  };
  fs.writeFileSync(path.join(backupDir, 'manifest.json'), JSON.stringify(manifest));
  installIndex = {
    AbCdEf12: { name: 'Current Mod', version: '2.0.0', rootFile: 'new-project.jar', files: ['new-project.jar'] }
  };
  return { base, modsDir, backupDir, oldBytes, manifest };
}

(async () => {
  let fixture;
  try {
    // Disabled backups must restore as disabled, remove the active counterpart,
    // clean the updated version, and restore the project index.
    fixture = createFixture('disabled', 'old-project.jar.disabled');
    const disabledResult = await restore(fixture.backupDir, fixture.modsDir, 'AbCdEf12', fixture.manifest.previousEntry);
    assert.deepEqual(Array.from(disabledResult.restoredFiles), ['old-project.jar.disabled']);
    assert.equal(fs.existsSync(path.join(fixture.modsDir, 'old-project.jar')), false);
    assert.equal(fs.readFileSync(path.join(fixture.modsDir, 'old-project.jar.disabled'), 'utf8'), fixture.oldBytes.toString('utf8'));
    assert.equal(fs.existsSync(path.join(fixture.modsDir, 'new-project.jar')), false);
    assert.equal(installIndex.AbCdEf12.version, '1.2.3');
    fs.rmSync(fixture.base, { recursive: true, force: true });

    // Enabled backups must remove the disabled counterpart.
    fixture = createFixture('enabled', 'old-project.jar');
    fs.writeFileSync(path.join(fixture.modsDir, 'old-project.jar.disabled'), 'stale-disabled-copy');
    await restore(fixture.backupDir, fixture.modsDir, 'AbCdEf12', fixture.manifest.previousEntry);
    assert.equal(fs.existsSync(path.join(fixture.modsDir, 'old-project.jar.disabled')), false);
    assert.equal(fs.readFileSync(path.join(fixture.modsDir, 'old-project.jar'), 'utf8'), fixture.oldBytes.toString('utf8'));
    fs.rmSync(fixture.base, { recursive: true, force: true });

    // SHA-256 mismatch must fail before changing the live mods folder/index.
    fixture = createFixture('bad-hash', 'old-project.jar', '0'.repeat(64));
    await assert.rejects(() => restore(fixture.backupDir, fixture.modsDir, 'AbCdEf12', fixture.manifest.previousEntry), /SHA-256/);
    assert.equal(fs.existsSync(path.join(fixture.modsDir, 'new-project.jar')), true);
    assert.equal(installIndex.AbCdEf12.version, '2.0.0');
    fs.rmSync(fixture.base, { recursive: true, force: true });

    // Previous schema string lists remain readable (without pretending to hash verify).
    fixture = createFixture('legacy', 'old-project.jar');
    fixture.manifest.schemaVersion = 1;
    fixture.manifest.backupFiles = ['old-project.jar'];
    fs.writeFileSync(path.join(fixture.backupDir, 'manifest.json'), JSON.stringify(fixture.manifest));
    await restore(fixture.backupDir, fixture.modsDir, 'AbCdEf12', fixture.manifest.previousEntry);
    assert.equal(fs.existsSync(path.join(fixture.modsDir, 'old-project.jar')), true);
    fs.rmSync(fixture.base, { recursive: true, force: true });

    console.log('Mod backup tests passed: enabled/disabled state, SHA-256 rejection, old manifest compatibility and index rollback.');
  } catch (error) {
    if (fixture?.base) { try { fs.rmSync(fixture.base, { recursive: true, force: true }); } catch (_) {} }
    console.error(error);
    process.exitCode = 1;
  }
})();
