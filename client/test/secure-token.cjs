// Токен в exe: старый открытый токен из localStorage при запуске переезжает в зашифрованный файл (safeStorage),
// открытая копия стирается; окно не уходит со страницы приложения. Сеть к серверу в тесте отрезана.
// Запуск (после npm run build): node client/test/secure-token.cjs
const { _electron } = require('playwright-core');
const fs = require('fs');
const os = require('os');
const path = require('path');

let failed = 0;
const check = (cond, label) => {
  if (!cond) failed++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${label}`);
};

(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'glow-secure-'));
  const app = await _electron.launch({
    executablePath: path.join(__dirname, '../node_modules/electron/dist/electron.exe'),
    args: [path.join(__dirname, 'secure-main.cjs')],
    env: { ...process.env, GLOW_TEST_USERDATA: userData }
  });
  const p = await app.firstWindow();
  // Никаких запросов к настоящему серверу: тест про хранение, а не про вход
  await p.context().route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  await p.waitForLoadState('domcontentloaded');

  const TOKEN = 'T'.repeat(10) + Math.random().toString(36).slice(2).replace(/[^a-z0-9]/g, '') + '_-abcDEF123';
  // Как было в 3.12: токен открыто в localStorage
  await p.evaluate((t) => localStorage.setItem('glow:token', t), TOKEN);
  await p.reload();
  await p.waitForLoadState('domcontentloaded');
  await p.waitForTimeout(1500);

  const legacy = await p.evaluate(() => localStorage.getItem('glow:token'));
  const stored = await p.evaluate(() => window.glowDesktop.tokenGet());
  const file = path.join(userData, 'session.bin');
  check(legacy === null, 'migration: plain token removed from localStorage');
  check(stored === TOKEN, 'migration: token moved to encrypted storage');
  check(fs.existsSync(file) && !fs.readFileSync(file).includes(Buffer.from(TOKEN)), 'session.bin exists and does not contain the token in plain text');

  check((await p.evaluate(() => window.glowDesktop.tokenSet('<script>'))) === false, 'tokenSet rejects junk');
  check((await p.evaluate(() => window.glowDesktop.tokenSet(null))) === true && !fs.existsSync(file), 'tokenSet(null) deletes the file');

  // Окно не уходит со страницы приложения
  await p.evaluate(() => {
    location.href = 'http://example.com/';
  }).catch(() => undefined);
  await p.waitForTimeout(800);
  check(p.url().startsWith('file://'), `navigation away from the app is blocked (${p.url().slice(0, 40)})`);

  const sandboxed = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences().sandbox);
  check(sandboxed === true, 'renderer is sandboxed');

  await app.close();
  fs.rmSync(userData, { recursive: true, force: true });
  console.log(`\nsecure-token: ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('ERROR', e);
  process.exit(1);
});
