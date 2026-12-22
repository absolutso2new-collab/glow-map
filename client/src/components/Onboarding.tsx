import { FormEvent, useState } from 'react';
import { motion } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { buzz, play } from '@/lib/fx';
import type { Me } from '@/lib/types';

type Mode = 'register' | 'login';

const FLOATERS = [
  { src: './stickers/heart_eyes.webp', x: '8%', y: '14%', r: -14, d: 0 },
  { src: './stickers/lips.webp', x: '76%', y: '8%', r: 12, d: 0.4 },
  { src: './stickers/flame.webp', x: '82%', y: '58%', r: 18, d: 0.8 },
  { src: './stickers/winged_hearts.webp', x: '4%', y: '62%', r: -8, d: 1.2 }
];

export function Onboarding({ onDone }: { onDone: (token: string, user: Me, isNew: boolean) => void }) {
  const [mode, setMode] = useState<Mode>('register');
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = mode === 'register' ? await api.register(username, name, password) : await api.login(username, password);
      play('pop', 0.5);
      buzz('success');
      onDone(res.token, res.user, mode === 'register');
    } catch (err) {
      buzz('heavy');
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto no-scrollbar bg-night text-white" style={{ paddingTop: 'var(--safe-top)' }}>
      <div className="min-h-full flex flex-col lg:flex-row max-w-5xl mx-auto">
        {/* Герой */}
        <div className="relative flex-1 min-h-[300px] lg:min-h-0 flex flex-col items-center justify-center px-6 pt-10 pb-6 overflow-hidden">
          <div
            className="absolute inset-6 rounded-[48px] opacity-90"
            style={{ background: 'radial-gradient(circle at 30% 30%, rgba(180,156,255,.35) 0, transparent 55%), radial-gradient(circle at 70% 70%, rgba(111,231,255,.25) 0, transparent 60%)' }}
          />
          {FLOATERS.map((f) => (
            <motion.img
              key={f.src}
              src={f.src}
              alt=""
              className="absolute w-16 h-16 lg:w-24 lg:h-24 drop-shadow-xl pointer-events-none"
              style={{ left: f.x, top: f.y, rotate: f.r }}
              initial={{ scale: 0, opacity: 0 }}
              animate={{ scale: 1, opacity: 1, y: [0, -10, 0] }}
              transition={{ scale: { delay: f.d * 0.5, type: 'spring' }, y: { duration: 3.2, repeat: Infinity, delay: f.d } }}
            />
          ))}
          <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', bounce: 0.5 }}>
            <img src="./mascot/wave.webp" alt="" className="relative w-32 h-32 lg:w-40 lg:h-40 drop-shadow-2xl" draggable={false} />
          </motion.div>
          <h1 className="relative page-title text-[60px] lg:text-[88px] mt-5 text-white">glow</h1>
          <p className="relative mt-3 text-center text-white/60 font-bold text-base lg:text-lg max-w-[300px]">
            Видишь друзей на карте, пишешь им и кидаешь бампы
          </p>
        </div>

        {/* Форма */}
        <div className="lg:w-[440px] flex flex-col justify-center px-5 pb-8 lg:py-10" style={{ paddingBottom: 'calc(var(--safe-bottom) + 24px)' }}>
          <form onSubmit={submit} className="bg-[#111113] border border-white/[0.06] rounded-[32px] p-5 shadow-float">
            <div className="grid grid-cols-2 bg-black/40 rounded-full p-1 mb-5" role="tablist">
              {(['register', 'login'] as Mode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => {
                    setMode(m);
                    setError('');
                  }}
                  className={`py-2.5 rounded-full text-sm font-extrabold transition ${mode === m ? 'bg-white text-black shadow' : 'text-mute'}`}
                >
                  {m === 'register' ? 'Новый аккаунт' : 'Уже есть'}
                </button>
              ))}
            </div>

            <Field label="Ник" hint={mode === 'register' ? 'По нему тебя найдут друзья' : undefined}>
              <div className="flex items-center">
                <span className="pl-4 text-mute font-bold">@</span>
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''))}
                  placeholder="nickname"
                  autoCapitalize="none"
                  autoComplete="username"
                  maxLength={20}
                  className="flex-1 bg-transparent py-3.5 pr-4 pl-1 outline-none font-semibold"
                  required
                />
              </div>
            </Field>

            {mode === 'register' && (
              <Field label="Имя">
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Как тебя зовут"
                  maxLength={40}
                  className="w-full bg-transparent py-3.5 px-4 outline-none font-semibold"
                  required
                />
              </Field>
            )}

            <Field label="Пароль" hint={mode === 'register' ? 'Минимум 6 символов — чтобы зайти с другого устройства' : undefined}>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Минимум 4 символа"
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                className="w-full bg-transparent py-3.5 px-4 outline-none font-semibold"
                required
              />
            </Field>

            {error && <p className="text-sm font-bold text-pink mb-3 px-1" role="alert">{error}</p>}

            <motion.button
              whileTap={{ scale: 0.97 }}
              disabled={busy}
              className="btn-glow w-full h-14 disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {busy && <Loader2 className="w-5 h-5 animate-spin" />}
              {mode === 'register' ? 'создать аккаунт' : 'войти'}
            </motion.button>
          </form>
        </div>
      </div>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block mb-3">
      <span className="flex items-baseline justify-between px-1 mb-1.5">
        <span className="text-xs font-bold text-white/70">{label}</span>
        {hint && <span className="text-[11px] font-semibold text-mute">{hint}</span>}
      </span>
      <div className="bg-[#232325] rounded-2xl border-2 border-transparent focus-within:border-glow-a/60 transition">{children}</div>
    </label>
  );
}
