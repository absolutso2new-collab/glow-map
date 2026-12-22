// Замер запуска настоящего electron/main.cjs: от старта процесса до первого кадра, до нижней панели и до готовой карты.
// Запуск: node client/test/startup.cjs <адрес локального сервера> <папка тестовой копии> [повторов]
//   <папка тестовой копии> — туда кладём electron/, package.json и dist, собранный с VITE_SERVER_URL=<сервер>
//   (так замеряется то же, что в exe: загрузка с file://, токен через safeStorage, запрос точки у Windows).
// Окно уходит за край экрана и не берёт фокус; настоящий установленный Glow не затрагивается (отдельная папка данных).
const { _electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const os = require('os');

const BASE = process.argv[2] || 'http://localhost:3171';
const APP = process.argv[3];
const RUNS = Number(process.argv[4] || 3);
if (!APP) throw new Error('нужна папка тестовой копии');

const api = async (p, { method = 'GET', token, body } = {}) =>
  (await fetch(BASE + p, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();

const FRIENDS = Number(process.env.BENCH_FRIENDS || 25);
const K = { lat: 55.7963, lng: 49.1088 };

async function seed() {
  const sfx = Math.random().toString(36).slice(2, 6);
  const mk = (n) => api('/api/auth/register', { method: 'POST', body: { username: `${n}${sfx}`, name: `Bench ${n}`, password: 'test1234' } });
  const me = await mk('bm');
  for (let i = 0; i < FRIENDS; i++) {
    const f = await mk('bf' + i + '_');
    await api(`/api/friends/${f.user.id}/request`, { method: 'POST', token: me.token, body: {} });
    await api(`/api/friends/${me.user.id}/accept`, { method: 'POST', token: f.token, body: {} });
    await api('/api/location', { method: 'POST', token: f.token, body: { lat: K.lat + i * 0.001, lng: K.lng + i * 0.0015, accuracy: 10, speed: 0, battery: 50 + i } });
    if (i < 12) await api(`/api/chats/${me.user.id}/messages`, { method: 'POST', token: f.token, body: { kind: 'text', body: 'привет ' + i } });
  }
  return me;
}

async function launch(userData, extraEnv = {}) {
  const t0 = Date.now();
  const app = await _electron.launch({
    executablePath: path.join(__dirname, '../node_modules/electron/dist/electron.exe'),
    args: [APP, `--user-data-dir=${userData}`],
    env: { ...process.env, ...extraEnv }
  });
  return { app, t0 };
}

(async () => {
  const me = await seed();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'glow-bench-'));

  // Первый запуск: кладём токен в защищённое хранилище, как после входа в приложение
  {
    const { app } = await launch(userData);
    const p = await app.firstWindow();
    await p.waitForLoadState('domcontentloaded');
    await p.evaluate((t) => window.glowDesktop.tokenSet(t), me.token);
    await p.evaluate(() => localStorage.setItem('glow:manual-location', JSON.stringify({ lat: 55.7963, lng: 49.1088 })));
    await app.close().catch(() => undefined);
  }

  const rows = [];
  for (let i = 0; i < RUNS; i++) {
    const { app, t0 } = await launch(userData);
    const p = await app.firstWindow();
    const tWindow = Date.now() - t0;
    const t = await Promise.race([
      (async () => {
        await p.locator('nav[aria-label="Разделы"]').waitFor({ timeout: 30000 });
        const navAt = Date.now() - t0;
        // Друзья на карте: все метки нарисованы
        await p.waitForFunction((n) => document.querySelectorAll('.pin').length >= n, FRIENDS, { timeout: 30000, polling: 50 }).catch(() => undefined);
        const pinsAt = Date.now() - t0;
        await p.waitForFunction(() => window.__glowMap && window.__glowMap.loaded && window.__glowMap.loaded(), null, { timeout: 30000, polling: 100 }).catch(() => undefined);
        const mapAt = Date.now() - t0;
        return { tWindow, navAt, pinsAt, mapAt };
      })()
    ]);
    const perf = await p.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      return { dcl: Math.round(nav.domContentLoadedEventEnd), load: Math.round(nav.loadEventEnd), fcp: fcp ? Math.round(fcp.startTime) : null, jsHeapMB: Math.round(performance.memory.usedJSHeapSize / 1048576) };
    });
    const main = await p.evaluate(
      () =>
        new Promise((resolve) => {
          const tasks = [];
          new PerformanceObserver((l) => tasks.push(...l.getEntries())).observe({ type: 'longtask', buffered: true });
          setTimeout(() => {
            const res = performance.getEntriesByType('resource').map((r) => `${Math.round(r.startTime)}→${Math.round(r.responseEnd)} ${r.name.split('/').slice(-2).join('/').slice(0, 48)}`);
            resolve({
              longTasks: tasks.length,
              longMs: Math.round(tasks.reduce((n, t) => n + t.duration, 0)),
              longMax: Math.round(Math.max(0, ...tasks.map((t) => t.duration))),
              longList: tasks.map((t) => `${Math.round(t.startTime)}+${Math.round(t.duration)}`).join(' '),
              waterfall: res
            });
          }, 50);
        })
    );
    if (i === 0 && process.env.BENCH_WATERFALL) console.log(main.waterfall.join(String.fromCharCode(10)), String.fromCharCode(10) + 'long tasks:', main.longList);
    const procs = await app.evaluate(({ app }) => app.getAppMetrics().map((m) => ({ type: m.type, cpu: m.cpu.cumulativeCPUUsage, mem: Math.round(m.memory.workingSetSize / 1024) })));
    const requests = await p.evaluate(() => performance.getEntriesByType('resource').length);
    rows.push({ ...t, ...perf, longTasks: main.longTasks, longMs: main.longMs, longMax: main.longMax, requests, mainMB: procs.filter((x) => x.type === 'Browser').map((x) => x.mem)[0], totalMB: procs.reduce((s, x) => s + x.mem, 0), cpuSec: Math.round(procs.reduce((s, x) => s + x.cpu, 0) * 10) / 10 });
    await app.close().catch(() => undefined);
  }

  console.table(rows);
  const avg = (k) => Math.round(rows.reduce((s, r) => s + (r[k] ?? 0), 0) / rows.length);
  console.log(`СРЕДНЕЕ мс: окно ${avg('tWindow')} · нижняя панель ${avg('navAt')} · все метки ${avg('pinsAt')} · карта целиком ${avg('mapAt')} · FCP ${avg('fcp')} · долгих задач ${avg('longTasks')} на ${avg('longMs')} мс, самая долгая ${avg('longMax')} мс · ресурсов ${avg('requests')} · память МБ ${avg('totalMB')}`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
