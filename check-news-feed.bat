@echo off
setlocal
chcp 65001 >nul 2>&1
cd /d "%~dp0"
echo LAMANOR LIVE NEWS FEED TEST
echo.
where node.exe >nul 2>&1 || (echo [HATA] Node.js bulunamadi.& pause& exit /b 1)
node --version
node tools\check-news-feed.js
echo.
if errorlevel 1 (echo Test basarisiz. Yukaridaki hatayi kaydedin.) else (echo Test basarili.)
pause
endlocal
