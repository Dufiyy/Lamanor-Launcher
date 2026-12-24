'use strict';

const path = require('node:path');

const LOCAL_SKIN_LOAD_ENTRY = Object.freeze({
  name: 'LocalSkin',
  type: 'Legacy',
  checkPNG: false,
  skin: 'LocalSkin/skins/{USERNAME}.png',
  model: 'default',
  cape: 'LocalSkin/capes/{USERNAME}.png',
  elytra: 'LocalSkin/elytras/{USERNAME}.png'
});

function isSafeMinecraftUsername(value) {
  return /^[A-Za-z0-9_]{3,16}$/.test(String(value || '').trim());
}

function getLocalSkinPaths(instanceDir, username) {
  const user = String(username || '').trim();
  if (!isSafeMinecraftUsername(user)) throw new Error('Minecraft oyuncu adı geçersiz.');
  const root = path.resolve(String(instanceDir || ''));
  if (!root || root === path.parse(root).root) throw new Error('Minecraft profil klasörü geçersiz.');
  const dataDir = path.resolve(root, 'CustomSkinLoader');
  const relative = path.relative(root, dataDir);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error('CustomSkinLoader klasörü profil sınırının dışına çıkıyor.');
  }
  return {
    dataDir,
    configPath: path.join(dataDir, 'CustomSkinLoader.json'),
    localSkinDir: path.join(dataDir, 'LocalSkin', 'skins'),
    skinPath: path.join(dataDir, 'LocalSkin', 'skins', `${user}.png`),
    username: user
  };
}

function buildLocalSkinEntry(existing, model = 'classic') {
  const prior = existing && typeof existing === 'object' && !Array.isArray(existing) ? existing : {};
  return {
    ...prior,
    name: 'LocalSkin',
    type: 'Legacy',
    checkPNG: false,
    skin: LOCAL_SKIN_LOAD_ENTRY.skin,
    // CustomSkinLoader Legacy provider supports explicit default/slim models.
    // Use the user's selected model rather than relying on pixel-based auto-detection.
    model: String(model || 'classic').toLowerCase() === 'slim' ? 'slim' : 'default',
    cape: LOCAL_SKIN_LOAD_ENTRY.cape,
    elytra: LOCAL_SKIN_LOAD_ENTRY.elytra
  };
}

function prioritizeLocalSkinConfig(existing, model = 'classic', primaryProvider = 'mojang') {
  const source = existing && typeof existing === 'object' && !Array.isArray(existing) ? existing : {};
  const config = { ...source };
  const inputList = Array.isArray(source.loadlist) ? source.loadlist : [];
  const previousLocal = inputList.find(item => item && String(item.name || '').toLowerCase() === 'localskin');
  const remaining = inputList.filter(item => !(item && String(item.name || '').toLowerCase() === 'localskin'));
  const existingByName = new Map();
  for (const item of remaining) {
    const key = String(item && item.name || '').trim().toLowerCase();
    if (key && !existingByName.has(key)) existingByName.set(key, item);
  }

  // Keep the current player's explicit LocalSkin first. For other players in
  // multiplayer, ask the identity provider used by this account first, then
  // fall back to Mojang and the other supported public skin services.
  // The server-side Ely.by plugin remains the cross-client source of truth.
  const primary = String(primaryProvider || 'mojang').toLowerCase();
  const providerEntries = {
    'ely.by': { name: 'ElyBy', type: 'ElyByAPI', root: 'https://skinsystem.ely.by/textures/' },
    littleskin: { name: 'LittleSkin', type: 'CustomSkinAPI', root: 'https://littleskin.cn/csl/' },
    mojang: { name: 'Mojang', type: 'MojangAPI', apiRoot: 'https://api.mojang.com/', sessionRoot: 'https://sessionserver.mojang.com/' }
  };
  const order = primary === 'ely.by'
    ? ['ely.by', 'mojang', 'littleskin']
    : primary === 'littleskin'
      ? ['littleskin', 'mojang', 'ely.by']
      : ['mojang', 'ely.by', 'littleskin'];
  const defaults = order.map(key => providerEntries[key]);
  const orderedNames = new Set(['localskin']);
  const loadlist = [buildLocalSkinEntry(previousLocal, model)];
  for (const entry of defaults) {
    const key = entry.name.toLowerCase();
    const prior = existingByName.get(key);
    // Provider endpoints are pinned to the documented HTTPS roots. Keep safe
    // non-endpoint preferences from prior entries, but never retain stale HTTP roots.
    loadlist.push(prior ? { ...prior, ...entry } : entry);
    orderedNames.add(key);
  }
  for (const item of remaining) {
    const key = String(item && item.name || '').trim().toLowerCase();
    if (!key || orderedNames.has(key)) continue;
    loadlist.push(item);
    orderedNames.add(key);
  }
  config.version = String(config.version || '15.1');
  config.loadlist = loadlist;
  if (config.enableTransparentSkin === undefined) config.enableTransparentSkin = true;
  if (config.forceLoadAllTextures === undefined) config.forceLoadAllTextures = true;
  if (config.enableCape === undefined) config.enableCape = true;
  if (config.threadPoolSize === undefined) config.threadPoolSize = 4;
  return config;
}

module.exports = {
  LOCAL_SKIN_LOAD_ENTRY,
  isSafeMinecraftUsername,
  getLocalSkinPaths,
  buildLocalSkinEntry,
  prioritizeLocalSkinConfig
};
