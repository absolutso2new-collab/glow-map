import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, PanInfo, useDragControls } from 'framer-motion';
import { BatteryCharging, BatteryLow, BatteryMedium, Gift, Lock, MessageCircle, Navigation, X } from 'lucide-react';
import { assetFallback } from '@/lib/config';
import { warmSounds } from '@/lib/fx';
import { ago, distanceMeters, formatDistance, movementLabel, speedKmh } from '@/lib/format';
import { actions, useStore } from '@/lib/store';
import { useThrowGrid, type StickerView } from '@/lib/stickers';
import { throwAt } from '@/lib/throw';
import { requestLocate } from '@/lib/realtime';
import { rippleOnPointerDown } from '@/lib/waterRipple';
import { PresentSheet } from './market/Presents';
import { FriendProfile } from './FriendProfile';
import { flyTo, mapRef } from './map/mapRef';
import { Avatar } from './ui/Avatar';
import { useIsDesktop } from './ui/Page';
import { lazyNamed } from '@/lib/lazy';

const GiftSheet = lazyNamed(() => import('./market/GiftSheet'), 'GiftSheet');
const StickerPreview = lazyNamed(() => import('./market/StickerPreview'), 'StickerPreview');
const EarnSheet = lazyNamed(() => import('./market/EarnSheet'), 'EarnSheet');
const AvatarViewer = lazyNamed(() => import('./profile/AvatarViewer'), 'AvatarViewer');

const SHEET_VH = 0.5;
const DESKTOP_VH = 0.52;

