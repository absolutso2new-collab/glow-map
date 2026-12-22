import { ReactNode, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, PanInfo, useDragControls, useIsPresent } from 'framer-motion';
import { X } from 'lucide-react';
import { useBackClose } from '@/lib/back';
import { play } from '@/lib/fx';
import { useIsDesktop } from './Page';

interface Props {
  onClose: () => void;
  children: ReactNode;
  title?: ReactNode;
  /** Высота на телефоне: auto — по содержимому, full — почти весь экран */
  size?: 'auto' | 'full';
  /** Без отступов сверху: содержимое (цветная шапка) идёт от края, ручка и крестик лежат поверх неё */
  flush?: boolean;
}

// Сколько шторок открыто на телефоне: пока есть хоть одна, страница позади уменьшена (как в iOS/Blink)
let openSheets = 0;
function holdBackdrop() {
  openSheets++;
  document.documentElement.classList.add('sheet-open');
  return () => {
    openSheets = Math.max(0, openSheets - 1);
    if (!openSheets) document.documentElement.classList.remove('sheet-open');
  };
}

/** Шторка: на телефоне выезжает снизу (смахивается вниз), на ПК — окно по центру */
export function Sheet({ onClose, children, title, size = 'auto', flush }: Props) {
  const desktop = useIsDesktop();
  // Тянуть шторку можно только за шапку — иначе не прокрутить содержимое
  const drag = useDragControls();
  useBackClose(onClose);
  // Звук открытия при появлении, звук закрытия — в момент, когда шторка начала уходить
  const present = useIsPresent();
  useEffect(() => {
    play('open', 0.4);
  }, []);
  useEffect(() => {
    if (!present) play('close', 0.35);
  }, [present]);
  // Страница позади отъезжает, пока шторка открыта, и возвращается сразу, как только шторка поехала вниз
  useEffect(() => {
    if (desktop || !present) return;
    return holdBackdrop();
  }, [desktop, present]);

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.y > 110 || info.velocity.y > 600) onClose();
  };

  const head = flush ? (
    <div className="absolute inset-x-0 top-0 z-20 h-12 touch-none" onPointerDown={(e) => !desktop && drag.start(e)}>
      {!desktop && <div className="absolute left-1/2 top-3 h-1.5 w-11 -translate-x-1/2 rounded-full bg-white/40" />}
      <button onClick={onClose} className="absolute right-4 top-3 w-9 h-9 rounded-full bg-black/35 flex items-center justify-center" aria-label="Закрыть">
        <X className="w-5 h-5" />
      </button>
    </div>
  ) : (
    <div className="shrink-0 px-5 pt-3 touch-none" onPointerDown={(e) => !desktop && drag.start(e)}>
      {!desktop && <div className="mx-auto mb-3 h-1.5 w-11 rounded-full bg-white/20" />}
      {title && (
        <div className="flex items-center justify-between gap-3 mb-2">
          <h2 className="page-title text-[30px]">{title}</h2>
          <button onClick={onClose} className="w-10 h-10 shrink-0 rounded-full bg-white/10 flex items-center justify-center" aria-label="Закрыть">
            <X className="w-5 h-5" />
          </button>
        </div>
      )}
    </div>
  );

  // Через портал: шторка всегда поверх нижней навигации, откуда бы её ни открыли
  return createPortal(
    <>
      <motion.div
        className="fixed inset-0 z-50 bg-black/55"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
      />
      {desktop ? (
        <div className="fixed z-[55] inset-0 flex items-center justify-center p-6 pointer-events-none">
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ type: 'spring', damping: 28, stiffness: 360 }}
            className={`glass-panel pointer-events-auto relative w-[min(500px,100%)] max-h-[88vh] text-white rounded-[34px] flex flex-col overflow-hidden ${flush ? 'pb-5' : 'pt-2 pb-5'}`}
          >
            {head}
            <div className="flex-1 min-h-0 overflow-y-auto thin-scroll">{children}</div>
          </motion.div>
        </div>
      ) : (
        <motion.div
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          exit={{ y: '100%' }}
          transition={{ type: 'tween', duration: 0.42, ease: [0.32, 0.72, 0, 1] }}
          drag="y"
          dragControls={drag}
          dragListener={false}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 0.6 }}
          onDragEnd={onDragEnd}
          className="glass-panel fixed z-[55] inset-x-0 bottom-0 text-white rounded-t-[34px] flex flex-col overflow-hidden"
          style={{ maxHeight: '92%', height: size === 'full' ? '92%' : undefined, paddingBottom: 'calc(var(--safe-bottom) + 18px)' }}
        >
          {head}
          <div className="flex-1 min-h-0 overflow-y-auto thin-scroll">{children}</div>
        </motion.div>
      )}
    </>,
    document.body
  );
}
