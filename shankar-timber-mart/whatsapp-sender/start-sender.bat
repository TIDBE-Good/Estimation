@echo off
rem WhatsApp sender for the online app (Vercel). Double-click to start; keep this window open (or minimised).
rem First time: asks for the app's address and the sender key (Settings -> WhatsApp in the app).
title WhatsApp sender - Shankar Timber Mart
cd /d "%~dp0"
rem The online app's sender keeps its WhatsApp login apart from the one the app on this computer uses
if not defined DATA_DIR set "DATA_DIR=%~dp0online-data"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org and run this again.
  pause
  exit /b 1
)

if not exist "node_modules\@whiskeysockets\baileys\package.json" (
  echo Installing WhatsApp - first time only, takes a minute or two...
  call npm install --omit=dev --no-audit --no-fund
  if errorlevel 1 (
    echo Could not install. Check the internet connection and run this again.
    pause
    exit /b 1
  )
)

if not exist "%DATA_DIR%\sender.config.json" (
  node sender.mjs --setup
  if errorlevel 1 ( pause & exit /b 1 )
)

:run
node sender.mjs
set code=%errorlevel%
if "%code%"=="3" (
  echo The WhatsApp sender is already running on this computer.
  pause
  exit /b 3
)
if "%code%"=="4" ( pause & exit /b 4 )
if "%code%"=="5" ( rmdir /s /q node_modules & echo Run this again to install WhatsApp afresh. & pause & exit /b 5 )
if "%code%"=="1" if not exist "%DATA_DIR%\sender.config.json" ( pause & exit /b 1 )
echo The sender stopped (code %code%). Starting again in 10 seconds - close this window to stop it.
rem (ping waits 10 seconds; "timeout" does not work when started without a window)
ping -n 11 127.0.0.1 >nul
goto run
