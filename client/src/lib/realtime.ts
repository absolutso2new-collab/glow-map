import { App as CapApp } from '@capacitor/app';
import { api } from './api';
import { bgLocationAvailable, wakeBgLocation } from './bgLocation';
import { isNative, wsUrl } from './config';
import { attestInfo } from './tokenStore';
import { buzz, play } from './fx';
import { actions, useStore } from './store';
import { saveCatalog, stickerById } from './stickers';
import { receiveBump, receiveGift, setBumpBlocked } from './throw';
import { syncPlaces } from './places';
import type { Friend, Location, Message, ReceivedGift, StarReason } from './types';

// Сокет не должен держать радиомодуль 4G/5G в активном состоянии: редкий ping, а в фоне Android сокет закрываем.
const PING_MS = 45_000;
// Аренда наблюдения на сервере — 60 секунд; продлеваем её, пока открыта карта
const WATCH_RENEW_MS = 30_000;
const BG_SOCKET_CLOSE_MS = 15_000;
// «Зависший» сокет (сеть сменилась, NAT забыл соединение): readyState OPEN, но ничего не доходит.
// На ping сервер отвечает pong; нет ответа за PONG_WAIT_MS — соединение мёртвое, открываем новое
const PONG_WAIT_MS = 12_000;
// Не открылся за это время — бросаем попытку и пробуем заново
const CONNECT_TIMEOUT_MS = 12_000;

let ws: WebSocket | null = null;
let token: string | null = null;
let retry = 0;
let retryTimer: number | null = null;
let pingTimer: number | null = null;
let watchTimer: number | null = null;
let bgCloseTimer: number | null = null;
let pongTimer: number | null = null;
let connectTimer: number | null = null;
/** Когда сервер в последний раз что-то прислал */
let lastRx = 0;
let lastLocSent = 0;
let pendingLoc: Location | null = null;
let locTimer: number | null = null;
// «Хочу смотреть карту» (вкладка карты и приложение на экране), отправлено ли watch:true и не уснул ли сокет
let wantWatch = false;
let watchSent = false;
let suspended = false;
let nativeActive = true;

export function connect(t: string) {
  token = t;
  open();
}

export function disconnect() {
  token = null;
  dailyAsked = '';
  syncStartedAt = 0;
  queuedPatches.clear();
  if (retryTimer) window.clearTimeout(retryTimer);
  if (pingTimer) window.clearInterval(pingTimer);
  clearLiveness();
  stopWatchRenewal();
  cancelBgClose();
  wantWatch = false;
  watchSent = false;
  suspended = false;
  ws?.close();
  ws = null;
}

function open() {
  if (!token) return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  useStore.setState({ conn: 'connecting' });
  const socket = new WebSocket(wsUrl());
  ws = socket;
  if (connectTimer) window.clearTimeout(connectTimer);
  connectTimer = window.setTimeout(() => {
    connectTimer = null;
    if (ws === socket && socket.readyState === WebSocket.CONNECTING) drop(socket);
  }, CONNECT_TIMEOUT_MS);

  socket.onopen = () => {
    // Первым делом — токен (сервер не примет ничего другого, пока не узнает, кто это)
    const a = attestInfo();
    socket.send(JSON.stringify(a ? { t: 'auth', token, sig: a.sig, env: a.env } : { t: 'auth', token }));
    if (connectTimer) window.clearTimeout(connectTimer);
    connectTimer = null;
    lastRx = Date.now();
    useStore.setState({ conn: 'online' });
    // После переподключения подтягиваем всё, что могли пропустить (по HTTP, сокету это не мешает)
    void syncAll();
    if (pingTimer) window.clearInterval(pingTimer);
    pingTimer = window.setInterval(probe, PING_MS);
    watchSent = false;
    // Видимость, точку и «смотрю карту» шлём после hello: пока сервер проверяет токен, лишние сообщения ему ни к чему
  };

  socket.onmessage = (e) => {
    if (ws !== socket) return;
    lastRx = Date.now();
    let ev: unknown;
    try {
      ev = JSON.parse(e.data);
    } catch {
      return; // битое сообщение
    }
    try {
      handle(ev);
    } catch (err) {
      console.error('Ошибка обработки события', (ev as { t?: string })?.t, err);
    }
  };

  socket.onclose = (e) => {
    // Старый сокет, который мы уже бросили (drop), закрылся позже — новому не мешаем
    if (ws !== socket) return;
    ws = null;
    if (pingTimer) window.clearInterval(pingTimer);
    pingTimer = null;
    clearLiveness();
    watchSent = false;
    stopWatchRenewal();
    if (!token) return;
    if (e.code === 4001) return; // токен не принят — App разлогинит
    // Фон Android: сокет закрыт намеренно (или оборвался, пока приложение свёрнуто) — ждём FCM
    // и возвращения приложения, reconnect в фоне не нужен.
    if (suspended || (!appVisible() && bgLocationAvailable)) {
      suspended = true;
      return;
    }
    useStore.setState({ conn: 'offline' });
    // Разброс ±30%: после перезапуска сервера тысячи клиентов не ломятся в одну секунду.
    // 4029 — сервер просит не частить с подключениями
    const base = e.code === 4029 ? 20_000 : Math.min(15_000, 800 * 2 ** retry++);
    if (retryTimer) window.clearTimeout(retryTimer);
    retryTimer = window.setTimeout(open, base * (0.7 + Math.random() * 0.6));
  };
}

