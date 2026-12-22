import { Geolocation } from '@capacitor/geolocation';
import { isElectron, isNative } from './config';
import { useStore } from './store';
import {
  bgLocationAvailable, bgLocationEnabled, lastLocationIsMock, nativeBattery, setScreenMap, startBgLocation, stopBgLocation
} from './bgLocation';
import type { Location } from './types';

const MANUAL_KEY = 'glow:manual-location';

type Listener = (loc: Location) => void;

let battery: { level: number | null; charging: boolean } = { level: null, charging: false };
let batteryOff: (() => void) | null = null;
let watchId: string | number | null = null;
let watchKind: 'browser' | 'capacitor' | null = null;
let ipTimer: number | null = null;
let winTimer: number | null = null;
let winFirstTimer: number | null = null;
let nativeBatteryTimer: number | null = null;
let gotGps = false;
let current: Listener | null = null;

// ---------- адаптивный опрос (экран открыт) ----------
// Не карта -> редко и без GPS; карта и стоим -> 20 с/10 м; карта и реально едем -> 3–4 с с точным GPS.
let mapScreen = false;
let screenMode: 'other' | 'still' | 'moving' = 'other';
let mapWarmupUntil = 0;
let webHighAccuracy = false;
let lastWebEmitAt = 0;
let lastWebFix: Fix | null = null;
let lastRawFix: Fix | null = null;

const isLowBattery = () => battery.level !== null && battery.level < 20 && !battery.charging;

// ---------- заряд ----------

async function initBattery() {
  if (batteryOff) return;
  try {
    const nav = navigator as Navigator & { getBattery?: () => Promise<any> };
    if (!nav.getBattery) return;
    const b = await nav.getBattery();
    const update = () => {
      // ПК без батареи отвечает «100%, заряжается, зарядится за 0 секунд» — такой заряд друзьям не показываем
      const noBattery = !isNative && b.charging && b.level === 1 && b.chargingTime === 0 && b.dischargingTime === Infinity;
      const next = { level: noBattery ? null : Math.round(b.level * 100), charging: !noBattery && !!b.charging };
      const changed = next.level !== battery.level || next.charging !== battery.charging;
      const lowBefore = isLowBattery();
      battery = next;
      if (lowBefore !== isLowBattery()) syncAdaptiveWatch();
      // Заряд едет «прицепом» к точке: сдвинуться не успели — отправляем прежнюю точку с новым процентом
      const loc = useStore.getState().myLocation;
      if (changed && loc && current && useStore.getState().locationSource !== 'ip') {
        emitRaw({ ...loc, battery: battery.level, charging: battery.charging, at: Date.now() }, useStore.getState().locationSource ?? 'gps');
      }
    };
    update();
    b.addEventListener('levelchange', update);
    b.addEventListener('chargingchange', update);
    batteryOff = () => {
      b.removeEventListener('levelchange', update);
      b.removeEventListener('chargingchange', update);
    };
  } catch {
    /* API батареи недоступно */
  }
}

// ---------- сглаживание GPS ----------

const R = 6371e3;
const rad = Math.PI / 180;

function meters(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const x = (b.lng - a.lng) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.sqrt(x * x + y * y) * R;
}

function bearing(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const y = Math.sin((b.lng - a.lng) * rad) * Math.cos(b.lat * rad);
  const x = Math.cos(a.lat * rad) * Math.sin(b.lat * rad) - Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lng - a.lng) * rad);
  return (Math.atan2(y, x) / rad + 360) % 360;
}

interface Fix {
  lat: number;
  lng: number;
  accuracy: number;
  speed: number | null;
  heading: number | null;
  time: number;
  /** Android: заряд и зарядка из BatteryManager вместе с точкой */
  battery?: number | null;
  charging?: boolean;
  /** Android: акселерометр/датчик шагов видит движение (false — телефон неподвижен, undefined — датчика нет) */
  motion?: boolean;
}

/**
 * Фильтр Калмана по широте и долготе: каждая точка подтягивает позицию тем сильнее, чем она точнее.
 * Плюс отсев выбросов: точка, до которой пришлось бы «долететь» быстрее 270 км/ч, — ошибка GPS.
 */
