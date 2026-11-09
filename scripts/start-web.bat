@echo off
setlocal
cd /d "%~dp0.."

where flutter >nul 2>nul
if errorlevel 1 (
  echo Flutter is not in PATH. Install Flutter then retry.
  exit /b 1
)

echo Building patient web...
pushd apps\patient
call flutter build web --release --no-web-resources-cdn
if errorlevel 1 exit /b 1
call node ..\..\scripts\stamp-pwa.mjs build\web
if errorlevel 1 exit /b 1
popd

echo Starting shared API + patient web on http://localhost:8080
node backend\server.mjs
