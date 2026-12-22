import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { assetFallback } from '@/lib/config';
import { shortAgo } from '@/lib/format';
import { buzz, play } from '@/lib/fx';
import { flood } from '@/lib/fxLayer';
import { giftLook, modelRarity } from '@/lib/giftArt';
import { GIFT_SHADOW } from './GiftCard';
import { GiftBackdrop } from './GiftBackdrop';
import { actions, useStore } from '@/lib/store';
import { giftById, giftsCatalog, type GiftView } from '@/lib/stickers';
import type { ReceivedGift, User } from '@/lib/types';
import { Avatar } from '../ui/Avatar';
import { Sheet } from '../ui/Sheet';
import { StarPrice } from '../ui/StarIcon';

/** Магазин подарков для друга: сетка → окно подарка с комментарием и «анонимно» */
export function PresentSheet({ to, onClose, onEarn }: { to: string; onClose: () => void; onEarn?: () => void }) {
  const friend = useStore((s) => s.friends[to]);
  const market = useStore((s) => s.market);
  const stars = useStore((s) => s.me?.stars ?? 0);
  const [picked, setPicked] = useState<GiftView | null>(null);
  const [comment, setComment] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<'plain' | 'rare'>('plain');
  const all = giftsCatalog(market);
  const gifts = all.filter((g) => !!g.rare === (kind === 'rare')).sort((a, b) => a.price - b.price);
  const left = (g: GiftView) => (g.limit ? Math.max(0, g.limit - (g.sent ?? 0)) : null);

  if (!friend) return null;

  const send = async () => {
    if (!picked) return;
    setBusy(true);
    try {
      const r = await api.present(friend.id, picked.id, comment.trim(), anonymous);
      actions.setStars(r.stars);
      play('buy', 0.6);
      buzz('success');
      flood(picked, { x: window.innerWidth / 2, y: window.innerHeight * 0.55 }, 4);
      actions.toast({ text: `${friend.name} получает «${picked.name}»${anonymous ? ' анонимно' : ''}`, avatar: friend });
      onClose();
    } catch (e) {
      play('error', 0.5);
      actions.toast({ text: (e as Error).message, icon: '⚠️' });
    } finally {
      setBusy(false);
    }
  };

  const header = (
    <div className="flex items-center gap-3 px-5 pb-2">
      {picked && (
        <button onClick={() => setPicked(null)} className="-ml-2 w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center" aria-label="К подаркам">
          <ArrowLeft className="w-5 h-5" />
        </button>
      )}
      <Avatar user={friend} size={40} shape="squircle" ring={false} />
      <span className="flex-1 min-w-0">
        <span className="block font-extrabold truncate">{friend.name}</span>
        <span className="block text-[13px] font-bold text-mute">получатель</span>
      </span>
      <span className="px-3 h-9 rounded-full bg-white/[0.08] font-extrabold flex items-center">⭐ {stars}</span>
    </div>
  );

  return (
    <Sheet onClose={onClose} size="full">
      {header}
      {!picked ? (
        <>
          <div className="mx-5 mt-1 flex p-1 rounded-full bg-white/[0.07]">
            {([['plain', 'обычные'], ['rare', 'коллекционные']] as const).map(([id, label]) => (
              <button key={id} onClick={() => setKind(id)} aria-pressed={kind === id} className={`relative flex-1 h-10 rounded-full text-[14px] font-extrabold transition-colors ${kind === id ? 'text-white' : 'text-white/50'}`}>
                {kind === id && <motion.span layoutId="gift-kind" transition={{ type: 'spring', damping: 28, stiffness: 380 }} className="absolute inset-0 rounded-full bg-white/[0.14]" />}
                <span className="relative">{label}</span>
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-x-3 gap-y-5 px-5 pt-4 pb-4">
            {gifts.map((g) => {
              const remain = left(g);
              const soldOut = remain === 0;
              return (
                <motion.button key={g.id} whileTap={{ scale: 0.94 }} onClick={() => setPicked(g)} className={`flex flex-col items-center ${soldOut ? 'opacity-45' : ''}`} aria-label={`${g.name}, ${g.price} звёзд`}>
                  <span className={`relative w-full aspect-square rounded-[24px] border flex items-center justify-center ${g.rare ? 'bg-[radial-gradient(circle_at_50%_30%,#3a2f63,#15131f_75%)] border-glow-a/30' : 'bg-[radial-gradient(circle_at_50%_35%,#2a2440,#18181d_70%)] border-white/[0.07]'}`}>
                    <img src={g.src} data-local={g.local} onError={assetFallback} alt="" className="w-[74%] h-[74%] object-contain drop-shadow-xl" draggable={false} loading="lazy" />
                    {remain !== null && <span className="absolute left-2 top-2 px-1.5 h-[18px] rounded-full bg-black/45 text-[10px] font-extrabold flex items-center">{soldOut ? 'раскуплен' : `осталось ${remain}`}</span>}
                  </span>
                  <span className="mt-1.5 text-[13px] font-extrabold truncate max-w-full">{g.name}</span>
                  <span className="text-[13px] font-extrabold text-mute">⭐ {g.price}</span>
                </motion.button>
              );
            })}
            {all.length === 0 && <p className="col-span-3 py-10 text-center font-bold text-mute">подарки загружаются…</p>}
          </div>
        </>
      ) : (
        <div className="px-5 pt-2 pb-2">
          <div className="relative rounded-[30px] bg-[radial-gradient(circle_at_50%_40%,#2a2440,#111115_75%)] border border-white/[0.07] h-[240px] flex items-center justify-center">
            <motion.img
              key={picked.id}
              src={picked.src}
              data-local={picked.local}
              onError={assetFallback}
              alt=""
              draggable={false}
              className="w-[180px] h-[180px] object-contain drop-shadow-2xl"
              initial={{ scale: 0.4, rotate: -12 }}
              animate={{ scale: 1, rotate: 0, y: [0, -8, 0] }}
              transition={{ scale: { type: 'spring', bounce: 0.5 }, y: { duration: 3, repeat: Infinity } }}
            />
          </div>
          <p className="mt-4 text-center page-title text-[28px]">{picked.name}</p>
          <p className="text-center font-bold text-mute">
            {picked.rare ? `коллекционный · осталось ${left(picked)} из ${picked.limit}` : 'подарок'}
          </p>
          <label className="mt-4 block px-4 py-3 rounded-[22px] bg-[#232325] border border-white/[0.06]">
            <span className="block text-[13px] font-extrabold text-mute mb-1">комментарий к подарку</span>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value.slice(0, 120))}
              rows={2}
              placeholder="я кринж, я свободен"
              className="w-full bg-transparent outline-none resize-none font-bold placeholder:text-white/25"
            />
          </label>
          <button onClick={() => setAnonymous((v) => !v)} className="mt-3 w-full flex items-center justify-between px-1 py-2" aria-pressed={anonymous}>
            <span className="font-extrabold">отправить анонимно</span>
            <span className={`w-14 h-8 rounded-full p-1 transition-colors ${anonymous ? 'bg-gradient-to-r from-glow-a to-glow-b' : 'bg-white/15'}`}>
              <motion.span layout className={`block w-6 h-6 rounded-full bg-white ${anonymous ? 'ml-auto' : ''}`} />
            </span>
          </button>
          {left(picked) === 0 ? (
            <button disabled className="btn-glow mt-4 w-full h-14">
              раскуплен
            </button>
          ) : stars < picked.price ? (
            <>
              <button disabled className="btn-glow mt-4 w-full h-14">
                <StarPrice label="не хватает" price={picked.price - stars} />
              </button>
              {onEarn && (
                <button onClick={onEarn} className="mt-3 w-full h-12 rounded-[24px] bg-white/[0.07] font-extrabold">
                  как заработать звёзды
                </button>
              )}
            </>
          ) : (
            <button onClick={() => void send()} disabled={busy} className="btn-glow mt-4 w-full h-14 flex items-center justify-between px-6">
              {busy ? <Loader2 className="w-5 h-5 animate-spin mx-auto" /> : (
                <>
                  <span>подарить</span>
                  <StarPrice price={picked.price} />
                </>
              )}
            </button>
          )}
        </div>
      )}
    </Sheet>
  );
}

/** Подарки человека (свои или друга) */
export function useGifts(userId: string) {
  const [gifts, setGifts] = useState<ReceivedGift[] | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .giftsOf(userId)
        .then((r) => alive && setGifts(r.gifts))
        .catch(() => alive && setGifts((g) => g ?? []));
    void load();
    window.addEventListener('glow:gifts', load);
    return () => {
      alive = false;
      window.removeEventListener('glow:gifts', load);
    };
  }, [userId]);
  return gifts;
}

