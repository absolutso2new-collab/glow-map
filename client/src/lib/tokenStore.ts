// Где лежит токен сессии.
//  - ПК (exe): зашифрован через safeStorage (DPAPI Windows) в папке приложения;
//  - Android: EncryptedSharedPreferences (ключ в Android Keystore);
//  - браузер: localStorage — другого хранилища у веб-версии нет.
// До 3.13 токен лежал открыто в localStorage: при первом запуске он тихо переезжает в защищённое хранилище,
// а открытая копия удаляется — заново входить не нужно.
import { Capacitor, registerPlugin } from '@capacitor/core';

const LEGACY_KEY = 'glow:token';

interface SecureBackend {
  get(): Promise<string | null>;
  /** false — защищённое хранилище недоступно, токен остаётся в localStorage */
  set(token: string | null): Promise<boolean>;
}

interface GlowSecurePlugin {
  /** Отпечаток подписи APK (SHA-256) и признаки взлома/подмены GPS (битовая маска) */
  attest(): Promise<{ sig: string; env: number }>;
  get(o: { key: string }): Promise<{ value: string | null; ok: boolean }>;
  set(o: { key: string; value: string | null }): Promise<{ ok: boolean }>;
}

function desktopBackend(): SecureBackend | null {
  const d = (window as unknown as { glowDesktop?: { tokenGet?: () => Promise<string | null>; tokenSet?: (t: string | null) => Promise<boolean> } })
    .glowDesktop;
  if (!d?.tokenGet || !d.tokenSet) return null;
  return { get: () => d.tokenGet!(), set: (t) => d.tokenSet!(t) };
}

function androidBackend(): SecureBackend | null {
  if (Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable('GlowSecure')) return null;
  const plugin = registerPlugin<GlowSecurePlugin>('GlowSecure');
  // Не ждём: проверка идёт в фоне, первые запросы могут уйти без отпечатка, дальше он едет в каждом
  void plugin
    .attest()
    .then((r) => {
      if (r?.sig) attest = { sig: r.sig, env: r.env | 0 };
    })
    .catch(() => undefined);
  return {
    get: async () => {
      const r = await plugin.get({ key: 'token' });
      if (!r.ok) throw new Error('secure storage unavailable');
      return r.value;
    },
    set: async (t) => (await plugin.set({ key: 'token', value: t })).ok
  };
}

let attest: { sig: string; env: number } | null = null;
let backend: SecureBackend | null = null;
let token: string | null = null;

function legacyGet() {
  try {
    return localStorage.getItem(LEGACY_KEY);
  } catch {
    return null;
  }
}
function legacySet(t: string | null) {
  try {
    if (t) localStorage.setItem(LEGACY_KEY, t);
    else localStorage.removeItem(LEGACY_KEY);
  } catch {
    /* хранилище недоступно */
  }
}

/** Достаём токен до первого экрана (и переносим старый из localStorage) */
export async function initToken() {
  backend = desktopBackend() ?? androidBackend();
  const legacy = legacyGet();
  if (!backend) {
    token = legacy;
    return;
  }
  try {
    token = await backend.get();
    if (legacy) {
      // Новый вход в этой версии важнее; иначе — переносим старый
      if (!token) token = legacy;
      if (await backend.set(token)) legacySet(null);
      else backend = null; // шифрование недоступно — оставляем как было
    }
  } catch {
    // Защищённое хранилище сломалось (бывает на отдельных телефонах) — не теряем вход
    backend = null;
    token = legacy;
  }
}

/** Что телефон говорит о своей сборке (только Android): заголовки X-Glow-Sig / X-Glow-Env и auth сокета */
export function attestInfo() {
  return attest;
}

export function loadToken(): string | null {
  return token;
}

export function saveToken(t: string | null) {
  token = t;
  if (!backend) {
    legacySet(t);
    return;
  }
  void backend
    .set(t)
    .then((ok) => {
      if (ok) legacySet(null);
      else legacySet(t);
    })
    .catch(() => legacySet(t));
}
