// Защита API: IP клиента, лимиты частоты и проверка загружаемых файлов.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { BlockList, isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';

// ---------- IP клиента ----------

// Прод стоит за Cloudflare → Render: настоящий адрес — в CF-Connecting-IP, Cloudflare сам его перезаписывает,
// поэтому по умолчанию ему доверяем (TRUST_CF_HEADER=0 выключает). X-Forwarded-For не берём: его подставляет клиент.
// Строгий режим CF_STRICT=1: верим заголовку, только если соединение пришло с адреса Cloudflare
// или с секретным заголовком шлюза (CF_PROXY_SECRET) — для случая, когда Render закрыт от прямых обращений.
const TRUST_CF = process.env.TRUST_CF_HEADER !== '0';
const CF_STRICT = process.env.CF_STRICT === '1';
const CF_PROXY_SECRET = (process.env.CF_PROXY_SECRET || '').trim();
const CF_PROXY_SECRET_HEADER = (process.env.CF_PROXY_SECRET_HEADER || 'x-glow-proxy-secret').toLowerCase();
const IP_SALT = process.env.IP_SALT || 'glow-ip';

// Официальные диапазоны Cloudflare (IPv4 и IPv6) для строгого режима CF_STRICT=1.
const CLOUDFLARE_CIDRS: [string, number][] = [
  ['173.245.48.0', 20], ['103.21.244.0', 22], ['103.22.200.0', 22], ['103.31.4.0', 22],
  ['141.101.64.0', 18], ['108.162.192.0', 18], ['190.93.240.0', 20], ['188.114.96.0', 20],
  ['197.234.240.0', 22], ['198.41.128.0', 17], ['162.158.0.0', 15], ['104.16.0.0', 13],
  ['104.24.0.0', 14], ['172.64.0.0', 13], ['131.0.72.0', 22],
  ['2400:cb00::', 32], ['2606:4700::', 32], ['2803:f800::', 32], ['2405:b500::', 32],
  ['2405:8100::', 32], ['2a06:98c0::', 29], ['2c0f:f248::', 32]
];
const cloudflare = new BlockList();
for (const [network, prefix] of CLOUDFLARE_CIDRS) {
  cloudflare.addSubnet(network, prefix, network.includes(':') ? 'ipv6' : 'ipv4');
}

function normalizeIp(raw: string | undefined): string {
  let ip = (raw || '').trim();
  if (!ip) return '';
  if (ip.startsWith('[')) {
    const end = ip.indexOf(']');
    if (end > 0) ip = ip.slice(1, end);
  }
  const zone = ip.indexOf('%');
  if (zone >= 0) ip = ip.slice(0, zone);
  if (ip.toLowerCase().startsWith('::ffff:')) ip = ip.slice(7);
  return ip;
}

function isCloudflarePeer(req: FastifyRequest) {
  const peer = normalizeIp(req.socket.remoteAddress);
  const version = isIP(peer);
  if (version === 4) return cloudflare.check(peer, 'ipv4');
  if (version === 6) return cloudflare.check(peer, 'ipv6');
  return false;
}

/** Секрет шлюза: позволяет доверять CF-Connecting-IP и когда Render видит не адрес Cloudflare */
function proxySecretMatches(req: FastifyRequest) {
  if (!CF_PROXY_SECRET) return false;
  const raw = req.headers[CF_PROXY_SECRET_HEADER];
  const got = Array.isArray(raw) ? raw[0] : raw;
  if (typeof got !== 'string' || !got) return false;
  const a = Buffer.from(got);
  const b = Buffer.from(CF_PROXY_SECRET);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function clientIp(req: FastifyRequest) {
  const peer = normalizeIp(req.socket.remoteAddress || req.ip);
  if (TRUST_CF) {
    const raw = req.headers['cf-connecting-ip'];
    const candidate = normalizeIp(Array.isArray(raw) ? raw[0] : raw);
    if (candidate && isIP(candidate) && (!CF_STRICT || isCloudflarePeer(req) || proxySecretMatches(req))) return candidate;
  }
  return peer;
}

/** Свой компьютер (тесты, локальный сервер) — только по прямому TCP-адресу, не по заголовку */
export function isLoopback(ip: string) {
  return ip === '127.0.0.1' || ip === '::1' || ip === 'localhost';
}

/** Локальный лимит можно не считать только для настоящего loopback-соединения без CF-заголовка */
export function isLocalPeer(req: FastifyRequest) {
  const peer = normalizeIp(req.socket.remoteAddress);
  // Даже доверенный CF-Connecting-IP: 127.0.0.1 не делает запрос локальным
  return isLoopback(peer) && req.headers['cf-connecting-ip'] === undefined;
}

/** Сам IP в базе не храним — только его отпечаток */
export function ipHash(ip: string) {
  return createHmac('sha256', IP_SALT).update(ip).digest('base64url').slice(0, 22);
}

// ---------- лимиты частоты ----------

interface Bucket {
  tokens: number;
  at: number;
}

export interface Rule {
  /** Сколько запросов можно подряд */
  burst: number;
  /** За какое время ведро наполняется заново, мс */
  per: number;
}

// Ведро с токенами: burst запросов сразу, дальше — равномерно burst штук за per мс
const buckets = new Map<string, Bucket & { rule: Rule }>();
const MAX_BUCKETS = 100_000;
let lastSweepAt = 0;

/** Можно ли сейчас (и сразу списать попытку). Возвращает 0 или сколько мс подождать */
export function take(rule: Rule, key: string, cost = 1) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b) {
    // Не очищаем всю таблицу: иначе поток уникальных IP сбрасывает защиту всем.
    // Если после удаления только полностью восстановившихся ведер места нет — fail closed.
    if (buckets.size >= MAX_BUCKETS) {
      // Не сканируем 100k ведер на каждый новый IP: не чаще раза в секунду
      if (now - lastSweepAt >= 1000) sweep();
      if (buckets.size >= MAX_BUCKETS) return rule.per;
    }
    b = { tokens: rule.burst, at: now, rule };
    buckets.set(key, b);
  } else {
    b.tokens = Math.min(rule.burst, b.tokens + ((now - b.at) * rule.burst) / rule.per);
    b.at = now;
  }
  if (b.tokens < cost) return Math.ceil(((cost - b.tokens) * rule.per) / rule.burst);
  b.tokens -= cost;
  return 0;
}