class Smoother {
  private lat = 0;
  private lng = 0;
  private variance = -1;
  private time = 0;
  private rejected = 0;
  private prev: { lat: number; lng: number; time: number } | null = null;
  private speed = 0;
  private heading = 0;

  reset() {
    this.variance = -1;
    this.prev = null;
    this.rejected = 0;
    this.speed = 0;
  }

  push(f: Fix): { lat: number; lng: number; accuracy: number; speed: number; heading: number } | null {
    const acc = Math.max(3, f.accuracy || 50);
    if (this.variance >= 0) {
      const dt = Math.max(0, (f.time - this.time) / 1000);
      const jump = meters({ lat: this.lat, lng: this.lng }, f);
      // Слишком неточная точка, когда есть свежая хорошая, — пропускаем (это вышки, а не спутники)
      if (acc > 150 && Math.sqrt(this.variance) < 60 && dt < 30) return null;
      // Скачок, невозможный физически: несколько таких подряд — значит, мы и правда в другом месте
      if (dt > 0 && jump > acc && jump / dt > 75 && this.rejected < 3) {
        this.rejected++;
        return null;
      }
      if (this.rejected >= 3) this.variance = -1;
      this.rejected = 0;
      if (this.variance >= 0) {
        // Чем быстрее едем, тем сильнее доверяем новой точке. Акселерометр говорит «лежим» — почти не верим сдвигу:
        // дрожание GPS в помещении не должно двигать метку
        const still = f.motion === false && (f.speed ?? 0) < 1;
        const q = still ? 0.5 : Math.max(3, f.speed ?? this.speed);
        this.variance += dt * q * q;
        const k = this.variance / (this.variance + acc * acc);
        this.lat += k * (f.lat - this.lat);
        this.lng += k * (f.lng - this.lng);
        this.variance = (1 - k) * this.variance;
      }
    }
    if (this.variance < 0) {
      this.lat = f.lat;
      this.lng = f.lng;
      this.variance = acc * acc;
    }
    this.time = f.time;

    // Скорость: доплеровская от GPS точнее всего; если её нет — по пройденному пути за последние секунды
    const here = { lat: this.lat, lng: this.lng, time: f.time };
    if (f.speed != null && Number.isFinite(f.speed) && f.speed >= 0) this.speed = f.speed;
    else if (this.prev && f.time - this.prev.time >= 2000) {
      const d = meters(this.prev, here);
      const v = d < acc / 2 ? 0 : d / ((f.time - this.prev.time) / 1000);
      this.speed = this.speed * 0.4 + v * 0.6;
    }
    if (f.heading != null && Number.isFinite(f.heading) && this.speed > 1) this.heading = f.heading;
    else if (this.prev && this.speed > 1 && meters(this.prev, here) > 5) this.heading = bearing(this.prev, here);
    if (!this.prev || f.time - this.prev.time >= 2000) this.prev = here;
    return { lat: this.lat, lng: this.lng, accuracy: Math.round(Math.sqrt(this.variance)), speed: this.speed < 0.6 ? 0 : this.speed, heading: this.heading };
  }
}

const smoother = new Smoother();

// ---------- адаптивный опрос: карта / другие вкладки / движение / заряд ----------

/** Скорость из точки; если GPS её не дал — по сдвигу между сырыми точками */
function rawSpeed(f: Fix): number | null {
  if (f.speed != null && Number.isFinite(f.speed)) return f.speed;
  const prev = lastRawFix;
  if (prev) {
    const dt = (f.time - prev.time) / 1000;
    if (dt >= 1.5) return meters(prev, f) / dt;
  }
  return null;
}

function updateScreenMode(speed: number | null) {
  if (!mapScreen) {
    screenMode = 'other';
    return;
  }
  if (speed == null) return;
  // 1,2 м/с — уже реальное движение (быстрая ходьба/велосипед/машина); ниже 1,0 — стоим
  if (speed >= 1.2) screenMode = 'moving';
  else if (speed < 1.0) screenMode = 'still';
}