function clearLiveness() {
  if (pongTimer) window.clearTimeout(pongTimer);
  pongTimer = null;
  if (connectTimer) window.clearTimeout(connectTimer);
  connectTimer = null;
}

/** Бросить соединение, которое молчит, и сразу открыть новое (onclose старого уже ни на что не влияет) */
function drop(socket: WebSocket) {
  if (ws !== socket) return;
  ws = null;
  if (pingTimer) window.clearInterval(pingTimer);
  pingTimer = null;
  clearLiveness();
  watchSent = false;
  stopWatchRenewal();
  try {
    socket.close();
  } catch {
    /* уже закрыт */
  }
  if (!token || suspended) return;
  useStore.setState({ conn: 'offline' });
  if (retryTimer) window.clearTimeout(retryTimer);
  retryTimer = window.setTimeout(open, Math.min(15_000, 800 * 2 ** retry++));
}

/** Ping с проверкой: сервер обязан ответить хоть чем-нибудь за PONG_WAIT_MS, иначе сокет мёртв */
function probe() {
  const socket = ws;
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  const sentAt = Date.now();
  if (!send({ t: 'ping' })) return;
  if (pongTimer) window.clearTimeout(pongTimer);
  pongTimer = window.setTimeout(() => {
    pongTimer = null;
    if (ws === socket && lastRx < sentAt) drop(socket);
  }, PONG_WAIT_MS);
}

// На экране ли приложение: вкладка браузера видима И (на телефоне) само приложение не свёрнуто
function appVisible() {
  return document.visibilityState === 'visible' && nativeActive;
}

function kick() {
  if (!token) return;
  // Сокет числится открытым, но после сна или смены сети он мог умереть — проверяем ответом на ping
  if (ws && ws.readyState === WebSocket.OPEN) return probe();
  if (ws && ws.readyState === WebSocket.CONNECTING) return;
  if (retryTimer) window.clearTimeout(retryTimer);
  retry = 0;
  open();
}

function cancelBgClose() {
  if (bgCloseTimer) window.clearTimeout(bgCloseTimer);
  bgCloseTimer = null;
}

/**
 * Android: через 15 секунд после ухода в фон закрываем сокет. Радиомодуль не держит DCH-состояние,
 * а проснуться помогут FCM (type=locate) и редкий фоновый POST из LocationService.
 */
function scheduleBgClose() {
  if (!bgLocationAvailable || bgCloseTimer) return;
  bgCloseTimer = window.setTimeout(() => {
    bgCloseTimer = null;
    if (appVisible() || !token) return;
    suspended = true;
    if (retryTimer) window.clearTimeout(retryTimer);
    retryTimer = null;
    retry = 0;
    if (pingTimer) window.clearInterval(pingTimer);
    pingTimer = null;
    stopWatchRenewal();
    const socket = ws;
    ws = null;
    try {
      socket?.close();
    } catch {
      /* уже закрыт */
    }
  }, BG_SOCKET_CLOSE_MS);
}

function onAppVisibility() {
  if (!token) return;
  if (appVisible()) {
    cancelBgClose();
    suspended = false;
    kick();
    reportVisible();
    syncWatch(true);
    return;
  }
  reportVisible();
  // Ушёл с карты или свернул приложение — аренда наблюдения снимается сразу, не ждём 60 секунд
  syncWatch(true);
  scheduleBgClose();
}

// Когда приложение возвращается из фона или появляется сеть — переподключаемся сразу
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    // Android в фоне: сеть сменилась — сокет не поднимаем, иначе он висел бы в фоне и держал радиомодуль
    if (bgLocationAvailable && !appVisible()) return;
    suspended = false;
    kick();
    if (appVisible()) {
      reportVisible();
      syncWatch(true);
    }
  });
  // Приложение открыто через полночь — бонус за новый день при возвращении или раз в 10 минут
  const daily = () => token && appVisible() && void claimDaily();
  document.addEventListener('visibilitychange', () => {
    daily();
    onAppVisibility();
  });
  window.setInterval(daily, 10 * 60 * 1000);
  if (isNative) {
    void CapApp.addListener('appStateChange', ({ isActive }) => {
      nativeActive = isActive;
      onAppVisibility();
    });
  }
}

