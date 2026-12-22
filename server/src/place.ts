// Название места и погода для заголовка карты: что за город (регион, страна) в центре экрана.
// Ходим в Nominatim (OpenStreetMap) и Open-Meteo через сервер: так ответы кэшируются для всех,
// а Nominatim получает не больше запроса в секунду с нормальным User-Agent, как просят его правила.

export interface PlaceInfo {
  name: string | null;
  temp: number | null;
  code: number | null;
}

type Level = 'city' | 'region' | 'country';

const UA = 'Glow/3.17 (+https://github.com/absolutso2new-collab/glow)';
const NAME_TTL = 7 * 24 * 3600 * 1000;
const WEATHER_TTL = 15 * 60 * 1000;
const MAX_CACHE = 5000;

const names = new Map<string, { name: string | null; at: number }>();
const inflight = new Map<string, Promise<string | null>>();
const weather = new Map<string, { temp: number | null; code: number | null; at: number }>();

// Бесплатный Open-Meteo — до 10 000 запросов в сутки на всех; держим запас
const WEATHER_PER_DAY = Number(process.env.WEATHER_PER_DAY || 8000);
let weatherDay = '';
let weatherUsed = 0;
function weatherBudget() {
  const day = new Date().toISOString().slice(0, 10);
  if (day !== weatherDay) {
    weatherDay = day;
    weatherUsed = 0;
  }
  if (weatherUsed >= WEATHER_PER_DAY) return false;
  weatherUsed++;
  return true;
}

function remember<V>(map: Map<string, V>, key: string, value: V) {
  // Самая старая запись уходит первой: Map хранит порядок вставки
  if (map.size >= MAX_CACHE) map.delete(map.keys().next().value as string);
  map.set(key, value);
}

export function levelFor(zoom: number): Level {
  if (zoom >= 8.5) return 'city';
  if (zoom >= 4.5) return 'region';
  return 'country';
}

// Шаг сетки кэша: для города ~2 км, для региона и страны крупнее
const STEP: Record<Level, number> = { city: 0.02, region: 0.5, country: 3 };
// На 10-м уровне Nominatim иногда отвечает «городской округ Волжск», на 12-м — просто «Волжск»
const NOMINATIM_ZOOM: Record<Level, number> = { city: 12, region: 5, country: 3 };
// Бюрократические слова: «городской округ Волжск» и «Октябрьское сельское поселение» → «Волжск», «Октябрьское»
const ADMIN_HEAD = /^(городской округ|муниципальный округ|муниципальный район|городское поселение|сельское поселение|сельсовет|район)\s+/i;
const ADMIN_TAIL = /\s+(городской округ|муниципальный округ|муниципальный район|городское поселение|сельское поселение|сельсовет|район)$/i;
const ADMIN_ONLY = /^(городской округ|муниципальный округ|муниципальный район|городское поселение|сельское поселение|сельсовет|район)$/i;

/** Короткое название места без административных слов; null, если после чистки ничего не осталось */
export function shortName(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const name = raw.replace(ADMIN_HEAD, '').replace(ADMIN_TAIL, '').trim();
  return name && !ADMIN_ONLY.test(name) ? name : null;
}

let nextSlot = 0;
async function nominatimSlot() {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  // Очередь слишком длинная — лучше ничего не показать, чем отвечать через полминуты.
  // Место в очереди занимаем, только если встали в неё: отказы не должны отодвигать её всё дальше
  if (wait > 8000) return false;
  nextSlot = Math.max(now, nextSlot) + 1100;
  if (wait) await new Promise((r) => setTimeout(r, wait));
  return true;
}

async function fetchName(lat: number, lng: number, level: Level): Promise<string | null> {
  // Не дождались очереди — это не «места нет»: ошибку не кэшируем, спросим в следующий раз
  if (!(await nominatimSlot())) throw new Error('Nominatim: очередь занята');
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=${NOMINATIM_ZOOM[level]}&accept-language=ru`;
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  const d = (await res.json()) as { address?: Record<string, string>; name?: string };
  const a = d.address ?? {};
  if (level === 'country') return a.country ?? null;
  if (level === 'region') return a.state ?? a.region ?? a.province ?? a.country ?? null;
  // Сначала настоящие населённые пункты, и только потом укрупнённые единицы вроде муниципалитета или района
  for (const c of [a.city, a.town, a.village, a.hamlet, a.municipality, a.county, a.state, d.name]) {
    const name = shortName(c);
    if (name) return name;
  }
  return null;
}

async function fetchWeather(lat: number, lng: number) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,weather_code`;
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
  const d = (await res.json()) as { current?: { temperature_2m?: number; weather_code?: number } };
  return {
    temp: typeof d.current?.temperature_2m === 'number' ? Math.round(d.current.temperature_2m) : null,
    code: typeof d.current?.weather_code === 'number' ? d.current.weather_code : null
  };
}

const snap = (v: number, step: number) => Math.round(v / step) * step;

/** canFetch — можно ли этому человеку сейчас сходить во внешние сервисы (если в кэше нет); нет — отдаём что есть */
export async function placeAt(lat: number, lng: number, zoom: number, canFetch: () => boolean = () => true): Promise<PlaceInfo> {
  const level = levelFor(zoom);
  const step = STEP[level];
  const sLat = snap(lat, step);
  const sLng = snap(lng, step);
  const nameKey = `${level}:${sLat.toFixed(2)},${sLng.toFixed(2)}`;
  const wKey = `${snap(lat, 0.1).toFixed(1)},${snap(lng, 0.1).toFixed(1)}`;
  const now = Date.now();

  let name = names.get(nameKey);
  let budget: boolean | null = null;
  const allowed = () => (budget ??= canFetch());
  if ((!name || now - name.at > NAME_TTL) && (inflight.has(nameKey) || allowed())) {
    // Один и тот же квадрат могут спросить сразу несколько человек — в Nominatim идём один раз
    let job = inflight.get(nameKey);
    if (!job) {
      job = fetchName(sLat, sLng, level).finally(() => inflight.delete(nameKey));
      inflight.set(nameKey, job);
    }
    try {
      name = { name: await job, at: now };
      remember(names, nameKey, name);
    } catch (err) {
      console.warn('place:', (err as Error).message);
      name = name ?? { name: null, at: 0 };
    }
  }

  // Погода нужна только на уровне города: у страны целиком температуры нет
  let w: { temp: number | null; code: number | null } = { temp: null, code: null };
  if (level === 'city') {
    const cached = weather.get(wKey);
    if (cached && now - cached.at < WEATHER_TTL) w = cached;
    else if (cached && !allowed()) w = cached;
    else if (allowed() && weatherBudget()) {
      try {
        w = await fetchWeather(snap(lat, 0.1), snap(lng, 0.1));
        remember(weather, wKey, { ...w, at: now });
      } catch (err) {
        console.warn('weather:', (err as Error).message);
        if (cached) w = cached;
      }
    }
  }
  return { name: name?.name ?? null, temp: w.temp, code: w.code };
}
