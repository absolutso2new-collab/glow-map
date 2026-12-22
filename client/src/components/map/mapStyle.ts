import type maplibregl from 'maplibre-gl';
import type { Palette } from '@/lib/mapTheme';

export const STYLE_URL = 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json';

// Конфетная палитра поверх CARTO Voyager: днём — пастель, ночью — глубокий виноград
const DAY = {
  land: '#F4F1FF',
  landcover: '#E3F7E9',
  park: '#CFF3DB',
  residential: '#EFEBFF',
  water: '#9ED8FF',
  building: '#E6E0FA',
  buildingTop: '#EFEAFF',
  roadFill: '#FFFFFF',
  roadMajor: '#FFE7A3',
  roadCase: '#DCD5F5',
  label: '#4A4370',
  halo: '#FFFFFF'
};

type Colors = typeof DAY;

const NIGHT: Colors = {
  land: '#15151B',
  landcover: '#181B20',
  park: '#16241F',
  residential: '#181820',
  water: '#0A1626',
  building: '#1E1E27',
  buildingTop: '#24242F',
  roadFill: '#30303D',
  roadMajor: '#4A476E',
  roadCase: '#0F0F14',
  label: '#9D9BB8',
  halo: '#0D0D12'
};

// Другие тёмные палитры (вкладка «дизайн» в настройках)
const GRAPHITE: Colors = {
  land: '#141416', landcover: '#17181A', park: '#18201C', residential: '#17171A', water: '#0B0D11',
  building: '#202024', buildingTop: '#26262B', roadFill: '#2C2C30', roadMajor: '#48484E', roadCase: '#0E0E10',
  label: '#8E8E93', halo: '#0B0B0D'
};
const OCEAN: Colors = {
  land: '#0E1822', landcover: '#0F1C25', park: '#0F2626', residential: '#101B26', water: '#051C33',
  building: '#152433', buildingTop: '#1A2B3C', roadFill: '#1D3044', roadMajor: '#2F6E9E', roadCase: '#08121B',
  label: '#8DB4D2', halo: '#07111A'
};
const GRAPE: Colors = {
  land: '#1A1128', landcover: '#1C1430', park: '#1B2430', residential: '#1E142E', water: '#110A2C',
  building: '#261A3A', buildingTop: '#2D1F45', roadFill: '#2E2148', roadMajor: '#7547D1', roadCase: '#120B1E',
  label: '#B9A6E6', halo: '#0F0919'
};
const FOREST: Colors = {
  land: '#0F1A14', landcover: '#112018', park: '#133824', residential: '#121D16', water: '#081D2B',
  building: '#18261D', buildingTop: '#1D2E23', roadFill: '#22372A', roadMajor: '#3E8F5E', roadCase: '#0A120D',
  label: '#9CC7A8', halo: '#09110C'
};
const ROSE: Colors = {
  land: '#1E1218', landcover: '#22141B', park: '#1F2420', residential: '#21131A', water: '#160B1E',
  building: '#2B1822', buildingTop: '#331C28', roadFill: '#35202B', roadMajor: '#C2437F', roadCase: '#140A0F',
  label: '#E3A6C4', halo: '#12080D'
};

export const PALETTES: Record<Palette, Colors> = { night: NIGHT, graphite: GRAPHITE, ocean: OCEAN, grape: GRAPE, forest: FOREST, rose: ROSE, light: DAY };

function safe(fn: () => void) {
  try {
    fn();
  } catch {
    /* слоя нет в этой версии стиля */
  }
}

// ---------- 3D-здания ----------

const EXTRUSION_ID = 'glow-buildings-3d';
/** Вид сверху плоские здания, с этого зума они вырастают в объём (плавно: высота 0 -> полная за один уровень зума) */
export const BUILDINGS_3D_ZOOM = 15;
/** Наклон камеры при максимальном зуме и ручной предел */
export const AUTO_PITCH = 45;
export const MAX_PITCH = 60;

/** Высота здания в метрах: тег render_height / height из векторных тайлов, иначе невысокий дом (9 м); не ниже 3 м */
const HEIGHT = ['max', 3, ['to-number', ['coalesce', ['get', 'render_height'], ['get', 'height'], 9]]] as const;
const MIN_HEIGHT = ['to-number', ['coalesce', ['get', 'render_min_height'], ['get', 'min_height'], 0]] as const;

/** Ночью — графит с фиолетовым оттенком (стиль ночного Blink), в остальных темах — оттенки палитры */
function extrusionColor(p: Colors, palette: Palette) {
  const [low, high] = palette === 'night' ? ['#1d1d2c', '#292640'] : [p.building, p.buildingTop];
  return ['interpolate', ['linear'], HEIGHT, 0, low, 120, high] as unknown as maplibregl.ExpressionSpecification;
}

