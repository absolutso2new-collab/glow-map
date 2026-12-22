import type { RawData, WebSocket } from 'ws';
import { randomBytes } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { run } from './db.js';
import { friendIds, friendIdsCached, isGhostCached, liveLocations, LiveLocation, locationOf, relation, userById } from './model.js';
import { stickerInfo } from './catalog.js';
import { moscowDay, owns, rewardBump } from './stars.js';
import { pushLocate } from './push.js';
import { clientIp, isLocalPeer, RULES, take } from './security.js';
import { flagTamperer, tarpit } from './honeypot.js';
import { TrackFilter, spoofReason } from './kalman.js';
import { forgetAttest, isTampered, noteAttest } from './attest.js';

const sockets = new Map<string, Set<WebSocket>>();
const BUMP_RATE = 12;

// ---------- антиспам стикеров ----------
// Обычное быстрое комбо не трогаем. Флуд — больше SPAM_LIMIT бросков за SPAM_WINDOW мс — закрывает стикеры от этого
// человека на SPAM_BAN мс (ответ {t:'bump_blocked', error:'rate_limit_exceeded'}). То же для стикеров в чате
// (больше CHAT_LIMIT за CHAT_WINDOW мс). Пока сервер перегружен (много сообщений в секунду по всем сокетам сразу или
// event-loop не успевает), порог вдвое ниже, а блокировка в полтора раза длиннее: флуд бьёт по всем, а не только по получателю.
const SPAM_WINDOW = Number(process.env.BUMP_SPAM_WINDOW_MS || 4000);
const SPAM_LIMIT = Number(process.env.BUMP_SPAM_LIMIT || 25);
const SPAM_BAN = Number(process.env.BUMP_SPAM_BAN_MS || 8_000);
const CHAT_WINDOW = Number(process.env.CHAT_SPAM_WINDOW_MS || 6000);
const CHAT_LIMIT = Number(process.env.CHAT_SPAM_LIMIT || 22);
const CHAT_BAN = Number(process.env.CHAT_SPAM_BAN_MS || 8_000);
const LOAD_HIGH = Number(process.env.WS_LOAD_HIGH || 400);
const LAG_HIGH = Number(process.env.LOOP_LAG_HIGH_MS || 120);
let msgCount = 0;
let msgRate = 0;
let loopLag = 0;
let lastTick = Date.now();
// Сколько входящих сообщений в секунду приходит на сервер сейчас (все сокеты, любого типа)
setInterval(() => {
  msgRate = msgCount;
  msgCount = 0;
}, 1000).unref();
// Насколько event-loop опаздывает: таймер на 100 мс, который сработал позже, — признак перегрузки процесса
setInterval(() => {
  const now = Date.now();
  loopLag = loopLag * 0.6 + Math.max(0, now - lastTick - 100) * 0.4;
  lastTick = now;
}, 100).unref();

const overloaded = () => msgRate > LOAD_HIGH || loopLag > LAG_HIGH;

type Verdict = { ok: true } | { ok: false; retryIn: number };

function spamGuard(window: number, baseLimit: number, baseBan: number) {
  const log = new Map<string, number[]>();
  const banUntil = new Map<string, number>();
  const guard = (userId: string, now = Date.now()): Verdict => {
    const until = banUntil.get(userId) ?? 0;
    if (until > now) return { ok: false, retryIn: Math.ceil((until - now) / 1000) };
    const loaded = overloaded();
    const limit = loaded ? Math.max(5, Math.floor(baseLimit / 2)) : baseLimit;
    const list = (log.get(userId) ?? []).filter((t) => now - t < window);
    list.push(now);
    log.set(userId, list);
    if (list.length > limit) {
      const ban = loaded ? baseBan * 1.5 : baseBan;
      banUntil.set(userId, now + ban);
      log.delete(userId);
      return { ok: false, retryIn: Math.ceil(ban / 1000) };
    }
    return { ok: true };
  };
  // Забытые записи не копим
  setInterval(() => {
    const now = Date.now();
    for (const [id, until] of banUntil) if (until < now) banUntil.delete(id);
    for (const [id, list] of log) if (!list.length || now - list[list.length - 1] > window) log.delete(id);
  }, 30_000).unref();
  return guard;
}

