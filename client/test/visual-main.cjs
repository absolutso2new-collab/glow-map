// Окно «телефон» с плотностью пикселей как у телефона (DSF) и, по желанию, чужим User-Agent (UA) — для visual.cjs
const { app, BrowserWindow } = require('electron');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('force-device-scale-factor', process.env.DSF || '2');
if (process.env.UA) app.userAgentFallback = process.env.UA;
app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: Number(process.env.PH_W || 412),
    height: Number(process.env.PH_H || 892),
    show: true,
    x: -4500,
    y: 0,
    focusable: false,
    // Размер страницы ровно PH_W × PH_H, без рамки окна
    useContentSize: true,
    skipTaskbar: true,
    webPreferences: { partition: 'vis-' + Date.now(), backgroundThrottling: false }
  });
  if (process.env.UA) win.webContents.setUserAgent(process.env.UA);
  win.loadURL(process.env.GLOW_URL || 'http://localhost:3140');
});
