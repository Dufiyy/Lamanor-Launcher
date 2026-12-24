#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { compareSemVer, isValidSemVer } = require('../src/semver');
const { loadReleaseHistoryPolicy, isIgnoredLegacyVersion } = require('./release-history');

const root = path.join(__dirname, '..');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'src', 'remote-config.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const owner = encodeURIComponent(cfg.owner || 'Dufiyy');
const repo = encodeURIComponent(cfg.repo || 'Lamanor-Launcher');
const branch = encodeURIComponent(cfg.branch || 'main');
// GitHub Raw is authoritative. CDN mirrors can return old content after a repo reset.
const bases = [`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/`];
const errors = [];
const historyPolicy = loadReleaseHistoryPolicy();

function line(label, value) { console.log(`${String(label).padEnd(27)} ${value}`); }
function fail(label, message) {
  errors.push(`${label}: ${message}`);
  console.log(`[HATA] ${label}: ${message}`);
}
function parseYamlScalar(text, key) {
  const match = String(text).match(new RegExp(`^${key}:\\s*(.*)$`, 'm'));
  if (!match) return null;
  const raw = match[1].trim();
  if (!raw) return '';
  if (raw.startsWith('"')) {
    try { return JSON.parse(raw); } catch { return raw.replace(/^"|"$/g, ''); }
  }
  return raw.replace(/^'|'$/g, '');
}
function parseUpdaterYaml(text) {
  const src = String(text);
  const fileUrl = parseYamlScalar(src, '  - url');
  const fileSha512 = parseYamlScalar(src, '    sha512');
  const fileSizeRaw = parseYamlScalar(src, '    size');
  return {
    version: parseYamlScalar(src, 'version'),
    path: parseYamlScalar(src, 'path'),
    sha512: parseYamlScalar(src, 'sha512'),
    releaseDate: parseYamlScalar(src, 'releaseDate'),
    fileUrl,
    fileSha512,
    fileSize: fileSizeRaw == null ? NaN : Number(fileSizeRaw)
  };
}
async function fetchResource(relativePath, kind = 'json') {
  const failures = [];
  for (const base of bases) {
    const encodedPath = relativePath.split('/').map(encodeURIComponent).join('/');
    const url = `${base}${encodedPath}?lamanor_diag=${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    try {
      const response = await fetch(url, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache', 'User-Agent': 'Lamanor-Launcher-Diagnostics' },
        signal: AbortSignal.timeout(12000)
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const text = await response.text();
      return { ok: true, text, data: kind === 'json' ? JSON.parse(text.replace(/^\uFEFF/, '')) : null, host: new URL(base).hostname };
    } catch (error) {
      failures.push(`${new URL(base).hostname}: ${error.message}`);
    }
  }
  return { ok: false, error: failures.join(' | ') };
}
function validatePolicyAndUpdater(label, result, channel, metadataPath) {
  if (!result.ok) {
    fail(`${label} metadata`, result.error || `${metadataPath} okunamadı`);
    return;
  }
  const m = result.data;
  const parsed = parseUpdaterYaml(result.text);
  const checks = [
    ['version', parsed.version === String(m.version), `${parsed.version} != ${m.version}`],
    ['path', parsed.path === String(m.installerName), `${parsed.path} != ${m.installerName}`],
    ['top-level sha512', parsed.sha512 === String(m.installerSha512), 'SHA-512 farklı'],
    ['file sha512', parsed.fileSha512 === String(m.installerSha512), 'files[0].sha512 farklı'],
    ['file size', parsed.fileSize === Number(m.installerSize), `${parsed.fileSize} != ${m.installerSize}`],
    ['file URL', parsed.fileUrl === String(m.installerUrl), `${parsed.fileUrl} != ${m.installerUrl}`],
    ['policy metadata path', m.updaterMetadataPath === metadataPath, `${m.updaterMetadataPath} != ${metadataPath}`],
    ['channel', m.channel === channel, `${m.channel} != ${channel}`]
  ];
  const failed = checks.filter(([, ok]) => !ok);
  if (failed.length) {
    for (const [name, , detail] of failed) fail(`${label} ${name}`, detail);
    return;
  }
  line(`${label} updater metadata`, `OK (${result.host})`);
  line(`${label} setup file`, `${parsed.path} (${parsed.fileSize.toLocaleString('en-US')} bytes)`);
  line(`${label} setup hash`, `${String(parsed.sha512).slice(0, 20)}…`);
}

(async () => {
  console.log('\n=== LAMANOR GÜNCELLEME / DUYURU TANILAMA ===');
  line('Depo', `${cfg.owner}/${cfg.repo}`);
  line('Dal', cfg.branch || 'main');
  line('Yerel kaynak sürümü', pkg.version);
  line('Updater motoru', pkg.dependencies?.['electron-updater'] || 'YOK');
  line('Feed URL', pkg.build?.publish?.[0]?.url || 'YOK');

  const [news, stable, beta, stableYaml, betaYaml, legacyStable, legacyBeta] = await Promise.all([
    fetchResource(cfg.newsPath || 'updates/news.json'),
    fetchResource(cfg.manifestPath || 'updates/v2/latest.json'),
    fetchResource('updates/v2/latest-beta.json'),
    fetchResource('updates/v2/autoupdate/latest.yml', 'text'),
    fetchResource('updates/v2/autoupdate/beta.yml', 'text'),
    fetchResource('updates/latest.json'),
    fetchResource('updates/latest-beta.json')
  ]);

  line('Eski stable feed', legacyStable.ok ? `${legacyStable.data?.version || '(sürüm yok)'} — salt eski istemciler` : `okunamadı: ${legacyStable.error}`);
  line('Eski beta feed', legacyBeta.ok ? `${legacyBeta.data?.version || '(sürüm yok)'} — salt eski istemciler` : `okunamadı: ${legacyBeta.error}`);

  if (news.ok && news.data?.schemaVersion === 1 && Array.isArray(news.data.items)) {
    const items = news.data.items.filter(x => x && typeof x.title === 'string' && x.title.trim());
    line('Duyuru bağlantısı', `OK (${news.host})`);
    line('Duyuru sayısı', String(items.length));
    line('Son duyuru', items[0] ? `${items[0].title} [${items[0].version || 'sürüm belirtilmemiş'}]` : 'Henüz duyuru yok');
    line('Duyuru güncellemesi', news.data.updatedAt || 'yok');
  } else fail('Duyuru JSON', news.error || 'JSON şeması geçersiz');

  const channelResults = [
    { label: 'Kararlı', result: stable, yaml: stableYaml, channel: 'stable', metadata: 'updates/v2/autoupdate/latest.yml' },
    { label: 'Beta', result: beta, yaml: betaYaml, channel: 'beta', metadata: 'updates/v2/autoupdate/beta.yml' }
  ];
  for (const item of channelResults) {
    if (!item.result.ok || item.result.data?.schemaVersion !== 2 || !isValidSemVer(item.result.data.version)) {
      fail(`${item.label} manifest`, item.result.error || 'Manifest şeması/sürümü geçersiz');
      continue;
    }
    const m = item.result.data;
    line(`${item.label} manifest`, `OK (${item.result.host})`);
    line(`${item.label} sürümü`, `${m.version}${m.mandatory ? ' [ZORUNLU]' : ''}`);
    line(`${item.label} yayın etiketi`, m.tag || 'yok');
    if (m.channel !== item.channel) {
      fail(`${item.label} kanal`, `manifest ${m.channel || '(boş)'}; beklenen ${item.channel}`);
      continue;
    }
    if (m.channelState === 'baseline') {
      if (m.version !== historyPolicy.baselineVersion || m.baselineVersion !== historyPolicy.baselineVersion || m.mandatory !== false || !Number.isFinite(Date.parse(m.resetAt || ''))) {
        fail(`${item.label} baseline`, 'Baseline sürümü, zorunlu güncelleme veya reset tarihi geçersiz.');
      } else {
        line(`${item.label} baseline`, `${m.version} — indirme paketi beklenmeden başlangıç işaretçisi olarak kabul edildi.`);
      }
      continue;
    }
    if (m.channelState != null && m.channelState !== 'published') {
      fail(`${item.label} yayın durumu`, `beklenmeyen channelState: ${m.channelState}`);
      continue;
    }
    if (m.installerName && m.installerUrl) {
      const actualSetup = decodeURIComponent(new URL(m.installerUrl).pathname.split('/').pop() || '');
      if (actualSetup !== m.installerName) fail(`${item.label} installer`, `${m.installerName} != ${actualSetup}`);
      else line(`${item.label} installer`, `${m.installerName} URL adı eşleşiyor`);
    } else {
      fail(`${item.label} installer`, 'Tam NSIS kurulum bilgisi yok; bu manifest eski app.asar formatında olabilir.');
    }
    validatePolicyAndUpdater(item.label, { ...item.yaml, data: m }, item.channel, item.metadata);
  }

  if (stable.ok && beta.ok && isValidSemVer(stable.data?.version) && isValidSemVer(beta.data?.version)) {
    const stableVersion = stable.data.version;
    const betaVersion = beta.data.version;
    const channel = String(pkg.version || '').includes('-') ? 'beta' : 'stable';
    const remoteVersion = channel === 'beta' ? betaVersion : stableVersion;
    const relation = compareSemVer(remoteVersion, pkg.version);
    line('Seçilecek yerel kanal', channel);
    line('Uzak / yerel sürüm', `${remoteVersion} / ${pkg.version}`);
    line('SemVer kararı', relation === 0 ? 'eşleşiyor' : relation > 0 ? 'uzakta daha yeni sürüm var' : 'yerel sürüm henüz yayınlanmamış');
    if (compareSemVer(betaVersion, stableVersion) < 0) fail('Kanal sırası', `Beta ${betaVersion}, Stable ${stableVersion} sürümünden eski; kanal manifestlerini gözden geçirin.`);
  }

  if (news.ok && stable.ok && Array.isArray(news.data?.items) && news.data.items.length) {
    const latestNews = news.data.items[0];
    const newsVersion = String(latestNews.version || '');
    if (newsVersion && isValidSemVer(newsVersion) && !isIgnoredLegacyVersion(newsVersion, historyPolicy) && isValidSemVer(stable.data?.version) && compareSemVer(newsVersion, stable.data.version) > 0) {
      fail('Duyuru / stable ilişkisi', `Son duyuru ${newsVersion}, kararlı manifest ${stable.data.version} sürümünden daha yeni; duyuru yayın iş akışını kontrol edin.`);
    }
  }

  console.log('\n=== SONUÇ ===');
  if (errors.length) {
    console.log(`${errors.length} sorun bulundu. Bunlar düzeltilmeden yayını başarılı kabul etmeyin.`);
    process.exitCode = 1;
  } else {
    console.log('Duyuru, stable/beta politika manifestleri ve updater metadata katmanları birbiriyle uyumlu.');
    console.log('Not: Bu tanılama public feed tutarlılığını doğrular; gerçek Windows kurulum/upgrade testi yerine geçmez.');
  }
})().catch(error => { console.error('[TANILAMA KRİTİK HATASI]', error.stack || error.message); process.exitCode = 1; });
