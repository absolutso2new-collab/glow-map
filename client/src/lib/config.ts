import { Capacitor } from '@capacitor/core';

// Self-hosted server URL (override via VITE_SERVER_URL in .env)
export const PROD_SERVER = (import.meta.env.VITE_SERVER_URL as string | undefined) || 'http://localhost:3000';

export const isNative = Capacitor.isNativePlatform();
export const isElectron = typeof navigator !== 'undefined' && /Electron/i.test(navigator.userAgent);

// Раньше адрес можно было поменять в настройках — забываем сохранённый
try {
  localStorage.removeItem('glow:server');
} catch {
  /* хранилище недоступно */
}

function normalize(url: string) {
  let u = url.trim().replace(/\/+$/, '');
  if (u && !/^https?:\/\//i.test(u)) u = `https://${u}`;
  return u;
}

const SERVER = (() => {
  // Страница открыта прямо с сервера (сайт, dev-прокси Vite, тесты) — он и есть сервер
  if (!isNative && typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol)) return window.location.origin;
  // exe и apk: адрес зашит при сборке
  return normalize((import.meta.env.VITE_SERVER_URL as string | undefined) || PROD_SERVER);
})();

export function getServer(): string {
  return SERVER;
}

/** Адрес сокета без токена: токен уходит первым сообщением, чтобы не светиться в адресе */
export function wsUrl() {
  return `${getServer().replace(/^http/i, 'ws')}/ws`;
}

// Картинки маркета грузим с сервера: так новые паки видны и в уже установленных exe/apk.
// Если сервера нет под рукой — берём копию, вшитую в сборку
const assetsFromServer = isNative || isElectron;

export function assetUrl(path: string) {
  const server = assetsFromServer ? getServer() : '';
  return server ? `${server}/${path}` : `./${path}`;
}

/** Для <img onError>: один раз переключиться на вшитую в сборку копию */
export function assetFallback(e: { currentTarget: HTMLImageElement }) {
  const img = e.currentTarget;
  const local = img.dataset.local;
  if (local && !img.src.endsWith(local.replace(/^\.\//, '/'))) img.src = local;
}

/** Медиа хранятся на сервере по относительному пути /media/... */
export function mediaUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (path.startsWith('/media/')) return `${getServer()}${path}`;
  return path;
}
