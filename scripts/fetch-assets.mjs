// Скачивает 3D-стикеры Microsoft Fluent Emoji (лицензия MIT) в client/public/stickers.
// Запуск: node scripts/fetch-assets.mjs   (уже скачанные файлы пропускаются)
import { existsSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../client/public/stickers');
const BASE = 'https://cdn.jsdelivr.net/gh/microsoft/fluentui-emoji@main';

// [id стикера, папка в репозитории Fluent Emoji]
const STICKERS = [
  ['alien_monster', 'Alien monster'],
  ['robot', 'Robot'],
  ['unicorn', 'Unicorn'],
  ['cat_face', 'Cat face'],
  ['dog_face', 'Dog face'],
  ['fox', 'Fox'],
  ['frog', 'Frog'],
  ['honeybee', 'Honeybee'],
  ['pizza', 'Pizza'],
  ['hot_pepper', 'Hot pepper'],
  ['birthday_cake', 'Birthday cake'],
  ['rocket', 'Rocket'],
  ['crown', 'Crown'],
  ['gem_stone', 'Gem stone'],
  ['bomb', 'Bomb'],
  ['party_popper', 'Party popper'],
  ['red_heart', 'Red heart'],
  ['skull', 'Skull'],
  ['clown_face', 'Clown face'],
  ['pile_of_poo', 'Pile of poo'],
  ['sunglasses', 'Smiling face with sunglasses'],
  ['rainbow', 'Rainbow'],
  ['snowman', 'Snowman'],
  ['jack_o_lantern', 'Jack-o-lantern'],
  ['trophy', 'Trophy'],
  ['lollipop', 'Lollipop']
];

async function download(url, file) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

let fetched = 0;
for (const [id, folder] of STICKERS) {
  const file = join(OUT, `${id}.png`);
  if (existsSync(file)) continue;
  const snake = folder.toLowerCase().replace(/ /g, '_');
  await download(`${BASE}/assets/${encodeURIComponent(folder)}/3D/${snake}_3d.png`, file);
  fetched++;
}
const license = join(OUT, 'LICENSE-fluentui-emoji.txt');
if (!existsSync(license)) await download(`${BASE}/LICENSE`, license);
console.log(`Стикеры: скачано ${fetched}, всего ${STICKERS.length}`);
