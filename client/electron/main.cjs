const { app, BrowserWindow, ipcMain, nativeImage, net, safeStorage, shell, session } = require('electron');
const { execFile, spawn } = require('child_process');
const os = require('os');
const fs = require('fs');
const path = require('path');

// Выбранная иконка приложения (выбирается в настройках Glow)
const ICONS = ['default', 'night', 'nature', 'autumn', 'halloween', 'winter', 'love', 'gold', 'neon'];
const prefsFile = () => path.join(app.getPath('userData'), 'glow-prefs.json');
function readPrefs() {
  try {
    return JSON.parse(fs.readFileSync(prefsFile(), 'utf8'));
  } catch {
    return {};
  }
}
function iconPath(name) {
  const p = path.join(__dirname, '../dist/app-icons', `${name}.png`);
  return fs.existsSync(p) ? p : path.join(__dirname, 'icon.png');
}

// ---------- Защита собранного exe (в разработке и в тестовых окнах Electron всё это выключено) ----------
const PACKAGED = app.isPackaged === true;

/** Запущен ли процесс с отладкой: --inspect*, --remote-debugging-*, ELECTRON_RUN_AS_NODE, отладочные NODE_OPTIONS */
function debugRequested() {
  const flag = /^--(inspect(-brk|-port|-publish-uid)?|debug(-brk)?|remote-debugging-(port|pipe)|remote-allow-origins)(=|$)/i;
  if (process.argv.slice(1).some((a) => flag.test(a))) return true;
  if (/--inspect|--debug/i.test(process.env.NODE_OPTIONS || '')) return true;
  if (process.env.ELECTRON_RUN_AS_NODE) return true;
  return ['inspect', 'inspect-brk', 'remote-debugging-port', 'remote-debugging-pipe'].some((name) => app.commandLine.hasSwitch(name));
}
if (PACKAGED && debugRequested()) app.exit(1);

/** Сочетания, которыми открывают DevTools */
function isDevToolsKey(input) {
  const key = String(input.key || '').toLowerCase();
  if (key === 'f12') return true;
  return (input.control || input.meta) && input.shift && ['i', 'j', 'c'].includes(key);
}

if (!app.requestSingleInstanceLock()) app.quit();

// Для всех окон и вкладок (в том числе будущих): никаких <webview>, никаких переходов на чужие адреса
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (e) => e.preventDefault());
  contents.on('will-redirect', (e, url) => {
    if (!isAppUrl(url)) e.preventDefault();
  });
  if (PACKAGED) {
    contents.on('devtools-opened', () => contents.closeDevTools());
    contents.on('before-input-event', (e, input) => {
      if (input.type === 'keyDown' && isDevToolsKey(input)) e.preventDefault();
    });
  }
});

let win = null;

const devUrl = process.env.GLOW_DEV_URL || '';
/** Страница самого приложения (из exe или dev-сервера), а не что-то чужое */
function isAppUrl(url) {
  return String(url).startsWith('file://') || (!!devUrl && String(url).startsWith(devUrl));
}
const fromApp = (e) => isAppUrl(e.senderFrame?.url ?? '');
function isHttps(url) {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

// ---------- Токен сессии: зашифрован средствами Windows (DPAPI) — другой пользователь ПК или копия файла его не прочтут ----------
const tokenFile = () => path.join(app.getPath('userData'), 'session.bin');
const TOKEN_RE = /^[A-Za-z0-9_-]{20,200}$/;

ipcMain.handle('glow:token-get', (e) => {
  if (!fromApp(e) || !safeStorage.isEncryptionAvailable()) return null;
  try {
    const t = safeStorage.decryptString(fs.readFileSync(tokenFile()));
    return TOKEN_RE.test(t) ? t : null;
  } catch {
    return null;
  }
});

ipcMain.handle('glow:token-set', (e, token) => {
  if (!fromApp(e) || !safeStorage.isEncryptionAvailable()) return false;
  try {
    if (token == null) {
      fs.rmSync(tokenFile(), { force: true });
      return true;
    }
    if (typeof token !== 'string' || !TOKEN_RE.test(token)) return false;
    const tmp = tokenFile() + '.tmp';
    fs.writeFileSync(tmp, safeStorage.encryptString(token));
    fs.renameSync(tmp, tokenFile());
    return true;
  } catch {
    return false;
  }
});

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 380,
    minHeight: 640,
    title: 'Glow',
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    icon: iconPath(ICONS.includes(readPrefs().icon) ? readPrefs().icon : 'default'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      // В собранном exe DevTools нет совсем (F12 и меню ничего не открывают)
      devTools: !PACKAGED
    }
  });
  if (PACKAGED) win.webContents.closeDevTools();

  // Микрофон (голосовые), уведомления и геолокация — без лишних вопросов
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(['media', 'notifications', 'geolocation', 'clipboard-sanitized-write'].includes(permission));
  });

  // Внешние ссылки открываем в обычном браузере — и только https (не file:, не ms-…: и прочие схемы Windows)
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isHttps(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  // Само окно никуда не уходит со страницы приложения
  win.webContents.on('will-navigate', (e, url) => {
    if (isAppUrl(url)) return;
    e.preventDefault();
    if (isHttps(url)) void shell.openExternal(url);
  });

  // Интерфейс рисуется под телефон; на большом окне ПК увеличиваем масштаб, чтобы не было мелко
  const fitZoom = () => {
    if (!win || win.isDestroyed()) return;
    const [w, h] = win.getContentSize();
    const zoom = Math.max(1, Math.min(1.5, Math.min(w / 1280, h / 800)));
    win.webContents.setZoomFactor(Math.round(zoom * 20) / 20);
  };
  win.on('resize', fitZoom);
  win.webContents.on('did-finish-load', fitZoom);

  if (devUrl) win.loadURL(devUrl);
  else win.loadFile(path.join(__dirname, '../dist/index.html'));
}

