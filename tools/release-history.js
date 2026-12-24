'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { isValidSemVer } = require('../src/semver');

const DEFAULT_POLICY_PATH = path.join(__dirname, 'release-history-policy.json');

function validateReleaseHistoryPolicy(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Release history policy geçerli bir JSON nesnesi değil.');
  }
  if (value.schemaVersion !== 1) {
    throw new Error('Release history policy schemaVersion 1 olmalıdır.');
  }

  const baselineVersion = String(value.baselineVersion || '').trim();
  if (!isValidSemVer(baselineVersion) || baselineVersion.includes('+')) {
    throw new Error(`Release history baselineVersion geçersiz: ${baselineVersion || '(boş)'}`);
  }

  if (!Array.isArray(value.ignoredLegacyVersions)) {
    throw new Error('ignoredLegacyVersions bir dizi olmalıdır.');
  }

  const ignoredLegacyVersions = [...new Set(value.ignoredLegacyVersions.map(item => String(item || '').trim()))];
  for (const version of ignoredLegacyVersions) {
    if (!isValidSemVer(version) || version.includes('+')) {
      throw new Error(`ignoredLegacyVersions içinde geçersiz SemVer var: ${version || '(boş)'}`);
    }
  }

  return Object.freeze({
    schemaVersion: 1,
    baselineVersion,
    ignoredLegacyVersions: Object.freeze(ignoredLegacyVersions),
    reason: String(value.reason || '').slice(0, 1000)
  });
}

function loadReleaseHistoryPolicy(filePath = DEFAULT_POLICY_PATH) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new Error(`Release history policy okunamadı (${filePath}): ${error.message}`);
  }
  return validateReleaseHistoryPolicy(parsed);
}

function normalizeReleaseTagVersion(tag) {
  return String(tag || '').trim().replace(/^v/i, '');
}

function isIgnoredLegacyVersion(tagOrVersion, policy) {
  const normalized = normalizeReleaseTagVersion(tagOrVersion);
  const validated = policy && policy.baselineVersion
    ? validateReleaseHistoryPolicy(policy)
    : loadReleaseHistoryPolicy();
  return validated.ignoredLegacyVersions.includes(normalized);
}

function createBaselineManifest(channel, policy, resetFrom = null, resetAt = new Date().toISOString()) {
  const validated = policy && policy.baselineVersion
    ? validateReleaseHistoryPolicy(policy)
    : loadReleaseHistoryPolicy();
  const normalizedChannel = String(channel || '').trim().toLowerCase();
  if (!['stable', 'beta'].includes(normalizedChannel)) {
    throw new Error(`Geçersiz güncelleme kanalı: ${channel}`);
  }
  const sourceVersion = resetFrom && String(resetFrom.version || '').trim();
  return {
    schemaVersion: 2,
    product: 'Lamanor Launcher',
    channel: normalizedChannel,
    channelState: 'baseline',
    version: validated.baselineVersion,
    baselineVersion: validated.baselineVersion,
    mandatory: false,
    resetAt,
    resetFrom: sourceVersion || null,
    resetReason: validated.reason || 'Onaylanmış yeni SemVer yayın çizgisi.'
  };
}

module.exports = {
  DEFAULT_POLICY_PATH,
  validateReleaseHistoryPolicy,
  loadReleaseHistoryPolicy,
  normalizeReleaseTagVersion,
  isIgnoredLegacyVersion,
  createBaselineManifest
};
