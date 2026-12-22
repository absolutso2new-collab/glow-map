import Fastify, { FastifyReply, FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import { noteAttest } from './attest.js';
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'crypto';
import { promisify } from 'util';
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'fs';
import { basename, dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { all, closeDb, get, getMedia, insert, openDb, putMedia, run, usePg, DATA_DIR } from './db.js';
import {
  friendIds, friendView, invalidateFriends, invalidateGhost, isGhostCached, locationOf, messageView, MessageRow, pair, publicUser, PublicRow, Relation, relation,
  selfUser, userById, UserRow
} from './model.js';
import {
  acceptSocket, checkChatStickerSpam, closeAll, closeSessions, flushAllLocations, forgetUser, isActive, isOnline, noteWatchPost, sendTo, sendToFriends, updateLocation,
  watchLeaseSec, watchedByFriends
} from './realtime.js';
import { dropToken, dropUserTokens, pushTo, saveToken } from './push.js';
import { availableSymbols, lookView, rollLook } from './nft.js';
import { placeAt } from './place.js';
import { CATALOG, GIFTS, giftInfo, stickerInfo, TAILS, tailInfo } from './catalog.js';
import { bonus, buy, countToday, deleteStars, grant, isAmount, LIMITS, moscowDay, ownedIds, owns, rewardMessage, spend } from './stars.js';
import { LockTimeoutError, withKeyLock, withKeysLock } from './locks.js';
import { registerHoneypot } from './honeypot.js';
import {
  blocked, clientIp, ipHash, isLocalPeer, MEDIA_HEADERS, MEDIA_TYPES, PAGE_CSP, Rule, RULES, safeMediaType, take, takeUploadQuota
} from './security.js';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const MEDIA_DIR = join(DATA_DIR, 'media');
const WEB_DIR = process.env.WEB_DIR || join(here, '../../client/dist');

await openDb();
if (!usePg && !existsSync(MEDIA_DIR)) mkdirSync(MEDIA_DIR, { recursive: true });

const app = Fastify({ logger: { level: 'warn' }, bodyLimit: 12 * 1024 * 1024 });

// Хуки — до статики и маршрутов, чтобы действовали на всё.
// Все запросы к API с одного IP (свой компьютер — без лимита: тесты и локальный сервер)
app.addHook('onRequest', async (req) => {
  if (!req.url.startsWith('/api/') || req.url === '/api/health') return;
  const ip = clientIp(req);
  if (!isLocalPeer(req)) limit(RULES.ip, `ip:${ip}`);
});

// Заголовки безопасности: браузер не угадывает типы файлов, страницу нельзя встроить в чужой сайт,
// а загруженный файл не может выполнить скрипт (даже если когда-то загрузили SVG)
app.addHook('onSend', async (req, reply, payload) => {
  reply.header('X-Content-Type-Options', 'nosniff');
  reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (req.url.startsWith('/media/')) {
    for (const [k, v] of Object.entries(MEDIA_HEADERS)) reply.header(k, v);
  } else if (String(reply.getHeader('content-type') || '').startsWith('text/html')) {
    reply.header('Content-Security-Policy', PAGE_CSP);
    reply.header('X-Frame-Options', 'DENY');
  }
  return payload;
});

await app.register(cors, { origin: true });
await app.register(websocket, { options: { maxPayload: 64 * 1024 } });
if (!usePg) {
  await app.register(fastifyStatic, { root: MEDIA_DIR, prefix: '/media/', maxAge: '30d', immutable: true });
}
const hasWeb = existsSync(join(WEB_DIR, 'index.html'));
if (hasWeb) {
  await app.register(fastifyStatic, {
    root: WEB_DIR,
    prefix: '/',
    decorateReply: usePg,
    wildcard: false,
    // Файлы бандла лежат под хешем в имени — навсегда в кэш браузера (без запроса «не изменилось ли?» при каждом открытии сайта).
    // Картинки и звуки без хеша живут час: новые паки в маркете подхватываются, а тысячи условных запросов при открытии маркета уходят
    setHeaders(res, filePath) {
      const p = filePath.replace(/\\/g, '/');
      if (p.includes('/assets/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      else if (!p.endsWith('.html') && !p.endsWith('manifest.json')) res.setHeader('Cache-Control', 'public, max-age=3600');
    }
  });
}

// ---------- помощники ----------

class HttpError extends Error {
  constructor(public code: number, message: string, public retryMs = 0) {
    super(message);
  }
}
const fail = (code: number, message: string): never => {
  throw new HttpError(code, message);
};

/** Лимит частоты: сверх него — 429 с подсказкой, через сколько можно снова */
function limit(rule: Rule, key: string, message = 'Слишком часто — подожди немного') {
  const wait = take(rule, key);
  if (wait) throw new HttpError(429, message, wait);
}

app.setErrorHandler((err: any, _req, reply: FastifyReply) => {
  if (err instanceof HttpError) {
    if (err.code === 429 && err.retryMs) reply.header('Retry-After', Math.ceil(err.retryMs / 1000));
    return reply.code(err.code).send({ error: err.message });
  }
  if (err instanceof LockTimeoutError) return reply.code(503).header('Retry-After', 2).send({ error: 'Сервер занят, попробуй ещё раз' });
  if ((err as any).statusCode === 413) return reply.code(413).send({ error: 'Файл слишком большой' });
  console.error(err);
  reply.code(500).send({ error: 'Ошибка сервера' });
});

// scrypt в пуле потоков libuv, а не в главном: волна попыток входа больше не замораживает сокеты и карту у всех
const scryptAsync = promisify(scrypt) as (password: string, salt: string, len: number) => Promise<Buffer>;
async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await scryptAsync(password, salt, 32)).toString('hex')}`;
}
async function checkPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(':');
  const a = Buffer.from(hash || '', 'hex');
  const b = await scryptAsync(password, salt || '', 32);
  return a.length === b.length && timingSafeEqual(a, b);
}
/** Для несуществующего ника считаем scrypt впустую: по времени ответа нельзя понять, есть ли такой аккаунт */
const DUMMY_HASH = `${'0'.repeat(32)}:${'0'.repeat(64)}`;
// Сессия живёт 90 дней с последнего использования: кто заходит хотя бы раз в 2–3 месяца, не вылетает
const DAY = 24 * 3600 * 1000;
const SESSION_TTL = Number(process.env.SESSION_DAYS || 90) * DAY;
const SESSION_EXTEND = 10 * DAY;

async function createSession(userId: string) {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  await run('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', [token, userId, now, now + SESSION_TTL]);
  return token;
}
async function userByToken(token: string | undefined | null) {
  if (!token || token.length > 200) return undefined;
  // Сессия и пользователь одним запросом: каждый запрос к API начинается с проверки токена, лишний поход в базу (Neon — десятки мс) ни к чему
  const row = await get<UserRow & { s_expires: number | null }>(
    'SELECT u.*, s.expires_at AS s_expires FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?',
    [token]
  );
  if (!row) return undefined;
  const { s_expires: expiresAt, ...user } = row;
  const now = Date.now();
  if (expiresAt != null && expiresAt < now) {
    await run('DELETE FROM sessions WHERE token = ?', [token]);
    return undefined;
  }
  // Сессии до 3.13 без срока получают его сейчас (без разлогина); живые — продлеваются, но пишем в базу редко
  if (expiresAt == null || expiresAt - now < SESSION_TTL - SESSION_EXTEND) {
    await run('UPDATE sessions SET expires_at = ? WHERE token = ?', [now + SESSION_TTL, token]);
  }
  return user as UserRow;
}
// Просроченные сессии убираем раз в час
setInterval(() => {
  run('DELETE FROM sessions WHERE expires_at IS NOT NULL AND expires_at < ?', [Date.now()]).catch((err) => console.error('sessions:', err));
}, 3600 * 1000).unref();
async function auth(req: FastifyRequest): Promise<UserRow> {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : undefined;
  return (await userByToken(token)) ?? fail(401, 'Нужно войти заново');
}
function body<T>(req: FastifyRequest) {
  return (req.body || {}) as Partial<T>;
}
function str(v: unknown, max: number) {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}
function bearer(req: FastifyRequest) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : '';
}

// Текст для push: что человек увидит на экране блокировки
function pushPreview(kind: string, content: string) {
  if (kind === 'photo') return '📷 Фото';
  if (kind === 'voice') return '🎤 Голосовое сообщение';
  if (kind === 'sticker') return `${stickerInfo(content)?.name ?? 'Стикер'} (стикер)`;
  return content.length > 140 ? `${content.slice(0, 137)}…` : content;
}

const USERNAME_RE = /^[a-z0-9_.]{3,20}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const PALETTE = ['#FF3E9A', '#6C4BFF', '#22D69B', '#FF8A1F', '#1FA8FF', '#FFC21F'];
const REG_PER_IP = Number(process.env.REG_PER_IP || 5);
// Дарить звёзды можно с аккаунта не младше 3 дней, который присылал точки хотя бы в 2 разных дня
const GIFT_MIN_AGE_DAYS = Number(process.env.GIFT_MIN_AGE_DAYS ?? 3);
const GIFT_MIN_LOC_DAYS = Number(process.env.GIFT_MIN_LOC_DAYS ?? 2);

/**
 * Загрузка фото или голосового. Пускаем только картинки и звук из списка — и только если содержимое файла
 * действительно такое (по первым байтам): SVG, HTML и прочее под видом картинки не пройдут
 */
async function saveMedia(dataUrl: string, kind: 'image' | 'audio', userId: string) {
  limit(RULES.upload, `upload:${userId}`, 'Слишком много файлов — попробуй позже');
  const m = /^data:([\w/+.-]+?)(;[^,]*)?;base64,(.+)$/s.exec(dataUrl);
  if (!m) fail(400, 'Неверный формат файла');
  const mime = m![1].toLowerCase();
  const type = mime.startsWith(`${kind}/`) && safeMediaType(mime) ? MEDIA_TYPES[mime] : undefined;
  if (!type) fail(400, 'Такой тип файла не поддерживается');
  const buf = Buffer.from(m![3], 'base64');
  if (buf.length > 8 * 1024 * 1024) fail(413, 'Файл слишком большой');
  if (buf.length < 12 || !type!.magic(buf)) fail(400, 'Файл повреждён или это не тот тип');
  if (!takeUploadQuota(userId, buf.length)) fail(429, 'На сегодня загружено слишком много — попробуй завтра');
  const ext = type!.ext;
  const name = `${randomUUID()}.${ext}`;
  if (usePg) await putMedia(name, mime, buf);
  else writeFileSync(join(MEDIA_DIR, name), buf);
  return `/media/${name}`;
}

async function deleteMedia(names: string[]) {
  const safe = names.map((n) => basename(n)).filter(Boolean);
  if (!safe.length) return;
  if (usePg) await run(`DELETE FROM media WHERE id IN (${safe.map(() => '?').join(', ')})`, safe);
  else for (const n of safe) {
    try {
      unlinkSync(join(MEDIA_DIR, n));
    } catch {
      /* файла уже нет */
    }
  }
}

/** Из meta сообщения берём только известные поля-числа (размер фото, длина голосового) — остальное отбрасываем */
function messageMeta(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const meta: Record<string, number> = {};
  for (const [k, max] of [['w', 20000], ['h', 20000], ['duration', 3600]] as const) {
    const v = Number((raw as Record<string, unknown>)[k]);
    if (Number.isFinite(v) && v >= 0 && v <= max) meta[k] = Math.round(v * 10) / 10;
  }
  return Object.keys(meta).length ? JSON.stringify(meta) : null;
}

async function requireFriend(me: string, other: string) {
  if ((await relation(me, other)) !== 'friend') fail(403, 'Это не твой друг');
}

// Без постоянного диска медиа лежат в Postgres; адреса те же: /media/<uuid>.<ext>
if (usePg) {
  app.get('/media/:file', async (req, reply) => {
    const { file } = req.params as { file: string };
    const media = await getMedia(file);
    if (!media) return reply.code(404).send({ error: 'Не найдено' });
    const size = media.bytes.length;
    // Файлы неизвестного типа (например, SVG до 3.13) не показываем в браузере — только скачать
    const safe = safeMediaType(media.mime);
    reply
      .type(safe ? media.mime : 'application/octet-stream')
      .header('Cache-Control', 'public, max-age=2592000, immutable')
      .header('Accept-Ranges', 'bytes');
    if (!safe) reply.header('Content-Disposition', 'attachment');
    // Range нужен плеерам голосовых (особенно на iOS)
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start > end) return reply.code(416).header('Content-Range', `bytes */${size}`).send();
      return reply.code(206).header('Content-Range', `bytes ${start}-${end}/${size}`).send(media.bytes.subarray(start, end + 1));
    }
    return reply.send(media.bytes);
  });
}

// ---------- служебное ----------

app.get('/api/health', async () => ({ ok: true, app: 'glow', version: 3 }));

// ---------- аккаунт ----------

app.post('/api/auth/register', async (req) => {
  const b = body<{ username: string; name: string; password: string }>(req);
  const username = str(b.username, 40).toLowerCase().replace(/^@/, '');
  const name = str(b.name, 40);
  const password = typeof b.password === 'string' ? b.password : '';
  if (!USERNAME_RE.test(username)) fail(400, 'Ник: 3–20 символов, латиница, цифры, _ и .');
  if (!name) fail(400, 'Укажи имя');
  if (password.length < 6) fail(400, 'Пароль минимум 6 символов');
  if (password.length > 200) fail(400, 'Пароль слишком длинный');

  // Не больше REG_PER_IP аккаунтов с одного IP за сутки (и не больше 3 подряд за 10 минут)
  const ip = clientIp(req);
  const ipKey = ipHash(ip);
  if (!isLocalPeer(req)) {
    limit(RULES.registerIp, `reg:${ip}`, 'Слишком много регистраций — попробуй позже');
    const n = (await get<{ n: number }>('SELECT COUNT(*) AS n FROM users WHERE reg_ip = ? AND created_at > ?', [ipKey, Date.now() - DAY]))?.n ?? 0;
    if (Number(n) >= REG_PER_IP) fail(429, 'С этой сети сегодня уже создано много аккаунтов — попробуй завтра');
  }
  if (await get('SELECT id FROM users WHERE username = ?', [username])) fail(409, 'Этот ник уже занят');

  const id = randomUUID();
  const now = Date.now();
  const color = PALETTE[Math.floor(Math.random() * PALETTE.length)];
  await run(
    'INSERT INTO users (id, username, name, pass_hash, color, created_at, last_seen, reg_ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [id, username, name, await hashPassword(password), color, now, now, ipKey]
  );
  await bonus(() => grant(id, 'signup', LIMITS.signup, 'signup'));
  const token = await createSession(id);
  return { token, user: selfUser((await userById(id))!) };
});

app.post('/api/auth/login', async (req) => {
  const b = body<{ username: string; password: string }>(req);
  const username = str(b.username, 40).toLowerCase().replace(/^@/, '');
  const ip = clientIp(req);
  if (!isLocalPeer(req)) limit(RULES.loginIp, `login:${ip}`, 'Слишком много попыток входа — подожди 15 минут');
  // Подбор пароля: 10 неудач за 15 минут с одного IP или 50 со всех сразу — вход в этот аккаунт ненадолго закрыт.
  // Чужие неудачи с другого IP не запирают хозяина сразу: для этого нужно 50 попыток
  const failIp = `fail:${username}:${ip}`;
  const failAll = `failall:${username}`;
  if (blocked(RULES.loginFail, failIp) || blocked(RULES.loginFailAll, failAll)) fail(429, 'Слишком много неверных паролей — подожди 15 минут');
  const user = await get<UserRow>('SELECT * FROM users WHERE username = ?', [username]);
  const password = String(b.password || '').slice(0, 200);
  const passOk = await checkPassword(password, user?.pass_hash ?? DUMMY_HASH);
  if (!user || !passOk) {
    take(RULES.loginFail, failIp);
    take(RULES.loginFailAll, failAll);
    fail(401, 'Неверный ник или пароль');
  }
  return { token: await createSession(user!.id), user: selfUser(user!) };
});

app.post('/api/auth/logout', async (req) => {
  const token = bearer(req);
  const s = token ? await get<{ user_id: string }>('SELECT user_id FROM sessions WHERE token = ?', [token]) : undefined;
  tokenCache.delete(token);
  await run('DELETE FROM sessions WHERE token = ?', [token]);
  if (s) closeSessions(s.user_id, token);
  return { ok: true };
});

// «Выйти на всех устройствах»: все сессии, сокеты и push-токены аккаунта (включая это устройство)
app.post('/api/auth/logout-all', async (req) => {
  const me = await auth(req);
  await run('DELETE FROM sessions WHERE user_id = ?', [me.id]);
  for (const [k, c] of tokenCache) if (c.user.id === me.id) tokenCache.delete(k);
  await dropUserTokens(me.id);
  closeSessions(me.id);
  return { ok: true };
});

app.get('/api/me', async (req) => {
  const me = await auth(req);
  const h = req.headers;
  noteAttest(me.id, typeof h['x-glow-sig'] === 'string' ? h['x-glow-sig'] : undefined, typeof h['x-glow-env'] === 'string' ? h['x-glow-env'] : undefined);
  return { user: selfUser(me) };
});

// Телефон сообщает свой токен Firebase, чтобы получать push, когда приложение закрыто
app.post('/api/push/register', async (req) => {
  const me = await auth(req);
  limit(RULES.pushRegister, `push:${me.id}`);
  const token = str(body<{ token: string }>(req).token, 400);
  if (token.length < 20) fail(400, 'Плохой токен');
  await saveToken(me.id, token);
  return { ok: true };
});

app.post('/api/push/unregister', async (req) => {
  const me = await auth(req);
  await dropToken(me.id, str(body<{ token: string }>(req).token, 400));
  return { ok: true };
});

// Фоновая служба телефона: точка и заряд, пока приложение свёрнуто (и ответ на «тихий» push).
// Токен кэшируем на минуту: служба стучится часто, а будить ради этого базу незачем
const tokenCache = new Map<string, { user: UserRow; at: number }>();
async function authCached(req: FastifyRequest) {
  const token = bearer(req);
  const c = tokenCache.get(token);
  if (c && Date.now() - c.at < 60_000) return c.user;
  const user = await auth(req);
  if (tokenCache.size > 2000) tokenCache.clear();
  tokenCache.set(token, { user, at: Date.now() });
  return user;
}

app.post('/api/location', async (req) => {
  const me = await authCached(req);
  // Служба шлёт точку не чаще раза в пару секунд; чаще — значит, что-то не так
  limit(RULES.location, `loc:${me.id}`);
  // Телефон сообщает отпечаток подписи APK и признаки подмены GPS (X-Glow-Sig / X-Glow-Env)
  const h = req.headers;
  noteAttest(me.id, typeof h['x-glow-sig'] === 'string' ? h['x-glow-sig'] : undefined, typeof h['x-glow-env'] === 'string' ? h['x-glow-env'] : undefined);
  await updateLocation(me.id, body<Record<string, unknown>>(req), undefined, locationOf(me));
  // Аренда наблюдения: телефон в фоне держит точный GPS не дольше watchLeaseSec с момента этого ответа.
  // Нет наблюдателей — 0, и служба немедленно гасит GPS и уходит в пассивный режим.
  const watched = await watchedByFriends(me.id);
  if (watched) noteWatchPost(me.id);
  return { ok: true, watched, watchLeaseSec: watched ? watchLeaseSec() : 0 };
});

// Город и погода в центре карты (заголовок слева сверху)
app.get('/api/place', async (req) => {
  const me = await authCached(req);
  limit(RULES.place, `place:${me.id}`);
  const q = req.query as Record<string, string | undefined>;
  const lat = Number(q.lat), lng = Number(q.lng), zoom = Number(q.zoom ?? 12);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || !Number.isFinite(zoom)) fail(400, 'Плохие координаты');
  // Чего нет в кэше, идёт во внешние сервисы — один человек может так спросить не больше 15 мест в минуту
  return placeAt(lat, lng, zoom, () => take(RULES.placeMiss, `miss:${me.id}`) === 0);
});

app.patch('/api/me', async (req) => {
  const me = await auth(req);
  limit(RULES.profile, `profile:${me.id}`);
  const b = body<{ name: string; bio: string; color: string; ghost: boolean; avatar: string | null; theme: unknown; tail: unknown }>(req);
  if (b.name !== undefined) {
    const name = str(b.name, 40);
    if (!name) fail(400, 'Имя не может быть пустым');
    await run('UPDATE users SET name = ? WHERE id = ?', [name, me.id]);
  }
  if (b.bio !== undefined) await run('UPDATE users SET bio = ? WHERE id = ?', [str(b.bio, 120), me.id]);
  if (b.color !== undefined) {
    if (!COLOR_RE.test(String(b.color))) fail(400, 'Неверный цвет');
    await run('UPDATE users SET color = ? WHERE id = ?', [b.color!, me.id]);
  }
  if (b.theme !== undefined) {
    const theme = b.theme;
    if (theme !== null && !(Array.isArray(theme) && theme.length === 3 && theme.every((c) => COLOR_RE.test(String(c))))) {
      fail(400, 'Нужно три цвета');
    }
    await run('UPDATE users SET theme = ? WHERE id = ?', [theme ? JSON.stringify((theme as string[]).map((c) => c.toLowerCase())) : null, me.id]);
  }
  if (b.tail !== undefined) {
    const tail = b.tail === null ? null : String(b.tail);
    if (tail !== null) {
      if (!tailInfo(tail)) fail(400, 'Такого хвоста нет');
      if (!(await owns(me.id, tail))) fail(403, 'Этот хвост ещё не куплен');
    }
    await run('UPDATE users SET tail = ? WHERE id = ?', [tail, me.id]);
  }
  const ghostChanged = b.ghost !== undefined && !!b.ghost !== !!me.ghost;
  if (b.ghost !== undefined) {
    await run('UPDATE users SET ghost = ? WHERE id = ?', [b.ghost ? 1 : 0, me.id]);
    invalidateGhost(me.id);
  }
  if (b.avatar !== undefined) {
    const avatar = b.avatar ? (typeof b.avatar === 'string' && b.avatar.startsWith('data:') ? await saveMedia(b.avatar, 'image', me.id) : me.avatar) : null;
    // Прежняя аватарка остаётся в истории (у тех, кто поставил её до истории, запись заводится сейчас)
    await ensureAvatarRow(me.id, me.avatar);
    await run('UPDATE users SET avatar = ? WHERE id = ?', [avatar, me.id]);
    if (avatar && avatar !== me.avatar) {
      await ensureAvatarRow(me.id, avatar);
      await trimAvatars(me.id, avatar);
    }
    await markPrimaryAvatar(me.id, avatar);
  }
  const updated = (await userById(me.id))!;
  // Друзья получают свежий профиль (и пропадание с карты в режиме призрака)
  await sendToFriends(me.id, { t: 'friend:update', friend: friendView(updated, isOnline(me.id)) });
  // Призрак прячет и места (дом, работа…) — пусть друзья перечитают их
  if (ghostChanged) await sendToFriends(me.id, { t: 'places', userId: me.id });
  sendTo(me.id, { t: 'me', user: selfUser(updated) });
  return { user: selfUser(updated) };
});

// Удаление аккаунта: профиль, сессии, дружбы и переписка (нужен пароль)
app.delete('/api/me', async (req) => {
  const me = await auth(req);
  const password = String(body<{ password: string }>(req).password || '');
  if (!(await checkPassword(password, me.pass_hash))) fail(403, 'Неверный пароль');
  for (const [k, c] of tokenCache) if (c.user.id === me.id) tokenCache.delete(k);
  const friends = await friendIds(me.id);
  const msgs = await all<{ body: string }>(
    `SELECT body FROM messages WHERE (from_id = ? OR to_id = ?) AND kind IN ('photo', 'voice')`,
    [me.id, me.id]
  );
  await run('DELETE FROM messages WHERE from_id = ? OR to_id = ?', [me.id, me.id]);
  await run('DELETE FROM friendships WHERE a = ? OR b = ?', [me.id, me.id]);
  await run('DELETE FROM sessions WHERE user_id = ?', [me.id]);
  await dropUserTokens(me.id);
  await deleteStars(me.id);
  await run('DELETE FROM gifts WHERE from_id = ? OR to_id = ?', [me.id, me.id]);
  await run('DELETE FROM places WHERE user_id = ?', [me.id]);
  const posts = await all<{ image: string }>('SELECT image FROM posts WHERE user_id = ?', [me.id]);
  await run('DELETE FROM posts WHERE user_id = ?', [me.id]);
  const oldAvatars = await all<{ url: string }>('SELECT url FROM user_avatars WHERE user_id = ?', [me.id]);
  await run('DELETE FROM user_avatars WHERE user_id = ?', [me.id]);
  await run('DELETE FROM users WHERE id = ?', [me.id]);
  const files = [...msgs.map((m) => m.body), ...posts.map((p) => p.image), ...oldAvatars.map((a) => a.url), me.avatar].filter((p): p is string => !!p && p.startsWith('/media/'));
  await deleteMedia(files.map((p) => p.slice('/media/'.length)));
  invalidateFriends(me.id, ...friends);
  invalidateGhost(me.id);
  forgetUser(me.id);
  for (const id of friends) sendTo(id, { t: 'friend:removed', userId: me.id });
  sendTo(me.id, { t: 'account:deleted' });
  return { ok: true };
});

// ---------- люди и друзья ----------

app.get('/api/users/search', async (req) => {
  const me = await auth(req);
  limit(RULES.search, `search:${me.id}`);
  const q = str((req.query as any).q, 40).toLowerCase().replace(/^@/, '');
  if (q.length < 1) return { users: [] };
  // lower() в SQLite не понимает кириллицу, поэтому фильтруем в JS
  const score = (u: PublicRow) => (u.username === q ? 0 : u.username.startsWith(q) ? 1 : 2);
  // Только поля профиля, без хешей паролей и координат всех людей; и все связи с найденными — одним запросом, а не по запросу на человека
  const [people, links] = await Promise.all([
    all<PublicRow>('SELECT id, username, name, avatar, color, bio, theme, tail, created_at FROM users WHERE id != ?', [me.id]),
    all<{ a: string; b: string; status: string; requester: string }>('SELECT a, b, status, requester FROM friendships WHERE a = ? OR b = ?', [me.id, me.id])
  ]);
  const rows = people
    .filter((u) => u.username.includes(q) || u.name.toLowerCase().includes(q))
    .sort((x, y) => score(x) - score(y) || x.username.localeCompare(y.username))
    .slice(0, 20);
  const relBy = new Map<string, Relation>(
    links.map((l) => [l.a === me.id ? l.b : l.a, l.status === 'accepted' ? 'friend' : l.requester === me.id ? 'outgoing' : 'incoming'])
  );
  const users = rows.map((u) => ({ ...publicUser(u), relation: relBy.get(u.id) ?? ('none' as Relation) }));
  return { users };
});

app.get('/api/friends', async (req) => {
  const me = await auth(req);
  // Дружбы вместе с профилями одним запросом: раньше на каждого друга уходил отдельный запрос подряд, и список грузился десятки запросов
  const rows = await all<UserRow & { f_status: string; f_requester: string; f_at: number }>(
    `SELECT u.*, f.status AS f_status, f.requester AS f_requester, f.created_at AS f_at
     FROM friendships f JOIN users u ON u.id = CASE WHEN f.a = ? THEN f.b ELSE f.a END
     WHERE f.a = ? OR f.b = ?`,
    [me.id, me.id, me.id]
  );
  const friends = [], incoming = [], outgoing = [];
  for (const { f_status, f_requester, f_at, ...u } of rows) {
    if (f_status === 'accepted') friends.push(friendView(u as UserRow, isOnline(u.id)));
    else if (f_requester === me.id) outgoing.push({ ...publicUser(u as UserRow), at: f_at });
    else incoming.push({ ...publicUser(u as UserRow), at: f_at });
  }
  return { friends, incoming, outgoing };
});

app.post('/api/friends/:id/request', async (req) => {
  const me = await auth(req);
  const { id } = req.params as { id: string };
  const other = (await userById(id)) ?? fail(404, 'Пользователь не найден');
  const rel = await relation(me.id, other.id);
  if (rel === 'self') fail(400, 'Нельзя добавить себя');
  if (rel === 'friend') return { relation: 'friend' };
  if (rel === 'incoming') return acceptFriend(me, other);
  if (rel === 'none') {
    limit(RULES.friendRequest, `friendreq:${me.id}`, 'Слишком много заявок — попробуй позже');
    const [a, b] = pair(me.id, other.id);
    await run('INSERT INTO friendships (a, b, status, requester, created_at) VALUES (?, ?, ?, ?, ?)', [a, b, 'pending', me.id, Date.now()]);
    sendTo(other.id, { t: 'friend:request', user: { ...publicUser(me), at: Date.now() } });
    // «Заявка → отмена → заявка» по кругу не должна засыпать человека push-уведомлениями: одно на пару за 12 часов
    if (!isActive(other.id) && take(RULES.friendPush, `fpush:${me.id}:${other.id}`) === 0) {
      void pushTo(other.id, { type: 'friend', friendId: me.id, title: me.name, body: 'хочет дружить с тобой в Glow' });
    }
    sendTo(me.id, { t: 'friends:changed' });
  }
  return { relation: 'outgoing' };
});

async function acceptFriend(me: UserRow, other: UserRow) {
  const [a, b] = pair(me.id, other.id);
  await run(`UPDATE friendships SET status = 'accepted', created_at = ? WHERE a = ? AND b = ?`, [Date.now(), a, b]);
  invalidateFriends(me.id, other.id);
  for (const id of [a, b]) await bonus(() => grant(id, 'friend', LIMITS.friend, `friend:${a}:${b}`));
  sendTo(other.id, { t: 'friend:accepted', friend: friendView(me, isOnline(me.id)) });
  if (!isActive(other.id)) void pushTo(other.id, { type: 'friend', friendId: me.id, title: me.name, body: 'теперь твой друг в Glow' });
  sendTo(me.id, { t: 'friends:changed' });
  return { relation: 'friend', friend: friendView(other, isOnline(other.id)) };
}

app.post('/api/friends/:id/accept', async (req) => {
  const me = await auth(req);
  const { id } = req.params as { id: string };
  const other = (await userById(id)) ?? fail(404, 'Пользователь не найден');
  if ((await relation(me.id, other.id)) !== 'incoming') fail(400, 'Заявки нет');
  return acceptFriend(me, other);
});

// Отклонить заявку, отменить свою или удалить из друзей — одно действие
app.delete('/api/friends/:id', async (req) => {
  const me = await auth(req);
  const { id } = req.params as { id: string };
  const [a, b] = pair(me.id, id);
  await run('DELETE FROM friendships WHERE a = ? AND b = ?', [a, b]);
  invalidateFriends(me.id, id);
  sendTo(id, { t: 'friend:removed', userId: me.id });
  sendTo(me.id, { t: 'friends:changed' });
  return { relation: 'none' };
});

// ---------- чаты ----------

app.get('/api/chats', async (req) => {
  const me = await auth(req);
  const ids = await friendIds(me.id);
  if (!ids.length) return { chats: [] };
  // Последнее сообщение каждой переписки и счётчики непрочитанного — двумя запросами на всех друзей сразу, а не по два на каждого
  const [lastRows, unreadRows] = await Promise.all([
    all<MessageRow>(
      `SELECT * FROM messages WHERE id IN (
         SELECT MAX(id) FROM messages WHERE from_id = ? OR to_id = ?
         GROUP BY CASE WHEN from_id = ? THEN to_id ELSE from_id END
       )`,
      [me.id, me.id, me.id]
    ),
    all<{ from_id: string; n: number }>('SELECT from_id, COUNT(*) AS n FROM messages WHERE to_id = ? AND read_at IS NULL GROUP BY from_id', [me.id])
  ]);
  const lastBy = new Map(lastRows.map((m) => [m.from_id === me.id ? m.to_id : m.from_id, m]));
  const unreadBy = new Map(unreadRows.map((r) => [r.from_id, Number(r.n)]));
  const chats = ids.map((fid) => {
    const last = lastBy.get(fid);
    return { friendId: fid, last: last ? messageView(last) : null, unread: unreadBy.get(fid) ?? 0 };
  });
  return { chats };
});

app.get('/api/chats/:id/messages', async (req) => {
  const me = await auth(req);
  const { id } = req.params as { id: string };
  await requireFriend(me.id, id);
  const q = req.query as { before?: string; limit?: string };
  const before = Math.floor(Number(q.before)) || Number.MAX_SAFE_INTEGER;
  const limit = Math.max(1, Math.min(100, Math.floor(Number(q.limit)) || 50));
  const rows = await all<MessageRow>(
    `SELECT * FROM messages WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)) AND id < ?
     ORDER BY id DESC LIMIT ?`,
    [me.id, id, id, me.id, before, limit]
  );
  return { messages: rows.reverse().map(messageView), hasMore: rows.length === limit };
});

app.post('/api/chats/:id/messages', async (req) => {
  const me = await auth(req);
  const { id } = req.params as { id: string };
  await requireFriend(me.id, id);
  limit(RULES.message, `msg:${me.id}`, 'Слишком много сообщений подряд — подожди немного');
  const b = body<{ kind: string; body: string; meta: Record<string, unknown> }>(req);
  const kind = String(b.kind || 'text');
  let content = '';
  if (kind === 'text') {
    content = str(b.body, 4000);
    if (!content) fail(400, 'Пустое сообщение');
  } else if (kind === 'sticker') {
    const spam = checkChatStickerSpam(me.id);
    if (!spam.ok) fail(429, `Полегче! Подожди ${spam.retryIn} сек перед отправкой новых стикеров`);
    content = str(b.body, 40);
    if (!stickerInfo(content) || !(await owns(me.id, content))) fail(403, 'Этот стикер ещё не куплен');
  } else if (kind === 'photo') {
    content = await saveMedia(String(b.body || ''), 'image', me.id);
  } else if (kind === 'voice') {
    content = await saveMedia(String(b.body || ''), 'audio', me.id);
  } else {
    fail(400, 'Неизвестный тип сообщения');
  }
  const meta = messageMeta(b.meta);
  const lastId = await insert(
    'INSERT INTO messages (from_id, to_id, kind, body, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [me.id, id, kind, content, meta, Date.now()]
  );
  const message = messageView((await get<MessageRow>('SELECT * FROM messages WHERE id = ?', [lastId]))!);
  sendTo(id, { t: 'msg', message });
  sendTo(me.id, { t: 'msg', message });
  if (!isActive(id)) void pushTo(id, { type: 'msg', friendId: me.id, title: me.name, body: pushPreview(kind, content) });
  await bonus(() => rewardMessage(me.id, id));
  return { message };
});

app.post('/api/chats/:id/read', async (req) => {
  const me = await auth(req);
  const { id } = req.params as { id: string };
  const now = Date.now();
  const { changes } = await run('UPDATE messages SET read_at = ? WHERE from_id = ? AND to_id = ? AND read_at IS NULL', [now, id, me.id]);
  if (changes > 0) {
    sendTo(id, { t: 'read', by: me.id, at: now });
    sendTo(me.id, { t: 'read:self', friendId: id });
  }
  return { ok: true };
});

async function ownMessage(req: FastifyRequest) {
  const me = await auth(req);
  const { mid } = req.params as { mid: string };
  const m = (await get<MessageRow>('SELECT * FROM messages WHERE id = ?', [Math.floor(Number(mid)) || 0])) ?? fail(404, 'Сообщение не найдено');
  if (m.from_id !== me.id && m.to_id !== me.id) fail(403, 'Нет доступа');
  return { me, m };
}

app.post('/api/messages/:mid/react', async (req) => {
  const { me, m } = await ownMessage(req);
  limit(RULES.react, `react:${me.id}`);
  const emoji = str(body<{ emoji: string }>(req).emoji, 16);
  const reactions = JSON.parse(m.reactions || '{}');
  if (!emoji || reactions[me.id] === emoji) delete reactions[me.id];
  else reactions[me.id] = emoji;
  await run('UPDATE messages SET reactions = ? WHERE id = ?', [JSON.stringify(reactions), m.id]);
  const message = messageView({ ...m, reactions: JSON.stringify(reactions) });
  sendTo(m.from_id, { t: 'msg:update', message });
  sendTo(m.to_id, { t: 'msg:update', message });
  return { message };
});

app.delete('/api/messages/:mid', async (req) => {
  const { me, m } = await ownMessage(req);
  if (m.from_id !== me.id) fail(403, 'Удалять можно только свои сообщения');
  await run('DELETE FROM messages WHERE id = ?', [m.id]);
  const payload = { t: 'msg:delete', id: m.id, from: m.from_id, to: m.to_id };
  sendTo(m.from_id, payload);
  sendTo(m.to_id, payload);
  return { ok: true };
});

// ---------- звёзды и маркет ----------

/** Каталог подарков с числом уже подаренных: у коллекционных тираж ограничен */
// Счётчик «сколько подарено» собирается обходом всей таблицы подарков, а маркет открывают все и часто:
// держим результат несколько секунд, а при каждом новом подарке сбрасываем (тираж виден сразу)
const SALES_TTL_MS = 10_000;
let salesCache: { at: number; sent: Map<string, number> } | null = null;
async function giftsWithSales() {
  if (!salesCache || Date.now() - salesCache.at > SALES_TTL_MS) {
    const rows = await all<{ gift_id: string; n: number }>('SELECT gift_id, COUNT(*) AS n FROM gifts GROUP BY gift_id');
    salesCache = { at: Date.now(), sent: new Map(rows.map((r) => [r.gift_id, Number(r.n)])) };
  }
  const sent = salesCache.sent;
  return GIFTS.map((g) => ({ ...g, sent: sent.get(g.id) ?? 0 }));
}

async function marketState(userId: string) {
  // Независимые запросы идут вместе: открытие маркета раньше ждало шесть запросов подряд
  const [u, owned, gifts, daily, messages, bumps] = await Promise.all([
    userById(userId),
    ownedIds(userId),
    giftsWithSales(),
    countToday(userId, 'daily'),
    countToday(userId, 'message'),
    countToday(userId, 'bump')
  ]);
  return {
    stars: u?.stars ?? 0,
    owned,
    catalog: CATALOG,
    // Хвосты отдельным полем: клиенты 3.0 о них не знают и не покажут их как стикеры
    tails: TAILS,
    tail: u?.tail ?? null,
    gifts,
    today: { daily: Number(daily) > 0, messages: Number(messages), bumps: Number(bumps) }
  };
}

app.get('/api/market', async (req) => marketState((await auth(req)).id));

app.post('/api/market/:id/buy', async (req) => {
  const me = await auth(req);
  const { id } = req.params as { id: string };
  const result = await buy(me.id, id);
  if (result === 'missing') fail(404, 'Такого стикера нет');
  if (result === 'owned') fail(409, 'Этот стикер уже твой');
  if (result === 'poor') fail(402, 'Не хватает звёзд');
  if (result === 'archived') fail(410, 'Этот стикер больше не продаётся');
  // После покупки клиенту нужны только баланс и список своего: каталог и подарки он уже знает
  const [fresh, owned] = await Promise.all([userById(me.id), ownedIds(me.id)]);
  return { stars: fresh?.stars ?? 0, owned };
});

app.post('/api/stars/daily', async (req) => {
  const me = await auth(req);
  // Кто зарегистрировался до звёзд, один раз получает тот же стартовый бонус (ref 'signup' не даст повторить)
  const granted = await withKeyLock(`user:${me.id}`, async () => {
    await bonus(() => grant(me.id, 'signup', LIMITS.signup, 'signup'));
    return grant(me.id, 'daily', LIMITS.daily, `daily:${moscowDay()}`);
  });
  return { granted, stars: (await userById(me.id))!.stars };
});

app.post('/api/stars/gift', async (req) => {
  const me = await auth(req);
  const b = body<{ to: string; amount: unknown }>(req);
  const amount = b.amount;
  if (!isAmount(amount) || amount > LIMITS.giftMax) {
    fail(400, `Можно подарить от 1 до ${LIMITS.giftMax} звёзд`);
  }
  const to = String(b.to || '');
  if (to === me.id) fail(400, 'Себе подарить нельзя');
  await requireFriend(me.id, to);
  limit(RULES.gift, `gift:${me.id}`);
  // Против ферм аккаунтов: дарить звёзды может только «живой» аккаунт не младше 3 дней
  if (Date.now() - me.created_at < GIFT_MIN_AGE_DAYS * DAY) fail(403, `Дарить звёзды можно через ${GIFT_MIN_AGE_DAYS} дня после регистрации`);
  if ((me.loc_days ?? 0) < GIFT_MIN_LOC_DAYS) fail(403, 'Дарить звёзды можно, когда ты уже пару дней пользуешься картой');
  // Отправитель и получатель блокируются вместе (ключи по алфавиту): перевод не смешается с другой тратой этих же людей
  return withKeysLock([`user:${me.id}`, `user:${to}`], async () => {
    if (!(await spend(me.id, amount as number, 'gift_out', undefined))) {
      const fresh = (await userById(me.id))!;
      if ((fresh.stars ?? 0) >= (amount as number)) fail(402, 'Звёзды за регистрацию и друзей подарить нельзя — только потратить');
      fail(402, 'Не хватает звёзд');
    }
    try {
      await grant(to, 'gift_in', amount as number, undefined, { from: me.id });
    } catch (err) {
      // Получателю не дошло — возвращаем звёзды отправителю
      await run('UPDATE users SET stars = stars + ? WHERE id = ?', [amount as number, me.id]);
      throw err;
    }
    return { stars: (await userById(me.id))!.stars };
  });
});

// ---------- подарки ----------

interface GiftRow {
  id: number;
  from_id: string;
  to_id: string;
  gift_id: string;
  comment: string;
  anonymous: number;
  created_at: number;
  backdrop?: string | null;
  symbol?: string | null;
}

const marks = (n: number) => Array(n).fill('?').join(', ');

/**
 * Подарки глазами viewer: анонимный отправитель виден только самому отправителю.
 * Отправители, номера экземпляров и тиражи берутся тремя запросами на весь список, а не тремя на каждый подарок
 * (у человека до 100 подарков — это были сотни запросов при открытии профиля)
 */
async function giftViews(rows: GiftRow[], viewer: string) {
  if (!rows.length) return [];
  const showSender = (g: GiftRow) => !(g.anonymous && viewer !== g.from_id);
  const senderIds = [...new Set(rows.filter(showSender).map((g) => g.from_id))];
  const giftIds = [...new Set(rows.map((g) => g.gift_id))];
  const [senders, supplies, serials] = await Promise.all([
    senderIds.length
      ? all<PublicRow>(`SELECT id, username, name, avatar, color, bio, theme, tail, created_at FROM users WHERE id IN (${marks(senderIds.length)})`, senderIds)
      : Promise.resolve([] as PublicRow[]),
    all<{ gift_id: string; n: number }>(`SELECT gift_id, COUNT(*) AS n FROM gifts WHERE gift_id IN (${marks(giftIds.length)}) GROUP BY gift_id`, giftIds),
    // Номер подарка среди всех таких же (по порядку подаривания) — как у коллекционных подарков
    all<{ id: number; n: number }>(
      `SELECT id, n FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY gift_id ORDER BY id) AS n FROM gifts WHERE gift_id IN (${marks(giftIds.length)})) t
       WHERE id IN (${marks(rows.length)})`,
      [...giftIds, ...rows.map((g) => g.id)]
    )
  ]);
  const senderBy = new Map(senders.map((u) => [u.id, u]));
  const supplyBy = new Map(supplies.map((r) => [r.gift_id, Number(r.n)]));
  const serialBy = new Map(serials.map((r) => [Number(r.id), Number(r.n)]));
  return rows.map((g) => {
    const sender = showSender(g) ? senderBy.get(g.from_id) : undefined;
    const serial = serialBy.get(g.id) ?? 1;
    return {
      serial,
      supply: supplyBy.get(g.gift_id) ?? serial,
      price: giftInfo(g.gift_id)?.price ?? 0,
      id: g.id,
      gift: g.gift_id,
      comment: g.comment,
      anonymous: !!g.anonymous,
      from: sender ? publicUser(sender) : null,
      to: g.to_id,
      createdAt: g.created_at,
      // Фон и узор, выпавшие при дарении (у старых подарков нет — клиент рисует их по-старому)
      look: lookView(g.backdrop ?? null, g.symbol ?? null)
    };
  });
}

async function giftView(g: GiftRow, viewer: string) {
  return (await giftViews([g], viewer))[0];
}

const isUniqueViolation = (err: any) => err?.code === '23505' || /UNIQUE constraint/i.test(String(err?.message));
// Для проверки гонки в тестах тираж можно временно уменьшить (только локально, через переменную окружения)
const TEST_GIFT_LIMIT = Number(process.env.TEST_GIFT_LIMIT || 0);
const giftLimit = (info: { limit?: number }) => (info.limit ? (TEST_GIFT_LIMIT > 0 ? Math.min(info.limit, TEST_GIFT_LIMIT) : info.limit) : 0);

/**
 * Занять экземпляр подарка с ограниченным тиражом. Номер (serial) уникален в базе: если двое
 * одновременно возьмут один и тот же номер, второй получит ошибку уникальности и попробует снова —
 * и увидит, что тираж кончился. Так тираж не превысить даже пачкой параллельных запросов
 */
async function claimLimitedGift(giftId: string, max: number, add: (serial: number) => Promise<number>) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const r = await get<{ n: number; top: number | null }>('SELECT COUNT(*) AS n, MAX(serial) AS top FROM gifts WHERE gift_id = ?', [giftId]);
    const n = Number(r?.n ?? 0);
    if (n >= max) fail(410, 'Этот подарок раскуплен');
    try {
      return await add(Math.max(n, Number(r?.top ?? 0)) + 1);
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
    }
  }
  return fail(409, 'Подарок сейчас дарят слишком многие — попробуй ещё раз');
}

app.post('/api/gifts', async (req) => {
  const me = await auth(req);
  const b = body<{ to: string; gift: string; comment: string; anonymous: boolean }>(req);
  const to = String(b.to || '');
  if (to === me.id) fail(400, 'Себе подарок не подарить');
  const info = giftInfo(String(b.gift || '')) ?? fail(404, 'Такого подарка нет');
  await requireFriend(me.id, to);
  limit(RULES.gift, `gift:${me.id}`);
  // Фон и узор выпадают случайно по редкости, как у коллекционных подарков
  const look = rollLook(availableSymbols(WEB_DIR));
  if (!isAmount(info!.price)) fail(404, 'Такого подарка нет');
  const row = {
    from_id: me.id, to_id: to, gift_id: info!.id, comment: str(b.comment, 120), anonymous: b.anonymous ? 1 : 0, created_at: Date.now(),
    backdrop: look.backdrop, symbol: look.symbol
  };
  const add = (serial: number | null) =>
    insert(
      'INSERT INTO gifts (from_id, to_id, gift_id, comment, anonymous, created_at, backdrop, symbol, serial) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [row.from_id, row.to_id, row.gift_id, row.comment, row.anonymous, row.created_at, row.backdrop, row.symbol, serial]
    );
  // Покупатель и коллекция подарка блокируются вместе (ключи по алфавиту): тираж и баланс меняются строго по очереди.
  // В базе остаются уникальный номер экземпляра и условие «stars >= цена» — они держат и при нескольких копиях сервера
  const id = await withKeysLock([`user:${me.id}`, `nft:${info!.id}`], async () => {
    let newId: number;
    if (giftLimit(info!)) {
      // Ограниченный тираж: сначала занимаем номер экземпляра, потом списываем звёзды (как покупка стикера)
      newId = await claimLimitedGift(info!.id, giftLimit(info!), add);
      if (!(await spend(me.id, info!.price, 'present', undefined))) {
        await run('DELETE FROM gifts WHERE id = ?', [newId]);
        fail(402, 'Не хватает звёзд');
      }
    } else {
      if (!(await spend(me.id, info!.price, 'present', undefined))) fail(402, 'Не хватает звёзд');
      newId = await add(null);
    }
    return newId;
  });
  const g = { id, ...row };
  salesCache = null;
  sendTo(to, { t: 'gift', gift: await giftView(g, to) });
  if (!isActive(to)) {
    void pushTo(to, {
      type: 'gift',
      friendId: row.anonymous ? undefined : me.id,
      title: row.anonymous ? 'Glow' : me.name,
      body: row.anonymous ? 'Тебе прислали подарок' : `подарил(а) тебе «${info!.name}»`
    });
  }
  return { stars: (await userById(me.id))!.stars, gift: await giftView(g, me.id) };
});

app.get('/api/users/:id/gifts', async (req) => {
  const me = await auth(req);
  const { id } = req.params as { id: string };
  if (id !== me.id) await requireFriend(me.id, id);
  const rows = await all<GiftRow>('SELECT * FROM gifts WHERE to_id = ? ORDER BY id DESC LIMIT 100', [id]);
  return { gifts: await giftViews(rows, me.id) };
});

// ---------- публикации в профиле: свои и друзей ----------

const MAX_POSTS = 60;
interface PostRow { id: number; user_id: string; image: string; caption: string; created_at: number }
const postView = (p: PostRow) => ({ id: p.id, image: p.image, caption: p.caption, createdAt: p.created_at });

app.get('/api/users/:id/posts', async (req) => {
  const me = await auth(req);
  const { id } = req.params as { id: string };
  if (id !== me.id) await requireFriend(me.id, id);
  const rows = await all<PostRow>('SELECT * FROM posts WHERE user_id = ? ORDER BY id DESC LIMIT ?', [id, MAX_POSTS]);
  return { posts: rows.map(postView) };
});

app.post('/api/posts', async (req) => {
  const me = await auth(req);
  const b = body<{ image: string; caption: string }>(req);
  const count = (await get<{ n: number }>('SELECT COUNT(*) AS n FROM posts WHERE user_id = ?', [me.id]))?.n ?? 0;
  if (Number(count) >= MAX_POSTS) fail(400, 'Публикаций уже много — удали старые');
  const image = await saveMedia(String(b.image || ''), 'image', me.id);
  const row = { user_id: me.id, image, caption: str(b.caption, 200), created_at: Date.now() };
  const id = await insert('INSERT INTO posts (user_id, image, caption, created_at) VALUES (?, ?, ?, ?)', [row.user_id, row.image, row.caption, row.created_at]);
  for (const f of await friendIds(me.id)) sendTo(f, { t: 'posts', userId: me.id });
  return { post: postView({ id, ...row }) };
});

app.delete('/api/posts/:id', async (req) => {
  const me = await auth(req);
  const id = Number((req.params as { id: string }).id);
  const p = await get<PostRow>('SELECT * FROM posts WHERE id = ? AND user_id = ?', [id, me.id]);
  if (!p) fail(404, 'Публикации нет');
  await run('DELETE FROM posts WHERE id = ?', [id]);
  await deleteMedia([p!.image.slice('/media/'.length)]);
  return { ok: true };
});

// ---------- история аватарок ----------

const MAX_AVATARS = 20;
interface AvatarRow {
  id: number;
  user_id: string;
  url: string;
  created_at: number;
  is_primary: number;
}
const avatarView = (a: AvatarRow) => ({ id: a.id, url: a.url, createdAt: a.created_at, isPrimary: !!a.is_primary });

/** Аватарка попадает в историю, когда её ставят; у тех, кто поставил её раньше, запись заводится при первом обращении */
async function ensureAvatarRow(userId: string, url: string | null) {
  if (!url) return;
  const have = await get<{ id: number }>('SELECT id FROM user_avatars WHERE user_id = ? AND url = ?', [userId, url]);
  if (!have) await insert('INSERT INTO user_avatars (user_id, url, created_at, is_primary) VALUES (?, ?, ?, 0)', [userId, url, Date.now()]);
}

/** Основная аватарка в истории всегда одна и совпадает с users.avatar */
async function markPrimaryAvatar(userId: string, url: string | null) {
  await run('UPDATE user_avatars SET is_primary = 0 WHERE user_id = ?', [userId]);
  if (url) await run('UPDATE user_avatars SET is_primary = 1 WHERE user_id = ? AND url = ?', [userId, url]);
}

/** В истории не больше MAX_AVATARS: самые старые (кроме основной) уходят вместе с файлами */
async function trimAvatars(userId: string, current: string | null) {
  const rows = await all<AvatarRow>('SELECT * FROM user_avatars WHERE user_id = ? ORDER BY id DESC', [userId]);
  const extra = rows.slice(MAX_AVATARS).filter((r) => r.url !== current);
  if (!extra.length) return;
  for (const r of extra) await run('DELETE FROM user_avatars WHERE id = ?', [r.id]);
  await deleteMedia(extra.map((r) => r.url.slice('/media/'.length)));
}

async function broadcastProfile(id: string) {
  const updated = (await userById(id))!;
  await sendToFriends(id, { t: 'friend:update', friend: friendView(updated, isOnline(id)) });
  sendTo(id, { t: 'me', user: selfUser(updated) });
  return updated;
}

app.get('/api/users/:id/avatars', async (req) => {
  const me = await auth(req);
  const { id } = req.params as { id: string };
  if (id !== me.id) await requireFriend(me.id, id);
  const user = await userById(id);
  if (!user) fail(404, 'Пользователя нет');
  await ensureAvatarRow(id, user!.avatar);
  await markPrimaryAvatar(id, user!.avatar);
  const rows = await all<AvatarRow>('SELECT * FROM user_avatars WHERE user_id = ? ORDER BY id DESC LIMIT ?', [id, MAX_AVATARS]);
  return { avatars: rows.map(avatarView) };
});

// Сделать одну из прежних аватарок основной
const makePrimary = async (req: FastifyRequest) => {
  const me = await auth(req);
  limit(RULES.profile, `profile:${me.id}`);
  const row = await get<AvatarRow>('SELECT * FROM user_avatars WHERE id = ? AND user_id = ?', [Number((req.params as { id: string }).id), me.id]);
  if (!row) fail(404, 'Такой аватарки нет');
  await run('UPDATE users SET avatar = ? WHERE id = ?', [row!.url, me.id]);
  await markPrimaryAvatar(me.id, row!.url);
  return { user: selfUser(await broadcastProfile(me.id)) };
};
app.post('/api/me/avatars/:id/primary', makePrimary);
app.post('/api/me/avatars/:id/main', makePrimary); // прежнее имя маршрута

// Удалить аватарку из истории; если она была основной — основной станет предыдущая
app.delete('/api/me/avatars/:id', async (req) => {
  const me = await auth(req);
  const row = await get<AvatarRow>('SELECT * FROM user_avatars WHERE id = ? AND user_id = ?', [Number((req.params as { id: string }).id), me.id]);
  if (!row) fail(404, 'Такой аватарки нет');
  await run('DELETE FROM user_avatars WHERE id = ?', [row!.id]);
  if (row!.url === me.avatar) {
    const prev = await get<AvatarRow>('SELECT * FROM user_avatars WHERE user_id = ? ORDER BY id DESC LIMIT 1', [me.id]);
    await run('UPDATE users SET avatar = ? WHERE id = ?', [prev?.url ?? null, me.id]);
    await markPrimaryAvatar(me.id, prev?.url ?? null);
  }
  await deleteMedia([row!.url.slice('/media/'.length)]);
  return { user: selfUser(await broadcastProfile(me.id)) };
});

// ---------- места (дом, работа…) — видят только друзья ----------

const PLACE_KINDS = ['home', 'work', 'sleepover', 'school', 'gym', 'cafe', 'mall', 'park', 'university'];

app.get('/api/places', async (req) => {
  const me = await auth(req);
  // Места друзей-призраков не отдаём: призрак прячет и точку, и дом с работой
  const friends = await friendIds(me.id);
  const visible: string[] = [];
  for (const id of friends) if (!(await isGhostCached(id))) visible.push(id);
  const ids = [me.id, ...visible];
  const rows = await all<{ user_id: string; kind: string; lat: number; lng: number }>(
    `SELECT user_id, kind, lat, lng FROM places WHERE user_id IN (${ids.map(() => '?').join(', ')})`,
    ids
  );
  return { places: rows.map((r) => ({ userId: r.user_id, kind: r.kind, lat: r.lat, lng: r.lng })) };
});

app.put('/api/places/:kind', async (req) => {
  const me = await auth(req);
  const { kind } = req.params as { kind: string };
  if (!PLACE_KINDS.includes(kind)) fail(400, 'Такого места нет');
  const b = body<{ lat: number; lng: number }>(req);
  const lat = Number(b.lat), lng = Number(b.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) fail(400, 'Неверные координаты');
  await run('DELETE FROM places WHERE user_id = ? AND kind = ?', [me.id, kind]);
  await run('INSERT INTO places (user_id, kind, lat, lng, updated_at) VALUES (?, ?, ?, ?, ?)', [me.id, kind, lat, lng, Date.now()]);
  if (!(await isGhostCached(me.id))) await sendToFriends(me.id, { t: 'places', userId: me.id });
  sendTo(me.id, { t: 'places', userId: me.id });
  return { place: { userId: me.id, kind, lat, lng } };
});

app.delete('/api/places/:kind', async (req) => {
  const me = await auth(req);
  const { kind } = req.params as { kind: string };
  await run('DELETE FROM places WHERE user_id = ? AND kind = ?', [me.id, kind]);
  if (!(await isGhostCached(me.id))) await sendToFriends(me.id, { t: 'places', userId: me.id });
  sendTo(me.id, { t: 'places', userId: me.id });
  return { ok: true };
});

// ---------- реалтайм ----------

// Токен приходит только первым сообщением {t:'auth', token} — в адресе его нет, поэтому он не попадает в логи прокси.
// Вся проверка сокета (Origin, таймаут 4 с, мусор до входа, повторный auth) — в acceptSocket (realtime.ts)
app.get('/ws', { websocket: true }, (socket, req) => {
  acceptSocket(socket as any, req, userByToken);
});

// Ловушки для тех, кто лезет в служебные адреса (honeypot + tarpit): обычный клиент о них не знает
registerHoneypot(app, userByToken);

// Веб-версия: любые неизвестные пути отдаём index.html (SPA)
app.setNotFoundHandler((req, reply: FastifyReply) => {
  if (hasWeb && req.method === 'GET' && !req.url.startsWith('/api') && !req.url.startsWith('/media')) {
    return reply.type('text/html').sendFile('index.html', WEB_DIR);
  }
  reply.code(404).send({ error: 'Не найдено' });
});

// ---------- запуск ----------

async function shutdown() {
  try {
    await flushAllLocations(true);
    closeAll();
    await closeDb();
  } catch (err) {
    console.error(err);
  }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// Подаркам, подаренным до узоров (до 3.11), один раз выдаём фон и узор — как будто они выпали при дарении
async function backfillLooks() {
  const symbols = availableSymbols(WEB_DIR);
  if (!symbols.length) return;
  const rows = await all<{ id: number }>('SELECT id FROM gifts WHERE symbol IS NULL');
  for (const r of rows) {
    const look = rollLook(symbols);
    await run('UPDATE gifts SET backdrop = ?, symbol = ? WHERE id = ?', [look.backdrop, look.symbol, r.id]);
  }
  if (rows.length) console.log(`NFT: узоры выданы ${rows.length} старым подаркам`);
}
await backfillLooks().catch((err) => console.error('NFT:', err));

await app.listen({ port: PORT, host: '0.0.0.0' });
console.log(`Glow server: http://localhost:${PORT}${hasWeb ? ' (+ веб-версия)' : ''}${usePg ? ' [Postgres]' : ''}`);

// Бесплатный Render усыпляет сервис после 15 минут без входящих запросов.
// Стучимся к себе через публичный адрес раз в 10 минут — так он не засыпает.
// /api/health не трогает базу, поэтому бесплатная база при этом спокойно спит.
const publicUrl = process.env.KEEP_ALIVE_URL || process.env.RENDER_EXTERNAL_URL;
if (publicUrl && process.env.KEEP_ALIVE !== 'off') {
  setInterval(() => {
    fetch(`${publicUrl.replace(/\/+$/, '')}/api/health`).catch((err) => console.warn('keep-alive:', err.message));
  }, 10 * 60 * 1000);
  console.log(`keep-alive: ${publicUrl} каждые 10 минут`);
}
