'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SHARED_DIRECTORIES = Object.freeze([
  'saves',
  'screenshots',
  'resourcepacks',
  'shaderpacks',
  'server-resource-packs',
  'crash-reports',
  'logs'
]);

function normalizeLoader(loader, versionId = '') {
  const raw = String(loader || '').trim().toLowerCase();
  if (['fabric', 'forge', 'neoforge', 'quilt'].includes(raw)) return raw;
  const id = String(versionId || '').toLowerCase();
  if (id.includes('neoforge')) return 'neoforge';
  if (id.includes('fabric')) return 'fabric';
  if (id.includes('quilt')) return 'quilt';
  if (id.includes('forge')) return 'forge';
  return 'vanilla';
}

function safeSegment(value, label) {
  const raw = String(value || '').trim();
  if (!raw || raw.length > 128 || raw === '.' || raw === '..' || /[\\/\0]/.test(raw)) {
    throw new Error(`${label} geçersiz.`);
  }
  const safe = raw.replace(/[^A-Za-z0-9_.+-]/g, '-').replace(/^[.]+|[.]+$/g, '');
  if (!safe || safe === '.' || safe === '..') throw new Error(`${label} güvenli bir klasör adına dönüştürülemedi.`);
  return safe;
}

function buildProfileId(versionId, loader) {
  const version = safeSegment(versionId, 'Minecraft sürüm kimliği');
  const normalizedLoader = normalizeLoader(loader, versionId);
  return `${version}__${normalizedLoader}`;
}

function getProfilePaths(mcRoot, versionId, loader) {
  const root = path.resolve(String(mcRoot || '.'));
  const profileId = buildProfileId(versionId, loader);
  const instancesRoot = path.resolve(root, 'instances');
  const instanceDir = path.resolve(instancesRoot, profileId);
  const relative = path.relative(instancesRoot, instanceDir);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error('Minecraft profili izin verilen klasörün dışına çıkıyor.');
  }
  return {
    profileId,
    loader: normalizeLoader(loader, versionId),
    instancesRoot,
    instanceDir,
    modsDir: path.join(instanceDir, 'mods'),
    configDir: path.join(instanceDir, 'config')
  };
}

function copyFileIfMissing(source, destination, fileSystem = fs) {
  if (!fileSystem.existsSync(source) || fileSystem.existsSync(destination)) return false;
  fileSystem.mkdirSync(path.dirname(destination), { recursive: true });
  fileSystem.copyFileSync(source, destination);
  return true;
}

