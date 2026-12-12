@echo off
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0build-scene-index.ps1"
pause
