@echo off
setlocal
cd /d "%~dp0"
python scripts\web.py open
if errorlevel 1 pause
