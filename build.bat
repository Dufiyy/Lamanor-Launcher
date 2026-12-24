@echo off
setlocal EnableExtensions
chcp 65001 >nul 2>&1
title Lamanor Launcher - Windows Build

pushd "%~dp0"
if errorlevel 1 (
  echo [HATA] Proje klasorune erisilemedi.
  set "BUILD_EXIT=1"
  goto :finish
)

rem %CD% has no trailing backslash for an ordinary project directory.
rem The PowerShell script derives the project root from its own $PSScriptRoot.
set "PROJECT_ROOT=%CD%"
set "BUILD_SCRIPT=%PROJECT_ROOT%\tools\build-windows.ps1"
set "NO_PAUSE="
if /i "%~1"=="--no-pause" set "NO_PAUSE=-NoPause"

echo [BILGI] Proje klasoru: "%PROJECT_ROOT%"
echo [BILGI] Build betigi: "%BUILD_SCRIPT%"

where.exe powershell.exe >nul 2>&1
if errorlevel 1 (
  echo [HATA] Windows PowerShell bulunamadi.
  set "BUILD_EXIT=1"
  goto :finish
)

if not exist "%BUILD_SCRIPT%" (
  echo [HATA] Build PowerShell betigi bulunamadi:
  echo "%BUILD_SCRIPT%"
  set "BUILD_EXIT=1"
  goto :finish
)

rem The PowerShell script resolves its project root from its own script location.
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%BUILD_SCRIPT%" %NO_PAUSE%
set "BUILD_EXIT=%ERRORLEVEL%"

:finish
if not defined BUILD_EXIT set "BUILD_EXIT=1"
if not "%BUILD_EXIT%"=="0" echo.
if not "%BUILD_EXIT%"=="0" echo [BUILD HATASI] Paket olusturulamadi. Yukaridaki hata mesajini inceleyin.
if not defined NO_PAUSE pause
popd 2>nul
endlocal & exit /b %BUILD_EXIT%
