// Проверка бросков стикеров: ПК кидает серию в друга, телефон получает поток и одно уведомление.
// Запуск: node client/test/throws.cjs http://localhost:3140
const { _electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const BASE = process.argv[2] || 'http://localhost:3140';
const out = path.join(__dirname, 'shots');
fs.mkdirSync(out, { recursive: true });
const logs = [];
let failed = 0;
const check = (cond, label) => {
  if (!cond) failed++;
  logs.push(`${cond ? 'OK  ' : 'FAIL'} ${label}`);
};

async function api(p, { method = 'GET', token, body } = {}) {
  const r = await fetch(BASE + p, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  return r.json();
}

(async () => {
  const sfx = Math.random().toString(36).slice(2, 6);
  const A = await api('/api/auth/register', { method: 'POST', body: { username: `ta_${sfx}`, name: 'Кидала', password: 'test1234' } });
  const B = await api('/api/auth/register', { method: 'POST', body: { username: `tb_${sfx}`, name: 'Цель', password: 'test1234' } });
  await api(`/api/friends/${B.user.id}/request`, { method: 'POST', token: A.token, body: {} });
  await api(`/api/friends/${A.user.id}/accept`, { method: 'POST', token: B.token, body: {} });

  const app = await _electron.launch({
    executablePath: path.join(__dirname, '../node_modules/electron/dist/electron.exe'),
    args: [path.join(__dirname, 'screens-main.cjs')],
    env: { ...process.env, GLOW_URL: BASE }
  });
  let wins = app.windows();
  while (wins.length < 2) {
    await app.waitForEvent('window');
    wins = app.windows();
  }
  const widths = await Promise.all(wins.map((w) => w.evaluate(() => window.innerWidth)));
  const pc = wins[widths[0] > 600 ? 0 : 1];
  const ph = wins[widths[0] > 600 ? 1 : 0];
  const frames = [];
  ph.on('websocket', (ws) => ws.on('framereceived', (f) => /"t":"bump"/.test(f.payload) && frames.push(Date.now())));
  for (const [n, p] of [['pc', pc], ['ph', ph]]) {
    p.on('pageerror', (e) => logs.push(`${n} PAGEERR ${e.message}`));
    p.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_|net::|Network location/.test(m.text()) && logs.push(`${n} CONSOLE ${m.text()}`));
  }
  const login = async (p, token, lat, lng) => {
    await p.evaluate(([t, a, b]) => {
      localStorage.setItem('glow:server', location.origin);
      localStorage.setItem('glow:token', t);
      localStorage.setItem('glow:manual-location', JSON.stringify({ lat: a, lng: b }));
    }, [token, lat, lng]);
    await p.reload();
    await p.locator('nav[aria-label="Разделы"]').waitFor({ timeout: 15000 });
  };
  // Цель надевает бесплатный хвост — пока она стоит, частиц нет (хвост сыплется только в пути, см. map.cjs)
  await api('/api/me', { method: 'PATCH', token: B.token, body: { tail: 'tail_stars' } });
  await login(pc, A.token, 55.7601, 37.6186);
  await login(ph, B.token, 55.7572, 37.6262);
  await pc.waitForTimeout(3500);

  let tailSeen = 0;
  for (let i = 0; i < 12; i++) {
    tailSeen = Math.max(tailSeen, await pc.locator('.pin-tail .fx-sprite').count());
    await pc.waitForTimeout(250);
  }
  check(tailSeen === 0, `standing friend has no tail particles (max ${tailSeen})`);
  await pc.screenshot({ path: path.join(out, 'tail-pc.png') });

  await pc.locator('.pin:not(.is-me)').first().click();
  await pc.getByRole('button', { name: 'Кинуть «влюблён»' }).waitFor({ timeout: 8000 });
  await pc.waitForTimeout(900);
  const names = ['влюблён', 'класс', 'бомба', 'чмок', 'йоу', 'влюблён', 'класс', 'бомба'];
  const t0 = Date.now();
  for (const n of names) await pc.getByRole('button', { name: `Кинуть «${n}»` }).click({ force: true });
  logs.push(`8 clicks took ${Date.now() - t0} ms`);
  await pc.waitForTimeout(250);
  await pc.screenshot({ path: path.join(out, 'throw-pc.png') });
  await ph.screenshot({ path: path.join(out, 'throw-phone.png') });
  const sprites = await ph.locator('.fx-sprite').count();
  check(sprites >= 6, `phone shows the flood (${sprites} sprites)`);
  await pc.waitForTimeout(450);
  const combo = await pc.locator('.fx-combo').first().textContent().catch(() => null);
  check(Number(combo) >= 5, `combo counter grows (${combo})`);
  check(frames.length >= 6, `phone receives the bumps (${frames.length} of 8)`);
  await ph.waitForTimeout(1500);
  const left = await ph.locator('.fx-sprite').count();
  check(left < sprites, `flood flies away (${sprites} → ${left})`);
  const toast = await ph.getByText(/накидал\(а\) тебе \d+ стикер/).waitFor({ timeout: 4000 }).then(() => true, () => false);
  check(toast, 'one toast for the whole streak');
  await ph.screenshot({ path: path.join(out, 'throw-phone-after.png') });

  await app.close();
  for (const t of [A.token, B.token]) await api('/api/me', { method: 'DELETE', token: t, body: { password: 'test1234' } });
  console.log(logs.join('\n'));
  process.exit(failed || logs.some((l) => /PAGEERR|CONSOLE/.test(l)) ? 1 : 0);
})().catch((e) => {
  console.log(logs.join('\n'));
  console.error('FAILED', e);
  process.exit(1);
});
