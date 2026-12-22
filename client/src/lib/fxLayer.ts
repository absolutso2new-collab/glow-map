// Слой эффектов поверх всего приложения: брошенные стикеры, вспышки попаданий, комбо-счётчик,
// «поток» огромных стикеров у получателя и частицы хвостов. Всё на Web Animations API —
// элементы живут сотни миллисекунд и сами себя удаляют, React их не трогает.
import type { Effect } from './types';

export interface Pt {
  x: number;
  y: number;
}
interface Src {
  src: string;
  local?: string;
}

let root: HTMLDivElement | null = null;
let tailRoot: HTMLDivElement | null = null;
const reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function layer() {
  if (root && document.body.contains(root)) return root;
  root = document.createElement('div');
  root.className = 'fx-layer';
  root.setAttribute('aria-hidden', 'true');
  document.body.appendChild(root);
  return root;
}

/** Хвосты — часть карты: под страницами и окнами */
function tailLayer() {
  if (tailRoot && document.body.contains(tailRoot)) return tailRoot;
  tailRoot = document.createElement('div');
  tailRoot.className = 'fx-layer fx-tails';
  tailRoot.setAttribute('aria-hidden', 'true');
  document.body.appendChild(tailRoot);
  return tailRoot;
}

function sprite(s: Src, size: number, parent?: HTMLElement) {
  const img = document.createElement('img');
  img.className = 'fx-sprite';
  img.alt = '';
  img.draggable = false;
  img.decoding = 'async';
  img.src = s.src;
  if (s.local && s.local !== s.src) {
    img.onerror = () => {
      img.onerror = null;
      img.src = s.local!;
    };
  }
  img.style.width = img.style.height = `${size}px`;
  // До старта анимации (бывает задержка) спрайт не должен торчать в углу
  img.style.opacity = '0';
  (parent ?? layer()).appendChild(img);
  return img;
}

function box(className: string, size: number) {
  const el = document.createElement('div');
  el.className = className;
  el.style.width = el.style.height = `${size}px`;
  layer().appendChild(el);
  return el;
}

const at = (p: Pt, size: number) => `translate(${p.x - size / 2}px, ${p.y - size / 2}px)`;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const vw = () => window.innerWidth;
const vh = () => window.innerHeight;

function run(el: Element, frames: Keyframe[], options: KeyframeAnimationOptions) {
  const a = el.animate(frames, { fill: 'both', ...options });
  a.onfinish = () => el.remove();
  a.oncancel = () => el.remove();
  return a;
}

// ---------- бросок ----------

const THROW_SIZE = 64;

