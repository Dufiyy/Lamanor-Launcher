'use strict';

const crypto = require('node:crypto');

const CATALOG_SCHEMA_VERSION = 1;
const MAX_CATALOG_BYTES = 2 * 1024 * 1024;
const MAX_SKINS = 5000;
const PAGE_SIZE = 30;
const ID_RE = /^[a-z0-9][a-z0-9_-]{2,63}$/;
const SHA256_RE = /^[a-f0-9]{64}$/i;

function normalizeBaseUrl(raw) {
  const candidate = String(raw || '').trim().replace(/\/+$/, '');
  if (!candidate || /YOUR-|PLACEHOLDER|CHANGE-ME/i.test(candidate)) {
    throw new Error('Lamanor görünüm kataloğu adresi yapılandırılmamış. src/remote-config.json içindeki skinCatalogBaseUrl alanını ayarlayın.');
  }
  let parsed;
  try { parsed = new URL(candidate); } catch (_) { throw new Error('Görünüm kataloğu adresi geçerli bir URL değil.'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') {
    throw new Error('Görünüm kataloğu yalnızca kök dizindeki HTTPS adresi olabilir.');
  }
  return parsed.origin;
}

function safeText(value, max, fallback = '') {
  const text = String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return (text || fallback).slice(0, max);
}

function validateSkinCatalog(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Katalog JSON kökü nesne değil.');
  if (Number(payload.schemaVersion) !== CATALOG_SCHEMA_VERSION) throw new Error(`Desteklenmeyen katalog şeması: ${payload.schemaVersion}`);
  if (!Array.isArray(payload.skins)) throw new Error('Katalog içinde skins dizisi bulunamadı.');
  if (payload.skins.length > MAX_SKINS) throw new Error(`Katalog en fazla ${MAX_SKINS} görünüm içerebilir.`);

  const seen = new Set();
  const categories = Array.isArray(payload.categories)
    ? payload.categories.slice(0, 100).map((item) => ({
        id: safeText(item && item.id, 32).toLowerCase(),
        label: safeText(item && item.label, 48)
      })).filter((item) => /^[a-z0-9][a-z0-9_-]{1,31}$/.test(item.id) && item.label)
    : [];
  const categoryIds = new Set(categories.map((item) => item.id));

  const skins = [];
  for (const raw of payload.skins) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const id = safeText(raw.id, 64).toLowerCase();
    if (!ID_RE.test(id) || seen.has(id)) continue;
    const sha256 = safeText(raw.sha256, 64).toLowerCase();
    if (!SHA256_RE.test(sha256)) continue;
    const model = raw.model === 'slim' ? 'slim' : raw.model === 'classic' ? 'classic' : '';
    if (!model || Number(raw.width) !== 64 || Number(raw.height) !== 64) continue;
    const category = safeText(raw.category, 32, 'classic').toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(category)) continue;
    if (categoryIds.size && !categoryIds.has(category)) continue;
    seen.add(id);
    skins.push({
      id,
      name: safeText(raw.name, 80, id),
      by: safeText(raw.author, 64, 'Lamanor topluluğu'),
      category,
      arms: model,
      model,
      width: 64,
      height: 64,
      sha256,
      downloads: Math.max(0, Math.min(1_000_000_000, Math.floor(Number(raw.downloads) || 0))),
      featured: raw.featured === true,
      createdAt: safeText(raw.createdAt, 32),
      license: safeText(raw.license, 80, 'Lisans belirtilmedi'),
      sourceUrl: safeText(raw.sourceUrl, 500),
      // Paths are constructed from a validated ID. The catalog cannot point the
      // launcher to arbitrary hosts, arbitrary paths, or executable content.
      rawPath: `skins/raw/${id}.png`,
      thumbPath: `skins/thumb/${id}.png`
    });
  }

  return {
    schemaVersion: CATALOG_SCHEMA_VERSION,
    revision: safeText(payload.revision, 80, 'initial'),
    generatedAt: safeText(payload.generatedAt, 40),
    categories,
    skins
  };
}

function normalizeSearch(value) {
  return String(value || '').trim().toLocaleLowerCase('tr-TR').normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
}

function filterSkinCatalog(catalog, query, page, sort, arms, categoryId) {
  const q = normalizeSearch(query).slice(0, 100);
  const model = ['classic', 'slim'].includes(String(arms)) ? String(arms) : 'all';
  const sortMode = ['new', 'popular', 'downloads'].includes(String(sort)) ? String(sort) : 'popular';
  const category = /^[a-z0-9][a-z0-9_-]{1,31}$/.test(String(categoryId || '')) ? String(categoryId) : 'all';
  const filtered = (catalog.skins || []).filter((skin) => {
    if (model !== 'all' && skin.model !== model) return false;
    if (category !== 'all' && skin.category !== category) return false;
    if (!q) return true;
    return normalizeSearch(`${skin.name} ${skin.by} ${skin.category}`).includes(q);
  });

  filtered.sort((a, b) => {
    if (sortMode === 'new') return String(b.createdAt).localeCompare(String(a.createdAt)) || a.name.localeCompare(b.name, 'tr');
    if (sortMode === 'downloads') return b.downloads - a.downloads || a.name.localeCompare(b.name, 'tr');
    return Number(b.featured) - Number(a.featured) || b.downloads - a.downloads || a.name.localeCompare(b.name, 'tr');
  });

  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.max(1, Math.min(pages, Math.floor(Number(page) || 1)));
  const start = (currentPage - 1) * PAGE_SIZE;
  return {
    total,
    page: currentPage,
    pages,
    next: currentPage < pages,
    skins: filtered.slice(start, start + PAGE_SIZE)
  };
}

function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

module.exports = {
  CATALOG_SCHEMA_VERSION,
  MAX_CATALOG_BYTES,
  PAGE_SIZE,
  ID_RE,
  SHA256_RE,
  normalizeBaseUrl,
  validateSkinCatalog,
  filterSkinCatalog,
  sha256Hex
};
