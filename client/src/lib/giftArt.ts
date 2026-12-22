// У каждого подарка свой фон и узор — как у коллекционных подарков. Они выводятся из номера подарка,
// поэтому у всех устройств совпадают, а сервер ничего хранить не должен.

import { assetUrl } from './config';
import type { ReceivedGift } from './types';

export interface Backdrop {
  name: string;
  /** Номер картинки в public/backdrops (01.webp … 24.webp) */
  img: string;
  /** Запасной градиент, пока картинка грузится: центр и край */
  from: string;
  to: string;
  /** Чем больше вес, тем чаще встречается (редкость в процентах считается из весов) */
  weight: number;
}

export const BACKDROPS: Backdrop[] = [
  // Лист 1: частые и средние
  { name: 'ночной синий', img: '01', from: '#34407a', to: '#10132b', weight: 14 },
  { name: 'сливовый', img: '02', from: '#6b2f77', to: '#1c0f26', weight: 13 },
  { name: 'изумрудный', img: '03', from: '#1f7a62', to: '#0a2420', weight: 11 },
  { name: 'закатный', img: '04', from: '#c2563a', to: '#2b1118', weight: 10 },
  { name: 'лаймовый', img: '05', from: '#7d9a22', to: '#1b2208', weight: 8 },
  { name: 'арктический', img: '06', from: '#3b8fb8', to: '#0d2230', weight: 7 },
  { name: 'розовый кварц', img: '07', from: '#c25a8f', to: '#2a1021', weight: 5 },
  { name: 'глубокая бирюза', img: '08', from: '#1d6f7a', to: '#0a2127', weight: 6 },
  { name: 'песочный', img: '09', from: '#b8895a', to: '#2a1d12', weight: 5 },
  { name: 'вишнёвый', img: '10', from: '#b8323f', to: '#2a0d12', weight: 5 },
  { name: 'облачный', img: '11', from: '#5b6f8a', to: '#141a24', weight: 4 },
  { name: 'мятный', img: '12', from: '#3fae93', to: '#0e2923', weight: 4 },
  // Лист 2: редкие и особые
  { name: 'золотой', img: '13', from: '#c79a2d', to: '#2a1f08', weight: 3 },
  { name: 'ультрафиолет', img: '14', from: '#7a43ff', to: '#160b3b', weight: 2.5 },
  { name: 'чёрный жемчуг', img: '15', from: '#4a4a55', to: '#08080b', weight: 1.5 },
  { name: 'голографический', img: '16', from: '#c9b6f2', to: '#5b6f9a', weight: 1.5 },
  { name: 'галактика', img: '17', from: '#5a3f9a', to: '#0d0b2a', weight: 2 },
  { name: 'северное сияние', img: '18', from: '#2fae9a', to: '#0b1d3a', weight: 2 },
  { name: 'лава', img: '19', from: '#c2501c', to: '#140806', weight: 1.5 },
  { name: 'сахарная вата', img: '20', from: '#f1a6c8', to: '#9fc9ee', weight: 2 },
  { name: 'кибер-неон', img: '21', from: '#12809a', to: '#07142b', weight: 1.5 },
  { name: 'королевский бархат', img: '22', from: '#c79a5a', to: '#3a0a1a', weight: 1.5 },
  { name: 'серебряный хром', img: '23', from: '#d9dde3', to: '#4a4f58', weight: 1 },
  { name: 'радужное стекло', img: '24', from: '#b8a6f2', to: '#7ad0c8', weight: 1 }
];

const TOTAL = BACKDROPS.reduce((n, b) => n + b.weight, 0);

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

export function giftBackdrop(giftId: string, serial: number) {
  let r = hash(`${giftId}:${serial}`) * TOTAL;
  for (const b of BACKDROPS) {
    r -= b.weight;
    if (r < 0) return { ...b, rarity: Math.round((b.weight / TOTAL) * 1000) / 10 };
  }
  const b = BACKDROPS[0];
  return { ...b, rarity: Math.round((b.weight / TOTAL) * 1000) / 10 };
}

export interface GiftLookView {
  backdrop: { name: string; from: string; to: string; pattern: string; img: string | null; rarity: number };
  symbol: { id: string; name: string; rarity: number } | null;
}

/** Как выглядит подарок: что выпало при дарении, а у старых подарков — фон по номеру, без узора */
export function giftLook(g: Pick<ReceivedGift, 'gift' | 'serial' | 'look'>): GiftLookView {
  if (g.look) return g.look;
  const b = giftBackdrop(g.gift, g.serial);
  return { backdrop: { name: b.name, from: b.from, to: b.to, img: b.img, pattern: 'rgba(255,255,255,0.35)', rarity: b.rarity }, symbol: null };
}

