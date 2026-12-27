@echo off
chcp 950 >nul
cd /d "%~dp0"
title 一鍵下載網站

rem ---- 1. 找 Python：優先用「套件已經裝好」的那個版本（電腦上可能同時有好幾版，升級後預設的新版會沒有套件）----
set "PY="
set "CHK=import requests, bs4, playwright"
py -3 -c "%CHK%" >nul 2>nul && set "PY=py -3"
if defined PY goto run
python -c "%CHK%" >nul 2>nul && set "PY=python"
if defined PY goto run
for %%V in (3.15 3.14 3.13 3.12 3.11 3.10 3.9) do if not defined PY py -%%V -c "%CHK%" >nul 2>nul && set "PY=py -%%V"
if defined PY goto run

rem ---- 2. 都沒有裝好套件：找一個能用的 Python 來安裝 ----
py -3 -c "import sys" >nul 2>nul && set "PY=py -3"
if not defined PY python -c "import sys" >nul 2>nul && set "PY=python"
if not defined PY goto nopython
echo.
echo 正在安裝需要的套件，大約需要幾分鐘，請稍候…
echo.
%PY% -m pip install --disable-pip-version-check requests beautifulsoup4 playwright
if errorlevel 1 goto pipfail
echo.
echo 下載瀏覽器核心（約 150MB，只需要一次）…
%PY% -m playwright install chromium
if errorlevel 1 echo 瀏覽器核心安裝失敗：仍可使用，只是少了「瀏覽器攔截」這一步。

:run
if not exist "site_downloader_universal.py" goto nofile
%PY% site_downloader_universal.py %*
echo.
pause
exit /b

:nopython
echo.
echo 找不到 Python，這個工具需要先安裝 Python 3。
echo 即將開啟 Python 官網，下載安裝時請務必勾選「Add python.exe to PATH」，
echo 裝好之後再點兩下這個檔案。
echo.
start "" https://www.python.org/downloads/
pause
exit /b 1

:pipfail
echo.
echo 套件安裝失敗，請把上面的訊息截圖傳給提供這個工具的人。
pause
exit /b 1

:nofile
echo.
echo 找不到 site_downloader_universal.py。
echo 請確認它跟這個 .bat 放在同一個資料夾；如果是壓縮檔，要先「解壓縮」再執行。
pause
exit /b 1