/**
 * Объёмный слой зданий OpenStreetMap (fill-extrusion): рисуется видеочипом, поэтому не тормозит карту.
 * Берёт тот же векторный источник, что и плоские здания стиля; подписи остаются поверх зданий.
 */
function paintBuildings3d(map: maplibregl.Map, p: Colors, palette: Palette) {
  const color = extrusionColor(p, palette);
  // Плоские здания стиля (и «building-top» со сдвигом — подделка объёма) на масштабах 3D не рисуем: иначе дом двоится
  for (const id of ['building', 'building-top']) {
    if (map.getLayer(id)) safe(() => map.setLayerZoomRange(id, 13, BUILDINGS_3D_ZOOM));
  }
  if (map.getLayer(EXTRUSION_ID)) {
    safe(() => map.setPaintProperty(EXTRUSION_ID, 'fill-extrusion-color', color));
    return;
  }
  const flat = map.getLayer('building') as unknown as { source?: string; sourceLayer?: string } | undefined;
  if (!flat?.source || !flat.sourceLayer) return; // в стиле нет зданий
  const layers = map.getStyle()?.layers ?? [];
  const labels = layers.find((l) => l.type === 'symbol')?.id;
  const filter = map.getFilter('building');
  safe(() =>
    map.addLayer(
      {
        id: EXTRUSION_ID,
        type: 'fill-extrusion',
        source: flat.source!,
        'source-layer': flat.sourceLayer!,
        minzoom: BUILDINGS_3D_ZOOM,
        ...(filter ? { filter } : {}),
        paint: {
          'fill-extrusion-color': color,
          // Высота растёт вместе с зумом: на 15-м уровне дома ещё плоские, на 16-м — в полный рост
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], BUILDINGS_3D_ZOOM, 0, BUILDINGS_3D_ZOOM + 1, HEIGHT] as unknown as maplibregl.ExpressionSpecification,
          'fill-extrusion-base': ['interpolate', ['linear'], ['zoom'], BUILDINGS_3D_ZOOM, 0, BUILDINGS_3D_ZOOM + 1, MIN_HEIGHT] as unknown as maplibregl.ExpressionSpecification,
          // Непрозрачный: иначе сквозь стены просвечивают дороги и границы
          'fill-extrusion-opacity': 1,
          'fill-extrusion-vertical-gradient': true
        }
      },
      labels
    )
  );
}

export function paintCandy(map: maplibregl.Map, palette: Palette) {
  const p = PALETTES[palette] ?? NIGHT;
  const layers = map.getStyle()?.layers ?? [];
  paintBuildings3d(map, p, palette);
  for (const layer of layers) {
    const id = layer.id;
    if (layer.type === 'background') safe(() => map.setPaintProperty(id, 'background-color', p.land));
    else if (id === 'landcover') safe(() => map.setPaintProperty(id, 'fill-color', p.landcover));
    else if (id.startsWith('park')) safe(() => map.setPaintProperty(id, 'fill-color', p.park));
    else if (id.startsWith('landuse')) safe(() => map.setPaintProperty(id, 'fill-color', p.residential));
    else if (id === 'water') safe(() => map.setPaintProperty(id, 'fill-color', p.water));
    else if (id === 'water_shadow') safe(() => map.setPaintProperty(id, 'fill-color', p.water));
    else if (id === 'waterway') safe(() => map.setPaintProperty(id, 'line-color', p.water));
    else if (id === 'building') {
      safe(() => map.setPaintProperty(id, 'fill-color', p.building));
      safe(() => map.setPaintProperty(id, 'fill-outline-color', p.roadCase));
    } else if (id === 'building-top') {
      safe(() => map.setPaintProperty(id, 'fill-color', p.buildingTop));
      safe(() => map.setPaintProperty(id, 'fill-outline-color', p.roadCase));
    } else if (layer.type === 'line' && /(_path|^rail)/.test(id)) safe(() => map.setPaintProperty(id, 'line-color', p.roadCase));
    else if (layer.type === 'line' && /_case/.test(id)) safe(() => map.setPaintProperty(id, 'line-color', p.roadCase));
    else if (layer.type === 'line' && /(mot|trunk|pri)_fill/.test(id)) safe(() => map.setPaintProperty(id, 'line-color', p.roadMajor));
    else if (layer.type === 'line' && /_fill/.test(id)) safe(() => map.setPaintProperty(id, 'line-color', p.roadFill));
    else if (layer.type === 'symbol') {
      safe(() => map.setPaintProperty(id, 'text-color', p.label));
      safe(() => map.setPaintProperty(id, 'text-halo-color', p.halo));
    }
  }
}
