@echo off
setlocal EnableExtensions
title Frage - local start
rem ---------------------------------------------------------------------------
rem  Starts everything needed to run Frage on this computer:
rem    1. checks Node.js and pnpm (no Docker, nothing is downloaded or installed)
rem    2. installs packages
rem    3. uses YOUR PostgreSQL + Redis (starts them if they are stopped). First run:
rem       asks the admin phone, writes .local\.env and creates the "frage" database
rem    4. builds the API and opens the API window (http://localhost:4100) - login codes are printed here
rem    5. opens the Web window (http://localhost:3100) and the browser
rem  The local database fills itself with the built-in words and questions.
rem  Safe to run again: it restarts the app windows with the latest code.
rem ---------------------------------------------------------------------------
set "ROOT=%~dp0"
cd /d "%ROOT%"

echo.
echo  ===== Frage.ir - local start =====
echo.

rem ---- 1. tools ----
echo [1/5] Checking tools...
where node >nul 2>&1 || (echo   [x] Node.js is not installed. Install Node.js 22 LTS from https://nodejs.org and run again. & goto :fail)
for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set "NODEMAJOR=%%v"
if %NODEMAJOR% LSS 20 (echo   [x] Node.js %NODEMAJOR% is too old. Install Node.js 22 LTS. & goto :fail)
where pnpm >nul 2>&1
if errorlevel 1 (
  echo   pnpm not found, installing it...
  call npm install -g pnpm@10
  where pnpm >nul 2>&1 || (echo   [x] Could not install pnpm. Run: npm install -g pnpm@10 & goto :fail)
)
echo   ok: node %NODEMAJOR%, pnpm

rem ---- stop an older run of the app windows ----
call "%ROOT%local-stop.cmd" --apps-only

rem ---- 2. packages ----
echo [2/5] Installing packages (fast when nothing changed)...
call pnpm install --frozen-lockfile
if errorlevel 1 (
  call pnpm install
  if errorlevel 1 (echo   [x] pnpm install failed. & goto :fail)
)

rem ---- 3. your PostgreSQL + Redis (first run also writes .local\.env) ----
echo [3/5] Checking PostgreSQL and Redis...
node "%ROOT%scripts\local\services.mjs" start
if errorlevel 1 goto :fail

rem ---- 4. API ----
echo [4/5] Building the API...
call pnpm --filter api build
if errorlevel 1 (echo   [x] API build failed. & goto :fail)
echo   Starting the API (window "Frage API")...
start "Frage API" /D "%ROOT%.local" cmd /k call "%ROOT%scripts\local\api.cmd"
set /a TRIES=0
:wait_api
timeout /t 2 /nobreak >nul
curl -s -f -o nul http://localhost:4100/api/health && goto :api_ok
set /a TRIES+=1
if %TRIES% GEQ 60 (echo   [!] The API did not answer yet. Look at the "Frage API" window. & goto :web)
goto :wait_api
:api_ok
echo   ok: API is up (database migrated, words and questions loaded)

:web
rem ---- 5. web ----
echo [5/5] Starting the website (window "Frage Web")...
start "Frage Web" /D "%ROOT%apps\web" cmd /k call "%ROOT%scripts\local\web.cmd"
set /a TRIES=0
:wait_web
timeout /t 2 /nobreak >nul
curl -s -o nul http://localhost:3100/login && goto :web_ok
set /a TRIES+=1
if %TRIES% GEQ 60 (echo   [!] The website is still starting. Look at the "Frage Web" window. & goto :done)
goto :wait_web
:web_ok
start "" http://localhost:3100

:done
for /f "tokens=2 delims==" %%a in ('findstr /b "ADMIN_PHONE=" ".local\.env"') do set "ADMIN=%%a"
echo.
echo  ===== Frage is running =====
echo   Website : http://localhost:3100   (Chrome: F12 then Ctrl+Shift+M for phone view)
echo   API     : http://localhost:4100/api/health
echo   Login   : type any mobile number; the 4-digit code appears in the "Frage API" window
echo   Admin   : %ADMIN%  (settings: .local\.env, then run local-start.cmd again)
echo   Update  : local-update.cmd     Stop: local-stop.cmd
echo.
pause
exit /b 0

:fail
echo.
echo  Start failed. Fix the problem above and run local-start.cmd again.
pause
exit /b 1
