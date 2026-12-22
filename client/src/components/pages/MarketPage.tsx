import { useCallback, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus } from 'lucide-react';
import { syncMarket } from '@/lib/realtime';
import { useStore } from '@/lib/store';
import { catalog, isOwned, tailsCatalog, type StickerView, type TailView } from '@/lib/stickers';
import { BlisterCard, BlisterSkeleton } from '../market/BlisterCard';
import { TailCard, TailPreview } from '../market/Tails';
import { Page, PageScroll, useIsDesktop } from '../ui/Page';
import { lazyNamed } from '@/lib/lazy';

const EarnSheet = lazyNamed(() => import('../market/EarnSheet'), 'EarnSheet');
const GiftSheet = lazyNamed(() => import('../market/GiftSheet'), 'GiftSheet');
const StickerPreview = lazyNamed(() => import('../market/StickerPreview'), 'StickerPreview');

type Filter = 'stickers' | 'tails' | 'mine';

/** Число у вкладки: тихая капсула вместо кричащей звёздочки */
function Count({ n }: { n: number }) {
  return <span className="inline-flex items-center rounded-full bg-white/10 px-2 py-0.5 text-[12px] font-bold leading-none text-white/70 tabular-nums">{n}</span>;
}

function Section({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  const desktop = useIsDesktop();
  return (
    <section className="pt-7">
      <h2 className="font-display font-extrabold text-[24px] tracking-tight">{title}</h2>
      {sub && <p className="text-[14px] font-bold text-mute mt-0.5">{sub}</p>}
      <div className={`grid gap-x-5 gap-y-7 pt-5 ${desktop ? 'grid-cols-3' : 'grid-cols-2'}`}>{children}</div>
    </section>
  );
}

export function MarketPage() {
  const market = useStore((s) => s.market);
  const stars = useStore((s) => s.me?.stars ?? 0);
  const conn = useStore((s) => s.conn);
  const desktop = useIsDesktop();
  const [filter, setFilter] = useState<Filter>('stickers');
  const [preview, setPreview] = useState<StickerView | null>(null);
  const [tailPreview, setTailPreview] = useState<TailView | null>(null);
  const [sheet, setSheet] = useState<'earn' | 'gift' | null>(null);

  const all = useMemo(() => catalog(market), [market]);
  const tails = useMemo(() => tailsCatalog(market), [market]);
  const forSale = all.filter((s) => !s.archive);
  const paid = forSale.filter((s) => s.price > 0);
  const free = forSale.filter((s) => s.price === 0);
  const archive = all.filter((s) => s.archive && s.price > 0);
  const packs = [...new Set(paid.map((s) => s.pack ?? 'стикеры'))];
  const freePacks = [...new Set(free.map((s) => s.pack ?? 'стикеры'))];
  const mine = paid.concat(archive).filter((s) => isOwned(s, market));
  const myTails = tails.filter((t) => isOwned(t, market));
  const featured = paid.find((s) => s.isNew && !isOwned(s, market)) ?? paid[0];

  // Один и тот же обработчик на все карточки — иначе memo в них бесполезен
  const openSticker = useCallback((s: StickerView) => setPreview(s), []);
  const openTail = useCallback((t: TailView) => setTailPreview(t), []);
  const card = (s: StickerView) => <BlisterCard key={s.id} sticker={s} owned={isOwned(s, market)} onOpen={openSticker} />;

  return (
    <Page
      title="маркет"
      right={
        <div className="glass-chip shrink-0 flex items-center gap-1 h-12 pl-3 pr-1 rounded-[24px]">
          <span className="font-display font-extrabold text-[18px] pr-1.5 whitespace-nowrap">⭐ {stars}</span>
          <motion.button whileTap={{ scale: 0.88 }} onClick={() => setSheet('earn')} className="w-10 h-10 rounded-[18px] bg-white text-black flex items-center justify-center" aria-label="Как заработать звёзды">
            <Plus className="w-6 h-6" strokeWidth={3} />
          </motion.button>
        </div>
      }
    >
      <div className="shrink-0 flex items-center gap-3 sm:gap-5 px-5 pb-2 overflow-x-auto no-scrollbar">
        {(
          [
            ['stickers', 'стикеры', forSale.length],
            ['tails', 'хвосты', tails.length],
            ['mine', 'мои', mine.length + myTails.length]
          ] as [Filter, string, number][]
        ).map(([id, label, n]) => (
          <button key={id} onClick={() => setFilter(id)} className={`shrink-0 flex items-center gap-1.5 font-display font-extrabold text-[18px] sm:text-[22px] tracking-tight ${filter === id ? 'text-white' : 'text-mute'}`}>
            {label} <Count n={n} />
          </button>
        ))}
      </div>

      <PageScroll className="px-5 scroll-fade-top">
        {!market && (
          <div className="py-16 text-center text-mute font-bold">
            {conn === 'online' ? (
              <div className="-mt-11" aria-label="загружаем маркет">
                <BlisterSkeleton big i={0} />
                <div className="grid grid-cols-2 gap-x-5 gap-y-7 pt-7">
                  {[1, 2, 3, 4].map((i) => (
                    <BlisterSkeleton key={i} i={i} />
                  ))}
                </div>
              </div>
            ) : (
              <>
                нет связи с сервером
                <button onClick={() => void syncMarket()} className="block mx-auto mt-4 px-6 h-12 rounded-[22px] bg-white/[0.08] text-white">
                  повторить
                </button>
              </>
            )}
          </div>
        )}

        {market && filter === 'stickers' && (
          <>
            {featured && (
              <div className="pt-4">
                <BlisterCard sticker={featured} owned={isOwned(featured, market)} big onOpen={openSticker} />
              </div>
            )}
            {packs.map((p) => (
              <Section key={p} title={p}>
                {paid.filter((s) => (s.pack ?? 'стикеры') === p && s !== featured).map(card)}
              </Section>
            ))}
            {freePacks.map((p) => (
              <Section key={p} title={p} sub="бесплатно — есть у всех">
                {free.filter((s) => (s.pack ?? 'стикеры') === p).map(card)}
              </Section>
            ))}
            {archive.length > 0 && (
              <section className="pt-10 pb-6">
                {/* Разделитель: тонкая линия и аккуратный бейдж — вместо строительной ленты */}
                <div className="flex items-center gap-3" role="separator" aria-label="архив">
                  <span className="h-px flex-1 bg-white/10" />
                  <span className="shrink-0 rounded-full border border-white/10 bg-white/[0.07] px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.08em] text-white/70">архив · лимитированная коллекция</span>
                  <span className="h-px flex-1 bg-white/10" />
                </div>
                <p className="text-center text-[14px] font-bold text-mute mt-3">лимитированные стикеры, которые остались в истории</p>
                <div className="grid grid-cols-3 gap-4 pt-5">
                  {archive.map((s) => {
                    const own = isOwned(s, market);
                    return (
                      <button key={s.id} onClick={() => setPreview(s)} className="flex flex-col items-center" aria-label={s.name}>
                        <img src={s.src} alt="" loading="lazy" decoding="async" className={`w-[80%] aspect-square object-contain ${own ? '' : 'opacity-30 grayscale'}`} draggable={false} />
                        <span className={`mt-1 text-[12px] font-extrabold ${own ? 'text-mint' : 'text-mute'}`}>{own ? 'твой' : 'нет в продаже'}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}

        {market && filter === 'tails' && (
          <>
            <p className="pt-3 text-[15px] font-bold text-mute">хвост тянется за твоей меткой на карте — друзья видят его, когда ты двигаешься</p>
            <div className={`grid gap-x-5 gap-y-7 pt-5 pb-6 ${desktop ? 'grid-cols-3' : 'grid-cols-2'}`}>
              {tails.map((t) => (
                <TailCard key={t.id} tail={t} onOpen={openTail} />
              ))}
            </div>
          </>
        )}

        {market && filter === 'mine' && (
          <>
            {mine.length === 0 && myTails.length === 0 && (
              <div className="py-12 text-center">
                <img src="./illustrations/market.webp" alt="" className="w-40 mx-auto" draggable={false} />
                <p className="mt-4 font-bold text-white/70">тут будут твои стикеры и хвосты. бесплатные паки уже есть у всех</p>
              </div>
            )}
            {myTails.length > 0 && <Section title="хвосты">{myTails.map((t) => <TailCard key={t.id} tail={t} onOpen={openTail} />)}</Section>}
            {mine.length > 0 && <Section title="стикеры">{mine.map(card)}</Section>}
            <div className="h-6" />
          </>
        )}
      </PageScroll>

      <AnimatePresence>
        {preview && (
          <StickerPreview
            key={`p-${preview.id}`}
            sticker={preview}
            onClose={() => setPreview(null)}
            onEarn={() => {
              setPreview(null);
              setSheet('earn');
            }}
          />
        )}
        {tailPreview && (
          <TailPreview
            key={`t-${tailPreview.id}`}
            tail={tailPreview}
            onClose={() => setTailPreview(null)}
            onEarn={() => {
              setTailPreview(null);
              setSheet('earn');
            }}
          />
        )}
        {sheet === 'earn' && <EarnSheet key="earn" onClose={() => setSheet(null)} onGift={() => setSheet('gift')} />}
        {sheet === 'gift' && <GiftSheet key="gift" onClose={() => setSheet(null)} />}
      </AnimatePresence>
    </Page>
  );
}