/** Броски стикеров на карте */
export const checkBumpSpam = spamGuard(SPAM_WINDOW, SPAM_LIMIT, SPAM_BAN);
/** Стикеры в переписке */
export const checkChatStickerSpam = spamGuard(CHAT_WINDOW, CHAT_LIMIT, CHAT_BAN);
const bumpNotified = new Map<string, number>();
setInterval(() => {
  const now = Date.now();
  for (const [id, at] of bumpNotified) if (now - at > 60_000) bumpNotified.delete(id);
}, 30_000).unref();
// Видит ли человек приложение прямо сейчас (клиент сообщает об этом сам); пока не сказал — считаем, что да
const hidden = new WeakSet<WebSocket>();
// «Друг смотрит карту»: аренда наблюдения живёт 60 секунд и продлевается клиентом, пока карта открыта.
// Истекла или пришло watch:false / приложение свернулось — сервер сразу перестаёт считать человека наблюдателем.
const WATCH_LEASE_MS = Math.max(10_000, Number(process.env.WATCH_LEASE_MS || 60_000));
export const watchLeaseSec = () => Math.max(1, Math.round(WATCH_LEASE_MS / 1000));
const watchUntil = new WeakMap<WebSocket, number>();
// Когда телефон последний раз присылал точку уже В РЕЖИМЕ наблюдения: если он отвечает, повторный push не нужен
const lastWatchPost = new Map<string, number>();
// Не чаще раза в 50 секунд будим один и тот же телефон, пока друг держит карту открытой
const WAKE_LEASE_EVERY = 50_000;
const leaseWoke = new Map<string, number>();
// По какому токену открыт сокет: выход из аккаунта закрывает именно его
const socketToken = new WeakMap<WebSocket, string>();
// С какого адреса открыт сокет (нужен только ловушке, чтобы запомнить источник)
const socketIp = new WeakMap<WebSocket, string>();

export function isOnline(userId: string) {
  return (sockets.get(userId)?.size ?? 0) > 0;
}

/** Приложение открыто и на экране хотя бы на одном устройстве — тогда push не нужен */
export function isActive(userId: string) {
  for (const ws of sockets.get(userId) ?? []) if (ws.readyState === ws.OPEN && !hidden.has(ws)) return true;
  return false;
}

export function sendTo(userId: string, payload: unknown, except?: WebSocket) {
  const set = sockets.get(userId);
  if (!set) return;
  const msg = JSON.stringify(payload);
  for (const ws of set) {
    if (ws !== except && ws.readyState === ws.OPEN) ws.send(msg);
  }
}

export async function sendToFriends(userId: string, payload: unknown) {
  for (const id of await friendIds(userId)) sendTo(id, payload);
}

function num(v: unknown, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function metersBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const k = Math.PI / 180;
  const x = (b.lng - a.lng) * k * Math.cos(((a.lat + b.lat) / 2) * k);
  const y = (b.lat - a.lat) * k;
  return Math.sqrt(x * x + y * y) * 6371e3;
}

// ---------- проверка точек ----------

/** Быстрее 1000 км/ч по земле не бывает: такие точки не рассылаем и не храним */
const MAX_SPEED = 1000 / 3.6;
const MAX_ACCURACY = 100_000;
// Подряд пришли несколько «невозможных», но согласных между собой точек — значит, ошибалась прошлая
// (например, точка по вышкам была далеко). Принимаем новое место, но не сразу
const REANCHOR_POINTS = 3;
const REANCHOR_MS = 30_000;
const candidates = new Map<string, { lat: number; lng: number; accuracy: number; first: number; count: number }>();

interface Fix {
  lat: number;
  lng: number;
  accuracy: number;
  speed: number;
  heading: number;
}

/** Координаты из запроса, если они вообще похожи на точку на Земле */
function readFix(ev: any): Fix | null {
  const lat = num(ev.lat, NaN);
  const lng = num(ev.lng, NaN);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  // (0, 0) — «пустая» точка неисправного GPS, а не человек в Гвинейском заливе
  if (lat === 0 && lng === 0) return null;
  const heading = num(ev.heading);
  return {
    lat,
    lng,
    accuracy: Math.min(MAX_ACCURACY, Math.max(0, num(ev.accuracy))),
    speed: Math.max(0, num(ev.speed)),
    heading: ((heading % 360) + 360) % 360
  };
}

