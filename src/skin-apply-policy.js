'use strict';

const MODDED_LOADERS = new Set(['fabric', 'forge', 'neoforge', 'quilt']);
const OFFICIAL_TEXTURE_ENGINE = 'MicrosoftAccountSkin';
const VANILLA_FALLBACK_ENGINE = 'VanillaDefaultSkinRuntime';
const MODDED_LOCAL_ENGINE = 'CustomSkinLoader-LocalSkin';

function normalizeLoader(value) {
  const loader = String(value || 'vanilla').trim().toLowerCase();
  return MODDED_LOADERS.has(loader) ? loader : 'vanilla';
}

/**
 * Resolve the skin path without silently changing the user's selected loader.
 * Official Microsoft skins are the only portable path for standard vanilla
 * multiplayer. The vanilla runtime fallback only replaces default Steve/Alex
 * texture resources on this client; it cannot replace textures sent by a server.
 */
function resolveSkinApplyPlan(options = {}) {
  const loader = normalizeLoader(options.loader);
  const authMode = String(options.authMode || 'offline').trim().toLowerCase();
  const microsoftConnected = options.microsoftConnected === true;
  const microsoftConfigured = options.microsoftConfigured === true;
  const yggdrasilActive = options.yggdrasilActive === true;

  if (authMode === 'microsoft') {
    return {
      strategy: 'official-account',
      engine: OFFICIAL_TEXTURE_ENGINE,
      loader,
      canApply: microsoftConnected && microsoftConfigured,
      requiresMicrosoft: true,
      changesLoader: false,
      multiplayerScope: 'official-profile',
      reason: microsoftConnected && microsoftConfigured
        ? 'The selected skin will be uploaded to the connected Minecraft Java profile.'
        : 'A connected Microsoft account and configured Lamanor Client ID are required.'
    };
  }

  if (authMode === 'yggdrasil') {
    return {
      strategy: 'provider-managed',
      engine: 'YggdrasilProviderSkin',
      loader,
      canApply: yggdrasilActive,
      requiresMicrosoft: false,
      changesLoader: false,
      multiplayerScope: 'provider-profile',
      reason: 'The active Ely.by/LittleSkin profile owns its skin; update it at the provider.'
    };
  }

  if (loader === 'vanilla') {
    return {
      strategy: 'vanilla-fallback',
      engine: VANILLA_FALLBACK_ENGINE,
      loader,
      canApply: true,
      requiresMicrosoft: false,
      changesLoader: false,
      multiplayerScope: 'client-default-textures-only',
      reason: 'Vanilla stays selected. Only fallback Steve/Alex textures on this client are replaced; server-provided skins and official account skins are not overridden.'
    };
  }

  return {
    strategy: 'custom-skin-loader',
    engine: MODDED_LOCAL_ENGINE,
    loader,
    canApply: true,
    requiresMicrosoft: false,
    changesLoader: false,
    multiplayerScope: 'client-local-skin-provider',
    reason: 'CustomSkinLoader LocalSkin is installed into the already selected modded profile.'
  };
}

function shouldInjectVanillaSkinRuntime(options = {}) {
  const loader = normalizeLoader(options.loader);
  const authMode = String(options.authMode || 'offline').trim().toLowerCase();
  const active = options.activeSkin && typeof options.activeSkin === 'object' ? options.activeSkin : null;
  const username = String(options.username || '').trim().toLowerCase();
  const activeUsername = String(active && active.username || '').trim().toLowerCase();
  const versionId = String(options.versionId || '').trim();
  const activeVersion = String(active && active.vid || '').trim();
  const runtimeJarSha256 = String(active && active.runtimeJarSha256 || '').toLowerCase();
  const actualJarSha256 = String(options.jarSha256 || '').toLowerCase();

  return loader === 'vanilla'
    && authMode === 'offline'
    && !!active
    && active.engine === VANILLA_FALLBACK_ENGINE
    && !!username
    && username === activeUsername
    && !!versionId
    && versionId === activeVersion
    && /^[a-f0-9]{64}$/.test(runtimeJarSha256)
    && runtimeJarSha256 === actualJarSha256
    && options.jarVerified === true;
}

module.exports = {
  MODDED_LOADERS,
  OFFICIAL_TEXTURE_ENGINE,
  VANILLA_FALLBACK_ENGINE,
  MODDED_LOCAL_ENGINE,
  normalizeLoader,
  resolveSkinApplyPlan,
  shouldInjectVanillaSkinRuntime
};
