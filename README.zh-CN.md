# Glow

**[English](README.md)** · **[Русский](README.ru.md)** · **[简体中文](README.zh-CN.md)**

自托管实时好友地图与社交聊天应用，灵感源自 Zenly / Blink（React + TypeScript + Fastify + WebSockets + Capacitor Android + Electron）。实时查看好友位置、电量与移动速度，支持文字/图片/语音/贴纸聊天和碰一碰互动。

## 核心功能
- **实时地图**：好友实时位置、电量百分比、移动速度与智能地点标记。
- **丰富聊天**：支持文字、图片、语音消息、贴纸、表情回应与全屏互动特效。
- **商店与个性化**：地图轨迹、贴纸与自定义应用图标。
- **多端支持**：Web、Windows 桌面端（Electron）与 Android（Capacitor）。
- **100% 自托管**：通过 `VITE_SERVER_URL` 指向自己的服务器，使用无版权合成音效。

## 快速开始
1. 复制 `.env.example` 为 `.env` 并配置 `VITE_SERVER_URL` 与 `ALLOWED_ORIGIN_DOMAIN`。
2. 启动服务端：
```powershell
cd server
npm install
npm run dev
```
3. 启动客户端：
```powershell
cd client
npm install
npm run dev
```

## 许可证
MIT — 详见 [LICENSE](LICENSE)。
