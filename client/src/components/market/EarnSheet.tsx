import { Check, Gift } from 'lucide-react';
import { useStore } from '@/lib/store';
import { Sheet } from '../ui/Sheet';

/** Как заработать звёзды и сколько уже получено сегодня */
export function EarnSheet({ onClose, onGift }: { onClose: () => void; onGift: () => void }) {
  const stars = useStore((s) => s.me?.stars ?? 0);
  const today = useStore((s) => s.market?.today);

  const rows: { emoji: string; title: string; reward: string; progress?: string; done?: boolean }[] = [
    { emoji: '☀️', title: 'заходи каждый день', reward: '+5', done: today?.daily },
    { emoji: '💬', title: 'напиши другу', reward: '+1', progress: `${today?.messages ?? 0}/5 сегодня`, done: (today?.messages ?? 0) >= 5 },
    { emoji: '💥', title: 'кинь бамп', reward: '+1', progress: `${today?.bumps ?? 0}/5 сегодня`, done: (today?.bumps ?? 0) >= 5 },
    { emoji: '🫶', title: 'добавь нового друга', reward: '+10' }
  ];

  return (
    <Sheet title="звёзды" onClose={onClose}>
      <div className="px-5 pb-2">
        <div className="relative rounded-[30px] p-5 overflow-hidden bg-gradient-to-br from-glow-a to-glow-b text-black">
          <p className="font-extrabold uppercase text-sm opacity-70">у тебя</p>
          <p className="font-display font-extrabold text-[52px] leading-none mt-1">⭐ {stars}</p>
          <p className="font-bold mt-2 opacity-75">трать на стикеры и хвосты в маркете</p>
          <img src="./mascot/party.webp" alt="" className="absolute -right-3 -bottom-4 w-32 h-32 drop-shadow-xl" draggable={false} />
        </div>

        <p className="mt-6 mb-2 text-[13px] font-extrabold uppercase tracking-wide text-mute">как получить</p>
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.title} className="flex items-center gap-3 p-3 rounded-[22px] bg-[#232325]">
              <span className="w-12 h-12 rounded-[16px] bg-white/[0.06] flex items-center justify-center text-2xl">{r.emoji}</span>
              <span className="flex-1 min-w-0">
                <span className="block font-extrabold">{r.title}</span>
                {r.progress && <span className="block text-sm font-bold text-mute">{r.progress}</span>}
              </span>
              {r.done ? (
                <span className="w-10 h-10 rounded-full bg-mint/15 text-mint flex items-center justify-center" aria-label="готово">
                  <Check className="w-5 h-5" strokeWidth={3} />
                </span>
              ) : (
                <span className="px-3 h-9 rounded-full bg-white/[0.08] font-extrabold flex items-center">{r.reward} ⭐</span>
              )}
            </div>
          ))}
        </div>

        <button onClick={onGift} className="btn-glow mt-5 w-full h-14 flex items-center justify-center gap-2">
          <Gift className="w-5 h-5" /> подарить звёзды другу
        </button>
      </div>
    </Sheet>
  );
}