// ---------- Цвет и фон карточки ----------

type RGB = [number, number, number];

function rgbOf(hex: string): RGB | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const hexOf = ([r, g, b]: RGB) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const luma = ([r, g, b]: RGB) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

function toHsl([r, g, b]: RGB): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function fromHsl(h: number, s: number, l: number): RGB {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255;
  };
  return [f(0), f(8), f(4)];
}

export interface GiftPaint {
  /** Фон карточки: тёплый светлый центр → цвет подарка → затемнённые края */
  gradient: string;
  /** Тон узора: тот же цвет, но темнее фона */
  ink: string;
  /** Плотность узора: на тёмных фонах темнее не получится, поэтому он плотнее */
  alpha: number;
}

/**
 * Краски карточки подарка, как у коллекционных подарков Telegram: центр светлее и теплее, края темнее на ~30%,
 * узор — тон в тон, на 18% темнее самого фона (ярко-белые иконки рябили).
 */
export function giftPaint(b: GiftLookView['backdrop']): GiftPaint {
  const base = rgbOf(b.from);
  if (!base) return { gradient: `radial-gradient(circle at 50% 48%, ${b.from} 0%, ${b.to} 100%)`, ink: '#000000', alpha: 0.2 };
  const center = mix(base, [255, 236, 214], 0.16);
  const edge = mix(base, [0, 0, 0], 0.32);
  const [h, s, l] = toHsl(base);
  const ink = fromHsl(h, Math.min(1, s * 1.05), Math.max(0.04, l - 0.22));
  // Светлые фоны (серебро, сахарная вата) держат лёгкий узор, тёмные — плотнее
  const alpha = 0.7 - 0.28 * Math.min(1, Math.max(0, (luma(base) - 0.2) / 0.5));
  return {
    gradient: `radial-gradient(circle at 50% 48%, ${hexOf(center)} 0%, ${hexOf(base)} 58%, ${hexOf(edge)} 100%)`,
    ink: hexOf(ink),
    alpha: Math.round(alpha * 100) / 100
  };
}

/** Фон-картинка: поверх неё лёгкая виньетка, чтобы края были темнее, как у цветных фонов */
const VIGNETTE = 'radial-gradient(circle at 50% 48%, rgba(0,0,0,0) 52%, rgba(0,0,0,0.3) 100%)';

// ---------- Узор одним слоем ----------
// Раньше каждый символ был отдельным <span> с CSS-маской: в сетке из 30 подарков набирались сотни масок, и прокрутка
// рвалась. Теперь узор целиком рисуется один раз на <canvas> и ложится на карточку одним фоном-картинкой.
// Результат кэшируется: одинаковые «символ + цвет» у разных подарков используют одну картинку.

interface Ring {
  n: number;
  r: number;
  size: number;
  opacity: number;
  turn: number;
}

// Крупный фон (шапка окна подарка): первое кольцо сразу за подарком, дальние заполняют бока. Радиус и размер — доли стороны квадрата
const HERO_RINGS: Ring[] = [
  { n: 8, r: 0.34, size: 0.12, opacity: 1, turn: 22.5 },
  { n: 12, r: 0.5, size: 0.105, opacity: 0.85, turn: 0 },
  { n: 16, r: 0.67, size: 0.095, opacity: 0.7, turn: 11 },
  { n: 22, r: 0.86, size: 0.085, opacity: 0.55, turn: 5 }
];

// Плитка в сетке: подарок занимает середину, поэтому кольца идут по краю плитки и по углам
const TILE_RINGS: Ring[] = [
  { n: 8, r: 0.415, size: 0.15, opacity: 1, turn: 22.5 },
  { n: 12, r: 0.62, size: 0.13, opacity: 0.8, turn: 0 }
];

export type GiftArtVariant = 'tile' | 'hero';

// Холст охватывает extent сторон квадрата; у шапки кольца выходят за квадрат, поэтому холст больше
const SPEC: Record<GiftArtVariant, { rings: Ring[]; extent: number; px: number; fadeR: number }> = {
  tile: { rings: TILE_RINGS, extent: 1, px: 256, fadeR: 0.707 },
  hero: { rings: HERO_RINGS, extent: 1.9, px: 1024, fadeR: 0.62 }
};