function reportVisible() {
  send({ t: 'vis', visible: appVisible() });
}

function send(payload: unknown) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
    return true;
  }
  return false;
}

/** Карта открыта и видна: сервер получает watch:true (аренда 60 с) и будит телефоны друзей */
export function setMapWatching(on: boolean) {
  wantWatch = on;
  syncWatch(false);
}

function syncWatch(force: boolean) {
  if (!token) return;
  const active = wantWatch && appVisible() && !suspended;
  if (active) {
    if (!watchSent || force) {
      send({ t: 'watch', on: true });
      watchSent = true;
    }
    startWatchRenewal();
  } else {
    if (watchSent || force) {
      send({ t: 'watch', on: false });
      watchSent = false;
    }
    stopWatchRenewal();
  }
}

function startWatchRenewal() {
  if (watchTimer) return;
  watchTimer = window.setInterval(() => {
    if (!wantWatch || !appVisible() || suspended) return syncWatch(true);
    // Продлеваем аренду каждые 30 секунд, пока карта на экране
    send({ t: 'watch', on: true });
    watchSent = true;
  }, WATCH_RENEW_MS);
}

function stopWatchRenewal() {
  if (watchTimer) window.clearInterval(watchTimer);
  watchTimer = null;
}

/** Локация уходит не чаще раза в 3 секунды */
export function sendLocation(loc: Location, force = false) {
  pendingLoc = loc;
  const wait = 3000 - (Date.now() - lastLocSent);
  if (force || wait <= 0) {
    flushLoc();
  } else if (!locTimer) {
    locTimer = window.setTimeout(flushLoc, wait);
  }
}

function flushLoc() {
  if (locTimer) window.clearTimeout(locTimer);
  locTimer = null;
  if (!pendingLoc) return;
  const { lat, lng, accuracy, speed, heading, battery, charging, motion } = pendingLoc;
  // Точку, поставленную вручную («поставь себя на карту»), сервер пускает без проверки скорости, но не часто
  const manual = useStore.getState().locationSource === 'manual' || undefined;
  if (send({ t: 'loc', lat, lng, accuracy, speed, heading, battery, charging, manual, motion })) {
    lastLocSent = Date.now();
    pendingLoc = null;
  }
}

/**
 * Открыли друга на карте. Если его точка старше 2 минут, просим сервер разбудить его телефон тихим push:
 * телефон возьмёт одну свежую точку и заряд (без постоянного GPS) и пришлёт их, а мы увидим обновление
 */
export function requestLocate(friendId: string) {
  const f = useStore.getState().friends[friendId];
  if (!f || f.ghost) return;
  if (f.location && Date.now() - f.location.at < 2 * 60 * 1000) return;
  send({ t: 'locate', to: friendId });
}

export function sendTyping(to: string) {
  send({ t: 'typing', to });
}

export function sendBump(to: string, sticker: string, count: number, combo = 1) {
  return send({ t: 'bump', to, sticker, count, combo });
}

/** Друзья, заявки и чаты (и открытая переписка): то, что меняется при новой дружбе, в отличие от маркета и мест */
export async function syncSocial() {
  try {
    const [f, c] = await Promise.all([api.friends(), api.chats()]);
    actions.setFriends(f.friends, f.incoming, f.outgoing);
    actions.setChats(c.chats);
    const chatWith = useStore.getState().chatWith;
    if (chatWith) {
      const { messages, hasMore } = await api.messages(chatWith);
      actions.setMessages(chatWith, messages, hasMore);
    }
  } catch {
    /* повторим при следующем подключении */
  }
}

// Полная синхронизация зовут сразу несколько мест (сокет открылся, главный экран появился, друзья изменились):
// пока идёт одна, остальные присоединяются к ней, а не шлют те же запросы второй раз
let syncing: Promise<void> | null = null;
let syncStartedAt = 0;
let syncQueued = false;