/** Как часто можно отдавать точку в приложение при открытом экране */
function screenInterval() {
  if (isLowBattery()) return 60_000;
  if (!mapScreen) return 45_000;
  if (Date.now() < mapWarmupUntil) return 3_000;
  return screenMode === 'moving' ? 3_200 : 20_000;
}

/** Минимальный сдвиг, чтобы не слать «дрожание» GPS на месте */
function screenMinDistance() {
  if (!mapScreen || screenMode === 'moving' || isLowBattery()) return 0;
  return 10;
}

function onWebFix(f: Fix) {
  const now = Date.now();
  const speed = rawSpeed(f);
  lastRawFix = f;
  updateScreenMode(speed);
  const interval = screenInterval();
  if (lastWebEmitAt && now - lastWebEmitAt < interval) {
    const minDistance = screenMinDistance();
    if (!lastWebFix || minDistance <= 0 || meters(lastWebFix, f) < minDistance) return;
  }
  lastWebEmitAt = now;
  lastWebFix = f;
  onFix(f);
}

function webHighAccuracyNeeded() {
  return mapScreen && !isLowBattery();
}

function stopAdaptiveWatch() {
  const id = watchId;
  const kind = watchKind;
  watchId = null;
  watchKind = null;
  if (id === null) return;
  if (kind === 'capacitor') void Geolocation.clearWatch({ id: String(id) }).catch(() => undefined);
  else if (kind === 'browser') navigator.geolocation.clearWatch(id as number);
}

function startAdaptiveWatch() {
  stopAdaptiveWatch();
  const high = webHighAccuracyNeeded();
  webHighAccuracy = high;
  const opts = {
    enableHighAccuracy: high,
    timeout: high ? 20_000 : 60_000,
    maximumAge: high ? 0 : 45_000
  };
  if (isNative) {
    // Запасной путь: фоновая служба недоступна (старый Android/нет разрешения)
    watchKind = 'capacitor';
    void Geolocation.watchPosition(
      { ...opts, minimumUpdateInterval: high ? 3_000 : 45_000 },
      (pos) => {
        if (pos) void nativeFix(fromCoords(pos.coords as any, pos.timestamp));
      }
    )
      .then((id) => {
        if (watchKind === 'capacitor') watchId = id;
        else void Geolocation.clearWatch({ id }).catch(() => undefined);
      })
      .catch(() => {
        watchKind = null;
        void ipLocation();
      });
  } else if (!isElectron && 'geolocation' in navigator) {
    watchKind = 'browser';
    watchId = navigator.geolocation.watchPosition(
      (pos) => onWebFix(fromCoords(pos.coords, pos.timestamp)),
      () => void ipLocation(),
      opts
    );
  }
}

/** Перезапуск слежения нужен только при смене «точный/экономный»; частоту режем в onWebFix */
function syncAdaptiveWatch() {
  if (!watchKind) return;
  if (webHighAccuracy === webHighAccuracyNeeded()) return;
  lastWebEmitAt = 0;
  startAdaptiveWatch();
}

/** Открыта ли карта (вкладка «Карта», на ПК карта видна и рядом со страницей) */
export function setMapScreen(open: boolean) {
  if (mapScreen !== open) {
    mapScreen = open;
    if (open) {
      mapWarmupUntil = Date.now() + 12_000;
      lastWebEmitAt = 0;
      screenMode = 'still';
    } else {
      screenMode = 'other';
    }
  }
  // Android-служба сама выбирает интервал; веб/ПК — перезапускаем watch с нужной точностью
  if (bgLocationAvailable) void setScreenMap(open);
  syncAdaptiveWatch();
}

// ---------- отправка ----------

function emitRaw(loc: Location, source: 'gps' | 'ip' | 'manual') {
  useStore.setState({ myLocation: loc, locationSource: source });
  current?.(loc);
}

function emit(raw: Omit<Location, 'battery' | 'charging' | 'at'>, source: 'gps' | 'ip' | 'manual') {
  emitRaw({ ...raw, battery: battery.level, charging: battery.charging, at: Date.now() }, source);
}