/** Сетка полученных подарков с отправителем и комментарием */
export function GiftsGrid({ gifts }: { gifts: ReceivedGift[] }) {
  if (gifts.length === 0) {
    return (
      <div className="py-8 text-center">
        <img src="./illustrations/gift.webp" alt="" className="w-32 mx-auto mb-3" draggable={false} />
        <p className="font-bold text-white/60">подарков пока нет</p>
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-3">
      {gifts.map((g) => {
        const item = giftById(g.gift);
        return (
          <div key={g.id} className="rounded-[24px] bg-[#232325] border border-white/[0.06] p-3 flex flex-col items-center text-center">
            {item && <img src={item.src} data-local={item.local} onError={assetFallback} alt={item.name} className="w-24 h-24 object-contain drop-shadow-xl" draggable={false} />}
            <p className="mt-1 font-extrabold text-[14px]">{item?.name ?? 'подарок'}</p>
            {g.comment && <p className="mt-1 text-[13px] font-bold text-white/70 break-words">«{g.comment}»</p>}
            <p className="mt-2 flex items-center gap-1.5 text-[12px] font-extrabold text-mute">
              {g.from ? <Avatar user={g.from} size={20} ring={false} /> : <span>🕶</span>}
              <span className="truncate max-w-[110px]">{g.from ? g.from.name : 'аноним'}</span>· {shortAgo(g.createdAt)}
            </p>
          </div>
        );
      })}
    </div>
  );
}

/** Подробности подарка в духе коллекционных Telegram: цветная шапка с подарком и таблица редкости */
export function GiftDetail({ gift, owner, onClose }: { gift: ReceivedGift; owner?: User; onClose: () => void }) {
  const item = giftById(gift.gift);
  const look = giftLook(gift);
  const market = useStore((s) => s.market);
  const total = (market?.gifts ?? []).reduce((n, g) => n + (g.sent ?? 0), 0);
  const model = modelRarity(item?.sent, total);
  const date = new Date(gift.createdAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' }).replace(' г.', '');
  const minted = item?.limit ? `выпущено ${gift.supply} из ${item.limit}` : `выпущено ${gift.supply}`;
  return (
    <Sheet onClose={onClose} flush>
      <GiftBackdrop look={look} variant="hero" className="h-[260px] flex flex-col items-center justify-end pb-5">
        {item && (
          <motion.img
            src={item.src}
            data-local={item.local}
            onError={assetFallback}
            alt=""
            draggable={false}
            className="relative w-[120px] h-[120px] object-contain"
            style={{ filter: GIFT_SHADOW }}
            initial={{ scale: 0.5, rotate: -10, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1, y: [0, -6, 0] }}
            transition={{ scale: { type: 'spring', bounce: 0.45 }, opacity: { duration: 0.2 }, rotate: { type: 'spring', bounce: 0.45 }, y: { duration: 3.2, repeat: Infinity, ease: 'easeInOut' } }}
          />
        )}
        <p className="relative mt-3 page-title text-[26px] leading-tight text-center px-6 truncate max-w-full" style={{ textShadow: '0 2px 10px rgba(0,0,0,0.35)' }}>
          {item?.name ?? 'подарок'} <span className="text-white/55">#{gift.serial}</span>
        </p>
        <p className="relative mt-2 px-3 h-7 rounded-full bg-black/30 flex items-center text-[13px] font-bold text-white/85 max-w-[88%]">
          <span className="truncate">{gift.from ? `подарен @${gift.from.username}` : 'подарен анонимно'} · {date}</span>
        </p>
      </GiftBackdrop>
      <div className="px-5 pt-4 pb-2">
        <div className="rounded-[16px] border border-white/[0.08] bg-[#111216] divide-y divide-white/[0.06] overflow-hidden">
          {owner && (
            <InfoRow label="владелец">
              <span className="flex items-center gap-2 justify-end">
                <Avatar user={owner} size={24} ring={false} />
                <span className="truncate max-w-[180px]">{owner.name}</span>
              </span>
            </InfoRow>
          )}
          <InfoRow label="модель">
            {item?.name ?? 'подарок'}
            {model !== null && <Rarity value={model} />}
          </InfoRow>
          {look.symbol && (
            <InfoRow label="узор">
              {look.symbol.name}
              <Rarity value={look.symbol.rarity} />
            </InfoRow>
          )}
          <InfoRow label="фон">
            {look.backdrop.name}
            <Rarity value={look.backdrop.rarity} />
          </InfoRow>
          <InfoRow label="количество">{minted}</InfoRow>
          <InfoRow label="стоимость">
            <StarPrice price={gift.price} />
          </InfoRow>
          {gift.comment && <InfoRow label="комментарий">«{gift.comment}»</InfoRow>}
        </div>
        <button onClick={onClose} className="btn-glow mt-4 w-full h-14">
          ок
        </button>
      </div>
    </Sheet>
  );
}

/** Бейдж «% редкости» рядом со значением */
function Rarity({ value }: { value: number }) {
  return <span className="ml-2 inline-block px-2 py-0.5 rounded-full bg-white/10 text-[12px] font-bold text-white/70 align-middle">{value}%</span>;
}

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <span className="font-bold text-white/50 shrink-0">{label}</span>
      <span className="font-extrabold text-right min-w-0 break-words">{children}</span>
    </div>
  );
}
