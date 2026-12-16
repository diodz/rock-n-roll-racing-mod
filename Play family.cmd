@echo off
setlocal
cd /d "%~dp0"
if not exist "server\node_modules\ws\package.json" (
  call npm ci --prefix server --ignore-scripts
  if errorlevel 1 goto failed
)
python -B scripts\family-release.py
if errorlevel 1 goto failed
node server\family\server.mjs --open
if not errorlevel 1 exit /b 0
:failed
pause
exit /b 1
