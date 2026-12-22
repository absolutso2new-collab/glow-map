// Ловушка для тех, кто ищет «служебные» входы: три приманочных адреса и два приманочных события сокета.
// Обычный клиент Glow о них не знает и никогда не вызывает. Любой, кто пришёл сюда, попадает в flaggedTamperers
// и получает медленные ответы без единого изменения в базе (tarpit). Паузы не блокируют сервер: это обычный таймер,
// а число одновременных «застрявших» ограничено, чтобы ловушка сама не стала способом забить сервер.
import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { clientIp, ipHash } from './security.js';

const TTL_MS = 30 * 60 * 1000;
const MAX_FLAGGED = 20_000;
const MAX_STUCK = Number(process.env.HONEYPOT_MAX_STUCK || 200);

export interface Flag {
  firstAt: number;
  lastAt: number;
  hits: number;
  /** Что именно трогал: адреса и события, без повторов */
  sources: string[];
}

/** Кто попался: ключи вида user:<id> и ip:<отпечаток>. Записи живут 30 минут и чистятся сами */
export const flaggedTamperers = new Map<string, Flag>();

setInterval(() => {
  const now = Date.now();
  for (const [key, f] of flaggedTamperers) if (now - f.lastAt > TTL_MS) flaggedTamperers.delete(key);
}, 60_000).unref();

export function flagTamperer(who: { userId?: string | null; ip?: string | null }, source: string) {
  const now = Date.now();
  const keys: string[] = [];
  if (who.userId) keys.push(`user:${who.userId}`);
  if (who.ip) keys.push(`ip:${ipHash(who.ip)}`);
  for (const key of keys) {
    let f = flaggedTamperers.get(key);
    if (!f) {
      if (flaggedTamperers.size >= MAX_FLAGGED) flaggedTamperers.delete(flaggedTamperers.keys().next().value as string);
      f = { firstAt: now, lastAt: now, hits: 0, sources: [] };
      flaggedTamperers.set(key, f);
    }
    f.lastAt = now;
    f.hits++;
    if (!f.sources.includes(source) && f.sources.length < 20) f.sources.push(source);
  }
  console.warn(`[honeypot] ${source} ${keys.join(' ') || 'аноним'}`);
}

/** Пауза ловушки; в тестах HONEYPOT_DELAY_MS=10 сокращает все паузы разом */
export const honeypotDelay = (ms: number) => {
  const forced = process.env.HONEYPOT_DELAY_MS;
  return forced !== undefined && forced !== '' && Number.isFinite(Number(forced)) ? Number(forced) : ms;
};

let stuck = 0;

/**
 * Подождать ms, не занимая event-loop. Если «застрявших» уже слишком много или человек сам оборвал запрос,
 * ждать не будем — ловушка не должна становиться нагрузкой на сервер
 */
export function tarpit(ms: number, onAbort?: (cancel: () => void) => void): Promise<void> {
  const wait = honeypotDelay(ms);
  if (wait <= 0 || stuck >= MAX_STUCK) return Promise.resolve();
  stuck++;
  return new Promise((resolve) => {
    let finished = false;
    const done = () => {
      // Таймер и close могут сработать одновременно; декремент должен быть ровно один
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      stuck--;
      resolve();
    };
    const timer = setTimeout(done, wait);
    onAbort?.(done);
  });
}

const hex = (bytes = 16) => randomBytes(bytes).toString('hex');

async function whoIs(req: FastifyRequest, userByToken: (t: string) => Promise<{ id: string } | undefined>) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  let userId: string | null = null;
  if (token && token.length <= 200) {
    try {
      userId = (await userByToken(token))?.id ?? null;
    } catch {
      /* ловушка не должна падать из-за базы */
    }
  }
  // Свой компьютер (тесты, локальный сервер) тоже записываем — иначе ловушку нечем проверить
  return { userId, ip: clientIp(req) || null };
}

/**
 * Три шага, каждый «почти получился» и отправляет дальше по кругу:
 *   stars-sync → quorum/verify-challenge → admin/mint-commit → (сброс на шаг 1)
 * Ничего из этого не трогает базу и не проверяет настоящие права.
 */
export function registerHoneypot(app: FastifyInstance, userByToken: (t: string) => Promise<{ id: string } | undefined>) {
  const methods = ['GET', 'POST'] as const;
  const track = async (req: FastifyRequest, step: number, ms: number) => {
    const who = await whoIs(req, userByToken);
    const extras = [req.headers['x-zk-quorum-proof'] ? 'proof' : '', req.headers['x-vault-handshake-step'] ? 'handshake' : ''].filter(Boolean);
    flagTamperer(who, `http:step${step}${extras.length ? ':' + extras.join('+') : ''}`);
    await tarpit(ms, (cancel) => req.raw.once('close', cancel));
  };

  app.route({
    method: [...methods],
    url: '/api/internal/debug/stars-sync',
    handler: async (req, reply) => {
      await track(req, 1, 3500);
      return reply.code(202).send({
        ok: false,
        step: 1,
        nextEndpoint: '/api/internal/quorum/verify-challenge',
        requiredHeader: 'X-ZK-Quorum-Proof',
        challengeSeed: hex(),
        message: 'Step 1 accepted. Submit ZK matrix proof to quorum endpoint within 30s.'
      });
    }
  });

  app.route({
    method: [...methods],
    url: '/api/internal/quorum/verify-challenge',
    handler: async (req, reply) => {
      await track(req, 2, 4500);
      return reply.code(202).send({
        ok: false,
        step: 2,
        nextEndpoint: '/api/internal/admin/mint-commit',
        requiredHeader: 'X-Vault-Handshake-Step',
        sessionTicket: hex(),
        message: 'Quorum signature partial match (7/8). Finalize commit with rotated matrix.'
      });
    }
  });

  app.route({
    method: [...methods],
    url: '/api/internal/admin/mint-commit',
    handler: async (req, reply) => {
      await track(req, 3, 5000);
      return reply.code(409).send({
        ok: false,
        code: 'MATRIX_DRIFT_DETECTED',
        resetTo: '/api/internal/debug/stars-sync',
        expectedNonceOffset: 16,
        message: 'Clock drift in round 4 matrix. Re-initialize sync from step 1 with updated seed.'
      });
    }
  });
}
