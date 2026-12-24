'use strict';
const assert = require('node:assert/strict');
const {
  SKIN_RESOURCE_PACK_FILE,
  SKIN_RESOURCE_PACK_ENTRY,
  parseResourcePackList,
  setManagedSkinPack,
  skinTextureTargets,
  isValidPackFormatValue,
  hasUsablePackMetadata,
  toFormatTuple
} = require('../src/skin-resource-pack');

assert.equal(isValidPackFormatValue(69), true);
assert.equal(isValidPackFormatValue([69, 1]), true);
assert.equal(isValidPackFormatValue([69, 1, 2]), false);
assert.equal(isValidPackFormatValue('69'), false);
assert.deepEqual(toFormatTuple(69), [69, 0]);
assert.deepEqual(toFormatTuple(97.1), [97, 1]);
assert.throws(() => toFormatTuple('invalid'), /format değeri geçersiz/);
assert.equal(hasUsablePackMetadata({ pack: { pack_format: 69 } }), true);
assert.equal(hasUsablePackMetadata({ pack: { min_format: [69, 0], max_format: [69, 1] } }), true);
assert.equal(hasUsablePackMetadata({ pack: { supported_formats: { min_inclusive: 6, max_inclusive: 9 } } }), true);
assert.equal(hasUsablePackMetadata({ pack: { min_format: [69, 1] } }), false);
assert.equal(hasUsablePackMetadata({ pack: {} }), false);

const initial = [
  'lang:tr_tr',
  'resourcePacks:["vanilla","file/Other.zip","file/lamanor-active-skin.zip"]',
  'incompatibleResourcePacks:["file/lamanor-active-skin.zip","file/OldPack.zip"]',
  'soundCategory_master:0.5'
].join('\r\n');
const disabled = setManagedSkinPack(initial, false);
assert.equal(disabled.enabled, false);
assert.deepEqual(disabled.packs, ['vanilla', 'file/Other.zip']);
assert.deepEqual(disabled.incompatiblePacks, ['file/OldPack.zip']);
assert.match(disabled.text, /lang:tr_tr/);
assert.match(disabled.text, /soundCategory_master:0\.5/);

const enabled = setManagedSkinPack(disabled.text, true);
assert.equal(enabled.enabled, true);
assert.deepEqual(enabled.packs, ['vanilla', 'file/Other.zip', SKIN_RESOURCE_PACK_ENTRY]);
assert.equal((enabled.packs.filter(x => x === SKIN_RESOURCE_PACK_ENTRY)).length, 1);
assert.deepEqual(enabled.incompatiblePacks, ['file/OldPack.zip']);
assert.match(enabled.text, /resourcePacks:/);

const created = setManagedSkinPack('lang:en_us\r\n', true);
assert.deepEqual(created.packs, ['vanilla', SKIN_RESOURCE_PACK_ENTRY]);
assert.equal(parseResourcePackList(created.text).valid, true);
assert.throws(() => setManagedSkinPack('resourcePacks:{broken}', true), /geçersiz JSON/);
assert.throws(() => setManagedSkinPack('resourcePacks:[\"vanilla\"]\r\nincompatibleResourcePacks:{broken}', true), /incompatibleResourcePacks kaydı geçersiz JSON/);
assert.throws(() => setManagedSkinPack('resourcePacks:["vanilla"]', true, '../escape.zip'), /adı geçersiz/);

const targets = skinTextureTargets([
  'assets/minecraft/textures/entity/player/wide/steve.png',
  'assets/minecraft/textures/entity/player/slim/alex.png',
  '../untrusted.png'
]);
assert(targets.includes('assets/minecraft/textures/entity/player/wide/steve.png'));
assert(targets.includes('assets/minecraft/textures/entity/player/slim/alex.png'));
assert(!targets.includes('../untrusted.png'));
assert(targets.includes('assets/minecraft/textures/entity/player/wide/ari.png'));
assert(targets.includes('assets/minecraft/textures/entity/steve.png'));
assert.equal(new Set(targets).size, targets.length);

console.log('Skin resource-pack tests passed: pack metadata formats, options preservation, managed pack toggling, invalid JSON guard and safe texture targets.');
