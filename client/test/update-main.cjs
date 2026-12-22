// Одно окно «телефон» для проверки окна обновления (см. update.cjs)
const { app, BrowserWindow } = require('electron');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: Number(process.env.PH_W || 412),
    height: Number(process.env.PH_H || 892),
    show: true,
    x: -4500,
    y: 0,
    focusable: false,
    skipTaskbar: true,
    webPreferences: { partition: 'upd-' + Date.now(), backgroundThrottling: false }
  });
  win.loadURL(process.env.GLOW_URL || 'http://localhost:3140');
});
