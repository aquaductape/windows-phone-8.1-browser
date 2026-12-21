@echo off
setlocal
set "recorderNode=%ProgramFiles%\nodejs\node.exe"
if not exist "%recorderNode%" (
  echo Node.js was not found at "%recorderNode%".
  pause
  exit /b 1
)
if not exist "%~dp0dist\index.js" (
  echo Build the package first with npm.cmd run build:bridge.
  pause
  exit /b 1
)
echo This opens Accelerometer Tools and temporarily stops Tailscale if needed.
echo Keep this window open until the result confirms restoration.
"%recorderNode%" "%~dp0dist\index.js" --open-tools-manage-tailscale
echo.
pause
