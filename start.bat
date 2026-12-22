@echo off
chcp 65001 >nul
title Glow — режим разработки
rem Сервер с автоперезапуском + Vite с горячей перезагрузкой. Для обычного запуска есть start-server.bat
start "Glow API" cmd /k "cd /d %~dp0server && npm run dev"
start "Glow Web" cmd /k "cd /d %~dp0client && npm run dev"
timeout /t 4 /nobreak >nul
start http://localhost:5173
