/* ==========================================================================
   LAMANOR LAUNCHER — UI BRIDGE v2.0 (gerçek sistem entegrasyonu)
   --------------------------------------------------------------------------
   Yeni arayüzün demo verilerini gerçek launcher sistemine bağlar.
   window.lanor yoksa (Electron dışı) hiçbir şey yapmaz.
   ========================================================================== */
(function () {
  "use strict";

  var L = window.lanor;
  if (!L) {
    console.error("[Lamanor] Electron preload bağlantısı bulunamadı; gerçek işlemler devre dışı.");
    var warning = document.getElementById("runtimeErrorBanner");
    if (warning) warning.style.display = "block";
    document.body.classList.add("runtime-missing");
    if (window.finishLaunchSplash) window.finishLaunchSplash();
    return;
  }

  // ── Yardımcılar ─────────────────────────────────────────────────────────
  function el(id) { return document.getElementById(id); }
  // IPC veya API katmanından hata alanı nesne olarak gelse bile kullanıcıya
  // hiçbir zaman "[object Object]" göstermeden anlaşılır metne dönüştür.
  function feedbackErrorText(value) {
    if (value == null) return "Bilinmeyen hata";
    if (typeof value === "string") return value.trim() || "Bilinmeyen hata";
    if (value instanceof Error && value.message) return value.message;
    if (typeof value === "object") {
      var keys = ["message", "error_description", "detail", "description", "title", "reason", "code", "error", "cause", "data"];
      for (var i = 0; i < keys.length; i++) {
        var item = value[keys[i]];
        if (typeof item === "string" && item.trim()) return item.trim();
        if (item && typeof item === "object") {
          var nested = feedbackErrorText(item);
          if (nested && nested !== "Bilinmeyen hata") return nested;
        }
      }
      if (Array.isArray(value.errors)) {
        var joined = value.errors.map(feedbackErrorText).filter(function (x) { return x && x !== "Bilinmeyen hata"; }).join("; ");
        if (joined) return joined.slice(0, 240);
      }
      try {
        var json = JSON.stringify(value);
        if (json && json !== "{}") return json.slice(0, 240);
      } catch (_) {}
    }
    return String(value) === "[object Object]" ? "Açıklanamayan bir sunucu hatası oluştu." : String(value);
  }
  function snapshotKind(vid, type) {
    var v = String(vid || "");
    if (type === "snapshot" || /(^|[^0-9])[0-9]{2}w[0-9]+/i.test(v) || /^b\d/i.test(v)) return "snapshot";
    if (type === "old_beta" || type === "old_alpha") return "snapshot";
    return "release";
  }
  function iconForVid(vid) {
    var keys = window.BLOCK_KEYS || ["grass"];
    var h = 0, s = String(vid || "");
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return keys[h % keys.length];
  }
  function colorFor(name) {
    var h = 0, s = String(name || "");
    for (var i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) >>> 0;
    var pal = ["#f2b632", "#d99212", "#c98a14", "#e48b5c", "#b9770e", "#a86f0a"];
    return pal[h % pal.length];
  }
  function catFromFile(name) {
    var n = String(name || "").toLowerCase();
    if (/sodium|lithium|ferrite|entity.?cull|dynamic.?fps|optim|perform|fps|gc|memory|chunky/.test(n)) return "Performans";
    if (/shader|iris|oculus|visual|zoom|graphic|distanthor|ambien|light/.test(n)) return "Görsel";
    if (/create|mekanism|ae2|applied|energ|tech|industrial|machine|pipe|flux/.test(n)) return "Teknoloji";
    if (/map|minimap|jei|rei|jade|menu|api|core|lib|tool|waystone|bookmark/.test(n)) return "Araç";
    return "Eğlence";
  }
  function catFromModrinth(hit) {
    var cats = (hit && hit.categories) || [];
    var joined = cats.join(" ").toLowerCase() + " " + String((hit && hit.title) || "").toLowerCase();
    if (/sodium|lithium|ferrite|entity.?cull|dynamic.?fps|optim|perform|fps|memory/.test(joined)) return "Performans";
    if (/shader|iris|oculus|visual|zoom|graphic|distant/.test(joined)) return "Görsel";
    if (/create|mekanism|ae2|applied|energ|tech|industrial|machine/.test(joined)) return "Teknoloji";
    if (/map|minimap|jei|rei|jade|menu|api|lib|tool/.test(joined)) return "Araç";
    return "Eğlence";
  }
  var CAT_COLORS = { "Performans": "#f2b632", "Görsel": "#c98a14", "Teknoloji": "#e48b5c", "Araç": "#d99212", "Eğlence": "#b9770e" };
  var LOADER_KEYS = ["fabric", "forge", "neoforge", "quilt"];
  var DAY_S    = ["P","S","Ç","P","C","C","P"];
  var DAY_NAMES = ["Pazartesi","Salı","Çarşamba","Perşembe","Cuma","Cumartesi","Pazar"];

  // ── Kalıcı ayar yardımcıları ─────────────────────────────────────────────
  var ST = {
    settings: {}, javaSel: null, resolution: "", launching: false,
    lastPersistCur: null, editIdx: null, downloadedIds: [],
    fbImage: null, fbImageName: "", fbImagePending: false, loaderInstallPromise: null,
  };
  var persistTimer = null;

  function settingsDefault() {
    return {
      last_username: "", last_version: "", ram_gb: 0, ram_mode: "auto", java_args: "",
      language: "Türkçe", lowGfx: false, parallax: true,
      minimize_on_launch: true, resolution: "", java_path: "",
      installations: [], feedback_history: [], backgroundMode: false, update_channel: "stable", last_loader: "",
    };
  }
  function mergeSettings(base, patch) {
    var out = {};
    for (var k in base) if (Object.prototype.hasOwnProperty.call(base, k)) out[k] = base[k];
    for (var k2 in (patch || {})) if (Object.prototype.hasOwnProperty.call(patch, k2)) out[k2] = patch[k2];
    return out;
  }
  function persist(patch) {
    ST.settings = mergeSettings(ST.settings, patch || {});
    clearTimeout(persistTimer);
    persistTimer = setTimeout(function () {
      try { L.settings.save(ST.settings); } catch (e) {}
    }, 250);
  }

  // ── Oyun bar yardımcıları ────────────────────────────────────────────────
  function setBar(pct) { var d = el("bar"); if (d) d.style.setProperty("--p", pct + "%"); }
  function setPlayLabel(txt) {
    var b = el("pl"); if (!b) return;
    b.innerHTML = (txt === "OYNA")
      ? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l12-7.5-12-7.5z"/></svg>OYNA'
      : txt;
  }
  // İlerleme etiketi uzak sunucu hata metni de içerebilir; HTML olarak yorumlama.
  function setSub(value) {
    var s = el("sub"); if (!s) return;
    var indicator = document.createElement("i");
    s.replaceChildren(indicator, document.createTextNode(String(value == null ? "" : value)));
  }
  function escapeHtmlText(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch];
    });
  }
  function setPlayDisabled(dis) { var b = el("playBtn"); if (b) b.disabled = !!dis; }
  function restorePlayUI() {
    window.busy = false; ST.launching = false;
    setPlayDisabled(false); setBar(0); setPlayLabel("OYNA");
    setSub("Hazır. Dosyalar güncel ve doğrulandı.");
  }

  var LAUNCH_STEPS = [
    "Sürüm doğrulanıyor","Dosyalar kontrol ediliyor","Kütüphaneler indiriliyor",
    "Varlıklar çözülüyor","Natives hazırlanıyor","Java hazırlanıyor",
    "Görünüm uygulanıyor","Oyun açılıyor","Yükleyici kuruluyor",
  ];
  function stageLabel(p) {
    var stage = String((p && p.stage) || "");
    var map = { json:0,jar:1,libraries:2,assets:3,natives:4,java:5,verify:0,finalize:6,loader:8,"java-install":5 };
    var idx = (map[stage] != null) ? map[stage] : 7;
    return LAUNCH_STEPS[idx] || "Oyun açılıyor";
  }

  // ── Olay akışları ────────────────────────────────────────────────────────
  var gameStartedAt = 0;
  function bindLauncherEvents() {
    L.on("progress", function (p) {
      // Bu kanal yalnızca Minecraft başlatma hattıdır. Mod ve loader
      // kurulumları kendi ilerleme kanallarını kullanır; OYNA çubuğu etkilenmez.
      if (!p || !ST.launching) return;
      var pct = Math.max(2, Math.min(99, Number(p.pct) || 0));
      setBar(pct); setPlayLabel(Math.floor(pct) + "%");
      setSub(stageLabel(p) + " · " + (p.label || ""));
    });
    L.on("launch-error", function (e) {
      restorePlayUI();
      window.toast && window.toast("Başlatma hatası: " + ((e && e.message) || "bilinmeyen"));
    });
    L.on("game-started", function () {
      gameStartedAt = Date.now();
      setBar(100); setPlayLabel("ÇALIŞIYOR");
      setSub("Oyun açıldı. Lamanor arka planda bekliyor.");
      window.toast && window.toast(((window.cur && window.cur.n) ? window.cur.n : "Minecraft") + " başlatıldı. İyi eğlenceler!");
      if (window.cur && window.cur.t !== undefined) window.cur.t = "Şimdi";
    });
    L.on("game-exited", function (e) {
      restorePlayUI();
      var secs = Number(e && e.sessionSeconds) || 0;
      var mins = Math.round(secs / 6) / 10;
      window.toast && window.toast("Oyun kapandı" + (secs > 60 ? " · " + String(mins).replace(".", ",") + " saat oynandı" : ""));
      loadPlaytimeReal();
    });
    L.on("repair-progress", function (p) {
      var t = el("repairTxt");
      if (t && p && p.label) t.textContent = p.label + (p.pct != null ? " · %" + Math.floor(p.pct) : "");
    });
    // ── Simge durumuna küçültme / geri yükleme düzeltmesi ────────────────
    // Pencere görev çubuğu, tepsi veya herhangi bir yoldan geri açıldığında
    // arayüzdeki "Simge durumunda · Geri Yükle" paneli kapanır.
    function clearMinimizedOverlay() {
      document.body.classList.remove("is-minimized");
      document.body.classList.remove("is-closed");
    }
    L.on("window-state", function (st) {
      if (!st) return;
      if (st.restored) clearMinimizedOverlay();
    });
    window.addEventListener("focus", clearMinimizedOverlay);
    window.addEventListener("pageshow", clearMinimizedOverlay);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") clearMinimizedOverlay();
    });
    // Güvenlik ağı: herhangi bir tıklama/klavye etkileşimi de paneli kaldırır.
    document.addEventListener("click", clearMinimizedOverlay, true);
    document.addEventListener("keydown", clearMinimizedOverlay, true);

    // ── Java kurulum ilerlemesi: açılış ekranı + OYNA progress bar ──────────
    L.on("java-install-progress", function (p) {
      if (!p) return;
      var pct  = Math.max(2, Math.min(99, Number(p.pct) || 0));
      var label = p.label || ("Java " + (p.major || "") + " kuruluyor...");
      var splashStatus = el("splashStatus");
      var splashFill   = el("splashFill");
      if (splashStatus) splashStatus.textContent = label;
      if (splashFill)   splashFill.style.width = pct + "%";
      if (ST.launching) { setBar(pct); setPlayLabel(Math.floor(pct) + "%"); setSub(label); }
    });
  }

  // ── Skin: canvas normalizasyon + slim varyant ────────────────────────────
  function decodeToCanvas(dataUrl, cb) {
    var im = new Image();
    im.onload = function () { cb(im); };
    im.onerror = function () { cb(null); };
    im.src = dataUrl;
  }
  function blank64() {
    var c = document.createElement("canvas"); c.width = 64; c.height = 64;
    return c;
  }
  function buildWideCanvas(im) {
    var width = Number(im && (im.naturalWidth || im.width)) || 0;
    var height = Number(im && (im.naturalHeight || im.height)) || 0;
    // Skin dokusu kare (modern) veya 2:1 (eski 64x32) olmalıdır.
    // Herhangi bir ekran görüntüsünü kareye sıkıştırıp bozuk skin kaydetmeyiz.
    if (!width || !height || width > 1024 || height > 1024 || width < 64 || height < 32) return null;
    var square = width === height;
    var legacy = width === height * 2;
    if (!square && !legacy) return null;
    var c = blank64(), ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    // PNG dışındaki JPG/WebP/BMP girdileri de Chromium Image decoder ile açılır;
    // çıkış her durumda 64x64 Minecraft PNG'sidir.
    if (square) {
      ctx.drawImage(im, 0, 0, width, height, 0, 0, 64, 64);
    } else {
      // 64x32 ve HD 2:1 dokular önce 64x32'ye normalize edilir.
      ctx.drawImage(im, 0, 0, width, height, 0, 0, 64, 32);
      // Eski skin şemasında eksik alt bacak yüzeyleri, mevcut eski atlas
      // eşlemesindeki uygun kaynak bölgelerinden tamamlanır.
      ctx.drawImage(c, 0, 16, 16, 16, 0, 48, 16, 16);
      ctx.drawImage(c, 40, 16, 16, 16, 32, 48, 16, 16);
    }
    return c;
  }
  function buildSlimCanvas(wideCanvas) {
    var c = blank64(), ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(wideCanvas, 0, 0);
    var src = wideCanvas.getContext("2d").getImageData(0, 0, 64, 64).data;
    function px(x, y) { var i = (y * 64 + x) * 4; return [src[i], src[i+1], src[i+2], src[i+3]]; }
    var out = ctx.getImageData(0, 0, 64, 64), od = out.data;
    function put(x, y, rgba) {
      if (x < 0 || x > 63 || y < 0 || y > 63) return;
      var i = (y * 64 + x) * 4;
      od[i] = rgba[0]; od[i+1] = rgba[1]; od[i+2] = rgba[2]; od[i+3] = rgba[3];
    }
    function blankRegion(rx, ry) {
      for (var y = 0; y < 16; y++) for (var x = 0; x < 16; x++) put(rx+x, ry+y, [0,0,0,0]);
    }
    function rebuildArm(rx, ry) {
      blankRegion(rx, ry);
      var rows = [];
      for (var r = 0; r < 16; r++) rows.push(r);
      function copy(so, do_, w) {
        rows.forEach(function (rr) {
          for (var cc = 0; cc < w; cc++) put(rx+do_+cc, ry+rr, px(rx+so+cc, ry+rr));
        });
      }
      copy(0, 0, 4); copy(4, 4, 3); copy(8, 7, 4); copy(12, 10, 4);
    }
    rebuildArm(40, 16); rebuildArm(40, 32);
    rebuildArm(32, 48); rebuildArm(48, 48);
    ctx.putImageData(out, 0, 0);
    return c;
  }
  function canvasToB64(c) { return c.toDataURL("image/png"); }
  function produceVariants(srcDataUrl, cb) {
    decodeToCanvas(srcDataUrl, function (im) {
      if (!im) { cb(null, null); return; }
      try {
        var wide = buildWideCanvas(im);
        if (!wide) { cb(null, null); return; }
        var slim = buildSlimCanvas(wide);
        cb(canvasToB64(wide), canvasToB64(slim));
      } catch (_) { cb(null, null); }
    });
  }
  window.produceVariants = produceVariants;

  // ── Oyun süresi ──────────────────────────────────────────────────────────
  function loadPlaytimeReal() {
    L.playtime.load().then(function (data) {
      if (!data || !Array.isArray(data.week)) return;
      window.WEEK.length = 0;
      for (var i = 0; i < 7; i++) {
        var w = data.week[i] || {};
        window.WEEK.push({ s: DAY_S[i], h: Number(w.h) || 0, d: w.d || DAY_NAMES[i], p: w.p || "-" });
      }
      window.renderStats && window.renderStats();
    }).catch(function () {});
  }

  // renderStats override: gerçek WEEK verisini kullanır
  window.renderStats = function () {
    var stats = el("stats"); if (!stats) return;
    var W = window.WEEK || [];
    var maxH = 0.6;
    W.forEach(function (w) { if ((Number(w.h) || 0) > maxH) maxH = Number(w.h) || 0; });
    var total = 0; W.forEach(function (w) { total += Number(w.h) || 0; });
    var selIdx = (typeof window.selDay === "number" && window.selDay >= 0 && window.selDay < W.length) ? window.selDay : 0;
    var bars = W.map(function (w, i) {
      var hours = Number(w.h) || 0;
      var h = Math.max(8, Math.round((hours / maxH) * 100));
      var cls = "st-col" + (hours >= 2.8 ? " hi" : "") + (i === selIdx ? " sel" : "");
      return '<button type="button" class="' + cls + '" data-day="' + i + '" aria-label="' +
        escapeHtmlText(w.d) + ": " + hours.toFixed(1).replace(".", ",") + ' saat">' +
        '<span class="st-tip">' + escapeHtmlText(w.d) + " \u00b7 " + hours.toFixed(1).replace(".", ",") + ' sa</span>' +
        '<i style="height:' + h + '%"></i><em>' + escapeHtmlText(w.s) + "</em></button>";
    }).join("");
    var sd = W[selIdx] || { d: "-", p: "-", h: 0 };
    var totalTxt = total.toFixed(1).replace(".", ",") + " sa";
    stats.innerHTML =
      '<div class="st-head"><div class="st-title"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>Haftal\u0131k Aktivite</div></div>' +
      '<div class="st-hero"><div class="st-hours"><b>' + totalTxt + '</b><span>Kaydedilen oyun s\u00fcresi</span></div>' +
      '<div class="st-bars">' + bars + '</div></div>' +
      '<div class="st-daydetail"><span>Se\u00e7ili g\u00fcn: <b>' + escapeHtmlText(sd.d) + '</b></span>' +
      '<strong>' + (Number(sd.h) || 0).toFixed(1).replace(".", ",") + ' saat</strong></div>';
  };

  // ── Gerçek başlatma akışı ────────────────────────────────────────────────
  function launch() {
    var PN = window.PN || "";
    if (!window.cur || !window.cur.v) {
      window.toast && window.toast("Önce Kurulumlar bölümünden bir Minecraft sürümü kurun.");
      window.show && window.show("inst");
      return;
    }
    if (!/^[A-Za-z0-9_]{3,16}$/.test(String(PN).trim())) {
      window.openNameErrModal && window.openNameErrModal();
      return;
    }
    if (ST.launching || window.busy) return;
    ST.launching = true; window.busy = true;
    setPlayDisabled(true);
    window.closeP && window.closeP();
    setBar(2); setPlayLabel("%2"); setSub(stageLabel({ stage: "verify" }) + " \u00b7 S\u00fcr\u00fcm do\u011frulan\u0131yor");

    var ramGb = parseFloat((el("ram") && el("ram").value) || "6") || 6;
    var javaArgsRaw = (el("javaArgs") && el("javaArgs").value) || "";
    var resLabel = ST.resolution || "";
    // Minecraft her zaman pencere modunda başlar
    var wh = resLabel.match(/(\d+)\s*[×x]\s*(\d+)/);
    var lowGfxSw = el("lowGfxSw");
    var hideSw = el("hideSw");

    var payload = {
      vid: window.cur && window.cur.v,
      loader: window.cur && window.cur.l || "Vanilla",
      username: String(PN).trim(),
      ramMb: Math.round(ramGb * 1024),
      extraArgs: javaArgsRaw.trim(),
      javaExe: ST.javaSel || null,
      fullscreen: false,  // her zaman pencere modu
      windowWidth:  wh ? parseInt(wh[1], 10) : 1280,
      windowHeight: wh ? parseInt(wh[2], 10) : 720,
      language: (el("langSel") && el("langSel").value) || ST.settings.language || "T\u00fcrk\u00e7e",
      lowGfx: !!(lowGfxSw && lowGfxSw.getAttribute("aria-checked") === "true"),
      minimize_on_launch: !(hideSw && hideSw.getAttribute("aria-checked") === "false"),
    };
    persist({
      last_username: payload.username,
      last_version:  payload.vid,
      last_loader:   payload.loader || "Vanilla",
      ram_gb:        ramGb,
      java_args:     javaArgsRaw.trim(),
      java_path:     ST.javaSel || "",
      resolution:    resLabel,
      lowGfx:        payload.lowGfx,
      minimize_on_launch: payload.minimize_on_launch,
    });
    L.versions.launch(payload).then(function (result) {
      if (!result || !result.pid) restorePlayUI();
    }).catch(function (e) {
      restorePlayUI();
      window.toast && window.toast("Ba\u015flat\u0131lamad\u0131: " + ((e && e.message) || e));
    });
  }
  window.launch = launch;

  // ── Kurulumlar: yalnızca gerçekten kurulu olanlar ────────────────────────
  function rebuildInstallations(installed, manifest, savedInstalls) {
    // Ana süreç yalnızca JAR doğrulamasından geçen yerel kurulumları döndürür;
    // güvenlik için burada ikinci kez doğrula.
    installed = (installed || []).filter(function (iv) { return iv && iv.id && iv.installed === true; });
    var installedIds = new Set();
    installed.forEach(function (iv) { installedIds.add(iv.id || iv); });
    var metaByVid = {};
    (savedInstalls || []).forEach(function (m) {
      if (m && m.vid && installedIds.has(m.vid)) metaByVid[m.vid] = m;
    });
    var metas = [];
    installed.forEach(function (iv) {
      var vid = iv.id || iv;
      // Loader: ana süreçten gelen gerçek tespit sonucu öncelikli
      var realLoader = iv.loader || "Vanilla";
      var savedMeta = metaByVid[vid];
      metas.push({
        vid: vid,
        name: (savedMeta && savedMeta.name) || vid,
        loader: realLoader,
        icon: (savedMeta && savedMeta.icon) || iconForVid(vid),
        lastPlayed: (savedMeta && savedMeta.lastPlayed) || null,
      });
    });
    var sizeByVid = {};
    installed.forEach(function (iv) { sizeByVid[iv.id] = iv.size || ""; });

    var entries = metas.map(function (m) {
      var iv = installed.filter(function (x) { return x.id === m.vid; })[0];
      var loader = m.loader || "Vanilla";
      return {
        n: m.name || m.vid,
        v: m.vid,
        l: loader,
        t: m.lastPlayed || (iv && iv.installed ? "Kurulu" : "Henz\u00fc kurulmad\u0131"),
        k: (loader !== "Vanilla") ? "mod" : snapshotKind(m.vid, iv ? iv.type : ""),
        ico: m.icon || iconForVid(m.vid),
        sz: sizeByVid[m.vid] || "",
      };
    });
    window.IN.length = 0;
    entries.forEach(function (e) { window.IN.push(e); });
    var target = (ST.settings.last_version && entries.filter(function (e) { return e.v === ST.settings.last_version; })[0]) || entries[0] || null;
    window.cur = target;

    // Sürüm seçici (yeni kurulum penceresi)
    var ids = [];
    installed.forEach(function (iv) { ids.push({ id: iv.id, type: iv.type }); });
    var mv = (manifest && manifest.versions) || [];
    mv.forEach(function (v) {
      if (v.type === "release" && ids.length < 60 && !ids.some(function (x) { return x.id === v.id; }))
        ids.push({ id: v.id, type: "release" });
    });
    mv.forEach(function (v) {
      if (v.type === "snapshot" && ids.length < 90 && !ids.some(function (x) { return x.id === v.id; }))
        ids.push({ id: v.id, type: "snapshot" });
    });
    window.VS.length = 0;
    ids.forEach(function (x) { window.VS.push(x.id); });
    persist({ installations: metas, last_version: target ? target.v : "", last_loader: target ? (target.l || "Vanilla") : "" });
  }

  function persistCurrentSelection() {
    if (window.cur && window.cur.v && ST.lastPersistCur !== window.cur.v) {
      ST.lastPersistCur = window.cur.v;
      persist({ last_version: window.cur.v, last_loader: window.cur.l || "Vanilla" });
    }
  }

  function initVersionsAndInstalls() {
    return Promise.all([
      L.versions.getInstalled(),
      L.versions.loadManifest(false),
      L.settings.load(),
    ]).then(function (r) {
      var installed = r[0] || [];
      var manifest  = r[1];
      var savedSettings = r[2] || {};
      // Eski sürümlerde ram_mode alanı yoktu; 6 GB dışındaki kayıtlı seçimleri manuel kabul et.
      if (savedSettings.ram_mode == null && Number(savedSettings.ram_gb) > 0 && Number(savedSettings.ram_gb) !== 6) {
        savedSettings.ram_mode = "manual";
      }
      ST.settings = mergeSettings(settingsDefault(), savedSettings);
      rebuildInstallations(installed, manifest, ST.settings.installations || []);
      window.renderBar  && window.renderBar();
      window.renderInst && window.renderInst();
      var latestStable = ((manifest && manifest.versions) || []).filter(function (v) { return v && v.type === "release"; })[0];
      var selectedVersion = window.cur ? window.cur.v : (latestStable && latestStable.id) || (window.VS && window.VS[0]) || "";
      if (selectedVersion) window.renderVerSel && window.renderVerSel(selectedVersion);
      return { installed: installed, manifest: manifest };
    });
  }

  function installAndCreate(vid, name, loader, icon) {
    var btn = el("ncreate");
    if (btn) { btn.disabled = true; btn.textContent = "Kuruluyor\u2026"; }
    setBar(2); setPlayLabel("%2");
    setSub("Minecraft " + vid + (loader && loader !== "Vanilla" ? " · " + loader + " yükleniyor" : " indiriliyor ve do\u011frulan\u0131yor"));
    var done = function () {
      if (btn) { btn.disabled = false; btn.textContent = "Olu\u015ftur"; }
      setBar(0); setPlayLabel("OYNA"); setSub("Haz\u0131r. Dosyalar g\u00fcncel ve do\u011fruland\u0131.");
    };
    var finish = function (installedVid, label) {
      done();
      // Kurulum listesini ana süreçten yeniden kur: loader tespiti (Vanilla/
      // Fabric/Forge/NeoForge) oradan gelir ve liste gerçek durumu yansıtır.
      initVersionsAndInstalls().then(function () {
        var target = window.IN.filter(function (e) { return e.v === installedVid; })[0] || window.cur;
        if (target) window.cur = target;
        window.renderBar && window.renderBar();
        window.renderInst && window.renderInst();
      }).catch(function () {});
      var modal = el("modal"); if (modal) modal.classList.remove("on");
      window.toast && window.toast(label);
    };

    // Gerçek yükleyici yolu: Fabric/Forge/NeoForge installer'ları ana süreçte çalışır.
    if (loader && loader !== "Vanilla") {
      L.versions.installLoader(vid, loader).then(function (res) {
        if (!res || res.ok === false) {
          done();
          window.toast && window.toast(loader + " kurulumu ba\u015far\u0131s\u0131z: " + ((res && res.error) || "bilinmeyen hata"));
          return;
        }
        var newVid = res.vid || vid;
        var metas = (ST.settings.installations || []).filter(function (m) { return m.vid !== newVid; });
        metas.unshift({ vid: newVid, name: name || newVid, loader: loader, icon: icon || iconForVid(newVid) });
        persist({ installations: metas });
        ST.settings.installations = metas;
        finish(newVid, (name || newVid) + " (" + loader + ") kuruldu ve kullan\u0131ma haz\u0131r");
      }).catch(function (e) {
        done();
        window.toast && window.toast(loader + " kurulum hatas\u0131: " + ((e && e.message) || e));
      });
      return;
    }

    // Vanilla yolu (Mojang sürümü indir + doğrula)
    L.versions.install(vid).then(function (res) {
      done();
      if (!res || res.ok === false) {
        window.toast && window.toast("Kurulum ba\u015far\u0131s\u0131z: " + ((res && res.error) || "bilinmeyen hata"));
        return;
      }
      var metas = (ST.settings.installations || []).filter(function (m) { return m.vid !== vid; });
      metas.unshift({ vid: vid, name: name || vid, loader: loader || "Vanilla", icon: icon || iconForVid(vid) });
      persist({ installations: metas });
      ST.settings.installations = metas;
      window.IN.unshift({
        n: name || vid, v: vid, l: loader || "Vanilla",
        t: "Hi\u00e7 oynanmad\u0131",
        k: (loader && loader !== "Vanilla") ? "mod" : snapshotKind(vid, ""),
        ico: icon || iconForVid(vid), sz: "",
      });
      window.cur = window.IN[0];
      finish(vid, (name || vid) + " olu\u015fturuldu ve kuruldu");
    }).catch(function (e) {
      done();
      window.toast && window.toast("Kurulum hatas\u0131: " + ((e && e.message) || e));
    });
  }

  // Modrinth bir mod için seçili Minecraft sürümünde farklı bir yükleyici
  // gerektiriyorsa, önce base game dosyalarını sonra yükleyiciyi kur ve yeni
  // kurulumu gerçek kurulum listesine kaydet/seç. Bu fonksiyon sadece kullanıcı
  // mod indirmeyi başlattığında çağrılır.
  // Var olan profil seçimini kalıcı ayarlara kaydet. Shader/skin akışları
  // aynı sürümün Fabric profilini yeniden kullanırken kurulum tekrarı yapmaz.
  window.selectInstalledProfile = function (versionId) {
    var target = (window.IN || []).filter(function (entry) { return entry && entry.v === String(versionId || ""); })[0];
    if (!target) return { ok: false, error: "Seçilecek kurulum listede bulunamadı." };
    window.cur = target;
    ST.lastPersistCur = target.v;
    persist({ last_version: target.v, last_loader: target.l || "Vanilla" });
    window.renderBar && window.renderBar();
    window.renderInst && window.renderInst();
    window.renderVerSel && window.renderVerSel(target.v);
    return { ok: true, vid: target.v, loader: target.l || "Vanilla" };
  };

  window.installModLoaderForVersion = function (gameVersion, loader, taskId, options) {
    var gv = String(gameVersion || "").trim();
    var ld = String(loader || "").trim().toLowerCase();
    var selectAfterInstall = !(options && options.select === false);
    var previousVersionId = String((window.cur && window.cur.v) || ST.settings.last_version || "");
    var previousLoader = String((window.cur && window.cur.l) || ST.settings.last_loader || "Vanilla");
    if (!/^\d+\.\d+(?:\.\d+)?$/.test(gv)) return Promise.reject(new Error("Geçersiz Minecraft sürümü."));
    if (["fabric", "forge", "neoforge", "quilt"].indexOf(ld) < 0) return Promise.reject(new Error("Otomatik kurulumu desteklenmeyen yükleyici: " + ld));
    if (!selectAfterInstall && !previousVersionId) return Promise.reject(new Error("Yeni yükleyici profili kurulmadan önce korunacak mevcut Minecraft kurulumu seçilmelidir."));
    if (ST.loaderInstallPromise) return ST.loaderInstallPromise;
    ST.loaderInstallPromise = L.versions.install(gv, taskId).then(function (baseResult) {
      if (!baseResult || baseResult.ok === false) throw new Error(baseResult && baseResult.error || "Minecraft temel sürümü indirilemedi.");
      return L.versions.installLoader(gv, ld, taskId);
    }).then(function (result) {
      if (!result || result.ok === false || !result.vid) throw new Error(result && result.error || ld + " yükleyicisi kurulamadı.");
      var newVid = result.vid;
      var loaderLabel = ld === "neoforge" ? "NeoForge" : ld.charAt(0).toUpperCase() + ld.slice(1);
      // Install the complete derived profile now, not only its JSON. This
      // downloads loader libraries, natives, assets and inherited client JARs
      // before Modrinth begins placing the mod files.
      return L.versions.install(newVid, taskId).then(function (installResult) {
        if (!installResult || installResult.ok === false) throw new Error(installResult && installResult.error || loaderLabel + " bağımlılık dosyaları indirilemedi.");
        var previous = (ST.settings.installations || []).filter(function (m) { return m && m.vid !== newVid; });
        previous.unshift({ vid: newVid, name: gv + " · " + loaderLabel, loader: loaderLabel, icon: iconForVid(newVid) });
        ST.settings.installations = previous;
        // A helper profile (for example Iris/Fabric) may be prepared for a
        // shader pack without replacing the user's active Vanilla installation.
        ST.settings.last_version = selectAfterInstall ? newVid : previousVersionId;
        ST.settings.last_loader = selectAfterInstall ? loaderLabel : previousLoader;
        return L.settings.save(ST.settings).then(function () {
          return initVersionsAndInstalls();
        }).then(function () {
          var installedTarget = (window.IN || []).filter(function (entry) { return entry && entry.v === newVid; })[0];
          if (!installedTarget) throw new Error(loaderLabel + " kuruldu ancak kurulum listesinde doğrulanamadı.");
          var activeTarget = selectAfterInstall
            ? installedTarget
            : (window.IN || []).filter(function (entry) { return entry && entry.v === previousVersionId; })[0];
          if (!activeTarget) throw new Error("Yeni profil kuruldu ancak önceki seçili Minecraft kurulumu geri yüklenemedi.");
          window.cur = activeTarget;
          ST.lastPersistCur = activeTarget.v;
          window.renderBar && window.renderBar();
          window.renderInst && window.renderInst();
          window.renderVerSel && window.renderVerSel(activeTarget.v);
          return { ok: true, vid: newVid, loader: loaderLabel, selected: selectAfterInstall, activeVid: activeTarget.v };
        });
      });
    }).finally(function () {
      ST.loaderInstallPromise = null;
    });
    return ST.loaderInstallPromise;
  };

  // ── Skin/Modlar/ModStore: index.html'deki doğrulanmış akışlar kullanılır ──
  function bindSkinUploadCapture() {}

  // ── Bakım ────────────────────────────────────────────────────────────────
  function refreshCacheSize() {
    L.maintenance.getCacheSize().then(function (s) {
      if (!s) return;
      var txt = String(s.mb || 0).replace(".", ",") + " MB";
      var sum = el("sumCache"); if (sum) sum.textContent = txt;
      var ct  = el("cacheTxt"); if (ct)  ct.textContent  = txt + " ge\u00e7ici dosya kullan\u0131l\u0131yor";
    });
  }
  function clearCacheReal() {
    L.maintenance.clearCache().then(function (res) {
      if (res && res.ok) {
        var freed = String(res.freedMb || 0).replace(".", ",");
        var sum = el("sumCache"); if (sum) sum.textContent = "0 MB";
        var ct  = el("cacheTxt"); if (ct)  ct.textContent  = "\u00d6nbelle\u00e7 temizlendi";
        window.toast && window.toast("\u00d6nbelle\u00e7 temizlendi \u00b7 " + freed + " MB bo\u015fald\u0131");
      } else { window.toast && window.toast("\u00d6nbelle\u00e7 temizlenemedi"); }
    });
  }
  function repairReal(btn) {
    var vid = (window.cur && window.cur.v) || ST.settings.last_version || "";
    if (!vid) { window.toast && window.toast("Onar\u0131lacak kurulum se\u00e7ili de\u011fil"); return; }
    var oldTxt = btn.textContent;
    btn.disabled = true; btn.textContent = "Onar\u0131l\u0131yor\u2026";
    var t = el("repairTxt"); if (t) t.textContent = "Oyun dosyalar\u0131 SHA-1 ile do\u011frulan\u0131yor\u2026";
    L.maintenance.repairFiles(vid).then(function (res) {
      btn.disabled = false; btn.textContent = oldTxt || "Onar";
      var errCount = res && res.errors ? res.errors.length : 0;
      var fixed    = res && res.fixed  != null ? res.fixed  : 0;
      var failed = !res || res.ok === false || errCount > 0;
      if (t) t.textContent = failed
        ? "Onar\u0131m k\u0131smen tamamland\u0131: " + fixed + " d\u00fczeltme \u00b7 " + errCount + " hata"
        : "T\u00fcm dosyalar do\u011fruland\u0131 (" + fixed + " d\u00fczeltme)";
      window.toast && window.toast(failed
        ? "Onar\u0131m tamamland\u0131 ancak " + errCount + " dosyada hata var"
        : "Onar\u0131m tamamland\u0131: " + fixed + " dosya d\u00fczeltildi");
    }).catch(function (e) {
      btn.disabled = false; btn.textContent = oldTxt || "Onar";
      if (t) t.textContent = "Onar\u0131m ba\u015far\u0131s\u0131z: " + ((e && e.message) || e);
      window.toast && window.toast("Onar\u0131m ba\u015far\u0131s\u0131z");
    });
  }

  // ── Geri bildirim ────────────────────────────────────────────────────────
  function sendFeedbackReal() {
    var subjEl = el("fbSubj"), descEl = el("fbDesc"), discordEl = el("fbDiscordId");
    var subj = (subjEl && subjEl.value.trim()) || "";
    var desc = (descEl && descEl.value.trim()) || "";
    var discordId = (discordEl && discordEl.value.trim()) || "";
    if (!subj) {
      if (subjEl) { subjEl.classList.add("fb-inp-err"); subjEl.focus(); }
      window.toast && window.toast("L\u00fctfen konu ba\u015fl\u0131\u011f\u0131 girin");
      return;
    }
    if (!desc) {
      if (descEl) { descEl.classList.add("fb-inp-err"); descEl.focus(); }
      window.toast && window.toast("L\u00fctfen detayl\u0131 a\u00e7\u0131klama yaz\u0131n");
      return;
    }
    if (discordId && !/^\d{17,20}$/.test(discordId)) {
      if (discordEl) { discordEl.classList.add("fb-inp-err"); discordEl.focus(); }
      window.toast && window.toast("Discord ID 17–20 rakamdan oluşmalı. Kullanıcı adını değil, Kullanıcı Kimliğini girin.");
      return;
    }
    if (discordEl) discordEl.classList.remove("fb-inp-err");
    if (ST.fbImagePending) {
      window.toast && window.toast("Görsel hâlâ okunuyor. Lütfen birkaç saniye bekleyin.");
      return;
    }
    var cat    = (window.fbState && window.fbState.cat) || "Hata Bildirimi";
    var ramGb  = (el("ram") && el("ram").value) || "6";
    var gfx    = el("lowGfxSw") && el("lowGfxSw").getAttribute("aria-checked") === "true" ? "D\u00fc\u015f\u00fck Grafik" : "Y\u00fcksek Kalite";
    var lng    = (el("langSel") && el("langSel").value) || "T\u00fcrk\u00e7e";
    var javaLabelEl = el("javaLabel");
    var javaLbl = javaLabelEl ? (javaLabelEl.textContent || "Otomatik") : "Otomatik";
    var ref = "#LMN-" + Math.floor(1000 + Math.random() * 9000);
    var now = new Date();
    var tm  = String(now.getHours()).padStart(2,"0") + ":" + String(now.getMinutes()).padStart(2,"0");
    var payload = {
      category: cat, subject: subj,
      description: desc + (window.fbState && window.fbState.files && window.fbState.files.length ? "\n\nEk dosyalar: " + window.fbState.files.join(", ") : ""),
      discordId: discordId, refCode: ref, sysInfo: true,
      diagInfo: { launcherVersion: L.LAUNCHER_VERSION,
        installation: window.cur ? window.cur.v + " \u00b7 " + window.cur.l : "",
        ram: ramGb + " GB \u00b7 " + javaLbl, gfx: gfx + " \u00b7 " + lng },
      imageBase64: ST.fbImage || null, imageFileName: ST.fbImageName || "ekran_goruntusu.png",
    };
    var sendBtn = el("fbSendBtn");
    var origSendHtml = sendBtn ? sendBtn.innerHTML : "";
    if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = "G\u00f6nderiliyor\u2026"; }
    L.feedback.send(payload).then(function (res) {
      if (sendBtn) { sendBtn.disabled = false; sendBtn.innerHTML = origSendHtml; }
      if (res && res.ok) {
        if (window.fbState) {
          window.fbState.history = window.fbState.history || [];
          window.fbState.history.unshift({ ref: res.refCode || ref, subj: subj, cat: cat, time: tm });
        }
        var hist = (ST.settings.feedback_history || []).slice(0, 49);
        hist.unshift({ ref: res.refCode || ref, subj: subj, cat: cat, time: tm, date: now.toISOString() });
        persist({ feedback_history: hist }); ST.settings.feedback_history = hist;
        window.renderFbHist && window.renderFbHist();
        subjEl && (subjEl.value = ""); descEl && (descEl.value = ""); discordEl && (discordEl.value = "");
        var c1 = el("fbSubjCnt"); if (c1) c1.textContent = "0 / 80";
        var c2 = el("fbDescCnt"); if (c2) c2.textContent = "0 / 500";
        if (window.fbState) { window.fbState.files = []; window.renderFbFiles && window.renderFbFiles(); }
        ST.fbImage = null; ST.fbImageName = ""; ST.fbImagePending = false;
        window.closeFbModal && window.closeFbModal();
        window.toast && window.toast("Geri bildirimin iletildi (" + (res.refCode || ref) + ")");
      } else {
        window.toast && window.toast("Geri bildirim gönderilemedi: " + feedbackErrorText(res && (res.error || res.message || res)));
      }
    }).catch(function (e) {
      if (sendBtn) { sendBtn.disabled = false; sendBtn.innerHTML = origSendHtml; }
      window.toast && window.toast("Geri bildirim hatası: " + feedbackErrorText(e && (e.message || e)));
    });
  }

  // ── Ayarlar ──────────────────────────────────────────────────────────────
  function toggleSwitch(btn) {
    var on = btn.getAttribute("aria-checked") !== "true";
    btn.setAttribute("aria-checked", on ? "true" : "false");
    return on;
  }

  // Arka plan paralaks efekti: persisted parSw değerine göre event handler bağla.
  // Mevcut #v-home mousemove handler'ı parSw'e bakıyor; biz burada anlık
  // durumu güncelliyoruz — ayrıca parSw false yapıldığında art transform sıfırlanır.
  function bindParallax() {
    var parSw = el("parSw");
    if (!parSw) return;
    var saved = ST.settings.parallax;
    var on = (saved === undefined || saved === null) ? true : !!saved;
    parSw.setAttribute("aria-checked", on ? "true" : "false");
    if (!on) { var art = el("art"); if (art) art.style.transform = ""; }
  }

  function bindSettingsUi() {
    // RAM
    var ramInput = el("ram");
    if (ramInput) {
      ramInput.addEventListener("change", function () {
        persist({ ram_gb: parseFloat(ramInput.value) || 2, ram_mode: "manual" });
      });
    }
    document.addEventListener("click", function (e) {
      var p = e.target.closest(".ram-p");
      if (p && p.dataset.ram) persist({ ram_gb: parseFloat(p.dataset.ram) || 2, ram_mode: "manual" });
    });

    // Dil kalıcılığı
    var langMenu = el("langMenu");
    if (langMenu) {
      langMenu.addEventListener("click", function (e) {
        var opt = e.target.closest(".csel-opt");
        if (opt && opt.dataset.lang) persist({ language: opt.dataset.lang });
      });
    }

    // Güncelleme kanalı: Stable varsayılandır; Beta kullanıcı tarafından açıkça seçilir.
    var updateChannelSel = el("updateChannelSel");
    if (updateChannelSel) {
      updateChannelSel.value = ST.settings.update_channel === "beta" ? "beta" : "stable";
      updateChannelSel.addEventListener("change", function () {
        var channel = updateChannelSel.value === "beta" ? "beta" : "stable";
        // Kanalı diske yazmadan kontrol başlatma: ana süreç tercihi profiles.json'dan okur.
        ST.settings = mergeSettings(ST.settings, { update_channel: channel });
        clearTimeout(persistTimer);
        Promise.resolve(L.settings.save(ST.settings)).then(function (saved) {
          if (saved === false) throw new Error("Güncelleme kanalı tercihi kaydedilemedi.");
          window.toast && window.toast(channel === "beta"
            ? "Beta kanalı seçildi. Güncellemeler kontrol ediliyor; deneysel sürümlerde hata olabilir."
            : "Stable kanalı seçildi. Güncellemeler kontrol ediliyor.");
          return L.updates.check();
        }).then(function (result) {
          if (result && result.ok === false && result.error) {
            window.toast && window.toast("Güncelleme kontrolü başarısız: " + String(result.error).slice(0, 180));
          }
        }).catch(function (error) {
          window.toast && window.toast("Güncelleme kanalı değiştirilemedi: " + String(error && error.message || error).slice(0, 180));
        });
      });
    }

    // Java çalışma zamanları: özel kare dropdown, ana süreçte gerçekten bulunan
    // Java yollarını kullanır. Boş değer sürüme göre otomatik seçimdir.
    var javaSel = el("javaSel");
    // Başlangıçta gerekli Java indiriliyorsa listeleme onun bitmesini bekler;
    // böylece yeni kurulan Temurin çalışma zamanı menüden kaybolmaz.
    Promise.resolve(typeof javaReadyPromise !== "undefined" ? javaReadyPromise : null)
      .catch(function () { return null; })
      .then(function () { return L.java.listRuntimes(); })
      .then(function (rts) {
      if (!javaSel) return;
      rts = Array.isArray(rts) ? rts : [];
      var saved = String(ST.settings.java_path || "");
      var validSaved = saved && rts.some(function (r) { return r && r.path === saved; });
      javaSel.value = validSaved ? saved : "";
      ST.javaSel = javaSel.value || null;
      if (saved && !validSaved) persist({ java_path: "" });
      if (typeof window.setJavaSettingsOptions === "function") {
        window.setJavaSettingsOptions(rts, javaSel.value);
      }
    }).catch(function (error) {
      if (!javaSel) return;
      javaSel.value = "";
      ST.javaSel = null;
      if (typeof window.setJavaSettingsOptions === "function") window.setJavaSettingsOptions([], "");
      console.warn("[Lamanor] Java çalışma zamanları listelenemedi; Otomatik kullanılacak:", error);
    });
    if (javaSel) {
      javaSel.addEventListener("change", function () {
        ST.javaSel = javaSel.value || null;
        persist({ java_path: javaSel.value || "" });
        window.syncFbDiag && window.syncFbDiag();
      });
    }

    // Çözünürlük: gerçek monitörlerden üretilen seçenekleri kare dropdown'a aktar.
    var resSel = el("resSel");
    L.system.getDisplays().then(function (displays) {
      if (!resSel) return;
      displays = Array.isArray(displays) ? displays : [];
      var displayValues = displays.map(function (d) { return String(d.label || ((d.width || 0) + "×" + (d.height || 0))); });
      var savedRes = String(ST.settings.resolution || "");
      var hasSaved = savedRes === "Tam ekran" || displayValues.indexOf(savedRes) !== -1;
      var primary = displays.find(function (d) { return d && d.primary; }) || displays[0];
      var fallback = primary ? String(primary.label || ((primary.width || 0) + "×" + (primary.height || 0))) : "1920×1080";
      resSel.value = hasSaved ? savedRes : fallback;
      ST.resolution = resSel.value;
      if (typeof window.setResolutionSettingsOptions === "function") {
        window.setResolutionSettingsOptions(displays, resSel.value);
      }
    }).catch(function (error) {
      console.warn("[Lamanor] Ekran çözünürlükleri okunamadı; varsayılan seçenek kullanılacak:", error);
      if (resSel && typeof window.setResolutionSettingsOptions === "function") {
        resSel.value = "1920×1080";
        ST.resolution = resSel.value;
        window.setResolutionSettingsOptions([], resSel.value);
      }
    });
    if (resSel) {
      resSel.addEventListener("change", function () {
        ST.resolution = resSel.value || "";
        persist({ resolution: ST.resolution });
        if (ST.resolution) {
          L.graphics.applyResolution(ST.resolution).catch(function () {});
          window.toast && window.toast("Çözünürlük kaydedildi: " + ST.resolution);
        }
      });
    }

    // JVM argümanları
    var jargs = el("javaArgs");
    if (jargs) {
      if (ST.settings.java_args != null) jargs.value = ST.settings.java_args;
      jargs.addEventListener("change", function () { persist({ java_args: jargs.value || "" }); });
    }

    // Anahtar başlangıç durumları
    var bootSw = el("bootSw");
    if (bootSw) L.autoStart.get().then(function (on) { bootSw.setAttribute("aria-checked", on ? "true" : "false"); });

    var lowSw = el("lowGfxSw");
    if (lowSw) {
      var lowOn = ST.settings.lowGfx === true;
      lowSw.setAttribute("aria-checked", lowOn ? "true" : "false");
      document.body.classList.toggle("low-gfx", lowOn);
      var sg = el("sumGfx"); if (sg) sg.textContent = lowOn ? "D\u00fc\u015f\u00fck Grafik" : "Y\u00fcksek Kalite";
    }
    var hideSw = el("hideSw");
    if (hideSw) hideSw.setAttribute("aria-checked", ST.settings.minimize_on_launch === false ? "false" : "true");

    bindParallax();

    // Dil özetini ve başlangıç dilini uygula
    var lang = ST.settings.language || "T\u00fcrk\u00e7e";
    if (window.renderLangSel) window.renderLangSel(lang);
    var sl = el("sumLang"); if (sl) sl.textContent = lang;
    var ls = el("langSel"); if (ls) ls.value = lang;
    if (window.applyLanguage) window.applyLanguage(lang);
  }

  function applyRecommendedRam(sys) {
    if (!sys) {
      var failedMeta = el("ramSystemMeta");
      if (failedMeta) failedMeta.textContent = "Donanım analizi tamamlanamadı; kayıtlı RAM ayarın korundu. Launcher yeniden açıldığında tekrar denenecek.";
      return;
    }
    var rec = Math.max(2, Math.min(16, Number(sys.recommendedRamGb) || 2));
    ST.recommendedRamGb = rec;
    window.lamanorRecommendedRamGb = rec;
    var guide = document.querySelector(".ram-guide-row > span:first-child");
    if (guide) guide.innerHTML = "<b>Sistem önerisi:</b> " + rec + " GB (toplam " + Number(sys.totalRamGb || 0) + " GB)";
    var meta = el("ramSystemMeta");
    if (meta) {
      var scanned = sys.analyzedAt ? new Date(sys.analyzedAt) : new Date();
      var stamp = isNaN(scanned.getTime()) ? "şimdi" : scanned.toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" });
      var parts = ["Kullanılabilir " + Number(sys.freeRamGb || 0).toLocaleString("tr-TR", { maximumFractionDigits: 1 }) + " GB", String(sys.cpuModel || "CPU bilinmiyor"), String(sys.gpuModel || "GPU bilinmiyor"), "Son analiz: " + stamp];
      meta.textContent = parts.join(" · ");
    }
    window.lamanorSystemInfo = sys;
    document.querySelectorAll(".ram-p").forEach(function (b) { b.classList.remove("rec"); });
    var idealBtn = document.querySelector('.ram-p[data-ram="' + rec + '"]');
    if (idealBtn) idealBtn.classList.add("rec");
    var applyBtn = el("ramRecApply");
    if (applyBtn) applyBtn.textContent = "Sistem önerisini uygula (" + rec + " GB)";
  }

  // ── Java varlık kontrolü + otomatik indirme ─────────────────────────────
  // Launcher ilk açıldığında Java 21 yoksa arka planda indirir; kullanıcıya
  // açılış ekranında bilgi verir. İndirme bitince splash kapanır.
  function checkAndEnsureJava() {
    var splashStatus = el("splashStatus");
    var splashFill   = el("splashFill");

    // Önce sistem analizinden Java var mı bak (find-java hızlıdır)
    return L.java.find().then(function (found) {
      if (found) {
        // Java var — normal akış
        if (splashStatus) splashStatus.textContent = "Lamanor Launcher Başlatılıyor...";
        return;
      }
      // Java yok — açılış ekranında göster
      if (splashStatus) splashStatus.textContent = "Gerekli dosyalar kuruluyor (Java 21)...";
      if (splashFill) splashFill.style.width = "5%";

      // Splash ekranının kapanmasını engelle
      var splashEl = el("launchSplash");
      if (splashEl) splashEl.classList.remove("is-done");

      return L.java.ensure(21).then(function (res) {
        if (res && res.ok) {
          if (splashStatus) splashStatus.textContent = "Java " + res.major + " kuruldu. Hazırlanıyor...";
          if (splashFill) splashFill.style.width = "100%";
          window.toast && window.toast("Java 21 otomatik kuruldu — artık oyun başlatılabilir!");
          // Splash kapansın
          setTimeout(function () { if (splashEl) splashEl.classList.add("is-done"); }, 500);
        } else {
          if (splashStatus) splashStatus.textContent = "Java kurulamadı: " + ((res && res.error) || "bağlantı sorunu");
          if (splashEl) setTimeout(function () { splashEl.classList.add("is-done"); }, 1500);
        }
      }).catch(function (e) {
        if (splashStatus) splashStatus.textContent = "Java indirilemedi: " + ((e && e.message) || "");
        if (splashEl) setTimeout(function () { splashEl.classList.add("is-done"); }, 1500);
      });
    }).catch(function () {
      if (splashStatus) splashStatus.textContent = "Lamanor Launcher Başlatılıyor...";
    });
  }

  // ── Arka plan modu / tepsi ───────────────────────────────────────────────
  function syncBackgroundModeUi(active) {
    ST.settings.backgroundMode = active;
    persist({ backgroundMode: active });
    if (!active && window.toast) window.toast("Arka plan modu kapat\u0131ld\u0131");
    else if (active && window.toast) window.toast("Arka plan modu a\u00e7\u0131ld\u0131 \u2014 simgeler alan\u0131na eklendi");
  }

  // Arka plan modunu doğrudan "X" kapat butonuyla değil, yalnızca Ayarlar'dan
  // aç/kapat. Launcher kapatma butonu: backgroundMode açıksa gizle, kapalıysa çık.
  // Bu "backgroundMode" toggle butonu arayüzde ileride eklenebilir;
  // şimdilik profiles.json'daki backgroundMode değerini başlangıçta oku ve uygula.
  function applyBackgroundModeFromSettings() {
    if (ST.settings.backgroundMode === true) {
      L.backgroundMode.set(true).catch(function () {});
    }
  }

  // ── Capture-fazlı yakalayıcı ─────────────────────────────────────────────
  var INTERCEPT = {
    clearCache:   function ()    { clearCacheReal(); },
    repairBtn:    function (btn) { repairReal(btn); },
    fbSendBtn:    function ()    { sendFeedbackReal(); },
    psave:        function () {
      var n = (el("pni") && el("pni").value.trim()) || "";
      if (!/^[A-Za-z0-9_]{3,16}$/.test(n)) { var pe = el("perr"); if (pe) pe.classList.add("bad"); return; }
      window.setName && window.setName(n);
      persist({ last_username: n });
      var pm = el("pm"); if (pm) pm.classList.remove("on");
      window.toast && window.toast("Oyuncu ad\u0131n " + n + " olarak kaydedildi");
    },
    pclear:       function () {
      window.setName && window.setName("");
      persist({ last_username: "" });
      var pm = el("pm"); if (pm) pm.classList.remove("on");
      window.toast && window.toast("Kullan\u0131c\u0131 ad\u0131 kald\u0131r\u0131ld\u0131");
    },
    ramRecApply:  function () {
      var rec = ST.recommendedRamGb || window.lamanorRecommendedRamGb || 2;
      window.setRam && window.setRam(rec, false);
      persist({ ram_gb: rec, ram_mode: "auto" });
      window.toast && window.toast("Bellek sistem önerisi olan " + rec + " GB değerine ayarlandı");
    },
    ramWarnAccept: function () {
      window.ramWarnAck = true;
      var m = el("ramWarnModal"); if (m) m.classList.remove("on");
      persist({ ram_gb: parseFloat((el("ram") && el("ram").value) || "2") || 2, ram_mode: "manual" });
      window.toast && window.toast("Y\u00fcksek bellek uyard\u0131s\u0131 onayland\u0131");
    },
    ramWarnRevert: function () {
      window.ramWarnAck = false;
      var m = el("ramWarnModal"); if (m) m.classList.remove("on");
      var rec = ST.recommendedRamGb || window.lamanorRecommendedRamGb || 2;
      window.setRam && window.setRam(rec, false);
      persist({ ram_gb: rec, ram_mode: "auto" });
      window.toast && window.toast("Bellek sistem önerisi olan " + rec + " GB değerine düşürüldü");
    },
    // Ayar anahtarları
    bootSw: function (btn) {
      var on = toggleSwitch(btn);
      L.autoStart.set(on).then(function (res) {
        if (res && res.ok) {
          window.toast && window.toast(on ? "Bilgisayar a\u00e7\u0131l\u0131\u015f\u0131nda ba\u015flatma a\u00e7\u0131ld\u0131" : "Bilgisayar a\u00e7\u0131l\u0131\u015f\u0131nda ba\u015flatma kapat\u0131ld\u0131");
        } else { toggleSwitch(btn); window.toast && window.toast("Otomatik ba\u015flatma ayar\u0131 de\u011fi\u015ftirilemedi"); }
      });
    },
    lowGfxSw: function (btn) {
      var on = toggleSwitch(btn);
      document.body.classList.toggle("low-gfx", on);
      var sg = el("sumGfx"); if (sg) sg.textContent = on ? "D\u00fc\u015f\u00fck Grafik" : "Y\u00fcksek Kalite";
      persist({ lowGfx: on });
      L.graphics.applySettings(on).then(function () {
        window.toast && window.toast(on ? "D\u00fc\u015f\u00fck grafik modu a\u00e7\u0131ld\u0131" : "Y\u00fcksek kalite modu a\u00e7\u0131ld\u0131");
      });
      window.syncFbDiag && window.syncFbDiag();
    },
    hideSw: function (btn) {
      var on = toggleSwitch(btn);
      persist({ minimize_on_launch: on });
      window.toast && window.toast(on ? "Oyun a\u00e7\u0131l\u0131nca launcher gizlenecek" : "Oyun a\u00e7\u0131l\u0131nca launcher a\u00e7\u0131k kalacak");
    },
    parSw: function (btn) {
      var on = toggleSwitch(btn);
      persist({ parallax: on });
      // parallax kapatıldığında arka planı sıfırla
      if (!on) { var art = el("art"); if (art) art.style.transform = ""; }
      window.toast && window.toast(on ? "Arka plan hareketi a\u00e7\u0131ld\u0131" : "Arka plan hareketi kapat\u0131ld\u0131");
    },
    // Klasör butonları
    openGameDirBtn: function () {
      L.folders.openGameDir().then(function (r) {
        window.toast && window.toast(r && r.ok ? "Ana oyun dizini açıldı" : "Oyun dizini açılamadı: " + ((r && r.error) || "Bilinmeyen hata"));
      }).catch(function (e) { window.toast && window.toast("Oyun dizini açılamadı: " + e.message); });
    },
    openModsDirsBtn: function () {
      L.folders.openModsDir(String(window.cur&&window.cur.v||""),String(window.cur&&window.cur.l||"Vanilla")).then(function (r) {
        window.toast && window.toast(r && r.ok ? "Modlar ve ekran görüntüleri klasörleri açıldı" : "Klasörler açılamadı: " + ((r && (r.errors || []).join(", ")) || "Bilinmeyen hata"));
      }).catch(function (e) { window.toast && window.toast("Klasörler açılamadı: " + e.message); });
    },
    openSavesDirBtn: function () {
      L.folders.openSavesDir().then(function (r) {
        window.toast && window.toast(r && r.ok ? "Kaydedilmiş dünyalar klasörü açıldı" : "Dünyalar klasörü açılamadı: " + ((r && r.error) || "Bilinmeyen hata"));
      }).catch(function (e) { window.toast && window.toast("Dünyalar klasörü açılamadı: " + e.message); });
    },
    // Pencere kontrolleri
    winMinBtn: function () {
      document.body.classList.add("is-minimized");
      L.win.minimize();
    },
    winRestoreBtn: function () {
      document.body.classList.remove("is-minimized");
      L.win.restore();
    },
    winMaxBtn: function () {
      L.win.maximize().then(function (result) {
        if (result && result.ok) {
          window.winMaxed = !!result.maximized;
          document.body.classList.toggle("is-windowed", !window.winMaxed);
          window.syncMaxIcon && window.syncMaxIcon();
        }
      }).catch(function () {});
    },
    winCloseBtn: function () {
      document.body.classList.remove("is-minimized");
      // Arka plan modu açıksa gizle, değilse kapat
      if (ST.settings.backgroundMode) {
        document.body.classList.add("is-closed");
        L.win.close(); // main.js'te backgroundMode açıksa gizleniyor
      } else {
        document.body.classList.add("is-closed");
        L.win.close();
      }
    },
    ncreate: function () {
      var name   = (el("nn") && el("nn").value.trim()) || "";
      var vid    = (el("nv") && el("nv").value) || (window.VS && window.VS[0]) || "";
      var loader = (el("nl") && el("nl").value) || "Vanilla";
      var icon   = window.selIco || "grass";
      if (!vid) { window.toast && window.toast("\u00d6nce bir Minecraft s\u00fcr\u00fcm\u00fc se\u00e7"); return; }
      installAndCreate(vid, name || vid, loader, icon);
    },
  };

  // Kurulum satırındaki klasör ikonu tıklamasını yakala (data-vdir="<vid>")
  function handleVersionDirOpen(vid) {
    if (!vid || !L.folders || typeof L.folders.openVersionDir !== "function") {
      window.toast && window.toast("Sürüm klasörü açma servisi kullanılamıyor");
      return;
    }
    L.folders.openVersionDir(vid).then(function (result) {
      if (result && result.ok) window.toast && window.toast(vid + " klasörü açıldı");
      else window.toast && window.toast("Sürüm klasörü açılamadı: " + ((result && result.error) || "Bilinmeyen hata"));
    }).catch(function (e) { window.toast && window.toast("Sürüm klasörü açılamadı: " + ((e && e.message) || e)); });
  }

  // Capture-fazlı global tıklama dinleyicisi
  document.addEventListener("click", function (e) {
    // Düzenleme indeksini sakla (overlay base tarafından açılıyor)
    var editBtn = e.target.closest("[data-skedit]");
    if (editBtn) ST.editIdx = parseInt(editBtn.getAttribute("data-skedit"), 10);

    var btn = e.target.closest("button");
    if (btn) {
      var id = btn.id;
      if (INTERCEPT[id]) {
        e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation();
        try { INTERCEPT[id](btn); } catch (err) { console.error("[Lamanor]", err); }
        return;
      }
      var d = btn.dataset || {};

      // Kurulum klasörü ikonu (ib butonu, data-vdir)
      if (d.vdir) {
        e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation();
        handleVersionDirOpen(d.vdir);
        return;
      }

      // Kurulum "Oyna" butonu (data-play)
      if (d.play != null) {
        e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation();
        var entry = window.IN[parseInt(d.play, 10)];
        if (entry) {
          window.cur = entry; persistCurrentSelection();
          window.renderBar && window.renderBar();
          window.renderInst && window.renderInst();
          window.show && window.show("home");
          launch();
        }
        return;
      }

      // Kurulum sil (data-del)
      if (d.del != null) {
        e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation();
        var di = parseInt(d.del, 10);
        var ditem = window.IN[di];
        if (!ditem) return;
        if (window.IN.length <= 1) { window.toast && window.toast("Son kurulum silinemez"); return; }
        window.IN.splice(di, 1);
        if (window.cur === ditem) window.cur = window.IN[0];
        var dmetas = (ST.settings.installations || []).filter(function (m) { return m.vid !== ditem.v; });
        persist({ installations: dmetas }); ST.settings.installations = dmetas;
        window.renderBar  && window.renderBar();
        window.renderInst && window.renderInst();
        window.toast && window.toast(ditem.n + " kurulumu listeden kald\u0131r\u0131ld\u0131 (oyun dosyalar\u0131 korunur)");
        return;
      }
    }
    setTimeout(persistCurrentSelection, 0);
  }, true);

  // Kurulum satırına tıklayarak seçme (data-inst-row): seçimi koru
  document.addEventListener("click", function (e) {
    var row = e.target.closest("[data-inst-row]");
    if (row) persistCurrentSelection();
  });

  // Geri bildirim görsel eki: dosya gerçekten okunur, boyut/tür doğrulanır.
  // Index tarafındaki eski change handler dosya input'unu erken temizlediği için
  // kaldırıldı; ekin tek sahibi bu bloktur.
  var fbFileIn = el("fbFileIn");
  if (fbFileIn) {
    fbFileIn.addEventListener("change", function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      var allowedTypes = ["image/png", "image/jpeg", "image/webp"];
      if (allowedTypes.indexOf(String(f.type || "").toLowerCase()) === -1) {
        window.toast && window.toast("Yalnızca PNG, JPG veya WEBP görseli ekleyebilirsin.");
        e.target.value = "";
        return;
      }
      if (f.size > 2 * 1024 * 1024) {
        window.toast && window.toast("Görsel en fazla 2 MB olabilir.");
        e.target.value = "";
        return;
      }
      var reader = new FileReader();
      ST.fbImagePending = true;
      reader.onload = function (ev) {
        ST.fbImagePending = false;
        var dataUrl = String(ev.target && ev.target.result || "");
        if (!/^data:image\/(png|jpeg|webp);base64,/i.test(dataUrl)) {
          window.toast && window.toast("Görsel okunamadı. PNG, JPG veya WEBP deneyin.");
          return;
        }
        ST.fbImage = dataUrl;
        ST.fbImageName = String(f.name || "ekran_goruntusu.png").replace(/[<>\"']/g, "_").slice(0, 100);
        if (window.fbState) {
          window.fbState.files = [ST.fbImageName];
          window.renderFbFiles && window.renderFbFiles();
        }
        window.toast && window.toast("Görsel geri bildirime eklendi.");
      };
      reader.onerror = function () {
        ST.fbImage = null; ST.fbImageName = ""; ST.fbImagePending = false;
        window.toast && window.toast("Görsel dosyası okunamadı.");
      };
      reader.readAsDataURL(f);
      e.target.value = "";
    });
  }
  window.removeFeedbackAttachment = function () {
    ST.fbImage = null; ST.fbImageName = ""; ST.fbImagePending = false;
    if (fbFileIn) fbFileIn.value = "";
  };

  // Güncelleme rozetini gerçek sürüme çek (sahte güncelleme yok)
  try {
    if (window.launcherState) {
      window.launcherState.ver = L.LAUNCHER_VERSION || window.launcherState.ver;
      window.launcherState.nextVer = window.launcherState.ver;
      window.launcherState.updateAvailable = false;
      window.syncLauncherUpdateUI && window.syncLauncherUpdateUI();
    }
  } catch (e) {}

  // ── Sekme geçişi override (index.html içindeki show() ile uyumlu) ─────────
  var origShow = window.show;
  window.show = function (v) {
    origShow && origShow(v);
  };

  // Kurulumlar sekmesine girince dosya boyutlarını tazele
  document.addEventListener("click", function (e) {
    var b = e.target.closest('button[data-v="inst"]');
    if (!b) return;
    L.versions.getInstalled().then(function (installed) {
      installed.forEach(function (iv) {
        window.IN.forEach(function (entry) { if (entry.v === iv.id && iv.size) entry.sz = iv.size; });
      });
      window.renderInst && window.renderInst();
    }).catch(function () {});
  });

  // ── Başlatma dizisi ──────────────────────────────────────────────────────
  bindLauncherEvents();
  bindSkinUploadCapture();

  // Donanım analizini Minecraft sürüm manifestinden bağımsız başlat.
  // Ağ yavaş olsa bile sistem RAM önerisi hazır olur.
  var systemAnalysisPromise = L.system.analyze().catch(function () { return null; });

  // ── Java varlık kontrolü (ilk açılış): yoksa aç.ek. ekranında kur ──────
  var javaReadyPromise = checkAndEnsureJava();

  var launcherReadyPromise = initVersionsAndInstalls().then(function (ctx) {
    // Kullanıcı adı
    window.setName && window.setName(ST.settings.last_username || "");

    // RAM + sistem analizi
    var ramGb = Number(ST.settings.ram_gb) || 6;
    systemAnalysisPromise.then(function (sys) {
      applyRecommendedRam(sys);
      // Otomatik mod her açılışta yeniden ölçülür. Ölçüm başarısızsa kayıtlı
      // miktar korunur; manuel modda da kullanıcının tercihi değiştirilmez.
      if (sys && ST.settings.ram_mode !== "manual") {
        ramGb = Math.max(2, Math.min(16, Number(sys.recommendedRamGb) || ramGb));
        persist({ ram_gb: ramGb, ram_mode: "auto" });
      }
      window.setRam && window.setRam(ramGb, false);
    }).catch(function (error) {
      var failedMeta = el("ramSystemMeta");
      if (failedMeta) failedMeta.textContent = "Donanım analizi başarısız: " + (error && error.message || "bilinmeyen hata") + ". Kayıtlı RAM ayarın korundu.";
      window.setRam && window.setRam(ramGb, false);
    });

    // Ayar kontrolleri
    bindSettingsUi();
    refreshCacheSize();
    loadPlaytimeReal();

    // Bugünü seçili gün yap
    var jsDay = new Date().getDay();
    window.selDay = jsDay === 0 ? 6 : jsDay - 1;

    // Geri bildirim geçmişini yükle
    if (window.fbState) {
      window.fbState.history = (ST.settings.feedback_history || []).map(function (h) {
        return { ref: h.ref, subj: h.subj, cat: h.cat, time: h.time };
      });
      window.renderFbHist && window.renderFbHist();
    }

    // Arka plan modunu uygula (ilk açılışta tepsi simgesi)
    applyBackgroundModeFromSettings();

    // Skin listesini kur (9 varsayılan ana süreçte tohumlanmış olmalı)
    return window.loadSkinLibrary ? window.loadSkinLibrary(true) : Promise.resolve();
  }).then(function () {
    return window.loadInstalledMods ? window.loadInstalledMods() : Promise.resolve();
  }).catch(function (e) {
    console.error("[Lamanor] k\u00f6pr\u00fc ba\u015flatma hatas\u0131:", e);
    window.toast && window.toast("Sistem verileri y\u00fcklenirken hata olu\u015ftu");
  });
  Promise.allSettled([javaReadyPromise, launcherReadyPromise]).then(function () {
    if (window.finishLaunchSplash) window.finishLaunchSplash();
  });

  // preload'a openVersionDir ekliyoruz yoksa klasör açma düşse diye fallback
  if (L.folders && !L.folders.openVersionDir) {
    L.folders.openVersionDir = function (vid) {
      return window.lanor && window.lanor.__invoke
        ? window.lanor.__invoke("open-version-dir", vid)
        : Promise.resolve({ ok: false });
    };
  }

})();
