export interface User {
  id: string;
  username: string;
  name: string;
  avatar: string | null;
  color: string;
  bio: string;
  /** Три цвета фона профиля; null — фон из основного цвета */
  theme: string[] | null;
  /** Надетый хвост (id из маркета) */
  tail?: string | null;
  createdAt: number;
}

export interface Me extends User {
  ghost: boolean;
  stars: number;
}

export interface Location {
  lat: number;
  lng: number;
  accuracy: number;
  speed: number; // м/с
  heading: number;
  battery: number | null;
  charging: boolean;
  at: number;
  /** Датчики движения телефона (Android): false — лежит неподвижно. Друзьям не показывается, нужен серверу против подмены GPS */
  motion?: boolean;
}

export interface Friend extends User {
  online: boolean;
  lastSeen: number;
  ghost: boolean;
  location: Location | null;
}

export interface PendingUser extends User {
  at: number;
}

export type Relation = 'self' | 'friend' | 'incoming' | 'outgoing' | 'none';

export type MessageKind = 'text' | 'photo' | 'sticker' | 'voice';

export interface Message {
  id: number;
  from: string;
  to: string;
  kind: MessageKind;
  body: string;
  meta: { duration?: number; w?: number; h?: number } | null;
  reactions: Record<string, string>;
  createdAt: number;
  readAt: number | null;
  /** Локальное сообщение, ещё не подтверждённое сервером */
  pending?: boolean;
  failed?: boolean;
  /** Ключ для React: локальный id, под которым сообщение появилось, чтобы пузырь не пересоздавался, когда сервер дал настоящий id */
  localKey?: number;
}

export interface ChatSummary {
  friendId: string;
  last: Message | null;
  unread: number;
}

export type Tab = 'map' | 'friends' | 'chats' | 'market' | 'me';

export type Anim = 'bounce' | 'spin' | 'wobble' | 'shake' | 'pulse' | 'float' | 'flip' | 'boom';

export type Effect = 'pop' | 'spark' | 'ring' | 'shake' | 'confetti' | 'hearts' | 'boom' | 'smoke';

export interface Sticker {
  id: string;
  name: string;
  file: string;
  price: number;
  anim: Anim;
  /** Имя файла в ./sounds */
  sound: string;
  isNew: boolean;
  pack?: string;
  /** Что происходит при попадании брошенного стикера */
  effect?: Effect;
  color?: string;
  /** Больше не продаётся */
  archive?: boolean;
}

export interface Tail {
  id: string;
  name: string;
  price: number;
  /** Три картинки частиц в ./tails */
  particles: string[];
  isNew: boolean;
}

export type StarReason = 'signup' | 'daily' | 'message' | 'bump' | 'friend' | 'buy' | 'gift_in' | 'gift_out';

export interface GiftItem {
  id: string;
  name: string;
  /** Файл в ./gifts */
  file: string;
  price: number;
  /** Коллекционный подарок с ограниченным тиражом */
  rare?: boolean;
  limit?: number;
  /** Сколько уже подарено */
  sent?: number;
}

/** Подарок в чьём-то профиле */
export interface ReceivedGift {
  id: number;
  gift: string;
  comment: string;
  anonymous: boolean;
  /** null — анонимно */
  from: User | null;
  to: string;
  createdAt: number;
  /** Номер среди всех таких же подарков и сколько их выпущено */
  serial: number;
  supply: number;
  /** Стоимость в звёздах */
  price: number;
  /** Фон и узор, выпавшие при дарении (у старых подарков нет) */
  look?: {
    backdrop: { id: string; name: string; from: string; to: string; pattern: string; img: string | null; rarity: number };
    symbol: { id: string; name: string; rarity: number } | null;
  } | null;
}

/** Аватарка из истории профиля */
export interface AvatarItem {
  id: number;
  url: string;
  createdAt: number;
  isPrimary: boolean;
}

export interface Post {
  id: number;
  image: string;
  caption: string;
  createdAt: number;
}

export interface Market {
  catalog: Sticker[];
  tails: Tail[];
  gifts: GiftItem[];
  /** Надетый хвост */
  tail: string | null;
  owned: string[];
  today: { daily: boolean; messages: number; bumps: number };
}
