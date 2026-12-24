param([string]$Root = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$configPath = Join-Path $Root 'release-config.json'
if (!(Test-Path $configPath)) { throw 'release-config.json bulunamadı. update.bat dosyasını önce çalıştırın.' }
$config = Get-Content -Raw -LiteralPath $configPath | ConvertFrom-Json
if ([string]::IsNullOrWhiteSpace($config.owner) -or [string]::IsNullOrWhiteSpace($config.repo) -or $config.owner -like 'GITHUB_*' -or $config.repo -like 'LAMANOR_*') {
  throw 'release-config.json içindeki owner ve repo alanlarını gerçek GitHub bilgilerinizle doldurun.'
}
$packagePath = Join-Path $Root 'package.json'
$package = Get-Content -Raw -LiteralPath $packagePath | ConvertFrom-Json
# electron-updater's Generic provider reads channel metadata from the raw
# repository feed written by update-server.js (latest.yml / beta.yml).
# Do NOT point this at /releases/latest/download/: that endpoint does not host
# the metadata files and would make every packaged updater check fail.
$branch = if ($config.branch) { [string]$config.branch } else { 'main' }
$feedUrl = "https://raw.githubusercontent.com/$($config.owner)/$($config.repo)/$branch/updates/v2/autoupdate/"
$package.build.publish = @(@{ provider='generic'; url=$feedUrl })
$packageJson = $package | ConvertTo-Json -Depth 30
[System.IO.File]::WriteAllText($packagePath, $packageJson + [Environment]::NewLine, ([System.Text.UTF8Encoding]::new($false)))
$remotePath = Join-Path $Root 'src\remote-config.json'
$remote = Get-Content -Raw -LiteralPath $remotePath | ConvertFrom-Json
$remote.owner = $config.owner
$remote.repo = $config.repo
$remote.branch = if ($config.branch) { $config.branch } else { 'main' }
$remote.newsPath = if ($config.newsPath) { $config.newsPath } else { 'updates/news.json' }
$remote.manifestPath = if ($config.manifestPath) { $config.manifestPath } else { 'updates/v2/latest.json' }
$remoteJson = $remote | ConvertTo-Json -Depth 10
[System.IO.File]::WriteAllText($remotePath, $remoteJson + [Environment]::NewLine, ([System.Text.UTF8Encoding]::new($false)))
Write-Host "GitHub yayın ayarları eşitlendi: $($config.owner)/$($config.repo)" -ForegroundColor Green
