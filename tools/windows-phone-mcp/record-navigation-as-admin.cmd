@echo off
setlocal
cd /d "%~dp0"
set "recorderNode=%ProgramFiles%\nodejs\node.exe"
if not exist "%recorderNode%" (
  echo Node.js was not found at "%recorderNode%".
  pause
  exit /b 1
)
if not exist "%~dp0dist\record-navigation.js" (
  echo Build this package first with npm.cmd run build:bridge.
  pause
  exit /b 1
)
echo Windows Phone navigation recorder
echo Use the local URL printed below. Keep this window open while recording.
echo For an elevated emulator, right-click this file and choose Run as administrator.
"%recorderNode%" "%~dp0dist\record-navigation.js" --ready-file "%~dp0build\navigation-console-admin.ready.json"
if errorlevel 1 pause
