@echo off
setlocal
cd /d "%~dp0"
python scripts\web.py online
if errorlevel 1 pause
