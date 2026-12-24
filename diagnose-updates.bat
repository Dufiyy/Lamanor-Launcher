@echo off
setlocal
chcp 65001 >nul 2>&1
cd /d "%~dp0"
title Lamanor - Yayin Tanilama
where node >nul 2>&1
if errorlevel 1 (
  echo [HATA] Node.js bulunamadi. Node.js kurulu olmali.
  pause
  exit /b 1
)
node tools\ensure-remote-config.js
if errorlevel 1 goto :fail
node tools\diagnose-updates.js
if errorlevel 1 goto :fail
echo.
echo Tanilama tamamlandi.
pause
exit /b 0
:fail
echo.
echo Tanilama sirasinda hata olustu.
pause
exit /b 1
