import { useEffect, useRef, useState } from 'react';
import { play } from '@/lib/fx';
import { blobToDataUrl } from '@/lib/media';

const MAX_SEC = 120;
// Ниже этого пика считаем, что микрофон отдал тишину (выключен или выбран не тот)
const SILENCE_PEAK = 0.02;

function pickMime() {
  const options = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  return options.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(m)) ?? '';
}

/** Запись голосовых через MediaRecorder + живой уровень громкости */
export function useRecorder(onDone: (dataUrl: string, seconds: number) => void, onFail: (msg: string) => void) {
  const onError = (msg: string) => {
    play('record_error', 0.6);
    onFail(msg);
  };
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const started = useRef(0);
  const cancelled = useRef(false);
  const timer = useRef<number | null>(null);
  const meter = useRef<{ ctx: AudioContext; raf: number } | null>(null);
  const peak = useRef(0);

  const stopMeter = () => {
    if (!meter.current) return;
    cancelAnimationFrame(meter.current.raf);
    void meter.current.ctx.close().catch(() => undefined);
    meter.current = null;
  };

  const startMeter = (stream: MediaStream) => {
    try {
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Float32Array(analyser.fftSize);
      let shown = 0;
      const tick = (now: number) => {
        analyser.getFloatTimeDomainData(data);
        let max = 0;
        for (let i = 0; i < data.length; i++) max = Math.max(max, Math.abs(data[i]));
        peak.current = Math.max(peak.current, max);
        // Перерисовка ~30 раз в секунду: на 120 Гц иначе весь чат рендерится 120 раз в секунду
        if (now - shown > 33) {
          shown = now;
          setLevel((prev) => prev * 0.6 + Math.min(1, max * 2.5) * 0.4);
        }
        if (meter.current) meter.current.raf = requestAnimationFrame(tick);
      };
      meter.current = { ctx, raf: requestAnimationFrame(tick) };
    } catch {
      // Без AudioContext просто не показываем уровень и не проверяем тишину
      peak.current = 1;
    }
  };

  const cleanup = () => {
    if (timer.current) window.clearInterval(timer.current);
    stopMeter();
    rec.current?.stream.getTracks().forEach((t) => t.stop());
    rec.current = null;
    setRecording(false);
    setSeconds(0);
    setLevel(0);
  };

  useEffect(() => () => {
    cancelled.current = true;
    if (rec.current?.state === 'recording') rec.current.stop();
    cleanup();
  }, []);

  const start = async () => {
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      onError('Запись голоса тут не поддерживается');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, sampleRate: 48000, echoCancellation: true, noiseSuppression: true, autoGainControl: false }
      });
      const mime = pickMime();
      const r = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 96000 } : undefined);
      chunks.current = [];
      cancelled.current = false;
      peak.current = 0;
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.onstop = async () => {
        const secs = (Date.now() - started.current) / 1000;
        const blob = new Blob(chunks.current, { type: r.mimeType || 'audio/webm' });
        const silent = peak.current < SILENCE_PEAK;
        cleanup();
        if (cancelled.current || secs < 0.7) return;
        if (silent) {
          onError('Микрофон ничего не записал. Проверь, что он включён и выбран в настройках звука');
          return;
        }
        onDone(await blobToDataUrl(blob), secs);
      };
      r.start(250);
      play('record', 0.5);
      rec.current = r;
      started.current = Date.now();
      startMeter(stream);
      setRecording(true);
      timer.current = window.setInterval(() => {
        const s = Math.floor((Date.now() - started.current) / 1000);
        setSeconds(s);
        if (s >= MAX_SEC) r.stop();
      }, 250);
    } catch {
      onError('Нет доступа к микрофону');
    }
  };

  const stop = () => {
    cancelled.current = false;
    if (rec.current?.state === 'recording') rec.current.stop();
  };

  const cancel = () => {
    cancelled.current = true;
    if (rec.current?.state === 'recording') rec.current.stop();
    else cleanup();
  };

  return { recording, seconds, level, start, stop, cancel };
}
