'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SAFE_VERSION_ID = /^[A-Za-z0-9_.-]{1,64}$/;

function atomicWriteLoaderProfile(versionsDir, gameVersion, versionId, profileBuffer, loaderName, replaceFile = fs.renameSync) {
  const label = String(loaderName || 'Loader');
  const baseVersion = String(gameVersion || '');
  const id = String(versionId || '');
  if (!SAFE_VERSION_ID.test(baseVersion) || !SAFE_VERSION_ID.test(id)) {
    throw new Error(`${label} profil sürüm kimliği geçersiz.`);
  }
  const buffer = Buffer.isBuffer(profileBuffer) ? profileBuffer : Buffer.from(profileBuffer || '');
  const parsed = JSON.parse(buffer.toString('utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`${label} profil JSON'u geçersiz.`);
  if (!SAFE_VERSION_ID.test(String(parsed.id || '')) || String(parsed.id) !== id) throw new Error(`${label} profil kimliği klasör adıyla eşleşmiyor.`);
  if (String(parsed.inheritsFrom || '') !== baseVersion) throw new Error(`${label} profilinin inheritsFrom alanı beklenen Minecraft ${baseVersion} sürümü değil.`);

  const dir = path.join(path.resolve(versionsDir), id);
  fs.mkdirSync(dir, { recursive: true });
  const finalPath = path.join(dir, `${id}.json`);
  const tempPath = `${finalPath}.${process.pid}.${Date.now()}.part`;
  try {
    fs.writeFileSync(tempPath, buffer, { flag: 'wx' });
    const check = JSON.parse(fs.readFileSync(tempPath, 'utf8'));
    if (check.id !== id || check.inheritsFrom !== baseVersion) throw new Error(`${label} profilinin geçici yazma doğrulaması başarısız.`);
    replaceFile(tempPath, finalPath);
    return finalPath;
  } catch (error) {
    try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch (_) {}
    throw error;
  }
}

function findInstalledLoaderProfile(versionsDir, gameVersion, loaderName) {
  const loader = String(loaderName || '').toLowerCase();
  if (!['forge', 'neoforge'].includes(loader)) throw new Error('Loader türü forge veya neoforge olmalı.');
  const matcher = loader === 'neoforge' ? /(?:^|[-_])neoforge(?:[-_]|$)/i : /(?:^|[-_])forge(?:[-_]|$)/i;
  const matches = [];
  let dirs = [];
  try {
    dirs = fs.readdirSync(path.resolve(versionsDir), { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name);
  } catch (_) {}
  for (const id of dirs) {
    if (!SAFE_VERSION_ID.test(id) || !matcher.test(id)) continue;
    const jsonPath = path.join(path.resolve(versionsDir), id, `${id}.json`);
    try {
      const profile = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
      if (profile && profile.id === id && String(profile.inheritsFrom || '') === String(gameVersion)) matches.push(id);
    } catch (_) {}
  }
  return matches.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0] || '';
}

function validateInstallerJar(buffer, label = 'Loader') {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4 || buffer.length > 200 * 1024 * 1024) {
    throw new Error(`${label} installer JAR boyutu geçersiz (en fazla 200 MB).`);
  }
  // JAR is a ZIP archive. This lightweight signature check rejects HTML error
  // pages/empty responses before the bytes are handed to Java's installer.
  if (!(buffer[0] === 0x50 && buffer[1] === 0x4b && [0x03, 0x05, 0x07].includes(buffer[2]))) {
    throw new Error(`${label} installer indirmesi JAR/ZIP imzasıyla başlamıyor; sunucu yanıtı reddedildi.`);
  }
  return true;
}

module.exports = { atomicWriteLoaderProfile, findInstalledLoaderProfile, validateInstallerJar };
