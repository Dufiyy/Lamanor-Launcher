'use strict';
const assert = require('node:assert/strict');
const { getShaderRuntimePlan, selectCompatibleModrinthVersion } = require('../src/shader-runtime-policy');

const cases = [
  ['Fabric', 'iris', 'fabric', false],
  ['Quilt', 'iris', 'quilt', false],
  ['NeoForge', 'iris', 'neoforge', false],
  ['Forge', 'oculus', 'forge', false],
  ['Vanilla', 'iris', 'fabric', true]
];
for (const [loader, projectId, runtimeLoader, needsInstall] of cases) {
  const plan = getShaderRuntimePlan(loader);
  assert.equal(plan.projectId, projectId);
  assert.equal(plan.loader, runtimeLoader);
  assert.equal(plan.requiresLoaderInstall, needsInstall);
}
const neoForgePlan = getShaderRuntimePlan('NeoForge');
assert.deepEqual(neoForgePlan.candidates.map(candidate => [candidate.projectId, candidate.loader]), [
  ['iris', 'neoforge'], ['oculus', 'neoforge']
]);
assert.throws(() => getShaderRuntimePlan('unknown'), /desteklenmeyen/);

const versions = [
  { id: 'beta-new', version_type: 'beta', date_published: '2026-12-20', game_versions: ['1.21.4'], loaders: ['fabric'], status: 'listed', files: [{ url: 'https://cdn.modrinth.com/a', filename: 'a.jar' }] },
  { id: 'release-old', version_type: 'release', date_published: '2026-10-20', game_versions: ['1.21.4'], loaders: ['fabric'], status: 'listed', files: [{ url: 'https://cdn.modrinth.com/b', filename: 'b.jar' }] },
  { id: 'wrong-loader', version_type: 'release', date_published: '2026-12-22', game_versions: ['1.21.4'], loaders: ['forge'], status: 'listed', files: [{ url: 'https://cdn.modrinth.com/c', filename: 'c.jar' }] },
  { id: 'wrong-game', version_type: 'release', date_published: '2026-12-22', game_versions: ['1.20.1'], loaders: ['fabric'], status: 'listed', files: [{ url: 'https://cdn.modrinth.com/d', filename: 'd.jar' }] }
];
assert.equal(selectCompatibleModrinthVersion(versions, '1.21.4', 'fabric').id, 'release-old');
assert.equal(selectCompatibleModrinthVersion(versions, '1.21.4', 'quilt'), null);
const olderNeoForgeOculus = [{ id: 'oculus-1.20.1', version_type: 'release', date_published: '2026-11-01', game_versions: ['1.20.1'], loaders: ['neoforge'], status: 'listed', files: [{ url: 'https://cdn.modrinth.com/oculus.jar', filename: 'oculus.jar' }] }];
assert.equal(selectCompatibleModrinthVersion(olderNeoForgeOculus, '1.20.1', 'neoforge').id, 'oculus-1.20.1');
console.log('Shader runtime policy tests passed: loader mapping, NeoForge Iris/Oculus compatibility fallback, vanilla-to-Fabric profile recommendation and stable compatible-version selection.');
