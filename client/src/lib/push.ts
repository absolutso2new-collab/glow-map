// Push на телефон: Firebase присылает токен, мы отдаём его серверу, и сообщения доходят, даже когда Glow закрыт.
import { api } from './api';
import { isNative } from './config';
import { actions, useStore } from './store';

const TOKEN_KEY = 'glow:push-token';
let started = false;

const saved = () => {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
};

/** Нажали на уведомление: открываем чат, как только друзья загрузились (при холодном запуске их ещё нет) */
function openFromPush(friendId: string) {
  const open = () => {
    if (!useStore.getState().friends[friendId]) return false;
    actions.openChat(friendId);
    return true;
  };
  if (open()) return;
  const stop = useStore.subscribe(() => open() && stop());
  window.setTimeout(stop, 15000);
}

export async function startPush() {
  if (!isNative || started) return;
  started = true;
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    await PushNotifications.addListener('registration', (t) => {
      try {
        localStorage.setItem(TOKEN_KEY, t.value);
      } catch {
        /* хранилище недоступно */
      }
      void api.pushRegister(t.value).catch(() => undefined);
    });
    await PushNotifications.addListener('registrationError', () => undefined);
    await PushNotifications.addListener('pushNotificationActionPerformed', (a) => {
      const friendId = a.notification.data?.friendId;
      if (typeof friendId === 'string' && friendId) openFromPush(friendId);
    });
    await PushNotifications.createChannel({
      id: 'messages',
      name: 'Сообщения',
      description: 'Сообщения, заявки в друзья и подарки',
      importance: 4,
      visibility: 1,
      vibration: true,
      lights: true
    });
    let perm = await PushNotifications.checkPermissions();
    if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await PushNotifications.requestPermissions();
    if (perm.receive !== 'granted') return;
    await PushNotifications.register();
  } catch {
    started = false;
  }
}

/** Выходим из аккаунта: этот телефон больше не должен получать чужие сообщения */
export function stopPush() {
  const token = saved();
  if (!token) return;
  void api.pushUnregister(token).catch(() => undefined);
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* хранилище недоступно */
  }
}
