// Два окна с независимыми сессиями: «ПК» и «телефон».
// Окна видимые (иначе Chromium не рисует кадры и анимации стоят), но вынесены за край экрана
// и не берут фокус — случайный клик не собьёт сценарий
const { app, BrowserWindow } = require('electron');
// Окна за краем экрана Windows считает перекрытыми — без этих флагов Chromium перестаёт в них рисовать
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.whenReady().then(() => {
  const url = process.env.GLOW_URL || 'http://localhost:5173';
  const web = (part) => ({ partition: part + Date.now(), backgroundThrottling: false });
  const away = { show: true, x: -6000, y: 0, focusable: false, skipTaskbar: true };
  const pc = new BrowserWindow({ width: 1280, height: 800, ...away, webPreferences: web('pc-') });
  pc.loadURL(url);
  const ph = new BrowserWindow({ width: Number(process.env.PH_W || 390), height: Number(process.env.PH_H || 844), ...away, x: -4500, webPreferences: web('ph-') });
  ph.webContents.setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Mobile Safari/537.36');
  ph.loadURL(url);
});
