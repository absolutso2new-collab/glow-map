// Каталог маркета — единственный источник цен, анимаций, звуков и эффектов.
// Картинки стикеров: client/public/stickers/<file>, частицы хвостов: client/public/tails/<particle>,
// звуки: client/public/sounds/<sound>.

import { existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { NFT_SHEETS } from './nftGifts.js';

export type Anim = 'bounce' | 'spin' | 'wobble' | 'shake' | 'pulse' | 'float' | 'flip' | 'boom';
/** Что происходит при попадании брошенного стикера в метку друга */
export type Effect = 'pop' | 'spark' | 'ring' | 'shake' | 'confetti' | 'hearts' | 'boom' | 'smoke';

export interface CatalogSticker {
  id: string;
  name: string;
  /** Файл в client/public/stickers (имя поля оставлено для клиентов 3.0) */
  file: string;
  price: number;
  anim: Anim;
  sound: string;
  isNew: boolean;
  pack: string;
  effect: Effect;
  /** Цвет волны/искр эффекта */
  color?: string;
  /** Больше не продаётся; у кого есть — остаётся */
  archive?: boolean;
}

export interface CatalogTail {
  id: string;
  name: string;
  price: number;
  /** Три картинки частиц в client/public/tails */
  particles: string[];
  isNew: boolean;
}

type Opts = { effect?: Effect; color?: string; anim?: Anim; sound?: string; isNew?: boolean };

function pack(name: string, defaults: { anim: Anim; sound: string; effect: Effect }, items: [string, string, number, Opts?][]): CatalogSticker[] {
  return items.map(([id, title, price, o = {}]) => ({
    id,
    name: title,
    file: `${id}.webp`,
    price,
    anim: o.anim ?? defaults.anim,
    sound: o.sound ?? defaults.sound,
    effect: o.effect ?? defaults.effect,
    color: o.color,
    isNew: o.isNew ?? false,
    pack: name
  }));
}

// Бесплатные паки для бросков — есть у всех
const FREE = [
  ...pack('эмоции', { anim: 'bounce', sound: 'boing.ogg', effect: 'pop' }, [
    ['heart_eyes', 'влюблён', 0, { effect: 'hearts', anim: 'pulse', sound: 'heartbeat.ogg' }],
    ['angry', 'злюка', 0, { effect: 'shake', anim: 'shake', sound: 'shake.ogg' }],
    ['rofl', 'ору', 0, { anim: 'wobble' }],
    ['crying', 'плачу', 0, { anim: 'float', sound: 'drop.ogg' }],
    ['nerd', 'ботан', 0, { anim: 'flip', sound: 'flip.ogg' }],
    ['smirk', 'ну-ну', 0, { anim: 'wobble', sound: 'wobble.ogg' }],
    ['rainbow_vomit', 'фу', 0, { effect: 'confetti', anim: 'shake', sound: 'wobble.ogg' }],
    ['sleepy', 'сплю', 0, { anim: 'float', sound: 'drop.ogg' }],
    ['shocked', 'шок', 0, { effect: 'spark', anim: 'boom', sound: 'rise.ogg' }]
  ]),
  ...pack('жесты', { anim: 'bounce', sound: 'boing.ogg', effect: 'pop' }, [
    ['thumbs_up', 'класс', 0, { anim: 'boom' }],
    ['lips', 'чмок', 0, { effect: 'hearts', anim: 'pulse', sound: 'cartoon.wav' }],
    ['winged_hearts', 'люблю', 0, { effect: 'hearts', anim: 'float', sound: 'sparkle.ogg' }],
    ['pray', 'пожалуйста', 0, { anim: 'pulse', sound: 'chime.ogg' }],
    ['rock', 'рок', 0, { effect: 'spark', anim: 'shake', sound: 'shake.ogg' }],
    ['peace', 'мир', 0, { anim: 'wobble' }],
    ['broken_heart', 'разбито', 0, { effect: 'shake', anim: 'shake', sound: 'drop.ogg' }],
    ['eyes', 'гляжу', 0, { anim: 'wobble', sound: 'wobble.ogg' }],
    ['wave_hand', 'привет', 0, { anim: 'wobble' }]
  ]),
  ...pack('приколы', { anim: 'bounce', sound: 'boing.ogg', effect: 'pop' }, [
    ['eggplant_cute', 'баклажан', 0, { anim: 'wobble' }],
    ['poo', 'какашка', 0, { effect: 'smoke', sound: 'drop.ogg' }],
    ['flame', 'огонь', 0, { effect: 'spark', anim: 'boom', sound: 'sticker_sfx.mp3', color: '#ff8a1f' }],
    ['moai', 'моаи', 0, { effect: 'shake', anim: 'shake', sound: 'shake.ogg' }],
    ['bomb_cute', 'бомба', 0, { effect: 'boom', anim: 'boom', sound: 'boom.ogg' }],
    ['skull_cute', 'череп', 0, { effect: 'smoke', anim: 'shake', sound: 'shake.ogg' }],
    ['devil', 'чертёнок', 0, { effect: 'ring', anim: 'pulse', sound: 'heartbeat.ogg', color: '#e0245e' }],
    ['clown', 'клоун', 0, { effect: 'confetti', anim: 'wobble' }],
    ['yo', 'йоу', 0, { effect: 'spark', anim: 'boom', sound: 'rise.ogg', color: '#8cf25a' }]
  ])
];

// Платные паки
const PAID = [
  ...pack('бум', { anim: 'boom', sound: 'boom.ogg', effect: 'boom' }, [
    ['sos', 'SOS', 8, { effect: 'ring', color: '#ff3b3b', sound: 'bell.ogg', isNew: true }],
    ['alarm', 'будильник', 6, { effect: 'shake', anim: 'shake', sound: 'bell.ogg' }],
    ['compass', 'компас', 7, { effect: 'spark', anim: 'spin', sound: 'sparkle.ogg', color: '#9fe7ff', isNew: true }],
    ['vape', 'электронка', 6, { effect: 'ring', color: '#c77dff', anim: 'float', sound: 'rise.ogg' }],
    ['beer', 'пиво', 5, { effect: 'smoke', anim: 'wobble', sound: 'drop.ogg' }],
    ['zzz', 'zzz', 3, { effect: 'pop', anim: 'float', sound: 'drop.ogg' }],
    ['rocket_go', 'ракета', 9, { effect: 'smoke', sound: 'rise.ogg' }],
    ['go', 'GO!', 4, { effect: 'spark', color: '#ff5fb6', sound: 'rise.ogg' }],
    ['ban', 'бан', 5, { effect: 'shake', anim: 'shake', sound: 'error.ogg' }]
  ]),
  ...pack('вечеринка', { anim: 'bounce', sound: 'sparkle.ogg', effect: 'confetti' }, [
    ['popper', 'хлопушка', 5, { anim: 'boom', sound: 'boom.ogg' }],
    ['disco', 'диско', 6, { anim: 'spin', effect: 'spark', color: '#c9b6ff' }],
    ['cake', 'тортик', 6, { anim: 'pulse', sound: 'bell.ogg' }],
    ['champagne', 'шампанское', 7, { anim: 'shake', sound: 'boom.ogg' }],
    ['balloons', 'шарики', 4, { anim: 'float' }],
    ['gift_box', 'подарок', 6, { anim: 'wobble', sound: 'chime.ogg' }],
    ['sombrero', 'сомбреро', 4, { anim: 'spin' }],
    ['cool_face', 'крутой', 5, { anim: 'flip', effect: 'spark', sound: 'flip.ogg' }],
    ['mic', 'микрофон', 5, { anim: 'wobble' }]
  ]),
  ...pack('звери', { anim: 'bounce', sound: 'boing.ogg', effect: 'pop' }, [
    ['werewolf', 'оборотень', 15, { effect: 'shake', anim: 'shake', sound: 'shake.ogg', isNew: true }],
    ['penguin', 'пингвин', 8, { anim: 'wobble' }],
    ['owl', 'сова', 8, { anim: 'flip', sound: 'flip.ogg' }],
    ['bunny', 'зайка', 10, { effect: 'hearts' }],
    ['cat_hoodie', 'кот в худи', 12, { anim: 'wobble', isNew: true }],
    ['bee', 'пчёлка', 6, { anim: 'float', sound: 'wobble.ogg' }],
    ['frog_prince', 'лягушка-принц', 10, { effect: 'spark', color: '#ffd23f' }],
    ['shiba', 'сиба', 10, { effect: 'hearts', anim: 'wobble' }],
    ['capybara', 'капибара', 14, { anim: 'float', sound: 'chime.ogg', isNew: true }]
  ]),
  ...pack('еда', { anim: 'bounce', sound: 'boing.ogg', effect: 'pop' }, [
    ['strawberry', 'клубника', 4, { effect: 'hearts' }],
    ['banana_peeled', 'банан', 4, { anim: 'wobble' }],
    ['sushi', 'суши', 5, { anim: 'spin' }],
    ['bubble_tea', 'бабл-ти', 5, { anim: 'wobble', sound: 'drop.ogg' }],
    ['golden_eggs', 'золотые яйца', 12, { effect: 'spark', color: '#ffd23f', sound: 'coin.ogg' }],
    ['salad', 'салатик', 4, { anim: 'wobble' }],
    ['donut', 'пончик', 5, { anim: 'spin' }],
    ['watermelon', 'арбуз', 4, { effect: 'confetti' }],
    ['hotdog', 'хот-дог', 5, { anim: 'wobble' }]
  ]),
  ...pack('вещи', { anim: 'bounce', sound: 'boing.ogg', effect: 'pop' }, [
    ['slipper', 'тапок', 6, { anim: 'spin', effect: 'shake', sound: 'shake.ogg' }],
    ['crown_gold', 'корона', 20, { effect: 'spark', color: '#ffd23f', anim: 'flip', sound: 'bell.ogg', isNew: true }],
    ['diamond', 'бриллиант', 25, { effect: 'spark', color: '#bfefff', anim: 'spin', sound: 'chime.ogg', isNew: true }],
    ['gamepad', 'геймпад', 10, { effect: 'ring', color: '#ff4fb6', anim: 'shake', sound: 'flip.ogg' }],
    ['soccer', 'мяч', 6, { anim: 'spin', effect: 'shake' }],
    ['scooter', 'мопед', 10, { effect: 'smoke', anim: 'shake', sound: 'rise.ogg' }],
    ['golden_toilet', 'золотой унитаз', 15, { effect: 'spark', color: '#ffd23f', sound: 'coin.ogg' }],
    ['sneaker', 'кроссовок', 8, { anim: 'flip', sound: 'flip.ogg' }],
    ['cassette', 'кассета', 7, { anim: 'flip', effect: 'confetti', sound: 'flip.ogg' }]
  ]),
  ...pack('надписи', { anim: 'boom', sound: 'rise.ogg', effect: 'spark' }, [
    ['num6', '6', 3, { color: '#2f8cff' }],
    ['num7', '7', 3, { color: '#2f8cff' }],
    ['num1', '1', 5, { color: '#d6d6e0' }],
    ['lol', 'LOL', 4, { color: '#ff8ec7' }],
    ['vip', 'VIP', 15, { color: '#ffd23f', sound: 'coin.ogg', isNew: true }],
    ['omg', 'OMG', 5, { effect: 'confetti' }],
    ['hundred', '100', 5, { color: '#ff3b3b' }],
    ['interrobang', '?!', 3, { anim: 'shake', effect: 'shake' }],
    ['wow', 'WOW', 4, { color: '#9b5cff' }]
  ]),
  // Стикеры с записанными звуками (листы stickers-blink-a/b)
  ...pack('хайп', { anim: 'bounce', sound: 'boing.ogg', effect: 'pop' }, [
    ['star_card', 'звезда-карточка', 8, { anim: 'flip', effect: 'spark', color: '#c9b6f2', isNew: true }],
    ['thinking', 'хмм', 3, { anim: 'wobble', isNew: true }],
    ['moon', 'луна', 5, { anim: 'float', effect: 'ring', color: '#8e8e93', isNew: true }],
    ['water_gun', 'брызгалка', 6, { anim: 'shake', effect: 'shake', isNew: true }],
    ['battery', 'заряд', 5, { anim: 'pulse', effect: 'spark', color: '#ffd23f', isNew: true }],
    ['airplane', 'самолётик', 7, { anim: 'float', effect: 'smoke', isNew: true }],
    ['speedometer', 'газуй', 7, { anim: 'shake', effect: 'smoke', isNew: true }],
    ['wine', 'винишко', 5, { anim: 'wobble', isNew: true }],
    ['snowball', 'снежок', 4, { anim: 'boom', effect: 'smoke', color: '#e8f4ff', isNew: true }],
    ['coffee', 'кофеёк', 4, { anim: 'float', isNew: true }],
    ['tequila', 'текила', 6, { anim: 'wobble', effect: 'confetti', isNew: true }],
    ['sugar_skull', 'калавера', 7, { anim: 'shake', effect: 'confetti', isNew: true }],
    ['question', 'а?', 3, { anim: 'spin', effect: 'ring', color: '#5ab8ff', isNew: true }],
    ['glossy_heart', 'сердечко', 4, { anim: 'pulse', effect: 'hearts', isNew: true }],
    ['tongue_love', 'обожаю', 4, { anim: 'pulse', effect: 'hearts', isNew: true }]
  ])
];

// Архив: стикеры 3.0. Не продаются, но остаются у тех, кто купил, и рисуются в старых сообщениях
const LEGACY: [string, string, number, Anim, string][] = [
  ['fire', 'огонь', 0, 'boom', 'sticker_sfx.mp3'], ['kiss', 'чмок', 0, 'pulse', 'cartoon.wav'], ['star', 'звезда', 0, 'spin', 'sparkle.ogg'],
  ['ghost', 'бу', 0, 'float', 'wobble.ogg'], ['money', 'деньги', 0, 'flip', 'coin.ogg'], ['banana', 'банан', 0, 'wobble', 'boing.ogg'],
  ['eggplant', 'баклажан', 0, 'bounce', 'boing.ogg'], ['gem_stone', 'алмаз', 25, 'spin', 'chime.ogg'], ['crown', 'корона', 20, 'flip', 'bell.ogg'],
  ['unicorn', 'единорог', 15, 'float', 'sparkle.ogg'], ['trophy', 'кубок', 15, 'flip', 'bell.ogg'], ['jack_o_lantern', 'тыква', 13, 'pulse', 'heartbeat.ogg'],
  ['rocket', 'ракета', 12, 'boom', 'rise.ogg'], ['robot', 'робот', 10, 'shake', 'flip.ogg'], ['birthday_cake', 'тортик', 10, 'pulse', 'bell.ogg'],
  ['rainbow', 'радуга', 10, 'float', 'sparkle.ogg'], ['honeybee', 'пчёлка', 9, 'float', 'wobble.ogg'], ['bomb', 'бомба', 9, 'boom', 'boom.ogg'],
  ['snowman', 'снеговик', 9, 'wobble', 'chime.ogg'], ['alien_monster', 'пришелец', 8, 'wobble', 'wobble.ogg'], ['fox', 'лис', 8, 'spin', 'rise.ogg'],
  ['clown_face', 'клоун', 8, 'wobble', 'boing.ogg'], ['hot_pepper', 'перчик', 7, 'shake', 'shake.ogg'], ['skull', 'череп', 7, 'shake', 'shake.ogg'],
  ['cat_face', 'котик', 6, 'wobble', 'boing.ogg'], ['dog_face', 'пёсик', 6, 'bounce', 'boing.ogg'], ['party_popper', 'хлопушка', 6, 'boom', 'boom.ogg'],
  ['sunglasses', 'крутой', 6, 'flip', 'flip.ogg'], ['frog', 'лягушка', 5, 'bounce', 'boing.ogg'], ['pizza', 'пицца', 5, 'spin', 'rise.ogg'],
  ['red_heart', 'сердце', 4, 'pulse', 'heartbeat.ogg'], ['lollipop', 'леденец', 4, 'spin', 'sparkle.ogg'], ['pile_of_poo', 'какашка', 3, 'bounce', 'drop.ogg']
];
const ARCHIVE: CatalogSticker[] = LEGACY.map(([id, name, price, anim, sound]) => ({
  id, name, file: `${id}.png`, price, anim, sound, isNew: false, pack: 'архив', effect: 'pop', archive: true
}));

// Свои звуки у стикеров (client/public/sounds/st_*.wav): поцелуй у губ, взрыв у бомбы и т.д.
// Ключ — стикер, значение — файл; у похожих стикеров один звук на двоих. Есть звуки и для будущих стикеров.
const VOICED: Record<string, string> = { glossy_heart: 'red_heart', tongue_love: 'heart_eyes', lips: 'lips', kiss: 'kiss', heart_eyes: 'heart_eyes', star_card: 'star_card', eggplant_cute: 'eggplant_cute', eggplant: 'eggplant_cute', star: 'star', angry: 'angry', thumbs_up: 'thumbs_up', poo: 'poo', pile_of_poo: 'poo', flame: 'flame', fire: 'flame', eyes: 'eyes', yo: 'yo', moai: 'moai', thinking: 'thinking', nerd: 'nerd', bomb_cute: 'bomb_cute', bomb: 'bomb_cute', devil: 'devil', clown: 'clown', clown_face: 'clown', moon: 'moon', vape: 'vape', beer: 'beer', zzz: 'zzz', sleepy: 'zzz', alarm: 'alarm', sos: 'sos', rainbow_vomit: 'rainbow_vomit', rock: 'rock', red_heart: 'red_heart', winged_hearts: 'red_heart', wave_hand: 'wave_hand', cool_face: 'cool_face', sunglasses: 'cool_face', pray: 'pray', crying: 'crying', water_gun: 'water_gun', go: 'go', money: 'money', battery: 'battery', ban: 'ban', airplane: 'airplane', speedometer: 'speedometer', wine: 'wine', interrobang: 'interrobang', question: 'interrobang', scooter: 'scooter', snowball: 'snowball', sushi: 'sushi', coffee: 'coffee', sombrero: 'sombrero', soccer: 'soccer', skull_cute: 'skull_cute', sugar_skull: 'skull_cute', tequila: 'tequila', gamepad: 'gamepad', peace: 'peace', num6: 'num6', num7: 'num7', strawberry: 'strawberry', banana_peeled: 'banana_peeled', banana: 'banana_peeled', cat_hoodie: 'cat_hoodie', penguin: 'penguin' };

export const CATALOG: CatalogSticker[] = [...FREE, ...PAID, ...ARCHIVE].map((s) => (VOICED[s.id] ? { ...s, sound: `st_${VOICED[s.id]}.wav` } : s));

const tail = (id: string, name: string, price: number, isNew = false): CatalogTail => ({
  id: `tail_${id}`, name, price, particles: [1, 2, 3].map((i) => `${id}_${i}.webp`), isNew
});

export const TAILS: CatalogTail[] = [
  tail('stars', 'звёздочки', 0),
  tail('hearts', 'сердечки', 10),
  tail('fire', 'огонь', 15),
  tail('snow', 'снежинки', 10, true),
  tail('bubbles', 'пузыри', 12),
  tail('notes', 'ноты', 10),
  tail('lightning', 'молнии', 15),
  tail('confetti', 'конфетти', 10),
  tail('petals', 'лепестки', 12, true),
  tail('money', 'деньги', 20),
  tail('pixelheart', 'пиксельные сердца', 12),
  tail('rainbow', 'радуга', 20, true)
];

export interface CatalogGift {
  id: string;
  name: string;
  /** Файл в client/public/gifts */
  file: string;
  price: number;
  /** Коллекционный подарок: тираж ограничен */
  rare?: boolean;
  /** Сколько таких подарков можно подарить всего */
  limit?: number;
  /** Подарок из большой NFT-коллекции (листы nft-01…16) */
  nft?: boolean;
}

const gift = (id: string, name: string, price: number): CatalogGift => ({ id, name, file: `${id}.webp`, price });
const rare = (id: string, name: string, price: number, limit: number): CatalogGift => ({ ...gift(id, name, price), rare: true, limit });

// Подарки другу: остаются у него в профиле с комментарием (можно анонимно)
export const GIFTS: CatalogGift[] = [
  gift('leaf', 'листик', 3),
  gift('coconuts', 'кокосы', 5),
  gift('bowling', 'боулинг', 5),
  gift('chocolates', 'конфеты', 10),
  gift('teddy', 'мишка', 15),
  gift('roses', 'розы', 20),
  gift('trophy_gold', 'кубок', 25),
  gift('ring', 'кольцо', 40),
  gift('vip_badge', 'VIP', 50),
  // Обычные подарки второй партии
  gift('lollipop', 'леденец', 4),
  gift('party_popper', 'хлопушка', 6),
  gift('sparkler', 'бенгальский огонь', 6),
  gift('ice_cream', 'мороженое', 8),
  gift('latte', 'кофе с сердечком', 8),
  gift('balloons_trio', 'шарики', 10),
  gift('tulips', 'тюльпаны', 12),
  gift('love_letter', 'письмо', 12),
  gift('plush_bunny', 'зайка', 18),
  // Коллекционные: тираж ограничен, у каждого свой номер
  rare('party_cake', 'торт', 60, 1500),
  rare('gold_coins', 'золотые монеты', 70, 1500),
  rare('ghost_cap', 'привидение в кепке', 80, 1000),
  rare('donut_unicorn', 'пончик-единорог', 90, 1000),
  rare('boombox', 'магнитофон', 90, 1000),
  rare('gold_plane', 'золотой самолётик', 90, 1000),
  rare('fox_scarf', 'лис в шарфе', 100, 900),
  rare('toy_car', 'машинка', 100, 900),
  rare('robo_heart', 'робосердце', 110, 800),
  rare('dj_deck', 'диджейский пульт', 110, 800),
  rare('space_cat', 'космокот', 120, 800),
  rare('neon_guitar', 'неоновая гитара', 120, 700),
  rare('penguin_dj', 'пингвин-диджей', 130, 600),
  rare('heart_locket', 'медальон', 140, 600),
  rare('dragon_cool', 'дракончик', 150, 500),
  rare('gold_mic', 'золотой микрофон', 150, 600),
  rare('galaxy_ball', 'шар галактики', 160, 500),
  rare('glass_slipper', 'хрустальная туфелька', 170, 500),
  rare('panda_samurai', 'панда-самурай', 180, 400),
  rare('frog_king', 'жаба-король', 200, 300),
  rare('genie_lamp', 'лампа джинна', 200, 400),
  rare('cloud_castle', 'замок на облаке', 220, 350),
  rare('gold_cap', 'золотая кепка', 250, 300),
  rare('gold_bars', 'золотые слитки', 260, 300),
  rare('treasure_chest', 'сундук сокровищ', 280, 250),
  rare('royal_crown', 'корона', 300, 200),
  rare('blue_diamond', 'голубой бриллиант', 300, 200)
];

// NFT-подарки из листов nft-01…16: в магазине только те, чья картинка уже нарезана
const WEB_DIR = process.env.WEB_DIR || join(dirname(fileURLToPath(import.meta.url)), '../../client/dist');
for (const items of Object.values(NFT_SHEETS)) {
  for (const [id, name, price, limit] of items) {
    if (existsSync(join(WEB_DIR, 'gifts', `${id}.webp`))) GIFTS.push({ ...rare(id, name, price, limit), nft: true });
  }
}

const gifts = new Map(GIFTS.map((x) => [x.id, x]));

export function giftInfo(id: string) {
  return gifts.get(id);
}

const stickers = new Map(CATALOG.map((x) => [x.id, x]));
const tails = new Map(TAILS.map((x) => [x.id, x]));

export function stickerInfo(id: string) {
  return stickers.get(id);
}

export function tailInfo(id: string) {
  return tails.get(id);
}

/** Любой предмет маркета: стикер или хвост */
export function itemInfo(id: string): { price: number; archive?: boolean } | undefined {
  return stickers.get(id) ?? tails.get(id);
}

export function isStarter(id: string) {
  return itemInfo(id)?.price === 0;
}
