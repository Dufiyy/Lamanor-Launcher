'use strict';

const SKIN_RESOURCE_PACK_FILE = 'lamanor-active-skin.zip';
const SKIN_RESOURCE_PACK_ENTRY = `file/${SKIN_RESOURCE_PACK_FILE}`;

function isValidPackFormatValue(value) {
  if (Number.isInteger(value) && value > 0) return true;
  return Array.isArray(value)
    && value.length >= 1
    && value.length <= 2
    && value.every(part => Number.isInteger(part) && part >= 0);
}

function toFormatTuple(value) {
  const raw = String(value == null ? '' : value).trim();
  const match = raw.match(/^(\d+)(?:\.(\d+))?$/);
  if (!match) throw new Error('Minecraft resource-pack format değeri geçersiz.');
  return [Number(match[1]), Number(match[2] || 0)];
}

function parseOptionsList(lines, key) {
  const index = lines.findIndex(line => line.startsWith(`${key}:`));
  if (index < 0) return { index: -1, values: [], valid: true };
  try {
    const values = JSON.parse(lines[index].slice(key.length + 1));
    if (!Array.isArray(values) || values.some(item => typeof item !== 'string')) {
      return { index, values: [], valid: false };
    }
    return { index, values, valid: true };
  } catch (_) {
    return { index, values: [], valid: false };
  }
}

function hasUsablePackMetadata(metadata) {
  const pack = metadata && metadata.pack;
  if (!pack || typeof pack !== 'object' || Array.isArray(pack)) return false;
  if (isValidPackFormatValue(pack.pack_format)) return true;
  if (isValidPackFormatValue(pack.min_format) && isValidPackFormatValue(pack.max_format)) return true;
  if (pack.supported_formats && typeof pack.supported_formats === 'object') {
    return isValidPackFormatValue(pack.supported_formats.min_inclusive)
      && isValidPackFormatValue(pack.supported_formats.max_inclusive);
  }
  return false;
}

function parseResourcePackList(optionsText) {
  const lines = String(optionsText || '').split(/\r?\n/).filter(Boolean);
  const index = lines.findIndex(line => line.startsWith('resourcePacks:'));
  if (index < 0) return { lines, index: -1, packs: ['vanilla'], valid: true };
  const raw = lines[index].slice('resourcePacks:'.length);
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.some(item => typeof item !== 'string')) {
      return { lines, index, packs: [], valid: false };
    }
    return { lines, index, packs: parsed, valid: true };
  } catch (_) {
    return { lines, index, packs: [], valid: false };
  }
}

function setManagedSkinPack(optionsText, enabled, packEntry = SKIN_RESOURCE_PACK_ENTRY) {
  const parsed = parseResourcePackList(optionsText);
  const lines = parsed.lines.slice();
  if (!parsed.valid) throw new Error('Minecraft options.txt içindeki resourcePacks kaydı geçersiz JSON; kullanıcı ayarlarının üzerine yazılmadı.');
  const incompatible = parseOptionsList(lines, 'incompatibleResourcePacks');
  if (!incompatible.valid) throw new Error('Minecraft options.txt içindeki incompatibleResourcePacks kaydı geçersiz JSON; kullanıcı ayarlarının üzerine yazılmadı.');
  const packName = String(packEntry || SKIN_RESOURCE_PACK_ENTRY);
  if (!/^file\/[A-Za-z0-9_.-]+\.zip$/i.test(packName)) throw new Error('Lamanor skin resource pack adı geçersiz.');

  const originalResourcePacks = parsed.packs.slice();
  const originalIncompatible = incompatible.values.slice();
  let packs = originalResourcePacks.filter(item => item !== packName);
  let incompatiblePacks = originalIncompatible.filter(item => item !== packName);
  if (enabled) {
    if (!packs.includes('vanilla')) packs.unshift('vanilla');
    // options.txt serializes enabled packs bottom-to-top: the last selected item
    // has highest priority. Append Lamanor after vanilla/other packs so its player
    // textures override lower-priority assets while preserving user pack order.
    packs.push(packName);
  }

  const resourceLine = `resourcePacks:${JSON.stringify(packs)}`;
  if (parsed.index >= 0) lines[parsed.index] = resourceLine;
  else if (enabled) lines.push(resourceLine);

  const incompatibleLine = `incompatibleResourcePacks:${JSON.stringify(incompatiblePacks)}`;
  if (incompatible.index >= 0) lines[incompatible.index] = incompatibleLine;
  else if (originalIncompatible.length && incompatiblePacks.length !== originalIncompatible.length) lines.push(incompatibleLine);

  const output = lines.join('\r\n') + (lines.length ? '\r\n' : '');
  const original = String(optionsText || '');
  return {
    text: output,
    packs,
    incompatiblePacks,
    enabled: packs.includes(packName),
    changed: output !== original
  };
}

function skinTextureTargets(discoveredEntries = []) {
  const targets = new Set();
  const modern = /^assets\/minecraft\/textures\/entity\/player\/(slim|wide)\/[A-Za-z0-9_.-]+\.png$/i;
  for (const entry of discoveredEntries) {
    const name = String(entry || '').replace(/\\/g, '/').replace(/^\.\//, '');
    if (modern.test(name)) targets.add(name);
  }
  const defaultNames = ['alex', 'ari', 'efe', 'kai', 'makena', 'noor', 'steve', 'sunny', 'zuri'];
  for (const name of defaultNames) {
    targets.add(`assets/minecraft/textures/entity/player/slim/${name}.png`);
    targets.add(`assets/minecraft/textures/entity/player/wide/${name}.png`);
  }
  targets.add('assets/minecraft/textures/entity/steve.png');
  targets.add('assets/minecraft/textures/entity/alex.png');
  targets.add('assets/minecraft/textures/entity/player/steve.png');
  targets.add('assets/minecraft/entity/steve.png');
  return Array.from(targets);
}

module.exports = {
  SKIN_RESOURCE_PACK_FILE,
  SKIN_RESOURCE_PACK_ENTRY,
  isValidPackFormatValue,
  toFormatTuple,
  hasUsablePackMetadata,
  parseResourcePackList,
  setManagedSkinPack,
  skinTextureTargets
};
