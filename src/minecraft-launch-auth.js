'use strict';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const CLIENT_ID_RE = UUID_RE;
const YGGDRASIL_ROOTS = Object.freeze({
  'ely.by': 'https://authserver.ely.by/api/authlib-injector',
  littleskin: 'https://littleskin.cn/api/yggdrasil'
});

function normalizeUuid(value) {
  const compact = String(value || '').replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(compact)) return '';
  return `${compact.slice(0, 8)}-${compact.slice(8, 12)}-${compact.slice(12, 16)}-${compact.slice(16, 20)}-${compact.slice(20)}`;
}

function resolveYggdrasilLaunchIdentity(session) {
  if (!session || typeof session !== 'object' || Array.isArray(session) || session.authMode !== 'yggdrasil') {
    throw new Error('Yggdrasil oyun oturumu beklenen nesne biçiminde değil.');
  }
  const profile = session.profile && typeof session.profile === 'object' ? session.profile : null;
  const username = String(profile?.name || '').trim();
  const uuid = normalizeUuid(profile?.id);
  const accessToken = String(session.accessToken || '');
  const providerId = String(session.providerId || '');
  const apiRoot = String(session.apiRoot || '').replace(/\/+$/, '');
  if (!USERNAME_RE.test(username)) throw new Error('Alternatif hesabın Minecraft oyuncu adı geçersiz.');
  if (!uuid) throw new Error('Alternatif hesabın UUID değeri geçersiz.');
  if (!accessToken || accessToken.length > 4096 || /[\r\n\0]/.test(accessToken)) throw new Error('Alternatif hesabın oyun erişim jetonu eksik veya geçersiz.');
  if (!YGGDRASIL_ROOTS[providerId] || YGGDRASIL_ROOTS[providerId] !== apiRoot) throw new Error('Alternatif hesap sağlayıcısı oyun başlatma için doğrulanamadı.');
  return Object.freeze({ username, uuid, accessToken, userType: 'mojang', xuid: '0', clientId: '0', authMode: 'yggdrasil', providerId, apiRoot });
}

function resolveOnlineLaunchIdentity(session) {
  if (session == null) return null;
  if (session && session.authMode === 'yggdrasil') return resolveYggdrasilLaunchIdentity(session);
  if (!session || typeof session !== 'object' || Array.isArray(session)) throw new Error('Microsoft oyun oturumu beklenen nesne biçiminde değil.');
  const profile = session.profile && typeof session.profile === 'object' ? session.profile : null;
  const username = String(profile?.name || '').trim();
  const uuid = normalizeUuid(profile?.id);
  const accessToken = String(session.accessToken || '');
  const clientId = String(session.clientId || '');
  if (!USERNAME_RE.test(username)) throw new Error('Microsoft hesabının Minecraft oyuncu adı geçersiz.');
  if (!uuid) throw new Error('Microsoft hesabının Minecraft UUID değeri geçersiz.');
  if (!accessToken || accessToken.length > 16384 || /[\r\n\0]/.test(accessToken)) throw new Error('Microsoft hesabının oyun erişim jetonu eksik veya geçersiz.');
  if (!CLIENT_ID_RE.test(clientId)) throw new Error('Microsoft Client ID oyun oturumuna aktarılmadı.');
  const rawXuid = String(session.xuid || '');
  const xuid = /^\d{1,20}$/.test(rawXuid) ? rawXuid : '0';
  return Object.freeze({ username, uuid, accessToken, userType: 'msa', xuid, clientId, authMode: 'microsoft' });
}

module.exports = { normalizeUuid, resolveOnlineLaunchIdentity, resolveYggdrasilLaunchIdentity, YGGDRASIL_ROOTS };
