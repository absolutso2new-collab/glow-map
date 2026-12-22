import { motion } from 'framer-motion';
import { MapPin, MessageCircle, Store, Users } from 'lucide-react';
import { play } from '@/lib/fx';
import { rippleOnPointerDown } from '@/lib/waterRipple';
import { actions, totalUnread, useStore } from '@/lib/store';
import type { Tab } from '@/lib/types';
import { Avatar } from './ui/Avatar';
import { TABBAR_H, useIsDesktop } from './ui/Page';
import { useGlass } from '@/lib/liquidGlass';

/** Розовая «звёздочка» с числом — как наклейка */
export function StarBadge({ n, className = '', small }: { n: number; className?: string; small?: boolean }) {
  const points = Array.from({ length: 24 }, (_, i) => {
    const r = i % 2 ? 41 : 50;
    const a = (Math.PI * 2 * i) / 24 - Math.PI / 2;
    return `${50 + r * Math.cos(a)},${50 + r * Math.sin(a)}`;
  }).join(' ');
  return (
    <motion.span
      key={n}
      initial={{ scale: 0.4, rotate: -30 }}
      animate={{ scale: 1, rotate: 0 }}
      transition={{ type: 'spring', bounce: 0.55 }}
      className={`absolute flex items-center justify-center ${small ? 'w-[26px] h-[26px]' : 'w-9 h-9'} ${className}`}
    >
      <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full" aria-hidden="true">
        <polygon points={points} fill="#FF4FB6" />
      </svg>
      <span className={`relative font-display font-extrabold text-black ${small ? 'text-[11px]' : 'text-[13px]'}`}>{n > 99 ? '99+' : n}</span>
    </motion.span>
  );
}

export function TabBar() {
  const me = useStore((s) => s.me)!;
  const tab = useStore((s) => s.tab);
  const unread = useStore((s) => totalUnread(s.chats));
  const requests = useStore((s) => s.incoming.length);
  const desktop = useIsDesktop();
  const glass = useGlass<HTMLElement>();

  const go = (t: Tab) => {
    // Вибрацию даёт водная волна — в момент касания, а не отпускания
    play('tap', 0.3);
    // Повторное нажатие на открытый раздел возвращает на общую карту
    actions.setTab(t === tab ? 'map' : t);
  };

  const items: { id: Tab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'map', label: 'карта', icon: <MapPin className="w-[30px] h-[30px]" strokeWidth={2.2} /> },
    { id: 'friends', label: 'друзья', icon: <Users className="w-[30px] h-[30px]" strokeWidth={2.2} />, badge: requests },
    { id: 'chats', label: 'чаты', icon: <MessageCircle className="w-[30px] h-[30px]" strokeWidth={2.2} />, badge: unread },
    { id: 'market', label: 'маркет', icon: <Store className="w-[30px] h-[30px]" strokeWidth={2.2} /> },
    // Аватар 30px в кольце 36px: той же высоты, что значки 30px, все в одной строке 36px
    {
      id: 'me',
      label: 'ты',
      icon: (
        <span className={`w-[36px] h-[36px] rounded-full flex items-center justify-center transition-shadow ${tab === 'me' ? 'shadow-[inset_0_0_0_2px_#fff]' : ''}`}>
          <Avatar user={me} size={30} ring={false} shape="circle" />
        </span>
      )
    }
  ];

  return (
    <nav
      ref={glass}
      onPointerDown={rippleOnPointerDown}
      className="glass absolute z-40 flex items-stretch px-1.5 rounded-full bg-[#141419]/[0.96] border border-white/[0.07] shadow-[0_16px_36px_-14px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.05)]"
      style={{
        height: TABBAR_H,
        bottom: desktop ? 'calc(var(--safe-bottom) + 18px)' : 'calc(var(--safe-bottom) + 12px)',
        // По центру и не шире 400px — на широком телефоне панель не растягивается
        left: desktop ? 'calc(50% - 200px)' : 'max(16px, calc(50% - 200px))',
        right: desktop ? 'calc(50% - 200px)' : 'max(16px, calc(50% - 200px))'
      }}
      aria-label="Разделы"
    >
      {items.map((it) => {
        const active = tab === it.id;
        return (
          <motion.button
            key={it.id}
            onClick={() => go(it.id)}
            aria-current={active ? 'page' : undefined}
            aria-label={it.label}
            className={`tab-btn relative flex-1 flex flex-col items-center justify-center transition-colors duration-200 ${
              active ? 'text-white' : 'text-[#7C7C88] hover:text-white/80'
            }`}
          >
            <span className="tab-icon flex items-center justify-center">
            <motion.span
              animate={{ scale: active && it.id !== 'me' ? 1.06 : 1 }}
              transition={{ type: 'spring', damping: 20, stiffness: 420 }}
              className="relative flex items-center justify-center h-[36px]"
              style={{ filter: active ? 'drop-shadow(0 0 7px rgba(255,255,255,0.45))' : 'none' }}
            >
              <span className="relative flex items-center justify-center">
                {it.icon}
                {!!it.badge && <StarBadge n={it.badge} small className="-top-2.5 -right-4" />}
              </span>
            </motion.span>
            </span>
            {/* Место под полоску есть у каждого пункта, поэтому значки стоят на одной высоте */}
            <span className="relative block h-[3px] w-[14px] mt-[6px]">
              {active && (
                <motion.span
                  layoutId="tab-line"
                  data-tab-line
                  transition={{ type: 'spring', damping: 28, stiffness: 380 }}
                  className="absolute inset-0 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.6)]"
                />
              )}
            </span>
          </motion.button>
        );
      })}
    </nav>
  );
}
