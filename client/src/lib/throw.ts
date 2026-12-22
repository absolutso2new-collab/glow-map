// Броски стикеров в друга (как в Blink): полёт к метке, попадание с эффектом, комбо-счётчик.
// Получатель видит поток огромных стикеров из метки отправителя.
import { pinBubble, pinCenter } from '@/components/map/mapRef';
import { buzz, play } from './fx';
import { comboHit, flood, hitEffect, Pt, squash, throwSticker } from './fxLayer';
import { sendBump } from './realtime';
import { actions, useStore } from './store';
import { giftById, stickerById, type StickerView } from './stickers';
import type { ReceivedGift } from './types';

const COMBO_MS = 1600;
const outgoing = new Map<string, { n: number; at: number }>();
let lastSound = 0;

function sound(file: string, volume: number) {
  const now = Date.now();
  if (now - lastSound < 70) return;
  lastSound = now;
  play(file, volume);
}

/** Куда целиться, если метки друга не видно (нет точки или она за краем экрана) */
const fallbackTarget = (): Pt => ({ x: window.innerWidth / 2, y: window.innerHeight * 0.26 });

// Сервер заблокировал броски за спам (rate_limit_exceeded): до этого момента стикеры не отправляем и не рисуем
let blockedUntil = 0;
let blockedToastAt = 0;

export function setBumpBlocked(retryInSec: number) {
  blockedUntil = Date.now() + Math.max(1, retryInSec) * 1000;
  notifyBlocked();
}

function notifyBlocked() {
  const now = Date.now();
  if (now - blockedToastAt < 2500) return;
  blockedToastAt = now;
  const left = Math.max(1, Math.ceil((blockedUntil - now) / 1000));
  actions.toast({ text: `Слишком много стикеров подряд — подожди ${left} с`, icon: '🚦' });
}

/** Кинуть стикер в друга из точки from (центр клетки в сетке) */
export function throwAt(friendId: string, sticker: StickerView, from: Pt) {
  if (Date.now() < blockedUntil) {
    buzz('heavy');
    notifyBlocked();
    return;
  }
  const now = Date.now();
  const prev = outgoing.get(friendId);
  const n = prev && now - prev.at < COMBO_MS ? prev.n + 1 : 1;
  outgoing.set(friendId, { n, at: now });

  if (!sendBump(friendId, sticker.id, 1, n)) {
    actions.toast({ text: 'Нет связи — стикер не улетел', icon: '📡' });
    return;
  }
  // Звук и вибрация — в тот же кадр, что и нажатие, а не когда стикер долетит: иначе звук опаздывает на весь полёт
  buzz('light');
  sound(sticker.sound, 0.5);
  const target = pinCenter(friendId) ?? fallbackTarget();
  void throwSticker(sticker, from, target).then(() => {
    const p = pinCenter(friendId) ?? target;
    hitEffect(sticker.effect, p, sticker.color);
    squash(pinBubble(friendId), sticker.effect === 'shake' || sticker.effect === 'boom');
    comboHit(`out:${friendId}`, p, n);
    if (n % 10 === 0) buzz('medium');
  });
}

// ---------- входящие ----------

const incoming = new Map<string, { n: number; timer: number; sticker: string }>();

/** Друг кинул в меня стикер */
export function receiveBump(from: string, stickerId: string) {
  const sticker = stickerById(stickerId);
  const origin = pinCenter(from) ?? { x: window.innerWidth / 2, y: window.innerHeight * 0.78 };
  flood(sticker, origin, 3);
  sound(sticker.sound, 0.6);
  buzz('heavy');

  const streak = incoming.get(from) ?? { n: 0, timer: 0, sticker: stickerId };
  window.clearTimeout(streak.timer);
  streak.n++;
  streak.sticker = stickerId;
  if (pinCenter(from)) comboHit(`in:${from}`, origin, streak.n);
  // Когда друг перестал кидать — одно уведомление на всю серию
  streak.timer = window.setTimeout(() => {
    incoming.delete(from);
    const f = useStore.getState().friends[from];
    if (!f) return;
    const text = streak.n === 1 ? `кинул(а) в тебя «${stickerById(streak.sticker).name}»` : `накидал(а) тебе ${streak.n} ${plural(streak.n)}`;
    actions.toast({ text, avatar: f, onTap: () => actions.showFriend(f.id) });
    notifyHidden(f.name, text);
  }, 2200);
  incoming.set(from, streak);
}

function plural(n: number) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'стикер';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'стикера';
  return 'стикеров';
}

function notifyHidden(title: string, body: string) {
  try {
    if (document.visibilityState === 'visible') return;
    if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, icon: './icon-512.png' });
  } catch {
    /* системные уведомления недоступны */
  }
}

/** Мне подарили подарок: он вылетает из центра, уведомление с именем (или «аноним») */
export function receiveGift(g: ReceivedGift) {
  const item = giftById(g.gift);
  if (item) flood(item, { x: window.innerWidth / 2, y: window.innerHeight * 0.6 }, 4);
  play(item?.rare ? 'gift_rare' : 'gift', 0.7);
  buzz('success');
  const name = item?.name ?? 'подарок';
  const text = g.from ? `дарит тебе «${name}»${g.comment ? `: ${g.comment}` : ''}` : `тебе анонимно подарили «${name}»${g.comment ? `: ${g.comment}` : ''}`;
  actions.toast(g.from ? { text, avatar: g.from, onTap: () => actions.setTab('me') } : { text, icon: '🎁', onTap: () => actions.setTab('me') });
  notifyHidden(g.from?.name ?? 'Glow', text);
  window.dispatchEvent(new Event('glow:gifts'));
}

/** Праздник в центре экрана (покупка стикера) */
export function celebrate(sticker: StickerView) {
  flood(sticker, { x: window.innerWidth / 2, y: window.innerHeight * 0.55 }, 5);
}
