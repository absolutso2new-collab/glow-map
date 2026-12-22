# Glow

**[English](README.md)** · **[Русский](README.ru.md)** · **[简体中文](README.zh-CN.md)**

Self-hosted приложение «друзья на живой карте» в духе Zenly и Blink (React + TypeScript + Fastify + WebSockets + Capacitor Android + Electron). Показывает, где друзья, их заряд и скорость, позволяет переписываться и кидать «бампы».

![Glow Demo](docs/media/glow_demo.gif)

![Glow Preview](docs/media/glow_preview.png)

## Возможности
- **Живая карта**: геолокация друзей в реальном времени, заряд батареи, скорость движения и умные места.
- **Чат**: текст, фото, голосовые сообщения, стикеры, реакции и «бампы».
- **Маркет и кастомизация**: хвосты на карте, стикеры и иконки приложения.
- **Кроссплатформенность**: Web, Windows (Electron) и Android (Capacitor).
- **Полностью свой сервер**: настраивается через `VITE_SERVER_URL`, локальная БД, чистые синтезированные звуки без сторонних ассетов.

## Быстрый старт (Свой сервер на Render + ПК + Android)
1. **Поднимите свой сервер** (бесплатно на [Render](https://render.com/) по готовому `render.yaml` / `Dockerfile`, либо локально: `cd server && npm install && npm run dev`).
2. **Запустите `Setup-Glow.bat`** на Windows:
   - Введите адрес своего сервера (например `https://my-glow.onrender.com` или `http://localhost:3000`).
   - Выберите сборку: **Windows ПК (`.exe`)**, **Android (`.apk`)** или **оба сразу**.
3. Раздайте собранные `.exe` / `.apk` друзьям — все будут подключены к вашему личному серверу!

## Лицензия
MIT — см. [LICENSE](LICENSE).
