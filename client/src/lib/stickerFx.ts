import type { TargetAndTransition, Transition } from 'framer-motion';
import type { Anim } from './types';

/** Собственное движение стикера: проигрывается в маркете, в чате и в центре бампа */
export function stickerMotion(anim: Anim): { animate: TargetAndTransition; transition: Transition } {
  switch (anim) {
    case 'bounce':
      return { animate: { y: [0, -40, 0, -18, 0], scaleY: [1, 1.05, 0.88, 1.03, 1] }, transition: { duration: 0.9, ease: 'easeOut' } };
    case 'spin':
      return { animate: { rotate: [0, 360], scale: [1, 1.15, 1] }, transition: { duration: 0.9, ease: 'easeInOut' } };
    case 'wobble':
      return { animate: { rotate: [0, -16, 13, -9, 5, 0] }, transition: { duration: 1, ease: 'easeInOut' } };
    case 'shake':
      return { animate: { x: [0, -12, 12, -10, 10, -5, 0], rotate: [0, -4, 4, -3, 3, 0, 0] }, transition: { duration: 0.8 } };
    case 'pulse':
      return { animate: { scale: [1, 1.28, 1, 1.16, 1] }, transition: { duration: 1, ease: 'easeInOut' } };
    case 'float':
      return { animate: { y: [0, -18, 0, -10, 0], rotate: [0, 4, -3, 2, 0] }, transition: { duration: 1.6, ease: 'easeInOut' } };
    case 'flip':
      return { animate: { rotateY: [0, 360], scale: [1, 1.12, 1] }, transition: { duration: 1, ease: 'easeInOut' } };
    case 'boom':
      return { animate: { scale: [0.4, 1.5, 0.92, 1.05, 1], rotate: [0, -8, 6, 0, 0] }, transition: { duration: 0.9, ease: 'easeOut' } };
  }
}
