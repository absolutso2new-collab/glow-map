import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useMapPlace, weatherIcon } from '@/lib/weather';
import { getMapTheme, MAP_THEME_EVENT, mapIsDark } from '@/lib/mapTheme';
import { useGlass } from '@/lib/liquidGlass';

// Административные слова не нужны в шапке: «Октябрьское сельское поселение» → «Октябрьское» (сервер чистит так же, это — для старых ответов)
const ADMIN = /(^|\s)(городской округ|муниципальный округ|муниципальный район|городское поселение|сельское поселение|сельсовет)(?=\s|$)/gi;
const shortCity = (name: string) => name.replace(ADMIN, ' ').replace(/\s{2,}/g, ' ').trim() || name;

/** Город крупно и погода — в левом верхнем углу карты; это то место, куда смотрит карта */
export function CityHeader() {
  const place = useMapPlace();
  const glass = useGlass<HTMLSpanElement>();
  const [dark, setDark] = useState(mapIsDark(getMapTheme()));
  useEffect(() => {
    const update = () => setDark(mapIsDark(getMapTheme()));
    const t = window.setInterval(update, 5 * 60 * 1000);
    window.addEventListener(MAP_THEME_EVENT, update);
    return () => {
      window.clearInterval(t);
      window.removeEventListener(MAP_THEME_EVENT, update);
    };
  }, []);
  const ink = dark ? 'text-white' : 'text-black';
  return (
    <div className="absolute z-10 left-5 right-24 pointer-events-none" style={{ top: 'calc(var(--safe-top) + 18px)' }}>
      <AnimatePresence mode="wait" initial={false}>
        {place && (
          <motion.div key={place.city} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: 0.22 }}>
            <h2
              className={`page-title block max-w-[70vw] truncate leading-[1.2] underline decoration-[3px] underline-offset-[6px] ${ink}`}
              // Длинное название не раздувается на пол-экрана: размер по ширине окна, не крупнее 32px, лишнее — многоточием
              style={{ fontSize: 'clamp(22px, 3.5vw, 32px)', textShadow: dark ? '0 2px 12px rgba(0,0,0,.6)' : '0 2px 14px rgba(255,255,255,.9)' }}
              title={shortCity(place.city)}
            >
              {shortCity(place.city)}
            </h2>
            {place.temp != null && (
              <span ref={glass} className={`glass relative mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full backdrop-blur font-extrabold text-[17px] ${dark ? 'bg-black/50 text-white' : 'bg-white/80 text-black'}`}>
                <span>{weatherIcon(place.code)}</span>
                {place.temp > 0 ? '+' : ''}
                {place.temp} °C
              </span>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
