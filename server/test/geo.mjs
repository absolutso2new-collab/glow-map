// Гео-ядро: фильтр Калмана, защита от подмены GPS, режим «призрак».
//  1) Юнит-проверки kalman.ts / attest.ts (нужна сборка: npm run build в server).
//  2) По HTTP/WebSocket против запущенного сервера: дрожание на месте гасится, настоящий «телепорт» без движения
//     телефона отбрасывается, а поезд (ровный ход, нормальная погрешность) — нет; точка «призрака» не попадает ни в один
//     пакет друга ни в JSON, ни в WebSocket.
// Запуск: node server/test/geo.mjs http://localhost:3160   (за собой удаляет тестовые аккаунты)
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const WebSocket = require('ws');

const BASE = process.argv[2] || 'http://localhost:3160';
const sfx = Math.random().toString(36).slice(2, 6);
let ok = 0, bad = 0;
const check = (cond, label) => { cond ? ok++ : bad++; console.log(`${cond ? 'OK ' : 'FAIL'} ${label}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 1. юнит-проверки ----------
process.env.GLOW_APK_SHA256 = 'AA:'.repeat(31) + 'AA'; // ожидаемая подпись: 64 символа «aa»
const { TrackFilter, spoofReason, metersBetween } = await import(new URL('../dist/kalman.js', import.meta.url));
const attest = await import(new URL('../dist/attest.js', import.meta.url));

let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const M_LAT = 1 / 111_320; // градусов на метр по широте
const M_LNG = (lat) => 1 / (111_320 * Math.cos((lat * Math.PI) / 180));
const at = (lat, lng, dNorth, dEast) => ({ lat: lat + dNorth * M_LAT, lng: lng + dEast * M_LNG(lat) });

{
  // Стоим в помещении: GPS «гуляет» на ±8 м, погрешность 15 м
  const f = new TrackFilter();
  const home = { lat: 55.7512, lng: 37.6184 };
  let rawErr = 0, smoothErr = 0, n = 0;
  for (let i = 0; i < 80; i++) {
    const p = at(home.lat, home.lng, gauss() * 8, gauss() * 8);
    const s = f.smooth({ ...p, accuracy: 15, speed: 0 }, 1_000_000 + i * 3000);
    if (i >= 10) {
      rawErr += metersBetween(home, p) ** 2;
      smoothErr += metersBetween(home, s) ** 2;
      n++;
    }
  }
  const raw = Math.sqrt(rawErr / n), smooth = Math.sqrt(smoothErr / n);
  check(smooth < raw * 0.45, `Kalman: jitter at rest suppressed (raw ${raw.toFixed(1)} m → smoothed ${smooth.toFixed(1)} m)`);
}
{
  // Идём на север 1,4 м/с, точки шумят на ±5 м: траектория не отстаёт и не залипает
  const f = new TrackFilter();
  const start = { lat: 55.7512, lng: 37.6184 };
  let last, truth;
  for (let i = 0; i <= 40; i++) {
    truth = at(start.lat, start.lng, 1.4 * i * 3, 0);
    const p = at(truth.lat, truth.lng, gauss() * 5, gauss() * 5);
    last = f.smooth({ ...p, accuracy: 8, speed: 1.4 }, 2_000_000 + i * 3000);
  }
  const lag = metersBetween(truth, last);
  check(lag < 12, `Kalman: walking is followed without lag (error ${lag.toFixed(1)} m after 168 m)`);
}
{
  // Машина 20 м/с (72 км/ч): оценка не должна отставать на сотни метров
  const f = new TrackFilter();
  const start = { lat: 55.7512, lng: 37.6184 };
  let last, truth;
  for (let i = 0; i <= 30; i++) {
    truth = at(start.lat, start.lng, 0, 20 * i * 3);
    const p = at(truth.lat, truth.lng, gauss() * 6, gauss() * 6);
    last = f.smooth({ ...p, accuracy: 8, speed: 20 }, 3_000_000 + i * 3000);
  }
  const lag = metersBetween(truth, last);
  check(lag < 25, `Kalman: driving at 72 km/h keeps up (error ${lag.toFixed(1)} m after 1.8 km)`);
}
{
  // Настоящий перенос на 5 км (самолёт/потеря связи): фильтр пересобирается, а не тянет оценку за собой
  const f = new TrackFilter();
  f.smooth({ lat: 55.75, lng: 37.62, accuracy: 10, speed: 0 }, 4_000_000);
  const far = at(55.75, 37.62, 5000, 0);
  const s = f.smooth({ ...far, accuracy: 10, speed: 0 }, 4_003_000);
  check(metersBetween(far, s) < 5, `Kalman: a real relocation re-anchors immediately (${metersBetween(far, s).toFixed(1)} m off)`);
}
{
  const base = { lat: 55.75, lng: 37.62, at: 5_000_000 };
  const far = { ...at(55.75, 37.62, 200, 0) };
  const now = 5_000_000 + 10_000;
  const r = (over) => spoofReason({ prev: base, fix: { ...far, accuracy: 0, speed: 0 }, now, ...over });
  check(r({ mock: true }) === 'mock', 'anti-spoof: isMock point rejected');
  check(r({ tampered: true }) === 'tampered', 'anti-spoof: point from a tampered build rejected');
  check(r({ motion: false }) === 'teleport', 'anti-spoof: 200 m in 10 s with no phone motion and perfect accuracy = teleport');
  check(r({ motion: false, fix: { ...far, accuracy: 5, speed: 0 } }) === null, 'anti-spoof: smooth train (no shake, real accuracy 5 m) is not flagged');
  check(r({ motion: true }) === null, 'anti-spoof: same jump with the phone moving is accepted');
  check(r({}) === null, 'anti-spoof: no motion data (web, desktop) is never judged');
  check(r({ motion: false, fix: { ...at(55.75, 37.62, 60, 0), accuracy: 0, speed: 0 } }) === null, 'anti-spoof: 60 m of GPS noise is not a teleport');
  check(r({ motion: false, now: 5_000_000 + 600_000 }) === null, 'anti-spoof: 200 m in 10 min is walking pace, not flagged');
}
{
  attest.noteAttest('u1', 'aa'.repeat(32), 0);
  check(attest.isTampered('u1') === false, 'attest: signature from the allow-list passes');
  attest.noteAttest('u2', 'bb'.repeat(32), 0);
  check(attest.isTampered('u2') === true, 'attest: re-signed APK (signature not in the list) is tampered');
  attest.noteAttest('u3', 'aa'.repeat(32), attest.ENV_HOOK);
  check(attest.isTampered('u3') === true, 'attest: hook framework inside the app process is tampered');
  attest.noteAttest('u4', 'aa'.repeat(32), attest.ENV_ROOT | attest.ENV_EMULATOR);
  check(attest.isTampered('u4') === false, 'attest: root / emulator alone are not blocking');
  attest.noteAttest('u5', 'not-a-hash', 999);
  check(attest.isTampered('u5') === false, 'attest: garbage in the headers is ignored');
  check(attest.isTampered('nobody') === false, 'attest: web/desktop clients (no data) are never tampered');
}

// ---------- 2. сервер ----------
async function call(path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* не JSON */ }
  return { status: res.status, data, text };
}
function socket(token) {
  const ws = new WebSocket(BASE.replace(/^http/, 'ws') + '/ws');
  const frames = [];
  ws.on('message', (d) => frames.push(d.toString()));
  return new Promise((res) => ws.on('open', () => { ws.send(JSON.stringify({ t: 'auth', token })); res({ ws, frames }); }));
}
const reg = async (n) => (await call('/api/auth/register', { method: 'POST', body: { username: `${n}_${sfx}`, name: n, password: 'test1234' } })).data;
const befriend = async (a, b) => {
  await call(`/api/friends/${b.user.id}/request`, { method: 'POST', token: a.token, body: {} });
  await call(`/api/friends/${a.user.id}/accept`, { method: 'POST', token: b.token, body: {} });
};
const seen = async (viewer, friend) => (await call('/api/friends', { token: viewer.token })).data?.friends?.find((f) => f.id === friend.user.id)?.location;
const post = (u, body, headers) => call('/api/location', { method: 'POST', token: u.token, body, headers });
const away = (l, p) => (l ? metersBetween(l, p) : Infinity);

const A = await reg('geoA'); // телефон
const B = await reg('geoB'); // друг
const G = await reg('geoG'); // «призрак»
await befriend(A, B);
await befriend(G, B);
const sb = await socket(B.token);
sb.ws.send(JSON.stringify({ t: 'watch', on: true }));
await wait(300);

// A: стоит и дрожит. Сервер сглаживает; друг видит почти неподвижную метку
const home = { lat: 55.7512, lng: 37.6184 };
const raws = [];
const shown = [];
for (let i = 0; i < 7; i++) {
  const p = at(home.lat, home.lng, gauss() * 12, gauss() * 12);
  raws.push(p);
  await post(A, { ...p, accuracy: 15, speed: 0, heading: 0, battery: 80 });
  shown.push(await seen(B, A));
  await wait(1100);
}
const spread = (pts) => { const c = { lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length, lng: pts.reduce((s, p) => s + p.lng, 0) / pts.length }; return Math.max(...pts.map((p) => metersBetween(c, p))); };
check(spread(shown) < spread(raws) * 0.6, `server Kalman: friend sees a steady dot (raw spread ${spread(raws).toFixed(1)} m → shown ${spread(shown).toFixed(1)} m)`);

// A: «телепорт» на 200 м за секунду: телефон лежит (motion=false), погрешность идеальная — подмена
const before = await seen(B, A);
const hop = at(before.lat, before.lng, 200, 0);
await post(A, { ...hop, accuracy: 0, speed: 0, motion: false, battery: 79 });
const afterSpoof = await seen(B, A);
check(away(afterSpoof, before) < 1 && afterSpoof.battery === 79, `anti-spoof: teleport without phone motion is dropped, battery still arrives (${away(afterSpoof, before).toFixed(1)} m moved)`);
await wait(1100);

// То же, но погрешность настоящая (поезд ровно едет): принимается
await post(A, { ...hop, accuracy: 6, speed: 0, motion: false, battery: 79 });
const train = await seen(B, A);
check(away(train, hop) < 30, `anti-spoof: smooth train with real accuracy is accepted (${away(train, hop).toFixed(1)} m from fix)`);
await wait(1100);

// isMock:true с координатами — отброшено при любой скорости
const mockHop = at(hop.lat, hop.lng, 150, 0);
await post(A, { ...mockHop, accuracy: 20, speed: 0, mock: true, battery: 78 });
const afterMock = await seen(B, A);
check(away(afterMock, mockHop) > 100, `anti-spoof: isMock coordinates are dropped (${away(afterMock, mockHop).toFixed(0)} m from the fake point)`);
await wait(1100);

// Заголовок X-Glow-Env с «хук в процессе»: координаты не принимаем, пока сборка так сообщает
const hookHop = at(hop.lat, hop.lng, 120, 0);
await post(A, { ...hookHop, accuracy: 10, speed: 0, battery: 77 }, { 'X-Glow-Env': '2' });
check(away(await seen(B, A), hookHop) > 80, 'attest: coordinates from a build under a hook framework are ignored');
await wait(1100);
await post(A, { ...hookHop, accuracy: 10, speed: 0, battery: 77 }, { 'X-Glow-Env': '0' });
check(away(await seen(B, A), hookHop) < 40, 'attest: clean report lets coordinates through again');

// ---------- «призрак»: координаты не уходят друзьям никаким путём ----------
await call('/api/me', { method: 'PATCH', token: G.token, body: { ghost: true } });
await wait(300);
const PARIS = { lat: 48.858371, lng: 2.294481 };
const sg = await socket(G.token);
await wait(300);
sg.ws.send(JSON.stringify({ t: 'loc', ...PARIS, accuracy: 12, speed: 0, heading: 0, battery: 55, charging: false }));
await wait(1200);
await post(G, { ...at(PARIS.lat, PARIS.lng, 30, 30), accuracy: 12, speed: 0, battery: 54 });
await wait(400);
const needles = [String(PARIS.lat).slice(0, 7), String(PARIS.lng).slice(0, 6), '48.858', '2.2944'];
const dump = [
  (await call('/api/friends', { token: B.token })).text,
  (await call('/api/chats', { token: B.token })).text,
  (await call(`/api/users/search?q=geoG`, { token: B.token })).text,
  ...sb.frames
].join('\n');
check(!needles.some((n) => dump.includes(n)), 'ghost: no coordinate of the hidden friend in any HTTP or WebSocket packet to the friend');
check(!sb.frames.some((f) => { try { const e = JSON.parse(f); return e.t === 'loc' && e.userId === G.user.id; } catch { return false; } }), 'ghost: friend got no live "loc" event for the ghost');
check((await seen(B, G)) == null, 'ghost: /api/friends shows no location for the ghost');
// Своё устройство призрак видит как обычно
check(sg.frames.some((f) => f.includes('"t":"loc"') && f.includes('48.858')), 'ghost: own other devices still get their own location');

// Выключил призрак — друг видит; включил снова — метка снова пропала сразу
await call('/api/me', { method: 'PATCH', token: G.token, body: { ghost: false } });
await wait(300);
check((await seen(B, G)) != null, 'ghost off: friend sees the location again');
const frameMark = sb.frames.length;
await call('/api/me', { method: 'PATCH', token: G.token, body: { ghost: true } });
await wait(400);
check((await seen(B, G)) == null, 'ghost on again: location hidden immediately');
const tail = sb.frames.slice(frameMark).join('\n');
sg.ws.send(JSON.stringify({ t: 'loc', ...at(PARIS.lat, PARIS.lng, 60, 60), accuracy: 12, speed: 0, battery: 53 }));
await wait(1200);
check(!sb.frames.slice(frameMark).join('\n').includes('48.858') && !tail.includes('48.858'), 'ghost on again: no new packets with coordinates');

sb.ws.close();
sg.ws.close();
for (const u of [A, B, G]) await call('/api/me', { method: 'DELETE', token: u.token, body: { password: 'test1234' } });
console.log(`\n${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
