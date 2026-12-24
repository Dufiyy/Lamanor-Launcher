'use strict';
const assert = require('node:assert/strict');
const { normalizeUpdateChannel } = require('../src/update-channel');
assert.equal(normalizeUpdateChannel('beta'), 'beta');
assert.equal(normalizeUpdateChannel(' BETA '), 'beta');
assert.equal(normalizeUpdateChannel('stable'), 'stable');
assert.equal(normalizeUpdateChannel('preview'), 'stable');
assert.equal(normalizeUpdateChannel(undefined), 'stable');
console.log('Update-channel tests passed: only explicit beta selects beta; stable remains the safe default.');
