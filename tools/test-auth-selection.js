'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAuthSelectionManager } = require('../src/auth-selection');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lamanor-auth-selection-'));
try {
  const manager = createAuthSelectionManager({ filePath: path.join(temp, 'auth-selection.json') });
  assert.equal(manager.read(), 'offline');
  assert.equal(manager.write('microsoft').mode, 'microsoft');
  assert.equal(manager.read(), 'microsoft');
  assert.throws(() => manager.write('unknown'), /Geçersiz/);
  assert.equal(manager.write('yggdrasil').mode, 'yggdrasil');
  assert.equal(manager.read(), 'yggdrasil');
  console.log('Auth selection tests passed: offline default, persisted account mode and invalid mode rejection.');
} finally { fs.rmSync(temp, { recursive: true, force: true }); }
