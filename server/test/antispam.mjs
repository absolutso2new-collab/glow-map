// Антиспам стикеров: быстрая серия бросков блокируется ответом rate_limit_exceeded, обычная доходит, потом блокировка снимается.
// Нужен отдельный сервер с короткой блокировкой (на проде так не запускать):
//   DATA_DIR=<пустая папка> PORT=3160 REG_PER_IP=20 BUMP_SPAM_BAN_MS=4000 CHAT_SPAM_BAN_MS=3000 node server/dist/index.js
//   node server/test/antispam.mjs http://localhost:3160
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
const befriend = async (a, b) => {
  await call(`/api/friends/${b.user.id}/request`, { method: 'POST', token: a.token });
  await call(`/api/friends/${a.user.id}/accept`, { method: 'POST', token: b.token });
};

const A = await reg('spamA');
const B = await reg('spamB');
const C = await reg('spamC');
await befriend(A, B);
await befriend(C, B);
const sa = await socket(A.token);
const sb = await socket(B.token);
const sc = await socket(C.token);
const bumps = (from) => sb.events.filter((e) => e.t === 'bump' && e.from === from.user.id).length;
const bump = (s) => s.ws.send(JSON.stringify({ t: 'bump', to: B.user.id, sticker: 'star', count: 1, combo: 1 }));

// 1. Обычная серия (15 бросков за ~2,5 с) доходит целиком
for (let i = 0; i < 15; i++) {
  bump(sa);
  await wait(160);
}
await wait(400);
check(bumps(A) === 15, `normal tapping is delivered in full (${bumps(A)}/15)`);
check(!sa.events.some((e) => e.t === 'bump_blocked'), 'no warning for normal tapping');

// 2. Флуд: 60 бросков по 40 мс — сервер блокирует отправителя
const before = bumps(A);
for (let i = 0; i < 60; i++) {
  bump(sa);
  await wait(40);
}
await wait(500);
const blocked = sa.events.find((e) => e.t === 'bump_blocked');
check(!!blocked && blocked.error === 'rate_limit_exceeded' && blocked.retryIn >= 1, `flood gets rate_limit_exceeded (${JSON.stringify(blocked)})`);
const got = bumps(A) - before;
check(got > 0 && got < 40, `flood is cut off part-way (${got} of 60 delivered)`);

// 3. Пока блокировка — стикеры не уходят; другой человек не затронут
const during = bumps(A);
for (let i = 0; i < 3; i++) bump(sa);
bump(sc);
await wait(500);
check(bumps(A) === during, 'while blocked nothing from the spammer is delivered');
check(bumps(C) === 1, 'another user is not affected by the block');

// 4. Блокировка снимается
await wait(4300);
const after = bumps(A);
bump(sa);
await wait(500);
check(bumps(A) === after + 1, 'sending works again after the ban expires');

// 5. Стикеры в чате: 22 за 6 секунд проходят, 23-й — «Полегче!», потом кулдаун снимается
const sendSticker = (from) => call(`/api/chats/${B.user.id}/messages`, { method: 'POST', token: from.token, body: { kind: 'sticker', body: 'star' } });
const D = await reg('spamD');
const E = await reg('spamE');
await befriend(D, E);
const sendS = (from, to) => call(`/api/chats/${to.user.id}/messages`, { method: 'POST', token: from.token, body: { kind: 'sticker', body: 'star' } });
let passed = 0;
let firstBlock = null;
for (let i = 0; i < 25; i++) {
  const r = await sendS(D, E);
  if (r.status === 200) passed++;
  else if (!firstBlock) firstBlock = { n: i + 1, status: r.status, error: r.data?.error };
}
check(passed === 22, `chat: 22 stickers in a row go through (${passed})`);
check(firstBlock?.n === 23 && firstBlock.status === 429 && /Полегче/.test(firstBlock.error || ''), `chat: the 23rd gets the cooldown message (${JSON.stringify(firstBlock)})`);
check((await call(`/api/chats/${E.user.id}/messages`, { method: 'POST', token: D.token, body: { kind: 'text', body: 'привет' } })).status === 200, 'chat: text messages are not affected by the sticker cooldown');
await wait(3500);
check((await sendS(D, E)).status === 200, 'chat: stickers work again after the cooldown');

for (const s of [sa, sb, sc]) s.ws.close();
for (const u of [A, B, C, D, E]) await call('/api/me', { method: 'DELETE', token: u.token, body: { password: 'test1234' } }).catch(() => undefined);
console.log(`\n${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
