// Внешний вид NFT-подарка, как у коллекционных подарков Telegram: фон (цвет или картинка) и узор из символов.
// Сочетание выпадает случайно в момент дарения (по весам редкости) и хранится у подарка навсегда.
import { randomInt } from 'node:crypto';
import { existsSync } from 'fs';
import { join } from 'path';

export interface NftBackdrop {
  id: string;
  name: string;
  /** Центр и край радиального фона */
  from: string;
  to: string;
  /** Цвет узора поверх фона */
  pattern: string;
  /** Картинка в client/public/backdrops (особые фоны) */
  img?: string;
  weight: number;
}

export interface NftSymbol {
  id: string;
  name: string;
  weight: number;
}

/** Темнее/светлее цвета: k < 1 — темнее, k > 1 — светлее */
function shade(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(k < 1 ? v * k : v + (255 - v) * (k - 1));
  const r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255);
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
}

// Цвет: имя, центр, вес (чем меньше, тем реже)
const COLORS: [string, string, string, number][] = [
  // частые
  ['midnight', 'полночь', '#3b4a8c', 3], ['navy', 'морской', '#2e5b9a', 3], ['sky', 'небесный', '#4a9fd8', 3],
  ['azure', 'лазурный', '#3fa7c9', 3], ['turquoise', 'бирюзовый', '#2fb5a8', 3], ['jade', 'нефритовый', '#3aa57a', 3],
  ['pine', 'хвойный', '#3d7d5c', 3], ['olive', 'оливковый', '#7d8c3a', 3], ['khaki', 'хаки', '#8f8a5a', 3],
  ['caramel', 'карамельный', '#c48a3c', 3], ['copper', 'медный', '#b8693a', 3], ['tomato', 'томатный', '#d9533b', 3],
  ['coral', 'коралловый', '#e0705a', 3], ['raspberry', 'малиновый', '#c94068', 3], ['rosewood', 'розовое дерево', '#a3545e', 3],
  ['plum', 'сливовый', '#7a3f8c', 3], ['lavender', 'лавандовый', '#8a74c9', 3], ['indigo', 'индиго', '#5a4bc0', 3],
  ['steel', 'стальной', '#5f7389', 3], ['silver_blue', 'серебристо-голубой', '#6f8fb0', 3], ['sand', 'песочный', '#b89c74', 3],
  ['chestnut', 'каштановый', '#8a5440', 3], ['moss', 'мшистый', '#5e7a3f', 3], ['graphite', 'графит', '#4b4f58', 3],
  // необычные
  ['electric_purple', 'электрик', '#9b4dff', 1.5], ['neon_blue', 'неоновый синий', '#3b6bff', 1.5], ['mint', 'мятный', '#3fd6a8', 1.5],
  ['pistachio', 'фисташковый', '#9cc95a', 1.5], ['mustard', 'горчичный', '#d6a62a', 1.5], ['persimmon', 'хурма', '#ec7a3b', 1.5],
  ['fandango', 'фанданго', '#c63f9c', 1.5], ['cyberpunk', 'киберпанк', '#7a5cff', 1.5], ['aquamarine', 'аквамарин', '#46c9c0', 1.5],
  ['strawberry', 'клубничный', '#e8485f', 1.5], ['peach', 'персиковый', '#f0a07a', 1.5], ['ruby', 'рубиновый', '#b8203f', 1.5],
  // редкие
  ['gold', 'золотой', '#d4a53a', 0.6], ['platinum', 'платиновый', '#b9c2cc', 0.6], ['onyx', 'оникс', '#2a2a30', 0.6],
  ['ivory', 'слоновая кость', '#d8cfb8', 0.6], ['blood', 'кровавая луна', '#8a1424', 0.5], ['ice', 'ледяной', '#a8dcf0', 0.5],
  // легендарные
  ['black', 'чёрный', '#141418', 0.25], ['white_gold', 'белое золото', '#e8dcc0', 0.25]
];

