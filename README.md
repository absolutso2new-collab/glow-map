# Glow

**[English](README.md)** · **[Русский](README.ru.md)** · **[简体中文](README.zh-CN.md)**

Self-hosted live friend map & social messenger in the spirit of Zenly / Blink (React + TypeScript + Fastify + WebSockets + Capacitor Android + Electron). See where friends are, their battery level and speed, chat with text/photos/voice/stickers, and send bumps.

## Features
- **Live Map**: real-time friend locations, battery percentage, movement speed, and smart places.
- **Rich Chat**: text, photos, voice messages, stickers, reactions, and screen-shaking bumps.
- **Market & Customization**: trails, stickers, and custom app icons.
- **Multi-Platform**: Web, Windows Desktop (Electron), and Android (Capacitor).
- **100% Self-Hosted**: bring your own server (`VITE_SERVER_URL`), local SQLite/Postgres database, and royalty-free procedural sounds.

## Quick Start
1. Copy `.env.example` to `.env` and configure `VITE_SERVER_URL` and `ALLOWED_ORIGIN_DOMAIN`.
2. Start the server:
```powershell
cd server
npm install
npm run dev
```
3. Start the client:
```powershell
cd client
npm install
npm run dev
```

## License
MIT — see [LICENSE](LICENSE).
