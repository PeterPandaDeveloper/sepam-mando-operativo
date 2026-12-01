@echo off
chcp 65001 >nul
echo =====================================================================
echo   SEPAM v5.0 ENTERPRISE - COMPILADOR OFICIAL DE APP IONIC + CAPACITOR
echo =====================================================================
echo.
if exist "C:\Program Files\Eclipse Adoptium\jdk-21.0.12.101-hotspot" (
  set "JAVA_HOME=C:\Program Files\Eclipse Adoptium\jdk-21.0.12.101-hotspot"
)
if not defined ANDROID_HOME (
  if exist "%LOCALAPPDATA%\Android\Sdk" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
)
echo [1/4] Compilando aplicacion Angular 21 + Ionic 9 (Modo Produccion)...
call npm run build
if errorlevel 1 exit /b 1

echo [2/4] Sincronizando assets hacia contenedor nativo Capacitor Android...
if not exist "android" (
  call npx cap add android
) else (
  call npx cap sync android
)
if errorlevel 1 exit /b 1

echo [3/4] Generando paquete instalable Android (.apk) con Gradle...
pushd android
call gradlew.bat assembleDebug
if errorlevel 1 (
  popd
  exit /b 1
)
popd

if not exist "releases" mkdir releases
copy /Y "android\app\build\outputs\apk\debug\app-debug.apk" "releases\SEPAM-Brigadistas.apk" >nul
echo.
echo [4/4] EXITO! APK oficial listo en: releases\SEPAM-Brigadistas.apk
pause
