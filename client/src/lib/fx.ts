import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { assetUrl, isNative } from './config';
import { useStore } from './store';

// ---------- звуки ----------

interface Def {
  file: string;
  /** Не дольше стольки секунд: у части записей длинный хвост, он плавно гаснет */
  max?: number;
}

const SOUNDS = {
  tap: { file: 'tap.mp3', max: 0.6 },
  pop: { file: 'pop.mp3', max: 0.9 },
  send: { file: 'send.mp3' },
  message: { file: 'message.mp3', max: 1.8 },
  notify: { file: 'notify.mp3', max: 1.8 },
  coin: { file: 'coin.mp3', max: 1.4 },
  buy: { file: 'buy.mp3' },
  error: { file: 'error.mp3' },
  open: { file: 'open.mp3', max: 1.1 },
  close: { file: 'close.mp3' },
  record: { file: 'record.mp3' },
  record_error: { file: 'record_error.mp3' },
  flood: { file: 'flood.mp3' },
  combo1: { file: 'combo1.mp3' },
  combo2: { file: 'combo2.mp3' },
  combo3: { file: 'combo3.mp3' },
  combo4: { file: 'combo4.mp3' },
  combo5: { file: 'combo5.mp3' },
  combo6: { file: 'combo6.mp3' },
  combo7: { file: 'combo7.mp3' },
  friend: { file: 'friend.mp3' },
  gift: { file: 'gift.mp3' },
  gift_rare: { file: 'gift_rare.mp3', max: 3 },
  daily: { file: 'daily.mp3', max: 2.6 },
  bump: { file: 'sticker_sfx.mp3' },
  kiss: { file: 'cartoon.wav' }
} satisfies Record<string, Def>;

export type SoundId = keyof typeof SOUNDS;

const cache = new Map<string, HTMLAudioElement>();
// Звуки декодируются один раз и играют через Web Audio: на Android каждый new Audio() — отдельный
// медиаплеер, от частых тапов они копятся и тормозят. Если декодировать не вышло — старый путь через <audio>.
let ctx: AudioContext | null = null;

interface Ready {
  buf: AudioBuffer;
  /** С какой секунды звук слышен (до этого тишина) */
  from: number;
  /** Сколько секунд слышно */
  len: number;
  /** Множитель, выравнивающий громкость разных файлов */
  gain: number;
}
const ready = new Map<string, Promise<Ready | null>>();

function audioCtx() {
  if (!ctx) {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    ctx = new Ctx();
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  return ctx;
}

/** Файл как ArrayBuffer: fetch не умеет file:// (приложение для ПК), XHR умеет */
function load(url: string): Promise<ArrayBuffer> {
  if (location.protocol !== 'file:') return fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))));
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('GET', url);
    x.responseType = 'arraybuffer';
    x.onload = () => (x.response ? resolve(x.response as ArrayBuffer) : reject(new Error('empty')));
    x.onerror = () => reject(new Error('xhr'));
    x.send();
  });
}

const TARGET_RMS = 0.2;

/** Где звук начинается и кончается (тишина по краям не нужна) и во сколько раз его усилить до общей громкости */
function analyse(buf: AudioBuffer): Ready {
  const chans = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
  const n = buf.length;
  let top = 0;
  for (const c of chans) for (let i = 0; i < n; i++) top = Math.max(top, Math.abs(c[i]));
  // Тишина — всё, что на 28 дБ тише самого громкого места: у тихих файлов порог ниже, чем у громких
  const quiet = Math.max(0.002, top * 0.04);
  let first = 0;
  let last = n - 1;
  const loud = (i: number) => chans.some((c) => Math.abs(c[i]) > quiet);
  while (first < n && !loud(first)) first++;
  while (last > first && !loud(last)) last--;
  if (first >= last) return { buf, from: 0, len: buf.duration, gain: 1 };
  let sum = 0;
  let peak = 0;
  for (let i = first; i <= last; i++) {
    for (const c of chans) {
      const v = Math.abs(c[i]);
      sum += v * v;
      if (v > peak) peak = v;
    }
  }
  const rms = Math.sqrt(sum / ((last - first + 1) * chans.length));
  const gain = Math.min(6, 0.95 / (peak || 1), TARGET_RMS / (rms || TARGET_RMS));
  const rate = buf.sampleRate;
  return { buf, from: Math.max(0, first / rate - 0.01), len: (last - first) / rate + 0.06, gain };
}

