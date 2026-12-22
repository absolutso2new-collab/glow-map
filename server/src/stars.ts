import { all, get, run } from './db.js';
import { isStarter, itemInfo } from './catalog.js';
import { sendTo } from './realtime.js';
import { withKeyLock } from './locks.js';

export type StarReason = 'signup' | 'daily' | 'message' | 'bump' | 'friend' | 'buy' | 'gift_in' | 'gift_out' | 'present';

export const LIMITS = { daily: 5, signup: 20, friend: 10, message: 1, messagesPerDay: 5, bump: 1, bumpsPerDay: 5, giftMax: 100 };

// Звёзды за регистрацию и друзей — бонусные: их можно тратить в маркете, но нельзя переслать другому
// (иначе пачка новых аккаунтов кормит один основной)
const BONUS_REASONS: StarReason[] = ['signup', 'friend'];

/** День для дневных лимитов — по московскому времени */
export function moscowDay(ts = Date.now()) {
  return new Date(ts + 3 * 3600 * 1000).toISOString().slice(0, 10);
}

async function balance(userId: string) {
  return (await get<{ stars: number }>('SELECT stars FROM users WHERE id = ?', [userId]))?.stars ?? 0;
}

async function notify(userId: string, delta: number, reason: StarReason, extra?: Record<string, unknown>) {
  sendTo(userId, { t: 'stars', stars: await balance(userId), delta, reason, ...extra });
}

const isUniqueViolation = (err: any) => err?.code === '23505' || /UNIQUE constraint/i.test(String(err?.message));

/** Сумма звёзд, цена, перевод: только целое положительное число, которое JavaScript хранит без потери точности */
export const isAmount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;

/**
 * Начислить звёзды. С `ref` начисление разовое: второй раз с тем же ref даст 0
 * (это держит уникальный индекс, поэтому параллельные запросы тоже не задвоят бонус).
 */
export async function grant(userId: string, reason: StarReason, amount: number, ref?: string, extra?: Record<string, unknown>) {
  if (!isAmount(amount)) throw new Error(`stars: недопустимая сумма начисления (${String(amount)})`);
  try {
    await run('INSERT INTO star_events (user_id, reason, amount, day, ref, at) VALUES (?, ?, ?, ?, ?, ?)', [
      userId, reason, amount, moscowDay(), ref ?? null, Date.now()
    ]);
  } catch (err) {
    if (isUniqueViolation(err)) return 0;
    throw err;
  }
  if (BONUS_REASONS.includes(reason)) await run('UPDATE users SET stars = stars + ?, bonus = bonus + ? WHERE id = ?', [amount, amount, userId]);
  else await run('UPDATE users SET stars = stars + ? WHERE id = ?', [amount, userId]);
  await notify(userId, amount, reason, extra);
  return amount;
}

/**
 * Списать звёзды, если их хватает; баланс проверяется в том же UPDATE.
 * Покупки тратят сначала бонусные звёзды. Подарок звёзд другу (gift_out) — только из небонусных
 */
export async function spend(userId: string, amount: number, reason: StarReason, ref?: string) {
  if (!isAmount(amount)) return false;
  // Баланс проверяется и списывается одним UPDATE; затронутая ровно одна строка — единственное доказательство, что звёзды были
  const { changes } =
    reason === 'gift_out'
      ? await run('UPDATE users SET stars = stars - ? WHERE id = ? AND stars - bonus >= ?', [amount, userId, amount])
      : await run('UPDATE users SET stars = stars - ?, bonus = CASE WHEN bonus > ? THEN bonus - ? ELSE 0 END WHERE id = ? AND stars >= ?', [
          amount, amount, amount, userId, amount
        ]);
  if (changes !== 1) return false;
  await run('INSERT INTO star_events (user_id, reason, amount, day, ref, at) VALUES (?, ?, ?, ?, ?, ?)', [
    userId, reason, -amount, moscowDay(), ref ?? null, Date.now()
  ]);
  await notify(userId, -amount, reason);
  return true;
}

