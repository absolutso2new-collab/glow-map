import { useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { RefreshCw } from 'lucide-react';
import { useBackClose } from '@/lib/back';
import { buzz } from '@/lib/fx';
import { hexToHsl, hslToHex } from '@/lib/theme';

const SIZE = 300;
const R = SIZE / 2;
const LIGHT = 0.56;

interface Props {
  colors: string[];
  onChange: (colors: string[]) => void;
  onCancel: () => void;
  onSave: () => void;
  saving: boolean;
}

/** Цветовой круг с тремя точками: угол — оттенок, расстояние от центра — насыщенность */
export function ColorWheel({ colors, onChange, onCancel, onSave, saving }: Props) {
  const wheel = useRef<HTMLDivElement>(null);
  const dragging = useRef<number | null>(null);
  useBackClose(onCancel);

  const pick = (i: number, clientX: number, clientY: number) => {
    const rect = wheel.current!.getBoundingClientRect();
    const dx = clientX - (rect.left + rect.width / 2);
    const dy = clientY - (rect.top + rect.height / 2);
    const hue = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
    const sat = Math.max(0.2, Math.min(1, Math.hypot(dx, dy) / (rect.width / 2)));
    const next = [...colors];
    next[i] = hslToHex(hue, sat, LIGHT);
    onChange(next);
  };

  const shuffle = () => {
    const base = Math.random() * 360;
    buzz('light');
    onChange([0, 120 + Math.random() * 40, 220 + Math.random() * 40].map((off) => hslToHex((base + off) % 360, 0.75 + Math.random() * 0.25, LIGHT)));
  };

  return createPortal(
    <motion.div
      initial={{ y: 40, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: 40, opacity: 0 }}
      className="fixed inset-x-0 bottom-0 z-[56] flex flex-col items-center pb-6 pt-24 bg-gradient-to-t from-black via-black/85 to-transparent"
      style={{ paddingBottom: 'calc(var(--safe-bottom) + 24px)' }}
    >
      <div
        ref={wheel}
        className="relative rounded-full touch-none shadow-[0_0_60px_rgba(0,0,0,0.6)]"
        style={{
          width: SIZE,
          height: SIZE,
          background: 'radial-gradient(circle, rgba(140,140,150,1) 0%, rgba(140,140,150,0) 62%), conic-gradient(from 0deg, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)'
        }}
        onPointerMove={(e) => dragging.current !== null && pick(dragging.current, e.clientX, e.clientY)}
        onPointerUp={() => (dragging.current = null)}
        onPointerCancel={() => (dragging.current = null)}
      >
        {colors.map((c, i) => {
          const [h, s] = hexToHsl(c);
          const rad = (h * Math.PI) / 180;
          const dist = Math.max(0.2, s) * (R - 6);
          return (
            <span
              key={i}
              role="slider"
              aria-label={`Цвет ${i + 1}`}
              aria-valuenow={Math.round(h)}
              className="absolute w-11 h-11 -ml-[22px] -mt-[22px] rounded-full border-[4px] border-white shadow-lg cursor-grab active:cursor-grabbing"
              style={{ left: R + dist * Math.sin(rad), top: R - dist * Math.cos(rad), background: c }}
              onPointerDown={(e) => {
                dragging.current = i;
                (e.currentTarget.parentElement as HTMLElement).setPointerCapture(e.pointerId);
                buzz('light');
              }}
            />
          );
        })}
        {/* Центрируем обёрткой: transform кнопки занят анимацией нажатия */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <motion.button
            whileTap={{ scale: 0.9, rotate: 90 }}
            onClick={shuffle}
            className="pointer-events-auto w-[104px] h-[104px] rounded-full bg-black border-[4px] border-white text-white flex items-center justify-center"
            aria-label="Случайные цвета"
          >
            <RefreshCw className="w-10 h-10" strokeWidth={2.6} />
          </motion.button>
        </div>
      </div>

      <div className="mt-8 w-full max-w-[420px] px-5 grid grid-cols-2 gap-3">
        <button onClick={onCancel} className="h-14 rounded-[24px] bg-[#2C2C2E] font-extrabold uppercase">
          отменить
        </button>
        <button onClick={onSave} disabled={saving} className="h-14 rounded-[24px] bg-white text-black font-extrabold uppercase disabled:opacity-60">
          {saving ? '…' : 'сохранить'}
        </button>
      </div>
    </motion.div>,
    document.body
  );
}
