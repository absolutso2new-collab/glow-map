# Звуки для Glow: где брать и что искать

**Уже сделано (3.7.0):** весь раздел 1 (интерфейс) кроме `notify`-аналогов, из раздела 2: `flood`, `combo` (7 звуков), `gift`, `gift_rare`, `friend`, `daily`, плюс `record_error`. Осталось: стикеры (раздел 3), хвосты (4), подарки (5).

Присылай файлы мне в чат или клади в папку `design/sounds-new/` — я сам подключу, переименую, ужму и соберу exe/apk.

## Куда качать (бесплатно)

| Сайт | Лицензия | Заметка |
|---|---|---|
| https://pixabay.com/sound-effects/ | Pixabay License: можно в приложение, без указания автора | проще всего, без регистрации для скачивания |
| https://mixkit.co/free-sound-effects/ | Mixkit License: можно в приложение, без указания автора | чистые короткие UI-звуки, есть категории |
| https://freesound.org | у каждого звука своя: бери только **CC0** (фильтр License → Creative Commons 0) | самая большая база, нужна регистрация |
| https://kenney.nl/assets?q=audio | CC0 | наборы Interface Sounds, Digital Audio, Impact Sounds. Часть уже в приложении |
| https://opengameart.org/art-search-advanced?field_art_type_tid%5B%5D=13 | у каждого своя, ищи CC0 | звуки для игр |
| https://elevenlabs.io/sound-effects | генерация по описанию | можно описать словами любой звук, проверь условия тарифа |
| https://www.zapsplat.com | бесплатно, но с указанием автора | запасной вариант |

Если лицензия не CC0 и не Pixabay/Mixkit, скажи мне, куда её вписать в `CREDITS.txt`.

## Требования к файлам

- Формат: `.mp3`, `.ogg` или `.wav`. Любой подойдёт, я пережму.
- Длина: интерфейс 0.1–0.4 с, стикеры 0.4–1.5 с, длинные не нужны.
- Без тишины в начале, без шума, без музыки и голоса.
- Громкость примерно одинаковая. Я её выровняю, но совсем тихие и совсем громкие лучше не брать.
- Называй файл по строке из колонки «Имя файла» — тогда мне не надо гадать, что куда.

## 1. Интерфейс (11 звуков)

| Имя файла | Где играет | Что вводить в поиск |
|---|---|---|
| `tap` | переключение вкладок, переключатели | `ui tap`, `soft click`, `minimal click` |
| `pop` | подтверждение: сохранил, отправил заявку, опубликовал | `pop`, `bubble pop`, `soft pop ui` |
| `send` | отправка сообщения | `message sent`, `whoosh short`, `swoosh ui` |
| `message` | пришло сообщение (не в открытом чате) | `notification`, `message received`, `soft ding` |
| `notify` | уведомление и всплывашка сверху | `notification chime`, `ui alert soft` |
| `coin` | получил звёзды (за сообщение, за вход) | `coin collect`, `coin pickup`, `reward ding` |
| `buy` | покупка стикера, хвоста, подарка | `purchase success`, `cash register short`, `unlock` |
| `error` | не хватает звёзд, ошибка | `error ui`, `denied`, `soft buzz` |
| `open` | открылась шторка или карточка | `ui open`, `swipe up`, `whoosh soft` |
| `close` | закрылась шторка | `ui close`, `swipe down` |
| `record` | начало записи голосового | `record start beep`, `mic on` |

## 2. Эффекты у получателя и событий (6 звуков)

| Имя файла | Где играет | Что вводить в поиск |
|---|---|---|
| `flood` | получатель видит поток огромных стикеров | `magic burst`, `confetti pop`, `sparkle whoosh` |
| `combo` | счётчик комбо растёт | `combo ding`, `level up short`, `arcade bonus` |
| `gift` | пришёл подарок | `gift unwrap`, `magic reveal`, `present open` |
| `gift_rare` | пришёл коллекционный подарок | `rare item`, `epic reward`, `treasure open`, `fanfare short` |
| `friend` | новый друг | `friend added`, `achievement`, `happy chime` |
| `daily` | бонус за новый день | `daily reward`, `bonus collected`, `coins shower` |

## 3. Стикеры: звуки по категориям (23 звука вместо 81)

Сейчас у каждого стикера один из 14 звуков Kenney, из-за этого многие звучат одинаково. Проще всего сделать по звуку на тип стикера. Присылай в таком виде, я сам распределю по 81 стикеру.

