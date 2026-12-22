// История аватарок: новая аватарка не стирает прежнюю, друг видит историю, можно сделать основной и удалить.
// Запуск: node server/test/avatars.mjs http://localhost:3160   (за собой удаляет тестовые аккаунты)
const BASE = process.argv[2] || 'http://localhost:3160';
const sfx = Math.random().toString(36).slice(2, 6);
let ok = 0, bad = 0;
const check = (cond, label) => { cond ? ok++ : bad++; console.log(`${cond ? 'OK ' : 'FAIL'} ${label}`); };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function call(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}
const reg = async (n) => (await call('/api/auth/register', { method: 'POST', body: { username: `${n}_${sfx}`, name: n, password: 'test1234' } })).data;

const A = await reg('avaA');
const B = await reg('avaB');
const C = await reg('avaC');
await call(`/api/friends/${B.user.id}/request`, { method: 'POST', token: A.token });
await call(`/api/friends/${A.user.id}/accept`, { method: 'POST', token: B.token });

const set = (n) => call('/api/me', { method: 'PATCH', token: A.token, body: { avatar: PNG } });
const r1 = await set(1);
const r2 = await set(2);
const r3 = await set(3);
check(r1.data?.user?.avatar && r1.data.user.avatar !== r3.data?.user?.avatar, 'each upload is a new file');

const list = await call(`/api/users/${A.user.id}/avatars`, { token: A.token });
const av = list.data?.avatars ?? [];
check(av.length === 3, `history keeps all three avatars (${av.length})`);
check(av[0]?.isPrimary && av.filter((x) => x.isPrimary).length === 1 && av[0].url === r3.data.user.avatar, 'newest is the current one');

const friendView = await call(`/api/users/${A.user.id}/avatars`, { token: B.token });
check(friendView.data?.avatars?.length === 3, 'a friend sees the history');
const stranger = await call(`/api/users/${A.user.id}/avatars`, { token: C.token });
check(stranger.status === 403, `a stranger cannot (${stranger.status})`);

// Сделать основной самую старую
const oldest = av[2];
const main = await call(`/api/me/avatars/${oldest.id}/primary`, { method: 'POST', token: A.token });
check(main.data?.user?.avatar === oldest.url, 'make main: profile now uses the old avatar');
const bTry = await call(`/api/me/avatars/${av[1].id}/primary`, { method: 'POST', token: B.token });
check(bTry.status === 404, 'nobody else can touch my avatars (404)');

// Удалить текущую — основной станет самая новая из оставшихся
const del = await call(`/api/me/avatars/${oldest.id}`, { method: 'DELETE', token: A.token });
check(del.data?.user?.avatar === av[0].url, 'delete the current one: previous newest takes over');
const media = await fetch(BASE + oldest.url);
check(media.status === 404, `deleted avatar file is gone (${media.status})`);
const after = await call(`/api/users/${A.user.id}/avatars`, { token: A.token });
check(after.data?.avatars?.length === 2, 'history shrank to two');

// Удалить все — аватарки нет
for (const x of after.data.avatars) await call(`/api/me/avatars/${x.id}`, { method: 'DELETE', token: A.token });
const me = await call('/api/me', { token: A.token });
check(me.data?.user?.avatar === null || me.data?.avatar === null, 'all deleted: no avatar');

for (const u of [A, B, C]) await call('/api/me', { method: 'DELETE', token: u.token, body: { password: 'test1234' } });
console.log(`\n${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
