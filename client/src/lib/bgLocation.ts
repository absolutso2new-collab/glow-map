// Android: геопозиция через свою службу (LocationService). Пока приложение на экране, точки приходят сюда;
// в фоне служба сама шлёт их на сервер — экономно, по режимам (стоим / едем / друг смотрит / мало заряда).
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { getServer } from './config';
import { loadToken } from './api';

interface Fix {
  lat: number;
  lng: number;
  accuracy: number;
  speed: number | null;
  heading: number | null;
  time: number;
  battery?: number | null;
  charging?: boolean;
  motion?: boolean;
}

interface GlowLocationPlugin {
  start(o: { server: string; token: string }): Promise<{ ok: boolean }>;
  stop(): Promise<void>;
  requestAlways(): Promise<{ ok: boolean }>;
  status(): Promise<{ ok: boolean; always: boolean }>;
  lastMock(): Promise<{ mock: boolean }>;
  /** Открыта ли сама вкладка карты: от этого зависит частота опроса GPS, пока приложение на экране */
  setScreen(o: { map: boolean }): Promise<void>;
  /** Друг смотрит карту: разбудить службу и дать ей аренду точного GPS на watchLeaseSec секунд */
  locate(o: { watchLeaseSec?: number }): Promise<{ ok: boolean }>;
  /** Мгновенный заряд из BatteryManager (на Android нет Battery Status API) */
  battery(): Promise<{ level: number; charging: boolean }>;
  addListener(
    event: 'location',
    cb: (f: { lat: number; lng: number; accuracy: number; speed?: number; heading?: number; time: number; battery?: number; charging?: boolean; motion?: boolean }) => void
  ): Promise<PluginListenerHandle>;
}

const GlowLocation = registerPlugin<GlowLocationPlugin>('GlowLocation');
export const bgLocationAvailable = Capacitor.getPlatform() === 'android';

const KEY = 'glow:bg-location';

/** Работа в фоне включена (по умолчанию да) */
export function bgLocationEnabled() {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

let handle: PluginListenerHandle | null = null;

export async function startBgLocation(onFix: (f: Fix) => void): Promise<boolean> {
  if (!bgLocationAvailable) return false;
  const token = loadToken();
  if (!token) return false;
  try {
    await handle?.remove();
    handle = await GlowLocation.addListener('location', (f) =>
      onFix({
        lat: f.lat,
        lng: f.lng,
        accuracy: f.accuracy,
        speed: f.speed ?? null,
        heading: f.heading ?? null,
        time: f.time,
        battery: f.battery ?? null,
        charging: f.charging,
        motion: f.motion
      })
    );
    const r = await GlowLocation.start({ server: getServer(), token });
    if (!r.ok) {
      await handle.remove();
      handle = null;
    }
    return r.ok;
  } catch {
    return false;
  }
}

/** Только перестать слушать точки (служба продолжает работать в фоне) */
export async function stopBgLocation() {
  const h = handle;
  handle = null;
  await h?.remove().catch(() => undefined);
}

/** Выход из аккаунта или фон выключен: служба останавливается совсем */
export async function shutdownBgLocation() {
  await stopBgLocation();
  if (bgLocationAvailable) await GlowLocation.stop().catch(() => undefined);
}

export async function setBgLocationEnabled(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* хранилище недоступно */
  }
  if (!on) await shutdownBgLocation();
}

export async function bgLocationStatus() {
  if (!bgLocationAvailable) return { running: false, always: false };
  try {
    const s = await GlowLocation.status();
    return { running: s.ok, always: s.always };
  } catch {
    return { running: false, always: false };
  }
}

/** Открыта ли вкладка карты (а не чаты/маркет/профиль) — служба выбирает режим экрана */
export async function setScreenMap(map: boolean) {
  if (!bgLocationAvailable) return;
  try {
    await GlowLocation.setScreen({ map });
  } catch {
    /* старая сборка ещё не умеет — останется прежний режим */
  }
}

/** Друг открыл карту: сразу последняя точка + заряд, затем точный GPS в пределах аренды */
export async function wakeBgLocation(watchLeaseSec = 0) {
  if (!bgLocationAvailable) return;
  try {
    await GlowLocation.locate({ watchLeaseSec });
  } catch {
    /* служба недоступна */
  }
}

/** Свежий заряд из BatteryManager — без ожидания следующей GPS-точки */
export async function nativeBattery(): Promise<{ level: number; charging: boolean } | null> {
  if (!bgLocationAvailable) return null;
  try {
    const b = await GlowLocation.battery();
    if (Number.isFinite(b.level) && b.level >= 0) return { level: Math.round(b.level), charging: !!b.charging };
  } catch {
    /* BatteryManager недоступен */
  }
  return null;
}

/** Последняя точка телефона подставная (приложение «фейковый GPS»)? Такие точки не отправляем */
export async function lastLocationIsMock() {
  if (!bgLocationAvailable) return false;
  try {
    return (await GlowLocation.lastMock()).mock;
  } catch {
    return false;
  }
}

export async function requestAlwaysLocation() {
  if (bgLocationAvailable) await GlowLocation.requestAlways().catch(() => undefined);
}
