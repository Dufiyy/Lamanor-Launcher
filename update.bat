@echo off
setlocal EnableExtensions
chcp 65001 >nul 2>&1
title Lamanor - Update ^& Release Studio
pushd "%~dp0"
if errorlevel 1 goto :folder_error
set "ROOT=%CD%"
set "URL=http://127.0.0.1:43173"
set "SERVER_LOG=%TEMP%\Lamanor-Release-Studio.log"
set "SERVER_ERR=%TEMP%\Lamanor-Release-Studio-error.log"

echo ==================================================
echo   LAMANOR UPDATE ^& RELEASE STUDIO
echo ==================================================
echo.
if not exist "%ROOT%\update-server.js" (echo [HATA] update-server.js bulunamadi.& goto :fail)
if not exist "%ROOT%\update-studio.html" (echo [HATA] update-studio.html bulunamadi.& goto :fail)

echo [1/5] Node.js kontrol ediliyor...
where node.exe >nul 2>&1 || (echo [HATA] Node.js 22.12 veya yenisini kurun: https://nodejs.org/& goto :fail)
node -e "const v=process.versions.node.split('.').map(Number);process.exit(v[0]>22||(v[0]===22&&v[1]>=12)?0:1)"
if errorlevel 1 (echo [HATA] Node.js 22.12 veya yenisi gerekli.& goto :fail)

echo.
echo [2/5] GitHub CLI ve oturum kontrol ediliyor...
where gh.exe >nul 2>&1 || (echo [HATA] GitHub CLI kurun: https://cli.github.com/& goto :fail)
gh auth status >nul 2>&1
if errorlevel 1 (
  echo GitHub hesabiniza giris yapmaniz gerekiyor...
  gh auth login --hostname github.com --git-protocol https --web
  if errorlevel 1 goto :fail
)

echo.
echo [3/5] GitHub yayin ayarlari kontrol ediliyor...
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%ROOT%\tools\init-release-config.ps1"
if errorlevel 1 goto :fail
if not exist "%ROOT%\release-config.json" (echo [HATA] release-config.json olusturulamadi.& goto :fail)

rem Keep the developer launcher and publisher pointed at the exact same public repository.
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%ROOT%\tools\sync_release_config.ps1" -Root "%ROOT%"
if errorlevel 1 goto :fail

echo.
echo [4/5] Paketleme bagimliliklari (Electron + electron-builder + electron-updater) kontrol ediliyor...
echo [BILGI] package-lock.json icindeki bagimliliklar temiz ve tekrar edilebilir sekilde npm ci ile yukleniyor...
call npm ci --include=dev --no-audit --no-fund
if errorlevel 1 goto :fail
node -e "for (const p of ['electron','electron-builder','electron-updater']) { try { require.resolve(p) } catch(e) { console.error('Eksik paket: ' + p); process.exit(1) } }"
if errorlevel 1 (echo [HATA] Electron/electron-builder/electron-updater yuklenemedi. Node.js/npm ag baglantisini ve npm hata mesajlarini kontrol edin.& goto :fail)
echo [BILGI] Proje, updater bagimliliklari ve yayin guvenlik kontrolleri calistiriliyor...
node "%ROOT%\tools\check-project.js"
if errorlevel 1 (echo [HATA] Proje regresyon veya bagimlilik lock kontrolu basarisiz. Yayin paneli guvenlik icin acilmadi.& goto :fail)
node --check "%ROOT%\update-server.js" || goto :fail
node --check "%ROOT%\tools\start-release-studio.js" || goto :fail
node --check "%ROOT%\main.js" || goto :fail

echo.
echo [5/5] Yerel yayin paneli baslatiliyor...
rem Port denetimi ve arka plan baslatma Node.js ile yapilir; PowerShell port modulu gerekmez.
node "%ROOT%\tools\start-release-studio.js"
if errorlevel 1 goto :fail
start "" "%URL%/"
echo.
echo [OK] Yayin paneli hazir: %URL%/
echo Yeni duyuru = tam NSIS Setup.exe + GitHub Release + latest.yml/beta.yml + stable/beta politika manifesti + news.json.
echo Mevcut duyuruyu duzenlemek yalnizca news.json dosyasini gunceller.
echo Kullanici launcher'lari GitHub API anahtari kullanmadan herkese acik manifesti kontrol eder.
echo build.bat normal guncellemelerde CALISTIRILMAZ.
popd
endlocal
exit /b 0

:folder_error
echo [HATA] Proje klasorune erisilemedi. ZIP dosyasini normal bir klasore cikartin.
:fail
echo.
echo Islem tamamlanamadi.
echo Standart cikti gunlugu: "%SERVER_LOG%"
echo Hata gunlugu: "%SERVER_ERR%"
if exist "%SERVER_LOG%" (echo. & echo --- Son sunucu ciktisi --- & powershell.exe -NoLogo -NoProfile -Command "Get-Content -LiteralPath '%SERVER_LOG%' -Tail 40")
if exist "%SERVER_ERR%" (echo. & echo --- Son sunucu hata ciktisi --- & powershell.exe -NoLogo -NoProfile -Command "Get-Content -LiteralPath '%SERVER_ERR%' -Tail 60")
echo.
pause
popd 2>nul
endlocal
exit /b 1
