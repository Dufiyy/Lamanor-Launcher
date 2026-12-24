'use strict';

const SHADER_RUNTIME_PLANS = Object.freeze({
  fabric: Object.freeze({
    candidates: Object.freeze([
      Object.freeze({ projectId: 'iris', loader: 'fabric', name: 'Iris' })
    ]),
    requiresLoaderInstall: false
  }),
  quilt: Object.freeze({
    candidates: Object.freeze([
      Object.freeze({ projectId: 'iris', loader: 'quilt', name: 'Iris' })
    ]),
    requiresLoaderInstall: false
  }),
  neoforge: Object.freeze({
    // Iris supports modern NeoForge versions; Oculus remains a valid fallback
    // for older NeoForge versions where an exact Iris release is unavailable.
    candidates: Object.freeze([
      Object.freeze({ projectId: 'iris', loader: 'neoforge', name: 'Iris' }),
      Object.freeze({ projectId: 'oculus', loader: 'neoforge', name: 'Oculus' })
    ]),
    requiresLoaderInstall: false
  }),
  forge: Object.freeze({
    candidates: Object.freeze([
      Object.freeze({ projectId: 'oculus', loader: 'forge', name: 'Oculus' })
    ]),
    requiresLoaderInstall: false
  }),
  vanilla: Object.freeze({
    candidates: Object.freeze([
      Object.freeze({ projectId: 'iris', loader: 'fabric', name: 'Iris' })
    ]),
    requiresLoaderInstall: true
  })
});

function normalizeLoader(loader) {
  const value = String(loader || 'vanilla').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SHADER_RUNTIME_PLANS, value) ? value : 'unknown';
}

function getShaderRuntimePlan(loader) {
  const normalized = normalizeLoader(loader);
  const plan = SHADER_RUNTIME_PLANS[normalized];
  if (!plan) {
    throw new Error(`Shader motoru için desteklenmeyen Minecraft yükleyicisi: ${String(loader || 'bilinmiyor')}`);
  }
  const candidates = plan.candidates.map(candidate => ({ ...candidate }));
  return {
    ...candidates[0],
    candidates,
    requiresLoaderInstall: !!plan.requiresLoaderInstall,
    selectedLoader: normalized
  };
}

function versionChannelRank(version) {
  const type = String(version && version.version_type || '').toLowerCase();
  if (type === 'release') return 0;
  if (type === 'beta') return 1;
  if (type === 'alpha') return 2;
  return 3;
}

/**
 * Select a listed, downloadable Modrinth version for an exact game version and
 * optional loader. Prefer stable releases, then newest publication date.
 */
function selectCompatibleModrinthVersion(versions, gameVersion, loader = '') {
  const gv = String(gameVersion || '').trim();
  const ld = String(loader || '').trim().toLowerCase();
  if (!Array.isArray(versions) || !gv) return null;
  const candidates = versions.filter(version => {
    if (!version || !Array.isArray(version.game_versions) || !version.game_versions.includes(gv)) return false;
    if (ld && (!Array.isArray(version.loaders) || !version.loaders.map(value => String(value).toLowerCase()).includes(ld))) return false;
    if (version.status && String(version.status).toLowerCase() !== 'listed') return false;
    return Array.isArray(version.files) && version.files.some(file => file && file.url && file.filename);
  });
  candidates.sort((a, b) => {
    const channelDifference = versionChannelRank(a) - versionChannelRank(b);
    if (channelDifference) return channelDifference;
    return String(b.date_published || '').localeCompare(String(a.date_published || ''));
  });
  return candidates[0] || null;
}

module.exports = {
  SHADER_RUNTIME_PLANS,
  normalizeLoader,
  getShaderRuntimePlan,
  selectCompatibleModrinthVersion
};
