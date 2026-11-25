@echo off
REM Double-click to start Shankar Timber Mart on Windows.
cd /d "%~dp0"
if not exist .venv (
  echo First-time setup: creating Python environment...
  python -m venv .venv || (echo Please install Python 3.10+ from python.org and tick "Add to PATH". & pause & exit /b 1)
  .venv\Scripts\python -m pip install --upgrade pip
  .venv\Scripts\python -m pip install -r requirements.txt
)
start "" http://localhost:8000
.venv\Scripts\python manage.py run
pause
