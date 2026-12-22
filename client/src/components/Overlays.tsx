import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { play } from '@/lib/fx';
import { actions, useStore } from '@/lib/store';
import { Avatar } from './ui/Avatar';

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  // Новое уведомление — звук (ошибка — свой); обновление последнего и звук, который только что сыграл, не дублируются
  const seen = useRef(new Set<number>());
  useEffect(() => {
    for (const t of toasts) {
      if (seen.current.has(t.id)) continue;
      seen.current.add(t.id);
      play(t.icon === '⚠️' ? 'error' : 'notify', 0.5);
    }
    if (seen.current.size > 50) seen.current = new Set(toasts.map((t) => t.id));
  }, [toasts]);
  return (
    <div
      className="fixed left-0 right-0 z-[70] flex flex-col items-center gap-2 px-3 pointer-events-none"
      style={{ top: 'calc(var(--safe-top) + 12px)' }}
      role="status"
    >
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.button
            key={t.id}
            layout
            initial={{ y: -40, opacity: 0, scale: 0.9 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: -30, opacity: 0, scale: 0.9 }}
            transition={{ type: 'spring', damping: 24, stiffness: 380 }}
            onClick={() => {
              t.onTap?.();
              actions.dismissToast(t.id);
            }}
            className="pointer-events-auto max-w-[420px] w-full sm:w-auto flex items-center gap-3 pl-2 pr-5 py-2 rounded-full bg-[#17171C]/[0.98] border border-white/[0.08] text-white shadow-float text-left"
          >
            {t.avatar ? (
              <Avatar user={t.avatar} size={38} ring={false} />
            ) : (
              <span className="w-[38px] h-[38px] rounded-full bg-white/10 flex items-center justify-center text-lg">{t.icon ?? '✨'}</span>
            )}
            <span className="min-w-0">
              {t.avatar && <span className="block text-xs font-bold text-white/60 truncate">{t.avatar.name}</span>}
              <span className="block font-bold text-sm line-clamp-2">{t.text}</span>
            </span>
            {(t.n ?? 1) > 1 && <span className="ml-1 shrink-0 px-2 h-6 rounded-full bg-white/10 text-[12px] font-extrabold flex items-center">×{t.n}</span>}
          </motion.button>
        ))}
      </AnimatePresence>
    </div>
  );
}
