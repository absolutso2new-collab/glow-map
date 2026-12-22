// Очередь-блокировка withKeyLock / withKeysLock: порядок, отсутствие deadlock, таймаут 15 секунд (здесь укорочен), уборка ключей.
// Запуск: node server/test/locks.mjs   (нужна сборка сервера: cd server && npm run build)
import { pathToFileURL } from 'url';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const { withKeyLock, withKeysLock, lockedKeys, LockTimeoutError } = await import(pathToFileURL(join(here, '../dist/locks.js')).href);

let ok = 0, bad = 0;
const check = (cond, label) => { cond ? ok++ : bad++; console.log(`${cond ? 'OK ' : 'FAIL'} ${label}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 1. Чтение-пауза-запись без блокировки теряет обновления; под блокировкой — нет
let plain = 0;
await Promise.all(Array.from({ length: 100 }, async () => { const v = plain; await sleep(1); plain = v + 1; }));
let locked = 0;
await Promise.all(Array.from({ length: 100 }, () => withKeyLock('user:1', async () => { const v = locked; await sleep(1); locked = v + 1; })));
check(plain < 100, `control: without a lock updates are lost (${plain} of 100)`);
check(locked === 100, `100 parallel updates under one key → ${locked}`);

// 2. Разные ключи идут параллельно
const t0 = Date.now();
await Promise.all(['a', 'b', 'c', 'd'].map((k) => withKeyLock('user:' + k, () => sleep(80))));
check(Date.now() - t0 < 250, `different keys do not wait for each other (${Date.now() - t0} ms for 4×80 ms)`);

// 3. Порядок очереди сохраняется
const order = [];
await Promise.all([1, 2, 3, 4, 5].map((n) => withKeyLock('user:q', async () => { await sleep(5 - n); order.push(n); })));
check(order.join() === '1,2,3,4,5', `FIFO order (${order.join()})`);

// 4. Два ключа в разном порядке — без deadlock
let both = 0;
const t1 = Date.now();
await Promise.all(Array.from({ length: 60 }, (_, i) => withKeysLock(i % 2 ? ['user:x', 'nft:y'] : ['nft:y', 'user:x'], async () => { const v = both; await sleep(1); both = v + 1; })));
check(both === 60 && Date.now() - t1 < 3000, `60 requests with the same two keys in opposite order finished without deadlock (${both}, ${Date.now() - t1} ms)`);

// 5. Ошибка внутри не оставляет ключ занятым
await withKeyLock('user:err', async () => { throw new Error('boom'); }).catch(() => {});
const afterErr = await Promise.race([withKeyLock('user:err', async () => 'free'), sleep(500).then(() => 'stuck')]);
check(afterErr === 'free', 'an error inside releases the key');

// 6. Зависшая операция: ключ освобождается по таймауту, следующий не ждёт вечно
const hung = withKeyLock('user:hang', () => new Promise(() => {}), 150).then(() => 'done', (e) => e);
const next = withKeyLock('user:hang', async () => 'next ran', 1000);
const h = await hung;
check(h instanceof LockTimeoutError, 'hung operation → LockTimeoutError after the timeout');
check((await next) === 'next ran', 'the next waiter runs after the hung one times out');

// 7. Очередь ждёт дольше таймаута — ожидающий получает ошибку, а очередь не ломается
const slow = withKeyLock('user:slow', () => sleep(400), 1000);
const impatient = withKeyLock('user:slow', async () => 'x', 100).then(() => 'ran', (e) => e);
check((await impatient) instanceof LockTimeoutError, 'a waiter that queued longer than the timeout gets LockTimeoutError');
await slow;
check((await withKeyLock('user:slow', async () => 'after')) === 'after', 'the queue still works after a waiter gave up');

// 8. Ключи убраны из памяти
await sleep(50);
check(lockedKeys() === 0, `no keys left in memory (${lockedKeys()})`);

console.log(`\n${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
