# Промты для Gemini: фоны коллекционных подарков

Сейчас у каждого коллекционного подарка фон — простой цветной градиент (10 штук, редкость от 20% до 2%). Здесь промты на настоящие картинки-фоны. Присылай мне листы: я нарежу, ужму в webp и подключу — у подарка будет фон-картинка, а редкость останется той же.

Всего 2 листа по 12 фонов (3 колонки × 4 ряда). Первый лист — частые и средние, второй — редкие и особые.

Если Gemini рисует не 3×4 или рисует предметы, скажи: «Redo it: exactly 3 columns and 4 rows, 12 separate abstract backgrounds, no objects, no text.»

---

## Общий стиль (вставляй в начало каждого промта)

```
Create ONE image, 3072x4096 (portrait), containing a clean grid of 3 columns x 4 rows = 12 separate square-ish background tiles for collectible gift cards.

STYLE: soft, glossy, premium abstract backgrounds like the backdrops of rare collectible items in a game: a smooth radial glow in the center (where an object will be placed later), darker edges (vignette), a subtle repeating pattern of tiny shapes (stars, hearts, sparkles, dots or swirls) faded into the background at about 15% opacity, gentle grain, a bit of depth. Each tile has its own single color theme.

LAYOUT RULES:
- the center of every tile must stay EMPTY and calm (a soft light spot), because a 3D toy will be placed there later
- NO objects, NO characters, NO text, NO letters, NO numbers, NO logos, NO watermark
- tiles are separated by a thin straight gap of solid black (about 40 px), every tile the same size, nothing crosses the gaps
- no borders or frames inside tiles
- the pattern is small and low-contrast, never bright or busy
```

---

## Лист 1 — частые и средние (`backdrops-a.jpg`)

```
[вставь общий стиль выше]

THE 12 TILES, left to right, top to bottom (color theme and pattern):
1. night blue (#34407a to #10132b), pattern of tiny stars and crescent moons
2. plum purple (#6b2f77 to #1c0f26), pattern of tiny sparkles and diamonds
3. emerald green (#1f7a62 to #0a2420), pattern of tiny leaves and dots
4. sunset orange-red (#c2563a to #2b1118), pattern of tiny suns and rays
5. lime green (#7d9a22 to #1b2208), pattern of tiny clover leaves and bubbles
6. arctic blue (#3b8fb8 to #0d2230), pattern of tiny snowflakes and ice crystals
7. rose quartz pink (#c25a8f to #2a1021), pattern of tiny hearts
8. deep teal (#1d6f7a to #0a2127), pattern of tiny waves and shells
9. warm sand (#b8895a to #2a1d12), pattern of tiny dunes and dots
10. cherry red (#b8323f to #2a0d12), pattern of tiny cherries and hearts
11. cloudy grey-blue (#5b6f8a to #141a24), pattern of tiny clouds and raindrops
12. mint (#3fae93 to #0e2923), pattern of tiny bubbles and stars
```

## Лист 2 — редкие и особые (`backdrops-b.jpg`)

```
[вставь общий стиль выше]

THE 12 TILES, left to right, top to bottom (color theme and pattern):
1. rich gold (#c79a2d to #2a1f08), pattern of tiny coins and crowns, a soft metallic shine
2. ultraviolet (#7a43ff to #160b3b), pattern of tiny lightning bolts and stars, a faint neon glow
3. black pearl (#4a4a55 to #08080b), pattern of tiny pearls and sparkles, a pearly sheen
4. holographic (soft pink, cyan and lilac blended like a hologram), pattern of tiny rainbow sparkles
5. galaxy (deep purple and blue nebula with faint stars), pattern of tiny planets and rings
6. aurora (green and blue northern lights over dark teal), pattern of tiny stars
7. lava (dark red and orange cracks of glow on a near-black base), pattern of tiny embers
8. cotton candy (pastel pink and baby blue, dreamy), pattern of tiny clouds and hearts
9. cyber neon (dark navy with cyan and orange glowing grid lines), pattern of tiny plus signs and dots
10. royal velvet (deep burgundy with a gold glow), pattern of tiny fleur-de-lis and dots
11. silver chrome (light steel gradient with a mirror shine), pattern of tiny stars and diamonds
12. rainbow glass (soft iridescent rainbow gradient on a dark base), pattern of tiny bubbles
```

---

## Что я сделаю с листами

1. Нарежу каждый на 12 фонов, ужму в webp (около 25 КБ каждый) и положу в `client/public/backdrops/`.
2. Сопоставлю фонам названия и редкость: частые — листы 1, редкие — лист 2 (золотой, ультрафиолет, чёрный жемчуг остаются самыми редкими, как сейчас).
3. Старые градиенты останутся запасным вариантом, пока картинка грузится.
4. Выпущу релиз, и он придёт по автообновлению.
