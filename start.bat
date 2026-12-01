@echo off
title SpeedMonitor
echo ==========================================
echo    Avvio SpeedMonitor in corso...
echo ==========================================
echo.
if not exist node_modules (
    echo Installazione dipendenze in corso...
    call npm install
)
if not exist dist (
    echo Build frontend in corso...
    call npm run build
)
echo Apertura browser su http://localhost:3000...
start http://localhost:3000
node server/index.js
pause
