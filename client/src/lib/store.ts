import { create } from 'zustand';
import type { ChatSummary, Friend, Location, Market, Me, Message, PendingUser, Tab } from './types';
import type { Place } from './places';

export type ConnState = 'connecting' | 'online' | 'offline';

export interface Toast {
  id: number;
  text: string;
  icon?: string;
  avatar?: { name: string; avatar: string | null; color: string };
  onTap?: () => void;
  /** Сколько раз подряд пришло одно и то же */
  n?: number;
}

const MAX_TOASTS = 2;
const toastTimers = new Map<number, number>();

interface State {
  me: Me | null;
  conn: ConnState;
  friends: Record<string, Friend>;
  incoming: PendingUser[];
  outgoing: PendingUser[];
  chats: Record<string, ChatSummary>;
  messages: Record<string, Message[]>;
  hasMore: Record<string, boolean>;
  typing: Record<string, number>;
  myLocation: Location | null;
  locationSource: 'gps' | 'ip' | 'manual' | null;
  tab: Tab;
  /** Открытая переписка (поверх вкладки «чаты») */
  chatWith: string | null;
  selectedFriend: string | null;
  market: Market | null;
  /** Мои места и места друзей */
  places: Place[];
  toasts: Toast[];
  soundOn: boolean;
}

export const useStore = create<State>(() => ({
  me: null,
  conn: 'connecting',
  friends: {},
  incoming: [],
  outgoing: [],
  chats: {},
  messages: {},
  hasMore: {},
  typing: {},
  myLocation: null,
  locationSource: null,
  tab: 'map',
  chatWith: null,
  selectedFriend: null,
  market: null,
  places: [],
  toasts: [],
  soundOn: (() => {
    try {
      return localStorage.getItem('glow:sound') !== 'off';
    } catch {
      return true;
    }
  })()
}));

const set = useStore.setState;
const get = useStore.getState;

let seq = 1;

