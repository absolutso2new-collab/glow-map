import { assetUrl } from './config';
import { useStore } from './store';
import type { GiftItem, Market, Sticker, Tail } from './types';

/** Стикер с готовыми адресами картинки: с сервера и вшитой в сборку копии */
export type StickerView = Sticker & { src: string; local: string };
export type TailView = Tail & { srcs: string[]; locals: string[] };

// Пока каталог не загрузился, рисуем хотя бы стикеры 3.0 (они вшиты в сборку)
const STARTERS: Sticker[] = [
  { id: 'fire', name: 'огонь', file: 'fire.png', price: 0, anim: 'boom', sound: 'sticker_sfx.mp3', isNew: false, archive: true },
  { id: 'kiss', name: 'чмок', file: 'kiss.png', price: 0, anim: 'pulse', sound: 'cartoon.wav', isNew: false, archive: true },
  { id: 'star', name: 'звезда', file: 'star.png', price: 0, anim: 'spin', sound: 'sparkle.ogg', isNew: false, archive: true },
  { id: 'ghost', name: 'бу', file: 'ghost.png', price: 0, anim: 'float', sound: 'wobble.ogg', isNew: false, archive: true },
  { id: 'money', name: 'деньги', file: 'money.png', price: 0, anim: 'flip', sound: 'coin.ogg', isNew: false, archive: true },
  { id: 'banana', name: 'банан', file: 'banana.png', price: 0, anim: 'wobble', sound: 'boing.ogg', isNew: false, archive: true },
  { id: 'eggplant', name: 'баклажан', file: 'eggplant.png', price: 0, anim: 'bounce', sound: 'boing.ogg', isNew: false, archive: true }
];

const CACHE_KEY = 'glow:catalog';
const TAILS_KEY = 'glow:tails';

const view = (s: Sticker): StickerView => ({ ...s, src: assetUrl(`stickers/${s.file}`), local: `./stickers/${s.file}` });
const tailView = (t: Tail): TailView => ({
  ...t,
  srcs: t.particles.map((p) => assetUrl(`tails/${p}`)),
  locals: t.particles.map((p) => `./tails/${p}`)
});

function load<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

let cached: Sticker[] | null = load(CACHE_KEY);
let cachedTails: Tail[] | null = load(TAILS_KEY);

// Каталоги пересчитывались при каждом вызове (giftById — для каждой плитки в сетке): теперь результат помнится,
// пока не сменился сам список в сторе
function memo<A extends object, R>(fn: (a: A) => R) {
  let lastKey: unknown = undefined;
  let last: R;
  let has = false;
  return (a: A) => {
    if (has && lastKey === a) return last;
    last = fn(a);
    lastKey = a;
    has = true;
    return last;
  };
}

const catalogOf = memo((list: Sticker[]) => list.map(view));
const tailsOf = memo((list: Tail[]) => list.map(tailView));
const NO_TAILS: Tail[] = [];
const NO_GIFTS: GiftItem[] = [];

/** Каталог с сервера, а пока его нет — сохранённый с прошлого запуска или стартовый набор */
export function catalog(market: Market | null = useStore.getState().market): StickerView[] {
  return catalogOf(market?.catalog ?? cached ?? STARTERS);
}

export function tailsCatalog(market: Market | null = useStore.getState().market): TailView[] {
  return tailsOf(market?.tails ?? cachedTails ?? NO_TAILS);
}

export type GiftView = GiftItem & { src: string; local: string };

const giftsOf = memo((list: GiftItem[]) => list.map((g) => ({ ...g, src: assetUrl(`gifts/${g.file}`), local: `./gifts/${g.file}` })));
const giftIndex = memo((list: GiftView[]) => new Map(list.map((g) => [g.id, g])));

export function giftsCatalog(market: Market | null = useStore.getState().market): GiftView[] {
  return giftsOf(market?.gifts ?? NO_GIFTS);
}

export function giftById(id: string): GiftView | null {
  return giftIndex(giftsCatalog()).get(id) ?? null;
}

export function tailById(id: string | null | undefined): TailView | null {
  if (!id) return null;
  return tailsCatalog().find((t) => t.id === id) ?? null;
}

export function saveCatalog(list: Sticker[], tails: Tail[] = []) {
  cached = list;
  cachedTails = tails;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(list));
    localStorage.setItem(TAILS_KEY, JSON.stringify(tails));
  } catch {
    /* хранилище недоступно */
  }
}

/** Неизвестный стикер (старое сообщение, удалённый из каталога) рисуем звездой */
export function stickerById(id: string): StickerView {
  const found = catalog().find((s) => s.id === id) ?? STARTERS.find((s) => s.id === id);
  return found ? ('src' in found ? (found as StickerView) : view(found)) : view(STARTERS[2]);
}

export function isOwned(s: { id: string; price: number }, market: Market | null = useStore.getState().market) {
  return s.price === 0 || !!market?.owned.includes(s.id);
}

/** Стикеры, которые можно кинуть или отправить: бесплатные, купленные и купленные из архива */
export function sendable(market: Market | null) {
  return catalog(market).filter((s) => isOwned(s, market) && (!s.archive || s.price > 0));
}

export function useOwnedStickers() {
  const market = useStore((st) => st.market);
  return sendable(market);
}

/** Сетка для бросков: сначала свои, потом закрытые (с замком — тап ведёт к покупке) */
export function useThrowGrid() {
  const market = useStore((st) => st.market);
  const all = catalog(market).filter((s) => !s.archive || (s.price > 0 && isOwned(s, market)));
  return {
    open: all.filter((s) => isOwned(s, market)),
    locked: all.filter((s) => !isOwned(s, market))
  };
}

export const REACTIONS = ['❤️', '😂', '🔥', '😮', '😢', '👍'];

