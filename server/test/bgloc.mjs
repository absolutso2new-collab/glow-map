// Фоновая служба Android шлёт точки и заряд по HTTP (POST /api/location), когда приложение свёрнуто.
// Здесь вместо телефона — обычные запросы: проверяем, что друг получает точку и процент заряда, что заряд без точки
// обновляет только процент, что «друг смотрит карту» возвращается службе и что без токена точку не принять.
// Запуск: node server/test/bgloc.mjs http://localhost:3160   (за собой удаляет тестовые аккаунты)
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const WebSocket = require('ws');

const BASE = process.argv[2] || 'http://localhost:3160';
const sfx = Math.random().toString(36).slice(2, 6);
let ok = 0, bad = 0;
const check = (cond, label) => { cond ? ok++ : bad++; console.log(`${cond ? 'OK ' : 'FAIL'} ${label}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}
function socket(token) {
  const ws = new WebSocket(BASE.replace(/^http/, 'ws') + '/ws');
  const events = [];
  ws.on('message', (d) => events.push(JSON.parse(d.toString())));
  // Токен — первым сообщением (в адресе сервер его не принимает)
  return new Promise((res) =>
    ws.on('open', () => {
      ws.send(JSON.stringify({ t: 'auth', token }));
      res({ ws, events });
    })
  );
}
const reg = async (n) => (await call('/api/auth/register', { method: 'POST', body: { username: `${n}_${sfx}`, name: n, password: 'test1234' } })).data;

const A = await reg('bgA'); // «телефон в кармане»: приложение закрыто, шлёт служба
const B = await reg('bgB'); // друг, у которого приложение открыто
await call(`/api/friends/${B.user.id}/request`, { method: 'POST', token: A.token });
await call(`/api/friends/${A.user.id}/accept`, { method: 'POST', token: B.token });
const sb = await socket(B.token);
// Друг открыл именно карту: сервер выдаёт аренду наблюдения на 60 секунд
sb.ws.send(JSON.stringify({ t: 'watch', on: true }));
await wait(300);

const seen = async () => (await call('/api/friends', { token: B.token })).data?.friends?.find((f) => f.id === A.user.id)?.location;

// 1. Точка вместе с зарядом
const r1 = await call('/api/location', { method: 'POST', token: A.token, body: { lat: 55.751, lng: 37.618, accuracy: 22, speed: 0, heading: 0, battery: 89, charging: false } });
check(r1.status === 200 && r1.data?.ok === true, 'service POST /api/location accepted');
check(r1.data?.watched === true && r1.data?.watchLeaseSec === 60, `response grants a 60s watch lease (${r1.data?.watched}, ${r1.data?.watchLeaseSec}s)`);
const l1 = await seen();
check(l1 && Math.abs(l1.lat - 55.751) < 1e-6 && l1.battery === 89 && l1.charging === false, `friend sees position and 89% (${JSON.stringify(l1 && { b: l1.battery, c: l1.charging })})`);
check(sb.events.some((e) => e.t === 'loc' && e.userId === A.user.id && e.location?.battery === 89), 'friend gets the live update over the socket');

// 2. Только заряд (heartbeat раз в 10 минут или смена процента): точка остаётся, меняется процент
await call('/api/location', { method: 'POST', token: A.token, body: { battery: 70, charging: true } });
const l2 = await seen();
check(l2 && l2.battery === 70 && l2.charging === true && Math.abs(l2.lat - 55.751) < 1e-6, `battery-only update keeps the position, changes the percent (${l2 && l2.battery}%)`);

// 3. Мусор в проценте не ломает: зажимается в 0..100
await call('/api/location', { method: 'POST', token: A.token, body: { battery: 250 } });
check((await seen())?.battery === 100, 'battery is clamped to 100');

// 4. Телепорт отбрасывается, заряд при этом доходит
await call('/api/location', { method: 'POST', token: A.token, body: { lat: -33.9, lng: 151.2, accuracy: 20, battery: 64 } });
const l4 = await seen();
check(l4 && Math.abs(l4.lat - 55.751) < 1e-3 && l4.battery === 64, 'impossible jump is dropped, battery still arrives');

// 5. Без токена нельзя
const no = await call('/api/location', { method: 'POST', body: { lat: 1, lng: 1 } });
check(no.status === 401, `no token → 401 (${no.status})`);

// 6. Друг ушёл с карты — аренда снимается сразу, даже сокет ещё открыт; служба узнаёт, что можно спать
sb.ws.send(JSON.stringify({ t: 'watch', on: false }));
await wait(300);
const r6 = await call('/api/location', { method: 'POST', token: A.token, body: { lat: 55.7511, lng: 37.6181, accuracy: 20, battery: 63 } });
check(r6.data?.watched === false && r6.data?.watchLeaseSec === 0, 'left the map → watched=false, lease=0 (service goes back to saving battery)');

// 6b. «Приложение открыто, но не на карте» наблюдателем не считается
sb.ws.send(JSON.stringify({ t: 'vis', visible: true }));
await wait(300);
const r6b = await call('/api/location', { method: 'POST', token: A.token, body: { battery: 62 } });
check(r6b.data?.watched === false, 'visible app on another tab is not a map watcher');
// Вернулся на карту — снова аренда
sb.ws.send(JSON.stringify({ t: 'watch', on: true }));
await wait(300);
const r6c = await call('/api/location', { method: 'POST', token: A.token, body: { battery: 61 } });
check(r6c.data?.watched === true && r6c.data?.watchLeaseSec === 60, 'back on the map → fresh 60s lease');

// 7. Друг закрыл приложение (сокет закрыт) — последняя точка и заряд остаются у друзей, пока он не «призрак»
const sa = await socket(A.token);
sa.ws.send(JSON.stringify({ t: 'loc', lat: 55.7522, lng: 37.6193, accuracy: 10, speed: 0, heading: 0, battery: 55, charging: false }));
await wait(1200);
sa.ws.close();
await wait(800);
const off = (await call('/api/friends', { token: B.token })).data?.friends?.find((f) => f.id === A.user.id);
check(off && off.online === false && off.location?.battery === 55 && Math.abs(off.location.lat - 55.7522) < 1e-6, `offline friend keeps the last position and 55% (${off && off.online}, ${off?.location?.battery}%)`);
// 8. Закрыл сокет (свернул/убил приложение) — аренда наблюдения снимается вместе с соединением
sb.ws.close();
await wait(400);
const r8 = await call('/api/location', { method: 'POST', token: A.token, body: { battery: 54 } });
check(r8.data?.watched === false, 'closed watcher socket removes the lease');
// А призрак — прячет всё
await call('/api/me', { method: 'PATCH', token: A.token, body: { ghost: true } });
const ghost = (await call('/api/friends', { token: B.token })).data?.friends?.find((f) => f.id === A.user.id);
check(ghost && ghost.location === null, 'ghost mode hides position and battery');
await call('/api/me', { method: 'PATCH', token: A.token, body: { ghost: false } });

sb.ws.close();
for (const u of [A, B]) await call('/api/me', { method: 'DELETE', token: u.token, body: { password: 'test1234' } });
console.log(`\n${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