export function syncAll(): Promise<void> {
  if (syncing) {
    // Запуск моложе секунды ещё несёт самые свежие данные. Позже — повторим сразу после него, чтобы не потерять изменение
    if (Date.now() - syncStartedAt > 1000) syncQueued = true;
    return syncing;
  }
  // Только что синхронизировались (на быстрой сети первая синхронизация успевает закончиться, пока открывается сокет) —
  // те же данные второй раз сразу же не нужны
  if (Date.now() - syncStartedAt < 2000) return Promise.resolve();
  syncStartedAt = Date.now();
  syncing = (async () => {
    // Друзья, маркет и места не зависят друг от друга — идут вместе, бонус за вход (он правит маркет) — после них
    await Promise.all([syncSocial(), syncMarket(), syncPlaces()]);
    await claimDaily();
  })().finally(() => {
    syncing = null;
    if (syncQueued) {
      syncQueued = false;
      void syncAll();
    }
  });
  return syncing;
}

export async function syncMarket() {
  try {
    const { stars, ...market } = await api.market();
    market.tails ??= [];
    market.gifts ??= [];
    market.tail ??= null;
    saveCatalog(market.catalog, market.tails);
    actions.setMarket(market);
    actions.setStars(stars);
  } catch {
    /* маркет подтянется при следующем подключении */
  }
}

// Бонус за вход просим раз в день (по Москве); сервер сам не даст взять его дважды
const moscowDay = () => new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
let dailyAsked = '';
async function claimDaily() {
  if (dailyAsked === moscowDay()) return;
  dailyAsked = moscowDay();
  try {
    const r = await api.daily();
    if (r.granted === 0) return;
    const m = useStore.getState().market;
    if (m) actions.setMarket({ ...m, today: { ...m.today, daily: true } });
  } catch {
    dailyAsked = '';
  }
}

const STAR_TEXT: Partial<Record<StarReason, string>> = {
  signup: 'за регистрацию',
  daily: 'за вход сегодня',
  message: 'за сообщение',
  bump: 'за бамп',
  friend: 'за нового друга'
};

function friendName(id: string) {
  return useStore.getState().friends[id];
}

function notifySystem(title: string, body: string) {
  try {
    if (document.visibilityState === 'visible') return;
    if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, icon: './icon.svg' });
  } catch {
    /* системные уведомления недоступны */
  }
}

function previewOf(m: Message) {
  if (m.kind === 'photo') return '📷 Фото';
  if (m.kind === 'voice') return '🎤 Голосовое';
  if (m.kind === 'sticker') return `${stickerById(m.body).name} (стикер)`;
  return m.body;
}

// ---------- точки друзей пачками ----------

const FRIEND_BATCH_MS = 300;
const queuedPatches = new Map<string, Partial<Friend>>();
let queuedTimer: number | null = null;

function flushFriendPatches() {
  if (queuedTimer) window.clearTimeout(queuedTimer);
  queuedTimer = null;
  if (!queuedPatches.size) return;
  const list = [...queuedPatches];
  queuedPatches.clear();
  actions.patchFriends(list);
}

function queueFriendPatch(id: string, patch: Partial<Friend>) {
  queuedPatches.set(id, { ...queuedPatches.get(id), ...patch });
  queuedTimer ??= window.setTimeout(flushFriendPatches, FRIEND_BATCH_MS);
}