export async function countToday(userId: string, reason: StarReason) {
  return (await get<{ n: number }>('SELECT COUNT(*) AS n FROM star_events WHERE user_id = ? AND day = ? AND reason = ?', [
    userId, moscowDay(), reason
  ]))!.n;
}

export async function ownedIds(userId: string) {
  return (await all<{ sticker_id: string }>('SELECT sticker_id FROM owned_stickers WHERE user_id = ? ORDER BY at', [userId])).map((r) => r.sticker_id);
}

/** Есть ли у человека предмет маркета (стикер или хвост); бесплатные есть у всех */
export async function owns(userId: string, stickerId: string) {
  if (!itemInfo(stickerId)) return false;
  if (isStarter(stickerId)) return true;
  return !!(await get('SELECT 1 AS x FROM owned_stickers WHERE user_id = ? AND sticker_id = ?', [userId, stickerId]));
}

/** Покупка: сначала занимаем стикер (защита от двойной покупки), потом списываем звёзды */
export function buy(userId: string, stickerId: string): Promise<'ok' | 'missing' | 'owned' | 'poor' | 'archived'> {
  // Все покупки одного человека идут по очереди: пачка одновременных запросов не обгонит друг друга
  return withKeyLock(`user:${userId}`, () => buyLocked(userId, stickerId));
}

async function buyLocked(userId: string, stickerId: string): Promise<'ok' | 'missing' | 'owned' | 'poor' | 'archived'> {
  const info = itemInfo(stickerId);
  if (!info) return 'missing';
  if (info.price === 0) return 'owned';
  if (!isAmount(info.price)) return 'missing';
  if (info.archive) return 'archived';
  try {
    await run('INSERT INTO owned_stickers (user_id, sticker_id, at) VALUES (?, ?, ?)', [userId, stickerId, Date.now()]);
  } catch (err) {
    if (isUniqueViolation(err)) return 'owned';
    throw err;
  }
  if (await spend(userId, info.price, 'buy', `buy:${stickerId}`)) return 'ok';
  await run('DELETE FROM owned_stickers WHERE user_id = ? AND sticker_id = ?', [userId, stickerId]);
  return 'poor';
}

// Проверка лимита и начисление должны идти по очереди для одного человека,
// иначе пачка бампов подряд проскочит лимит, пока первые ещё не записаны
const queues = new Map<string, Promise<unknown>>();
function serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const next = (queues.get(key) ?? Promise.resolve()).then(fn, fn);
  const tail = next.catch(() => undefined);
  queues.set(key, tail);
  void tail.then(() => queues.get(key) === tail && queues.delete(key));
  return next;
}

/** Бонус за сообщение: первое сообщение каждому другу за день, не больше 5 в день */
export function rewardMessage(userId: string, friendId: string) {
  return serial(`message:${userId}`, async () => {
    if ((await countToday(userId, 'message')) >= LIMITS.messagesPerDay) return 0;
    return grant(userId, 'message', LIMITS.message, `msg:${friendId}:${moscowDay()}`);
  });
}

export function rewardBump(userId: string) {
  return serial(`bump:${userId}`, async () => {
    if ((await countToday(userId, 'bump')) >= LIMITS.bumpsPerDay) return 0;
    return grant(userId, 'bump', LIMITS.bump);
  });
}

/** Бонус не должен ломать основное действие: сообщение или дружба уже состоялись */
export async function bonus(fn: () => Promise<number>) {
  try {
    return await fn();
  } catch (err) {
    console.warn('stars: бонус не начислен:', (err as Error).message);
    return 0;
  }
}

export async function deleteStars(userId: string) {
  await run('DELETE FROM owned_stickers WHERE user_id = ?', [userId]);
  await run('DELETE FROM star_events WHERE user_id = ?', [userId]);
}
