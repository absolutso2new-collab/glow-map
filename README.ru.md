# Glow

**[English](README.md)** · **[Русский](README.ru.md)** · **[简体中文](README.zh-CN.md)**

Self-hosted приложение «друзья на живой карте» в духе Zenly и Blink (React + TypeScript + Fastify + WebSockets + Capacitor Android + Electron). Показывает, где друзья, их заряд и скорость, позволяет переписываться и кидать «бампы».

## Возможности
- **Живая карта**: геолокация друзей в реальном времени, заряд батареи, скорость движения и умные места.
- **Чат**: текст, фото, голосовые сообщения, стикеры, реакции и «бампы».
- **Маркет и кастомизация**: хвосты на карте, стикеры и иконки приложения.
- **Кроссплатформенность**: Web, Windows (Electron) и Android (Capacitor).
- **Полностью свой сервер**: настраивается через `VITE_SERVER_URL`, локальная БД, чистые синтезированные звуки без сторонних ассетов.

## Быстрый старт
1. Скопируйте `.env.example` в `.env` и укажите `VITE_SERVER_URL` и `ALLOWED_ORIGIN_DOMAIN`.
2. Запустите сервер:
```powershell
cd server
npm install
npm run dev
```
3. Запустите клиент:
```powershell
cd client
npm install
npm run dev
```

## Лицензия
MIT — см. [LICENSE](LICENSE).
