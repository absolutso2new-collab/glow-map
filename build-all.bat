@echo off
chcp 65001 >nul
title Glow — сборка exe и apk
cd /d "%~dp0client"

rem Адрес сервера можно «зашить» в сборку: build-all.bat https://my-glow.example.com
if not "%~1"=="" set VITE_SERVER_URL=%~1

echo.
echo [1/2] Windows: Glow.exe
call npm run build:exe || goto :fail

echo.
echo [2/2] Android: Glow.apk
call npx cap sync android || goto :fail
call node scripts\build-apk.cjs || goto :fail

echo.
echo Готово. Файлы лежат в папке dist-bin:
dir /b "%~dp0dist-bin\*.exe" "%~dp0dist-bin\*.apk"
pause
exit /b 0

:fail
echo.
echo Сборка упала — смотри сообщения выше.
pause
exit /b 1
