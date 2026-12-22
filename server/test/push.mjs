// Тест push-уведомлений без настоящего Firebase: поднимает «поддельный Google» и настоящий сервер Glow,
// проверяет, что push уходит, когда приложение закрыто/свёрнуто, и не уходит, когда оно на экране.
// Запуск: node server/test/push.mjs   (сервер стартует сам на порту 3150 с временной базой)
import { createRequire } from 'module';
import { spawn, execSync } from 'child_process';
import { createServer } from 'http';
import { createVerify, generateKeyPairSync } from 'crypto';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const WebSocket = require('ws');
const here = dirname(fileURLToPath(import.meta.url));
const PORT = 3150;
const MOCK = 3151;
const BASE = `http://127.0.0.1:${PORT}`;
let ok = 0, bad = 0;
const check = (cond, label) => { cond ? ok++ : bad++; console.log(`${cond ? 'OK ' : 'FAIL'} ${label}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Сокет, где токен идёт первым сообщением (в адресе сервер его не принимает) */
const openWs = (token) =>
  new Promise((res) => {
    const ws = new WebSocket(BASE.replace(/^http/, 'ws') + '/ws');
    ws.on('open', () => {
      ws.send(JSON.stringify({ t: 'auth', token }));
      res(ws);
    });
  });

// --- поддельный Google: выдаёт токен по JWT и принимает сообщения FCM ---
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const sent = [];
let tokenRequests = 0;
let jwtValid = false;
const mock = createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    if (req.url === '/token') {
      tokenRequests++;
      const assertion = new URLSearchParams(raw).get('assertion') || '';
      const [h, c, s] = assertion.split('.');
      jwtValid = createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, Buffer.from(s, 'base64url'));
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ access_token: 'test-access', expires_in: 3600 }));
    }
    if (req.url === '/v1/projects/glow-test/messages:send') {
      const msg = JSON.parse(raw).message;
      if (req.headers.authorization !== 'Bearer test-access') { res.statusCode = 401; return res.end('{}'); }
      if (msg.token === 'dead-token-dead-token-dead') {
        res.statusCode = 404;
        return res.end(JSON.stringify({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }));
      }
      sent.push(msg);
      return res.end('{}');
    }
    res.statusCode = 404;
    res.end('{}');
  });
});
await new Promise((r) => mock.listen(MOCK, r));

const account = JSON.stringify({
  project_id: 'glow-test',
  client_email: 'x@glow-test.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  token_uri: `http://127.0.0.1:${MOCK}/token`
});

