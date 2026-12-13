@echo off
setlocal
cd /d "%~dp0"
python scripts\assets.py explore
if errorlevel 1 pause
