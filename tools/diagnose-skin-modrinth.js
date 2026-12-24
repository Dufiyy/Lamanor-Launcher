#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const pkg = require("../package.json");
const buildId = "0.1.2-patch38-elyby-uuid-isolation";
const appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
const appRoot = path.join(appData, "Lamanor Launcher", "data");
const skinDir = path.join(appRoot, "skins");
const profilesRoot = path.join(appRoot, "skin-profiles");
const mcDir = path.join(appData, ".minecraft");
const jarPath = path.join(appRoot, "lamanor-local-skin-runtime.jar");
const logPath = path.join(appData, "Lamanor Launcher", "logs", "lamanor.log");
function out(label, value) { console.log(`${label}: ${value}`); }
function inspectPng(file) {
  const buf = fs.readFileSync(file);
  const signature = Buffer.from([137,80,78,71,13,10,26,10]);
  const valid = buf.length >= 100 && buf.subarray(0,8).equals(signature) && buf.readUInt32BE(16) === 64 && buf.readUInt32BE(20) === 64;
  return { valid, bytes: buf.length, width: buf.length >= 24 ? buf.readUInt32BE(16) : null, height: buf.length >= 24 ? buf.readUInt32BE(20) : null, sha256: crypto.createHash("sha256").update(buf).digest("hex") };
}
(async () => {
  console.log("LAMANOR SKIN / MODRINTH READ-ONLY DIAGNOSTICS (CLASSPATH JAR MODE)");
  out("Package version", pkg.version);
  out("Diagnostic build", buildId);
  out("Project folder", path.resolve(__dirname, ".."));
  out("AppData", appData);
  out("Skin directory", skinDir);
  // PATCH38: inspect identity-scoped records instead of the retired global active_skin.json.
  let profileRecords = [];
  for (const provider of ["ely.by", "littleskin", "microsoft", "offline"]) {
    const providerDir = path.join(profilesRoot, provider);
    let files = [];
    try { files = fs.readdirSync(providerDir).filter(name => /^[a-f0-9]{64}\.json$/i.test(name)); } catch (_) {}
    for (const file of files) {
      try {
        const record = JSON.parse(fs.readFileSync(path.join(providerDir, file), "utf8"));
        const identity = record && record.identity || {};
        const skin = record && record.skin || {};
        if (record.schemaVersion !== 1 || identity.providerId !== provider || !identity.uuid || !skin.sha256) continue;
        profileRecords.push({ provider, uuid: String(identity.uuid), username: String(identity.username || "?"), name: String(skin.name || "?"), model: String(skin.model || "classic"), sha256: String(skin.sha256), updatedAt: String(skin.updatedAt || ""), file: path.join(providerDir, file) });
      } catch (_) {}
    }
  }
  profileRecords.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  out("Identity-scoped skin records", profileRecords.length);
  for (const record of profileRecords.slice(0, 40)) {
    console.log(`  ${record.provider} | ${record.username} | UUID=${record.uuid} | ${record.name} | ${record.model} | sha256=${record.sha256.slice(0,16)} | ${record.file}`);
  }
  out("Legacy global active_skin.json", fs.existsSync(path.join(appRoot, "active_skin.json")) ? "exists but ignored" : "not found");
  let skins = [];
  try { skins = fs.readdirSync(skinDir).filter(f => f.toLowerCase().endsWith(".png")); } catch (_) {}
  out("Stored PNG skins", skins.length);
  for (const name of skins.slice(0, 30)) {
    try {
      const info = inspectPng(path.join(skinDir, name));
      console.log(`  ${info.valid ? "OK" : "INVALID"} ${name} | ${info.width}x${info.height} | ${info.bytes} bytes | sha256=${info.sha256.slice(0,16)}`);
      if (active && String(active.name).trim().replace(/ /g, "_").replace(/[^A-Za-z0-9_.-]/g, "_").toLowerCase() === name.replace(/\.png$/i, "").toLowerCase()) {
        out("Selected file matches active name", info.sha256 === activeHash ? "YES" : "NO");
      }
    } catch (e) { console.log(`  ERROR ${name}: ${e.message}`); }
  }
  let jarMeta = null;
  let textureCount = 0, textureMatches = 0;
  try {
    if (fs.existsSync(jarPath)) {
      const AdmZip = require("adm-zip");
      const zip = new AdmZip(jarPath);
      const entries = zip.getEntries();
      for (const entry of entries) {
        const name = entry.entryName;
        if (name.endsWith(".png") && name.includes("textures/entity")) {
          textureCount++;
          const bytes = entry.getData();
          if (profileRecords.some(record => record.sha256 === crypto.createHash("sha256").update(bytes).digest("hex"))) textureMatches++;
        } else if (name === "pack.mcmeta") {
          try { jarMeta = JSON.parse(entry.getData().toString("utf8")); } catch (_) {}
        }
      }
    }
  } catch (_) {}
  out("Local skin runtime JAR", fs.existsSync(jarPath) ? "exists" : "missing");
  out("JAR metadata", jarMeta ? "unexpected pack metadata present" : "not used (runtime classpath archive)");
  out("JAR skin texture files", textureCount);
  out("Textures matching a saved UUID skin SHA-256", textureMatches);
  let options = "";
  try { options = fs.readFileSync(path.join(mcDir, "options.txt"), "utf8"); } catch (_) {}
  const resourceLine = options.split(/\r?\n/).find(x => x.startsWith("resourcePacks:")) || "";
  out("options.txt has resourcePacks", resourceLine ? "YES" : "NO");
  out("Launcher log", fs.existsSync(logPath) ? logPath : "not found");
  const modsDir = path.join(mcDir, "mods");
  let forbiddenArtifacts = [];
  try { forbiddenArtifacts = fs.readdirSync(modsDir).filter(name => /^(AktifGorunum|LamanorSkin)(?:[-_.].*)?\.(?:jar|zip)$/i.test(name)); } catch (_) {}
  out("Legacy AktifGorunum/LamanorSkin mod files", forbiddenArtifacts.length ? forbiddenArtifacts.join(", ") : "none");
  console.log("\nMODRINTH API TEST (Sodium, project_type=mod, no local game-version filter)");
  try {
    const params = new URLSearchParams({ query: "Sodium", limit: "10", offset: "0", index: "relevance", facets: JSON.stringify([["project_type:mod"]]) });
    const response = await fetch(`https://api.modrinth.com/v2/search?${params}`, {
      headers: { "User-Agent": `Dufiyy/Lamanor-Launcher/${pkg.version} (contact@lamanor.net)`, "Accept": "application/json" },
      signal: AbortSignal.timeout(15000)
    });
    out("Modrinth HTTP status", response.status);
    out("Modrinth rate-limit remaining", response.headers.get("x-ratelimit-remaining") || "header unavailable");
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.description || payload.error || `HTTP ${response.status}`);
    out("Modrinth total_hits", Number(payload.total_hits) || 0);
    for (const hit of (Array.isArray(payload.hits) ? payload.hits.slice(0,10) : [])) console.log(`  ${hit.title} | project=${hit.project_id} | author=${hit.author}`);
  } catch (e) {
    out("Modrinth API test failed", e.message || String(e));
  }
  console.log("\nNot: Bu tanılama yalnızca okur; dosya, oyun ayarı veya GitHub içeriği değiştirmez.");
})().catch(e => { console.error(e.stack || e); process.exitCode = 1; });