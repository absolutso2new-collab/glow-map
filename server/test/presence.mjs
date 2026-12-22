// «В сети / был недавно» и порядок ответов списков: быстрое переподключение не делает человека офлайн для друзей,
// настоящий выход делает, а списки друзей, чатов, поиска и подарков отдают то же, что раньше (один запрос вместо десятков).
// Запуск: node server/test/presence.mjs http://localhost:3130   (за собой удаляет тестовые аккаунты)
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const WebSocket = require('ws');

const BASE = process.argv[2] || 'http://localhost:3130';
const sfx = Math.random().toString(36).slice(2, 6);
let ok = 0, bad = 0;
const check = (cond, label) => { cond ? ok++ : bad++; console.log(`${cond ? 'OK  ' : 'FAIL'} ${label}`); };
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
  return new Promise((res) => ws.on('open', () => { ws.send(JSON.stringify({ t: 'auth', token })); res({ ws, events }); }));
}
async function waitFor(events, pred, ms = 8000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (events.some(pred)) return true;
    await wait(50);
  }
  return false;
}

const mk = async (n, name) => (await call('/api/auth/register', { method: 'POST', body: { username: `${n}_${sfx}`, name, password: 'test1234' } })).data;
const A = await mk('pa', 'Аня');
const B = await mk('pb', 'Боря');
const C = await mk('pc', 'Вика');
check(A?.token && B?.token && C?.token, 'три пользователя заведены');

await call(`/api/friends/${B.user.id}/request`, { method: 'POST', token: A.token, body: {} });
await call(`/api/friends/${A.user.id}/accept`, { method: 'POST', token: B.token, body: {} });
// Вика пока не друг: только заявка от Ани
await call(`/api/friends/${C.user.id}/request`, { method: 'POST', token: A.token, body: {} });

// ---------- присутствие ----------
const sb = await socket(B.token);
await waitFor(sb.events, (e) => e.t === 'hello');
const sa1 = await socket(A.token);
check(await waitFor(sb.events, (e) => e.t === 'presence' && e.userId === A.user.id && e.online === true), 'Боря видит: Аня вошла');

// Быстрое переподключение: закрываем сокет и сразу открываем новый — Боря не должен остаться с «Аня ушла»
sb.events.length = 0;
sa1.ws.close();
const sa2 = await socket(A.token);
await waitFor(sa2.events, (e) => e.t === 'hello');
await wait(1500);
const presence = sb.events.filter((e) => e.t === 'presence' && e.userId === A.user.id);
const last = presence[presence.length - 1];
check(!last || last.online === true, `после быстрого переподключения Аня для Бори не офлайн (событий: ${presence.map((e) => (e.online ? 'on' : 'off')).join(',') || 'нет'})`);
const friendsOfB = await call('/api/friends', { token: B.token });
check(friendsOfB.data.friends.find((f) => f.id === A.user.id)?.online === true, '/api/friends: Аня в сети');

// Настоящий выход
sb.events.length = 0;
sa2.ws.close();
check(await waitFor(sb.events, (e) => e.t === 'presence' && e.userId === A.user.id && e.online === false), 'Боря видит: Аня ушла');
const after = await call('/api/friends', { token: B.token });
const af = after.data.friends.find((f) => f.id === A.user.id);
check(af?.online === false && af.lastSeen > 0, '/api/friends: Аня офлайн, время визита записано');

// ---------- списки одним запросом ----------
const fa = await call('/api/friends', { token: A.token });
check(fa.data.friends.length === 1 && fa.data.friends[0].id === B.user.id, '/api/friends: один друг');
check(fa.data.outgoing.length === 1 && fa.data.outgoing[0].id === C.user.id && fa.data.outgoing[0].at > 0, '/api/friends: исходящая заявка Вике');
check(fa.data.incoming.length === 0, '/api/friends: входящих нет');
const fc = await call('/api/friends', { token: C.token });
check(fc.data.incoming.length === 1 && fc.data.incoming[0].id === A.user.id, '/api/friends: у Вики входящая от Ани');
check(!('pass_hash' in fa.data.friends[0]) && !('pass_hash' in (fa.data.outgoing[0] ?? {})), '/api/friends: хеш пароля не отдаётся');

