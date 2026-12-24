'use strict';

const path = require('node:path');

/**
 * Resolve a ZIP entry below its extraction root.
 * Returns null for absolute paths, drive/ADS paths and traversal components.
 * ZIP names use forward slashes by convention, but backslashes are normalized
 * too because archives may be produced on Windows.
 */
function resolveSafeZipEntry(destinationDirectory, entryName) {
  const base = path.resolve(String(destinationDirectory || '.'));
  const normalized = String(entryName == null ? '' : entryName).replace(/\\/g, '/');

  if (!normalized || normalized.includes('\0') || normalized.startsWith('/') || /^[a-z]:/i.test(normalized)) {
    return null;
  }

  const parts = normalized.split('/').filter(Boolean);
  if (!parts.length || parts.some(part => part === '.' || part === '..' || part.includes(':'))) {
    return null;
  }

  const target = path.resolve(base, ...parts);
  const relative = path.relative(base, target);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return null;
  }

  return target;
}

module.exports = { resolveSafeZipEntry };
