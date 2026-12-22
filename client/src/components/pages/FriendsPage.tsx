import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AtSign, Check, Link2, Loader2, MessageCircle, Navigation, QrCode, Search, UserPlus, X } from 'lucide-react';
import { api } from '@/lib/api';
import { ago, distanceMeters, formatDistance } from '@/lib/format';
import { buzz, play } from '@/lib/fx';
import { copyText, inviteLink } from '@/lib/invite';
import { actions, useStore } from '@/lib/store';
import type { Relation, User } from '@/lib/types';
import { FriendProfile } from '../FriendProfile';
import { flyTo } from '../map/mapRef';
import { StarBadge } from '../TabBar';
import { rippleOnPointerDown } from '@/lib/waterRipple';
import { Avatar } from '../ui/Avatar';
import { Page, PageScroll } from '../ui/Page';
import { Sheet } from '../ui/Sheet';
import { lazyNamed } from '@/lib/lazy';

const InviteCard = lazyNamed(() => import('../me/InviteCard'), 'InviteCard');

type Found = User & { relation: Relation };

export function FriendsPage() {
  const me = useStore((s) => s.me)!;
  const friends = useStore((s) => s.friends);
  const incoming = useStore((s) => s.incoming);
  const outgoing = useStore((s) => s.outgoing);
  const myLocation = useStore((s) => s.myLocation);

  const [q, setQ] = useState('');
  const [results, setResults] = useState<Found[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'requests' | 'qr' | null>(null);
  const [copied, setCopied] = useState(false);
  const [profile, setProfile] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const query = q.trim().replace(/^@/, '');
    if (!query) {
      setResults(null);
      return;
    }
    setSearching(true);
    setSearchError('');
    const timer = setTimeout(() => {
      api
        .search(query)
        .then((r) => setResults(r.users))
        .catch((e) => {
          setResults([]);
          setSearchError((e as Error).message);
        })
        .finally(() => setSearching(false));
    }, 250);
    return () => clearTimeout(timer);
  }, [q]);

  const sorted = useMemo(
    () =>
      Object.values(friends).sort((a, b) => {
        if (a.online !== b.online) return a.online ? -1 : 1;
        if (myLocation && a.location && b.location) return distanceMeters(a.location, myLocation) - distanceMeters(b.location, myLocation);
        return b.lastSeen - a.lastSeen;
      }),
    [friends, myLocation]
  );

  const act = async (id: string, fn: () => Promise<unknown>, okText?: string, sound: 'pop' | 'friend' = 'pop') => {
    setBusy(id);
    try {
      await fn();
      if (okText) {
        play(sound, sound === 'friend' ? 0.65 : 0.5);
        buzz('success');
        actions.toast({ text: okText, icon: '✨' });
      }
      const f = await api.friends();
      actions.setFriends(f.friends, f.incoming, f.outgoing);
      if (results) setResults(await api.search(q.trim().replace(/^@/, '')).then((r) => r.users));
    } catch (e) {
      actions.toast({ text: (e as Error).message, icon: '⚠️' });
    } finally {
      setBusy(null);
    }
  };

  const copyLink = async () => {
    const ok = await copyText(inviteLink(me.username));
    if (ok) {
      setCopied(true);
      play('pop', 0.4);
      setTimeout(() => setCopied(false), 1800);
    } else setSheet('qr');
  };

  const requestsCount = incoming.length + outgoing.length;

  return (
    <Page
      title="друзья"
      right={
        <motion.button
          whileTap={{ scale: 0.94 }}
          onClick={() => setSheet('requests')}
          className="glass-chip relative h-12 px-5 rounded-[22px] font-extrabold uppercase text-[14px] tracking-wide"
        >
          заявки
          {incoming.length > 0 && <StarBadge n={incoming.length} className="-top-3 -right-3" />}
        </motion.button>
      }
      bottom={
        <label onPointerDown={rippleOnPointerDown} className="glass-chip flex items-center gap-3 h-14 px-5 rounded-[24px]">
          {searching ? <Loader2 className="w-6 h-6 text-mute animate-spin" /> : <Search className="w-6 h-6 text-mute" strokeWidth={2.6} />}
          <input
            ref={searchRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="имя или ник"
            autoCapitalize="none"
            className="flex-1 min-w-0 bg-transparent outline-none text-[18px] font-extrabold placeholder:text-mute"
          />
          {q && (
            <button onClick={() => setQ('')} aria-label="Очистить">
              <X className="w-5 h-5 text-mute" />
            </button>
          )}
        </label>
      }
    >
      <PageScroll className="px-5" padBottom={false}>
        {results ? (
          <div className="pt-2 pb-4">
            {results.length === 0 && !searching && (
              <Empty emoji={searchError ? '📡' : '🔍'} text={searchError ? `${searchError}. Проверь адрес сервера в настройках.` : `Никого с «${q.trim()}» нет. Проверь ник или позови друга по ссылке.`} />
            )}
            {results.map((u) => (
              <Row key={u.id} user={u} subtitle={`@${u.username}`}>
                <RelationButton
                  relation={u.relation}
                  busy={busy === u.id}
                  onAdd={() => act(u.id, () => api.requestFriend(u.id), u.relation === 'incoming' ? `${u.name} теперь в друзьях` : 'Заявка отправлена', u.relation === 'incoming' ? 'friend' : 'pop')}
                  onOpen={() => actions.showFriend(u.id)}
                />
              </Row>
            ))}
          </div>
        ) : (
          <>
            <p className="mt-3 text-[13px] font-extrabold uppercase tracking-wide text-mute">добавить с помощью</p>
            <div className="mt-3 grid grid-cols-3 gap-3">
              <AddTile icon={copied ? <Check className="w-7 h-7" /> : <Link2 className="w-7 h-7" />} label={copied ? 'готово' : 'ссылка'} onClick={() => void copyLink()} />
              <AddTile icon={<QrCode className="w-7 h-7" />} label="qr-код" onClick={() => setSheet('qr')} />
              <AddTile icon={<AtSign className="w-7 h-7" />} label="ник" onClick={() => searchRef.current?.focus()} />
            </div>

            {incoming.length > 0 && (
              <button
                onClick={() => setSheet('requests')}
                className="mt-5 w-full flex items-center gap-3 p-3 rounded-[26px] bg-gradient-to-r from-glow-a/25 to-glow-b/20 border border-white/[0.06] text-left"
              >
                <Avatar user={incoming[0]} size={48} shape="squircle" />
                <span className="flex-1 min-w-0">
                  <span className="block font-extrabold truncate">{incoming[0].name}{incoming.length > 1 ? ` и ещё ${incoming.length - 1}` : ''}</span>
                  <span className="block text-sm font-bold text-white/60">хотят дружить</span>
                </span>
                <span className="btn-glow px-4 h-10 flex items-center text-[13px]">смотреть</span>
              </button>
            )}

            <h2 className="mt-7 flex items-baseline gap-3 font-display font-extrabold text-[30px] tracking-tight">
              мои друзья <span className="text-mute">{sorted.length}</span>
            </h2>
            <div className="mt-2 pb-4">
              {sorted.length === 0 && (
                <div className="py-8 text-center">
                  <img src="./illustrations/add_friends.webp" alt="" className="w-40 mx-auto mb-3 drop-shadow-2xl" draggable={false} />
                  <p className="font-bold text-white/70 max-w-[300px] mx-auto">Позови друзей по ссылке или найди по нику — и они появятся на карте</p>
                  <button onClick={() => setSheet('qr')} className="btn-glow mt-5 h-14 px-8">позвать друзей</button>
                </div>
              )}
              {sorted.map((f) => {
                const dist = f.location && myLocation ? formatDistance(distanceMeters(f.location, myLocation)) : null;
                const sub = f.ghost ? 'невидимка 👻' : f.online ? (dist ?? 'в сети') : Date.now() - f.lastSeen > 3 * 86400000 ? 'давно не видели' : ago(f.lastSeen);
                return (
                  <Row key={f.id} user={f} online={f.online} subtitle={sub} onClick={() => setProfile(f.id)}>
                    <div className="flex gap-2">
                      <IconBtn label={`Чат с ${f.name}`} onClick={() => actions.openChat(f.id)}>
                        <MessageCircle className="w-5 h-5" />
                      </IconBtn>
                      <IconBtn
                        label={`${f.name} на карте`}
                        outline
                        disabled={!f.location}
                        onClick={() => {
                          actions.showFriend(f.id);
                          if (f.location) flyTo(f.location.lat, f.location.lng, 16);
                        }}
                      >
                        <Navigation className="w-5 h-5" />
                      </IconBtn>
                    </div>
                  </Row>
                );
              })}
            </div>
          </>
        )}
      </PageScroll>

      <AnimatePresence>
        {profile && <FriendProfile key={`profile-${profile}`} id={profile} onClose={() => setProfile(null)} />}
        {sheet === 'qr' && (
          <Sheet key="qr" title="зови друзей" onClose={() => setSheet(null)}>
            <div className="px-5 pt-2 pb-2">
              <InviteCard user={me} qrFirst />
            </div>
          </Sheet>
        )}
        {sheet === 'requests' && (
          <Sheet key="req" title="заявки" onClose={() => setSheet(null)} size={requestsCount > 4 ? 'full' : 'auto'}>
            <div className="px-5 pb-2">
              {requestsCount === 0 && <Empty emoji="📭" text="Заявок пока нет. Отправь другу ссылку — он появится здесь." />}
              {incoming.length > 0 && <p className="mt-2 mb-1 text-[13px] font-extrabold uppercase tracking-wide text-mute">хотят дружить</p>}
              {incoming.map((u) => (
                <Row key={u.id} user={u} subtitle={`@${u.username} · ${ago(u.at)}`}>
                  <div className="flex gap-2">
                    <IconBtn label="Отклонить" outline disabled={busy === u.id} onClick={() => act(u.id, () => api.removeFriend(u.id))}>
                      <X className="w-5 h-5" />
                    </IconBtn>
                    <IconBtn label="Принять" glow disabled={busy === u.id} onClick={() => act(u.id, () => api.acceptFriend(u.id), `${u.name} теперь в друзьях`, 'friend')}>
                      {busy === u.id ? <Loader2 className="w-5 h-5 animate-spin" /> : <Check className="w-5 h-5" />}
                    </IconBtn>
                  </div>
                </Row>
              ))}
              {outgoing.length > 0 && <p className="mt-4 mb-1 text-[13px] font-extrabold uppercase tracking-wide text-mute">ждут ответа</p>}
              {outgoing.map((u) => (
                <Row key={u.id} user={u} subtitle={`@${u.username} · ${ago(u.at)}`}>
                  <button onClick={() => act(u.id, () => api.removeFriend(u.id))} className="px-4 h-10 rounded-[18px] bg-white/10 text-sm font-extrabold">
                    отменить
                  </button>
                </Row>
              ))}
            </div>
          </Sheet>
        )}
      </AnimatePresence>
    </Page>
  );
}