/** Друг на карте: шторка с сеткой стикеров — нажимаешь, и стикер летит в его метку */
export function FriendSheet({ id }: { id: string }) {
  const friend = useStore((s) => s.friends[id]);
  const myLocation = useStore((s) => s.myLocation);
  const desktop = useIsDesktop();
  const { open, locked } = useThrowGrid();
  const [preview, setPreview] = useState<StickerView | null>(null);
  const [sheet, setSheet] = useState<'gift' | 'stars' | 'earn' | 'profile' | null>(null);
  const [hint, setHint] = useState(true);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const drag = useDragControls();
  const panned = useRef(false);

  const loc = friend?.location;

  // Точка друга устарела — будим его телефон: свежая точка и заряд придут сами
  useEffect(() => {
    requestLocate(id);
  }, [id]);

  // Звуки стикеров и серии бросков готовим, пока шторка открывается, — первый бросок звучит сразу
  useEffect(() => {
    warmSounds(open.map((s) => s.sound));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open.length]);

  // Метка друга — над шторкой, чтобы было видно, куда летят стикеры
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loc || panned.current) return;
    panned.current = true;
    const h = window.innerHeight;
    map.easeTo({
      center: [loc.lng, loc.lat],
      zoom: Math.max(map.getZoom(), 15),
      duration: 700,
      padding: { left: 20, right: 20, top: 150, bottom: Math.round(h * (desktop ? DESKTOP_VH : SHEET_VH)) + 30 }
    });
  }, [loc, desktop]);

  if (!friend) return null;

  const close = () => actions.selectFriend(null);
  const kmh = speedKmh(loc ?? null);
  const dist = loc && myLocation ? distanceMeters(loc, myLocation) : null;
  const status = friend.ghost ? 'невидимка 👻' : friend.online ? 'в сети' : `был(а) ${ago(friend.lastSeen)}`;
  const battery = loc?.battery;
  const BatteryIcon = loc?.charging ? BatteryCharging : battery != null && battery <= 20 ? BatteryLow : BatteryMedium;

  const fire = (s: StickerView, el: HTMLElement) => {
    setHint(false);
    const r = el.getBoundingClientRect();
    throwAt(friend.id, s, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
  };

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.y > 100 || info.velocity.y > 600) close();
  };

  const body = (
    <>
      <div className="shrink-0 px-4 pt-2 touch-none" onPointerDown={(e) => !desktop && drag.start(e)}>
        {!desktop && <div className="mx-auto mb-2 h-1.5 w-11 rounded-full bg-white/20" />}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-0">
          {/* Аватарка открывает историю фото, остальное — профиль */}
          <button onClick={() => setAvatarOpen(true)} className="shrink-0" aria-label="Аватарки">
            <Avatar user={friend} size={48} online={friend.online} shape="squircle" ring={false} />
          </button>
          <button onClick={() => setSheet('profile')} className="flex items-center gap-3 flex-1 min-w-0 text-left" aria-label={`Профиль ${friend.name}`}>
          <div className="flex-1 min-w-0">
            <p className="font-display font-extrabold text-[19px] leading-tight truncate">{friend.name}</p>
            <p className="text-[13px] font-bold text-mute truncate">
              <span className={friend.online ? 'text-mint' : ''}>{status}</span>
              {dist != null && ` · ${formatDistance(dist)}`}
              {kmh > 0 && ` · ${movementLabel(kmh)}`}
            </p>
          </div>
          </button>
          </div>
          {battery != null && (
            <span className={`flex items-center gap-1 px-2.5 h-8 rounded-full text-[13px] font-extrabold ${loc?.charging ? 'bg-mint/15 text-mint' : battery <= 20 ? 'bg-pink/15 text-pink' : 'bg-white/[0.07]'}`}>
              <BatteryIcon className="w-4 h-4" /> {battery}%
            </span>
          )}
          <button onClick={close} className="w-9 h-9 shrink-0 rounded-full bg-white/10 flex items-center justify-center" aria-label="Закрыть">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="mt-3 flex gap-2">
          <motion.button whileTap={{ scale: 0.95 }} onPointerDown={rippleOnPointerDown} onClick={() => actions.openChat(friend.id)} className="btn-glow flex-1 h-11 !rounded-[18px] flex items-center justify-center gap-2 text-[14px]">
            <MessageCircle className="w-5 h-5" /> написать
          </motion.button>
          <motion.button
            whileTap={{ scale: 0.92 }}
            onPointerDown={rippleOnPointerDown}
            disabled={!loc}
            onClick={() => loc && flyTo(loc.lat, loc.lng, 16.5)}
            className="w-12 h-11 rounded-[18px] bg-white/[0.08] flex items-center justify-center disabled:opacity-30"
            aria-label="Показать на карте"
          >
            <Navigation className="w-5 h-5" />
          </motion.button>
          <motion.button whileTap={{ scale: 0.92 }} onPointerDown={rippleOnPointerDown} onClick={() => setSheet('gift')} className="w-12 h-11 rounded-[18px] bg-white/[0.08] flex items-center justify-center" aria-label="Подарить подарок">
            <Gift className="w-5 h-5" />
          </motion.button>
        </div>
        <div className="mt-3 mb-1 flex items-center gap-3 text-[12px] font-extrabold text-mute">
          <span className="h-px flex-1 bg-white/10" />
          {hint ? 'жми на стикер — он полетит в метку' : 'все стики'}
          <span className="h-px flex-1 bg-white/10" />
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto thin-scroll px-3 pb-4">
        <div className={`grid gap-1 ${desktop ? 'grid-cols-6' : 'grid-cols-4'}`}>
          {open.map((s) => (
            <motion.button
              key={s.id}
              whileTap={{ scale: 0.82 }}
              onClick={(e) => fire(s, e.currentTarget)}
              className="aspect-square rounded-[20px] hover:bg-white/[0.05] active:bg-white/[0.08] flex items-center justify-center"
              aria-label={`Кинуть «${s.name}»`}
              title={s.name}
            >
              <img src={s.src} data-local={s.local} onError={assetFallback} alt="" className="w-[70%] h-[70%] object-contain drop-shadow-lg select-none" draggable={false} />
            </motion.button>
          ))}
          {locked.map((s) => (
            <button key={s.id} onClick={() => setPreview(s)} className="relative aspect-square rounded-[20px] flex items-center justify-center" aria-label={`«${s.name}» — купить`}>
              <img src={s.src} data-local={s.local} onError={assetFallback} alt="" className="w-[62%] h-[62%] object-contain opacity-35 grayscale-[40%] select-none" draggable={false} />
              <span className="absolute bottom-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 flex items-center justify-center">
                <Lock className="w-3.5 h-3.5 text-white/80" />
              </span>
            </button>
          ))}
        </div>
      </div>
    </>
  );

  return (
    <>
      {desktop ? (
        <div className="absolute z-30 inset-x-0 bottom-0 flex justify-center px-6 pb-5 pointer-events-none" style={{ height: `${DESKTOP_VH * 100}%` }}>
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: 'spring', damping: 28, stiffness: 340 }}
            className="glass-panel pointer-events-auto w-[min(640px,100%)] h-full flex flex-col text-white rounded-[34px] pt-3"
          >
            {body}
          </motion.div>
        </div>
      ) : (
        <motion.div
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          exit={{ y: '100%' }}
          transition={{ type: 'spring', damping: 32, stiffness: 330 }}
          drag="y"
          dragControls={drag}
          dragListener={false}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 0.6 }}
          onDragEnd={onDragEnd}
          className="glass-panel absolute z-30 inset-x-0 bottom-0 flex flex-col text-white rounded-t-[30px]"
          style={{ height: `${SHEET_VH * 100}%`, paddingBottom: 'var(--safe-bottom)' }}
        >
          {body}
        </motion.div>
      )}

      <AnimatePresence>
        {avatarOpen && <AvatarViewer key="avatars" userId={friend.id} name={friend.name} username={friend.username} current={friend.avatar} isMe={false} onClose={() => setAvatarOpen(false)} />}
        {preview && (
          <StickerPreview
            key={`p-${preview.id}`}
            sticker={preview}
            onClose={() => setPreview(null)}
            onEarn={() => {
              setPreview(null);
              setSheet('earn');
            }}
          />
        )}
        {sheet === 'gift' && <PresentSheet key="gift" to={friend.id} onClose={() => setSheet(null)} onEarn={() => setSheet('earn')} />}
        {sheet === 'stars' && <GiftSheet key="stars" to={friend.id} onClose={() => setSheet(null)} />}
        {sheet === 'earn' && <EarnSheet key="earn" onClose={() => setSheet(null)} onGift={() => setSheet('stars')} />}
        {sheet === 'profile' && <FriendProfile key="profile" id={friend.id} onClose={() => setSheet(null)} />}
      </AnimatePresence>
    </>
  );
}
