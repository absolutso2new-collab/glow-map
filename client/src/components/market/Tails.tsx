import { CSSProperties, memo, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { assetFallback } from '@/lib/config';
import { buzz, play } from '@/lib/fx';
import { syncMarket } from '@/lib/realtime';
import { tailParticle } from '@/lib/fxLayer';
import { actions, useStore } from '@/lib/store';
import { isOwned, type TailView } from '@/lib/stickers';
import { Avatar } from '../ui/Avatar';
import { Sheet } from '../ui/Sheet';
import { StarPrice } from '../ui/StarIcon';

/** Карточка хвоста: три частицы «следом» по диагонали */
export const TailCard = memo(function TailCard({ tail, onOpen }: { tail: TailView; onOpen: (t: TailView) => void }) {
  const owned = useStore((s) => isOwned(tail, s.market));
  const worn = useStore((s) => s.market?.tail === tail.id);
  return (
    <button onClick={() => onOpen(tail)} className="cv-card flex flex-col items-center transition-transform duration-150 active:scale-95 hover:-translate-y-1" aria-label={`Хвост «${tail.name}»`}>
      <div className="relative w-full aspect-[0.9] rounded-[26px] overflow-hidden border border-white/[0.08] bg-[radial-gradient(circle_at_70%_30%,#2a2440,#111113_70%)]">
        {tail.srcs.map((src, i) => (
          <img
            key={src}
            src={src}
            data-local={tail.locals[i]}
            onError={assetFallback}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            className="tail-float absolute drop-shadow-xl"
            style={
              {
                width: `${46 - i * 9}%`,
                left: `${12 + i * 26}%`,
                top: `${14 + i * 24}%`,
                opacity: 1 - i * 0.18,
                '--ty': `${-6 + i * 2}px`,
                '--tr': `${i % 2 ? 8 : -8}deg`,
                animationDuration: `${2.4 + i * 0.4}s`
              } as CSSProperties
            }
          />
        ))}
        {tail.isNew && !owned && (
          <span className="absolute left-3 top-3 -rotate-[8deg] px-2 py-0.5 rounded-[9px] bg-gradient-to-r from-glow-a via-white to-glow-b text-black font-display font-extrabold text-[12px]">NEW</span>
        )}
        <div className="vitrine" aria-hidden="true" />
        {worn && <span className="absolute right-3 top-3 px-2.5 py-1 rounded-full bg-mint text-black text-[12px] font-extrabold">надет</span>}
      </div>
      <span className="mt-2 font-extrabold text-[15px]">{tail.name}</span>
      <span className={`mt-1 inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full font-extrabold text-[14px] ${owned ? 'bg-mint/15 text-mint' : 'glass-chip'}`}>
        {owned ? (
          <>
            <Check className="w-4 h-4" strokeWidth={3} /> {tail.price === 0 ? 'бесплатно' : 'твой'}
          </>
        ) : (
          <>⭐ {tail.price}</>
        )}
      </span>
    </button>
  );
});

/** Примерка: метка ездит туда-сюда, за ней тянется хвост */
export function TailPreview({ tail, onClose, onEarn }: { tail: TailView; onClose: () => void; onEarn: () => void }) {
  const me = useStore((s) => s.me)!;
  const market = useStore((s) => s.market);
  const stars = me.stars;
  const owned = isOwned(tail, market);
  const worn = market?.tail === tail.id;
  const [busy, setBusy] = useState(false);
  const pin = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let prev: { x: number; y: number } | null = null;
    const timer = window.setInterval(() => {
      const r = pin.current?.getBoundingClientRect();
      if (!r) return;
      const p = { x: r.left + r.width / 2, y: r.top + r.height / 2 + 10 };
      const dx = prev ? p.x - prev.x : 0;
      prev = p;
      const moving = Math.abs(dx) > 0.5;
      tailParticle(tail.srcs.map((src, i) => ({ src, local: tail.locals[i] })), p, moving ? { x: Math.sign(dx), y: 0 } : null, true);
    }, 70);
    return () => window.clearInterval(timer);
  }, [tail]);

  const buy = async () => {
    setBusy(true);
    try {
      const r = await api.buy(tail.id);
      // Берём маркет из стора заново: ниже wear() тоже пишет его, и устаревшая копия затёрла бы только что купленное
      const fresh = useStore.getState().market;
      if (fresh) actions.setMarket({ ...fresh, owned: r.owned });
      actions.setStars(r.stars);
      play('buy', 0.6);
      buzz('success');
      actions.toast({ text: `Хвост «${tail.name}» теперь твой!`, icon: '✨' });
      await wear(true);
    } catch (e) {
      const msg = (e as Error).message;
      // «Уже твой»: маркет на экране отстал — обновляем, вместо «купить» появится «приобретено»
      if (/уже твой/i.test(msg)) void syncMarket();
      else play('error', 0.5);
      actions.toast({ text: msg, icon: '⚠️' });
    } finally {
      setBusy(false);
    }
  };

  const wear = async (on: boolean) => {
    setBusy(true);
    try {
      const { user } = await api.updateMe({ tail: on ? tail.id : null });
      useStore.setState({ me: user });
      const fresh = useStore.getState().market;
      if (fresh) actions.setMarket({ ...fresh, tail: user.tail ?? null });
      play('pop', 0.5);
      buzz('success');
      if (on) actions.toast({ text: 'Хвост надет — друзья увидят его на карте', icon: '✨' });
    } catch (e) {
      actions.toast({ text: (e as Error).message, icon: '⚠️' });
    } finally {
      setBusy(false);
    }
  };

  const missing = Math.max(0, tail.price - stars);

  return (
    <Sheet onClose={onClose}>
      <div className="px-6 pb-2 flex flex-col items-center text-center">
        <div className="relative w-full h-[200px] rounded-[28px] overflow-hidden bg-[radial-gradient(circle_at_50%_40%,#2a2440,#111115_75%)]">
          <motion.div
            ref={pin}
            className="absolute top-1/2 -mt-8"
            animate={{ left: ['12%', '76%', '76%', '12%', '12%'] }}
            transition={{ duration: 5, times: [0, 0.4, 0.5, 0.9, 1], repeat: Infinity, ease: 'easeInOut' }}
          >
            <div className="p-1 rounded-full bg-white shadow-xl">
              <Avatar user={me} size={52} ring={false} />
            </div>
          </motion.div>
        </div>
        <h2 className="page-title text-[34px] mt-5">{tail.name}</h2>
        <p className="mt-1 font-bold text-mute">тянется за твоей меткой, когда ты двигаешься</p>
        <div className="w-full mt-6">
          {!owned ? (
            missing > 0 ? (
              <>
                <button disabled className="btn-glow w-full h-14">
                  <StarPrice label="не хватает" price={missing} />
                </button>
                <button onClick={onEarn} className="mt-3 w-full h-12 rounded-[24px] bg-white/[0.07] font-extrabold">
                  как заработать звёзды
                </button>
              </>
            ) : (
              <button onClick={() => void buy()} disabled={busy} className="btn-glow w-full h-14 flex items-center justify-center">
                {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <StarPrice label="купить за" price={tail.price} />}
              </button>
            )
          ) : (
            <>
              <div className="h-14 rounded-[28px] bg-white/[0.08] text-white/55 font-extrabold uppercase flex items-center justify-center gap-2" aria-disabled="true">
                <Check className="w-5 h-5" strokeWidth={3} /> {tail.price === 0 ? 'бесплатно' : 'приобретено'}
              </div>
              {worn ? (
                <button onClick={() => void wear(false)} disabled={busy} className="mt-3 w-full h-12 rounded-[24px] bg-white/[0.07] font-extrabold">
                  снять хвост
                </button>
              ) : (
                <button onClick={() => void wear(true)} disabled={busy} className="btn-glow mt-3 w-full h-12 flex items-center justify-center">
                  {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : 'надеть'}
                </button>
              )}
            </>
          )}
          <p className="mt-3 text-sm font-bold text-mute">у тебя ⭐ {stars}</p>
        </div>
      </div>
    </Sheet>
  );
}