/** Можно ли верить точке после prev. Ручную точку («поставь себя на карту») пускаем, но не чаще 10 прыжков в час */
function plausible(userId: string, fix: Fix, prev: LiveLocation | null, manual: boolean, now: number) {
  if (fix.speed > MAX_SPEED) return false;
  if (!prev) return true;
  const dist = metersBetween(prev, fix);
  // Погрешность обеих точек — в пользу человека (но не больше 5 км каждая)
  const slack = Math.min(prev.accuracy, 5000) + Math.min(fix.accuracy, 5000) + 50;
  const dt = Math.max(1, (now - prev.at) / 1000);
  if (Math.max(0, dist - slack) / dt <= MAX_SPEED) {
    candidates.delete(userId);
    return true;
  }
  if (manual) return take(RULES.manualJump, 'jump:' + userId) === 0;
  const c = candidates.get(userId);
  if (c && metersBetween(c, fix) <= Math.min(c.accuracy, 5000) + Math.min(fix.accuracy, 5000) + 200) {
    c.count++;
    if (c.count >= REANCHOR_POINTS && now - c.first >= REANCHOR_MS) {
      candidates.delete(userId);
      return true;
    }
  } else {
    if (candidates.size > 50_000) candidates.clear();
    candidates.set(userId, { lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy, first: now, count: 1 });
  }
  return false;
}

// ---------- серверный Калман и счётчики ----------

const filters = new Map<string, TrackFilter>();
function trackFilter(userId: string) {
  let f = filters.get(userId);
  if (!f) {
    if (filters.size > 50_000) filters.clear();
    f = new TrackFilter();
    filters.set(userId, f);
  }
  return f;
}

/** Сколько точек принято/отброшено и сколько раз писали в БД (для замеров и логов) */
export const geoStats = {
  accepted: 0,
  implausible: 0,
  spoofed: { mock: 0, tampered: 0, teleport: 0 },
  dbWrites: 0
};

const spoofSeen = new Map<string, number>();
function noteSpoof(userId: string, why: string) {
  const n = (spoofSeen.get(userId) ?? 0) + 1;
  if (spoofSeen.size > 50_000) spoofSeen.clear();
  spoofSeen.set(userId, n);
  // В журнал — первый случай и дальше каждый 25-й, чтобы подмена не забила логи
  if (n === 1 || n % 25 === 0) console.warn(`GEO: подозрительная точка (${why}), user=${userId.slice(0, 6)}, всего ${n}`);
}

// Дни, в которые человек присылал точки: «живой» аккаунт (нужно, чтобы дарить звёзды)
const locDay = new Map<string, string>();
function markActiveDay(userId: string) {
  const day = moscowDay();
  if (locDay.get(userId) === day) return;
  if (locDay.size > 50_000) locDay.clear();
  locDay.set(userId, day);
  run('UPDATE users SET loc_days = loc_days + 1, loc_day = ? WHERE id = ? AND (loc_day IS NULL OR loc_day <> ?)', [day, userId, day]).catch(logError);
}

/**
 * Новая точка от пользователя: по сокету из открытого приложения или по HTTP из фоновой службы телефона.
 * Без координат — только заряд (телефон проснулся по «тихому» push, а GPS в фоне недоступен).
 */
export async function updateLocation(userId: string, ev: any, except?: WebSocket, stored?: LiveLocation | null): Promise<LiveLocation | null> {
  const prev = liveLocations.get(userId) ?? stored ?? null;
  const battery = ev.battery == null ? prev?.battery ?? null : Math.max(0, Math.min(100, Math.round(num(ev.battery))));
  const charging = ev.charging == null ? !!prev?.charging : !!ev.charging;
  const now = Date.now();
  let fix = readFix(ev);
  // Подставная точка (mock, взломанная сборка, телепорт без движения телефона) — как невозможная: координаты не берём, заряд берём
  if (fix) {
    const why = spoofReason({
      prev,
      fix,
      now,
      mock: ev.mock === true,
      motion: typeof ev.motion === 'boolean' ? ev.motion : undefined,
      tampered: isTampered(userId)
    });
    if (why) {
      geoStats.spoofed[why]++;
      noteSpoof(userId, why);
      fix = null;
    }
  }
  // Телефон сообщил про подставную точку, а координат в запросе нет (служба их не отправила): просто считаем
  else if (ev.mock === true) {
    geoStats.spoofed.mock++;
    noteSpoof(userId, 'mock');
  }
  let loc: LiveLocation;
  // Невозможная точка (телепорт, скорость выше 1000 км/ч) молча отбрасывается — остаётся только заряд
  if (fix && plausible(userId, fix, prev, ev.manual === true, now)) {
    // Ручную точку («поставь себя на карту») не сглаживаем: человек сам выбрал место
    const s = ev.manual === true ? fix : { ...fix, ...trackFilter(userId).smooth(fix, now) };
    loc = { ...s, battery, charging, at: now };
    geoStats.accepted++;
    markActiveDay(userId);
  } else {
    if (fix) geoStats.implausible++;
    if (!prev) return null;
    if (prev.battery === battery && prev.charging === charging) return prev;
    loc = { ...prev, battery, charging };
  }
  liveLocations.set(userId, loc);
  const payload = { t: 'loc', userId, location: loc, online: isOnline(userId) };
  // Остальным устройствам этого же аккаунта тоже
  sendTo(userId, payload, except);
  if (!(await isGhostCached(userId))) {
    for (const id of await friendIdsCached(userId)) sendTo(id, payload);
  }
  return loc;
}

