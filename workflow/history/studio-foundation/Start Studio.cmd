@echo off
setlocal
cd /d "%~dp0"
python -c "import sys; assert sys.version_info >= (3, 10)" >nul 2>&1
if errorlevel 1 (
  py -3 start-studio.py %*
) else (
  python start-studio.py %*
)
if errorlevel 1 pause
