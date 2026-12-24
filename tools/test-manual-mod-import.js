'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { importManualJars, safeJarFileName } = require('../src/manual-mod-import');

class FakeAdmZip {
  constructor(filePath) {
    const buf = fs.readFileSync(filePath);
    if (buf[0] !== 0x50 || buf[1] !== 0x4b) throw new Error('Invalid ZIP');
    this.entries = [{ entryName: 'fabric.mod.json' }];
  }
  getEntries() { return this.entries; }
}

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lamanor-manual-mod-'));
  try {
    const modsDir = path.join(root, 'mods');
    const sourceDir = path.join(root, 'incoming');
    fs.mkdirSync(modsDir, { recursive: true });
    fs.mkdirSync(sourceDir, { recursive: true });
    const fabricJar = path.join(sourceDir, 'Example-Fabric.jar');
    const duplicateJar = path.join(sourceDir, 'Copy-Fabric.jar');
    const forgeJar = path.join(sourceDir, 'Example-Forge.jar');
    const textFile = path.join(sourceDir, 'not-a-mod.txt');
    const bytes = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('fabric-example')]);
    fs.writeFileSync(fabricJar, bytes);
    fs.writeFileSync(duplicateJar, bytes);
    fs.writeFileSync(forgeJar, Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('forge-example')]));
    fs.writeFileSync(textFile, 'not a jar');

    assert.equal(safeJarFileName('../bad?.jar'), 'bad_.jar');
    assert.throws(() => safeJarFileName('bad.zip'), /\.jar/i);

    const result = await importManualJars({
      files: [
        { path: fabricJar, name: 'Example-Fabric.jar', size: fs.statSync(fabricJar).size },
        { path: duplicateJar, name: 'Copy-Fabric.jar', size: fs.statSync(duplicateJar).size },
        { path: forgeJar, name: 'Example-Forge.jar', size: fs.statSync(forgeJar).size },
        { path: textFile, name: 'not-a-mod.txt', size: fs.statSync(textFile).size }
      ],
      modsDir,
      loader: 'fabric',
      AdmZip: FakeAdmZip,
      inspectJar(filePath) { return { loader: filePath === forgeJar ? 'forge' : 'fabric', name: path.basename(filePath) }; }
    });

    assert.equal(result.ok, true);
    assert.equal(result.added.length, 1);
    assert.equal(result.duplicates.length, 1);
    assert.equal(result.errors.length, 2);
    assert.equal(fs.readdirSync(modsDir).filter(name => name.endsWith('.jar')).length, 1);
    assert.equal(fs.existsSync(fabricJar), true, 'Original source JAR must remain in place.');

    const vanilla = await importManualJars({ files: [{ path: fabricJar, name: 'Example-Fabric.jar', size: bytes.length }], modsDir, loader: 'vanilla', AdmZip: FakeAdmZip });
    assert.equal(vanilla.ok, false);
    assert.match(vanilla.error, /Vanilla/i);
    console.log('Manual mod import tests passed');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
