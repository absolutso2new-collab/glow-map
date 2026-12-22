import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { giftBackground, giftPaint, giftPattern, type GiftArtVariant, type GiftLookView } from '@/lib/giftArt';

/**
 * Фон NFT-подарка одной строкой для style.background: градиент (светлый тёплый центр, края темнее) + узор из выпавшего
 * символа. Узор — одна готовая картинка из кэша, а не десятки масок, поэтому карточки не тормозят прокрутку.
 */
export function useGiftBackground(look: GiftLookView, variant: GiftArtVariant = 'tile') {
  const { backdrop, symbol } = look;
  const paint = useMemo(() => giftPaint(backdrop), [backdrop.from, backdrop.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const symbolId = symbol?.id ?? null;
  const [pattern, setPattern] = useState<string | null>(() => (symbolId ? giftPattern(symbolId, paint, variant) : null));
  useEffect(() => {
    if (!symbolId) {
      setPattern(null);
      return;
    }
    let alive = true;
    // Из кэша — сразу; иначе рисуется один раз и достаётся всем таким же подаркам
    const hit = giftPattern(symbolId, paint, variant, (url) => alive && setPattern(url));
    setPattern(hit);
    return () => {
      alive = false;
    };
  }, [symbolId, paint, variant]);
  return useMemo(() => giftBackground(look, paint, pattern, variant), [look, paint, pattern, variant]);
}

interface Props {
  look: GiftLookView;
  variant?: GiftArtVariant;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

/** Фон NFT-подарка: цвет или картинка и узор из выпавшего символа */
export function GiftBackdrop({ look, variant = 'hero', className = '', style, children }: Props) {
  const background = useGiftBackground(look, variant);
  // Если позицию задали снаружи (absolute inset-0), relative её не перебивает
  const pos = /\b(absolute|fixed)\b/.test(className) ? '' : 'relative ';
  return (
    <div className={`${pos}overflow-hidden ${className}`} style={{ background, backgroundRepeat: 'no-repeat', ...style }}>
      {children}
    </div>
  );
}