function prepare(url: string, c: AudioContext) {
  let p = ready.get(url);
  if (!p) {
    p = load(url)
      .then((data) => c.decodeAudioData(data))
      .then(analyse)
      .catch(() => null);
    ready.set(url, p);
  }
  return p;
}

function playElement(url: string, volume: number) {
  let base = cache.get(url);
  if (!base) {
    base = new Audio(url);
    base.preload = 'auto';
    cache.set(url, base);
  }
  const node = base.cloneNode(true) as HTMLAudioElement;
  node.volume = Math.min(1, volume);
  node.onended = () => node.removeAttribute('src');
  void node.play().catch(() => undefined);
}

/** Заранее декодирует частые звуки интерфейса: иначе первая отправка или открытие шторки подвисает на разбор файла */
export function preloadSounds() {
  const c = audioCtx();
  if (!c) return;
  const names: SoundId[] = ['send', 'message', 'tap', 'pop', 'open', 'close', 'notify', 'coin', 'error'];
  const next = () => {
    const id = names.shift();
    if (!id) return;
    void prepare('./sounds/' + SOUNDS[id].file, c).then(() => window.setTimeout(next, 120));
  };
  next();
}

/** Заранее готовит звуки (стикеров, серии бросков): первый бросок иначе ждёт загрузки и разбора файла и звучит с опозданием */
export function warmSounds(ids: string[]) {
  const c = audioCtx();
  if (!c) return;
  const queue = [...new Set(ids)];
  const next = () => {
    const id = queue.shift();
    if (!id) return;
    const def: Def | undefined = (SOUNDS as Record<string, Def>)[id];
    void prepare(def ? `./sounds/${def.file}` : assetUrl(`sounds/${id}`), c).then(() => window.setTimeout(next, 50));
  };
  next();
}

let lastUi = 0;

/** Звук по имени (tap, pop…) или файл из ./sounds (у каждого стикера свой) */
export function play(id: SoundId | string, volume = 0.5) {
  if (!useStore.getState().soundOn) return;
  try {
    const def: Def | undefined = (SOUNDS as Record<string, Def>)[id];
    const local = def ? `./sounds/${def.file}` : `./sounds/${id}`;
    const remote = def ? local : assetUrl(`sounds/${id}`);
    const now = Date.now();
    // Уведомление сверху не должно звучать поверх другого звука, который только что сыграл
    if (id === 'notify' && now - lastUi < 450) return;
    lastUi = now;
    const c = audioCtx();
    if (!c) return playElement(local, volume);
    void prepare(remote, c)
      .then((r) => r ?? (remote !== local ? prepare(local, c) : null))
      .then((r) => {
      if (!r) return playElement(local, volume);
      const len = Math.min(r.len, def?.max ?? r.len);
      const fade = Math.min(0.12, len * 0.4);
      const t0 = c.currentTime;
      const src = c.createBufferSource();
      const gain = c.createGain();
      // Громкость выравниваем только у звуков интерфейса: стикеры остаются как были
      const level = volume * (def ? r.gain : 1);
      gain.gain.setValueAtTime(level, t0);
      gain.gain.setValueAtTime(level, t0 + len - fade);
      gain.gain.linearRampToValueAtTime(0, t0 + len);
      src.buffer = r.buf;
      src.connect(gain).connect(c.destination);
      src.onended = () => {
        src.disconnect();
        gain.disconnect();
      };
      src.start(t0, def ? r.from : 0, def ? len : undefined);
    });
  } catch {
    /* звук не критичен */
  }
}

// ---------- вибрация ----------

export function buzz(kind: 'light' | 'medium' | 'heavy' | 'success' = 'light') {
  try {
    if (isNative) {
      if (kind === 'success') void Haptics.notification({ type: NotificationType.Success });
      else void Haptics.impact({ style: kind === 'heavy' ? ImpactStyle.Heavy : kind === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light });
      return;
    }
    navigator.vibrate?.(kind === 'heavy' ? [30, 40, 30] : kind === 'success' ? [15, 30, 15] : 12);
  } catch {
    /* вибрация не критична */
  }
}