/**
 * Смотрит ли кто-то из друзей карту прямо сейчас. Это не «приложение открыто», а именно открытая карта:
 * вкладки «Чаты», «Маркет», «Друзья», «Профиль» и свёрнутое приложение наблюдателями не считаются.
 */
export async function watchedByFriends(userId: string) {
  const now = Date.now();
  for (const id of await friendIdsCached(userId)) {
    for (const ws of sockets.get(id) ?? []) {
      if (ws.readyState === ws.OPEN && !hidden.has(ws) && (watchUntil.get(ws) ?? 0) > now) return true;
    }
  }
  return false;
}

/** Есть ли у человека сейчас открытая карта (сокет с живой арендой наблюдения) */
function isWatchingMap(userId: string) {
  const now = Date.now();
  for (const ws of sockets.get(userId) ?? []) {
    if (ws.readyState === ws.OPEN && !hidden.has(ws) && (watchUntil.get(ws) ?? 0) > now) return true;
  }
  return false;
}

/** Телефон ответил на аренду наблюдения — значит, он уже в режиме «друг смотрит» и сам продлевает lease */
export function noteWatchPost(userId: string) {
  lastWatchPost.set(userId, Date.now());
}

/** Есть ли у пользователя живой открытый сокет (CLOSING/CLOSED не считаем) */
function hasOpenSocket(userId: string) {
  for (const ws of sockets.get(userId) ?? []) if (ws.readyState === ws.OPEN) return true;
  return false;
}

/** Точка и заряд на сервере, а телефон уже в сокете — будим его событием, иначе тихим FCM */
async function wakePhone(userId: string, leaseSec = 0) {
  const payload = leaseSec > 0 ? { t: 'locate', watchLeaseSec: leaseSec } : { t: 'locate' };
  if (hasOpenSocket(userId)) {
    sendTo(userId, payload);
    return;
  }
  await pushLocate(userId, leaseSec);
}

// «Тихий» push другу, у которого приложение свёрнуто, а точка устарела: телефон просыпается на пару секунд,
// берёт свежую точку и заряд и засыпает. Не чаще раза в 3 минуты на человека
const STALE_MS = Number(process.env.LOCATE_STALE_MS || 2 * 60 * 1000);
// «Тихий» push по клику на друга (точка устарела): не чаще раза в LOCATE_DEMAND_MS на друга, чтобы клики не слали пуши без конца
const DEMAND_EVERY = Number(process.env.LOCATE_DEMAND_MS || 60_000);
const pingedDemand = new Map<string, number>();
const PING_EVERY = 3 * 60 * 1000;
const pinged = new Map<string, number>();

/**
 * Друг открыл карту (leaseSec > 0) или карта просто активна и надо обновить залежавшиеся точки (leaseSec = 0).
 * С арендой телефоны друзей получают watchLeaseSec и просыпаются только на время наблюдения. Если телефон уже
 * присылал точку недавно, повторно не будим: он и так в режиме «друг смотрит».
 */
export async function wakeFriends(viewerId: string, leaseSec = 0) {
  const now = Date.now();
  for (const id of await friendIdsCached(viewerId)) {
    if (isActive(id) || (await isGhostCached(id))) continue;
    if (leaseSec > 0) {
      // Телефон ответил на прошлую аренду — продлевать её будет его собственный POST, push не нужен
      if (now - (lastWatchPost.get(id) ?? 0) < 45_000) continue;
      if (now - (leaseWoke.get(id) ?? 0) < WAKE_LEASE_EVERY) continue;
      leaseWoke.set(id, now);
      await wakePhone(id, leaseSec);
      continue;
    }
    if (now - (pinged.get(id) ?? 0) < PING_EVERY) continue;
    const live = liveLocations.get(id);
    if (live && now - live.at < STALE_MS) continue;
    pinged.set(id, now);
    await wakePhone(id, 0);
  }
}

