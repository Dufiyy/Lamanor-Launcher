'use strict';

// One-time, non-destructive migration of the public v2 update pointers.
// Existing Releases and tags are intentionally preserved.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const {
  loadReleaseHistoryPolicy,
  isIgnoredLegacyVersion,
  createBaselineManifest
} = require('./release-history');

const ROOT = path.resolve(__dirname, '..');
const POLICY = loadReleaseHistoryPolicy();
const OWNER_FALLBACK = 'Dufiyy';
const REPO_FALLBACK = 'Lamanor-Launcher';
const BRANCH_FALLBACK = 'main';
const CHANNEL_PATHS = [
  ['stable', 'updates/v2/latest.json'],
  ['beta', 'updates/v2/latest-beta.json']
];

function readConfig() {
  const localPath = path.join(ROOT, 'release-config.json');
  let local = {};
  try { local = JSON.parse(fs.readFileSync(localPath, 'utf8')); } catch (_) {}
  const remote = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'remote-config.json'), 'utf8'));
  const owner = String(local.owner || remote.owner || OWNER_FALLBACK);
  const repo = String(local.repo || remote.repo || REPO_FALLBACK);
  const branch = String(local.branch || remote.branch || BRANCH_FALLBACK);
  if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new Error('GitHub owner/repo yapılandırması geçersiz.');
  }
  if (branch !== 'main') {
    throw new Error(`Sürüm geçmişi sıfırlaması yalnızca main dalında yapılabilir; geçerli dal: ${branch}`);
  }
  return { owner, repo, branch };
}

function getToken() {
  const fromEnv = String(process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '').trim();
  if (fromEnv) return fromEnv;
  try {
    return execFileSync('gh', ['auth', 'token'], { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 10000 }).trim();
  } catch (error) {
    throw new Error(`GitHub erişim anahtarı alınamadı. gh auth login yapın veya GH_TOKEN tanımlayın. ${error.message}`);
  }
}

async function githubRequest(url, token, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Lamanor-Release-History-Reset',
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(30000)
  });
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch (_) {}
  if (!response.ok) {
    throw new Error(`GitHub API HTTP ${response.status}: ${data.message || text.slice(0, 1000) || response.statusText}`);
  }
  return data;
}

function apiPath(config, filePath) {
  const encoded = filePath.split('/').map(encodeURIComponent).join('/');
  return `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encoded}`;
}

async function readRemoteFile(config, filePath, token) {
  const url = `${apiPath(config, filePath)}?ref=${encodeURIComponent(config.branch)}`;
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Lamanor-Release-History-Reset'
    },
    signal: AbortSignal.timeout(30000)
  });
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch (_) {}
  if (response.status === 404) return { data: null, sha: null };
  if (!response.ok) throw new Error(`${filePath} okunamadı (HTTP ${response.status}): ${data.message || text.slice(0, 1000)}`);
  const raw = Buffer.from(String(data.content || '').replace(/\n/g, ''), 'base64').toString('utf8');
  return { data: JSON.parse(raw), sha: data.sha || null };
}

async function writeRemoteJson(config, filePath, value, sha, token) {
  const body = {
    message: `Lamanor: v2 ${filePath.includes('latest-beta.json') ? 'beta' : 'stable'} kanalını ${POLICY.baselineVersion} tabanına al`,
    content: Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf8').toString('base64'),
    branch: config.branch
  };
  if (sha) body.sha = sha;
  await githubRequest(apiPath(config, filePath), token, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const verified = await readRemoteFile(config, filePath, token);
  if (JSON.stringify(verified.data) !== JSON.stringify(value)) {
    throw new Error(`${filePath} GitHub'a yazıldı ancak geri okuma doğrulaması eşleşmedi.`);
  }
  return verified;
}

async function verifyPublicFile(config, filePath, expected) {
  const encoded = filePath.split('/').map(encodeURIComponent).join('/');
  const url = `https://raw.githubusercontent.com/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/${encodeURIComponent(config.branch)}/${encoded}?lamanor_reset=${Date.now()}`;
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`${filePath} herkese açık kaynaktan doğrulanamadı (HTTP ${response.status}).`);
  const data = JSON.parse((await response.text()).replace(/^\uFEFF/, ''));
  if (data.schemaVersion !== 2 || data.channel !== expected.channel || data.channelState !== 'baseline' || data.version !== POLICY.baselineVersion || data.mandatory !== false) {
    throw new Error(`${filePath} herkese açık kaynağında beklenen ${POLICY.baselineVersion} baseline görülmedi.`);
  }
  return { host: new URL(url).hostname, version: data.version };
}

async function main() {
  const confirmation = process.argv[2] === '--confirm' ? String(process.argv[3] || '') : '';
  if (confirmation !== POLICY.baselineVersion) {
    throw new Error(`Bu işlem yalnızca açık onayla çalışır. Komut: node tools/reset-release-history.js --confirm ${POLICY.baselineVersion}`);
  }

  const config = readConfig();
  const token = getToken();
  const existing = new Map();
  for (const [channel, filePath] of CHANNEL_PATHS) {
    const current = await readRemoteFile(config, filePath, token);
    const currentVersion = String(current.data?.version || '');
    if (current.data && currentVersion !== POLICY.baselineVersion && !isIgnoredLegacyVersion(currentVersion, POLICY)) {
      throw new Error(`${filePath} şu an ${currentVersion || '(sürüm yok)'} içeriyor. Bu sürüm izin verilen eski geçmiş listesinde değil; otomatik üzerine yazma yapılmadı.`);
    }
    if (current.data?.channel && current.data.channel !== channel) {
      throw new Error(`${filePath} içindeki kanal '${current.data.channel}', beklenen '${channel}' değil.`);
    }
    existing.set(channel, current);
  }

  const resetAt = new Date().toISOString();
  const outcomes = [];
  for (const [channel, filePath] of CHANNEL_PATHS) {
    const current = existing.get(channel);
    const next = createBaselineManifest(channel, POLICY, current.data, resetAt);
    if (current.data?.channelState === 'baseline' && current.data?.version === POLICY.baselineVersion && current.data?.baselineVersion === POLICY.baselineVersion && current.data?.mandatory === false) {
      const publicResult = await verifyPublicFile(config, filePath, current.data);
      outcomes.push({ channel, filePath, state: 'already-reset-and-verified', publicHost: publicResult.host });
      continue;
    }
    await writeRemoteJson(config, filePath, next, current.sha, token);
    const publicResult = await verifyPublicFile(config, filePath, next);
    outcomes.push({ channel, filePath, state: 'reset-and-verified', publicHost: publicResult.host });
  }

  console.log(`\nLamanor sürüm geçmişi ${POLICY.baselineVersion} tabanına alındı.`);
  console.log('Eski GitHub Releases ve tag kayıtları silinmedi; yalnızca izin verilen eski SemVer yüksek-su-seviyesi karşılaştırmasından çıkarıldı.');
  for (const item of outcomes) console.log(`[${item.state}] ${item.channel}: ${item.filePath}${item.publicHost ? ` (${item.publicHost})` : ''}`);
  console.log(`\nİlk yeni uygulama sürümü: ${POLICY.baselineVersion.split('.').slice(0, 2).join('.')}.3 (veya daha yüksek yeni SemVer).`);
}

main().catch(error => {
  console.error('[SÜRÜM GEÇMİŞİ SIFIRLAMA HATASI]', error.stack || error.message);
  process.exitCode = 1;
});
