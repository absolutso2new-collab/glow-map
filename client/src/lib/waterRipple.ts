// Водная волна при нажатии (как в Blink): от точного места касания расходится светлое кольцо с мягким свечением.
// Волна рисуется прямо в DOM, без React-ререндеров: создаём элемент, он анимируется CSS (.liquid-ripple-wave) и сам удаляется.
// Живёт в прозрачном слое внутри элемента — слой обрезает волну по скруглённым краям (overflow: hidden; border-radius: inherit),
// а сам элемент не обрезается, поэтому значки со счётчиками на нём не пропадают.
import { buzz } from './fx';

const LAYER = 'liquid-ripple-layer';
const LIFETIME_MS = 1500;

function layerOf(host: HTMLElement) {
  let layer = host.querySelector<HTMLElement>(`:scope > .${LAYER}`);
  if (layer) return layer;
  // Слой кладём под содержимое: сам элемент становится «стопкой» (isolation), слой с отрицательным z-index не уходит под его фон
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  host.style.isolation = 'isolate';
  layer = document.createElement('span');
  layer.className = LAYER;
  layer.setAttribute('aria-hidden', 'true');
  host.insertBefore(layer, host.firstChild);
  return layer;
}

/** Пустить волну от точки (clientX, clientY) внутри host */
export function spawnRipple(host: HTMLElement, clientX: number, clientY: number, haptic = true) {
  const rect = host.getBoundingClientRect();
  const layer = layerOf(host);
  const size = Math.max(rect.width, rect.height) * 1.1;
  const wave = document.createElement('span');
  wave.className = 'liquid-ripple-wave';
  wave.style.width = wave.style.height = `${size}px`;
  wave.style.left = `${clientX - rect.left}px`;
  wave.style.top = `${clientY - rect.top}px`;
  layer.appendChild(wave);
  const remove = () => wave.remove();
  wave.addEventListener('animationend', remove, { once: true });
  // Если анимация не дошла до конца (вкладка в фоне, reduced-motion), волна всё равно уберётся
  window.setTimeout(remove, LIFETIME_MS + 120);
  // Мягкий тактильный отклик в момент касания (Capacitor: Haptics.impact Light; в браузере — короткая вибрация)
  if (haptic) buzz('light');
}

/** Обработчик onPointerDown: пустить волну от места нажатия по элементу, на котором он висит */
export function rippleOnPointerDown(e: { currentTarget: EventTarget & HTMLElement; clientX: number; clientY: number }) {
  spawnRipple(e.currentTarget, e.clientX, e.clientY);
}

/**
 * Хук для компонентов: `const ripple = useWaterRipple();` и `<div onPointerDown={ripple}>`.
 * Функция одна на всё приложение, поэтому ничего не пересоздаётся между рендерами
 */
export function useWaterRipple() {
  return rippleOnPointerDown;
}
