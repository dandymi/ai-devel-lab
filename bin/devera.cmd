@echo off
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0devera.ps1" %*
exit /b %ERRORLEVEL%
