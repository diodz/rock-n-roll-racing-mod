@echo off
setlocal
cd /d "%~dp0"
if not exist "server\node_modules\ws\package.json" (
  call npm ci --prefix server --ignore-scripts
  if errorlevel 1 goto failed
)
if not exist ".local\native-only\preview\rnr.wasm" goto prepare
if not exist ".local\native-only\preview\rnr.js" goto prepare
if not exist ".local\native-only\compat\rnr.wasm" goto prepare
if exist ".local\native-only\compat\rnr.js" goto play
:prepare
node scripts\prepare-compat.mjs
if errorlevel 1 goto failed
:play
node server\family\server.mjs --native-only --migration --open
if not errorlevel 1 exit /b 0
:failed
echo See docs\FAMILY-RUNTIME.md for the two verified Phase 14 preview builds.
pause
exit /b 1
