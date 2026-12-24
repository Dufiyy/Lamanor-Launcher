#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, '..', 'src', 'remote-config.json');
let config = {};
try { config = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) {}
// This project is intentionally pinned to its public repository. A stale template
// or an old local copy must never silently point the launcher at another repo.
config.owner = 'Dufiyy';
config.repo = 'Lamanor-Launcher';
config.branch = 'main';
config.newsPath = 'updates/news.json';
config.manifestPath = 'updates/v2/latest.json';
const defaultFeedbackApiUrl = 'https://lamanor-feedback-api.vercel.app/api/feedback';
try {
  const feedbackUrl = new URL(String(config.feedbackApiUrl || defaultFeedbackApiUrl));
  if (feedbackUrl.protocol !== 'https:' || !feedbackUrl.hostname.toLowerCase().endsWith('.vercel.app') || feedbackUrl.pathname !== '/api/feedback' || feedbackUrl.search || feedbackUrl.hash || feedbackUrl.username || feedbackUrl.password) {
    config.feedbackApiUrl = defaultFeedbackApiUrl;
  } else {
    config.feedbackApiUrl = feedbackUrl.toString();
  }
} catch (_) {
  config.feedbackApiUrl = defaultFeedbackApiUrl;
}

// The Vercel project domain is created by the owner. Never inject a made-up
// hostname into a release; an empty value disables catalog requests until the
// actual production domain has been deployed and verified.
const defaultSkinCatalogBaseUrl = '';
const configuredSkinCatalogBaseUrl = String(config.skinCatalogBaseUrl || '').trim();
if (!configuredSkinCatalogBaseUrl) {
  config.skinCatalogBaseUrl = '';
} else {
  try {
    const skinBase = new URL(configuredSkinCatalogBaseUrl);
    if (skinBase.protocol !== 'https:' || skinBase.username || skinBase.password || skinBase.search || skinBase.hash || skinBase.pathname !== '/') {
      config.skinCatalogBaseUrl = defaultSkinCatalogBaseUrl;
    } else {
      config.skinCatalogBaseUrl = skinBase.origin;
    }
  } catch (_) {
    config.skinCatalogBaseUrl = defaultSkinCatalogBaseUrl;
  }
}
const clientId = String(config.microsoftClientId || '').trim();
config.microsoftClientId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientId) ? clientId : '';

delete config.feedbackConfigUrl;
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(config, null, 2) + '\n', 'utf8');
console.log(`[Lamanor] Uzak kaynak sabitlendi: ${config.owner}/${config.repo}@${config.branch}`);
console.log(`[Lamanor] Duyuru dosyası: ${config.newsPath}`);
console.log(`[Lamanor] Kararlı manifest: ${config.manifestPath}`);
console.log('[Lamanor] Beta manifesti: updates/v2/latest-beta.json');
console.log(`[Lamanor] Skin katalogu: ${config.skinCatalogBaseUrl}`);
console.log(`[Lamanor] Microsoft Client ID: ${config.microsoftClientId ? 'yapılandırıldı' : 'henüz yapılandırılmadı'}`);
