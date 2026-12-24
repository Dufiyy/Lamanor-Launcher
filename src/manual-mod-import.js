'use strict';

const fsDefault = require('node:fs');
const path = require('node:path');
const cryptoDefault = require('node:crypto');

function safeJarFileName(value) {
  let name = path.basename(String(value || 'mod.jar'))
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/[. ]+$/g, '');
  if (!name || !/\.jar$/i.test(name)) throw new Error('Yalnızca .jar uzantılı mod dosyaları eklenebilir.');
  return name.slice(0, 180);
}

async function defaultSha1File(filePath, fsImpl = fsDefault, cryptoImpl = cryptoDefault) {
  return new Promise((resolve, reject) => {
    const hash = cryptoImpl.createHash('sha1');
    const stream = fsImpl.createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

async function importManualJars(options = {}) {
  const fsImpl = options.fs || fsDefault;
  const cryptoImpl = options.crypto || cryptoDefault;
  const AdmZip = options.AdmZip || require('adm-zip');
  const sha1File = options.sha1File || ((filePath) => defaultSha1File(filePath, fsImpl, cryptoImpl));
  const modsDir = path.resolve(String(options.modsDir || ''));
  const files = Array.isArray(options.files) ? options.files : [];
  const loader = String(options.loader || '').toLowerCase();
  const inspectJar = typeof options.inspectJar === 'function' ? options.inspectJar : () => ({ loader: 'unknown' });

  if (!modsDir) return { ok: false, error: 'Mod klasörü belirlenemedi.', added: [], duplicates: [], errors: [] };
  if (!['fabric', 'forge', 'neoforge', 'quilt'].includes(loader)) {
    return { ok: false, error: 'Önce Fabric, Forge, NeoForge veya Quilt kurulumunu seçin. Vanilla profiline mod kurulamaz.', added: [], duplicates: [], errors: [] };
  }
  if (!files.length) return { ok: false, error: 'Eklenecek JAR dosyası seçilmedi.', added: [], duplicates: [], errors: [] };
  if (files.length > 50) return { ok: false, error: 'Tek seferde en fazla 50 JAR dosyası ekleyebilirsiniz.', added: [], duplicates: [], errors: [] };

  fsImpl.mkdirSync(modsDir, { recursive: true });
  const modsStat = fsImpl.lstatSync(modsDir);
  if (modsStat.isSymbolicLink() || !modsStat.isDirectory()) throw new Error('Mod hedef klasörü güvenli bir normal klasör değil.');
  const realModsDir = fsImpl.realpathSync(modsDir);
  const totalBytes = files.reduce((sum, file) => sum + Math.max(0, Number(file && file.size) || 0), 0);
  if (totalBytes > 1024 * 1024 * 1024) return { ok: false, error: 'Toplam seçilen dosya boyutu 1 GB sınırını aşıyor.', added: [], duplicates: [], errors: [] };

  const errors = [];
  const added = [];
  const duplicates = [];
  const knownHashes = new Set();
  for (const existingName of fsImpl.readdirSync(realModsDir)) {
    if (!/\.jar(?:\.disabled)?$/i.test(existingName)) continue;
    const existingPath = path.join(realModsDir, existingName);
    try {
      const stat = fsImpl.lstatSync(existingPath);
      if (stat.isFile() && !stat.isSymbolicLink() && stat.size > 0 && stat.size <= 250 * 1024 * 1024) {
        knownHashes.add(await sha1File(existingPath));
      }
    } catch (_) {}
  }

  for (const item of files) {
    const displayName = String(item && item.name || 'mod.jar').slice(0, 180);
    let temporaryPath = '';
    try {
      const sourcePath = String(item && item.path || '');
      if (!sourcePath || !path.isAbsolute(sourcePath)) throw new Error('Dosya seçiciden güvenilir bir yerel dosya yolu alınamadı.');
      const sourceStat = fsImpl.lstatSync(sourcePath);
      if (sourceStat.isSymbolicLink() || !sourceStat.isFile()) throw new Error('Seçilen öğe normal bir dosya değil.');
      if (sourceStat.size < 4 || sourceStat.size > 250 * 1024 * 1024) throw new Error('Dosya boyutu 4 bayt ile 250 MB arasında olmalı.');
      const safeName = safeJarFileName(item && item.name || path.basename(sourcePath));
      const handle = fsImpl.openSync(sourcePath, 'r');
      const signature = Buffer.alloc(4);
      try { fsImpl.readSync(handle, signature, 0, 4, 0); } finally { fsImpl.closeSync(handle); }
      if (signature[0] !== 0x50 || signature[1] !== 0x4b) throw new Error('Dosya JAR/ZIP arşivi imzası taşımıyor.');

      const archive = new AdmZip(sourcePath);
      const entries = archive.getEntries();
      if (!Array.isArray(entries) || !entries.length) throw new Error('JAR arşivi boş veya okunamıyor.');
      const metadata = inspectJar(sourcePath) || {};
      const jarLoader = String(metadata.loader || 'unknown').toLowerCase();
      if (jarLoader !== 'unknown' && jarLoader !== loader && !(loader === 'quilt' && jarLoader === 'fabric')) {
        throw new Error(`Bu dosya ${jarLoader} için hazırlanmış; seçili profil ${loader}.`);
      }

      const sha1 = await sha1File(sourcePath);
      if (knownHashes.has(sha1)) {
        duplicates.push(safeName);
        continue;
      }

      const ext = path.extname(safeName);
      const base = path.basename(safeName, ext);
      let destination = path.join(realModsDir, safeName);
      let suffix = 2;
      while (fsImpl.existsSync(destination)) destination = path.join(realModsDir, `${base}-${suffix++}${ext}`);
      const relative = path.relative(realModsDir, destination);
      if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || path.dirname(destination) !== realModsDir) {
        throw new Error('Hedef dosya yolu profil mod klasörünün dışına çıkıyor.');
      }

      temporaryPath = path.join(realModsDir, `.lamanor-import-${process.pid || 'app'}-${Date.now()}-${cryptoImpl.randomBytes(4).toString('hex')}.part`);
      fsImpl.copyFileSync(sourcePath, temporaryPath, fsImpl.constants.COPYFILE_EXCL);
      const copiedStat = fsImpl.lstatSync(temporaryPath);
      if (!copiedStat.isFile() || copiedStat.size !== sourceStat.size) throw new Error('Kopyalanan modun boyutu kaynak dosyayla eşleşmiyor.');
      const copiedHash = await sha1File(temporaryPath);
      if (copiedHash !== sha1) throw new Error('Kopyalanan modun SHA-1 doğrulaması başarısız.');
      fsImpl.renameSync(temporaryPath, destination);
      temporaryPath = '';
      knownHashes.add(sha1);
      added.push({ file: path.basename(destination), name: String(metadata.name || base).slice(0, 100), bytes: sourceStat.size, sha1 });
    } catch (error) {
      errors.push({ name: displayName, error: String(error && error.message || error).slice(0, 300) });
    } finally {
      if (temporaryPath) { try { fsImpl.unlinkSync(temporaryPath); } catch (_) {} }
    }
  }

  return {
    ok: added.length > 0 || (duplicates.length > 0 && errors.length === 0),
    added,
    duplicates,
    errors,
    message: `${added.length} mod eklendi, ${duplicates.length} yinelenen dosya atlandı, ${errors.length} dosyada hata oluştu.`
  };
}

module.exports = { safeJarFileName, importManualJars };