/** Размер картинки узора относительно карточки (для background-size): у шапки квадрат = 1.35 высоты × extent */
export const PATTERN_SIZE: Record<GiftArtVariant, string> = { tile: '100% 100%', hero: 'auto 256%' };

const symbols = new Map<string, Promise<HTMLImageElement | null>>();
function loadSymbol(id: string) {
  let p = symbols.get(id);
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image();
      // crossOrigin и пометка в адресе: без неё браузер мог отдать из кэша копию без CORS-заголовков, и холст стал бы «грязным»
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = `${assetUrl(`symbols/${id}.webp`)}?c=1`;
    });
    symbols.set(id, p);
  }
  return p;
}

const tinted = new Map<string, HTMLCanvasElement>();
function tint(img: HTMLImageElement, key: string, ink: string) {
  let c = tinted.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d')!;
    x.drawImage(img, 0, 0, 128, 128);
    x.globalCompositeOperation = 'source-in';
    x.fillStyle = ink;
    x.fillRect(0, 0, 128, 128);
    tinted.set(key, c);
  }
  return c;
}

const patterns = new Map<string, string>();
const building = new Map<string, Promise<string | null>>();
const MAX_PATTERNS = 300;

const patternKey = (symbolId: string, paint: GiftPaint, variant: GiftArtVariant) => `${variant}|${symbolId}|${paint.ink}|${paint.alpha}`;

async function buildPattern(symbolId: string, paint: GiftPaint, variant: GiftArtVariant, key: string): Promise<string | null> {
  const img = await loadSymbol(symbolId);
  if (!img) return null;
  const { rings, extent, px, fadeR } = SPEC[variant];
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const x = c.getContext('2d')!;
  const glyph = tint(img, `${symbolId}|${paint.ink}`, paint.ink);
  const unit = px / extent;
  for (const ring of rings) {
    const size = ring.size * unit;
    x.globalAlpha = paint.alpha * ring.opacity;
    for (let i = 0; i < ring.n; i++) {
      const a = ((i / ring.n) * 360 + ring.turn) * (Math.PI / 180);
      const cx = px / 2 + Math.cos(a) * ring.r * unit;
      const cy = px / 2 + Math.sin(a) * ring.r * unit;
      x.drawImage(glyph, cx - size / 2, cy - size / 2, size, size);
    }
  }
  // Затухание: под подарком узора нет, кольцом вокруг него он проявляется и тает к самым углам
  x.globalAlpha = 1;
  x.globalCompositeOperation = 'destination-in';
  const R = fadeR * unit;
  const g = x.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, R);
  g.addColorStop(0.18, 'rgba(0,0,0,0)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.85)');
  g.addColorStop(1, 'rgba(0,0,0,0.35)');
  x.fillStyle = g;
  x.fillRect(0, 0, px, px);
  const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/png'));
  if (!blob) return null;
  if (patterns.size >= MAX_PATTERNS) patterns.delete(patterns.keys().next().value as string);
  const url = URL.createObjectURL(blob);
  patterns.set(key, url);
  return url;
}

/** Картинка узора: из кэша сразу, иначе null, пока рисуется (onReady вызовется, когда готово) */
export function giftPattern(symbolId: string, paint: GiftPaint, variant: GiftArtVariant, onReady?: (url: string) => void) {
  const key = patternKey(symbolId, paint, variant);
  const hit = patterns.get(key);
  if (hit) return hit;
  if (onReady) {
    let job = building.get(key);
    if (!job) {
      job = buildPattern(symbolId, paint, variant, key)
        .catch(() => null)
        .finally(() => building.delete(key));
      building.set(key, job);
    }
    void job.then((url) => url && onReady(url));
  }
  return null;
}

/** Фон карточки подарка целиком: узор → (картинка + виньетка) → градиент. Всё одним свойством background */
export function giftBackground(look: GiftLookView, paint: GiftPaint, pattern: string | null, variant: GiftArtVariant) {
  const b = look.backdrop;
  const layers: string[] = [];
  if (pattern) layers.push(`url(${pattern}) center / ${PATTERN_SIZE[variant]} no-repeat`);
  if (b.img) layers.push(VIGNETTE, `url(${assetUrl(`backdrops/${b.img}.webp`)}) center / cover no-repeat`);
  layers.push(paint.gradient);
  return layers.join(', ');
}

/** Редкость модели подарка: доля среди всех подаренных, в процентах (если счётчики есть) */
export function modelRarity(sent: number | undefined, total: number) {
  if (!sent || !total) return null;
  return Math.max(0.1, Math.round((sent / total) * 1000) / 10);
}
