import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Copy, Download, MoreHorizontal, Star, Trash2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useBackClose } from '@/lib/back';
import { mediaUrl } from '@/lib/config';
import { play } from '@/lib/fx';
import { actions, useStore } from '@/lib/store';
import type { AvatarItem } from '@/lib/types';

interface Props {
  userId: string;
  name: string;
  username?: string;
  /** Адрес текущей аватарки: показываем сразу, пока грузится вся история */
  current: string | null;
  isMe: boolean;
  onClose: () => void;
}

interface MenuState {
  x: number;
  y: number;
  index: number;
  confirmDelete: boolean;
}

const LONG_PRESS_MS = 480;

async function imageBlob(image: string) {
  const res = await fetch(mediaUrl(image) ?? image);
  if (!res.ok) throw new Error('Не удалось загрузить картинку');
  return res.blob();
}

/** «Сохранить как…»: системный диалог, где он есть, иначе обычная загрузка файла */
async function saveImage(image: string) {
  const blob = await imageBlob(image);
  const ext = (blob.type.split('/')[1] || 'webp').replace('jpeg', 'jpg');
  const picker = (window as unknown as { showSaveFilePicker?: (o: unknown) => Promise<{ createWritable: () => Promise<{ write: (b: Blob) => Promise<void>; close: () => Promise<void> }> }> }).showSaveFilePicker;
  if (picker) {
    try {
      const handle = await picker({ suggestedName: `avatar.${ext}`, types: [{ description: 'Изображение', accept: { [blob.type]: [`.${ext}`] } }] });
      const w = await handle.createWritable();
      await w.write(blob);
      await w.close();
      return true;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return false;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `avatar.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}

/** Копирует картинку в буфер: браузеры принимают только PNG, поэтому перегоняем через canvas */
async function copyImage(image: string) {
  const blob = await imageBlob(image);
  const bmp = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  canvas.getContext('2d')!.drawImage(bmp, 0, 0);
  const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'));
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
}

/** История аватарок как в Telegram: на весь экран, карусель, меню по правой кнопке и долгому нажатию */
export function AvatarViewer({ userId, name, username, current, isMe, onClose }: Props) {
  useBackClose(onClose);
  const [items, setItems] = useState<AvatarItem[]>(() => (current ? [{ id: -1, url: current, createdAt: 0, isPrimary: true }] : []));
  const [index, setIndex] = useState(0);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const press = useRef<{ timer: number; x: number; y: number; fired: boolean } | null>(null);
  const loaded = useRef(false);

  useEffect(() => {
    let alive = true;
    api
      .avatarsOf(userId)
      .then((r) => {
        if (!alive || !r.avatars.length) return;
        setItems(r.avatars);
        loaded.current = true;
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [userId]);

  // Когда пришла вся история — открываем на текущей аватарке
  useEffect(() => {
    if (!loaded.current) return;
    const at = Math.max(0, items.findIndex((i) => i.isPrimary));
    setIndex(at);
    requestAnimationFrame(() => track.current?.scrollTo({ left: at * (track.current?.clientWidth ?? 0) }));
  }, [items.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = useCallback(
    (to: number) => {
      const box = track.current;
      if (!box) return;
      const next = Math.max(0, Math.min(items.length - 1, to));
      box.scrollTo({ left: next * box.clientWidth, behavior: 'smooth' });
    },
    [items.length]
  );

  // Стрелки на клавиатуре
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') go(index - 1);
      if (e.key === 'ArrowRight') go(index + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, index]);

  // Escape сначала закрывает меню, и только потом окно
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenu(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [menu]);

  const onScroll = () => {
    const box = track.current;
    if (!box || !box.clientWidth) return;
    setIndex(Math.round(box.scrollLeft / box.clientWidth));
  };

  const openMenu = (x: number, y: number, i: number) => setMenu({ x, y, index: i, confirmDelete: false });

  const cancelPress = () => {
    if (press.current) window.clearTimeout(press.current.timer);
  };

  const onPointerDown = (e: React.PointerEvent, i: number) => {
    // Долгое нажатие — только пальцем; мышь открывает меню правой кнопкой
    if (e.pointerType === 'mouse') return;
    cancelPress();
    const { clientX: x, clientY: y } = e;
    press.current = {
      x,
      y,
      fired: false,
      timer: window.setTimeout(() => {
        if (press.current) press.current.fired = true;
        openMenu(x, y, i);
      }, LONG_PRESS_MS)
    };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const p = press.current;
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) cancelPress();
  };

  const item = menu ? items[menu.index] : null;
  const run = async (kind: 'main' | 'save' | 'copy' | 'delete') => {
    if (!item) return;
    if (kind === 'delete' && !menu?.confirmDelete) {
      setMenu((m) => (m ? { ...m, confirmDelete: true } : m));
      return;
    }
    setMenu(null);
    try {
      if (kind === 'save') {
        if (await saveImage(item.url)) actions.toast({ text: 'Картинка сохранена', icon: '💾' });
      } else if (kind === 'copy') {
        await copyImage(item.url);
        actions.toast({ text: 'Картинка скопирована', icon: '📋' });
      } else if (kind === 'main') {
        const { user } = await api.avatarMain(item.id);
        useStore.setState({ me: user });
        setItems((list) => list.map((i) => ({ ...i, isPrimary: i.id === item.id })));
        play('pop', 0.4);
        actions.toast({ text: 'Аватарка обновлена', icon: '✅' });
      } else {
        const { user } = await api.avatarDelete(item.id);
        useStore.setState({ me: user });
        const left = items.filter((i) => i.id !== item.id);
        if (!left.length) return onClose();
        // Если удалили основную, основной станет самая новая из оставшихся — так же считает сервер
        const wasCurrent = item.isPrimary;
        setItems(left.map((i, n) => ({ ...i, isPrimary: wasCurrent ? n === 0 : i.isPrimary })));
        setIndex((i) => Math.min(i, left.length - 1));
        play('close', 0.4);
      }
    } catch (e) {
      actions.toast({ text: (e as Error).message || 'Не получилось', icon: '⚠️' });
    }
  };

  const shown = items[index];
  const date = shown?.createdAt ? new Date(shown.createdAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const canMain = !!menu && isMe && !!item && !item.isPrimary && item.id > 0;
  const canDelete = !!menu && isMe && !!item && item.id > 0;

  // Меню не выходит за край экрана
  const MENU_W = 230;
  const menuRows = 2 + (canMain ? 1 : 0) + (canDelete ? 1 : 0);
  const left = menu ? Math.max(8, Math.min(menu.x, window.innerWidth - MENU_W - 8)) : 0;
  const top = menu ? Math.max(8, Math.min(menu.y, window.innerHeight - menuRows * 48 - 20)) : 0;

  return createPortal(
    <motion.div
      className="fixed inset-0 z-[65] bg-black/85 backdrop-blur-xl text-white flex flex-col"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      role="dialog"
      aria-label="Аватарки"
    >
      <div className="shrink-0 flex items-center gap-2 px-4" style={{ paddingTop: 'calc(var(--safe-top) + 14px)', paddingBottom: 10 }}>
        <p className="flex-1 min-w-0 font-extrabold text-[17px] truncate">{name}</p>
        <button
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            openMenu(r.right - 230, r.bottom + 6, index);
          }}
          aria-label="Действия"
          className="w-11 h-11 rounded-full bg-white/10 flex items-center justify-center"
        >
          <MoreHorizontal className="w-5 h-5" />
        </button>
        <button onClick={onClose} aria-label="Закрыть" className="w-11 h-11 rounded-full bg-white/10 flex items-center justify-center">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="relative flex-1 min-h-0">
        <div ref={track} onScroll={onScroll} className="absolute inset-0 flex overflow-x-auto snap-x snap-mandatory no-scrollbar">
          {items.map((it, i) => (
            <div key={it.id} className="w-full h-full shrink-0 snap-center flex items-center justify-center p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
              <img
                src={mediaUrl(it.url) ?? ''}
                alt={`Аватарка ${i + 1}`}
                draggable={false}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openMenu(e.clientX, e.clientY, i);
                }}
                onPointerDown={(e) => onPointerDown(e, i)}
                onPointerMove={onPointerMove}
                onPointerUp={cancelPress}
                onPointerCancel={cancelPress}
                onPointerLeave={cancelPress}
                className="max-w-full max-h-full object-contain rounded-[28px] select-none"
                style={{ WebkitTouchCallout: 'none', touchAction: 'pan-x' } as React.CSSProperties}
              />
            </div>
          ))}
        </div>
        {items.length > 1 && index > 0 && (
          <button onClick={() => go(index - 1)} aria-label="Предыдущая" className="hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 items-center justify-center">
            <ChevronLeft className="w-6 h-6" />
          </button>
        )}
        {items.length > 1 && index < items.length - 1 && (
          <button onClick={() => go(index + 1)} aria-label="Следующая" className="hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 items-center justify-center">
            <ChevronRight className="w-6 h-6" />
          </button>
        )}
      </div>

      <div className="shrink-0 px-4" style={{ paddingTop: 10, paddingBottom: 'calc(var(--safe-bottom) + 16px)' }}>
        {items.length > 1 && (
          <div className="mb-3 flex justify-center gap-2 overflow-x-auto no-scrollbar" role="tablist" aria-label="Миниатюры">
            {items.map((it, i) => (
              <button
                key={it.id}
                role="tab"
                aria-selected={i === index}
                aria-label={`Фото ${i + 1}`}
                onClick={() => go(i)}
                className={`w-12 h-12 shrink-0 rounded-[12px] overflow-hidden transition ${i === index ? 'ring-2 ring-white opacity-100' : 'opacity-50 hover:opacity-80'}`}
              >
                <img src={mediaUrl(it.url) ?? ''} alt="" className="w-full h-full object-cover" draggable={false} />
              </button>
            ))}
          </div>
        )}
        <p className="text-[13px] font-bold text-white/70" data-testid="avatar-caption">
          Фотография {Math.min(index + 1, items.length)} из {items.length}
          {username ? ` · @${username}` : ''}
          {date ? ` · ${date}` : ''}
        </p>
      </div>

      {menu && (
        <>
          <div className="fixed inset-0 z-[66]" onPointerDown={() => setMenu(null)} onContextMenu={(e) => (e.preventDefault(), setMenu(null))} />
          <motion.div
            role="menu"
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.12 }}
            className="glass-panel fixed z-[67] rounded-[18px] p-1.5 origin-top-left"
            style={{ left, top, width: MENU_W }}
          >
            {canMain && <MenuItem icon={<Star className="w-[18px] h-[18px]" />} label="Сделать основной" onClick={() => void run('main')} />}
            <MenuItem icon={<Download className="w-[18px] h-[18px]" />} label="Сохранить как…" onClick={() => void run('save')} />
            <MenuItem icon={<Copy className="w-[18px] h-[18px]" />} label="Копировать" onClick={() => void run('copy')} />
            {canDelete && <MenuItem icon={<Trash2 className="w-[18px] h-[18px]" />} label={menu.confirmDelete ? 'Точно удалить?' : 'Удалить'} danger onClick={() => void run('delete')} />}
          </motion.div>
        </>
      )}
    </motion.div>,
    document.body
  );
}

function MenuItem({ icon, label, onClick, danger }: { icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button role="menuitem" onClick={onClick} className={`w-full h-12 px-3 rounded-[12px] flex items-center gap-3 text-[15px] font-bold hover:bg-white/10 active:bg-white/15 ${danger ? 'text-pink' : ''}`}>
      {icon}
      {label}
    </button>
  );
}