app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

ipcMain.handle('glow:get-icon', () => (ICONS.includes(readPrefs().icon) ? readPrefs().icon : 'default'));
ipcMain.handle('glow:set-icon', (_e, name) => {
  if (!ICONS.includes(name)) return false;
  try {
    fs.writeFileSync(prefsFile(), JSON.stringify({ ...readPrefs(), icon: name }));
  } catch {
    /* не сохранилось — иконка всё равно сменится до перезапуска */
  }
  win?.setIcon(nativeImage.createFromPath(iconPath(name)));
  return true;
});

// ---------- Обновление ----------
// Установленное приложение (с 3.18): качаем установщик нового выпуска во временную папку и запускаем его — он закрывает
// это окно, ставит новую версию поверх и сам открывает Glow. Портативная копия (3.17 и старше, PORTABLE_EXECUTABLE_FILE):
// качаем новый exe рядом со старым, перезапускаемся, старый убираем. Так старые версии переезжают на установщик сами:
// новый exe в релизе — это установщик, и скрипт ниже его просто запускает.
const RELEASES_PREFIX = process.env.GLOW_TEST_RELEASES_PREFIX && !PACKAGED ? process.env.GLOW_TEST_RELEASES_PREFIX : 'https://github.com/absolutso2new-collab/glow-releases/';
const UPDATE_DIR = () => path.join(app.getPath('temp'), 'glow-update');
let updating = false;

function canWrite(dir) {
  try {
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

// Точка от службы геолокации Windows (Wi-Fi рядом): на ноутбуке это десятки метров, а по IP — соседний город.
// Chromium в Electron без ключа Google так не умеет, поэтому спрашиваем Windows напрямую.
const WIN_LOCATION = [
  'Add-Type -AssemblyName System.Device',
  '$w = New-Object System.Device.Location.GeoCoordinateWatcher([System.Device.Location.GeoPositionAccuracy]::High)',
  '[void]$w.TryStart($false, [TimeSpan]::FromSeconds(8))',
  '$end = (Get-Date).AddSeconds(10)',
  'while ($w.Position.Location.IsUnknown -and (Get-Date) -lt $end) { Start-Sleep -Milliseconds 250 }',
  '$l = $w.Position.Location',
  'if (-not $l.IsUnknown) { [string]::Format([Globalization.CultureInfo]::InvariantCulture, "{0},{1},{2}", $l.Latitude, $l.Longitude, $l.HorizontalAccuracy) }',
  '$w.Stop()'
].join('; ');
let winLocationBusy = null;
ipcMain.handle('glow:win-location', () => {
  if (process.platform !== 'win32') return null;
  winLocationBusy ??= new Promise((resolve) => {
    const child = execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WIN_LOCATION], { timeout: 20000, windowsHide: true }, (err, out) => {
      winLocationBusy = null;
      const [lat, lng, accuracy] = String(out || '').trim().split(',').map(Number);
      resolve(!err && Number.isFinite(lat) && Number.isFinite(lng) && Number.isFinite(accuracy) ? { lat, lng, accuracy } : null);
    });
    // Фоновая работа не должна отнимать процессор у окна и карты
    try {
      if (child.pid) os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
    } catch {
      /* не вышло понизить приоритет — не страшно */
    }
  });
  return winLocationBusy;
});

