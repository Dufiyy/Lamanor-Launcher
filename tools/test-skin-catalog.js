'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  normalizeBaseUrl,
  validateSkinCatalog,
  filterSkinCatalog,
  sha256Hex
} = require('../src/skin-catalog');

assert.equal(normalizeBaseUrl('https://lamanor-skin-catalog.vercel.app/'), 'https://lamanor-skin-catalog.vercel.app');
assert.throws(() => normalizeBaseUrl('http://example.com'));
assert.throws(() => normalizeBaseUrl('https://example.com/path'));
assert.throws(() => normalizeBaseUrl('https://user:pass@example.com'));

const png = Buffer.from('test-skin-bytes');
const hash = crypto.createHash('sha256').update(png).digest('hex');
const catalog = validateSkinCatalog({
  schemaVersion: 1,
  revision: 'test',
  categories: [{ id: 'adventure', label: 'Macera' }],
  skins: [
    { id: 'adventure-steve', name: 'Orman Savaşçısı', author: 'Test', category: 'adventure', model: 'classic', width: 64, height: 64, sha256: hash, downloads: 12, featured: true, createdAt: '2026-12-20T00:00:00.000Z' },
    { id: '../bad', name: 'Kötü yol', category: 'adventure', model: 'classic', width: 64, height: 64, sha256: hash },
    { id: 'bad-no-hash', name: 'Hash yok', category: 'adventure', model: 'classic', width: 64, height: 64, sha256: 'not-a-hash' },
    { id: 'wrong-size', name: 'Boyut yanlış', category: 'adventure', model: 'classic', width: 128, height: 128, sha256: hash }
  ]
});
assert.equal(catalog.skins.length, 1);
assert.equal(catalog.skins[0].rawPath, 'skins/raw/adventure-steve.png');
assert.equal(catalog.skins[0].thumbPath, 'skins/thumb/adventure-steve.png');
assert.equal(filterSkinCatalog(catalog, 'orman', 1, 'popular', 'all').total, 1);
assert.equal(filterSkinCatalog(catalog, 'ORMAN', 1, 'popular', 'slim').total, 0);
assert.equal(filterSkinCatalog(catalog, '', 1, 'popular', 'all', 'adventure').total, 1);
assert.equal(filterSkinCatalog(catalog, '', 1, 'popular', 'all', 'missing').total, 0);
assert.equal(sha256Hex(png), hash);
assert.throws(() => validateSkinCatalog({ schemaVersion: 2, skins: [] }));
console.log('Skin catalog tests passed.');
