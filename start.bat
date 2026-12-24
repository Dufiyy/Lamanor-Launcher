@echo off
setlocal EnableExtensions
chcp 65001 >nul 2>&1
title Lamanor Launcher - Baslat

cd /d "%~dp0"

set "LDIR=%APPDATA%\Lamanor Launcher"
set "LAMANOR_LOG=%LDIR%\logs\start.log"
if not exist "%LDIR%\logs" mkdir "%LDIR%\logs" >nul 2>&1
echo [%DATE% %TIME%] start.bat calisti (cwd=%CD%) >> "%LAMANOR_LOG%"

:: 0) Eski/yanlis yerel kopyalarda GitHub kaynak adresini otomatik duzelt.
where node >nul 2>&1
if not errorlevel 1 (
    if exist "%CD%\tools\ensure-remote-config.js" (
        node "%CD%\tools\ensure-remote-config.js" >> "%LAMANOR_LOG%" 2>&1
    )
    if exist "%CD%\tools\diagnose-updates.js" (
        echo [BILGI] GitHub duyuru ve guncelleme kaynaklari kontrol ediliyor...
        node "%CD%\tools\diagnose-updates.js" >> "%LAMANOR_LOG%" 2>&1
        echo [BILGI] Kontrol ayrintilari: "%LAMANOR_LOG%"
    )
)

:: 1) Paketli Electron calisma zamani (npm gerekmez)
set "EL=%CD%\node_modules\electron\dist\electron.exe"
if exist "%EL%" goto :run_electron

:: 2) node_modules/electron paketi var ama dist indirilmemis olabilir
if exist "%CD%\node_modules\electron\install.js" (
    echo [BILGI] Electron calisma zamani hazirlaniyor...
    pushd "%CD%\node_modules\electron"
    node install.js >> "%LAMANOR_LOG%" 2>&1
    popd
)
if exist "%EL%" goto :run_electron

:: 3) node_modules tamamen yoksa: package-lock.json ile temiz npm ci yap
where node >nul 2>&1
if errorlevel 1 (
    echo [HATA] Node.js bulunamadi! https://nodejs.org/
    echo [%DATE% %TIME%] HATA: node yok >> "%LAMANOR_LOG%"
    pause
    exit /b 1
)
if not exist "%CD%\node_modules\electron" (
    echo [BILGI] Kilitli bagimliliklar yukleniyor...
    call npm ci --include=dev --no-audit --no-fund >> "%LAMANOR_LOG%" 2>&1
    if errorlevel 1 (
        echo [HATA] npm ci basarisiz. Ayrinti: "%LAMANOR_LOG%"
        echo [%DATE% %TIME%] HATA: npm ci >> "%LAMANOR_LOG%"
        pause
        exit /b 1
    )
)
if exist "%EL%" goto :run_electron

:: 4) Son caret: npm start
echo [%DATE% %TIME%] fallback: npm start >> "%LAMANOR_LOG%"
call npm start >> "%LAMANOR_LOG%" 2>&1
endlocal
exit /b 0

:run_electron
echo [%DATE% %TIME%] electron ayri ve kilitlenmesiz baslatiliyor >> "%LAMANOR_LOG%"
:: Start-Process: cocuk surec cmd'nin yonlendirme taniticilarini MIRAS ALMAZ;
:: boylece start.log kilitlenmez, bat aninda biter, pencere guvenle acilir.
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "Start-Process -FilePath '%EL%' -ArgumentList '.' -WorkingDirectory '%CD%'"
endlocal
exit /b 0
