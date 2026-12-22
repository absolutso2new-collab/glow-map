# Glow

**[English](README.md)** · **[Русский](README.ru.md)** · **[简体中文](README.zh-CN.md)**

Self-hosted live friend map & social messenger in the spirit of Zenly / Blink (React + TypeScript + Fastify + WebSockets + Capacitor Android + Electron). See where friends are, their battery level and speed, chat with text/photos/voice/stickers, and send bumps.

![Glow Walkthrough](docs/media/glow_walkthrough.gif)

### Screenshots
| Live Map | Friends |
| :---: | :---: |
| ![Map](docs/media/glow_map.png) | ![Friends](docs/media/glow_friends.png) |
| **Market** | **Profile** |
| ![Market](docs/media/glow_market.png) | ![Profile](docs/media/glow_profile.png) |

## Features
- **Live Map**: real-time friend locations, battery percentage, movement speed, and smart places.
- **Rich Chat**: text, photos, voice messages, stickers, reactions, and screen-shaking bumps.
- **Market & Customization**: trails, stickers, and custom app icons.
- **Multi-Platform**: Web, Windows Desktop (Electron), and Android (Capacitor).
- **100% Self-Hosted**: bring your own server (`VITE_SERVER_URL`), local SQLite/Postgres database, and royalty-free procedural sounds.

## Quick Start (Self-Hosted: Render + PC + Android)
1. **Deploy your own server** (free on [Render](https://render.com/) using the included `render.yaml` / `Dockerfile`, or run locally with `cd server && npm install && npm run dev`).
2. **Run `Setup-Glow.bat`** on Windows:
   - Enter your server URL (e.g. `https://my-glow.onrender.com` or `http://localhost:3000`).
   - Choose what to build: **Windows PC (`.exe`)**, **Android (`.apk`)**, or **both**.
3. Share the built `.exe` / `.apk` with your friends — everyone connects to your own private server!

## License
MIT — see [LICENSE](LICENSE).