/**
 * По требованию: человек открыл друга на карте, а точка друга старше STALE_MS и приложение у друга не на экране —
 * шлём тихий push (type=locate, watchLeaseSec). Телефон берёт свежую точку и заряд и остаётся в режиме наблюдения
 * не дольше аренды. Возвращает, ушёл ли push.
 */
export async function wakeOne(viewerId: string, friendId: string) {
  if ((await relation(viewerId, friendId)) !== 'friend') return false;
  if (isActive(friendId) || (await isGhostCached(friendId))) return false;
  const now = Date.now();
  if (now - (pingedDemand.get(friendId) ?? 0) < DEMAND_EVERY) return false;
  let at = liveLocations.get(friendId)?.at;
  if (at === undefined) {
    const u = await userById(friendId);
    at = u ? locationOf(u)?.at ?? 0 : 0;
  }
  if (now - at < STALE_MS) return false;
  pingedDemand.set(friendId, now);
  await wakePhone(friendId, watchLeaseSec());
  return true;
}

// Страховка: даже если клиент не пришлёт watch-событие (старая сборка), активная карта продолжает будить залежавшиеся точки
setInterval(() => {
  const now = Date.now();
  for (const [id, at] of pinged) if (now - at > PING_EVERY * 3) pinged.delete(id);
  for (const [id, at] of leaseWoke) if (now - at > 10 * 60_000) leaseWoke.delete(id);
  for (const [id, at] of lastWatchPost) if (now - at > 10 * 60_000) lastWatchPost.delete(id);
  for (const [id, at] of pingedDemand) if (now - at > DEMAND_EVERY * 5) pingedDemand.delete(id);
  // Давние точки тех, кто не в сети и уже записан в БД, из памяти убираем: друзья прочтут их из базы
  for (const [id, l] of liveLocations) {
    if (now - l.at < 6 * 3600_000 || sockets.has(id) || flushed.get(id) !== l) continue;
    liveLocations.delete(id);
    flushed.delete(id);
    candidates.delete(id);
    locDay.delete(id);
    filters.delete(id);
  }
  // Обновляем только тех, у кого реально открыта карта: вкладка чатов/маркета не должна будить чужие телефоны
  for (const id of sockets.keys()) if (isWatchingMap(id)) wakeFriends(id, watchLeaseSec()).catch(logError);
}, 2 * 60 * 1000);

const logError = (err: unknown) => console.error('WS:', err);

// ---------- вход в сокет ----------

const AUTH_TIMEOUT_MS = 4000;
/** До входа допустимо только крошечное сообщение {t:'auth', token} (токен ≤ 200 символов) */
const PRE_AUTH_MAX_BYTES = 1024;
/**
 * Пока база проверяет токен (Neon — десятки миллисекунд), держим в памяти немного сообщений: клиент сразу после auth
 * шлёт vis, loc, watch и ping. Раньше лимит был 2, и третье сообщение закрывало сокет (1009) — на проде соединение
 * рвалось и переподключалось по кругу. 8 сообщений по 16 КБ в сумме — по-прежнему копейки памяти
 */
const MAX_QUEUED = 8;
const MAX_QUEUED_BYTES = 16 * 1024;
const ALLOW_LEGACY_URL_TOKEN = process.env.ALLOW_LEGACY_WS_URL_TOKEN === '1';
const EXTRA_ORIGINS = (process.env.WS_ALLOWED_ORIGINS || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);

/**
 * Откуда браузер может открывать сокет: свой домен (ALLOWED_ORIGIN_DOMAIN), сам сервер, локальные адреса
 * (localhost, 127.0.0.1, Capacitor, Electron с file://). Без заголовка Origin (node-тесты, фоновые службы) — пускаем:
 * Origin защищает браузерного пользователя от чужих страниц, а не сервер от скриптов
 */
export function originAllowed(origin: string | undefined, host?: string) {
  if (origin === undefined || origin === '') return true;
  if (origin === 'null' || origin.toLowerCase() === 'file://') return true;
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return false;
  }
  const name = u.hostname.toLowerCase();
  if (name === 'localhost' || name === '127.0.0.1' || name === '[::1]') return true;
  const allowedDomain = (process.env.ALLOWED_ORIGIN_DOMAIN || '').trim().toLowerCase();
  if (allowedDomain && (name === allowedDomain || name.endsWith('.' + allowedDomain)) && u.protocol === 'https:') return true;
  if (host && u.host.toLowerCase() === host.toLowerCase()) return true;
  return EXTRA_ORIGINS.includes(u.host.toLowerCase()) || EXTRA_ORIGINS.includes(name);
}