// Особые фоны-картинки (лист 1 — частые, лист 2 — редкие)
const IMAGES: [string, string, string, string, number][] = [
  ['01', 'ночной синий', '#34407a', '#10132b', 1], ['02', 'сливовая ночь', '#6b2f77', '#1c0f26', 1], ['03', 'изумрудный лес', '#1f7a62', '#0a2420', 1],
  ['04', 'закатный', '#c2563a', '#2b1118', 1], ['05', 'лаймовый', '#7d9a22', '#1b2208', 1], ['06', 'арктический', '#3b8fb8', '#0d2230', 1],
  ['07', 'розовый кварц', '#c25a8f', '#2a1021', 1], ['08', 'глубокая бирюза', '#1d6f7a', '#0a2127', 1], ['09', 'дюны', '#b8895a', '#2a1d12', 1],
  ['10', 'вишнёвый', '#b8323f', '#2a0d12', 1], ['11', 'облачный', '#5b6f8a', '#141a24', 1], ['12', 'мятный бриз', '#3fae93', '#0e2923', 1],
  ['13', 'золото', '#c79a2d', '#2a1f08', 0.3], ['14', 'ультрафиолет', '#7a43ff', '#160b3b', 0.3], ['15', 'чёрный жемчуг', '#4a4a55', '#08080b', 0.2],
  ['16', 'голография', '#c9b6f2', '#5b6f9a', 0.2], ['17', 'галактика', '#5a3f9a', '#0d0b2a', 0.25], ['18', 'северное сияние', '#2fae9a', '#0b1d3a', 0.25],
  ['19', 'лава', '#c2501c', '#140806', 0.2], ['20', 'сахарная вата', '#f1a6c8', '#9fc9ee', 0.25], ['21', 'кибер-неон', '#12809a', '#07142b', 0.2],
  ['22', 'королевский бархат', '#c79a5a', '#3a0a1a', 0.2], ['23', 'серебряный хром', '#d9dde3', '#4a4f58', 0.15], ['24', 'радужное стекло', '#b8a6f2', '#7ad0c8', 0.15]
];

export const BACKDROPS: NftBackdrop[] = [
  ...COLORS.map(([id, name, c, weight]) => ({ id, name, from: shade(c, 1.12), to: shade(c, 0.42), pattern: shade(c, 0.62), weight })),
  ...IMAGES.map(([n, name, from, to, weight]) => ({ id: `img${n}`, name, from, to, pattern: 'rgba(255,255,255,0.5)', img: n, weight }))
];

