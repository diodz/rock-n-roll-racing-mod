@echo off
setlocal
cd /d "%~dp0"
python scripts\assets.py play
if errorlevel 1 pause