const chats0 = await call('/api/chats', { token: A.token });
check(chats0.data.chats.length === 1 && chats0.data.chats[0].last === null && chats0.data.chats[0].unread === 0, '/api/chats: пустая переписка');
await call(`/api/chats/${A.user.id}/messages`, { method: 'POST', token: B.token, body: { kind: 'text', body: 'раз' } });
await call(`/api/chats/${A.user.id}/messages`, { method: 'POST', token: B.token, body: { kind: 'text', body: 'два' } });
await call(`/api/chats/${B.user.id}/messages`, { method: 'POST', token: A.token, body: { kind: 'text', body: 'три' } });
await call(`/api/chats/${A.user.id}/messages`, { method: 'POST', token: B.token, body: { kind: 'text', body: 'четыре' } });
const chatsA = await call('/api/chats', { token: A.token });
check(chatsA.data.chats[0].last?.body === 'четыре' && chatsA.data.chats[0].unread === 3, `/api/chats: последнее «четыре», непрочитанных 3 (${chatsA.data.chats[0].last?.body}/${chatsA.data.chats[0].unread})`);
const chatsB = await call('/api/chats', { token: B.token });
check(chatsB.data.chats[0].last?.body === 'четыре' && chatsB.data.chats[0].unread === 1, `/api/chats у Бори: непрочитанных 1 (${chatsB.data.chats[0].unread})`);
await call(`/api/chats/${B.user.id}/read`, { method: 'POST', token: A.token, body: {} });
const chatsA2 = await call('/api/chats', { token: A.token });
check(chatsA2.data.chats[0].unread === 0, '/api/chats: после «прочитано» ноль');

const found = await call('/api/users/search?q=' + encodeURIComponent(`p`), { token: A.token });
const rel = Object.fromEntries(found.data.users.map((u) => [u.id, u.relation]));
check(rel[B.user.id] === 'friend' && rel[C.user.id] === 'outgoing', `поиск: Боря друг, Вика исходящая (${rel[B.user.id]}/${rel[C.user.id]})`);
const foundC = await call('/api/users/search?q=' + encodeURIComponent(`pa_${sfx}`), { token: C.token });
check(foundC.data.users[0]?.relation === 'incoming', 'поиск: для Вики Аня — входящая заявка');
check(found.data.users.every((u) => !('pass_hash' in u) && !('lat' in u) && u.username), 'поиск: только поля профиля');

// ---------- подарки ----------
const gifts0 = await call('/api/market', { token: A.token });
const gift = gifts0.data.gifts.find((g) => g.id === 'leaf');
if (gift) {
  const sent = await call('/api/gifts', { method: 'POST', token: A.token, body: { to: B.user.id, gift: gift.id, comment: 'ага', anonymous: false } });
  check(sent.status === 200 && sent.data.gift?.serial >= 1 && sent.data.gift?.from?.id === A.user.id, `подарок отправлен, номер ${sent.data.gift?.serial} из ${sent.data.gift?.supply}`);
  const anon = await call('/api/gifts', { method: 'POST', token: A.token, body: { to: B.user.id, gift: gift.id, comment: '', anonymous: true } });
  const list = await call(`/api/users/${B.user.id}/gifts`, { token: B.token });
  check(list.data.gifts.length === 2 && list.data.gifts[0].serial > list.data.gifts[1].serial, 'у Бори два подарка, номера идут по порядку');
  check(list.data.gifts.find((g) => g.id === anon.data.gift.id)?.from === null, 'анонимный подарок: получатель не видит отправителя');
  check(list.data.gifts.find((g) => g.id !== anon.data.gift.id)?.from?.id === A.user.id, 'обычный подарок: отправитель виден');
  const listA = await call(`/api/users/${B.user.id}/gifts`, { token: A.token });
  check(listA.data.gifts.find((g) => g.id === anon.data.gift.id)?.from?.id === A.user.id, 'отправитель анонимного подарка видит себя');
  const market = await call('/api/market', { token: B.token });
  check(market.data.gifts.find((g) => g.id === gift.id)?.sent >= 2, 'маркет: счётчик подаренных сразу вырос');
} else {
  check(false, 'в каталоге нет дешёвого подарка для проверки');
}

// ---------- уборка ----------
for (const u of [A, B, C]) await call('/api/me', { method: 'DELETE', token: u.token, body: { password: 'test1234' } });
sb.ws.close();
console.log(`\n${ok} ok, ${bad} failed`);
process.exit(bad ? 1 : 0);
