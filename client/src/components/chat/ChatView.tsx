import { KeyboardEvent, memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Check, CheckCheck, Copy, ImagePlus, Loader2, Mic, RotateCw, SendHorizontal, Smile, Store, Trash2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { mediaUrl } from '@/lib/config';
import { ago, clock, dayLabel, formatDuration } from '@/lib/format';
import { buzz, play } from '@/lib/fx';
import { compressImage, pickFile } from '@/lib/media';
import { sendTyping } from '@/lib/realtime';
import { actions, useStore } from '@/lib/store';
import { REACTIONS, stickerById, useOwnedStickers } from '@/lib/stickers';
import type { Friend, Message } from '@/lib/types';
import { Avatar } from '../ui/Avatar';
import { Page } from '../ui/Page';
import { StickerImg } from '../ui/StickerImg';
import { useRecorder } from './useRecorder';
import { VoicePlayer } from './VoicePlayer';
import { lazyNamed } from '@/lib/lazy';

const AvatarViewer = lazyNamed(() => import('../profile/AvatarViewer'), 'AvatarViewer');

const EMPTY: Message[] = [];

// Чат перерисовывается, только когда изменилось то, что в нём видно, — а не при каждой новой точке друга на карте
const sameFriend = (a?: Friend, b?: Friend) =>
  a === b ||
  (!!a && !!b && a.id === b.id && a.name === b.name && a.username === b.username && a.avatar === b.avatar && a.color === b.color && a.online === b.online && a.lastSeen === b.lastSeen && a.ghost === b.ghost);
let localSeq = -1;
let draftSeq = 1;
// Стикеры в чате: больше 22 за 6 секунд — пауза 8 секунд (то же правило на сервере; здесь — чтобы не слать лишнего)
const stickerLog: number[] = [];
let stickerBlockedUntil = 0;
function stickerCooldown() {
  const now = Date.now();
  if (now < stickerBlockedUntil) return Math.ceil((stickerBlockedUntil - now) / 1000);
  while (stickerLog.length && now - stickerLog[0] > 6000) stickerLog.shift();
  stickerLog.push(now);
  if (stickerLog.length > 22) {
    stickerLog.length = 0;
    stickerBlockedUntil = now + 8_000;
    return 8;
  }
  return 0;
}
const MAX_DRAFTS = 6;

export function ChatView({ friendId }: { friendId: string }) {
  const me = useStore((s) => s.me)!;
  const friend = useStore((s) => s.friends[friendId], sameFriend);
  const messages = useStore((s) => s.messages[friendId] ?? EMPTY);
  const hasMore = useStore((s) => s.hasMore[friendId] ?? false);
  const typingAt = useStore((s) => s.typing[friendId] ?? 0);
  const owned = useOwnedStickers();
  // Анимацию со звуком играем только у стикеров, пришедших при открытом чате
  const openedAt = useRef(Date.now());

  const [text, setText] = useState('');
  const [stickersOpen, setStickersOpen] = useState(false);
  const [menu, setMenu] = useState<Message | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [loading, setLoading] = useState(messages.length === 0);
  const [loadingOlder, setLoadingOlder] = useState(false);
  // Картинки, вставленные из буфера (Ctrl+V): ждут в превью, уходят вместе с сообщением
  const [drafts, setDrafts] = useState<{ id: number; dataUrl: string; w: number; h: number }[]>([]);
  const [, tick] = useState(0);

  const feed = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const prevLen = useRef(messages.length);
  // Пока лента едет вниз сама, прокрутка не должна сбрасывать «прилипание» к низу
  const autoUntil = useRef(0);
  const lastTypingSent = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Загрузка истории и отметка «прочитано»
  useEffect(() => {
    let alive = true;
    api
      .messages(friendId)
      .then(({ messages: list, hasMore: more }) => alive && actions.setMessages(friendId, list, more))
      .catch(() => undefined)
      .finally(() => alive && setLoading(false));
    void api.markRead(friendId).catch(() => undefined);
    actions.clearUnread(friendId);
    return () => {
      alive = false;
    };
  }, [friendId]);

  // Пока чат открыт, входящие сразу считаются прочитанными
  useEffect(() => {
    const last = messages[messages.length - 1];
    if (last && last.from === friendId && !last.readAt) {
      void api.markRead(friendId).catch(() => undefined);
      actions.clearUnread(friendId);
    }
  }, [messages, friendId]);

  // Таймер для индикатора «печатает…»
  useEffect(() => {
    if (!typingAt) return;
    const t = window.setTimeout(() => tick((n) => n + 1), 5200);
    return () => window.clearTimeout(t);
  }, [typingAt]);

  useLayoutEffect(() => {
    const el = feed.current;
    const grew = messages.length - prevLen.current;
    const wasEmpty = prevLen.current === 0;
    prevLen.current = messages.length;
    if (!el || !stickToBottom.current) return;
    // Одно-два новых сообщения — плавно, первая загрузка и подгрузка истории — сразу
    if (!wasEmpty && grew >= 0 && grew <= 2) {
      autoUntil.current = Date.now() + 450;
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    } else {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, stickersOpen, typingAt]);

  const onScroll = useCallback(async () => {
    const el = feed.current;
    if (!el) return;
    if (Date.now() > autoUntil.current) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (el.scrollTop < 80 && hasMore && !loadingOlder) {
      const oldest = messages.find((m) => m.id > 0);
      if (!oldest) return;
      setLoadingOlder(true);
      const prevHeight = el.scrollHeight;
      try {
        const res = await api.messages(friendId, oldest.id);
        actions.setMessages(friendId, res.messages, res.hasMore, true);
        requestAnimationFrame(() => {
          if (feed.current) feed.current.scrollTop = feed.current.scrollHeight - prevHeight;
        });
      } finally {
        setLoadingOlder(false);
      }
    }
  }, [friendId, hasMore, loadingOlder, messages]);

  const send = async (kind: Message['kind'], body: string, meta: Message['meta'] = null) => {
    if (kind === 'sticker') {
      const wait = stickerCooldown();
      if (wait) {
        buzz('heavy');
        actions.toast({ text: `Полегче! Подожди ${wait} сек перед отправкой новых стикеров`, icon: '🚦' });
        return;
      }
    }
    const localId = localSeq--;
    stickToBottom.current = true;
    actions.addPending(friendId, {
      id: localId, from: me.id, to: friendId, kind, body, meta, reactions: {}, createdAt: Date.now(), readAt: null, pending: true
    });
    if (kind !== 'sticker') play('send', 0.35);
    try {
      const { message } = await api.send(friendId, kind, body, meta);
      actions.addMessage(message, localId);
    } catch (e) {
      actions.markFailed(friendId, localId);
      actions.toast({ text: (e as Error).message, icon: '⚠️' });
    }
  };

  const retry = (m: Message) => {
    actions.deleteMessage(m.id, m.from, m.to);
    void send(m.kind, m.body, m.meta);
  };

  const submitText = () => {
    const value = text.trim();
    if (!value && !drafts.length) return;
    setText('');
    setDrafts([]);
    for (const d of drafts) void send('photo', d.dataUrl, { w: d.w, h: d.h });
    if (value) void send('text', value);
  };

  // Ctrl+V с картинкой (или «вставить» на телефоне): перехватываем, сжимаем в WebP и кладём в превью.
  // Обычный текст не трогаем — он вставляется в поле как всегда
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.items ?? [])]
        .filter((i) => i.kind === 'file' && i.type.startsWith('image/'))
        .map((i) => i.getAsFile())
        .filter((f): f is File => !!f);
      if (!files.length) return;
      e.preventDefault();
      void (async () => {
        for (const file of files) {
          try {
            const { dataUrl, w, h } = await compressImage(file, 1600);
            setDrafts((list) => {
              if (list.length >= MAX_DRAFTS) return list;
              return [...list, { id: draftSeq++, dataUrl, w, h }];
            });
          } catch (err) {
            actions.toast({ text: (err as Error).message, icon: '⚠️' });
          }
        }
        inputRef.current?.focus();
      })();
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, []);

  // Кнопка отправки не забирает фокус у поля: клавиатура на телефоне не закрывается и экран не дёргается
  const keepFocus = (e: React.SyntheticEvent) => e.preventDefault();

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitText();
    }
  };

  const onType = (value: string) => {
    setText(value);
    if (value && Date.now() - lastTypingSent.current > 2500) {
      lastTypingSent.current = Date.now();
      sendTyping(friendId);
    }
  };

  const attachPhoto = async () => {
    const file = await pickFile('image/*');
    if (!file) return;
    try {
      const { dataUrl, w, h } = await compressImage(file, 1600);
      void send('photo', dataUrl, { w, h });
    } catch (e) {
      actions.toast({ text: (e as Error).message, icon: '⚠️' });
    }
  };

  const recorder = useRecorder(
    (dataUrl, secs) => void send('voice', dataUrl, { duration: Math.round(secs) }),
    (msg) => actions.toast({ text: msg, icon: '🎤' })
  );

  const react = async (m: Message, emoji: string) => {
    setMenu(null);
    buzz('light');
    try {
      const { message } = await api.react(m.id, emoji);
      actions.updateMessage(message);
    } catch (e) {
      actions.toast({ text: (e as Error).message, icon: '⚠️' });
    }
  };

  const remove = async (m: Message) => {
    setMenu(null);
    try {
      await api.deleteMessage(m.id);
      actions.deleteMessage(m.id, m.from, m.to);
    } catch (e) {
      actions.toast({ text: (e as Error).message, icon: '⚠️' });
    }
  };

  if (!friend) return null;

  const isTyping = Date.now() - typingAt < 5000;
  const status = isTyping ? null : friend.ghost ? 'невидимка 👻' : friend.online ? 'в сети' : `был(а) ${ago(friend.lastSeen)}`;

  return (
    <Page noTabBar>
      {/* Шапка */}
      <div className="shrink-0 flex items-center gap-3 px-3 py-3 border-b border-white/[0.06]" style={{ paddingTop: 'calc(var(--safe-top) + 12px)' }}>
        <button
          onClick={() => actions.openChat(null)}
          className="w-11 h-11 rounded-full hover:bg-white/10 flex items-center justify-center"
          aria-label="К списку чатов"
        >
          <ArrowLeft className="w-6 h-6" />
        </button>
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {/* Аватарка открывает историю фото, имя — профиль */}
          <button onClick={() => setAvatarOpen(true)} className="shrink-0" aria-label="Аватарки">
            <Avatar user={friend} size={46} online={friend.online} shape="squircle" ring={false} />
          </button>
          <button className="min-w-0 flex-1 text-left" onClick={() => actions.showFriend(friend.id)}>
          <div className="min-w-0">
            <p className="font-display font-bold text-[17px] truncate">{friend.name}</p>
            <p className={`text-xs font-bold truncate ${isTyping || friend.online ? 'text-glow-b' : 'text-mute'}`}>
              {isTyping ? (
                <span className="inline-flex items-center gap-1">
                  печатает <span className="typing-dots"><span /><span /><span /></span>
                </span>
              ) : (
                status
              )}
            </p>
          </div>
          </button>
        </div>
      </div>

      {/* Лента */}
      <div ref={feed} onScroll={onScroll} className="flex-1 overflow-y-auto thin-scroll px-3 py-3">
        {loadingOlder && <Loader2 className="w-5 h-5 mx-auto my-2 animate-spin text-glow-a" />}
        {loading && messages.length === 0 && <Loader2 className="w-6 h-6 mx-auto mt-10 animate-spin text-glow-a" />}
        {!loading && messages.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-center px-8">
            <Avatar user={friend} size={96} shape="squircle" ring={false} />
            <p className="font-display font-bold text-xl mt-4">{friend.name}</p>
            <p className="font-bold text-mute mt-1">напиши что-нибудь или кинь стикер</p>
            <div className="flex gap-2 mt-5">
              {owned.slice(0, 4).map((s) => (
                <motion.button key={s.id} whileTap={{ scale: 0.8 }} onClick={() => void send('sticker', s.id)} className="w-16 h-16 rounded-[22px] bg-[#232325] flex items-center justify-center">
                  <img src={s.src} alt={s.name} className="w-11 h-11" />
                </motion.button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => {
          const prev = messages[i - 1];
          const next = messages[i + 1];
          const newDay = !prev || dayLabel(prev.createdAt) !== dayLabel(m.createdAt);
          const groupEnd = !next || next.from !== m.from || next.createdAt - m.createdAt > 5 * 60 * 1000;
          return (
            <div key={m.localKey ?? m.id}>
              {newDay && (
                <div className="flex justify-center my-3">
                  <span className="px-3 py-1 rounded-full bg-white/[0.07] text-xs font-bold text-mute">{dayLabel(m.createdAt)}</span>
                </div>
              )}
              <Bubble
                m={m}
                mine={m.from === me.id}
                tail={groupEnd}
                onMenu={() => !m.pending && !m.failed && setMenu(m)}
                onDoubleTap={() => !m.pending && void react(m, '❤️')}
                onOpenPhoto={setViewer}
                onRetry={() => retry(m)}
                me={me.id}
                fresh={m.createdAt > openedAt.current}
              />
            </div>
          );
        })}
        {isTyping && (
          <div className="flex mt-1">
            <span className="px-4 py-3 rounded-3xl rounded-bl-md bg-[#232325] text-mute typing-dots"><span /><span /><span /></span>
          </div>
        )}
      </div>

      {/* Стикеры */}
      <AnimatePresence>
        {stickersOpen && (
          <motion.div
            initial={{ height: 0 }}
            animate={{ height: 'auto' }}
            exit={{ height: 0 }}
            className="glass-panel shrink-0 overflow-hidden mx-2 mb-1 rounded-[24px]"
          >
            <div className="grid grid-cols-5 gap-2 p-3 max-h-[260px] overflow-y-auto thin-scroll">
              {owned.map((s) => (
                <motion.button
                  key={s.id}
                  whileTap={{ scale: 0.8, rotate: 8 }}
                  whileHover={{ y: -3 }}
                  onClick={() => void send('sticker', s.id)}
                  className="aspect-square rounded-[20px] bg-white/[0.05] hover:bg-white/10 flex items-center justify-center"
                  aria-label={s.name}
                >
                  <img src={s.src} alt="" className="w-3/4 h-3/4" />
                </motion.button>
              ))}
              <button
                onClick={() => actions.setTab('market')}
                className="aspect-square rounded-[20px] border border-dashed border-white/20 text-mute flex flex-col items-center justify-center gap-1 text-[11px] font-extrabold"
              >
                <Store className="w-5 h-5" />
                маркет
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Поле ввода */}
      {drafts.length > 0 && !recorder.recording && (
        <div className="shrink-0 px-3 pt-2 bg-night flex gap-2 overflow-x-auto no-scrollbar" aria-label="Вложения">
          {drafts.map((d) => (
            <div key={d.id} className="relative w-16 h-16 shrink-0 rounded-[16px] overflow-hidden bg-white/10">
              <img src={d.dataUrl} alt="Вставленная картинка" className="w-full h-full object-cover" draggable={false} />
              <button
                onClick={() => setDrafts((list) => list.filter((x) => x.id !== d.id))}
                aria-label="Убрать картинку"
                className="absolute right-1 top-1 w-5 h-5 rounded-full bg-black/65 flex items-center justify-center"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="shrink-0 px-3 pt-2 bg-night flex items-end gap-2" style={{ paddingBottom: 'calc(var(--safe-bottom) + 10px)' }}>
        {recorder.recording ? (
          <>
            <button onClick={recorder.cancel} className="w-11 h-11 rounded-full bg-white/10 flex items-center justify-center" aria-label="Отменить запись">
              <Trash2 className="w-5 h-5" />
            </button>
            <div className="flex-1 h-11 rounded-full bg-pink/15 flex items-center gap-3 px-4 font-bold text-pink min-w-0">
              <span className="w-2.5 h-2.5 rounded-full bg-pink animate-pulse shrink-0" />
              <span className="tabular-nums shrink-0">{formatDuration(recorder.seconds)}</span>
              <LevelMeter level={recorder.level} />
              {recorder.seconds >= 2 && recorder.level < 0.02 && (
                <span className="text-xs font-bold truncate">микрофон молчит</span>
              )}
            </div>
            <motion.button whileTap={{ scale: 0.9 }} onClick={recorder.stop} className="w-11 h-11 btn-glow !rounded-full flex items-center justify-center" aria-label="Отправить голосовое">
              <SendHorizontal className="w-5 h-5" />
            </motion.button>
          </>
        ) : (
          <>
            <button onClick={attachPhoto} className="w-11 h-11 rounded-full hover:bg-white/10 flex items-center justify-center text-white/70" aria-label="Отправить фото">
              <ImagePlus className="w-6 h-6" />
            </button>
            <div className="flex-1 flex items-end bg-[#232325] rounded-[22px] border-2 border-transparent focus-within:border-glow-a/60 transition">
              <textarea
                ref={inputRef}
                value={text}
                onChange={(e) => onType(e.target.value)}
                onKeyDown={onKey}
                rows={1}
                placeholder="сообщение"
                className="flex-1 bg-transparent resize-none outline-none py-2.5 pl-4 font-semibold max-h-32 placeholder:text-mute"
                style={{ height: Math.min(128, 42 + (text.split('\n').length - 1) * 22) }}
              />
              <button
                onClick={() => setStickersOpen((v) => !v)}
                className={`w-10 h-10 shrink-0 flex items-center justify-center ${stickersOpen ? 'text-glow-a' : 'text-mute'}`}
                aria-label="Стикеры"
              >
                <Smile className="w-6 h-6" />
              </button>
            </div>
            {text.trim() || drafts.length ? (
              <motion.button whileTap={{ scale: 0.88 }} onPointerDown={keepFocus} onMouseDown={keepFocus} onClick={submitText} className="w-11 h-11 btn-glow !rounded-full flex items-center justify-center" aria-label="Отправить">
                <SendHorizontal className="w-5 h-5" />
              </motion.button>
            ) : (
              <motion.button whileTap={{ scale: 0.88 }} onClick={() => void recorder.start()} className="w-11 h-11 rounded-full bg-[#2C2C2E] text-white flex items-center justify-center" aria-label="Записать голосовое">
                <Mic className="w-5 h-5" />
              </motion.button>
            )}
          </>
        )}
      </div>

      {/* Меню сообщения */}
      <AnimatePresence>
        {menu && (
          <motion.div
            className="absolute inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setMenu(null)}
          >
            <motion.div
              initial={{ y: 30, scale: 0.95 }}
              animate={{ y: 0, scale: 1 }}
              exit={{ y: 30, scale: 0.95 }}
              className="w-full max-w-sm bg-[#232325] rounded-[30px] p-3 shadow-float"
              style={{ marginBottom: 'var(--safe-bottom)' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-between bg-black/30 rounded-full p-1.5">
                {REACTIONS.map((r) => (
                  <motion.button
                    key={r}
                    whileTap={{ scale: 0.8 }}
                    whileHover={{ scale: 1.25 }}
                    onClick={() => void react(menu, r)}
                    className={`w-11 h-11 rounded-full text-2xl flex items-center justify-center ${menu.reactions[me.id] === r ? 'bg-white/15' : ''}`}
                  >
                    {r}
                  </motion.button>
                ))}
              </div>
              {menu.kind === 'text' && (
                <MenuItem
                  icon={<Copy className="w-5 h-5" />}
                  label="Скопировать"
                  onClick={() => {
                    void navigator.clipboard?.writeText(menu.body);
                    setMenu(null);
                    actions.toast({ text: 'Скопировано', icon: '📋' });
                  }}
                />
              )}
              {menu.from === me.id && <MenuItem icon={<Trash2 className="w-5 h-5" />} label="Удалить у всех" danger onClick={() => void remove(menu)} />}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Просмотр фото */}
      <AnimatePresence>
        {avatarOpen && <AvatarViewer key="avatars" userId={friend.id} name={friend.name} username={friend.username} current={friend.avatar} isMe={false} onClose={() => setAvatarOpen(false)} />}
      </AnimatePresence>

      <AnimatePresence>
        {viewer && (
          <motion.div
            className="absolute inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setViewer(null)}
          >
            <motion.img initial={{ scale: 0.9 }} animate={{ scale: 1 }} src={viewer} alt="" className="max-w-full max-h-full rounded-3xl" />
          </motion.div>
        )}
      </AnimatePresence>
    </Page>
  );
}

/** Живой уровень микрофона: видно, слышит ли он тебя */
function LevelMeter({ level }: { level: number }) {
  const bars = [0.5, 0.8, 1, 0.7, 0.9, 0.6, 0.4];
  return (
    <span className="flex items-center gap-[3px] h-6" aria-hidden="true">
      {bars.map((k, i) => (
        <span
          key={i}
          className="w-[3px] rounded-full bg-pink transition-[height] duration-75"
          style={{ height: `${Math.max(12, Math.min(100, level * k * 140))}%` }}
        />
      ))}
    </span>
  );
}

function MenuItem({ icon, label, onClick, danger }: { icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button onClick={onClick} className={`mt-1 w-full flex items-center gap-3 px-4 py-3 rounded-2xl hover:bg-white/[0.06] font-bold ${danger ? 'text-pink' : ''}`}>
      {icon}
      {label}
    </button>
  );
}

interface BubbleProps {
  m: Message;
  me: string;
  mine: boolean;
  tail: boolean;
  onMenu: () => void;
  onDoubleTap: () => void;
  onOpenPhoto: (src: string) => void;
  onRetry: () => void;
  /** Пришло при открытом чате — стикер сыграет анимацию со звуком */
  fresh: boolean;
}

// Пузырь перерисовывается только когда изменилось само сообщение: обработчики в props каждый раз новые, но замыкают только
// неизменные за время открытого чата вещи (друг, сообщение), поэтому их сравнивать не нужно — иначе каждая буква в поле ввода
// перерисовывала бы всю ленту вместе со стикерами и голосовыми
const sameBubble = (a: BubbleProps, b: BubbleProps) => a.m === b.m && a.me === b.me && a.mine === b.mine && a.tail === b.tail && a.fresh === b.fresh;

const Bubble = memo(function Bubble({ m, me, mine, tail, onMenu, onDoubleTap, onOpenPhoto, onRetry, fresh }: BubbleProps) {
  const pressTimer = useRef<number | null>(null);
  // Сообщение пропало (удалили, закрыли чат), пока палец держал его, — меню не открываем
  useEffect(() => () => {
    if (pressTimer.current) window.clearTimeout(pressTimer.current);
  }, []);
  const reactions = Object.entries(m.reactions);

  const press = {
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      onMenu();
    },
    onTouchStart: () => {
      pressTimer.current = window.setTimeout(() => {
        buzz('medium');
        onMenu();
      }, 450);
    },
    onTouchEnd: () => pressTimer.current && window.clearTimeout(pressTimer.current),
    onTouchMove: () => pressTimer.current && window.clearTimeout(pressTimer.current),
    onDoubleClick: onDoubleTap
  };

  const radius = mine ? (tail ? 'rounded-3xl rounded-br-md' : 'rounded-3xl') : tail ? 'rounded-3xl rounded-bl-md' : 'rounded-3xl';
  const meta = (
    <span className={`inline-flex items-center gap-0.5 text-[11px] font-bold ml-2 align-bottom ${mine && m.kind !== 'sticker' && m.kind !== 'photo' ? 'text-black/55' : 'text-mute'}`}>
      {clock(m.createdAt)}
      {mine && (
        <span className="w-3.5 h-3.5 inline-flex items-center justify-center">
          {m.pending ? <Loader2 className="w-3 h-3 animate-spin" /> : m.readAt ? <CheckCheck className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
        </span>
      )}
    </span>
  );

  let content: React.ReactNode;
  if (m.kind === 'sticker') {
    const s = stickerById(m.body);
    content = (
      <div className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
        <StickerImg sticker={s} size={120} autoplay={fresh || !!m.pending} sound={fresh} />
        {meta}
      </div>
    );
  } else if (m.kind === 'photo') {
    const src = mediaUrl(m.body) ?? m.body;
    const ratio = m.meta?.w && m.meta?.h ? m.meta.h / m.meta.w : 0.75;
    content = (
      <button onClick={() => onOpenPhoto(src)} className="block relative overflow-hidden rounded-3xl bg-[#232325]" style={{ width: 240, height: Math.min(320, 240 * ratio) }}>
        <img src={src} alt="Фото" className="w-full h-full object-cover" draggable={false} />
        <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-black/50 text-white text-[11px] font-bold">{clock(m.createdAt)}</span>
      </button>
    );
  } else if (m.kind === 'voice') {
    content = (
      <div className={`px-3 py-2.5 ${radius} ${mine ? 'bg-gradient-to-b from-glow-a to-glow-b' : 'bg-[#232325]'}`}>
        <VoicePlayer src={m.body} duration={m.meta?.duration} seed={Math.abs(m.id) + m.createdAt} mine={mine} />
        <div className="text-right">{meta}</div>
      </div>
    );
  } else {
    content = (
      <div className={`px-4 py-2.5 ${radius} ${mine ? 'bg-gradient-to-b from-glow-a to-glow-b text-black' : 'bg-[#232325] text-white'} font-semibold text-[15px] leading-snug whitespace-pre-wrap break-words`}>
        {m.body}
        {meta}
      </div>
    );
  }

  return (
    <div className={`flex ${mine ? 'justify-end' : 'justify-start'} ${tail ? 'mb-2' : 'mb-0.5'} ${fresh ? 'bubble-in' : ''}`} style={{ transformOrigin: mine ? '100% 100%' : '0 100%' }}>
      <div className={`relative max-w-[78%] transition-opacity duration-200 ${m.pending ? 'opacity-70' : ''}`} {...press}>
        {content}
        {reactions.length > 0 && (
          <div className={`flex gap-0.5 -mt-2 relative ${mine ? 'justify-end pr-2' : 'pl-2'}`}>
            <span className="px-2 py-0.5 rounded-full bg-[#2C2C2E] shadow text-sm border border-white/10">
              {reactions.map(([uid, r]) => (
                <span key={uid} title={uid === me ? 'Ты' : undefined}>{r}</span>
              ))}
            </span>
          </div>
        )}
        {m.failed && (
          <button onClick={onRetry} className="mt-1 flex items-center gap-1 text-xs font-bold text-pink ml-auto">
            <RotateCw className="w-3.5 h-3.5" /> Не отправлено — повторить
          </button>
        )}
      </div>
    </div>
  );
}, sameBubble);
