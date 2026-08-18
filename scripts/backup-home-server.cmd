@echo off
cd /d "%~dp0.."
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0backup-home-server.ps1"
if errorlevel 1 echo Backup failed. Review the error message above.
pause
