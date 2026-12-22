import { api } from './api';
import { assetUrl } from './config';
import { distanceMeters } from './format';
import { useStore } from './store';

export interface Place {
  userId: string;
  kind: string;
  lat: number;
  lng: number;
}

export const PLACE_KINDS: { kind: string; name: string; at: string }[] = [
  { kind: 'home', name: 'дом', at: 'дома' },
  { kind: 'work', name: 'работа', at: 'на работе' },
  { kind: 'school', name: 'школа', at: 'в школе' },
  { kind: 'university', name: 'учёба', at: 'на учёбе' },
  { kind: 'gym', name: 'зал', at: 'в зале' },
  { kind: 'cafe', name: 'кафе', at: 'в кафе' },
  { kind: 'mall', name: 'тц', at: 'в тц' },
  { kind: 'park', name: 'парк', at: 'в парке' },
  { kind: 'sleepover', name: 'ночёвка', at: 'на ночёвке' }
];

export const placeIcon = (kind: string) => assetUrl(`places/${kind}.webp`);
export const placeLocal = (kind: string) => `./places/${kind}.webp`;

export async function syncPlaces() {
  try {
    const { places } = await api.places();
    useStore.setState({ places });
  } catch {
    /* подтянем при следующем подключении */
  }
}

/** «дома», «на работе» — если человек сейчас рядом со своим местом (до 150 м) */
export function placeLabel(userId: string, loc: { lat: number; lng: number } | null | undefined): string | null {
  if (!loc) return null;
  const mine = useStore.getState().places.filter((p) => p.userId === userId);
  let best: { kind: string; d: number } | null = null;
  for (const p of mine) {
    const d = distanceMeters(p, loc);
    if (d < 150 && (!best || d < best.d)) best = { kind: p.kind, d };
  }
  return best ? PLACE_KINDS.find((k) => k.kind === best!.kind)?.at ?? null : null;
}
