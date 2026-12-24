'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { resolveSafeZipEntry } = require('../src/safe-zip-path');

const root = path.resolve('test-runtime');
assert.equal(
  resolveSafeZipEntry(root, 'jdk-21/bin/javaw.exe'),
  path.join(root, 'jdk-21', 'bin', 'javaw.exe'),
  'Normal ZIP entry should stay under extraction root.'
);
assert.equal(
  resolveSafeZipEntry(root, 'jdk-21\\bin\\server\\jvm.dll'),
  path.join(root, 'jdk-21', 'bin', 'server', 'jvm.dll'),
  'Windows separators should normalize safely.'
);

for (const entry of [
  '../outside.txt',
  'jdk-21/../../outside.txt',
  '/Windows/System32/example.dll',
  '\\Windows\\System32\\example.dll',
  'C:/Windows/System32/example.dll',
  'jdk-21/bin/../../outside.txt',
  'jdk-21/./bin/java.exe',
  'jdk-21/alternate.txt:stream',
  'jdk-21/invalid\0name.dll',
  '',
]) {
  assert.equal(resolveSafeZipEntry(root, entry), null, `Unsafe ZIP entry should be rejected: ${JSON.stringify(entry)}`);
}

console.log('Safe ZIP path tests passed: normal paths, Windows separators, traversal, absolute paths, drive paths, ADS and NUL.');
