'use strict';

// Reliable local Release Studio supervisor. This deliberately avoids
// Get-NetTCPConnection/Get-CimInstance and complex PowerShell -Command quoting.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const SERVER_FILE = path.join(ROOT, 'update-server.js');
const CONFIG_FILE = path.join(ROOT, 'release-config.json');
const HOST = '127.0.0.1';
const PORT = 43173;
const BASE_URL = `http://${HOST}:${PORT}`;
const HEALTH_URL = `${BASE_URL}/api/health`;
const LOG_FILE = path.join(os.tmpdir(), 'Lamanor-Release-Studio.log');
const ERROR_LOG_FILE = path.join(os.tmpdir(), 'Lamanor-Release-Studio-error.log');
const STARTUP_TIMEOUT_MS = 25_000;
const HEALTH_TIMEOUT_MS = 1_500;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function writeRunLog(message) {
  const line = `[${new Date().toISOString()}] ${message}${os.EOL}`;
  fs.appendFileSync(LOG_FILE, line, 'utf8');
}

function readTail(file, maxBytes = 16 * 1024) {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const stat = fs.fstatSync(fd);
      const length = Math.min(stat.size, maxBytes);
      const buffer = Buffer.alloc(length);
      fs.readSync(fd, buffer, 0, length, Math.max(0, stat.size - length));
      return buffer.toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return '(gunluk henuz olusturulmadi)';
  }
}

function validateLocalFiles() {
  if (!fs.existsSync(SERVER_FILE)) {
    throw new Error(`update-server.js bulunamadi: ${SERVER_FILE}`);
  }
  if (!fs.existsSync(path.join(ROOT, 'update-studio.html'))) {
    throw new Error(`update-studio.html bulunamadi: ${path.join(ROOT, 'update-studio.html')}`);
  }
  if (!fs.existsSync(CONFIG_FILE)) {
    throw new Error(`release-config.json bulunamadi: ${CONFIG_FILE}. Once update.bat ayar adimini tamamlayin.`);
  }
  let config;
  try {
    config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch (error) {
    throw new Error(`release-config.json JSON olarak okunamadi: ${error.message}`);
  }
  if (config.owner !== 'Dufiyy' || config.repo !== 'Lamanor-Launcher') {
    throw new Error(`release-config.json beklenen depoya ayarli degil. Beklenen: Dufiyy/Lamanor-Launcher; bulunan: ${config.owner || '(bos)'}/${config.repo || '(bos)'}`);
  }
}

function requestHealth(timeoutMs = HEALTH_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const request = http.get(HEALTH_URL, { timeout: timeoutMs, headers: { Host: `${HOST}:${PORT}` } }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(body); } catch { /* A different service may own the port. */ }
        resolve({ reachable: true, statusCode: response.statusCode, body, json });
      });
    });
    request.setTimeout(timeoutMs, () => request.destroy(Object.assign(new Error('Health kontrolu zaman asimina ugradi.'), { code: 'ETIMEDOUT' })));
    request.on('error', (error) => resolve({ reachable: false, error }));
  });
}

function isLamanorHealth(result) {
  return Boolean(result && result.reachable && result.statusCode === 200 && result.json &&
    result.json.ok === true && result.json.service === 'Lamanor Release Studio');
}

function findLegacyWindowsStudioPid() {
  // netstat is part of Windows and avoids the optional NetTCPIP PowerShell module.
  const netstat = spawnSync('netstat.exe', ['-ano', '-p', 'tcp'], {
    encoding: 'utf8', windowsHide: true, timeout: 5_000
  });
  if (netstat.error || netstat.status !== 0) return null;
  const pids = new Set();
  for (const line of String(netstat.stdout || '').split(/\r?\n/)) {
    const match = line.match(/^\s*TCP\s+(\S+)\s+\S+\s+LISTENING\s+(\d+)\s*$/i);
    if (match && match[1].toLowerCase().endsWith(`:${PORT}`)) pids.add(Number(match[2]));
  }
  if (pids.size !== 1) return null;
  const pid = [...pids][0];
  // Inspect the exact process owning the Lamanor-only port before terminating it.
  const ps = [
    '$ErrorActionPreference="Stop";',
    `$p=Get-CimInstance Win32_Process -Filter "ProcessId = ${pid}" -ErrorAction SilentlyContinue;`,
    `if(-not $p){$p=Get-WmiObject Win32_Process -Filter "ProcessId = ${pid}" -ErrorAction SilentlyContinue;}`, 
    'if($p){[Console]::WriteLine(($p.Name + "`t" + $p.CommandLine))}'
  ].join('');
  const info = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', ps], {
    encoding: 'utf8', windowsHide: true, timeout: 8_000
  });
  if (info.error || info.status !== 0) return null;
  const output = String(info.stdout || '').trim();
  const tab = output.indexOf('\t');
  if (tab < 0) return null;
  const name = output.slice(0, tab).trim();
  const commandLine = output.slice(tab + 1).trim();
  if (name.toLowerCase() !== 'node.exe' || !/update-server\.js/i.test(commandLine)) return null;
  return pid;
}