export const actions = {
  reset() {
    set({
      me: null, friends: {}, incoming: [], outgoing: [], chats: {}, messages: {}, hasMore: {},
      typing: {}, tab: 'map', chatWith: null, selectedFriend: null, market: null, places: [], toasts: []
    });
  },

  setFriends(list: Friend[], incoming: PendingUser[], outgoing: PendingUser[]) {
    set({ friends: Object.fromEntries(list.map((f) => [f.id, f])), incoming, outgoing });
  },

  upsertFriend(friend: Friend) {
    set((s) => ({
      friends: { ...s.friends, [friend.id]: { ...s.friends[friend.id], ...friend } },
      incoming: s.incoming.filter((u) => u.id !== friend.id),
      outgoing: s.outgoing.filter((u) => u.id !== friend.id)
    }));
  },

  removeFriend(id: string) {
    set((s) => {
      const friends = { ...s.friends };
      delete friends[id];
      const chats = { ...s.chats };
      delete chats[id];
      return {
        friends,
        chats,
        incoming: s.incoming.filter((u) => u.id !== id),
        outgoing: s.outgoing.filter((u) => u.id !== id),
        selectedFriend: s.selectedFriend === id ? null : s.selectedFriend,
        chatWith: s.chatWith === id ? null : s.chatWith
      };
    });
  },

  patchFriend(id: string, patch: Partial<Friend>) {
    set((s) => (s.friends[id] ? { friends: { ...s.friends, [id]: { ...s.friends[id], ...patch } } } : {}));
  },

  /** Несколько правок друзей за один раз: одна перерисовка вместо отдельной на каждого друга */
  patchFriends(list: [string, Partial<Friend>][]) {
    set((s) => {
      let friends: Record<string, Friend> | null = null;
      for (const [id, patch] of list) {
        const cur = (friends ?? s.friends)[id];
        if (!cur) continue;
        friends ??= { ...s.friends };
        friends[id] = { ...cur, ...patch };
      }
      return friends ? { friends } : {};
    });
  },

  setChats(list: ChatSummary[]) {
    set({ chats: Object.fromEntries(list.map((c) => [c.friendId, c])) });
  },

  setMessages(friendId: string, list: Message[], hasMore: boolean, prepend = false) {
    set((s) => {
      const existing = s.messages[friendId] || [];
      const merged = prepend ? [...list, ...existing] : mergeMessages(existing, list);
      return { messages: { ...s.messages, [friendId]: merged }, hasMore: { ...s.hasMore, [friendId]: hasMore } };
    });
  },

  /** Новое сообщение (из сокета или ответа сервера) */
  addMessage(m: Message, localId?: number) {
    const me = get().me;
    if (!me) return;
    const friendId = m.from === me.id ? m.to : m.from;
    set((s) => {
      let list = s.messages[friendId] || [];
      const dup = list.some((x) => x.id === m.id);
      let at = localId !== undefined ? list.findIndex((x) => x.id === localId) : -1;
      // Сервер шлёт своё сообщение и по сокету, и в ответе — оба раза оно должно занять место локального, а не стать вторым пузырём
      if (at < 0 && localId === undefined && m.from === me.id) at = list.findIndex((x) => x.pending && x.kind === m.kind && x.body === m.body);
      if (at >= 0 && !dup) {
        // Подтверждённое сообщение встаёт на место локального и сохраняет его ключ
        list = list.slice();
        list[at] = { ...m, localKey: list[at].localKey ?? list[at].id };
      } else {
        if (at >= 0) list = list.filter((_, i) => i !== at);
        if (!dup) list = [...list, m];
      }
      const chat = s.chats[friendId] || { friendId, last: null, unread: 0 };
      const chatOpen = s.chatWith === friendId;
      const isNewIncoming = m.from !== me.id && !(s.messages[friendId] || []).some((x) => x.id === m.id);
      return {
        messages: { ...s.messages, [friendId]: list },
        chats: {
          ...s.chats,
          [friendId]: {
            ...chat,
            last: !chat.last || chat.last.id <= m.id ? m : chat.last,
            unread: isNewIncoming && !chatOpen ? chat.unread + 1 : chat.unread
          }
        },
        typing: m.from !== me.id ? { ...s.typing, [friendId]: 0 } : s.typing
      };
    });
  },

  addPending(friendId: string, m: Message) {
    set((s) => ({ messages: { ...s.messages, [friendId]: [...(s.messages[friendId] || []), m] } }));
  },

  markFailed(friendId: string, localId: number) {
    set((s) => ({
      messages: {
        ...s.messages,
        [friendId]: (s.messages[friendId] || []).map((x) => (x.id === localId ? { ...x, pending: false, failed: true } : x))
      }
    }));
  },

  updateMessage(m: Message) {
    const me = get().me;
    if (!me) return;
    const friendId = m.from === me.id ? m.to : m.from;
    set((s) => ({
      messages: { ...s.messages, [friendId]: (s.messages[friendId] || []).map((x) => (x.id === m.id ? m : x)) },
      chats: s.chats[friendId]?.last?.id === m.id ? { ...s.chats, [friendId]: { ...s.chats[friendId], last: m } } : s.chats
    }));
  },

  deleteMessage(id: number, from: string, to: string) {
    const me = get().me;
    if (!me) return;
    const friendId = from === me.id ? to : from;
    set((s) => {
      const list = (s.messages[friendId] || []).filter((x) => x.id !== id);
      const chat = s.chats[friendId];
      return {
        messages: { ...s.messages, [friendId]: list },
        chats: chat && chat.last?.id === id ? { ...s.chats, [friendId]: { ...chat, last: list[list.length - 1] || null } } : s.chats
      };
    });
  },

  /** Друг прочитал мои сообщения */
  markReadBy(friendId: string, at: number) {
    const me = get().me;
    if (!me) return;
    set((s) => ({
      messages: {
        ...s.messages,
        [friendId]: (s.messages[friendId] || []).map((x) => (x.from === me.id && !x.readAt ? { ...x, readAt: at } : x))
      }
    }));
  },

  clearUnread(friendId: string) {
    set((s) => (s.chats[friendId] ? { chats: { ...s.chats, [friendId]: { ...s.chats[friendId], unread: 0 } } } : {}));
  },

  setTyping(friendId: string) {
    set((s) => ({ typing: { ...s.typing, [friendId]: Date.now() } }));
  },

  setTab(tab: Tab) {
    set({ tab, chatWith: null });
    if (tab !== 'map') set({ selectedFriend: null });
  },

  /** Открыть переписку; null — вернуться к списку чатов */
  openChat(friendId: string | null) {
    set(friendId ? { tab: 'chats', chatWith: friendId, selectedFriend: null } : { chatWith: null });
  },

  /** Показать друга на карте */
  showFriend(id: string) {
    set({ tab: 'map', chatWith: null, selectedFriend: id });
  },

  setMarket(market: Market) {
    set({ market });
  },

  setStars(stars: number) {
    set((s) => (s.me ? { me: { ...s.me, stars } } : {}));
  },

  selectFriend(id: string | null) {
    set({ selectedFriend: id });
  },

  // На экране не больше двух уведомлений: остальные обновляют последнее, а не копятся стопкой
  toast(t: Omit<Toast, 'id'>) {
    const same = get().toasts.find((x) => x.text === t.text);
    const last = get().toasts[get().toasts.length - 1];
    const id = same ? same.id : get().toasts.length >= MAX_TOASTS && last ? last.id : seq++;
    const next: Toast = { ...t, id, n: same ? (same.n ?? 1) + 1 : 1 };
    set((s) => ({ toasts: s.toasts.some((x) => x.id === id) ? s.toasts.map((x) => (x.id === id ? next : x)) : [...s.toasts, next] }));
    window.clearTimeout(toastTimers.get(id));
    toastTimers.set(id, window.setTimeout(() => actions.dismissToast(id), 3800));
  },

  dismissToast(id: number) {
    window.clearTimeout(toastTimers.get(id));
    toastTimers.delete(id);
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },

  setSound(on: boolean) {
    set({ soundOn: on });
    try {
      localStorage.setItem('glow:sound', on ? 'on' : 'off');
    } catch {
      /* хранилище недоступно */
    }
  }
};

function mergeMessages(existing: Message[], incoming: Message[]) {
  const byId = new Map<number, Message>();
  for (const m of existing) if (!m.pending && !m.failed) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, byId.get(m.id)?.localKey !== undefined ? { ...m, localKey: byId.get(m.id)!.localKey } : m);
  const local = existing.filter((m) => m.pending || m.failed);
  return [...[...byId.values()].sort((a, b) => a.id - b.id), ...local];
}

export function totalUnread(chats: Record<string, ChatSummary>) {
  return Object.values(chats).reduce((n, c) => n + c.unread, 0);
}
