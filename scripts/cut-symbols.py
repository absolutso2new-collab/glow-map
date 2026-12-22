"""Нарезка листов узоров (5×5 чёрных силуэтов на белом) в маски client/public/symbols/<id>.webp.

Маска — белый силуэт на прозрачном фоне: в приложении его красят под цвет фона подарка.
Порядок id на каждом листе — в design/nft-symbols.json (как в промтах design/prompts-nft.md).
Запуск: python scripts/cut-symbols.py            (все листы sym-*.jpg, что есть в design/sheets)
        python scripts/cut-symbols.py sym-2      (только один)
Нужен только pillow.
"""
import json
import os
import sys

from PIL import Image, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'design', 'sheets')
OUT = os.path.join(ROOT, 'client', 'public', 'symbols')
SIZE = 128
GRID = 5


def cut(name, ids):
    path = os.path.join(SRC, name + '.jpg')
    if not os.path.exists(path):
        print(f'{name}: нет файла, пропускаю')
        return
    sheet = Image.open(path).convert('L')
    w, h = sheet.size
    os.makedirs(OUT, exist_ok=True)
    for i, sid in enumerate(ids):
        r, c = divmod(i, GRID)
        cell = sheet.crop((c * w // GRID, r * h // GRID, (c + 1) * w // GRID, (r + 1) * h // GRID))
        # Тёмное — силуэт: чем темнее, тем плотнее; светло-серый шум JPEG отсекаем
        alpha = cell.point(lambda v: 0 if v > 200 else 255 if v < 70 else int((200 - v) / 130 * 255))
        # Края клетки не берём: там бывают куски соседей
        m = int(min(cell.size) * 0.04)
        frame = Image.new('L', cell.size, 0)
        frame.paste(alpha.crop((m, m, cell.width - m, cell.height - m)), (m, m))
        alpha = frame.filter(ImageFilter.MedianFilter(3))
        box = alpha.getbbox()
        if not box:
            print('  пусто:', sid)
            continue
        alpha = alpha.crop(box)
        side = int(max(alpha.size) * 1.08)
        square = Image.new('L', (side, side), 0)
        square.paste(alpha, ((side - alpha.width) // 2, (side - alpha.height) // 2))
        square = square.resize((SIZE, SIZE), Image.LANCZOS)
        white = Image.new('RGBA', (SIZE, SIZE), (255, 255, 255, 0))
        white.putalpha(square)
        white.save(os.path.join(OUT, sid + '.webp'), 'WEBP', quality=90, method=6)
    print(f'{name}: {len(ids)} узоров -> client/public/symbols')


if __name__ == '__main__':
    lists = json.load(open(os.path.join(ROOT, 'design', 'nft-symbols.json'), encoding='utf-8'))
    only = sys.argv[1:]
    for name, ids in lists.items():
        if not only or name in only:
            cut(name, ids)
