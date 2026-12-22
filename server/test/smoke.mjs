// Смоук-тест сервера: два пользователя, дружба, сообщения, локации, бампы, звёзды и маркет.
// Запуск: node server/test/smoke.mjs http://localhost:3130   (за собой удаляет тестовые аккаунты)
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const WebSocket = require('ws');

const BASE = process.argv[2] || 'http://localhost:3100';
const sfx = Math.random().toString(36).slice(2, 6);
let ok = 0, bad = 0;
const check = (cond, label) => { cond ? ok++ : bad++; console.log(`${cond ? 'OK ' : 'FAIL'} ${label}`); };

async function call(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

function socket(token) {
  const ws = new WebSocket(BASE.replace(/^http/, 'ws') + '/ws');
  const events = [];
  ws.on('message', (d) => events.push(JSON.parse(d.toString())));
  // Токен — первым сообщением (в адресе сервер его не принимает)
  return new Promise((res) =>
    ws.on('open', () => {
      ws.send(JSON.stringify({ t: 'auth', token }));
      res({ ws, events });
    })
  );
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Ждём событие, а не фиксированное время: через прокси хостинга события идут с задержкой
async function waitFor(events, pred, ms = 15000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (events.some(pred)) return true;
    await wait(100);
  }
  return false;
}
const starEvents = (events, reason) => events.filter((e) => e.t === 'stars' && e.reason === reason);

const health = await call('/api/health');
check(health.data?.ok, 'health');

const a = await call('/api/auth/register', { method: 'POST', body: { username: `pc_${sfx}`, name: 'Пк', password: 'test1234' } });
const b = await call('/api/auth/register', { method: 'POST', body: { username: `ph_${sfx}`, name: 'Телефон', password: 'test1234' } });
check(a.data?.token && b.data?.token, 'register two users');
check(a.data?.user?.stars === 20, 'signup bonus: 20 stars');
const dup = await call('/api/auth/register', { method: 'POST', body: { username: `pc_${sfx}`, name: 'x', password: 'test1234' } });
check(dup.status === 409, 'duplicate username rejected');
const login = await call('/api/auth/login', { method: 'POST', body: { username: `PC_${sfx}`, password: 'test1234' } });
check(!!login.data?.token, 'login (case-insensitive)');
const badLogin = await call('/api/auth/login', { method: 'POST', body: { username: `pc_${sfx}`, password: 'nope' } });
check(badLogin.status === 401, 'wrong password rejected');

const A = a.data, B = b.data;
const sa = await socket(A.token), sb = await socket(B.token);

// ---------- звёзды: вход за день ----------
const [d1, d2] = await Promise.all([
  call('/api/stars/daily', { method: 'POST', token: A.token, body: {} }),
  call('/api/stars/daily', { method: 'POST', token: A.token, body: {} })
]);
check((d1.data?.granted ?? -1) + (d2.data?.granted ?? -1) === 5, 'daily bonus granted once under parallel calls');
const d3 = await call('/api/stars/daily', { method: 'POST', token: A.token, body: {} });
check(d3.data?.granted === 0 && d3.data?.stars === 25, 'daily bonus: second call gives 0, balance 25');

const market = await call('/api/market', { token: A.token });
const catalog = market.data?.catalog ?? [];
check(catalog.length >= 33 && catalog.some((s) => s.id === 'fire' && s.price === 0), 'market: catalog with free starters');
check(Array.isArray(market.data?.owned) && market.data.owned.length === 0 && market.data?.today?.daily === true, 'market: nothing owned, daily marked');
const paid = catalog.filter((s) => s.price > 0 && !s.archive).sort((x, y) => x.price - y.price);
check(catalog.filter((s) => s.price === 0 && !s.archive).length >= 27, 'market: at least 27 free throw stickers');
check(catalog.some((s) => s.archive) && catalog.every((s) => s.effect && s.pack), 'market: archive section, every sticker has pack and effect');
const tails = market.data?.tails ?? [];
check(tails.length === 12 && tails.every((t) => t.particles?.length === 3), 'market: 12 tails with 3 particles each');
check(market.data?.tail === null, 'market: no tail equipped by default');
const archived = catalog.find((s) => s.archive && s.price > 0);
const arch = await call(`/api/market/${archived.id}/buy`, { method: 'POST', token: A.token, body: {} });
check(arch.status === 410, 'buy archived sticker rejected (410)');
const cheap = paid[0], priciest = paid[paid.length - 1];

const search = await call(`/api/users/search?q=ph_${sfx}`, { token: A.token });
check(search.data?.users?.[0]?.id === B.user.id, 'search finds user');

await call(`/api/friends/${B.user.id}/request`, { method: 'POST', token: A.token });
check(await waitFor(sb.events, (e) => e.t === 'friend:request' && e.user.id === A.user.id), 'B gets realtime friend request');
const fb = await call('/api/friends', { token: B.token });
check(fb.data.incoming.length === 1, 'request persisted in incoming');

const acc = await call(`/api/friends/${A.user.id}/accept`, { method: 'POST', token: B.token });
check(acc.data?.relation === 'friend', 'accept');
check(await waitFor(sa.events, (e) => e.t === 'friend:accepted'), 'A gets realtime accept');
check(await waitFor(sa.events, (e) => e.t === 'stars' && e.reason === 'friend' && e.delta === 10), 'new friend: +10 to A');
check(await waitFor(sb.events, (e) => e.t === 'stars' && e.reason === 'friend' && e.delta === 10), 'new friend: +10 to B');

sb.ws.send(JSON.stringify({ t: 'loc', lat: 55.75, lng: 37.61, accuracy: 10, speed: 5, heading: 90, battery: 77, charging: true }));
check(await waitFor(sa.events, (e) => e.t === 'loc' && e.userId === B.user.id && e.location?.battery === 77), 'A receives B location live');
const fa = await call('/api/friends', { token: A.token });
check(fa.data.friends[0]?.location?.lat === 55.75 && fa.data.friends[0]?.online === true, 'friend list has location + online');

// Фоновая служба телефона шлёт точку по HTTP; ответ говорит, смотрит ли кто-то из друзей карту
// (смотрит именно карту: одно лишь видимое приложение наблюдателем не считается)
sa.ws.send(JSON.stringify({ t: 'watch', on: true }));
const bg = await call('/api/location', { method: 'POST', token: B.token, body: { lat: 55.7504, lng: 37.6106, accuracy: 12, speed: 8, heading: 45, battery: 64, charging: false } });
check(bg.status === 200 && bg.data?.watched === true && bg.data?.watchLeaseSec === 60, 'background location accepted, friend watches the map (60s lease)');
check(await waitFor(sa.events, (e) => e.t === 'loc' && e.userId === B.user.id && Math.abs(e.location?.lat - 55.7504) < 5e-4 && e.location?.battery === 64), 'A receives background location');
sa.ws.send(JSON.stringify({ t: 'watch', on: false }));
await wait(300);
const bg2 = await call('/api/location', { method: 'POST', token: B.token, body: { battery: 63, charging: true } });
check(bg2.data?.watched === false && bg2.data?.watchLeaseSec === 0, 'nobody watching after leaving the map');
check(await waitFor(sa.events, (e) => e.t === 'loc' && e.userId === B.user.id && e.location?.battery === 63 && e.location?.charging === true && Math.abs(e.location?.lat - 55.7504) < 5e-4), 'battery-only update keeps the point');
sa.ws.send(JSON.stringify({ t: 'vis', visible: true }));
check((await call('/api/location', { method: 'POST', token: 'nope', body: { lat: 1, lng: 1 } })).status === 401, 'background location needs a token');
const place = await call('/api/place?lat=55.75&lng=37.62&zoom=12', { token: A.token });
check(place.status === 200 && 'name' in place.data && 'temp' in place.data, 'place endpoint answers');
check((await call('/api/place?lat=999&lng=1', { token: A.token })).status === 400, 'place endpoint rejects bad coords');

const msg = await call(`/api/chats/${B.user.id}/messages`, { method: 'POST', token: A.token, body: { kind: 'text', body: 'привет 👋' } });
check(msg.data?.message?.body === 'привет 👋', 'send message');
check(await waitFor(sb.events, (e) => e.t === 'msg' && e.message.body === 'привет 👋'), 'B receives message live');
await call(`/api/chats/${B.user.id}/messages`, { method: 'POST', token: A.token, body: { kind: 'text', body: 'ещё' } });
await call(`/api/chats/${B.user.id}/messages`, { method: 'POST', token: A.token, body: { kind: 'text', body: 'и ещё' } });
await waitFor(sa.events, (e) => e.t === 'stars' && e.reason === 'message');
await wait(800);
check(starEvents(sa.events, 'message').length === 1, 'message bonus: +1 only for the first message to a friend today');
const chatsB = await call('/api/chats', { token: B.token });
check(chatsB.data.chats[0]?.unread === 3, 'unread count');
await call(`/api/chats/${A.user.id}/read`, { method: 'POST', token: B.token });
check(await waitFor(sa.events, (e) => e.t === 'read'), 'A gets read receipt');

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const photo = await call(`/api/chats/${A.user.id}/messages`, { method: 'POST', token: B.token, body: { kind: 'photo', body: png } });
check(photo.data?.message?.body?.startsWith('/media/'), 'photo upload');
const media = await fetch(BASE + photo.data.message.body);
check(media.status === 200, 'media served');

const react = await call(`/api/messages/${msg.data.message.id}/react`, { method: 'POST', token: B.token, body: { emoji: '❤️' } });
check(react.data?.message?.reactions?.[B.user.id] === '❤️', 'reaction');

// ---------- маркет: покупка и владение ----------
const notOwned = await call(`/api/chats/${B.user.id}/messages`, { method: 'POST', token: A.token, body: { kind: 'sticker', body: cheap.id } });
check(notOwned.status === 403, 'sticker message with unbought sticker rejected');
const free = await call(`/api/chats/${B.user.id}/messages`, { method: 'POST', token: A.token, body: { kind: 'sticker', body: 'fire' } });
check(free.status === 200, 'free starter sticker can be sent');
const before = (await call('/api/market', { token: A.token })).data.stars;
const buy = await call(`/api/market/${cheap.id}/buy`, { method: 'POST', token: A.token, body: {} });
check(buy.data?.stars === before - cheap.price && buy.data?.owned?.includes(cheap.id), 'buy: price charged, sticker owned');
const again = await call(`/api/market/${cheap.id}/buy`, { method: 'POST', token: A.token, body: {} });
check(again.status === 409, 'buy twice rejected (409)');
const missing = await call('/api/market/nope_nope/buy', { method: 'POST', token: A.token, body: {} });
check(missing.status === 404, 'buy unknown sticker (404)');
const owned = await call(`/api/chats/${B.user.id}/messages`, { method: 'POST', token: A.token, body: { kind: 'sticker', body: cheap.id } });
check(owned.status === 200, 'bought sticker can be sent');
// У B 20 + 10 = 30 звёзд: самый дорогой стикер, потом на средний уже не хватает
await call(`/api/market/${priciest.id}/buy`, { method: 'POST', token: B.token, body: {} });
const left = (await call('/api/market', { token: B.token })).data.stars;
const tooPricey = paid.find((s) => s.price > left && s.id !== priciest.id);
const poor = await call(`/api/market/${tooPricey.id}/buy`, { method: 'POST', token: B.token, body: {} });
check(poor.status === 402 && (await call('/api/market', { token: B.token })).data.stars === left, 'not enough stars (402), balance unchanged');

// ---------- бампы ----------
sa.ws.send(JSON.stringify({ t: 'bump', to: B.user.id, sticker: 'fire', count: 5 }));
sa.ws.send(JSON.stringify({ t: 'typing', to: B.user.id }));
check(await waitFor(sb.events, (e) => e.t === 'bump' && e.sticker === 'fire'), 'bump delivered');
check(await waitFor(sb.events, (e) => e.t === 'typing'), 'typing delivered');
sa.ws.send(JSON.stringify({ t: 'bump', to: B.user.id, sticker: priciest.id, count: 1 }));
await wait(1500);
check(!sb.events.some((e) => e.t === 'bump' && e.sticker === priciest.id), 'bump with unbought sticker ignored');
sa.ws.send(JSON.stringify({ t: 'bump', to: B.user.id, sticker: 'heart_eyes', count: 1, combo: 7 }));
check(await waitFor(sb.events, (e) => e.t === 'bump' && e.sticker === 'heart_eyes' && e.combo === 7), 'bump passes combo counter');
for (let i = 0; i < 6; i++) sa.ws.send(JSON.stringify({ t: 'bump', to: B.user.id, sticker: 'fire', count: 1 }));
await waitFor(sa.events, () => starEvents(sa.events, 'bump').length >= 5);
await wait(1500);
check(starEvents(sa.events, 'bump').length === 5, `bump bonus: +1 each, at most 5 a day (got ${starEvents(sa.events, 'bump').length})`);

// Лимит бросков: из 40 подряд доходит не больше 12 в секунду
await wait(1200);
const flood0 = sb.events.filter((e) => e.t === 'bump').length;
for (let i = 0; i < 40; i++) sa.ws.send(JSON.stringify({ t: 'bump', to: B.user.id, sticker: 'thumbs_up', count: 1 }));
await wait(1500);
const flood = sb.events.filter((e) => e.t === 'bump').length - flood0;
check(flood >= 8 && flood <= 14, `bump flood is rate-limited (got ${flood} of 40)`);

// ---------- подарки ----------
// Звёзды дарить может только аккаунт старше 3 дней с точками в разные дни (подробно — security.mjs)
const aStars = (await call('/api/market', { token: A.token })).data.stars;
const gift = await call('/api/stars/gift', { method: 'POST', token: A.token, body: { to: B.user.id, amount: 3 } });
check(gift.status === 403 && (await call('/api/market', { token: A.token })).data.stars === aStars, 'gift: a new account cannot gift stars (403), balance unchanged');
for (const amount of [-1, 0, 1.5, 101, 'x']) {
  const r = await call('/api/stars/gift', { method: 'POST', token: A.token, body: { to: B.user.id, amount } });
  check(r.status === 400, `gift: invalid amount ${JSON.stringify(amount)} rejected`);
}
const self = await call('/api/stars/gift', { method: 'POST', token: A.token, body: { to: A.user.id, amount: 1 } });
check(self.status === 400, 'gift to self rejected');


// ---------- подарки ----------
const giftList = (await call('/api/market', { token: A.token })).data?.gifts ?? [];
check(giftList.length >= 45 && giftList.every((g) => g.price > 0 && g.file) && giftList.filter((g) => g.rare && g.limit > 0).length >= 27, `market: ${giftList.length} gifts with prices, collectible ones have a limit`);
const cheapGift = [...giftList].sort((x, y) => x.price - y.price)[0];
const dearGift = [...giftList].sort((x, y) => y.price - x.price)[0];
const aBefore = (await call('/api/market', { token: A.token })).data.stars;
const sent = await call('/api/gifts', { method: 'POST', token: A.token, body: { to: B.user.id, gift: cheapGift.id, comment: 'держи 🎁', anonymous: false } });
check(sent.data?.stars === aBefore - cheapGift.price, 'gift: sender charged the gift price');
check(await waitFor(sb.events, (e) => e.t === 'gift' && e.gift?.gift === cheapGift.id && e.gift?.from?.id === A.user.id && e.gift?.comment === 'держи 🎁'), 'gift: receiver gets it live with comment');
const anon = await call('/api/gifts', { method: 'POST', token: A.token, body: { to: B.user.id, gift: cheapGift.id, anonymous: true } });
check(anon.status === 200, 'anonymous gift sent');
check(await waitFor(sb.events, (e) => e.t === 'gift' && e.gift?.anonymous && e.gift?.from === null), 'anonymous gift hides the sender');
const bGifts = await call(`/api/users/${B.user.id}/gifts`, { token: B.token });
check(bGifts.data?.gifts?.length === 2 && bGifts.data.gifts.some((g) => g.anonymous && g.from === null), 'receiver sees own gifts, anonymous without sender');
const aView = await call(`/api/users/${B.user.id}/gifts`, { token: A.token });
check(aView.data?.gifts?.some((g) => g.anonymous && g.from?.id === A.user.id), 'sender sees own anonymous gift as theirs');
const tooDear = await call('/api/gifts', { method: 'POST', token: A.token, body: { to: B.user.id, gift: dearGift.id } });
check(tooDear.status === 402, 'gift more expensive than balance rejected (402)');
const noGift = await call('/api/gifts', { method: 'POST', token: A.token, body: { to: B.user.id, gift: 'nope' } });
check(noGift.status === 404, 'unknown gift rejected (404)');
const selfGift = await call('/api/gifts', { method: 'POST', token: A.token, body: { to: A.user.id, gift: cheapGift.id } });
check(selfGift.status === 400, 'gift to self rejected (400)');
const longComment = await call('/api/gifts', { method: 'POST', token: B.token, body: { to: A.user.id, gift: cheapGift.id, comment: 'x'.repeat(500) } });
check(longComment.status === 402 || longComment.data?.gift?.comment?.length === 120, 'gift comment trimmed to 120');

// Номер подарка, тираж и цена
check(sent.data?.gift?.serial >= 1 && sent.data.gift.price === cheapGift.price, 'gift: serial and price in view');
check(anon.data?.gift?.serial === sent.data.gift.serial + 1 && anon.data.gift.supply >= anon.data.gift.serial, 'gift: serial grows per gift type');

// ---------- публикации ----------
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC';
const post1 = await call('/api/posts', { method: 'POST', token: A.token, body: { image: PNG, caption: 'привет'.repeat(80) } });
check(post1.status === 200 && post1.data?.post?.caption?.length === 200, 'post: published, caption trimmed');
check(await waitFor(sb.events, (e) => e.t === 'posts' && e.userId === A.user.id), 'post: friend notified live');
const badPost = await call('/api/posts', { method: 'POST', token: A.token, body: { image: 'data:text/plain;base64,aGk=' } });
check(badPost.status === 400, 'post: non-image rejected');
const friendPosts = await call(`/api/users/${A.user.id}/posts`, { token: B.token });
check(friendPosts.data?.posts?.length === 1, 'post: friend sees publications');
const img = await fetch(BASE + post1.data.post.image);
check(img.status === 200, 'post: image is served');
const foreignDel = await call(`/api/posts/${post1.data.post.id}`, { method: 'DELETE', token: B.token });
check(foreignDel.status === 404, 'post: only the author can delete');
const ownDel = await call(`/api/posts/${post1.data.post.id}`, { method: 'DELETE', token: A.token });
check(ownDel.status === 200, 'post: author deletes');
check((await fetch(BASE + post1.data.post.image)).status === 404, 'post: image file removed');
await call('/api/posts', { method: 'POST', token: A.token, body: { image: PNG, caption: 'ещё' } });

// ---------- места ----------
const putHome = await call('/api/places/home', { method: 'PUT', token: B.token, body: { lat: 55.75, lng: 37.61 } });
check(putHome.data?.place?.kind === 'home', 'place: set home');
check(await waitFor(sa.events, (e) => e.t === 'places' && e.userId === B.user.id), 'friend notified about places change');
const placesA = await call('/api/places', { token: A.token });
check(placesA.data?.places?.some((p) => p.userId === B.user.id && p.kind === 'home' && p.lat === 55.75), 'friend sees my home');
const badKind = await call('/api/places/castle', { method: 'PUT', token: B.token, body: { lat: 1, lng: 1 } });
check(badKind.status === 400, 'unknown place kind rejected (400)');
const badCoord = await call('/api/places/work', { method: 'PUT', token: B.token, body: { lat: 200, lng: 1 } });
check(badCoord.status === 400, 'bad coordinates rejected (400)');
await call('/api/places/home', { method: 'PUT', token: B.token, body: { lat: 55.76, lng: 37.62 } });
const moved = (await call('/api/places', { token: B.token })).data.places.filter((p) => p.userId === B.user.id && p.kind === 'home');
check(moved.length === 1 && moved[0].lat === 55.76, 'setting home again moves it');
await call('/api/places/home', { method: 'DELETE', token: B.token });
const gone2 = (await call('/api/places', { token: A.token })).data.places.filter((p) => p.userId === B.user.id);
check(gone2.length === 0, 'place removed');
await call('/api/places/gym', { method: 'PUT', token: B.token, body: { lat: 55.7, lng: 37.6 } });

// ---------- профиль: тема ----------
// ---------- хвосты ----------
const paidTail = tails.filter((t) => t.price > 0).sort((x, y) => x.price - y.price)[0];
const freeTail = tails.find((t) => t.price === 0);
const unownedEquip = await call('/api/me', { method: 'PATCH', token: A.token, body: { tail: paidTail.id } });
check(unownedEquip.status === 403, 'equip unbought tail rejected (403)');
const badEquip = await call('/api/me', { method: 'PATCH', token: A.token, body: { tail: 'fire' } });
check(badEquip.status === 400, 'equip a sticker as tail rejected (400)');
const equipFree = await call('/api/me', { method: 'PATCH', token: A.token, body: { tail: freeTail.id } });
check(equipFree.data?.user?.tail === freeTail.id, 'equip free tail');
check(await waitFor(sb.events, (e) => e.t === 'friend:update' && e.friend.tail === freeTail.id), 'friend sees equipped tail');
await call('/api/stars/gift', { method: 'POST', token: B.token, body: { to: A.user.id, amount: Math.min(paidTail.price, 1) } });
const before2 = (await call('/api/market', { token: A.token })).data.stars;
const buyTail = await call(`/api/market/${paidTail.id}/buy`, { method: 'POST', token: A.token, body: {} });
check(before2 < paidTail.price ? buyTail.status === 402 : buyTail.data?.owned?.includes(paidTail.id), 'buy tail with stars');
const unequip = await call('/api/me', { method: 'PATCH', token: A.token, body: { tail: null } });
check(unequip.data?.user?.tail === null, 'unequip tail');

const theme = ['#ff0000', '#00ff00', '#0000ff'];
const th = await call('/api/me', { method: 'PATCH', token: A.token, body: { theme } });
check(JSON.stringify(th.data?.user?.theme) === JSON.stringify(theme), 'theme saved');
check(await waitFor(sb.events, (e) => e.t === 'friend:update' && JSON.stringify(e.friend.theme) === JSON.stringify(theme)), 'friend sees theme');
const badTheme = await call('/api/me', { method: 'PATCH', token: A.token, body: { theme: ['red'] } });
check(badTheme.status === 400, 'invalid theme rejected');

sb.ws.close();
check(await waitFor(sa.events, (e) => e.t === 'presence' && e.online === false), 'offline presence');

await call('/api/me', { method: 'PATCH', token: B.token, body: { ghost: true, avatar: png, bio: 'на районе' } });
check(await waitFor(sa.events, (e) => e.t === 'friend:update' && e.friend.location === null && e.friend.ghost && e.friend.avatar?.startsWith('/media/')), 'ghost mode hides location');
const ghostView = (await call('/api/friends', { token: A.token })).data.friends.find((f) => f.id === B.user.id);
check(ghostView && ghostView.location === null && ghostView.online === false && ghostView.lastSeen === 0, 'ghost: no location, online or last seen in friend list');
check(!(await call('/api/places', { token: A.token })).data.places.some((p) => p.userId === B.user.id), 'ghost: places hidden from friends');
check((await call('/api/places', { token: B.token })).data.places.some((p) => p.userId === B.user.id && p.kind === 'gym'), 'ghost: own places still visible to self');
const sb2 = await socket(B.token);
await wait(1500);
check(!sa.events.some((e) => e.t === 'presence' && e.userId === B.user.id && e.online === true), 'ghost: coming online is not announced');
sb2.ws.close();
await wait(800);

await call(`/api/friends/${B.user.id}`, { method: 'DELETE', token: A.token });
const after = await call(`/api/chats/${B.user.id}/messages`, { token: A.token });
check(after.status === 403, 'removed friend cannot read chat');
const notFriend = await call('/api/stars/gift', { method: 'POST', token: A.token, body: { to: B.user.id, amount: 1 } });
check(notFriend.status === 403, 'gift to non-friend rejected (403)');
const giftNotFriend = await call('/api/gifts', { method: 'POST', token: A.token, body: { to: B.user.id, gift: cheapGift.id } });
check(giftNotFriend.status === 403, 'present to non-friend rejected (403)');
const strangerPosts = await call(`/api/users/${B.user.id}/posts`, { token: A.token });
check(strangerPosts.status === 403, 'non-friend cannot see publications (403)');
const strangerPlaces = (await call('/api/places', { token: A.token })).data.places.filter((p) => p.userId === B.user.id);
check(strangerPlaces.length === 0, 'non-friend places hidden');
const strangerGifts = await call(`/api/users/${B.user.id}/gifts`, { token: A.token });
check(strangerGifts.status === 403, 'non-friend cannot see gifts (403)');

// Повторная дружба той же пары бонус не даёт
await call(`/api/friends/${B.user.id}/request`, { method: 'POST', token: A.token });
await call(`/api/friends/${A.user.id}/accept`, { method: 'POST', token: B.token });
await waitFor(sa.events, (e) => e.t === 'friend:accepted' && sa.events.filter((x) => x.t === 'friend:accepted').length >= 2);
await wait(1000);
check(starEvents(sa.events, 'friend').length === 1, 'friend bonus only once per pair');

// Удаление аккаунтов (заодно чистим за собой тестовых пользователей)
const wrongDel = await call('/api/me', { method: 'DELETE', token: A.token, body: { password: 'nope' } });
check(wrongDel.status === 403, 'delete account: wrong password rejected');
const delB = await call('/api/me', { method: 'DELETE', token: B.token, body: { password: 'test1234' } });
const delA = await call('/api/me', { method: 'DELETE', token: A.token, body: { password: 'test1234' } });
check(delA.data?.ok && delB.data?.ok, 'delete both accounts');
check(await waitFor(sa.events, (e) => e.t === 'account:deleted'), 'deleted account gets realtime logout');
const gone = await call('/api/auth/login', { method: 'POST', body: { username: `pc_${sfx}`, password: 'test1234' } });
check(gone.status === 401, 'deleted account cannot log in');
const media2 = await fetch(BASE + photo.data.message.body);
check(media2.status === 404, 'media of deleted chat removed');

sa.ws.close();
console.log(`\n${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
