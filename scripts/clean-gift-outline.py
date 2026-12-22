"""Убирает белую «стикерную» кайму и зелёную линию хромакея вокруг картинок подарков.

Каёмка — это почти чисто белые пикселы, которые тянутся от прозрачного фона внутрь на несколько пикселей.
Идём от прозрачного фона вглубь только по таким пикселам и не дальше DEPTH шагов, поэтому белые части самого
предмета (глаза, блики, снег), до которых каёмка не дотягивается, остаются. Если каёмка «съедает» слишком много
(белый предмет), файл пропускается и попадает в список.

Запуск (нужны pillow, numpy, scipy):
  python scripts/clean-gift-outline.py <папка-с-webp> <папка-для-результата> [--depth 24] [--only a.webp,b.webp]
"""
import argparse
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as ndi


def clean(rgba: np.ndarray, depth: int):
    rgb = rgba[..., :3].astype(np.int16)
    a = rgba[..., 3]
    # Едва заметная полупрозрачная дымка по контуру стикера тоже считается фоном
    transparent = a < 90
    lo = rgb.min(axis=2)
    # Белая кайма (чисто белая, чуть теплее/холоднее из-за сжатия) и светло-зелёный ореол хромакея
    white = lo >= 232
    green = (rgb[..., 1] - np.maximum(rgb[..., 0], rgb[..., 2]) > 14) & (rgb[..., 1] >= 190)
    # Серая волосяная линия по самому краю стикера: светлая и почти без цвета
    grey = (lo >= 140) & ((rgb.max(axis=2) - lo) < 36)
    cand = (white | green | grey) & ~transparent
    # Геодезическое расширение от прозрачного фона по кандидатам, не глубже depth
    grown = ndi.binary_dilation(transparent, iterations=depth, mask=cand | transparent)
    removed = grown & ~transparent
    # Светлая бахрома на стыке каймы с предметом: ещё три шага по светлым пикселам
    fringe = ndi.binary_dilation(removed | transparent, iterations=3, mask=((lo >= 170) & ~transparent) | removed | transparent) & ~transparent
    removed |= fringe
    opaque = (~transparent).sum()
    share = removed.sum() / max(1, opaque)
    soft = np.clip(ndi.gaussian_filter(removed.astype(np.float32), 0.9), 0, 1)
    out = rgba.copy()
    out[..., 3] = np.round(a.astype(np.float32) * (1 - soft)).astype(np.uint8)
    out[..., 3][transparent] = 0
    # Под полупрозрачной кромкой цвет берём от соседних пикселов предмета, а не от каймы
    edge = (soft > 0.02) & ~removed & ~transparent
    if edge.any():
        keep = ~removed & ~transparent & (soft < 0.02)
        idx = ndi.distance_transform_edt(~keep, return_distances=False, return_indices=True)
        for c in range(3):
            ch = out[..., c]
            ch[edge] = rgba[..., c][idx[0][edge], idx[1][edge]]
    return out, share


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('dst')
    ap.add_argument('--depth', type=int, default=24)
    ap.add_argument('--only', default='')
    ap.add_argument('--max-share', type=float, default=0.16, help='доля убранных пикселов, выше которой файл пропускается')
    args = ap.parse_args()
    os.makedirs(args.dst, exist_ok=True)
    only = {s.strip() for s in args.only.split(',') if s.strip()}
    skipped = []
    done = 0
    for name in sorted(os.listdir(args.src)):
        if not name.lower().endswith('.webp') or (only and name not in only):
            continue
        im = Image.open(os.path.join(args.src, name)).convert('RGBA')
        arr = np.array(im)
        out, share = clean(arr, args.depth)
        if share > args.max_share:
            skipped.append((name, round(float(share), 3)))
            continue
        Image.fromarray(out).save(os.path.join(args.dst, name), 'WEBP', quality=92, method=6, exact=True)
        done += 1
    print(f'обработано {done}, пропущено {len(skipped)}')
    for n, s in skipped:
        print('  пропущен', n, s)


if __name__ == '__main__':
    sys.exit(main())
