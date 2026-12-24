$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$ConfigPath = Join-Path $Root 'release-config.json'
$Config = [ordered]@{
    owner = 'Dufiyy'
    repo = 'Lamanor-Launcher'
    branch = 'main'
    newsPath = 'updates/news.json'
    manifestPath = 'updates/v2/latest.json'
    releaseChannel = 'latest'
}

if (Test-Path -LiteralPath $ConfigPath) {
    try {
        $Existing = Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
    } catch {
        Write-Host 'ERROR: release-config.json exists but is not valid JSON.' -ForegroundColor Red
        Write-Host "File: $ConfigPath" -ForegroundColor Yellow
        exit 2
    }

    foreach ($Key in @('owner','repo','branch','newsPath','manifestPath','releaseChannel')) {
        if ($null -ne $Existing.PSObject.Properties[$Key]) {
            $Config[$Key] = [string]$Existing.$Key
        }
    }

    # Replace only known placeholders; preserve all valid user settings.
    if ([string]::IsNullOrWhiteSpace($Config.owner) -or $Config.owner -eq 'GITHUB_KULLANICI_ADIN' -or $Config.owner -like 'GITHUB_*') { $Config.owner = 'Dufiyy' }
    if ([string]::IsNullOrWhiteSpace($Config.repo) -or $Config.repo -eq 'LAMANOR_REPO_ADI' -or $Config.repo -like 'LAMANOR_*') { $Config.repo = 'Lamanor-Launcher' }

} else {
    Write-Host 'Creating local release-config.json for Dufiyy/Lamanor-Launcher...' -ForegroundColor Cyan
}

# Pin the new updater to its isolated v2 paths. Legacy app.asar manifests stay untouched.
$Config.manifestPath = 'updates/v2/latest.json'

if ($Config.owner -ne 'Dufiyy' -or $Config.repo -ne 'Lamanor-Launcher') {
    Write-Host 'ERROR: This project is configured for Dufiyy/Lamanor-Launcher.' -ForegroundColor Red
    exit 3
}

$Json = $Config | ConvertTo-Json -Depth 8
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($ConfigPath, $Json + [Environment]::NewLine, $Utf8NoBom)
Write-Host 'OK: Local settings saved and verified.' -ForegroundColor Green
Write-Host "GitHub: $($Config.owner)/$($Config.repo)"
Write-Host "Config: $ConfigPath"
