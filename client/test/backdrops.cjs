// Смотрим фоны-картинки у подарков: дарим несколько разных подарков и открываем вкладку «подарки» в профиле.
// Запуск: node client/test/backdrops.cjs http://localhost:3140   → client/test/shots/bd-*.png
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
const api = async (p, { method = 'GET', token, body } = {}) =>
  (await fetch(BASE + p, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();

(async () => {
  const sfx = Math.random().toString(36).slice(2, 6);
  const mk = (n, name) => api('/api/auth/register', { method: 'POST', body: { username: n + sfx, name, password: 'test1234' } });
  const a = await mk('bda_', 'Даритель');
  const b = await mk('bdb_', 'Получатель');
  await api(`/api/friends/${b.user.id}/request`, { method: 'POST', token: a.token, body: {} });
  await api(`/api/friends/${a.user.id}/accept`, { method: 'POST', token: b.token, body: {} });
  await api(`/api/me`, { method: 'PATCH', token: a.token, body: {} });
  // Звёзд на подарки: новому аккаунту дают ~20, самый дешёвый подарок стоит меньше
  const market = await api('/api/market', { token: a.token });
  const cheap = (market.gifts || []).filter((g) => g.price <= 10).slice(0, 12);
  for (const g of cheap) {
    const r = await api('/api/gifts', { method: 'POST', token: a.token, body: { to: b.user.id, gift: g.id, comment: '', anonymous: false } });
    if (r.error) break;
  }

  const app = await _electron.launch({
    executablePath: path.join(__dirname, '../node_modules/electron/dist/electron.exe'),
    args: [path.join(__dirname, 'update-main.cjs')],
    env: { ...process.env, GLOW_URL: BASE, PH_W: '412', PH_H: '892' }
  });
  const p = await app.firstWindow();
  p.on('pageerror', (e) => console.log('PAGEERR', e.message));
  await p.addInitScript(([token]) => {
    localStorage.setItem('glow:token', token);
    localStorage.setItem('glow:server', location.origin);
    localStorage.setItem('glow:manual-location', JSON.stringify({ lat: 55.75, lng: 37.62 }));
  }, [b.token]);
  await p.goto(BASE);
  await p.locator('nav[aria-label="Разделы"]').waitFor({ timeout: 20000 });
  await p.locator('nav[aria-label="Разделы"] button').nth(4).click();
  await p.waitForTimeout(800);
  await p.getByRole('button', { name: /^подарки/ }).click();
  await p.waitForTimeout(1500);
  await p.screenshot({ path: path.join(out, 'bd-1-gifts.png') });
  const cards = await p.evaluate(() => document.querySelectorAll('[style*="radial-gradient"]').length);
  check(cards >= 3, `gift cards have backdrops (${cards})`);
  // Узор есть, если на сервере есть хоть одна картинка узора (client/public/symbols)
  const marks = await p.evaluate(() => document.querySelectorAll('[style*="symbols/"]').length);
  check(marks > 0, `symbol pattern is drawn around gifts (${marks} marks)`);
  // Открываем первый подарок: крупная карточка с фоном, узором и строками «фон» / «узор»
  await p.locator('button[aria-label^="Подарок"]').first().click();
  await p.waitForTimeout(900);
  await p.screenshot({ path: path.join(out, 'bd-2-detail.png') });
  check(await p.getByText('фон', { exact: true }).isVisible(), 'gift detail shows backdrop name and rarity');
  const loaded = await p.evaluate(async () => {
    const ids = [...new Set([...document.querySelectorAll('[style*="backdrops/"]')].map((e) => (e.getAttribute('style').match(/backdrops\/(\d+)\.webp/) || [])[1]))];
    const res = await Promise.all(ids.map((i) => fetch(`./backdrops/${i}.webp`).then((r) => r.ok)));
    return res.every(Boolean);
  });
  check(loaded, 'backdrop files are served');
  console.log(`\nbackdrops: ${failed} failed`);
  await app.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('ERROR', e);
  process.exit(1);
});
