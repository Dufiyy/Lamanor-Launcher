#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { decodeOfficialSkinPng, safeSkinFileStem, MAX_SKIN_BYTES } = require('../src/official-skin-upload');
const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

const defaults = require('../src/default-skins.json');
const sample = defaults.find(item => item && item.data);
assert(sample, 'Test için varsayılan skin PNG bulunamadı.');
const decoded = decodeOfficialSkinPng({ name: '../Deneme Skin', model: 'slim', base64: sample.data });
assert.equal(decoded.model, 'slim');
assert.equal(decoded.buffer.readUInt32BE(16), 64);
assert.equal(decoded.buffer.readUInt32BE(20), 64);
assert(!decoded.fileStem.includes('/') && !decoded.fileStem.includes('\\'), 'Dosya adı klasör karakterleri içermemeli.');
assert(!safeSkinFileStem('../../deneme skin').includes('..'), 'Dosya adı art arda nokta segmentleri içermemeli.');
assert(!safeSkinFileStem('../../deneme skin').includes('/'), 'Dosya adı yol ayırıcı içermemeli.');

assert.throws(() => decodeOfficialSkinPng({ name: 'bad', model: 'classic', base64: 'not-a-png' }), /PNG|Base64|geçersiz/i);
assert.throws(() => decodeOfficialSkinPng({ name: 'bad', model: 'classic', base64: Buffer.alloc(MAX_SKIN_BYTES + 1).toString('base64') }), /5 MB/i);

const exportStart = html.indexOf('(function bindOfficialMinecraftSkinExport(){');
const exportEnd = html.indexOf('window.loadInstalledMods=async function(){', exportStart);
assert(exportStart >= 0 && exportEnd > exportStart, 'İsteğe bağlı resmî skin dışa aktarma düğmesi bulunamadı.');
const exportFlow = html.slice(exportStart, exportEnd);
assert(exportFlow.includes('window.lanor.skins.exportOfficialUpload'), 'Resmî skin PNG dışa aktarma işlemi çağrılmıyor.');
assert(!exportFlow.includes('skinNetwork.publish') && !exportFlow.includes('minecraftAccount.login('), 'Resmî dışa aktarma ayrı bir hesap/API akışına bağımlı olmamalı.');
assert(!exportFlow.includes('installLoader') && !exportFlow.includes('selectOrInstallLoaderProfile') && !exportFlow.includes('last_version') && !exportFlow.includes('last_loader'), 'Resmî skin dışa aktarma akışı Minecraft sürüm/yükleyici seçimini değiştirmemeli.');
assert(preload.includes('exportOfficialUpload:') && preload.includes('skins-export-official-upload'), 'Preload resmî PNG dışa aktarma IPC köprüsü eksik.');
assert(main.includes('ipcMain.handle("skins-export-official-upload"') && main.includes('decodeOfficialSkinPng') && main.includes('shell.showItemInFolder'), 'Ana süreç güvenli skin PNG kaydetme/Explorer gösterme IPC işlemi eksik.');
assert(main.includes('ipcMain.handle("open-downloads-folder"'), 'İndirilenler klasörünü açan IPC işlemi eksik.');
assert(main.includes('https://www.minecraft.net/tr-tr/msaprofile/mygames/editskin') && main.includes('OFFICIAL_MINECRAFT_SKIN_EDIT_URL'), 'Resmî Minecraft skin sayfası yönlendirmesi eksik.');
assert(html.includes('Minecraft profil sayfasında Classic/Slim seçip dosyayı yükle'), 'Kullanıcıya resmî profil dosya yükleme yönergesi gösterilmiyor.');
assert(html.includes('id="lamanorOfficialSkinBtn"') && html.includes('Diğer tüm sunucular için resmî skin'), 'İsteğe bağlı resmî skin dışa aktarma seçeneği görünür değil.');

console.log('Official skin export tests passed: PNG validation, safe filename, optional local export IPC and no Microsoft account/loader mutation in the optional official upload flow.');
