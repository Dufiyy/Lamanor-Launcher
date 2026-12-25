#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const bridge = fs.readFileSync(path.join(root, 'src/ui-bridge.js'), 'utf8');

const shaderStart = html.indexOf('async function ensureShaderRuntimeForProfile(');
const shaderEnd = html.indexOf('\nfunction msStart(', shaderStart);
assert(shaderStart >= 0 && shaderEnd > shaderStart, 'Shader profil hazırlama akışı bulunamadı.');
const shaderFlow = html.slice(shaderStart, shaderEnd);
assert(shaderFlow.includes('selectOrInstallLoaderProfile(gameVersion,plan.loader,taskId') && shaderFlow.includes('{select:false}'), 'Shader için yardımcı loader profili seçimi kapalı değil.');
assert(shaderFlow.includes('profileVersionId=String(helperProfile.vid||"")'), 'Shader motoru yardımcı profil kimliğini doğrudan kullanmıyor.');
assert(!shaderFlow.includes('window.selectInstalledProfile('), 'Shader profil hazırlama, mevcut aktif profili zorla değiştirmemeli.');

const helperStart = html.indexOf('async function selectOrInstallLoaderProfile(');
const helperEnd = html.indexOf('\nasync function ensureShaderRuntimeForProfile(', helperStart);
assert(helperStart >= 0 && helperEnd > helperStart, 'Loader profil seçme/kurma yardımcısı bulunamadı.');
const helper = html.slice(helperStart, helperEnd);
assert(helper.includes('var shouldSelect=!(options&&options.select===false)'), 'Loader yardımcı profili seçimsiz hazırlama modu yok.');
assert(helper.includes('shouldSelect?undefined:{select:false}'), 'Seçimsiz kip ana süreç kurulumuna aktarılmıyor.');

const installStart = bridge.indexOf('window.installModLoaderForVersion = function (gameVersion, loader, taskId, options)');
const installEnd = bridge.indexOf('\n  };', installStart);
assert(installStart >= 0 && installEnd > installStart, 'Loader kurulum fonksiyonunun seçimsiz modu bulunamadı.');
const installer = bridge.slice(installStart, installEnd);
assert(installer.includes('var selectAfterInstall = !(options && options.select === false)'), 'Ana süreç loader kurulumu select=false seçeneğini tanımıyor.');
assert(installer.includes('ST.settings.last_version = selectAfterInstall ? newVid : previousVersionId'), 'Seçimsiz kurulum last_version değerini korumuyor.');
assert(installer.includes('ST.settings.last_loader = selectAfterInstall ? loaderLabel : previousLoader'), 'Seçimsiz kurulum last_loader değerini korumuyor.');
assert(installer.includes('var activeTarget = selectAfterInstall'), 'Seçimsiz kurulum önceki profili tekrar aktif etmiyor.');

const skinStart = html.indexOf('window.applySkinToMinecraft=async function(index){');
const skinEnd = html.indexOf('\nwindow.loadInstalledMods=async function(){', skinStart);
assert(skinStart >= 0 && skinEnd > skinStart, 'Görünüm uygulama fonksiyonu bulunamadı.');
const skinFlow = html.slice(skinStart, skinEnd);
assert(!skinFlow.includes('installModLoaderForVersion') && !skinFlow.includes('selectOrInstallLoaderProfile'), 'Skin uygulaması loader kurulum/seçim fonksiyonuna bağlanmış.');

console.log('Profile selection isolation tests passed: shader helper profiles install without changing last_version/last_loader, and skin apply never invokes a loader installer.');