function loadManual(): { lat: number; lng: number } | null {
  try {
    const raw = localStorage.getItem(MANUAL_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** На ПК без GPS можно поставить себя на карту вручную */
export function setManualLocation(lat: number, lng: number, listener: Listener) {
  try {
    localStorage.setItem(MANUAL_KEY, JSON.stringify({ lat, lng }));
  } catch {
    /* хранилище недоступно */
  }
  current ??= listener;
  emit({ lat, lng, accuracy: 30, speed: 0, heading: 0 }, 'manual');
}

export function clearManualLocation() {
  try {
    localStorage.removeItem(MANUAL_KEY);
  } catch {
    /* хранилище недоступно */
  }
}

let ipAsked = false;

async function ipLocation() {
  // Один раз за запуск: браузер может сыпать ошибками GPS каждые 15 секунд
  if (gotGps || ipAsked || loadManual()) return;
  ipAsked = true;
  const sources = [
    async () => {
      const r = await fetch('https://get.geojs.io/v1/ip/geo.json');
      const d = await r.json();
      return { lat: Number(d.latitude), lng: Number(d.longitude) };
    },
    async () => {
      const r = await fetch('https://ipwho.is/');
      const d = await r.json();
      return { lat: Number(d.latitude), lng: Number(d.longitude) };
    }
  ];
  for (const src of sources) {
    try {
      const p = await src();
      if (Number.isFinite(p.lat) && Number.isFinite(p.lng) && !gotGps && !loadManual()) {
        emit({ ...p, accuracy: 5000, speed: 0, heading: 0 }, 'ip');
        return;
      }
    } catch {
      /* пробуем следующий источник */
    }
  }
}

/** Точка от GPS (браузер, Capacitor или фоновая служба Android) */
export function onFix(f: Fix) {
  if (!Number.isFinite(f.lat) || !Number.isFinite(f.lng)) return;
  gotGps = true;
  if (loadManual()) return; // ручная точка важнее (если пользователь её поставил)
  // Android отдаёт заряд вместе с каждой точкой (BatteryManager): друзья видят актуальный % и молнию
  if (f.battery != null && Number.isFinite(f.battery) && f.battery >= 0) {
    battery = { level: Math.round(f.battery), charging: !!f.charging };
  }
  // Первая точная точка на карте — дальше можно опрашивать реже
  if (mapScreen && f.accuracy <= 50) mapWarmupUntil = 0;
  const s = smoother.push(f);
  if (s) emit(f.motion === undefined ? s : { ...s, motion: f.motion }, 'gps');
}

// Android без фоновой службы: точки от Capacitor не говорят, подставные ли они, — раз в 15 секунд спрашиваем
// систему про последнюю точку. Подставной GPS («фейковое местоположение») не отправляем друзьям
let mockCheckedAt = 0;
let mockActive = false;
async function nativeFix(f: Fix) {
  if (bgLocationAvailable && Date.now() - mockCheckedAt > 15000) {
    mockCheckedAt = Date.now();
    mockActive = await lastLocationIsMock();
  }
  if (!mockActive) onFix(f);
}

function fromCoords(c: GeolocationCoordinates | { latitude: number; longitude: number; accuracy: number; speed: number | null; heading: number | null }, time = Date.now()): Fix {
  return { lat: c.latitude, lng: c.longitude, accuracy: c.accuracy ?? 50, speed: c.speed ?? null, heading: c.heading ?? null, time };
}

/** Android: заряд из BatteryManager, даже если точка давно не приходила */
async function syncNativeBattery() {
  const b = await nativeBattery();
  if (!b) return;
  const changed = b.level !== battery.level || b.charging !== battery.charging;
  const lowBefore = isLowBattery();
  battery = { level: b.level, charging: b.charging };
  if (lowBefore !== isLowBattery()) syncAdaptiveWatch();
  const loc = useStore.getState().myLocation;
  if (changed && loc && current && useStore.getState().locationSource !== 'ip') {
    emitRaw({ ...loc, battery: battery.level, charging: battery.charging, at: Date.now() }, useStore.getState().locationSource ?? 'gps');
  }
}

export async function startLocation(listener: Listener) {
  stopLocation();
  current = listener;
  smoother.reset();
  ipAsked = false;
  await initBattery();

  const manual = loadManual();
  if (manual) emit({ ...manual, accuracy: 30, speed: 0, heading: 0 }, 'manual');

  if (isNative) {
    try {
      const perm = await Geolocation.checkPermissions();
      if (perm.location !== 'granted') await Geolocation.requestPermissions();
      // Android: одна служба и для экрана, и для фона (экономнее, чем два источника сразу)
      if (bgLocationAvailable && bgLocationEnabled() && (await startBgLocation(onFix))) {
        // Точки придут из службы. Сообщаем, открыта ли карта: от этого зависит 45 с / 20 с / 3–4 с
        await setScreenMap(mapScreen);
        void syncNativeBattery();
        if (nativeBatteryTimer) window.clearInterval(nativeBatteryTimer);
        // В фоне опрос не нужен: заряд на сервер везёт сама служба (batteryReceiver), а таймер лишний раз будил бы WebView
        nativeBatteryTimer = window.setInterval(() => document.visibilityState === 'visible' && void syncNativeBattery(), 20_000);
      } else {
        startAdaptiveWatch();
      }
    } catch {
      void ipLocation();
    }
  } else if (!isElectron && 'geolocation' in navigator) {
    // В Electron у Chromium нет ключа Google — там точка от Windows (ниже) или по IP
    startAdaptiveWatch();
  }

  // ПК: точка от Windows (по Wi-Fi) — сразу и раз в 5 минут; она точнее, чем по IP
  if (isElectron) {
    // Запрос к Windows запускает PowerShell — это заметная нагрузка на процессор и диск. Прямо на старте окно, карта и сеть
    // важнее, поэтому спрашиваем чуть позже (примерная точка по IP уже нарисует город)
    winFirstTimer = window.setTimeout(() => void windowsLocation(), 4000);
    winTimer = window.setInterval(() => document.visibilityState === 'visible' && void windowsLocation(), 5 * 60 * 1000);
  }

  // Если GPS молчит — через 8 секунд берём примерную точку по IP (на ПК сразу, пока Windows думает)
  ipTimer = window.setTimeout(() => void ipLocation(), isElectron ? 0 : 8000);
}

async function windowsLocation() {
  const desk = (window as unknown as { glowDesktop?: { winLocation?: () => Promise<{ lat: number; lng: number; accuracy: number } | null> } }).glowDesktop;
  try {
    const p = await desk?.winLocation?.();
    // Без Wi-Fi Windows знает место лишь «с точностью до области» — такая точка не лучше IP
    if (p && p.accuracy <= 3000 && current) onFix({ lat: p.lat, lng: p.lng, accuracy: p.accuracy, speed: null, heading: null, time: Date.now() });
  } catch {
    /* служба геолокации Windows выключена */
  }
}

export function stopLocation() {
  if (ipTimer) window.clearTimeout(ipTimer);
  ipTimer = null;
  if (winTimer) window.clearInterval(winTimer);
  winTimer = null;
  if (winFirstTimer) window.clearTimeout(winFirstTimer);
  winFirstTimer = null;
  if (nativeBatteryTimer) window.clearInterval(nativeBatteryTimer);
  nativeBatteryTimer = null;
  stopAdaptiveWatch();
  void stopBgLocation();
  current = null;
}

/** Спросить доступ к геолокации заранее (шаг онбординга). На ПК без GPS просто идём дальше */
export async function askLocationPermission(): Promise<boolean> {
  try {
    if (isNative) {
      const perm = await Geolocation.checkPermissions();
      if (perm.location === 'granted') return true;
      return (await Geolocation.requestPermissions()).location === 'granted';
    }
    if (isElectron || !('geolocation' in navigator)) return true;
    return await new Promise<boolean>((resolve) =>
      navigator.geolocation.getCurrentPosition(
        () => resolve(true),
        (err) => resolve(err.code !== err.PERMISSION_DENIED),
        { timeout: 15000, maximumAge: 60000 }
      )
    );
  } catch {
    return false;
  }
}
