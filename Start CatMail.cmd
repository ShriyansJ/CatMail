@echo off
setlocal
title CatMail
cd /d "%~dp0"
if not exist "server\launch.js" (
  echo CatMail is still inside the zip. Right-click the zip, choose Extract All, then open Start CatMail from the new folder.
  pause
  exit /b 1
)
rem The download brings its own copy of Node.js. Without it, the installed one is used.
set "NODE=%~dp0runtime\node.exe"
if exist "%NODE%" goto ready
set "NODE=node"
where node >nul 2>nul
if errorlevel 1 (
  echo CatMail needs Node.js. Install it from https://nodejs.org, then open this again.
  pause
  exit /b 1
)
node -e "process.exit(parseInt(process.versions.node)>=24?0:1)"
if errorlevel 1 (
  echo CatMail needs a newer Node.js. Install the latest from https://nodejs.org, then open this again.
  pause
  exit /b 1
)
:ready
if exist "node_modules\@anthropic-ai\sdk\package.json" goto start
echo Getting CatMail ready. This happens once and takes a minute.
call npm install --omit=dev --no-audit --no-fund
if errorlevel 1 (
  echo Setup did not finish. Check your internet connection and open this again.
  pause
  exit /b 1
)
:start
echo Starting CatMail
"%NODE%" server\launch.js
if errorlevel 1 pause
