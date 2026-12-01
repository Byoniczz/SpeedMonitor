@echo off
title SpeedMonitor - Docker Launch
echo ==========================================
echo    Avvio SpeedMonitor con Docker Compose
echo ==========================================
echo.
docker compose up -d --build
if %errorlevel% neq 0 (
    echo.
    echo [ERRORE] Assicurati che Docker sia installato e avviato!
    pause
    exit /b %errorlevel%
)
echo.
echo SpeedMonitor e attivo!
echo Apertura browser su http://localhost:3006...
start http://localhost:3006
pause
