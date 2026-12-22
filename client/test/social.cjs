// Аватарки (история, меню по ПКМ и долгому нажатию), вставка картинки из буфера в чате, звук и полёт броска, антиспам, стекло.
// Запуск: node client/test/social.cjs http://localhost:3140   → client/test/shots/soc-*.png
// Сервер — с настройками по умолчанию (антиспам: 24 броска за 4 секунды).
const { _electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const BASE = process.argv[2] || 'http://localhost:3140';
const out = path.join(__dirname, 'shots');
fs.mkdirSync(out, { recursive: true });
let failed = 0;
const check = (cond, label) => {
  if (!cond) failed++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${label}`);
};
const api = async (p, { method = 'GET', token, body } = {}) =>
  (await fetch(BASE + p, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();

async function launch(token, size) {
  const app = await _electron.launch({
    executablePath: path.join(__dirname, '../node_modules/electron/dist/electron.exe'),
    args: [path.join(__dirname, 'visual-main.cjs')],
    env: { ...process.env, GLOW_URL: BASE, PH_W: size[0], PH_H: size[1], DSF: '1' }
  });
  const p = await app.firstWindow();
  p.on('pageerror', (e) => console.log('PAGEERR', e.message));
  await p.addInitScript(([t]) => {
    localStorage.setItem('glow:token', t);
    localStorage.setItem('glow:server', location.origin);
    localStorage.setItem('glow:manual-location', JSON.stringify({ lat: 55.751, lng: 37.618 }));
    // Считаем, когда реально стартуют звуки
    window.__snd = [];
    const orig = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) {
      window.__snd.push({ at: performance.now(), len: +this.buffer.duration.toFixed(2) });
      return orig.apply(this, a);
    };
  }, [token]);
  await p.goto(BASE);
  await p.locator('nav[aria-label="Разделы"]').waitFor({ timeout: 20000 });
  await p.waitForTimeout(2500);
  return { app, p };
}
const shot = (p, name) => p.screenshot({ path: path.join(out, `soc-${name}.png`) });
const dock = (p, i) => p.locator('nav[aria-label="Разделы"] button').nth(i).click();

(async () => {
  const sfx = Math.random().toString(36).slice(2, 6);
  const reg = (n, name) => api('/api/auth/register', { method: 'POST', body: { username: n + sfx, name, password: 'test1234' } });
  const A = await reg('soca_', 'Алиса');
  const B = await reg('socb_', 'Борис');
  await api(`/api/friends/${B.user.id}/request`, { method: 'POST', token: A.token, body: {} });
  await api(`/api/friends/${A.user.id}/accept`, { method: 'POST', token: B.token, body: {} });
  await api('/api/location', { method: 'POST', token: B.token, body: { lat: 55.7514, lng: 37.6184, accuracy: 15, battery: 77 } });

  const { app, p } = await launch(A.token, ['1280', '800']);

  // Три аватарки разных цветов
  const pics = await p.evaluate(() =>
    ['#ff3e9a', '#4da3ff', '#ffc83d'].map((c, i) => {
      const k = document.createElement('canvas');
      k.width = k.height = 480;
      const x = k.getContext('2d');
      x.fillStyle = c;
      x.fillRect(0, 0, 480, 480);
      x.fillStyle = '#fff';
      x.font = 'bold 220px sans-serif';
      x.textAlign = 'center';
      x.fillText(String(i + 1), 240, 320);
      return k.toDataURL('image/jpeg', 0.85);
    })
  );
  for (const avatar of pics) await api('/api/me', { method: 'PATCH', token: A.token, body: { avatar } });
  await p.reload();
  await p.locator('nav[aria-label="Разделы"]').waitFor({ timeout: 20000 });
  await p.waitForTimeout(2000);

  // ---------- 1. История аватарок ----------
  await dock(p, 4);
  await p.waitForTimeout(1500);
  await p.getByRole('button', { name: 'Все аватарки' }).click();
  const dlg = p.locator('[role="dialog"][aria-label="Аватарки"]');
  await dlg.waitFor({ timeout: 5000 });
  await p.waitForTimeout(900);
  check((await dlg.locator('img[alt^="Аватарка"]').count()) === 3, 'viewer shows all three avatars');
  check(/1 из 3/.test(await dlg.getByTestId('avatar-caption').innerText()), `opens on the current (newest) avatar, counter «1 из 3»`);
  await shot(p, '1-avatars');
  check((await dlg.getByRole('tab').count()) === 3, 'thumbnail strip under the photo (3)');
  const cap = await dlg.getByTestId('avatar-caption').innerText();
  check(/Фотография 1 из 3 · @soca_/.test(cap) && /2026/.test(cap), `caption «${cap}»`);
  await dlg.getByRole('button', { name: 'Действия' }).click();
  await p.waitForTimeout(300);
  check((await p.locator('[role="menu"]').count()) === 1, '⋯ button opens the same menu');
  await p.keyboard.press('Escape');
  await p.waitForTimeout(250);
  await dlg.getByRole('tab', { name: 'Фото 3' }).click();
  await p.waitForTimeout(700);
  check(/3 из 3/.test(await dlg.getByTestId('avatar-caption').innerText()), 'clicking a thumbnail jumps to that photo');
  await dlg.getByRole('tab', { name: 'Фото 1' }).click();
  await p.waitForTimeout(700);

  const slide = (i) => dlg.locator('img[alt^="Аватарка"]').nth(i);
  await slide(0).click({ button: 'right' });
  await p.waitForTimeout(350);
  const menuText = await p.locator('[role="menu"]').innerText();
  check(/Сохранить как/.test(menuText) && /Копировать/.test(menuText) && /Удалить/.test(menuText), 'right click: save as / copy / delete');
  check(!/Сделать основной/.test(menuText), 'the current avatar has no «make main»');
  await shot(p, '2-avatar-menu');
  await p.keyboard.press('Escape');
  await p.waitForTimeout(250);
  check((await p.locator('[role="menu"]').count()) === 0 && (await dlg.count()) === 1, 'Escape closes the menu first, the viewer stays');

  // Листаем на предыдущую и делаем её основной
  await p.keyboard.press('ArrowRight');
  await p.waitForTimeout(700);
  check(/2 из 3/.test(await dlg.getByTestId('avatar-caption').innerText()), 'arrow key flips to the next avatar');
  await slide(1).click({ button: 'right' });
  await p.waitForTimeout(300);
  const second = await p.locator('[role="menu"]').innerText();
  check(/Сделать основной/.test(second), 'older avatar offers «make main»');
  const before = (await api('/api/me', { token: A.token })).user.avatar;
  await p.getByRole('menuitem', { name: 'Сделать основной' }).click();
  await p.waitForTimeout(900);
  const after = (await api('/api/me', { token: A.token })).user.avatar;
  check(after && after !== before, 'make main changes the profile avatar on the server');

  // Копировать (в Electron-окне буфер доступен по клику)
  await slide(1).click({ button: 'right' });
  await p.waitForTimeout(300);
  await p.getByRole('menuitem', { name: 'Копировать' }).click();
  await p.waitForTimeout(800);
  const copied = await p.evaluate(async () => {
    try {
      const items = await navigator.clipboard.read();
      return items.some((i) => i.types.includes('image/png'));
    } catch (e) {
      return 'n/a ' + e.message;
    }
  });
  console.log(`INFO clipboard image after «Копировать»: ${copied}`);

  // Долгое нажатие пальцем
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const box = await slide(1).boundingBox();
  const tx = box.x + box.width / 2;
  const ty = box.y + box.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: tx, y: ty }] });
  await p.waitForTimeout(750);
  const longMenu = await p.locator('[role="menu"]').count();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  check(longMenu === 1, 'long press (touch) opens the same menu');
  await p.keyboard.press('Escape');
  await p.waitForTimeout(250);

  // Удалить (два шага: «Удалить» → «Точно удалить?»)
  await slide(1).click({ button: 'right' });
  await p.waitForTimeout(300);
  await p.getByRole('menuitem', { name: 'Удалить' }).click();
  await p.getByRole('menuitem', { name: 'Точно удалить?' }).waitFor({ timeout: 2000 });
  await p.getByRole('menuitem', { name: 'Точно удалить?' }).click();
  await p.waitForTimeout(900);
  const left = (await api(`/api/users/${A.user.id}/avatars`, { token: A.token })).avatars;
  check(left.length === 2, `delete removes it from the history (${left.length} left)`);
  check((await dlg.locator('img[alt^="Аватарка"]').count()) === 2, 'viewer updates after deleting');
  await p.keyboard.press('Escape');
  await p.waitForTimeout(400);

  // ---------- 2. Вставка картинки из буфера в чате ----------
  await api('/api/me', { method: 'PATCH', token: B.token, body: { avatar: pics[0] } });
  await api(`/api/chats/${A.user.id}/messages`, { method: 'POST', token: B.token, body: { kind: 'text', body: 'привет' } });
  await p.reload();
  await p.locator('nav[aria-label="Разделы"]').waitFor({ timeout: 20000 });
  await p.waitForTimeout(1500);
  await dock(p, 2);
  await p.waitForTimeout(1200);
  await p.locator('section.page-glass').getByText('Борис').first().click();
  await p.waitForTimeout(1500);
  const ta = p.getByPlaceholder('сообщение');
  await ta.click();
  const pasted = await p.evaluate(async () => {
    const k = document.createElement('canvas');
    k.width = 900;
    k.height = 600;
    const x = k.getContext('2d');
    const g = x.createLinearGradient(0, 0, 900, 600);
    g.addColorStop(0, '#6a5cff');
    g.addColorStop(1, '#ff6ac1');
    x.fillStyle = g;
    x.fillRect(0, 0, 900, 600);
    const blob = await new Promise((r) => k.toBlob(r, 'image/png'));
    const dt = new DataTransfer();
    dt.items.add(new File([blob], 'image.png', { type: 'image/png' }));
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    document.activeElement.dispatchEvent(ev);
    // Обычный текст не перехватывается
    const dt2 = new DataTransfer();
    dt2.setData('text/plain', 'просто текст');
    const ev2 = new ClipboardEvent('paste', { clipboardData: dt2, bubbles: true, cancelable: true });
    document.activeElement.dispatchEvent(ev2);
    return { image: ev.defaultPrevented, text: ev2.defaultPrevented };
  });
  check(pasted.image === true && pasted.text === false, `paste: image intercepted, plain text left alone (${JSON.stringify(pasted)})`);
  const draft = p.locator('[aria-label="Вложения"] img');
  await draft.waitFor({ timeout: 5000 });
  const src = await draft.getAttribute('src');
  check(/^data:image\/(webp|jpeg)/.test(src), `pasted picture is compressed to WebP in the preview (${src.slice(0, 22)})`);
  await shot(p, '3-paste-preview');
  await ta.press('Enter');
  await p.waitForTimeout(1800);
  const msgs = (await api(`/api/chats/${A.user.id}/messages`, { token: B.token })).messages ?? [];
  const photo = msgs.filter((m) => m.kind === 'photo');
  check(photo.length === 1, `sending delivers the pasted picture as a photo message (${photo.length})`);
  check((await p.locator('[aria-label="Вложения"]').count()) === 0, 'preview strip clears after sending');
  await shot(p, '4-paste-sent');

  // Панель стикеров в чате — стекло
  await p.getByRole('button', { name: 'Стикеры' }).click();
  await p.waitForTimeout(700);
  const panel = await p.evaluate(() => {
    const e = document.querySelector('.glass-panel');
    const c = e && getComputedStyle(e);
    return c && { bg: c.backgroundColor, bf: c.backdropFilter };
  });
  check(panel && /0\.62\)/.test(panel.bg) && /blur\(20px\)/.test(panel.bf), `chat sticker picker is liquid glass (${JSON.stringify(panel)})`);
  await shot(p, '5-chat-stickers');
  // Антиспам стикеров в чате: больше 22 за 6 секунд — пауза и «Полегче!»
  const stickerBtn = p.locator('.glass-panel [aria-label]').filter({ hasNot: p.locator('svg') }).first();
  await stickerBtn.evaluate(async (el) => {
    for (let i = 0; i < 26; i++) {
      el.click();
      await new Promise((r) => setTimeout(r, 40));
    }
  });
  await p.waitForTimeout(500);
  check(await p.getByText(/Полегче! Подожди \d+ сек перед отправкой новых стикеров/).first().isVisible().catch(() => false), 'chat: 26 quick stickers → «Полегче! Подожди N сек…»');
  const sentStickers = ((await api(`/api/chats/${A.user.id}/messages`, { token: B.token })).messages ?? []).filter((m) => m.kind === 'sticker').length;
  check(sentStickers <= 22, `chat: no more than 22 stickers actually sent (${sentStickers})`);
  await shot(p, '5b-chat-cooldown');
  await p.getByRole('button', { name: 'Стикеры' }).click();
  await p.getByRole('button', { name: 'Назад' }).first().click().catch(() => undefined);
  await p.getByRole('button', { name: 'К списку чатов' }).click().catch(() => undefined);

  // ---------- 3. Бросок: звук в первом кадре, быстрый полёт; антиспам ----------
  await dock(p, 0);
  await p.waitForTimeout(1500);
  await p.reload();
  await p.locator('nav[aria-label="Разделы"]').waitFor({ timeout: 20000 });
  await p.waitForTimeout(3500);
  await p.locator('.pin:not(.is-me)').first().click();
  await p.waitForTimeout(2200);
  const sheetGlass = await p.evaluate(() => {
    const e = [...document.querySelectorAll('.glass-panel')].find((n) => n.querySelector('[aria-label^="Кинуть"]'));
    const c = e && getComputedStyle(e);
    return c && { bg: c.backgroundColor, bf: c.backdropFilter };
  });
  check(sheetGlass && /0\.62\)/.test(sheetGlass.bg) && /blur\(20px\)/.test(sheetGlass.bf), `friend sticker menu is liquid glass (${JSON.stringify(sheetGlass)})`);
  await shot(p, '6-friend-sheet');

  const btn = p.locator('[aria-label^="Кинуть"]').first();
  const timing = await btn.evaluate(async (el) => {
    window.__snd.length = 0;
    const t0 = performance.now();
    el.click();
    // Ждём звук и появление летящего стикера
    let anim = null;
    for (let i = 0; i < 40 && !window.__snd.length; i++) await new Promise((r) => setTimeout(r, 10));
    const flights = document.getAnimations().filter((a) => a.effect && a.effect.getTiming().duration === 300);
    anim = flights.length;
    return { sound: window.__snd.length ? Math.round(window.__snd[0].at - t0) : null, flights: anim };
  });
  check(timing.sound !== null && timing.sound < 120, `sticker sound starts at the click, not after the flight (${timing.sound} ms)`);
  check(timing.flights >= 1, `the flight is the new fast 300 ms animation (${timing.flights} running)`);
  await p.waitForTimeout(900);

  // Антиспам: 45 нажатий подряд
  await btn.evaluate(async (el) => {
    for (let i = 0; i < 45; i++) {
      el.click();
      await new Promise((r) => setTimeout(r, 40));
    }
  });
  await p.waitForTimeout(600);
  const warn = await p.getByText(/Слишком много стикеров подряд/).first().isVisible().catch(() => false);
  check(warn, 'spamming stickers shows «too many in a row» and stops');
  await shot(p, '7-antispam');

  // Аватарка в шторке друга открывает историю фото
  await p.locator('.pin:not(.is-me)').first().click().catch(() => undefined);
  await p.waitForTimeout(1500);
  const sheetAvatar = p.getByRole('button', { name: 'Аватарки' }).first();
  if (await sheetAvatar.count()) {
    await sheetAvatar.click();
    check((await p.locator('[role="dialog"][aria-label="Аватарки"]').count()) === 1, 'friend sheet: avatar opens the photo history');
    check((await p.locator('[role="dialog"][aria-label="Аватарки"]').getByRole('button', { name: 'Действия' }).count()) === 1, 'friend photos: ⋯ menu exists');
    await p.waitForTimeout(500);
    await p.locator('[role="dialog"][aria-label="Аватарки"] img[alt^="Аватарка"]').first().click({ button: 'right' });
    await p.waitForTimeout(300);
    const friendMenu = await p.locator('[role="menu"]').innerText();
    check(!/Удалить|Сделать основной/.test(friendMenu) && /Копировать/.test(friendMenu), 'a friend’s photo menu has no delete / make main');
    await p.keyboard.press('Escape');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(500);
  } else check(false, 'friend sheet avatar button not found');

  // ---------- Водная волна на доке ----------
  // Шторка друга прячет док — закрываем её
  await p.getByRole('button', { name: 'Закрыть' }).first().click();
  await p.waitForTimeout(700);
  const nav = p.locator('nav[aria-label="Разделы"]');
  const nb = await nav.boundingBox();
  const px = nb.x + nb.width * 0.3;
  const py = nb.y + nb.height / 2;
  await p.mouse.move(px, py);
  await p.mouse.down();
  await p.waitForTimeout(30);
  // Волна плавная и живёт около полутора секунд: для снимка замораживаем её на 260 мс, когда кольцо уже расходится
  await p.evaluate(() => document.getAnimations().filter((a) => (a.animationName || '').startsWith('liquid-ripple')).forEach((a) => { a.pause(); a.currentTime = 260; }));
  await p.screenshot({ path: path.join(out, 'soc-8-ripple.png'), clip: { x: nb.x - 20, y: nb.y - 20, width: nb.width + 40, height: nb.height + 40 } });
  const wave = await p.evaluate(() => {
    const w = document.querySelector('nav[aria-label="Разделы"] .liquid-ripple-wave');
    const nv = document.querySelector('nav[aria-label="Разделы"]').getBoundingClientRect();
    return w && { w: Math.round(parseFloat(w.style.width)), nav: Math.round(Math.max(nv.width, nv.height) * 1.1), left: Math.round(parseFloat(w.style.left)), layerClip: getComputedStyle(w.parentElement).overflow, anim: getComputedStyle(w).animationName };
  });
  check(wave && Math.abs(wave.w - wave.nav) <= 1 && wave.anim === 'liquid-ripple' && wave.layerClip === 'hidden', `pointerdown on the dock makes a water wave 1.1× the dock, clipped by it (${JSON.stringify(wave)})`);
  check(wave && Math.abs(wave.left - Math.round(nb.width * 0.3)) <= 2, 'the wave starts exactly where the pointer went down');
  await p.mouse.up();
  await p.evaluate(() => document.getAnimations().forEach((a) => { if ((a.animationName || '').startsWith('liquid-ripple')) a.play(); }));
  await p.waitForTimeout(1900);
  check((await p.evaluate(() => document.querySelectorAll('.liquid-ripple-wave').length)) === 0, 'the wave removes itself after ~1.5 s');
  // Иконка: сжимается при нажатии и пружинит обратно
  const iconBox = await p.locator('nav[aria-label="Разделы"] .tab-icon').nth(1).boundingBox();
  await p.mouse.move(iconBox.x + iconBox.width / 2, iconBox.y + iconBox.height / 2);
  await p.mouse.down();
  await p.waitForTimeout(250);
  const scaleOf = () => p.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelectorAll('nav[aria-label="Разделы"] .tab-icon')[1]).transform).a);
  const pressed = await scaleOf();
  await p.mouse.move(5, 5);
  await p.mouse.up();
  await p.waitForTimeout(800);
  const rest = await scaleOf();
  check(pressed < 0.92 && pressed > 0.84, `pressed tab icon shrinks to ~0.88 (${pressed.toFixed(2)})`);
  check(Math.abs(rest - 1) < 0.02, `and springs back to 1 (${rest.toFixed(2)})`);

  // Волна и на плашке поиска (страница «друзья»)
  await dock(p, 1);
  await p.waitForTimeout(1300);
  if (!(await p.getByPlaceholder('имя или ник').count())) {
    await dock(p, 1);
    await p.waitForTimeout(1300);
  }
  const sbx = await p.getByPlaceholder('имя или ник').boundingBox();
  await p.mouse.move(sbx.x + 60, sbx.y + 10);
  await p.mouse.down();
  await p.waitForTimeout(100);
  check((await p.locator('label .liquid-ripple-wave').count()) === 1, 'the search bar ripples too');
  await p.mouse.up();
  await p.waitForTimeout(700);

  await app.close();
  console.log(`\nsocial: ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('ERROR', e);
  process.exit(1);
});
