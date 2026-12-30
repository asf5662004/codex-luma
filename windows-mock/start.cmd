@echo off
setlocal
cd /d "%~dp0" || exit /b 1
set "NODE_OPTIONS="
set "NODE_PATH="
set "NODE_EXTRA_CA_CERTS="
set "NODE_TLS_REJECT_UNAUTHORIZED="
set "NODE_USE_ENV_PROXY="
set "NODE_DEBUG="
"%~dp0engine\node.exe" "%~dp0mock.mjs"
if errorlevel 1 pause
endlocal
