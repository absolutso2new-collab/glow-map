import { AnimatePresence } from 'framer-motion';
import { Download, Loader2 } from 'lucide-react';
import { buzz, play } from '@/lib/fx';
import { dismissUpdate, installUpdate, useUpdate } from '@/lib/updater';
import { isNative } from '@/lib/config';
import { Sheet } from './ui/Sheet';

const mb = (n: number) => `${(n / 1048576).toFixed(0)} МБ`;

/** Вышла новая версия: что нового и кнопка «обновить» */
export function UpdateDialog() {
  const { info, open, phase, progress, error } = useUpdate();
  const busy = phase === 'downloading';
  const close = () => !busy && dismissUpdate();

  return (
    <AnimatePresence>
      {open && info && (
        <Sheet key="update" onClose={close}>
          <div className="px-6 pb-3">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 shrink-0 rounded-[22px] bg-gradient-to-br from-glow-a to-glow-b flex items-center justify-center">
                <Download className="w-8 h-8" />
              </div>
              <div className="min-w-0">
                <h2 className="page-title text-[28px] leading-tight">новая версия</h2>
                <p className="font-bold text-mute">
                  glow {info.version}
                  {info.size > 0 && ` · ${mb(info.size)}`}
                </p>
              </div>
            </div>

            {info.notes.length > 0 && (
              <ul className="mt-5 space-y-2 max-h-[34vh] overflow-y-auto">
                {info.notes.map((n, i) => (
                  <li key={i} className="flex gap-2.5 font-bold text-[15px] text-white/85">
                    <span className="text-glow-a">•</span>
                    <span className="min-w-0">{n}</span>
                  </li>
                ))}
              </ul>
            )}

            {busy && (
              <div className="mt-6">
                <div className="h-3 rounded-full bg-white/10 overflow-hidden">
                  <div className="h-full rounded-full bg-gradient-to-r from-glow-a to-glow-b transition-[width] duration-200" style={{ width: `${Math.max(4, progress * 100)}%` }} />
                </div>
                <p className="mt-2 text-sm font-bold text-mute">{progress >= 1 ? 'устанавливаем…' : `скачиваем… ${Math.round(progress * 100)}%`}</p>
              </div>
            )}
            {phase === 'error' && <p className="mt-4 text-sm font-bold text-pink">{error}</p>}
            {phase === 'ready' && progress >= 1 && isNative && (
              <p className="mt-4 text-sm font-bold text-mute">Если окно установки закрылось, нажми «обновить» ещё раз.</p>
            )}

            <button
              onClick={() => {
                play('pop', 0.5);
                buzz('light');
                void installUpdate();
              }}
              disabled={busy}
              className="btn-glow mt-6 w-full h-14 flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : phase === 'error' ? 'попробовать ещё раз' : 'обновить'}
            </button>
            {!busy && (
              <button onClick={close} className="mt-2 w-full h-12 font-extrabold text-mute">
                позже
              </button>
            )}
          </div>
        </Sheet>
      )}
    </AnimatePresence>
  );
}
