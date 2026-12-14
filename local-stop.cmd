@echo off
setlocal EnableExtensions
rem ---------------------------------------------------------------------------
rem  Stops Frage on this computer.
rem    local-stop.cmd             stop the API + website windows (PostgreSQL / Redis only if local-start started them)
rem    local-stop.cmd --reset     same, and DELETE the Frage test data: database "frage" + Frage keys in Redis
rem    local-stop.cmd --apps-only only the API + website (used by local-start.cmd)
rem  The local data is kept unless you use --reset.
rem ---------------------------------------------------------------------------
cd /d "%~dp0"
set "MODE=%~1"

if /i not "%MODE%"=="--apps-only" echo Stopping Frage...
taskkill /FI "WINDOWTITLE eq Frage API*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq Frage Web*" /T /F >nul 2>&1
rem anything still listening on the app ports (e.g. started by hand)
for %%P in (3100 4100) do (
  for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":%%P " ^| findstr LISTENING') do (
    if not "%%a"=="0" taskkill /PID %%a /T /F >nul 2>&1
  )
)
if /i "%MODE%"=="--apps-only" exit /b 0
echo   ok: API and website stopped

if /i "%MODE%"=="--reset" (
  node "%~dp0scripts\local\services.mjs" reset
) else (
  node "%~dp0scripts\local\services.mjs" stop
)

:end
echo Done.
if "%MODE%"=="" pause
exit /b 0
