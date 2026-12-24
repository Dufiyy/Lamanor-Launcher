#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const repoRoot = path.resolve(__dirname, '..');
const siteRoot = path.join(repoRoot, 'vercel-skin-catalog');
const catalogFile = path.join(siteRoot, 'skins', 'catalog.json');
const rawDir = path.join(siteRoot, 'skins', 'raw');
const thumbDir = path.join(siteRoot, 'skins', 'thumb');

function fail(message) { console.error(`[SKIN-CATALOG] Hata: ${message}`); process.exit(1); }
function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith('--')) continue;
    const name = key.slice(2);
    const value = argv[i + 1];
    if (!value || value.startsWith('--')) fail(`${key} için değer gerekli.`);
    out[name] = value;
    i++;
  }
  return out;
}
function safeText(value, max, fallback = '') {
  return String(value || fallback).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
}
function validatePng(buffer, filePath) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (buffer.length < 33 || buffer.length > 512 * 1024 || !buffer.subarray(0, 8).equals(signature)) {
    fail('Dosya gerçek PNG değil veya 512 KB sınırını aşıyor.');
  }
  if (buffer.toString('ascii', 12, 16) !== 'IHDR') fail('PNG IHDR başlığı geçersiz.');
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (width !== 64 || height !== 64) fail(`Minecraft skin PNG 64×64 olmalı. Gelen: ${width}×${height} (${filePath})`);
}
function validateThumb(buffer, filePath) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (buffer.length < 33 || buffer.length > 1024 * 1024 || !buffer.subarray(0, 8).equals(signature) || buffer.toString('ascii', 12, 16) !== 'IHDR') {
    fail(`Önizleme PNG değil veya 1 MB sınırını aşıyor: ${filePath}`);
  }
  const width = buffer.readUInt32BE(16), height = buffer.readUInt32BE(20);
  if (width < 16 || height < 16 || width > 1024 || height > 1024) fail(`Önizleme 16–1024 piksel aralığında olmalı: ${filePath}`);
}
function safeWrite(filePath, buffer) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temp = `${filePath}.${process.pid}.${Date.now()}.part`;
  try {
    fs.writeFileSync(temp, buffer, { flag: 'wx' });
    fs.renameSync(temp, filePath);
  } catch (error) {
    try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch (_) {}
    throw error;
  }
}

const args = parseArgs(process.argv.slice(2));
for (const required of ['id', 'name', 'file', 'model', 'category', 'author', 'license']) {
  if (!args[required]) fail(`--${required} zorunludur.`);
}
const id = String(args.id).toLowerCase();
if (!/^[a-z0-9][a-z0-9_-]{2,63}$/.test(id)) fail('--id 3–64 karakter küçük harf/rakam/tire/alt çizgi olmalı.');
if (!['classic', 'slim'].includes(args.model)) fail('--model classic veya slim olmalı.');
const category = String(args.category).toLowerCase();
if (!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(category)) fail('--category güvenli kısa kimlik olmalı.');
const downloads = args.downloads == null ? 0 : Number(args.downloads);
if (!Number.isSafeInteger(downloads) || downloads < 0 || downloads > 1_000_000_000) fail('--downloads 0 ile 1.000.000.000 arasında tam sayı olmalı.');
const sourceUrl = String(args.source || '').trim();
if (sourceUrl) {
  try { if (new URL(sourceUrl).protocol !== 'https:') fail('--source HTTPS adresi olmalı.'); }
  catch (_) { fail('--source geçerli HTTPS adresi olmalı.'); }
}

const sourceFile = path.resolve(args.file);
if (!fs.existsSync(sourceFile) || !fs.statSync(sourceFile).isFile()) fail('Kaynak PNG dosyası bulunamadı.');
const png = fs.readFileSync(sourceFile);
validatePng(png, sourceFile);

let catalog;
try { catalog = JSON.parse(fs.readFileSync(catalogFile, 'utf8')); }
catch (error) { fail(`catalog.json okunamadı: ${error.message}`); }
if (!catalog || catalog.schemaVersion !== 1 || !Array.isArray(catalog.skins) || !Array.isArray(catalog.categories)) fail('catalog.json şeması geçersiz.');
if (catalog.skins.some(item => String(item.id).toLowerCase() === id)) fail(`Bu ID zaten kullanılıyor: ${id}. Güncellenen skin için yeni ID seçin.`);

const rawFile = path.join(rawDir, `${id}.png`);
const thumbFile = path.join(thumbDir, `${id}.png`);
if (fs.existsSync(rawFile) || fs.existsSync(thumbFile)) fail(`Dosya adı zaten mevcut: ${id}.png`);
const sha256 = crypto.createHash('sha256').update(png).digest('hex');
let thumb = png;
if (args.thumb) {
  const thumbSource = path.resolve(args.thumb);
  if (!fs.existsSync(thumbSource) || !fs.statSync(thumbSource).isFile()) fail(`Önizleme dosyası bulunamadı: ${thumbSource}`);
  thumb = fs.readFileSync(thumbSource);
  validateThumb(thumb, thumbSource);
}
const entry = {
  id,
  name: safeText(args.name, 80, id),
  author: safeText(args.author, 64, 'Lamanor topluluğu'),
  category,
  model: args.model,
  width: 64,
  height: 64,
  sha256,
  downloads,
  featured: args.featured === 'true',
  createdAt: new Date().toISOString(),
  license: safeText(args.license, 80),
  sourceUrl
};

try {
  // The thumb starts as the texture. Replace it with a dedicated preview image
  // later if you have a rendered character thumbnail.
  safeWrite(rawFile, png);
  safeWrite(thumbFile, thumb);
  if (!catalog.categories.some(item => item.id === category)) {
    catalog.categories.push({ id: category, label: safeText(args.categoryLabel, 48, category) });
  }
  catalog.skins.push(entry);
  catalog.revision = new Date().toISOString();
  catalog.generatedAt = catalog.revision;
  safeWrite(catalogFile, Buffer.from(`${JSON.stringify(catalog, null, 2)}\n`, 'utf8'));
  console.log('[SKIN-CATALOG] Görünüm kataloğa eklendi.');
  console.log(`ID: ${id}`);
  console.log(`SHA-256: ${sha256}`);
  if (args.thumb) console.log('Özel önizleme PNG kullanıldı.');
  else console.log('Önizleme olarak ham skin PNG kopyalandı; daha sonra render edilmiş bir PNG ile değiştirebilirsin.');
  console.log(`Raw: vercel-skin-catalog/skins/raw/${id}.png`);
  console.log(`Thumb: vercel-skin-catalog/skins/thumb/${id}.png`);
  console.log('Şimdi bu üç dosyayı GitHub main dalına gönderin; Vercel otomatik dağıtım yapacaktır.');
} catch (error) {
  for (const file of [rawFile, thumbFile]) { try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch (_) {} }
  fail(error.message);
}
