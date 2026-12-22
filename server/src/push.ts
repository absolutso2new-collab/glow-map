// Push-уведомления на телефон через Firebase Cloud Messaging (HTTP v1).
// Ключ сервисного аккаунта лежит только в переменной FIREBASE_SERVICE_ACCOUNT на Render; без неё push просто выключен.
import { createSign } from 'crypto';
import { all, run } from './db.js';

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

function loadAccount(): ServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
  if (!raw) return null;
  try {
    const json = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const acc = JSON.parse(json) as ServiceAccount;
    if (!acc.project_id || !acc.client_email || !acc.private_key) throw new Error('нет project_id / client_email / private_key');
    acc.private_key = acc.private_key.replace(/\n/g, '\n');
    return acc;
  } catch (err) {
    console.warn('Push: FIREBASE_SERVICE_ACCOUNT не читается:', (err as Error).message);
    return null;
  }
}

const account = loadAccount();
export const pushEnabled = !!account;
if (account) console.log(`Push: Firebase (${account.project_id})`);

const b64 = (v: Buffer | string) => Buffer.from(v).toString('base64url');

let cached: { token: string; until: number } | null = null;

async function accessToken(acc: ServiceAccount) {
  if (cached && cached.until > Date.now() + 60_000) return cached.token;
  const uri = acc.token_uri || 'https://oauth2.googleapis.com/token';
  const iat = Math.floor(Date.now() / 1000);
  const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64(
    JSON.stringify({ iss: acc.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: uri, iat, exp: iat + 3600 })
  );
  const sig = createSign('RSA-SHA256').update(`${head}.${claim}`).sign(acc.private_key, 'base64url');
  const res = await fetch(uri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` })
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !data.access_token) throw new Error(`токен Google: ${data.error_description || res.status}`);
  cached = { token: data.access_token, until: Date.now() + (data.expires_in ?? 3600) * 1000 };
  return cached.token;
}

export async function saveToken(userId: string, token: string) {
  // Один телефон = один токен; если на нём зашёл другой аккаунт, токен переезжает к нему
  await run(
    'INSERT INTO push_tokens (token, user_id, created_at) VALUES (?, ?, ?) ON CONFLICT (token) DO UPDATE SET user_id = excluded.user_id',
    [token, userId, Date.now()]
  );
}

export async function dropToken(userId: string, token: string) {
  await run('DELETE FROM push_tokens WHERE token = ? AND user_id = ?', [token, userId]);
}

export async function dropUserTokens(userId: string) {
  await run('DELETE FROM push_tokens WHERE user_id = ?', [userId]);
}

export interface PushMessage {
  title: string;
  body: string;
  /** Что открыть по нажатию: чат с этим другом */
  friendId?: string;
  type: 'msg' | 'friend' | 'gift';
}

async function sendOne(acc: ServiceAccount, token: string, m: PushMessage) {
  const res = await fetch(`${process.env.FCM_BASE || 'https://fcm.googleapis.com'}/v1/projects/${acc.project_id}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken(acc)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        token,
        notification: { title: m.title, body: m.body },
        data: { type: m.type, ...(m.friendId ? { friendId: m.friendId } : {}) },
        android: {
          priority: 'HIGH',
          notification: { channel_id: 'messages', sound: 'default', ...(m.friendId ? { tag: `${m.type}:${m.friendId}` } : {}) }
        }
      }
    })
  });
  if (res.ok) return;
  const text = await res.text();
  // Токен умер (приложение удалили или данные очистили) — забываем его
  if (res.status === 404 || /UNREGISTERED|INVALID_ARGUMENT/.test(text)) {
    await run('DELETE FROM push_tokens WHERE token = ?', [token]);
    return;
  }
  console.warn(`Push: FCM ${res.status}: ${text.slice(0, 200)}`);
}

/**
 * «Тихий» push только с данными: без баннера и звука. Телефон просыпается и сам решает, что сделать
 * (type=locate — прислать свежую точку и заряд). TTL короткий: устаревшая просьба никому не нужна
 */
export async function pushData(userId: string, data: Record<string, string>) {
  if (!account) return;
  try {
    const rows = await all<{ token: string }>('SELECT token FROM push_tokens WHERE user_id = ?', [userId]);
    await Promise.all(
      rows.map(async ({ token }) => {
        const res = await fetch(`${process.env.FCM_BASE || 'https://fcm.googleapis.com'}/v1/projects/${account.project_id}/messages:send`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${await accessToken(account)}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: { token, data, android: { priority: 'HIGH', ttl: '30s' } } })
        });
        if (res.ok) return;
        const text = await res.text();
        if (res.status === 404 || /UNREGISTERED/.test(text)) await run('DELETE FROM push_tokens WHERE token = ?', [token]);
      })
    );
  } catch (err) {
    console.warn('Push:', (err as Error).message);
  }
}

/**
 * «Друг открыл карту»: тихая просьба проснуться и прислать точку с зарядом.
 * watchLeaseSec — сколько секунд после получения команды телефон имеет право держать точный GPS.
 * Если поле не пришло (старые сборки), служба работает по прежнему одноразовому locate.
 */
export async function pushLocate(userId: string, watchLeaseSec = 0) {
  const data: Record<string, string> = { type: 'locate' };
  if (watchLeaseSec > 0) data.watchLeaseSec = String(Math.round(watchLeaseSec));
  await pushData(userId, data);
}

/** Отправляет push на все телефоны пользователя; ошибки не пробрасываем — сообщение уже доставлено по сокету/в БД */
export async function pushTo(userId: string, m: PushMessage) {
  if (!account) return;
  try {
    const rows = await all<{ token: string }>('SELECT token FROM push_tokens WHERE user_id = ?', [userId]);
    await Promise.all(rows.map((r) => sendOne(account, r.token, m).catch((err) => console.warn('Push:', (err as Error).message))));
  } catch (err) {
    console.warn('Push:', (err as Error).message);
  }
}
