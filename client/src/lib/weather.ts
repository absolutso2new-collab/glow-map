import { useEffect, useState } from 'react';
import { api } from './api';
import { getMapView, MAP_MOVED } from '@/components/map/mapRef';

export interface Place {
  city: string;
  temp: number | null;
  code: number | null;
}

// Как и на сервере: крупно — страна, средне — регион, близко — город с погодой
const level = (zoom: number) => (zoom >= 8.5 ? 'city' : zoom >= 4.5 ? 'region' : 'country');
const STEP = { city: 0.02, region: 0.5, country: 3 } as const;
const TTL = 10 * 60 * 1000;
const MAX = 120;

const cache = new Map<string, { place: Place | null; at: number }>();
let shown: Place | null = null;

function keyFor(lat: number, lng: number, zoom: number) {
  const l = level(zoom);
  const s = STEP[l];
  return `${l}:${Math.round(lat / s)}:${Math.round(lng / s)}`;
}

/** Значок погоды по коду WMO */
export function weatherIcon(code: number | null) {
  if (code == null) return '';
  if (code === 0) return '☀️';
  if (code <= 3) return '⛅';
  if (code <= 48) return '🌫️';
  if (code <= 67) return '🌧️';
  if (code <= 77) return '❄️';
  if (code <= 82) return '🌦️';
  if (code <= 86) return '🌨️';
  return '⛈️';
}

/** Город (регион, страна) и погода там, куда смотрит карта, — меняется, пока листаешь карту */
export function useMapPlace() {
  const [place, setPlace] = useState<Place | null>(shown);
  useEffect(() => {
    let seq = 0;
    let timer = 0;
    const update = () => {
      window.clearTimeout(timer);
      // Ждём, пока карта остановится: не спрашиваем сервер на каждом кадре полёта
      timer = window.setTimeout(async () => {
        const v = getMapView();
        if (!v) return;
        const id = ++seq;
        const key = keyFor(v.lat, v.lng, v.zoom);
        let hit = cache.get(key);
        if (!hit || Date.now() - hit.at > TTL) {
          try {
            const r = await api.place(v.lat, v.lng, v.zoom);
            hit = { place: r.name ? { city: r.name, temp: r.temp, code: r.code } : null, at: Date.now() };
          } catch {
            return; // нет связи — оставляем то, что было
          }
          if (cache.size >= MAX) cache.delete(cache.keys().next().value as string);
          cache.set(key, hit);
        }
        if (id !== seq) return; // карту уже сдвинули дальше
        shown = hit.place;
        setPlace(hit.place);
      }, 350);
    };
    update();
    window.addEventListener(MAP_MOVED, update);
    return () => {
      window.clearTimeout(timer);
      seq++;
      window.removeEventListener(MAP_MOVED, update);
    };
  }, []);
  return place;
}
