import { useEffect, useState } from 'react';
import { motion, useAnimationControls } from 'framer-motion';
import { play } from '@/lib/fx';
import { stickerMotion } from '@/lib/stickerFx';
import type { StickerView } from '@/lib/stickers';

interface Props {
  sticker: StickerView;
  size: number;
  /** Сыграть анимацию (и звук, если sound) сразу при появлении */
  autoplay?: boolean;
  sound?: boolean;
  /** Нажатие повторяет анимацию и звук */
  interactive?: boolean;
  className?: string;
}

/** Стикер со своей анимацией и звуком */
export function StickerImg({ sticker, size, autoplay, sound = true, interactive = true, className = '' }: Props) {
  const controls = useAnimationControls();
  // С сервера → копия из сборки → звезда
  const [fallback, setFallback] = useState(0);

  const run = () => {
    const { animate, transition } = stickerMotion(sticker.anim);
    void controls.start({ ...animate, transition });
    if (sound) play(sticker.sound, 0.55);
  };

  useEffect(() => {
    if (autoplay) run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoplay, sticker.id]);

  return (
    <motion.img
      animate={controls}
      src={fallback === 0 ? sticker.src : fallback === 1 ? sticker.local : './stickers/star.png'}
      onError={() => setFallback((f) => Math.min(2, f + 1))}
      alt={sticker.name}
      draggable={false}
      onClick={interactive ? run : undefined}
      className={`drop-shadow-[0_10px_18px_rgba(0,0,0,0.45)] select-none ${interactive ? 'cursor-pointer' : ''} ${className}`}
      style={{ width: size, height: size, transformPerspective: 600 }}
    />
  );
}
