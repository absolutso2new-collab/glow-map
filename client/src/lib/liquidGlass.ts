// Liquid glass поверх карты: карта под кнопкой у краёв «изгибается», как через толстую линзу, а на самых
// краях каналы R, G и B смещены чуть по-разному — едва заметная радуга (дисперсия).
//
// Как устроено: для каждого размера стекла один раз рисуем карту смещений (canvas → PNG): у края вектор
// смотрит внутрь по нормали к скруглённому прямоугольнику (SDF), в середине смещения нет. SVG-фильтр с feDisplacementMap ставим в
// backdrop-filter: это делает GPU, поэтому кадр карты не тормозит. Блик по краю — CSS (.glass::before).
import { useCallback, useEffect, useRef } from 'react';
import { DESIGN_EVENT, getDesign, liquidRefraction } from './design';

const NS = 'http://www.w3.org/2000/svg';
let defs: SVGDefsElement | null = null;
const filters = new Map<string, { node: SVGFilterElement; users: number }>();

function svgDefs() {
  if (defs && document.body.contains(defs)) return defs;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.position = 'absolute';
  svg.style.pointerEvents = 'none';
  defs = document.createElementNS(NS, 'defs');
  svg.appendChild(defs);
  document.body.appendChild(svg);
  return defs;
}