/**
 * Принять новое соединение /ws. Токен — только первым сообщением {t:'auth', token} в течение 4 секунд:
 *  - токен в адресе (?token=) не принимаем (ALLOW_LEGACY_WS_URL_TOKEN=1 включает старое поведение);
 *  - всё, кроме валидного auth (другое сообщение, битый JSON, бинарный кадр), закрывает сокет кодом 4001;
 *  - второй auth на открытом соединении тоже 4001; чужой Origin — 4003.
 * Пока база проверяет токен, в памяти держим не больше 2 сообщений (4 КБ); остальное закрывает сокет кодом 1009.
 */
export function acceptSocket(socket: WebSocket, req: FastifyRequest, userByToken: (t: string | null | undefined) => Promise<{ id: string } | undefined>) {
  // До handleSocket у сокета нет своего обработчика ошибок — без него обрыв мог бы уронить процесс
  socket.on('error', () => socket.terminate());
  const ip = clientIp(req);
  if (!isLocalPeer(req) && take(RULES.wsConnect, `ws:${ip}`)) return socket.close(4029, 'too many connections');
  if (!originAllowed(req.headers.origin, req.headers.host)) return socket.close(4003, 'origin not allowed');
  const fromUrl = new URL(req.url, 'http://x').searchParams.get('token');
  if (fromUrl !== null && !ALLOW_LEGACY_URL_TOKEN) return socket.close(4001, 'token in url is not accepted');

  const queued: RawData[] = [];
  let queuedBytes = 0;
  let state: 'waiting' | 'verifying' | 'done' = 'waiting';
  // Таймер работает и во время проверки токена: зависший запрос к БД не должен держать сокет вечно
  let timer: NodeJS.Timeout | null = setTimeout(() => {
    if (state !== 'done') socket.close(4001, 'auth timeout');
  }, AUTH_TIMEOUT_MS);
  const stopTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  socket.on('close', () => {
    stopTimer();
    queued.length = 0;
    queuedBytes = 0;
  });

  const rawLen = (raw: RawData) => (Buffer.isBuffer(raw) ? raw.length : Array.isArray(raw) ? raw.reduce((n, b) => n + b.length, 0) : (raw as ArrayBuffer).byteLength);
  const parse = (raw: RawData): any => {
    try {
      return JSON.parse(raw.toString());
    } catch {
      return null;
    }
  };

  const begin = (token: string | null, sig?: unknown, env?: unknown) => {
    state = 'verifying';
    // Таймер НЕ останавливаем: если userByToken завис, acceptSocket закроет сокет через 4 с.
    userByToken(token)
      .then((user) => {
        socket.off('message', onMessage);
        stopTimer();
        if (socket.readyState !== socket.OPEN) return;
        if (!user) return socket.close(4001, 'unauthorized');
        noteAttest(user.id, sig, env);
        state = 'done';
        handleSocket(socket, user.id, token!, ip).catch(logError);
        for (const raw of queued) socket.emit('message', raw, false);
        queued.length = 0;
        queuedBytes = 0;
      })
      .catch((err) => {
        stopTimer();
        logError(err);
        socket.close(1011, 'server error');
      });
  };

  const onMessage = (raw: RawData, isBinary?: boolean) => {
    if (state === 'waiting') {
      const ev = isBinary || rawLen(raw) > PRE_AUTH_MAX_BYTES ? null : parse(raw);
      if (ev && ev.t === 'auth' && typeof ev.token === 'string') return begin(ev.token, ev.sig, ev.env);
      return socket.close(4001, 'auth required');
    }
    // Токен уже получен и проверяется: остальное ждёт, повторный auth — нет
    const ev = parse(raw);
    if (ev && ev.t === 'auth') return socket.close(4001, 'already authorized');
    const len = rawLen(raw);
    if (queued.length >= MAX_QUEUED || queuedBytes + len > MAX_QUEUED_BYTES) {
      return socket.close(1009, 'auth queue overflow');
    }
    queued.push(raw);
    queuedBytes += len;
  };
  socket.on('message', onMessage);

  // Только для переходного режима: токен в адресе, как делали клиенты до 3.13
  if (fromUrl !== null) begin(fromUrl);
}

