import type maplibregl from 'maplibre-gl';

/** Общий доступ к инстансу карты (полёт к другу, координаты для бампов) */
export const mapRef: { current: maplibregl.Map | null } = { current: null };

export function flyTo(lat: number, lng: number, zoom = 15.5) {
  mapRef.current?.flyTo({ center: [lng, lat], zoom, duration: 1200, essential: true, padding: framePadding() });
}

/** На ПК слева колонка страницы и навигация, на телефоне сверху город, снизу навигация — сдвигаем центр карты */
export function framePadding() {
  const desktop = window.innerWidth >= 900;
  return desktop ? { left: 80, top: 140, right: 120, bottom: 160 } : { left: 30, top: 170, right: 30, bottom: 200 };
}

/** DOM-элементы меток по id пользователя — для попаданий стикеров и хвостов */
export const pinElements = new Map<string, HTMLElement>();

/** Центр «пузыря» метки на экране; null — метки нет или она за краем экрана */
export function pinCenter(id: string): { x: number; y: number } | null {
  const bubble = pinElements.get(id)?.querySelector('.pin-bubble');
  if (!bubble) return null;
  const r = bubble.getBoundingClientRect();
  if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) return null;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

export function pinBubble(id: string) {
  return pinElements.get(id)?.querySelector('.pin-bubble') ?? null;
}

/** Куда сейчас смотрит карта (центр и масштаб); событие MAP_MOVED — карта остановилась после сдвига */
export const MAP_MOVED = 'glow:map-moved';
let view: { lat: number; lng: number; zoom: number } | null = null;
export function setMapView(lat: number, lng: number, zoom: number) {
  view = { lat, lng, zoom };
  window.dispatchEvent(new Event(MAP_MOVED));
}
export function getMapView() {
  return view;
}