// Узоры: id = имя файла client/public/symbols/<id>.webp (листы sym-1…4 из design/prompts-nft.md)
const SYMBOL_NAMES: [string, string, number?][] = [
  ['star', 'звезда'], ['heart', 'сердце'], ['moon', 'месяц'], ['sun', 'солнце'], ['cloud', 'облако'], ['bolt', 'молния'], ['flame', 'пламя'],
  ['drop', 'капля'], ['snowflake', 'снежинка'], ['leaf', 'лист'], ['flower', 'цветок'], ['clover', 'клевер', 0.5], ['crown', 'корона', 0.3],
  ['diamond', 'бриллиант', 0.3], ['key', 'ключ'], ['lock', 'замок'], ['anchor', 'якорь'], ['skull', 'череп', 0.6], ['ghost', 'призрак'],
  ['cat', 'кот'], ['bat', 'летучая мышь'], ['spider', 'паук'], ['butterfly', 'бабочка'], ['bird', 'птица'], ['fish', 'рыбка'],
  ['paw', 'лапка'], ['bone', 'косточка'], ['mushroom', 'гриб'], ['cactus', 'кактус'], ['palm', 'пальма'], ['note', 'нота'],
  ['headphones', 'наушники'], ['guitar', 'гитара'], ['mic', 'микрофон'], ['camera', 'камера'], ['gamepad', 'геймпад'], ['rocket', 'ракета'],
  ['planet', 'планета'], ['ufo', 'НЛО', 0.4], ['alien', 'пришелец', 0.5], ['eye', 'глаз'], ['hand', 'ладонь'], ['peace', 'мир'],
  ['horseshoe', 'подкова', 0.5], ['dice', 'кубик'], ['spade', 'пики'], ['club', 'трефы'], ['knight', 'конь'], ['sword', 'меч'], ['shield', 'щит'],
  ['bow', 'лук'], ['bomb', 'бомба'], ['rose', 'роза'], ['tulip', 'тюльпан'], ['cherries', 'вишни'], ['apple', 'яблоко'],
  ['strawberry', 'клубника'], ['icecream', 'мороженое'], ['donut', 'пончик'], ['cupcake', 'капкейк'], ['coffee', 'кофе'], ['pizza', 'пицца'],
  ['burger', 'бургер'], ['lollipop', 'леденец'], ['candy', 'конфета'], ['cake', 'торт'], ['gift', 'подарок'], ['balloon', 'шарик'],
  ['partyhat', 'колпак'], ['champagne', 'бокал'], ['jewel_crown', 'венец', 0.3], ['ring', 'кольцо', 0.4], ['lipstick', 'помада'],
  ['heel', 'туфелька'], ['sunglasses', 'очки'], ['pumpkin', 'тыква'], ['witch_hat', 'шляпа ведьмы'], ['cauldron', 'котёл'],
  ['crystal_ball', 'шар судьбы', 0.5], ['wand', 'палочка'], ['potion', 'зелье'], ['feather', 'перо'], ['owl', 'сова'], ['fox', 'лиса'],
  ['bunny', 'зайка'], ['bear', 'мишка'], ['frog', 'лягушка'], ['snail', 'улитка'], ['turtle', 'черепаха'], ['whale', 'кит'],
  ['dolphin', 'дельфин'], ['octopus', 'осьминог'], ['shell', 'ракушка'], ['wave', 'волна'], ['mountain', 'гора'], ['tree', 'дерево'],
  ['night', 'ночь'], ['comet', 'комета', 0.5], ['earth', 'земля'], ['infinity', 'бесконечность', 0.25]
];

const ALL_SYMBOLS: NftSymbol[] = SYMBOL_NAMES.map(([id, name, weight]) => ({ id, name, weight: weight ?? 1 }));

/** Узоры, у которых уже есть картинка (листы приходят по частям) */
export function availableSymbols(webDir: string) {
  return ALL_SYMBOLS.filter((s) => existsSync(join(webDir, 'symbols', `${s.id}.webp`)));
}

// Веса дробные (0.25, 1.5…), а randomInt берёт только целые — считаем в тысячных долях
const SCALE = 1000;
const units = (w: number) => Math.max(0, Math.round(w * SCALE));

/** Взвешенный выбор на криптостойком генераторе: результат нельзя предсказать по прошлым подаркам */
function pick<T extends { weight: number }>(list: T[]): T | null {
  const total = list.reduce((n, x) => n + units(x.weight), 0);
  if (!list.length || total <= 0) return null;
  let r = randomInt(total);
  for (const x of list) {
    r -= units(x.weight);
    if (r < 0) return x;
  }
  return list[list.length - 1];
}

const rarity = (w: number, list: { weight: number }[]) => Math.round((w / list.reduce((n, x) => n + x.weight, 0)) * 1000) / 10;

export function rollLook(symbols: NftSymbol[]) {
  return { backdrop: pick(BACKDROPS)!.id, symbol: pick(symbols)?.id ?? null };
}

const backdrops = new Map(BACKDROPS.map((b) => [b.id, b]));
const symbolMap = new Map(ALL_SYMBOLS.map((s) => [s.id, s]));

/** Что отдаём клиенту: всё, чтобы нарисовать подарок, и редкость каждой части в процентах */
export function lookView(backdropId: string | null, symbolId: string | null) {
  const b = backdropId ? backdrops.get(backdropId) : undefined;
  if (!b) return null;
  const s = symbolId ? symbolMap.get(symbolId) : undefined;
  return {
    backdrop: { id: b.id, name: b.name, from: b.from, to: b.to, pattern: b.pattern, img: b.img ?? null, rarity: rarity(b.weight, BACKDROPS) },
    symbol: s ? { id: s.id, name: s.name, rarity: rarity(s.weight, ALL_SYMBOLS) } : null
  };
}
