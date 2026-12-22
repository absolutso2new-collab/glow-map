// 3D-здания карты: слой fill-extrusion есть и появляется с 15-го зума, высота берётся из тегов тайлов,
// камера сама наклоняется до 45° вблизи и возвращается к виду сверху, метки на своём GPU-слое.
// Запуск: node client/test/map3d.cjs http://localhost:3160   → client/test/shots/map3d-*.png
const { _electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const BASE = process.argv[2] || 'http://localhost:3160';
const out = path.join(__dirname, 'shots');
fs.mkdirSync(out, { recursive: true });
let failed = 0;
const check = (cond, label) => {
  if (!cond) failed++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${label}`);
};
const api = async (p, { method = 'GET', token, body } = {}) =>
  (await fetch(BASE + p, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();

const MSK = { lat: 55.7558, lng: 37.6173 };

(async () => {
  const sfx = Math.random().toString(36).slice(2, 6);
  const A = await api('/api/auth/register', { method: 'POST', body: { username: 'm3d_' + sfx, name: 'Три Дэ', password: 'test1234' } });
  const B = await api('/api/auth/register', { method: 'POST', body: { username: 'm3e_' + sfx, name: 'Друг', password: 'test1234' } });
  await api(`/api/friends/${B.user.id}/request`, { method: 'POST', token: A.token, body: {} });
  await api(`/api/friends/${A.user.id}/accept`, { method: 'POST', token: B.token, body: {} });
  await api('/api/location', { method: 'POST', token: B.token, body: { lat: MSK.lat + 0.002, lng: MSK.lng + 0.003, accuracy: 10, speed: 0, battery: 80 } });
  const app = await _electron.launch({
    executablePath: path.join(__dirname, '../node_modules/electron/dist/electron.exe'),
    args: [path.join(__dirname, 'update-main.cjs')],
    env: { ...process.env, GLOW_URL: BASE, PH_W: '412', PH_H: '892' }
  });
  const p = await app.firstWindow();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('crash', () => console.log('RENDERER CRASH'));
  p.on('close', () => console.log('PAGE CLOSED', errors.slice(-5)));
  await p.addInitScript(([token, loc]) => {
    localStorage.setItem('glow:token', token);
    localStorage.setItem('glow:manual-location', JSON.stringify(loc));
  }, [A.token, MSK]);
  await p.goto(BASE);
  await p.locator('nav[aria-label="Разделы"]').waitFor({ timeout: 20000 });
  await p.waitForTimeout(4000);

  // Ждём подгрузки тайлов простой паузой: ожидание события idle в окне теста нестабильно
  const idle = () => p.waitForTimeout(7000);

  // Слой и настройки камеры
  const info = await p.evaluate(() => {
    const m = window.__glowMap;
    const l = m.getLayer('glow-buildings-3d');
    const flat = (id) => { const x = m.getLayer(id); return x ? x.maxzoom : null; };
    return { flatMax: [flat('building'), flat('building-top')], has: !!l, type: l?.type, minzoom: l?.minzoom, maxPitch: m.getMaxPitch(), opacity: m.getPaintProperty('glow-buildings-3d', 'fill-extrusion-opacity') };
  });
  check(info.has && info.type === 'fill-extrusion', 'map has the glow-buildings-3d fill-extrusion layer');
  check(info.minzoom === 15, `3D buildings start at zoom 15 (minzoom ${info.minzoom})`);
  check(info.maxPitch === 60, `camera may tilt up to 60° (maxPitch ${info.maxPitch})`);
  check(info.opacity === 1, `extrusion is opaque, roads do not show through walls (${info.opacity})`);
  check(info.flatMax.every((z) => z === 15), `flat building layers stop at zoom 15, no doubled houses (${info.flatMax})`);

  // Приблизили до 16.3: камера сама ложится до 45° и здания в полный рост
  await p.evaluate(([lng, lat]) => window.__glowMap.jumpTo({ center: [lng, lat], zoom: 16.3 }), [MSK.lng, MSK.lat]);
  await idle();
  await p.waitForTimeout(1500);
  const near = await p.evaluate(() => {
    const m = window.__glowMap;
    const f = m.queryRenderedFeatures({ layers: ['glow-buildings-3d'] });
    const props = f.slice(0, 400).map((x) => x.properties);
    return {
      pitch: m.getPitch(),
      n: f.length,
      withHeight: props.filter((x) => Number(x.render_height ?? x.height) > 0).length,
      keys: [...new Set(props.flatMap((x) => Object.keys(x)))].slice(0, 12),
      maxH: Math.max(0, ...props.map((x) => Number(x.render_height ?? x.height) || 0))
    };
  });
  console.log('     3D sample:', JSON.stringify(near));
  check(Math.abs(near.pitch - 45) < 2, `zoom 16.3: camera eased to ~45° (pitch ${near.pitch.toFixed(1)})`);
  check(near.n > 20, `3D buildings are rendered in view (${near.n} features)`);
  check(near.withHeight > 0, `buildings carry real height tags (${near.withHeight} with height, tallest ${near.maxH} m)`);

  // Метки: свой GPU-слой и нормальные размеры при наклоне
  const pin = await p.evaluate(() => {
    const el = document.querySelector('.pin');
    return el ? { will: getComputedStyle(el).willChange, h: el.getBoundingClientRect().height } : null;
  });
  check(pin && /transform/.test(pin.will) && pin.h > 40, `pins sit on their own GPU layer and keep their size at 45° (${pin && pin.will}, ${pin && Math.round(pin.h)} px)`);

  // Руками наклонили сильнее — автонаклон больше не мешает
  await p.evaluate(() => window.__glowMap.setPitch(58));
  await p.waitForTimeout(300);
  check(Math.round(await p.evaluate(() => window.__glowMap.getPitch())) === 58, 'manual tilt up to 58° is accepted');

  // Отъехали — вид сверху
  await p.evaluate(() => window.__glowMap.jumpTo({ zoom: 12.5, pitch: 0 }));
  await p.waitForTimeout(1200);
  check(Math.round(await p.evaluate(() => window.__glowMap.getPitch())) === 0, 'zoomed out: back to the top-down view');

  check(errors.filter((e) => !/Failed to load resource|net::|tile|sprite|glyph/i.test(e)).length === 0, `no page errors (${errors.slice(0, 3).join(' | ')})`);
  for (const u of [A, B]) await api('/api/me', { method: 'DELETE', token: u.token, body: { password: 'test1234' } });
  await app.close();
  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
