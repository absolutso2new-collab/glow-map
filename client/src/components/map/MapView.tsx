import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { mediaUrl } from '@/lib/config';
import { distanceMeters, initials, movementLabel, speedKmh } from '@/lib/format';
import { actions, useStore } from '@/lib/store';
import type { Friend, Location, Me } from '@/lib/types';
import { tailParticle } from '@/lib/fxLayer';
import { PLACE_KINDS, placeIcon, placeLabel, placeLocal } from '@/lib/places';
import { tailById } from '@/lib/stickers';
import { framePadding, mapRef, pinElements, setMapView } from './mapRef';
import { getMapTheme, MAP_THEME_EVENT, mapPalette } from '@/lib/mapTheme';
import { AUTO_PITCH, BUILDINGS_3D_ZOOM, MAX_PITCH, paintCandy, STYLE_URL } from './mapStyle';

const AWAY_MS = 15 * 60 * 1000;

interface PinData {
  user: { name: string; avatar: string | null; color: string; tail?: string | null };
  loc: Location;
  me?: boolean;
  online?: boolean;
  away?: boolean;
  selected?: boolean;
  /** «дома», «на работе» */
  place?: string | null;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function pinHtml(d: PinData) {
  const src = mediaUrl(d.user.avatar);
  const face = src ? `<img src="${escapeHtml(src)}" alt="" draggable="false"/>` : escapeHtml(initials(d.user.name));
  const kmh = speedKmh(d.loc);
  const b = d.loc.battery;
  const chip =
    b == null ? '' : `<span class="pin-chip ${d.loc.charging ? 'charging' : b <= 15 ? 'low' : ''}">${d.loc.charging ? '⚡' : ''}${b}%</span>`;
  // Скорость — только пока едем и точка свежая
  const speed = kmh && Date.now() - d.loc.at < 2 * 60 * 1000 ? `<span class="pin-speed">${movementLabel(kmh)}</span>` : '';
  const dot = d.online && !d.me ? '<span class="pin-dot"></span>' : '';
  const name = d.me ? 'я' : d.user.name.split(' ')[0];
  const where = d.place ? `<span class="pin-place">${escapeHtml(d.place)}</span>` : '';
  return `${d.me ? '<span class="pin-pulse"></span>' : ''}
    <div class="pin-bubble"><div class="pin-face">${face}</div>${chip}${speed}${dot}</div>
    <div class="pin-name">${escapeHtml(name)}${where}</div>`;
}

interface Tracked {
  id: string;
  /** Надетый хвост; у «давно не был» хвоста нет */
  tail: string | null;
  marker: maplibregl.Marker;
  el: HTMLDivElement;
  /** Содержимое метки (меняется) и слой хвоста под ней (живёт вместе с меткой, поэтому едет вместе с ней) */
  body: HTMLDivElement;
  tailBox: HTMLDivElement;
  html: string;
  /** Пока едем — до этого момента сыплется хвост; стоим — 0 */
  movingUntil: number;
  /** Куда едем: сдвиг по долготе и широте */
  dirGeo: [number, number] | null;
  fixAt: number;
  from: [number, number];
  to: [number, number];
  start: number;
  /** Номер текущей анимации: новая точка останавливает прошлый цикл */
  anim: number;
}

/** Карта закрыта страницей (телефон): хвосты и пульс не рисуем, батарея и FPS целее */
let mapHidden = false;

/** Частица хвоста внутри метки (координаты от центра аватара); dir — куда метка едет, след тянется назад */
function emitTail(t: Tracked, dir: { x: number; y: number } | null) {
  const tail = tailById(t.tail);
  if (!tail) return;
  tailParticle(tail.srcs.map((src, i) => ({ src, local: tail.locals[i] })), { x: 0, y: 0 }, dir, false, t.tailBox);
}

/** Направление движения на экране (единичный вектор) */
function screenDir(map: maplibregl.Map, t: Tracked) {
  if (!t.dirGeo) return null;
  const c = t.marker.getLngLat();
  const [gx, gy] = t.dirGeo;
  const len = Math.hypot(gx, gy);
  if (!len) return null;
  const a = map.project(c);
  const b = map.project([c.lng + (gx / len) * 0.001, c.lat + (gy / len) * 0.001]);
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  return d > 0.01 ? { x: (b.x - a.x) / d, y: (b.y - a.y) / d } : null;
}

/** Плавное перемещение маркера к новой точке */
function animate(t: Tracked) {
  const id = ++t.anim;
  const step = (now: number) => {
    if (t.anim !== id) return;
    const k = Math.min(1, (now - t.start) / 1200);
    const e = 1 - Math.pow(1 - k, 3);
    t.marker.setLngLat([t.from[0] + (t.to[0] - t.from[0]) * e, t.from[1] + (t.to[1] - t.from[1]) * e]);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** Едет ли человек: скорость от GPS, а если её нет — по пути между точками */
function trackMovement(t: Tracked, loc: Location, pos: [number, number]) {
  const now = Date.now();
  const prev = t.to;
  const moved = prev[0] !== pos[0] || prev[1] !== pos[1];
  if (!moved) {
    if (loc.speed < 0.5) t.movingUntil = 0;
    return;
  }
  const dist = distanceMeters({ lat: prev[1], lng: prev[0] }, { lat: pos[1], lng: pos[0] });
  const dt = (now - t.fixAt) / 1000;
  t.fixAt = now;
  const v = loc.speed > 0 ? loc.speed : dt > 0.5 && dist > Math.max(8, loc.accuracy) ? dist / dt : 0;
  if (v >= 1.2) {
    t.movingUntil = now + 12000;
    if (dist > 1) t.dirGeo = [pos[0] - prev[0], pos[1] - prev[1]];
    else if (loc.heading) t.dirGeo = [Math.sin((loc.heading * Math.PI) / 180), Math.cos((loc.heading * Math.PI) / 180)];
  } else if (v < 0.5) t.movingUntil = 0;
}

export function MapView({ onLongPress, hidden = false }: { onLongPress: (lat: number, lng: number, x: number, y: number) => void; hidden?: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const markers = useRef(new Map<string, Tracked>());
  const centeredOnce = useRef<'none' | 'rough' | 'precise'>('none');
  const [ready, setReady] = useState(false);

  const me = useStore((s) => s.me);
  const friends = useStore((s) => s.friends);
  const myLocation = useStore((s) => s.myLocation);
  const selected = useStore((s) => s.selectedFriend);
  const places = useStore((s) => s.places);
  const placeMarkers = useRef(new Map<string, maplibregl.Marker>());

  // Создание карты
  useEffect(() => {
    if (!containerRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: STYLE_URL,
      center: [37.6176, 55.7558],
      zoom: 3,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      // Наклон камеры для 3D-зданий: сам появляется при сильном приближении, двумя пальцами можно до 60°
      pitch: 0,
      maxPitch: MAX_PITCH,
      // На экранах 3x–4x (QHD+) карта в полном разрешении тяжела для GPU: 2x почти не отличить, а FPS выше
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
      fadeDuration: 200
    });
    map.touchZoomRotate.disableRotation();
    mapRef.current = map;
    // Для автотестов (client/test/map.cjs): двигать карту и читать её стиль
    (window as unknown as { __glowMap?: maplibregl.Map }).__glowMap = map;

    map.on('style.load', () => {
      paintCandy(map, mapPalette());
      setReady(true);
    });

    // Заголовок с городом следит за тем, куда смотрит карта
    const reportView = () => {
      const c = map.getCenter();
      setMapView(c.lat, c.lng, map.getZoom());
    };
    map.on('moveend', reportView);

    // Автонаклон: ближе 15-го зума камера плавно ложится до 45°, дальше — возвращается к виду сверху.
    // Если человек сам наклонил карту, не мешаем, пока он не вернёт её в вид сверху
    let userPitched = false;
    map.on('pitchstart', (e) => {
      if ((e as { originalEvent?: unknown }).originalEvent) userPitched = true;
    });
    map.on('pitchend', () => {
      if (map.getPitch() < 1) userPitched = false;
    });
    map.on('zoomend', () => {
      if (userPitched) return;
      const target = Math.max(0, Math.min(AUTO_PITCH, (map.getZoom() - BUILDINGS_3D_ZOOM) * AUTO_PITCH));
      // Анимируем только сам наклон и только когда зум закончился, чтобы не сбивать полёты камеры
      if (Math.abs(map.getPitch() - target) > 1) map.easeTo({ pitch: target, duration: 500 });
    });

    // Долгое нажатие / правый клик — «я здесь» (для ПК без GPS)
    let pressTimer: number | null = null;
    const fire = (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) =>
      onLongPress(e.lngLat.lat, e.lngLat.lng, e.point.x, e.point.y);
    map.on('contextmenu', fire);
    map.on('touchstart', (e) => {
      if (e.points.length !== 1) return;
      pressTimer = window.setTimeout(() => fire(e), 600);
    });
    const cancel = () => pressTimer && window.clearTimeout(pressTimer);
    map.on('touchend', cancel);
    map.on('touchmove', cancel);
    map.on('movestart', cancel);
    map.on('click', () => actions.selectFriend(null));

    // Перекрасить карту, когда наступит ночь или утро
    const repaint = () => {
      if (map.isStyleLoaded()) paintCandy(map, mapPalette(getMapTheme()));
    };
    const nightTimer = window.setInterval(repaint, 10 * 60 * 1000);
    window.addEventListener(MAP_THEME_EVENT, repaint);

    return () => {
      window.clearInterval(nightTimer);
      window.removeEventListener(MAP_THEME_EVENT, repaint);
      markers.current.forEach((t) => t.marker.remove());
      markers.current.clear();
      pinElements.clear();
      placeMarkers.current.forEach((m) => m.remove());
      placeMarkers.current.clear();
      map.remove();
      mapRef.current = null;
      delete (window as unknown as { __glowMap?: maplibregl.Map }).__glowMap;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Синхронизация маркеров
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const now = Date.now();
    const want = new Map<string, PinData>();

    if (me && myLocation) want.set(me.id, { user: me as Me, loc: myLocation, me: true, online: true, place: placeLabel(me.id, myLocation) });
    for (const f of Object.values(friends) as Friend[]) {
      if (!f.location) continue;
      want.set(f.id, {
        user: f,
        loc: f.location,
        online: f.online,
        away: !f.online && now - f.location.at > AWAY_MS,
        selected: selected === f.id,
        place: placeLabel(f.id, f.location)
      });
    }

    for (const [id, t] of markers.current) {
      if (!want.has(id)) {
        t.marker.remove();
        markers.current.delete(id);
        pinElements.delete(id);
      }
    }

    for (const [id, d] of want) {
      const html = pinHtml(d);
      const pos: [number, number] = [d.loc.lng, d.loc.lat];
      let t = markers.current.get(id);
      if (!t) {
        const el = document.createElement('div');
        el.className = 'pin';
        el.innerHTML = '<div class="pin-tail"></div><div class="pin-body"></div>';
        const tailBox = el.firstElementChild as HTMLDivElement;
        const body = el.lastElementChild as HTMLDivElement;
        body.innerHTML = html;
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          if (id === me?.id) actions.setTab('me');
          else actions.selectFriend(id);
        });
        const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(pos).addTo(map);
        t = { id, tail: null, marker, el, body, tailBox, html, from: pos, to: pos, start: 0, anim: 0, movingUntil: 0, dirGeo: null, fixAt: Date.now() };
        markers.current.set(id, t);
        pinElements.set(id, el);
      } else {
        if (t.html !== html) {
          t.body.innerHTML = html;
          t.html = html;
        }
        trackMovement(t, d.loc, pos);
        if (t.to[0] !== pos[0] || t.to[1] !== pos[1]) {
          const cur = t.marker.getLngLat();
          t.from = [cur.lng, cur.lat];
          t.to = pos;
          t.start = performance.now();
          animate(t);
        }
      }
      t.tail = d.away ? null : d.user.tail ?? null;
      t.el.style.setProperty('--c', d.user.color);
      t.el.classList.toggle('is-me', !!d.me);
      t.el.classList.toggle('is-away', !!d.away);
      t.el.classList.toggle('is-selected', !!d.selected);
      t.el.style.zIndex = d.selected ? '20' : d.me ? '10' : '1';
    }
  }, [me, friends, myLocation, selected, ready, places]);

  // Места (дом, работа…) — объёмные домики под метками
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const want = new Map(places.map((p) => [`${p.userId}:${p.kind}`, p]));
    for (const [key, m] of placeMarkers.current) {
      if (!want.has(key)) {
        m.remove();
        placeMarkers.current.delete(key);
      }
    }
    for (const [key, p] of want) {
      const owner = p.userId === me?.id ? me : friends[p.userId];
      if (!owner) continue;
      const kind = PLACE_KINDS.find((k) => k.kind === p.kind);
      let m = placeMarkers.current.get(key);
      if (!m) {
        const el = document.createElement('div');
        el.className = 'place-pin';
        el.style.zIndex = '0';
        el.innerHTML = `<img src="${placeIcon(p.kind)}" alt="" draggable="false"/><span>${escapeHtml(
          (p.userId === me?.id ? 'мой ' : `${owner.name.split(' ')[0]}: `) + (kind?.name ?? p.kind)
        )}</span>`;
        // Не загрузилась иконка с сервера — берём вшитую (обработчик в JS: веб-версия запрещает inline-скрипты)
        el.querySelector('img')!.addEventListener('error', (e) => ((e.currentTarget as HTMLImageElement).src = placeLocal(p.kind)), { once: true });
        m = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([p.lng, p.lat]).addTo(map);
        placeMarkers.current.set(key, m);
      } else m.setLngLat([p.lng, p.lat]);
    }
  }, [places, ready, me, friends]);

