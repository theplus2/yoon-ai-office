@echo off
chcp 65001 >nul
title Yoon AI Office
cd /d "%~dp0.."
where node >nul 2>nul
if errorlevel 1 (
  echo [!] Node.js 20 or newer is required. Install the LTS version from https://nodejs.org and run this again.
  pause
  exit /b 1
)
echo Starting Yoon's AI Office...  (close this window to stop)
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:4317"
node server\server.js
echo.
echo The server has stopped. If you saw a "port in use" message, the office is probably already running: open http://localhost:4317
pause
