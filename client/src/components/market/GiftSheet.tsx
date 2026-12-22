import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Loader2, Minus, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { buzz, play } from '@/lib/fx';
import { actions, useStore } from '@/lib/store';
import { Avatar } from '../ui/Avatar';
import { Sheet } from '../ui/Sheet';
import { StarPrice } from '../ui/StarIcon';

const MAX_GIFT = 100;

export function GiftSheet({ onClose, to: preset }: { onClose: () => void; to?: string }) {
  const friends = useStore((s) => s.friends);
  const stars = useStore((s) => s.me?.stars ?? 0);
  const list = useMemo(() => Object.values(friends).sort((a, b) => a.name.localeCompare(b.name)), [friends]);
  const [to, setTo] = useState<string | null>(preset ?? list[0]?.id ?? null);
  const max = Math.min(MAX_GIFT, stars);
  const [amount, setAmount] = useState(Math.min(5, Math.max(1, max)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const friend = to ? friends[to] : null;
  const value = Math.max(1, Math.min(amount, max));

  const send = async () => {
    if (!friend) return;
    setBusy(true);
    setError('');
    try {
      const r = await api.gift(friend.id, value);
      actions.setStars(r.stars);
      play('coin', 0.6);
      buzz('success');
      actions.toast({ text: `${friend.name} получает ${value} ⭐`, avatar: friend });
      onClose();
    } catch (e) {
      // Причину отказа (например, «дарить можно через 3 дня») показываем прямо в окне: тост под ним не видно
      setError((e as Error).message);
      buzz('heavy');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title="подарить" onClose={onClose}>
      <div className="px-5 pb-2">
        {list.length === 0 ? (
          <div className="py-6 text-center">
            <img src="./illustrations/gift.webp" alt="" className="w-36 mx-auto mb-3" draggable={false} />
            <p className="font-bold text-white/70">Дарить можно друзьям — сначала добавь кого-нибудь</p>
          </div>
        ) : (
          <>
            <p className="mb-2 text-[13px] font-extrabold uppercase tracking-wide text-mute">кому</p>
            <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-5 px-5 pb-1">
              {list.map((f) => (
                <button key={f.id} onClick={() => setTo(f.id)} className="shrink-0 w-[76px] flex flex-col items-center gap-1.5">
                  <span className={`rounded-[26px] p-[3px] ${to === f.id ? 'bg-gradient-to-b from-glow-a to-glow-b' : 'bg-transparent'}`}>
                    <Avatar user={f} size={64} shape="squircle" ring={false} />
                  </span>
                  <span className={`w-full truncate text-center text-[13px] font-extrabold ${to === f.id ? 'text-white' : 'text-mute'}`}>{f.name}</span>
                </button>
              ))}
            </div>

            <p className="mt-5 mb-2 text-[13px] font-extrabold uppercase tracking-wide text-mute">сколько</p>
            <div className="flex items-center justify-between gap-3 p-2 rounded-[26px] bg-[#232325]">
              <Step onClick={() => setAmount(Math.max(1, value - 1))} disabled={value <= 1} label="Меньше">
                <Minus className="w-6 h-6" />
              </Step>
              <motion.span key={value} initial={{ scale: 0.8 }} animate={{ scale: 1 }} className="font-display font-extrabold text-[40px]">
                ⭐ {max > 0 ? value : 0}
              </motion.span>
              <Step onClick={() => setAmount(Math.min(max, value + 1))} disabled={value >= max} label="Больше">
                <Plus className="w-6 h-6" />
              </Step>
            </div>
            <div className="mt-3 flex gap-2">
              {[5, 10, 25].filter((n) => n <= max).map((n) => (
                <button key={n} onClick={() => setAmount(n)} className={`flex-1 h-10 rounded-[18px] font-extrabold ${value === n ? 'bg-white text-black' : 'bg-white/[0.07]'}`}>
                  {n}
                </button>
              ))}
            </div>

            <button onClick={() => void send()} disabled={busy || max < 1 || !friend} className="btn-glow mt-5 w-full h-14 flex items-center justify-center gap-2">
              {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : max < 1 ? 'пока нечего дарить' : <StarPrice label="подарить" price={value} />}
            </button>
            {error && <p className="mt-3 text-center text-sm font-bold text-pink">{error}</p>}
            <p className="mt-3 text-center text-sm font-bold text-mute">у тебя ⭐ {stars} · за раз можно до {MAX_GIFT}</p>
          </>
        )}
      </div>
    </Sheet>
  );
}

function Step({ onClick, disabled, label, children }: { onClick: () => void; disabled: boolean; label: string; children: React.ReactNode }) {
  return (
    <motion.button whileTap={{ scale: 0.88 }} onClick={onClick} disabled={disabled} aria-label={label} className="w-14 h-14 rounded-[20px] bg-white/[0.08] flex items-center justify-center disabled:opacity-30">
      {children}
    </motion.button>
  );
}
