// Проверка на утечки: много раз открываем экраны и настройки, листаем карту, включаем/выключаем стекло,
// друг едет с хвостом. После сборки мусора память и число DOM-узлов не должны расти от круга к кругу.
// Запуск: node client/test/leaks.cjs http://localhost:3140
const { _electron } = require('playwright-core');
const path = require('path');

const BASE = process.argv[2] || 'http://localhost:3140';
let failed = 0;
const check = (cond, label) => {
  if (!cond) failed++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${label}`);
};
const api = async (p, { method = 'GET', token, body } = {}) =>
  (await fetch(BASE + p, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();
const K = { lat: 55.7963, lng: 49.1088 };

(async () => {
  const sfx = Math.random().toString(36).slice(2, 6);
  const mk = (n, name) => api('/api/auth/register', { method: 'POST', body: { username: n + sfx, name, password: 'test1234' } });
  const A = await mk('lka_', 'Память');
  const B = await mk('lkb_', 'Ездок');
  await api(`/api/friends/${B.user.id}/request`, { method: 'POST', token: A.token, body: {} });
  await api(`/api/friends/${A.user.id}/accept`, { method: 'POST', token: B.token, body: {} });
  await api('/api/me', { method: 'PATCH', token: B.token, body: { tail: 'tail_stars' } });
  await api('/api/location', { method: 'POST', token: B.token, body: { lat: K.lat + 0.002, lng: K.lng + 0.002, accuracy: 10, speed: 0, battery: 70 } });

  const app = await _electron.launch({
    executablePath: path.join(__dirname, '../node_modules/electron/dist/electron.exe'),
    args: [path.join(__dirname, 'update-main.cjs')],
    env: { ...process.env, GLOW_URL: BASE, PH_W: '412', PH_H: '892' }
  });
  const p = await app.firstWindow();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(([token, loc]) => {
    localStorage.setItem('glow:token', token);
    localStorage.setItem('glow:manual-location', JSON.stringify(loc));
  }, [A.token, K]);
  await p.goto(BASE);
  await p.locator('nav[aria-label="Разделы"]').waitFor({ timeout: 20000 });
  await p.waitForTimeout(3000);
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('HeapProfiler.enable');

  const measure = async () => {
    for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
    await p.waitForTimeout(300);
    const heap = (await cdp.send('Runtime.getHeapUsage')).usedSize;
    const dom = await p.evaluate(() => document.getElementsByTagName('*').length);
    const { nodes, jsEventListeners } = (await cdp.send('Memory.getDOMCounters').catch(() => ({ nodes: 0, jsEventListeners: 0 })));
    return { heap, dom, nodes, listeners: jsEventListeners };
  };

  const nav = (i) => p.locator('nav[aria-label="Разделы"] button').nth(i).click();
  let step = 0;
  // Настройки → дизайн открываем один раз и много раз щёлкаем стекло и цвета карты
  await nav(4);
  await p.waitForTimeout(400);
  await p.getByRole('button', { name: 'Меню профиля' }).click();
  await p.getByRole('button', { name: 'настройки' }).click();
  await p.getByRole('tab', { name: 'дизайн' }).click();
  const round = async () => {
    for (let i = 0; i < 10; i++) {
      await p.getByText('liquid glass').click({ timeout: 5000 });
      await p.getByRole('button', { name: i % 2 ? 'Карта «ночь»' : 'Карта «лес»' }).click({ timeout: 5000 });
    }
    // Карта по городам (заголовок спрашивает сервер)
    for (const [lng, lat, z] of [[37.62, 55.75, 11], [30.31, 59.94, 11], [49.1, 55.79, 14]]) {
      await p.evaluate(([x, y, c]) => window.__glowMap?.jumpTo({ center: [x, y], zoom: c }), [lng, lat, z]);
      await p.waitForTimeout(150);
    }
    // Друг едет — хвост сыплется — и останавливается
    for (let k = 1; k <= 3; k++) {
      step++;
      await api('/api/location', { method: 'POST', token: B.token, body: { lat: K.lat + 0.002 + step * 0.0004, lng: K.lng + 0.002 + step * 0.0004, accuracy: 8, speed: 9, heading: 45, battery: 70 } });
      await p.waitForTimeout(300);
    }
    await api('/api/location', { method: 'POST', token: B.token, body: { lat: K.lat + 0.002 + step * 0.0004, lng: K.lng + 0.002 + step * 0.0004, accuracy: 8, speed: 0, battery: 70 } });
    await p.waitForTimeout(2000);
  };

  await round(); // прогрев: кэши, шрифты, картинки
  const base = await measure();
  for (let r = 0; r < 5; r++) await round();
  // Закрываем настройки: стекло на панели снова видно
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  await p.keyboard.press('Escape');
  await p.waitForTimeout(600);
  const end = await measure();
  console.log('before', base, '\nafter ', end);
  const sprites = await p.evaluate(() => document.querySelectorAll('.fx-sprite').length);
  const filters = await p.evaluate(() => document.querySelectorAll('filter[id^="lg-"]').length);
  const glassEls = await p.evaluate(() => document.querySelectorAll('.glass').length);
  check(sprites === 0, `no particles left after the friend stopped (${sprites})`);
  check(filters <= glassEls, `glass filters are reused and freed (${filters} filters for ${glassEls} glass elements)`);
  check(end.dom <= base.dom * 1.1 + 30, `DOM size stable (${base.dom} → ${end.dom})`);
  check(!end.listeners || end.listeners <= base.listeners * 1.15 + 20, `event listeners stable (${base.listeners} → ${end.listeners})`);
  check(end.heap <= base.heap * 1.25 + 2e6, `JS heap stable after GC (${(base.heap / 1e6).toFixed(1)} → ${(end.heap / 1e6).toFixed(1)} MB)`);
  check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
  console.log(`\nleaks: ${failed} failed`);
  await app.close();
  for (const u of [A, B]) await api('/api/me', { method: 'DELETE', token: u.token, body: { password: 'test1234' } });
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('ERROR', e);
  process.exit(1);
});
