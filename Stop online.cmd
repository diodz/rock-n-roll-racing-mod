@echo off
setlocal
cd /d "%~dp0"
node server\online.mjs --stop
if errorlevel 1 pause
