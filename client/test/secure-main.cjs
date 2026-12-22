// Настоящий electron/main.cjs, но с временной папкой профиля (чтобы не задеть установленный Glow)
// и окном за краем экрана. Нужен тесту secure-token.cjs
const { app, BrowserWindow } = require('electron');
const path = require('path');

app.setPath('userData', process.env.GLOW_TEST_USERDATA);
app.on('browser-window-created', (_e, win) => {
  win.setPosition(-4500, 0);
  win.setSkipTaskbar(true);
});
require(path.join(__dirname, '../electron/main.cjs'));
void BrowserWindow;
