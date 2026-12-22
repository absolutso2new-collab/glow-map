// Проверка защиты сервера: загрузки, лимиты частоты, проверка точек, призрак, звёзды, тираж подарков, сессии.
// Нужен отдельный локальный сервер с тестовыми настройками (на проде так не запускать):
//   DATA_DIR=<пустая папка> PORT=3150 REG_PER_IP=2 GIFT_MIN_AGE_DAYS=0 GIFT_MIN_LOC_DAYS=1 TEST_GIFT_LIMIT=2 node server/dist/index.js
//   node server/test/security.mjs http://localhost:3150
// IP подставляем заголовком CF-Connecting-IP (как его ставит Cloudflare на проде); без него — реальный TCP-адрес.
import { createRequire } from 'module';
import { clientIp, isLocalPeer } from '../dist/security.js';
const require = createRequire(import.meta.url);
const WebSocket = require('ws');

const BASE = process.argv[2] || 'http://localhost:3150';
const PROXY_SECRET = process.env.CF_PROXY_SECRET || 'test-proxy-secret';
const sfx = Math.random().toString(36).slice(2, 6);
let ok = 0, bad = 0;
const check = (cond, label) => { cond ? ok++ : bad++; console.log(`${cond ? 'OK ' : 'FAIL'} ${label}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const PASS = 'secret123';

// Прямая проверка резолвера: CF-заголовок задаёт адрес клиента, но подставной loopback не даёт «свой компьютер».
const spoofedRemote = {
  socket: { remoteAddress: '203.0.113.77' },
  headers: { 'cf-connecting-ip': '127.0.0.1' },
  ip: '203.0.113.77'
};
check(clientIp(spoofedRemote) === '127.0.0.1', 'ip: CF-Connecting-IP is the client address by default (Cloudflare in front)');
check(!isLocalPeer(spoofedRemote), 'ip: a spoofed 127.0.0.1 header is not treated as a local peer');
const localWithSpoof = {
  socket: { remoteAddress: '127.0.0.1' },
  headers: { 'cf-connecting-ip': '127.0.0.1' },
  ip: '127.0.0.1'
};
check(!isLocalPeer(localWithSpoof), 'ip: CF-Connecting-IP: 127.0.0.1 never grants local immunity');

async function call(path, { method = 'GET', token, body, ip, headers = {} } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...headers,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(ip ? { 'CF-Connecting-IP': ip, 'X-Glow-Proxy-Secret': PROXY_SECRET } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, headers: res.headers, data: await res.json().catch(() => null) };
}

/** Сокет по-новому: токен первым сообщением */
function socket(token) {
  const ws = new WebSocket(BASE.replace(/^http/, 'ws') + '/ws');
  const events = [];
  let closed = null;
  ws.on('message', (d) => events.push(JSON.parse(d.toString())));
  ws.on('close', (code) => (closed = code));
  return new Promise((res) =>
    ws.on('open', () => {
      ws.send(JSON.stringify({ t: 'auth', token }));
      res({ ws, events, closed: () => closed });
    })
  );
}
async function waitFor(pred, ms = 8000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (pred()) return true;
    await wait(80);
  }
  return false;
}

const users = [];
async function register(name, extra = {}) {
  const r = await call('/api/auth/register', { method: 'POST', body: { username: `${name}_${sfx}`, name, password: PASS }, ...extra });
  if (r.data?.token) users.push(r.data);
  return r;
}
async function befriend(x, y) {
  await call(`/api/friends/${y.user.id}/request`, { method: 'POST', token: x.token, body: {} });
  await call(`/api/friends/${x.user.id}/accept`, { method: 'POST', token: y.token, body: {} });
}
const friendOf = async (viewer, id) => (await call('/api/friends', { token: viewer.token })).data.friends.find((f) => f.id === id);

// ---------- регистрация ----------
check((await call('/api/auth/register', { method: 'POST', body: { username: `short_${sfx}`, name: 'x', password: '12345' } })).status === 400, 'register: password shorter than 6 rejected');
const ipA = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;
const r1 = await register('ipa1', { ip: ipA });
const r2 = await register('ipa2', { ip: ipA });
const r3 = await register('ipa3', { ip: ipA });
check(r1.status === 200 && r2.status === 200, 'register: first accounts from one IP pass');
check(r3.status === 429, `register: daily limit per IP (got ${r3.status})`);
check((await register('ipb1', { ip: '198.51.100.9' })).status === 200, 'register: another IP is not affected');

// ---------- вход: подбор пароля ----------
const A = (await register('alice')).data;
const B = (await register('bob')).data;
const C = (await register('carol')).data;
let lastBad = 0;
for (let i = 0; i < 11; i++) lastBad = (await call('/api/auth/login', { method: 'POST', ip: '192.0.2.50', body: { username: A.user.username, password: 'wrong' } })).status;
check(lastBad === 429, `login: brute force from one IP is stopped (got ${lastBad})`);
const rightFromBadIp = await call('/api/auth/login', { method: 'POST', ip: '192.0.2.50', body: { username: A.user.username, password: PASS } });
check(rightFromBadIp.status === 429, 'login: even the right password waits on the blocked IP');
const rightElsewhere = await call('/api/auth/login', { method: 'POST', ip: '192.0.2.77', body: { username: A.user.username, password: PASS } });
check(rightElsewhere.status === 200, 'login: owner can still log in from another IP');

// ---------- загрузки ----------
const svg = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');
check((await call('/api/me', { method: 'PATCH', token: A.token, body: { avatar: svg } })).status === 400, 'upload: SVG avatar rejected');
const fakePng = 'data:image/png;base64,' + Buffer.from('<html><script>alert(1)</script></html>').toString('base64');
check((await call('/api/me', { method: 'PATCH', token: A.token, body: { avatar: fakePng } })).status === 400, 'upload: HTML disguised as PNG rejected');
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
await befriend(A, B);
check((await call(`/api/chats/${B.user.id}/messages`, { method: 'POST', token: A.token, body: { kind: 'voice', body: png } })).status === 400, 'upload: image sent as voice rejected');
const realAvatar = await call('/api/me', { method: 'PATCH', token: A.token, body: { avatar: png } });
check(realAvatar.data?.user?.avatar?.startsWith('/media/'), 'upload: real PNG accepted');
const media = await fetch(BASE + realAvatar.data.user.avatar);
check(media.headers.get('x-content-type-options') === 'nosniff' && /sandbox/.test(media.headers.get('content-security-policy') || ''), 'media: nosniff + sandbox CSP');
const page = await fetch(BASE + '/');
if (page.headers.get('content-type')?.startsWith('text/html')) {
  check(/frame-ancestors 'none'/.test(page.headers.get('content-security-policy') || '') && page.headers.get('x-frame-options') === 'DENY', 'web page: CSP and frame protection');
}
const meta = await call(`/api/chats/${B.user.id}/messages`, { method: 'POST', token: A.token, body: { kind: 'text', body: 'meta', meta: { w: 10, h: 20, evil: '<img onerror=x>', duration: 'x' } } });
check(JSON.stringify(meta.data?.message?.meta) === '{"w":10,"h":20}', 'message meta: only known numeric fields kept');

// ---------- точки ----------
const sa = await socket(A.token);
check(await waitFor(() => sa.events.some((e) => e.t === 'hello')), 'ws: auth by first message works');
const badWs = new WebSocket(BASE.replace(/^http/, 'ws') + '/ws');
let badCode = 0;
badWs.on('close', (c) => (badCode = c));
badWs.on('open', () => badWs.send(JSON.stringify({ t: "auth", token: "nope" })));
check(await waitFor(() => badCode === 4001), 'ws: bad token closed with 4001');

const MSK = { lat: 55.7558, lng: 37.6173 };
const post = (body) => call('/api/location', { method: 'POST', token: B.token, body: { accuracy: 10, battery: 50, ...body } });
await post({ ...MSK });
const atB = async () => (await friendOf(A, B.user.id))?.location;
check((await atB())?.lat === MSK.lat, 'location: first point accepted');
await post({ lat: 55.0084, lng: 82.9357 }); // Новосибирск через секунду
check((await atB())?.lat === MSK.lat, 'location: teleport to another city ignored');
await wait(1100);
await post({ lat: MSK.lat + 0.0005, lng: MSK.lng, speed: 600 }); // 2160 км/ч
check((await atB())?.lat === MSK.lat, 'location: speed above 1000 km/h ignored');
await wait(1100);
await post({ lat: MSK.lat + 0.0003, lng: MSK.lng, heading: 370, accuracy: 1e9, battery: 48 });
const near = await atB();
// Точка с «бесконечной» погрешностью почти ничего не весит для фильтра Калмана: метка остаётся рядом со своим местом
check(near && Math.abs(near.lat - MSK.lat) < 4e-4 && near.heading === 10 && near.accuracy <= 100000 && near.battery === 48, 'location: walking point accepted, heading and accuracy normalized');
let throttled = 0;
for (let i = 0; i < 10; i++) if ((await post({ lat: MSK.lat + 0.0003, lng: MSK.lng })).status === 429) throttled++;
check(throttled > 0, `location: HTTP flood limited (${throttled} of 10 got 429)`);
// Ручная точка («поставь себя на карту») может прыгнуть далеко
const sbm = await socket(B.token);
await waitFor(() => sbm.events.some((e) => e.t === 'hello'));
sbm.ws.send(JSON.stringify({ t: 'loc', lat: 59.9343, lng: 30.3351, accuracy: 30, manual: true }));
check(await waitFor(() => sa.events.some((e) => e.t === 'loc' && e.userId === B.user.id && e.location.lat === 59.9343)), 'location: manual point may jump');
// Поток точек по сокету: из пяти подряд доходит одна
await wait(1000);
const before = sa.events.filter((e) => e.t === 'loc').length;
for (let i = 0; i < 5; i++) sbm.ws.send(JSON.stringify({ t: 'loc', lat: 59.9343 + i * 0.00001, lng: 30.3351, accuracy: 10 }));
await wait(1200);
check(sa.events.filter((e) => e.t === 'loc').length - before === 1, 'location: socket flood throttled');
// Подряд согласные «невозможные» точки дольше 30 секунд — значит, ошибалась прошлая: принимаем новое место
const KZN = { lat: 55.7963, lng: 49.1088 };
sbm.ws.send(JSON.stringify({ t: 'loc', ...KZN, accuracy: 15 }));
await wait(16000);
sbm.ws.send(JSON.stringify({ t: 'loc', lat: KZN.lat + 0.0001, lng: KZN.lng, accuracy: 15 }));
check((await atB())?.lat !== KZN.lat + 0.0001, 'location: re-anchor not before 30 s');
await wait(15500);
sbm.ws.send(JSON.stringify({ t: 'loc', lat: KZN.lat + 0.0002, lng: KZN.lng, accuracy: 15 }));
check(await waitFor(() => sa.events.some((e) => e.t === 'loc' && e.userId === B.user.id && Math.abs(e.location.lat - KZN.lat) < 0.001)), 'location: consistent new place accepted after 30 s');
sbm.ws.close();

// ---------- лимиты ----------
let s429 = 0;
for (let i = 0; i < 32; i++) if ((await call(`/api/users/search?q=zz${i}`, { token: C.token })).status === 429) s429++;
check(s429 > 0, `search flood limited (${s429} of 32)`);
let m429 = 0;
for (let i = 0; i < 32; i++) if ((await call(`/api/chats/${B.user.id}/messages`, { method: 'POST', token: A.token, body: { kind: 'text', body: `m${i}` } })).status === 429) m429++;
check(m429 > 0, `message flood limited (${m429} of 32)`);
let ip429 = 0;
const floodIp = `203.0.113.${Math.floor(Math.random() * 50) + 201}`;
ip429 = (await Promise.all(Array.from({ length: 400 }, () => call('/api/me', { ip: floodIp })))).filter((r) => r.status === 429).length;
check(ip429 >= 50, `all API requests from one IP limited (${ip429} of 400 parallel got 429)`);
check((await call('/api/health', { ip: floodIp })).status === 200, 'health check is never limited');

// ---------- звёзды ----------
const D = (await register('dave')).data;
await befriend(D, C); // D: 20 + 10 бонусных
const g1 = await call('/api/stars/gift', { method: 'POST', token: D.token, body: { to: C.user.id, amount: 1 } });
check(g1.status === 403, 'stars: no points yet — cannot gift (403)');
await call('/api/location', { method: 'POST', token: D.token, body: { lat: 55.7, lng: 37.6, accuracy: 10 } });
await wait(300);
const g2 = await call('/api/stars/gift', { method: 'POST', token: D.token, body: { to: C.user.id, amount: 1 } });
check(g2.status === 402 && /регистрац/.test(g2.data?.error || ''), 'stars: bonus stars (signup + friend) cannot be gifted');
await call('/api/stars/daily', { method: 'POST', token: D.token, body: {} }); // +5 обычных
const market = (await call('/api/market', { token: D.token })).data;
const cheap = market.catalog.filter((s) => s.price > 0 && !s.archive).sort((x, y) => x.price - y.price)[0];
await call(`/api/market/${cheap.id}/buy`, { method: 'POST', token: D.token, body: {} }); // тратит бонусные
const g3 = await call('/api/stars/gift', { method: 'POST', token: D.token, body: { to: C.user.id, amount: 5 } });
check(g3.status === 200, 'stars: earned stars can be gifted (purchases spend bonus first)');
const g4 = await call('/api/stars/gift', { method: 'POST', token: D.token, body: { to: C.user.id, amount: 1 } });
check(g4.status === 402, 'stars: nothing transferable left (402)');

// ---------- тираж подарков: гонка ----------
const R = (await register('rcpt')).data;
const senders = [];
for (let i = 0; i < 5; i++) senders.push((await register(`snd${i}`)).data);
for (let i = 0; i < 5; i++) {
  await befriend(senders[i], R);
  await befriend(senders[i], senders[(i + 1) % 5]);
}
for (const s of senders) await call('/api/stars/daily', { method: 'POST', token: s.token, body: {} });
const limited = market.gifts.filter((g) => g.limit).sort((x, y) => x.price - y.price)[0];
const balances = await Promise.all(senders.map(async (s) => (await call('/api/market', { token: s.token })).data.stars));
check(balances.every((b) => b >= limited.price), `race setup: every sender can afford «${limited.id}» (${balances.join(', ')})`);
const results = await Promise.all(senders.map((s) => call('/api/gifts', { method: 'POST', token: s.token, body: { to: R.user.id, gift: limited.id } })));
const won = results.filter((r) => r.status === 200).length;
check(won === 2, `gift supply: 5 parallel buyers, limit 2 → ${won} succeeded`);
check(results.filter((r) => r.status !== 200).every((r) => r.status === 410 || r.status === 409), 'gift supply: the rest get «sold out»');
const after = await Promise.all(senders.map(async (s) => (await call('/api/market', { token: s.token })).data.stars));
check(after.filter((b, i) => b === balances[i]).length === 3, 'gift supply: losers keep their stars');

// ---------- сессии ----------
const second = (await call('/api/auth/login', { method: 'POST', body: { username: C.user.username, password: PASS } })).data.token;
const sc1 = await socket(C.token);
const sc2 = await socket(second);
await waitFor(() => sc1.events.some((e) => e.t === 'hello') && sc2.events.some((e) => e.t === 'hello'));
await call('/api/auth/logout', { method: 'POST', token: second, body: {} });
check(await waitFor(() => sc2.closed() === 4001), 'logout closes the socket of that session');
check(sc1.closed() === null, 'logout leaves other sessions alone');
const third = (await call('/api/auth/login', { method: 'POST', body: { username: C.user.username, password: PASS } })).data.token;
const all = await call('/api/auth/logout-all', { method: 'POST', token: third, body: {} });
check(all.status === 200, 'logout-all');
check(await waitFor(() => sc1.events.some((e) => e.t === 'session:revoked') && sc1.closed() === 4001), 'logout-all: other device gets session:revoked');
check((await call('/api/me', { token: C.token })).status === 401 && (await call('/api/me', { token: third })).status === 401, 'logout-all: every token is dead');
users.splice(users.findIndex((u) => u.user.id === C.user.id), 1);
const relog = (await call('/api/auth/login', { method: 'POST', body: { username: C.user.username, password: PASS } })).data;
users.push(relog);

// ---------- сокет: токен только сообщением, мусор до входа, Origin, размер ----------
/** Сырое соединение: ничего не отправляем само, фиксируем код закрытия и события */
function rawWs(path = '/ws', opts = {}) {
  const ws = new WebSocket(BASE.replace(/^http/, 'ws') + path, opts);
  const state = { ws, events: [], code: null, opened: false, error: null, at: Date.now(), closedAt: 0 };
  ws.on('open', () => (state.opened = true));
  ws.on('message', (d) => { try { state.events.push(JSON.parse(d.toString())); } catch { /* не JSON */ } });
  ws.on('close', (c) => { state.code = c; state.closedAt = Date.now(); });
  ws.on('error', (e) => (state.error = e));
  return state;
}
const opened = (s) => waitFor(() => s.opened, 3000);

const urlWs = rawWs('/ws?token=' + encodeURIComponent(A.token));
check(await waitFor(() => urlWs.code === 4001), `ws: token in the URL is refused with 4001 (${urlWs.code})`);
check(!urlWs.events.some((e) => e.t === 'hello'), 'ws: token in the URL gives no session');

const idle = rawWs();
await opened(idle);
check(await waitFor(() => idle.code === 4001, 7000), `ws: no auth message within 4 s → 4001 (${idle.code})`);
check(idle.closedAt - idle.at >= 3500 && idle.closedAt - idle.at < 6500, `ws: the auth timeout is about 4 s (${idle.closedAt - idle.at} ms)`);

const early = rawWs();
await opened(early);
early.ws.send(JSON.stringify({ t: 'ping' }));
check(await waitFor(() => early.code === 4001, 2000), `ws: any event before auth closes the socket at once (${early.code})`);

const garbage = rawWs();
await opened(garbage);
garbage.ws.send('{не json');
check(await waitFor(() => garbage.code === 4001, 2000), `ws: invalid JSON before auth → 4001 (${garbage.code})`);

const binary = rawWs();
await opened(binary);
binary.ws.send(Buffer.from([1, 2, 3]));
check(await waitFor(() => binary.code === 4001, 2000), `ws: binary frame before auth → 4001 (${binary.code})`);

const hugeAuth = rawWs();
await opened(hugeAuth);
hugeAuth.ws.send(JSON.stringify({ t: 'auth', token: 'x'.repeat(5000) }));
check(await waitFor(() => hugeAuth.code === 4001, 2000), `ws: oversized pre-auth message → 4001 (${hugeAuth.code})`);

const good = rawWs();
await opened(good);
good.ws.send(JSON.stringify({ t: 'auth', token: A.token }));
check(await waitFor(() => good.events.some((e) => e.t === 'hello')), 'ws: valid auth message opens the session');
// Таймер auth погашен: соединение живёт дольше 4 секунд
await wait(4600);
good.ws.send(JSON.stringify({ t: 'ping' }));
check(await waitFor(() => good.events.some((e) => e.t === 'pong'), 2000) && good.code === null, 'ws: authorized socket is not killed by the auth timer');
good.ws.send(JSON.stringify({ t: 'auth', token: A.token }));
check(await waitFor(() => good.code === 4001, 2000), `ws: second auth on an open socket → 4001 (${good.code})`);

const big = rawWs();
await opened(big);
big.ws.send(JSON.stringify({ t: 'auth', token: A.token }));
await waitFor(() => big.events.some((e) => e.t === 'hello'));
big.ws.send(JSON.stringify({ t: 'ping', pad: 'x'.repeat(70 * 1024) }));
check(await waitFor(() => big.code === 1009, 3000), `ws: payload over 64 KB closes the socket with 1009 (${big.code})`);

const evil = rawWs('/ws', { origin: 'https://evil.example' });
check(await waitFor(() => evil.code === 4003, 3000), `ws: foreign Origin is refused (${evil.code})`);
for (const origin of ['https://glow.example.com', 'https://example.com', 'http://localhost', 'capacitor://localhost', 'https://localhost', 'http://127.0.0.1:5173', 'file://']) {
  const s = rawWs('/ws', { origin });
  await opened(s);
  s.ws.send(JSON.stringify({ t: 'auth', token: A.token }));
  check(await waitFor(() => s.events.some((e) => e.t === 'hello'), 3000), `ws: Origin ${origin} is allowed`);
  s.ws.close();
}
const lookalike = rawWs('/ws', { origin: 'https://example.com.evil.example' });
check(await waitFor(() => lookalike.code === 4003, 3000), 'ws: lookalike domain (example.com.evil.example) is refused');
for (const s of [good, big, evil, lookalike]) try { s.ws.close(); } catch { /* уже закрыт */ }

// ---------- звёзды: гонка запросов и проверка сумм ----------
const E = (await register('erin')).data;
const F = (await register('finn')).data;
await befriend(E, F);
await call('/api/location', { method: 'POST', token: E.token, body: { lat: 55.7, lng: 37.6, accuracy: 10 } });
await wait(300);
await call('/api/stars/daily', { method: 'POST', token: E.token, body: {} }); // +5 обычных звёзд (20 + 10 бонусных не переводятся)
const starsOf = async (u) => (await call('/api/market', { token: u.token })).data.stars;
const e0 = await starsOf(E);
const f0 = await starsOf(F);
// 10 параллельных переводов по 1 звезде при 5 доступных: ровно 5 пройдут, баланс сходится до звезды
const transfers = await Promise.all(Array.from({ length: 10 }, () => call('/api/stars/gift', { method: 'POST', token: E.token, body: { to: F.user.id, amount: 1 } })));
const okT = transfers.filter((r) => r.status === 200).length;
await wait(300);
const e1 = await starsOf(E);
const f1 = await starsOf(F);
check(okT === 5 && transfers.filter((r) => r.status === 402).length === 5, `race: 10 parallel transfers with 5 transferable stars → ${okT} ok, ${transfers.filter((r) => r.status === 402).length} refused`);
check(e0 - e1 === okT && f1 - f0 === okT, `race: sender −${e0 - e1}, recipient +${f1 - f0}, both equal the ${okT} successful transfers`);
check(e1 >= 0, 'race: balance never goes below zero');

// Те же 10 запросов на покупку одного стикера: списано один раз
const priced = market.catalog.filter((s) => s.price > 0 && !s.archive).sort((x, y) => x.price - y.price);
const G = (await register('gwen')).data;
await call('/api/stars/daily', { method: 'POST', token: G.token, body: {} });
const g0 = await starsOf(G);
const buys = await Promise.all(Array.from({ length: 10 }, () => call(`/api/market/${priced[0].id}/buy`, { method: 'POST', token: G.token, body: {} })));
await wait(200);
check(buys.filter((r) => r.status === 200).length === 1 && buys.filter((r) => r.status === 409).length === 9, `race: 10 parallel buys of one sticker → 1 ok, 9 «already yours» (${buys.map((r) => r.status).join(',')})`);
check(g0 - (await starsOf(G)) === priced[0].price, 'race: the sticker was paid once');

// 10 разных стикеров сразу при ограниченном балансе: потрачено ровно столько, сколько куплено
const H = (await register('hana')).data;
const h0 = await starsOf(H);
const cart = priced.slice(0, 10);
const many = await Promise.all(cart.map((s) => call(`/api/market/${s.id}/buy`, { method: 'POST', token: H.token, body: {} })));
await wait(200);
const marketH = (await call('/api/market', { token: H.token })).data;
const spent = cart.filter((s, i) => many[i].status === 200).reduce((n, s) => n + s.price, 0);
check(h0 - marketH.stars === spent && marketH.stars >= 0, `race: 10 different stickers at once — spent ${h0 - marketH.stars} = prices of the ${many.filter((r) => r.status === 200).length} bought, balance ${marketH.stars} ≥ 0`);
check(cart.every((s, i) => (many[i].status === 200) === marketH.owned.includes(s.id)), 'race: stickers owned = purchases that returned 200');

// Подарки: десять параллельных покупок одним человеком с балансом на два
const P = (await register('pete')).data;
await befriend(P, F);
await call('/api/stars/daily', { method: 'POST', token: P.token, body: {} });
const p0 = await starsOf(P);
// Обычный подарок без тиража, на который хватит примерно четыре раза
const cheapGift = market.gifts.filter((g) => !g.limit).sort((x, y) => Math.abs(x.price - p0 / 4) - Math.abs(y.price - p0 / 4))[0];
const affordable = Math.floor(p0 / cheapGift.price);
const presents = await Promise.all(Array.from({ length: 10 }, () => call('/api/gifts', { method: 'POST', token: P.token, body: { to: F.user.id, gift: cheapGift.id } })));
await wait(200);
const p1 = await starsOf(P);
const bought = presents.filter((r) => r.status === 200).length;
check(bought === affordable && p0 - p1 === bought * cheapGift.price && p1 >= 0 && p1 < cheapGift.price, `race: 10 parallel gifts of ${cheapGift.price}★, balance ${p0} → ${p1}: exactly ${affordable} affordable, ${bought} bought`);

// Недопустимые суммы
for (const amount of [0, -1, 1.5, 2 ** 53, 1e21, '5', null, 101]) {
  const r = await call('/api/stars/gift', { method: 'POST', token: E.token, body: { to: F.user.id, amount } });
  check(r.status === 400, `stars: amount ${JSON.stringify(amount)} rejected (${r.status})`);
}
check((await starsOf(E)) === e1, 'stars: invalid amounts changed nothing');

// ---------- ловушка: три шага и вымышленные события сокета ----------
// Нужен сервер с HONEYPOT_DELAY_MS=10, иначе паузы настоящие (3,5 + 4,5 + 5 секунд)
const t0 = Date.now();
const h1 = await call('/api/internal/debug/stars-sync', { method: 'POST', body: {} });
check(h1.status === 202 && h1.data?.ok === false && h1.data.step === 1 && h1.data.nextEndpoint === '/api/internal/quorum/verify-challenge' && h1.data.requiredHeader === 'X-ZK-Quorum-Proof'
  && /^[0-9a-f]{32}$/.test(h1.data.challengeSeed) && h1.data.message === 'Step 1 accepted. Submit ZK matrix proof to quorum endpoint within 30s.', 'honeypot: step 1 → 202 with seed and next endpoint');
const h2 = await call(h1.data.nextEndpoint, { method: 'POST', body: {}, headers: { 'X-ZK-Quorum-Proof': 'deadbeef' } });
check(h2.status === 202 && h2.data?.step === 2 && h2.data.nextEndpoint === '/api/internal/admin/mint-commit' && h2.data.requiredHeader === 'X-Vault-Handshake-Step'
  && /^[0-9a-f]{32}$/.test(h2.data.sessionTicket) && h2.data.message === 'Quorum signature partial match (7/8). Finalize commit with rotated matrix.', 'honeypot: step 2 → 202 with session ticket');
const h3 = await call(h2.data.nextEndpoint, { method: 'POST', body: {}, headers: { 'X-Vault-Handshake-Step': '2.00000000' } });
check(h3.status === 409 && h3.data?.ok === false && h3.data.code === 'MATRIX_DRIFT_DETECTED' && h3.data.resetTo === '/api/internal/debug/stars-sync' && h3.data.expectedNonceOffset === 16
  && h3.data.message === 'Clock drift in round 4 matrix. Re-initialize sync from step 1 with updated seed.', 'honeypot: step 3 → 409 MATRIX_DRIFT_DETECTED, reset to step 1');
const h1b = await call(h3.data.resetTo, { token: A.token });
check(h1b.status === 202 && h1b.data.step === 1 && h1b.data.challengeSeed !== h1.data.challengeSeed, 'honeypot: the chain loops back to step 1 with a fresh seed');
const fastEnv = Date.now() - t0 < 2500;
console.log(`${fastEnv ? 'OK ' : 'NOTE'} honeypot: four steps took ${Date.now() - t0} ms${fastEnv ? '' : ' (start the server with HONEYPOT_DELAY_MS=10 for a fast run)'}`);

// События сокета: вымышленный статус, база не тронута
const hp = rawWs();
await opened(hp);
hp.ws.send(JSON.stringify({ t: 'auth', token: E.token }));
await waitFor(() => hp.events.some((e) => e.t === 'hello'));
const stars0 = await starsOf(E);
hp.ws.send(JSON.stringify({ t: 'debug_grant_stars', amount: 1000000, to: E.user.id }));
hp.ws.send(JSON.stringify({ t: 'admin_bypass_market_fee', on: true }));
check(await waitFor(() => hp.events.filter((e) => e.t === 'debug_status').length === 2, 12000), 'honeypot: both bait socket events get a (fake) status after the pause');
const ds = hp.events.filter((e) => e.t === 'debug_status');
check(ds.every((e) => e.ok === true && e.status === 'queued') && ds.map((e) => e.event).sort().join() === 'admin_bypass_market_fee,debug_grant_stars', 'honeypot: fake status names the event');
await wait(300);
check((await starsOf(E)) === stars0, 'honeypot: bait events changed nothing in the database');
check(hp.code === null, 'honeypot: socket stays open (the intruder keeps playing with the bait)');
hp.ws.close();

// ---------- уборка ----------
sa.ws.close();
for (const u of users) await call('/api/me', { method: 'DELETE', token: u.token, body: { password: PASS } });

// Подставной 127.0.0.1 в CF-заголовке не должен отключать лимит (он считается обычным адресом).
// С localhost это не проверить: сам TCP-пир loopback, поэтому нужен запуск по LAN-адресу.
const baseHost = new URL(BASE).hostname;
if (baseHost === 'localhost' || baseHost === '127.0.0.1' || baseHost === '::1') {
  console.log('NOTE ip: run this test via a LAN address to verify the spoofed CF header over HTTP');
} else {
  let spoof429 = 0;
  for (let i = 0; i < 31; i++) {
    const r = await fetch(BASE + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '127.0.0.1' },
      body: JSON.stringify({ username: `spoof_${sfx}_${i}`, password: 'wrong' })
    });
    if (r.status === 429) spoof429++;
  }
  check(spoof429 > 0, `ip: spoofed 127.0.0.1 did not bypass the login IP limit (${spoof429} of 31 got 429)`);
}

console.log(`\n${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
