import { useEffect, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { buzz, play } from '@/lib/fx';
import { clearPendingInvite, takePendingInvite } from '@/lib/invite';
import { actions, useStore } from '@/lib/store';
import type { Relation, User } from '@/lib/types';
import { Avatar } from './ui/Avatar';
import { Sheet } from './ui/Sheet';

/** Открыли приложение по ссылке /@ник — предлагаем добавить этого человека */
export function InviteOffer() {
  const me = useStore((s) => s.me)!;
  const [user, setUser] = useState<(User & { relation: Relation }) | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const nick = takePendingInvite();
    if (!nick) return;
    if (nick === me.username) return clearPendingInvite();
    api
      .search(nick)
      .then(({ users }) => {
        const found = users.find((u) => u.username === nick);
        if (!found) {
          clearPendingInvite();
          actions.toast({ text: `Пользователя @${nick} нет в Glow`, icon: '🔍' });
        } else if (found.relation === 'friend') {
          clearPendingInvite();
          actions.toast({ text: `${found.name} уже твой друг`, avatar: found });
        } else setUser(found);
      })
      .catch(() => undefined);
  }, [me.username]);

  const close = () => {
    clearPendingInvite();
    setUser(null);
  };

  const add = async () => {
    if (!user) return;
    setBusy(true);
    try {
      const r = await api.requestFriend(user.id);
      play('pop', 0.5);
      buzz('success');
      actions.toast({ text: r.relation === 'friend' ? `${user.name} теперь в друзьях` : `Заявка ${user.name} отправлена`, avatar: user });
      const f = await api.friends();
      actions.setFriends(f.friends, f.incoming, f.outgoing);
      close();
    } catch (e) {
      actions.toast({ text: (e as Error).message, icon: '⚠️' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {user && (
        <Sheet key="invite-offer" onClose={close}>
          <div className="px-6 pb-2 flex flex-col items-center text-center">
            <Avatar user={user} size={140} ring={false} shape="squircle" />
            <h2 className="page-title text-[32px] mt-5">{user.name}</h2>
            <p className="font-bold text-mute mt-1">@{user.username} зовёт тебя в glow</p>
            <button onClick={() => void add()} disabled={busy || user.relation === 'outgoing'} className="btn-glow mt-7 w-full h-14 flex items-center justify-center">
              {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : user.relation === 'outgoing' ? 'заявка уже отправлена' : user.relation === 'incoming' ? 'принять в друзья' : 'добавить в друзья'}
            </button>
            <button onClick={close} className="mt-3 h-12 px-6 font-extrabold text-mute">
              не сейчас
            </button>
          </div>
        </Sheet>
      )}
    </AnimatePresence>
  );
}
