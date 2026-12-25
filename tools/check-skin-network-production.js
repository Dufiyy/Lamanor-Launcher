#!/usr/bin/env node
'use strict';

const config = require('../src/remote-config.json');
const { describeError } = require('../src/error-message');

function endpointFromConfig() {
  const raw = String(process.env.LAMANOR_UUID_SKIN_NETWORK_API_URL || config.skinNetworkApiUrl || '').trim();
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/api/uuid-skin-network') {
    throw new Error('API adresi güvenli HTTPS /api/uuid-skin-network adresi olmalı.');
  }
  return url;
}

async function getHealth(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, { method: 'GET', headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' }, signal: controller.signal });
    const text = await response.text();
    let json;
    try { json = JSON.parse(text); } catch (_) { throw new Error(`${url.pathname}: JSON olmayan yanıt (HTTP ${response.status}). İlk içerik: ${text.slice(0, 180)}`); }
    if (!response.ok) throw new Error(`${url.pathname}: HTTP ${response.status}: ${describeError(json, 'API hatası')}`);
    return json;
  } finally { clearTimeout(timer); }
}

function assertUuidOnly(data, label) {
  const problems = [];
  if (data.service !== 'Lamanor UUID Skin Network') problems.push(`service yanlış: ${String(data.service)}`);
  if (Number(data.version) < 7) problems.push(`API sürümü eski: ${String(data.version)} (PATCH49 / API v7 gerekli)`);
  if (data.accountRegistrationRequired !== false) problems.push('accountRegistrationRequired false değil');
  if (data.supabaseAuthRequired !== false) problems.push('supabaseAuthRequired false değil');
  if (problems.length) throw new Error(`${label} eski veya yanlış API sürümünü çalıştırıyor: ${problems.join('; ')}`);
  return data;
}

(async () => {
  let primary;
  try {
    const base = endpointFromConfig();
    console.log(`Yeni endpoint kontrol ediliyor: ${base.origin}${base.pathname}`);
    primary = assertUuidOnly(await getHealth(base), 'UUID endpoint');
    console.log(`✓ UUID endpoint PATCH49 uyumlu (API v${primary.version}). Lamanor kayıt/giriş gereksinimi kapalı.`);

    const legacy = new URL(base.toString());
    legacy.pathname = '/api/skin-network';
    console.log(`Uyumluluk endpoint'i kontrol ediliyor: ${legacy.origin}${legacy.pathname}`);
    const alias = assertUuidOnly(await getHealth(legacy), 'Eski URL takma adı');
    if (Number(alias.version) !== Number(primary.version)) throw new Error('Eski URL ve yeni UUID URL farklı API sürümleri döndürüyor.');
    console.log('✓ Eski /api/skin-network yolu da aynı UUID-only API’ye yönleniyor.');

    const flags = primary.features || {};
    const readiness = [
      ['Supabase sunucu bağlantısı', primary.supabaseConfigured === true],
      ['MineSkin imzalama', flags.mineSkinSigningConfigured === true],
      ['Paper Bridge ortak anahtarı', flags.paperBridgeConfigured === true],
      ['Yayın ön kontrolü', flags.publishPreflightAvailable === true],
      ['Başarısız skin tekrar denemesi', flags.retryFailedSkins === true]
    ];
    for (const [label, ready] of readiness) console.log(`${ready ? '✓' : '⚠'} ${label}: ${ready ? 'hazır' : 'Vercel Environment Variables kontrol edilmeli'}`);
    if (readiness.some(([, ready]) => !ready)) {
      console.error('\nAPI doğru hesapsız sürümde; ancak bazı üretim ayarları eksik. Vercel değişkenlerini ekleyip Production redeploy yap.');
      process.exitCode = 2;
      return;
    }
    console.log('\nBAŞARILI: Production API PATCH49 UUID Skin Network için hazır.');
  } catch (error) {
    console.error(`\nBAŞARISIZ: ${error.message || error}`);
    console.error('Bu sonuç eski Vercel dağıtımı, yanlış Root Directory, yanlış domain veya erişim/ağ sorunu anlamına gelebilir. Ayrıntı: docs/PATCH49_SKIN_PUBLISH_SETUP_TR.md');
    process.exitCode = 1;
  }
})();
