param(
  [Parameter(Mandatory=$true)][string]$OutRoot,
  [Parameter(Mandatory=$true)][string]$InternalDir,
  [Parameter(Mandatory=$true)][string]$IconIco
)
# Kullanici paketi baslaticilarini uretir.
#
# TASARIM:
# .lnk kisayolunun Arguments alanina Windows daima tam yol yazar.
# Kullanici farkli bilgisayara/dizine kopyaladiginda o yol degisir => HATA.
# Cozum: asil baslatici .bat yapilir. .bat icinde %~dp0 ile dinamik yol bulma
# sayesinde nereye kopyalanirsa kopyalansın calismaya devam eder.
# .lnk yalnizca ikon saglamak icin olusturulur ve README'de aciklanir.
$ErrorActionPreference = "Stop"
$root   = [System.IO.Path]::GetFullPath($OutRoot)
$intDir = [System.IO.Path]::GetFullPath((Join-Path $root $InternalDir))
New-Item -ItemType Directory -Force -Path $intDir | Out-Null

# ── Lamanor Launcher.bat (tasinabilir asil baslatici) ────────────────
$batPath = Join-Path $root "Lamanor Launcher.bat"
$batLines = @(
  "@echo off",
  "setlocal EnableExtensions",
  "",
  ":: Kendi konumunu %~dp0 ile dinamik bul - baska makinelerde de calisir",
  "set ROOT=%~dp0",
  "set ROOT=%ROOT:~0,-1%",
  "",
  "set EXE=%ROOT%\runtime\electron.exe",
  "set APP=%ROOT%\app",
  "set PS1=%ROOT%\_internal\launch_app.ps1",
  "",
  "if not exist `"%EXE%`" (",
  "    echo [HATA] runtime\electron.exe bulunamadi.",
  "    echo Launcher klasoru tam kopyalanmamis olabilir.",
  "    pause",
  "    exit /b 1",
  ")",
  "",
  ":: -WindowStyle Hidden: PowerShell penceresini gizler",
  ":: Start-Process: Electron cmd taniticilari miras almaz; gunluk kilitlenmez",
  "powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"%PS1%`" -AppDir `"%APP%`" -Exe `"%EXE%`" -Cwd `"%ROOT%`"",
  "endlocal",
  "exit /b 0"
)
$batText = ($batLines -join "`r`n") + "`r`n"
[System.IO.File]::WriteAllText($batPath, $batText, [System.Text.Encoding]::ASCII)

# ── Lamanor Launcher.lnk (ikonlu gorsel; lnk icinde tam yol zorunlu) ─
# Bu lnk .bat'i calistirır. Kullanicı klasoru tasidiginda lnk bozulur
# AMA bat her zaman calisir. Bu nedenle README her ikisini de belirtir.
$lnkPath = Join-Path $root "Lamanor Launcher.lnk"
try {
  $ws = New-Object -ComObject WScript.Shell
  $sc = $ws.CreateShortcut($lnkPath)
  $sc.TargetPath       = "$env:SystemRoot\System32\cmd.exe"
  $sc.Arguments        = '/c "' + $batPath + '"'
  $sc.WorkingDirectory = $root
  $sc.IconLocation     = $IconIco + ",0"
  $sc.Description      = "Lamanor Launcher"
  $sc.WindowStyle      = 7
  $sc.Save()
  Write-Output ("LNK olusturuldu (ayni dizinde calisir): " + (Split-Path -Leaf $lnkPath))
} catch {
  Write-Output ("UYARI: .lnk olusturulamadi ($_)")
}

Write-Output ("BAT olusturuldu (tasinabilir, her makinede calisir): " + (Split-Path -Leaf $batPath))
