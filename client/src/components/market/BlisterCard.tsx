import { memo } from 'react';
import { Check } from 'lucide-react';
import { assetFallback } from '@/lib/config';
import type { StickerView } from '@/lib/stickers';

interface Props {
  sticker: StickerView;
  owned: boolean;
  big?: boolean;
  /** Один и тот же обработчик на все карточки: так memo не даёт им перерисовываться при каждом чихе */
  onOpen: (s: StickerView) => void;
}

/** Наклон блистера: у каждого стикера свой, от −5° до 5°, как будто их развесили руками */
export function tiltOf(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return ((Math.abs(h) % 9) - 4) * 1.2;
}

/**
 * Стикер в «блистере»: подвес сверху, пластик с бликами, цена под карточкой.
 * Покачивание — CSS-анимация (на GPU), а не framer-motion: у сотни карточек JS считал бы кадр каждого стикера, даже за экраном.
 * Карточки за экраном браузер не рисует (content-visibility).
 */
export const BlisterCard = memo(function BlisterCard({ sticker, owned, big, onOpen }: Props) {
  const free = sticker.price === 0;
  return (
    <button
      onClick={() => onOpen(sticker)}
      className={`group flex flex-col items-center transition-transform duration-150 active:scale-95 hover:-translate-y-1 ${big ? 'w-[min(66%,280px)] mx-auto' : 'w-full cv-card'}`}
      aria-label={`${sticker.name}${owned ? ', твой' : free ? ', бесплатно' : `, ${sticker.price} звёзд`}`}
    >
      <div className="relative w-full aspect-[0.8]" style={{ transform: `rotate(${tiltOf(sticker.id)}deg)` }}>
        {/* Подвес */}
        <div className="absolute left-[4%] right-[4%] top-0 h-[16%] rounded-t-[22px] bg-gradient-to-b from-[#C9CCD3] to-[#8D9099] shadow-inner">
          <div className="absolute left-1/2 top-[34%] -translate-x-1/2 w-[34%] h-[26%] rounded-full bg-[#000000]/85" />
        </div>
        {/* Пластик */}
        <div
          className="absolute inset-x-0 top-[12%] bottom-0 rounded-[24px] overflow-hidden border border-white/[0.08]"
          style={{
            background:
              'repeating-linear-gradient(115deg, rgba(255,255,255,0.035) 0 2px, transparent 2px 14px), linear-gradient(160deg, #24242B 0%, #111113 55%, #1B1B21 100%)'
          }}
        >
          <div className="absolute -inset-x-10 top-[18%] h-[22%] rotate-[-22deg] bg-gradient-to-r from-transparent via-white/[0.09] to-transparent" />
          <div className="absolute -inset-x-10 top-[62%] h-[10%] rotate-[-22deg] bg-gradient-to-r from-transparent via-white/[0.06] to-transparent" />
          <div className="absolute inset-0 flex items-center justify-center">
            <img
              src={sticker.src}
              data-local={sticker.local}
              onError={assetFallback}
              alt=""
              loading="lazy"
              decoding="async"
              draggable={false}
              className="blister-float w-[72%] drop-shadow-[0_14px_20px_rgba(0,0,0,0.6)]"
              style={{ animationDuration: `${3.4 + (sticker.price % 5) * 0.3}s` }}
            />
          </div>
          {/* Стекло витрины: блик сверху и светлая грань — стикер лежит «за стеклом» */}
          <div className="vitrine" aria-hidden="true" />
        </div>
        {sticker.isNew && !owned && (
          <span className="absolute left-[7%] top-[17%] -rotate-[8deg] px-2.5 py-1 rounded-[10px] bg-gradient-to-r from-glow-a via-white to-glow-b text-black font-display font-extrabold text-[13px] tracking-tight shadow-lg border border-black/20">
            NEW
          </span>
        )}
      </div>
      <span
        className={`mt-2.5 inline-flex items-center gap-1.5 h-9 px-4 rounded-full font-extrabold text-[16px] ${
          owned ? 'bg-mint/15 text-mint' : 'glass-chip text-white'
        }`}
      >
        {owned ? (
          <>
            <Check className="w-4 h-4" strokeWidth={3} /> {free ? 'бесплатно' : 'твой'}
          </>
        ) : (
          <>
            <span aria-hidden="true">⭐</span> {sticker.price}
          </>
        )}
      </span>
    </button>
  );
});

/** Заглушка, пока маркет грузится: серый наклонённый квадрат и полоска цены */
export function BlisterSkeleton({ big, i }: { big?: boolean; i: number }) {
  return (
    <div className={`flex flex-col items-center ${big ? 'w-[min(66%,280px)] mx-auto' : 'w-full'}`}>
      <div className="w-full aspect-[0.8] rounded-[24px] bg-white/[0.09] animate-pulse" style={{ transform: `rotate(${[-4, 5, -3, 4, -5][i % 5]}deg)` }} />
      <div className="mt-2.5 h-9 w-20 rounded-full bg-white/[0.07]" />
    </div>
  );
}
