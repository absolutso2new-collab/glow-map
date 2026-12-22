// Крупные скриншоты оформления на 375px и на ПК: док вблизи (геометрия значков и индикатора), профиль (имя, свечение,
// прокрутка выше дока), «зови друзей», покупка стикера, друзья, подарки; iPhone (User-Agent Safari) — то же стекло.
// Запуск: node client/test/visual.cjs http://localhost:3140   → client/test/shots/vis-*.png
const { _electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const BASE = process.argv[2] || 'http://localhost:3140';
const out = path.join(__dirname, 'shots');
fs.mkdirSync(out, { recursive: true });
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
let failed = 0;
const check = (cond, label) => {
  if (!cond) failed++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${label}`);
};
const api = async (p, { method = 'GET', token, body } = {}) =>
  (await fetch(BASE + p, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();

async function launch(token, ua, size = ['412', '892']) {
  const app = await _electron.launch({
    executablePath: path.join(__dirname, '../node_modules/electron/dist/electron.exe'),
    args: [path.join(__dirname, 'visual-main.cjs')],
    // Окно не может быть выше монитора, поэтому целые экраны снимаем при ×1, а док вблизи — в низком окне при ×3
    env: { ...process.env, GLOW_URL: BASE, PH_W: size[0], PH_H: size[1], DSF: size[2] || '1', ...(ua ? { UA: ua } : {}) }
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
  return { app, p };
}

(async () => {
  const sfx = Math.random().toString(36).slice(2, 6);
  const reg = (n, name) => api('/api/auth/register', { method: 'POST', body: { username: n + sfx, name, password: 'test1234' } });
  const b = await reg('visb_', 'Тема');
  // Несколько дарителей: у каждого стартовые звёзды, подарков выходит много и с разными фонами/узорами
  const market = await api('/api/market', { token: b.token });
  const cheap = (market.gifts || []).filter((g) => g.price <= 10);
  let sent = 0;
  for (let i = 0; i < 8; i++) {
    const a = await reg(`visa${i}_`, `Даритель ${i}`);
    await api(`/api/friends/${b.user.id}/request`, { method: 'POST', token: a.token, body: {} });
    await api(`/api/friends/${a.user.id}/accept`, { method: 'POST', token: b.token, body: {} });
    for (let k = 0; k < 4; k++) {
      const g = cheap[(i * 4 + k) % cheap.length];
      const r = await api('/api/gifts', { method: 'POST', token: a.token, body: { to: b.user.id, gift: g.id, comment: '', anonymous: false } });
      if (r.error) break;
      sent++;
    }
  }
  check(sent >= 12, `gifts sent (${sent})`);
  await api('/api/me', { method: 'PATCH', token: b.token, body: { bio: 'я я кто кто', theme: ['#ff2d55', '#2de1ff', '#c13bff'] } });

  // ---------- Телефон 375px (Chromium): док, профиль, шторки, подарки, друзья, маркет ----------
  let { app, p } = await launch(b.token, null, ['375', '812']);
  // Фото профиля: ночной город, как на обложке у живого аккаунта
  const avatar = await p.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 900;
    c.height = 700;
    const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, 700);
    g.addColorStop(0, '#0b0d1f');
    g.addColorStop(1, '#1a1030');
    x.fillStyle = g;
    x.fillRect(0, 0, 900, 700);
    for (let i = 0; i < 260; i++) {
      x.fillStyle = ['#ff4fd8', '#4fd1ff', '#ffd84f', '#ffffff'][i % 4];
      x.globalAlpha = 0.5 + Math.random() * 0.5;
      x.fillRect(Math.random() * 900, 120 + Math.random() * 300, 6, 4);
    }
    return c.toDataURL('image/jpeg', 0.85);
  });
  const up = await api('/api/me', { method: 'PATCH', token: b.token, body: { avatar } });
  check(!!up.user?.avatar || !up.error, 'avatar uploaded');
  await p.reload();
  await p.locator('nav[aria-label="Разделы"]').waitFor({ timeout: 20000 });
  await p.waitForTimeout(2500);

  const pad = 14;
  const navShot = async (name) => {
    const box = await p.locator('nav[aria-label="Разделы"]').boundingBox();
    await p.screenshot({ path: path.join(out, name), clip: { x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 } });
  };
  // Геометрия дока: значки на одной оси, аватар не выше значков, индикатор не прилип к рамке
  const dock = () =>
    p.evaluate(() => {
      const nav = document.querySelector('nav[aria-label="Разделы"]');
      const n = nav.getBoundingClientRect();
      const icons = [...nav.querySelectorAll('button > span:first-child')].map((e) => e.getBoundingClientRect());
      const line = nav.querySelector('[data-tab-line]')?.getBoundingClientRect();
      const css = getComputedStyle(nav);
      return {
        centers: icons.map((r) => Math.round((r.top + r.height / 2 - n.top) * 10) / 10),
        heights: icons.map((r) => Math.round(r.height)),
        lineGap: line ? Math.round((n.bottom - line.bottom) * 10) / 10 : -1,
        border: `${css.borderTopWidth} ${css.borderTopColor}`,
        before: getComputedStyle(nav, '::before').content
      };
    });
  let d = await dock();
  check(Math.max(...d.centers) - Math.min(...d.centers) <= 1, `dock icons share one axis (${d.centers.join(', ')})`);
  // 30px, активный значок увеличен на 6%
  check(Math.max(...d.heights) <= 32, `dock icons are at most ~30px tall (${d.heights.join(', ')})`);
  check(d.lineGap >= 10, `active indicator keeps ${d.lineGap}px from the dock edge`);
  check(d.border.startsWith('1px') && (d.before === 'none' || d.before === 'normal'), `dock is one glass with a 1px border, no inner rim (${d.border}, ::before ${d.before})`);
  const glass = await p.locator('nav[aria-label="Разделы"]').evaluate((n) => n.style.backdropFilter);
  check(/url\("?#lg-/.test(glass), `dock uses the SVG refraction filter (${glass})`);

  // Профиль
  await p.locator('nav[aria-label="Разделы"] button').nth(4).click();
  await p.waitForTimeout(1500);
  d = await dock();
  check(d.lineGap >= 10 && Math.max(...d.heights) <= 32, `profile tab active: avatar ring fits, indicator ${d.lineGap}px from edge`);
  await p.screenshot({ path: path.join(out, 'vis-3-profile-top.png') });
  const name = await p.evaluate(() => {
    const h = [...document.querySelectorAll('h1')].find((e) => e.textContent.includes('Тема'));
    const r = h.getBoundingClientRect();
    return { left: Math.round(r.left), right: Math.round(r.right), vw: innerWidth };
  });
  check(name.left >= 16 && name.right <= name.vw, `profile name stays on screen (left ${name.left}px)`);
  const scrollProfile = (y) =>
    p.evaluate((top) => {
      const box = [...document.querySelectorAll('.thin-scroll')].find((e) => e.textContent.includes('о себе'));
      if (box) box.scrollTop = top;
    }, y);
  await scrollProfile(1e6);
  await p.waitForTimeout(700);
  await p.screenshot({ path: path.join(out, 'vis-3-profile-end.png') });
  const clear = await p.evaluate(() => {
    const nav = document.querySelector('nav[aria-label="Разделы"]').getBoundingClientRect();
    const tabs = [...document.querySelectorAll('button')].find((e) => /^публикации/.test(e.textContent)).getBoundingClientRect();
    return { tabs: Math.round(tabs.bottom), nav: Math.round(nav.top) };
  });
  check(clear.tabs < clear.nav, `profile tabs scroll above the dock (tabs end ${clear.tabs}, dock top ${clear.nav})`);
  await scrollProfile(250);
  await p.waitForTimeout(700);
  await p.screenshot({ path: path.join(out, 'vis-3-profile.png') });

  // Шторка «зови друзей»: фон за страницей чёрный, кнопка в одну строку
  await scrollProfile(0);
  await p.waitForTimeout(400);
  await p.getByRole('button', { name: 'QR-код и ссылка' }).click();
  await p.waitForTimeout(1200);
  await p.screenshot({ path: path.join(out, 'vis-8-invite.png') });
  const bg = await p.evaluate(() => `${getComputedStyle(document.body).backgroundImage} ${getComputedStyle(document.body).backgroundColor}`);
  check(/^none rgb\(0, 0, 0\)/.test(bg), `behind a sheet the page sits on plain black (${bg})`);
  const copyBtn = await p.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((e) => /Копировать ссылку/.test(e.textContent));
    const t = b.querySelector('span');
    const r = t.getBoundingClientRect();
    return { h: Math.round(b.getBoundingClientRect().height), textH: Math.round(r.height), fits: t.scrollWidth <= t.clientWidth };
  });
  check(copyBtn.fits && copyBtn.h === 56 && copyBtn.textH < 24, `«Копировать ссылку» fits on one line (${JSON.stringify(copyBtn)})`);
  await p.getByRole('button', { name: 'Закрыть' }).click().catch(() => {});
  await p.waitForTimeout(800);

  // Подарки
  await p.getByRole('button', { name: /^подарки/ }).click();
  await p.waitForTimeout(800);
  await p.evaluate(() => document.querySelector('[aria-label^="Подарок"]')?.scrollIntoView({ block: 'start' }));
  await p.waitForTimeout(1500);
  await p.screenshot({ path: path.join(out, 'vis-1-gifts.png') });
  // Узор — один слой-картинка (blob:) в фоне самой плитки, а не десятки масок внутри
  const marks = await p.evaluate(() => [...document.querySelectorAll('[aria-label^="Подарок"]')].filter((e) => e.style.background.includes('blob:')).length);
  check(marks > 0, `symbol patterns drawn as one background layer per tile (${marks})`);

  // Друзья: мягкое свечение
  await p.locator('nav[aria-label="Разделы"] button').nth(1).click();
  await p.waitForTimeout(1200);
  await p.screenshot({ path: path.join(out, 'vis-10-friends.png') });

  // Маркет: шторка покупки стикера, звезда на белой кнопке
  await p.locator('nav[aria-label="Разделы"] button').nth(3).click();
  await p.waitForTimeout(2500);
  await p.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((e) => /⭐\s*\d/.test(e.textContent) && e.getBoundingClientRect().top > 150);
    b?.click();
  });
  await p.waitForTimeout(1300);
  await p.screenshot({ path: path.join(out, 'vis-9-buy.png') });
  const star = await p.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((e) => /купить за/i.test(e.textContent));
    return b ? !!b.querySelector('svg path[fill^="url(#glow-star"]') : null;
  });
  check(star === true, `buy button shows the golden star icon (${star})`);
  await app.close();

  // ---------- Док вблизи: низкое окно с плотностью ×3 ----------
  ({ app, p } = await launch(b.token, null, ['375', '240', '3']));
  await p.waitForTimeout(2500);
  await navShot('vis-4-dock-map.png');
  await p.locator('nav[aria-label="Разделы"] button').nth(4).click();
  await p.waitForTimeout(1500);
  await navShot('vis-4-dock-profile.png');
  await app.close();

  // ---------- iPhone (User-Agent Safari): то же стекло, без отдельной ветки ----------
  ({ app, p } = await launch(b.token, IPHONE, ['390', '240', '3']));
  await p.waitForTimeout(2500);
  const ios = await p.evaluate(() => {
    const nav = document.querySelector('nav[aria-label="Разделы"]');
    return { cls: document.documentElement.className, inline: nav.style.backdropFilter, css: getComputedStyle(nav).backdropFilter };
  });
  check(!/glass-webkit/.test(ios.cls) && !ios.inline && /blur\(14px\)/.test(ios.css), `iPhone gets the same glass, only without refraction (${ios.css})`);
  await navShot('vis-5-dock-iphone.png');
  await app.close();

  // ---------- ПК: профиль с меню «изм.», друзья ----------
  ({ app, p } = await launch(b.token, null, ['1280', '800']));
  await p.locator('nav[aria-label="Разделы"] button').nth(4).click();
  await p.waitForTimeout(1500);
  await scrollProfile(220);
  await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Меню профиля' }).click();
  await p.waitForTimeout(600);
  await p.screenshot({ path: path.join(out, 'vis-7-profile-pc.png') });
  await p.mouse.click(5, 5);
  await p.waitForTimeout(300);
  await p.locator('nav[aria-label="Разделы"] button').nth(1).click();
  await p.waitForTimeout(1200);
  await p.screenshot({ path: path.join(out, 'vis-11-friends-pc.png') });
  await app.close();

  console.log(`\nvisual: ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('ERROR', e);
  process.exit(1);
});
