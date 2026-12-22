import { useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { buzz, play } from '@/lib/fx';
import { syncMarket } from '@/lib/realtime';
import { actions, useStore } from '@/lib/store';
import { isOwned, type StickerView } from '@/lib/stickers';
import { celebrate } from '@/lib/throw';
import { Sheet } from '../ui/Sheet';
import { StickerImg } from '../ui/StickerImg';
import { StarPrice } from '../ui/StarIcon';

const ANIM_LABEL: Record<StickerView['anim'], string> = {
  bounce: 'прыгает',
  spin: 'крутится',
  wobble: 'качается',
  shake: 'трясётся',
  pulse: 'стучит, как сердце',
  float: 'парит',
  flip: 'переворачивается',
  boom: 'взрывается'
};

export function StickerPreview({ sticker, onClose, onEarn }: { sticker: StickerView; onClose: () => void; onEarn: () => void }) {
  const market = useStore((s) => s.market);
  const stars = useStore((s) => s.me?.stars ?? 0);
  const [busy, setBusy] = useState(false);
  const owned = isOwned(sticker, market);
  const missing = Math.max(0, sticker.price - stars);

  const buy = async () => {
    setBusy(true);
    try {
      const r = await api.buy(sticker.id);
      const fresh = useStore.getState().market;
      if (fresh) actions.setMarket({ ...fresh, owned: r.owned });
      actions.setStars(r.stars);
      play('buy', 0.6);
      buzz('success');
      celebrate(sticker);
      actions.toast({ text: `«${sticker.name}» теперь твой!`, icon: '🎉' });
    } catch (e) {
      const msg = (e as Error).message;
      // «Уже твой»: маркет на экране отстал (купили на другом устройстве) — обновляем, кнопка станет «приобретено»
      if (/уже твой/i.test(msg)) void syncMarket();
      else play('error', 0.5);
      actions.toast({ text: msg, icon: '⚠️' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet onClose={onClose}>
      <div className="px-6 pb-2 flex flex-col items-center text-center">
        <div className="relative w-full h-[250px] flex items-center justify-center">
          <div className="absolute w-56 h-56 rounded-full bg-gradient-to-b from-glow-a/30 to-glow-b/20 blur-3xl" aria-hidden="true" />
          <StickerImg sticker={sticker} size={210} autoplay />
        </div>
        <h2 className="page-title text-[36px]">{sticker.name}</h2>
        <p className="mt-2 font-bold text-mute">нажми — он {ANIM_LABEL[sticker.anim]} со звуком</p>

        <div className="w-full mt-6">
          {owned ? (
            <>
              <div className="h-14 rounded-[28px] bg-white/[0.08] text-white/55 font-extrabold uppercase flex items-center justify-center gap-2" aria-disabled="true">
                <Check className="w-5 h-5" strokeWidth={3} /> приобретено
              </div>
              <button
                onClick={() => {
                  onClose();
                  actions.setTab('chats');
                }}
                className="mt-3 w-full h-12 rounded-[24px] bg-white/[0.07] font-extrabold"
              >
                отправить другу в чате
              </button>
            </>
          ) : sticker.archive ? (
            <button disabled className="btn-glow w-full h-14">
              больше не продаётся
            </button>
          ) : missing > 0 ? (
            <>
              <button disabled className="btn-glow w-full h-14">
                <StarPrice label="не хватает" price={missing} />
              </button>
              <button onClick={onEarn} className="mt-3 w-full h-12 rounded-[24px] bg-white/[0.07] font-extrabold">
                как заработать звёзды
              </button>
            </>
          ) : (
            <motion.button whileTap={{ scale: 0.97 }} disabled={busy} onClick={() => void buy()} className="btn-glow w-full h-14 flex items-center justify-center gap-2">
              {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <StarPrice label="купить за" price={sticker.price} />}
            </motion.button>
          )}
          <p className="mt-3 text-sm font-bold text-mute">у тебя ⭐ {stars}</p>
        </div>
      </div>
    </Sheet>
  );
}
