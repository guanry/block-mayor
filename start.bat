@echo off
cd /d "%~dp0"
start "" "http://127.0.0.1:8088/"
where python >nul 2>nul
if %errorlevel%==0 (
  python server.py
) else (
  "D:\Python\Python313\python.exe" server.py
)
