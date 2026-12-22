// Проверка окна обновления: подменяем ответ GitHub и мост Electron, смотрим диалог, прогресс, «позже» и ручную проверку.
// Запуск: node client/test/update.cjs http://localhost:3140   → PNG в client/test/shots/
const { _electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const BASE = process.argv[2] || 'http://localhost:3140';
const out = path.join(__dirname, 'shots');
fs.mkdirSync(out, { recursive: true });
let failed = 0;
const check = (cond, label) => {
  if (!cond) failed++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${label}`);
};

(async () => {
  const app = await _electron.launch({
    executablePath: path.join(__dirname, '../node_modules/electron/dist/electron.exe'),
    args: [path.join(__dirname, 'update-main.cjs')],
    env: { ...process.env, GLOW_URL: BASE, PH_W: process.env.PH_W || '412', PH_H: process.env.PH_H || '892' }
  });
  const p = await app.firstWindow();
  p.on('pageerror', (e) => console.log('PAGEERR', e.message));

  // Регистрируем человека через API и входим его токеном
  const sfx = Math.random().toString(36).slice(2, 6);
  const reg = await (await fetch(BASE + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'upd_' + sfx, name: 'Обнова', password: 'test1234' }) })).json();

  const fake = (version) => {
    const rel = {
      tag_name: 'v' + version,
      body: '- Автообновление: приложение само предлагает новую версию\n- Push на телефон, когда Glow закрыт\n- Мелкие исправления',
      assets: [
        { name: 'Glow-' + version + '.exe', browser_download_url: 'https://github.com/absolutso2new-collab/glow-releases/releases/download/v' + version + '/Glow-' + version + '.exe', size: 81038831 },
        { name: 'Glow-' + version + '.apk', browser_download_url: 'https://github.com/absolutso2new-collab/glow-releases/releases/download/v' + version + '/Glow-' + version + '.apk', size: 18812798 }
      ]
    };
    window.__installs = [];
    const orig = window.fetch.bind(window);
    window.fetch = (u, ...rest) => (String(u).includes('api.github.com') ? Promise.resolve(new Response(JSON.stringify(rel), { status: 200 })) : orig(u, ...rest));
    let cb = null;
    window.glowDesktop = {
      setIcon: async () => true,
      getIcon: async () => 'default',
      onUpdateProgress: (f) => {
        cb = f;
        return () => (cb = null);
      },
      installUpdate: async (url, v) => {
        window.__installs.push({ url, v });
        for (let i = 1; i <= 5; i++) {
          await new Promise((r) => setTimeout(r, 150));
          cb && cb({ done: i * 100, total: 500 });
        }
        return window.__installFail ? { ok: false, error: 'Нет места на диске' } : { ok: true };
      }
    };
  };

  await p.addInitScript(([token]) => {
    localStorage.setItem('glow:token', token);
    localStorage.setItem('glow:server', location.origin);
    localStorage.setItem('glow:manual-location', JSON.stringify({ lat: 55.75, lng: 37.62 }));
  }, [reg.token]);
  await p.addInitScript(fake, '99.0.0');
  await p.goto(BASE);
  await p.locator('nav[aria-label="Разделы"]').waitFor({ timeout: 20000 });

  // 1. Через несколько секунд после запуска появляется окно
  await p.getByText('новая версия').waitFor({ timeout: 15000 });
  check(true, 'update dialog appears after launch');
  check(await p.getByText('glow 99.0.0').isVisible(), 'dialog shows new version number');
  check(await p.getByText('Push на телефон, когда Glow закрыт').isVisible(), 'dialog lists release notes');
  check(await p.getByText(/77 МБ/).isVisible(), 'dialog shows size of the exe');
  await p.waitForTimeout(500);
  await p.screenshot({ path: path.join(out, 'upd-1-dialog.png') });

  // 2. «обновить» → полоса прогресса → вызов моста с адресом exe
  await p.getByRole('button', { name: 'обновить' }).click();
  await p.getByText(/скачиваем/).waitFor({ timeout: 3000 });
  await p.screenshot({ path: path.join(out, 'upd-2-progress.png') });
  await p.waitForTimeout(1200);
  const installs = await p.evaluate(() => window.__installs);
  check(installs.length === 1 && installs[0].url.endsWith('.exe') && installs[0].v === '99.0.0', 'install is called once with the exe url');
  check(!(await p.getByRole('button', { name: 'позже' }).isVisible().catch(() => false)), 'cannot dismiss while downloading');

  // 3. Ошибка установки показывается, можно повторить
  await p.evaluate(() => (window.__installFail = true));
  await p.getByRole('button', { name: 'попробовать ещё раз' }).waitFor({ timeout: 100 }).catch(() => undefined);
  await p.reload();
  await p.addInitScript(() => undefined);
  await p.locator('nav[aria-label="Разделы"]').waitFor({ timeout: 20000 });
  await p.getByText('новая версия').waitFor({ timeout: 15000 });
  await p.evaluate(() => (window.__installFail = true));
  await p.getByRole('button', { name: 'обновить' }).click();
  await p.getByText('Нет места на диске').waitFor({ timeout: 5000 });
  check(true, 'error text is shown when install fails');
  await p.screenshot({ path: path.join(out, 'upd-3-error.png') });
  check(await p.getByRole('button', { name: 'попробовать ещё раз' }).isVisible(), 'retry button is shown after an error');

  // 4. «позже» прячет окно и не показывает его снова при следующем запуске
  await p.getByRole('button', { name: 'позже' }).click();
  await p.waitForTimeout(600);
  check(!(await p.getByText('новая версия').isVisible().catch(() => false)), 'dialog closes on "позже"');
  await p.reload();
  await p.locator('nav[aria-label="Разделы"]').waitFor({ timeout: 20000 });
  await p.waitForTimeout(7000);
  check(!(await p.getByText('новая версия').isVisible().catch(() => false)), 'snoozed version is not shown again right away');

  // 5. Ручная проверка в настройках обходит «позже»
  await p.locator('nav[aria-label="Разделы"] button').nth(4).click();
  await p.waitForTimeout(600);
  await p.getByRole('button', { name: 'Меню профиля' }).click();
  await p.getByRole('button', { name: 'настройки' }).click();
  await p.getByText('обновления').first().waitFor({ timeout: 5000 });
  await p.getByText('обновления').first().scrollIntoViewIfNeeded();
  await p.screenshot({ path: path.join(out, 'upd-4-settings-row.png') });
  await p.getByText('проверить, вышла ли новая версия').click();
  await p.getByText('новая версия').waitFor({ timeout: 8000 });
  check(true, 'manual check in settings reopens the dialog');

  console.log(`\nupdate: ${failed} failed`);
  await app.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('ERROR', e);
  process.exit(1);
});