const dir = mkdtempSync(join(tmpdir(), 'glow-push-'));
const server = spawn('npx tsx src/index.ts', {
  cwd: join(here, '..'),
  shell: true,
  env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, KEEP_ALIVE: 'off', FIREBASE_SERVICE_ACCOUNT: account, FCM_BASE: `http://127.0.0.1:${MOCK}`, LOCATE_STALE_MS: '2000', LOCATE_DEMAND_MS: '1500' },
  stdio: 'ignore'
});
const stop = () => {
  try { execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' }); } catch { server.kill(); }
  mock.close();
};

async function call(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

try {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(BASE + '/api/health')).ok) break; } catch { /* ещё стартует */ }
    await wait(500);
  }
  const sfx = Math.random().toString(36).slice(2, 6);
  const a = (await call('/api/auth/register', { method: 'POST', body: { username: `pa_${sfx}`, name: 'Аня', password: 'secret12' } })).data;
  const b = (await call('/api/auth/register', { method: 'POST', body: { username: `pb_${sfx}`, name: 'Боря', password: 'secret12' } })).data;
  await call(`/api/friends/${b.user.id}/request`, { method: 'POST', token: a.token, body: {} });
  await wait(300);
  check(sent.length === 0, 'push: у Бори ещё нет токена — ничего не уходит');
  sent.length = 0;
  await call(`/api/friends/${a.user.id}/accept`, { method: 'POST', token: b.token, body: {} });

  check((await call('/api/push/register', { method: 'POST', token: b.token, body: { token: 'short' } })).status === 400, 'register: короткий токен отклонён');
  check((await call('/api/push/register', { method: 'POST', body: { token: 'x'.repeat(40) } })).status === 401, 'register: без входа нельзя');
  const TOKEN = 'good-token-good-token-good-token';
  check((await call('/api/push/register', { method: 'POST', token: b.token, body: { token: TOKEN } })).data?.ok, 'register: токен принят');

  sent.length = 0;
  await call(`/api/chats/${b.user.id}/messages`, { method: 'POST', token: a.token, body: { kind: 'text', body: 'Привет, Боря!' } });
  for (let i = 0; i < 30 && !sent.length; i++) await wait(100);
  check(sent.length === 1, 'push: Боря офлайн — пришло уведомление');
  const m = sent[0];
  check(m?.token === TOKEN, 'push: ушло на токен Бори');
  check(m?.notification?.title === 'Аня' && m?.notification?.body === 'Привет, Боря!', 'push: заголовок — имя друга, текст — сообщение');
  check(m?.data?.type === 'msg' && m?.data?.friendId === a.user.id, 'push: в данных id друга для открытия чата');
  check(tokenRequests === 1 && jwtValid, 'push: токен Google получен по корректно подписанному JWT');

  // Боря в приложении, окно на экране: push не нужен
  const ws = await openWs(b.token);
  ws.send(JSON.stringify({ t: 'vis', visible: true }));
  await wait(300);
  sent.length = 0;
  await call(`/api/chats/${b.user.id}/messages`, { method: 'POST', token: a.token, body: { kind: 'text', body: 'ты тут?' } });
  await wait(700);
  check(sent.length === 0, 'push: приложение на экране — уведомление не шлём');

  // Свернул приложение: сокет жив, но приложение скрыто
  ws.send(JSON.stringify({ t: 'vis', visible: false }));
  await wait(300);
  await call(`/api/chats/${b.user.id}/messages`, { method: 'POST', token: a.token, body: { kind: 'sticker', body: 'star' } });
  for (let i = 0; i < 30 && !sent.length; i++) await wait(100);
  check(sent.length === 1 && /стикер/.test(sent[0].notification.body), 'push: приложение свёрнуто — уведомление пришло (стикер)');
  check(tokenRequests === 1, 'push: токен Google кэшируется');

  // Вернулся
  ws.send(JSON.stringify({ t: 'vis', visible: true }));
  await wait(300);
  sent.length = 0;
  await call(`/api/chats/${b.user.id}/messages`, { method: 'POST', token: a.token, body: { kind: 'text', body: 'снова тут' } });
  await wait(700);
  check(sent.length === 0, 'push: вернулся в приложение — снова тишина');
  ws.close();
  await wait(300);

  // Аня открыла карту, а у Бори приложение закрыто и точки нет — Боре уходит «тихий» push за свежей точкой
  sent.length = 0;
  const wa = await openWs(a.token);
  wa.send(JSON.stringify({ t: 'watch', on: true }));
  await wait(100);

  for (let i = 0; i < 30 && !sent.some((x) => x.data?.type === 'locate' && x.data?.watchLeaseSec === '60'); i++) await wait(100);
  const ping = sent.find((x) => x.data?.type === 'locate' && x.data?.watchLeaseSec === '60');
  check(ping?.token === TOKEN && !ping.notification && ping.android?.priority === 'HIGH', 'locate: тихий push без баннера, высокий приоритет');
  check(ping?.data?.watchLeaseSec === '60', 'locate: аренда наблюдения 60 секунд в data-push');
  sent.length = 0;
  wa.send(JSON.stringify({ t: 'vis', visible: false }));
  wa.send(JSON.stringify({ t: 'watch', on: false }));
  wa.send(JSON.stringify({ t: 'vis', visible: true }));
  wa.send(JSON.stringify({ t: 'watch', on: true }));
  await wait(700);
  check(!sent.some((x) => x.data?.type === 'locate'), 'locate: повторный watch не шлёт push сразу (телефон уже разбужен)');
  // Ответ телефона — точка по HTTP; Аня её получает по сокету
  const got = [];
  wa.on('message', (d) => got.push(JSON.parse(d.toString())));
  const r = await call('/api/location', { method: 'POST', token: b.token, body: { lat: 55.7, lng: 37.6, accuracy: 15, battery: 41, charging: false } });
  for (let i = 0; i < 30 && !got.some((e) => e.t === 'loc'); i++) await wait(100);
  const loc = got.find((e) => e.t === 'loc');
  check(r.data?.watched === true && loc?.location?.battery === 41 && loc.online === false, 'locate: точка из фона дошла до Ани, Боря не «в сети»');
  // По требованию: Аня открыла Борю на карте (клиент шлёт {t:'locate', to}). Точка свежая — пуш не нужен;
  // устарела (старше LOCATE_STALE_MS) — тихий push за одной точкой и зарядом; не чаще раза в LOCATE_DEMAND_MS
  const isLocate = (x) => x.data?.type === 'locate';
  sent.length = 0;
  wa.send(JSON.stringify({ t: 'locate', to: b.user.id }));
  await wait(700);
  check(!sent.some(isLocate), 'locate по клику: точка свежая — пуш не нужен');
  await wait(2300);
  wa.send(JSON.stringify({ t: 'locate', to: b.user.id }));
  for (let i = 0; i < 30 && !sent.some(isLocate); i++) await wait(100);
  const demand = sent.find(isLocate);
  check(demand?.token === TOKEN && !demand.notification && demand.android?.priority === 'HIGH', 'locate по клику: точка устарела — тихий push без баннера');
  sent.length = 0;
  await wait(2100);
  wa.send(JSON.stringify({ t: 'locate', to: b.user.id }));
  wa.send(JSON.stringify({ t: 'locate', to: b.user.id }));
  await wait(800);
  check(sent.filter(isLocate).length <= 1, 'locate по клику: частые клики не шлют пуши подряд');
  // Чужому (не другу) будить телефон нельзя
  const stranger = (await call('/api/auth/register', { method: 'POST', body: { username: `pc_${sfx}`, name: 'Чужой', password: 'secret12' } })).data;
  const ws2 = await openWs(stranger.token);
  sent.length = 0;
  await wait(2100);
  ws2.send(JSON.stringify({ t: 'locate', to: b.user.id }));
  await wait(800);
  check(!sent.some(isLocate), 'locate по клику: не другу будить телефон нельзя');
  ws2.close();
  await call('/api/me', { method: 'DELETE', token: stranger.token, body: { password: 'secret12' } });
  wa.close();
  await wait(300);

  // Мёртвый токен забывается
  await call('/api/push/register', { method: 'POST', token: b.token, body: { token: 'dead-token-dead-token-dead' } });
  sent.length = 0;
  await call(`/api/chats/${b.user.id}/messages`, { method: 'POST', token: a.token, body: { kind: 'text', body: 'мёртвый токен' } });
  for (let i = 0; i < 30 && !sent.length; i++) await wait(100);
  await wait(500);
  sent.length = 0;
  await call(`/api/chats/${b.user.id}/messages`, { method: 'POST', token: a.token, body: { kind: 'text', body: 'ещё раз' } });
  await wait(700);
  check(sent.length === 1, 'push: мёртвый токен (UNREGISTERED) не мешает живому');

  // Выход из аккаунта снимает токен
  await call('/api/push/unregister', { method: 'POST', token: b.token, body: { token: TOKEN } });
  sent.length = 0;
  await call(`/api/chats/${b.user.id}/messages`, { method: 'POST', token: a.token, body: { kind: 'text', body: 'после выхода' } });
  await wait(700);
  check(sent.length === 0, 'unregister: после выхода уведомления не приходят');

  const del = (u) => call('/api/me', { method: 'DELETE', token: u.token, body: { password: 'secret12' } });
  check((await del(a)).status === 200 && (await del(b)).status === 200, 'cleanup: тестовые аккаунты удалены');
} finally {
  stop();
}
console.log(`\n${ok} ok, ${bad} failed`);
process.exit(bad ? 1 : 0);