ipcMain.handle('glow:install-update', async (e, url, version) => {
  if (!fromApp(e)) return { ok: false, error: 'Нет доступа' };
  const portable = process.env.PORTABLE_EXECUTABLE_FILE;
  const current = portable || '';
  // Установленное приложение обновляется только в собранном виде (в разработке ставить нечего)
  if (!portable && !(PACKAGED || process.env.GLOW_TEST_RELEASES_PREFIX)) return { ok: false, error: 'Обновление работает только в собранном exe' };
  if (typeof url !== 'string' || !url.startsWith(RELEASES_PREFIX)) return { ok: false, error: 'Неизвестный адрес обновления' };
  if (updating) return { ok: false, error: 'Уже скачиваем' };
  updating = true;
  const safeVersion = String(version).replace(/[^0-9A-Za-z.]/g, '');
  const sameDir = portable ? path.dirname(current) : '';
  let dir;
  if (portable) {
    dir = canWrite(sameDir) ? sameDir : app.getPath('downloads');
  } else {
    dir = UPDATE_DIR();
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      /* ниже запись не удастся — вернём ошибку */
    }
  }
  const target = path.join(dir, `Glow-${safeVersion}.exe`);
  const part = target + '.part';
  try {
    const res = await net.fetch(url, { redirect: 'follow' });
    if (!res.ok || !res.body) throw new Error(`Сервер обновлений ответил ${res.status}`);
    const total = Number(res.headers.get('content-length')) || 0;
    let done = 0;
    let lastEmit = 0;
    const out = fs.createWriteStream(part);
    const reader = res.body.getReader();
    for (;;) {
      const { value, done: end } = await reader.read();
      if (end) break;
      if (!out.write(value)) await new Promise((r) => out.once('drain', r));
      done += value.length;
      const now = Date.now();
      if (now - lastEmit > 120 && !e.sender.isDestroyed()) {
        lastEmit = now;
        e.sender.send('glow:update-progress', { done, total });
      }
    }
    await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())));
    if (total && done !== total) throw new Error('Файл скачался не целиком, попробуй ещё раз');
    if (!e.sender.isDestroyed()) e.sender.send('glow:update-progress', { done, total: done });
    fs.renameSync(part, target);

    if (!portable) {
      // Установщик сам закроет Glow, поставит новую версию поверх и откроет её (--updated: обновление, а не первая установка).
      // Окно с полосой установки видно — если что-то пойдёт не так, это не молчаливый провал
      spawn(target, ['--updated'], { detached: true, stdio: 'ignore' }).unref();
      setTimeout(() => app.exit(0), 400);
      return { ok: true };
    }

    // Скрипт ждёт, пока старое окно закроется, убирает старый exe (если он лежал в той же папке) и запускает новый
    const script = path.join(os.tmpdir(), `glow-update-${Date.now()}.cmd`);
    const lines = ['@echo off', 'set /a n=0', 'ping -n 3 127.0.0.1 >nul'];
    if (dir === sameDir && target.toLowerCase() !== current.toLowerCase()) {
      lines.push(':retry', `del /f /q "${current}" >nul 2>nul`, `if not exist "${current}" goto done`, 'set /a n+=1', 'if %n% GEQ 20 goto done', 'ping -n 2 127.0.0.1 >nul', 'goto retry', ':done');
    }
    lines.push(`start "" "${target}"`, '(goto) 2>nul & del "%~f0"');
    fs.writeFileSync(script, lines.join('\r\n'));
    spawn('cmd.exe', ['/c', script], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    setTimeout(() => app.exit(0), 400);
    return { ok: true };
  } catch (err) {
    updating = false;
    try {
      fs.rmSync(part, { force: true });
    } catch {
      /* не страшно */
    }
    return { ok: false, error: err && err.message ? err.message : 'Не удалось обновить' };
  }
});

// Скачанные установщики прошлых обновлений больше не нужны: убираем, когда приложение уже работает
function cleanUpdateDir() {
  try {
    const dir = UPDATE_DIR();
    for (const name of fs.readdirSync(dir)) {
      if (/^Glow-[0-9A-Za-z.]+.exe(.part)?$/.test(name)) fs.rmSync(path.join(dir, name), { force: true });
    }
  } catch {
    /* папки нет или файл занят установщиком — не страшно */
  }
}

app.whenReady().then(() => {
  createWindow();
  setTimeout(cleanUpdateDir, 30_000);
});
app.on('window-all-closed', () => app.quit());