function handle(ev: any) {
  // Любое другое событие (вошёл/вышел, профиль, список друзей) должно лечь поверх уже полученных точек, а не перед ними
  if (ev.t !== 'loc') flushFriendPatches();
  const state = useStore.getState();
  switch (ev.t) {
    case 'hello': {
      // Сервер принял вход — соединение рабочее, следующий обрыв снова начнёт с короткой паузы
      retry = 0;
      reportVisible();
      const { myLocation: loc, locationSource } = useStore.getState();
      if (loc && locationSource !== 'ip') sendLocation(loc, true);
      // Сокет открылся заново — сообщаем серверу, смотрит ли человек карту сейчас
      syncWatch(true);
      actions.patchFriends(Object.keys(state.friends).map((id) => [id, { online: ev.online.includes(id) }]));
      break;
    }

    // Друг открыл карту: сервер просит проснуться. Android-служба сразу отдаёт последнюю точку и заряд,
    // а точный GPS держит не дольше watchLeaseSec (по умолчанию — до 60 секунд).
    case 'locate': {
      const lease = Math.max(0, Math.min(3600, Number(ev.watchLeaseSec) || 0));
      if (bgLocationAvailable) void wakeBgLocation(lease);
      break;
    }

    case 'loc': {
      if (ev.userId === state.me?.id) break;
      // Точку могла прислать фоновая служба телефона — тогда приложение у друга закрыто, и «был(а) только что»
      // по такой точке ставить нельзя: время визита меняется только по presence (вошёл в приложение / вышел)
      // Точки друзей идут по несколько в секунду: копим на пару сотен миллисекунд и применяем одной пачкой
      queueFriendPatch(ev.userId, ev.online === false ? { location: ev.location, online: false } : { location: ev.location, online: true, lastSeen: Date.now() });
      break;
    }

    case 'presence':
      actions.patchFriend(ev.userId, { online: ev.online, lastSeen: ev.lastSeen });
      break;

    case 'me':
      useStore.setState({ me: ev.user });
      break;

    case 'account:deleted':
    case 'session:revoked':
      // Аккаунт удалили или нажали «выйти на всех устройствах» (в том числе с другого устройства) — выходим
      void import('./session').then((m) => m.logout());
      break;

    case 'friend:update':
      actions.upsertFriend(ev.friend as Friend);
      break;

    case 'friend:request': {
      useStore.setState((s) => ({ incoming: [ev.user, ...s.incoming.filter((u) => u.id !== ev.user.id)] }));
      play('pop', 0.5);
      buzz('medium');
      actions.toast({
        text: `${ev.user.name} хочет дружить`,
        avatar: ev.user,
        onTap: () => actions.setTab('friends')
      });
      notifySystem('Glow', `${ev.user.name} хочет дружить`);
      break;
    }

    case 'friend:accepted': {
      actions.upsertFriend(ev.friend);
      play('friend', 0.65);
      buzz('success');
      actions.toast({ text: `${ev.friend.name} теперь твой друг`, avatar: ev.friend, onTap: () => actions.showFriend(ev.friend.id) });
      void api.chats().then((c) => actions.setChats(c.chats)).catch(() => undefined);
      break;
    }

    case 'friend:removed':
      actions.removeFriend(ev.userId);
      break;

    case 'friends:changed':
      // Маркет и места от дружбы не меняются — не гоняем их заново
      void syncSocial();
      break;

    case 'msg': {
      const m = ev.message as Message;
      const mine = m.from === state.me?.id;
      // Своё сообщение с другого устройства или подтверждение — просто добавляем
      actions.addMessage(m);
      if (!mine) {
        const chatOpen = useStore.getState().chatWith === m.from && document.visibilityState === 'visible';
        if (chatOpen) {
          void api.markRead(m.from).catch(() => undefined);
          actions.clearUnread(m.from);
          play('message', 0.3);
        } else {
          const f = friendName(m.from);
          play('message', 0.5);
          buzz('light');
          if (f) {
            actions.toast({ text: previewOf(m), avatar: f, onTap: () => actions.openChat(m.from) });
            notifySystem(f.name, previewOf(m));
          }
        }
      }
      break;
    }

    case 'msg:update':
      actions.updateMessage(ev.message);
      break;

    case 'msg:delete':
      actions.deleteMessage(ev.id, ev.from, ev.to);
      break;

    case 'read':
      actions.markReadBy(ev.by, ev.at);
      break;

    case 'read:self':
      actions.clearUnread(ev.friendId);
      break;

    case 'typing':
      actions.setTyping(ev.from);
      break;

    case 'places':
      void syncPlaces();
      break;

    case 'gift':
      receiveGift(ev.gift as ReceivedGift);
      break;

    case 'posts':
      window.dispatchEvent(new CustomEvent('glow:posts', { detail: ev.userId }));
      break;

    case 'bump':
      if (friendName(ev.from)) receiveBump(ev.from, String(ev.sticker));
      break;

    // Сервер счёл серию бросков спамом и на время закрыл стикеры
    case 'bump_blocked':
      setBumpBlocked(Number(ev.retryIn) || 20);
      break;

    case 'stars': {
      actions.setStars(ev.stars);
      const reason = ev.reason as StarReason;
      if (ev.delta > 0) {
        const m = useStore.getState().market;
        if (m && (reason === 'message' || reason === 'bump' || reason === 'daily')) {
          const today = { ...m.today };
          if (reason === 'message') today.messages++;
          if (reason === 'bump') today.bumps++;
          if (reason === 'daily') today.daily = true;
          actions.setMarket({ ...m, today });
        }
        const from = reason === 'gift_in' ? friendName(ev.from) : undefined;
        const text = reason === 'gift_in' ? `${from?.name ?? 'друг'} дарит тебе ${ev.delta} ⭐` : `+${ev.delta} ⭐ ${STAR_TEXT[reason] ?? ''}`.trim();
        play(reason === 'daily' ? 'daily' : 'coin', reason === 'daily' ? 0.6 : 0.45);
        // За бампы в серии бросков уведомлять не будем — только баланс и звук монетки
        if (reason !== 'bump') actions.toast(from ? { text, avatar: from } : { text, icon: '⭐' });
      }
      break;
    }
  }
}
