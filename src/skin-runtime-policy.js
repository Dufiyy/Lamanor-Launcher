'use strict';

const MODDED_LOADERS = Object.freeze(['fabric', 'forge', 'neoforge', 'quilt']);

/**
 * Describes what the current client can honestly promise for a profile.
 * A vanilla installation cannot load a client-side skin mod. Do not silently
 * replace vanilla with Fabric or inject unsupported code into the game jar.
 */
function getSkinRuntimeCapability(loader) {
  const normalized = String(loader || 'vanilla').trim().toLowerCase();
  if (MODDED_LOADERS.includes(normalized)) {
    return {
      supported: true,
      mode: 'client-mod',
      loader: normalized,
      requiresClientComponent: true,
      multiplayer: 'local-client',
      serverVisibility: 'requires-compatible-client-or-server-skin-service'
    };
  }
  return {
    supported: false,
    mode: 'official-account-or-compatible-client-required',
    loader: 'vanilla',
    requiresClientComponent: false,
    multiplayer: 'not-available-with-local-only-vanilla-runtime',
    serverVisibility: 'official-account-skin-or-server-side-skin-service'
  };
}

function describeServerVisibility() {
  return {
    localClient: 'The selected skin can be rendered by this player client when the client skin component is installed and active.',
    otherPlayers: 'Other players are not automatically sent a local PNG. They need the same skin source/client support, or the server must provide a compatible skin service/plugin/mod and map the player identity to that skin.',
    vanilla: 'A pure vanilla client cannot load a Lamanor-local PNG without changing the client runtime or using an official account skin.'
  };
}

module.exports = { MODDED_LOADERS, getSkinRuntimeCapability, describeServerVisibility };
