import { CSSProperties, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, ChevronRight, Loader2, Plus, QrCode } from 'lucide-react';
import { api } from '@/lib/api';
import { assetFallback, mediaUrl } from '@/lib/config';
import { plural } from '@/lib/format';
import { catalog, isOwned } from '@/lib/stickers';
import { actions, useStore } from '@/lib/store';
import { themeColors } from '@/lib/theme';
import type { Post, ReceivedGift, User } from '@/lib/types';
import { compressImage, pickFile } from '@/lib/media';
import { play } from '@/lib/fx';
import { GiftCard } from '../market/GiftCard';
import { GiftDetail, useGifts } from '../market/Presents';
import { Avatar } from '../ui/Avatar';
import { Sheet } from '../ui/Sheet';
import { TABBAR_SPACE, useIsDesktop } from '../ui/Page';
import { lazyNamed } from '@/lib/lazy';

const AvatarViewer = lazyNamed(() => import('./AvatarViewer'), 'AvatarViewer');

/** Публикации человека (свои или друга); обновляются, когда друг выложил новую */
export function usePosts(userId: string) {
  const [posts, setPosts] = useState<Post[] | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .postsOf(userId)
        .then((r) => alive && setPosts(r.posts))
        .catch(() => alive && setPosts((p) => p ?? []));
    void load();
    const onEvent = (e: Event) => (e as CustomEvent).detail === userId && void load();
    window.addEventListener('glow:posts', onEvent);
    window.addEventListener('glow:posts-mine', load);
    return () => {
      alive = false;
      window.removeEventListener('glow:posts', onEvent);
      window.removeEventListener('glow:posts-mine', load);
    };
  }, [userId]);
  return { posts, reload: () => window.dispatchEvent(new Event('glow:posts-mine')) };
}

type TabId = 'posts' | 'gifts' | 'stickers';

interface Props {
  user: User;
  isMe?: boolean;
  /** «в сети», «был(а) 5 минут назад» */
  status: string;
  online?: boolean;
  /** Живой предпросмотр цветов (редактор цветов) */
  colors?: string[];
  onBack: () => void;
  /** Кнопки справа вверху */
  topRight?: ReactNode;
  /** Блок под обложкой: действия с другом */
  actionsRow?: ReactNode;
  /** Дополнительные строки в карточке сведений */
  infoExtra?: ReactNode;
  onQr?: () => void;
  footer?: ReactNode;
}

const PIN = 'calc(var(--safe-top) + 112px)';

