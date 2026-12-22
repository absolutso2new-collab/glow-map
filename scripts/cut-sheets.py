"""Нарезка листов 3x3 (картинки из Gemini) на отдельные прозрачные WebP.

Фон (зелёный, пурпурный и т. п.) определяется по краям листа. Фоном считается всё,
что близко к его цвету и связано с краем клетки, плюс «дырки» внутри (кольцо бублика,
ручка кружки). Зелёное внутри предмета (лягушка, листья) остаётся: оно отделено обводкой
и само далеко от чистого фона. Края мягкие и «отмываются» от цвета фона.

Запуск: python scripts/cut-sheets.py            (все листы из design/sheets по SHEETS)
        python scripts/cut-sheets.py tails-1    (только один)
Нужны numpy, scipy, pillow.
"""
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'design', 'sheets')
PUB = os.path.join(ROOT, 'client', 'public')


def tails(*names):
    return [f'{n}_{i}' for n in names for i in (1, 2, 3)]


# лист: (папка, размер, [9 имён по строкам], пороги мягкого края t0/t1)
SHEETS = {
    'places': ('places', 256, ['home', 'work', 'sleepover', 'school', 'gym', 'cafe', 'mall', 'park', 'university'], (40, 125)),
    'mascot': ('mascot', 512, ['wave', 'laugh', 'sleep', 'surprised', 'love', 'pin', 'wink', 'sad', 'party'], (40, 120)),
    'tails-1': ('tails', 128, tails('money', 'pixelheart', 'rainbow'), (60, 140)),
    'tails-2': ('tails', 128, tails('lightning', 'confetti', 'petals'), (60, 140)),
    'tails-3': ('tails', 128, tails('snow', 'bubbles', 'notes'), (60, 140)),
    'tails-4': ('tails', 128, tails('hearts', 'stars', 'fire'), (60, 140)),
    'gifts': ('gifts', 384, ['coconuts', 'bowling', 'leaf', 'vip_badge', 'teddy', 'roses', 'trophy_gold', 'ring', 'chocolates'], (40, 130)),
    # Коллекционные подарки на розовом/пурпурном фоне: розовые предметы рядом с фоном, поэтому порог мягкого края уже,
    # а фон берётся по краям каждой клетки (у листа оттенок плывёт)
    'gifts-a': ('gifts', 384, ['dragon_cool', 'frog_king', 'space_cat', 'donut_unicorn', 'robo_heart', 'ghost_cap', 'penguin_dj', 'fox_scarf', 'panda_samurai'], (22, 72), {'percell': True}),
    'gifts-b': ('gifts', 384, ['gold_cap', 'galaxy_ball', 'heart_locket', 'royal_crown', 'neon_guitar', 'boombox', 'genie_lamp', 'glass_slipper', 'treasure_chest'], (50, 110), {'percell': True}),
    'gifts-c': ('gifts', 384, ['gold_bars', 'gold_coins', 'toy_car', 'gold_plane', 'dj_deck', 'gold_mic', 'blue_diamond', 'cloud_castle', 'party_cake'], (22, 72), {'percell': True}),
    'gifts-d': ('gifts', 384, ['tulips', 'party_popper', 'ice_cream', 'latte', 'balloons_trio', 'love_letter', 'lollipop', 'sparkler', 'plush_bunny'], (22, 72), {'percell': True}),
    'letters': ('stickers', 384, ['num6', 'num7', 'num1', 'lol', 'vip', 'omg', 'hundred', 'interrobang', 'wow'], (40, 130)),
    'things': ('stickers', 384, ['slipper', 'crown_gold', 'diamond', 'gamepad', 'soccer', 'scooter', 'golden_toilet', 'sneaker', 'cassette'], (40, 130)),
    'food': ('stickers', 384, ['strawberry', 'banana_peeled', 'sushi', 'bubble_tea', 'golden_eggs', 'salad', 'donut', 'watermelon', 'hotdog'], (40, 130)),
    'animals': ('stickers', 384, ['werewolf', 'penguin', 'owl', 'bunny', 'cat_hoodie', 'bee', 'frog_prince', 'shiba', 'capybara'], (40, 130)),
    'party': ('stickers', 384, ['popper', 'disco', 'cake', 'champagne', 'balloons', 'gift_box', 'sombrero', 'cool_face', 'mic'], (40, 130)),
    'boom': ('stickers', 384, ['sos', 'alarm', 'compass', 'vape', 'beer', 'zzz', 'rocket_go', 'go', 'ban'], (40, 130)),
    'pranks': ('stickers', 384, ['eggplant_cute', 'poo', 'flame', 'moai', 'bomb_cute', 'skull_cute', 'devil', 'clown', 'yo'], (40, 130)),
    'gestures': ('stickers', 384, ['thumbs_up', 'lips', 'winged_hearts', 'pray', 'rock', 'peace', 'broken_heart', 'eyes', 'wave_hand'], (40, 130)),
    'emotions': ('stickers', 384, ['heart_eyes', 'angry', 'rofl', 'crying', 'nerd', 'smirk', 'rainbow_vomit', 'sleepy', 'shocked'], (40, 130)),
    'stickers-blink-a': ('stickers', 384, ['star_card', 'thinking', 'moon', 'water_gun', 'battery', 'airplane', 'speedometer', 'wine', 'snowball'], (40, 130), {'percell': True}),
    'stickers-blink-b': ('stickers', 384, ['coffee', 'tequila', 'sugar_skull', 'question', 'glossy_heart', 'tongue_love'], (40, 130), {'percell': True, 'rows': 2}),
    'illustrations': ('illustrations', 512, ['find_me', 'add_friends', 'notifications', 'chats', 'location', 'camera_mic', 'market', 'gift', 'achievements'], (40, 120)),
}