/** Стикер летит по дуге из клетки сетки к метке друга, растёт и крутится; промис — момент попадания */
export function throwSticker(s: Src, from: Pt, to: Pt): Promise<void> {
  const size = THROW_SIZE;
  const el = sprite(s, size);
  const cx = (from.x + to.x) / 2 + rand(-110, 110);
  const cy = Math.min(from.y, to.y) - rand(70, 150);
  const spin = rand(-40, 40);
  const frames: Keyframe[] = [];
  const steps = 14;
  let last = '';
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = (1 - t) ** 2 * from.x + 2 * (1 - t) * t * cx + t * t * to.x;
    const y = (1 - t) ** 2 * from.y + 2 * (1 - t) * t * cy + t * t * to.y;
    // Растёт на подлёте и к метке приходит чуть крупнее обычного (1.15)
    last = `${at({ x, y }, size)} rotate(${spin * t}deg)`;
    frames.push({ transform: `${last} scale(${1 + 0.6 * Math.sin(t * Math.PI) + 0.15 * t})`, opacity: 1, offset: t });
  }
  // Стремительный полёт: резкий старт и мягкая посадка (300 мс)
  const flight = el.animate(frames, { duration: reduceMotion ? 160 : 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' });
  return flight.finished
    .then(() => {
      // Долетел — мгновенно растворяется (1.15 → 0.4), а в метке в этот момент вспыхивает эффект попадания
      run(el, [{ transform: `${last} scale(1.15)`, opacity: 1 }, { transform: `${last} scale(0.4)`, opacity: 0 }], { duration: 150, easing: 'ease-out' });
    })
    .catch(() => el.remove());
}

// ---------- эффекты попадания ----------

function flash(p: Pt, color: string, size = 120) {
  const el = box('fx-flash', size);
  el.style.background = `radial-gradient(circle, #fff 0%, ${color} 35%, transparent 70%)`;
  run(el, [
    { transform: `${at(p, size)} scale(0.2)`, opacity: 1 },
    { transform: `${at(p, size)} scale(1.5)`, opacity: 0 }
  ], { duration: 320, easing: 'ease-out' });
}

function ring(p: Pt, color: string, grow = 6, duration = 650) {
  const size = 46;
  const el = box('fx-ring', size);
  el.style.borderColor = color;
  el.style.boxShadow = `0 0 24px ${color}, inset 0 0 18px ${color}`;
  run(el, [
    { transform: `${at(p, size)} scale(0.3)`, opacity: 0.95 },
    { transform: `${at(p, size)} scale(${grow})`, opacity: 0 }
  ], { duration, easing: 'cubic-bezier(.2,.7,.3,1)' });
}

function rays(p: Pt, color: string, n = 10, length = 70) {
  for (let i = 0; i < n; i++) {
    const a = (360 / n) * i + rand(-8, 8);
    const el = document.createElement('div');
    el.className = 'fx-ray';
    el.style.background = `linear-gradient(to top, transparent, ${color})`;
    layer().appendChild(el);
    const base = `translate(${p.x - 3}px, ${p.y - 18}px) rotate(${a}deg)`;
    run(el, [
      { transform: `${base} translateY(-12px) scaleY(0.4)`, opacity: 1 },
      { transform: `${base} translateY(-${length}px) scaleY(1)`, opacity: 1, offset: 0.55 },
      { transform: `${base} translateY(-${length + 18}px) scaleY(0.2)`, opacity: 0 }
    ], { duration: 460, easing: 'ease-out' });
  }
}

const CONFETTI = ['#ff4fb6', '#6fe7ff', '#ffd23f', '#8cf25a', '#b49cff', '#ff8a1f'];

function confetti(p: Pt, n = 18) {
  for (let i = 0; i < n; i++) {
    const el = document.createElement('div');
    el.className = 'fx-confetti';
    el.style.background = CONFETTI[i % CONFETTI.length];
    layer().appendChild(el);
    const a = rand(0, Math.PI * 2);
    const d = rand(50, 130);
    const mid = { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d - 30 };
    const end = { x: mid.x + rand(-20, 20), y: mid.y + rand(60, 120) };
    const r = rand(-360, 360);
    run(el, [
      { transform: `translate(${p.x}px, ${p.y}px) rotate(0deg)`, opacity: 1 },
      { transform: `translate(${mid.x}px, ${mid.y}px) rotate(${r / 2}deg)`, opacity: 1, offset: 0.45 },
      { transform: `translate(${end.x}px, ${end.y}px) rotate(${r}deg)`, opacity: 0 }
    ], { duration: rand(700, 1000), easing: 'cubic-bezier(.2,.6,.4,1)' });
  }
}

function puffs(p: Pt, n = 7) {
  for (let i = 0; i < n; i++) {
    const size = rand(26, 44);
    const el = box('fx-smoke', size);
    const a = rand(0, Math.PI * 2);
    const d = rand(30, 70);
    run(el, [
      { transform: `${at(p, size)} scale(0.4)`, opacity: 0.85 },
      { transform: `${at({ x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d - 20 }, size)} scale(1.6)`, opacity: 0 }
    ], { duration: rand(600, 900), easing: 'ease-out' });
  }
}

function floaters(p: Pt, s: Src, n = 6) {
  for (let i = 0; i < n; i++) {
    const size = rand(22, 34);
    const el = sprite(s, size);
    const start = { x: p.x + rand(-26, 26), y: p.y + rand(-10, 14) };
    const end = { x: start.x + rand(-40, 40), y: start.y - rand(70, 130) };
    run(el, [
      { transform: `${at(start, size)} scale(0.3)`, opacity: 0 },
      { transform: `${at(start, size)} scale(1)`, opacity: 1, offset: 0.2 },
      { transform: `${at(end, size)} scale(0.7) rotate(${rand(-30, 30)}deg)`, opacity: 0 }
    ], { duration: rand(800, 1150), delay: i * 40, easing: 'ease-out' });
  }
}

const HEART = { src: './tails/hearts_1.webp' };
const STAR = { src: './tails/stars_2.webp' };

/** Вспышка в точке попадания — у каждого стикера свой эффект */
export function hitEffect(effect: Effect = 'pop', p: Pt, color?: string) {
  if (reduceMotion) return flash(p, color ?? '#ffffff', 90);
  switch (effect) {
    case 'spark':
      flash(p, color ?? '#fff6c8', 130);
      rays(p, color ?? '#ffe066');
      floaters(p, STAR, 3);
      break;
    case 'ring':
      flash(p, color ?? '#c77dff', 110);
      ring(p, color ?? '#c77dff', 7, 750);
      ring(p, color ?? '#c77dff', 4.5, 600);
      break;
    case 'shake':
      flash(p, '#ffffff', 90);
      puffs(p, 5);
      break;
    case 'confetti':
      flash(p, '#ffffff', 100);
      confetti(p);
      break;
    case 'hearts':
      flash(p, '#ff8ec7', 110);
      floaters(p, HEART, 7);
      break;
    case 'boom':
      flash(p, '#ff8a1f', 170);
      rays(p, '#ffb347', 12, 90);
      puffs(p, 6);
      break;
    case 'smoke':
      puffs(p, 9);
      break;
    default:
      flash(p, color ?? '#ffffff', 110);
      ring(p, '#ffffff', 2.6, 380);
  }
}

// ---------- комбо-счётчик над меткой ----------

const combos = new Map<string, { el: HTMLDivElement; timer: number }>();

export function comboHit(key: string, p: Pt, n: number) {
  let c = combos.get(key);
  if (!c) {
    const el = document.createElement('div');
    el.className = 'fx-combo';
    layer().appendChild(el);
    c = { el, timer: 0 };
    combos.set(key, c);
  }
  window.clearTimeout(c.timer);
  const { el } = c;
  el.textContent = String(n);
  el.style.left = `${p.x}px`;
  el.style.top = `${p.y - 64}px`;
  el.getAnimations().forEach((a) => a.cancel());
  el.animate(
    [
      { transform: 'translate(-50%, -50%) scale(1.7) rotate(-8deg)', opacity: 1 },
      { transform: 'translate(-50%, -50%) scale(0.92) rotate(3deg)', opacity: 1, offset: 0.55 },
      { transform: 'translate(-50%, -50%) scale(1) rotate(0deg)', opacity: 1 }
    ],
    { duration: 260, easing: 'ease-out', fill: 'forwards' }
  );
  c.timer = window.setTimeout(() => {
    const a = el.animate([{ opacity: 1, transform: 'translate(-50%, -50%) scale(1)' }, { opacity: 0, transform: 'translate(-50%, -80%) scale(0.8)' }], {
      duration: 300,
      fill: 'forwards'
    });
    a.onfinish = () => {
      el.remove();
      combos.delete(key);
    };
  }, 1600);
}

// ---------- у получателя: огромные стикеры на весь экран ----------

let floodCount = 0;

/** Из метки отправителя вырываются огромные стикеры и разлетаются за края экрана */
export function flood(s: Src, origin: Pt, copies = 3) {
  for (let i = 0; i < copies; i++) {
    if (floodCount > 42) return;
    floodCount++;
    const size = Math.round(Math.min(vw(), vh()) * rand(0.32, 0.5));
    const el = sprite(s, size);
    // В основном вверх и в стороны, иногда вниз
    const angle = Math.random() < 0.82 ? rand(-170, -10) : rand(20, 160);
    const rad = (angle * Math.PI) / 180;
    const dist = Math.max(vw(), vh()) * rand(0.6, 1.05);
    const mid = { x: origin.x + Math.cos(rad) * dist * 0.45, y: origin.y + Math.sin(rad) * dist * 0.45 };
    const end = { x: origin.x + Math.cos(rad) * dist, y: origin.y + Math.sin(rad) * dist + rand(80, 260) };
    const spin = rand(-200, 200);
    const scale = rand(0.9, 1.25);
    const a = el.animate(
      [
        { transform: `${at(origin, size)} scale(0.15) rotate(0deg)`, opacity: 1 },
        { transform: `${at(mid, size)} scale(${scale}) rotate(${spin / 3}deg)`, opacity: 1, offset: 0.35 },
        { transform: `${at(end, size)} scale(${scale * 1.1}) rotate(${spin}deg)`, opacity: 0.95, offset: 0.85 },
        { transform: `${at(end, size)} scale(${scale * 1.1}) rotate(${spin}deg)`, opacity: 0 }
      ],
      { duration: reduceMotion ? 600 : rand(1500, 2200), delay: i * 70, easing: 'cubic-bezier(.12,.72,.32,1)', fill: 'both' }
    );
    const done = () => {
      el.remove();
      floodCount--;
    };
    a.onfinish = done;
    a.oncancel = done;
  }
}

// ---------- хвосты ----------

let tailCount = 0;

/**
 * Частица хвоста за меткой: при движении летит назад, на месте — поднимается и тает.
 * parent — слой внутри самой метки на карте: тогда p считается от его начала, и след едет вместе с меткой
 */
export function tailParticle(srcs: Src[], p: Pt, dir: Pt | null, aboveWindows = false, parent?: HTMLElement) {
  if (tailCount > 70 || !srcs.length || reduceMotion) return;
  tailCount++;
  const s = srcs[Math.floor(Math.random() * srcs.length)];
  const moving = !!dir;
  const size = moving ? rand(24, 38) : rand(22, 32);
  const el = sprite(s, size, parent ?? (aboveWindows ? layer() : tailLayer()));
  // При движении — позади метки, на месте — по краю «пузыря», не поверх аватара
  const ang = rand(0, Math.PI * 2);
  const start = dir
    ? { x: p.x - dir.x * 30 + rand(-10, 10), y: p.y - dir.y * 30 + rand(-10, 10) }
    : { x: p.x + Math.cos(ang) * rand(34, 44), y: p.y + Math.sin(ang) * rand(30, 40) };
  const back = dir ? { x: -dir.x * rand(24, 46), y: -dir.y * rand(24, 46) } : { x: 0, y: 0 };
  const end = moving
    ? { x: start.x + back.x + rand(-14, 14), y: start.y + back.y + rand(-6, 18) }
    : { x: start.x + Math.cos(ang) * rand(10, 22), y: start.y - rand(36, 64) };
  const a = el.animate(
    [
      { transform: `${at(start, size)} scale(0.4) rotate(0deg)`, opacity: 0 },
      { transform: `${at(start, size)} scale(1) rotate(0deg)`, opacity: 1, offset: 0.15 },
      { transform: `${at(end, size)} scale(0.35) rotate(${rand(-120, 120)}deg)`, opacity: 0 }
    ],
    { duration: moving ? rand(750, 1000) : rand(1400, 1900), easing: 'ease-out', fill: 'both' }
  );
  const done = () => {
    el.remove();
    tailCount--;
  };
  a.onfinish = done;
  a.oncancel = done;
}

// ---------- метка на карте ----------

/** Метка «пружинит» от попадания */
export function squash(el: Element | null | undefined, shake = false) {
  if (!el) return;
  el.animate(
    shake
      ? [{ transform: 'translateX(0)' }, { transform: 'translateX(-9px) rotate(-6deg)' }, { transform: 'translateX(8px) rotate(5deg)' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(0)' }]
      : [{ transform: 'scale(1)' }, { transform: 'scale(1.28, 0.78)' }, { transform: 'scale(0.9, 1.12)' }, { transform: 'scale(1)' }],
    { duration: shake ? 420 : 380, easing: 'ease-out' }
  );
}
