// Скриншот-проход всех экранов: два окна (ПК 1280×800 и телефон 390×844) на одном сервере.
// Запуск: node client/test/screens.cjs http://localhost:3140   → PNG в client/test/shots/
const { _electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const BASE = process.argv[2] || 'http://localhost:3140';
const out = path.join(__dirname, 'shots');
fs.mkdirSync(out, { recursive: true });
const logs = [];
const T0 = Date.now();
const step = (label) => logs.push(`step ${label} t=${Date.now() - T0}`);
let failed = 0;
const check = (cond, label) => {
  if (!cond) failed++;
  logs.push(`${cond ? 'OK  ' : 'FAIL'} ${label}`);
};
const shot = (p, name) => p.screenshot({ path: path.join(out, name + '.png') });
const tab = (p, i) => p.locator('nav[aria-label="Разделы"] button').nth(i).click();

async function api(p, { method = 'GET', token, body } = {}) {
  const r = await fetch(BASE + p, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  return r.json();
}

(async () => {
  const app = await _electron.launch({
    executablePath: path.join(__dirname, '../node_modules/electron/dist/electron.exe'),
    args: [path.join(__dirname, 'screens-main.cjs')],
    env: { ...process.env, GLOW_URL: BASE }
  });
  let wins = app.windows();
  while (wins.length < 2) {
    await app.waitForEvent('window');
    wins = app.windows();
  }
  const widths = await Promise.all(wins.map((w) => w.evaluate(() => window.innerWidth)));
  const pc = wins[widths[0] > 600 ? 0 : 1];
  const ph = wins[widths[0] > 600 ? 1 : 0];
  for (const [n, p] of [['pc', pc], ['ph', ph]]) {
    p.on('pageerror', (e) => logs.push(`${n} PAGEERR ${e.message}`));
    p.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_|net::|Network location provider/.test(m.text()) && logs.push(`${n} CONSOLE ${m.text()}`));
    p.on('request', (r) => r.method() === 'POST' && /messages$/.test(r.url()) && logs.push(`${n} POST message t=${Date.now() - T0}`));
    await p.waitForLoadState('domcontentloaded');
    // Считаем, какие звуки реально запускаются (длина и смещение — после обрезки тишины)
    const spy = () => {
      window.__snd = window.__snd || [];
      if (window.__sndSpy) return;
      window.__sndSpy = true;
      const orig = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (when, offset, duration) {
        window.__snd.push({ len: +this.buffer.duration.toFixed(2), offset, duration });
        return orig.call(this, when, offset, duration);
      };
    };
    await p.addInitScript(spy);
    await p.evaluate(spy);
  }

  const sfx = Math.random().toString(36).slice(2, 6);
  const place = (p, lat, lng) =>
    p.evaluate(([a, b]) => {
      localStorage.setItem('glow:manual-location', JSON.stringify({ lat: a, lng: b }));
      localStorage.setItem('glow:server', location.origin);
    }, [lat, lng]);
  await place(pc, 55.7601, 37.6186);
  await place(ph, 55.7572, 37.6262);

  const reg = async (p, nick, name) => {
    await p.reload();
    await p.getByPlaceholder('nickname').fill(nick);
    await p.getByPlaceholder('Как тебя зовут').fill(name);
    await p.getByPlaceholder('Минимум 4 символа').fill('test1234');
    await p.getByRole('button', { name: 'создать аккаунт' }).click();
  };

  await ph.reload();
  await ph.waitForTimeout(800);
  await shot(ph, '00-login-phone');
  await shot(pc, '00-login-pc');

  // Регистрация → шаги онбординга
  await reg(ph, 'liza_' + sfx, 'Лиза');
  await ph.getByRole('button', { name: 'найти меня' }).waitFor({ timeout: 15000 });
  await ph.waitForTimeout(900);
  await shot(ph, '01-welcome-find');
  await ph.getByRole('button', { name: 'найти меня' }).click();
  // Шаг с уведомлениями (в браузере и на ПК) пропускаем
  // Шаг с уведомлениями есть, только если браузер ещё не спрашивал (в Electron их разрешают сразу)
  await ph.getByRole('button', { name: /разрешить уведомления|на карту/ }).first().waitFor({ timeout: 20000 });
  if (await ph.getByRole('button', { name: 'разрешить уведомления' }).isVisible()) {
    await ph.waitForTimeout(700);
    await shot(ph, '01b-welcome-notify');
    await ph.getByRole('button', { name: 'позже' }).click();
  }
  await ph.getByRole('button', { name: 'на карту' }).waitFor({ timeout: 20000 });
  await ph.waitForTimeout(700);
  await shot(ph, '02-welcome-invite');
  await ph.getByRole('button', { name: 'на карту' }).click();

  await reg(pc, 'artem_' + sfx, 'Артём');
  await pc.getByRole('button', { name: 'найти меня' }).click({ timeout: 15000 });
  await pc.getByRole('button', { name: /разрешить уведомления|на карту/ }).first().waitFor({ timeout: 20000 });
  if (await pc.getByRole('button', { name: 'разрешить уведомления' }).isVisible()) await pc.getByRole('button', { name: 'позже' }).click();
  await pc.getByRole('button', { name: 'на карту' }).click({ timeout: 20000 });

  // Перезагрузка после онбординга открывает карту, а не онбординг
  await ph.reload();
  await ph.locator('nav[aria-label="Разделы"]').waitFor({ timeout: 15000 });
  check(!(await ph.getByRole('button', { name: 'найти меня' }).isVisible().catch(() => false)), 'onboarding not shown again after reload');

  const tPh = await ph.evaluate(() => localStorage.getItem('glow:token'));
  const tPc = await pc.evaluate(() => localStorage.getItem('glow:token'));
  const mePh = (await api('/api/me', { token: tPh })).user;
  const mePc = (await api('/api/me', { token: tPc })).user;
  check(mePh.stars >= 20, `signup stars shown (${mePh.stars})`);
  await api(`/api/friends/${mePc.id}/request`, { method: 'POST', token: tPh, body: {} });
  await api(`/api/friends/${mePh.id}/accept`, { method: 'POST', token: tPc, body: {} });
  await api(`/api/chats/${mePh.id}/messages`, { method: 'POST', token: tPc, body: { kind: 'text', body: 'привет! это новый glow 🔥' } });
  await api(`/api/chats/${mePh.id}/messages`, { method: 'POST', token: tPc, body: { kind: 'sticker', body: 'fire' } });
  await ph.waitForTimeout(3500);
  await shot(ph, '03-map-phone');
  await shot(pc, '03-map-pc');

  // Шторка друга на телефоне: сетка стикеров для бросков
  await ph.locator('.pin:not(.is-me)').first().click();
  await ph.getByRole('button', { name: 'Кинуть «влюблён»' }).waitFor({ timeout: 8000 });
  await ph.waitForTimeout(900);
  await shot(ph, '03b-phone-friend-sheet');
  await ph.getByRole('button', { name: 'Кинуть «бомба»' }).click();
  await ph.waitForTimeout(300);
  await shot(ph, '03c-phone-throw');
  await ph.getByRole('button', { name: 'Закрыть' }).first().click();
  await ph.waitForTimeout(500);

  // Друзья
  await tab(ph, 1);
  await ph.waitForTimeout(700);
  await shot(ph, '04-friends');
  await ph.getByRole('button', { name: 'qr-код' }).click();
  await ph.waitForTimeout(700);
  await shot(ph, '05-friends-qr');
  await ph.getByRole('button', { name: 'Закрыть' }).last().click();
  await ph.waitForTimeout(400);

  // Чаты: в истории — стикер с id, которого нет в каталоге (старый чат)
  await ph.route('**/api/chats/*/messages*', async (route) => {
    // Отправка идёт с задержкой: видно, что пузырь не пересоздаётся, когда сервер подтвердил сообщение
    if (route.request().method() !== 'GET') {
      await new Promise((r) => setTimeout(r, 500));
      return route.continue();
    }
    const res = await route.fetch();
    const data = await res.json();
    data.messages.unshift({ id: 10000000, from: mePc.id, to: mePh.id, kind: 'sticker', body: 'nope_old', meta: null, reactions: {}, createdAt: Date.now() - 86400000, readAt: Date.now() });
    await route.fulfill({ response: res, json: data });
  });
  await tab(ph, 2);
  await ph.waitForTimeout(700);
  await shot(ph, '06-chats');
  await ph.getByRole('button', { name: /Артём/ }).first().click();
  await ph.waitForTimeout(1200);
  const star = await ph.locator('img[alt="звезда"]').first().waitFor({ timeout: 10000 }).then(() => true, () => false);
  check(star, 'unknown sticker id rendered as star');
  await ph.getByPlaceholder('сообщение').fill('привет-привет');
  await ph.keyboard.press('Enter');
  await ph.waitForTimeout(150);
  await ph.evaluate(() => {
    const d = [...document.querySelectorAll('div.whitespace-pre-wrap')].find((x) => x.textContent.includes('привет-привет'));
    if (d) d.dataset.tag = '1';
  });
  await ph.waitForTimeout(1200);
  const kept = await ph.evaluate(() => [...document.querySelectorAll('div.whitespace-pre-wrap')].find((x) => x.textContent.includes('привет-привет'))?.dataset.tag === '1');
  check(kept, 'sent message bubble is not re-created when the server confirms it');
  await ph.getByPlaceholder('сообщение').fill('вторая');
  await ph.getByRole('button', { name: 'Отправить', exact: true }).click();
  const stillFocused = await ph.evaluate(() => document.activeElement?.tagName === 'TEXTAREA');
  check(stillFocused, 'send button keeps focus in the input (keyboard stays open)');
  step("ph.getByRole('button', { name: 'Ст"); await ph.getByRole('button', { name: 'Стикеры' }).click();
  await ph.waitForTimeout(500);
  await shot(ph, '07-chat');
  step("ph.getByRole('button', { name: 'К "); await ph.getByRole('button', { name: 'К списку чатов' }).click();

  // Маркет: предпросмотр, покупка, заработок, подарок
  step('tab(ph, 3);'); await tab(ph, 3);
  await ph.waitForTimeout(1200);
  await shot(ph, '08-market');
  step("ph.getByRole('button', { name: /^п"); await ph.getByRole('button', { name: /^пончик, 5 звёзд/ }).click();
  await ph.waitForTimeout(1300);
  await shot(ph, '09-preview');
  step("ph.getByRole('button', { name: /ку"); await ph.getByRole('button', { name: /купить за/ }).click();
  await ph.getByText('уже твой').waitFor({ timeout: 8000 });
  check(true, 'buy sticker from preview');
  step('ph.mouse.click(195, 100);'); await ph.mouse.click(195, 100);
  await ph.waitForTimeout(500);
  await ph.getByRole('button', { name: 'Как заработать звёзды' }).click();
  await ph.waitForTimeout(700);
  await shot(ph, '10-earn');
  await ph.getByRole('button', { name: /подарить звёзды другу/ }).click();
  await ph.waitForTimeout(700);
  await shot(ph, '11-gift');
  // С 3.13 новый аккаунт звёзды дарить не может (защита от ферм аккаунтов) — приложение объясняет почему
  await ph.getByRole('button', { name: /^подарить\s*\d+$/ }).click();
  await ph.getByText(/Дарить звёзды можно/).first().waitFor({ timeout: 8000 });
  check(true, 'new account: star gift refused with an explanation');
  await shot(ph, '12-gift-refused');
  await ph.keyboard.press('Escape');
  await ph.locator('div.fixed.inset-0.z-50').first().waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined);
  await ph.waitForTimeout(500);

  // Профиль
  // Хвосты: вкладка, примерка, надеть бесплатный
  await ph.getByRole('button', { name: /^хвосты/ }).click();
  await ph.waitForTimeout(900);
  await shot(ph, '12b-tails');
  await ph.getByRole('button', { name: 'Хвост «звёздочки»' }).click();
  await ph.waitForTimeout(1600);
  await shot(ph, '12c-tail-preview');
  await ph.getByRole('button', { name: 'надеть' }).click();
  await ph.waitForTimeout(1200);
  const worn = (await api('/api/me', { token: tPh })).user.tail;
  check(worn === 'tail_stars', `tail equipped (${worn})`);
  await ph.mouse.click(195, 200); // по затемнению, ниже уведомлений
  await ph.waitForTimeout(400);

  await tab(ph, 4);
  await ph.waitForTimeout(900);
  await shot(ph, '13-me');
  await ph.getByRole('button', { name: 'Меню профиля' }).click();
  await ph.waitForTimeout(300);
  await shot(ph, '13b-me-menu');
  await ph.getByRole('button', { name: 'цвета профиля' }).click();
  await ph.waitForTimeout(500);
  await ph.getByRole('button', { name: 'Случайные цвета' }).click();
  await ph.waitForTimeout(400);
  await shot(ph, '14-wheel');
  await ph.getByRole('button', { name: 'сохранить' }).click();
  await ph.waitForTimeout(1000);
  const theme = (await api('/api/me', { token: tPh })).user.theme;
  check(Array.isArray(theme) && theme.length === 3, 'theme saved from color wheel');
  await ph.getByRole('button', { name: 'Меню профиля' }).click();
  await ph.getByRole('button', { name: 'изменить профиль' }).click();
  await ph.waitForTimeout(600);
  await shot(ph, '15-edit');
  await ph.mouse.click(195, 60);
  await ph.waitForTimeout(500);
  await ph.getByRole('button', { name: 'Меню профиля' }).click();
  await ph.getByRole('button', { name: 'настройки' }).click();
  await ph.waitForTimeout(600);
  await shot(ph, '16-settings');
  await ph.getByRole('button', { name: 'Иконка «ночь»' }).scrollIntoViewIfNeeded();
  await ph.getByRole('button', { name: 'Иконка «ночь»' }).click();
  await ph.waitForTimeout(500);
  await shot(ph, '16b-settings-icons');
  const fav = await ph.evaluate(() => document.querySelector('link[rel="icon"]')?.getAttribute('href'));
  check(fav === './app-icons/night.png', `web favicon switched (${fav})`);
  await ph.mouse.click(195, 30);
  await ph.waitForTimeout(400);

  // Профиль как в Telegram: публикация, подарок с номером, обложка сворачивается
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC';
  const post = await api('/api/posts', { method: 'POST', token: tPh, body: { image: png, caption: 'первая' } });
  check(!!post.post?.id, 'post published');
  const posts = await api('/api/users/' + (await api('/api/me', { token: tPh })).user.id + '/posts', { token: tPh });
  check(posts.posts?.length === 1, 'own posts listed');
  await ph.reload();
  await ph.waitForTimeout(2500);
  await tab(ph, 4);
  await ph.waitForTimeout(1200);
  await shot(ph, '13c-me-posts');
  await ph.getByRole('button', { name: /^подарки/ }).click();
  await ph.waitForTimeout(600);
  await ph.locator('div.overflow-y-auto').last().evaluate((el) => (el.scrollTop = 400));
  await ph.waitForTimeout(500);
  await shot(ph, '13d-me-collapsed');
  const gTile = ph.getByRole('button', { name: /^Подарок «/ }).first();
  if (await gTile.count()) {
    await gTile.click();
    await ph.waitForTimeout(700);
    await shot(ph, '13e-gift-detail');
    check(await ph.getByText('стоимость').isVisible(), 'gift detail shows cost');
    await ph.getByRole('button', { name: 'ок' }).click();
    await ph.waitForTimeout(400);
  }
  await tab(ph, 0);
  await ph.waitForTimeout(500);

  // ПК: страницы колонкой слева, карта справа
  await tab(pc, 1);
  await pc.waitForTimeout(800);
  await shot(pc, '17-pc-friends');
  await tab(pc, 2);
  await pc.getByRole('button', { name: /Лиза/ }).first().click();
  await pc.waitForTimeout(1000);
  await shot(pc, '18-pc-chat');
  await pc.getByRole('button', { name: 'К списку чатов' }).click();
  await tab(pc, 3);
  await pc.waitForTimeout(1000);
  await shot(pc, '19-pc-market');
  await tab(pc, 4);
  await pc.waitForTimeout(900);
  await shot(pc, '20-pc-me');
  check((await pc.locator('nav[aria-label="Разделы"] [data-tab-line]').count()) === 1, 'tab bar has one sliding line');
  await tab(pc, 4);
  await pc.waitForTimeout(700);
  check((await pc.locator('nav[aria-label="Разделы"] button').first().getAttribute('aria-current')) === 'page', 'second tap on open section returns to the map');
  await tab(pc, 3);
  await pc.waitForTimeout(700);
  await pc.mouse.click(30, 300);
  await pc.waitForTimeout(700);
  check((await pc.locator('nav[aria-label="Разделы"] button').first().getAttribute('aria-current')) === 'page', 'click beside the card closes the section');
  await tab(pc, 4);
  await pc.waitForTimeout(700);
  // Бамп с карты: карточка друга
  await tab(pc, 0);
  await pc.waitForTimeout(600);
  await pc.getByRole('button', { name: 'Показать всех' }).click();
  await pc.waitForTimeout(1500);
  await pc.locator('.pin:not(.is-me)').first().click();
  await pc.waitForTimeout(800);
  await shot(pc, '21-pc-friend-sheet');
  // Серия бросков: стикеры летят в метку, растёт комбо
  const throws = ['Кинуть «влюблён»', 'Кинуть «класс»', 'Кинуть «бомба»', 'Кинуть «чмок»', 'Кинуть «йоу»', 'Кинуть «влюблён»'];
  for (const name of throws) {
    await pc.getByRole('button', { name }).first().click();
    await pc.waitForTimeout(140);
  }
  await pc.waitForTimeout(150);
  await shot(pc, '21b-pc-throw');
  await ph.waitForTimeout(250);
  await shot(ph, '22-phone-flood');
  await ph.waitForTimeout(2600);
  check(await ph.getByText(/накидал\(а\) тебе \d+ стикер/).isVisible().catch(() => false), 'receiver gets one toast for the whole streak');
  await shot(ph, '22b-phone-after');
  await pc.waitForTimeout(1500);
  await shot(pc, '21c-pc-tail');

  // Подарок другу: из шторки друга, с комментарием
  await pc.getByRole('button', { name: 'Подарить подарок' }).click();
  await pc.waitForTimeout(700);
  await shot(pc, '24-pc-presents');
  await pc.getByRole('button', { name: 'коллекционные' }).click();
  await pc.waitForTimeout(700);
  await shot(pc, '24c-pc-rare');
  check((await pc.getByText(/осталось \d+/).count()) >= 6, 'collectible gifts show what is left');
  await pc.getByRole('button', { name: 'обычные' }).click();
  await pc.waitForTimeout(400);
  await pc.getByRole('button', { name: /^листик, 3 звёзд/ }).click();
  await pc.getByPlaceholder('я кринж, я свободен').fill('это тебе 🍃');
  await pc.waitForTimeout(500);
  await shot(pc, '24b-pc-present');
  await pc.getByRole('button', { name: /подарить/ }).last().click();
  const giftToast = await ph.getByText(/дарит тебе «листик»/).waitFor({ timeout: 8000 }).then(() => true, () => false);
  check(giftToast, 'receiver gets the present toast');
  await shot(ph, '25-phone-gift');

  // Профиль друга с подарками
  await pc.getByRole('button', { name: /Профиль Лиза/ }).click();
  await pc.waitForTimeout(1200);
  await shot(pc, '26-pc-friend-profile');
  await pc.keyboard.press('Escape');
  await pc.getByRole('button', { name: 'Закрыть' }).first().click();
  await pc.waitForTimeout(500);

  // Место: правый клик по карте → «дом»
  await pc.mouse.click(640, 300, { button: 'right' });
  await pc.waitForTimeout(600);
  await shot(pc, '27-pc-place-menu');
  await pc.getByRole('button', { name: 'дом', exact: true }).click();
  await pc.waitForTimeout(1500);
  const places = (await api('/api/places', { token: tPh })).places ?? [];
  check(places.some((p) => p.kind === 'home' && p.userId === mePc.id), 'friend sees the marked home');
  await shot(pc, '28-pc-place');

  // Приглашение по ссылке /@ник от третьего человека
  const third = await api('/api/auth/register', { method: 'POST', body: { username: 'kot_' + sfx, name: 'Кот', password: 'test1234' } });
  await ph.goto(`${BASE}/@kot_${sfx}`);
  await ph.getByRole('button', { name: 'добавить в друзья' }).waitFor({ timeout: 15000 });
  await ph.waitForTimeout(1500);
  await shot(ph, '23-invite-offer');
  await ph.getByRole('button', { name: 'добавить в друзья' }).click();
  await ph.waitForTimeout(1200);
  const req = await api('/api/friends', { token: third.token });
  check(req.incoming?.some((u) => u.id === mePh.id), 'invite link sends friend request');
  check((await ph.evaluate(() => location.pathname)) === '/', 'invite path removed from address');

  for (const [n, p] of [['pc', pc], ['ph', ph]]) {
    const snd = await p.evaluate(() => window.__snd || []);
    const trimmed = snd.filter((x) => x.duration !== undefined && x.duration < x.len - 0.05).length;
    logs.push(`${n} sounds started: ${snd.length}, trimmed: ${trimmed}`);
    check(snd.length >= 1, `${n}: sounds play through Web Audio (${snd.length})`);
  }

  await app.close();
  for (const t of [tPh, tPc, third.token]) await api('/api/me', { method: 'DELETE', token: t, body: { password: 'test1234' } });
  console.log(logs.join('\n'));
  console.log(`\nscreens: ${fs.readdirSync(out).length} files in ${out}; ${failed} failed`);
  process.exit(failed || logs.some((l) => /PAGEERR|CONSOLE/.test(l)) ? 1 : 0);
})().catch(async (e) => {
  console.log(logs.join('\n'));
  console.error('FAILED', e);
  process.exit(1);
});
