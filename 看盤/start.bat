@echo off
cd /d "%~dp0"
echo Starting... please keep this window open while watching quotes.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1"
pause
