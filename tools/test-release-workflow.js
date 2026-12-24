'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const release = fs.readFileSync(path.join(root, '.github/workflows/publish-release.yml'), 'utf8');
const ci = fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const server = fs.readFileSync(path.join(root, 'update-server.js'), 'utf8');

assert.match(release, /workflow_dispatch:/, 'Yayın akışı manuel başlatılabilir olmalı.');
assert.match(release, /permissions:\s*\n\s*contents:\s*write/, 'Yayın akışına yalnızca gerekli contents:write izni tanımlanmalı.');
assert.match(release, /if:\s*github\.ref\s*==\s*'refs\/heads\/main'/, 'Yayın yalnızca main dalından başlatılmalı.');
assert.match(release, /runs-on:\s*windows-latest/, 'Yayın Windows runner üzerinde çalışmalı.');
assert.match(release, /npm ci --include=dev --no-audit --no-fund/, 'Yayın kilitli bağımlılıkları kurmalı.');
assert.match(release, /npm run check/, 'Yayın öncesi tam regresyon paketi çalıştırılmalı.');
assert.match(release, /Start-Process -FilePath 'node'/, 'Yayın Release Studio Node sürecini başlatmalı.');
assert.match(release, /-ArgumentList 'update-server\.js'/, 'Yayın Release Studio API akışını kullanmalı.');
assert.match(release, /GH_TOKEN:\s*\$\{\{ secrets\.GITHUB_TOKEN \}\}/, 'GITHUB_TOKEN, Release Studio sürecine GH_TOKEN olarak aktarılmalı.');
assert.match(release, /Invoke-RestMethod -Method Post -Uri 'http:\/\/127\.0\.0\.1:43173\/api\/news\/publish'/, 'Yayın, yerel Release Studio publish endpoint üzerinden yapılmalı.');
assert.match(release, /Lamanor Launcher Release Publisher/, 'Yayın akışının Action adı sabit olmalı.');
assert.match(release, /0\.1\.3-beta\.1/, 'Beta sürüm numarası için prerelease doğrulaması bulunmalı.');
assert.match(release, /Stop-Process -Id \$serverPid/, 'Yayın bittikten sonra yerel Release Studio süreci kapatılmalı.');
assert.match(ci, /npm run build:win/, 'CI, Windows x64 NSIS paketlemesini denemeli.');
assert.match(ci, /build_icon\.ps1[\s\S]*src\/icon\.ico/, 'CI, .gitignore nedeniyle repoda tutulmayan Windows ikonunu build öncesi üretmeli.');
assert.match(ci, /Lamanor-Launcher-\*-Setup\.exe\.blockmap/, 'CI Setup yanında Blockmap üretildiğini doğrulamalı.');
assert.equal(pkg.build?.nsis?.differentialPackage, 'store-asar', 'NSIS differential package store-asar olmalı.');
assert.equal(pkg.build?.asar?.contentAlignment, 512, 'ASAR content alignment 512 byte olmalı.');

console.log('Release workflow tests passed: manual main-only publishing, Windows runner, locked install, checks, GH_TOKEN handoff, Release Studio API and Setup/Blockmap CI contracts.');

assert.match(release, /WINDOWS_SIGNING_PFX_BASE64/);
assert.match(release, /WINDOWS_SIGNING_PFX_PASSWORD/);
assert.match(release, /LAMANOR_REQUIRE_VALID_SIGNATURE=1/);
assert.match(release, /HasPrivateKey/);
assert.match(release, /1\.3\.6\.1\.5\.5\.7\.3\.3/);
assert.match(release, /runner\.temp.*lamanor-windows-signing\.pfx|lamanor-windows-signing\.pfx/);
assert.match(server, /LAMANOR_REQUIRE_VALID_SIGNATURE/);
assert.match(server, /Get-AuthenticodeSignature/);
console.log('Release signing gate tests passed');
