import { all, get } from './db.js';

export interface UserRow {
  id: string;
  username: string;
  name: string;
  pass_hash: string;
  avatar: string | null;
  color: string;
  bio: string;
  ghost: number;
  created_at: number;
  last_seen: number;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  speed: number | null;
  heading: number | null;
  battery: number | null;
  charging: number | null;
  loc_at: number | null;
  stars: number;
  theme: string | null;
  tail: string | null;
  bonus: number;
  reg_ip: string | null;
  loc_days: number;
  loc_day: string | null;
}

export interface LiveLocation {
  lat: number;
  lng: number;
  accuracy: number;
  speed: number;
  heading: number;
  battery: number | null;
  charging: boolean;
  at: number;
}

export interface MessageRow {
  id: number;
  from_id: string;
  to_id: string;
  kind: string;
  body: string;
  meta: string | null;
  reactions: string;
  created_at: number;
  read_at: number | null;
}

export type Relation = 'self' | 'friend' | 'incoming' | 'outgoing' | 'none';

// Свежие координаты держим в памяти и сбрасываем в БД, только когда человек заметно сдвинулся
export const liveLocations = new Map<string, LiveLocation>();

export function pair(x: string, y: string): [string, string] {
  return x < y ? [x, y] : [y, x];
}

export function userById(id: string) {
  return get<UserRow>('SELECT * FROM users WHERE id = ?', [id]);
}

export async function relation(me: string, other: string): Promise<Relation> {
  if (me === other) return 'self';
  const [a, b] = pair(me, other);
  const row = await get<{ status: string; requester: string }>('SELECT status, requester FROM friendships WHERE a = ? AND b = ?', [a, b]);
  if (!row) return 'none';
  if (row.status === 'accepted') return 'friend';
  return row.requester === me ? 'outgoing' : 'incoming';
}

export async function friendIds(userId: string): Promise<string[]> {
  const rows = await all<{ id: string }>(
    `SELECT CASE WHEN a = ? THEN b ELSE a END AS id FROM friendships WHERE (a = ? OR b = ?) AND status = 'accepted'`,
    [userId, userId, userId]
  );
  return rows.map((r) => r.id);
}

// Кэш для горячего пути (локация каждые 3 секунды): друзья и режим призрака без похода в БД.
// Сбрасывается при любом изменении дружбы/профиля; на всякий случай живёт не дольше 5 минут.
const CACHE_MS = 5 * 60 * 1000;
const friendCache = new Map<string, { ids: string[]; at: number }>();
const ghostCache = new Map<string, { ghost: boolean; at: number }>();
const MAX_CACHED_USERS = 20_000;

/** Старые записи (кроме прочитанных повторно) не копим: раз в минуту выбрасываем просроченные, а при переполнении — самые давние */
function trimCaches() {
  const now = Date.now();
  for (const cache of [friendCache, ghostCache] as Map<string, { at: number }>[]) {
    for (const [id, c] of cache) if (now - c.at >= CACHE_MS) cache.delete(id);
    while (cache.size > MAX_CACHED_USERS) cache.delete(cache.keys().next().value as string);
  }
}
setInterval(trimCaches, 60_000).unref();

export async function friendIdsCached(userId: string) {
  const c = friendCache.get(userId);
  if (c && Date.now() - c.at < CACHE_MS) return c.ids;
  const ids = await friendIds(userId);
  friendCache.set(userId, { ids, at: Date.now() });
  return ids;
}

export async function isGhostCached(userId: string) {
  const c = ghostCache.get(userId);
  if (c && Date.now() - c.at < CACHE_MS) return c.ghost;
  const ghost = !!(await userById(userId))?.ghost;
  ghostCache.set(userId, { ghost, at: Date.now() });
  return ghost;
}

export function invalidateFriends(...userIds: string[]) {
  for (const id of userIds) friendCache.delete(id);
}

export function invalidateGhost(userId: string) {
  ghostCache.delete(userId);
}

/** Поля профиля, которые видят другие люди (для запросов, где нужны не все столбцы users) */
export type PublicRow = Pick<UserRow, 'id' | 'username' | 'name' | 'avatar' | 'color' | 'bio' | 'theme' | 'tail' | 'created_at'>;

export function publicUser(u: PublicRow) {
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    avatar: u.avatar,
    color: u.color,
    bio: u.bio,
    theme: parseTheme(u.theme),
    tail: u.tail ?? null,
    createdAt: u.created_at
  };
}

function parseTheme(raw: string | null): string[] | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

export function selfUser(u: UserRow) {
  return { ...publicUser(u), ghost: !!u.ghost, stars: u.stars ?? 0 };
}

export function locationOf(u: UserRow): LiveLocation | null {
  const live = liveLocations.get(u.id);
  if (live) return live;
  if (u.lat == null || u.lng == null) return null;
  return {
    lat: u.lat,
    lng: u.lng,
    accuracy: u.accuracy ?? 0,
    speed: u.speed ?? 0,
    heading: u.heading ?? 0,
    battery: u.battery,
    charging: !!u.charging,
    at: u.loc_at ?? u.last_seen
  };
}

/** Друг глазами друзей. Призрак не отдаёт ни точку, ни «в сети», ни «был недавно» */
export function friendView(u: UserRow, online: boolean) {
  const ghost = !!u.ghost;
  return {
    ...publicUser(u),
    online: ghost ? false : online,
    lastSeen: ghost ? 0 : u.last_seen,
    ghost,
    location: ghost ? null : locationOf(u)
  };
}

export function messageView(m: MessageRow) {
  return {
    id: m.id,
    from: m.from_id,
    to: m.to_id,
    kind: m.kind,
    body: m.body,
    meta: m.meta ? JSON.parse(m.meta) : null,
    reactions: JSON.parse(m.reactions || '{}') as Record<string, string>,
    createdAt: m.created_at,
    readAt: m.read_at
  };
}
