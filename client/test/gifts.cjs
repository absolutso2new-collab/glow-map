// Подарки, профиль, маркет, стекло поверх карты: скриншоты на 375px и на ПК, прокрутка колесом и касанием, кадры при прокрутке.
// Запуск: node client/test/gifts.cjs http://localhost:3140 before   → client/test/shots/<before|after>/*.png
const { _electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const BASE = process.argv[2] || 'http://localhost:3140';
const TAG = process.argv[3] || 'after';
const out = path.join(__dirname, 'shots', TAG);
fs.mkdirSync(out, { recursive: true });
let failed = 0;
const check = (cond, label) => {
  if (!cond) failed++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${label}`);
};
const api = async (p, { method = 'GET', token, body } = {}) =>
  (await fetch(BASE + p, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();

async function launch(token, size) {
  const app = await _electron.launch({
    executablePath: path.join(__dirname, '../node_modules/electron/dist/electron.exe'),
    args: [path.join(__dirname, 'visual-main.cjs')],
    env: { ...process.env, GLOW_URL: BASE, PH_W: size[0], PH_H: size[1], DSF: '1' }
  });
  const p = await app.firstWindow();
  p.on('pageerror', (e) => console.log('PAGEERR', e.message));
  await p.addInitScript(([t]) => {
    localStorage.setItem('glow:token', t);
    localStorage.setItem('glow:server', location.origin);
    localStorage.setItem('glow:manual-location', JSON.stringify({ lat: 55.751, lng: 37.618 }));
  }, [token]);
  await p.goto(BASE);
  await p.locator('nav[aria-label="Разделы"]').waitFor({ timeout: 20000 });
  await p.waitForTimeout(2500);
  return { app, p };
}

const dock = (p, i) => p.locator('nav[aria-label="Разделы"] button').nth(i).click();
const shot = (p, name) => p.screenshot({ path: path.join(out, name + '.png') });
const profileBox = (p) => p.evaluate(() => [...document.querySelectorAll('.thin-scroll')].findIndex((e) => e.textContent.includes('о себе')));
const scrollProfile = (p, y) =>
  p.evaluate((top) => {
    const box = [...document.querySelectorAll('.thin-scroll')].find((e) => e.textContent.includes('о себе'));
    if (box) box.scrollTop = top;
  }, y);

/** Кадры при прокрутке: сколько времени занял каждый кадр, пока список листают программно */
async function frames(p, selectorFn, label) {
  const r = await p.evaluate(
    async ({ fn }) => {
      const box = eval(fn)();
      if (!box) return null;
      const dts = [];
      let last = performance.now();
      let y = 0;
      const max = box.scrollHeight - box.clientHeight;
      const t0 = last;
      await new Promise((done) => {
        const tick = (now) => {
          dts.push(now - last);
          last = now;
          y += 38;
          // Вниз и обратно, чтобы за 3 секунды пройти весь список несколько раз
          const k = (y / Math.max(1, max)) % 2;
          box.scrollTop = (k > 1 ? 2 - k : k) * max;
          if (now - t0 < 3000) requestAnimationFrame(tick);
          else done();
        };
        requestAnimationFrame(tick);
      });
      dts.sort((a, b) => a - b);
      const avg = dts.reduce((a, b) => a + b, 0) / dts.length;
      return { n: dts.length, avg: +avg.toFixed(1), p95: +dts[Math.floor(dts.length * 0.95)].toFixed(1), max: +dts[dts.length - 1].toFixed(1), max: +dts[dts.length - 1].toFixed(1) };
    },
    { fn: selectorFn }
  );
  console.log(`FRAMES ${label}: ${JSON.stringify(r)}`);
  return r;
}

(async () => {
  const sfx = Math.random().toString(36).slice(2, 6);
  const reg = (n, name) => api('/api/auth/register', { method: 'POST', body: { username: n + sfx, name, password: 'test1234' } });
  const b = await reg('gftb_', 'Алиса');
  const market = await api('/api/market', { token: b.token });
  const cheap = (market.gifts || []).filter((g) => g.price <= 12);
  let sent = 0;
  for (let i = 0; i < 12; i++) {
    const a = await reg(`gfta${i}_`, `Даритель ${i}`);
    await api(`/api/friends/${b.user.id}/request`, { method: 'POST', token: a.token, body: {} });
    await api(`/api/friends/${a.user.id}/accept`, { method: 'POST', token: b.token, body: {} });
    for (let k = 0; k < 3; k++) {
      const g = cheap[(i * 3 + k) % cheap.length];
      const r = await api('/api/gifts', { method: 'POST', token: a.token, body: { to: b.user.id, gift: g.id, comment: '', anonymous: false } });
      if (r.error) break;
      sent++;
    }
  }
  check(sent >= 28, `gifts sent (${sent})`);
  await api('/api/me', { method: 'PATCH', token: b.token, body: { bio: 'я я кто кто', theme: ['#ff2d55', '#2de1ff', '#c13bff'] } });

  for (const [dev, size] of [['ph', ['375', '812']], ['pc', ['1280', '800']]]) {
    const { app, p } = await launch(b.token, size);
    await shot(p, `${dev}-0-map`);

    // Профиль → подарки
    await dock(p, 4);
    await p.waitForTimeout(1500);
    await p.getByRole('button', { name: /^подарки/ }).click();
    await p.waitForTimeout(800);
    await scrollProfile(p, 260);
    await p.waitForTimeout(1200);
    await shot(p, `${dev}-1-gifts`);
    const nodes = await p.evaluate(() => {
      const tiles = [...document.querySelectorAll('[aria-label^="Подарок"]')];
      return { tiles: tiles.length, perTile: tiles.length ? Math.round(tiles.reduce((n, t) => n + t.querySelectorAll('*').length, 0) / tiles.length) : 0 };
    });
    console.log(`NODES ${dev}: ${JSON.stringify(nodes)}`);
    const tiles = await p.evaluate(() =>
      [...document.querySelectorAll('[aria-label^="Подарок"]')].map((t) => {
        const r = t.querySelector('.gift-ribbon');
        return { pattern: t.style.background.includes('blob:'), ribbon: r ? r.textContent : null, rot: r ? getComputedStyle(r).transform : '', radius: getComputedStyle(t).borderTopLeftRadius };
      })
    );
    check(tiles.length >= 28 && tiles.every((t) => t.pattern), `${dev}: every tile draws its pattern as a single background layer (${tiles.filter((t) => t.pattern).length}/${tiles.length})`);
    check(tiles.every((t) => /^#\d/.test(t.ribbon || '') && t.rot !== 'none' && t.radius === '18px'), `${dev}: corner ribbon with the serial on every tile`);

    // Прокрутка колесом до конца
    const box = p.locator('.thin-scroll', { hasText: 'о себе' }).first();
    const bb = await box.boundingBox();
    await scrollProfile(p, 0);
    await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
    for (let i = 0; i < 40; i++) await p.mouse.wheel(0, 400);
    await p.waitForTimeout(600);
    const end = await p.evaluate(() => {
      const e = [...document.querySelectorAll('.thin-scroll')].find((x) => x.textContent.includes('о себе'));
      return { top: Math.round(e.scrollTop), max: Math.round(e.scrollHeight - e.clientHeight) };
    });
    check(end.max > 300 && end.top >= end.max - 2, `${dev}: mouse wheel scrolls the gifts to the very end (${end.top}/${end.max})`);
    await shot(p, `${dev}-2-gifts-end`);

    // Касание: жест прокрутки через CDP
    const cdp = await p.context().newCDPSession(p);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await scrollProfile(p, 0);
    // Палец ведёт вверх по сетке подарков (synthesizeScrollGesture в окне Electron не срабатывает, поэтому события вручную)
    const fx = bb.x + bb.width / 2;
    const fy = bb.y + bb.height * 0.8;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fx, y: fy }] });
    for (let i = 1; i <= 20; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: fx, y: fy - i * 14 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await p.waitForTimeout(700);
    const touched = await p.evaluate(() => [...document.querySelectorAll('.thin-scroll')].find((x) => x.textContent.includes('о себе')).scrollTop);
    check(touched > 300, `${dev}: touch swipe scrolls the profile (${Math.round(touched)}px)`);

    await frames(p, `() => [...document.querySelectorAll('.thin-scroll')].find((x) => x.textContent.includes('о себе'))`, `${dev} profile gifts`);

    // Шторка подарка
    await scrollProfile(p, 260);
    await p.waitForTimeout(500);
    await p.locator('[aria-label^="Подарок"]').first().click();
    await p.waitForTimeout(1500);
    await shot(p, `${dev}-3-gift-sheet`);
    for (const row of ['владелец', 'модель', 'узор', 'фон', 'количество']) check(await p.getByText(row, { exact: true }).first().isVisible(), `${dev}: gift sheet row «${row}»`);
    const hero = await p.evaluate(() => {
      const t = [...document.querySelectorAll('p')].find((e) => /^подарен/.test(e.textContent));
      const h = t?.parentElement;
      return h ? { h: Math.round(h.getBoundingClientRect().height), w: Math.round(h.getBoundingClientRect().width), vw: innerWidth } : null;
    });
    check(hero && hero.h >= 250 && hero.h <= 270, `${dev}: sheet hero is ~260px tall (${JSON.stringify(hero)})`);
    await p.getByRole('button', { name: /^(ок|скрыть|закрыть)/i }).first().click().catch(() => p.keyboard.press('Escape'));
    await p.waitForTimeout(900);

    // Друзья и чаты: стекло поверх карты
    await dock(p, 1);
    await p.waitForTimeout(1300);
    await shot(p, `${dev}-4-friends`);
    const glass = await p.evaluate(() => {
      const s = document.querySelector('section.page-glass');
      const c = getComputedStyle(s);
      return { bg: c.backgroundColor, bf: c.backdropFilter, map: getComputedStyle(document.querySelector('.maplibregl-map') || document.body).visibility };
    });
    const alpha = Number((/rgba\(.*,\s*([\d.]+)\)$/.exec(glass.bg) || [])[1] ?? 1);
    check(alpha > 0.4 && alpha < 0.8 && /blur\(20px\)/.test(glass.bf) && glass.map !== 'hidden', `${dev}: friends page is translucent glass over a visible map (${JSON.stringify(glass)})`);
    await dock(p, 2);
    await p.waitForTimeout(1100);
    await shot(p, `${dev}-5-chats`);

    // Маркет
    await dock(p, 3);
    await p.waitForTimeout(2500);
    await shot(p, `${dev}-6-market`);
    const tabs = await p.evaluate(() => {
      const row = [...document.querySelectorAll('button')].find((e) => /^стикеры/.test(e.textContent))?.parentElement;
      return { polygons: row ? row.querySelectorAll('polygon').length : -1, fits: row ? row.scrollWidth <= row.clientWidth + 1 : false };
    });
    check(tabs.polygons === 0, `${dev}: market tab counts are quiet capsules, no green stars`);
    if (dev === 'ph') check(tabs.fits, `${dev}: market tabs fit in one row without clipping`);
    const mk = await p.evaluate(() => {
      const e = document.querySelector('.thin-scroll.px-5');
      return { imgs: e ? e.querySelectorAll('img').length : 0, nodes: e ? e.querySelectorAll('*').length : 0 };
    });
    console.log(`NODES ${dev} market: ${JSON.stringify(mk)}`);
    await frames(p, `() => document.querySelector('.thin-scroll.px-5')`, `${dev} market`);
    await p.evaluate(() => {
      const e = document.querySelector('.thin-scroll.px-5');
      e.scrollTop = e.scrollTop;
    });
    await p.waitForTimeout(300);
    await p.evaluate(() => {
      const e = document.querySelector('.thin-scroll.px-5');
      e.scrollTop = 700;
    });
    await p.waitForTimeout(500);
    await shot(p, `${dev}-7-market-scrolled`);
    await p.evaluate(() => {
      const e = document.querySelector('.thin-scroll.px-5');
      const sep = document.querySelector('[role="separator"]');
      if (sep) e.scrollTop += sep.getBoundingClientRect().top - e.getBoundingClientRect().top - 60;
      else e.scrollTop = e.scrollHeight;
    });
    await p.waitForTimeout(700);
    await shot(p, `${dev}-8-market-archive`);
    await app.close();
  }

  console.log(`\ngifts (${TAG}): ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('ERROR', e);
  process.exit(1);
});
