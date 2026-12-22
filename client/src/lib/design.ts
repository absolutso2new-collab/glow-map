// Оформление на этом устройстве (вкладка «дизайн»): цвет ореола вокруг моей метки и liquid glass.
// Цвет карты живёт отдельно — в mapTheme.ts.
import { useEffect, useState } from 'react';

export interface Design {
  /** Ореол вокруг моей метки: null — цвет профиля */
  halo: string | null;
  /** Жидкое стекло на кнопках и панели поверх карты */
  liquid: boolean;
}

const KEY = 'glow:design';
export const DESIGN_EVENT = 'glow:design';

export const HALO_COLORS = ['#FF3E9A', '#9B8CFF', '#52D8C8', '#4DA3FF', '#FFC83D', '#9CFF57', '#FF6A3D', '#FFFFFF'];

// Преломление через SVG-фильтр в backdrop-filter умеет только Chromium (Android WebView, Electron, Chrome).
// В остальных браузерах то же стекло, только без преломления
export const liquidRefraction = typeof navigator !== 'undefined' && /Chrome\/\d+/.test(navigator.userAgent);

let design: Design = load();

function load(): Design {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    return {
      halo: typeof raw.halo === 'string' && /^#[0-9a-f]{6}$/i.test(raw.halo) ? raw.halo : null,
      liquid: typeof raw.liquid === 'boolean' ? raw.liquid : true
    };
  } catch {
    return { halo: null, liquid: true };
  }
}

export function getDesign() {
  return design;
}

export function setDesign(patch: Partial<Design>) {
  design = { ...design, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(design));
  } catch {
    /* хранилище недоступно */
  }
  applyDesign();
  window.dispatchEvent(new Event(DESIGN_EVENT));
}

export function useDesign() {
  const [d, setD] = useState(design);
  useEffect(() => {
    const on = () => setD(design);
    window.addEventListener(DESIGN_EVENT, on);
    return () => window.removeEventListener(DESIGN_EVENT, on);
  }, []);
  return d;
}

/** Применить оформление к странице (при запуске и после каждой смены) */
export function applyDesign() {
  const root = document.documentElement;
  root.classList.toggle('liquid', design.liquid);
  if (design.halo) root.style.setProperty('--halo', design.halo);
  else root.style.removeProperty('--halo');
}
