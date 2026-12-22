import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Search, X } from 'lucide-react';
import { clock, dayLabel } from '@/lib/format';
import { actions, useStore } from '@/lib/store';
import { stickerById } from '@/lib/stickers';
import type { Message } from '@/lib/types';
import { StarBadge } from '../TabBar';
import { rippleOnPointerDown } from '@/lib/waterRipple';
import { Avatar } from '../ui/Avatar';
import { Page, PageScroll } from '../ui/Page';

export function preview(m: Message | null, myId: string) {
  if (!m) return 'напиши первым 👋';
  const prefix = m.from === myId ? 'ты: ' : '';
  if (m.kind === 'photo') return `${prefix}фото`;
  if (m.kind === 'voice') return `${prefix}голосовое`;
  if (m.kind === 'sticker') return `${prefix}стикер «${stickerById(m.body).name}»`;
  return prefix + m.body;
}

function when(ts: number) {
  const label = dayLabel(ts);
  if (label === 'Сегодня') return clock(ts);
  if (label === 'Вчера') return 'вчера';
  const d = new Date(ts);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('ru-RU', sameYear ? { day: '2-digit', month: '2-digit' } : { day: '2-digit', month: '2-digit', year: '2-digit' });
}

export function ChatsPage() {
  const me = useStore((s) => s.me)!;
  const friends = useStore((s) => s.friends);
  const chats = useStore((s) => s.chats);
  const typing = useStore((s) => s.typing);
  const [q, setQ] = useState('');

  const list = useMemo(() => {
    const query = q.trim().toLowerCase();
    return Object.values(friends)
      .filter((f) => !query || f.name.toLowerCase().includes(query) || f.username.includes(query))
      .map((f) => ({ friend: f, chat: chats[f.id] }))
      .sort((a, b) => (b.chat?.last?.createdAt ?? 0) - (a.chat?.last?.createdAt ?? 0));
  }, [friends, chats, q]);

  const empty = Object.keys(friends).length === 0;

  return (
    <Page
      title="чаты"
      bottom={
        !empty && (
          <label onPointerDown={rippleOnPointerDown} className="glass-chip flex items-center gap-3 h-14 px-5 rounded-[24px]">
            <Search className="w-6 h-6 text-mute" strokeWidth={2.6} />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="поиск"
              className="flex-1 min-w-0 bg-transparent outline-none text-[18px] font-extrabold placeholder:text-mute"
            />
            {q && (
              <button onClick={() => setQ('')} aria-label="Очистить">
                <X className="w-5 h-5 text-mute" />
              </button>
            )}
          </label>
        )
      }
    >
      <PageScroll className="px-5" padBottom={empty}>
        {empty && (
          <div className="py-14 px-6 text-center">
            <img src="./illustrations/chats.webp" alt="" className="w-44 mx-auto mb-4 drop-shadow-2xl" draggable={false} />
            <p className="font-bold text-white/70 mb-6">Переписываться можно с друзьями. Добавь кого-нибудь — и чат появится здесь.</p>
            <button onClick={() => actions.setTab('friends')} className="btn-glow h-14 px-8">
              найти друзей
            </button>
          </div>
        )}
        {!empty && list.length === 0 && <p className="py-10 text-center font-bold text-mute">никого не нашли</p>}
        <div className="pt-1 pb-4">
          {list.map(({ friend, chat }) => {
            const isTyping = Date.now() - (typing[friend.id] || 0) < 5000;
            const unread = chat?.unread ?? 0;
            return (
              <motion.button
                key={friend.id}
                whileTap={{ scale: 0.98 }}
                onClick={() => actions.openChat(friend.id)}
                className="w-full flex items-center gap-4 py-2.5 text-left"
              >
                <Avatar user={friend} size={66} shape="squircle" ring={false} online={friend.online ? true : undefined} />
                <span className="flex-1 min-w-0">
                  <span className="block font-extrabold text-[20px] leading-tight truncate">{friend.name}</span>
                  <span className={`flex items-center gap-1.5 mt-1 text-[16px] font-bold min-w-0 ${unread ? 'text-pink' : 'text-mute'}`}>
                    <span className="truncate">{isTyping ? <span className="text-glow">печатает…</span> : preview(chat?.last ?? null, me.id)}</span>
                    {chat?.last && <span className="shrink-0 text-mute">· {when(chat.last.createdAt)}</span>}
                  </span>
                </span>
                {unread > 0 ? (
                  <span className="relative w-9 h-9 shrink-0">
                    <StarBadge n={unread} className="inset-0" />
                  </span>
                ) : (
                  chat?.last && chat.last.from === me.id && !chat.last.readAt && <span className="w-3 h-3 rounded-full bg-white shrink-0" aria-label="не прочитано" />
                )}
              </motion.button>
            );
          })}
        </div>
      </PageScroll>
    </Page>
  );
}
