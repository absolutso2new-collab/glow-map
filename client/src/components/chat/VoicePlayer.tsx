import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { mediaUrl } from '@/lib/config';
import { formatDuration } from '@/lib/format';

// Псевдо-волна: стабильная для каждого сообщения
function bars(seed: number, n = 26) {
  const out: number[] = [];
  let x = seed % 9973 || 7;
  for (let i = 0; i < n; i++) {
    x = (x * 16807) % 2147483647;
    out.push(0.3 + ((x % 1000) / 1000) * 0.7);
  }
  return out;
}

export function VoicePlayer({ src, duration, seed, mine }: { src: string; duration?: number; seed: number; mine: boolean }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [total, setTotal] = useState(duration ?? 0);

  useEffect(() => () => audio.current?.pause(), []);

  const toggle = () => {
    if (!audio.current) {
      const a = new Audio(mediaUrl(src) ?? src);
      // В записях из браузера (webm) длительности в файле нет — берём её из сообщения
      a.ontimeupdate = () => {
        const len = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : duration || 0;
        setProgress(len ? Math.min(1, a.currentTime / len) : 0);
      };
      a.onloadedmetadata = () => Number.isFinite(a.duration) && a.duration > 0 && setTotal(a.duration);
      a.onended = () => {
        setPlaying(false);
        setProgress(0);
      };
      audio.current = a;
    }
    if (playing) {
      audio.current.pause();
      setPlaying(false);
    } else {
      void audio.current.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    }
  };

  const wave = bars(seed);
  return (
    <div className="flex items-center gap-2.5 min-w-[200px]">
      <button
        onClick={toggle}
        className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${mine ? 'bg-black text-white' : 'bg-gradient-to-b from-glow-a to-glow-b text-black'}`}
        aria-label={playing ? 'Пауза' : 'Слушать'}
      >
        {playing ? <Pause className="w-5 h-5" fill="currentColor" /> : <Play className="w-5 h-5 ml-0.5" fill="currentColor" />}
      </button>
      <div className="flex items-center gap-[3px] h-8 flex-1">
        {wave.map((h, i) => (
          <span
            key={i}
            className="w-[3px] rounded-full transition-colors"
            style={{
              height: `${h * 100}%`,
              background: i / wave.length <= progress ? (mine ? '#000' : '#6FE7FF') : mine ? 'rgba(0,0,0,0.3)' : 'rgba(255,255,255,0.25)'
            }}
          />
        ))}
      </div>
      <span className={`text-xs font-bold tabular-nums ${mine ? 'text-black/60' : 'text-mute'}`}>{formatDuration(total)}</span>
    </div>
  );
}
