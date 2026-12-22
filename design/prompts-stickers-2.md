# Промты для Gemini: недостающие стикеры (звуки уже готовы)

Для этих стикеров звуки уже нарезаны из твоих записей (`client/public/sounds/st_*.wav`). Как только пришлёшь листы, я нарежу картинки, добавлю стикеры в маркет и они сразу зазвучат.

| № | Стикер | id | Звук |
|---|---|---|---|
| A1 | голографическая карточка со звездой | `star_card` | `st_star_card` |
| A2 | думающий смайлик | `thinking` | `st_thinking` |
| A3 | луна с лицом | `moon` | `st_moon` |
| A4 | водный пистолет | `water_gun` | `st_water_gun` |
| A5 | батарейка | `battery` | `st_battery` |
| A6 | самолётик | `airplane` | `st_airplane` |
| A7 | спидометр | `speedometer` | `st_speedometer` |
| A8 | бокал вина | `wine` | `st_wine` |
| A9 | снежок | `snowball` | `st_snowball` |
| B1 | стакан кофе | `coffee` | `st_coffee` |
| B2 | бутылка текилы | `tequila` | `st_tequila` |
| B3 | сахарный череп | `sugar_skull` | `st_skull_cute` |
| B4 | синий вопрос | `question` | `st_interrobang` |
| B5 | глянцевое сердце | `glossy_heart` | `st_red_heart` |
| B6 | влюблённый с языком | `tongue_love` | `st_heart_eyes` |

## Лист A (3×3) — `design/sheets/stickers-blink-a.jpg`

```
Create ONE square image, 4096x4096, containing a clean 3x3 grid of 9 separate 3D sticker objects.

STYLE: glossy premium 3D stickers like modern messenger stickers: realistic-cartoon, smooth shiny materials, soft studio light from the top left, subtle rim light, rich saturated colors, a thin white sticker outline around each object. Fun, cute, high detail, NOT flat clip-art.

LAYOUT RULES:
- background: perfectly flat solid pure magenta #FF00FF, no gradient, no floor, no shadow on the background
- 3 columns x 3 rows, every cell the same size, each object centered with a generous margin (about 12% of the cell), nothing touches another object
- no text, no letters, no watermark, no borders, no cell lines
- do NOT use magenta or pink-magenta in the objects

THE 9 OBJECTS, left to right, top to bottom:
1. a holographic trading card in a clear plastic sleeve with a cute smiling white star character on it, rainbow foil shine
2. a yellow thinking face emoji with a hand on the chin and one raised eyebrow, glossy 3D
3. a dark grey full moon with a sleepy calm human face, craters, soft glow
4. a bright green and orange toy water gun, plastic, slightly tilted
5. a big AA battery, black and gold, with a lightning symbol, glossy
6. a small white passenger airplane, cute rounded toy style, blue windows
7. a car speedometer gauge with the needle in the red zone, chrome rim
8. a glass of red wine, crystal glass with reflections
9. a big fluffy snowball with icy sparkles
```

## Лист B (3×2) — `design/sheets/stickers-blink-b.jpg`

```
Create ONE image, 4096x2731, containing a clean 3x2 grid of 6 separate 3D sticker objects.

STYLE: glossy premium 3D stickers like modern messenger stickers: realistic-cartoon, smooth shiny materials, soft studio light from the top left, subtle rim light, rich saturated colors, a thin white sticker outline around each object. Fun, cute, high detail, NOT flat clip-art.

LAYOUT RULES:
- background: perfectly flat solid pure magenta #FF00FF, no gradient, no floor, no shadow on the background
- 3 columns x 2 rows, every cell the same size, each object centered with a generous margin (about 12% of the cell), nothing touches another object
- no text, no letters, no watermark, no borders, no cell lines
- do NOT use magenta or pink-magenta in the objects

THE 6 OBJECTS, left to right, top to bottom:
1. a takeaway coffee cup with a lid and a little star logo, cardboard sleeve
2. an orange glass bottle of tequila with a red cap and a tiny cactus on the label (no text)
3. a turquoise sugar skull (calavera) with colorful flower patterns, glossy ceramic
4. a big blue glossy 3D question mark, glass-like
5. a glossy red 3D heart, candy-like shine
6. a yellow face with heart-shaped eyes sticking its tongue out, glossy 3D
```

Если Gemini путает сетку: «Redo it: exactly 3 columns and 3 rows (для листа B — 2 rows), separate objects, nothing else.»
