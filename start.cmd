@echo off
setlocal
cd /d "%~dp0"
where python >nul 2>nul
if errorlevel 1 goto use_launcher
python serve.py
goto finish

:use_launcher
py -3 serve.py

:finish
if errorlevel 1 pause
