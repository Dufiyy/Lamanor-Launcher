'use strict';

const assert = require('node:assert/strict');
const {
  loadReleaseHistoryPolicy,
  normalizeReleaseTagVersion,
  isIgnoredLegacyVersion,
  createBaselineManifest
} = require('./release-history');
const { compareSemVer } = require('../src/semver');

const policy = loadReleaseHistoryPolicy();
assert.equal(policy.baselineVersion, '0.1.2');
assert.deepEqual([...policy.ignoredLegacyVersions], ['1.3.6']);
assert.equal(normalizeReleaseTagVersion('v1.3.6'), '1.3.6');
assert.equal(normalizeReleaseTagVersion('V1.3.6'), '1.3.6');
assert.equal(isIgnoredLegacyVersion('1.3.6', policy), true);
assert.equal(isIgnoredLegacyVersion('v1.3.6', policy), true);
assert.equal(isIgnoredLegacyVersion('1.3.60', policy), false, 'Sürüm eşleşmesi tam olmalı; önek eşleşmesi yapılmamalı.');
assert.equal(isIgnoredLegacyVersion('2.0.0', policy), false, 'Tanımlanmamış başka eski sürümler otomatik yok sayılmamalı.');
assert.equal(compareSemVer('0.1.3-beta.1', policy.baselineVersion), 1);
assert.equal(compareSemVer('0.1.3-beta.1', '0.1.3'), -1);

const stable = createBaselineManifest('stable', policy, { version: '1.3.6' }, '2026-12-22T12:00:00.000Z');
assert.equal(stable.schemaVersion, 2);
assert.equal(stable.product, 'Lamanor Launcher');
assert.equal(stable.channel, 'stable');
assert.equal(stable.channelState, 'baseline');
assert.equal(stable.version, '0.1.2');
assert.equal(stable.baselineVersion, '0.1.2');
assert.equal(stable.mandatory, false);
assert.equal(stable.resetFrom, '1.3.6');
assert.equal(stable.resetAt, '2026-12-22T12:00:00.000Z');

const beta = createBaselineManifest('beta', policy, null, '2026-12-22T12:00:00.000Z');
assert.equal(beta.channel, 'beta');
assert.equal(beta.resetFrom, null);
assert.throws(() => createBaselineManifest('preview', policy), /Geçersiz güncelleme kanalı/);

console.log('Release history tests passed: exact archived-version allowlist, SemVer transition, stable/beta baseline manifest and non-destructive reset metadata.');
