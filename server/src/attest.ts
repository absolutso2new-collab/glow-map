// Что телефон рассказал о своей сборке: отпечаток подписи APK и признаки взлома/подмены GPS.
// Приходит в заголовках X-Glow-Sig / X-Glow-Env (HTTP) и в сообщении auth (WebSocket).
// Это сигнал, а не гарантия: пересобранный клиент может соврать. Жёсткой проверки подлинности без Play Integrity
// у приложения, которое ставят из APK, нет, поэтому сервер не банит, а только не принимает от такой сборки координаты.

export const ENV_ROOT = 1;
export const ENV_HOOK = 2;
export const ENV_FRIDA = 4;
export const ENV_EMULATOR = 8;
export const ENV_SPOOF_APP = 16;
/** Менеджер хуков установлен, но в процессе Glow не замечен: только сигнал, не блокировка */
export const ENV_HOOK_PKG = 32;
/** Биты, при которых координаты не принимаем: код приложения под перехватом */
const ENV_BLOCKING = ENV_HOOK | ENV_FRIDA;

const norm = (s: string) => s.replace(/[^0-9a-f]/gi, '').toLowerCase();
/** Допустимые SHA-256 сертификатов подписи (через запятую, с двоеточиями или без). Пусто — подпись только записываем */
const expected = new Set(
  (process.env.GLOW_APK_SHA256 || '')
    .split(',')
    .map(norm)
    .filter((s) => s.length === 64)
);

interface Seen {
  sig: string | null;
  env: number;
  at: number;
}
const seen = new Map<string, Seen>();
const MAX_SEEN = 50_000;

/** Принять сведения о сборке; мусор отбрасывается. Если пришёл только env (старый клиент без подписи), прежняя подпись остаётся */
export function noteAttest(userId: string, sig: unknown, env: unknown) {
  const s = typeof sig === 'string' && /^[0-9a-f]{64}$/i.test(sig.trim()) ? sig.trim().toLowerCase() : null;
  const e = Number(env);
  const flags = Number.isInteger(e) && e >= 0 && e <= 255 ? e : 0;
  if (s === null && env == null) return;
  if (seen.size > MAX_SEEN) seen.clear();
  const prev = seen.get(userId);
  seen.set(userId, { sig: s ?? prev?.sig ?? null, env: flags, at: Date.now() });
}

export function attestOf(userId: string) {
  return seen.get(userId) ?? null;
}

export function forgetAttest(userId: string) {
  seen.delete(userId);
}

/** Сборка точно не наша или под перехватом: подпись не из списка (если список задан) либо найден хук/Frida */
export function isTampered(userId: string) {
  const a = seen.get(userId);
  if (!a) return false;
  if (a.env & ENV_BLOCKING) return true;
  return expected.size > 0 && a.sig !== null && !expected.has(a.sig);
}
