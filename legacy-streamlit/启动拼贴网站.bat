@echo off
setlocal
cd /d "%~dp0"
set "PYTHON=%~dp0.venv\Scripts\python.exe"
if exist "%PYTHON%" (
  "%PYTHON%" "%~dp0launch_jupyter.py"
) else (
  where py >nul 2>nul
  if not errorlevel 1 (
    py -3.12 "%~dp0launch_jupyter.py"
  ) else (
    python "%~dp0launch_jupyter.py"
  )
)
if errorlevel 1 pause
endlocal
