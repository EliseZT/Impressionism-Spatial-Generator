@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 (
  echo Python 3.12 launcher (py) was not found. Install Python 3.12 first.
  pause
  exit /b 1
)
py -3.12 -m venv .venv
if errorlevel 1 goto failed
.venv\Scripts\python.exe -m pip install --upgrade pip
if errorlevel 1 goto failed
.venv\Scripts\python.exe -m pip install -r requirements.txt
if errorlevel 1 goto failed
echo Setup complete. Double-click startup bat next time.
pause
exit /b 0
:failed
echo Environment setup failed. Check Python 3.12 and network access.
pause
exit /b 1
