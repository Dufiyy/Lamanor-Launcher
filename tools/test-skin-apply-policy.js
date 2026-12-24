'use strict';
const assert = require('node:assert/strict');
const {
  resolveSkinApplyPlan,
  shouldInjectVanillaSkinRuntime,
  VANILLA_FALLBACK_ENGINE
} = require('../src/skin-apply-policy');

let plan = resolveSkinApplyPlan({ loader: 'Vanilla', authMode: 'offline' });
assert.equal(plan.strategy, 'vanilla-fallback');
assert.equal(plan.changesLoader, false);
assert.equal(plan.loader, 'vanilla');

plan = resolveSkinApplyPlan({ loader: 'Vanilla', authMode: 'microsoft', microsoftConnected: true, microsoftConfigured: true });
assert.equal(plan.strategy, 'official-account');
assert.equal(plan.multiplayerScope, 'official-profile');
assert.equal(plan.changesLoader, false);

plan = resolveSkinApplyPlan({ loader: 'Fabric', authMode: 'offline' });
assert.equal(plan.strategy, 'custom-skin-loader');
assert.equal(plan.loader, 'fabric');
assert.equal(plan.changesLoader, false);

plan = resolveSkinApplyPlan({ loader: 'Vanilla', authMode: 'yggdrasil', yggdrasilActive: true });
assert.equal(plan.strategy, 'provider-managed');

const activeSkin = {
  engine: VANILLA_FALLBACK_ENGINE,
  username: 'Lamanor_01',
  vid: '1.21.4',
  runtimeJarSha256: 'a'.repeat(64)
};
const valid = {
  loader: 'vanilla', authMode: 'offline', activeSkin,
  username: 'lamanor_01', versionId: '1.21.4',
  jarSha256: 'a'.repeat(64), jarVerified: true
};
assert.equal(shouldInjectVanillaSkinRuntime(valid), true);
assert.equal(shouldInjectVanillaSkinRuntime({ ...valid, authMode: 'microsoft' }), false);
assert.equal(shouldInjectVanillaSkinRuntime({ ...valid, loader: 'fabric' }), false);
assert.equal(shouldInjectVanillaSkinRuntime({ ...valid, username: 'OtherPlayer' }), false);
assert.equal(shouldInjectVanillaSkinRuntime({ ...valid, versionId: '1.20.1' }), false);
assert.equal(shouldInjectVanillaSkinRuntime({ ...valid, jarSha256: 'b'.repeat(64) }), false);
assert.equal(shouldInjectVanillaSkinRuntime({ ...valid, jarVerified: false }), false);
assert.equal(shouldInjectVanillaSkinRuntime({ ...valid, activeSkin: { ...activeSkin, engine: 'CustomSkinLoader-LocalSkin' } }), false);

console.log('Skin apply policy tests passed: Vanilla stays Vanilla, Microsoft is portable, modded profiles stay selected, and runtime JAR injection is identity/version/hash gated.');
