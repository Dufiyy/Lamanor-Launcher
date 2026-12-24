@echo off
setlocal
cd /d "%~dp0"
where gradle >nul 2>nul
if errorlevel 1 (
  echo [HATA] Gradle bulunamadi. JDK 21 ve Gradle 8.10.2 veya daha yeni bir surum kurun.
  echo Kurulum: https://gradle.org/install/
  exit /b 1
)
java -version 2>&1 | findstr /C:"21." >nul
if errorlevel 1 (
  echo [HATA] Java 21 gerekli. JAVA_HOME ve PATH degerlerini kontrol edin.
  exit /b 1
)
gradle --no-daemon clean shadowJar
if errorlevel 1 exit /b 1
if not exist "build\libs\lamanor-skin-bridge-1.0.0.jar" (
  echo [HATA] Beklenen eklenti JAR'i olusturulamadi.
  exit /b 1
)
echo.
echo [BASARILI] Eklenti: %CD%\build\libs\lamanor-skin-bridge-1.0.0.jar
endlocal
