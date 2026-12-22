// Цвет карты: несколько палитр (тёмных и одна светлая) или «по времени» — днём светлая, ночью тёмная
export type MapTheme = 'auto' | 'night' | 'graphite' | 'ocean' | 'grape' | 'forest' | 'rose' | 'light';
export type Palette = Exclude<MapTheme, 'auto'>;

const KEY = 'glow:map-theme';
export const MAP_THEME_EVENT = 'glow:map-theme';
const ALL: MapTheme[] = ['auto', 'night', 'graphite', 'ocean', 'grape', 'forest', 'rose', 'light'];

export function getMapTheme(): MapTheme {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'dark') return 'night'; // так называлась тёмная тема до 3.12
    if (v && (ALL as string[]).includes(v)) return v as MapTheme;
  } catch {
    /* хранилище недоступно */
  }
  return 'night';
}

export function setMapTheme(theme: MapTheme) {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* хранилище недоступно */
  }
  window.dispatchEvent(new Event(MAP_THEME_EVENT));
}

const nightHours = (d: Date) => d.getHours() >= 21 || d.getHours() < 6;

/** Какая палитра на карте прямо сейчас */
export function mapPalette(theme = getMapTheme(), d = new Date()): Palette {
  if (theme === 'auto') return nightHours(d) ? 'night' : 'light';
  return theme;
}

/** Тёмная ли карта сейчас (для цвета подписей поверх неё) */
export function mapIsDark(theme = getMapTheme(), d = new Date()) {
  return mapPalette(theme, d) !== 'light';
}
