'use strict';

function cleanText(value, max = 240) {
  const text = String(value == null ? '' : value)
    .replace(/\u0000/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.slice(0, max);
}

function parseJson(text) {
  try { return JSON.parse(String(text || '')); } catch (_) { return null; }
}

function parseTomlScalar(text, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = String(text || '').match(new RegExp(`^\\s*${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\r\\n#]+))`, 'm'));
  if (!match) return '';
  let value = match[1] ?? match[2] ?? match[3] ?? '';
  value = String(value).trim().replace(/\s+#.*$/, '');
  if (/^\$\{.+\}$/.test(value)) return '';
  return cleanText(value, 240);
}

function parseJarMetadataEntries(entries = {}) {
  const data = Object.fromEntries(Object.entries(entries).map(([key, value]) => [String(key).replace(/\\/g, '/'), String(value || '')]));
  let raw = parseJson(data['fabric.mod.json']);
  if (raw && typeof raw === 'object') {
    return {
      name: cleanText(raw.name || raw.id || 'Fabric modu', 100),
      modId: cleanText(raw.id || '', 100),
      version: cleanText(raw.version || '', 80),
      description: cleanText(raw.description || '', 300),
      loader: 'fabric',
      source: 'JAR metadata'
    };
  }

  raw = parseJson(data['quilt.mod.json']);
  if (raw && typeof raw === 'object') {
    const meta = raw.quilt_loader?.metadata || raw.metadata || {};
    return {
      name: cleanText(meta.name || raw.quilt_loader?.id || 'Quilt modu', 100),
      modId: cleanText(raw.quilt_loader?.id || '', 100),
      version: cleanText(raw.quilt_loader?.version || '', 80),
      description: cleanText(meta.description || '', 300),
      loader: 'quilt',
      source: 'JAR metadata'
    };
  }

  const modsToml = data['META-INF/mods.toml'] || data['META-INF/neoforge.mods.toml'] || '';
  if (modsToml) {
    const block = (modsToml.split(/\[\[mods\]\]/i)[1] || modsToml).split(/\[\[/)[0];
    const modId = parseTomlScalar(block, 'modId');
    const displayName = parseTomlScalar(block, 'displayName');
    const version = parseTomlScalar(block, 'version');
    const description = parseTomlScalar(block, 'description');
    return {
      name: displayName || modId || 'Forge/NeoForge modu',
      modId,
      version,
      description,
      loader: data['META-INF/neoforge.mods.toml'] || /neoforge/i.test(modsToml) ? 'neoforge' : 'forge',
      source: 'JAR metadata'
    };
  }

  raw = parseJson(data['mcmod.info']);
  const legacy = Array.isArray(raw) ? raw[0] : raw;
  if (legacy && typeof legacy === 'object') {
    return {
      name: cleanText(legacy.name || legacy.modid || 'Forge modu', 100),
      modId: cleanText(legacy.modid || '', 100),
      version: cleanText(legacy.version || '', 80),
      description: cleanText(legacy.description || '', 300),
      loader: 'forge',
      source: 'JAR metadata'
    };
  }

  return { name: '', modId: '', version: '', description: '', loader: 'unknown', source: 'Dosya adı' };
}

module.exports = { cleanText, parseTomlScalar, parseJarMetadataEntries };