  // Хвост сыплется только в пути: стоишь — его нет. Частицы живут внутри метки и едут вместе с ней
  useEffect(() => {
    const timer = window.setInterval(() => {
      const map = mapRef.current;
      if (!map || document.visibilityState !== 'visible' || mapHidden) return;
      const now = Date.now();
      for (const t of markers.current.values()) {
        if (!t.tail || t.movingUntil < now) continue;
        emitTail(t, screenDir(map, t));
      }
    }, 110);
    return () => window.clearInterval(timer);
  }, []);

  // Первый раз показываем себя и друзей
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !myLocation) return;
    // Центрируем один раз, и ещё раз — когда примерная точка сменилась на точную
    const precise = myLocation.accuracy <= 1000;
    if (centeredOnce.current === 'precise' || (centeredOnce.current === 'rough' && !precise)) return;
    centeredOnce.current = precise ? 'precise' : 'rough';
    const pts = [myLocation, ...Object.values(friends).map((f) => f.location).filter(Boolean)] as Location[];
    const near = pts.filter((p) => Math.abs(p.lat - myLocation.lat) < 1 && Math.abs(p.lng - myLocation.lng) < 1);
    if (near.length > 1) {
      const b = new maplibregl.LngLatBounds();
      near.forEach((p) => b.extend([p.lng, p.lat]));
      map.fitBounds(b, { padding: framePadding(), maxZoom: 15.5, duration: 1400 });
    } else {
      // Примерная точка (по IP) — показываем город целиком, а не улицу
      const zoom = myLocation.accuracy > 1000 ? 10 : 15;
      map.flyTo({ center: [myLocation.lng, myLocation.lat], zoom, duration: 1400, padding: framePadding() });
    }
  }, [ready, myLocation, friends]);

  // Страница открылась поверх карты: она стеклянная, карта сквозь неё видна, поэтому не прячем её,
  // а только ставим на паузу анимации меток и хвосты (ничего не рисуется зря)
  useEffect(() => {
    if (!hidden) {
      mapHidden = false;
      document.documentElement.classList.remove('map-off');
      return;
    }
    const timer = window.setTimeout(() => {
      mapHidden = true;
      document.documentElement.classList.add('map-off');
    }, 320);
    return () => window.clearTimeout(timer);
  }, [hidden]);

  return <div ref={containerRef} className="absolute inset-0" />;
}
