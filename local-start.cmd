@echo off
setlocal EnableExtensions
title Frage - local start
rem ---------------------------------------------------------------------------
rem  Starts everything needed to run Frage on this computer:
rem    1. checks Node.js, pnpm and Docker Desktop (starts Docker if needed)
rem    2. local PostgreSQL + Redis in Docker (docker-compose.local.yml)
rem    3. installs packages, builds the API
rem    4. API window  (http://localhost:4100)  - login codes are printed here
rem    5. Web window  (http://localhost:3100)  - opens in the browser
rem  The local database fills itself with the built-in words and questions.
rem  Safe to run again: it restarts the app windows with the latest code.
rem ---------------------------------------------------------------------------
set "ROOT=%~dp0"
cd /d "%ROOT%"

echo.
echo  ===== Frage.ir - local start =====
echo.

rem ---- 1. tools ----
echo [1/6] Checking tools...
where node >nul 2>&1 || (echo   [x] Node.js is not installed. Install Node.js 22 LTS from https://nodejs.org and run again. & goto :fail)
for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set "NODEMAJOR=%%v"
if %NODEMAJOR% LSS 20 (echo   [x] Node.js %NODEMAJOR% is too old. Install Node.js 22 LTS. & goto :fail)
where pnpm >nul 2>&1
if errorlevel 1 (
  echo   pnpm not found, installing it...
  call npm install -g pnpm@10
  where pnpm >nul 2>&1 || (echo   [x] Could not install pnpm. Run: npm install -g pnpm@10 & goto :fail)
)
where docker >nul 2>&1 || (echo   [x] Docker Desktop is not installed. Get it from https://www.docker.com/products/docker-desktop & goto :fail)
echo   ok: node %NODEMAJOR%, pnpm, docker

rem ---- 2. Docker Desktop ----
echo [2/6] Checking Docker...
docker info >nul 2>&1 && goto :docker_ok
echo   Docker is not running, starting Docker Desktop...
if exist "%ProgramFiles%\Docker\Docker\Docker Desktop.exe" start "" "%ProgramFiles%\Docker\Docker\Docker Desktop.exe"
set /a TRIES=0
:wait_docker
timeout /t 3 /nobreak >nul
docker info >nul 2>&1 && goto :docker_ok
set /a TRIES+=1
if %TRIES% GEQ 60 (echo   [x] Docker did not start within 3 minutes. Open Docker Desktop and run again. & goto :fail)
goto :wait_docker
:docker_ok
echo   ok: Docker is running

rem ---- local settings (created once, kept out of git in .local\) ----
if not exist ".local" mkdir ".local"
if exist ".local\.env" goto :env_ok
echo.
echo   First run: which mobile number should be the admin in local tests?
set "ADMIN="
set /p "ADMIN=  Admin phone (press Enter for 09120000000): "
if "%ADMIN%"=="" set "ADMIN=09120000000"
(
  echo # Local development settings, written by local-start.cmd. Not committed to git.
  echo NODE_ENV=development
  echo PORT=4100
  echo DATABASE_URL=postgres://frage:frage@localhost:55432/frage
  echo REDIS_URL=redis://localhost:56379/0
  echo REDIS_PREFIX=frage-local:
  echo ADMIN_PHONE=%ADMIN%
  echo WEB_ORIGIN=http://localhost:3100
  echo COOKIE_SECURE=false
  echo # No SMS locally: the 4-digit login code is printed in the "Frage API" window.
  echo KAVENEGAR_API_KEY=
  echo ANTHROPIC_API_KEY=
) > ".local\.env"
echo   saved .local\.env
:env_ok

rem ---- 3. database + redis ----
echo [3/6] Starting local database and Redis...
docker compose -f docker-compose.local.yml up -d --wait
if errorlevel 1 (echo   [x] Could not start the database containers. See the messages above. & goto :fail)
echo   ok: PostgreSQL on 127.0.0.1:55432, Redis on 127.0.0.1:56379

rem ---- stop an older run of the app windows ----
call "%ROOT%local-stop.cmd" --apps-only

rem ---- 4. packages + build ----
echo [4/6] Installing packages (fast when nothing changed)...
call pnpm install --frozen-lockfile
if errorlevel 1 (
  call pnpm install
  if errorlevel 1 (echo   [x] pnpm install failed. & goto :fail)
)
echo   Building the API...
call pnpm --filter api build
if errorlevel 1 (echo   [x] API build failed. & goto :fail)

rem ---- 5. API ----
echo [5/6] Starting the API (window "Frage API")...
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
rem ---- 6. web ----
echo [6/6] Starting the website (window "Frage Web")...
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
echo   Admin   : %ADMIN%  (change it in .local\.env, then run local-start.cmd again)
echo   Update  : local-update.cmd     Stop: local-stop.cmd
echo.
pause
exit /b 0

:fail
echo.
echo  Start failed. Fix the problem above and run local-start.cmd again.
pause
exit /b 1