### Эмоции и жесты
| Имя файла | Для каких стикеров | Что вводить в поиск |
|---|---|---|
| `s_love` | сердечки, влюблён, люблю, чмок | `heartbeat soft`, `cute love sparkle`, `kiss cartoon` |
| `s_kiss` | губы, поцелуй | `kiss`, `smooch`, `cartoon kiss` |
| `s_laugh` | смех, ржу | `cartoon laugh short`, `giggle`, `boing laugh` |
| `s_cry` | плач, грусть, разбито | `sad trombone short`, `cartoon sad`, `cry drip` |
| `s_angry` | злюка, огонь, гнев | `angry growl cartoon`, `steam hiss`, `rage hit` |
| `s_shock` | шок, ого | `surprise gasp`, `record scratch`, `cartoon shock sting` |
| `s_cool` | ботан, ну-ну, ок, класс | `cool ding`, `thumbs up`, `confirm short` |
| `s_sleep` | сплю, зевота | `yawn cartoon`, `snore short`, `sleepy chime` |

### Приколы, бум, вечеринка
| Имя файла | Для каких стикеров | Что вводить в поиск |
|---|---|---|
| `s_boom` | взрыв, бомба, огонь | `explosion cartoon`, `boom short`, `firework burst` |
| `s_party` | хлопушка, конфетти, праздник | `party horn`, `confetti pop`, `birthday blower` |
| `s_alarm` | будильник, SOS, сирена | `alarm clock short`, `siren short`, `bell ring` |
| `s_whoosh` | ракета, самолёт, быстрые | `whoosh fast`, `rocket launch short`, `swoosh` |
| `s_boing` | прыгающие, мячи, резиновые | `boing`, `spring`, `rubber bounce` |
| `s_wobble` | желе, привидение, бу | `wobble`, `ghost woo`, `spooky short` |
| `s_magic` | звёзды, магия, блеск | `magic sparkle`, `fairy dust`, `twinkle` |

### Звери и еда
| Имя файла | Для каких стикеров | Что вводить в поиск |
|---|---|---|
| `s_cat` | кошки | `cat meow short`, `kitten` |
| `s_dog` | собаки | `dog bark short`, `puppy` |
| `s_animal` | прочие звери | `cute animal squeak`, `chirp`, `frog ribbit short` |
| `s_munch` | еда, пицца, бургер | `bite crunch`, `munch`, `chewing cartoon` |
| `s_drink` | напитки, кофе, пиво | `sip`, `bottle pop`, `glass clink`, `pouring short` |
| `s_coin2` | деньги, золото, баклажан-прикол | `cash`, `coins fall`, `money cha-ching` |

### Вещи и надписи
| Имя файла | Для каких стикеров | Что вводить в поиск |
|---|---|---|
| `s_item` | предметы, техника | `item pickup`, `inventory click`, `gadget beep` |
| `s_text` | надписи типа «да», «нет», «лол» | `sticker slap`, `stamp`, `pop text` |

## 4. Хвосты на карте (по желанию, 3 звука)

Звук играет один раз, когда надеваешь хвост.

| Имя файла | Что вводить в поиск |
|---|---|
| `t_sparkle` | `magic equip`, `sparkle swoosh` |
| `t_fire` | `fire whoosh short`, `flame ignite` |
| `t_hearts` | `cute pop hearts`, `love chime` |

## 5. Подарки (по желанию)

Коллекционные подарки можно озвучить одним звуком редкости (`gift_rare` выше). Если захочется особые, выбери 3–5:

| Имя файла | Для каких подарков | Что вводить в поиск |
|---|---|---|
| `g_gold` | золотые слитки, монеты, кепка, корона | `gold coin shine`, `treasure chime` |
| `g_diamond` | алмаз, шар, кристалл | `crystal chime`, `diamond sparkle` |
| `g_magic` | лампа джинна, замок на облаке, космокот | `magic whoosh`, `genie` |
| `g_music` | диджей, гитара, микрофон | `dj scratch short`, `guitar strum`, `mic tap` |
| `g_cute` | зайка, пингвин, лиса | `plush squeak`, `cute squeak` |

## Минимальный набор, если нет времени

Достаточно 11 звуков интерфейса из раздела 1 и 6 эффектов из раздела 2 — это 17 файлов, и приложение зазвучит заметно лучше. Стикеры можно добавить потом.

## Как отправить мне

1. Скачай файлы, назови по таблице (`tap.mp3`, `pop.ogg` и т.д.).
2. Положи в `C:\dynasty-map\design\sounds-new\` и напиши «звуки положил», либо перетащи файлы в чат.
3. Я проверю лицензии, выровняю громкость, ужму, подключу к стикерам, интерфейсу и подаркам, выпущу 3.7.0.
