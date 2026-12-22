// Карта 3.12: город в заголовке там, куда смотрит карта; хвост друга едет вместе с меткой и сыплется только в пути;
// скорость на метке; вкладка «дизайн» (цвет карты, ореол, liquid glass); сервер сменить нельзя.
// Запуск: node client/test/map.cjs http://localhost:3140   → client/test/shots/map-*.png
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

const KAZAN = { lat: 55.7963, lng: 49.1088 };

(async () => {
  const sfx = Math.random().toString(36).slice(2, 6);
  const mk = (n, name) => api('/api/auth/register', { method: 'POST', body: { username: n + sfx, name, password: 'test1234' } });
  const A = await mk('mpa_', 'Смотрю');
  const B = await mk('mpb_', 'Еду');
  await api(`/api/friends/${B.user.id}/request`, { method: 'POST', token: A.token, body: {} });
  await api(`/api/friends/${A.user.id}/accept`, { method: 'POST', token: B.token, body: {} });
  await api('/api/me', { method: 'PATCH', token: B.token, body: { tail: 'tail_stars' } });
  // Друг стоит рядом (точка из фоновой службы телефона)
  await api('/api/location', { method: 'POST', token: B.token, body: { lat: KAZAN.lat + 0.002, lng: KAZAN.lng + 0.003, accuracy: 10, speed: 0, battery: 80 } });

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
  }, [A.token, KAZAN]);
  await p.goto(BASE);
  try {
    await p.locator('nav[aria-label="Разделы"]').waitFor({ timeout: 20000 });
  } catch (e) {
    await p.screenshot({ path: path.join(out, 'map-0-fail.png') });
    console.log('ERRORS', errors, await p.evaluate(() => document.body.innerText.slice(0, 300)));
    throw e;
  }
  await p.waitForTimeout(4000);

  // ---------- город по центру карты ----------
  const title = () => p.locator('h2.page-title').first().textContent().catch(() => '');
  for (let i = 0; i < 20 && !/Казань/.test(await title()); i++) await p.waitForTimeout(500);
  check(/Казань/.test(await title()), `header shows the city under the map (${await title()})`);
  await p.evaluate(() => window.__glowMap?.jumpTo({ center: [37.6176, 55.7558], zoom: 11 }));
  for (let i = 0; i < 20 && !/Москва/.test(await title()); i++) await p.waitForTimeout(500);
  check(/Москва/.test(await title()), `header follows the map to another city (${await title()})`);
  await p.evaluate(() => window.__glowMap?.jumpTo({ center: [49.0, 55.5], zoom: 6 }));
  for (let i = 0; i < 20 && !/Татарстан/.test(await title()); i++) await p.waitForTimeout(500);
  check(/Татарстан/.test(await title()), `zoomed out: region instead of city (${await title()})`);
  await p.evaluate(([lng, lat]) => window.__glowMap?.jumpTo({ center: [lng, lat], zoom: 15 }), [KAZAN.lng, KAZAN.lat]);
  await p.waitForTimeout(1500);

  // ---------- хвост: стоим — нет частиц ----------
  const friendPin = p.locator('.pin:not(.is-me)').first();
  await friendPin.waitFor({ timeout: 10000 });
  let still = 0;
  for (let i = 0; i < 8; i++) {
    still = Math.max(still, await p.locator('.pin-tail .fx-sprite, .fx-tails .fx-sprite').count());
    await p.waitForTimeout(250);
  }
  check(still === 0, `standing friend: no tail particles (${still})`);

  // ---------- едем: частицы внутри метки, скорость на метке ----------
  for (let k = 1; k <= 3; k++) {
    await api('/api/location', { method: 'POST', token: B.token, body: { lat: KAZAN.lat + 0.002 + k * 0.0006, lng: KAZAN.lng + 0.003 + k * 0.0006, accuracy: 8, speed: 11, heading: 40, battery: 79 } });
    await p.waitForTimeout(700);
  }
  let moving = 0;
  for (let i = 0; i < 8; i++) {
    moving = Math.max(moving, await friendPin.locator('.pin-tail .fx-sprite').count());
    await p.waitForTimeout(150);
  }
  check(moving > 0, `moving friend: tail particles live inside the pin (${moving})`);
  check(await p.locator('.fx-tails .fx-sprite').count() === 0, 'no tail particles left loose on the screen layer');
  const speedText = await friendPin.locator('.pin-speed').textContent().catch(() => '');
  check(/40 км\/ч/.test(speedText || ''), `speed shown on the pin while moving (${speedText})`);
  await p.screenshot({ path: path.join(out, 'map-1-moving.png') });

  // Двигаем карту: частицы двигаются вместе с меткой
  const before = await p.evaluate(() => {
    const pin = [...document.querySelectorAll('.pin:not(.is-me)')][0];
    return pin.querySelector('.pin-bubble').getBoundingClientRect().left;
  });
  await p.evaluate(() => window.__glowMap?.panBy([160, 0], { duration: 0 }));
  await p.waitForTimeout(80);
  const after = await p.evaluate(() => {
    const pin = [...document.querySelectorAll('.pin:not(.is-me)')][0];
    const s = [...pin.querySelectorAll('.pin-tail .fx-sprite')];
    const a = pin.querySelector('.pin-bubble').getBoundingClientRect();
    // Все частицы держатся рядом с меткой (в пределах 160 px), а не там, где метка была до сдвига
    return { left: a.left, near: s.every((x) => Math.abs(x.getBoundingClientRect().left - a.left) < 160), n: s.length };
  });
  check(Math.abs(after.left - before + 160) < 3, `map panned 160 px (pin moved ${Math.round(after.left - before)} px)`);
  check(after.n === 0 || after.near, 'tail particles moved together with the pin');

  // Друг остановился — хвост гаснет
  await api('/api/location', { method: 'POST', token: B.token, body: { lat: KAZAN.lat + 0.002 + 3 * 0.0006, lng: KAZAN.lng + 0.003 + 3 * 0.0006, accuracy: 8, speed: 0, battery: 79 } });
  await p.waitForTimeout(2600);
  const left = await friendPin.locator('.pin-tail .fx-sprite').count();
  check(left === 0, `stopped friend: tail fades out (${left})`);
  check(!(await friendPin.locator('.pin-speed').isVisible().catch(() => false)), 'speed hidden after stopping');

  // ---------- настройки: сервер не сменить, вкладка «дизайн» ----------
  await p.locator('nav[aria-label="Разделы"] button').nth(4).click();
  await p.waitForTimeout(600);
  await p.getByRole('button', { name: 'Меню профиля' }).click();
  await p.getByRole('button', { name: 'настройки' }).click();
  await p.waitForTimeout(700);
  check(!(await p.getByText('сервер', { exact: true }).isVisible().catch(() => false)), 'no server field in settings');
  check(!(await p.locator('input[value*="http"]').count()), 'no server address input');
  await p.getByRole('tab', { name: 'дизайн' }).click();
  await p.waitForTimeout(400);
  await p.screenshot({ path: path.join(out, 'map-2-design.png') });
  await p.getByRole('button', { name: 'Карта «океан»' }).click();
  await p.waitForTimeout(400);
  const bg = await p.evaluate(() => {
    const m = window.__glowMap;
    const layer = m.getStyle().layers.find((l) => l.type === 'background');
    return m.getPaintProperty(layer.id, 'background-color');
  });
  check(String(bg).toLowerCase() === '#0e1822', `map palette applied (${bg})`);
  await p.getByRole('button', { name: 'Ореол #9CFF57' }).click();
  check((await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--halo').trim())) === '#9CFF57', 'halo colour set');
  const liquidOn = await p.evaluate(() => document.documentElement.classList.contains('liquid'));
  check(liquidOn, 'liquid glass is on by default');

  // Закрываем настройки и смотрим стекло на панели
  await p.keyboard.press('Escape');
  await p.waitForTimeout(500);
  await p.keyboard.press('Escape');
  await p.waitForTimeout(500);
  await p.locator('nav[aria-label="Разделы"] button').nth(0).click();
  await p.waitForTimeout(1200);
  const glass = await p.evaluate(() => {
    const nav = document.querySelector('nav[aria-label="Разделы"]');
    const f = nav.style.backdropFilter || '';
    const id = (f.match(/#(lg-[^)"]+)/) || [])[1];
    const node = id && document.getElementById(id);
    return { f, hasMap: !!node?.querySelector('feImage'), channels: node?.querySelectorAll('feDisplacementMap').length ?? 0 };
  });
  check(/url\("?#lg-/.test(glass.f) && glass.hasMap && glass.channels === 3, `tab bar refracts the map (filter with ${glass.channels} colour channels)`);
  await p.screenshot({ path: path.join(out, 'map-3-glass.png') });
  await p.locator('.pin.is-me').first().screenshot({ path: path.join(out, 'map-4-halo.png') }).catch(() => undefined);

  // Выключили стекло — фильтры убраны
  await p.evaluate(() => {
    localStorage.setItem('glow:design', JSON.stringify({ halo: null, liquid: false }));
  });
  await p.reload();
  await p.locator('nav[aria-label="Разделы"]').waitFor({ timeout: 20000 });
  await p.waitForTimeout(800);
  const off = await p.evaluate(() => ({ cls: document.documentElement.classList.contains('liquid'), f: document.querySelector('nav[aria-label="Разделы"]').style.backdropFilter, defs: document.querySelectorAll('filter[id^="lg-"]').length }));
  check(!off.cls && !off.f && off.defs === 0, 'liquid glass off: no filters left');

  check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
  console.log(`\nmap: ${failed} failed`);
  await app.close();
  for (const u of [A, B]) await api('/api/me', { method: 'DELETE', token: u.token, body: { password: 'test1234' } });
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('ERROR', e);
  process.exit(1);
});
