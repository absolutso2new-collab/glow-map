import { registerPlugin } from '@capacitor/core';
import { isElectron, isNative } from './config';

export const APP_ICONS: { id: string; name: string }[] = [
  { id: 'default', name: 'классика' },
  { id: 'night', name: 'ночь' },
  { id: 'nature', name: 'луг' },
  { id: 'autumn', name: 'осень' },
  { id: 'halloween', name: 'хэллоуин' },
  { id: 'winter', name: 'зима' },
  { id: 'love', name: 'любовь' },
  { id: 'gold', name: 'золото' },
  { id: 'neon', name: 'неон' }
];

interface AppIconPlugin {
  get(): Promise<{ name: string }>;
  set(options: { name: string }): Promise<void>;
  /** Закрепить значок на рабочем столе (Android 8+): ведёт прямо в приложение и не пропадает при смене иконки */
  pin(options: { name: string }): Promise<{ ok: boolean }>;
}
const AppIcon = registerPlugin<AppIconPlugin>('AppIcon');

type Desktop = { setIcon(name: string): Promise<boolean>; getIcon(): Promise<string> };
const desktop = (): Desktop | undefined => (window as unknown as { glowDesktop?: Desktop }).glowDesktop;

const KEY = 'glow:app-icon';

function setFavicon(name: string) {
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (link) link.href = `./app-icons/${name}.png`;
}

export async function currentIcon(): Promise<string> {
  try {
    if (isNative) return (await AppIcon.get()).name;
    if (isElectron && desktop()) return await desktop()!.getIcon();
    return localStorage.getItem(KEY) || 'default';
  } catch {
    return 'default';
  }
}

export async function setAppIcon(name: string) {
  if (isNative) await AppIcon.set({ name });
  else if (isElectron && desktop()) await desktop()!.setIcon(name);
  try {
    localStorage.setItem(KEY, name);
  } catch {
    /* хранилище недоступно */
  }
  setFavicon(name);
}

/** Android: закрепить значок на рабочем столе (система спросит подтверждение) */
export async function pinAppIcon(name: string) {
  if (!isNative) return false;
  try {
    return (await AppIcon.pin({ name })).ok;
  } catch {
    return false;
  }
}

/** Вкладка браузера помнит выбранную иконку */
export function restoreFavicon() {
  try {
    const name = localStorage.getItem(KEY);
    if (name && name !== 'default') setFavicon(name);
  } catch {
    /* хранилище недоступно */
  }
}
