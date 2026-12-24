'use strict';

const assert = require('node:assert/strict');
const { parseJarMetadataEntries, parseTomlScalar } = require('../src/mod-metadata');

const fabric = parseJarMetadataEntries({
  'fabric.mod.json': JSON.stringify({ id: 'sodium', name: 'Sodium', version: '0.6.13', description: 'Rendering optimization mod' })
});
assert.equal(fabric.name, 'Sodium');
assert.equal(fabric.modId, 'sodium');
assert.equal(fabric.version, '0.6.13');
assert.equal(fabric.loader, 'fabric');

const quilt = parseJarMetadataEntries({
  'quilt.mod.json': JSON.stringify({ quilt_loader: { id: 'qsl', version: '8.0.0', metadata: { name: 'Quilt Standard Libraries', description: 'Quilt APIs' } } })
});
assert.equal(quilt.name, 'Quilt Standard Libraries');
assert.equal(quilt.loader, 'quilt');

const forge = parseJarMetadataEntries({
  'META-INF/mods.toml': 'modLoader="javafml"\n[[mods]]\nmodId="examplemod"\ndisplayName="Example Mod"\nversion="1.2.3"\ndescription="A test mod"'
});
assert.equal(forge.name, 'Example Mod');
assert.equal(forge.modId, 'examplemod');
assert.equal(forge.version, '1.2.3');
assert.equal(forge.loader, 'forge');

assert.equal(parseTomlScalar('version="${file.jarVersion}"', 'version'), '');
assert.equal(parseJarMetadataEntries({}).loader, 'unknown');
console.log('Mod metadata tests passed: Fabric, Quilt, Forge TOML, placeholder versions and unknown JARs.');
