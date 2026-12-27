@echo off
setlocal
title EduAgent UHV Launcher
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start_eduagent.ps1" %*
if errorlevel 1 (
    exit /b 1
)
exit /b 0
