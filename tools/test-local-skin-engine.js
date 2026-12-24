'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const {
  LOCAL_SKIN_LOAD_ENTRY,
  isSafeMinecraftUsername,
  getLocalSkinPaths,
  prioritizeLocalSkinConfig
} = require('../src/local-skin-engine');

assert.equal(isSafeMinecraftUsername('Lamanor_01'), true);
assert.equal(isSafeMinecraftUsername('ab'), false);
assert.equal(isSafeMinecraftUsername('../Steve'), false);
assert.equal(isSafeMinecraftUsername('Player Name'), false);

const profile = path.resolve('C:/Minecraft/instances/1.21.4__fabric');
const paths = getLocalSkinPaths(profile, 'Lamanor_01');
assert.equal(paths.skinPath, path.join(profile, 'CustomSkinLoader', 'LocalSkin', 'skins', 'Lamanor_01.png'));
assert.equal(paths.configPath, path.join(profile, 'CustomSkinLoader', 'CustomSkinLoader.json'));
assert.throws(() => getLocalSkinPaths(profile, '../../outside'), /geçersiz/i);

const existing = {
  version: '15.0.1',
  buildNumber: 40,
  enableTransparentSkin: false,
  cacheExpiry: 14,
  loadlist: [
    { name: 'Mojang', type: 'MojangAPI', apiRoot: 'https://api.mojang.com/' },
    { name: 'LocalSkin', type: 'Legacy', skin: 'old/path.png', model: 'auto' },
    { name: 'LittleSkin', type: 'CustomSkinAPI', root: 'https://example.invalid/' }
  ]
};
const updated = prioritizeLocalSkinConfig(existing, 'slim', 'ely.by');
assert.equal(updated.version, '15.0.1');
assert.equal(updated.buildNumber, 40);
assert.equal(updated.enableTransparentSkin, false);
assert.equal(updated.cacheExpiry, 14);
assert.equal(updated.loadlist[0].name, 'LocalSkin');
assert.equal(updated.loadlist[0].type, 'Legacy');
assert.equal(updated.loadlist[0].checkPNG, false);
assert.equal(updated.loadlist[0].skin, LOCAL_SKIN_LOAD_ENTRY.skin);
assert.equal(updated.loadlist[0].model, 'slim');
assert.equal(LOCAL_SKIN_LOAD_ENTRY.model, 'default');
assert.deepEqual(updated.loadlist.slice(1).map(x => x.name), ['ElyBy', 'Mojang', 'LittleSkin']);
assert.equal(updated.loadlist[1].type, 'ElyByAPI');
assert.equal(updated.loadlist[1].root, 'https://skinsystem.ely.by/textures/');
assert.equal(updated.loadlist[2].type, 'MojangAPI');
assert.equal(updated.loadlist[3].root, 'https://littleskin.cn/csl/', 'Untrusted prior provider roots must be replaced by the pinned provider URL.');

const fresh = prioritizeLocalSkinConfig(null);
assert.equal(fresh.loadlist[0].name, 'LocalSkin');
assert.equal(fresh.loadlist[0].model, 'default');
assert.deepEqual(fresh.loadlist.slice(1).map(x => x.name), ['Mojang', 'ElyBy', 'LittleSkin']);
const freshEly = prioritizeLocalSkinConfig(null, 'classic', 'ely.by');
assert.deepEqual(freshEly.loadlist.slice(1).map(x => x.name), ['ElyBy', 'Mojang', 'LittleSkin']);
console.log('Local skin engine tests passed: LocalSkin is player-name scoped; Ely.by is preferred for Ely sessions and Mojang remains the fallback.');
