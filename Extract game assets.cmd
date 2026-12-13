@echo off
setlocal
cd /d "%~dp0"
python scripts\assets.py extract
pause
