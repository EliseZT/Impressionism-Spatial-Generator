@echo off
cd /d "%~dp0"
python -c "import sys; assert sys.version_info >= (3, 9)" >nul 2>&1
if not errorlevel 1 (
  python save-results.py
) else (
  py -3 save-results.py
)
pause