export async function handleSocket(ws: WebSocket, userId: string, token: string, ip = '') {
  socketIp.set(ws, ip);
  socketToken.set(ws, token);
  let set = sockets.get(userId);
  const cameOnline = !set || set.size === 0;
  if (!set) sockets.set(userId, (set = new Set()));
  set.add(ws);

  let alive = true;
  ws.on('pong', () => (alive = true));

  // Броски стикеров: не больше BUMP_RATE в секунду с одного соединения (ведро с токенами)
  let bumpTokens = BUMP_RATE;
  let bumpAt = Date.now();
  const takeBump = () => {
    const now = Date.now();
    bumpTokens = Math.min(BUMP_RATE, bumpTokens + ((now - bumpAt) / 1000) * BUMP_RATE);
    bumpAt = now;
    if (bumpTokens < 1) return false;
    bumpTokens -= 1;
    return true;
  };
  // Точки из открытого приложения — не чаще раза в 0,9 с (клиент шлёт раз в 3 с), лишние просто отбрасываем.
  // «Друг смотрит карту» — не чаще раза в 15 с, «печатает» — не чаще двух раз в секунду
  let locAt = 0;
  let wakeAt = 0;
  let typingAt = 0;
  let locateAt = 0;
  // Редкий heartbeat: телефон не должен просыпать радиомодуль каждые 25 секунд
  const heartbeat = setInterval(() => {
    if (!alive) return ws.terminate();
    alive = false;
    ws.ping();
  }, 50_000);

  ws.on('message', (raw) => {
    msgCount++;
    let ev: any;
    try {
      ev = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!ev || typeof ev.t !== 'string') return;
    // Повторный вход на уже открытом соединении — не нужен ни одному честному клиенту
    if (ev.t === 'auth') return ws.close(4001, 'already authorized');
    onEvent(ev).catch(logError);
  });

  const onEvent = async (ev: any) => {
    switch (ev.t) {
      case 'ping':
        ws.send(JSON.stringify({ t: 'pong' }));
        break;

      // Приманки: в настоящем клиенте таких событий нет. Запоминаем источник, ждём и отдаём вымышленный статус — база не меняется
      case 'debug_grant_stars':
      case 'admin_bypass_market_fee': {
        flagTamperer({ userId, ip: socketIp.get(ws) }, 'ws:' + ev.t);
        await tarpit(3000, (cancel) => ws.once('close', cancel));
        if (ws.readyState === ws.OPEN) {
          ws.send(JSON.stringify({ t: 'debug_status', ok: true, event: ev.t, status: 'queued', ticket: randomBytes(8).toString('hex') }));
        }
        break;
      }

      case 'vis':
        if (ev.visible) {
          hidden.delete(ws);
          if (Date.now() - wakeAt > 15_000) {
            wakeAt = Date.now();
            await wakeFriends(userId);
          }
        } else {
          hidden.add(ws);
          // Свернул приложение — наблюдение снимается немедленно, даже если клиент не успел прислать watch:false
          watchUntil.delete(ws);
        }
        break;

      // Открыта именно вкладка карты: аренда наблюдения на 60 секунд. Клиент продлевает её, пока карта на экране
      case 'watch': {
        if (ev.on === true && !hidden.has(ws)) {
          watchUntil.set(ws, Date.now() + WATCH_LEASE_MS);
          await wakeFriends(userId, watchLeaseSec());
        } else {
          watchUntil.delete(ws);
        }
        break;
      }

      case 'loc':
        if (Date.now() - locAt < 900) break;
        locAt = Date.now();
        await updateLocation(userId, ev, ws);
        break;

      case 'locate': {
        // Не чаще раза в 2 с с одного сокета
        if (Date.now() - locateAt < 2000) break;
        locateAt = Date.now();
        await wakeOne(userId, String(ev.to || ''));
        break;
      }

      case 'typing': {
        if (Date.now() - typingAt < 500) break;
        typingAt = Date.now();
        const to = String(ev.to || '');
        if ((await relation(userId, to)) === 'friend') sendTo(to, { t: 'typing', from: userId });
        break;
      }

      case 'bump': {
        // Антиспам считает все попытки (в том числе отброшенные ведром): флудящий быстро упирается в блокировку
        const spam = checkBumpSpam(userId);
        if (!spam.ok) {
          // Предупреждаем не чаще раза в 2 с, чтобы ответ сам не стал флудом
          const now = Date.now();
          if (now - (bumpNotified.get(userId) ?? 0) > 2000) {
            bumpNotified.set(userId, now);
            ws.send(JSON.stringify({ t: 'bump_blocked', error: 'rate_limit_exceeded', retryIn: spam.retryIn }));
          }
          break;
        }
        if (!takeBump()) break;
        const to = String(ev.to || '');
        const sticker = String(ev.sticker || 'star').slice(0, 40);
        // Кинуть можно только свой стикер (стартовые есть у всех)
        if (stickerInfo(sticker) && (await relation(userId, to)) === 'friend' && (await owns(userId, sticker))) {
          const count = Math.min(30, Math.max(1, num(ev.count, 1)));
          const combo = Math.min(9999, Math.max(1, Math.floor(num(ev.combo, 1))));
          sendTo(to, { t: 'bump', from: userId, sticker, count, combo });
          await rewardBump(userId);
        }
        break;
      }
    }
  };

  const cleanup = async () => {
    clearInterval(heartbeat);
    watchUntil.delete(ws);
    set!.delete(ws);
    if (set!.size === 0) {
      // Пустое множество убираем сразу и синхронно: иначе в sockets оставалась бы запись о каждом, кто хоть раз заходил,
      // и фоновая чистка (sockets.has) никогда не выбрасывала бы из памяти их точки, фильтры и счётчики
      if (sockets.get(userId) === set) sockets.delete(userId);
      const ts = Date.now();
      await run('UPDATE users SET last_seen = ? WHERE id = ?', [ts, userId]);
      await flushLocation(userId, true);
      // Пока шли запросы, человек мог уже переподключиться (смена сети) — тогда друзьям «ушёл» не говорим,
      // иначе он остался бы для них офлайн, хотя сокет открыт
      if (isOnline(userId)) return;
      // Призрак не сообщает друзьям, когда он в сети и когда ушёл
      if (!(await isGhostCached(userId))) await sendToFriends(userId, { t: 'presence', userId, online: false, lastSeen: ts });
    }
  };
  ws.on('close', () => cleanup().catch(logError));
  ws.on('error', () => ws.terminate());

  const now = Date.now();
  await run('UPDATE users SET last_seen = ? WHERE id = ?', [now, userId]);
  if (cameOnline && !(await isGhostCached(userId))) await sendToFriends(userId, { t: 'presence', userId, online: true, lastSeen: now });
  await wakeFriends(userId);
  const online: string[] = [];
  for (const id of await friendIds(userId)) if (isOnline(id) && !(await isGhostCached(id))) online.push(id);
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ t: 'hello', online }));
}

