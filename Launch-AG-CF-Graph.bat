@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [AG-CF.Graph] Error: Node.js was not found in PATH. Install Node.js 20+ and try again.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [AG-CF.Graph] Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo [AG-CF.Graph] Error: npm install failed.
    pause
    exit /b 1
  )
)

echo [AG-CF.Graph] Starting localhost workbench at http://127.0.0.1:5173 ...
call npx vite --host 127.0.0.1 --open
exit /b %errorlevel%
