# Glow

**[English](README.md)** · **[Русский](README.ru.md)** · **[简体中文](README.zh-CN.md)**

自托管实时好友地图与社交聊天应用，灵感源自 Zenly / Blink（React + TypeScript + Fastify + WebSockets + Capacitor Android + Electron）。实时查看好友位置、电量与移动速度，支持文字/图片/语音/贴纸聊天和碰一碰互动。

![Glow Walkthrough](docs/media/glow_walkthrough.gif)

### 界面截图
| 实时地图 | 好友 |
| :---: | :---: |
| ![地图](docs/media/glow_map.png) | ![好友](docs/media/glow_friends.png) |
| **商店** | **个人资料** |
| ![商店](docs/media/glow_market.png) | ![个人资料](docs/media/glow_profile.png) |

## 核心功能
- **实时地图**：好友实时位置、电量百分比、移动速度与智能地点标记。
- **丰富聊天**：支持文字、图片、语音消息、贴纸、表情回应与全屏互动特效。
- **商店与个性化**：地图轨迹、贴纸与自定义应用图标。
- **多端支持**：Web、Windows 桌面端（Electron）与 Android（Capacitor）。
- **100% 自托管**：通过 `VITE_SERVER_URL` 指向自己的服务器，使用无版权合成音效。

## 快速开始（自建 Render 服务器 + PC + Android）
1. **部署自己的服务端**（使用仓库内置的 `render.yaml` / `Dockerfile` 免费部署到 [Render](https://render.com/)，或本地运行 `cd server && npm install && npm run dev`）。
2. 在 Windows 上运行 **`Setup-Glow.bat`**：
   - 输入你的服务器地址（例如 `https://my-glow.onrender.com` 或 `http://localhost:3000`）。
   - 选择构建目标：**Windows 桌面端（`.exe`）**、**Android（`.apk`）** 或 **全部构建**。
3. 将生成的 `.exe` / `.apk` 分享给朋友即可连接到你的私人服务器！

## 许可证
MIT — 详见 [LICENSE](LICENSE)。
