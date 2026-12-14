@echo off
setlocal
cd /d "%~dp0"
if not exist "server\node_modules\ws\package.json" (
  call npm ci --prefix server --ignore-scripts
  if errorlevel 1 goto failed
)
if not exist ".local\family\rnr.wasm" goto build
if exist ".local\family\rnr.js" goto play
:build
python scripts\web.py family
if errorlevel 1 goto failed
:play
node server\family\server.mjs --open
if not errorlevel 1 exit /b 0
:failed
pause
exit /b 1
