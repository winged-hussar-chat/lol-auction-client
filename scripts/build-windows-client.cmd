@echo off
cd /d "%~dp0.."
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0build-windows-client.ps1"
if errorlevel 1 echo Build failed. Review the error message above.
pause