function copyDirectoryContents(source, destination, fileSystem = fs) {
  if (!fileSystem.existsSync(source)) return 0;
  fileSystem.mkdirSync(destination, { recursive: true });
  let copied = 0;
  for (const entry of fileSystem.readdirSync(source, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    if (entry.isDirectory()) copied += copyDirectoryContents(from, to, fileSystem);
    else if (entry.isFile() && !fileSystem.existsSync(to)) {
      fileSystem.copyFileSync(from, to);
      copied++;
    }
  }
  return copied;
}

function mergeExistingProfileDirectory(source, destination, fileSystem = fs) {
  if (!fileSystem.existsSync(source)) return;
  fileSystem.mkdirSync(destination, { recursive: true });
  for (const entry of fileSystem.readdirSync(source, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const from = path.join(source, entry.name);
    let to = path.join(destination, entry.name);
    if (fileSystem.existsSync(to)) {
      const ext = path.extname(entry.name);
      const base = path.basename(entry.name, ext);
      let suffix = 1;
      do {
        to = path.join(destination, `${base}.lamanor-migrated-${suffix++}${ext}`);
      } while (fileSystem.existsSync(to));
    }
    if (entry.isDirectory()) {
      mergeExistingProfileDirectory(from, to, fileSystem);
      fileSystem.rmSync(from, { recursive: true, force: true });
    } else if (entry.isFile()) {
      fileSystem.renameSync(from, to);
    }
  }
  fileSystem.rmSync(source, { recursive: true, force: true });
}

function ensureSharedDirectoryLink(mcRoot, instanceDir, directoryName, fileSystem = fs, platform = process.platform) {
  const sharedPath = path.resolve(mcRoot, directoryName);
  const profilePath = path.join(instanceDir, directoryName);
  fileSystem.mkdirSync(sharedPath, { recursive: true });

  if (fileSystem.existsSync(profilePath)) {
    let stat;
    try { stat = fileSystem.lstatSync(profilePath); } catch (_) { stat = null; }
    if (stat && stat.isSymbolicLink()) {
      let actual;
      try { actual = fileSystem.realpathSync(profilePath); } catch (_) { actual = ''; }
      const expected = fileSystem.realpathSync(sharedPath);
      if (path.resolve(actual) !== path.resolve(expected)) {
        throw new Error(`${directoryName} bağlantısı beklenmeyen bir hedefe işaret ediyor; veri güvenliği için işlem durduruldu.`);
      }
      return { linked: true, existing: true };
    }
    if (stat && stat.isDirectory()) mergeExistingProfileDirectory(profilePath, sharedPath, fileSystem);
    else throw new Error(`${directoryName} profil yolu bir klasör değil; üzerine yazılmadı.`);
  }

  const linkType = platform === 'win32' ? 'junction' : 'dir';
  fileSystem.symlinkSync(sharedPath, profilePath, linkType);
  return { linked: true, existing: false };
}


function ensureOwnedDirectory(rootDirectory, targetDirectory, fileSystem = fs) {
  const root = path.resolve(rootDirectory);
  const target = path.resolve(targetDirectory);
  const relative = path.relative(root, target);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error('Minecraft profil klasörü izin verilen instance kökünün dışına çıkıyor.');
  }
  fileSystem.mkdirSync(root, { recursive: true });
  const rootStat = fileSystem.lstatSync(root);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw new Error('Minecraft instance kökü güvenli bir gerçek klasör değil.');
  fileSystem.mkdirSync(target, { recursive: true });
  const targetStat = fileSystem.lstatSync(target);
  if (targetStat.isSymbolicLink() || !targetStat.isDirectory()) throw new Error('Profil mods/config klasörü bağlantı veya normal klasör değil; dış konuma yazma engellendi.');
  const realRoot = fileSystem.realpathSync(root);
  const realTarget = fileSystem.realpathSync(target);
  const realRelative = path.relative(realRoot, realTarget);
  if (!realRelative || realRelative === '..' || realRelative.startsWith(`..${path.sep}`) || path.isAbsolute(realRelative)) {
    throw new Error('Minecraft profil klasörü gerçek dosya sisteminde instance kökünün dışına çıkıyor.');
  }
  return realTarget;
}

function ensureProfileLayout(options = {}) {
  const fileSystem = options.fs || fs;
  const platform = options.platform || process.platform;
  const mcRoot = path.resolve(String(options.mcRoot || '.'));
  const dataRoot = path.resolve(String(options.dataRoot || path.join(mcRoot, 'lamanor-data')));
  const versionId = String(options.versionId || '').trim();
  const paths = getProfilePaths(mcRoot, versionId, options.loader);

  fileSystem.mkdirSync(paths.instancesRoot, { recursive: true });
  ensureOwnedDirectory(paths.instancesRoot, paths.instanceDir, fileSystem);
  ensureOwnedDirectory(paths.instanceDir, paths.modsDir, fileSystem);
  ensureOwnedDirectory(paths.instanceDir, paths.configDir, fileSystem);

  const migrationPath = path.join(dataRoot, 'instance-migration-v1.json');
  let migration = {};
  try {
    const parsed = JSON.parse(fileSystem.readFileSync(migrationPath, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) migration = parsed;
  } catch (_) {}

  let copiedLegacyMods = 0;
  let copiedLegacyConfig = 0;
  if (!migration.legacyCopiedTo) {
    const legacyModsDir = path.join(mcRoot, 'mods');
    const legacyConfigDir = path.join(mcRoot, 'config');
    copiedLegacyMods = copyDirectoryContents(legacyModsDir, paths.modsDir, fileSystem);
    copiedLegacyConfig = copyDirectoryContents(legacyConfigDir, paths.configDir, fileSystem);
    migration = {
      schemaVersion: 1,
      legacyCopiedTo: paths.profileId,
      copiedLegacyMods,
      copiedLegacyConfig,
      migratedAt: new Date().toISOString()
    };
    fileSystem.mkdirSync(dataRoot, { recursive: true });
    const temporary = `${migrationPath}.${process.pid || 'test'}.tmp`;
    fileSystem.writeFileSync(temporary, JSON.stringify(migration, null, 2), 'utf8');
    fileSystem.renameSync(temporary, migrationPath);
  }

  const sharedLinks = {};
  for (const directoryName of SHARED_DIRECTORIES) {
    sharedLinks[directoryName] = ensureSharedDirectoryLink(mcRoot, paths.instanceDir, directoryName, fileSystem, platform);
  }

  // Keep user-wide Minecraft options visible to every isolated profile. They are
  // copied, not symlinked, so Windows permissions and profile-specific options
  // remain predictable. The launcher updates the selected instance's options.txt.
  copyFileIfMissing(path.join(mcRoot, 'options.txt'), path.join(paths.instanceDir, 'options.txt'), fileSystem);
  copyFileIfMissing(path.join(mcRoot, 'servers.dat'), path.join(paths.instanceDir, 'servers.dat'), fileSystem);
  copyFileIfMissing(path.join(mcRoot, 'servers.dat_old'), path.join(paths.instanceDir, 'servers.dat_old'), fileSystem);

  const metadataPath = path.join(paths.instanceDir, 'instance.json');
  if (!fileSystem.existsSync(metadataPath)) {
    fileSystem.writeFileSync(metadataPath, JSON.stringify({
      schemaVersion: 1,
      profileId: paths.profileId,
      versionId,
      loader: paths.loader,
      createdAt: new Date().toISOString()
    }, null, 2), 'utf8');
  }

  return { ...paths, sharedLinks, copiedLegacyMods, copiedLegacyConfig, migratedLegacy: migration.legacyCopiedTo === paths.profileId };
}

module.exports = {
  SHARED_DIRECTORIES,
  normalizeLoader,
  buildProfileId,
  getProfilePaths,
  ensureOwnedDirectory,
  ensureProfileLayout
};
