'use strict';

// Strict Semantic Versioning 2.0.0 parser/comparator shared by the release
// publisher and the installed launcher. Prerelease precedence follows SemVer.
function parseSemVer(value) {
  const raw = String(value || '').replace(/^v/i, '');
  const match = raw.match(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/);
  if (!match) throw new Error(`Geçersiz SemVer sürümü: ${value}`);
  const prerelease = match[4] ? match[4].split('.') : [];
  if (prerelease.some(x => /^\d+$/.test(x) && x.length > 1 && x[0] === '0')) {
    throw new Error(`SemVer ön sürümünde başında sıfır olan sayısal tanımlayıcı kullanılamaz: ${value}`);
  }
  return { core: match.slice(1, 4).map(BigInt), prerelease };
}

function isValidSemVer(value) {
  try { parseSemVer(value); return true; } catch { return false; }
}

function compareSemVer(a, b) {
  const x = parseSemVer(a), y = parseSemVer(b);
  for (let i = 0; i < 3; i++) {
    if (x.core[i] !== y.core[i]) return x.core[i] < y.core[i] ? -1 : 1;
  }
  if (!x.prerelease.length && !y.prerelease.length) return 0;
  if (!x.prerelease.length) return 1;
  if (!y.prerelease.length) return -1;
  for (let i = 0; i < Math.max(x.prerelease.length, y.prerelease.length); i++) {
    if (x.prerelease[i] === undefined) return -1;
    if (y.prerelease[i] === undefined) return 1;
    const ai = x.prerelease[i], bi = y.prerelease[i];
    if (ai === bi) continue;
    const an = /^\d+$/.test(ai), bn = /^\d+$/.test(bi);
    if (an && bn) return BigInt(ai) < BigInt(bi) ? -1 : 1;
    if (an !== bn) return an ? -1 : 1;
    return ai < bi ? -1 : 1;
  }
  return 0;
}

module.exports = { parseSemVer, isValidSemVer, compareSemVer };
