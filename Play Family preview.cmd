@echo off
setlocal
cd /d "%~dp0"
if not exist "server\node_modules\ws\package.json" (
  call npm ci --prefix server --ignore-scripts
  if errorlevel 1 goto failed
)
python -B scripts\family-release.py
if errorlevel 1 goto failed
node server\family\server.mjs --native-only --migration --open
if not errorlevel 1 exit /b 0
:failed
echo See docs\FAMILY-HOSTING.md for the Family build prerequisites.
pause
exit /b 1