# NFT-подарки: листы nft-01…16, порядок id — в design/nft-sheets.json
import json as _json
_nft = os.path.join(ROOT, 'design', 'nft-sheets.json')
if os.path.exists(_nft):
    for _sheet, _ids in _json.load(open(_nft, encoding='utf-8')).items():
        SHEETS[_sheet] = ('gifts', 384, _ids, (22, 72), {'percell': True})

# Прозрачные предметы: альфа по цвету везде, а не только у края (мыльные пузыри)
GLASS = {'bubbles_1', 'bubbles_2', 'bubbles_3'}
# Листы, где зелёного в рисунке нет: зелёный отсвет фона в стекле убираем
DESPILL_GREEN = {'illustrations', 'mascot'}


def background(img):
    edge = np.concatenate([img[:6].reshape(-1, 3), img[-6:].reshape(-1, 3), img[:, :6].reshape(-1, 3), img[:, -6:].reshape(-1, 3)])
    return np.median(edge, axis=0)


def key_cell(cell, bg, t0, t1):
    d = np.sqrt(((cell - bg) ** 2).sum(axis=2))
    cand = d < t1
    lab, n = ndimage.label(cand)
    if n == 0:
        return np.ones(d.shape)
    edge_labels = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    core_counts = ndimage.sum(d < 28, lab, index=np.arange(1, n + 1))
    bg_labels = edge_labels | {i + 1 for i, c in enumerate(core_counts) if c >= 40}
    bgmask = np.isin(lab, list(bg_labels))
    alpha = np.ones(d.shape)
    alpha[bgmask] = np.clip((d[bgmask] - t0) / (t1 - t0), 0, 1)
    return clean(alpha)


def clean(alpha):
    """Убираем шум JPEG и кусочки соседних клеток: мелкое, прилипшее к краю клетки"""
    solid, m = ndimage.label(alpha > 0.3)
    if not m:
        return alpha
    sizes = ndimage.sum(np.ones(alpha.shape), solid, index=np.arange(1, m + 1))
    biggest = sizes.max()
    edge = set(np.unique(np.concatenate([solid[:3].ravel(), solid[-3:].ravel(), solid[:, :3].ravel(), solid[:, -3:].ravel()]))) - {0}
    drop = np.zeros(alpha.shape, bool)
    for i, size in enumerate(sizes):
        label = i + 1
        if size < 25 or (label in edge and size < biggest * 0.05):
            drop |= solid == label
    # вместе с мягкой каймой вокруг выброшенного
    alpha[ndimage.binary_dilation(drop, iterations=3) & (alpha < 0.999) | drop] = 0
    return alpha


