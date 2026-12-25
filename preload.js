/**
 * Lamanor Launcher - Preload Script
 * Main process ile renderer arasında güvenli köprü (contextBridge).
 * Renderer doğrudan Node.js'e erişemez, sadece burada tanımlanan API'leri kullanır.
 */
const { contextBridge, ipcRenderer, webUtils } = require("electron");
// Electron sandbox preload only supports require("electron"); app version is
// passed through BrowserWindow.webPreferences.additionalArguments.
const versionArg = Array.isArray(process.argv)
  ? process.argv.find((arg) => String(arg).startsWith("--lamanor-version="))
  : "";
const APP_VERSION = versionArg ? String(versionArg).slice("--lamanor-version=".length) : "Bilinmiyor";
const eventSubscriptions = new Map();

contextBridge.exposeInMainWorld("lanor", {
  // ── Pencere kontrolü ──────────────────────────────────────────────
  win: {
    minimize: () => ipcRenderer.invoke("window-minimize"),
    maximize: () => ipcRenderer.invoke("window-maximize"),
    close:    () => ipcRenderer.invoke("window-close"),
    restore:  () => ipcRenderer.invoke("window-restore"),
    getState: () => ipcRenderer.invoke("window-get-state"),
  },

  // ── Java ──────────────────────────────────────────────────────────
  java: {
    find:         ()         => ipcRenderer.invoke("find-java"),
    listRuntimes: ()         => ipcRenderer.invoke("list-java-runtimes"),
    ensure:       (major)    => ipcRenderer.invoke("ensure-java", major),
  },

  // ── Sürümler ──────────────────────────────────────────────────────
  versions: {
    getInstalled: ()           => ipcRenderer.invoke("get-installed-versions"),
    loadManifest: (offline)    => ipcRenderer.invoke("load-manifest", offline),
    install:      (vid, taskId) => ipcRenderer.invoke("install-version", vid, taskId),
    installLoader: (gv, loader, taskId) => ipcRenderer.invoke("install-loader", gv, loader, taskId),
    launch:       (payload)    => ipcRenderer.invoke("launch-minecraft", payload),
  },

  // ── Modrinth ──────────────────────────────────────────────────────
  modrinth: {
    shaderRuntimePlan: (loader) => ipcRenderer.invoke("modrinth-shader-runtime-plan", loader),
    search:      (query, version, loader, limit, offset, projectType, category, sort) =>
      ipcRenderer.invoke("modrinth-search", query, version, loader, limit, offset, projectType, category, sort),
    getVersions: (projectId, gameVersion, loader) =>
      ipcRenderer.invoke("modrinth-get-versions", projectId, gameVersion, loader),
    download:    (versionId, profileVersionId, profileLoader) => ipcRenderer.invoke("modrinth-download", versionId, profileVersionId, profileLoader),
    install:     (projectId, gameVersion, loader, iconUrl, profileVersionId, profileLoader, taskId) => ipcRenderer.invoke("modrinth-install", projectId, gameVersion, loader, iconUrl, profileVersionId, profileLoader, taskId),
    installed:   (versionId, loader) => ipcRenderer.invoke("list-installed-modrinth-projects", versionId, loader),
    icon:        (projectIdOrUrl, fallbackIconUrl) => ipcRenderer.invoke("modrinth-icon", projectIdOrUrl, fallbackIconUrl),
    installContent: (projectId, gameVersion, contentType, profileVersionId, profileLoader, taskId) =>
      ipcRenderer.invoke('modrinth-content-install', projectId, gameVersion, contentType, profileVersionId, profileLoader, taskId),
    installedContent: (contentType, profileVersionId, profileLoader) =>
      ipcRenderer.invoke('modrinth-content-installed', contentType, profileVersionId, profileLoader),
    removeContent: (projectId, contentType, profileVersionId, profileLoader) =>
      ipcRenderer.invoke('modrinth-content-remove', projectId, contentType, profileVersionId, profileLoader),
  },


  // ── Skinler / Görünümler ──────────────────────────────────────────
  skins: {
    catalogSearch: (query, page, sort, arms, category) => ipcRenderer.invoke("skin-catalog-search", query, page, sort, arms, category),
    catalogDownload: (id, model) => ipcRenderer.invoke("skin-catalog-download", id, model),
    lookupUsername:  (username, force = false, source = 'mojang') => ipcRenderer.invoke('skin-lookup-username', username, Boolean(force), source),
    list:            ()                    => ipcRenderer.invoke("list-skins"),
    save:            (name, model, base64) => ipcRenderer.invoke("save-skin", name, model, base64),
    remove:          (name)                => ipcRenderer.invoke("delete-skin", name),
    data:            (name)                => ipcRenderer.invoke("skin-data", name),
    inspect:         (name)                => ipcRenderer.invoke("skin-inspect", name),
    diagnostics:     (versionId, loader, username) => ipcRenderer.invoke("skin-diagnostics", versionId, loader, username),
    downloadFromUrl: (url, name)           => ipcRenderer.invoke("download-skin-url", url, name),
    apply:           (skinName)            => ipcRenderer.invoke("apply-skin", skinName),
    applyFromData:   (name, model, base64Wide, base64Slim, vid, loader, username) =>
      ipcRenderer.invoke("apply-skin-from-data", name, model, base64Wide, base64Slim, vid, loader, username),
    exportOfficialUpload: (payload) => ipcRenderer.invoke("skins-export-official-upload", payload),
  },

  // PATCH49: only UUID device-based skin network API is exposed.

  // ── PATCH49: UUID-only network; no Lamanor email/password account ──
  uuidSkinNetwork: {
    status: () => ipcRenderer.invoke('lamanor-uuid-skin-network-status'),
    createLinkCode: () => ipcRenderer.invoke('lamanor-uuid-skin-network-create-link-code'),
    preflight: () => ipcRenderer.invoke('lamanor-uuid-skin-network-preflight'),
    publish: (payload) => ipcRenderer.invoke('lamanor-uuid-skin-network-publish', payload),
    jobStatus: (skinId) => ipcRenderer.invoke('lamanor-uuid-skin-network-job-status', skinId),
    forgetDevice: () => ipcRenderer.invoke('lamanor-uuid-skin-network-forget-device')
  },

  // ── Resmî Minecraft hesabı / skin işlemleri ───────────────────────
  account: {
    status: () => ipcRenderer.invoke('minecraft-account-status'),
    login: () => ipcRenderer.invoke('minecraft-account-login'),
    logout: () => ipcRenderer.invoke('minecraft-account-logout'),
    profile: () => ipcRenderer.invoke('minecraft-account-profile'),
    applySkin: (name, model, base64) => ipcRenderer.invoke('minecraft-account-apply-skin', name, model, base64),
  },

  // ── Hesap türü ve alternatif Yggdrasil sağlayıcıları ──────────────
  auth: {
    status: () => ipcRenderer.invoke('auth-selection-status'),
    setMode: (mode) => ipcRenderer.invoke('auth-selection-set', mode),
  },
  yggdrasil: {
    providers: () => ipcRenderer.invoke('yggdrasil-providers'),
    verifyProvider: (providerId) => ipcRenderer.invoke('yggdrasil-verify-provider', providerId),
    status: () => ipcRenderer.invoke('yggdrasil-status'),
    login: (providerId, username, password, otp) => ipcRenderer.invoke('yggdrasil-login', providerId, username, password, otp),
    selectProfile: (loginId, profileId) => ipcRenderer.invoke('yggdrasil-select-profile', loginId, profileId),
    setActive: (providerId) => ipcRenderer.invoke('yggdrasil-set-active', providerId),
    logout: (providerId) => ipcRenderer.invoke('yggdrasil-logout', providerId),
  },

  // ── Mod dosyaları (mods klasörü) ───────────────────────────────────
  mods: {
    list:       (versionId, loader) => ipcRenderer.invoke("list-mods", versionId, loader),
    refreshIcons: (versionId, loader) => ipcRenderer.invoke("refresh-installed-mod-icons", versionId, loader),
    setEnabled: (file, enable, versionId, loader) => ipcRenderer.invoke("set-mod-enabled", file, Boolean(enable), versionId, loader),
    remove:     (file, versionId, loader) => ipcRenderer.invoke("remove-mod", file, versionId, loader),
    checkUpdates: (versionId, loader) => ipcRenderer.invoke('mods-check-updates', versionId, loader),
    updateProject: (projectId, versionId, loader, taskId) => ipcRenderer.invoke('mods-update-project', projectId, versionId, loader, taskId),
    updateAll: (versionId, loader) => ipcRenderer.invoke('mods-update-all', versionId, loader),
    listBackups: (versionId, loader) => ipcRenderer.invoke('mods-list-backups', versionId, loader),
    rollbackBackup: (backupId, versionId, loader) => ipcRenderer.invoke('mods-rollback-backup', backupId, versionId, loader),
    importDropped: (files, versionId, loader) => {
      const selections = Array.from(files || []).map(file => {
        let localPath = "";
        try { localPath = webUtils.getPathForFile(file); } catch (_) {}
        return { path: localPath, name: String(file && file.name || "mod.jar"), size: Number(file && file.size) || 0 };
      });
      return ipcRenderer.invoke("import-mod-files", selections, versionId, loader);
    },
  },

  // ── Ayarlar ───────────────────────────────────────────────────────
  settings: {
    load: ()     => ipcRenderer.invoke("load-settings"),
    save: (data) => ipcRenderer.invoke("save-settings", data),
  },

  // ── Sistem & Donanım Analizi ──────────────────────────────────────
  system: {
    analyze:     ()         => ipcRenderer.invoke("analyze-system"),
    getDisplays: ()         => ipcRenderer.invoke("get-displays"),
  },

  // ── Grafik Ayarları ───────────────────────────────────────────────
  graphics: {
    // lowMode=true → kısıtlı; lowMode=false → donanıma göre en iyi
    applySettings: (lowMode) => ipcRenderer.invoke("apply-graphics-settings", lowMode),
    applyResolution: (res)   => ipcRenderer.invoke("apply-resolution", res),
  },

  // ── Başlangıç (Autorun) ───────────────────────────────────────────
  autoStart: {
    get: ()        => ipcRenderer.invoke("get-auto-start"),
    set: (enable)  => ipcRenderer.invoke("set-auto-start", enable),
  },

  // ── Arka Plan Modu (Sistem Tepsisi) ──────────────────────────────
  backgroundMode: {
    get: ()        => ipcRenderer.invoke("get-background-mode"),
    set: (enable)  => ipcRenderer.invoke("set-background-mode", enable),
  },

  // ── Klasörler ─────────────────────────────────────────────────────
  folders: {
    openGameDir:          () => ipcRenderer.invoke("open-game-dir"),
    openSkinsDir:         () => ipcRenderer.invoke("open-skins-dir"),
    openModsDir:          (versionId, loader) => ipcRenderer.invoke("open-mods-dir", versionId, loader),
    openCustomSkinDir:    (versionId, loader, username) => ipcRenderer.invoke("open-custom-skin-dir", versionId, loader, username),
    openScreenshotsDir:   () => ipcRenderer.invoke("open-screenshots-dir"),
    openSavesDir:         () => ipcRenderer.invoke("open-saves-dir"),
    openLogsDir:          () => ipcRenderer.invoke("open-logs-dir"),
    openResourcepacksDir: () => ipcRenderer.invoke("open-resourcepacks-dir"),
    openShaderpacksDir:   () => ipcRenderer.invoke("open-shaderpacks-dir"),
    openVersionDir:       (vid) => ipcRenderer.invoke("open-version-dir", vid),
    openDownloadsDir:     () => ipcRenderer.invoke("open-downloads-folder"),
  },

  // ── Önbellek & Onarım ─────────────────────────────────────────────
  maintenance: {
    clearCache:   ()    => ipcRenderer.invoke("clear-cache"),
    getCacheSize: ()    => ipcRenderer.invoke("get-cache-size"),
    repairFiles:  (vid) => ipcRenderer.invoke("repair-files", vid),
  },

  // ── GitHub duyuruları ve launcher güncellemeleri ───────────────────
  updates: {
    getNews: () => ipcRenderer.invoke("updates-get-news"),
    getReadIds: () => ipcRenderer.invoke("updates-get-read-ids"),
    markRead: (ids) => ipcRenderer.invoke("updates-mark-read-ids", Array.isArray(ids) ? ids : []),
    check:   (channel) => ipcRenderer.invoke("updates-check", channel),
    download:() => ipcRenderer.invoke("updates-download"),
    install: () => ipcRenderer.invoke("updates-install"),
  },

  // ── Discord Geri Bildirim ─────────────────────────────────────────
  feedback: {
    send: (payload) => ipcRenderer.invoke("send-feedback", payload),
  },

  // ── Oyun Süresi (Playtime) ────────────────────────────────────────
  playtime: {
    load:          ()              => ipcRenderer.invoke("load-playtime"),
    save:          (data)          => ipcRenderer.invoke("save-playtime", data),
    recordSession: (secs, name)    => ipcRenderer.invoke("record-session", secs, name),
  },

  // ── Aktif Skin Kalıcılığı ─────────────────────────────────────────
  activeSkin: {
    save: (name, model, base64, base64Slim, vid) =>
      ipcRenderer.invoke("save-active-skin", name, model, base64, base64Slim, vid),
    load: () => ipcRenderer.invoke("load-active-skin"),
  },

  // ── Diğer ─────────────────────────────────────────────────────────
  openUrl: (url) => ipcRenderer.invoke("open-url", url),
  clipboard: { copy: (text) => ipcRenderer.invoke("clipboard-copy", text) },

  // ── Olay dinleyicileri ────────────────────────────────────────────
  on: (channel, cb) => {
    const valid = [
      "log", "progress", "launch-error", "game-started",
      "game-log", "game-exited", "repair-progress",
      "java-install-progress", "installation-progress", "installation-error", "modrinth-install-progress",
      "window-state", "update-status", "update-progress",
    ];
    if (!valid.includes(channel) || typeof cb !== "function") return () => {};
    const listener = (_, payload) => cb(payload);
    ipcRenderer.on(channel, listener);
    const records = eventSubscriptions.get(cb) || [];
    records.push({ channel, listener });
    eventSubscriptions.set(cb, records);
    return () => {
      ipcRenderer.removeListener(channel, listener);
      const current = eventSubscriptions.get(cb) || [];
      const remaining = current.filter(record => record.listener !== listener);
      if (remaining.length) eventSubscriptions.set(cb, remaining);
      else eventSubscriptions.delete(cb);
    };
  },
  off: (channel, cb) => {
    if (typeof cb !== "function") return;
    const records = eventSubscriptions.get(cb) || [];
    const remaining = [];
    records.forEach(record => {
      if (record.channel === channel) ipcRenderer.removeListener(record.channel, record.listener);
      else remaining.push(record);
    });
    if (remaining.length) eventSubscriptions.set(cb, remaining);
    else eventSubscriptions.delete(cb);
  },

  // ── Sabitler ──────────────────────────────────────────────────────
  LAUNCHER_VERSION: APP_VERSION,
  getVersion: () => APP_VERSION,
  BRAND: "LamanorLauncher",
});