/** Только посмотреть, не тратя попытку (например, неудачные входы считаем отдельно) */
export function blocked(rule: Rule, key: string) {
  const b = buckets.get(key);
  if (!b) return false;
  const tokens = Math.min(rule.burst, b.tokens + ((Date.now() - b.at) * rule.burst) / rule.per);
  return tokens < 1;
}

/** Ведра, которые уже наполнились, ничего не помнят — их можно выбросить по TTL правила */
function sweep() {
  const now = Date.now();
  lastSweepAt = now;
  for (const [k, b] of buckets) if (now - b.at >= b.rule.per) buckets.delete(k);
}
setInterval(sweep, 60_000).unref();

const MIN = 60_000;
const HOUR = 60 * MIN;

export const RULES = {
  /** Все запросы к API с одного IP */
  ip: { burst: 300, per: MIN },
  /** Попытки входа с одного IP */
  loginIp: { burst: 30, per: 15 * MIN },
  /** Неудачные входы в один аккаунт */
  loginFail: { burst: 10, per: 15 * MIN },
  loginFailAll: { burst: 50, per: 15 * MIN },
  /** Регистрации с одного IP подряд (сверх этого — суточный лимит в базе) */
  registerIp: { burst: 3, per: 10 * MIN },
  /** Точки по HTTP из фоновой службы */
  location: { burst: 6, per: 6_000 },
  friendRequest: { burst: 30, per: HOUR },
  friendPush: { burst: 1, per: 12 * HOUR },
  message: { burst: 30, per: MIN },
  react: { burst: 60, per: MIN },
  upload: { burst: 30, per: HOUR },
  search: { burst: 30, per: MIN },
  place: { burst: 60, per: MIN },
  /** Промахи кэша города: общая очередь Nominatim одна на всех, один человек не должен её занять */
  placeMiss: { burst: 15, per: MIN },
  pushRegister: { burst: 10, per: HOUR },
  /** Новые сокеты с одного IP (переподключения после обрыва сети укладываются с запасом) */
  wsConnect: { burst: 30, per: MIN },
  /** Ручная точка («поставь себя на карту»): прыжков без проверки скорости */
  manualJump: { burst: 10, per: HOUR },
  profile: { burst: 30, per: MIN },
  gift: { burst: 20, per: MIN }
} satisfies Record<string, Rule>;

// ---------- суточный объём загрузок ----------

const UPLOAD_BYTES_PER_DAY = Number(process.env.UPLOAD_MB_PER_DAY || 60) * 1024 * 1024;
const uploaded = new Map<string, { day: string; bytes: number }>();

/** Хватает ли суточной квоты; если да — сразу записываем объём */
export function takeUploadQuota(userId: string, bytes: number) {
  const day = new Date().toISOString().slice(0, 10);
  let u = uploaded.get(userId);
  if (!u || u.day !== day) {
    if (uploaded.size > 50_000) uploaded.clear();
    u = { day, bytes: 0 };
    uploaded.set(userId, u);
  }
  if (u.bytes + bytes > UPLOAD_BYTES_PER_DAY) return false;
  u.bytes += bytes;
  return true;
}

// ---------- файлы ----------

/** Что можно загружать: только эти типы и с правильной «подписью» в начале файла */
export const MEDIA_TYPES: Record<string, { ext: string; magic: (b: Buffer) => boolean }> = {
  'image/jpeg': { ext: 'jpg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/png': { ext: 'png', magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/webp': { ext: 'webp', magic: (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' },
  'image/gif': { ext: 'gif', magic: (b) => /^GIF8[79]a$/.test(b.toString('latin1', 0, 6)) },
  'audio/webm': { ext: 'webm', magic: (b) => b.readUInt32BE(0) === 0x1a45dfa3 },
  'audio/ogg': { ext: 'ogg', magic: (b) => b.toString('latin1', 0, 4) === 'OggS' },
  'audio/mp4': { ext: 'm4a', magic: (b) => b.toString('latin1', 4, 8) === 'ftyp' },
  'audio/x-m4a': { ext: 'm4a', magic: (b) => b.toString('latin1', 4, 8) === 'ftyp' },
  'audio/mpeg': { ext: 'mp3', magic: (b) => b.toString('latin1', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) },
  'audio/aac': { ext: 'aac', magic: (b) => b[0] === 0xff && (b[1] & 0xf6) === 0xf0 }
};

/** Отдавать ли файл как есть (картинка или звук) или только скачиванием */
export function safeMediaType(mime: string) {
  return Object.prototype.hasOwnProperty.call(MEDIA_TYPES, mime);
}

/** Заголовки для любого загруженного файла: браузер не угадывает тип и не выполняет скрипты внутри */
export const MEDIA_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox",
  'Cross-Origin-Resource-Policy': 'cross-origin'
};

// ---------- веб-версия ----------

// Карта грузит тайлы и шрифты с внешних серверов, а её воркер живёт в blob: — остальное только своё
export const PAGE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https:",
  "media-src 'self' data: blob: https:",
  "connect-src 'self' https: wss: data: blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');