def key_glass(cell, bg, t0=25, t1=170):
    d = np.sqrt(((cell - bg) ** 2).sum(axis=2))
    return clean(np.clip((d - t0) / (t1 - t0), 0, 1))


def unblend(cell, alpha, bg):
    a = alpha[..., None]
    soft = (alpha > 0.01) & (alpha < 0.999)
    out = cell.copy()
    fixed = (cell - (1 - a) * bg) / np.maximum(a, 0.05)
    out[soft] = fixed[soft]
    return np.clip(out, 0, 255)


def save_cell(rgb, alpha, size, path):
    ys, xs = np.where(alpha > 0.04)
    if len(xs) == 0:
        print('  пусто:', path)
        return
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    rgba = np.dstack([rgb, alpha * 255]).astype(np.uint8)[y0:y1, x0:x1]
    h, w = rgba.shape[:2]
    side = int(max(h, w) * 1.06)
    canvas = np.zeros((side, side, 4), np.uint8)
    canvas[(side - h) // 2:(side - h) // 2 + h, (side - w) // 2:(side - w) // 2 + w] = rgba
    Image.fromarray(canvas, 'RGBA').resize((size, size), Image.LANCZOS).save(path, 'WEBP', quality=88, method=6)


def cut(name):
    folder, size, names, (t0, t1), *rest = SHEETS[name]
    opts = rest[0] if rest else {}
    out_root = os.environ.get('CUT_OUT', PUB)
    img = np.asarray(Image.open(os.path.join(SRC, name + '.jpg')).convert('RGB')).astype(float)
    bg = background(img)
    out_dir = os.path.join(out_root, folder)
    os.makedirs(out_dir, exist_ok=True)
    H, W = img.shape[:2]
    rows = opts.get('rows', 3)
    for i, item in enumerate(names):
        r, c = divmod(i, 3)
        cell = img[r * H // rows:(r + 1) * H // rows, c * W // 3:(c + 1) * W // 3]
        if opts.get('percell'):
            bg = background(cell)
        alpha = key_glass(cell, bg) if item in GLASS else key_cell(cell, bg, t0, t1)
        rgb = unblend(cell, alpha, bg)
        if name in DESPILL_GREEN:
            rgb[..., 1] = np.minimum(rgb[..., 1], np.maximum(rgb[..., 0], rgb[..., 2]))
        save_cell(rgb, alpha, size, os.path.join(out_dir, item + '.webp'))
    print(f'{name}: фон {bg.astype(int)}, {len(names)} шт. -> client/public/{folder}')


def cut_icons():
    """Иконки на белом фоне: берём квадрат иконки и срезаем скруглённые углы — получается квадрат «в край»."""
    img = np.asarray(Image.open(os.path.join(SRC, 'app-icons.jpg')).convert('RGB')).astype(float)
    names = ['default', 'night', 'nature', 'autumn', 'halloween', 'winter', 'love', 'gold', 'neon']
    out_dir = os.path.join(ROOT, 'design', 'icons')
    os.makedirs(out_dir, exist_ok=True)
    H, W = img.shape[:2]
    for i, item in enumerate(names):
        r, c = divmod(i, 3)
        cell = img[r * H // 3:(r + 1) * H // 3, c * W // 3:(c + 1) * W // 3]
        d = np.sqrt(((cell - 255) ** 2).sum(axis=2))
        cols = np.where((d > 30).sum(axis=0) > cell.shape[0] * 0.25)[0]
        rows = np.where((d > 30).sum(axis=1) > cell.shape[1] * 0.25)[0]
        x0, x1, y0 = cols.min(), cols.max(), rows.min()
        side = x1 - x0
        inset = int(side * 0.115)
        crop = cell[y0 + inset:y0 + side - inset, x0 + inset:x1 - inset]
        Image.fromarray(crop.astype(np.uint8)).resize((1024, 1024), Image.LANCZOS).save(os.path.join(out_dir, item + '.png'))
    print('app-icons: 9 шт. -> design/icons')


if __name__ == '__main__':
    only = sys.argv[1:]
    for key in SHEETS:
        if not only or key in only:
            cut(key)
    if not only or 'app-icons' in only:
        cut_icons()