/** #rrggbb → rgba с прозрачностью */
function tint(hex: string, a: number) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return `color-mix(in srgb, ${hex} ${Math.round(a * 100)}%, transparent)`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** Профиль в духе Telegram: обложка с аватаром сворачивается при прокрутке, сведения, вкладки «публикации / подарки / стикеры» */
export function ProfileView({ user, isMe, status, online, colors, onBack, topRight, actionsRow, infoExtra, onQr, footer }: Props) {
  const desktop = useIsDesktop();
  const cover = desktop ? 360 : 340;
  const root = useRef<HTMLDivElement>(null);
  const market = useStore((s) => s.market);
  const stars = useStore((s) => s.me?.stars ?? 0);
  const friendsCount = useStore((s) => Object.keys(s.friends).length);
  const [tab, setTab] = useState<TabId>('posts');
  const [gift, setGift] = useState<ReceivedGift | null>(null);
  const [post, setPost] = useState<Post | null>(null);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [adding, setAdding] = useState<{ dataUrl: string } | null>(null);
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const { posts, reload } = usePosts(user.id);
  // Тот же хук, что и у остальных списков подарков: одна загрузка и одна подписка на обновления
  const gifts = useGifts(user.id);

  const src = mediaUrl(user.avatar);
  const [ca, cb, cc] = colors ?? themeColors(user);
  // Обложка: цвета держатся до самого низа, затемнение для подписи накладывается отдельно
  const gradient = `radial-gradient(95% 85% at 0% 0%, ${ca} 0%, transparent 72%), radial-gradient(95% 85% at 100% 6%, ${cc} 0%, transparent 72%), radial-gradient(80% 70% at 50% 62%, ${cb} 0%, transparent 78%), #15131f`;
  // Под обложкой (её закрывает фото) цвета профиля светятся размытыми пятнами за карточкой сведений и вкладками
  const ambient = [
    `radial-gradient(62% 30% at 6% 26%, ${tint(ca, 0.55)} 0%, transparent 72%)`,
    `radial-gradient(60% 30% at 96% 34%, ${tint(cc, 0.5)} 0%, transparent 72%)`,
    `radial-gradient(80% 32% at 50% 60%, ${tint(cb, 0.38)} 0%, transparent 74%)`
  ].join(', ');
  // Сверху свечение проявляется плавно — без шва на границе с обложкой
  const ambientMask = 'linear-gradient(to bottom, transparent 0, #000 90px, #000 75%, transparent 100%)';
  // Карточка полупрозрачная, грань и тень окрашены теми же цветами
  const card: CSSProperties = {
    border: '1px solid transparent',
    background: `linear-gradient(180deg, rgba(24,24,30,0.74), rgba(16,16,20,0.84)) padding-box, linear-gradient(135deg, ${tint(ca, 0.6)}, ${tint(cb, 0.22)} 50%, ${tint(cc, 0.55)}) border-box`,
    backgroundRepeat: 'no-repeat',
    boxShadow: `0 22px 60px -26px ${tint(cb, 0.75)}, 0 0 34px -14px ${tint(ca, 0.5)}, inset 0 1px 0 rgba(255,255,255,0.07)`
  };
  const days = Math.max(1, Math.ceil((Date.now() - user.createdAt) / 86400000));
  const ownedStickers = isMe ? catalog(market).filter((s) => isOwned(s, market)) : [];

  // Обложка сворачивается по мере прокрутки: --p от 0 до 1. Прокручивается сам контейнер (родной scrollTop), а прогресс
  // шапки считается раз в кадр и пишется прямо в CSS-переменную узла — без ререндеров React и без preventDefault,
  // поэтому список подарков крутится до конца в любом браузере: мышью, тачпадом и пальцем
  // Вкладки прозрачные, пока не прилипли (видно свечение), и стеклянные, когда под ними едет содержимое
  const tabsBar = useRef<HTMLDivElement>(null);
  const frame = useRef(0);
  const pinPx = useRef<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const sync = useCallback(() => {
    frame.current = 0;
    const el = box.current;
    const bar = tabsBar.current;
    if (!el) return;
    // Сначала читаем вёрстку, потом пишем стили — без лишнего пересчёта
    const top = el.scrollTop;
    let stuck = false;
    if (bar) {
      if (pinPx.current === null) pinPx.current = parseFloat(getComputedStyle(bar).top) || 0;
      stuck = bar.getBoundingClientRect().top - el.getBoundingClientRect().top <= pinPx.current + 1;
    }
    // На iPhone при оттягивании вниз scrollTop < 0: без нижней границы фото сжималось, а имя уезжало за левый край
    const p = Math.max(0, Math.min(1, top / (cover - 112)));
    root.current?.style.setProperty('--p', String(p));
    if (bar && (bar.dataset.stuck === '1') !== stuck) bar.dataset.stuck = stuck ? '1' : '0';
  }, [cover]);
  const onScroll = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(sync);
  }, [sync]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const openGift = useCallback((g: ReceivedGift) => setGift(g), []);

  const addPhoto = async () => {
    const file = await pickFile('image/*');
    if (!file) return;
    try {
      const { dataUrl } = await compressImage(file, 1600);
      setCaption('');
      setAdding({ dataUrl });
    } catch (e) {
      actions.toast({ text: (e as Error).message, icon: '⚠️' });
    }
  };

  const publish = async () => {
    if (!adding) return;
    setBusy(true);
    try {
      await api.addPost(adding.dataUrl, caption.trim());
      setAdding(null);
      reload();
      play('pop', 0.5);
      actions.toast({ text: 'Опубликовано — друзья увидят в твоём профиле', icon: '🖼' });
    } catch (e) {
      actions.toast({ text: (e as Error).message, icon: '⚠️' });
    } finally {
      setBusy(false);
    }
  };

  const removePost = async (p: Post) => {
    setPost(null);
    try {
      await api.removePost(p.id);
      reload();
    } catch (e) {
      actions.toast({ text: (e as Error).message, icon: '⚠️' });
    }
  };

  const tabs: { id: TabId; label: string; n?: number }[] = [
    { id: 'posts', label: 'публикации', n: posts?.length },
    { id: 'gifts', label: 'подарки', n: gifts?.length },
    ...(isMe ? [{ id: 'stickers' as TabId, label: 'стикеры', n: ownedStickers.length }] : [])
  ];

  return (
    <div ref={root} className="relative flex-1 min-h-0 flex flex-col" style={{ '--p': 0 } as CSSProperties}>
      {/* Кнопки поверх обложки */}
      <div className="absolute z-30 left-4 right-4 flex items-center justify-between pointer-events-none" style={{ top: 'calc(var(--safe-top) + 14px)' }}>
        <button onClick={onBack} aria-label="Назад" className="pointer-events-auto w-11 h-11 rounded-full bg-black/40 backdrop-blur-md border border-white/10 flex items-center justify-center">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="pointer-events-auto flex items-center gap-2">{topRight}</div>
      </div>

      <div ref={box} onScroll={onScroll} className="flex-1 min-h-0 overflow-y-auto overscroll-y-none thin-scroll" style={{ paddingBottom: desktop ? 28 : TABBAR_SPACE, WebkitOverflowScrolling: 'touch' } as CSSProperties}>
        {/* Обложка: прилипает так, что остаётся видна нижняя полоса с именем */}
        <div className="sticky z-10 overflow-hidden" style={{ height: cover, top: `calc(${PIN} - ${cover}px)`, background: gradient, backgroundRepeat: 'no-repeat', backgroundOrigin: 'border-box' }}>
          {src ? (
            <div className="absolute inset-0 cursor-zoom-in" style={{ transform: 'scale(calc(1 + var(--p) * 0.12))' }} onClick={() => setAvatarOpen(true)} role="button" aria-label="Все аватарки">
              <motion.img src={src} alt="" draggable={false} className="w-full h-full object-cover" initial={{ scale: 1.3 }} animate={{ scale: 1 }} transition={{ duration: 0.7, ease: [0.2, 0.8, 0.2, 1] }} />
            </div>
          ) : (
            <div className="absolute inset-x-0 flex justify-center" style={{ top: 'calc(var(--safe-top) + 62px)', opacity: 'calc(1 - var(--p) * 1.6)', transform: 'translateY(calc(var(--p) * -26px))' } as CSSProperties}>
              <motion.div initial={{ scale: 0.55, rotate: -14, opacity: 0 }} animate={{ scale: 1, rotate: -3, opacity: 1 }} transition={{ type: 'spring', damping: 14, stiffness: 160 }} className="drop-shadow-[0_22px_40px_rgba(0,0,0,0.45)]">
                <Avatar user={user} size={desktop ? 170 : 160} ring={false} shape="squircle" />
              </motion.div>
            </div>
          )}
          <div className="pointer-events-none absolute inset-0" style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.72) 0%, rgba(0,0,0,0.12) 45%, transparent 70%)' }} />
          <div className="pointer-events-none absolute inset-0 bg-black" style={{ opacity: 'calc(var(--p) * 0.4)' } as CSSProperties} />
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15, duration: 0.4 }}
            className="pointer-events-none absolute bottom-4 left-5 right-5 min-w-0"
          >
            {/* Сдвиг и уменьшение — только transform: без пересчёта вёрстки на каждом кадре прокрутки */}
            <div style={{ transform: 'translateX(calc(var(--p) * 56px)) scale(calc(1 - var(--p) * 0.2))', transformOrigin: 'left bottom', willChange: 'transform' } as CSSProperties}>
            <h1 className="font-display font-extrabold leading-tight truncate text-[30px]">
              {user.name}
            </h1>
            <p className={`mt-0.5 text-[15px] font-bold truncate ${online ? 'text-mint' : 'text-white/70'}`}>{status}</p>
            </div>
          </motion.div>
        </div>

        {/* Не ниже экрана под свёрнутой обложкой: даже с парой публикаций сведения и вкладки прокручиваются выше нижней панели */}
        <div className="relative z-0 px-4 pt-4" style={{ minHeight: desktop ? undefined : `calc(100dvh - ${PIN})` }}>
          <div aria-hidden="true" className="pointer-events-none absolute -z-10 inset-x-0 top-0 h-[560px]" style={{ background: ambient, WebkitMaskImage: ambientMask, maskImage: ambientMask }} />
          {actionsRow}

          <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.12, duration: 0.4 }} className="relative rounded-[22px] divide-y divide-white/[0.06] overflow-hidden" style={card}>
            {user.bio && <Row label="о себе" value={user.bio} />}
            <Row
              label="имя пользователя"
              value={`@${user.username}`}
              accent
              right={
                onQr && (
                  <button onClick={onQr} aria-label="QR-код и ссылка" className="w-9 h-9 rounded-full flex items-center justify-center text-glow-b hover:bg-white/10">
                    <QrCode className="w-5 h-5" />
                  </button>
                )
              }
            />
            {infoExtra}
            {isMe && (
              <div className="grid grid-cols-3 divide-x divide-white/[0.06]">
                <Stat value={`${friendsCount}`} label={plural(friendsCount, 'друг', 'друга', 'друзей')} onClick={() => actions.setTab('friends')} />
                <Stat value={`⭐ ${stars}`} label="звёзды" onClick={() => actions.setTab('market')} />
                <Stat value={`${days}`} label={`${plural(days, 'день', 'дня', 'дней')} в glow`} />
              </div>
            )}
          </motion.div>

          {/* Вкладки прилипают под свёрнутой обложкой */}
          <div ref={tabsBar} data-stuck="0" className="sticky z-10 -mx-4 px-4 py-3 mt-3 transition-colors duration-200 bg-transparent data-[stuck=1]:bg-[rgba(10,10,14,0.72)] data-[stuck=1]:backdrop-blur-xl" style={{ top: PIN }}>
            <div className="flex p-1 rounded-full bg-white/[0.07]">
              {tabs.map((t) => (
                <button key={t.id} onClick={() => setTab(t.id)} aria-pressed={tab === t.id} className={`relative flex-1 h-10 rounded-full text-[14px] font-extrabold transition-colors ${tab === t.id ? 'text-white' : 'text-white/50'}`}>
                  {tab === t.id && <motion.span layoutId={`ptab-${user.id}`} transition={{ type: 'spring', damping: 28, stiffness: 380 }} className="absolute inset-0 rounded-full bg-white/[0.14]" />}
                  <span className="relative">
                    {t.label}
                    {!!t.n && <span className="ml-1.5 text-white/45">{t.n}</span>}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={tab} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
              {tab === 'posts' && (
                <>
                  {posts === null && <Loader2 className="w-6 h-6 mx-auto my-10 animate-spin text-mute" />}
                  {posts && (
                    <div className="grid grid-cols-3 gap-1.5">
                      {isMe && (
                        <button onClick={() => void addPhoto()} aria-label="Добавить публикацию" className="aspect-square rounded-[16px] border-2 border-dashed border-white/20 flex flex-col items-center justify-center gap-1 text-white/70 hover:bg-white/[0.05]">
                          <Plus className="w-7 h-7" />
                          <span className="text-[12px] font-extrabold">добавить</span>
                        </button>
                      )}
                      {posts.map((p, i) => (
                        <motion.button key={p.id} initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: Math.min(i, 8) * 0.03 }} onClick={() => setPost(p)} className="aspect-square rounded-[16px] overflow-hidden bg-[#16161B]">
                          <img src={mediaUrl(p.image) ?? ''} alt={p.caption} loading="lazy" className="w-full h-full object-cover" draggable={false} />
                        </motion.button>
                      ))}
                    </div>
                  )}
                  {posts && posts.length === 0 && (
                    <div className="py-8 text-center">
                      <img src="./mascot/wink.webp" alt="" className="w-28 mx-auto mb-3" draggable={false} />
                      <p className="font-bold text-white/60">{isMe ? 'добавь первую публикацию — её увидят друзья' : 'публикаций пока нет'}</p>
                    </div>
                  )}
                </>
              )}

              {tab === 'gifts' && (
                <>
                  {gifts === null && <Loader2 className="w-6 h-6 mx-auto my-10 animate-spin text-mute" />}
                  {gifts && gifts.length === 0 && (
                    <div className="py-8 text-center">
                      <img src="./illustrations/gift.webp" alt="" className="w-32 mx-auto mb-3" draggable={false} />
                      <p className="font-bold text-white/60">подарков пока нет</p>
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-2">
                    {(gifts ?? []).map((g, i) => (
                      <GiftCard key={g.id} gift={g} index={i} onOpen={openGift} />
                    ))}
                  </div>
                </>
              )}

              {tab === 'stickers' && (
                <div className="grid grid-cols-4 gap-2">
                  {ownedStickers.map((s) => (
                    <div key={s.id} className="aspect-square rounded-[18px] bg-[#16161B] flex items-center justify-center">
                      <img src={s.src} data-local={s.local} onError={assetFallback} alt={s.name} className="w-[72%] h-[72%] object-contain" draggable={false} loading="lazy" />
                    </div>
                  ))}
                  <button onClick={() => actions.setTab('market')} className="aspect-square rounded-[18px] border-2 border-dashed border-white/20 flex items-center justify-center text-white/70" aria-label="В маркет">
                    <ChevronRight className="w-6 h-6" />
                  </button>
                </div>
              )}
            </motion.div>
          </AnimatePresence>

          {footer}
        </div>
      </div>

      <AnimatePresence>
        {avatarOpen && <AvatarViewer key="avatars" userId={user.id} name={user.name} username={user.username} current={user.avatar} isMe={!!isMe} onClose={() => setAvatarOpen(false)} />}
        {gift && <GiftDetail key="gift" gift={gift} owner={user} onClose={() => setGift(null)} />}
        {post && (
          <Sheet key="post" onClose={() => setPost(null)}>
            <div className="px-5 pb-2">
              <img src={mediaUrl(post.image) ?? ''} alt={post.caption} className="w-full max-h-[62vh] object-contain rounded-[22px] bg-black/40" draggable={false} />
              {post.caption && <p className="mt-3 font-bold break-words">{post.caption}</p>}
              <p className="mt-2 text-[13px] font-bold text-mute">{new Date(post.createdAt).toLocaleString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
              {isMe && (
                <button onClick={() => void removePost(post)} className="mt-4 w-full h-12 rounded-[22px] bg-white/[0.07] font-extrabold text-pink">
                  удалить публикацию
                </button>
              )}
            </div>
          </Sheet>
        )}
        {adding && (
          <Sheet key="add" title="новая публикация" onClose={() => setAdding(null)}>
            <div className="px-5 pb-2">
              <img src={adding.dataUrl} alt="" className="w-full max-h-[46vh] object-contain rounded-[22px] bg-black/40" draggable={false} />
              <input value={caption} onChange={(e) => setCaption(e.target.value.slice(0, 200))} placeholder="подпись (необязательно)" className="mt-3 w-full h-12 px-4 rounded-[18px] bg-[#232325] border border-white/[0.06] outline-none font-bold placeholder:text-white/30" />
              <button onClick={() => void publish()} disabled={busy} className="btn-glow mt-4 w-full h-14 flex items-center justify-center">
                {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : 'опубликовать'}
              </button>
            </div>
          </Sheet>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Ячейка строки статистики: число сверху, подпись снизу */
function Stat({ value, label, onClick }: { value: string; label: string; onClick?: () => void }) {
  const body = (
    <>
      <span className="block text-[18px] font-extrabold leading-tight">{value}</span>
      <span className="block mt-0.5 text-[12px] font-bold text-white/45 truncate">{label}</span>
    </>
  );
  const cls = 'min-w-0 px-2 py-3 text-center';
  return onClick ? (
    <button onClick={onClick} className={`${cls} hover:bg-white/[0.04] active:bg-white/[0.06]`}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function Row({ label, value, accent, right, onClick }: { label: string; value: string; accent?: boolean; right?: ReactNode; onClick?: () => void }) {
  const body = (
    <>
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-[13px] font-bold text-white/45">{label}</span>
        <span className={`block text-[17px] font-extrabold break-words ${accent ? 'text-glow-b' : ''}`}>{value}</span>
      </span>
      {right}
      {onClick && <ChevronRight className="w-5 h-5 text-white/30 shrink-0" />}
    </>
  );
  const cls = 'w-full flex items-center gap-2 px-4 py-3';
  return onClick ? (
    <button onClick={onClick} className={`${cls} hover:bg-white/[0.04]`}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}
