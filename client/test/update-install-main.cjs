// Настоящий electron/main.cjs для проверки обновления (update-install.cjs): временная папка профиля, окно за краем экрана.
// Адрес выпусков подменяется на локальный сервер теста (это работает только вне собранного exe).
const { app } = require('electron');
const path = require('path');

app.setPath('userData', process.env.GLOW_TEST_USERDATA);
app.on('browser-window-created', (_e, win) => {
  win.setPosition(-4500, 0);
  win.setSkipTaskbar(true);
});
require(path.join(__dirname, '../electron/main.cjs'));