/** Карта смещений для скруглённого прямоугольника w×h с радиусом r (в пикселях элемента) */
function displacementMap(w: number, h: number, r: number) {
  // Карта в полном размере элемента: при половинном дуги скругления выходили ступеньками.
  // Только у очень больших элементов — вдвое меньше
  const k = w * h > 160000 ? 0.5 : 1;
  const cw = Math.max(2, Math.round(w * k));
  const ch = Math.max(2, Math.round(h * k));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(cw, ch);
  const hw = w / 2;
  const hh = h / 2;
  const rr = Math.min(r, hw, hh);
  // Ширина «линзы» у края: у мелкой кнопки — почти вся, у длинной панели — полоска по краю
  const bevel = Math.max(6, Math.min(rr, Math.min(hw, hh) * 0.9, 22));
  // Расстояние до края скруглённого прямоугольника: < 0 внутри
  const sdf = (x: number, y: number) => {
    const qx = Math.abs(x) - (hw - rr);
    const qy = Math.abs(y) - (hh - rr);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rr;
  };
  for (let py = 0; py < ch; py++) {
    for (let px = 0; px < cw; px++) {
      const x = (px + 0.5) / k - hw;
      const y = (py + 0.5) / k - hh;
      const d = -sdf(x, y); // глубина внутрь от края
      let dx = 0;
      let dy = 0;
      if (d > 0 && d < bevel) {
        // Нормаль — градиент SDF
        const gx = sdf(x + 0.5, y) - sdf(x - 0.5, y);
        const gy = sdf(x, y + 0.5) - sdf(x, y - 0.5);
        const gl = Math.hypot(gx, gy) || 1;
        const t = 1 - d / bevel;
        const m = t * t * (3 - 2 * t); // плавно: у края сильнее всего
        // Смещение внутрь, против нормали: у backdrop-filter за краем элемента пусто, и выборка наружу давала
        // прозрачную полосу с прямой границей у верхнего края и рваные дуги по бокам
        dx = (-gx / gl) * m;
        dy = (-gy / gl) * m;
      }
      const i = (py * cw + px) * 4;
      img.data[i] = 128 + dx * 127;
      img.data[i + 1] = 128 + dy * 127;
      img.data[i + 2] = 128;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}

function makeFilter(id: string, w: number, h: number, r: number) {
  const f = el('filter', { id, x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' });
  const scale = Math.min(26, Math.max(10, Math.min(w, h) * 0.32));
  f.appendChild(el('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: 1.2, edgeMode: 'duplicate', result: 'soft' }));
  f.appendChild(el('feImage', { href: displacementMap(w, h, r), x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'map' }));
  // Три канала с чуть разной силой преломления — радужный край
  const channels: [string, number, string][] = [
    ['r', 1, '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0'],
    ['g', 0.93, '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0'],
    ['b', 0.86, '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0']
  ];
  for (const [c, k, m] of channels) {
    f.appendChild(el('feDisplacementMap', { in: 'soft', in2: 'map', scale: (scale * k).toFixed(1), xChannelSelector: 'R', yChannelSelector: 'G', result: `d${c}` }));
    f.appendChild(el('feColorMatrix', { in: `d${c}`, type: 'matrix', values: m, result: c }));
  }
  f.appendChild(el('feBlend', { in: 'r', in2: 'g', mode: 'screen', result: 'rg' }));
  f.appendChild(el('feBlend', { in: 'rg', in2: 'b', mode: 'screen', result: 'lens' }));
  // Размытие у самого края смешивает картинку с пустотой за элементом — край темнел и «грязнился».
  // Цвет без умножения на альфу уже верный, поэтому просто делаем стекло полностью непрозрачным
  f.appendChild(el('feColorMatrix', { in: 'lens', type: 'matrix', values: '1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 0 1' }));
  return f;
}

function acquire(w: number, h: number, r: number) {
  const id = `lg-${w}x${h}r${r}`;
  let entry = filters.get(id);
  if (!entry) {
    entry = { node: makeFilter(id, w, h, r), users: 0 };
    svgDefs().appendChild(entry.node);
    filters.set(id, entry);
  }
  entry.users++;
  return id;
}

function release(id: string | null) {
  if (!id) return;
  const entry = filters.get(id);
  if (!entry) return;
  entry.users--;
  // Фильтр без пользователей удаляем: размеры меняются при повороте и ресайзе окна
  if (entry.users <= 0) {
    entry.node.remove();
    filters.delete(id);
  }
}

/**
 * Делает элемент «жидким стеклом» (если оно включено в дизайне). Вешается как ref:
 *   const glass = useGlass(); <nav ref={glass} className="glass …">
 */
export function useGlass<T extends HTMLElement>() {
  const node = useRef<T | null>(null);
  const filterId = useRef<string | null>(null);
  const observer = useRef<ResizeObserver | null>(null);

  const apply = useCallback(() => {
    const n = node.current;
    if (!n) return;
    const on = getDesign().liquid && liquidRefraction;
    const w = Math.round(n.offsetWidth);
    const h = Math.round(n.offsetHeight);
    const prev = filterId.current;
    if (!on || w < 4 || h < 4) {
      release(prev);
      filterId.current = null;
      n.style.removeProperty('backdrop-filter');
      n.style.removeProperty('-webkit-backdrop-filter');
      return;
    }
    const r = Math.round(Math.min(parseFloat(getComputedStyle(n).borderTopLeftRadius) || 0, w / 2, h / 2));
    const id = `lg-${w}x${h}r${r}`;
    if (id === prev) return;
    filterId.current = acquire(w, h, r);
    release(prev);
    const value = `url(#${filterId.current}) saturate(1.7) brightness(1.08)`;
    n.style.setProperty('backdrop-filter', value);
    n.style.setProperty('-webkit-backdrop-filter', value);
  }, []);

  useEffect(() => {
    window.addEventListener(DESIGN_EVENT, apply);
    return () => {
      window.removeEventListener(DESIGN_EVENT, apply);
      observer.current?.disconnect();
      observer.current = null;
      release(filterId.current);
      filterId.current = null;
    };
  }, [apply]);

  return useCallback(
    (n: T | null) => {
      observer.current?.disconnect();
      observer.current = null;
      if (node.current !== n) {
        release(filterId.current);
        filterId.current = null;
        // Элемент перестал быть стеклом (например, кнопка стала активной) — снимаем ссылку на фильтр
        node.current?.style.removeProperty('backdrop-filter');
        node.current?.style.removeProperty('-webkit-backdrop-filter');
      }
      node.current = n;
      if (!n) return;
      observer.current = new ResizeObserver(apply);
      observer.current.observe(n);
      apply();
    },
    [apply]
  );
}
