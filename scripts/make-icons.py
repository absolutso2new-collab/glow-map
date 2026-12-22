"""Значки приложения из design/icons/<вариант>.png (квадрат «в край», 1024px).

Android: обычный (скруглённый), круглый и адаптивный (108dp, видна центральная часть 72dp:
иконку уменьшаем до 80% и подкладываем её же размытой — так шов уходит за маску).
Windows (Electron): client/build/icon.png. Веб: client/public/icon-512.png и favicon.png.

Запуск: python scripts/make-icons.py [вариант]   (по умолчанию default)
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
RES = os.path.join(ROOT, 'client', 'android', 'app', 'src', 'main', 'res')
DENSITIES = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}


def rounded(img, radius_ratio):
    size = img.size[0]
    mask = Image.new('L', img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * radius_ratio), fill=255)
    out = img.convert('RGBA')
    out.putalpha(mask)
    return out


def circle(img):
    size = img.size[0]
    mask = Image.new('L', img.size, 0)
    ImageDraw.Draw(mask).ellipse([0, 0, size - 1, size - 1], fill=255)
    out = img.convert('RGBA')
    out.putalpha(mask)
    return out


def adaptive_layer(icon, size):
    bg = icon.resize((size, size), Image.LANCZOS).filter(ImageFilter.GaussianBlur(size / 14))
    inner = int(size * 0.8)
    bg.paste(icon.resize((inner, inner), Image.LANCZOS), ((size - inner) // 2, (size - inner) // 2))
    return bg


def main(variant='default'):
    icon = Image.open(os.path.join(ROOT, 'design', 'icons', f'{variant}.png')).convert('RGB')
    # Центральные 83% — то, что видно под маской адаптивного значка
    crop = int(icon.size[0] * 0.085)
    center = icon.crop((crop, crop, icon.size[0] - crop, icon.size[0] - crop))
    for name, k in DENSITIES.items():
        d = os.path.join(RES, f'mipmap-{name}')
        legacy = int(48 * k)
        rounded(icon.resize((legacy, legacy), Image.LANCZOS), 0.22).save(os.path.join(d, 'ic_launcher.png'))
        circle(center.resize((legacy, legacy), Image.LANCZOS)).save(os.path.join(d, 'ic_launcher_round.png'))
        adaptive_layer(icon, int(108 * k)).save(os.path.join(d, 'ic_launcher_foreground.png'))
    rounded(icon.resize((512, 512), Image.LANCZOS), 0.22).save(os.path.join(ROOT, 'client', 'build', 'icon.png'))
    icon.resize((512, 512), Image.LANCZOS).save(os.path.join(ROOT, 'client', 'public', 'icon-512.png'))
    rounded(icon.resize((96, 96), Image.LANCZOS), 0.24).save(os.path.join(ROOT, 'client', 'public', 'favicon.png'))
    # Заставка Android: маскот на тёмном фоне (фон — цвет glow_cloud в values/glow_colors.xml)
    mascot = Image.open(os.path.join(ROOT, 'client', 'public', 'mascot', 'wave.webp')).convert('RGBA')
    splash = Image.new('RGBA', (432, 432), (0, 0, 0, 0))
    m = mascot.resize((250, 250), Image.LANCZOS)
    splash.paste(m, (91, 91), m)
    splash.save(os.path.join(RES, 'drawable-nodpi', 'glow_logo.png'))
    print(f'значки из design/icons/{variant}.png готовы')


ADAPTIVE = """<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_glow_{v}_fg"/>
</adaptive-icon>
"""
VARIANTS = ['default', 'night', 'nature', 'autumn', 'halloween', 'winter', 'love', 'gold', 'neon']


def variants():
    """Все варианты для смены иконки на Android (activity-alias) и в приложении (картинки выбора)"""
    any_dir = os.path.join(RES, 'mipmap-anydpi-v26')
    for v in VARIANTS:
        icon = Image.open(os.path.join(ROOT, 'design', 'icons', f'{v}.png')).convert('RGB')
        crop = int(icon.size[0] * 0.085)
        center = icon.crop((crop, crop, icon.size[0] - crop, icon.size[0] - crop))
        for name, k in DENSITIES.items():
            d = os.path.join(RES, f'mipmap-{name}')
            legacy = int(48 * k)
            rounded(icon.resize((legacy, legacy), Image.LANCZOS), 0.22).save(os.path.join(d, f'ic_glow_{v}.png'))
            circle(center.resize((legacy, legacy), Image.LANCZOS)).save(os.path.join(d, f'ic_glow_{v}_round.png'))
            adaptive_layer(icon, int(108 * k)).save(os.path.join(d, f'ic_glow_{v}_fg.png'))
        for suffix in ('', '_round'):
            with open(os.path.join(any_dir, f'ic_glow_{v}{suffix}.xml'), 'w', encoding='utf-8') as f:
                f.write(ADAPTIVE.format(v=v))
        os.makedirs(os.path.join(ROOT, 'client', 'public', 'app-icons'), exist_ok=True)
        rounded(icon.resize((192, 192), Image.LANCZOS), 0.22).save(os.path.join(ROOT, 'client', 'public', 'app-icons', f'{v}.png'))
    print('варианты иконок:', ', '.join(VARIANTS))


if __name__ == '__main__':
    if sys.argv[1:2] == ['--variants']:
        variants()
    else:
        main(*sys.argv[1:2])
