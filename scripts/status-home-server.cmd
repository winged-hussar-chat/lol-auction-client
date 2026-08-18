@echo off
powershell.exe -NoProfile -Command "if (-not ([Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator))) { Start-Process -FilePath '%~f0' -Verb RunAs; exit 1 }"
if errorlevel 1 exit /b
cd /d "%~dp0.."
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0status-home-server.ps1"
if errorlevel 1 echo Status check failed. Review the error message above.
pause