function startServer() {
  return new Promise((resolve, reject) => {
    let stdoutFd;
    let stderrFd;
    try {
      stdoutFd = fs.openSync(LOG_FILE, 'a');
      stderrFd = fs.openSync(ERROR_LOG_FILE, 'a');
      const child = spawn(process.execPath, [
        '--trace-uncaught',
        '--unhandled-rejections=strict',
        SERVER_FILE
      ], {
        cwd: ROOT,
        windowsHide: true,
        detached: true,
        stdio: ['ignore', stdoutFd, stderrFd]
      });
      child.once('error', reject);
      child.once('spawn', () => {
        child.unref();
        resolve(child);
      });
    } catch (error) {
      reject(error);
    } finally {
      if (Number.isInteger(stdoutFd)) fs.closeSync(stdoutFd);
      if (Number.isInteger(stderrFd)) fs.closeSync(stderrFd);
    }
  });
}

async function waitForServer(child) {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const health = await requestHealth();
    if (isLamanorHealth(health)) return health;
    if (health.reachable) {
      throw new Error(`127.0.0.1:${PORT} portunda baska bir HTTP servisi yanit veriyor (HTTP ${health.statusCode}). Guvenlik icin o islem kapatilmadi. Lamanor icin baska bir port ayarlanmali veya portu kullanan uygulama kapatilmali.`);
    }
    if (child && child.exitCode !== null) {
      throw new Error(`Yayin sunucusu baslangicta kapandi (exit code: ${child.exitCode}).`);
    }
    if (child && child.signalCode) {
      throw new Error(`Yayin sunucusu baslangicta sonlandirildi (signal: ${child.signalCode}).`);
    }
    await wait(350);
  }
  throw new Error(`Yayin sunucusu ${STARTUP_TIMEOUT_MS / 1000} saniye icinde /api/health yaniti vermedi.`);
}

async function main() {
  fs.appendFileSync(ERROR_LOG_FILE, `${os.EOL}[${new Date().toISOString()}] --- yeni baslatma denemesi ---${os.EOL}`, 'utf8');
  validateLocalFiles();

  const existing = await requestHealth();
  if (isLamanorHealth(existing)) {
    const existingRoot = typeof existing.json.root === 'string' ? path.resolve(existing.json.root) : '';
    const sameProject = existingRoot && (process.platform === 'win32'
      ? existingRoot.toLowerCase() === ROOT.toLowerCase()
      : existingRoot === ROOT);
    const existingPid = Number(existing.json.pid);

    let pidToStop = sameProject && Number.isSafeInteger(existingPid) && existingPid > 0 ? existingPid : null;
    if (!pidToStop && process.platform === 'win32') pidToStop = findLegacyWindowsStudioPid();
    if (!pidToStop) {
      throw new Error(`43173 portunda eski veya farkli bir Lamanor sunucusu bulunuyor; sahip surecin update-server.js oldugu guvenle dogrulanamadi. Baska uygulamayi otomatik kapatmadim. Komut Istemi'nde 'netstat -ano | findstr :43173' ile PID'yi bulun; yalnizca node.exe ve update-server.js oldugunu dogruladiktan sonra 'taskkill /PID <PID> /F' komutunu calistirin.`);
    }

    writeRunLog(`Ayni Release Studio portundaki dogrulanmis eski Node sunucusu kapatiliyor. PID: ${pidToStop}`);
    try { process.kill(pidToStop); }
    catch (error) { throw new Error(`Eski Lamanor Release Studio PID ${pidToStop} kapatilamadi: ${error.message}`); }

    const stopDeadline = Date.now() + 8_000;
    let stopped = false;
    while (Date.now() < stopDeadline) {
      const probe = await requestHealth(500);
      if (!probe.reachable) { stopped = true; break; }
      await wait(200);
    }
    if (!stopped) throw new Error(`Eski Release Studio sureci (PID ${pidToStop}) 8 saniye icinde portu birakmadi. Bilgisayari yeniden baslatmadan once PID'yi gorev yoneticisinden kapatip tekrar deneyin.`);
  } else if (existing.reachable) {
    throw new Error(`127.0.0.1:${PORT} portunu Lamanor Release Studio olmayan bir HTTP uygulamasi kullaniyor (HTTP ${existing.statusCode}). Baska uygulamayi otomatik kapatmadim; portu bosaltin veya Lamanor portunu degistirin.`);
  }

  writeRunLog(`Release Studio baslatiliyor. Proje: ${ROOT}; Node: ${process.version}; PID: ${process.pid}`);
  const child = await startServer();
  writeRunLog(`Sunucu alt sureci baslatildi. PID: ${child.pid}`);

  try {
    await waitForServer(child);
  } catch (error) {
    // A failed health check must not leave a detached, half-started process behind.
    try { if (child && child.pid) process.kill(child.pid); } catch { /* It may already have exited. */ }
    await wait(300);
    throw error;
  }

  console.log(`[OK] Yayin sunucusu hazir: ${BASE_URL}/`);
  console.log(`[OK] Health kontrolu: ${HEALTH_URL}`);
  console.log(`[BILGI] Sunucu gunlugu: ${LOG_FILE}`);
  console.log(`[BILGI] Hata gunlugu: ${ERROR_LOG_FILE}`);
}

main().catch((error) => {
  console.error(`[HATA] Release Studio baslatilamadi: ${error.message}`);
  console.error(`\n--- Sunucu standart ciktisi (${LOG_FILE}) ---\n${readTail(LOG_FILE)}`);
  console.error(`\n--- Sunucu hata ciktisi (${ERROR_LOG_FILE}) ---\n${readTail(ERROR_LOG_FILE)}`);
  process.exitCode = 1;
});
