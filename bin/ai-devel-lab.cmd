@echo off
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ai-devel-lab.ps1" %*
exit /b %ERRORLEVEL%
