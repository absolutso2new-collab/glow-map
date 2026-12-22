import { memo, useMemo } from 'react';
import { assetFallback } from '@/lib/config';
import { giftLook } from '@/lib/giftArt';
import { giftById } from '@/lib/stickers';
import type { ReceivedGift } from '@/lib/types';
import { Avatar } from '../ui/Avatar';
import { useGiftBackground } from './GiftBackdrop';

/** Номер с пробелом между тысячами: #263 182 */
export const serialText = (n: number) => `#${n.toLocaleString('ru-RU').replace(/ | /g, ' ')}`;

/** Тень под предметом: глубокая, чтобы белая кайма стикера не плоскила подарок */
export const GIFT_SHADOW = 'drop-shadow(0 8px 16px rgba(0,0,0,0.38))';

interface Props {
  gift: ReceivedGift;
  onOpen: (g: ReceivedGift) => void;
  /** Номер в очереди появления: первые плитки въезжают по очереди, остальные — сразу */
  index?: number;
}

/**
 * Плитка подарка в профиле, как у коллекционных подарков Telegram: светлый центр и тёмные края, узор тоном темнее
 * фона, подарок с глубокой тенью, номер на угловой ленте, отправитель в круге слева сверху.
 * Обёрнута в memo и не создаёт функций на лету — список из десятков плиток не перерисовывается при прокрутке.
 */
export const GiftCard = memo(function GiftCard({ gift, onOpen, index = 99 }: Props) {
  const item = giftById(gift.gift);
  const look = useMemo(() => giftLook(gift), [gift]);
  const background = useGiftBackground(look, 'tile');
  return (
    <button
      type="button"
      onClick={() => onOpen(gift)}
      aria-label={`Подарок «${item?.name ?? 'подарок'}» №${gift.serial}`}
      className={`gift-tile relative aspect-square overflow-hidden rounded-[18px] flex items-center justify-center active:scale-[0.96] transition-transform duration-150 ${index < 9 ? 'gift-tile-in' : ''}`}
      style={{
        background,
        border: '1px solid rgba(255,255,255,0.10)',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.14)',
        animationDelay: index < 9 ? `${index * 30}ms` : undefined
      }}
    >
      {item && <img src={item.src} data-local={item.local} onError={assetFallback} alt="" loading="lazy" decoding="async" className="relative w-[64%] h-[64%] object-contain" style={{ filter: GIFT_SHADOW }} draggable={false} />}
      <span className="absolute left-2 top-2 rounded-full p-[2px] bg-black/35">
        {gift.from ? <Avatar user={gift.from} size={24} ring={false} /> : <span className="w-6 h-6 rounded-full bg-black/50 flex items-center justify-center text-[12px]">🕶</span>}
      </span>
      <span className="gift-ribbon">{serialText(gift.serial)}</span>
    </button>
  );
});
