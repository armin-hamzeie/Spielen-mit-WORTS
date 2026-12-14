@echo off
rem Runs the API for local-start.cmd. Settings come from .local\.env (this window's folder).
title Frage API
cd /d "%~dp0..\..\.local"
echo Frage API - http://localhost:4100   (login codes appear below)
echo Close this window or run local-stop.cmd to stop it.
echo.
node "%~dp0..\..\apps\api\dist\main.js"
