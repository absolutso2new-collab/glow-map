import initSqlJs, { Database, SqlValue } from 'sql.js';
import pg from 'pg';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.DATA_DIR || join(here, '../data');
const DB_PATH = join(DATA_DIR, 'glow-v2.db');

// Если задан DATABASE_URL — работаем с Postgres (бесплатный хостинг без диска),
// иначе — SQLite-файл в DATA_DIR, как раньше.
// sslmode=require pg и так понимает как verify-full, но иначе пишет в лог пугающее предупреждение
const DATABASE_URL = process.env.DATABASE_URL?.trim().replace(/sslmode=(require|prefer|verify-ca)\b/, 'sslmode=verify-full');
export const usePg = !!DATABASE_URL;

let db: Database;
let pool: pg.Pool;
let dirty = false;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  pass_hash TEXT NOT NULL,
  avatar TEXT,
  color TEXT NOT NULL DEFAULT '#FF3E9A',
  bio TEXT NOT NULL DEFAULT '',
  ghost INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  lat REAL, lng REAL, accuracy REAL, speed REAL, heading REAL,
  battery INTEGER, charging INTEGER, loc_at INTEGER
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS friendships (
  a TEXT NOT NULL,
  b TEXT NOT NULL,
  status TEXT NOT NULL,
  requester TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (a, b)
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  body TEXT NOT NULL,
  meta TEXT,
  reactions TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  read_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_messages_pair ON messages(from_id, to_id, id);
CREATE INDEX IF NOT EXISTS idx_messages_to ON messages(to_id, read_at);
CREATE TABLE IF NOT EXISTS owned_stickers (
  user_id TEXT NOT NULL,
  sticker_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (user_id, sticker_id)
);
CREATE TABLE IF NOT EXISTS star_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  amount INTEGER NOT NULL,
  day TEXT NOT NULL,
  ref TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_star_events ON star_events(user_id, day, reason);
CREATE UNIQUE INDEX IF NOT EXISTS idx_star_once ON star_events(user_id, reason, ref);
CREATE TABLE IF NOT EXISTS gifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL,
  gift_id TEXT NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  anonymous INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gifts_to ON gifts(to_id, id);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  image TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_posts_user ON posts(user_id, id);
CREATE TABLE IF NOT EXISTS user_avatars (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  url TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_user_avatars_user ON user_avatars(user_id, id);
CREATE TABLE IF NOT EXISTS places (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, kind)
);
CREATE TABLE IF NOT EXISTS push_tokens (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_user ON push_tokens(user_id);
`;

const PG_SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  pass_hash TEXT NOT NULL,
  avatar TEXT,
  color TEXT NOT NULL DEFAULT '#FF3E9A',
  bio TEXT NOT NULL DEFAULT '',
  ghost INTEGER NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  last_seen BIGINT NOT NULL,
  lat DOUBLE PRECISION, lng DOUBLE PRECISION, accuracy DOUBLE PRECISION,
  speed DOUBLE PRECISION, heading DOUBLE PRECISION,
  battery INTEGER, charging INTEGER, loc_at BIGINT
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS friendships (
  a TEXT NOT NULL,
  b TEXT NOT NULL,
  status TEXT NOT NULL,
  requester TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (a, b)
);
CREATE TABLE IF NOT EXISTS messages (
  id BIGSERIAL PRIMARY KEY,
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  body TEXT NOT NULL,
  meta TEXT,
  reactions TEXT NOT NULL DEFAULT '{}',
  created_at BIGINT NOT NULL,
  read_at BIGINT
);
CREATE INDEX IF NOT EXISTS idx_messages_pair ON messages(from_id, to_id, id);
CREATE INDEX IF NOT EXISTS idx_messages_to ON messages(to_id, read_at);
CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  bytes BYTEA NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS owned_stickers (
  user_id TEXT NOT NULL,
  sticker_id TEXT NOT NULL,
  at BIGINT NOT NULL,
  PRIMARY KEY (user_id, sticker_id)
);
CREATE TABLE IF NOT EXISTS star_events (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  amount INTEGER NOT NULL,
  day TEXT NOT NULL,
  ref TEXT,
  at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_star_events ON star_events(user_id, day, reason);
CREATE UNIQUE INDEX IF NOT EXISTS idx_star_once ON star_events(user_id, reason, ref);
CREATE TABLE IF NOT EXISTS gifts (
  id BIGSERIAL PRIMARY KEY,
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL,
  gift_id TEXT NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  anonymous INTEGER NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gifts_to ON gifts(to_id, id);
CREATE TABLE IF NOT EXISTS posts (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  image TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_posts_user ON posts(user_id, id);
CREATE TABLE IF NOT EXISTS user_avatars (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  url TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_user_avatars_user ON user_avatars(user_id, id);
CREATE TABLE IF NOT EXISTS places (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, kind)
);
CREATE TABLE IF NOT EXISTS push_tokens (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_user ON push_tokens(user_id);
`;

// BIGINT (время в мс, id, COUNT) приходит из pg строкой — превращаем обратно в число
const INT8_OID = 20;
const pgTypes = {
  getTypeParser: ((oid: number, format?: any) =>
    oid === INT8_OID ? (v: string) => Number(v) : pg.types.getTypeParser(oid, format)) as typeof pg.types.getTypeParser
};

export async function openDb() {
  if (usePg) {
    pool = new pg.Pool({ connectionString: DATABASE_URL, types: pgTypes, max: 5, idleTimeoutMillis: 30000 });
    // Neon усыпляет базу и рвёт простаивающие соединения — это не повод падать
    pool.on('error', (err) => console.warn('Postgres: соединение закрыто:', err.message));
    await pool.query(PG_SCHEMA);
    await migrate();
    console.log(`DB: Postgres (${new URL(DATABASE_URL!).host})`);
    return;
  }
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
  const SQL = await initSqlJs();
  db = existsSync(DB_PATH) ? new SQL.Database(readFileSync(DB_PATH)) : new SQL.Database();
  db.exec(SCHEMA);
  await migrate();
  persist();
  setInterval(() => dirty && persist(), 2000);
  console.log(`DB: ${DB_PATH}`);
}

// Колонки, появившиеся после первых версий: добавляем в уже существующие базы
const USER_COLUMNS: [string, string][] = [
  ['stars', 'INTEGER NOT NULL DEFAULT 0'],
  ['theme', 'TEXT'],
  ['tail', 'TEXT'],
  // Звёзды за регистрацию и друзей: тратить можно, дарить другим — нет
  ['bonus', 'INTEGER NOT NULL DEFAULT 0'],
  // Отпечаток IP при регистрации (сам адрес не храним) — лимит аккаунтов с одного IP в сутки
  ['reg_ip', 'TEXT'],
  // В сколько разных дней человек присылал точки — «живой» ли аккаунт
  ['loc_days', 'INTEGER NOT NULL DEFAULT 0'],
  ['loc_day', 'TEXT']
];

// Фон и узор NFT-подарка: выпадают при дарении (у старых подарков пусто — рисуются как раньше).
// serial — номер экземпляра у подарков с ограниченным тиражом (уникален: двое не займут одно место)
const GIFT_COLUMNS: [string, string][] = [
  ['backdrop', 'TEXT'],
  ['symbol', 'TEXT'],
  ['serial', 'INTEGER']
];

// Срок жизни сессии; у старых сессий пусто — срок появится при первом же запросе
const SESSION_COLUMNS: [string, string][] = [['expires_at', usePg ? 'BIGINT' : 'INTEGER']];

async function migrate() {
  const tables: [string, [string, string][]][] = [
    ['users', USER_COLUMNS],
    ['gifts', GIFT_COLUMNS],
    ['sessions', SESSION_COLUMNS]
  ];
  for (const [table, cols] of tables) {
    if (usePg) {
      for (const [name, type] of cols) await pool.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${name} ${type}`);
      continue;
    }
    const have = new Set((db.exec(`PRAGMA table_info(${table})`)[0]?.values ?? []).map((r) => String(r[1])));
    for (const [name, type] of cols) if (!have.has(name)) db.run(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  }
  const extra = [
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_gift_serial ON gifts(gift_id, serial)',
    'CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)',
    'CREATE INDEX IF NOT EXISTS idx_users_reg_ip ON users(reg_ip)',
    // Дружба ищется и по a, и по b (PRIMARY KEY покрывает только a); чистка просроченных сессий и удаление аккаунта
    'CREATE INDEX IF NOT EXISTS idx_friendships_b ON friendships(b)',
    'CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at)',
    'CREATE INDEX IF NOT EXISTS idx_gifts_from ON gifts(from_id)',
    // Кто уже присылал точки до 3.13 — один «живой» день уже есть
    'UPDATE users SET loc_days = 1 WHERE loc_days = 0 AND loc_at IS NOT NULL'
  ];
  for (const sql of extra) {
    if (usePg) await pool.query(sql);
    else db.run(sql);
  }
}

export function persist() {
  if (!db) return;
  const tmp = DB_PATH + '.tmp';
  writeFileSync(tmp, Buffer.from(db.export()));
  renameSync(tmp, DB_PATH);
  dirty = false;
}

export async function closeDb() {
  if (usePg) await pool?.end();
  else persist();
}

type Params = SqlValue[];

// `?` → `$1, $2, …` (знаки вопроса внутри '...' не трогаем)
function toPg(sql: string) {
  let n = 0;
  return sql.replace(/'(?:[^']|'')*'|\?/g, (m) => (m === '?' ? `$${++n}` : m));
}

export async function all<T = Record<string, any>>(sql: string, params: Params = []): Promise<T[]> {
  if (usePg) return (await pool.query(toPg(sql), params)).rows as T[];
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) rows.push(stmt.getAsObject() as T);
    return rows;
  } finally {
    stmt.free();
  }
}

export async function get<T = Record<string, any>>(sql: string, params: Params = []): Promise<T | undefined> {
  return (await all<T>(sql, params))[0];
}

export async function run(sql: string, params: Params = []): Promise<{ changes: number }> {
  if (usePg) return { changes: (await pool.query(toPg(sql), params)).rowCount ?? 0 };
  db.run(sql, params);
  dirty = true;
  return { changes: db.getRowsModified() };
}

// INSERT в таблицу с автоинкрементным id; возвращает id новой строки
export async function insert(sql: string, params: Params = []): Promise<number> {
  if (usePg) return Number((await pool.query(toPg(sql) + ' RETURNING id', params)).rows[0].id);
  db.run(sql, params);
  dirty = true;
  return Number(db.exec('SELECT last_insert_rowid()')[0]?.values[0]?.[0] ?? 0);
}

// ---------- медиа в Postgres (на бесплатном хостинге нет постоянного диска) ----------

export async function putMedia(id: string, mime: string, bytes: Buffer) {
  await pool.query('INSERT INTO media (id, mime, bytes, created_at) VALUES ($1, $2, $3, $4)', [id, mime, bytes, Date.now()]);
}

export async function getMedia(id: string): Promise<{ mime: string; bytes: Buffer } | undefined> {
  return (await pool.query('SELECT mime, bytes FROM media WHERE id = $1', [id])).rows[0];
}
