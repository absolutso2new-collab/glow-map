import { rippleOnPointerDown } from '@/lib/waterRipple';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Gift, MessageCircle, Navigation, UserMinus } from 'lucide-react';
import { api } from '@/lib/api';
import { useBackClose } from '@/lib/back';
import { ago, distanceMeters, formatDistance } from '@/lib/format';
import { actions, useStore } from '@/lib/store';
import { tailById } from '@/lib/stickers';
import { PresentSheet } from './market/Presents';
import { flyTo } from './map/mapRef';
import { ProfileView } from './profile/ProfileView';
import { useIsDesktop } from './ui/Page';

/** Профиль друга: обложка, сведения, публикации и подарки — как в Telegram */
export function FriendProfile({ id, onClose }: { id: string; onClose: () => void }) {
  const friend = useStore((s) => s.friends[id]);
  const myLocation = useStore((s) => s.myLocation);
  const desktop = useIsDesktop();
  const [present, setPresent] = useState(false);
  const [confirm, setConfirm] = useState(false);
  useBackClose(onClose);

  if (!friend) return null;
  const loc = friend.location;
  const dist = loc && myLocation ? formatDistance(distanceMeters(loc, myLocation)) : null;
  const tail = tailById(friend.tail);
  const status = (friend.ghost ? 'невидимка 👻' : friend.online ? 'в сети' : `был(а) ${ago(friend.lastSeen)}`) + (dist ? ` · ${dist}` : '');

  const remove = async () => {
    try {
      await api.removeFriend(friend.id);
      actions.removeFriend(friend.id);
      actions.toast({ text: `${friend.name} больше не в друзьях`, icon: '👋' });
      onClose();
    } catch (e) {
      actions.toast({ text: (e as Error).message, icon: '⚠️' });
    }
  };

  const card = (
    <motion.div
      initial={desktop ? { opacity: 0, scale: 0.96, y: 14 } : { y: '100%' }}
      animate={desktop ? { opacity: 1, scale: 1, y: 0 } : { y: 0 }}
      exit={desktop ? { opacity: 0, scale: 0.96, y: 14 } : { y: '100%' }}
      transition={{ type: 'spring', damping: 30, stiffness: 330 }}
      className={`pointer-events-auto relative flex flex-col overflow-hidden text-white page-glass ${
        desktop ? 'w-[min(560px,100%)] h-[min(820px,100%)] rounded-[36px] border border-white/[0.07]' : 'absolute inset-0'
      }`}
    >
      <ProfileView
        user={friend}
        status={status}
        online={friend.online && !friend.ghost}
        onBack={onClose}
        actionsRow={
          <div className="mb-3 grid grid-cols-3 gap-2">
            <Action icon={<MessageCircle className="w-6 h-6" />} label="чат" onClick={() => actions.openChat(friend.id)} />
            <Action
              icon={<Navigation className="w-6 h-6" />}
              label="на карте"
              disabled={!loc}
              onClick={() => {
                onClose();
                actions.showFriend(friend.id);
                if (loc) flyTo(loc.lat, loc.lng, 16);
              }}
            />
            <Action icon={<Gift className="w-6 h-6" />} label="подарить" glow onClick={() => setPresent(true)} />
          </div>
        }
        infoExtra={
          tail && (
            <div className="flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-bold text-white/45">хвост на карте</span>
                <span className="block text-[17px] font-extrabold">{tail.name}</span>
              </span>
              <img src={tail.srcs[0]} alt="" className="w-8 h-8" draggable={false} />
            </div>
          )
        }
        footer={
          <div className="mt-8 mb-2 text-center">
            {confirm ? (
              <div className="inline-flex gap-2">
                <button onClick={() => setConfirm(false)} className="h-11 px-5 rounded-[18px] bg-white/10 font-extrabold">
                  отмена
                </button>
                <button onClick={() => void remove()} className="h-11 px-5 rounded-[18px] bg-pink text-black font-extrabold">
                  удалить из друзей
                </button>
              </div>
            ) : (
              <button onClick={() => setConfirm(true)} className="inline-flex items-center gap-2 font-extrabold text-white/40 hover:text-pink">
                <UserMinus className="w-5 h-5" /> удалить из друзей
              </button>
            )}
          </div>
        }
      />
    </motion.div>
  );

  return createPortal(
    <>
      <motion.div className="fixed inset-0 z-[45] bg-black/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <div className={`fixed inset-0 z-[46] ${desktop ? 'flex items-center justify-center p-6 pointer-events-none' : ''}`}>{card}</div>
      <AnimatePresence>{present && <PresentSheet key="present" to={friend.id} onClose={() => setPresent(false)} />}</AnimatePresence>
    </>,
    document.body
  );
}

function Action({ icon, label, onClick, glow, disabled }: { icon: React.ReactNode; label: string; onClick: () => void; glow?: boolean; disabled?: boolean }) {
  return (
    <motion.button
      whileTap={{ scale: 0.94 }}
      onPointerDown={rippleOnPointerDown}
      onClick={onClick}
      disabled={disabled}
      className={`h-[72px] rounded-[22px] flex flex-col items-center justify-center gap-1 font-extrabold text-[14px] disabled:opacity-30 ${
        glow ? 'bg-gradient-to-b from-glow-a to-glow-b text-black' : 'bg-[#16161B] border border-white/[0.06]'
      }`}
    >
      {icon}
      {label}
    </motion.button>
  );
}
