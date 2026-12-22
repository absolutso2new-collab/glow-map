# Промты для Gemini: коллекционные подарки и новые подарки

Как и раньше: каждый промт даёт лист 3×3 на сплошном фоне. Присылай листы мне — я нарежу, добавлю в маркет подарков и сделаю так, чтобы у каждого подарка был свой номер, фон и редкость (это уже есть в приложении).

Всего 4 листа = 36 картинок: 27 коллекционных (листы A, B, C) и 9 обычных подарков (лист D).

Если Gemini рисует не 3×3 или путает предметы, скажи ему: «Redo it: exactly 3 columns and 3 rows, 9 separate objects, nothing else.»

---

## Общий стиль (вставляй в начало каждого промта)

```
Create ONE square image, 4096x4096, containing a clean 3x3 grid of 9 separate collectible 3D objects.

STYLE: premium glossy 3D collectible toys, like high-end designer vinyl figures and polished enamel trinkets. Soft rounded shapes, smooth materials (glossy plastic, candy glass, brushed gold, velvet, ceramic), subtle rim light, soft studio lighting from the top left, gentle inner glow, rich saturated colors, tiny sparkles. Friendly, cute, expensive-looking. Every object looks like a rare collectible item from a game, NOT like clip-art and NOT flat.

LAYOUT RULES:
- background: perfectly flat solid pure magenta #FF00FF, no gradient, no texture, no floor, no cast shadow on the background
- 3 columns x 3 rows, every cell the same size, each object centered in its cell with a generous margin (about 12% of the cell), nothing touches the cell edge or another object
- no text, no letters, no numbers, no watermark, no borders, no frames, no cell lines
- do NOT use magenta, pink-magenta or neon green anywhere in the objects (they would disappear when the background is removed); use warm pink or purple instead if needed
- all objects have clean smooth edges so the background can be removed
- every object shown straight from the front, slightly from above (three-quarter view), same scale, same lighting
```

---

## Лист A — существа-коллекционки (`gifts-a.jpg`)

```
[вставь общий стиль выше]

THE 9 OBJECTS, left to right, top to bottom:
1. a chubby baby dragon figure, teal body with golden horns and tiny wings, wearing round sunglasses, holding a small gold coin
2. a plush frog wearing a tiny golden crown, soft green velvet fur, big shiny eyes, sitting proudly
3. a space cat in a transparent glass astronaut helmet, orange fur, a little star-shaped antenna on the helmet
4. a donut unicorn: pink glazed donut body with rainbow sprinkles, a pastel horn and cloud-soft mane, sparkling eyes
5. a cute round robot with a heart-shaped screen face, silver and baby-blue metal, small antenna, little arms waving
6. a friendly ghost wearing a backwards baseball cap, white glossy body, tiny blush cheeks, a sparkly star floating beside him
7. a penguin DJ in big headphones, glossy black and white body, holding a tiny vinyl record
8. a fox with a cozy red knitted scarf, fluffy orange tail, big warm eyes, sitting
9. a panda in a tiny samurai helmet, black and white plush body, a small wooden sword at his side
```

## Лист B — предметы-коллекционки (`gifts-b.jpg`)

```
[вставь общий стиль выше]

THE 9 OBJECTS, left to right, top to bottom:
1. a golden baseball cap with a tiny jewel on the front, polished gold with a soft glow
2. a crystal ball with a swirling purple galaxy and stars inside, on a small gold stand
3. a heart-shaped locket pendant on a golden chain, ruby red glass heart with a gold frame, slightly open
4. a royal crown made of gold with blue, red and green gemstones and a velvet cushion band
5. a glowing neon electric guitar, pastel pink-orange body (not magenta), glowing cyan outlines
6. a retro cassette player boombox in candy colors (mint and yellow) with tiny music notes floating around it
7. a genie lamp, golden with turquoise gems, a little curl of blue magic smoke rising from the spout
8. a glass slipper made of sparkling crystal with a small bow, soft blue reflections
9. a treasure chest with golden trim, lid slightly open, overflowing with gold coins and colorful gems
```

## Лист C — роскошь и мемы (`gifts-c.jpg`)

```
[вставь общий стиль выше]

THE 9 OBJECTS, left to right, top to bottom:
1. a heavy shiny gold bar with a tiny star engraved on it, stacked on a second smaller gold bar
2. a tall stack of golden coins with a few coins falling, each coin with a small star on it
3. a toy sports car in glossy electric blue with gold wheels, chunky and cute
4. a paper plane made of golden foil with a short sparkling trail
5. a DJ controller deck with glowing dials and sliders, black body with orange and cyan lights
6. a golden microphone on a short stand, vintage style, with a few sparkles
7. a huge brilliant-cut blue diamond, glassy facets, strong sparkles, resting on a small gold ring base
8. a fairytale castle sitting on a soft white cloud, pastel towers, tiny flags, golden windows
9. a birthday cake with three candles and glossy cream frosting, strawberries on top, sparkles around
```

## Лист D — новые обычные подарки (`gifts-d.jpg`)

Для этого листа общий стиль тот же, но объекты проще, как милые подарки, а не редкие коллекционки.

```
[вставь общий стиль выше]

THE 9 OBJECTS, left to right, top to bottom:
1. a bouquet of pastel tulips wrapped in cream paper with a ribbon
2. a confetti party popper, mid-pop, colorful streamers and tiny stars flying out
3. an ice cream cone with two scoops (vanilla and strawberry), glossy, with sprinkles
4. a cup of coffee with a heart drawn in the foam, on a small saucer, little steam curl
5. a bunch of three glossy balloons (red, yellow, sky blue) tied with a ribbon
6. a greeting card shaped like an envelope with a big red heart seal, slightly open
7. a swirl lollipop in rainbow colors with a pastel stick
8. a sparkler firework stick burning with golden sparks
9. a soft plush bunny holding a small heart, cream and pink fur
```

---

## Дальше

1. Сгенерируй листы, сохрани как `gifts-a.jpg`, `gifts-b.jpg`, `gifts-c.jpg`, `gifts-d.jpg` (или просто пришли мне картинки в чат).
2. Если на листе что-то вышло плохо, перегенерируй только его.
3. Я нарежу листы, придумаю названия и цены (коллекционки дороже: 60–300 ⭐, обычные 4–20 ⭐), добавлю в магазин подарков и соберу новые exe и apk.
