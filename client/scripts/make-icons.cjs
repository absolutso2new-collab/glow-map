// Рендерит public/icon.svg в PNG-иконки для Windows, Android и PWA.
// Запуск: npx electron scripts/make-icons.cjs
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const svg = fs.readFileSync(path.join(root, 'public/icon.svg'), 'utf8');

// Для адаптивной иконки Android нужен только «передний план» без фона и с отступами
const foregroundSvg = svg
  .replace(/<rect[^>]*\/>/, '')
  .replace('viewBox="0 0 512 512"', 'viewBox="-152 -152 816 816"');
// Круглая иконка: фон-круг вместо скруглённого квадрата
const roundSvg = svg.replace(/<rect([^>]*)rx="120"([^>]*)\/>/, '<circle cx="256" cy="256" r="256" fill="url(#bg)"/>');

const targets = [
  { svg, size: 512, out: 'public/icon-512.png' },
  { svg, size: 256, out: 'electron/icon.png' },
  { svg, size: 256, out: 'build/icon.png' }
];

const densities = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
const resDir = path.join(root, 'android/app/src/main/res');
if (fs.existsSync(resDir)) {
  for (const [d, size] of Object.entries(densities)) {
    targets.push({ svg, size, out: `android/app/src/main/res/mipmap-${d}/ic_launcher.png` });
    targets.push({ svg: roundSvg, size, out: `android/app/src/main/res/mipmap-${d}/ic_launcher_round.png` });
    targets.push({ svg: foregroundSvg, size: Math.round(size * 2.25), out: `android/app/src/main/res/mipmap-${d}/ic_launcher_foreground.png` });
  }
}

async function render(win, source, size) {
  const html = `<html><body style="margin:0;background:transparent">
    <img src="data:image/svg+xml;base64,${Buffer.from(source).toString('base64')}" width="${size}" height="${size}" style="display:block"/>
  </body></html>`;
  win.setContentSize(size, size);
  await win.loadURL(`data:text/html;base64,${Buffer.from(html).toString('base64')}`);
  await new Promise((r) => setTimeout(r, 150));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
  return img.resize({ width: size, height: size }).toPNG();
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, transparent: true, frame: false, webPreferences: { offscreen: true } });
  for (const t of targets) {
    const file = path.join(root, t.out);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, await render(win, t.svg, t.size));
    console.log('icon', t.out, t.size);
  }
  app.quit();
});
