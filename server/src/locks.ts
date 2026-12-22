// Очередь-блокировка в памяти процесса: операции с одним ключом (человек, подарок) идут строго по очереди.
// Это первый слой защиты от гонки запросов; последнее слово всё равно за базой (UPDATE ... WHERE stars >= ?),
// потому что несколько копий сервера не видят блокировки друг друга.

const LOCK_TIMEOUT_MS = Number(process.env.LOCK_TIMEOUT_MS || 15_000);

export class LockTimeoutError extends Error {
  constructor(key: string) {
    super(`lock timeout: ${key}`);
    this.name = 'LockTimeoutError';
  }
}

// Хвост очереди по ключу: следующий ждёт, пока он выполнится. Пустой ключ из Map убираем сразу после освобождения
const tails = new Map<string, Promise<void>>();

function timeout(ms: number, key: string) {
  let timer: NodeJS.Timeout | undefined;
  const promise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new LockTimeoutError(key)), ms);
  });
  return { promise, clear: () => clearTimeout(timer) };
}

/**
 * Выполнить fn, пока никто другой не держит ключ key. Если fn не уложилась в 15 секунд (или в очереди ждали дольше),
 * ключ освобождается и вызывающий получает LockTimeoutError — вечных блокировок не бывает, даже при зависшей базе
 */
export async function withKeyLock<T>(key: string, fn: () => Promise<T>, ms = LOCK_TIMEOUT_MS): Promise<T> {
  const prev = tails.get(key) ?? Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((resolve) => (release = resolve));
  const tail = prev.then(() => mine);
  tails.set(key, tail);

  const wait = timeout(ms, key);
  try {
    await Promise.race([prev, wait.promise]);
  } catch (err) {
    // Не дождались очереди: наш слот всё равно передаём дальше, когда предыдущий освободится
    wait.clear();
    void prev.then(() => finish());
    throw err;
  }
  wait.clear();

  function finish() {
    release();
    if (tails.get(key) === tail) tails.delete(key);
  }

  const run = timeout(ms, key);
  try {
    return await Promise.race([fn(), run.promise]);
  } finally {
    run.clear();
    finish();
  }
}

/**
 * Несколько ключей сразу (например, покупатель и подарок). Ключи сортируются по алфавиту и берутся по порядку,
 * поэтому два запроса с одинаковыми ключами никогда не заблокируют друг друга навсегда (deadlock)
 */
export function withKeysLock<T>(keys: string[], fn: () => Promise<T>, ms = LOCK_TIMEOUT_MS): Promise<T> {
  const sorted = [...new Set(keys)].sort();
  const step = (i: number): Promise<T> => (i >= sorted.length ? fn() : withKeyLock(sorted[i], () => step(i + 1), ms));
  return step(0);
}

/** Сколько ключей занято сейчас (для тестов: после работы должно быть 0) */
export const lockedKeys = () => tails.size;
