'use strict';
const assert = require('node:assert/strict');
const { getSkinRuntimeCapability, describeServerVisibility } = require('../src/skin-runtime-policy');
for (const loader of ['fabric', 'forge', 'neoforge', 'quilt']) {
  const result = getSkinRuntimeCapability(loader);
  assert.equal(result.supported, true, `${loader} must be supported`);
  assert.equal(result.mode, 'client-mod');
  assert.equal(result.multiplayer, 'local-client');
}
for (const loader of ['', 'vanilla', 'unknown']) {
  assert.equal(getSkinRuntimeCapability(loader).supported, false);
}
const visibility = describeServerVisibility();
assert.match(visibility.otherPlayers, /not automatically sent/i);
assert.match(visibility.vanilla, /pure vanilla client cannot load/i);
console.log('Skin runtime policy tests passed');
