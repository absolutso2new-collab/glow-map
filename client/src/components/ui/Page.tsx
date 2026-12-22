import { CSSProperties, ReactNode, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft } from 'lucide-react';
import { actions } from '@/lib/store';

export function useIsDesktop() {
  const query = '(min-width: 900px)';
  const [desktop, setDesktop] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const fn = () => setDesktop(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);
  return desktop;
}

/** Высота нижней панели разделов */
export const TABBAR_H = 64;
/** Отступ снизу, чтобы контент не уходил под нижнюю навигацию */
export const TABBAR_SPACE = 'calc(var(--safe-bottom) + 108px)';

interface Props {
  title?: ReactNode;
  /** Кнопки справа от заголовка */
  right?: ReactNode;
  onBack?: () => void;
  children: ReactNode;
  /** Закреплено внизу над навигацией (например, поиск) */
  bottom?: ReactNode;
  /** Свой фон страницы; 'glass' — стекло без цветных свечений (профиль) */
  background?: string;
  /** Без отступа под навигацию (переписка — своё поле ввода) */
  noTabBar?: boolean;
  style?: CSSProperties;
}

/** Ширина карточки страницы на ПК */
export const DESKTOP_PAGE_W = 600;
/** Место под нижнюю панель на ПК */
export const DESKTOP_BOTTOM = 100;

/** Страница вкладки: на телефоне на весь экран, на ПК — карточка по центру поверх затемнённой карты */
export function Page({ title, right, onBack, children, bottom, background, noTabBar, style }: Props) {
  const desktop = useIsDesktop();
  const section = (
    <motion.section
      initial={desktop ? { y: 18, opacity: 0, scale: 0.98 } : { opacity: 0 }}
      animate={desktop ? { y: 0, opacity: 1, scale: 1 } : { opacity: 1 }}
      exit={desktop ? { y: 18, opacity: 0, scale: 0.98 } : { opacity: 0 }}
      transition={{ duration: desktop ? 0.2 : 0.15 }}
      className={`page-glass flex flex-col overflow-hidden text-white ${
        desktop
          ? 'relative pointer-events-auto h-full rounded-[36px] border border-white/[0.07] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.75)]'
          : 'absolute z-30 inset-0'
      }`}
      style={{
        // Свой фон — только если задан явно; иначе стекло из .page-glass, сквозь которое видна карта
        ...(background && background !== 'glass' ? { background, backgroundRepeat: 'no-repeat', backgroundOrigin: 'border-box' } : null),
        width: desktop ? `min(${DESKTOP_PAGE_W}px, 100%)` : undefined,
        ...style
      }}
    >
      {/* Цветные свечения как в Blink: только на обычных страницах (у профиля свой фон) */}
      {!background && (
        <>
          <div className="page-glow-top" />
          {!noTabBar && !desktop && <div className="page-glow-bottom" />}
        </>
      )}
      {(title || right || onBack) && (
        <header className="relative z-[1] shrink-0 flex items-center gap-3 px-5 pb-3" style={{ paddingTop: 'calc(var(--safe-top) + 22px)' }}>
          {onBack && (
            <button onClick={onBack} className="-ml-2 w-11 h-11 rounded-full hover:bg-white/10 flex items-center justify-center" aria-label="Назад">
              <ArrowLeft className="w-6 h-6" />
            </button>
          )}
          {typeof title === 'string' ? <h1 className="page-title text-[clamp(32px,10vw,46px)] flex-1 min-w-0 whitespace-nowrap">{title}</h1> : <div className="flex-1 min-w-0">{title}</div>}
          {right}
        </header>
      )}
      <div className="relative z-[1] flex-1 min-h-0 flex flex-col">{children}</div>
      {bottom && (
        <div className="relative z-[1] shrink-0 px-4 pt-2" style={{ paddingBottom: desktop ? 16 : noTabBar ? 'calc(var(--safe-bottom) + 10px)' : TABBAR_SPACE }}>
          {bottom}
        </div>
      )}
    </motion.section>
  );
  if (!desktop) return section;
  // Центрируем обёрткой: transform самой карточки занят анимацией
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="absolute z-30 inset-0 flex justify-center px-6 pt-6 bg-black/35 pointer-events-auto"
      style={{ paddingBottom: noTabBar ? 24 : DESKTOP_BOTTOM }}
      // Клик по карте сбоку закрывает раздел
      onPointerDown={(e) => e.target === e.currentTarget && actions.setTab('map')}
    >
      {section}
    </motion.div>
  );
}

/** Прокручиваемая часть страницы */
export function PageScroll({ children, className = '', padBottom = true }: { children: ReactNode; className?: string; padBottom?: boolean }) {
  const desktop = useIsDesktop();
  return (
    <div className={`flex-1 overflow-y-auto thin-scroll ${className}`} style={padBottom ? { paddingBottom: desktop ? 28 : TABBAR_SPACE } : undefined}>
      {children}
    </div>
  );
}