function AddTile({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <motion.button whileTap={{ scale: 0.94 }} onClick={onClick} className="glass-chip h-[92px] rounded-[26px] flex flex-col items-center justify-center gap-2 font-extrabold text-[16px]">
      {icon}
      {label}
    </motion.button>
  );
}

function Row(props: { user: User; subtitle: string; online?: boolean; onClick?: () => void; children?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-4 py-2.5">
      <button onClick={props.onClick} disabled={!props.onClick} className="flex items-center gap-4 flex-1 min-w-0 text-left">
        <Avatar user={props.user} size={62} online={props.online} shape="squircle" ring={false} />
        <span className="min-w-0">
          <span className="block font-extrabold text-[19px] leading-tight truncate">{props.user.name}</span>
          <span className="block text-[16px] font-bold text-mute truncate mt-0.5">{props.subtitle}</span>
        </span>
      </button>
      {props.children}
    </div>
  );
}

function IconBtn(props: { label: string; outline?: boolean; glow?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <motion.button
      whileTap={{ scale: 0.9 }}
      onClick={props.onClick}
      disabled={props.disabled}
      aria-label={props.label}
      title={props.label}
      className={`w-14 h-11 rounded-[18px] flex items-center justify-center disabled:opacity-30 ${
        props.glow ? 'btn-glow !rounded-[18px]' : props.outline ? 'border-2 border-white/15 text-white/80' : 'glass-chip text-white'
      }`}
    >
      {props.children}
    </motion.button>
  );
}

function RelationButton({ relation, busy, onAdd, onOpen }: { relation: Relation; busy: boolean; onAdd: () => void; onOpen: () => void }) {
  if (relation === 'friend')
    return (
      <button onClick={onOpen} className="px-4 h-10 rounded-[18px] bg-mint/20 text-mint text-sm font-extrabold">
        друг
      </button>
    );
  if (relation === 'outgoing') return <span className="px-4 h-10 rounded-[18px] bg-white/10 text-sm font-extrabold flex items-center">заявка ушла</span>;
  return (
    <motion.button whileTap={{ scale: 0.92 }} onClick={onAdd} disabled={busy} className="btn-glow px-4 h-10 !rounded-[18px] text-[13px] flex items-center gap-1.5">
      {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
      {relation === 'incoming' ? 'принять' : 'добавить'}
    </motion.button>
  );
}

function Empty({ emoji, text }: { emoji: string; text: string }) {
  return (
    <div className="py-8 px-6 text-center">
      <div className="text-5xl mb-3">{emoji}</div>
      <p className="font-bold text-white/70">{text}</p>
    </div>
  );
}
