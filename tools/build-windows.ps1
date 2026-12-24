[CmdletBinding()]
param(
    [string]$Root,
    [switch]$NoPause
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Write-Step {
    param([string]$Message)
    Write-Host "`n$Message" -ForegroundColor Cyan
}

function Invoke-NativeChecked {
    param(
        [Parameter(Mandatory = $true)][string]$Executable,
        [Parameter(Mandatory = $true)][string[]]$Arguments,
        [Parameter(Mandatory = $true)][string]$Description
    )
    Write-Host "[CALISTIRILIYOR] $Description" -ForegroundColor Gray
    & $Executable @Arguments
    $code = $LASTEXITCODE
    if ($null -eq $code) { $code = 0 }
    if ($code -ne 0) {
        throw "$Description basarisiz oldu. Cikis kodu: $code"
    }
}

try {
    # Resolve the project directory from this script when build.bat does not
    # pass -Root. This avoids CMD/Win32 quoting problems with a trailing slash.
    if ([string]::IsNullOrWhiteSpace($Root)) {
        if ([string]::IsNullOrWhiteSpace($PSScriptRoot)) {
            throw 'Proje klasoru otomatik tespit edilemedi. Betigi proje icindeki tools klasorunden calistirin.'
        }
        $Root = Split-Path -Parent $PSScriptRoot
    }

    $Root = ([string]$Root).Trim().Trim('"')
    if ([string]::IsNullOrWhiteSpace($Root)) {
        throw 'Proje klasoru yolu bos geldi.'
    }
    try {
        $Root = [System.IO.Path]::GetFullPath($Root)
    } catch {
        $visibleRoot = $Root.Replace([char]0, '<NUL>').Replace("`r", '<CR>').Replace("`n", '<LF>').Replace("`t", '<TAB>')
        throw "Gecersiz proje klasoru yolu alindi: [$visibleRoot]. Kaynak: $($_.Exception.Message)"
    }
    if (-not (Test-Path -LiteralPath $Root -PathType Container)) {
        throw "Proje klasoru bulunamadi: $Root"
    }
    Set-Location -LiteralPath $Root

    Write-Host '==========================================================' -ForegroundColor DarkCyan
    Write-Host '  LAMANOR LAUNCHER - SON SURUM WINDOWS DAGITIM PAKETI' -ForegroundColor Cyan
    Write-Host '==========================================================' -ForegroundColor DarkCyan

    # Resolve Node.js explicitly. This produces a useful diagnostic instead of
    # letting CMD split a nested WHERE/FOR command into unrelated fragments.
    $nodeCommand = Get-Command 'node.exe' -ErrorAction SilentlyContinue
    if (-not $nodeCommand) { $nodeCommand = Get-Command 'node' -ErrorAction SilentlyContinue }
    if (-not $nodeCommand) {
        throw @'
Node.js bulunamadi veya Windows PATH degiskeninde tanimli degil.
Node.js 22.12.0 veya daha yeni bir surumun x64 kurulumunu yapin.
Kurulumda "Add to PATH" seceneginin acik oldugundan emin olun.
Kurulumdan sonra acik CMD/PowerShell pencerelerini kapatip yeniden acin.
Kontrol komutlari: where.exe node  ve  node --version
Indirme: https://nodejs.org/
'@
    }
    $nodeExe = $nodeCommand.Source
    if ([string]::IsNullOrWhiteSpace($nodeExe)) { $nodeExe = 'node' }

    $npmCommand = Get-Command 'npm.cmd' -ErrorAction SilentlyContinue
    if (-not $npmCommand) { $npmCommand = Get-Command 'npm' -ErrorAction SilentlyContinue }
    if (-not $npmCommand) {
        throw 'npm bulunamadi. Node.js x64 kurulumunu onarip npm ve PATH seceneklerini kontrol edin.'
    }
    $npmExe = $npmCommand.Source
    if ([string]::IsNullOrWhiteSpace($npmExe)) { $npmExe = 'npm' }

    $nodeVersionText = (& $nodeExe --version 2>&1 | Out-String).Trim()
    $nodeVersionMatch = [regex]::Match($nodeVersionText, '^v?(\d+)\.(\d+)\.(\d+)')
    if ($LASTEXITCODE -ne 0 -or -not $nodeVersionMatch.Success) {
        throw "Node.js surumu okunamadi. Komut cikisi: $nodeVersionText"
    }
    $nodeVersion = [version]::new([int]$nodeVersionMatch.Groups[1].Value, [int]$nodeVersionMatch.Groups[2].Value, [int]$nodeVersionMatch.Groups[3].Value)
    Write-Host "[BILGI] Node.js: $nodeVersionText" -ForegroundColor Green
    if ($nodeVersion -lt [version]'22.12.0') {
        throw "Electron 45 icin Node.js 22.12.0 veya ustu gerekir. Bulunan: $nodeVersionText"
    }
    Write-Host "[BILGI] npm: $npmExe" -ForegroundColor Green

    $packagePath = Join-Path $Root 'package.json'
    $syncScript = Join-Path $Root 'tools\sync_release_config.ps1'
    $iconScript = Join-Path $Root 'tools\build_icon.ps1'
    $pngIcon = Join-Path $Root 'src\icon.png'
    $icoIcon = Join-Path $Root 'src\icon.ico'
    foreach ($required in @($packagePath, $syncScript, $iconScript, $pngIcon)) {
        if (-not (Test-Path -LiteralPath $required -PathType Leaf)) {
            throw "Gerekli proje dosyasi bulunamadi: $required"
        }
    }

    Write-Step '[1/7] Uygulamanin herkese acik kaynak ayarlari kontrol ediliyor...'
    Invoke-NativeChecked -Executable $nodeExe -Arguments @('tools\ensure-remote-config.js') -Description 'Uygulama uzak kaynak ayarlarini dogrulama'
    $releaseConfig = Join-Path $Root 'release-config.json'
    if (Test-Path -LiteralPath $releaseConfig -PathType Leaf) {
        Invoke-NativeChecked -Executable 'powershell.exe' -Arguments @('-NoLogo','-NoProfile','-ExecutionPolicy','Bypass','-File',$syncScript,'-Root',$Root) -Description 'Yerel GitHub yayin ayarlarini eslestirme'
    } else {
        Write-Host '[BILGI] Yerel release-config.json bulunmadi; yalnızca yerel test paketi olusturulacak. Yayına hazırlık için daha sonra update.bat kullanin.' -ForegroundColor Yellow
    }

    Write-Step '[2/7] Onceki dist ciktilari temizleniyor...'
    $dist = Join-Path $Root 'dist'
    if (Test-Path -LiteralPath $dist) {
        Remove-Item -LiteralPath $dist -Recurse -Force
    }
    New-Item -ItemType Directory -Path $dist -Force | Out-Null

    Write-Step '[3/7] Kilitli NPM bagimliliklari temiz kurulumla yukleniyor...'
    Invoke-NativeChecked -Executable $npmExe -Arguments @('ci','--include=dev','--no-audit','--no-fund') -Description 'npm ci (kilitli bağımlılıklar)'

    Write-Step '[4/7] Kaynak kod kontrolleri...'
    $checks = @(
        @('--check','main.js'),
        @('--check','preload.js'),
        @('--check','src\ui-bridge.js'),
        @('--check','update-server.js'),
        @('tools\check-project.js')
    )
    foreach ($checkArguments in $checks) {
        Invoke-NativeChecked -Executable $nodeExe -Arguments $checkArguments -Description ("Node kontrolu: " + ($checkArguments -join ' '))
    }

    $package = Get-Content -LiteralPath $packagePath -Raw | ConvertFrom-Json
    $appVersion = [string]$package.version
    if ([string]::IsNullOrWhiteSpace($appVersion)) {
        throw 'package.json icindeki version alani bos.'
    }
    if ($appVersion -notmatch '^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$') {
        throw "package.json surumu SemVer biciminde degil: $appVersion"
    }
    Write-Host "[BILGI] Paket surumu: $appVersion" -ForegroundColor Green

    Write-Step '[5/7] Uygulama ikonu hazirlaniyor...'
    Invoke-NativeChecked -Executable 'powershell.exe' -Arguments @('-NoLogo','-NoProfile','-ExecutionPolicy','Bypass','-File',$iconScript,'-Png',$pngIcon,'-Ico',$icoIcon) -Description 'Windows ICO olusturma'
    if (-not (Test-Path -LiteralPath $icoIcon -PathType Leaf)) {
        throw 'Windows ikon dosyasi olusturulamadi: src\icon.ico'
    }

    Write-Step '[6/7] Windows x64 Setup.exe olusturuluyor...'
    $signingConfigured = -not [string]::IsNullOrWhiteSpace($env:WIN_CSC_LINK) -or -not [string]::IsNullOrWhiteSpace($env:CSC_LINK)
    if ($signingConfigured) {
        Write-Host '[BILGI] Kod imzalama ayari tanimli.' -ForegroundColor Green
    } else {
        Write-Warning 'Kod imzalama sertifikasi tanimli degil. Setup.exe imzasiz olabilir ve Windows SmartScreen uyari gosterebilir.'
    }
    Invoke-NativeChecked -Executable $npmExe -Arguments @('run','build:win') -Description 'electron-builder Windows x64 NSIS paketi'

    $setupName = "Lamanor-Launcher-$appVersion-Setup.exe"
    $setupPath = Join-Path $dist $setupName
    if (-not (Test-Path -LiteralPath $setupPath -PathType Leaf)) {
        $actual = if (Test-Path -LiteralPath $dist) { (Get-ChildItem -LiteralPath $dist -File | Select-Object -ExpandProperty Name) -join ', ' } else { '(dist olusmadi)' }
        throw "Beklenen Setup.exe bulunamadi: $setupName. dist icerigi: $actual"
    }

    $signature = Get-AuthenticodeSignature -LiteralPath $setupPath
    if ($signature.Status -eq 'Valid') {
        Write-Host '[OK] Setup.exe Authenticode imzasi gecerli.' -ForegroundColor Green
    } elseif ($signingConfigured) {
        throw "Sertifika ayari tanimli ancak Setup.exe imzasi gecerli degil: $($signature.Status)"
    } else {
        Write-Warning "Setup.exe imzali degil ($($signature.Status)). SmartScreen uyari gosterebilir."
    }

    Write-Step '[7/7] Kullanici dagitim klasoru hazirlaniyor...'
    $desktop = [Environment]::GetFolderPath('Desktop')
    if ([string]::IsNullOrWhiteSpace($desktop)) {
        $desktop = Join-Path $env:USERPROFILE 'Desktop'
    }
    if ([string]::IsNullOrWhiteSpace($desktop)) {
        throw 'Masaustu klasoru tespit edilemedi.'
    }
    if (-not (Test-Path -LiteralPath $desktop -PathType Container)) {
        New-Item -ItemType Directory -Path $desktop -Force | Out-Null
    }
    $output = Join-Path $desktop 'Lamanor_Launcher_Kullanici'
    if (Test-Path -LiteralPath $output) {
        Remove-Item -LiteralPath $output -Recurse -Force
    }
    New-Item -ItemType Directory -Path $output -Force | Out-Null
    Copy-Item -LiteralPath $setupPath -Destination (Join-Path $output $setupName) -Force

    $readme = @(
        '# Lamanor Launcher',
        '',
        "**Surum:** $appVersion",
        '',
        '**Sistem gereksinimi:** Windows 10/11, 64-bit.',
        '',
        "**Kurulum:** $setupName dosyasini calistirin ve kurulum adimlarini izleyin.",
        '',
        'Kurulum tamamlandiginda Lamanor Launcher''i Baslat menusunden veya masaustu kisayolundan acabilirsiniz.'
    ) -join [Environment]::NewLine
    [System.IO.File]::WriteAllText((Join-Path $output 'README.md'), $readme + [Environment]::NewLine, [System.Text.UTF8Encoding]::new($false))

    $hashLines = @()
    Get-ChildItem -LiteralPath $output -File | Sort-Object Name | ForEach-Object {
        $hash = Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256
        $hashLines += ('{0}  {1}' -f $hash.Hash, $_.Name)
    }
    [System.IO.File]::WriteAllLines((Join-Path $output 'SHA256SUMS.txt'), [string[]]$hashLines, [System.Text.UTF8Encoding]::new($false))

    Write-Host ''
    Write-Host '==========================================================' -ForegroundColor DarkGreen
    Write-Host '[BASARILI] Kullanici paketi olusturuldu.' -ForegroundColor Green
    Write-Host "Konum: $output" -ForegroundColor Green
    Write-Host "Surum: $appVersion" -ForegroundColor Green
    Write-Host 'Kullanici klasorunde yalnizca son surum Setup.exe, README.md ve SHA256SUMS.txt bulunur.' -ForegroundColor Green
    Write-Host '==========================================================' -ForegroundColor DarkGreen
    exit 0
}
catch {
    Write-Host ''
    Write-Host '[BUILD HATASI]' -ForegroundColor Red
    Write-Host $_.Exception.Message -ForegroundColor Red
    if ($_.InvocationInfo -and $_.InvocationInfo.ScriptLineNumber) {
        Write-Host ("Betik satiri: " + $_.InvocationInfo.ScriptLineNumber) -ForegroundColor DarkYellow
    }
    exit 1
}
