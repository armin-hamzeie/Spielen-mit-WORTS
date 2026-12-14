@echo off
setlocal EnableExtensions
rem ---------------------------------------------------------------------------
rem  Gets the latest code from GitHub and restarts Frage locally:
rem  git pull, then local-start.cmd (installs new packages, rebuilds,
rem  migrates the database and restarts the API + website windows).
rem ---------------------------------------------------------------------------
rem git pull may rewrite this very file while it runs, and cmd reads scripts line by line:
rem run from a temporary copy instead.
if /i not "%~1"=="--from-temp" (
  copy /y "%~f0" "%TEMP%\frage-local-update.cmd" >nul
  "%TEMP%\frage-local-update.cmd" --from-temp "%~dp0"
  exit /b
)
set "ROOT=%~2"
cd /d "%ROOT%"
echo.
echo  ===== Frage.ir - local update =====
echo.
where git >nul 2>&1 || (echo   [x] git is not installed. & pause & exit /b 1)
for /f %%b in ('git rev-parse --abbrev-ref HEAD') do set "BRANCH=%%b"
echo Pulling the latest code for branch %BRANCH%...
git pull --ff-only
if errorlevel 1 (
  echo   [x] git pull failed. If you changed files locally, commit or stash them first: git stash
  pause
  exit /b 1
)
call "%ROOT%local-start.cmd"
