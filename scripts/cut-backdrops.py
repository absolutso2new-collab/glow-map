"""Режет листы фонов подарков (3 колонки × 4 ряда, тонкие чёрные зазоры) на отдельные webp.

Запуск: python scripts/cut-backdrops.py design/sheets/backdrops-a.jpg design/sheets/backdrops-b.jpg
Результат: client/public/backdrops/01.webp … 24.webp (первые 12 — из первого листа, остальные — из второго).
"""
import sys
from pathlib import Path
from PIL import Image

COLS, ROWS, SIZE = 3, 4, 512
OUT = Path(__file__).resolve().parent.parent / 'client' / 'public' / 'backdrops'


def runs(means, limit=6):
    """Отрезки подряд идущих тёмных линий — это зазоры между плитками"""
    found, start = [], None
    for i, v in enumerate(means):
        if v < limit and start is None:
            start = i
        if v >= limit and start is not None:
            found.append((start, i))
            start = None
    if start is not None:
        found.append((start, len(means)))
    return found


def spans(means, count):
    """Границы count плиток: между зазорами (и краями листа)"""
    gaps = runs(means)
    edges = [0]
    for a, b in gaps:
        if a > 0 and b < len(means):
            edges += [a, b]
    edges.append(len(means))
    cuts = list(zip(edges[::2], edges[1::2]))
    cuts = [c for c in cuts if c[1] - c[0] > 50]
    if len(cuts) != count:
        raise SystemExit(f'ожидалось {count} плиток, нашлось {len(cuts)}: {cuts}')
    return cuts


def main(paths):
    OUT.mkdir(parents=True, exist_ok=True)
    n = 0
    for path in paths:
        sheet = Image.open(path).convert('RGB')
        w, h = sheet.size
        gray = sheet.convert('L')
        col_means = list(gray.resize((w, 1), Image.BOX).getdata())
        row_means = list(gray.resize((1, h), Image.BOX).getdata())
        xs, ys = spans(col_means, COLS), spans(row_means, ROWS)
        for y0, y1 in ys:
            for x0, x1 in xs:
                m = 3  # отступ от зазора, чтобы не захватить чёрную кромку
                tile = sheet.crop((x0 + m, y0 + m, x1 - m, y1 - m))
                s = min(tile.size)
                left, top = (tile.width - s) // 2, (tile.height - s) // 2
                tile = tile.crop((left, top, left + s, top + s)).resize((SIZE, SIZE), Image.LANCZOS)
                n += 1
                tile.save(OUT / f'{n:02d}.webp', 'WEBP', quality=82, method=6)
    print(f'готово: {n} фонов в {OUT}')


if __name__ == '__main__':
    main(sys.argv[1:])
