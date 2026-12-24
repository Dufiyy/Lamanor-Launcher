'use strict';

const fs = require('node:fs');
const path = require('node:path');
const ALLOWED_MODES = new Set(['offline', 'microsoft', 'yggdrasil']);

function createAuthSelectionManager(options = {}) {
  const filePath = path.resolve(String(options.filePath || path.join(process.cwd(), 'auth-selection.json')));

  function read() {
    try {
      const value = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const mode = String(value && value.mode || '');
      return ALLOWED_MODES.has(mode) ? mode : 'offline';
    } catch (_) { return 'offline'; }
  }

  function write(mode) {
    const clean = String(mode || '').toLowerCase();
    if (!ALLOWED_MODES.has(clean)) throw new Error('Geçersiz Minecraft hesap türü seçildi.');
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const temporary = `${filePath}.${process.pid}.${Date.now()}.part`;
    try {
      fs.writeFileSync(temporary, `${JSON.stringify({ schemaVersion: 1, mode: clean, updatedAt: new Date().toISOString() }, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
      fs.renameSync(temporary, filePath);
    } catch (error) {
      try { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); } catch (_) {}
      throw error;
    }
    return { ok: true, mode: clean };
  }

  return { read, write, filePath };
}

module.exports = { ALLOWED_MODES, createAuthSelectionManager };
