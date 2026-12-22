import { getServer } from './config';
import type { AvatarItem, ChatSummary, Friend, Market, Me, Message, PendingUser, Post, ReceivedGift, Relation, User } from './types';

import { attestInfo, loadToken } from './tokenStore';

export { loadToken, saveToken } from './tokenStore';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

// Без срока запрос к зависшему серверу (или к сети, где Wi-Fi есть, а интернета нет) висит минутами, и экран остаётся на заставке.
// Обычные запросы ждут полминуты, загрузка фото и голосовых — две минуты (они весят мегабайты)
const REQUEST_TIMEOUT_MS = 30_000;
const UPLOAD_TIMEOUT_MS = 120_000;
const UPLOAD_BODY_CHARS = 200_000;

async function request<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const server = getServer();
  if (!server) throw new ApiError(0, 'Укажи адрес сервера');
  const token = loadToken();
  const a = attestInfo();
  const body = init.body !== undefined ? JSON.stringify(init.body) : undefined;
  const abort = new AbortController();
  const timer = window.setTimeout(() => abort.abort(), body && body.length > UPLOAD_BODY_CHARS ? UPLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${server}${path}`, {
      method: init.method || 'GET',
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(a ? { 'X-Glow-Sig': a.sig, 'X-Glow-Env': String(a.env) } : {})
      },
      body,
      signal: abort.signal
    });
  } catch {
    window.clearTimeout(timer);
    throw new ApiError(0, 'Нет связи с сервером');
  }
  // Таймер держим, пока не прочитано тело: ответ мог начаться и зависнуть на середине
  const data = await res.json().catch(() => ({}));
  window.clearTimeout(timer);
  if (!res.ok) {
    if (res.status === 401 && token && !path.startsWith('/api/auth')) onUnauthorized?.();
    throw new ApiError(res.status, (data as any).error || `Ошибка ${res.status}`);
  }
  return data as T;
}

export const api = {
  register: (username: string, name: string, password: string) =>
    request<{ token: string; user: Me }>('/api/auth/register', { method: 'POST', body: { username, name, password } }),
  login: (username: string, password: string) =>
    request<{ token: string; user: Me }>('/api/auth/login', { method: 'POST', body: { username, password } }),
  logout: () => request('/api/auth/logout', { method: 'POST', body: {} }),
  logoutAll: () => request('/api/auth/logout-all', { method: 'POST', body: {} }),
  me: () => request<{ user: Me }>('/api/me'),
  pushRegister: (token: string) => request('/api/push/register', { method: 'POST', body: { token } }),
  pushUnregister: (token: string) => request('/api/push/unregister', { method: 'POST', body: { token } }),
  deleteAccount: (password: string) => request('/api/me', { method: 'DELETE', body: { password } }),
  updateMe: (patch: Partial<{ name: string; bio: string; color: string; ghost: boolean; avatar: string | null; theme: string[] | null; tail: string | null }>) =>
    request<{ user: Me }>('/api/me', { method: 'PATCH', body: patch }),

  search: (q: string) => request<{ users: (User & { relation: Relation })[] }>(`/api/users/search?q=${encodeURIComponent(q)}`),
  friends: () => request<{ friends: Friend[]; incoming: PendingUser[]; outgoing: PendingUser[] }>('/api/friends'),
  requestFriend: (id: string) => request<{ relation: Relation; friend?: Friend }>(`/api/friends/${id}/request`, { method: 'POST', body: {} }),
  acceptFriend: (id: string) => request<{ relation: Relation; friend: Friend }>(`/api/friends/${id}/accept`, { method: 'POST', body: {} }),
  removeFriend: (id: string) => request<{ relation: Relation }>(`/api/friends/${id}`, { method: 'DELETE' }),

  chats: () => request<{ chats: ChatSummary[] }>('/api/chats'),
  messages: (friendId: string, before?: number) =>
    request<{ messages: Message[]; hasMore: boolean }>(`/api/chats/${friendId}/messages${before ? `?before=${before}` : ''}`),
  send: (friendId: string, kind: Message['kind'], body: string, meta?: Message['meta']) =>
    request<{ message: Message }>(`/api/chats/${friendId}/messages`, { method: 'POST', body: { kind, body, meta } }),
  markRead: (friendId: string) => request(`/api/chats/${friendId}/read`, { method: 'POST', body: {} }),
  react: (messageId: number, emoji: string) =>
    request<{ message: Message }>(`/api/messages/${messageId}/react`, { method: 'POST', body: { emoji } }),
  deleteMessage: (messageId: number) => request(`/api/messages/${messageId}`, { method: 'DELETE' }),

  market: () => request<Market & { stars: number }>('/api/market'),
  buy: (stickerId: string) => request<{ stars: number; owned: string[] }>(`/api/market/${stickerId}/buy`, { method: 'POST', body: {} }),
  daily: () => request<{ granted: number; stars: number }>('/api/stars/daily', { method: 'POST', body: {} }),
  gift: (to: string, amount: number) => request<{ stars: number }>('/api/stars/gift', { method: 'POST', body: { to, amount } }),
  present: (to: string, gift: string, comment: string, anonymous: boolean) =>
    request<{ stars: number; gift: ReceivedGift }>('/api/gifts', { method: 'POST', body: { to, gift, comment, anonymous } }),
  place: (lat: number, lng: number, zoom: number) =>
    request<{ name: string | null; temp: number | null; code: number | null }>(`/api/place?lat=${lat.toFixed(4)}&lng=${lng.toFixed(4)}&zoom=${zoom.toFixed(1)}`),
  places: () => request<{ places: { userId: string; kind: string; lat: number; lng: number }[] }>('/api/places'),
  setPlace: (kind: string, lat: number, lng: number) => request(`/api/places/${kind}`, { method: 'PUT', body: { lat, lng } }),
  removePlace: (kind: string) => request(`/api/places/${kind}`, { method: 'DELETE' }),
  giftsOf: (userId: string) => request<{ gifts: ReceivedGift[] }>(`/api/users/${userId}/gifts`),
  postsOf: (userId: string) => request<{ posts: Post[] }>(`/api/users/${userId}/posts`),
  addPost: (image: string, caption: string) => request<{ post: Post }>('/api/posts', { method: 'POST', body: { image, caption } }),
  removePost: (id: number) => request(`/api/posts/${id}`, { method: 'DELETE' }),
  avatarsOf: (userId: string) => request<{ avatars: AvatarItem[] }>(`/api/users/${userId}/avatars`),
  avatarMain: (id: number) => request<{ user: Me }>(`/api/me/avatars/${id}/primary`, { method: 'POST', body: {} }),
  avatarDelete: (id: number) => request<{ user: Me }>(`/api/me/avatars/${id}`, { method: 'DELETE' })
};