// Что уже записано в БД — чтобы не писать одно и то же каждые 30 секунд.
// Бесплатная база (Neon) засыпает, только если к ней никто не обращается.
const flushed = new Map<string, LiveLocation>();

async function flushLocation(userId: string, force = false) {
  const l = liveLocations.get(userId);
  if (!l) return;
  const prev = flushed.get(userId);
  if (prev === l) return;
  // Заряд и молнию сохраняем сразу: по ним друзья понимают, жив ли телефон, даже когда он спит
  const batteryChanged = !prev || prev.battery !== l.battery || prev.charging !== l.charging;
  // Пишем, если сдвинулся больше чем на 25 м, прошло 5 минут, сменился заряд или человек ушёл из сети
  if (!force && !batteryChanged && prev && metersBetween(prev, l) < 25 && l.at - prev.at < 5 * 60 * 1000) return;
  await run(
    'UPDATE users SET lat = ?, lng = ?, accuracy = ?, speed = ?, heading = ?, battery = ?, charging = ?, loc_at = ? WHERE id = ?',
    [l.lat, l.lng, l.accuracy, l.speed, l.heading, l.battery, l.charging ? 1 : 0, l.at, userId]
  );
  flushed.set(userId, l);
  geoStats.dbWrites++;
}

/** Аккаунт удалён — забываем его координаты, чтобы не писать их в БД */
export function forgetUser(userId: string) {
  liveLocations.delete(userId);
  flushed.delete(userId);
  candidates.delete(userId);
  locDay.delete(userId);
  filters.delete(userId);
  spoofSeen.delete(userId);
  forgetAttest(userId);
  lastWatchPost.delete(userId);
  leaseWoke.delete(userId);
  pinged.delete(userId);
  pingedDemand.delete(userId);
}

/**
 * Сессия закончилась: закрываем её сокеты. Без token — все сокеты человека («выйти на всех устройствах»).
 * Клиент получает session:revoked и выходит из аккаунта
 */
export function closeSessions(userId: string, token?: string) {
  for (const ws of sockets.get(userId) ?? []) {
    if (token && socketToken.get(ws) !== token) continue;
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ t: 'session:revoked' }));
    ws.close(4001, 'session ended');
  }
}

export async function flushAllLocations(force = false) {
  for (const id of liveLocations.keys()) await flushLocation(id, force);
}

setInterval(() => flushAllLocations().catch(logError), 30000);

export function closeAll() {
  for (const set of sockets.values()) for (const ws of set) ws.close();
}
