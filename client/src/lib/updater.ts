// Обновление самого приложения: смотрим последний релиз в публичном репозитории и ставим его поверх.
// На телефоне ставит APK (системное окно установки), на ПК заменяет exe и перезапускает Glow.
import { registerPlugin } from '@capacitor/core';
import { create } from 'zustand';
import { isElectron, isNative } from './config';

const REPO = 'absolutso2new-collab/glow-releases';
const SNOOZE_KEY = 'glow:update-snooze';
const SNOOZE_MS = 24 * 3600 * 1000;

export interface UpdateInfo {
  version: string;
  notes: string[];
  url: string;
  size: number;
}

interface UpdaterPlugin {
  install(o: { url: string; version: string }): Promise<void>;
  addListener(ev: 'progress', cb: (e: { done: number; total: number }) => void): Promise<{ remove: () => void }>;
}
const Updater = registerPlugin<UpdaterPlugin>('Updater');

interface DesktopBridge {
  installUpdate?: (url: string, version: string) => Promise<{ ok: boolean; error?: string }>;
  onUpdateProgress?: (cb: (p: { done: number; total: number }) => void) => () => void;
}
const desktop = () => (window as unknown as { glowDesktop?: DesktopBridge }).glowDesktop;

/** Только приложения умеют обновлять себя; веб-версия и так всегда свежая */
export const canSelfUpdate = isNative || (isElectron && !!desktop()?.installUpdate);

interface UpdateState {
  info: UpdateInfo | null;
  open: boolean;
  phase: 'ready' | 'downloading' | 'error';
  progress: number;
  error: string;
}

export const useUpdate = create<UpdateState>(() => ({ info: null, open: false, phase: 'ready', progress: 0, error: '' }));

const parts = (v: string) => v.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
function isNewer(a: string, b: string) {
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d > 0;
  }
  return false;
}

function snoozed(version: string) {
  try {
    const [v, at] = (localStorage.getItem(SNOOZE_KEY) || '').split('|');
    return v === version && Date.now() - Number(at) < SNOOZE_MS;
  } catch {
    return false;
  }
}

/** 'found' — есть новая версия (окно открыто); 'none' — стоит последняя; 'error' — не удалось проверить */
export async function checkForUpdate(manual = false): Promise<'found' | 'none' | 'error'> {
  if (!canSelfUpdate) return 'none';
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
    if (!res.ok) return res.status === 404 ? 'none' : 'error';
    const rel = (await res.json()) as { tag_name: string; body?: string; assets: { name: string; browser_download_url: string; size: number }[] };
    const version = String(rel.tag_name || '').replace(/^v/i, '');
    if (!version || !isNewer(version, __APP_VERSION__)) return 'none';
    const asset = rel.assets.find((a) => a.name.toLowerCase().endsWith(isNative ? '.apk' : '.exe'));
    if (!asset) return 'none';
    if (!manual && snoozed(version)) return 'none';
    const notes = (rel.body || '')
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-*•]\s*/, '').replace(/[`*_#]/g, '').trim())
      .filter(Boolean)
      .slice(0, 8);
    useUpdate.setState({ info: { version, notes, url: asset.browser_download_url, size: asset.size }, open: true, phase: 'ready', progress: 0, error: '' });
    return 'found';
  } catch {
    return 'error';
  }
}

export function dismissUpdate() {
  const { info, phase } = useUpdate.getState();
  if (info && phase !== 'downloading') {
    try {
      localStorage.setItem(SNOOZE_KEY, `${info.version}|${Date.now()}`);
    } catch {
      /* хранилище недоступно */
    }
  }
  useUpdate.setState({ open: false });
}

export async function installUpdate() {
  const { info } = useUpdate.getState();
  if (!info) return;
  useUpdate.setState({ phase: 'downloading', progress: 0, error: '' });
  const onProgress = ({ done, total }: { done: number; total: number }) =>
    useUpdate.setState({ progress: total > 0 ? Math.min(1, done / total) : 0 });
  let stop: (() => void) | undefined;
  try {
    if (isNative) {
      const h = await Updater.addListener('progress', onProgress);
      stop = () => h.remove();
      await Updater.install({ url: info.url, version: info.version });
      // Системное окно установки открыто; если человек его закроет — можно нажать «обновить» ещё раз
      useUpdate.setState({ phase: 'ready', progress: 1 });
    } else {
      const d = desktop()!;
      stop = d.onUpdateProgress?.(onProgress);
      const r = await d.installUpdate!(info.url, info.version);
      if (!r.ok) throw new Error(r.error || 'Не удалось обновить');
      // Приложение закроется само и откроется уже новым
    }
  } catch (e) {
    useUpdate.setState({ phase: 'error', error: (e as Error).message || 'Не удалось обновить' });
  } finally {
    stop?.();
  }
}

/** Проверяем при запуске и потом раз в несколько часов, пока приложение открыто */
let checksStarted = false;
export function startUpdateChecks() {
  if (!canSelfUpdate || checksStarted) return;
  checksStarted = true;
  window.setTimeout(() => void checkForUpdate(), 5000);
  window.setInterval(() => document.visibilityState === 'visible' && !useUpdate.getState().open && void checkForUpdate(), 4 * 3600 * 1000);
}
