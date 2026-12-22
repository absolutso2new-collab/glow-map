import { useState } from 'react';
import { motion } from 'framer-motion';
import { Sparkles } from 'lucide-react';
import { play } from '@/lib/fx';
import { useStore } from '@/lib/store';
import { HALO_COLORS, liquidRefraction, setDesign, useDesign } from '@/lib/design';
import { getMapTheme, setMapTheme, type MapTheme } from '@/lib/mapTheme';
import { PALETTES } from '../map/mapStyle';

const THEMES: { id: MapTheme; name: string }[] = [
  { id: 'night', name: 'ночь' },
  { id: 'graphite', name: 'графит' },
  { id: 'ocean', name: 'океан' },
  { id: 'grape', name: 'виноград' },
  { id: 'forest', name: 'лес' },
  { id: 'rose', name: 'роза' },
  { id: 'light', name: 'светлая' },
  { id: 'auto', name: 'по времени' }
];

/** Кусочек карты в цветах палитры: земля, вода, парк и две дороги */
function MapSwatch({ id }: { id: MapTheme }) {
  if (id === 'auto') {
    return (
      <span className="flex w-full h-full">
        <span className="flex-1 overflow-hidden"><MapSwatch id="light" /></span>
        <span className="flex-1 overflow-hidden"><MapSwatch id="night" /></span>
      </span>
    );
  }
  const p = PALETTES[id];
  return (
    <svg viewBox="0 0 64 48" className="w-full h-full block" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="64" height="48" fill={p.land} />
      <path d="M0 34 Q18 26 30 36 T64 30 V48 H0Z" fill={p.water} />
      <rect x="40" y="6" width="16" height="12" rx="3" fill={p.park} />
      <path d="M-2 14 L66 22" stroke={p.roadMajor} strokeWidth="4" />
      <path d="M22 -2 L28 50" stroke={p.roadFill} strokeWidth="3" />
    </svg>
  );
}

/** Вкладка «дизайн»: цвет карты, ореол вокруг моей метки и liquid glass */
export function DesignTab() {
  const me = useStore((s) => s.me)!;
  const design = useDesign();
  const [theme, setTheme] = useState<MapTheme>(getMapTheme());

  return (
    <div>
      <p className="mt-2 text-[19px] font-extrabold">цвет карты</p>
      <div className="mt-3 grid grid-cols-4 gap-2.5">
        {THEMES.map((t) => (
          <button
            key={t.id}
            onClick={() => {
              setTheme(t.id);
              setMapTheme(t.id);
              play('tap', 0.3);
            }}
            aria-pressed={theme === t.id}
            aria-label={`Карта «${t.name}»`}
            className="flex flex-col items-center gap-1"
          >
            <span className={`w-full aspect-[4/3] rounded-[16px] p-[3px] ${theme === t.id ? 'bg-gradient-to-b from-glow-a to-glow-b' : 'bg-white/[0.08]'}`}>
              <span className="block w-full h-full rounded-[13px] overflow-hidden">
                <MapSwatch id={t.id} />
              </span>
            </span>
            <span className={`text-[12px] font-extrabold ${theme === t.id ? 'text-white' : 'text-mute'}`}>{t.name}</span>
          </button>
        ))}
      </div>

      <p className="mt-6 text-[19px] font-extrabold">ореол</p>
      <p className="text-sm font-bold text-mute">свечение вокруг твоей метки на карте</p>
      <div className="mt-3 flex flex-wrap gap-3">
        <HaloDot color={me.color} label="как профиль" active={!design.halo} onClick={() => setDesign({ halo: null })} profile />
        {HALO_COLORS.map((c) => (
          <HaloDot key={c} color={c} label={c} active={design.halo === c} onClick={() => setDesign({ halo: c })} />
        ))}
      </div>

      <button
        onClick={() => {
          setDesign({ liquid: !design.liquid });
          play('tap', 0.3);
        }}
        className="mt-6 w-full flex items-center gap-4 py-3.5 text-left"
      >
        <Sparkles className="w-7 h-7 shrink-0" />
        <span className="flex-1 min-w-0">
          <span className="block text-[19px] font-extrabold">liquid glass</span>
          <span className="block text-sm font-bold text-mute">
            {liquidRefraction ? 'стеклянные кнопки и панель: карта под ними преломляется' : 'стеклянные кнопки и панель (в этом браузере — без преломления)'}
          </span>
        </span>
        <Toggle on={design.liquid} />
      </button>
    </div>
  );
}

function Toggle({ on }: { on: boolean }) {
  return (
    <span className={`w-14 h-8 shrink-0 rounded-full p-1 transition-colors ${on ? 'bg-gradient-to-r from-glow-a to-glow-b' : 'bg-white/15'}`}>
      <motion.span layout className={`block w-6 h-6 rounded-full bg-white shadow ${on ? 'ml-auto' : ''}`} />
    </span>
  );
}

function HaloDot({ color, label, active, onClick, profile }: { color: string; label: string; active: boolean; onClick: () => void; profile?: boolean }) {
  return (
    <button
      onClick={() => {
        onClick();
        play('tap', 0.3);
      }}
      aria-pressed={active}
      aria-label={profile ? 'Ореол цвета профиля' : `Ореол ${label}`}
      title={profile ? label : undefined}
      className={`relative w-11 h-11 rounded-full flex items-center justify-center transition-transform ${active ? 'scale-110' : ''}`}
      style={{ boxShadow: active ? `0 0 0 3px #000, 0 0 0 5px ${color}, 0 0 18px 2px ${color}` : undefined }}
    >
      <span className="absolute inset-0 rounded-full" style={{ background: color }} />
      {profile && <span className="relative text-[10px] font-extrabold text-black/70">я</span>}
    </button>
  );
}
