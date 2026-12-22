import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import { isNative } from '@/lib/config';
import { buzz, play } from '@/lib/fx';
import { askLocationPermission } from '@/lib/geo';
import { useStore } from '@/lib/store';
import { lazyNamed } from '@/lib/lazy';

const InviteCard = lazyNamed(() => import('./me/InviteCard'), 'InviteCard');

type Step = 'find' | 'notify' | 'invite';

// Системные уведомления есть в браузере и на ПК; в apk их пока нет
const canNotify = () => !isNative && 'Notification' in window && Notification.permission === 'default';

/** Шаги сразу после регистрации: найти себя на карте, уведомления, позвать друзей */
export function Welcome({ onDone }: { onDone: () => void }) {
  const me = useStore((s) => s.me)!;
  const [step, setStep] = useState<Step>('find');
  const [busy, setBusy] = useState(false);

  const next = (from: Step) => {
    play('pop', 0.5);
    buzz('success');
    setStep(from === 'find' && canNotify() ? 'notify' : 'invite');
  };

  const findMe = async () => {
    setBusy(true);
    await askLocationPermission();
    setBusy(false);
    next('find');
  };

  const notify = async () => {
    try {
      await Notification.requestPermission();
    } catch {
      /* браузер не дал спросить */
    }
    next('notify');
  };

  return (
    <div className="absolute inset-0 z-[80] bg-night text-white overflow-y-auto no-scrollbar" style={{ paddingTop: 'var(--safe-top)', paddingBottom: 'var(--safe-bottom)' }}>
      <AnimatePresence mode="wait">
        {step === 'find' && (
          <Screen key="find" image="./illustrations/find_me.webp" title={`так, ${me.username}, давай найдём тебя на карте`}>
            <button onClick={() => void findMe()} disabled={busy} className="btn-glow mt-10 w-full max-w-[340px] h-16 text-[18px] flex items-center justify-center gap-2">
              {busy ? <Loader2 className="w-6 h-6 animate-spin" /> : 'найти меня'}
            </button>
          </Screen>
        )}
        {step === 'notify' && (
          <Screen key="notify" image="./illustrations/notifications.webp" title="получай уведомления от друзей" sub="сообщения, заявки и стикеры, которые в тебя кидают" onSkip={() => setStep('invite')}>
            <button onClick={() => void notify()} className="btn-glow mt-10 w-full max-w-[340px] h-16 text-[18px]">
              разрешить уведомления
            </button>
          </Screen>
        )}
        {step === 'invite' && (
          <motion.div key="invite" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="min-h-full flex flex-col items-center justify-center px-5 py-6">
            <div className="w-full flex justify-end max-w-[380px]">
              <button onClick={onDone} className="page-title text-[22px] text-mute">
                позже
              </button>
            </div>
            <div className="mt-2 w-full">
              <InviteCard user={me} />
            </div>
            <h1 className="page-title text-center text-[34px] mt-6">скорее зови друзей!</h1>
            <p className="mt-2 text-center font-bold text-white/60 max-w-[320px]">отправь ссылку — друг откроет её и сразу добавит тебя</p>
            <button onClick={onDone} className="btn-glow mt-5 w-full max-w-[340px] h-14 text-[17px]">
              на карту
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Screen({ image, title, sub, onSkip, children }: { image: string; title: string; sub?: string; onSkip?: () => void; children: React.ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -40 }} className="relative min-h-full flex flex-col items-center justify-center px-6 py-10">
      {onSkip && (
        <button onClick={onSkip} className="absolute right-6 page-title text-[22px] text-mute" style={{ top: 'calc(var(--safe-top) + 20px)' }}>
          позже
        </button>
      )}
      <div className="relative">
        <div className="absolute inset-6 rounded-full bg-gradient-to-b from-glow-a/40 to-glow-b/30 blur-3xl" aria-hidden="true" />
        <motion.img
          src={image}
          alt=""
          draggable={false}
          className="relative w-[260px] h-[260px] object-contain drop-shadow-2xl"
          initial={{ scale: 0.7, opacity: 0 }}
          animate={{ scale: 1, opacity: 1, y: [0, -10, 0] }}
          transition={{ scale: { type: 'spring', bounce: 0.5 }, opacity: { duration: 0.3 }, y: { duration: 3.6, repeat: Infinity, ease: 'easeInOut' } }}
        />
      </div>
      <h1 className="page-title text-center text-[36px] leading-[1.08] mt-6 max-w-[360px]">{title}</h1>
      {sub && <p className="mt-3 text-center font-bold text-white/60 max-w-[320px]">{sub}</p>}
      {children}
    </motion.div>
  );
}
