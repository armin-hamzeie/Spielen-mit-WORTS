@echo off
rem Runs the website in development mode for local-start.cmd (reloads on code changes).
title Frage Web
cd /d "%~dp0..\..\apps\web"
set "API_INTERNAL_URL=http://localhost:4100"
set "NEXT_TELEMETRY_DISABLED=1"
echo Frage Web - http://localhost:3100
echo Close this window or run local-stop.cmd to stop it.
echo.
call pnpm dev
